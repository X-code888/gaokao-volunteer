#!/usr/bin/env node

/**
 * 全省份/全科类上岸率与冲稳保审计脚本。
 *
 * 默认每 1000 位次扫一次，检查最终推荐卡片或数据库候选是否违反：
 * - 用户位次落后于参考位次却给高概率/非“冲”
 * - 低概率没有归“冲”
 * - 高概率没有归“保/垫底”
 * - “保”没有足够领先幅度
 *
 * 用法：
 *   node scripts/audit-admission-risk.js --mode=service --step=1000 --limit=8
 *   node scripts/audit-admission-risk.js --mode=fast --step=1000
 *   node scripts/audit-admission-risk.js --province=北京 --subject=综合 --step=1000
 */

require('ts-node/register');
require('tsconfig-paths/register');

const fs = require('fs');
const path = require('path');
const { Logger } = require('@nestjs/common');
const { Prisma } = require('@prisma/client');
const { PrismaService } = require('../src/prisma/prisma.service');
const { RecommendService } = require('../src/modules/recommend/recommend.service');
const { calculateAdmissionProbability } = require('../src/common/utils/admission-probability');

Logger.overrideLogger(false);

function parseArgs(argv) {
  const args = {
    mode: 'service',
    step: 1000,
    limit: 8,
    concurrency: 1,
    safeLeadRatio: 0.92,
    maxSamples: 0,
    province: '',
    subject: '',
    applicationLevel: '本科',
    out: path.resolve(process.cwd(), 'audit-admission-risk-report.json'),
    progressEvery: 50,
  };

  for (const arg of argv.slice(2)) {
    if (!arg.startsWith('--')) continue;
    const [rawKey, rawValue = 'true'] = arg.slice(2).split('=');
    const key = rawKey.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    if (['step', 'limit', 'concurrency', 'maxSamples', 'progressEvery'].includes(key)) {
      args[key] = Number(rawValue);
    } else if (key === 'safeLeadRatio') {
      args[key] = Number(rawValue);
    } else if (key in args) {
      args[key] = rawValue;
    }
  }

  if (!['service', 'fast'].includes(args.mode)) {
    throw new Error(`mode 只能是 service 或 fast，当前: ${args.mode}`);
  }
  if (!Number.isFinite(args.step) || args.step <= 0) {
    throw new Error(`step 必须是正整数，当前: ${args.step}`);
  }
  if (!Number.isFinite(args.limit) || args.limit <= 0) {
    throw new Error(`limit 必须是正整数，当前: ${args.limit}`);
  }
  args.concurrency = Math.max(1, Math.floor(args.concurrency || 1));
  return args;
}

function normalizeAdmissionSubjectType(subjectType) {
  if (subjectType && subjectType.includes('文科')) return '文科';
  if (subjectType && subjectType.includes('理科')) return '理科';
  return subjectType;
}

function normalizeApplicationLevel(applicationLevel) {
  if (applicationLevel === '专科') return '专科';
  if (applicationLevel === '全部') return '全部';
  return '本科';
}

function buildBatchSqlCondition(applicationLevel, alias = '') {
  const level = normalizeApplicationLevel(applicationLevel);
  const field = alias ? `${alias}.batch` : 'batch';
  if (level === '全部') return '';
  const hexField = `HEX(${field})`;
  const juniorConditions = [
    `${hexField} LIKE '%E4B893E7A791%'`, // 专科
    `${hexField} LIKE '%E9AB98E8818C%'`, // 高职
    `${hexField} LIKE '%E699AEE9809AE7B1BBE4BA8CE6AEB5%'`, // 普通类二段
    `${hexField} LIKE '%E5B9B3E8A18CE5BD95E58F96E4BA8CE6AEB5%'`, // 平行录取二段
  ].join(' OR ');
  if (level === '专科') {
    return ` AND (${field} IS NOT NULL AND (${juniorConditions}))`;
  }
  return ` AND (${field} IS NULL OR NOT (${juniorConditions}))`;
}

function classifyRisk(probability) {
  if (probability >= 80) return '保';
  if (probability <= 35) return '冲';
  return '稳';
}

function buildRanks(maxRank, step) {
  const ranks = new Set([1]);
  for (let rank = step; rank <= maxRank; rank += step) {
    ranks.add(rank);
  }
  if (maxRank > 0) ranks.add(maxRank);
  return [...ranks].sort((a, b) => a - b);
}

function buildRecallRanges(rank, mode) {
  const safeRank = Math.max(1, Math.floor(rank));
  const rushLowFactor = mode === 'newGaokao' ? 0.2 : 0.7;
  const rushHighFactor = mode === 'newGaokao' ? 0.95 : 0.9;
  const stableHighFactor = mode === 'newGaokao' ? 1.15 : 1.2;

  const rushLow = Math.max(1, Math.floor(safeRank * rushLowFactor));
  const rushHigh = Math.max(
    rushLow,
    Math.floor(safeRank * rushHighFactor),
    Math.min(100, safeRank + 100),
  );
  const stableLow = Math.max(rushHigh + 1, Math.floor(safeRank * rushHighFactor));
  const stableHigh = Math.max(
    stableLow,
    Math.floor(safeRank * stableHighFactor),
    Math.min(1000, safeRank + 1000),
  );
  const safeLow = Math.max(stableHigh + 1, Math.floor(safeRank * stableHighFactor));
  const safeHigh = Math.max(
    safeLow,
    Math.floor(safeRank * 2.0),
    Math.min(5000, safeRank + 5000),
  );
  const bottomLow = Math.max(safeHigh + 1, Math.floor(safeRank * 2.0));
  const bottomHigh = Math.max(
    bottomLow,
    Math.floor(safeRank * 3.0),
    Math.min(10000, safeRank + 10000),
  );

  return { rushLow, rushHigh, stableLow, stableHigh, safeLow, safeHigh, bottomLow, bottomHigh };
}

function getViolation(item, userRank, safeLeadRatio) {
  const avgRank = Number(item.avgRank);
  const probability = Number(item.admissionProbability);
  const riskLevel = item.riskLevel;

  if (!Number.isFinite(avgRank) || avgRank <= 0) {
    return { type: 'invalid_reference_rank' };
  }
  if (!Number.isFinite(probability) || probability < 5 || probability > 95) {
    return { type: 'invalid_probability' };
  }
  if (userRank > avgRank && probability > 35) {
    return { type: 'behind_but_high_probability' };
  }
  if (userRank > avgRank && riskLevel !== '冲') {
    return { type: 'behind_but_not_rush' };
  }
  if (probability <= 35 && riskLevel !== '冲') {
    return { type: 'low_probability_wrong_bucket' };
  }
  if (probability >= 80 && !['保', '垫底'].includes(riskLevel)) {
    return { type: 'high_probability_wrong_bucket' };
  }
  if (riskLevel === '冲' && probability > 35) {
    return { type: 'rush_with_non_low_probability' };
  }
  if (riskLevel === '稳' && (probability <= 35 || probability >= 80)) {
    return { type: 'stable_probability_out_of_range' };
  }
  if (riskLevel === '保' && probability < 80) {
    return { type: 'safe_with_non_high_probability' };
  }
  if (riskLevel === '垫底' && probability < 80) {
    return { type: 'bottom_with_non_high_probability' };
  }
  if (riskLevel === '保' && userRank / avgRank > safeLeadRatio) {
    return {
      type: 'safe_without_enough_lead_margin',
      leadRatio: Number((userRank / avgRank).toFixed(4)),
    };
  }
  return null;
}

async function loadSubjectPairs(prisma, args) {
  const rows = await prisma.scoreRank.findMany({
    where: {
      subjectType: { not: null },
      ...(args.province ? { province: args.province } : {}),
      ...(args.subject ? { subjectType: args.subject } : {}),
    },
    select: { province: true, subjectType: true, year: true },
    distinct: ['province', 'subjectType', 'year'],
    orderBy: [{ province: 'asc' }, { subjectType: 'asc' }, { year: 'desc' }],
  });

  const pairs = [];
  const seen = new Set();
  for (const row of rows) {
    const key = `${row.province}|${row.subjectType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const agg = await prisma.scoreRank.aggregate({
      where: { province: row.province, subjectType: row.subjectType, year: row.year },
      _max: { totalRank: true },
    });
    const maxRank = Number(agg._max.totalRank || 0);
    if (maxRank > 0) {
      pairs.push({ ...row, maxRank });
    }
  }

  const admissionOnly = await prisma.majorAdmissionScore.groupBy({
    by: ['province', 'subjectType'],
    where: {
      minRank: { not: null },
      subjectType: { not: null },
      ...(args.province ? { province: args.province } : {}),
    },
    _max: { minRank: true },
    _count: { _all: true },
  });
  for (const row of admissionOnly) {
    if (!row.subjectType) continue;
    if (args.subject && row.subjectType !== args.subject) continue;
    const key = `${row.province}|${row.subjectType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const maxRank = Number(row._max.minRank || 0);
    if (maxRank > 0) {
      pairs.push({ province: row.province, subjectType: row.subjectType, year: null, maxRank });
    }
  }

  return pairs;
}

async function loadDataGaps(prisma, auditedPairs) {
  const auditedProvinces = new Set(auditedPairs.map((p) => p.province));
  const allAdmissionProvinces = await prisma.majorAdmissionScore.findMany({
    select: { province: true },
    distinct: ['province'],
    orderBy: { province: 'asc' },
  });

  const missingRankByProvince = [];
  for (const row of allAdmissionProvinces) {
    if (auditedProvinces.has(row.province)) continue;
    const grouped = await prisma.majorAdmissionScore.groupBy({
      by: ['subjectType'],
      where: { province: row.province },
      _count: { _all: true },
      _min: { minRank: true },
      _max: { minRank: true },
    });
    missingRankByProvince.push({ province: row.province, subjectTypes: grouped });
  }

  return { missingRankByProvince };
}

async function runServiceSample(service, sample, args) {
  const result = await service.generate(
    sample.province,
    sample.subjectType,
    sample.rank,
    false,
    undefined,
    args.limit,
    undefined,
    undefined,
    30,
    undefined,
    'comprehensive',
    args.applicationLevel,
  );

  return [
    ...(result.rush || []),
    ...(result.stable || []),
    ...(result.safe || []),
    ...(result.bottom || []),
  ];
}

async function loadFastCandidates(prisma, pair) {
  const subjectType = normalizeAdmissionSubjectType(pair.subjectType);
  const batchSqlCondition = buildBatchSqlCondition(pair.applicationLevel);
  const rows = await prisma.$queryRaw`
    WITH latest_data AS (
      SELECT
        collegeName,
        majorName,
        year,
        minRank,
        minScore,
        remark,
        ROW_NUMBER() OVER (
          PARTITION BY collegeName, majorName, province, subjectType
          ORDER BY year DESC
        ) AS rn
      FROM major_admission_scores
      WHERE province = ${pair.province}
        AND subjectType = ${subjectType}
        AND minRank IS NOT NULL
        AND collegeId IS NOT NULL
        AND majorId IS NOT NULL
        ${Prisma.raw(batchSqlCondition)}
    )
    SELECT
      collegeName,
      majorName,
      year,
      CASE
        WHEN remark LIKE '%位次平均值=%' THEN
          CAST(SUBSTRING_INDEX(SUBSTRING_INDEX(remark, '位次平均值=', -1), ',', 1) AS UNSIGNED)
        ELSE minRank
      END AS avgRank,
      minScore AS avgScore
    FROM latest_data
    WHERE rn = 1
      AND minRank IS NOT NULL
  `;

  return rows
    .map((row) => ({
      collegeName: row.collegeName,
      majorName: row.majorName,
      avgRank: Number(row.avgRank),
      latestYear: Number(row.year),
    }))
    .filter((row) => Number.isFinite(row.avgRank) && row.avgRank > 0);
}

function pickFastCandidates(candidates, userRank, limit) {
  const rangesByName = buildRecallRanges(userRank, 'traditional');
  const ranges = [
    ['冲', rangesByName.rushLow, rangesByName.rushHigh, limit],
    ['稳', rangesByName.stableLow, rangesByName.stableHigh, limit],
    ['保', rangesByName.safeLow, rangesByName.safeHigh, limit],
    ['垫底', rangesByName.bottomLow, rangesByName.bottomHigh, Math.max(1, Math.floor(limit / 2))],
  ];

  const picked = [];
  for (const [riskLevel, low, high, take] of ranges) {
    const rows = candidates
      .filter((row) => row.avgRank >= low && row.avgRank <= high)
      .sort((a, b) => a.avgRank - b.avgRank)
      .slice(0, take);
    for (const row of rows) {
      const probability = calculateAdmissionProbability(userRank, [
        { year: row.latestYear || new Date().getFullYear(), minRank: row.avgRank },
      ]);
      picked.push({
        ...row,
        admissionProbability: probability,
        riskLevel: riskLevel === '垫底' && probability >= 80 ? '垫底' : classifyRisk(probability),
      });
    }
  }

  return picked;
}

async function runLimitedConcurrency(items, concurrency, worker) {
  const results = [];
  let index = 0;
  const runners = Array.from({ length: concurrency }, async () => {
    while (index < items.length) {
      const currentIndex = index;
      index += 1;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  const args = parseArgs(process.argv);
  args.applicationLevel = normalizeApplicationLevel(args.applicationLevel);
  const startedAt = new Date();
  const prisma = new PrismaService();
  const service = args.mode === 'service' ? new RecommendService(prisma) : null;

  const pairs = await loadSubjectPairs(prisma, args);
  const samples = [];
  for (const pair of pairs) {
    for (const rank of buildRanks(pair.maxRank, args.step)) {
      samples.push({ ...pair, applicationLevel: args.applicationLevel, rank });
    }
  }
  const plannedSamples = args.maxSamples > 0 ? samples.slice(0, args.maxSamples) : samples;

  const report = {
    startedAt: startedAt.toISOString(),
    finishedAt: null,
    mode: args.mode,
    applicationLevel: args.applicationLevel,
    step: args.step,
    limit: args.limit,
    concurrency: args.concurrency,
    plannedSampleCount: samples.length,
    executedSampleCount: plannedSamples.length,
    pairCount: pairs.length,
    totalCards: 0,
    violationCount: 0,
    violations: [],
    zeroResultCount: 0,
    zeroResultSamples: [],
    errorCount: 0,
    errors: [],
    byProvince: {},
    bySubject: {},
    dataGaps: null,
  };

  console.log(
    `[audit] mode=${args.mode}, pairs=${pairs.length}, samples=${plannedSamples.length}/${samples.length}, step=${args.step}, limit=${args.limit}`,
  );

  const fastCache = new Map();

  await runLimitedConcurrency(plannedSamples, args.mode === 'service' ? args.concurrency : 1, async (sample, idx) => {
    const provinceStats = report.byProvince[sample.province] ||= { samples: 0, cards: 0, zero: 0, violations: 0 };
    const subjectStats = report.bySubject[sample.subjectType] ||= { samples: 0, cards: 0, zero: 0, violations: 0 };
    provinceStats.samples += 1;
    subjectStats.samples += 1;

    try {
      let cards;
      if (args.mode === 'service') {
        cards = await runServiceSample(service, sample, args);
      } else {
        const key = `${sample.province}|${sample.subjectType}|${sample.applicationLevel}`;
        if (!fastCache.has(key)) {
          fastCache.set(key, await loadFastCandidates(prisma, sample));
        }
        cards = pickFastCandidates(fastCache.get(key), sample.rank, args.limit);
      }

      report.totalCards += cards.length;
      provinceStats.cards += cards.length;
      subjectStats.cards += cards.length;

      if (cards.length === 0) {
        report.zeroResultCount += 1;
        provinceStats.zero += 1;
        subjectStats.zero += 1;
        report.zeroResultSamples.push(sample);
      }

      for (const card of cards) {
        const violation = getViolation(card, sample.rank, args.safeLeadRatio);
        if (!violation) continue;

        report.violationCount += 1;
        provinceStats.violations += 1;
        subjectStats.violations += 1;
        report.violations.push({
          ...violation,
          province: sample.province,
          subjectType: sample.subjectType,
          userRank: sample.rank,
          collegeName: card.collegeName,
          majorName: card.majorName,
          majorGroup: card.majorGroup,
          avgRank: Number(card.avgRank),
          admissionProbability: Number(card.admissionProbability),
          riskLevel: card.riskLevel,
        });
      }
    } catch (error) {
      report.errorCount += 1;
      report.errors.push({
        province: sample.province,
        subjectType: sample.subjectType,
        userRank: sample.rank,
        message: error && error.message ? error.message : String(error),
      });
    }

    if ((idx + 1) % args.progressEvery === 0 || idx + 1 === plannedSamples.length) {
      console.log(
        `[audit] ${idx + 1}/${plannedSamples.length}, cards=${report.totalCards}, violations=${report.violationCount}, zero=${report.zeroResultCount}, errors=${report.errorCount}`,
      );
    }
  });

  report.dataGaps = await loadDataGaps(prisma, pairs);
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(args.out, JSON.stringify(report, null, 2), 'utf8');

  await prisma.$disconnect();

  console.log(
    `[audit] done. violations=${report.violationCount}, zero=${report.zeroResultCount}, errors=${report.errorCount}, report=${args.out}`,
  );

  if (report.violationCount > 0 || report.errorCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
