import { Controller, Get, Post, Body, Logger, UseGuards, Req, Query } from '@nestjs/common';
import { RecommendService } from './recommend.service';
import { PrismaService } from '../../prisma/prisma.service';
import { GenerateRecommendDto } from './dto/generate-recommend.dto';
import { ByCollegeRecommendDto } from './dto/by-college-recommend.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { normalizeAdmissionCategory } from '../../common/utils/admission-category';
import { normalizeBatchCategory, normalizeUserGender } from '../../common/utils/batch-context';

@Controller('api/recommend')
export class RecommendController {
  private readonly logger = new Logger(RecommendController.name);
  private readonly recommendCacheTtl = 10 * 60 * 1000;
  private readonly recommendCacheMax = 100;
  private readonly recommendAlgorithmVersion = 'top-rank-expanded-lean-v2';
  private readonly compactResponseThreshold = 1500;
  private readonly fullDetailKeepCount = 80;
  private readonly majorGroupMajorsLimit = 30;
  private readonly recommendCache = new Map<string, { data: unknown; expiry: number }>();

  constructor(
    private readonly recommendService: RecommendService,
    private readonly prisma: PrismaService,
  ) {}

  private normalizeCacheValue(value: unknown): unknown {
    if (Array.isArray(value)) {
      const normalized = value.map((item) => this.normalizeCacheValue(item));
      if (normalized.every((item) => ['string', 'number', 'boolean'].includes(typeof item))) {
        return [...normalized].sort();
      }
      return normalized;
    }

    if (value && typeof value === 'object') {
      return Object.keys(value as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          const nextValue = (value as Record<string, unknown>)[key];
          if (nextValue !== undefined && nextValue !== null && nextValue !== '') {
            acc[key] = this.normalizeCacheValue(nextValue);
          }
          return acc;
        }, {});
    }

    return value;
  }

  private cloneCacheData<T>(value: T): T {
    if (!value || typeof value !== 'object') return value;
    if (!('rush' in (value as Record<string, unknown>))) return value;
    const result = value as Record<string, unknown>;
    return {
      ...result,
      rush: Array.isArray(result.rush) ? [...result.rush] : result.rush,
      stable: Array.isArray(result.stable) ? [...result.stable] : result.stable,
      safe: Array.isArray(result.safe) ? [...result.safe] : result.safe,
      bottom: Array.isArray(result.bottom) ? [...result.bottom] : result.bottom,
      meta: result.meta && typeof result.meta === 'object'
        ? { ...(result.meta as Record<string, unknown>) }
        : result.meta,
    } as T;
  }

  private getRecommendCacheKey(userId: number | undefined, dto: GenerateRecommendDto): string {
    return JSON.stringify(this.normalizeCacheValue({
      userId,
      algorithmVersion: this.recommendAlgorithmVersion,
      dto,
    }));
  }

  private getCachedRecommend<T>(key: string): T | null {
    const cached = this.recommendCache.get(key);
    if (!cached) return null;

    if (Date.now() >= cached.expiry) {
      this.recommendCache.delete(key);
      return null;
    }

    return this.cloneCacheData(cached.data as T);
  }

  private setCachedRecommend<T>(key: string, data: T): void {
    if (this.recommendCache.size >= this.recommendCacheMax) {
      const firstKey = this.recommendCache.keys().next().value;
      if (firstKey) this.recommendCache.delete(firstKey);
    }

    this.recommendCache.set(key, {
      data,
      expiry: Date.now() + this.recommendCacheTtl,
    });
  }

  private countRecommendItems(result: any): number {
    if (!result || typeof result !== 'object') return 0;
    return ['rush', 'stable', 'safe', 'bottom']
      .reduce((sum, key) => sum + (Array.isArray(result[key]) ? result[key].length : 0), 0);
  }

  private compactClientText(value: unknown, limit: number): string | undefined {
    if (typeof value !== 'string') return undefined;
    const text = value.trim();
    if (!text) return undefined;
    return text.length > limit ? `${text.slice(0, limit)}...` : text;
  }

  private compactRecommendItemForClient(item: any, index: number): any {
    if (!item || typeof item !== 'object') return item;
    const next = { ...item };
    const keepFullDetail = index < this.fullDetailKeepCount;

    if (!keepFullDetail) {
      delete next.collegeDesc;
      delete next.majorDesc;
      delete next.collegeReviewSummary;
    } else {
      next.collegeDesc = this.compactClientText(next.collegeDesc, 120);
      next.majorDesc = this.compactClientText(next.majorDesc, 120);
      next.collegeReviewSummary = this.compactClientText(next.collegeReviewSummary, 120);
    }

    if (Array.isArray(next.majorGroupMajors)) {
      const majors = next.majorGroupMajors
        .filter((major: unknown): major is string => typeof major === 'string' && major.trim().length > 0)
        .map((major: string) => major.trim());
      next.majorGroupMajorsCount = majors.length;
      next.majorGroupMajors = majors.slice(0, this.majorGroupMajorsLimit);
    }

    delete next.matchDetails;
    delete next.maxMatchScore;
    delete next.categoryMultiplier;
    return next;
  }

  private compactRecommendResultForClient<T>(result: T): T {
    const total = this.countRecommendItems(result);
    if (total <= this.compactResponseThreshold) return result;

    let index = 0;
    const compactBucket = (items: any[] | undefined) => Array.isArray(items)
      ? items.map((item) => this.compactRecommendItemForClient(item, index++))
      : items;

    return {
      ...(result as Record<string, unknown>),
      rush: compactBucket((result as any).rush),
      stable: compactBucket((result as any).stable),
      safe: compactBucket((result as any).safe),
      bottom: compactBucket((result as any).bottom),
      meta: {
        ...((result as any).meta || {}),
        clientCompacted: true,
        fullDetailKeepCount: this.fullDetailKeepCount,
        majorGroupMajorsLimit: this.majorGroupMajorsLimit,
      },
    } as T;
  }

  /**
   * POST /api/recommend/generate
   * 五步法推荐算法
   * 支持输入分数或位次，至少提供一个
   */
  @Get('admission-tracks')
  async admissionTracks(@Query('province') province?: string) {
    const tracks = await this.recommendService.getAdmissionTracks(province);
    return {
      code: 0,
      message: 'success',
      data: tracks,
    };
  }

  @Post('generate')
  @UseGuards(JwtAuthGuard)
  async generate(@Body() dto: GenerateRecommendDto, @Req() req?: any) {

    // 验证：rank 和 score 至少提供一个
    if (!dto.rank && !dto.score) {
      return {
        code: 400,
        message: '位次(rank)和分数(score)至少提供一个',
        data: null,
      };
    }

    const userId: number | undefined = req?.user?.id;

    const limitLabel = dto.limit && dto.limit > 0 ? dto.limit : '不限';

    // 构建用户偏好参数
    const preferences = {
      regionPreference: dto.regionPreference,
      regionPreferenceMode: dto.regionPreferenceMode,
      collegePreference: dto.collegePreference,
      tuitionPreference: dto.tuitionPreference,
      targetMajors: dto.targetMajors,
      priorityStrategy: dto.priorityStrategy,
      requirePostgrad: dto.requirePostgrad,
    };
    const hasPreferences = preferences.regionPreference?.length || preferences.collegePreference?.length ||
      (preferences.tuitionPreference && preferences.tuitionPreference !== '不限') ||
      preferences.targetMajors?.length || preferences.priorityStrategy || preferences.requirePostgrad;

    const cacheKey = this.getRecommendCacheKey(userId, dto);
    const cachedResult = this.getCachedRecommend(cacheKey);
    if (cachedResult) {
      const filtered = await this.filterVolunteerBlacklist(cachedResult, userId, dto);
      return {
        code: 0,
        message: 'success',
        data: filtered,
      };
    }

    const result = await this.recommendService.generate(
      dto.province,
      dto.subjectType,
      dto.rank || 0,
      dto.useHolland,
      userId,
      dto.limit,
      dto.score,
      dto.userSubjects,
      dto.scoreRange,
      hasPreferences ? preferences : undefined,
      (dto.sortStrategy as any) || 'comprehensive',
      dto.applicationLevel as any,
      dto.admissionCategory,
      dto.batchCategory,
      dto.gender,
      {
        heightCm: dto.heightCm,
        hasColorBlindness: dto.hasColorBlindness,
        hasColorWeakness: dto.hasColorWeakness,
      },
      dto.rawBatchName,
    );
    const clientResult = this.compactRecommendResultForClient(result);
    this.setCachedRecommend(cacheKey, clientResult);
    const filteredResult = await this.filterVolunteerBlacklist(clientResult, userId, dto);

    return {
      code: 0,
      message: 'success',
      data: filteredResult,
    };
  }

  private async filterVolunteerBlacklist(result: any, userId: number | undefined, dto: GenerateRecommendDto) {
    if (!userId || !result) return result;
    const rows = await this.prisma.userVolunteerBlacklist.findMany({
      where: { userId },
      select: { optionKey: true },
    });
    if (rows.length === 0) return result;
    const keys = new Set(rows.map(row => row.optionKey));
    const buildKey = (item: any) => [
      dto.province,
      normalizeAdmissionCategory(dto.admissionCategory, dto.subjectType),
      dto.subjectType,
      dto.applicationLevel || '',
      normalizeBatchCategory(dto.batchCategory, 'regular'),
      normalizeUserGender(dto.gender) || '',
      item.collegeName,
      item.majorGroup || item.majorName || '',
    ].map(value => String(value || '').trim()).join('|');
    const filter = (items: any[] = []) => items.filter(item => !keys.has(buildKey(item)));
    return {
      ...result,
      rush: filter(result.rush),
      stable: filter(result.stable),
      safe: filter(result.safe),
      bottom: filter(result.bottom),
    };
  }

  /**
   * GET /api/recommend/score-to-rank
   * 分数转位次预览（输入分数，返回推导的位次）
   */
  @Get('score-to-rank')
  async scoreToRank(
    @Query('province') province: string,
    @Query('subjectType') subjectType: string,
    @Query('score') score: string,
  ) {
    if (!province || !subjectType || !score) {
      return { code: 400, message: '参数不完整', data: null };
    }

    const result = await this.recommendService.scoreToRankPreview(
      province,
      subjectType,
      Number(score),
    );

    return { code: 0, data: result };
  }

  /**
   * POST /api/recommend/by-college
   * 按院校查询推荐专业
   */
  @Post('by-college')
  @UseGuards(JwtAuthGuard)
  async byCollege(@Body() dto: ByCollegeRecommendDto) {

    const result = await this.recommendService.byCollege(
      dto.province,
      dto.subjectType,
      dto.rank,
      dto.collegeName,
      dto.applicationLevel as any,
      dto.admissionCategory,
      dto.batchCategory,
      dto.gender,
      {
        heightCm: dto.heightCm,
        hasColorBlindness: dto.hasColorBlindness,
        hasColorWeakness: dto.hasColorWeakness,
      },
    );

    return {
      code: 0,
      message: 'success',
      data: result,
    };
  }
}
