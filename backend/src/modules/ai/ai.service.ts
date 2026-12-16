import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ExpertReportDto, RecommendationItemDto, VolunteerTableSupplementDto } from './dto/expert-report.dto';
import { ExpertChatDto } from './dto/expert-chat.dto';
import { randomUUID } from 'crypto';
import { AiCallOptions, AiProviderFactory, AiMessage } from './providers';

// Knowledge module
import { isIdentityQuestion, IDENTITY_REPLY } from './knowledge/identity';
import { getPolicySummaryForPrompt } from './knowledge/province-policy';

// Prompt module
import {
  buildReportSystemPrompt,
  buildChatSystemPrompt,
  buildSelectionAnalysisUserPrompt,
  buildVolunteerTableUserPrompt,
  normalizeSubjectScores,
  sumSubjectScores,
  UserContext,
  EnrichedRecommendation,
} from './prompts';

// Services
import { DataEnrichmentService } from './services/data-enrichment.service';
import { VolunteerEntry, VolunteerTableService } from './services/volunteer-table.service';
import { CandidatePoolService } from './services/candidate-pool.service';
import { AI_BUSY_MESSAGE, ExpertVolunteerPlannerService } from './services/expert-volunteer-planner.service';
import { RecommendService } from '../recommend/recommend.service';
import { RedeemCodeService } from '../redeem-code/redeem-code.service';
import { getProvincePolicy, calculateVolunteerAllocation } from './knowledge/province-policy';
import { assessMajorGroupRisk, assessMajorRisk } from './knowledge/major-risk-knowledge';
import { QualityGateService, QualityGateResult } from './services/quality-gate.service';
import {
  classifyAdmissionRisk,
  isAdmissionRecommendationEligible,
} from '../../common/utils/risk-bucket';
import { normalizeAdmissionCategory } from '../../common/utils/admission-category';
import { normalizeBatchCategory, normalizeUserGender } from '../../common/utils/batch-context';

export interface ReportSection {
  title: string;
  content: string;
}

export interface ExpertReportResult {
  reportId: number;
  content: string;
  sections: ReportSection[];
  createdAt: string;
  volunteerTable?: any; // VolunteerTable from service
  qualityGate?: QualityGateResult;
}

export interface ExpertChatResult {
  sessionId: string;
  reply: string;
  suggestions?: string[];
}

const VOLUNTEER_TABLE_CANDIDATE_LIMIT = 500;
const VOLUNTEER_TABLE_BUCKET_TARGETS = {
  rush: 100,
  stable: 225,
  safe: 175,
} as const;
const FINAL_REVIEW_MAX_ROUNDS = 3;
const SELECTION_ANALYSIS_CANDIDATE_LIMIT = 5;
type VolunteerTableRiskBucket = keyof typeof VOLUNTEER_TABLE_BUCKET_TARGETS;
type RefillRecommendationAttempt = {
  label: string;
  limit: number;
  scoreRange: number;
  preferences?: any;
};

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly provider;
  private readonly volunteerReportProvider;
  private readonly expertChatProvider;

  constructor(
    private readonly prisma: PrismaService,
    private readonly providerFactory: AiProviderFactory,
    private readonly dataEnrichment: DataEnrichmentService,
    private readonly volunteerTable: VolunteerTableService,
    private readonly candidatePool: CandidatePoolService,
    private readonly expertVolunteerPlanner: ExpertVolunteerPlannerService,
    private readonly recommendService: RecommendService,
    private readonly redeemCodeService: RedeemCodeService,
    private readonly qualityGate: QualityGateService,
  ) {
    this.provider = this.providerFactory.createProvider();
    this.volunteerReportProvider = this.providerFactory.createVolunteerReportProvider();
    this.expertChatProvider = this.providerFactory.createExpertChatProvider();
  }

  private referenceYearLabel(item: { latestYear?: number | null }): string {
    const year = Number(item.latestYear);
    return Number.isFinite(year) && year >= 2023 && year <= 2025 ? `${year}年参考` : '历史参考';
  }

  /**
   * 生成专家报告（支持两种模式）
   */
  async generateExpertReport(dto: ExpertReportDto, userId?: number, scoreProfileId?: number | null, scoreAccess?: any): Promise<ExpertReportResult> {
    this.logger.log(`生成专家报告: mode=${dto.reportMode || 'selection-analysis'}, province=${dto.province}, rank=${dto.rank}, forceFill=${Boolean(dto.forceFill)}`);

    const context = this.buildUserContext(dto);
    this.normalizeDtoExamScores(dto);
    const reportMode = dto.reportMode || 'selection-analysis';
    const redeemAccessPassPublicId = this.redeemAccessPassPublicIdFromScoreAccess(scoreAccess);
    const shouldConsumeVolunteerTableQuota = reportMode === 'volunteer-table' && Boolean(redeemAccessPassPublicId);
    if (shouldConsumeVolunteerTableQuota) {
      await this.redeemCodeService.assertVolunteerTableQuotaAvailable(redeemAccessPassPublicId);
    }

    // Step 1: 根据模式处理推荐数据
    let enrichedItems: EnrichedRecommendation[] = [];
    if (reportMode === 'volunteer-table') {
      enrichedItems = await this.prepareVolunteerTableData(dto, userId);
    } else {
      enrichedItems = await this.prepareSelectionAnalysisData(dto);
    }

    // Step 2: 生成志愿表（如果是志愿表模式）
    let volunteerTableResult: any = undefined;
    let volunteerTableExpertContext = '';
    if (reportMode === 'volunteer-table' && enrichedItems.length > 0) {
      try {
        const expertResult = await this.expertVolunteerPlanner.generateExpertVolunteerTable(dto, enrichedItems);
        volunteerTableResult = expertResult.volunteerTable;
        volunteerTableExpertContext = expertResult.reportContext;
        volunteerTableResult = await this.finalizeVolunteerTableWithQualityGate(dto, volunteerTableResult, userId);
      } catch (e) {
        this.logger.warn(`AI专家志愿表生成失败: ${e}`);
        throw new Error(e instanceof Error ? e.message : AI_BUSY_MESSAGE);
      }
    }

    // Step 3: 构建 Prompt
    const systemPrompt = buildReportSystemPrompt(reportMode as 'selection-analysis' | 'volunteer-table', context);
    let userPrompt: string;

    if (reportMode === 'volunteer-table') {
      const compactItems = this.buildVolunteerTablePromptItems(enrichedItems, volunteerTableResult);
      userPrompt = buildVolunteerTableUserPrompt(context, compactItems as any, volunteerTableResult);
      if (volunteerTableExpertContext) {
        userPrompt += `\n\n${volunteerTableExpertContext}\n\n请在报告中解释最终志愿表的入选逻辑，并单独说明用户勾选但不建议填入的高风险专业。`;
      }
    } else {
      userPrompt = buildSelectionAnalysisUserPrompt(context, enrichedItems);
    }

    // Step 4: 调用 AI
    let aiResponse: string;
    try {
      aiResponse = await this.callReportWithRetry([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ], reportMode === 'volunteer-table' ? this.volunteerReportProvider : this.provider, {
        userId,
        workload: reportMode === 'volunteer-table' ? 'volunteer-report' : 'default',
      });
    } catch (error) {
      this.logger.error(`AI生成报告失败: ${error}`);
      throw new Error(error instanceof Error ? error.message : AI_BUSY_MESSAGE);
    }
    if (reportMode === 'volunteer-table') {
      aiResponse = this.sanitizeVolunteerTableReport(aiResponse);
    }

    // Step 5: 解析报告章节
    const sections = this.parseReportSections(aiResponse);

    // Step 6: 保存到数据库
    let reportId = 0;
    let createdAt = new Date().toISOString();
    try {
      const report = await this.prisma.aiReport.create({
        data: {
          userId: userId ?? null,
          scoreProfileId: scoreProfileId ?? null,
          province: dto.province,
          subjectType: dto.subjectType || '未提供',
          rank: dto.rank,
          score: dto.score,
          subjectScores: dto.subjectScores as any,
          admissionCategory: normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType || ''),
          applicationLevel: dto.applicationLevel || '本科',
          batchCategory: normalizeBatchCategory(dto.batchCategory, 'regular'),
          gender: normalizeUserGender(dto.gender) || null,
          reportContent: aiResponse,
        },
      });
      reportId = report.id;
      createdAt = report.createdAt.toISOString();
    } catch (dbError) {
      this.logger.error(`保存报告到数据库失败: ${dbError}`);
    }

    if (volunteerTableResult?.entries?.length && shouldConsumeVolunteerTableQuota) {
      await this.redeemCodeService.consumeVolunteerTableQuota(redeemAccessPassPublicId);
    }

    return {
      reportId,
      content: aiResponse,
      sections,
      createdAt,
      volunteerTable: volunteerTableResult,
      qualityGate: volunteerTableResult?.qualityGate,
    };
  }

  /**
   * 流式报告生成 - 通过 subscriber 实时推送 chunks
   */
  async generateReportStream(
    dto: ExpertReportDto,
    subscriber: any,
    userId?: number,
    scoreProfileId?: number | null,
    signal?: AbortSignal,
    scoreAccess?: any,
  ) {
    try {
      const context = this.buildUserContext(dto);
      this.normalizeDtoExamScores(dto);
      const reportMode = dto.reportMode || 'selection-analysis';

      const resumeVolunteerTable = reportMode === 'volunteer-table' && dto.resumeVolunteerTable
        ? dto.resumeVolunteerTable
        : null;
      const redeemAccessPassPublicId = !resumeVolunteerTable && reportMode === 'volunteer-table'
        ? this.redeemAccessPassPublicIdFromScoreAccess(scoreAccess)
        : null;
      if (redeemAccessPassPublicId) {
        await this.redeemCodeService.assertVolunteerTableQuotaAvailable(redeemAccessPassPublicId);
      }

      // Step 1: 根据模式处理推荐数据
      subscriber.next(JSON.stringify({
        type: 'progress',
        message: resumeVolunteerTable
          ? '📊 正在恢复已生成志愿表上下文...'
          : '📊 正在查询院校专业数据...',
      }));
      let enrichedItems: EnrichedRecommendation[] = [];
      if (reportMode === 'volunteer-table') {
        if (resumeVolunteerTable) {
          enrichedItems = await this.enrichResumeVolunteerTableItems(dto, resumeVolunteerTable, subscriber);
        } else {
          enrichedItems = await this.prepareVolunteerTableDataWithProgress(dto, subscriber, userId);
        }
      } else {
        enrichedItems = await this.prepareSelectionAnalysisData(dto);
      }

      subscriber.next(JSON.stringify({ type: 'progress', message: `✅ 已获取 ${enrichedItems.length} 个候选院校专业` }));

      // Step 2: Generate volunteer table
      let volunteerTableResult: any;
      let volunteerTableExpertContext = '';
      if (reportMode === 'volunteer-table' && (enrichedItems.length > 0 || resumeVolunteerTable)) {
        try {
          if (resumeVolunteerTable) {
            subscriber.next(JSON.stringify({ type: 'progress', message: '📋 已恢复志愿表，跳过主规划专家，继续生成报告...' }));
            volunteerTableResult = resumeVolunteerTable;
            volunteerTableExpertContext = '## 恢复生成说明\n本次根据用户上一次已生成的志愿表继续撰写报告，未重新覆盖志愿表。';
          } else {
            subscriber.next(JSON.stringify({ type: 'progress', message: '📋 正在由多轮AI专家生成志愿表结构...' }));
            const expertResult = await this.expertVolunteerPlanner.generateExpertVolunteerTable(
              dto,
              enrichedItems,
              (message) => subscriber.next(JSON.stringify({ type: 'progress', message })),
              (event) => subscriber.next(JSON.stringify(event)),
            );
            volunteerTableResult = expertResult.volunteerTable;
            volunteerTableExpertContext = expertResult.reportContext;
            if (!volunteerTableResult) {
              volunteerTableResult = this.volunteerTable.generateVolunteerTable(
                dto.province,
                dto.subjectType,
                dto.rank,
                dto.score,
                dto.subjectScores,
                enrichedItems,
                normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType),
              );
            }
          }
          volunteerTableResult = resumeVolunteerTable
            ? this.applyQualityGate(this.normalizeVolunteerTableCompletion(volunteerTableResult, dto.province), Boolean(volunteerTableResult?.manualEdited))
            : await this.finalizeVolunteerTableWithQualityGate(
                dto,
                volunteerTableResult,
                userId,
                (message) => subscriber.next(JSON.stringify({ type: 'progress', message })),
                (event) => subscriber.next(JSON.stringify(event)),
              );
          if (!resumeVolunteerTable && volunteerTableResult?.entries?.length && redeemAccessPassPublicId) {
            await this.redeemCodeService.consumeVolunteerTableQuota(redeemAccessPassPublicId);
          }
          subscriber.next(JSON.stringify({
            type: 'agent_result',
            agent: 'quality-gate',
            message: `质量门禁：${this.qualityGateLabel(volunteerTableResult?.qualityGate?.readiness)}`,
            payload: volunteerTableResult?.qualityGate,
          }));
          const serverCheckpointId = await this.saveVolunteerTableCheckpoint(
            dto,
            volunteerTableResult,
            userId,
            scoreProfileId,
          );
          subscriber.next(JSON.stringify({
            type: 'table_ready',
            message: '志愿表已生成并完成质量检查',
            volunteerTable: volunteerTableResult,
            qualityGate: volunteerTableResult?.qualityGate,
            serverCheckpointId,
          }));
          subscriber.next(JSON.stringify({ type: 'progress', message: `✅ 志愿表生成完成，共 ${volunteerTableResult?.entries?.length || 0} 个志愿` }));
        } catch (e: any) {
          this.logger.warn(`AI专家志愿表生成失败: ${e}`);
          throw new Error(e?.message || AI_BUSY_MESSAGE);
        }
      }

      // Step 3: Build prompt
      subscriber.next(JSON.stringify({ type: 'progress', message: '🤖 AI 专家正在分析，生成个性化报告...' }));
      const systemPrompt = buildReportSystemPrompt(reportMode as 'selection-analysis' | 'volunteer-table', context);
      let userPrompt: string;
      if (reportMode === 'volunteer-table') {
        const compactItems = this.buildVolunteerTablePromptItems(enrichedItems, volunteerTableResult);
        userPrompt = buildVolunteerTableUserPrompt(context, compactItems as any, volunteerTableResult);
        if (volunteerTableExpertContext) {
          userPrompt += `\n\n${volunteerTableExpertContext}\n\n请在报告中解释最终志愿表的入选逻辑，并单独说明用户勾选但不建议填入的高风险专业。`;
        }
      } else {
        userPrompt = buildSelectionAnalysisUserPrompt(context, enrichedItems);
      }

      if (reportMode === 'volunteer-table' && volunteerTableResult?.entries?.length) {
        const count = volunteerTableResult.entries.length;
        userPrompt += `\n本次共有${count}个志愿。请先按顺序完整列出所有志愿及核对事项，再写补充说明。每项限${Math.min(120, Math.max(30, Math.floor(3200 / count)))}字，避免重复分析导致后面的志愿被截断。`;
      }
      // Step 4: Stream AI response
      const messages: AiMessage[] = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ];

      const reportProvider = reportMode === 'volunteer-table' ? this.volunteerReportProvider : this.provider;
      if (reportProvider.chatStream) {
        let fullContent = '';
        let chunkCount = 0;
        try {
          for await (const chunk of this.callReportStreamWithRetry(messages, subscriber, reportProvider, {
            userId,
            signal,
            workload: reportMode === 'volunteer-table' ? 'volunteer-report' : 'default',
            queueEvents: (event) => subscriber.next(JSON.stringify(event)),
          })) {
            fullContent += chunk;
            chunkCount++;
            subscriber.next(JSON.stringify({ type: 'content', chunk }));
            // 每10个chunk推送一次进度
            if (chunkCount % 10 === 0) {
              subscriber.next(JSON.stringify({ type: 'progress', message: `✍️ AI 正在撰写报告... (${Math.floor(fullContent.length / 100)}00字)` }));
            }
          }
        } catch (writerError) {
          if (reportMode !== 'volunteer-table' || !volunteerTableResult) throw writerError;
          this.logger.warn(`志愿表已生成，报告撰写降级为本地摘要: ${writerError}`);
          fullContent = this.buildVolunteerTableFallbackReport(dto, volunteerTableResult, volunteerTableExpertContext);
          subscriber.next(JSON.stringify({ type: 'content', chunk: fullContent }));
          subscriber.next(JSON.stringify({
            type: 'agent_result',
            agent: 'report-writer',
            message: '报告撰写专家繁忙，已生成本地摘要报告',
            payload: { fallback: true },
          }));
        }

        subscriber.next(JSON.stringify({ type: 'progress', message: '💾 正在保存报告...' }));

        fullContent = this.sanitizeVolunteerTableReport(fullContent);
        // Parse and save
        const sections = this.parseReportSections(fullContent);
        const reportId = await this.saveGeneratedReport(
          dto,
          fullContent,
          userId,
          scoreProfileId,
        );

        subscriber.next(JSON.stringify({
          type: 'done',
          reportId,
          volunteerTable: volunteerTableResult,
          qualityGate: volunteerTableResult?.qualityGate,
          sections,
          content: fullContent,
        }));
      } else {
        // Fallback: non-streaming
        let reply: string;
        try {
          reply = await this.callReportWithRetry(messages, reportProvider, {
            userId,
            signal,
            workload: reportMode === 'volunteer-table' ? 'volunteer-report' : 'default',
            queueEvents: (event) => subscriber.next(JSON.stringify(event)),
          });
        } catch (writerError) {
          if (reportMode !== 'volunteer-table' || !volunteerTableResult) throw writerError;
          this.logger.warn(`志愿表已生成，非流式报告撰写降级为本地摘要: ${writerError}`);
          reply = this.buildVolunteerTableFallbackReport(dto, volunteerTableResult, volunteerTableExpertContext);
        }
        if (reportMode === 'volunteer-table') {
          reply = this.sanitizeVolunteerTableReport(reply);
        }
        const sections = this.parseReportSections(reply);
        subscriber.next(JSON.stringify({ type: 'content', chunk: reply }));
        subscriber.next(JSON.stringify({
          type: 'done',
          sections,
          volunteerTable: volunteerTableResult,
          qualityGate: volunteerTableResult?.qualityGate,
          content: reply,
        }));
      }

      subscriber.complete();
    } catch (error: any) {
      this.logger.error(`流式报告生成失败: ${error}`);
      subscriber.next(JSON.stringify({ type: 'error', message: error.message || '报告生成失败' }));
      subscriber.complete();
    }
  }

  async supplementVolunteerTableStream(dto: VolunteerTableSupplementDto, subscriber: any, userId?: number) {
    try {
      this.normalizeDtoExamScores(dto);
      subscriber.next(JSON.stringify({ type: 'progress', message: '🔎 正在为当前志愿表寻找未选候选...' }));
      const blacklistKeys = await this.getVolunteerBlacklistKeys(userId);
      const existingEntries = Array.isArray(dto.currentVolunteerTable?.entries) ? dto.currentVolunteerTable.entries : [];
      const excludeKeys = new Set<string>([
        ...(dto.excludeOptionKeys || []),
        ...(dto.rejectedOptionKeys || []),
        ...blacklistKeys,
        ...existingEntries.map((entry: any) => this.buildVolunteerOptionKey(dto, {
          collegeName: entry.collegeName,
          majorName: entry.majors?.[0],
          majorGroup: entry.majorGroup,
        })),
        ...(dto.analyzedRecommendations || dto.recommendations || []).map(item => this.buildVolunteerOptionKey(dto, item)),
      ]);

      const recommendResult = await this.recommendService.generate(
        dto.province,
        dto.subjectType,
        dto.rank,
        false,
        undefined,
        120,
        dto.score,
        undefined,
        30,
        dto.preferences,
        this.mapSubSortStrategy(dto.subSortStrategy),
        dto.applicationLevel as any,
        dto.admissionCategory,
        dto.batchCategory,
        dto.gender,
      );
      const missingByType = this.getVolunteerTableMissingByType(dto);
      const allCandidates = [
        ...(missingByType.rush > 0 ? (recommendResult.rush || []) : []),
        ...(missingByType.stable > 0 ? (recommendResult.stable || []) : []),
        ...(missingByType.safe > 0 ? [...(recommendResult.safe || []), ...(recommendResult.bottom || [])] : []),
      ];
      const supplementItems: any[] = [];
      for (const item of allCandidates) {
        const key = this.buildVolunteerOptionKey(dto, item);
        if (excludeKeys.has(key)) continue;
        supplementItems.push(item);
        excludeKeys.add(key);
        if (supplementItems.length >= 20) break;
      }

      if (supplementItems.length === 0) {
        subscriber.next(JSON.stringify({ type: 'error', message: '暂无可补充的未选志愿选项，请调整筛选条件后重试' }));
        subscriber.complete();
        return;
      }

      subscriber.next(JSON.stringify({ type: 'progress', message: `📥 已找到 ${supplementItems.length} 个未选候选，正在补充分析...` }));
      const supplementRecommendations = supplementItems.map((item: any) => this.toEnrichmentInput(item));
      const enrichedItems = await this.dataEnrichment.enrichRecommendations(
        supplementRecommendations,
        dto.province,
        dto.subjectType,
        dto.rank,
        dto.applicationLevel as any,
        dto.batchCategory,
        dto.gender,
      );

      const plannerDto: ExpertReportDto = {
        ...dto,
        recommendations: supplementRecommendations,
        excludeOptionKeys: [...excludeKeys].filter(key => blacklistKeys.has(key)),
      };

      const expertResult = await this.expertVolunteerPlanner.generateExpertVolunteerTable(
        plannerDto,
        enrichedItems,
        (message) => subscriber.next(JSON.stringify({ type: 'progress', message })),
        (event) => subscriber.next(JSON.stringify(event)),
      );

      const mergedVolunteerTable = this.mergeSupplementVolunteerTable(
        dto.currentVolunteerTable,
        expertResult.volunteerTable,
        dto,
        supplementItems.length,
        expertResult.analyzedOptionKeys || [],
        expertResult.rejectedOptionKeys || [],
      );
      const checkedVolunteerTable = await this.finalizeVolunteerTableWithQualityGate(
        dto,
        mergedVolunteerTable,
        userId,
        (message) => subscriber.next(JSON.stringify({ type: 'progress', message })),
        (event) => subscriber.next(JSON.stringify(event)),
      );
      if (mergedVolunteerTable?.completion?.missing > 0) {
        subscriber.next(JSON.stringify({
          type: 'supplement_needed',
          agent: 'supplement-quality-gate',
          message: `补充后仍缺${mergedVolunteerTable.completion.missing}个志愿`,
          payload: mergedVolunteerTable.completion,
        }));
      }

      subscriber.next(JSON.stringify({
        type: 'done',
        volunteerTable: checkedVolunteerTable,
        qualityGate: checkedVolunteerTable?.qualityGate,
        supplementCount: supplementItems.length,
        analyzedOptionKeys: checkedVolunteerTable?.completion?.analyzedOptionKeys || expertResult.analyzedOptionKeys,
        rejectedOptionKeys: checkedVolunteerTable?.completion?.rejectedOptionKeys || expertResult.rejectedOptionKeys,
      }));
      subscriber.complete();
    } catch (error: any) {
      this.logger.error(`补充志愿表失败: ${error}`);
      subscriber.next(JSON.stringify({ type: 'error', message: error.message || AI_BUSY_MESSAGE }));
      subscriber.complete();
    }
  }

  /**
   * 志愿表模式：带进度推送的候选补充 + 充实数据
   */
  private async prepareVolunteerTableDataWithProgress(dto: ExpertReportDto, subscriber: any, userId?: number): Promise<EnrichedRecommendation[]> {
    const policy = getProvincePolicy(dto.province);
    const allocation = calculateVolunteerAllocation(dto.province);

    // AI 专家需要更宽的候选池；只有 selectedItems 是用户手选。
    const volunteerCount = allocation?.total ?? policy?.volunteers ?? 30;
    const targetCount = Math.min(
      Math.max(Math.ceil(volunteerCount * (dto.forceFill ? 3.6 : 2.2)), dto.forceFill ? 180 : 120),
      VOLUNTEER_TABLE_CANDIDATE_LIMIT,
    );
    this.logger.log(`志愿表模式: 省份=${dto.province}, 志愿数=${volunteerCount}, 目标候选=${targetCount}, forceFill=${Boolean(dto.forceFill)}`);

    const blacklistKeys = await this.getVolunteerBlacklistKeys(userId);
    const selectedItems = this.limitVolunteerTableCandidates(
      this.filterBlacklistedOptions(dto.selectedItems || [], dto, blacklistKeys),
    );
    const poolItems = this.limitVolunteerTableCandidates(
      this.filterBlacklistedOptions(dto.recommendations || [], dto, blacklistKeys),
      true,
    );
    const seedItems = this.mergeVolunteerCandidateSeeds(dto, selectedItems, poolItems);
    subscriber.next(JSON.stringify({ type: 'progress', message: `已读取用户手选 ${selectedItems.length} 个，候选池 ${poolItems.length} 个，目标 ${targetCount} 个候选` }));

    if (seedItems.length < targetCount) {
      const needCount = targetCount - seedItems.length;
      subscriber.next(JSON.stringify({ type: 'progress', message: `需要补充 ${needCount} 个候选，正在调用推荐算法...` }));

      try {
        const excludeKeys = new Set([
          ...seedItems.map((item: any) => this.buildVolunteerOptionKey(dto, item)),
          ...(dto.excludeOptionKeys || []),
          ...blacklistKeys,
        ]);

        const recommendSortStrategy = this.mapSubSortStrategy(dto.subSortStrategy);
        subscriber.next(JSON.stringify({ type: 'progress', message: '正在查询匹配的院校专业...' }));

        const recommendResult = await this.recommendService.generate(
          dto.province,
          dto.subjectType,
          dto.rank,
          false,
          undefined,
          dto.forceFill ? Math.max(needCount * 3, 240) : Math.max(needCount * 2, 100),
          dto.score,
          undefined,
          dto.forceFill ? 60 : 30,
          dto.forceFill ? this.relaxForceFillPreferences(dto.preferences, 1) : dto.preferences,
          recommendSortStrategy,
          dto.applicationLevel as any,
          dto.admissionCategory,
          dto.batchCategory,
          dto.gender,
        );

        subscriber.next(JSON.stringify({ type: 'progress', message: `推荐算法返回 ${(recommendResult.rush?.length || 0) + (recommendResult.stable?.length || 0) + (recommendResult.safe?.length || 0)} 个候选` }));

        const supplementItems: any[] = [];
        const allCandidates = [
          ...(recommendResult.rush || []),
          ...(recommendResult.stable || []),
          ...(recommendResult.safe || []),
          ...(recommendResult.bottom || []),
        ];

        for (const item of allCandidates) {
          const key = this.buildVolunteerOptionKey(dto, item);
          if (!key.trim() || excludeKeys.has(key)) continue;
          supplementItems.push(item);
          excludeKeys.add(key);
          if (supplementItems.length >= needCount) break;
        }

        subscriber.next(JSON.stringify({ type: 'progress', message: `已补充 ${supplementItems.length} 个不重复候选` }));

        const allItems = this.limitVolunteerTableCandidates([...seedItems, ...supplementItems], true);
        subscriber.next(JSON.stringify({ type: 'progress', message: '正在排序和筛选...' }));
        const sortedItems = this.applyTwoLayerSort(
          allItems,
          dto.sortStrategy || 'college-first',
          dto.subSortStrategy || 'comprehensive',
          dto.rank,
        );
        const trimmedItems = this.limitVolunteerTableCandidates(sortedItems, true);

        subscriber.next(JSON.stringify({ type: 'progress', message: `正在充实 ${trimmedItems.length} 个院校的详细数据...` }));
        const enrichedItems = await this.dataEnrichment.enrichRecommendations(
          trimmedItems.map(item => this.toEnrichmentInput(item)),
          dto.province,
          dto.subjectType,
          dto.rank,
          dto.applicationLevel as any,
          dto.batchCategory,
          dto.gender,
        );

        subscriber.next(JSON.stringify({ type: 'progress', message: `数据充实完成，共 ${enrichedItems.length} 个候选` }));
        return enrichedItems;
      } catch (e) {
        this.logger.warn(`候选池补充失败，回退到已有候选继续: ${e}`);
        subscriber.next(JSON.stringify({ type: 'progress', message: '候选补充失败，使用已有候选继续...' }));
      }
    }

    if (seedItems.length > 0) {
      subscriber.next(JSON.stringify({ type: 'progress', message: `正在充实 ${seedItems.length} 个院校的详细数据...` }));
      try {
        return await this.dataEnrichment.enrichRecommendations(
          seedItems.map(r => this.toEnrichmentInput(r)),
          dto.province,
          dto.subjectType,
          dto.rank,
          dto.applicationLevel as any,
          dto.batchCategory,
          dto.gender,
        );
      } catch (e) {
        this.logger.warn(`数据充实失败: ${e}`);
        subscriber.next(JSON.stringify({ type: 'progress', message: '数据充实失败' }));
      }
    }

    return [];
  }

  private async enrichResumeVolunteerTableItems(
    dto: ExpertReportDto,
    volunteerTable: any,
    subscriber: any,
  ): Promise<EnrichedRecommendation[]> {
    const entries = Array.isArray(volunteerTable?.entries) ? volunteerTable.entries : [];
    const entryItems = this.entriesToRecommendations(entries);
    const requestItems = Array.isArray(dto.recommendations) ? dto.recommendations : [];
    const combined = [...entryItems, ...requestItems];
    const deduped: any[] = [];
    const used = new Set<string>();

    for (const item of combined) {
      const key = this.buildVolunteerOptionKey(dto, item);
      if (!key.trim() || used.has(key)) continue;
      used.add(key);
      deduped.push(item);
    }

    if (!deduped.length) return [];

    subscriber.next(JSON.stringify({ type: 'progress', message: `📚 正在恢复 ${deduped.length} 个最终志愿证据...` }));
    try {
      return await this.dataEnrichment.enrichRecommendations(
        deduped.map(item => this.toEnrichmentInput(item)),
        dto.province,
        dto.subjectType,
        dto.rank,
        dto.applicationLevel as any,
        dto.batchCategory,
        dto.gender,
      );
    } catch (error) {
      this.logger.warn(`恢复志愿表证据充实失败，使用快照继续: ${error}`);
      subscriber.next(JSON.stringify({ type: 'progress', message: '⚠️ 证据恢复失败，使用已生成志愿表快照继续...' }));
      return entryItems as EnrichedRecommendation[];
    }
  }

  /**
   * 将 subSortStrategy 映射为推荐API的 sortStrategy
   */
  private mapSubSortStrategy(subSortStrategy?: string): 'rank' | 'employment' | 'comprehensive' {
    switch (subSortStrategy) {
      case 'employment':
        return 'employment';
      case 'personality':
        return 'comprehensive';
      default:
        return 'comprehensive';
    }
  }

  /**
   * 两层排序
   */
  private applyTwoLayerSort(items: any[], sortStrategy: string, subSortStrategy: string, userRank: number): any[] {
    const itemsWithScore = items.map(item => ({
      ...item,
      _subSortScore: this.computeSubSortScore(item, subSortStrategy, userRank),
    }));

    if (sortStrategy === 'major-first') {
      itemsWithScore.sort((a, b) => {
        const aMatch = a._targetMajorMatch ? 1 : 0;
        const bMatch = b._targetMajorMatch ? 1 : 0;
        if (aMatch !== bMatch) return bMatch - aMatch;
        return b._subSortScore - a._subSortScore;
      });
    } else {
      itemsWithScore.sort((a, b) => {
        const aRank = a._collegeRankScore ?? 9999;
        const bRank = b._collegeRankScore ?? 9999;
        if (aRank !== bRank) return aRank - bRank;
        return b._subSortScore - a._subSortScore;
      });
    }

    return itemsWithScore;
  }

  /**
   * 计算第二层排序分数
   */
  private computeSubSortScore(item: any, subSortStrategy: string, userRank: number): number {
    if (subSortStrategy === 'personality') {
      return item.matchScore ?? 0;
    }

    if (subSortStrategy === 'employment') {
      const employmentRate = item.employmentRate ?? 0;
      const salary = item.averageSalary ?? 0;
      return (employmentRate / 2) + (Math.min(salary, 30000) / 600);
    }

    const admissionProb = item.admissionProbability ?? 50;
    const employmentScore = (item.employmentRate ?? 50) + Math.min((item.averageSalary ?? 8000) / 300, 100) / 2;
    const collegeScore = 50 + (item.is985 ? 20 : 0) + (item.is211 ? 15 : 0) + (item.isDoubleFirstClass ? 10 : 0);
    const majorMatchScore = item.matchScore ?? 0;

    return (
      admissionProb * 0.3 +
      employmentScore * 0.3 +
      collegeScore * 0.2 +
      majorMatchScore * 0.2
    );
  }

  /**
   * AI对话（增强版：支持报告上下文 + 身份检测）
   */
  async expertChat(dto: ExpertChatDto, userId?: number): Promise<ExpertChatResult> {
    this.logger.log(`AI chat: message=${dto.message.substring(0, 50)}...`);

    const prepared = await this.prepareExpertChat(dto);
    if (prepared.identityReply) {
      return {
        sessionId: prepared.sessionId,
        reply: prepared.identityReply,
        suggestions: this.generateSuggestions(dto.context),
      };
    }

    const reply = await this.callAi(prepared.messages, this.expertChatProvider, { userId, workload: 'expert-chat' });
    await this.saveMessage(prepared.sessionId, 'assistant', reply);

    return {
      sessionId: prepared.sessionId,
      reply,
      suggestions: this.generateSuggestions(dto.context),
    };
  }

  async expertChatStream(
    dto: ExpertChatDto,
    subscriber: any,
    userId?: number,
    signal?: AbortSignal,
  ): Promise<void> {
    try {
      this.logger.log(`AI chat stream: message=${dto.message.substring(0, 50)}...`);
      const prepared = await this.prepareExpertChat(dto);

      if (prepared.identityReply) {
        subscriber.next(JSON.stringify({ type: 'content', chunk: prepared.identityReply }));
        subscriber.next(JSON.stringify({
          type: 'done',
          sessionId: prepared.sessionId,
          reply: prepared.identityReply,
          suggestions: this.generateSuggestions(dto.context),
        }));
        subscriber.complete();
        return;
      }

      if (!this.expertChatProvider.chatStream) {
        const result = await this.expertChat(dto, userId);
        subscriber.next(JSON.stringify({ type: 'content', chunk: result.reply }));
        subscriber.next(JSON.stringify({ ...result, type: 'done' }));
        subscriber.complete();
        return;
      }

      let fullReply = '';
      const maxAttempts = 2;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          for await (const chunk of this.expertChatProvider.chatStream(prepared.messages, {
            userId,
            signal,
            workload: 'expert-chat',
            queueEvents: (event) => subscriber.next(JSON.stringify(event)),
          })) {
            fullReply += chunk;
            subscriber.next(JSON.stringify({ type: 'content', chunk }));
          }

          await this.saveMessage(prepared.sessionId, 'assistant', fullReply);
          subscriber.next(JSON.stringify({
            type: 'done',
            sessionId: prepared.sessionId,
            reply: fullReply,
            suggestions: this.generateSuggestions(dto.context),
          }));
          subscriber.complete();
          return;
        } catch (error) {
          if (fullReply || attempt >= maxAttempts) throw error;
          this.logger.warn(`AI chat stream retry attempt=${attempt + 1}/${maxAttempts}: ${error}`);
          subscriber.next(JSON.stringify({
            type: 'queue_waiting',
            workload: 'expert-chat',
            message: 'AI请求遇到拥堵，正在自动切换线路重试',
            position: attempt + 1,
          }));
          await this.delay(800 * attempt);
        }
      }
    } catch (error: any) {
      this.logger.error(`AI chat stream failed: ${error}`);
      subscriber.next(JSON.stringify({ type: 'error', message: error?.message || 'AI服务暂时繁忙，请稍后重试' }));
      subscriber.complete();
    }
  }

  private async prepareExpertChat(dto: ExpertChatDto): Promise<{ sessionId: string; messages: AiMessage[]; identityReply?: string }> {
    const sessionId = dto.sessionId || randomUUID();

    if (isIdentityQuestion(dto.message)) {
      await this.saveMessage(sessionId, 'user', dto.message);
      await this.saveMessage(sessionId, 'assistant', IDENTITY_REPLY);
      return { sessionId, messages: [], identityReply: IDENTITY_REPLY };
    }

    await this.saveMessage(sessionId, 'user', dto.message);

    const history = await this.prisma.aiConversation.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    const orderedHistory = history.reverse();

    const chatSubjectScores = normalizeSubjectScores(dto.subjectScores || dto.context?.subjectScores);
    const chatSubjectTotal = sumSubjectScores(chatSubjectScores);
    const context: UserContext = {
      province: dto.context?.province || '',
      subjectType: dto.context?.subjectType || '',
      rank: dto.context?.rank || 0,
      score: chatSubjectTotal || dto.context?.score,
      subjectScores: chatSubjectScores,
      applicationLevel: dto.context?.applicationLevel,
      batchCategory: dto.context?.batchCategory,
      gender: dto.context?.gender,
      heightCm: dto.heightCm ?? dto.context?.heightCm ?? null,
      hasColorBlindness: dto.hasColorBlindness ?? dto.context?.hasColorBlindness ?? null,
      hasColorWeakness: dto.hasColorWeakness ?? dto.context?.hasColorWeakness ?? null,
      medicalRestrictionNotes: dto.medicalRestrictionNotes ?? dto.context?.medicalRestrictionNotes ?? null,
      hollandCode: dto.hollandCode || dto.context?.hollandCode,
      hollandScores: dto.hollandScores,
      familyCondition: dto.context?.familyCondition,
      targetMajors: dto.context?.targetMajors,
      regionPreference: dto.context?.regionPreference,
      reportMode: dto.context?.reportMode,
      volunteerTableSummary: String(dto.context?.volunteerTableSummary || '').trim() || undefined,
    };

    const actualReportContext = [
      dto.context?.referencedVolunteerContext,
      dto.context?.volunteerTableContext,
      dto.reportContent,
    ].map(value => String(value || '').trim()).filter(Boolean).join('\n\n');

    const systemPrompt = buildChatSystemPrompt(
      context,
      actualReportContext || undefined,
      (dto.recommendations || []).slice(0, 5),
    );

    const messages: AiMessage[] = [
      { role: 'system', content: systemPrompt },
      ...orderedHistory.map(h => ({
        role: h.role as 'user' | 'assistant',
        content: h.content,
      })),
    ];

    return { sessionId, messages };
  }

  async getSessionHistory(sessionId: string) {
    const messages = await this.prisma.aiConversation.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
    });
    return messages.map(m => ({
      role: m.role,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
    }));
  }

  // ====== Private Methods ======

  private truncateChatText(value: unknown, maxLength: number): string {
    const text = String(value || '').trim();
    if (!text || text.length <= maxLength) return text;
    return `${text.slice(0, maxLength)}

[上下文已截断]`;
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private async callAi(messages: AiMessage[], provider = this.provider, options?: AiCallOptions): Promise<string> {
    const maxAttempts = options?.workload === 'expert-chat' ? 2 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await provider.chat(messages, options);
      } catch (error) {
        this.logger.warn(`AI call failed attempt=${attempt}/${maxAttempts}: ${error}`);
        if (attempt >= maxAttempts) {
          this.logger.error(`AI call failed: ${error}`);
          throw new Error(AI_BUSY_MESSAGE);
        }
        await this.delay(800 * attempt);
      }
    }
    throw new Error(AI_BUSY_MESSAGE);
  }

  private async callReportWithRetry(messages: AiMessage[], provider = this.provider, options?: AiCallOptions): Promise<string> {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await provider.chat(messages, options);
      } catch (error) {
        this.logger.warn(`Report writer failed attempt=${attempt}/${maxAttempts}: ${error}`);
        if (attempt >= maxAttempts) {
          throw new Error(AI_BUSY_MESSAGE);
        }
        await this.delay(1000 * attempt);
      }
    }
    throw new Error(AI_BUSY_MESSAGE);
  }

  private async saveGeneratedReport(
    dto: ExpertReportDto,
    content: string,
    userId?: number,
    scoreProfileId?: number | null,
  ): Promise<number> {
    try {
      const report = await this.prisma.aiReport.create({
        data: {
          userId: userId ?? null,
          scoreProfileId: scoreProfileId ?? null,
          province: dto.province,
          subjectType: dto.subjectType || '未提供',
          rank: dto.rank,
          score: dto.score,
          subjectScores: dto.subjectScores as any,
          admissionCategory: normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType || ''),
          applicationLevel: dto.applicationLevel || '本科',
          batchCategory: normalizeBatchCategory(dto.batchCategory, 'regular'),
          gender: normalizeUserGender(dto.gender) || null,
          reportContent: content,
        },
      });
      return report.id;
    } catch (dbError) {
      this.logger.error(`保存报告到数据库失败: ${dbError}`);
      return 0;
    }
  }

  private redeemAccessPassPublicIdFromScoreAccess(scoreAccess?: any): string | null {
    return scoreAccess?.source === 'redeem_code' && scoreAccess?.accessPassPublicId
      ? String(scoreAccess.accessPassPublicId)
      : null;
  }

  private async saveVolunteerTableCheckpoint(
    dto: ExpertReportDto,
    volunteerTable: any,
    userId?: number,
    scoreProfileId?: number | null,
  ): Promise<number> {
    if (!volunteerTable?.entries?.length) return 0;
    try {
      const report = await this.prisma.aiReport.create({
        data: {
          userId: userId ?? null,
          scoreProfileId: scoreProfileId ?? null,
          province: dto.province,
          subjectType: dto.subjectType || '未提供',
          rank: dto.rank,
          score: dto.score,
          subjectScores: dto.subjectScores as any,
          admissionCategory: normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType || ''),
          applicationLevel: dto.applicationLevel || '本科',
          batchCategory: normalizeBatchCategory(dto.batchCategory, 'regular'),
          gender: normalizeUserGender(dto.gender) || null,
          reportContent: JSON.stringify({
            volunteerTable,
            qualityGate: volunteerTable.qualityGate || null,
            reportMarkdown: null,
            reportSections: null,
            reportSnapshotSavedAt: new Date().toISOString(),
            checkpoint: true,
          }),
        },
      });
      this.logger.log(`志愿表服务端检查点已保存: reportId=${report.id}, userId=${userId ?? '-'}, entries=${volunteerTable.entries.length}`);
      return report.id;
    } catch (dbError) {
      this.logger.error(`保存志愿表服务端检查点失败: ${dbError}`);
      return 0;
    }
  }

  private buildVolunteerTableFallbackReport(
    dto: ExpertReportDto,
    volunteerTable: any,
    expertContext = '',
  ): string {
    const entries = this.extractVolunteerTableEntries(volunteerTable);
    const typeCounts = entries.reduce((acc: Record<string, number>, entry: any) => {
      const type = String(entry?.type || '稳');
      acc[type] = (acc[type] || 0) + 1;
      return acc;
    }, {});
    const readiness = this.qualityGateLabel(volunteerTable?.qualityGate?.readiness);
    const topEntries = entries.map((entry: any) => {
      const majors = Array.isArray(entry.majors)
        ? entry.majors.filter(Boolean).slice(0, 3).join('、')
        : String(entry.majorName || '');
      const pieces = [
        `${entry.order || '-'}.[${entry.type || '稳'}] ${entry.collegeName || '未命名院校'}`,
        entry.majorGroup ? `专业组${entry.majorGroup}` : '',
        majors ? `专业：${majors}` : '',
        entry.avgScore ? `${this.referenceYearLabel(entry)}分${entry.avgScore}` : '',
        entry.avgRank ? `${this.referenceYearLabel(entry)}位次${entry.avgRank}` : '',
        entry.admissionProbability ? `综合上岸率${entry.admissionProbability}%` : '',
        entry.strictestAdmissionProbability ? `最严年${entry.strictestAdmissionProbability}%` : '',
      ].filter(Boolean);
      return `- ${pieces.join('；')}`;
    });
    const warnings = [
      ...(Array.isArray(volunteerTable?.warnings) ? volunteerTable.warnings : []),
      ...(Array.isArray(volunteerTable?.qualityGate?.warningIssues)
        ? volunteerTable.qualityGate.warningIssues.map((issue: any) => issue.message).filter(Boolean)
        : []),
    ].slice(0, 8);

    return [
      '## 志愿表摘要',
      `本次已按 ${dto.province}${normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType || '')}${dto.subjectType || ''}、${dto.score || '-'}分、位次${dto.rank || '-'} 生成志愿表。`,
      `志愿数量：${entries.length} 个；冲${typeCounts['冲'] || 0}、稳${typeCounts['稳'] || 0}、保${typeCounts['保'] || 0}。`,
      `质量门禁：${readiness}。`,
      volunteerTable?.summary ? `策略摘要：${volunteerTable.summary}` : '',
      '',
      '## 志愿清单重点',
      ...topEntries,
      '',
      '## 风险提示',
      warnings.length
        ? warnings.map((warning) => `- ${warning}`).join('\n')
        : '- 当前没有额外阻断风险；仍建议以当年招生章程、选科和体检要求为最终准绳。',
      '',
      '## 生成说明',
      'AI 报告撰写服务临时繁忙，本页先交付已生成并完成质量检查的志愿表摘要；后续可在本页继续用 AI 专家对话追问具体院校和专业排序。',
      expertContext ? `\n${expertContext}` : '',
    ].filter((line) => line !== '').join('\n');
  }

  private async *callReportStreamWithRetry(
    messages: AiMessage[],
    subscriber: any,
    provider = this.provider,
    options?: AiCallOptions,
  ): AsyncGenerator<string, void, unknown> {
    if (!provider.chatStream) {
      throw new Error('Streaming AI output is not supported');
    }
    let emitted = false;
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (attempt > 1) {
          subscriber.next(JSON.stringify({
            type: 'agent_retry',
            agent: 'report-writer',
            message: `报告撰写服务正在重试第${attempt}次`,
          }));
        }
        for await (const chunk of provider.chatStream(messages, options)) {
          emitted = true;
          yield chunk;
        }
        return;
      } catch (error: any) {
        this.logger.warn(`Report writer failed attempt=${attempt}/${maxAttempts}: ${error}`);
        // Never append a second answer to a partial stream. The caller replaces it with a table summary.
        if (emitted || error?.status === 422 || options?.signal?.aborted) throw error;
        if (attempt >= maxAttempts) {
          subscriber.next(JSON.stringify({
            type: 'agent_timeout',
            agent: 'report-writer',
            message: '报告撰写服务连续重试失败',
          }));
          throw new Error(AI_BUSY_MESSAGE);
        }
        await this.delay(1000 * attempt);
      }
    }
  }

  private async saveMessage(sessionId: string, role: string, content: string) {
    try {
      await this.prisma.aiConversation.create({
        data: { sessionId, role, content },
      });
    } catch (e) {
      this.logger.warn(`保存消息失败: ${e}`);
    }
  }

  evaluateVolunteerTableQuality(volunteerTable: any, manualEdited = false): QualityGateResult {
    return this.qualityGate.evaluate(volunteerTable, {
      manualEdited,
      forceFill: Boolean(volunteerTable?.forceFill),
      subjectType: volunteerTable?.subjectType,
    });
  }

  normalizeVolunteerTableCompletion(volunteerTable: any, province?: string): any {
    if (!volunteerTable) return volunteerTable;
    const entries = Array.isArray(volunteerTable.entries) ? volunteerTable.entries : [];
    const allocation = calculateVolunteerAllocation(province || volunteerTable.province);
    const required = Number(
      volunteerTable.policy?.volunteers
      || volunteerTable.completion?.required
      || allocation?.total
      || entries.length,
    );
    const counts = {
      rush: entries.filter((entry: any) => entry.type === '冲').length,
      stable: entries.filter((entry: any) => entry.type === '稳').length,
      safe: entries.filter((entry: any) => entry.type === '保').length,
    };
    const limits = {
      rush: allocation?.rush ?? volunteerTable.allocation?.rush ?? counts.rush,
      stable: allocation?.stable ?? volunteerTable.allocation?.stable ?? counts.stable,
      safe: allocation?.safe ?? volunteerTable.allocation?.safe ?? counts.safe,
    };
    const targetTotal = allocation?.total ?? volunteerTable.allocation?.total ?? required;

    return {
      ...volunteerTable,
      allocation: {
        rush: limits.rush,
        stable: limits.stable,
        safe: limits.safe,
        total: targetTotal,
      },
      completion: {
        ...(volunteerTable.completion || {}),
        required,
        actual: entries.length,
        missing: Math.max(0, required - entries.length),
        missingByType: {
          rush: Math.max(0, limits.rush - counts.rush),
          stable: Math.max(0, limits.stable - counts.stable),
          safe: Math.max(0, limits.safe - counts.safe),
        },
      },
    };
  }

  private async finalizeVolunteerTableWithQualityGate(
    dto: ExpertReportDto,
    volunteerTable: any,
    userId?: number,
    progress?: (message: string) => void,
    events?: (event: any) => void,
  ): Promise<any> {
    if (!volunteerTable) return volunteerTable;
    let current = this.normalizeVolunteerTableCompletion({
      ...volunteerTable,
      forceFill: Boolean(dto.forceFill || volunteerTable?.forceFill),
      subjectType: dto.subjectType || volunteerTable?.subjectType,
    }, dto.province);
    let lastSignature = '';

    for (let round = 1; round <= FINAL_REVIEW_MAX_ROUNDS; round++) {
      current = this.applyQualityGate(current);
      const gate = current?.qualityGate as QualityGateResult | undefined;
      const signature = this.volunteerTableSignature(current);

      events?.({
        type: 'agent_result',
        agent: 'final-quality-gate',
        message: `第${round}轮终审：${this.qualityGateLabel(gate?.readiness)}`,
        payload: gate,
      });

      if (!gate || gate.readiness === 'ready') {
        if (round > 1) {
          current.summary = this.appendSummaryLine(current.summary, `系统终审已自动修正并通过：共执行${round}轮。`);
        }
        return this.rebuildFinalVolunteerTableSnapshot(dto, current);
      }

      if (signature === lastSignature) {
        const missingNow = Number(current?.completion?.missing || 0);
        if (missingNow > 0 && round < FINAL_REVIEW_MAX_ROUNDS) {
          current.summary = this.appendSummaryLine(current.summary, `系统终审第${round}轮暂无新增改善，继续扩池寻找合格补位。`);
          lastSignature = `${signature}|round-${round}`;
        } else if (missingNow > 0) {
          break;
        } else {
          current.summary = this.appendSummaryLine(current.summary, `系统终审第${round}轮无新增改善，保留当前可用志愿并提示人工复核。`);
          return this.rebuildFinalVolunteerTableSnapshot(dto, current);
        }
      }
      lastSignature = signature;

      const fixableIssues = this.getFixableQualityIssues(gate);
      const hasCountOnlyIssue = gate.blockingIssues.some(issue =>
        issue.code === 'insufficient-count' || issue.code === 'insufficient-safe-count',
      );
      if (fixableIssues.entryKeys.size === 0 && fixableIssues.entryOrders.size === 0 && !hasCountOnlyIssue) return this.rebuildFinalVolunteerTableSnapshot(dto, current);

      progress?.(`🛡️ 第${round}轮终审发现${gate.blockingIssues.length}个阻断项，正在自动修订补位...`);
      const beforeCount = current.entries?.length || 0;
      current = await this.repairVolunteerTableAfterQualityGate(dto, current, fixableIssues, userId, round);
      const afterSignature = this.volunteerTableSignature(current);
      if (afterSignature === signature || (current.entries?.length || 0) === 0) {
          current = this.applyQualityGate(this.normalizeVolunteerTableCompletion(current, dto.province));
        const missingNow = Number(current?.completion?.missing || 0);
        if (missingNow > 0 && round < FINAL_REVIEW_MAX_ROUNDS) {
          current.summary = this.appendSummaryLine(current.summary, `系统终审第${round}轮未找到更合适补位，继续扩池复核。`);
          continue;
        }
        if (missingNow > 0) break;
        current.summary = this.appendSummaryLine(current.summary, `系统终审第${round}轮未找到更合适补位，已停止自动改动。`);
        return this.rebuildFinalVolunteerTableSnapshot(dto, current);
      }
      events?.({
        type: 'agent_result',
        agent: 'revision-fill',
        message: `第${round}轮自动修订：${beforeCount}项调整为${current.entries?.length || 0}项`,
        payload: current.completion,
      });
    }

    current = this.applyQualityGate(this.normalizeVolunteerTableCompletion(current, dto.province));
    if (Number(current?.completion?.missing || 0) > 0) {
      progress?.('🧩 三轮终审后仍有缺口，启动补位 agent 继续补足数量...');
      current = await this.runRefillAgentAfterFinalReview(dto, current, userId, events);
    }
    current = this.applyQualityGate(this.normalizeVolunteerTableCompletion(current, dto.province));
    return this.rebuildFinalVolunteerTableSnapshot(dto, current);
  }

  private rebuildFinalVolunteerTableSnapshot(dto: ExpertReportDto, volunteerTable: any): any {
    if (!volunteerTable) return volunteerTable;
    const policy = getProvincePolicy(dto.province);
    let snapshot = this.reorderVolunteerEntries(this.normalizeVolunteerTableCompletion(volunteerTable, dto.province));
    const entries = Array.isArray(snapshot.entries) ? snapshot.entries : [];
    const counts = {
      rush: entries.filter((entry: any) => entry.type === '冲').length,
      stable: entries.filter((entry: any) => entry.type === '稳').length,
      safe: entries.filter((entry: any) => entry.type === '保').length,
    };
    const completion = snapshot.completion || {};
    const required = Number(completion.required || snapshot.policy?.volunteers || snapshot.allocation?.total || entries.length || 0);
    const missing = Math.max(0, required - entries.length);
    const refillCount = entries.filter((entry: any) => entry?.source === 'refill-agent' || entry?.refillSource === 'refill-agent').length;
    const hasAdjustment = Boolean(snapshot.policy?.adjustment ?? policy?.adjustment);

    const finalWarnings = this.buildFinalVolunteerWarnings(snapshot, hasAdjustment);
    const summaryLines = [
      `最终志愿表快照：当前${entries.length}/${required}个志愿；冲${counts.rush}个、稳${counts.stable}个、保${counts.safe}个。`,
      hasAdjustment
        ? `${dto.province}存在服从调剂或专业组调剂场景，最终报告和追问只按最终入表项解释专业组调剂风险。`
        : `${dto.province}为无调剂省份，majorGroup 只作为选科组、批次组或数据索引参考，最终报告和追问不得输出专业组调剂风险。`,
      refillCount > 0
        ? `其中${refillCount}个志愿为 refill-agent 补位备选项；补位备选项用于三轮终审后补足数量或分区结构，排序靠后，不作为首选或核心推荐。`
        : '',
      missing > 0
        ? `当前仍缺${missing}个志愿，建议继续补充候选或人工复核；系统不应把 hard-block、重复、用户黑名单或官方硬限制候选放入最终表。`
        : '当前已达到省份规定志愿数量。',
    ].filter(Boolean);

    snapshot = {
      ...snapshot,
      summary: summaryLines.join(String.fromCharCode(10)),
      warnings: finalWarnings,
      completion: {
        ...completion,
        required,
        actual: entries.length,
        missing,
      },
    };
    return this.applyQualityGate(snapshot, Boolean(snapshot.manualEdited));
  }

  private buildFinalVolunteerWarnings(volunteerTable: any, hasAdjustment: boolean): string[] {
    const entries = Array.isArray(volunteerTable?.entries) ? volunteerTable.entries : [];
    const warnings: string[] = [];
    for (const entry of entries) {
      const name = `${entry.collegeName || ''}${Array.isArray(entry.majors) && entry.majors[0] ? `-${entry.majors[0]}` : ''}`.trim();
      if (Array.isArray(entry.riskWarnings)) {
        for (const warning of entry.riskWarnings) {
          const text = String(warning || '').trim();
          if (!text || this.isStaleProcessWarning(text)) continue;
          if (!hasAdjustment && /专业组调剂|调剂后|同组|组内/.test(text)) continue;
          warnings.push(`${name ? `【${name}】` : ''}${text}`);
        }
      }
      if (entry.refillWarning) {
        warnings.push(`${name ? `【${name}】` : ''}${entry.refillWarning}`);
      }
      if (entry.refillReason) {
        warnings.push(`${name ? `【${name}】` : ''}补位说明：${entry.refillReason}`);
      }
    }
    const qualityWarnings = [
      ...(volunteerTable?.qualityGate?.warningIssues || []),
      ...(volunteerTable?.qualityGate?.blockingIssues || []),
    ];
    for (const issue of qualityWarnings) {
      const text = String(issue?.message || '').trim();
      if (!text || this.isStaleProcessWarning(text)) continue;
      if (!hasAdjustment && /专业组调剂|同组|组内/.test(text)) continue;
      warnings.push(text);
    }
    return this.uniqueStringsLocal(warnings.map(warning => this.sanitizeVolunteerTableReport(warning))).filter(Boolean).slice(0, 24);
  }

  private isStaleProcessWarning(text: string): boolean {
    return /(系统终审自动移除|自动剔除|当前只有\d+个志愿|当前合格候选仍不足|风控剔除后|第\d+轮终审|removeCandidateIds|已移入removeCandidateIds)/.test(text);
  }

  private async runRefillAgentAfterFinalReview(
    dto: ExpertReportDto,
    volunteerTable: any,
    userId?: number,
    events?: (event: any) => void,
  ): Promise<any> {
    const reviewed = this.normalizeVolunteerTableCompletion(volunteerTable, dto.province);
    const missing = Number(reviewed?.completion?.missing || 0);
    if (missing <= 0) return reviewed;
    const missingByType = reviewed.completion?.missingByType || { rush: 0, stable: 0, safe: 0 };

    events?.({
      type: 'agent_start',
      agent: 'refill-agent',
      message: `三轮终审后仍缺${missing}项，启动补位 agent`,
      payload: { missing, missingByType },
    });

    const entries = Array.isArray(reviewed.entries) ? reviewed.entries : [];
    const blacklistKeys = await this.getVolunteerBlacklistKeys(userId);
    const excludeKeys = new Set<string>([
      ...entries.map((entry: any) => this.buildVolunteerOptionKey(dto, {
        collegeName: entry.collegeName,
        majorName: Array.isArray(entry.majors) ? entry.majors[0] : entry.majorName,
        majorGroup: entry.majorGroup,
      })),
      ...blacklistKeys,
    ]);

    const candidates = await this.collectRefillCandidatesWithAttempts(
      dto,
      excludeKeys,
      missing,
      Math.max(180, missing * 60),
      60,
      events,
      'refill-agent',
    );
    events?.({
      type: 'agent_raw',
      agent: 'refill-agent',
      message: '补位 agent 候选池快照',
      payload: {
        candidates: candidates.slice(0, 40).map((item: any) => ({
          collegeName: item.collegeName,
          majorName: item.majorName,
          majorGroup: item.majorGroup,
          riskLevel: item.riskLevel,
          admissionProbability: item.admissionProbability,
          strictestAdmissionProbability: item.strictestAdmissionProbability,
        })),
      },
    });

    if (candidates.length === 0) {
      events?.({ type: 'agent_result', agent: 'refill-agent', message: '补位 agent 未找到不重复候选', payload: { added: 0 } });
      return reviewed;
    }

    const enriched = await this.dataEnrichment.enrichRecommendations(
      candidates.map(item => this.toEnrichmentInput(item)),
      dto.province,
      dto.subjectType,
      dto.rank,
      dto.applicationLevel as any,
      dto.batchCategory,
      dto.gender,
    );
    const additions = this.pickRefillEntries(dto, reviewed, enriched, missingByType, true);
    reviewed.entries = [...entries, ...additions];
    reviewed.summary = this.appendSummaryLine(
      reviewed.summary,
      `refill-agent：三轮终审后仍缺${missing}项，已在不放宽 hard-block 的前提下补入${additions.length}项；补位项排序靠后，请按 refillWarning 复核。`,
    );

    const oldCompletion = reviewed.completion || {};
    reviewed.completion = {
      ...oldCompletion,
      inputOptions: Number(oldCompletion.inputOptions || 0) + candidates.length,
      uniqueCandidates: Number(oldCompletion.uniqueCandidates || 0) + enriched.length,
      analyzedOptionKeys: this.uniqueStringsLocal([
        ...(Array.isArray(oldCompletion.analyzedOptionKeys) ? oldCompletion.analyzedOptionKeys : []),
        ...candidates.map(item => this.buildVolunteerOptionKey(dto, item)),
      ]),
    };

    const normalized = this.reorderVolunteerEntries(this.normalizeVolunteerTableCompletion(reviewed, dto.province));
    events?.({
      type: 'agent_result',
      agent: 'refill-agent',
      message: `补位 agent 完成：补入${additions.length}项`,
      payload: { added: additions.length, completion: normalized.completion },
    });
    return normalized;
  }

  private async repairVolunteerTableAfterQualityGate(
    dto: ExpertReportDto,
    volunteerTable: any,
    fixableIssues: { entryKeys: Set<string>; entryOrders: Set<number> },
    userId: number | undefined,
    round: number,
  ): Promise<any> {
    const current = JSON.parse(JSON.stringify(volunteerTable));
    const entries = Array.isArray(current.entries) ? current.entries : [];
    const shouldRemove = (entry: any) =>
      fixableIssues.entryOrders.has(Number(entry.order)) ||
      fixableIssues.entryKeys.has(this.volunteerEntryKey(entry));
    const rejectedBefore = entries.filter((entry: any) => shouldRemove(entry));
    const keptEntries = entries.filter((entry: any) => !shouldRemove(entry));
    current.entries = keptEntries;
    current.warnings = this.uniqueStringsLocal([
      ...(Array.isArray(current.warnings) ? current.warnings : []),
      ...rejectedBefore.map((entry: any) => `系统终审自动移除：${entry.collegeName}${entry.majorGroup ? ` 专业组${entry.majorGroup}` : ''}`),
    ]).slice(0, 14);

    const reviewed = this.normalizeVolunteerTableCompletion(current, dto.province);
    const missing = reviewed.completion?.missing || 0;
    const missingByType = reviewed.completion?.missingByType || { rush: 0, stable: 0, safe: 0 };
    if (missing <= 0) {
      return this.reorderVolunteerEntries(reviewed);
    }

    const excludeKeys = new Set<string>([
      ...(Array.isArray(reviewed.completion?.analyzedOptionKeys) ? reviewed.completion.analyzedOptionKeys : []),
      ...(Array.isArray(reviewed.completion?.rejectedOptionKeys) ? reviewed.completion.rejectedOptionKeys : []),
      ...keptEntries.map((entry: any) => this.buildVolunteerOptionKey(dto, {
        collegeName: entry.collegeName,
        majorName: Array.isArray(entry.majors) ? entry.majors[0] : entry.majorName,
        majorGroup: entry.majorGroup,
      })),
      ...(await this.getVolunteerBlacklistKeys(userId)),
    ]);

    const recommendResult = await this.recommendService.generate(
      dto.province,
      dto.subjectType,
      dto.rank,
      false,
      undefined,
      Math.max(120, missing * 30 + round * 20),
      dto.score,
      undefined,
      35 + round * 5,
      dto.preferences,
      this.mapSubSortStrategy(dto.subSortStrategy),
      dto.applicationLevel as any,
      dto.admissionCategory,
      dto.batchCategory,
      dto.gender,
    );

    const candidates = this.collectRefillCandidates(recommendResult, dto, excludeKeys);
    if (candidates.length === 0) {
      return this.reorderVolunteerEntries(reviewed);
    }

    const enriched = await this.dataEnrichment.enrichRecommendations(
      candidates.map(item => this.toEnrichmentInput(item)),
      dto.province,
      dto.subjectType,
      dto.rank,
      dto.applicationLevel as any,
      dto.batchCategory,
      dto.gender,
    );

    const additions = this.pickRefillEntries(dto, reviewed, enriched, missingByType, Boolean(dto.forceFill));
    reviewed.entries = [...keptEntries, ...additions];
    reviewed.summary = this.appendSummaryLine(
      reviewed.summary,
      `第${round}轮终审自动剔除${rejectedBefore.length}个阻断项，补入${additions.length}个更稳候选。`,
    );

    const oldCompletion = reviewed.completion || {};
    reviewed.completion = {
      ...oldCompletion,
      inputOptions: Number(oldCompletion.inputOptions || 0) + candidates.length,
      uniqueCandidates: Number(oldCompletion.uniqueCandidates || 0) + enriched.length,
      analyzedOptionKeys: this.uniqueStringsLocal([
        ...(Array.isArray(oldCompletion.analyzedOptionKeys) ? oldCompletion.analyzedOptionKeys : []),
        ...candidates.map(item => this.buildVolunteerOptionKey(dto, item)),
      ]),
    };
    return this.reorderVolunteerEntries(this.normalizeVolunteerTableCompletion(reviewed, dto.province));
  }

  private getFixableQualityIssues(gate?: QualityGateResult): { entryKeys: Set<string>; entryOrders: Set<number> } {
    const fixableKeyCodes = new Set([
      'unsafe-safe-probability',
      'unsafe-safe-strictest-probability',
    ]);
    const entryKeys = new Set<string>();
    const entryOrders = new Set<number>();
    for (const issue of gate?.blockingIssues || []) {
      if (issue.code === 'duplicate-entry' && Number.isFinite(Number(issue.entryOrder))) {
        entryOrders.add(Number(issue.entryOrder));
      } else if (issue.entryKey && fixableKeyCodes.has(issue.code)) {
        entryKeys.add(issue.entryKey);
      }
    }
    return { entryKeys, entryOrders };
  }

  private collectRefillCandidates(recommendResult: any, dto: ExpertReportDto, excludeKeys: Set<string>): any[] {
    const ordered = [
      ...(recommendResult?.rush || []),
      ...(recommendResult?.stable || []),
      ...(recommendResult?.safe || []),
      ...(recommendResult?.bottom || []),
    ];
    const result: any[] = [];
    for (const item of ordered) {
      const key = this.buildVolunteerOptionKey(dto, item);
      if (!key.trim() || excludeKeys.has(key)) continue;
      result.push(item);
      excludeKeys.add(key);
    }
    return result;
  }

  private async collectRefillCandidatesWithAttempts(
    dto: ExpertReportDto,
    excludeKeys: Set<string>,
    missing: number,
    baseLimit: number,
    baseScoreRange: number,
    events?: (event: any) => void,
    agent = 'refill-agent',
  ): Promise<any[]> {
    const attempts = this.buildRefillRecommendationAttempts(dto, missing, baseLimit, baseScoreRange);
    const result: any[] = [];
    const policy = getProvincePolicy(dto.province);
    const targetUniqueCount = Math.max(missing * 3, missing + 24);
    const maxCandidateCount = dto.forceFill
      ? Math.min(1200, Math.max(360, missing * 100))
      : Math.min(360, Math.max(120, missing * 40));

    for (const attempt of attempts) {
      const recommendResult = await this.recommendService.generate(
        dto.province,
        dto.subjectType,
        dto.rank,
        false,
        undefined,
        attempt.limit,
        dto.score,
        undefined,
        attempt.scoreRange,
        attempt.preferences,
        this.mapSubSortStrategy(dto.subSortStrategy),
        dto.applicationLevel as any,
        dto.admissionCategory,
        dto.batchCategory,
        dto.gender,
      );
      const additions = this.collectRefillCandidates(recommendResult, dto, excludeKeys);
      result.push(...additions);
      const uniqueEntryCount = new Set(
        result
          .map(item => this.candidateEntryKey(item, Boolean(policy?.adjustment)))
          .filter(Boolean),
      ).size;

      events?.({
        type: 'agent_result',
        agent,
        message: `补位扩池：${attempt.label}，新增${additions.length}个候选，唯一志愿位${uniqueEntryCount}个`,
        payload: {
          label: attempt.label,
          addedCandidates: additions.length,
          totalCandidates: result.length,
          uniqueEntryCount,
          limit: attempt.limit,
          scoreRange: attempt.scoreRange,
        },
      });

      if (!dto.forceFill) break;
      if (uniqueEntryCount >= targetUniqueCount || result.length >= maxCandidateCount) break;
    }

    return result.slice(0, maxCandidateCount);
  }

  private buildRefillRecommendationAttempts(
    dto: ExpertReportDto,
    missing: number,
    baseLimit: number,
    baseScoreRange: number,
  ): RefillRecommendationAttempt[] {
    if (!dto.forceFill) {
      return [{
        label: '原筛选',
        limit: baseLimit,
        scoreRange: baseScoreRange,
        preferences: dto.preferences,
      }];
    }

    return [
      {
        label: '原筛选',
        limit: Math.max(baseLimit, missing * 80, 240),
        scoreRange: Math.max(baseScoreRange, 60),
        preferences: dto.preferences,
      },
      {
        label: '放宽院校层级/保研/地域硬筛，保留目标专业和学费合作许可',
        limit: Math.max(baseLimit, missing * 110, 420),
        scoreRange: Math.max(baseScoreRange, 90),
        preferences: this.relaxForceFillPreferences(dto.preferences, 1),
      },
      {
        label: '只保留学费/合作许可等硬限制',
        limit: Math.max(baseLimit, missing * 140, 700),
        scoreRange: 100,
        preferences: this.relaxForceFillPreferences(dto.preferences, 2),
      },
    ];
  }

  private relaxForceFillPreferences(preferences: any, level: 1 | 2): any {
    const relaxed = {
      ...(preferences || {}),
    };
    if (Array.isArray(relaxed.regionPreference) && relaxed.regionPreference.length > 0) {
      relaxed.regionPreferenceMode = 'soft';
    }
    delete relaxed.collegePreference;
    delete relaxed.requirePostgrad;
    if (level >= 2) {
      delete relaxed.targetMajors;
    }
    return Object.keys(relaxed).length > 0 ? relaxed : undefined;
  }

  private pickRefillEntries(
    dto: ExpertReportDto,
    table: any,
    candidates: any[],
    missingByType: { rush: number; stable: number; safe: number },
    refillAgent = false,
  ): VolunteerEntry[] {
    const policy = getProvincePolicy(dto.province);
    if (!policy) return [];
    const additions: VolunteerEntry[] = [];
    const usedKeys = new Set((table.entries || []).map((entry: any) => this.volunteerEntryKey(entry, policy.adjustment)));
    const grouped: Record<'冲' | '稳' | '保', any[]> = { '冲': [], '稳': [], '保': [] };
    for (const candidate of candidates) {
      if (!this.canUseRefillCandidate(dto, candidate, refillAgent)) continue;
      const type = this.classifyRefillType(dto, candidate);
      grouped[type].push(candidate);
    }

    const fillType = (targetType: '冲' | '稳' | '保', count: number) => {
      const order = this.getRefillBucketOrder(targetType);
      for (const bucket of order) {
        for (const candidate of grouped[bucket]) {
          if (count <= 0) return;
          const key = this.candidateEntryKey(candidate, policy.adjustment);
          if (usedKeys.has(key)) continue;
          usedKeys.add(key);
          additions.push(this.recommendationToEntry(table.entries.length + additions.length + 1, targetType, refillAgent ? this.withRefillMetadata(dto, candidate, targetType) : candidate, policy));
          count--;
        }
      }
    };

    fillType('冲', Math.max(0, Number(missingByType.rush || 0)));
    fillType('稳', Math.max(0, Number(missingByType.stable || 0)));
    fillType('保', Math.max(0, Number(missingByType.safe || 0)));

    const required = Number(table.completion?.required || table.policy?.volunteers || table.entries?.length || 0);
    let stillMissing = Math.max(0, required - ((table.entries?.length || 0) + additions.length));
    if (stillMissing > 0) {
      for (const bucket of ['保', '稳', '冲'] as Array<'保' | '稳' | '冲'>) {
        for (const candidate of grouped[bucket]) {
          if (stillMissing <= 0) break;
          const key = this.candidateEntryKey(candidate, policy.adjustment);
          if (usedKeys.has(key)) continue;
          usedKeys.add(key);
          additions.push(this.recommendationToEntry(table.entries.length + additions.length + 1, bucket, refillAgent ? this.withRefillMetadata(dto, candidate, bucket) : candidate, policy));
          stillMissing--;
        }
      }
    }

    return additions;
  }

  private getRefillBucketOrder(targetType: '冲' | '稳' | '保'): Array<'冲' | '稳' | '保'> {
    if (targetType === '冲') return ['冲', '稳', '保'];
    if (targetType === '稳') return ['稳', '保'];
    return ['保'];
  }

  private canUseRefillCandidate(dto: ExpertReportDto, candidate: any, relaxedProbability = false): boolean {
    if (!this.isSelectableVolunteerCandidate(dto, candidate)) return false;
    if (candidate.genderFitEvidence?.level === 'hard-block') return false;
    const majorRisk = assessMajorRisk({
      majorName: candidate.majorName,
      majorCategory: candidate.majorCategory,
      majorDesc: candidate.majorDesc,
      subjectType: dto.subjectType,
      familyCondition: dto.preferences?.familyCondition,
      targetMajors: dto.preferences?.targetMajors,
      admissionProbability: candidate.admissionProbability,
    });
    if (majorRisk.decision === 'block') return false;
    if (relaxedProbability) return true;
    return isAdmissionRecommendationEligible({
      admissionProbability: candidate.admissionProbability,
      strictestAdmissionProbability: candidate.strictestAdmissionProbability,
      referenceRank: candidate.avgRank,
      userRank: dto.rank,
      currentRiskLevel: candidate.riskLevel,
    });
  }

  private classifyRefillType(dto: ExpertReportDto, candidate: any): '冲' | '稳' | '保' {
    const level = classifyAdmissionRisk({
      admissionProbability: candidate.admissionProbability,
      strictestAdmissionProbability: candidate.strictestAdmissionProbability,
      referenceRank: candidate.avgRank,
      userRank: dto.rank,
      currentRiskLevel: candidate.riskLevel,
    });
    return level === '垫底' ? '保' : level;
  }

  private recommendationToEntry(
    order: number,
    type: VolunteerEntry['type'],
    item: any,
    policy: { majorsPerVolunteer: number; adjustment: boolean },
  ): VolunteerEntry {
    const groupMajors = Array.isArray(item.majorGroupMajors) ? item.majorGroupMajors : [];
    const majors = policy.adjustment && item.majorGroup && groupMajors.length
      ? groupMajors.slice(0, policy.majorsPerVolunteer)
      : [item.majorName].filter(Boolean);
    const majorDetails = Array.isArray(item.majorDetails) ? item.majorDetails : [];
    const primaryMajor = majors.find(Boolean) || item.majorName || '';
    const primaryMajorDetail = majorDetails.find((detail: any) => detail?.majorName === primaryMajor)
      || majorDetails.find((detail: any) => detail?.majorName === item.majorName)
      || majorDetails[0];

    return {
      order,
      type,
      collegeName: item.collegeName,
      majorGroup: item.majorGroup,
      groupName: item.majorGroupName,
      rawBatchName: item.rawBatchName,
      batchCategory: item.batchCategory,
      genderRequirement: item.genderRequirement,
      admissionRemark: item.admissionRemark,
      advisoryNote: item.advisoryNote,
      heightRequirement: item.heightRequirement,
      colorVisionRequirement: item.colorVisionRequirement,
      physicalExamTip: item.physicalExamTip,
      genderFitEvidence: item.genderFitEvidence,
      majors,
      allGroupMajors: policy.adjustment && groupMajors.length ? groupMajors : undefined,
      majorDetails: majorDetails.length ? majorDetails : undefined,
      adjustment: policy.adjustment ? true : null,
      avgRank: item.avgRank || 0,
      avgScore: item.avgScore || 0,
      yearData: item.yearData,
      latestYear: item.latestYear,
      admissionProbability: item.admissionProbability,
      strictestAdmissionProbability: item.strictestAdmissionProbability,
      collegeProvince: item.collegeProvince,
      collegeCity: item.collegeCity,
      collegeLevel: item.collegeLevel,
      collegeNature: item.collegeNature,
      is985: item.is985,
      is211: item.is211,
      isDoubleFirstClass: item.isDoubleFirstClass,
      majorCategory: primaryMajorDetail?.majorCategory ?? item.majorCategory,
      majorDegree: primaryMajorDetail?.majorDegree ?? item.majorDegree,
      averageSalary: primaryMajorDetail?.averageSalary ?? item.averageSalary,
      employmentRate: primaryMajorDetail?.employmentRate ?? item.employmentRate,
      collegeDesc: item.collegeDesc,
      majorDesc: primaryMajorDetail?.majorDesc ?? item.majorDesc,
      source: item.source,
      selectionBasis: item.selectionBasis,
      decision: item.decision,
      riskWarnings: item.riskWarnings,
      selectedByUser: item.selectedByUser,
      refillSource: item.refillSource,
      refillReason: item.refillReason,
      relaxationUsed: item.relaxationUsed,
      refillWarning: item.refillWarning,
    };
  }

  private withRefillMetadata(dto: ExpertReportDto, candidate: any, targetType: '冲' | '稳' | '保'): any {
    const policy = getProvincePolicy(dto.province);
    const hasAdjustment = Boolean(policy?.adjustment);
    const groupRisk = hasAdjustment
      ? assessMajorGroupRisk(candidate.majorGroupMajors, { subjectType: dto.subjectType })
      : { decision: 'allow', reasons: [] as string[], riskyMajors: [] as string[] };
    const probabilityRole = classifyAdmissionRisk({
      admissionProbability: candidate.admissionProbability,
      strictestAdmissionProbability: candidate.strictestAdmissionProbability,
      referenceRank: candidate.avgRank,
      userRank: dto.rank,
      currentRiskLevel: candidate.riskLevel,
    });
    const warningParts = [
      '补位备选项，三轮终审后为补足数量或分区结构保留；排序靠后，不作为首选或核心推荐',
      hasAdjustment && groupRisk.decision !== 'allow'
        ? `提示级专业组调剂风险需复核：${groupRisk.reasons.join('；') || groupRisk.riskyMajors.slice(0, 6).join('、')}`
        : '',
      !hasAdjustment && candidate.majorGroup
        ? `${dto.province}为无调剂省份，专业组${candidate.majorGroup}只作为选科组、批次组或数据索引参考，不构成专业组调剂风险`
        : '',
      `录取概率角色复核：系统原风险层级${candidate.riskLevel || '未提供/未知'}，按概率重新校准为${probabilityRole}`,
      '需复核就业路径、学习基础、招生章程、学费和体检结论；报告专家和追问专家不得把补位备选项描述为核心推荐，也不得用补位备选项反向批评系统生成的最终志愿表',
    ].filter(Boolean);
    return {
      ...candidate,
      source: 'refill-agent',
      refillSource: 'refill-agent',
      refillReason: '三轮终审后为补足数量或分区结构保留',
      relaxationUsed: hasAdjustment
        ? '仅放宽提示级专业组调剂风险或录取概率角色不完全理想；不放宽 hard-block、重复、用户黑名单、官方硬限制'
        : '仅放宽录取概率角色不完全理想；不放宽 hard-block、重复、用户黑名单、官方硬限制；该省不存在专业组调剂风险',
      refillWarning: warningParts.join('；'),
      decision: 'warning',
      riskWarnings: this.uniqueStringsLocal([
        ...(Array.isArray(candidate.riskWarnings) ? candidate.riskWarnings : []),
        ...warningParts,
      ]),
      selectionBasis: {
        ...(candidate.selectionBasis || {}),
        source: 'refill-agent',
        bucket: targetType,
        admissionProbability: candidate.admissionProbability,
        strictestAdmissionProbability: candidate.strictestAdmissionProbability,
        avgRank: candidate.avgRank,
        probabilityRole,
        groupRiskDecision: hasAdjustment ? groupRisk.decision : 'no-adjustment',
        decisionBoundary: 'warning（提示级可保留风险）：补位备选项可以保留但必须说明具体复核事项，不得解释为整张表失败或必须替换。',
      },
    };
  }

  private isSelectableVolunteerCandidate(dto: ExpertReportDto, candidate: any): boolean {
    if (candidate.genderFitEvidence?.level === 'hard-block') return false;
    const policy = getProvincePolicy(dto.province);
    if (!policy?.adjustment) return true;
    if (dto.forceFill) return true;
    const groupRisk = assessMajorGroupRisk(candidate.majorGroupMajors, { subjectType: dto.subjectType });
    return groupRisk.decision !== 'block';
  }

  private candidateEntryKey(candidate: any, hasAdjustment: boolean): string {
    const college = String(candidate?.collegeName || '').trim();
    if (!college) return '';
    const group = String(candidate?.majorGroup || '').trim();
    if (hasAdjustment && group) return `${college}|${group}`;
    return `${college}|${String(candidate?.majorName || '').trim()}`;
  }

  private reorderVolunteerEntries(table: any): any {
    if (!Array.isArray(table?.entries)) return table;
    table.entries = table.entries.map((entry: any, index: number) => ({
      ...entry,
      order: index + 1,
    }));
    return table;
  }

  private volunteerEntryKey(entry: any, hasAdjustment = true): string {
    const college = String(entry?.collegeName || '').trim();
    if (!college) return '';
    const group = String(entry?.majorGroup || '').trim();
    if (hasAdjustment && group) return `${college}|${group}`;
    const major = Array.isArray(entry?.majors) ? String(entry.majors[0] || '').trim() : String(entry?.majorName || '').trim();
    return `${college}|${major}`;
  }

  private volunteerTableSignature(table: any): string {
    const entries = Array.isArray(table?.entries) ? table.entries : [];
    const hasAdjustment = Boolean(table?.policy?.adjustment ?? getProvincePolicy(table?.province)?.adjustment);
    return entries.map((entry: any) => `${entry.type}:${this.volunteerEntryKey(entry, hasAdjustment)}`).join('||');
  }

  private appendSummaryLine(summary: unknown, line: string): string {
    const existing = String(summary || '').trim();
    if (!line || existing.includes(line)) return existing;
    return [existing, line].filter(Boolean).join('\n');
  }

  private applyQualityGate<T extends Record<string, any> | null | undefined>(
    volunteerTable: T,
    manualEdited = false,
  ): T {
    const normalized = this.normalizeVolunteerTableCompletion(volunteerTable, (volunteerTable as any)?.province);
    return this.qualityGate.attachQualityGate(normalized as any, {
      manualEdited,
      forceFill: Boolean((normalized as any)?.forceFill),
      subjectType: (normalized as any)?.subjectType,
    }) as T;
  }

  private qualityGateLabel(readiness?: string): string {
    if (readiness === 'ready') return '已通过，可作为终稿基础';
    if (readiness === 'needs-review') return '仍需复核';
    if (readiness === 'needs-recheck') return '人工修改后待重检';
    if (readiness === 'insufficient') return '候选不足';
    if (readiness === 'failed') return '检查失败';
    return '未生成';
  }

  private buildUserContext(dto: ExpertReportDto): UserContext {
    this.normalizeDtoExamScores(dto);
    return {
      province: dto.province,
      admissionCategory: normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType || ''),
      subjectType: dto.subjectType || '未提供',
      rank: dto.rank,
      score: dto.score,
      subjectScores: dto.subjectScores,
      hollandCode: dto.hollandCode,
      hollandScores: dto.hollandScores,
      regionPreference: dto.preferences?.regionPreference,
      collegePreference: dto.preferences?.collegePreference,
      tuitionPreference: dto.preferences?.tuitionPreference,
      targetMajors: dto.preferences?.targetMajors,
      priorityStrategy: dto.preferences?.priorityStrategy,
      graduationPlan: dto.preferences?.graduationPlan,
      familyCondition: dto.preferences?.familyCondition,
      applicationLevel: dto.applicationLevel,
      batchCategory: dto.batchCategory,
      gender: dto.gender,
      heightCm: dto.heightCm ?? null,
      hasColorBlindness: dto.hasColorBlindness ?? null,
      hasColorWeakness: dto.hasColorWeakness ?? null,
      medicalRestrictionNotes: dto.medicalRestrictionNotes ?? null,
      additionalRequirements: dto.preferences?.additionalRequirements,
    };
  }

  private normalizeDtoExamScores(dto: Pick<ExpertReportDto, 'score' | 'subjectScores'>): void {
    const subjectScores = normalizeSubjectScores(dto.subjectScores);
    dto.subjectScores = subjectScores;
    const total = sumSubjectScores(subjectScores);
    if (total && (!dto.score || dto.score !== total)) {
      dto.score = total;
    }
  }

  private toEnrichmentInput(item: any) {
    return {
      collegeName: item.collegeName,
      majorName: item.majorName,
      majorGroup: item.majorGroup,
      majorGroupName: item.majorGroupName,
      majorGroupMajors: item.majorGroupMajors,
      majorDetails: item.majorDetails,
      riskLevel: item.riskLevel || '稳',
      avgRank: item.avgRank || item.minRank || 0,
      avgScore: item.avgScore || item.minScore || 0,
      yearData: item.yearData,
      latestYear: item.latestYear,
      admissionProbability: item.admissionProbability,
      strictestAdmissionProbability: item.strictestAdmissionProbability,
      rawBatchName: item.rawBatchName ?? null,
      batchCategory: item.batchCategory ?? null,
      genderRequirement: item.genderRequirement ?? null,
      admissionRemark: item.admissionRemark ?? null,
      advisoryNote: item.advisoryNote ?? null,
      heightRequirement: item.heightRequirement ?? null,
      colorVisionRequirement: item.colorVisionRequirement ?? null,
      physicalExamTip: item.physicalExamTip ?? null,
      genderFitEvidence: item.genderFitEvidence,
    };
  }

  private async getVolunteerBlacklistKeys(userId?: number): Promise<Set<string>> {
    if (!userId) return new Set();
    const rows = await this.prisma.userVolunteerBlacklist.findMany({
      where: { userId },
      select: { optionKey: true },
    });
    return new Set(rows.map(row => row.optionKey));
  }

  private filterBlacklistedOptions<T extends { collegeName: string; majorName?: string; majorGroup?: string }>(
    items: T[],
    dto: ExpertReportDto,
    blacklistKeys: Set<string>,
  ): T[] {
    if (blacklistKeys.size === 0) return items;
    return items.filter(item => !blacklistKeys.has(this.buildVolunteerOptionKey(dto, item)));
  }

  private mergeVolunteerCandidateSeeds<T extends { collegeName: string; majorName?: string; majorGroup?: string }>(
    dto: ExpertReportDto,
    selectedItems: T[],
    poolItems: T[],
  ): T[] {
    const merged: T[] = [];
    const used = new Set<string>();
    for (const item of [...selectedItems, ...poolItems]) {
      const key = this.buildVolunteerOptionKey(dto, item);
      if (!key.trim() || used.has(key)) continue;
      used.add(key);
      merged.push(item);
    }
    return merged;
  }

  private buildVolunteerOptionKey(
    context: { province: string; admissionCategory?: string; subjectType?: string; applicationLevel?: string; batchCategory?: string; gender?: string },
    item: { collegeName: string; majorName?: string; majorGroup?: string; batchCategory?: string | null; gender?: string | null },
  ): string {
    const hasAdjustment = Boolean(getProvincePolicy(context.province)?.adjustment);
    const optionIdentity = hasAdjustment && item.majorGroup ? item.majorGroup : (item.majorName || '');
    return [
      context.province,
      normalizeAdmissionCategory(context.admissionCategory, context.subjectType || ''),
      context.subjectType || '',
      context.applicationLevel || '',
      normalizeBatchCategory(item.batchCategory ?? context.batchCategory, 'regular'),
      normalizeUserGender(item.gender ?? context.gender) || '',
      item.collegeName,
      optionIdentity,
    ].map(value => String(value || '').trim()).join('|');
  }

  private limitVolunteerTableCandidates<T extends { riskLevel?: string }>(
    items: T[],
    balanceByRisk = false,
  ): T[] {
    if (items.length <= VOLUNTEER_TABLE_CANDIDATE_LIMIT) return items;
    if (!balanceByRisk) return items.slice(0, VOLUNTEER_TABLE_CANDIDATE_LIMIT);

    const pools = {
      rush: items.filter(item => this.normalizeRiskLevel(item.riskLevel) === '冲'),
      stable: items.filter(item => this.normalizeRiskLevel(item.riskLevel) === '稳'),
      safe: items.filter(item => this.normalizeRiskLevel(item.riskLevel) === '保'),
    };
    const selected: Record<VolunteerTableRiskBucket, T[]> = {
      rush: pools.rush.slice(0, VOLUNTEER_TABLE_BUCKET_TARGETS.rush),
      stable: pools.stable.slice(0, VOLUNTEER_TABLE_BUCKET_TARGETS.stable),
      safe: pools.safe.slice(0, VOLUNTEER_TABLE_BUCKET_TARGETS.safe),
    };
    const selectedSet = new Set<T>([
      ...selected.rush,
      ...selected.stable,
      ...selected.safe,
    ]);

    for (const bucket of ['stable', 'safe', 'rush'] as VolunteerTableRiskBucket[]) {
      for (const item of pools[bucket]) {
        if (selectedSet.size >= VOLUNTEER_TABLE_CANDIDATE_LIMIT) break;
        if (selectedSet.has(item)) continue;
        selected[bucket].push(item);
        selectedSet.add(item);
      }
      if (selectedSet.size >= VOLUNTEER_TABLE_CANDIDATE_LIMIT) break;
    }

    return [
      ...selected.rush,
      ...selected.stable,
      ...selected.safe,
    ].slice(0, VOLUNTEER_TABLE_CANDIDATE_LIMIT);
  }

  private normalizeRiskLevel(value?: string): '冲' | '稳' | '保' {
    if (value === '冲' || value?.includes('冲')) return '冲';
    if (value === '保' || value?.includes('保')) return '保';
    return '稳';
  }

  private buildVolunteerTablePromptItems(
    enrichedItems: EnrichedRecommendation[],
    volunteerTableResult: any,
  ): EnrichedRecommendation[] {
    const entries = this.extractVolunteerTableEntries(volunteerTableResult);
    const hasAdjustment = Boolean(volunteerTableResult?.policy?.adjustment ?? getProvincePolicy(volunteerTableResult?.province)?.adjustment);
    if (entries.length === 0) return [];

    const byExactKey = new Map<string, EnrichedRecommendation>();
    const byGroupKey = new Map<string, EnrichedRecommendation>();
    const byMajorKey = new Map<string, EnrichedRecommendation>();

    for (const item of enrichedItems) {
      if (item.majorGroup) {
        byGroupKey.set(`${item.collegeName}|${item.majorGroup}`, item);
      }
      byMajorKey.set(`${item.collegeName}|${item.majorName}`, item);
      if (item.majorGroup && item.majorName) {
        byExactKey.set(`${item.collegeName}|${item.majorGroup}|${item.majorName}`, item);
      }
    }

    const promptItems: EnrichedRecommendation[] = [];
    const usedKeys = new Set<string>();

    for (const entry of entries) {
      const collegeName = String(entry.collegeName || entry.college || '').trim();
      if (!collegeName) continue;
      const majorGroup = String(entry.majorGroup || entry.groupCode || '').trim();
      const majors = Array.isArray(entry.majors)
        ? entry.majors.map((major: unknown) => String(major || '').trim()).filter(Boolean)
        : [entry.majorName, entry.majorList].map((major: unknown) => String(major || '').trim()).filter(Boolean);
      const primaryMajor = majors[0] || '';

      const matched = (hasAdjustment && majorGroup && primaryMajor ? byExactKey.get(`${collegeName}|${majorGroup}|${primaryMajor}`) : undefined)
        || (hasAdjustment && majorGroup ? byGroupKey.get(`${collegeName}|${majorGroup}`) : undefined)
        || (primaryMajor ? byMajorKey.get(`${collegeName}|${primaryMajor}`) : undefined);

      const item = {
        ...(matched || this.entryToPromptRecommendation(entry, collegeName, primaryMajor, majorGroup, majors)),
        ...this.entrySelectionMetadata(entry),
      };
      if (!hasAdjustment) {
        item.majorGroupMajors = majors.length ? majors : undefined;
      }
      const key = hasAdjustment && item.majorGroup ? `${item.collegeName}|${item.majorGroup}` : `${item.collegeName}|${item.majorName}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      promptItems.push(item);
    }

    return promptItems;
  }

  private extractVolunteerTableEntries(volunteerTableResult: any): any[] {
    if (Array.isArray(volunteerTableResult)) return volunteerTableResult;
    if (Array.isArray(volunteerTableResult?.entries)) return volunteerTableResult.entries;
    return [];
  }

  private entrySelectionMetadata(entry: any): Record<string, any> {
    return {
      source: entry?.source,
      selectionBasis: entry?.selectionBasis,
      decision: entry?.decision,
      riskWarnings: Array.isArray(entry?.riskWarnings) ? entry.riskWarnings : undefined,
      selectedByUser: typeof entry?.selectedByUser === 'boolean' ? entry.selectedByUser : undefined,
      refillSource: entry?.refillSource,
      refillReason: entry?.refillReason,
      relaxationUsed: entry?.relaxationUsed,
      refillWarning: entry?.refillWarning,
    };
  }

  private entryToPromptRecommendation(
    entry: any,
    collegeName: string,
    primaryMajor: string,
    majorGroup: string,
    majors: string[],
  ): EnrichedRecommendation {
    return {
      collegeName,
      majorName: primaryMajor,
      majorGroup: majorGroup || undefined,
      majorGroupName: entry.groupName || entry.majorGroupName,
      majorGroupMajors: majors.length ? majors : undefined,
      majorDetails: entry.majorDetails,
      rawBatchName: entry.rawBatchName,
      batchCategory: entry.batchCategory,
      genderRequirement: entry.genderRequirement,
      admissionRemark: entry.admissionRemark,
      advisoryNote: entry.advisoryNote,
      heightRequirement: entry.heightRequirement,
      colorVisionRequirement: entry.colorVisionRequirement,
      physicalExamTip: entry.physicalExamTip,
      genderFitEvidence: entry.genderFitEvidence,
      riskLevel: entry.type || entry.riskLevel || '稳',
      avgRank: Number(entry.avgRank || 0),
      avgScore: Number(entry.avgScore || 0),
      yearData: entry.yearData,
      latestYear: entry.latestYear,
      admissionProbability: entry.admissionProbability,
      strictestAdmissionProbability: entry.strictestAdmissionProbability,
      collegeProvince: entry.collegeProvince,
      collegeCity: entry.collegeCity,
      collegeLevel: entry.collegeLevel,
      collegeNature: entry.collegeNature,
      is985: entry.is985,
      is211: entry.is211,
      isDoubleFirstClass: entry.isDoubleFirstClass,
      majorCategory: entry.majorCategory,
      majorDegree: entry.majorDegree,
      averageSalary: entry.averageSalary,
      employmentRate: entry.employmentRate,
      collegeDesc: entry.collegeDesc,
      majorDesc: entry.majorDesc,
      ...this.entrySelectionMetadata(entry),
    };
  }

  private entriesToRecommendations(entries: any[]): any[] {
    return entries.map(entry => ({
      collegeName: entry.collegeName,
      majorName: Array.isArray(entry.majors) ? entry.majors[0] : entry.majorName,
      majorGroup: entry.majorGroup,
      majorGroupName: entry.groupName,
      majorGroupMajors: entry.allGroupMajors || entry.majors,
      majorDetails: entry.majorDetails,
      rawBatchName: entry.rawBatchName,
      batchCategory: entry.batchCategory,
      genderRequirement: entry.genderRequirement,
      admissionRemark: entry.admissionRemark,
      advisoryNote: entry.advisoryNote,
      heightRequirement: entry.heightRequirement,
      colorVisionRequirement: entry.colorVisionRequirement,
      physicalExamTip: entry.physicalExamTip,
      genderFitEvidence: entry.genderFitEvidence,
      riskLevel: entry.type || '稳',
      avgRank: entry.avgRank || 0,
      avgScore: entry.avgScore || 0,
      yearData: entry.yearData,
      latestYear: entry.latestYear,
      admissionProbability: entry.admissionProbability,
      strictestAdmissionProbability: entry.strictestAdmissionProbability,
      collegeProvince: entry.collegeProvince,
      collegeCity: entry.collegeCity,
      collegeLevel: entry.collegeLevel,
      collegeNature: entry.collegeNature,
      selectionBasis: entry.selectionBasis,
      decision: entry.decision,
      riskWarnings: entry.riskWarnings,
      source: entry.source,
      selectedByUser: entry.selectedByUser,
      refillSource: entry.refillSource,
      refillReason: entry.refillReason,
      relaxationUsed: entry.relaxationUsed,
      refillWarning: entry.refillWarning,
    })).filter(item => item.collegeName && item.majorName);
  }

  private getVolunteerTableMissingByType(dto: VolunteerTableSupplementDto): { rush: number; stable: number; safe: number } {
    const explicit = dto.currentVolunteerTable?.completion?.missingByType;
    if (explicit) {
      return {
        rush: Math.max(0, Number(explicit.rush || 0)),
        stable: Math.max(0, Number(explicit.stable || 0)),
        safe: Math.max(0, Number(explicit.safe || 0)),
      };
    }

    const allocation = calculateVolunteerAllocation(dto.province);
    const entries = Array.isArray(dto.currentVolunteerTable?.entries)
      ? dto.currentVolunteerTable.entries
      : [];
    return {
      rush: Math.max(0, (allocation?.rush || 0) - entries.filter((entry: any) => entry.type === '冲').length),
      stable: Math.max(0, (allocation?.stable || 0) - entries.filter((entry: any) => entry.type === '稳').length),
      safe: Math.max(0, (allocation?.safe || 0) - entries.filter((entry: any) => entry.type === '保').length),
    };
  }

  private mergeSupplementVolunteerTable(
    currentTable: any,
    supplementTable: any,
    dto: VolunteerTableSupplementDto,
    supplementInputCount: number,
    analyzedOptionKeys: string[],
    rejectedOptionKeys: string[],
  ): any {
    if (!currentTable) return supplementTable;

    const merged = JSON.parse(JSON.stringify(currentTable));
    const currentEntries = Array.isArray(merged.entries) ? merged.entries : [];
    const supplementEntries = Array.isArray(supplementTable?.entries) ? supplementTable.entries : [];
    const allocation = calculateVolunteerAllocation(dto.province);
    const required = Number(
      merged.completion?.required
      || merged.policy?.volunteers
      || allocation?.total
      || currentEntries.length,
    );
    const limits: Record<'冲' | '稳' | '保', number> = {
      '冲': allocation?.rush ?? merged.allocation?.rush ?? required,
      '稳': allocation?.stable ?? merged.allocation?.stable ?? required,
      '保': allocation?.safe ?? merged.allocation?.safe ?? required,
    };
    const counts: Record<'冲' | '稳' | '保', number> = {
      '冲': currentEntries.filter((entry: any) => entry.type === '冲').length,
      '稳': currentEntries.filter((entry: any) => entry.type === '稳').length,
      '保': currentEntries.filter((entry: any) => entry.type === '保').length,
    };
    const usedKeys = new Set(
      currentEntries.map((entry: any) => this.buildVolunteerOptionKey(dto, {
        collegeName: entry.collegeName,
        majorName: Array.isArray(entry.majors) ? entry.majors[0] : entry.majorName,
        majorGroup: entry.majorGroup,
      })),
    );

    for (const entry of supplementEntries) {
      if (currentEntries.length >= required) break;
      const type = this.normalizeRiskLevel(entry.type);
      if (counts[type] >= limits[type]) continue;
      const key = this.buildVolunteerOptionKey(dto, {
        collegeName: entry.collegeName,
        majorName: Array.isArray(entry.majors) ? entry.majors[0] : entry.majorName,
        majorGroup: entry.majorGroup,
      });
      if (!key.trim() || usedKeys.has(key)) continue;
      usedKeys.add(key);
      counts[type] += 1;
      currentEntries.push({
        ...entry,
        order: currentEntries.length + 1,
      });
    }

    currentEntries.forEach((entry: any, index: number) => {
      entry.order = index + 1;
    });
    merged.entries = currentEntries;
    merged.warnings = this.uniqueStringsLocal([
      ...(Array.isArray(merged.warnings) ? merged.warnings : []),
      ...(Array.isArray(supplementTable?.warnings) ? supplementTable.warnings : []),
      currentEntries.length < required ? `当前合格候选仍不足，还缺${required - currentEntries.length}个志愿，请继续补充未选志愿选项。` : '',
    ]).filter(Boolean).slice(0, 14);
    merged.summary = [
      merged.summary,
      `本次补充分析${supplementInputCount}个未选志愿选项，已将合格新增项追加到当前表。`,
    ].filter(Boolean).join('\n');

    const oldCompletion = merged.completion || {};
    const analyzed = this.uniqueStringsLocal([
      ...(Array.isArray(oldCompletion.analyzedOptionKeys) ? oldCompletion.analyzedOptionKeys : []),
      ...analyzedOptionKeys,
    ]);
    const rejected = this.uniqueStringsLocal([
      ...(Array.isArray(oldCompletion.rejectedOptionKeys) ? oldCompletion.rejectedOptionKeys : []),
      ...rejectedOptionKeys,
    ]);
    const missingByType = {
      rush: Math.max(0, limits['冲'] - counts['冲']),
      stable: Math.max(0, limits['稳'] - counts['稳']),
      safe: Math.max(0, limits['保'] - counts['保']),
    };

    merged.completion = {
      ...oldCompletion,
      required,
      actual: currentEntries.length,
      missing: Math.max(0, required - currentEntries.length),
      missingByType,
      inputOptions: Number(oldCompletion.inputOptions || 0) + supplementInputCount,
      uniqueCandidates: Number(oldCompletion.uniqueCandidates || 0) + Number(supplementTable?.completion?.uniqueCandidates || supplementEntries.length),
      rejectedCount: rejected.length,
      blockedReasons: this.uniqueStringsLocal([
        ...(Array.isArray(oldCompletion.blockedReasons) ? oldCompletion.blockedReasons : []),
        ...(Array.isArray(supplementTable?.completion?.blockedReasons) ? supplementTable.completion.blockedReasons : []),
      ]).slice(0, 12),
      analyzedOptionKeys: analyzed,
      rejectedOptionKeys: rejected,
    };

    return merged;
  }

  private uniqueStringsLocal(values: Array<string | null | undefined>): string[] {
    return Array.from(new Set(values.map(value => String(value || '').trim()).filter(Boolean)));
  }

  /**
   * 志愿表模式：补充候选 + 充实数据
   * 当 recommendations 不足志愿表容量 x 1.5 时，自动通过推荐API补充
   */
  private async prepareVolunteerTableData(dto: ExpertReportDto, userId?: number): Promise<EnrichedRecommendation[]> {
    const policy = getProvincePolicy(dto.province);
    const allocation = calculateVolunteerAllocation(dto.province);

    // AI 专家需要更宽的候选池；只有 selectedItems 是用户手选。
    const volunteerCount = allocation?.total ?? policy?.volunteers ?? 30;
    const targetCount = Math.min(
      Math.max(Math.ceil(volunteerCount * (dto.forceFill ? 3.6 : 2.2)), dto.forceFill ? 180 : 120),
      VOLUNTEER_TABLE_CANDIDATE_LIMIT,
    );
    this.logger.log(`志愿表模式: 省份=${dto.province}, 志愿数=${volunteerCount}, 目标候选=${targetCount}, forceFill=${Boolean(dto.forceFill)}`);

    const blacklistKeys = await this.getVolunteerBlacklistKeys(userId);
    const selectedItems = this.limitVolunteerTableCandidates(
      this.filterBlacklistedOptions(dto.selectedItems || [], dto, blacklistKeys),
    );
    const poolItems = this.limitVolunteerTableCandidates(
      this.filterBlacklistedOptions(dto.recommendations || [], dto, blacklistKeys),
      true,
    );
    const seedItems = this.mergeVolunteerCandidateSeeds(dto, selectedItems, poolItems);

    if (seedItems.length < targetCount) {
      try {
        const excludeKeys = new Set([
          ...seedItems.map((item: any) => this.buildVolunteerOptionKey(dto, item)),
          ...(dto.excludeOptionKeys || []),
          ...blacklistKeys,
        ]);
        const needCount = targetCount - seedItems.length;
        const recommendResult = await this.recommendService.generate(
          dto.province,
          dto.subjectType,
          dto.rank,
          false,
          undefined,
          dto.forceFill ? Math.max(needCount * 3, 240) : Math.max(needCount * 2, 100),
          dto.score,
          undefined,
          dto.forceFill ? 60 : 30,
          dto.forceFill ? this.relaxForceFillPreferences(dto.preferences, 1) : dto.preferences,
          this.mapSubSortStrategy(dto.subSortStrategy),
          dto.applicationLevel as any,
          dto.admissionCategory,
          dto.batchCategory,
          dto.gender,
        );
        const supplementItems: any[] = [];
        const allCandidates = [
          ...(recommendResult.rush || []),
          ...(recommendResult.stable || []),
          ...(recommendResult.safe || []),
          ...(recommendResult.bottom || []),
        ];
        for (const item of allCandidates) {
          const key = this.buildVolunteerOptionKey(dto, item);
          if (!key.trim() || excludeKeys.has(key)) continue;
          supplementItems.push(item);
          excludeKeys.add(key);
          if (supplementItems.length >= needCount) break;
        }

        const sortedItems = this.applyTwoLayerSort(
          [...seedItems, ...supplementItems],
          dto.sortStrategy || 'college-first',
          dto.subSortStrategy || 'comprehensive',
          dto.rank,
        );
        const trimmedItems = this.limitVolunteerTableCandidates(sortedItems, true);

        return await this.dataEnrichment.enrichRecommendations(
          trimmedItems.map(r => this.toEnrichmentInput(r)),
          dto.province,
          dto.subjectType,
          dto.rank,
          dto.applicationLevel as any,
          dto.batchCategory,
          dto.gender,
        );
      } catch (e) {
        this.logger.warn(`候选池补充失败，回退到已有候选继续: ${e}`);
      }
    }

    if (seedItems.length > 0) {
      try {
        return await this.dataEnrichment.enrichRecommendations(
          seedItems.map(r => this.toEnrichmentInput(r)),
          dto.province,
          dto.subjectType,
          dto.rank,
          dto.applicationLevel as any,
          dto.batchCategory,
          dto.gender,
        );
      } catch (e) {
        this.logger.warn(`数据充实失败: ${e}`);
      }
    }

    return [];
  }

  private async prepareSelectionAnalysisData(dto: ExpertReportDto): Promise<EnrichedRecommendation[]> {
    const selectedItems = dto.recommendations || [];

    if (selectedItems.length === 0) return [];
    if (selectedItems.length > SELECTION_ANALYSIS_CANDIDATE_LIMIT) {
      this.logger.warn(`选科分析模式收到${selectedItems.length}个候选，超过上限${SELECTION_ANALYSIS_CANDIDATE_LIMIT}个`);
      throw new Error(`专业对比分析最多支持${SELECTION_ANALYSIS_CANDIDATE_LIMIT}个院校专业，请减少勾选项后重试`);
    }

    try {
      const enriched = await this.dataEnrichment.enrichRecommendations(
        selectedItems.map(r => this.toEnrichmentInput(r)),
        dto.province,
        dto.subjectType,
        dto.rank,
        dto.applicationLevel as any,
        dto.batchCategory,
        dto.gender,
      );
      this.logger.log(`选科分析模式: 充实 ${enriched.length} items`);
      return enriched;
    } catch (e) {
      this.logger.warn(`数据充实失败，使用原始数据: ${e}`);
      return selectedItems.map(r => ({
        collegeName: r.collegeName,
        majorName: r.majorName,
        riskLevel: r.riskLevel || '稳',
        avgRank: r.avgRank || r.minRank || 0,
        avgScore: r.avgScore || r.minScore || 0,
        admissionProbability: r.admissionProbability,
        strictestAdmissionProbability: r.strictestAdmissionProbability,
      }));
    }
  }

  private sanitizeVolunteerTableReport(content: string): string {
    if (!content) return content;

    const bannedPatterns = [
      /数据失真风险/g,
      /系统(?:给出|生成|估算|计算|推荐)?[^。！？\n]*(?:不准|失真|偏差|异常|误判|不可靠)[^。！？\n]*[。！？]?/g,
      /(?:数据|算法|模型|平台)[^。！？\n]*(?:不准|失真|偏差|异常|误判|不可靠|有问题)[^。！？\n]*[。！？]?/g,
      /(?:这个|本次)?系统[^。！？\n]*(?:估计|预估|预测)[^。！？\n]*(?:偏|不准|有误)[^。！？\n]*[。！？]?/g,
    ];

    let sanitized = content;
    for (const pattern of bannedPatterns) {
      sanitized = sanitized.replace(pattern, '');
    }

    sanitized = sanitized
      .replace(new RegExp('志愿表' + '严重' + '不完整', 'g'), '志愿表仍有待补充')
      .replace(new RegExp('严重' + '不完整', 'g'), '仍有待补充')
      .replace(new RegExp('绝对' + '不行', 'g'), '需要继续补充')
      .replace(new RegExp('白白' + '浪费了?\\d*次机会', 'g'), '还有继续补充的空间')
      .replace(/连\d+个都没填满/g, '暂未填满规定数量')
      .replace(/只带了\d+颗子弹上战场/g, '还没有用满全部志愿名额')
      .replace(/(?:第[一二三四五六七八九十]+个)?大问题/g, '需要继续补充的事项')
      .replace(/这是(?:第一个)?大问题/g, '这是需要继续补充的事项');

    return sanitized
      .split('\n')
      .filter(line => {
        const compact = line.replace(/\s+/g, '');
        if (!compact) return true;
        const mentionsSystem = /(系统|数据|算法|模型|平台)/.test(compact);
        const negative = /(不准|失真|偏差|异常|误判|不可靠|有问题)/.test(compact);
        return !(mentionsSystem && negative);
      })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /**
   * 解析报告章节
   */
  private parseReportSections(content: string): ReportSection[] {
    if (!content || typeof content !== 'string') {
      return [{ title: '专家报告', content: content || '报告内容生成失败，请重试' }];
    }

    const sections: ReportSection[] = [];
    // 支持 ## 和 ### 两种标题格式，兼容AI输出的各种换行方式
    const sectionRegex = /(?:^|\n)##\s+(.+?)\n([\s\S]*?)(?=\n##\s|$)/g;
    let match;

    while ((match = sectionRegex.exec(content)) !== null) {
      const title = match[1]?.trim();
      const sectionContent = match[2]?.trim();
      if (title) {
        sections.push({ title, content: sectionContent || '' });
      }
    }

    // 如果正则没匹配到，尝试按行分割
    if (sections.length === 0) {
      const lines = content.split('\n');
      let currentTitle = '';
      let currentContent = '';
      for (const line of lines) {
        const headerMatch = line.match(/^##\s+(.+)/);
        if (headerMatch) {
          if (currentTitle) {
            sections.push({ title: currentTitle, content: currentContent.trim() });
          }
          currentTitle = headerMatch[1].trim();
          currentContent = '';
        } else {
          currentContent += line + '\n';
        }
      }
      if (currentTitle) {
        sections.push({ title: currentTitle, content: currentContent.trim() });
      }
    }

    if (sections.length === 0) {
      sections.push({ title: '专家报告', content });
    }

    return sections;
  }

  /**
   * 生成建议追问（基于上下文智能推荐）
   */
  private generateSuggestions(context?: ExpertChatDto['context']): string[] {
    const suggestions: string[] = [];

    if (context?.province) {
      suggestions.push(`${context.province}有哪些好大学推荐？`);
    }
    if (context?.rank) {
      const rankK = Math.round(context.rank / 1000);
      suggestions.push(`位次${rankK}k左右能上什么学校？`);
    }
    suggestions.push('哪些专业就业前景好？');
    suggestions.push('普通家庭应该选什么专业？');
    suggestions.push('要不要考研？');

    return suggestions.slice(0, 4);
  }

  /**
   * 降级报告（AI调用失败时使用）
   */
  private buildFallbackReport(dto: ExpertReportDto, items: EnrichedRecommendation[]): string {
    const rushItems = items.filter(i => i.riskLevel === '冲').slice(0, 5);
    const stableItems = items.filter(i => i.riskLevel === '稳').slice(0, 5);
    const safeItems = items.filter(i => i.riskLevel === '保').slice(0, 5);

    let report = `## 一、整体策略\n`;
    report += `${dto.province}${dto.subjectType}考生，位次${dto.rank}`;
    if (dto.score) report += `，分数${dto.score}`;
    report += `。冲稳保分配：冲${Math.floor(dto.rank * 0.7)}~${Math.floor(dto.rank * 0.9)}位次，稳${Math.floor(dto.rank * 0.9)}~${Math.floor(dto.rank * 1.2)}位次，保${Math.floor(dto.rank * 1.2)}~${Math.floor(dto.rank * 1.8)}位次。\n\n`;

    report += `## 二、逐校深度分析\n`;
    if (rushItems.length) {
      report += `**冲一冲**：\n`;
      for (const item of rushItems) {
        report += `- ${item.collegeName} ${item.majorName}（${this.referenceYearLabel(item)}位次${item.avgRank}`;
        if (item.admissionProbability !== undefined) report += `，综合上岸率约${item.admissionProbability}%`;
        if (item.strictestAdmissionProbability !== undefined) report += `，最严年概率约${item.strictestAdmissionProbability}%`;
        report += `）\n`;
      }
      report += '\n';
    }
    if (stableItems.length) {
      report += `**稳一稳**：\n`;
      for (const item of stableItems) {
        report += `- ${item.collegeName} ${item.majorName}（${this.referenceYearLabel(item)}位次${item.avgRank}`;
        if (item.admissionProbability !== undefined) report += `，综合上岸率约${item.admissionProbability}%`;
        if (item.strictestAdmissionProbability !== undefined) report += `，最严年概率约${item.strictestAdmissionProbability}%`;
        report += `）\n`;
      }
      report += '\n';
    }
    if (safeItems.length) {
      report += `**保一保**：\n`;
      for (const item of safeItems) {
        report += `- ${item.collegeName} ${item.majorName}（${this.referenceYearLabel(item)}位次${item.avgRank}`;
        if (item.admissionProbability !== undefined) report += `，综合上岸率约${item.admissionProbability}%`;
        if (item.strictestAdmissionProbability !== undefined) report += `，最严年概率约${item.strictestAdmissionProbability}%`;
        report += `）\n`;
      }
      report += '\n';
    }

    report += `## 三、风险提示与注意事项\n`;
    report += `- 冲的院校上岸概率较低，做好心理准备\n`;
    report += `- 专业+院校模式不存在调剂，分数不够直接滑到下一个志愿\n`;
    report += `- 当前志愿数量如果不足，优先继续补充合格候选；不要为了凑满把低概率或专业组风险过高的选项放进表\n\n`;

    report += `## 四、总结建议\n`;
    report += `- 优先保证"稳"和"保"的志愿质量\n`;
    report += `- 选专业就是选饭碗，先保证能就业，再谈理想\n`;
    report += `- 每个志愿都要是你能接受的专业，不要硬凑`;

    return report;
  }
}
