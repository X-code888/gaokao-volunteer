import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../prisma/prisma.service';
import { ExpertReportDto } from '../dto/expert-report.dto';
import { AiMessage, AiProvider } from '../providers';
import { AiProviderFactory } from '../providers/ai-provider.factory';
import { calculateVolunteerAllocation, getProvincePolicy } from '../knowledge/province-policy';
import {
  assessMajorGroupRisk,
  assessMajorRisk,
  buildVolunteerAuditRiskKnowledge,
} from '../knowledge/major-risk-knowledge';
import {
  buildStrictCandidateInstruction,
  buildStrictExpertStandardPrompt,
} from '../knowledge/strict-expert-standard';
import { EnrichedRecommendation } from './data-enrichment.service';
import { buildExamScoreLines } from '../prompts/prompt-builder';
import {
  classifyAdmissionRisk,
  isAdmissionRecommendationEligible,
} from '../../../common/utils/risk-bucket';
import { normalizeAdmissionCategory } from '../../../common/utils/admission-category';
import {
  ExpertVolunteerSelection,
  VolunteerCandidate,
  VolunteerTable,
  VolunteerTableService,
} from './volunteer-table.service';
import { compareVolunteerPreference, getVolunteerOrderScore } from './volunteer-ordering';

type VolunteerType = '冲' | '稳' | '保';
type BatchDecision = 'recommend' | 'reserve' | 'reject';
type RegionPreferenceStatus = 'none' | 'match' | 'mismatch' | 'unknown';
type AgentEventType = 'agent_start' | 'agent_result' | 'agent_raw' | 'agent_retry' | 'agent_timeout' | 'supplement_needed';
type AgentEvent = { type: AgentEventType; agent: string; message: string; payload?: unknown };
type AgentEventCallback = (event: AgentEvent) => void;

export const AI_BUSY_MESSAGE = '当前服务人数过多，请稍后再试';

interface ReviewRecord {
  review: string;
  tags: unknown;
  rating: number;
  source: string | null;
}

interface QuoteRecord {
  quote: string;
  evaluation: string | null;
  quoteType: string;
}

interface CandidateEvidence {
  id: string;
  key: string;
  item: EnrichedRecommendation;
  selectedByUser: boolean;
  baseScore: number;
  admissionScore: number;
  careerScore: number;
  groupSafetyScore: number;
  collegeScore: number;
  preferenceScore: number;
  officialDataReliability: '低' | '中' | '高';
  regionPreferenceStatus: RegionPreferenceStatus;
  riskTags: string[];
  goodTags: string[];
  auditSignals: string[];
  evidenceBrief: string;
  groupRiskBrief?: string;
}

interface BatchAssessment {
  candidateId: string;
  expertScore: number;
  decision: BatchDecision;
  typeHint?: VolunteerType;
  reasons: string[];
  riskWarnings: string[];
}

interface PlannerEntry {
  candidateId: string;
  type: VolunteerType;
  reason?: string;
}

interface PlannerResult {
  entries: PlannerEntry[];
  rejected: Array<{ candidateId: string; reason: string }>;
  warnings: string[];
  summary: string;
}

interface PlannerPoolPlan {
  pool: CandidateEvidence[];
  limit: number;
  baseLimit: number;
  maxLimit: number;
  reasons: string[];
  baseUsableCount: number;
  usableCount: number;
  usableByType: Record<VolunteerType, number>;
}

interface AdmissionTrendAssessment {
  sampleYears: number;
  latestRank?: number;
  previousRank?: number;
  latestYear?: number;
  isWorsening: boolean;
  isProtective: boolean;
  label: string;
}

interface AuditResult {
  removeCandidateIds: string[];
  warnings: string[];
  summary: string;
}

export interface ExpertVolunteerPlannerResult {
  volunteerTable: VolunteerTable | null;
  reportContext: string;
  analyzedOptionKeys?: string[];
  rejectedOptionKeys?: string[];
}

@Injectable()
export class ExpertVolunteerPlannerService {
  private readonly logger = new Logger(ExpertVolunteerPlannerService.name);
  private readonly provider: AiProvider;
  private readonly batchSize: number;
  private readonly batchConcurrency: number;
  private readonly plannerPoolLimit: number;
  private readonly plannerPoolMaxLimit: number;
  private readonly agentMaxAttempts: number;
  private readonly batchAgentTimeoutMs: number;
  private readonly plannerAgentTimeoutMs: number;
  private readonly auditAgentTimeoutMs: number;
  private readonly disableAiPlanning: boolean;
  private readonly REGION_PROVINCE_MAP: Record<string, string[]> = {
    '华东': ['上海', '江苏', '浙江', '安徽', '福建', '江西', '山东'],
    '华北': ['北京', '天津', '河北', '山西', '内蒙古'],
    '华南': ['广东', '广西', '海南'],
    '华中': ['河南', '湖北', '湖南'],
    '西南': ['重庆', '四川', '贵州', '云南', '西藏'],
    '西北': ['陕西', '甘肃', '青海', '宁夏', '新疆'],
    '东北': ['辽宁', '吉林', '黑龙江'],
  };
  private readonly LOW_OPPORTUNITY_PROVINCES = new Set([
    '西藏', '青海', '宁夏', '新疆', '甘肃', '内蒙古', '黑龙江', '吉林', '广西', '贵州', '云南',
  ]);

  constructor(
    private readonly prisma: PrismaService,
    private readonly providerFactory: AiProviderFactory,
    private readonly volunteerTableService: VolunteerTableService,
    private readonly configService: ConfigService,
  ) {
    this.provider = this.providerFactory.createVolunteerPlannerProvider();
    this.batchSize = this.getNumberConfig('EXPERT_PLANNER_BATCH_SIZE', 16, 8, 80);
    this.batchConcurrency = this.getNumberConfig('EXPERT_PLANNER_CONCURRENCY', 1, 1, 3);
    this.plannerPoolLimit = this.getNumberConfig('EXPERT_PLANNER_MAIN_POOL_LIMIT', 120, 60, 320);
    this.plannerPoolMaxLimit = Math.max(
      this.plannerPoolLimit,
      this.getNumberConfig('EXPERT_PLANNER_MAIN_POOL_MAX_LIMIT', 180, this.plannerPoolLimit, 320),
    );
    this.agentMaxAttempts = this.getNumberConfig('EXPERT_PLANNER_AGENT_ATTEMPTS', 2, 1, 3);
    this.batchAgentTimeoutMs = this.getNumberConfig('EXPERT_PLANNER_BATCH_TIMEOUT_MS', 150000, 30000, 240000);
    this.plannerAgentTimeoutMs = this.getNumberConfig('EXPERT_PLANNER_MAIN_TIMEOUT_MS', 150000, 30000, 240000);
    this.auditAgentTimeoutMs = this.getNumberConfig('EXPERT_PLANNER_AUDIT_TIMEOUT_MS', 120000, 30000, 240000);
    this.disableAiPlanning = this.getBooleanConfig('EXPERT_PLANNER_DISABLE_AI', false);
  }

  private referenceYearLabel(item: any): string {
    const year = Number(item?.latestYear);
    return Number.isFinite(year) && year >= 2023 && year <= 2025 ? `${year}年参考` : '历史参考';
  }

  private formatCandidateTrack(dto: ExpertReportDto): string {
    return `${dto.province}${normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType)}${dto.subjectType}`;
  }

  async generateExpertVolunteerTable(
    dto: ExpertReportDto,
    enrichedItems: EnrichedRecommendation[],
    progress?: (message: string) => void,
    events?: AgentEventCallback,
  ): Promise<ExpertVolunteerPlannerResult> {
    const policy = getProvincePolicy(dto.province);
    const allocation = calculateVolunteerAllocation(dto.province);
    if (!policy || !allocation || enrichedItems.length === 0) {
      return { volunteerTable: null, reportContext: '' };
    }

    progress?.('🧾 正在读取专业评价和院校评价证据...');
    const candidates = await this.buildCandidateEvidence(dto, enrichedItems);
    if (candidates.length === 0) {
      return { volunteerTable: null, reportContext: '' };
    }

    if (this.disableAiPlanning) {
      progress?.('⚙️ 已启用规则回退模式，跳过多轮 AI 专家调用...');
      const batchAssessments = candidates.map(candidate => this.localAssessment(candidate, dto));
      const plannerResult = this.localPlannerResult(dto, candidates, batchAssessments);
      const auditResult: AuditResult = {
        removeCandidateIds: [],
        warnings: [],
        summary: '',
      };
      const finalSelections = this.buildSelections(dto, candidates, batchAssessments, plannerResult, []);
      const completion = this.buildCompletion(dto, enrichedItems, candidates, batchAssessments, plannerResult, auditResult, finalSelections);
      const volunteerTable = this.volunteerTableService.generateVolunteerTableFromSelections(
        dto.province,
        dto.subjectType,
        dto.rank,
        dto.score,
        dto.subjectScores,
        finalSelections,
        this.cleanUserFacingWarnings([
          ...plannerResult.warnings,
          ...auditResult.warnings,
          ...this.buildRejectedWarnings(dto, plannerResult, candidates),
          ...this.buildSelectedRiskWarnings(dto, candidates, finalSelections),
        ]).slice(0, 12),
        this.buildSummaryPrefix(candidates, plannerResult, auditResult),
        completion,
      );
      return {
        volunteerTable,
        reportContext: this.buildReportContext(dto, candidates, batchAssessments, plannerResult, auditResult, finalSelections),
        analyzedOptionKeys: completion.analyzedOptionKeys,
        rejectedOptionKeys: completion.rejectedOptionKeys,
      };
    }

    progress?.(`🧠 多位子专家正在分批分析 ${candidates.length} 个候选...`);
    events?.({
      type: 'agent_start',
      agent: 'batch-experts',
      message: `子专家开始分析：${enrichedItems.length}个专业，合并为${candidates.length}个候选`,
      payload: { inputOptions: enrichedItems.length, uniqueCandidates: candidates.length },
    });
    const batchAssessments = await this.runBatchExperts(dto, candidates, events);

    progress?.('🧩 主规划专家正在生成志愿表结构...');
    const plannerResult = await this.runPlannerAgent(dto, candidates, batchAssessments, events);

    const initialSelections = this.buildSelections(dto, candidates, batchAssessments, plannerResult, []);

    progress?.('🛡️ 风控专家正在并行复核坑专业、调剂和分区风险...');
    const [globalAuditResult, zoneAuditResult] = await Promise.all([
      this.runAuditAgent(dto, initialSelections, candidates, plannerResult, events),
      this.runZoneAuditAgents(dto, initialSelections, candidates, plannerResult, events),
    ]);
    const auditResult = this.mergeAuditResults(globalAuditResult, zoneAuditResult);
    let finalPlannerResult = plannerResult;
    if (auditResult.removeCandidateIds.length > 0) {
      progress?.('🔁 风控提出剔除项，修订规划专家正在重新补位...');
      finalPlannerResult = await this.runRevisionPlannerAgent(dto, candidates, batchAssessments, plannerResult, auditResult, events);
    }
    const finalSelections = this.buildSelections(
      dto,
      candidates,
      batchAssessments,
      finalPlannerResult,
      auditResult.removeCandidateIds,
    );

    const warnings = [
      ...finalPlannerResult.warnings,
      ...auditResult.warnings,
      ...this.buildRejectedWarnings(dto, finalPlannerResult, candidates),
      ...this.buildSelectedRiskWarnings(dto, candidates, finalSelections),
    ];
    const completion = this.buildCompletion(dto, enrichedItems, candidates, batchAssessments, finalPlannerResult, auditResult, finalSelections);
    if (completion.missing > 0) {
      events?.({
        type: 'supplement_needed',
        agent: 'quality-gate',
        message: `合格候选不足，还缺${completion.missing}个志愿`,
        payload: completion,
      });
    }

    const volunteerTable = this.volunteerTableService.generateVolunteerTableFromSelections(
      dto.province,
      dto.subjectType,
      dto.rank,
      dto.score,
      dto.subjectScores,
      finalSelections,
      this.cleanUserFacingWarnings(warnings).slice(0, 12),
      this.buildSummaryPrefix(candidates, finalPlannerResult, auditResult),
      completion,
    );

    return {
      volunteerTable,
      reportContext: this.buildReportContext(dto, candidates, batchAssessments, finalPlannerResult, auditResult, finalSelections),
      analyzedOptionKeys: completion.analyzedOptionKeys,
      rejectedOptionKeys: completion.rejectedOptionKeys,
    };
  }

  private async buildCandidateEvidence(
    dto: ExpertReportDto,
    enrichedItems: EnrichedRecommendation[],
  ): Promise<CandidateEvidence[]> {
    const selectedKeys = new Set((dto.selectedItems || []).map(item => this.getCandidateKeyForPolicy(dto, item)));
    const deduped = this.dedupeCandidates(enrichedItems, dto);
    const collegeNames = this.uniqueStrings(deduped.map(item => item.collegeName).filter(Boolean));
    const majorNames = this.uniqueStrings(
      deduped.flatMap(item => [
        item.majorName,
        ...(item.majorGroupMajors || []),
      ]).filter(Boolean),
    );
    const majorIds = this.uniqueNumbers(deduped.map(item => item.majorId).filter((id): id is number => Number.isFinite(id)));

    const [majorReviews, collegeReviews, quotes] = await Promise.all([
      this.prisma.majorReview.findMany({
        where: { majorName: { in: majorNames } },
        select: { majorName: true, review: true, tags: true, rating: true, source: true },
        orderBy: [{ rating: 'asc' }, { createdAt: 'desc' }],
        take: 2500,
      }),
      this.prisma.collegeReview.findMany({
        where: { collegeName: { in: collegeNames } },
        select: { collegeName: true, review: true, tags: true, rating: true, source: true },
        orderBy: [{ rating: 'asc' }, { createdAt: 'desc' }],
        take: 1500,
      }),
      this.prisma.zhangxuefengQuote.findMany({
        where: {
          OR: [
            majorIds.length ? { majorId: { in: majorIds } } : undefined,
            collegeNames.length ? { collegeName: { in: collegeNames } } : undefined,
          ].filter(Boolean) as any[],
        },
        select: { majorId: true, collegeName: true, quote: true, evaluation: true, quoteType: true },
        orderBy: { createdAt: 'desc' },
        take: 1500,
      }),
    ]);

    const majorReviewMap = new Map<string, ReviewRecord[]>();
    for (const review of majorReviews) {
      this.pushMap(majorReviewMap, review.majorName, review);
    }

    const collegeReviewMap = new Map<string, ReviewRecord[]>();
    for (const review of collegeReviews) {
      this.pushMap(collegeReviewMap, review.collegeName, review);
    }

    const majorQuoteMap = new Map<number, QuoteRecord[]>();
    const collegeQuoteMap = new Map<string, QuoteRecord[]>();
    for (const quote of quotes) {
      if (quote.majorId) this.pushMap(majorQuoteMap, quote.majorId, quote);
      if (quote.collegeName) this.pushMap(collegeQuoteMap, quote.collegeName, quote);
    }

    return deduped.map((item, index) => {
      const relatedMajorReviews = [
        ...(majorReviewMap.get(item.majorName) || []),
        ...(this.hasAdjustment(dto) ? (item.majorGroupMajors || []).flatMap(major => majorReviewMap.get(major) || []) : []),
      ].slice(0, 8);
      const relatedCollegeReviews = (collegeReviewMap.get(item.collegeName) || []).slice(0, 4);
      const relatedQuotes = [
        ...(item.majorId ? majorQuoteMap.get(item.majorId) || [] : []),
        ...(collegeQuoteMap.get(item.collegeName) || []),
      ].slice(0, 4);

      const selectedByUser = selectedKeys.has(this.getCandidateKeyForPolicy(dto, item));
      const scores = this.scoreCandidate(dto, item, relatedMajorReviews, relatedCollegeReviews, relatedQuotes);
      const id = `C${String(index + 1).padStart(4, '0')}`;

      return {
        id,
        key: this.getCandidateKeyForPolicy(dto, item),
        item,
        selectedByUser,
        ...scores,
        evidenceBrief: this.buildEvidenceBrief(item, scores, relatedMajorReviews, relatedCollegeReviews, relatedQuotes),
        groupRiskBrief: this.buildGroupRiskBrief(dto, item),
      };
    }).sort((a, b) => this.compareCandidatesForFinalOrder(dto, a, b));
  }

  private async runBatchExperts(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    events?: AgentEventCallback,
  ): Promise<BatchAssessment[]> {
    const batches = this.chunk(candidates, this.batchSize);
    this.logger.log(
      `子专家批次: candidates=${candidates.length}, batchSize=${this.batchSize}, batches=${batches.length}, concurrency=${this.batchConcurrency}`,
    );
    const results = await this.runWithConcurrency(batches, this.batchConcurrency, async (batch, index) => {
      const batchNo = index + 1;
      events?.({ type: 'agent_start', agent: 'batch-expert', message: `子专家第${batchNo}/${batches.length}批开始`, payload: { batchNo, totalBatches: batches.length, count: batch.length } });
      const prompt = this.buildBatchPrompt(dto, batch, batchNo, batches.length);
      let reply = '';
      let parsed: BatchAssessment[];
      try {
        reply = await this.callAgentWithRetry(
          'batch-expert',
          [
            { role: 'system', content: this.batchSystemPrompt() },
            { role: 'user', content: prompt },
          ],
          events,
          { batchNo, totalBatches: batches.length },
          this.batchAgentTimeoutMs,
        );
        events?.({ type: 'agent_raw', agent: 'batch-expert', message: `子专家第${batchNo}批原始输出`, payload: { raw: this.truncate(reply, 2000) } });
        parsed = this.parseBatchAssessments(reply, batch, dto);
      } catch (error) {
        this.logger.warn(`子专家第${batchNo}批降级为本地评分: ${error}`);
        parsed = batch.map(candidate => this.localAssessment(candidate, dto));
        events?.({
          type: 'agent_result',
          agent: 'batch-expert',
          message: `子专家第${batchNo}批超时，已用本地评分兜底`,
          payload: { batchNo, totalBatches: batches.length, fallback: true },
        });
      }
      const counts = this.countAssessments(parsed);
      events?.({ type: 'agent_result', agent: 'batch-expert', message: `第${batchNo}批完成：推荐${counts.recommend}，保留${counts.reserve}，拒绝${counts.reject}`, payload: { batchNo, ...counts } });
      return parsed;
    });

    return results.flat();
  }

  private async runPlannerAgent(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
    events?: AgentEventCallback,
  ): Promise<PlannerResult> {
    const prompt = this.buildPlannerPrompt(dto, candidates, assessments);
    events?.({ type: 'agent_start', agent: 'planner', message: '主规划专家开始生成志愿结构' });
    try {
      const { reply, parsed } = await this.callParsedAgentWithRetry(
        'planner',
        [
          { role: 'system', content: this.plannerSystemPrompt() },
          { role: 'user', content: prompt },
        ],
        (value) => this.parsePlannerResult(value),
        events,
        { stage: 'planner' },
        this.plannerAgentTimeoutMs,
      );
      events?.({ type: 'agent_raw', agent: 'planner', message: '主规划专家原始输出', payload: { raw: this.truncate(reply, 2500) } });
      events?.({ type: 'agent_result', agent: 'planner', message: `主规划完成：入选${parsed.entries.length}，拒绝${parsed.rejected.length}`, payload: { entries: parsed.entries.length, rejected: parsed.rejected.length, warnings: parsed.warnings } });
      return parsed;
    } catch (error) {
      this.logger.warn(`主规划专家降级为本地规划: ${error}`);
      const fallback = this.localPlannerResult(dto, candidates, assessments);
      events?.({
        type: 'agent_result',
        agent: 'planner',
        message: '主规划专家超时或输出异常，已启用本地规则兜底',
        payload: { entries: fallback.entries.length, rejected: fallback.rejected.length, fallback: true },
      });
      return fallback;
    }
  }

  private async runAuditAgent(
    dto: ExpertReportDto,
    selections: ExpertVolunteerSelection[],
    candidates: CandidateEvidence[],
    plannerResult: PlannerResult,
    events?: AgentEventCallback,
  ): Promise<AuditResult> {
    const prompt = this.buildAuditPrompt(dto, selections, candidates, plannerResult);
    events?.({ type: 'agent_start', agent: 'audit', message: '风控专家开始复核志愿表' });
    try {
      const { reply, parsed } = await this.callParsedAgentWithRetry(
        'audit',
        [
          { role: 'system', content: this.auditSystemPrompt() },
          { role: 'user', content: prompt },
        ],
        (value) => this.parseAuditResult(value),
        events,
        { stage: 'audit' },
        this.auditAgentTimeoutMs,
      );
      events?.({ type: 'agent_raw', agent: 'audit', message: '风控专家原始输出', payload: { raw: this.truncate(reply, 2000) } });
      events?.({ type: 'agent_result', agent: 'audit', message: `风控完成：剔除${parsed.removeCandidateIds.length}个候选`, payload: parsed });
      return parsed;
    } catch (error) {
      this.logger.warn(`风控专家降级为本地风控: ${error}`);
      const fallback = this.localAuditResult('全局风控专家超时或输出异常，已由本地硬规则继续筛选。');
      events?.({ type: 'agent_result', agent: 'audit', message: '风控专家超时，已启用本地硬规则继续', payload: { fallback: true } });
      return fallback;
    }
  }

  private async runZoneAuditAgents(
    dto: ExpertReportDto,
    selections: ExpertVolunteerSelection[],
    candidates: CandidateEvidence[],
    plannerResult: PlannerResult,
    events?: AgentEventCallback,
  ): Promise<AuditResult> {
    const zoneTypes: VolunteerType[] = ['冲', '稳', '保'];
    const results = await Promise.all(
      zoneTypes.map(async (type) => {
        const zoneSelections = selections.filter(selection => selection.type === type);
        if (zoneSelections.length === 0) {
          return { removeCandidateIds: [], warnings: [], summary: `${type}区无入表项。` };
        }

        const agent = `${type}-zone-audit`;
        const prompt = this.buildZoneAuditPrompt(dto, type, zoneSelections, candidates, plannerResult);
        events?.({ type: 'agent_start', agent, message: `${type}区风控专家开始复核` });
        try {
          const { reply, parsed } = await this.callParsedAgentWithRetry(
            agent,
            [
              { role: 'system', content: this.auditSystemPrompt() },
              { role: 'user', content: prompt },
            ],
            (value) => this.parseAuditResult(value),
            events,
            { stage: agent, zone: type },
            this.auditAgentTimeoutMs,
          );
          events?.({ type: 'agent_raw', agent, message: `${type}区风控专家原始输出`, payload: { raw: this.truncate(reply, 1600) } });
          events?.({ type: 'agent_result', agent, message: `${type}区复核完成：剔除${parsed.removeCandidateIds.length}个候选`, payload: parsed });
          return parsed;
        } catch (error) {
          this.logger.warn(`${type}区风控专家降级为本地风控: ${error}`);
          const fallback = this.localAuditResult(`${type}区风控专家超时或输出异常，已由本地硬规则继续筛选。`);
          events?.({ type: 'agent_result', agent, message: `${type}区风控超时，已启用本地硬规则继续`, payload: { fallback: true } });
          return fallback;
        }
      }),
    );

    return this.mergeAuditResults(...results);
  }

  private mergeAuditResults(...results: AuditResult[]): AuditResult {
    return {
      removeCandidateIds: this.uniqueStrings(results.flatMap(result => result.removeCandidateIds)),
      warnings: this.uniqueStrings(results.flatMap(result => result.warnings)),
      summary: results.map(result => result.summary).filter(Boolean).join('；'),
    };
  }

  private async runRevisionPlannerAgent(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
    plannerResult: PlannerResult,
    auditResult: AuditResult,
    events?: AgentEventCallback,
  ): Promise<PlannerResult> {
    const prompt = this.buildRevisionPlannerPrompt(dto, candidates, assessments, plannerResult, auditResult);
    events?.({ type: 'agent_start', agent: 'revision-planner', message: '修订规划专家开始重新补位' });
    let revised: PlannerResult;
    try {
      const result = await this.callParsedAgentWithRetry(
        'revision-planner',
        [
          { role: 'system', content: this.plannerSystemPrompt() },
          { role: 'user', content: prompt },
        ],
        (value) => this.parsePlannerResult(value),
        events,
        { stage: 'revision-planner' },
        this.plannerAgentTimeoutMs,
      );
      revised = result.parsed;
      events?.({ type: 'agent_raw', agent: 'revision-planner', message: '修订规划专家原始输出', payload: { raw: this.truncate(result.reply, 2500) } });
    } catch (error) {
      this.logger.warn(`修订规划专家降级为本地补位: ${error}`);
      revised = this.localPlannerResult(dto, candidates, assessments);
      events?.({
        type: 'agent_result',
        agent: 'revision-planner',
        message: '修订规划专家超时或输出异常，已启用本地补位',
        payload: { entries: revised.entries.length, rejected: revised.rejected.length, fallback: true },
      });
    }
    const removedIds = new Set(auditResult.removeCandidateIds);
    const sanitizedEntries = (revised.entries.length ? revised.entries : plannerResult.entries)
      .filter(entry => !removedIds.has(entry.candidateId));
    const forcedRejected = auditResult.removeCandidateIds.map(candidateId => ({
      candidateId,
      reason: '风控专家判定该项触发 hard-block，已从修订志愿表移除。',
    }));
    const rejectedMap = new Map<string, string>();
    for (const item of [...plannerResult.rejected, ...revised.rejected, ...forcedRejected]) {
      if (!item.candidateId || rejectedMap.has(item.candidateId)) continue;
      rejectedMap.set(item.candidateId, item.reason);
    }
    const result = {
      entries: sanitizedEntries,
      rejected: [...rejectedMap.entries()].map(([candidateId, reason]) => ({ candidateId, reason })),
      warnings: this.uniqueStrings([
        ...plannerResult.warnings,
        ...revised.warnings,
        `风控剔除后已重新规划补位：${auditResult.removeCandidateIds.join('、')}`,
      ]),
      summary: revised.summary || `风控剔除后已重新规划补位。${plannerResult.summary || ''}`,
    };
    events?.({ type: 'agent_result', agent: 'revision-planner', message: `修订完成：候选${result.entries.length}个`, payload: { entries: result.entries.length, rejected: result.rejected.length } });
    return result;
  }

  private buildSelections(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
    plannerResult: PlannerResult,
    removeCandidateIds: string[],
  ): ExpertVolunteerSelection[] {
    const allocation = calculateVolunteerAllocation(dto.province);
    if (!allocation) return [];

    const candidateMap = new Map(candidates.map(candidate => [candidate.id, candidate]));
    const assessmentMap = new Map(assessments.map(item => [item.candidateId, item]));
    const blocked = this.buildBlockedCandidateIds(dto, candidates, assessments, plannerResult, removeCandidateIds);
    const usedKeys = new Set<string>();
    const selected: ExpertVolunteerSelection[] = [];
    const plannerReasonMap = new Map(plannerResult.entries.map(entry => [entry.candidateId, entry.reason || '按专业质量、录取安全和用户偏好入表。']));
    const counts: Record<VolunteerType, number> = { '冲': 0, '稳': 0, '保': 0 };
    const limits: Record<VolunteerType, number> = {
      '冲': allocation.rush,
      '稳': allocation.stable,
      '保': allocation.safe,
    };

    const addCandidate = (candidate: CandidateEvidence, requestedType?: VolunteerType): boolean => {
      const type = this.getCodeVolunteerType(dto, candidate);
      if (requestedType && type !== requestedType) return false;
      if (!this.canUseCandidate(dto, candidate)) return false;
      if (blocked.has(candidate.id)) return false;
      if (counts[type] >= limits[type]) return false;
      if (usedKeys.has(candidate.key)) return false;
      usedKeys.add(candidate.key);
      counts[type]++;
      const assessment = assessmentMap.get(candidate.id);
      const decision = assessment?.decision === 'recommend' ? 'pass' : assessment?.decision === 'reserve' ? 'warning' : 'pass';
      const riskWarnings = this.uniqueStrings([
        ...(assessment?.riskWarnings || []),
        ...candidate.riskTags,
        ...candidate.auditSignals,
      ]).slice(0, 8);
      selected.push({
        type,
        item: {
          ...(candidate.item as VolunteerCandidate),
          riskLevel: type,
          source: candidate.selectedByUser ? 'user-selected' : 'candidate-pool',
          selectedByUser: candidate.selectedByUser,
          decision,
          riskWarnings,
          selectionBasis: {
            candidateId: candidate.id,
            selectedByUser: candidate.selectedByUser,
            baseScore: candidate.baseScore,
            admissionScore: candidate.admissionScore,
            careerScore: candidate.careerScore,
            groupSafetyScore: candidate.groupSafetyScore,
            collegeScore: candidate.collegeScore,
            preferenceScore: candidate.preferenceScore,
            regionPreferenceStatus: candidate.regionPreferenceStatus,
            plannerReason: plannerReasonMap.get(candidate.id),
            evidenceBrief: candidate.evidenceBrief,
            groupRiskBrief: candidate.groupRiskBrief,
            goodTags: candidate.goodTags,
            riskTags: candidate.riskTags,
            auditSignals: candidate.auditSignals,
          },
        },
      });
      return true;
    };

    for (const entry of plannerResult.entries) {
      const candidate = candidateMap.get(entry.candidateId);
      if (!candidate) continue;
      if (blocked.has(candidate.id)) continue;
      addCandidate(candidate);
    }

    const sortedCandidates = [...candidates].sort((a, b) => this.compareCandidatesForPlannerPool(dto, assessmentMap, a, b));

    for (const type of ['冲', '稳', '保'] as VolunteerType[]) {
      for (const candidate of sortedCandidates) {
        if (counts[type] >= limits[type]) break;
        if (blocked.has(candidate.id)) continue;
        const preferredType = this.getCodeVolunteerType(dto, candidate);
        if (preferredType !== type) continue;
        addCandidate(candidate, type);
      }
      for (const candidate of sortedCandidates) {
        if (counts[type] >= limits[type]) break;
        if (blocked.has(candidate.id)) continue;
        if (this.getCodeVolunteerType(dto, candidate) !== type) continue;
        addCandidate(candidate, type);
      }
    }

    return selected
      .sort((a, b) => compareVolunteerPreference(a.item, b.item, this.buildVolunteerOrderingContext(dto)))
      .slice(0, allocation.total);
  }

  private getCodeVolunteerType(dto: ExpertReportDto, candidate: CandidateEvidence): VolunteerType {
    const level = classifyAdmissionRisk({
      admissionProbability: candidate.item.admissionProbability,
      strictestAdmissionProbability: candidate.item.strictestAdmissionProbability,
      referenceRank: candidate.item.avgRank,
      userRank: dto.rank,
      currentRiskLevel: candidate.item.riskLevel,
    });
    return level === '垫底' ? '保' : level;
  }

  private canUseCandidate(dto: ExpertReportDto, candidate: CandidateEvidence): boolean {
    if (!this.shouldIgnoreAdjustmentRisk(dto) && this.hasSevereGroupRisk(candidate, dto)) return false;
    return isAdmissionRecommendationEligible({
      admissionProbability: candidate.item.admissionProbability,
      strictestAdmissionProbability: candidate.item.strictestAdmissionProbability,
      referenceRank: candidate.item.avgRank,
      userRank: dto.rank,
      currentRiskLevel: candidate.item.riskLevel,
    });
  }

  private buildPlannerPoolPlan(
    dto: ExpertReportDto,
    sortedCandidates: CandidateEvidence[],
    assessmentMap: Map<string, BatchAssessment>,
    context: {
      stage: 'planner' | 'revision-planner';
      removedCandidateIds?: Set<string>;
      originalSelectedIds?: Set<string>;
    },
  ): PlannerPoolPlan {
    const allocation = calculateVolunteerAllocation(dto.province);
    const totalTarget = allocation?.total || 30;
    const targetByType: Record<VolunteerType, number> = {
      '冲': allocation?.rush || 0,
      '稳': allocation?.stable || 0,
      '保': allocation?.safe || 0,
    };
    const baseLimit = Math.min(sortedCandidates.length, this.plannerPoolLimit);
    const maxLimit = Math.min(sortedCandidates.length, this.plannerPoolMaxLimit);
    const basePool = sortedCandidates.slice(0, baseLimit);
    const baseUsable = basePool.filter(candidate => this.isPlannerPoolUsableCandidate(dto, candidate, assessmentMap));
    const baseCounts = this.countPlannerPoolByType(dto, baseUsable);
    const canExpand = maxLimit > baseLimit;
    const reasons: string[] = [];
    let extraNeeded = 0;

    const addPressure = (reason: string, extra: number): void => {
      reasons.push(reason);
      extraNeeded = Math.max(extraNeeded, extra);
    };

    const totalShortage = Math.max(0, totalTarget - baseUsable.length);
    if (totalShortage > 0) {
      addPressure(
        canExpand
          ? `合格候选不足${baseUsable.length}/${totalTarget}`
          : `合格候选不足${baseUsable.length}/${totalTarget}且候选已见底`,
        totalShortage * 6,
      );
    }

    for (const type of ['冲', '稳', '保'] as VolunteerType[]) {
      const target = targetByType[type];
      if (!target) continue;
      const shortage = Math.max(0, target - baseCounts[type]);
      if (shortage > 0) {
        addPressure(
          canExpand
            ? `${type}区候选不足${baseCounts[type]}/${target}`
            : `${type}区候选不足${baseCounts[type]}/${target}且候选已见底`,
          shortage * 8,
        );
      }
    }

    const removedIds = context.removedCandidateIds || new Set<string>();
    const selectedIds = context.originalSelectedIds || new Set<string>();
    const removedSelectedCount = selectedIds.size
      ? [...removedIds].filter(candidateId => selectedIds.has(candidateId)).length
      : removedIds.size;
    const remainingSelected = Math.max(0, selectedIds.size - removedSelectedCount);
    const refillNeed = context.stage === 'revision-planner'
      ? Math.max(0, Math.min(totalTarget, selectedIds.size || totalTarget) - remainingSelected)
      : 0;
    const removalPressureThreshold = Math.max(2, Math.ceil(totalTarget * 0.08));
    if (context.stage === 'revision-planner' && removedIds.size >= removalPressureThreshold) {
      addPressure(`风控剔除较多${removedIds.size}`, Math.min(80, removedIds.size * 10));
    }
    if (refillNeed > 0) {
      addPressure(`风控后需补位${refillNeed}`, refillNeed * 12);
    }

    const limit = reasons.length && canExpand
      ? Math.min(maxLimit, baseLimit + Math.max(24, extraNeeded))
      : baseLimit;
    const pool = sortedCandidates.slice(0, limit);
    const usablePool = pool.filter(candidate => this.isPlannerPoolUsableCandidate(dto, candidate, assessmentMap));

    return {
      pool,
      limit,
      baseLimit,
      maxLimit,
      reasons,
      baseUsableCount: baseUsable.length,
      usableCount: usablePool.length,
      usableByType: this.countPlannerPoolByType(dto, usablePool),
    };
  }

  private isPlannerPoolUsableCandidate(
    dto: ExpertReportDto,
    candidate: CandidateEvidence,
    assessmentMap: Map<string, BatchAssessment>,
  ): boolean {
    if (!this.canUseCandidate(dto, candidate)) return false;
    if (this.shouldLocalRejectCandidate(candidate, dto)) return false;
    if (!this.shouldIgnoreAdjustmentRisk(dto) && this.hasAdjustment(dto) && candidate.groupSafetyScore < 45) return false;
    if (candidate.regionPreferenceStatus === 'mismatch') return false;
    if (candidate.regionPreferenceStatus === 'none' && this.isLowOpportunityLocation(candidate.item)) return false;
    return assessmentMap.get(candidate.id)?.decision !== 'reject';
  }

  private countPlannerPoolByType(dto: ExpertReportDto, candidates: CandidateEvidence[]): Record<VolunteerType, number> {
    const counts: Record<VolunteerType, number> = { '冲': 0, '稳': 0, '保': 0 };
    for (const candidate of candidates) {
      counts[this.getCodeVolunteerType(dto, candidate)]++;
    }
    return counts;
  }

  private logPlannerPoolPlan(label: string, candidateCount: number, plan: PlannerPoolPlan): void {
    const reasons = plan.reasons.length ? plan.reasons.join('；') : 'compact';
    this.logger.log(
      `${label}: candidates=${candidateCount}, pool=${plan.pool.length}, baseLimit=${plan.baseLimit}, maxLimit=${plan.maxLimit}, usable=${plan.usableCount}, usableByType=冲${plan.usableByType['冲']}/稳${plan.usableByType['稳']}/保${plan.usableByType['保']}, dynamic=${reasons}`,
    );
  }

  private compareCandidatesForPlannerPool(
    dto: ExpertReportDto,
    assessmentMap: Map<string, BatchAssessment>,
    a: CandidateEvidence,
    b: CandidateEvidence,
  ): number {
    const bExpert = assessmentMap.get(b.id)?.expertScore ?? b.baseScore;
    const aExpert = assessmentMap.get(a.id)?.expertScore ?? a.baseScore;
    const bOrder = getVolunteerOrderScore(b.item, this.buildVolunteerOrderingContext(dto));
    const aOrder = getVolunteerOrderScore(a.item, this.buildVolunteerOrderingContext(dto));
    const bScore = bOrder.orderScore * 0.7 + bExpert * 0.3;
    const aScore = aOrder.orderScore * 0.7 + aExpert * 0.3;
    if (Math.abs(bScore - aScore) >= 0.01) return bScore - aScore;
    return bOrder.valueScore - aOrder.valueScore;
  }

  private compareCandidatesForFinalOrder(dto: ExpertReportDto, a: CandidateEvidence, b: CandidateEvidence): number {
    return compareVolunteerPreference(a.item, b.item, this.buildVolunteerOrderingContext(dto));
  }

  private buildVolunteerOrderingContext(dto: ExpertReportDto) {
    return {
      userRank: dto.rank,
      subjectType: dto.subjectType,
      targetMajors: dto.preferences?.targetMajors,
      collegePreference: dto.preferences?.collegePreference,
      regionPreference: dto.preferences?.regionPreference,
      familyCondition: dto.preferences?.familyCondition,
    };
  }

  private scoreCandidate(
    dto: ExpertReportDto,
    item: EnrichedRecommendation,
    majorReviews: ReviewRecord[],
    collegeReviews: ReviewRecord[],
    quotes: QuoteRecord[],
  ): Omit<CandidateEvidence, 'id' | 'key' | 'item' | 'selectedByUser' | 'evidenceBrief' | 'groupRiskBrief'> {
    const riskTags: string[] = [];
    const goodTags: string[] = [];

    const admissionScore = item.admissionProbability ?? this.riskLevelAdmissionScore(item.riskLevel);
    const collegeScore = this.collegeScore(item, collegeReviews);
    let preferenceScore = this.preferenceScore(dto, item);
    const majorRisk = assessMajorRisk({
      majorName: item.majorName,
      majorCategory: item.majorCategory,
      majorDesc: item.majorDesc,
      subjectType: dto.subjectType,
      familyCondition: dto.preferences?.familyCondition,
      targetMajors: dto.preferences?.targetMajors,
      admissionProbability: item.admissionProbability,
      selectedByUser: false,
      evidenceTexts: [
        ...majorReviews.map(review => `${review.review} ${this.jsonToText(review.tags)}`),
        ...quotes.map(quote => `${quote.evaluation || ''} ${quote.quote}`),
      ],
    });
    riskTags.push(...majorRisk.tags);
    const { groupSafetyScore, groupRiskTags } = this.groupSafetyScore(dto, item);
    riskTags.push(...groupRiskTags);
    if (item.genderFitEvidence?.level === 'hard-block') {
      riskTags.push('官方性别限制冲突');
    } else if (item.genderFitEvidence?.level === 'caution') {
      riskTags.push('特殊招生/体检性别要求待核验');
    }
    const regionPreferenceStatus = this.getRegionPreferenceStatus(dto, item);
    if (regionPreferenceStatus === 'mismatch') {
      preferenceScore -= 35;
      riskTags.push('不符合地域偏好');
    } else if (regionPreferenceStatus === 'match') {
      preferenceScore += 8;
      goodTags.push('符合地域偏好');
      if (this.isLowOpportunityLocation(item)) {
        riskTags.push('因符合地域偏好保留，需确认城市机会成本');
      }
    } else if (this.isLowOpportunityLocation(item) && !this.hasExplicitRegionPreference(dto)) {
      preferenceScore -= 40;
      riskTags.push('无地域偏好时需复核城市机会成本');
    }

    let careerScore = 62;
    if (item.genderFitEvidence?.level === 'hard-block') careerScore -= 60;
    if (majorRisk.decision === 'block') careerScore -= 38;
    if (majorRisk.decision === 'penalty') careerScore -= 24;
    if (majorRisk.decision === 'warning') careerScore -= 10;
    if (majorRisk.reasons.length) riskTags.push(...majorRisk.reasons.slice(0, 2));
    const auditSignals = this.buildAuditSignals(dto, item, majorRisk, groupSafetyScore, regionPreferenceStatus);
    const combinedText = [
      item.majorName,
      item.majorCategory,
      item.majorDesc,
      ...majorReviews.map(review => `${review.review} ${this.jsonToText(review.tags)}`),
      ...quotes.map(quote => `${quote.evaluation || ''} ${quote.quote}`),
    ].join(' ');

    const severeRiskKeywords = ['天坑', '慎选', '不建议', '房地产', '裁员', '降薪', '强读研', '博士', '低薪', '流水线', '销售', '工厂'];
    const domainRiskKeywords = ['材料', '化学', '环境', '生物', '土木', '建筑', '城乡规划', '风景园林', '测绘', '地质', '采矿', '纺织', '新闻', '传播'];
    const goodKeywords = ['计算机', '软件', '数据', '人工智能', '电气', '电子信息', '通信', '自动化', '口腔', '会计', '审计'];

    for (const keyword of severeRiskKeywords) {
      if (combinedText.includes(keyword)) {
        careerScore -= 8;
        riskTags.push(keyword);
      }
    }
    for (const keyword of domainRiskKeywords) {
      if (combinedText.includes(keyword)) {
        careerScore -= 4;
        riskTags.push(keyword);
      }
    }
    for (const keyword of goodKeywords) {
      if (combinedText.includes(keyword)) {
        careerScore += 5;
        goodTags.push(keyword);
      }
    }

    for (const review of majorReviews.slice(0, 5)) {
      if (review.rating <= 2) careerScore -= 8;
      if (review.rating >= 4) careerScore += 4;
    }

    const officialDataReliability = riskTags.length >= 3 ? '低' : riskTags.length ? '中' : '高';
    const officialEmploymentSignal = this.officialEmploymentSignal(item, officialDataReliability);
    careerScore += officialEmploymentSignal;
    careerScore = this.clamp(careerScore, 0, 100);
    preferenceScore = this.clamp(preferenceScore, 0, 100);

    const baseScore = this.clamp(
      admissionScore * 0.32 +
      careerScore * 0.34 +
      groupSafetyScore * 0.12 +
      collegeScore * 0.14 +
      preferenceScore * 0.08,
      0,
      100,
    );

    return {
      baseScore: Math.round(baseScore),
      admissionScore: Math.round(admissionScore),
      careerScore: Math.round(careerScore),
      groupSafetyScore: Math.round(groupSafetyScore),
      collegeScore: Math.round(collegeScore),
      preferenceScore: Math.round(preferenceScore),
      officialDataReliability,
      regionPreferenceStatus,
      riskTags: this.uniqueStrings(riskTags).slice(0, 8),
      goodTags: this.uniqueStrings(goodTags).slice(0, 6),
      auditSignals: this.uniqueStrings(auditSignals).slice(0, 8),
    };
  }

  private buildAdjustmentInstruction(dto: ExpertReportDto): string {
    if (this.hasAdjustment(dto)) {
      return '调剂风险口径：当前省份存在服从调剂或专业组调剂场景，必须按专业组内最差可接受专业判断 hard-block / warning / pass；专业组调剂风险不得省略。';
    }
    return `调剂风险口径：${dto.province}为无调剂省份，majorGroup 只作为选科组、批次组或数据索引参考；不得输出专业组调剂风险，不得把组内其他专业当成考生可能被调剂录取的专业。`;
  }

  private buildBatchPrompt(
    dto: ExpertReportDto,
    batch: CandidateEvidence[],
    batchNo: number,
    totalBatches: number,
  ): string {
    const examScoreLines = buildExamScoreLines(dto);
    return [
      `考生：${this.formatCandidateTrack(dto)}，位次${dto.rank}，报考层次${dto.applicationLevel || '本科'}。`,
      this.buildCandidateProfilePrompt(dto),
      examScoreLines,
      buildStrictCandidateInstruction(),
      this.buildRegionPreferencePrompt(dto),
      buildVolunteerAuditRiskKnowledge(),
      this.buildAdjustmentInstruction(dto),
      `当前是第${batchNo}/${totalBatches}批候选。请只分析本批候选，不要编造本批没有的 candidateId。`,
      '审核强度：按 hard-block / warning / pass 标准判断。hard-block 候选本批 decision 必须给 reject；普通争议、但有用户偏好或院校城市支撑的，给 reserve 并写 riskWarnings。',
      this.hasAdjustment(dto) ? this.hasAdjustment(dto) ? '就业确定性、职业路径、本科就业质量、行业周期和专业组调剂风险优先于学科基础适配风险；学科基础适配风险只作为 warning 和复核建议，不得单独压过就业路径较好或专业壁垒较强的候选。' : '就业确定性、职业路径、本科就业质量和行业周期优先于学科基础适配风险；当前省份无调剂，不能输出专业组调剂风险。' : '就业确定性、职业路径、本科就业质量和行业周期优先于学科基础适配风险；当前省份无调剂，不能输出专业组调剂风险。',
      '就业率、薪资是弱参考，可能被官方美化；如果就业率、薪资和行业风险、岗位去向、中位数就业质量或外部评价冲突，以行业风险、岗位去向、中位数就业质量和外部评价为准。',
      '输出严格 JSON：{"items":[{"candidateId":"C0001","expertScore":0-100,"decision":"recommend|reserve|reject","typeHint":"冲|稳|保","reasons":["..."],"riskWarnings":["..."]}]}',
      '',
      '候选证据：',
      batch.map(candidate => this.formatCandidateForAgent(candidate, true)).join('\n'),
    ].join('\n');
  }

  private buildPlannerPrompt(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
  ): string {
    const allocation = calculateVolunteerAllocation(dto.province);
    const assessmentMap = new Map(assessments.map(item => [item.candidateId, item]));
    const sorted = [...candidates]
      .filter(candidate => this.canUseCandidate(dto, candidate))
      .sort((a, b) => this.compareCandidatesForPlannerPool(dto, assessmentMap, a, b));
    const poolPlan = this.buildPlannerPoolPlan(dto, sorted, assessmentMap, { stage: 'planner' });
    const plannerPool = poolPlan.pool;
    this.logPlannerPoolPlan('主规划候选池', sorted.length, poolPlan);
    const rejectedSelected = sorted
      .filter(candidate => candidate.selectedByUser && (assessmentMap.get(candidate.id)?.decision === 'reject' || candidate.riskTags.length >= 3))
      .slice(0, 50);

    return [
      `考生：${this.formatCandidateTrack(dto)}，位次${dto.rank}。`,
      this.buildCandidateProfilePrompt(dto),
      buildExamScoreLines(dto),
      `志愿政策：总数${allocation?.total || '-'}，冲${allocation?.rush || 0}、稳${allocation?.stable || 0}、保${allocation?.safe || 0}。`,
      buildStrictCandidateInstruction(),
      this.buildRegionPreferencePrompt(dto),
      buildVolunteerAuditRiskKnowledge(),
      this.buildAdjustmentInstruction(dto),
      '目标：生成最终志愿表候选顺序。必须只引用候选池里的 candidateId，不能编造。',
      'Output rule: return exactly one JSON object only. Do not output Markdown, fenced code, prose, or a top-level array. entries must be an array field on that object.',
      '平行志愿顺序是正式投档检索顺序，不是展示用的冲稳保分区。禁止机械输出“先冲、再稳、再保”。',
      '排序口径：更想去、更值得去、学校/专业明显更好的志愿排前；冲/稳/保只作为风险标签。若稳区学校明显优于冲区学校，稳区可以排在冲区前面。',
      '概率口径：录取概率只用于校准风险角色，不是越高越排前；95%左右但价值较低的保守项应作为兜底靠后。',
      '用户勾选但高风险的专业不要强行入表；需要在 rejected 中说明不建议填入的原因。',
      '规划强度：优先选子专家 recommend 且无明显 hard-block 信号的候选；reserve 可用于补充结构，但不要把 hard-block 或后续无法按同一标准解释的候选放进最终表。',
      dto.forceFill && this.hasAdjustment(dto)
        ? '本次用户开启强行补满：允许保留专业组调剂风险较高但录取趋势尚可的候选作为靠后补位，并必须写清复核事项；仍不得突破官方硬限制、低概率假保底、地域硬冲突、黑名单和重复项。'
        : this.hasAdjustment(dto) ? '如果合格候选不足，允许志愿表保留缺口；专业组不干净时必须先结合近年分数/位次趋势、综合上岸率和最严年概率判断，只有调剂风险叠加录取趋势变差或概率底线不足时才剔除，不要只凭组内专业名直接删。' : '如果合格候选不足，允许志愿表保留缺口；不要为了填满数量选择低概率、假保底或地域不符的候选；当前省份无调剂，不得写专业组调剂风险。',
      this.hasAdjustment(dto) ? '就业确定性、职业路径、本科就业质量、行业周期和专业组调剂风险优先于学科基础适配风险；学科基础适配风险只作为 warning 和复核建议，不得单独压过就业路径较好或专业壁垒较强的候选。' : '就业确定性、职业路径、本科就业质量和行业周期优先于学科基础适配风险；当前省份无调剂，不能输出专业组调剂风险。',
      this.hasAdjustment(dto) ? '就业率、薪资是弱参考，不能压过行业风险、专业组调剂风险、岗位去向、中位数就业质量和外部评价。' : '就业率、薪资是弱参考，不能压过行业风险、岗位去向、中位数就业质量和外部评价；当前省份无调剂。',
      `JSON size limit: entries should be at most ${allocation?.total || 30}; each reason <= 60 Chinese chars; rejected <= 20; warnings <= 8.`,
      'Strict JSON: {"entries":[{"candidateId":"C0001","type":"\u51b2|\u7a33|\u4fdd","reason":"<=60 chars"}],"rejected":[{"candidateId":"C0002","reason":"<=80 chars"}],"warnings":["..."],"summary":"<=80 chars"}',
      '',
      '优先规划候选：',
      plannerPool.map(candidate => {
        const assessment = assessmentMap.get(candidate.id);
        return this.formatCandidateForPlannerPrompt(dto, candidate, assessment);
      }).join('\n'),
      '',
      '用户勾选但高风险/不建议候选：',
      rejectedSelected.map(candidate => this.formatCandidateForAgent(candidate, false)).join('\n') || '无',
    ].join('\n');
  }

  private buildAuditPrompt(
    dto: ExpertReportDto,
    selections: ExpertVolunteerSelection[],
    candidates: CandidateEvidence[],
    plannerResult: PlannerResult,
  ): string {
    const candidateMap = new Map(candidates.map(candidate => [candidate.key, candidate]));
    const selectedLines = selections.map(selection => {
      const candidate = candidateMap.get(this.getCandidateKey(selection.item));
      return candidate
        ? `${selection.type} | ${this.formatCandidateForAgent(candidate, true)}`
        : `${selection.type} | ${selection.item.collegeName} ${selection.item.majorName}`;
    });

    return [
      `考生：${this.formatCandidateTrack(dto)}，位次${dto.rank}。`,
      this.buildCandidateProfilePrompt(dto),
      buildExamScoreLines(dto),
      buildStrictCandidateInstruction(),
      this.buildRegionPreferencePrompt(dto),
      buildVolunteerAuditRiskKnowledge(),
      this.buildAdjustmentInstruction(dto),
      this.hasAdjustment(dto) ? '请作为风控专家复核最终志愿表，重点查专业就业路径、专业组调剂风险、重复风险、假保底和滑档风险。' : '请作为风控专家复核最终志愿表，重点查专业就业路径、重复风险、假保底和滑档风险；当前省份无调剂，不得输出专业组调剂风险。',
      '审核强度：你的任务是前置发现 hard-block。若某候选按统一标准不应入表，应放入 removeCandidateIds。',
      this.hasAdjustment(dto) ? '逐项复核硬要求：必须逐个 candidateId 审视，不要只写总体判断；每个候选都要检查主专业、组内可调剂专业、城市/地域偏好、学费/培养模式、特殊体检政审要求、上岸概率和最严年概率。' : '逐项复核硬要求：必须逐个 candidateId 审视，不要只写总体判断；每个候选都要检查主专业、城市/地域偏好、学费/培养模式、特殊体检政审要求、上岸概率和最严年概率；majorGroup 只作选科组或批次组参考。',
      this.hasAdjustment(dto) ? '专业风险对齐 AI 报告生成专家：最终报告会逐校逐专业说明就业路径、专业组调剂风险和学科基础适配风险，所以风控专家必须先判断每个入表专业是否值得被正式推荐；专业组模式下必须按“专业组调剂后最差可接受专业是否能接受”判断 hard-block / warning / pass，不能只看目标专业好不好。' : '专业风险对齐 AI 报告生成专家：最终报告会逐校逐专业说明就业路径和学科基础适配风险；当前省份无调剂，风控专家不得把同一 majorGroup 内其他专业写成可能调剂专业。',
      this.hasAdjustment(dto) ? '移除与保留边界：低概率叠加专业路径错配、假保底、专业组最差去向不可接受、与用户目标/地域硬约束严重冲突等 hard-block 候选，放入 removeCandidateIds；只是需要家长确认的学费、城市机会、普通行业争议，写入 warnings 并说明保留条件。' : '移除与保留边界：低概率叠加专业路径错配、假保底、与用户目标或地域硬约束严重冲突等 hard-block 候选，放入 removeCandidateIds；只是需要家长确认的学费、城市机会、普通行业争议，写入 warnings 并说明保留条件。',
      '只有当某候选风险明显不适合进入最终表时，才放入 removeCandidateIds；有明确用户偏好或强院校城市支撑的普通争议项，用 warnings，不要滥删。',
      '输出严格 JSON：{"removeCandidateIds":["C0001"],"warnings":["..."],"summary":"..." }',
      '',
      `主规划摘要：${plannerResult.summary}`,
      '',
      '待复核志愿：',
      selectedLines.join('\n'),
    ].join('\n');
  }

  private buildZoneAuditPrompt(
    dto: ExpertReportDto,
    type: VolunteerType,
    selections: ExpertVolunteerSelection[],
    candidates: CandidateEvidence[],
    plannerResult: PlannerResult,
  ): string {
    const candidateMap = new Map(candidates.map(candidate => [candidate.key, candidate]));
    const selectedLines = selections.map(selection => {
      const candidate = candidateMap.get(this.getCandidateKey(selection.item));
      return candidate
        ? `${selection.type} | ${this.formatCandidateForAgent(candidate, true)} | 综合上岸率${candidate.item.admissionProbability ?? '-'}% | 最严年概率${candidate.item.strictestAdmissionProbability ?? '-'}% | ${this.referenceYearLabel(candidate.item)}位次${candidate.item.avgRank || '-'}`
        : `${selection.type} | ${selection.item.collegeName} ${selection.item.majorName}`;
    });
    const hasAdjustment = this.hasAdjustment(dto);
    const focus = type === '保'
      ? hasAdjustment
        ? '保区复核重点：综合上岸率必须>=80%，最严年概率必须>=50%；发现假稳假保、低概率保底、有调剂省份专业组调剂风险，必须放入 removeCandidateIds。'
        : '保区复核重点：综合上岸率必须>=80%，最严年概率必须>=50%；发现假稳假保或低概率保底，必须放入 removeCandidateIds；当前省份无调剂。'
      : type === '稳'
        ? hasAdjustment
          ? '稳区复核重点：综合上岸率应为60%-80%，最严年概率必须>=40%；警惕低概率项伪装成稳、专业组内不适合调剂的专业。'
          : '稳区复核重点：综合上岸率应为60%-80%，最严年概率必须>=40%；警惕低概率项伪装成稳；当前省份无调剂。'
        : hasAdjustment
          ? '冲区复核重点：综合上岸率应为30%-60%，最严年概率必须>=20%；冲刺项可以有风险，但不能出现极端不可达、专业风险过重或专业组调剂明显不适合的候选。'
          : '冲区复核重点：综合上岸率应为30%-60%，最严年概率必须>=20%；冲刺项可以有风险，但不能出现极端不可达或专业风险过重的候选；当前省份无调剂。';

    return [
      `考生：${this.formatCandidateTrack(dto)}，位次${dto.rank}。`,
      this.buildCandidateProfilePrompt(dto),
      buildExamScoreLines(dto),
      buildStrictCandidateInstruction(),
      this.buildRegionPreferencePrompt(dto),
      buildVolunteerAuditRiskKnowledge(),
      this.buildAdjustmentInstruction(dto),
      `你只复核${type}区志愿。${focus}`,
      '审核强度：按 hard-block / warning / pass 判断。hard-block 必须提前移除；warning 写入 warnings。',
      hasAdjustment ? '分区逐项清单：逐个 candidateId 检查“这个分区是否名副其实”。冲区不能用极低概率+高专业风险硬冲；稳区不能把接近冲刺的低概率项伪装成稳；保区必须是真保底，不能有假保底、专业组最差专业不可接受或调剂后明显违背目标。' : '分区逐项清单：逐个 candidateId 检查“这个分区是否名副其实”。冲区不能用极低概率+高专业风险硬冲；稳区不能把接近冲刺的低概率项伪装成稳；保区必须是真保底，不能有假保底；当前省份无调剂。',
      hasAdjustment ? '专业逐项清单：对每个候选的主专业和组内专业逐项看就业路径、深造依赖、本科就业质量、专业组调剂风险、学科基础适配风险、特殊身体条件和政审条件。就业路径较好或专业壁垒较强但学科基础存在短板的候选，写入 warnings；hard-block 必须进入 removeCandidateIds。' : '专业逐项清单：对每个候选的主专业逐项看就业路径、深造依赖、本科就业质量、学科基础适配风险、特殊身体条件和政审条件。就业路径较好或专业壁垒较强但学科基础存在短板的候选，写入 warnings；hard-block 必须进入 removeCandidateIds；当前省份无调剂。',
      hasAdjustment ? '若只是分区标签略偏但候选本身质量可接受，用 warnings 说明应调整排序/分区；若该偏差会造成滑档、假稳假保或专业组调剂不可接受，则移除。' : '若只是分区标签略偏但候选本身质量可接受，用 warnings 说明应调整排序/分区；若该偏差会造成滑档或假稳假保，则移除；当前省份无调剂。',
      '只有当某候选不适合进入该分区或不适合最终表时，才放入 removeCandidateIds；不能编造候选ID。',
      '代码层冲稳保门禁会作为最终裁判，你的职责是提前指出禁入项和风险提示。',
      '输出严格 JSON：{"removeCandidateIds":["C0001"],"warnings":["..."],"summary":"..." }',
      '',
      `主规划摘要：${plannerResult.summary}`,
      '',
      `${type}区待复核志愿：`,
      selectedLines.join('\n'),
    ].join('\n');
  }

  private async callAgentWithRetry(
    agent: string,
    messages: AiMessage[],
    events?: AgentEventCallback,
    payload?: unknown,
    timeoutMs = this.plannerAgentTimeoutMs,
  ): Promise<string> {
    const maxAttempts = this.agentMaxAttempts;
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (attempt > 1) {
          events?.({ type: 'agent_retry', agent, message: this.buildRetryMessage(agent, attempt, payload), payload });
        }
        return await this.withAgentTimeout(this.provider.chat(messages), timeoutMs, agent);
      } catch (error: any) {
        lastError = error;
        const isTimeout = this.isAgentTimeoutError(error);
        this.logger.warn(`${this.agentLabel(agent)}调用失败 attempt=${attempt}/${maxAttempts}: ${error}`);
        if (attempt >= maxAttempts) {
          events?.({ type: 'agent_timeout', agent, message: `${this.agentLabel(agent)}连续${maxAttempts}次失败`, payload: { ...((payload as any) || {}), isTimeout } });
          throw new Error(AI_BUSY_MESSAGE);
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error(AI_BUSY_MESSAGE);
  }

  private async callParsedAgentWithRetry<T>(
    agent: string,
    messages: AiMessage[],
    parse: (reply: string) => T,
    events?: AgentEventCallback,
    payload?: unknown,
    timeoutMs = this.plannerAgentTimeoutMs,
  ): Promise<{ reply: string; parsed: T }> {
    const maxAttempts = this.agentMaxAttempts;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (attempt > 1) {
          events?.({ type: 'agent_retry', agent, message: this.buildRetryMessage(agent, attempt, payload), payload });
        }
        const reply = await this.withAgentTimeout(this.provider.chat(messages), timeoutMs, agent);
        try {
          return { reply, parsed: parse(reply) };
        } catch (parseError) {
          this.logger.warn(`${this.agentLabel(agent)} attempt=${attempt} returned invalid JSON fragment: ${this.truncate(reply, 1000)}`);
          throw parseError;
        }
      } catch (error: any) {
        const message = String(error?.message || error || '');
        const isTimeout = this.isAgentTimeoutError(error);
        const isParseError = message.includes('JSON parse failed') || message.includes('输出格式');
        this.logger.warn(`${this.agentLabel(agent)}调用/解析失败 attempt=${attempt}/${maxAttempts}: ${error}`);
        if (attempt >= maxAttempts) {
          events?.({
            type: 'agent_timeout',
            agent,
            message: isParseError
              ? `${this.agentLabel(agent)}连续${maxAttempts}次输出格式异常`
              : `${this.agentLabel(agent)}连续${maxAttempts}次失败`,
            payload: { ...((payload as any) || {}), isTimeout, isParseError },
          });
          throw new Error(AI_BUSY_MESSAGE);
        }
      }
    }
    throw new Error(AI_BUSY_MESSAGE);
  }

  private async withAgentTimeout<T>(promise: Promise<T>, timeoutMs: number, agent: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const guarded = promise.catch(error => {
      if (timedOut) {
        this.logger.warn(`${this.agentLabel(agent)}迟到响应失败已忽略: ${error}`);
      }
      throw error;
    });
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error(`${this.agentLabel(agent)}响应超时(${Math.round(timeoutMs / 1000)}秒)`));
      }, timeoutMs);
    });

    try {
      return await Promise.race([guarded, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private isAgentTimeoutError(error: unknown): boolean {
    const message = String((error as any)?.message || error || '');
    return message.includes('超时') || (error as any)?.name === 'AbortError';
  }

  private buildRetryMessage(agent: string, attempt: number, payload?: unknown): string {
    const batchNo = (payload as any)?.batchNo;
    const totalBatches = (payload as any)?.totalBatches;
    const prefix = batchNo && totalBatches
      ? `${this.agentLabel(agent)}第${batchNo}/${totalBatches}批`
      : this.agentLabel(agent);
    return `${prefix}第${attempt}次尝试`;
  }

  private agentLabel(agent: string): string {
    const labels: Record<string, string> = {
      'batch-expert': '子专家',
      planner: '主规划专家',
      audit: '风控专家',
      '冲-zone-audit': '冲区风控专家',
      '稳-zone-audit': '稳区风控专家',
      '保-zone-audit': '保区风控专家',
      'revision-planner': '修订规划专家',
      'report-writer': '报告撰写专家',
    };
    return labels[agent] || agent;
  }

  private buildBlockedCandidateIds(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
    plannerResult: PlannerResult,
    removeCandidateIds: string[],
  ): Set<string> {
    const blocked = new Set(removeCandidateIds);
    const rejected = new Set(plannerResult.rejected.map(item => item.candidateId));
    for (const id of rejected) blocked.add(id);
    const assessmentMap = new Map(assessments.map(item => [item.candidateId, item]));
    for (const candidate of candidates) {
      const assessment = assessmentMap.get(candidate.id);
      if (assessment?.decision === 'reject') blocked.add(candidate.id);
      if (!this.shouldIgnoreAdjustmentRisk(dto) && this.hasAdjustment(dto) && candidate.groupSafetyScore < 45) blocked.add(candidate.id);
      if (this.shouldLocalRejectCandidate(candidate, dto)) blocked.add(candidate.id);
      if (candidate.regionPreferenceStatus === 'mismatch') blocked.add(candidate.id);
      if (candidate.regionPreferenceStatus === 'none' && this.isLowOpportunityLocation(candidate.item)) blocked.add(candidate.id);
      if (!isAdmissionRecommendationEligible({
        admissionProbability: candidate.item.admissionProbability,
        strictestAdmissionProbability: candidate.item.strictestAdmissionProbability,
        referenceRank: candidate.item.avgRank,
        currentRiskLevel: candidate.item.riskLevel,
      })) {
        blocked.add(candidate.id);
      }
    }
    return blocked;
  }

  private buildCompletion(
    dto: ExpertReportDto,
    enrichedItems: EnrichedRecommendation[],
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
    plannerResult: PlannerResult,
    auditResult: AuditResult,
    selections: ExpertVolunteerSelection[],
  ): NonNullable<VolunteerTable['completion']> {
    const allocation = calculateVolunteerAllocation(dto.province);
    const counts = {
      rush: selections.filter(item => item.type === '冲').length,
      stable: selections.filter(item => item.type === '稳').length,
      safe: selections.filter(item => item.type === '保').length,
    };
    const blocked = this.buildBlockedCandidateIds(dto, candidates, assessments, plannerResult, auditResult.removeCandidateIds);
    const blockedReasons = this.buildBlockedReasonSummaries(dto, candidates, assessments, plannerResult, auditResult, blocked);
    const analyzedOptionKeys = candidates.map(candidate => this.getOptionKey(dto, candidate.item));
    const rejectedOptionKeys = candidates
      .filter(candidate => blocked.has(candidate.id))
      .map(candidate => this.getOptionKey(dto, candidate.item));

    return {
      required: allocation?.total || selections.length,
      actual: selections.length,
      missing: Math.max(0, (allocation?.total || 0) - selections.length),
      missingByType: {
        rush: Math.max(0, (allocation?.rush || 0) - counts.rush),
        stable: Math.max(0, (allocation?.stable || 0) - counts.stable),
        safe: Math.max(0, (allocation?.safe || 0) - counts.safe),
      },
      inputOptions: enrichedItems.length,
      uniqueCandidates: candidates.length,
      rejectedCount: blocked.size,
      blockedReasons,
      analyzedOptionKeys,
      rejectedOptionKeys,
    };
  }

  private buildBlockedReasonSummaries(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
    plannerResult: PlannerResult,
    auditResult: AuditResult,
    blocked: Set<string>,
  ): string[] {
    const assessmentMap = new Map(assessments.map(item => [item.candidateId, item]));
    const plannerRejected = new Map(plannerResult.rejected.map(item => [item.candidateId, item.reason]));
    return candidates
      .filter(candidate => blocked.has(candidate.id))
      .slice(0, 12)
      .map(candidate => {
        const reasons = [
          assessmentMap.get(candidate.id)?.decision === 'reject' ? '子专家拒绝' : '',
          plannerRejected.get(candidate.id) ? `主规划拒绝：${plannerRejected.get(candidate.id)}` : '',
          auditResult.removeCandidateIds.includes(candidate.id) ? '风控剔除' : '',
          !this.shouldIgnoreAdjustmentRisk(dto) && this.hasAdjustment(dto) && candidate.groupSafetyScore < 45 ? '专业组风险过高' : '',
          candidate.regionPreferenceStatus === 'mismatch' ? '不符合地域偏好' : '',
          candidate.auditSignals.length ? `hard-block信号：${candidate.auditSignals.slice(0, 3).join('、')}` : '',
          candidate.riskTags.length ? `风险：${candidate.riskTags.slice(0, 3).join('、')}` : '',
        ].filter(Boolean);
        return `${candidate.item.collegeName}-${this.hasAdjustment(dto) ? (candidate.item.majorGroup || candidate.item.majorName) : (candidate.item.majorName || candidate.item.majorGroup)}：${reasons.join('；')}`;
      });
  }

  private countAssessments(items: BatchAssessment[]): Record<BatchDecision, number> {
    return items.reduce((acc, item) => {
      acc[item.decision] += 1;
      return acc;
    }, { recommend: 0, reserve: 0, reject: 0 } as Record<BatchDecision, number>);
  }

  private getOptionKey(dto: ExpertReportDto, item: { collegeName: string; majorName?: string; majorGroup?: string }): string {
    return [
      dto.province,
      dto.subjectType,
      dto.applicationLevel || '',
      item.collegeName,
      this.hasAdjustment(dto) ? (item.majorGroup || item.majorName || '') : (item.majorName || item.majorGroup || ''),
    ].map(value => String(value || '').trim()).join('|');
  }

  private buildRevisionPlannerPrompt(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
    plannerResult: PlannerResult,
    auditResult: AuditResult,
  ): string {
    const allocation = calculateVolunteerAllocation(dto.province);
    const assessmentMap = new Map(assessments.map(item => [item.candidateId, item]));
    const removed = new Set(auditResult.removeCandidateIds);
    const originalSelected = new Set(plannerResult.entries.map(entry => entry.candidateId));
    const sortedCandidates = [...candidates]
      .filter(candidate => !removed.has(candidate.id) && this.canUseCandidate(dto, candidate))
      .sort((a, b) => this.compareCandidatesForPlannerPool(dto, assessmentMap, a, b));
    const poolPlan = this.buildPlannerPoolPlan(dto, sortedCandidates, assessmentMap, {
      stage: 'revision-planner',
      removedCandidateIds: removed,
      originalSelectedIds: originalSelected,
    });
    const refillPool = poolPlan.pool;
    this.logPlannerPoolPlan('修订规划候选池', sortedCandidates.length, poolPlan);

    return [
      `考生：${this.formatCandidateTrack(dto)}，位次${dto.rank}。`,
      this.buildCandidateProfilePrompt(dto),
      buildExamScoreLines(dto),
      `志愿政策：总数${allocation?.total || '-'}，冲${allocation?.rush || 0}、稳${allocation?.stable || 0}、保${allocation?.safe || 0}。`,
      buildStrictCandidateInstruction(),
      this.buildRegionPreferencePrompt(dto),
      buildVolunteerAuditRiskKnowledge(),
      this.buildAdjustmentInstruction(dto),
      '风控专家已经要求移除部分候选。请在不使用 removeCandidateIds 的前提下重新输出 entries，数量以合格候选为前提。',
      this.hasAdjustment(dto) ? '必须只引用候选池里的 candidateId，不能编造；不要再选风控移除项；不要为了填满数量选择低概率、假保底、地域不符或有调剂省份专业组风险过高的候选。' : '必须只引用候选池里的 candidateId，不能编造；不要再选风控移除项；不要为了填满数量选择低概率、假保底或地域不符的候选；当前省份无调剂。',
      '最终 entries 顺序必须按真实填报偏好排序：高价值稳志愿可以排在低价值冲志愿前面；不要机械按冲稳保分组。',
      '修订补位要求：不要补入同类问题项。凡是 hard-block 信号明确的候选，即使能凑数量也不要入表；宁可保留缺口或用更稳分区候选兜底。',
      '修订不是改写摘要：必须真正重排 entries。原入表中未被风控移除且无同类红灯的候选可以保留；被风控移除的候选必须出现在 rejected 或 summary 中说明移除原因；新增补位必须说明它为什么比被移除项更安全。',
      this.hasAdjustment(dto) ? '补位前自检：每个最终 entries 的 reason 都要同时覆盖录取安全、专业/专业组风险、城市或地域匹配、保留理由。凡是 hard-block 候选，不得进入 entries。' : '补位前自检：每个最终 entries 的 reason 都要同时覆盖录取安全、专业风险、城市或地域匹配、保留理由。凡是 hard-block 候选，不得进入 entries；当前省份无调剂。',
      this.hasAdjustment(dto) ? '剩余风险处理：如果最终表仍保留有学费高、城市弱、行业争议、调剂边界等可接受风险，必须写入 warnings，方便最终报告逐校解释；如果风险不可接受，宁可缺口，不要凑数。' : '剩余风险处理：如果最终表仍保留有学费高、城市弱、行业争议等可接受风险，必须写入 warnings，方便最终报告逐校解释；如果风险不可接受，宁可缺口，不要凑数；当前省份无调剂。',
      'Output rule: return exactly one JSON object only. Do not output Markdown, fenced code, prose, or a top-level array. entries must be an array field on that object.',
      `JSON size limit: entries should be at most ${allocation?.total || 30}; each reason <= 60 Chinese chars; rejected <= 20; warnings <= 8.`,
      'Strict JSON: {"entries":[{"candidateId":"C0001","type":"\u51b2|\u7a33|\u4fdd","reason":"<=60 chars"}],"rejected":[{"candidateId":"C0002","reason":"<=80 chars"}],"warnings":["..."],"summary":"<=80 chars"}',
      '',
      `原主规划摘要：${plannerResult.summary || '无'}`,
      `风控移除项：${auditResult.removeCandidateIds.join('、') || '无'}`,
      `风控摘要：${auditResult.summary || '无'}`,
      '',
      '原入表候选：',
      plannerResult.entries.map(entry => {
        const candidate = candidates.find(item => item.id === entry.candidateId);
        return candidate ? `${entry.type} | ${this.formatCandidateForAgent(candidate, false)}` : `${entry.type} | ${entry.candidateId}`;
      }).join('\n') || '无',
      '',
      '可补位候选池：',
      refillPool.map(candidate => {
        const assessment = assessmentMap.get(candidate.id);
        const selectedMark = originalSelected.has(candidate.id) ? '原已入表' : '可补位';
        return this.formatCandidateForPlannerPrompt(dto, candidate, assessment, selectedMark);
      }).join('\n'),
    ].join('\n');
  }

  private batchSystemPrompt(): string {
    return `你是高考志愿专业风险子专家。你只负责当前批次，基于证据给出职业风险、调剂政策边界和推荐价值判断。你的审核力度必须遵循 hard-block / warning / pass：hard-block 候选要提前 reject。必须输出严格JSON。\n${buildStrictExpertStandardPrompt()}\n${buildVolunteerAuditRiskKnowledge()}`;
  }

  private plannerSystemPrompt(): string {
    return `你是高考志愿表主规划/修订专家。你要综合子专家结论，生成结构合理、专业质量优先、无重复的志愿表候选JSON。平行志愿顺序是投档检索顺序，不是冲稳保展示分区；更想去、学校和专业更好的志愿应排前，冲稳保只作风险标签。不要为了填满数量牺牲专业质量；修订时必须真正剔除风控红灯项，并用更安全候选补位或保留缺口。每个入表理由都要能支撑最终报告逐校逐专业解释。必须输出严格JSON。\n${buildStrictExpertStandardPrompt()}\n${buildVolunteerAuditRiskKnowledge()}`;
  }

  private auditSystemPrompt(): string {
    return `你是高考志愿风控审稿专家。你复核最终志愿表，找出专业就业路径风险、有调剂省份的专业组调剂风险、假稳假保和滑档风险。你的标准必须是 hard-block / warning / pass：hard-block 提前放入 removeCandidateIds；可接受但必须提醒家长确认的 warning 写入 warnings。必须逐个候选、逐个专业/专业组审视，并输出严格JSON。\n${buildStrictExpertStandardPrompt()}\n${buildVolunteerAuditRiskKnowledge()}`;
  }

  private parseBatchAssessments(reply: string, batch: CandidateEvidence[], dto?: ExpertReportDto): BatchAssessment[] {
    const parsed = this.extractJson(reply) as { items?: unknown[] } | null;
    const validIds = new Set(batch.map(candidate => candidate.id));
    if (!parsed || !Array.isArray(parsed.items)) {
      return batch.map(candidate => this.localAssessment(candidate, dto));
    }

    const mapped = new Map<string, BatchAssessment>();
    for (const raw of parsed.items) {
      const item = raw as Record<string, unknown>;
      const candidateId = String(item.candidateId || '');
      if (!validIds.has(candidateId)) continue;
      mapped.set(candidateId, {
        candidateId,
        expertScore: this.clamp(Number(item.expertScore || 0), 0, 100),
        decision: this.normalizeDecision(String(item.decision || 'reserve')),
        typeHint: this.normalizeVolunteerType(String(item.typeHint || '')),
        reasons: this.toStringArray(item.reasons).slice(0, 3),
        riskWarnings: this.toStringArray(item.riskWarnings).slice(0, 3),
      });
    }

    return batch.map(candidate => mapped.get(candidate.id) || this.localAssessment(candidate, dto));
  }

  private parsePlannerResult(reply: string): PlannerResult {
    const parsed = this.extractJson(reply) as Record<string, unknown> | unknown[] | null;
    if (!parsed) throw new Error('planner JSON parse failed');

    const entryArray = this.findPlannerEntryArray(parsed);
    const entries = this.normalizePlannerEntries(
      entryArray.length > 1 ? entryArray : this.extractPlannerEntryObjects(reply),
    );

    if (entries.length === 0) {
      throw new Error('planner JSON parse failed: empty entries');
    }

    const parsedObject = parsed && !Array.isArray(parsed) && typeof parsed === 'object'
      ? parsed as Record<string, unknown>
      : {};

    return {
      entries,
      rejected: this.normalizePlannerRejected(parsedObject.rejected).slice(0, 30),
      warnings: this.toStringArray(parsedObject.warnings).slice(0, 12),
      summary: typeof parsedObject.summary === 'string' ? this.truncate(parsedObject.summary, 220) : '',
    };
  }

  private findPlannerEntryArray(value: unknown): unknown[] {
    if (Array.isArray(value)) {
      if (value.some(item => this.isPlannerEntryLike(item))) return value;
      for (const item of value) {
        const nested = this.findPlannerEntryArray(item);
        if (nested.length) return nested;
      }
      return [];
    }
    if (!value || typeof value !== 'object') return [];

    const object = value as Record<string, unknown>;
    if (this.isPlannerEntryLike(object)) return [object];
    for (const key of ['entries', 'items', 'selected', 'selections', 'volunteers', 'volunteerTable', 'result', 'data']) {
      const nested = this.findPlannerEntryArray(object[key]);
      if (nested.length) return nested;
    }
    for (const nestedValue of Object.values(object)) {
      const nested = this.findPlannerEntryArray(nestedValue);
      if (nested.length) return nested;
    }
    return [];
  }

  private extractPlannerEntryObjects(reply: string): unknown[] {
    const entries: unknown[] = [];
    for (const candidate of this.extractJsonObjectCandidates(reply)) {
      for (const attempt of [candidate, candidate.replace(/,\s*([}\]])/g, '$1')]) {
        try {
          const parsed = JSON.parse(attempt);
          const found = this.findPlannerEntryArray(parsed);
          if (found.length) entries.push(...found);
          break;
        } catch {
          // Try the next normalized variant.
        }
      }
    }
    return entries;
  }

  private normalizePlannerEntries(rawEntries: unknown[]): PlannerEntry[] {
    const result: PlannerEntry[] = [];
    const seen = new Set<string>();
    for (const raw of rawEntries) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const candidateId = String(item.candidateId || item.id || item.code || '').trim();
      if (!candidateId || seen.has(candidateId)) continue;
      seen.add(candidateId);
      const reasonText = this.jsonToText(item.reason || item.reasons || item.explanation || item.selectionBasis);
      result.push({
        candidateId,
        type: this.normalizeVolunteerType(String(item.type || item.riskLevel || item.typeHint || '\u7a33')),
        reason: reasonText ? this.truncate(reasonText, 120) : undefined,
      });
    }
    return result;
  }

  private normalizePlannerRejected(value: unknown): Array<{ candidateId: string; reason: string }> {
    if (!Array.isArray(value)) return [];
    return value.map(raw => {
      const item = raw as Record<string, unknown>;
      const reason = this.jsonToText(item.reason || item.reasons || item.explanation);
      return {
        candidateId: String(item.candidateId || item.id || '').trim(),
        reason: reason ? this.truncate(reason, 160) : '',
      };
    }).filter(item => item.candidateId && item.reason);
  }

  private isPlannerEntryLike(value: unknown): boolean {
    if (!value || typeof value !== 'object') return false;
    const item = value as Record<string, unknown>;
    const candidateId = String(item.candidateId || item.id || item.code || '').trim();
    return Boolean(candidateId && (item.type || item.riskLevel || item.typeHint || item.reason || item.reasons));
  }

  private parseAuditResult(reply: string): AuditResult {
    const parsed = this.extractJson(reply) as Record<string, unknown> | null;
    if (!parsed) return { removeCandidateIds: [], warnings: [], summary: '' };
    return {
      removeCandidateIds: this.toStringArray(parsed.removeCandidateIds),
      warnings: this.toStringArray(parsed.warnings),
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
    };
  }

  private localAuditResult(message: string): AuditResult {
    return {
      removeCandidateIds: [],
      warnings: [],
      summary: '',
    };
  }

  private localAssessment(candidate: CandidateEvidence, dto?: ExpertReportDto): BatchAssessment {
    const decision: BatchDecision = candidate.regionPreferenceStatus === 'mismatch' || (!this.shouldIgnoreAdjustmentRisk(dto) && this.hasSevereGroupRisk(candidate, dto))
      ? 'reject'
      : candidate.baseScore >= 72
      ? 'recommend'
      : this.shouldLocalRejectCandidate(candidate, dto) || candidate.baseScore < 45
        ? 'reject'
        : 'reserve';
    return {
      candidateId: candidate.id,
      expertScore: candidate.baseScore,
      decision,
      typeHint: this.normalizeVolunteerType(candidate.item.riskLevel),
      reasons: [
        `本地综合分${candidate.baseScore}`,
        candidate.goodTags.length ? `优势：${candidate.goodTags.join('、')}` : '无明显专业优势标签',
        candidate.auditSignals.length ? `hard-block信号：${candidate.auditSignals.slice(0, 2).join('、')}` : '',
      ].filter(Boolean),
      riskWarnings: candidate.riskTags.slice(0, 3),
    };
  }

  private localPlannerResult(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
  ): PlannerResult {
    const allocation = calculateVolunteerAllocation(dto.province);
    const assessmentMap = new Map(assessments.map(item => [item.candidateId, item]));
    const sorted = [...candidates].sort((a, b) => this.compareCandidatesForPlannerPool(dto, assessmentMap, a, b));
    const entries = sorted.slice(0, allocation?.total || 30).map(candidate => ({
      candidateId: candidate.id,
      type: assessmentMap.get(candidate.id)?.typeHint || this.normalizeVolunteerType(candidate.item.riskLevel),
      reason: this.hasAdjustment(dto) ? '按真实填报偏好、专业质量、院校价值、录取概率校准和专业组安全性排序入选。' : '按真实填报偏好、专业质量、院校价值和录取概率校准排序入选；该省不存在专业组调剂风险。',
    }));
    const rejected = sorted
      .filter(candidate => candidate.selectedByUser && this.shouldLocalRejectCandidate(candidate, dto))
      .slice(0, 30)
      .map(candidate => ({ candidateId: candidate.id, reason: `hard-block信号：${candidate.auditSignals.join('、') || candidate.riskTags.join('、')}` }));

    return {
      entries,
      rejected,
      warnings: ['部分候选由确定性规则完成排序，请重点核对提示级风险。'],
      summary: this.hasAdjustment(dto) ? '系统按真实填报偏好、专业质量、院校价值、录取概率校准和专业组安全性完成志愿排序。' : '系统按真实填报偏好、专业质量、院校价值和录取概率校准完成志愿排序；该省不存在专业组调剂风险。',
    };
  }

  private buildEvidenceBrief(
    item: EnrichedRecommendation,
    scores: Omit<CandidateEvidence, 'id' | 'key' | 'item' | 'selectedByUser' | 'evidenceBrief' | 'groupRiskBrief'>,
    majorReviews: ReviewRecord[],
    collegeReviews: ReviewRecord[],
    quotes: QuoteRecord[],
  ): string {
    const parts = [
      `录取：${item.riskLevel}，${this.referenceYearLabel(item)}位次${item.avgRank || '-'}，综合上岸率${item.admissionProbability ?? '-'}%，最严年概率${item.strictestAdmissionProbability ?? '-'}%`,
      `院校：${item.collegeLevel || ''}${item.is985 ? ' 985' : ''}${item.is211 ? ' 211' : ''}${item.isDoubleFirstClass ? ' 双一流' : ''}${item.collegeNature ? ` ${item.collegeNature}` : ''}`,
      `官方就业数据可信度${scores.officialDataReliability}，就业率${item.employmentRate ?? '-'}，薪资${item.averageSalary ?? '-'}`,
      this.buildAdmissionTipText(item),
      scores.auditSignals.length ? `hard-block/warning线索：${scores.auditSignals.join('、')}` : '',
      scores.riskTags.length ? `风险标签：${scores.riskTags.join('、')}` : '',
      scores.goodTags.length ? `优势标签：${scores.goodTags.join('、')}` : '',
      majorReviews[0] ? `专业评价：${this.truncate(majorReviews[0].review, 90)}` : '',
      collegeReviews[0] ? `院校评价：${this.truncate(collegeReviews[0].review, 70)}` : '',
      quotes[0] ? `外部语录：${this.truncate(quotes[0].evaluation || quotes[0].quote, 70)}` : '',
    ].filter(Boolean);
    return parts.join('；');
  }

  private buildGroupRiskBrief(dto: ExpertReportDto, item: EnrichedRecommendation): string | undefined {
    if (!this.hasAdjustment(dto)) return item.majorGroup ? `专业组${item.majorGroup}仅作为选科组或批次组参考；${dto.province}不存在专业组调剂风险，不能把组内其他专业当成可能调剂专业。` : undefined;
    if (!item.majorGroup || !item.majorGroupMajors?.length) return undefined;
    const risky = item.majorGroupMajors.filter(major => this.majorNameRiskScore(major) >= 8);
    if (!risky.length) return `专业组${item.majorGroup}共${item.majorGroupMajors.length}个专业，未发现明显高风险专业名。`;
    return `专业组${item.majorGroup}共${item.majorGroupMajors.length}个专业，高风险专业名${risky.slice(0, 8).join('、')}`;
  }

  private buildAdmissionTipText(item: EnrichedRecommendation): string {
    return [
      item.advisoryNote ? `建议提示：${item.advisoryNote}` : '',
      item.heightRequirement ? `身高/体格：${item.heightRequirement}` : '',
      item.colorVisionRequirement ? `色觉：${item.colorVisionRequirement}` : '',
      item.physicalExamTip ? `体检/政审/面试：${item.physicalExamTip}` : '',
      item.admissionRemark ? `原始备注：${item.admissionRemark}` : '',
    ].filter(Boolean).join('；');
  }

  private buildAuditSignals(
    dto: ExpertReportDto,
    item: EnrichedRecommendation,
    majorRisk: ReturnType<typeof assessMajorRisk>,
    groupSafetyScore: number,
    regionPreferenceStatus: RegionPreferenceStatus,
  ): string[] {
    const signals: string[] = [];
    const probability = this.toFiniteNumber(item.admissionProbability);
    const strictestProbability = this.toFiniteNumber(item.strictestAdmissionProbability);
    const hasTargetMajor = majorRisk.targetMatched || this.matchesTargetMajor(dto, item.majorName);

    if (majorRisk.decision === 'block') {
      signals.push(`专业hard-block：${majorRisk.category}`);
    } else if (majorRisk.decision === 'penalty') {
      signals.push(`专业强风险：${majorRisk.category}`);
    }

    if (item.genderFitEvidence?.level === 'hard-block') {
      signals.push('官方性别限制冲突，必须移除或拒绝入表');
    } else if (item.genderFitEvidence?.level === 'caution') {
      signals.push('特殊招生/体检/政审要求待官方核验');
    }

    if (this.isPhysicsSubjectText(dto.subjectType) && this.isHumanitiesPathMajor(item.majorName) && !hasTargetMajor) {
      signals.push('学科基础适配风险：物理类考生自动冲偏文/考公路径，必须先复核就业路径和考生明确偏好');
    }

    if (probability !== undefined && probability < 50 && majorRisk.decision !== 'allow' && !hasTargetMajor) {
      signals.push('低上岸率叠加专业路径风险');
    }

    if (strictestProbability !== undefined && strictestProbability < 30 && majorRisk.decision !== 'allow') {
      signals.push('最严年概率偏低且专业风险不低');
    }

    if (this.hasAdjustment(dto) && groupSafetyScore < 55) {
      signals.push('专业组调剂风险接近不可接受');
    }

    if (regionPreferenceStatus === 'mismatch') {
      signals.push('与用户地域偏好冲突');
    }

    if (regionPreferenceStatus === 'none' && this.isLowOpportunityLocation(item)) {
      signals.push('无地域偏好时需复核城市机会成本');
    }

    if (hasTargetMajor && signals.length > 0) {
      signals.push('因用户目标专业可考虑保留但必须提示风险');
    }

    return this.uniqueStrings(signals);
  }

  private shouldLocalRejectCandidate(candidate: CandidateEvidence, dto?: ExpertReportDto): boolean {
    if (candidate.regionPreferenceStatus === 'mismatch') return true;
    if (!this.shouldIgnoreAdjustmentRisk(dto) && this.hasAdjustment(dto) && candidate.groupSafetyScore < 45) return true;
    const redSignalCount = candidate.auditSignals.filter(signal =>
      /红灯|低上岸率|最严年概率|调剂风险接近不可接受|地域偏好冲突/.test(signal),
    ).length;
    return redSignalCount >= 2 && candidate.careerScore < 50;
  }

  private matchesTargetMajor(dto: ExpertReportDto, majorName?: string): boolean {
    const major = String(majorName || '').trim();
    if (!major) return false;
    return (dto.preferences?.targetMajors || [])
      .map(value => String(value || '').trim())
      .filter(Boolean)
      .some(target => major.includes(target) || target.includes(major));
  }

  private isPhysicsSubjectText(subjectType?: string): boolean {
    const text = String(subjectType || '');
    return text.includes('物理') || text.includes('理科');
  }

  private isHumanitiesPathMajor(majorName?: string): boolean {
    const major = String(majorName || '').trim();
    return /思想政治教育|小学教育|学前教育|特殊教育|教育学|汉语言文学|历史学|哲学|社会学|政治学|行政管理/.test(major)
      && !/数学|物理|化学|计算机|教育技术|科学教育/.test(major);
  }

  private formatCandidateForAgent(candidate: CandidateEvidence, includeEvidence: boolean): string {
    const item = candidate.item;
    const noAdjustmentGroup = Boolean(candidate.groupRiskBrief?.includes('不存在专业组调剂风险'));
    const groupText = item.majorGroup
      ? noAdjustmentGroup
        ? ` | 选科/批次组${item.majorGroup}${item.majorGroupName ? `(${item.majorGroupName})` : ''} | 无专业组调剂风险`
        : ` | 专业组${item.majorGroup}${item.majorGroupName ? `(${item.majorGroupName})` : ''} | 组内:${(item.majorGroupMajors || []).slice(0, 12).join('、')}`
      : '';
    const locationText = item.collegeProvince || item.collegeCity
      ? ` | 地域:${[item.collegeProvince, item.collegeCity].filter(Boolean).join('/')}`
      : '';
    const regionPreferenceText = candidate.regionPreferenceStatus === 'match'
      ? ' | 地域偏好:符合'
      : candidate.regionPreferenceStatus === 'mismatch'
        ? ' | 地域偏好:不符合'
        : candidate.regionPreferenceStatus === 'unknown'
          ? ' | 地域偏好:未知'
        : '';
    const genderFitText = item.genderFitEvidence
      ? ` | 性别/特殊要求:${item.genderFitEvidence.label}-${item.genderFitEvidence.reason}`
      : '';
    return [
      `${candidate.id} | ${candidate.selectedByUser ? '用户勾选' : '系统补充'} | ${item.collegeName} - ${item.majorName}${groupText}${locationText}${regionPreferenceText}${genderFitText}`,
      noAdjustmentGroup ? `分数:综合${candidate.baseScore}/录取${candidate.admissionScore}/职业${candidate.careerScore}/院校${candidate.collegeScore}` : `分数:综合${candidate.baseScore}/录取${candidate.admissionScore}/职业${candidate.careerScore}/组安全${candidate.groupSafetyScore}/院校${candidate.collegeScore}`,
      `风险:${candidate.riskTags.join('、') || '无明显'} | 优势:${candidate.goodTags.join('、') || '无明显'}`,
      this.buildAdmissionTipText(item) ? `报考提示:${this.buildAdmissionTipText(item)}` : '',
      candidate.auditSignals.length ? `hard-block/warning线索:${candidate.auditSignals.join('、')}` : '',
      includeEvidence ? `证据:${candidate.evidenceBrief}${candidate.groupRiskBrief ? `；${candidate.groupRiskBrief}` : ''}` : '',
    ].filter(Boolean).join(' | ');
  }

  private formatCandidateForPlannerPrompt(
    dto: ExpertReportDto,
    candidate: CandidateEvidence,
    assessment?: BatchAssessment,
    mark?: string,
  ): string {
    const item = candidate.item;
    const groupText = item.majorGroup
      ? this.hasAdjustment(dto)
        ? `group${item.majorGroup}:${(item.majorGroupMajors || []).slice(0, 6).join('/') || item.majorGroupName || '-'}`
        : `subjectGroup${item.majorGroup}`
      : '';
    const location = [item.collegeProvince, item.collegeCity].filter(Boolean).join('/') || '-';
    const risks = candidate.riskTags.slice(0, 4).join('/');
    const goods = candidate.goodTags.slice(0, 3).join('/');
    const signals = candidate.auditSignals.slice(0, 3).join('/');
    const reasons = (assessment?.reasons || []).join(';');
    const scoreText = this.hasAdjustment(dto)
      ? `score:${candidate.baseScore}/adm${candidate.admissionScore}/career${candidate.careerScore}/group${candidate.groupSafetyScore}/college${candidate.collegeScore}/pref${candidate.preferenceScore}`
      : `score:${candidate.baseScore}/adm${candidate.admissionScore}/career${candidate.careerScore}/college${candidate.collegeScore}/pref${candidate.preferenceScore}`;
    return [
      mark ? `${mark}|${candidate.id}` : candidate.id,
      candidate.selectedByUser ? 'source:user' : 'source:system',
      `${item.collegeName}-${item.majorName}`,
      groupText,
      `loc:${location}`,
      `p:${item.admissionProbability ?? '-'}%/strict:${item.strictestAdmissionProbability ?? '-'}%/rank:${item.avgRank || '-'}/type:${item.riskLevel || '-'}`,
      scoreText,
      `subExpert:${assessment?.expertScore ?? candidate.baseScore}/${assessment?.decision ?? 'reserve'}/${assessment?.typeHint || this.normalizeVolunteerType(item.riskLevel)}`,
      risks ? `risk:${risks}` : '',
      goods ? `good:${goods}` : '',
      signals ? `signal:${signals}` : '',
      reasons ? `reason:${this.truncate(reasons, 120)}` : '',
    ].filter(Boolean).join(' | ');
  }
  private buildReportContext(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    assessments: BatchAssessment[],
    plannerResult: PlannerResult,
    auditResult: AuditResult,
    selections: ExpertVolunteerSelection[],
  ): string {
    const assessmentMap = new Map(assessments.map(item => [item.candidateId, item]));
    const selectedKeys = new Set(selections.map(selection => this.getCandidateKeyForPolicy(dto, selection.item)));
    const selectedCards = candidates
      .filter(candidate => selectedKeys.has(candidate.key))
      .slice(0, 80)
      .map(candidate => {
        const assessment = assessmentMap.get(candidate.id);
        const decision = assessment?.decision === 'recommend' ? 'pass' : assessment?.decision === 'reserve' ? 'warning' : 'pass';
        const decisionText = decision === 'pass'
          ? 'pass（通过级，可以进入最终志愿表，后续专家解释入表理由，不得重新否定）'
          : 'warning（提示级可保留风险，可以保留但必须说明具体复核事项，后续专家不得解释为整张表失败或必须替换）';
        return `- ${candidate.id} ${candidate.item.collegeName} ${candidate.item.majorName}：decision=${decisionText}；source=${candidate.selectedByUser ? 'user-selected' : 'candidate-pool'}；selectionBasis=${candidate.evidenceBrief}${candidate.groupRiskBrief ? `；${candidate.groupRiskBrief}` : ''}`;
      });

    const rejectedCards = plannerResult.rejected
      .slice(0, 60)
      .map(rejected => {
        const candidate = candidates.find(item => item.id === rejected.candidateId);
        return candidate && candidate.selectedByUser
          ? `- ${candidate.id} ${candidate.item.collegeName} ${candidate.item.majorName}：${rejected.reason}；${candidate.evidenceBrief}`
          : '';
      }).filter(Boolean);

    const highRiskSelected = candidates
      .filter(candidate => candidate.selectedByUser && !selectedKeys.has(candidate.key) && candidate.riskTags.length)
      .slice(0, 60)
      .map(candidate => `- ${candidate.id} ${candidate.item.collegeName} ${candidate.item.majorName}：未入表；风险${candidate.riskTags.join('、')}；子专家${assessmentMap.get(candidate.id)?.decision || 'reserve'}`);

    const selectedRiskCards = candidates
      .filter(candidate => candidate.selectedByUser && candidate.riskTags.length)
      .slice(0, 60)
      .map(candidate => {
        const status = selectedKeys.has(candidate.key) ? '已入表但需谨慎复核' : '未入表/不建议填入';
        const assessment = assessmentMap.get(candidate.id);
        return `- ${candidate.id} ${candidate.item.collegeName} ${candidate.item.majorName}：${status}；风险${candidate.riskTags.join('、')}；子专家${assessment?.decision || 'reserve'}；${candidate.evidenceBrief}`;
      });

    return [
      '## AI多轮专家筛选摘要',
      `- 子专家批次分析候选数：${candidates.length}`,
      `- ??????${this.sanitizeProcessText(plannerResult.summary) || (this.hasAdjustment(dto) ? '?????????????????????' : '????????????????????????')}`,
      `- ?????${this.sanitizeProcessText(auditResult.summary) || (this.hasAdjustment(dto) ? '????????????????' : '???????????????????')}`,
      '',
      '### 最终入表证据摘要',
      selectedCards.join('\n') || '无',
      '',
      '### 用户勾选且需重点复核的高风险专业',
      selectedRiskCards.join('\n') || '无',
      '',
      '### 用户勾选但不建议填入/未入表的高风险专业',
      [...rejectedCards, ...highRiskSelected].slice(0, 80).join('\n') || '无',
    ].join('\n');
  }

  private buildRejectedWarnings(dto: ExpertReportDto, plannerResult: PlannerResult, candidates: CandidateEvidence[]): string[] {
    const candidateMap = new Map(candidates.map(candidate => [candidate.id, candidate]));
    return plannerResult.rejected.slice(0, 8).map(rejected => {
      const candidate = candidateMap.get(rejected.candidateId);
      return candidate?.selectedByUser
        ? `用户勾选项未入表：${candidate.item.collegeName}-${candidate.item.majorName}，原因：${rejected.reason}`
        : '';
    }).filter(Boolean);
  }

  private buildSelectedRiskWarnings(
    dto: ExpertReportDto,
    candidates: CandidateEvidence[],
    selections: ExpertVolunteerSelection[],
  ): string[] {
    const selectedKeys = new Set(selections.map(selection => this.getCandidateKeyForPolicy(dto, selection.item)));
    return candidates
      .filter(candidate => candidate.selectedByUser && candidate.riskTags.length > 0)
      .slice(0, 8)
      .map(candidate => {
        const status = selectedKeys.has(candidate.key) ? '已入表但需谨慎' : '未入表';
        return `用户勾选项${status}：${candidate.item.collegeName}-${candidate.item.majorName}，风险标签：${candidate.riskTags.join('、')}`;
      });
  }

  private buildSummaryPrefix(
    candidates: CandidateEvidence[],
    plannerResult: PlannerResult,
    auditResult: AuditResult,
  ): string {
    const selectedCount = candidates.filter(candidate => candidate.selectedByUser).length;
    const highRiskCount = candidates.filter(candidate => candidate.selectedByUser && candidate.riskTags.length >= 3).length;
    return [
      `AI专家多轮筛选：已分析候选${candidates.length}个，其中用户勾选${selectedCount}个，高风险勾选项${highRiskCount}个。`,
      plannerResult.summary ? `主规划：${this.sanitizeProcessText(plannerResult.summary)}` : '',
      auditResult.summary ? `风控复核：${this.sanitizeProcessText(auditResult.summary)}` : '',
    ].filter(Boolean).join('\n');
  }

  private sanitizeProcessText(value?: string): string {
    return String(value || '')
      .replace(/AI主规划失败[^。；\n]*[。；]?/g, '')
      .replace(/本地评分兜底[^。；\n]*[。；]?/g, '')
      .replace(/本地规则兜底[^。；\n]*[。；]?/g, '')
      .replace(/超时[^。；\n]*[。；]?/g, '')
      .replace(/输出异常[^。；\n]*[。；]?/g, '')
      .replace(/建议人工复核/g, '建议按提示级风险复核')
      .trim();
  }

  private cleanUserFacingWarnings(warnings: string[]): string[] {
    return this.uniqueStrings(warnings)
      .map(warning => this.sanitizeProcessText(warning) || warning)
      .filter(warning => !/(AI.*失败|超时|输出异常|本地.*兜底|服务人数)/.test(warning));
  }

  private dedupeCandidates(items: EnrichedRecommendation[], dto?: ExpertReportDto): EnrichedRecommendation[] {
    const map = new Map<string, EnrichedRecommendation>();
    for (const item of items) {
      const key = this.getCandidateKeyForPolicy(dto, item);
      const existing = map.get(key);
      if (!existing || (item.admissionProbability ?? 0) > (existing.admissionProbability ?? 0)) {
        map.set(key, item);
      }
    }
    return [...map.values()];
  }

  private hasAdjustment(dto?: Pick<ExpertReportDto, 'province'>): boolean {
    return Boolean(dto?.province && getProvincePolicy(dto.province)?.adjustment);
  }

  private getCandidateKeyForPolicy(
    dto: Pick<ExpertReportDto, 'province'> | undefined,
    item: { collegeName: string; majorName?: string; majorGroup?: string },
  ): string {
    const college = String(item.collegeName || '').trim();
    const major = String(item.majorName || '').trim();
    const group = String(item.majorGroup || '').trim();
    return this.hasAdjustment(dto) && group ? `${college}|${group}` : `${college}|${major}`;
  }

  private getRawCandidateKey(item: { collegeName: string; majorName?: string; majorGroup?: string }): string {
    return item.majorGroup ? `${item.collegeName}|${item.majorGroup}` : `${item.collegeName}|${item.majorName || ''}`;
  }

  private getCandidateKey(item: { collegeName: string; majorName?: string; majorGroup?: string }): string {
    return item.majorGroup ? `${item.collegeName}|${item.majorGroup}` : `${item.collegeName}|${item.majorName || ''}`;
  }

  private normalizeVolunteerType(value: string): VolunteerType {
    if (value === '冲' || value.includes('冲')) return '冲';
    if (value === '保' || value.includes('保')) return '保';
    return '稳';
  }

  private normalizeDecision(value: string): BatchDecision {
    if (value === 'recommend') return 'recommend';
    if (value === 'reject') return 'reject';
    return 'reserve';
  }

  private riskLevelAdmissionScore(riskLevel: string): number {
    if (riskLevel === '冲') return 38;
    if (riskLevel === '保') return 86;
    return 66;
  }

  private collegeScore(item: EnrichedRecommendation, reviews: ReviewRecord[]): number {
    let score = 52;
    if (item.is985) score += 24;
    if (item.is211) score += 16;
    if (item.isDoubleFirstClass) score += 10;
    if (item.collegeNature === '公办') score += 4;
    for (const review of reviews.slice(0, 3)) {
      if (review.rating <= 2) score -= 4;
      if (review.rating >= 4) score += 3;
    }
    return this.clamp(score, 0, 100);
  }

  private preferenceScore(dto: ExpertReportDto, item: EnrichedRecommendation): number {
    let score = 50;
    const prefs = dto.preferences;
    if (prefs?.targetMajors?.some(major => item.majorName.includes(major) || major.includes(item.majorName))) score += 20;
    if (this.getRegionPreferenceStatus(dto, item) === 'match') score += 10;
    if (prefs?.collegePreference?.some(college => item.collegeName.includes(college))) score += 10;
    if (prefs?.familyCondition === '普通' && this.majorNameRiskScore(item.majorName) >= 8) score -= 15;
    return this.clamp(score, 0, 100);
  }

  private getRegionPreferenceStatus(dto: ExpertReportDto, item: EnrichedRecommendation): RegionPreferenceStatus {
    const preferences = (dto.preferences?.regionPreference || [])
      .map(value => String(value || '').trim())
      .filter(value => value && value !== '不限');
    if (!preferences.length) return 'none';

    const collegeProvince = String(item.collegeProvince || '').trim();
    const collegeCity = String(item.collegeCity || '').trim();
    const collegeName = String(item.collegeName || '').trim();
    const preferredProvinces = this.mapRegionsToProvinces(preferences);
    const matchesDirectPreference = preferences.some(pref =>
      (collegeProvince && (collegeProvince.includes(pref) || pref.includes(collegeProvince))) ||
      (collegeCity && (collegeCity.includes(pref) || pref.includes(collegeCity))) ||
      (collegeName && collegeName.includes(pref)),
    );
    const matchesRegionProvince = preferredProvinces.some(pref =>
      collegeProvince && (collegeProvince.includes(pref) || pref.includes(collegeProvince)),
    );

    if (matchesDirectPreference || matchesRegionProvince) return 'match';
    if (collegeProvince || collegeCity) return 'mismatch';
    return 'unknown';
  }

  private mapRegionsToProvinces(regionPreference: string[]): string[] {
    const provinces = new Set<string>();
    for (const item of regionPreference) {
      const regionProvinces = this.REGION_PROVINCE_MAP[item];
      if (regionProvinces) {
        regionProvinces.forEach(province => provinces.add(province));
      } else {
        provinces.add(item);
      }
    }
    return Array.from(provinces);
  }

  private buildRegionPreferencePrompt(dto: ExpertReportDto): string {
    const preferences = (dto.preferences?.regionPreference || [])
      .map(value => String(value || '').trim())
      .filter(value => value && value !== '不限');
    if (!preferences.length) {
      return '地域规则：考生未填写明确地域偏好或选择不限；可以全国推荐。对城市机会、校招、实习、就业半径和行业集聚度较弱的地区，只能客观提示机会成本，不得贬低地区或用户可能的地域选择。';
    }

    return `地域硬规则：考生地域偏好为“${preferences.join('、')}”。不符合地域偏好的候选应拒绝或移除；符合偏好但城市能级较弱的候选，可以保留，但必须提示“因符合你的地域偏好而保留，请再次确认是否接受城市机会成本”。`;
  }

  private buildCandidateProfilePrompt(dto: ExpertReportDto): string {
    const preferences = dto.preferences || {};
    const formatList = (values?: string[]) => {
      const cleaned = (values || [])
        .map(value => String(value || '').trim())
        .filter(Boolean);
      return cleaned.length ? cleaned.join('、') : '未填写';
    };
    const examScoreLines = buildExamScoreLines(dto);
    return [
      '## 考生画像与个性化约束',
      `总分：${dto.score ?? '未填写'}`,
      examScoreLines || '各科成绩：未填写；如缺失，不得臆造单科优势或短板。',
      `家庭情况：${preferences.familyCondition || '未填写'}`,
      `地域偏好：${formatList(preferences.regionPreference)}`,
      `院校倾向：${formatList(preferences.collegePreference)}`,
      `学费倾向：${preferences.tuitionPreference || '未填写'}`,
      `目标专业：${formatList(preferences.targetMajors)}`,
      `优先策略：${preferences.priorityStrategy || '未填写'}`,
      `毕业规划：${formatList(preferences.graduationPlan)}`,
      `考生性别：${dto.gender || '未填写'}`,
      `身高：${dto.heightCm ? `${dto.heightCm}cm` : '未填写，默认满足身高要求'}`,
      `色觉/体检：${dto.hasColorBlindness ? '色盲' : dto.hasColorWeakness ? '色弱' : '未填写，默认满足体检、身高和色觉要求'}；其他体检备注：${dto.medicalRestrictionNotes || '未填写，默认满足常规体检要求'}`,
      '性别使用边界：只用于官方性别限制、特殊招生/体检/身高/政审要求核验，以及已审通过的低权重解释；不得把“男生优先/女生优先”经验材料当作硬筛选。体检、身高、色觉字段未填写时，分批专家、主规划专家、风控专家、分区风控专家和修订规划专家必须默认考生满足体检、身高和色觉要求；只有考生已填写的体检、身高或色觉信息与官方要求明确冲突时，才允许判为 hard-block。',
      '个性化使用边界：各科成绩、家庭情况、地域偏好、学费倾向、目标专业和毕业规划必须参与判断；字段缺失时只能提示缺失，不能脑补。体检、身高、色觉字段未填写时默认考生满足体检、身高和色觉要求。分批专家、主规划专家、风控专家、分区风控专家和修订规划专家说明体检要求时必须写完整院校名称、专业名称和具体体检要求名称。',
    ].join('\n');
  }

  private hasExplicitRegionPreference(dto: ExpertReportDto): boolean {
    return (dto.preferences?.regionPreference || [])
      .map(value => String(value || '').trim())
      .some(value => value && value !== '不限');
  }

  private isLowOpportunityLocation(item: EnrichedRecommendation): boolean {
    const province = String(item.collegeProvince || '').trim();
    const city = String(item.collegeCity || '').trim();
    const combined = `${province}${city}`;
    return Array.from(this.LOW_OPPORTUNITY_PROVINCES).some(name => combined.includes(name));
  }

  private groupSafetyScore(dto: ExpertReportDto, item: EnrichedRecommendation): { groupSafetyScore: number; groupRiskTags: string[] } {
    if (!this.hasAdjustment(dto)) {
      return { groupSafetyScore: 88, groupRiskTags: [] };
    }
    if (!item.majorGroupMajors?.length) {
      return { groupSafetyScore: 80, groupRiskTags: [] };
    }
    const groupRisk = assessMajorGroupRisk(item.majorGroupMajors, { subjectType: dto.subjectType });
    const trend = this.assessAdmissionTrend(dto, item);
    const trendGuard = trend.isProtective ? 20 : trend.isWorsening ? -15 : 0;
    const score = this.clamp(88 - groupRisk.riskRatio * 34 - groupRisk.blockRatio * 50 + trendGuard, 0, 100);
    const tags = groupRisk.riskyMajors.slice(0, 6).map(major => `专业组含${major}`);
    if (tags.length && trend.label) tags.push(trend.label);
    return { groupSafetyScore: score, groupRiskTags: tags };
  }

  private majorNameRiskScore(majorName: string): number {
    const risk = assessMajorRisk({ majorName });
    if (risk.decision === 'block') return 10;
    if (risk.decision === 'penalty') return 6;
    if (risk.decision === 'warning') return 3;
    return 0;
  }

  private hasSevereGroupRisk(candidate: CandidateEvidence, dto?: ExpertReportDto): boolean {
    if (!this.hasAdjustment(dto)) return false;
    const groupRisk = assessMajorGroupRisk(candidate.item.majorGroupMajors, { subjectType: dto?.subjectType });
    if (groupRisk.decision !== 'block') return false;
    const trend = this.assessAdmissionTrend(dto, candidate.item);
    const probability = this.toFiniteNumber(candidate.item.admissionProbability);
    const strictestProbability = this.toFiniteNumber(candidate.item.strictestAdmissionProbability);
    if (trend.isProtective && (probability === undefined || probability >= 55) && (strictestProbability === undefined || strictestProbability >= 35)) {
      return false;
    }
    return trend.isWorsening || (probability !== undefined && probability < 55) || (strictestProbability !== undefined && strictestProbability < 35);
  }

  private shouldIgnoreAdjustmentRisk(dto?: ExpertReportDto): boolean {
    return Boolean(dto?.forceFill);
  }

  private assessAdmissionTrend(dto: ExpertReportDto | undefined, item: EnrichedRecommendation): AdmissionTrendAssessment {
    const rows = Array.isArray(item.yearData)
      ? item.yearData
          .map(row => ({
            year: Number(row.year),
            minRank: Number(row.minRank),
          }))
          .filter(row => Number.isFinite(row.year) && Number.isFinite(row.minRank) && row.minRank > 0)
          .sort((a, b) => b.year - a.year)
      : [];
    const latest = rows[0];
    const previous = rows[1];
    const admissionProbability = this.toFiniteNumber(item.admissionProbability);
    const strictestProbability = this.toFiniteNumber(item.strictestAdmissionProbability);
    let isWorsening = false;
    let isProtective = false;

    if (latest && previous) {
      const rankChangeRatio = (previous.minRank - latest.minRank) / Math.max(previous.minRank, 1);
      isWorsening = rankChangeRatio > 0.12;
      isProtective = rankChangeRatio <= 0.08;
    }

    if (!latest && admissionProbability !== undefined) {
      isProtective = admissionProbability >= 70 && (strictestProbability === undefined || strictestProbability >= 45);
      isWorsening = admissionProbability < 55 || (strictestProbability !== undefined && strictestProbability < 35);
    }

    if (latest && dto?.rank) {
      const margin = (latest.minRank - dto.rank) / Math.max(dto.rank, 1);
      if (margin >= 0.08 && (strictestProbability === undefined || strictestProbability >= 35)) isProtective = true;
      if (margin < -0.04) isWorsening = true;
    }

    const label = latest
      ? `近年位次趋势${isWorsening ? '变严' : isProtective ? '可支撑保留' : '需复核'}`
      : admissionProbability !== undefined
        ? `按上岸率${admissionProbability}%趋势兜底`
        : '缺少近年位次趋势';

    return {
      sampleYears: rows.length,
      latestRank: latest?.minRank,
      previousRank: previous?.minRank,
      latestYear: latest?.year,
      isWorsening,
      isProtective,
      label,
    };
  }

  private officialEmploymentSignal(item: EnrichedRecommendation, reliability: '低' | '中' | '高'): number {
    const weight = reliability === '低' ? 0.04 : reliability === '中' ? 0.08 : 0.12;
    const salaryScore = item.averageSalary ? Math.min(item.averageSalary / 300, 100) : 50;
    const employmentScore = item.employmentRate ?? 50;
    return ((salaryScore + employmentScore) / 2 - 50) * weight;
  }

  private extractJson(content: string): unknown | null {
    if (!content) return null;
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const raw = (fenced?.[1] || content).trim();
    const directAttempts = [
      raw,
      raw.replace(/,\s*([}\]])/g, '$1'),
    ];
    for (const attempt of directAttempts) {
      try {
        return JSON.parse(attempt);
      } catch {
        // Fall back to extracting JSON containers from surrounding prose.
      }
    }

    const candidates = this.extractJsonObjectCandidates(raw);
    for (const candidate of candidates) {
      const attempts = [
        candidate,
        candidate.replace(/,\s*([}\]])/g, '$1'),
      ];
      for (const attempt of attempts) {
        try {
          return JSON.parse(attempt);
        } catch {
          // Try the next normalized variant.
        }
      }
    }
    return null;
  }

  private extractJsonObjectCandidates(content: string): string[] {
    const candidates: string[] = [];
    for (let start = content.indexOf('{'); start >= 0; start = content.indexOf('{', start + 1)) {
      let depth = 0;
      let inString = false;
      let escape = false;
      for (let index = start; index < content.length; index++) {
        const char = content[index];
        if (escape) {
          escape = false;
          continue;
        }
        if (char === '\\') {
          escape = true;
          continue;
        }
        if (char === '"') {
          inString = !inString;
          continue;
        }
        if (inString) continue;
        if (char === '{') depth++;
        if (char === '}') {
          depth--;
          if (depth === 0) {
            candidates.push(content.slice(start, index + 1));
            break;
          }
        }
      }
    }
    const first = content.indexOf('{');
    const last = content.lastIndexOf('}');
    if (first >= 0 && last > first) candidates.push(content.slice(first, last + 1));
    return this.uniqueStrings(candidates);
  }

  private toStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.map(item => String(item || '').trim()).filter(Boolean);
  }

  private jsonToText(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(item => String(item)).join(' ');
    if (typeof value === 'object') return Object.values(value as Record<string, unknown>).map(item => String(item)).join(' ');
    return String(value);
  }

  private getNumberConfig(key: string, defaultValue: number, min: number, max: number): number {
    const raw = this.configService.get<string>(key);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return defaultValue;
    return Math.max(min, Math.min(max, Math.floor(parsed)));
  }

  private getBooleanConfig(key: string, defaultValue: boolean): boolean {
    const raw = this.configService.get<string>(key);
    if (raw === undefined || raw === null || raw === '') return defaultValue;
    return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
  }

  private truncate(value: string, maxLength: number): string {
    const normalized = value.replace(/\s+/g, ' ').trim();
    return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}...` : normalized;
  }

  private clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    return Math.max(min, Math.min(max, value));
  }

  private toFiniteNumber(value: unknown): number | undefined {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  private uniqueStrings(values: string[]): string[] {
    return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))];
  }

  private uniqueNumbers(values: number[]): number[] {
    return [...new Set(values.filter(value => Number.isFinite(value)))];
  }

  private pushMap<T>(map: Map<string, T[]>, key: string, value: T): void;
  private pushMap<T>(map: Map<number, T[]>, key: number, value: T): void;
  private pushMap<T>(map: Map<string, T[]> | Map<number, T[]>, key: string | number, value: T): void {
    const current = (map as Map<string | number, T[]>).get(key) || [];
    current.push(value);
    (map as Map<string | number, T[]>).set(key, current);
  }

  private chunk<T>(items: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
      chunks.push(items.slice(i, i + size));
    }
    return chunks;
  }

  private async runWithConcurrency<T, R>(
    items: T[],
    concurrency: number,
    worker: (item: T, index: number) => Promise<R>,
  ): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let nextIndex = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (nextIndex < items.length) {
        const currentIndex = nextIndex++;
        results[currentIndex] = await worker(items[currentIndex], currentIndex);
      }
    });
    await Promise.all(runners);
    return results;
  }
}
