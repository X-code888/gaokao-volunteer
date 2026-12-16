import { Injectable } from '@nestjs/common';
import { calculateVolunteerAllocation, getProvincePolicy } from '../knowledge/province-policy';
import { assessMajorGroupRisk, assessMajorRisk } from '../knowledge/major-risk-knowledge';
import { VolunteerEntry, VolunteerTable } from './volunteer-table.service';

export type QualityReadiness = 'ready' | 'needs-review' | 'needs-recheck' | 'insufficient' | 'failed';
export type QualityIssueSeverity = 'blocking' | 'warning';

export interface QualityIssue {
  code: string;
  severity: QualityIssueSeverity;
  message: string;
  entryOrder?: number;
  entryKey?: string;
}

export interface QualityGateResult {
  readiness: QualityReadiness;
  blockingIssues: QualityIssue[];
  warningIssues: QualityIssue[];
  approvedEntryKeys: string[];
  rejectedEntryKeys: string[];
  confidenceSummary: string;
  checkedAt: string;
}

interface EvaluateOptions {
  manualEdited?: boolean;
  requireFullCount?: boolean;
  checkSafeTarget?: boolean;
  subjectType?: string;
  forceFill?: boolean;
}

const SAFE_MIN_PROBABILITY = 80;
const STRICT_SAFE_MIN_PROBABILITY = 50;
@Injectable()
export class QualityGateService {
  evaluate(
    table: VolunteerTable | any,
    options: EvaluateOptions = {},
  ): QualityGateResult {
    const entries = this.getEntries(table);
    const blockingIssues: QualityIssue[] = [];
    const warningIssues: QualityIssue[] = [];
    const rejectedEntryKeys = new Set<string>();
    const approvedEntryKeys = new Set<string>();
    const allocation = calculateVolunteerAllocation(table?.province);
    const required = Number(
      table?.policy?.volunteers
      || table?.completion?.required
      || allocation?.total
      || entries.length,
    );
    const hasAdjustment = Boolean(table?.policy?.adjustment ?? getProvincePolicy(table?.province)?.adjustment);

    if (!table || !Array.isArray(table.entries)) {
      blockingIssues.push({
        code: 'invalid-table',
        severity: 'blocking',
        message: '志愿表结构异常，无法完成质量检查。',
      });
    }

    if ((options.requireFullCount ?? true) && required > 0 && entries.length < required) {
      blockingIssues.push({
        code: 'insufficient-count',
        severity: 'blocking',
        message: `志愿数量不足：当前${entries.length}个，省份要求${required}个。`,
      });
    }

    const duplicateKeys = this.findDuplicateKeys(entries, hasAdjustment);
    const seenEntryKeys = new Set<string>();
    for (const entry of entries) {
      const key = this.entryKey(entry, hasAdjustment);
      if (!key) continue;
      const isRepeatedDuplicate = duplicateKeys.has(key) && seenEntryKeys.has(key);
      seenEntryKeys.add(key);
      if (isRepeatedDuplicate) {
        blockingIssues.push({
          code: 'duplicate-entry',
          severity: 'blocking',
          message: `${entry.collegeName} ${entry.majorGroup ? `专业组${entry.majorGroup}` : (entry.majors?.[0] || '')} 重复，需要替换或删除。`,
          entryOrder: entry.order,
          entryKey: key,
        });
        rejectedEntryKeys.add(key);
        continue;
      }

      const majorRisk = this.getEntryMajorRisk(entry, options.subjectType || table?.subjectType);
      if (majorRisk.decision === 'block' || majorRisk.decision === 'penalty') {
        warningIssues.push({
          code: 'major-risk-warning',
          severity: 'warning',
          message: `${entry.collegeName} ${majorRisk.majorName} 专业风险偏高：${majorRisk.reasons.join('；') || majorRisk.tags.join('、')}。`,
          entryOrder: entry.order,
          entryKey: key,
        });
      }

      const groupRisk = hasAdjustment ? this.getGroupRisk(entry, options.subjectType || table?.subjectType) : { severe: false, riskyMajors: [] as string[], trendLabel: '' };
      if (groupRisk.severe) {
        const issue = {
          code: 'severe-group-risk',
          severity: (options.forceFill ? 'warning' : 'blocking') as QualityIssueSeverity,
          message: `${entry.collegeName}${entry.majorGroup ? ` 专业组${entry.majorGroup}` : ''} 同组高风险专业占比较高：${groupRisk.riskyMajors.slice(0, 6).join('、')}。${groupRisk.trendLabel}`,
          entryOrder: entry.order,
          entryKey: key,
        };
        if (options.forceFill) {
          warningIssues.push(issue);
        } else {
          blockingIssues.push(issue);
          rejectedEntryKeys.add(key);
          continue;
        }
      }

      if (entry.type === '保') {
        const probability = this.toFiniteNumber(entry.admissionProbability);
        const strictestProbability = this.toFiniteNumber(entry.strictestAdmissionProbability);
        if (probability !== undefined && probability < SAFE_MIN_PROBABILITY) {
          blockingIssues.push({
            code: 'unsafe-safe-probability',
            severity: 'blocking',
            message: `${entry.collegeName} 被放在保底区，但综合上岸率${probability}%低于${SAFE_MIN_PROBABILITY}%。`,
            entryOrder: entry.order,
            entryKey: key,
          });
          rejectedEntryKeys.add(key);
          continue;
        }
        if (strictestProbability !== undefined && strictestProbability < STRICT_SAFE_MIN_PROBABILITY) {
          blockingIssues.push({
            code: 'unsafe-safe-strictest-probability',
            severity: 'blocking',
            message: `${entry.collegeName} 被放在保底区，但最严年概率${strictestProbability}%低于${STRICT_SAFE_MIN_PROBABILITY}%。`,
            entryOrder: entry.order,
            entryKey: key,
          });
          rejectedEntryKeys.add(key);
          continue;
        }
        if (probability === undefined || strictestProbability === undefined) {
          warningIssues.push({
            code: 'safe-probability-missing',
            severity: 'warning',
            message: `${entry.collegeName} 保底区概率数据不完整，建议人工核对近年录取位次。`,
            entryOrder: entry.order,
            entryKey: key,
          });
        }
      }

      if (groupRisk.riskyMajors.length > 0) {
        warningIssues.push({
          code: 'group-risk-warning',
          severity: 'warning',
          message: `${entry.collegeName}${entry.majorGroup ? ` 专业组${entry.majorGroup}` : ''} 含需谨慎调剂专业：${groupRisk.riskyMajors.slice(0, 5).join('、')}。`,
          entryOrder: entry.order,
          entryKey: key,
        });
      }

      approvedEntryKeys.add(key);
    }

    const safeTarget = allocation?.safe ?? Math.min(3, required);
    const safeCount = entries.filter(entry => entry.type === '保').length;
    if ((options.checkSafeTarget ?? true) && safeTarget > 0 && safeCount < Math.min(safeTarget, required)) {
      blockingIssues.push({
        code: 'insufficient-safe-count',
        severity: 'blocking',
        message: `保底志愿数量不足：当前${safeCount}个，目标${safeTarget}个。`,
      });
    }

    if (options.manualEdited) {
      warningIssues.push({
        code: 'manual-edited',
        severity: 'warning',
        message: '这张表经过人工修改，保存或追问前建议重新风控。',
      });
    }

    const readiness = this.getReadiness(blockingIssues, entries.length, required, Boolean(options.manualEdited));
    return {
      readiness,
      blockingIssues,
      warningIssues,
      approvedEntryKeys: Array.from(approvedEntryKeys),
      rejectedEntryKeys: Array.from(rejectedEntryKeys),
      confidenceSummary: this.buildSummary(readiness, blockingIssues, warningIssues),
      checkedAt: new Date().toISOString(),
    };
  }

  attachQualityGate<T extends Record<string, any>>(
    table: T | null | undefined,
    options: EvaluateOptions = {},
  ): T | null | undefined {
    if (!table) return table;
    return {
      ...table,
      qualityGate: this.evaluate(table, options),
      manualEdited: Boolean(options.manualEdited ?? table.manualEdited),
    };
  }

  private getReadiness(
    blockingIssues: QualityIssue[],
    actualCount: number,
    required: number,
    manualEdited: boolean,
  ): QualityReadiness {
    if (blockingIssues.some(issue => issue.code === 'invalid-table')) return 'failed';
    if (blockingIssues.some(issue => issue.code === 'insufficient-count') || (required > 0 && actualCount < required)) {
      return 'insufficient';
    }
    if (blockingIssues.length > 0) return 'needs-review';
    if (manualEdited) return 'needs-recheck';
    return 'ready';
  }

  private buildSummary(
    readiness: QualityReadiness,
    blockingIssues: QualityIssue[],
    warningIssues: QualityIssue[],
  ): string {
    if (readiness === 'ready') {
      return warningIssues.length
        ? `质量门禁通过，剩余${warningIssues.length}项为提示级风险。`
        : '质量门禁通过，未发现阻断级问题。';
    }
    if (readiness === 'insufficient') {
      return '合格志愿数量不足，系统不建议把低质量候选硬塞进表。';
    }
    if (readiness === 'failed') {
      return '志愿表结构异常，暂时无法作为终稿使用。';
    }
    if (readiness === 'needs-recheck') {
      return '这张表经过人工修改，旧质量结论已失效，建议按当前表重新风控。';
    }
    return `仍有${blockingIssues.length}个阻断级问题，建议修正后再作为终稿。`;
  }

  private getEntries(table: VolunteerTable | any): VolunteerEntry[] {
    return Array.isArray(table?.entries) ? table.entries : [];
  }

  private findDuplicateKeys(entries: VolunteerEntry[], hasAdjustment: boolean): Set<string> {
    const counts = new Map<string, number>();
    for (const entry of entries) {
      const key = this.entryKey(entry, hasAdjustment);
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return new Set(Array.from(counts.entries()).filter(([, count]) => count > 1).map(([key]) => key));
  }

  private entryKey(entry: VolunteerEntry, hasAdjustment = true): string {
    const college = String(entry.collegeName || '').trim();
    if (!college) return '';
    const group = String(entry.majorGroup || '').trim();
    if (hasAdjustment && group) return `${college}|${group}`;
    const major = Array.isArray(entry.majors) ? String(entry.majors[0] || '').trim() : '';
    return `${college}|${major}`;
  }

  private getGroupRisk(entry: VolunteerEntry, subjectType?: string): { severe: boolean; riskyMajors: string[]; trendLabel: string } {
    const majors = Array.isArray(entry.allGroupMajors) && entry.allGroupMajors.length
      ? entry.allGroupMajors
      : (Array.isArray(entry.majors) ? entry.majors : []);
    if (!majors.length) return { severe: false, riskyMajors: [], trendLabel: '' };

    const groupRisk = assessMajorGroupRisk(majors, { subjectType });
    const trend = this.assessEntryAdmissionTrend(entry);
    const probability = this.toFiniteNumber(entry.admissionProbability);
    const strictestProbability = this.toFiniteNumber(entry.strictestAdmissionProbability);
    const protectedByTrend = trend.isProtective &&
      (probability === undefined || probability >= 55) &&
      (strictestProbability === undefined || strictestProbability >= 35);
    return {
      severe: groupRisk.decision === 'block' && !protectedByTrend,
      riskyMajors: groupRisk.riskyMajors,
      trendLabel: trend.label ? ` ${trend.label}。` : '',
    };
  }

  private assessEntryAdmissionTrend(entry: VolunteerEntry | any): { isProtective: boolean; label: string } {
    const rows = Array.isArray(entry.yearData)
      ? entry.yearData
          .map((row: any) => ({ year: Number(row.year), minRank: Number(row.minRank) }))
          .filter((row: any) => Number.isFinite(row.year) && Number.isFinite(row.minRank) && row.minRank > 0)
          .sort((a: any, b: any) => b.year - a.year)
      : [];
    const latest = rows[0];
    const previous = rows[1];
    let isProtective = false;
    if (latest && previous) {
      const rankChangeRatio = (previous.minRank - latest.minRank) / Math.max(previous.minRank, 1);
      isProtective = rankChangeRatio <= 0.08;
    }
    const probability = this.toFiniteNumber(entry.admissionProbability);
    const strictestProbability = this.toFiniteNumber(entry.strictestAdmissionProbability);
    if (!latest && probability !== undefined) {
      isProtective = probability >= 70 && (strictestProbability === undefined || strictestProbability >= 45);
    }
    return {
      isProtective,
      label: latest
        ? `近年位次趋势${isProtective ? '可支撑保留' : '需复核'}`
        : probability !== undefined
          ? `按上岸率${probability}%趋势兜底`
          : '缺少近年位次趋势',
    };
  }

  private getEntryMajorRisk(entry: VolunteerEntry, subjectType?: string): { decision: string; majorName: string; tags: string[]; reasons: string[] } {
    const majorName = Array.isArray(entry.majors) ? String(entry.majors[0] || '').trim() : '';
    const risk = assessMajorRisk({
      majorName,
      majorCategory: entry.majorCategory,
      majorDesc: entry.majorDesc,
      subjectType,
      admissionProbability: entry.admissionProbability,
      evidenceTexts: [entry.majorCategory, entry.majorDesc].filter(Boolean) as string[],
    });
    return {
      decision: risk.decision,
      majorName,
      tags: risk.tags,
      reasons: risk.reasons,
    };
  }

  private toFiniteNumber(value: unknown): number | undefined {
    const num = Number(value);
    return Number.isFinite(num) ? num : undefined;
  }
}
