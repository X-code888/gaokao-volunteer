#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const mysql = require('mysql2/promise');

const backendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(backendRoot, '..');

require('dotenv').config({ path: path.join(repoRoot, '.env') });
require('dotenv').config({ path: path.join(backendRoot, '.env'), override: true });

const DEFAULT_DATA_DIR = path.join(backendRoot, 'data', 'updates_20260625_stream');
const VALID_REFERENCE_YEARS = new Set([2025, 2024, 2023]);
const PROVINCE_SLUGS = {
  '北京': 'beijing',
  '江苏': 'jiangsu',
  '河南': 'henan',
  '四川': 'sichuan',
  '河北': 'hebei',
  '湖南': 'hunan',
  '江西': 'jiangxi',
  '广东': 'guangdong',
  '湖北': 'hubei',
  '甘肃': 'gansu',
  '福建': 'fujian',
  '贵州': 'guizhou',
  '山西': 'shanxi',
  '内蒙古': 'neimenggu',
  '黑龙江': 'heilongjiang',
  '重庆': 'chongqing',
  '浙江': 'zhejiang',
  '山东': 'shandong',
  '辽宁': 'liaoning',
  '吉林': 'jilin',
  '宁夏': 'ningxia',
  '上海': 'shanghai',
  '天津': 'tianjin',
  '陕西': 'shaanxi',
  '青海': 'qinghai',
  '广西': 'guangxi',
};

function parseArgs() {
  const args = process.argv.slice(2);
  const getArg = (name) => {
    const hit = args.find((arg) => arg.startsWith(`${name}=`));
    return hit ? hit.split('=').slice(1).join('=').trim() : null;
  };
  return {
    dataDir: path.resolve(getArg('--data-dir') || DEFAULT_DATA_DIR),
    db: args.includes('--db'),
    provinces: (getArg('--provinces') || Object.keys(PROVINCE_SLUGS).join(','))
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  };
}

function createMysqlConfig() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const parsed = new URL(databaseUrl);
  return {
    host: parsed.hostname || '127.0.0.1',
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
    charset: parsed.searchParams.get('charset') || 'utf8mb4',
    supportBigNumbers: true,
    dateStrings: true,
  };
}

async function* readNdjson(filePath) {
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    const text = line.trim();
    if (text) yield JSON.parse(text);
  }
}

async function verifyStream(options) {
  const results = [];
  const errors = [];
  for (const province of options.provinces) {
    const slug = PROVINCE_SLUGS[province] || province;
    const itemPath = path.join(options.dataDir, `${slug}.items.ndjson`);
    const mappingPath = path.join(options.dataDir, `${slug}.mapping.json`);
    if (!fs.existsSync(itemPath)) {
      errors.push({ scope: 'stream', province, error: `missing ${itemPath}` });
      continue;
    }

    let rows = 0;
    let missingReference = 0;
    const referenceYears = new Map();
    for await (const item of readNdjson(itemPath)) {
      rows += 1;
      const referenceYear = item.referenceYear == null ? null : Number(item.referenceYear);
      if (referenceYear !== null && !VALID_REFERENCE_YEARS.has(referenceYear)) {
        errors.push({ scope: 'stream', province, row: rows, error: `invalid referenceYear ${item.referenceYear}` });
      }
      if (referenceYear === null) {
        missingReference += 1;
        if (item.minScore != null || item.minRank != null) {
          errors.push({ scope: 'stream', province, row: rows, error: 'missing referenceYear but minScore/minRank is populated' });
        }
      } else {
        if (Number(item.minScore) !== Number(item.referenceScore) || Number(item.minRank) !== Number(item.referenceRank)) {
          errors.push({ scope: 'stream', province, row: rows, error: 'minScore/minRank not equal referenceScore/referenceRank' });
        }
      }
      const yearKey = referenceYear === null ? 'missing' : String(referenceYear);
      referenceYears.set(yearKey, (referenceYears.get(yearKey) || 0) + 1);
    }

    if (fs.existsSync(mappingPath)) {
      const mapping = JSON.parse(fs.readFileSync(mappingPath, 'utf8'));
      for (const [field, audit] of Object.entries(mapping.historyColumns || {})) {
        const expected = Number(String(field).match(/(2025|2024|2023)$/)?.[1] || 0);
        if (expected && Number(audit.year) !== expected) {
          errors.push({ scope: 'mapping', province, field, error: `field year ${expected} mapped to title year ${audit.year}` });
        }
      }
    }

    results.push({
      province,
      rows,
      missingReference,
      referenceYears: Object.fromEntries([...referenceYears.entries()].sort()),
    });
  }
  return { results, errors };
}

async function verifyDatabase(options) {
  const connection = await mysql.createConnection(createMysqlConfig());
  try {
    const placeholders = options.provinces.map(() => '?').join(',');
    const [scoreBad] = await connection.execute(
      `SELECT COUNT(*) AS count
       FROM major_admission_scores
       WHERE year = 2026
         AND province IN (${placeholders})
         AND (
           (referenceYear IS NOT NULL AND referenceYear NOT IN (2025, 2024, 2023))
           OR (referenceYear IS NULL AND (minScore IS NOT NULL OR minRank IS NOT NULL))
           OR (referenceYear IS NOT NULL AND (minScore <> referenceScore OR minRank <> referenceRank))
         )`,
      options.provinces,
    );
    const [rankIndexBad] = await connection.execute(
      `SELECT COUNT(*) AS count
       FROM recommendation_rank_index
       WHERE province IN (${placeholders})
         AND (latestYear > 2025 OR yearData LIKE '%"year":2026%')`,
      options.provinces,
    );
    const [groupIndexBad] = await connection.execute(
      `SELECT COUNT(*) AS count
       FROM recommendation_major_group_index
       WHERE province IN (${placeholders})
         AND (latestYear > 2025 OR yearData LIKE '%"year":2026%')`,
      options.provinces,
    );
    const errors = [];
    if (Number(scoreBad[0]?.count || 0) > 0) errors.push({ scope: 'db', table: 'major_admission_scores', count: Number(scoreBad[0].count) });
    if (Number(rankIndexBad[0]?.count || 0) > 0) errors.push({ scope: 'db', table: 'recommendation_rank_index', count: Number(rankIndexBad[0].count) });
    if (Number(groupIndexBad[0]?.count || 0) > 0) errors.push({ scope: 'db', table: 'recommendation_major_group_index', count: Number(groupIndexBad[0].count) });
    return { errors };
  } finally {
    await connection.end();
  }
}

async function main() {
  const options = parseArgs();
  const stream = await verifyStream(options);
  const db = options.db ? await verifyDatabase(options) : { errors: [] };
  const errors = [...stream.errors, ...db.errors];
  const output = {
    ok: errors.length === 0,
    dataDir: options.dataDir,
    checkedProvinces: options.provinces.length,
    stream: stream.results,
    errors,
  };
  console.log(JSON.stringify(output, null, 2));
  if (errors.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
