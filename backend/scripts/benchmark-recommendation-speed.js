#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const backendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(backendRoot, '..');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]]) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

loadEnv(path.join(repoRoot, '.env'));
loadEnv(path.join(backendRoot, '.env'));

function parseCsvEnv(name) {
  const raw = process.env[name];
  if (!raw) return null;
  const values = raw.split(',').map((item) => item.trim()).filter(Boolean);
  return values.length ? values : null;
}

function parsePositiveIntEnv(name, defaultValue) {
  const raw = process.env[name];
  if (!raw) return defaultValue;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got: ${raw}`);
  }
  return Math.floor(value);
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

function average(values) {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function normalizeLimit(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

function pickRows(rows, requestedProvinces) {
  const byProvince = new Map();
  for (const row of rows) {
    if (requestedProvinces?.length && !requestedProvinces.includes(row.province)) continue;
    const existing = byProvince.get(row.province);
    if (!existing || Number(row.indexedRows || 0) > Number(existing.indexedRows || 0)) {
      byProvince.set(row.province, row);
    }
  }
  return [...byProvince.values()].sort((a, b) => a.province.localeCompare(b.province, 'zh-Hans-CN'));
}

async function mapLimit(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

async function main() {
  const distPrisma = path.join(backendRoot, 'dist', 'prisma', 'prisma.service.js');
  const distRecommend = path.join(backendRoot, 'dist', 'modules', 'recommend', 'recommend.service.js');
  if (!fs.existsSync(distPrisma) || !fs.existsSync(distRecommend)) {
    throw new Error('dist recommendation files not found. Run `npm run build` before benchmarking.');
  }

  const { Logger } = require('@nestjs/common');
  const { RecommendService } = require(distRecommend);
  const { PrismaService } = require(distPrisma);

  const requestedProvinces = parseCsvEnv('BENCHMARK_PROVINCES');
  const admissionCategory = process.env.BENCHMARK_ADMISSION_CATEGORY || '普通类';
  const applicationLevel = process.env.BENCHMARK_APPLICATION_LEVEL || '本科';
  const batchCategory = process.env.BENCHMARK_BATCH_CATEGORY || 'regular';
  const genderRequirement = process.env.BENCHMARK_GENDER_REQUIREMENT || 'unknown';
  const gender = genderRequirement === 'male' ? '男' : genderRequirement === 'female' ? '女' : undefined;
  const concurrency = parsePositiveIntEnv('BENCHMARK_CONCURRENCY', 1);
  const warmup = parsePositiveIntEnv('BENCHMARK_WARMUP', 1);
  const repeats = parsePositiveIntEnv('BENCHMARK_REPEATS', 1);
  const limit = normalizeLimit(process.env.BENCHMARK_LIMIT);

  if (process.env.BENCHMARK_LOGS !== '1') {
    Logger.overrideLogger(false);
  }

  const prisma = new PrismaService();
  const recommend = new RecommendService(prisma);
  await prisma.$connect();

  try {
    const rows = await prisma.$queryRawUnsafe(
      `
        SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, indexedRows
        FROM recommendation_rank_index_coverage
        WHERE admissionCategory = ?
          AND applicationLevel = ?
          AND batchCategory = ?
          AND genderRequirement = ?
          AND indexedRows > 0
        ORDER BY province, indexedRows DESC
      `,
      admissionCategory,
      applicationLevel,
      batchCategory,
      genderRequirement,
    );
    const cases = pickRows(rows, requestedProvinces);
    if (cases.length === 0) {
      throw new Error(`No benchmark cases for ${admissionCategory}/${applicationLevel}/${batchCategory}/${genderRequirement}`);
    }

    for (const item of cases) {
      const countRows = await prisma.$queryRawUnsafe(
        `
          SELECT COUNT(*) AS rowCount
          FROM recommendation_rank_index
          WHERE province = ?
            AND admissionCategory = ?
            AND subjectType = ?
            AND applicationLevel = ?
            AND batchCategory = ?
            AND genderRequirement = ?
        `,
        item.province,
        item.admissionCategory,
        item.subjectType,
        item.applicationLevel,
        item.batchCategory,
        item.genderRequirement,
      );
      const rowCount = Number(countRows[0]?.rowCount || 0);
      const offset = Math.max(0, Math.floor(rowCount / 2));
      const rankRows = await prisma.$queryRawUnsafe(
        `
          SELECT avgRank
          FROM recommendation_rank_index
          WHERE province = ?
            AND admissionCategory = ?
            AND subjectType = ?
            AND applicationLevel = ?
            AND batchCategory = ?
            AND genderRequirement = ?
          ORDER BY avgRank
          LIMIT 1 OFFSET ?
        `,
        item.province,
        item.admissionCategory,
        item.subjectType,
        item.applicationLevel,
        item.batchCategory,
        item.genderRequirement,
        offset,
      );
      item.rank = Math.max(1, Math.round(Number(rankRows[0]?.avgRank || 50000)));
    }

    for (let i = 0; i < warmup; i++) {
      const sample = cases[i % cases.length];
      await recommend.generate(
        sample.province,
        sample.subjectType,
        sample.rank,
        false,
        undefined,
        limit,
        undefined,
        undefined,
        undefined,
        undefined,
        'comprehensive',
        applicationLevel,
        admissionCategory,
        batchCategory,
        gender,
      );
    }

    const tasks = [];
    for (let repeat = 0; repeat < repeats; repeat++) {
      for (const item of cases) tasks.push({ ...item, repeat: repeat + 1 });
    }

    const results = await mapLimit(tasks, concurrency, async (item) => {
      const startedAt = Date.now();
      const result = await recommend.generate(
        item.province,
        item.subjectType,
        item.rank,
        false,
        undefined,
        limit,
        undefined,
        undefined,
        undefined,
        undefined,
        'comprehensive',
        applicationLevel,
        admissionCategory,
        item.batchCategory,
        gender,
      );
      const ms = Date.now() - startedAt;
      return {
        province: item.province,
        admissionCategory: item.admissionCategory,
        subjectType: item.subjectType,
        applicationLevel: item.applicationLevel,
        batchCategory: item.batchCategory,
        genderRequirement: item.genderRequirement,
        rank: item.rank,
        repeat: item.repeat,
        ms,
        total: (result.rush?.length || 0) + (result.stable?.length || 0) + (result.safe?.length || 0) + (result.bottom?.length || 0),
        rush: result.rush?.length || 0,
        stable: result.stable?.length || 0,
        safe: result.safe?.length || 0,
        bottom: result.bottom?.length || 0,
      };
    });

    const times = results.map((row) => row.ms);
    const summary = {
      admissionCategory,
      applicationLevel,
      batchCategory,
      genderRequirement,
      cases: cases.length,
      repeats,
      concurrency,
      limit: limit || 'unlimited',
      avgMs: average(times),
      p50Ms: percentile(times, 50),
      p95Ms: percentile(times, 95),
      maxMs: Math.max(...times),
      slowest: [...results].sort((a, b) => b.ms - a.ms).slice(0, 10),
      results,
    };

    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
