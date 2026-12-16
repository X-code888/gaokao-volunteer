import { Injectable, Logger } from '@nestjs/common';
import { getProvincePolicy, calculateVolunteerAllocation, getAdjustmentWarningForPrompt } from '../knowledge/province-policy';
import { assessMajorGroupRisk } from '../knowledge/major-risk-knowledge';
import type { GenderFitEvidence } from '../knowledge/gender-source-audit';
import type { MajorDetail } from './data-enrichment.service';
import {
  isAdmissionRecommendationEligible,
} from '../../../common/utils/risk-bucket';
import {
  classifyVolunteerType as classifyVolunteerOrderType,
  getVolunteerOrderScore,
  sortVolunteerCandidatesByPreference,
} from './volunteer-ordering';

export interface VolunteerEntry {
  order: number;               // 志愿序号
  orderScore?: number;         // 最终填报顺序分：越高越靠前
  type: '冲' | '稳' | '保';   // 类型
  collegeName: string;
  collegeCode?: string | null;
  majorGroup?: string;         // 专业组代码（院校+专业组模式）
  collegeGroupCode?: string | null;
  majorGroupCode?: string | null;
  groupName?: string;          // 专业组名称
  rawBatchName?: string | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  genderFitEvidence?: GenderFitEvidence;
  majors: string[];            // 专业列表
  majorCode?: string | null;
  majorFullName?: string | null;
  planCount?: number | null;
  allGroupMajors?: string[];
  majorDetails?: MajorDetail[];   // 该组所有专业（含未选的）
  adjustment: boolean | null;  // true=建议服从 / false=可不服从 / null=不适用（该省不存在调剂）
  avgRank: number;
  avgScore: number;
  yearData?: Array<{ year: number; minRank: number; minScore?: number }>;
  latestYear?: number | null;
  admissionProbability?: number;
  strictestAdmissionProbability?: number;
  // 院校信息
  collegeProvince?: string;
  collegeCity?: string;
  collegeLevel?: string;       // 985/211/双一流/普通本科
  collegeNature?: string;      // 公办/民办
  is985?: boolean;
  is211?: boolean;
  isDoubleFirstClass?: boolean;
  // 专业信息
  majorCategory?: string;      // 专业类
  majorDegree?: string;        // 学位类型
  averageSalary?: number;      // 平均薪资
  employmentRate?: number;     // 就业率
  // 描述
  collegeDesc?: string;        // 院校简介
  majorDesc?: string;          // 专业简介
  source?: string;
  selectionBasis?: any;
  decision?: string;
  riskWarnings?: string[];
  selectedByUser?: boolean;
  refillSource?: string;
  refillReason?: string;
  relaxationUsed?: string;
  refillWarning?: string;
}

export interface VolunteerTable {
  province: string;
  admissionCategory?: string;
  subjectType: string;
  userRank: number;
  userScore?: number;
  subjectScores?: Record<string, number>;
  policy: {
    mode: string;
    examMode: string;
    volunteers: number;
    majorsPerVolunteer: number;
    adjustment: boolean;
  };
  allocation: {
    rush: number;
    stable: number;
    safe: number;
    total: number;
  };
  entries: VolunteerEntry[];
  warnings: string[];           // 风险提示
  summary: string;              // 策略摘要
  completion?: {
    required: number;
    actual: number;
    missing: number;
    missingByType: { rush: number; stable: number; safe: number };
    inputOptions?: number;
    uniqueCandidates?: number;
    rejectedCount?: number;
    blockedReasons?: string[];
    analyzedOptionKeys?: string[];
    rejectedOptionKeys?: string[];
  };
}

export interface VolunteerCandidate {
  collegeName: string;
  majorName: string;
  collegeCode?: string | null;
  majorCode?: string | null;
  majorFullName?: string | null;
  collegeGroupCode?: string | null;
  majorGroupCode?: string | null;
  planCount?: number | null;
  majorGroup?: string;
  majorGroupName?: string;
  majorGroupMajors?: string[];
  majorDetails?: MajorDetail[];
  rawBatchName?: string | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  genderFitEvidence?: GenderFitEvidence;
  riskLevel: string;
  avgRank: number;
  avgScore: number;
  admissionProbability?: number;
  strictestAdmissionProbability?: number;
  collegeProvince?: string;
  collegeCity?: string;
  collegeLevel?: string;
  collegeNature?: string;
  is985?: boolean;
  is211?: boolean;
  isDoubleFirstClass?: boolean;
  majorCategory?: string;
  majorDegree?: string;
  averageSalary?: number;
  employmentRate?: number;
  collegeDesc?: string;
  majorDesc?: string;
  source?: string;
  selectionBasis?: any;
  decision?: string;
  riskWarnings?: string[];
  selectedByUser?: boolean;
  refillSource?: string;
  refillReason?: string;
  relaxationUsed?: string;
  refillWarning?: string;
}

export interface ExpertVolunteerSelection {
  type: '冲' | '稳' | '保';
  item: VolunteerCandidate;
}

@Injectable()
export class VolunteerTableService {
  private readonly logger = new Logger(VolunteerTableService.name);

  /**
   * Generate a volunteer table from enriched recommendations
   */
  generateVolunteerTable(
    province: string,
    subjectType: string,
    userRank: number,
  userScore: number | undefined,
  subjectScores: Record<string, number> | undefined,
  recommendations: VolunteerCandidate[],
  admissionCategory?: string,
  ): VolunteerTable | null {
    const policy = getProvincePolicy(province);
    if (!policy) {
      this.logger.warn(`No policy found for province: ${province}`);
      return null;
    }

    const allocation = calculateVolunteerAllocation(province);
    if (!allocation) return null;

    const normalizedRecommendations = recommendations
      .filter(item => this.canUseCandidate(item, userRank, subjectType, policy.adjustment))
      .map(item => ({
        ...item,
        riskLevel: this.classifyVolunteerType(item, userRank),
      }));

    // Group recommendations by risk level
    const grouped = {
      '冲': normalizedRecommendations.filter(r => r.riskLevel === '冲'),
      '稳': normalizedRecommendations.filter(r => r.riskLevel === '稳'),
      '保': normalizedRecommendations.filter(r => r.riskLevel === '保'),
    };

    grouped['冲'] = sortVolunteerCandidatesByPreference(grouped['冲'], { userRank, subjectType });
    grouped['稳'] = sortVolunteerCandidatesByPreference(grouped['稳'], { userRank, subjectType });
    grouped['保'] = sortVolunteerCandidatesByPreference(grouped['保'], { userRank, subjectType });

    // Allocate entries
    const selectedItems: VolunteerCandidate[] = [];
    const usedKeys = new Set<string>();

    // Fill rush entries
    for (let i = 0; i < allocation.rush && i < grouped['冲'].length; i++) {
      const item = grouped['冲'][i];
      const key = this.getCandidateKey(item);
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      selectedItems.push(item);
    }

    // Fill stable entries
    for (let i = 0; i < allocation.stable && i < grouped['稳'].length; i++) {
      const item = grouped['稳'][i];
      const key = this.getCandidateKey(item);
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      selectedItems.push(item);
    }

    // Fill safe entries
    for (let i = 0; i < allocation.safe && i < grouped['保'].length; i++) {
      const item = grouped['保'][i];
      const key = this.getCandidateKey(item);
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      selectedItems.push(item);
    }

    const entries = this.buildOrderedEntries(selectedItems, userRank, subjectType, policy);

    // Generate warnings
    const warnings = this.generateWarnings(entries, policy, userRank, province);

    // Generate summary
    const summary = this.generateSummary(province, policy, allocation, entries, userRank);

    return {
      province,
      admissionCategory,
      subjectType,
      userRank,
      userScore,
      subjectScores,
      policy: {
        mode: policy.mode,
        examMode: policy.examMode,
        volunteers: policy.volunteers,
        majorsPerVolunteer: policy.majorsPerVolunteer,
        adjustment: policy.adjustment,
      },
      allocation,
      entries,
      warnings,
      summary,
    };
  }

  /**
   * Generate a volunteer table from AI expert ordered selections.
   * This preserves the expert order and only applies deterministic formatting/warnings.
   */
  generateVolunteerTableFromSelections(
    province: string,
    subjectType: string,
    userRank: number,
    userScore: number | undefined,
    subjectScores: Record<string, number> | undefined,
    selections: ExpertVolunteerSelection[],
    extraWarnings: string[] = [],
    summaryPrefix?: string,
    completion?: Partial<VolunteerTable['completion']>,
  ): VolunteerTable | null {
    const policy = getProvincePolicy(province);
    if (!policy) {
      this.logger.warn(`No policy found for province: ${province}`);
      return null;
    }

    const allocation = calculateVolunteerAllocation(province);
    if (!allocation) return null;

    const entries: VolunteerEntry[] = [];
    const usedKeys = new Set<string>();
    const selectedItems: VolunteerCandidate[] = [];

    for (const selection of selections) {
      if (selectedItems.length >= allocation.total) break;
      if (!this.canUseCandidate(selection.item, userRank, subjectType, policy.adjustment)) continue;
      const key = this.getCandidateKey(selection.item);
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      selectedItems.push({
        ...selection.item,
        riskLevel: this.classifyVolunteerType(selection.item, userRank),
      });
    }

    entries.push(...this.buildOrderedEntries(selectedItems, userRank, subjectType, policy));

    const warnings = [
      ...this.generateWarnings(entries, policy, userRank, province),
      ...extraWarnings.filter(Boolean),
    ];
    const summary = [
      summaryPrefix,
      this.generateSummary(province, policy, allocation, entries, userRank),
    ].filter(Boolean).join('\n');

    const completionInfo = {
      required: completion?.required ?? allocation.total,
      actual: completion?.actual ?? entries.length,
      missing: completion?.missing ?? Math.max(0, allocation.total - entries.length),
      missingByType: completion?.missingByType ?? {
        rush: Math.max(0, allocation.rush - entries.filter(entry => entry.type === '冲').length),
        stable: Math.max(0, allocation.stable - entries.filter(entry => entry.type === '稳').length),
        safe: Math.max(0, allocation.safe - entries.filter(entry => entry.type === '保').length),
      },
      inputOptions: completion?.inputOptions,
      uniqueCandidates: completion?.uniqueCandidates,
      rejectedCount: completion?.rejectedCount,
      blockedReasons: completion?.blockedReasons,
      analyzedOptionKeys: completion?.analyzedOptionKeys,
      rejectedOptionKeys: completion?.rejectedOptionKeys,
    };

    return {
      province,
      subjectType,
      userRank,
      userScore,
      subjectScores,
      policy: {
        mode: policy.mode,
        examMode: policy.examMode,
        volunteers: policy.volunteers,
        majorsPerVolunteer: policy.majorsPerVolunteer,
        adjustment: policy.adjustment,
      },
      allocation,
      entries,
      warnings,
      summary,
      completion: completionInfo,
    };
  }

  /**
   * Build a single volunteer entry
   */
  private buildEntry(
    order: number,
    type: '冲' | '稳' | '保',
    item: VolunteerCandidate,
    policy: { majorsPerVolunteer: number; adjustment: boolean },
  ): VolunteerEntry {
    // Only provinces with adjustment should expose group majors as possible adjusted majors.
    let majors: string[] = [];
    if (policy.adjustment && item.majorGroup && item.majorGroupMajors?.length) {
      majors = item.majorGroupMajors.slice(0, policy.majorsPerVolunteer);
    } else {
      majors = [item.majorName].filter(Boolean);
    }

    const primaryMajorDetail = this.getPrimaryMajorDetail(item, majors);

    // Determine adjustment recommendation
    // null = 不适用（该省不存在调剂选项，如北京、浙江等专业+院校模式）
    // true = 建议服从调剂
    let adjustment: boolean | null = null;
    if (policy.adjustment) {
      // 该省有调剂选项，统一建议服从
      adjustment = true;
    }

    return {
      order,
      type,
      collegeName: item.collegeName,
      collegeCode: item.collegeCode,
      majorGroup: item.majorGroup,
      collegeGroupCode: item.collegeGroupCode,
      majorGroupCode: item.majorGroupCode,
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
      majorCode: item.majorCode,
      majorFullName: item.majorFullName,
      planCount: item.planCount,
      allGroupMajors: policy.adjustment ? item.majorGroupMajors : undefined,
      majorDetails: item.majorDetails,
      adjustment,
      avgRank: item.avgRank,
      avgScore: item.avgScore,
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

  private getPrimaryMajorDetail(item: { majorName?: string; majorDetails?: MajorDetail[] }, majors: string[]): MajorDetail | undefined {
    const details = Array.isArray(item.majorDetails) ? item.majorDetails : [];
    const primaryMajor = majors.find(Boolean) || item.majorName || '';
    return details.find(detail => detail.majorName === primaryMajor)
      || details.find(detail => detail.majorName === item.majorName)
      || details[0];
  }

  private getCandidateKey(item: { collegeName: string; majorName?: string; majorGroup?: string }): string {
    return item.majorGroup
      ? `${item.collegeName}|${item.majorGroup}`
      : `${item.collegeName}|${item.majorName || ''}`;
  }

  private classifyVolunteerType(item: VolunteerCandidate, userRank: number): '冲' | '稳' | '保' {
    return classifyVolunteerOrderType(item, userRank);
  }

  private buildOrderedEntries(
    selectedItems: VolunteerCandidate[],
    userRank: number,
    subjectType: string,
    policy: { majorsPerVolunteer: number; adjustment: boolean },
  ): VolunteerEntry[] {
    const context = { userRank, subjectType };
    return sortVolunteerCandidatesByPreference(selectedItems, context)
      .map((item, index) => {
        const score = getVolunteerOrderScore(item, context);
        return {
          ...this.buildEntry(
            index + 1,
            this.classifyVolunteerType(item, userRank),
            item,
            policy,
          ),
          orderScore: Math.round(score.orderScore),
        };
      });
  }

  private canUseCandidate(item: VolunteerCandidate, userRank: number, subjectType?: string, hasAdjustment = true): boolean {
    if (hasAdjustment) {
      const groupRisk = assessMajorGroupRisk(item.majorGroupMajors, { subjectType });
      if (groupRisk.decision === 'block') return false;
    }
    return isAdmissionRecommendationEligible({
      admissionProbability: item.admissionProbability,
      strictestAdmissionProbability: item.strictestAdmissionProbability,
      referenceRank: item.avgRank,
      userRank,
      currentRiskLevel: item.riskLevel,
    });
  }

  /**
   * Generate risk warnings
   */
  private generateWarnings(entries: VolunteerEntry[], policy: any, userRank: number, province?: string): string[] {
    const warnings: string[] = [];

    // Check if we have enough entries
    if (entries.length < policy.volunteers) {
      warnings.push(`当前只有${entries.length}个志愿，建议填满${policy.volunteers}个以降低风险`);
    }

    // Check if we have enough safe entries
    const safeCount = entries.filter(e => e.type === '保').length;
    if (safeCount < 3) {
      warnings.push('保底志愿不足3个，存在滑档风险，建议增加保底院校');
    }

    // Check for adjustment (only for provinces that have adjustment option)
    if (policy.adjustment) {
      // Add province-specific adjustment risk warning
      const adjustmentWarning = getAdjustmentWarningForPrompt(province || '');
      if (adjustmentWarning) {
        warnings.push(`⚠️ 调剂风险提示：${adjustmentWarning}`);
      }
    }

    // Check for duplicates
    const seen = new Set<string>();
    for (const entry of entries) {
      const key = `${entry.collegeName}|${entry.majorGroup || ''}`;
      if (policy.adjustment && entry.majorGroup) {
        // 有调剂的专业组模式：用 collegeName|majorGroup 去重
        if (seen.has(key)) {
          warnings.push(`发现重复志愿：${entry.collegeName}（${entry.majorGroup}），建议替换`);
        }
        seen.add(key);
      } else {
        // 非专业组模式：遍历 majors 逐个检查
        for (const major of entry.majors) {
          const mKey = `${entry.collegeName}|${major}`;
          if (seen.has(mKey)) {
            warnings.push(`发现重复志愿：${entry.collegeName} - ${major}，建议替换`);
          }
          seen.add(mKey);
        }
      }
    }

    return warnings;
  }

  /**
   * Generate strategy summary
   */
  private generateSummary(
    province: string,
    policy: any,
    allocation: { rush: number; stable: number; safe: number; total: number },
    entries: VolunteerEntry[],
    userRank: number,
  ): string {
    const rushCount = entries.filter(e => e.type === '冲').length;
    const stableCount = entries.filter(e => e.type === '稳').length;
    const safeCount = entries.filter(e => e.type === '保').length;

    let summary = `${province}志愿填报策略（共${policy.volunteers}个志愿）：\n`;
    summary += `- 冲一冲：${rushCount}个（目标位次 ${Math.round(userRank * 0.7)}~${Math.round(userRank * 0.9)}）\n`;
    summary += `- 稳一稳：${stableCount}个（目标位次 ${Math.round(userRank * 0.9)}~${Math.round(userRank * 1.2)}）\n`;
    summary += `- 保一保：${safeCount}个（目标位次 ${Math.round(userRank * 1.2)}~${Math.round(userRank * 1.8)}）\n`;

    if (policy.adjustment) {
      summary += `- 服从调剂：建议全部勾选，避免退档风险\n`;
    }

    summary += `- 志愿模式：${policy.mode}，每${policy.mode === '院校+专业组' ? '组' : '志愿'}${policy.majorsPerVolunteer}个专业`;

    return summary;
  }
}
