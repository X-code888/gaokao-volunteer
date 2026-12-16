import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { DataEnrichmentService, EnrichedRecommendation } from './data-enrichment.service';
import { RecommendService } from '../../recommend/recommend.service';
import { getProvincePolicy } from '../knowledge/province-policy';

/**
 * 候选池服务
 * 当用户勾选数不足志愿表容量时，自动补充候选
 */
@Injectable()
export class CandidatePoolService {
  private readonly logger = new Logger(CandidatePoolService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly dataEnrichmentService: DataEnrichmentService,
    private readonly recommendService: RecommendService,
  ) {}

  /**
   * 补充候选到目标数量
   * @param province 省份
   * @param subjectType 科类
   * @param userRank 用户位次
   * @param userScore 用户分数
   * @param selectedItems 已勾选的推荐项（来自推荐API）
   * @param targetCount 目标数量（志愿数 x 1.5）
   * @param sortStrategy 排序策略：'college-first' | 'major-first'
   * @param subSortStrategy 子排序策略：'personality' | 'employment' | 'comprehensive'
   * @param userPreferences 用户偏好（用于筛选补充候选）
   * @param applicationLevel 报考层次：本科/专科/全部
   * @returns 充实后的完整候选列表
   */
  async fillCandidatePool(
    province: string,
    subjectType: string,
    userRank: number,
    userScore: number | undefined,
    selectedItems: any[],
    targetCount: number,
    sortStrategy?: string,
    subSortStrategy?: string,
    userPreferences?: any,
    applicationLevel: '本科' | '专科' | '全部' = '本科',
    admissionCategory?: string,
    batchCategory?: string,
    gender?: string,
  ): Promise<EnrichedRecommendation[]> {
    this.logger.log(
      `fillCandidatePool: province=${province}, rank=${userRank}, selected=${selectedItems.length}, target=${targetCount}`,
    );

    // 1. 如果已勾选数 >= targetCount，直接充实后返回
    if (selectedItems.length >= targetCount) {
      this.logger.log(`已勾选数(${selectedItems.length}) >= 目标数(${targetCount})，直接充实返回`);
      return this.dataEnrichmentService.enrichRecommendations(
        this.toEnrichInput(selectedItems.slice(0, targetCount)),
        province,
        subjectType,
        userRank,
        applicationLevel,
        batchCategory,
        gender,
      );
    }

    // 2. 需要补充：调用推荐API获取更多候选
    const needCount = targetCount - selectedItems.length;
    this.logger.log(`需要补充 ${needCount} 个候选`);

    // 计算排序策略对应的推荐 sortStrategy
    const recommendSortStrategy = this.mapSubSortStrategy(subSortStrategy);

    // 构建排除集合（已勾选的 collegeName|majorName）
    const excludeKeys = new Set(
      selectedItems.map((item: any) => `${item.collegeName}|${item.majorName}`),
    );

    // 调用推荐API获取补充候选（多取一些，后续会过滤已勾选的）
    let recommendResult;
    try {
      recommendResult = await this.recommendService.generate(
        province,
        subjectType,
        userRank,
        false, // useHolland
        undefined, // userId
        Math.max(needCount * 2, 100), // limit - 多取一些
        userScore,
        undefined, // userSubjects
        30, // scoreRange
        userPreferences, // preferences
        recommendSortStrategy,
        applicationLevel,
        admissionCategory,
        batchCategory,
        gender,
      );
    } catch (e) {
      this.logger.warn(`推荐API调用失败: ${e}`);
      recommendResult = null;
    }

    // 合并补充候选（排除已勾选的）
    const supplementItems: any[] = [];
    if (recommendResult) {
      const allCandidates = [
        ...(recommendResult.rush || []),
        ...(recommendResult.stable || []),
        ...(recommendResult.safe || []),
        ...(recommendResult.bottom || []),
      ];

      for (const item of allCandidates) {
        const key = `${item.collegeName}|${item.majorName}`;
        if (!excludeKeys.has(key)) {
          supplementItems.push(item);
          excludeKeys.add(key); // 避免重复
        }
        if (supplementItems.length >= needCount) break;
      }
    }

    this.logger.log(`补充候选: ${supplementItems.length} 个`);

    // 3. 合并已勾选 + 补充候选
    const allItems = [...selectedItems, ...supplementItems];

    // 4. 两层排序
    const sortedItems = this.applyTwoLayerSort(
      allItems,
      sortStrategy || 'college-first',
      subSortStrategy || 'comprehensive',
      userRank,
    );

    // 5. 截取到 targetCount
    const trimmedItems = sortedItems.slice(0, targetCount);

    // 6. 充实数据
    const enrichedItems = await this.dataEnrichmentService.enrichRecommendations(
      this.toEnrichInput(trimmedItems),
      province,
      subjectType,
      userRank,
      applicationLevel,
      batchCategory,
      gender,
    );

    this.logger.log(`fillCandidatePool 完成: ${enrichedItems.length} 个`);
    return enrichedItems;
  }

  /**
   * 两层排序
   * 第一层：sortStrategy = 'college-first' -> 按院校 rankScore 排序
   *         sortStrategy = 'major-first' -> 按专业匹配度排序
   * 第二层：subSortStrategy = 'personality' -> 霍兰德匹配度
   *         subSortStrategy = 'employment' -> 就业率/薪资
   *         subSortStrategy = 'comprehensive' -> 综合加权
   */
  private applyTwoLayerSort(
    items: any[],
    sortStrategy: string,
    subSortStrategy: string,
    userRank: number,
  ): any[] {
    // 先计算每个 item 的第二层分数
    const itemsWithScore = items.map(item => ({
      ...item,
      _subSortScore: this.computeSubSortScore(item, subSortStrategy, userRank),
    }));

    // 第一层排序
    if (sortStrategy === 'major-first') {
      // 专业优先：按专业匹配度排序（有 targetMajors 匹配的排前面）
      itemsWithScore.sort((a, b) => {
        const aMatch = a._targetMajorMatch ? 1 : 0;
        const bMatch = b._targetMajorMatch ? 1 : 0;
        if (aMatch !== bMatch) return bMatch - aMatch;
        // 相同匹配度内按第二层分数排序
        return b._subSortScore - a._subSortScore;
      });
    } else {
      // 院校优先（默认）：按院校 rankScore 排序
      // rankScore 越小排名越靠前
      itemsWithScore.sort((a, b) => {
        const aRank = a._collegeRankScore ?? 9999;
        const bRank = b._collegeRankScore ?? 9999;
        if (aRank !== bRank) return aRank - bRank;
        // 相同院校排名内按第二层分数排序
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
      // 性格匹配：使用 matchScore（霍兰德匹配度）
      return item.matchScore ?? 0;
    }

    if (subSortStrategy === 'employment') {
      // 就业前景：综合就业率 + 薪资
      const employmentRate = item.employmentRate ?? 0;
      const salary = item.averageSalary ?? 0;
      // 归一化：就业率 0-100 → 0-50，薪资 0-30000 → 0-50
      return (employmentRate / 2) + (Math.min(salary, 30000) / 600);
    }

    // comprehensive（默认）：上岸概率 x 0.3 + 就业前景 x 0.3 + 院校实力 x 0.2 + 专业匹配 x 0.2
    const admissionProb = item.admissionProbability ?? 50;
    const employmentScore = this.computeEmploymentScore(item);
    const collegeScore = this.computeCollegeScore(item);
    const majorMatchScore = item.matchScore ?? 0;

    return (
      admissionProb * 0.3 +
      employmentScore * 0.3 +
      collegeScore * 0.2 +
      majorMatchScore * 0.2
    );
  }

  /**
   * 计算就业前景分数（0-100）
   */
  private computeEmploymentScore(item: any): number {
    const employmentRate = item.employmentRate ?? 50;
    const salary = item.averageSalary ?? 8000;
    // 就业率 0-100，薪资归一化到 0-100（以 30000 为上限）
    const salaryScore = Math.min(salary / 300, 100);
    return (employmentRate + salaryScore) / 2;
  }

  /**
   * 计算院校实力分数（0-100）
   */
  private computeCollegeScore(item: any): number {
    let score = 50; // 基础分
    if (item.is985) score += 20;
    if (item.is211) score += 15;
    if (item.isDoubleFirstClass) score += 10;
    // rankScore 越小排名越靠前，转换为分数
    const rankScore = item._collegeRankScore ?? item.rankScore ?? 9999;
    if (rankScore < 9999) {
      score += Math.max(0, 20 - rankScore / 50);
    }
    return Math.min(100, score);
  }

  /**
   * 将 selectedItems 转换为 enrichRecommendations 的输入格式
   */
  private toEnrichInput(items: any[]): Array<{
    collegeName: string;
    majorName: string;
    majorGroup?: string;
    majorGroupName?: string;
    majorGroupMajors?: string[];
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
  }> {
    return items.map(item => ({
      collegeName: item.collegeName,
      majorName: item.majorName,
      majorGroup: item.majorGroup,
      majorGroupName: item.majorGroupName,
      majorGroupMajors: item.majorGroupMajors,
      riskLevel: item.riskLevel || '稳',
      avgRank: item.avgRank || item.minRank || 0,
      avgScore: item.avgScore || item.minScore || 0,
      rawBatchName: item.rawBatchName ?? null,
      batchCategory: item.batchCategory ?? null,
      genderRequirement: item.genderRequirement ?? null,
      admissionRemark: item.admissionRemark ?? null,
      advisoryNote: item.advisoryNote ?? null,
      heightRequirement: item.heightRequirement ?? null,
      colorVisionRequirement: item.colorVisionRequirement ?? null,
      physicalExamTip: item.physicalExamTip ?? null,
    }));
  }

  /**
   * 将 subSortStrategy 映射为推荐API的 sortStrategy
   */
  private mapSubSortStrategy(subSortStrategy?: string): 'rank' | 'employment' | 'comprehensive' {
    switch (subSortStrategy) {
      case 'employment':
        return 'employment';
      case 'personality':
        return 'comprehensive'; // 推荐API没有 personality 策略，用 comprehensive
      default:
        return 'comprehensive';
    }
  }
}
