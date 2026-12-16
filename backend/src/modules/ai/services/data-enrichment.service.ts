import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { calculateAdmissionProbability } from '../../../common/utils/admission-probability';
import { classifyAdmissionRisk } from '../../../common/utils/risk-bucket';
import {
  normalizeBatchCategory,
  normalizeUserGender,
  userGenderToRequirement,
} from '../../../common/utils/batch-context';
import { buildGenderFitEvidence } from '../knowledge/gender-source-audit';
import type { GenderFitEvidence } from '../knowledge/gender-source-audit';

const PLAN_REFERENCE_YEAR = 2026;
const LATEST_ACTUAL_ADMISSION_YEAR = 2025;

function toAdmissionReferenceYear(year: number): number {
  const safeYear = Math.round(Number(year));
  if (!Number.isFinite(safeYear)) return year;
  return safeYear >= PLAN_REFERENCE_YEAR ? LATEST_ACTUAL_ADMISSION_YEAR : safeYear;
}

type ApplicationLevel = '本科' | '专科' | '全部';

export interface MajorDetail {
  majorName: string;
  majorId?: number;
  majorDesc?: string;
  majorCategory?: string;
  majorDegree?: string;
  averageSalary?: number;
  employmentRate?: number;
}

export interface EnrichedRecommendation {
  collegeName: string;
  majorName: string;
  majorGroup?: string;
  majorGroupName?: string;
  majorGroupMajors?: string[];
  majorDetails?: MajorDetail[];
  riskLevel: string;
  avgRank: number;
  avgScore: number;
  rawBatchName?: string | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  genderFitEvidence?: GenderFitEvidence;
  // College details
  collegeId?: number;
  collegeDesc?: string;
  collegeProvince?: string;
  collegeCity?: string;
  collegeLevel?: string;
  collegeNature?: string;
  is985?: boolean;
  is211?: boolean;
  isDoubleFirstClass?: boolean;
  // Major details
  majorId?: number;
  majorDesc?: string;
  majorCategory?: string;
  majorDegree?: string;
  averageSalary?: number;
  employmentRate?: number;
  postgradRate?: number;
  // Multi-year admission data
  yearData?: { year: number; minRank: number; minScore: number }[];
  // Admission probability (0-100)
  admissionProbability?: number;
  strictestAdmissionProbability?: number;
}

@Injectable()
export class DataEnrichmentService {
  private readonly logger = new Logger(DataEnrichmentService.name);

  constructor(private readonly prisma: PrismaService) {}

  private normalizeApplicationLevel(applicationLevel?: string): ApplicationLevel {
    if (applicationLevel === '专科') return '专科';
    if (applicationLevel === '全部') return '全部';
    return '本科';
  }

  private buildBatchPrismaConditions(applicationLevel?: string): any[] {
    this.normalizeApplicationLevel(applicationLevel);
    return [];
  }

  private isJuniorCollegeBatch(batch?: string | null): boolean {
    if (!batch) return false;
    return (
      batch.includes('专科') ||
      batch.includes('高职') ||
      batch.includes('普通类二段') ||
      batch.includes('平行录取二段')
    );
  }

  private matchesApplicationLevelBatch(batch: string | null | undefined, applicationLevel?: string): boolean {
    const level = this.normalizeApplicationLevel(applicationLevel);
    if (level === '全部') return true;
    const isJunior = this.isJuniorCollegeBatch(batch);
    return level === '专科' ? isJunior : !isJunior;
  }

  /**
   * Enrich a list of recommendations with detailed data from DB
   */
  async enrichRecommendations(
    items: Array<{
      collegeName: string;
      majorName: string;
      majorGroup?: string;
      majorGroupName?: string;
      majorGroupMajors?: string[];
      majorDetails?: MajorDetail[];
      riskLevel: string;
      avgRank: number;
      avgScore: number;
      admissionProbability?: number;
      strictestAdmissionProbability?: number;
      rawBatchName?: string | null;
      batchCategory?: string | null;
      genderRequirement?: string | null;
      admissionRemark?: string | null;
      advisoryNote?: string | null;
      heightRequirement?: string | null;
      colorVisionRequirement?: string | null;
      physicalExamTip?: string | null;
    }>,
    province: string,
    subjectType: string,
    userRank: number,
    applicationLevel: ApplicationLevel = '本科',
    batchCategory?: string,
    gender?: string,
  ): Promise<EnrichedRecommendation[]> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    if (items.length === 0) return [];

    const t = Date.now();

    // Collect unique names for batch query
    const collegeNames = [...new Set(items.map(i => i.collegeName))];
    const majorNames = [...new Set(items.flatMap(i => [i.majorName, ...(i.majorGroupMajors || [])]).filter(Boolean))];

    // Parallel batch queries
    const [colleges, majors, admissionData] = await Promise.all([
      this.queryColleges(collegeNames),
      this.queryMajors(majorNames),
      this.queryAdmissionData(collegeNames, majorNames, province, subjectType, applicationLevel, batchCategory, gender),
    ]);

    // Build lookup maps
    const collegeMap = new Map(colleges.map(c => [c.name, c]));
    const majorMap = new Map(majors.map(m => [m.name, m]));
    const admissionMap = new Map<string, { year: number; minRank: number; minScore: number }[]>();

    for (const record of admissionData) {
      const key = `${record.collegeName}|${record.majorName}`;
      if (!admissionMap.has(key)) admissionMap.set(key, []);
      admissionMap.get(key)!.push({
        year: toAdmissionReferenceYear(record.year),
        minRank: record.minRank ?? 0,
        minScore: record.minScore ?? 0,
      });
    }

    // Enrich each item
    const enriched: EnrichedRecommendation[] = items.map(item => {
      const college = collegeMap.get(item.collegeName);
      const majorDetailNames = [...new Set([item.majorName, ...(item.majorGroupMajors || [])].filter(Boolean))];
      const majorDetails = majorDetailNames.map((majorName) => {
        const detail = majorMap.get(majorName);
        return {
          majorName,
          majorId: detail?.id,
          majorDesc: detail?.description?.substring(0, 200),
          majorCategory: detail?.category ?? undefined,
          majorDegree: detail?.degree ?? undefined,
          averageSalary: detail?.averageSalary ? Number(detail.averageSalary) : undefined,
          employmentRate: detail?.employmentRate ? Number(detail.employmentRate) : undefined,
        };
      });
      const major = majorDetails.find(detail => detail.majorName === item.majorName) || majorDetails[0];
      const key = `${item.collegeName}|${item.majorName}`;
      const yearData = admissionMap.get(key) || [];

      // Sort year data by year descending
      yearData.sort((a, b) => b.year - a.year);

      const probabilityYearData = this.buildProbabilityYearData(item, yearData);

      // Calculate admission probability (指数衰减加权算法)
      const calculatedAdmissionProbability = calculateAdmissionProbability(
        userRank,
        probabilityYearData,
      );
      const admissionProbability = item.admissionProbability ?? calculatedAdmissionProbability;
      const strictestAdmissionProbability =
        item.strictestAdmissionProbability ??
        this.calculateStrictestAdmissionProbability(userRank, probabilityYearData, item.avgRank);
      const riskLevel = classifyAdmissionRisk({
        admissionProbability,
        strictestAdmissionProbability,
        referenceRank: item.avgRank,
        userRank,
        currentRiskLevel: item.riskLevel,
      });

      const genderFitEvidence = buildGenderFitEvidence({
        userGender: gender,
        genderRequirement: item.genderRequirement,
        majorName: item.majorName,
        majorGroupMajors: item.majorGroupMajors,
        rawBatchName: item.rawBatchName,
        admissionRemark: item.admissionRemark,
        advisoryNote: item.advisoryNote,
        heightRequirement: item.heightRequirement,
        colorVisionRequirement: item.colorVisionRequirement,
        physicalExamTip: item.physicalExamTip,
      });

      return {
        ...item,
        riskLevel,
        genderFitEvidence,
        // College details
        collegeId: college?.id,
        collegeDesc: college?.description?.substring(0, 200),
        collegeProvince: college?.province ?? undefined,
        collegeCity: college?.city ?? undefined,
        collegeLevel: college?.level ?? undefined,
        collegeNature: college?.nature ?? undefined,
        is985: college?.is985 ?? false,
        is211: college?.is211 ?? false,
        isDoubleFirstClass: college?.isDoubleFirstClass ?? false,
        // Major details
        majorId: major?.majorId,
        majorDesc: major?.majorDesc,
        majorCategory: major?.majorCategory ?? undefined,
        majorDegree: major?.majorDegree ?? undefined,
        averageSalary: major?.averageSalary,
        employmentRate: major?.employmentRate,
        majorDetails,
        postgradRate: college?.postgradRate ? Number(college.postgradRate) : undefined,
        // Admission data
        yearData,
        admissionProbability,
        strictestAdmissionProbability,
      };
    });

    this.logger.log(`enrichRecommendations: ${items.length} items in ${Date.now() - t}ms`);
    return enriched;
  }

  /**
   * Query colleges in batch
   */
  private async queryColleges(collegeNames: string[]) {
    if (collegeNames.length === 0) return [];
    return this.prisma.college.findMany({
      where: { name: { in: collegeNames } },
      select: {
        id: true,
        name: true,
        province: true,
        city: true,
        level: true,
        nature: true,
        is985: true,
        is211: true,
        isDoubleFirstClass: true,
        description: true,
        rankScore: true,
        postgradRate: true,
      },
    });
  }

  private buildProbabilityYearData(
    item: { majorGroup?: string; avgRank: number },
    yearData: { year: number; minRank: number; minScore: number }[],
  ): Array<{ year: number; minRank: number }> {
    if (item.majorGroup && Number.isFinite(item.avgRank) && item.avgRank > 0) {
      const years = yearData.map((row) => row.year).filter((year) => Number.isFinite(year));
      const latestYear = years.length > 0 ? Math.min(2025, Math.max(...years)) : 2025;
      return [{ year: latestYear, minRank: Math.max(1, Math.round(Number(item.avgRank))) }];
    }

    return yearData.map(y => ({ year: y.year, minRank: y.minRank }));
  }

  private calculateStrictestAdmissionProbability(
    userRank: number,
    yearData: Array<{ year: number; minRank: number }>,
    fallbackRank: number,
  ): number | undefined {
    const validData = yearData.filter(
      (item) => Number.isFinite(item.year) && Number.isFinite(item.minRank) && item.minRank > 0,
    );
    const strictestRank = validData.length > 0
      ? Math.min(...validData.map((item) => item.minRank))
      : Number(fallbackRank);
    if (!Number.isFinite(strictestRank) || strictestRank <= 0) return undefined;
    const latestYear = validData.length > 0
      ? Math.max(...validData.map((item) => item.year))
      : 2025;
    return calculateAdmissionProbability(userRank, [
      { year: latestYear, minRank: Math.max(1, Math.round(strictestRank)) },
    ]);
  }

  /**
   * Query majors in batch
   */
  private async queryMajors(majorNames: string[]) {
    if (majorNames.length === 0) return [];
    return this.prisma.major.findMany({
      where: { name: { in: majorNames } },
      select: {
        id: true,
        name: true,
        category: true,
        degree: true,
        description: true,
        averageSalary: true,
        employmentRate: true,
      },
    });
  }

  /**
   * Query multi-year admission data for the given colleges/majors in the user's province
   */
  private async queryAdmissionData(
    collegeNames: string[],
    majorNames: string[],
    province: string,
    subjectType: string,
    applicationLevel: ApplicationLevel = '本科',
    batchCategory?: string,
    gender?: string,
  ) {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    if (collegeNames.length === 0 || majorNames.length === 0) return [];
    this.buildBatchPrismaConditions(applicationLevel);
    const normalizedBatchCategory = normalizeBatchCategory(batchCategory, 'regular');
    const normalizedGender = normalizeUserGender(gender);
    const genderRequirement = userGenderToRequirement(normalizedGender);
    const contextConditions: any[] = [];
    if (normalizedBatchCategory !== 'all') {
      contextConditions.push({ batchCategory: normalizedBatchCategory });
    }
    if (genderRequirement) {
      contextConditions.push({
        OR: [
          { genderRequirement: null },
          { genderRequirement: 'unknown' },
          { genderRequirement: 'both' },
          { genderRequirement },
        ],
      });
    }

    // Query in batches to avoid too many params
    const BATCH = 50;
    const results: Array<{
      collegeName: string;
      majorName: string;
      year: number;
      minRank: number | null;
      minScore: number | null;
      rawBatchName: string | null;
      batchCategory: string | null;
      genderRequirement: string | null;
    }> = [];

    for (let i = 0; i < collegeNames.length; i += BATCH) {
      const batch = collegeNames.slice(i, i + BATCH);
      const rows = await this.prisma.majorAdmissionScore.findMany({
        where: {
          collegeName: { in: batch },
          majorName: { in: majorNames },
          province,
          subjectType,
          minRank: { not: null },
          ...(contextConditions.length ? { AND: contextConditions } : {}),
        },
        select: {
          collegeName: true,
          majorName: true,
          year: true,
          minRank: true,
          minScore: true,
          batch: true,
          rawBatchName: true,
          batchCategory: true,
          genderRequirement: true,
        },
        orderBy: { year: 'desc' },
        take: 2000,
      });
      results.push(
        ...(rows as any[]).filter((row) => this.matchesApplicationLevelBatch(row.batch, applicationLevel)),
      );
    }

    return results;
  }
}
