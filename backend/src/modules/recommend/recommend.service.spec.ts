import { RecommendService, RecommendationItem, RecommendResult } from './recommend.service';

describe('RecommendService rank probability filters', () => {
  let service: RecommendService;

  beforeEach(() => {
    service = new RecommendService({} as any);
  });

  it('filters recommendations below comprehensive or strictest probability gates', () => {
    const lowComprehensive = buildRecommendation({
      collegeName: '低概率大学',
      majorName: '极难专业',
      admissionProbability: 29,
      strictestAdmissionProbability: 80,
    });
    const lowStrictest = buildRecommendation({
      collegeName: '最严年低概率大学',
      majorName: '最严年风险专业',
      admissionProbability: 55,
      strictestAdmissionProbability: 19,
    });
    const visible = buildRecommendation({
      collegeName: '可推荐大学',
      majorName: '可推荐专业',
      admissionProbability: 55,
      strictestAdmissionProbability: 20,
    });

    const buckets = (service as any).rebucketByProbability(
      [lowComprehensive, lowStrictest, visible],
      10000,
      true,
    );

    expect(buckets.rush).toEqual([visible]);
  });

  it('calculates comprehensive and strictest-year probabilities separately', () => {
    const probabilities = (service as any).calculateAdmissionProbabilities(
      13000,
      15000,
      [
        { year: 2025, minRank: 20000 },
        { year: 2024, minRank: 10000 },
      ],
    );

    expect(probabilities.admissionProbability).toBeGreaterThan(
      probabilities.strictestAdmissionProbability,
    );
    // 13000 / 10000 = 1.30, the current piecewise curve yields 10.
    expect(probabilities.strictestAdmissionProbability).toBe(10);
  });

  it('does not bucket by score when a user rank is provided', () => {
    expect((service as any).shouldBucketByScore(550, 350337)).toBe(false);
  });

  it('allows score bucketing only when rank is missing', () => {
    expect((service as any).shouldBucketByScore(550, 0)).toBe(true);
    expect((service as any).shouldBucketByScore(550, undefined)).toBe(true);
  });

  it('attaches audited gender evidence to recommendation buckets', () => {
    const result = buildRecommendResult({
      rush: [
        buildRecommendation({
          collegeName: '理工大学',
          majorName: '计算机科学与技术',
          admissionProbability: 85,
          strictestAdmissionProbability: 80,
        }),
      ],
    });

    (service as any).applyGenderFitEvidenceToResult(result, '女');

    expect(result.rush[0].genderFitEvidence).toMatchObject({
      level: 'preferred',
      label: '理工方向不因性别降权',
      weight: 2,
    });
  });

  it('does not attach gender preference evidence to ordinary majors', () => {
    const result = buildRecommendResult({
      stable: [
        buildRecommendation({
          collegeName: '财经大学',
          majorName: '金融学',
          admissionProbability: 75,
          strictestAdmissionProbability: 70,
        }),
      ],
    });

    (service as any).applyGenderFitEvidenceToResult(result, '男');

    expect(result.stable[0].genderFitEvidence).toBeUndefined();
  });
});

function buildRecommendation(overrides: Partial<RecommendationItem>): RecommendationItem {
  return {
    collegeName: '测试大学',
    is985: false,
    is211: false,
    isDoubleFirstClass: false,
    majorName: '测试专业',
    avgRank: 10000,
    avgScore: 500,
    yearCount: 1,
    latestYear: 2025,
    riskLevel: '冲',
    ...overrides,
  };
}

function buildRecommendResult(overrides: Partial<RecommendResult>): RecommendResult {
  return {
    rush: [],
    stable: [],
    safe: [],
    bottom: [],
    ...overrides,
    meta: {
      userRank: 10000,
      province: '北京',
      subjectType: '物理',
      rushRange: [8000, 9500],
      stableRange: [9500, 11500],
      safeRange: [11500, 20000],
      totalRush: 0,
      totalStable: 0,
      totalSafe: 0,
      totalBottom: 0,
      ...overrides.meta,
    },
  };
}

