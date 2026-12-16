const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');
require('dotenv').config();

const BASE_URL = process.env.RECOMMEND_BENCHMARK_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
const REPORT_DIR = path.join(process.cwd(), 'reports');

function base64url(input) {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function signJwt(user) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: Number(user.id),
    phone: String(user.phone),
    role: user.role || 'user',
    tokenUse: 'user',
    aud: 'user',
    iat: now,
    exp: now + 3600,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const header = { alg: 'HS256', typ: 'JWT' };
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = crypto.createHmac('sha256', process.env.JWT_SECRET).update(signingInput).digest();
  return `${signingInput}.${base64url(signature)}`;
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

function flattenResult(result) {
  const data = result?.data || result;
  return ['rush', 'stable', 'safe', 'bottom'].flatMap((key) => Array.isArray(data?.[key]) ? data[key] : []);
}

async function postRecommend(body, token) {
  const startedAt = performance.now();
  const response = await fetch(`${BASE_URL}/api/recommend/generate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const elapsedMs = performance.now() - startedAt;
  const json = await response.json().catch(() => null);
  if (!response.ok || json?.code !== 0) {
    throw new Error(`request failed status=${response.status} body=${JSON.stringify(json).slice(0, 500)}`);
  }
  return { elapsedMs, json };
}

function parseFee(value) {
  const match = String(value || '').match(/(\d+)/);
  return match ? Number(match[1]) : undefined;
}

async function getCollegeProvinceMap(connection, names) {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const placeholders = unique.map(() => '?').join(',');
  const [rows] = await connection.execute(
    `SELECT name, province, city FROM colleges WHERE name IN (${placeholders})`,
    unique,
  );
  return new Map(rows.map((row) => [row.name, row]));
}

async function getItemTuition(connection, item) {
  const groupCode = String(item.majorGroup || item.majorGroupCode || '').trim();
  const majorName = String(item.majorName || '').trim();
  if (!groupCode) return undefined;
  if (majorName) {
    const [majorRows] = await connection.execute(
      `
      SELECT gm.tuitionFee
      FROM group_majors gm
      JOIN major_groups g ON g.id = gm.groupId
      WHERE g.collegeName = ? AND g.groupCode = ? AND gm.majorName = ?
      ORDER BY g.year DESC
      LIMIT 1
      `,
      [item.collegeName, groupCode, majorName],
    );
    const exactFee = parseFee(majorRows[0]?.tuitionFee);
    if (exactFee !== undefined) return exactFee;
  }

  const [groupRows] = await connection.execute(
    `
    SELECT gm.tuitionFee
    FROM group_majors gm
    JOIN major_groups g ON g.id = gm.groupId
    WHERE g.collegeName = ? AND g.groupCode = ?
    ORDER BY g.year DESC
    LIMIT 50
    `,
    [item.collegeName, groupCode],
  );
  const fees = groupRows.map((row) => parseFee(row.tuitionFee)).filter((fee) => fee !== undefined);
  return fees.length ? Math.max(...fees) : undefined;
}

function assertPostgrad(items) {
  const offenders = items.filter((item) => {
    const rate = Number(item.postgradRate);
    return !(Number.isFinite(rate) && rate > 0) && item.hasPostgradQualification !== true;
  });
  if (offenders.length > 0) throw new Error(`requirePostgrad offenders: ${offenders.slice(0, 5).map((i) => i.collegeName).join(', ')}`);
}

async function assertRegion(connection, items, preferred) {
  const collegeMap = await getCollegeProvinceMap(connection, items.map((item) => item.collegeName));
  const offenders = items.filter((item) => {
    const college = collegeMap.get(item.collegeName);
    const province = college?.province || '';
    const city = item.collegeCity || college?.city || '';
    return !preferred.some((p) => (province && (province.includes(p) || p.includes(province))) || (city && (city.includes(p) || p.includes(city))));
  });
  if (offenders.length > 0) throw new Error(`region offenders: ${offenders.slice(0, 5).map((i) => `${i.collegeName}/${i.collegeCity || ''}`).join(', ')}`);
}

async function assertTuition(connection, items, limit) {
  const offenders = [];
  for (const item of items.slice(0, 300)) {
    const fee = await getItemTuition(connection, item);
    if (fee === undefined || fee > limit) offenders.push({ collegeName: item.collegeName, majorName: item.majorName, group: item.majorGroup, fee });
  }
  if (offenders.length > 0) throw new Error(`tuition offenders: ${JSON.stringify(offenders.slice(0, 5))}`);
}

function assertSelection(items, subjects) {
  const hasChemistry = subjects.includes('化学');
  const offenders = items.filter((item) => {
    const req = String(item.selectionRequirement || '');
    if (!req) return false;
    if (hasChemistry) return false;
    return req.includes('物理和化学') || req.includes('物理+化学') || req.includes('物理、化学');
  });
  if (offenders.length > 0) throw new Error(`selection offenders: ${offenders.slice(0, 5).map((i) => `${i.collegeName}/${i.majorName}/${i.selectionRequirement}`).join('; ')}`);
}

async function benchmarkScenario(scenario, token, iterations = 20, warmups = 3) {
  for (let i = 0; i < warmups; i += 1) await postRecommend(scenario.body, token);
  const latencies = [];
  let lastCount = 0;
  for (let i = 0; i < iterations; i += 1) {
    const { elapsedMs, json } = await postRecommend(scenario.body, token);
    latencies.push(elapsedMs);
    lastCount = flattenResult(json).length;
  }
  return {
    name: scenario.name,
    limit: scenario.body.limit,
    iterations,
    count: lastCount,
    minMs: Math.round(Math.min(...latencies)),
    avgMs: Math.round(latencies.reduce((sum, v) => sum + v, 0) / latencies.length),
    p50Ms: Math.round(percentile(latencies, 50)),
    p95Ms: Math.round(percentile(latencies, 95)),
    maxMs: Math.round(Math.max(...latencies)),
  };
}

async function main() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET missing');
  const connection = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    const [users] = await connection.execute('SELECT id, phone, COALESCE(role, "user") AS role FROM users ORDER BY id LIMIT 1');
    if (!users[0]) throw new Error('No user found for authenticated benchmark');
    const token = signJwt(users[0]);

    const scenarios = [
      {
        name: 'jiangsu_postgrad_region_tuition_50',
        body: {
          province: '江苏',
          admissionCategory: '普通类',
          subjectType: '物理类',
          applicationLevel: '本科',
          batchCategory: 'regular',
          rank: 50000,
          limit: 50,
          userSubjects: ['物理', '化学', '生物'],
          requirePostgrad: true,
          regionPreference: ['江苏'],
          regionPreferenceMode: 'hard',
          tuitionPreference: '3万以内',
        },
        assertions: ['postgrad', 'region:江苏', 'tuition:30000'],
      },
      {
        name: 'shanghai_selection_physics_50',
        body: {
          province: '上海',
          admissionCategory: '普通类',
          subjectType: '综合',
          applicationLevel: '本科',
          batchCategory: 'regular',
          rank: 30000,
          limit: 50,
          userSubjects: ['物理'],
        },
        assertions: ['selection'],
      },
      {
        name: 'jilin_region_50',
        body: {
          province: '吉林',
          admissionCategory: '普通类',
          subjectType: '物理类',
          applicationLevel: '本科',
          batchCategory: 'regular',
          rank: 50000,
          limit: 50,
          regionPreference: ['吉林'],
          regionPreferenceMode: 'hard',
        },
        assertions: ['region:吉林'],
      },
      {
        name: 'jiangsu_hot_cache_2000',
        body: {
          province: '江苏',
          admissionCategory: '普通类',
          subjectType: '物理类',
          applicationLevel: '本科',
          batchCategory: 'regular',
          rank: 50000,
          limit: 2000,
          userSubjects: ['物理', '化学', '生物'],
          regionPreference: ['江苏'],
          regionPreferenceMode: 'hard',
          tuitionPreference: '3万以内',
          requirePostgrad: true,
        },
        assertions: ['postgrad', 'region:江苏', 'tuition:30000'],
      },
    ];

    const assertionResults = [];
    for (const scenario of scenarios) {
      const { elapsedMs, json } = await postRecommend(scenario.body, token);
      const items = flattenResult(json);
      if (items.length === 0) throw new Error(`${scenario.name} returned zero recommendations`);
      for (const assertion of scenario.assertions) {
        if (assertion === 'postgrad') assertPostgrad(items);
        if (assertion === 'selection') assertSelection(items, scenario.body.userSubjects || []);
        if (assertion.startsWith('region:')) await assertRegion(connection, items, [assertion.split(':')[1]]);
        if (assertion.startsWith('tuition:')) await assertTuition(connection, items, Number(assertion.split(':')[1]));
      }
      assertionResults.push({
        name: scenario.name,
        elapsedMs: Math.round(elapsedMs),
        count: items.length,
        assertions: scenario.assertions,
        preferenceApplied: json.data?.meta?.preferenceApplied || [],
      });
    }

    const benchmarkScenarios = scenarios.filter((scenario) => scenario.body.limit === 50 || scenario.body.limit === 2000);
    const benchmarkResults = [];
    for (const scenario of benchmarkScenarios) {
      benchmarkResults.push(await benchmarkScenario(scenario, token));
    }

    const overallP95 = Math.max(...benchmarkResults.map((row) => row.p95Ms));
    const passedP95 = overallP95 <= 1000;
    const report = {
      generatedAt: new Date().toISOString(),
      baseUrl: BASE_URL,
      assertions: assertionResults,
      benchmarks: benchmarkResults,
      overallP95Ms: overallP95,
      passedP95,
    };

    fs.mkdirSync(REPORT_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const jsonPath = path.join(REPORT_DIR, `recommendation-filter-benchmark-${stamp}.json`);
    const csvPath = path.join(REPORT_DIR, `recommendation-filter-benchmark-${stamp}.csv`);
    const mdPath = path.join(REPORT_DIR, `recommendation-filter-benchmark-${stamp}.md`);
    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
    fs.writeFileSync(csvPath, [
      'name,limit,iterations,count,minMs,avgMs,p50Ms,p95Ms,maxMs',
      ...benchmarkResults.map((row) => [row.name, row.limit, row.iterations, row.count, row.minMs, row.avgMs, row.p50Ms, row.p95Ms, row.maxMs].join(',')),
    ].join('\n'));
    fs.writeFileSync(mdPath, [
      '# Recommendation Filter Benchmark',
      '',
      `Generated: ${report.generatedAt}`,
      `Overall P95: ${overallP95}ms (${passedP95 ? 'PASS' : 'FAIL'})`,
      '',
      '## Assertions',
      ...assertionResults.map((row) => `- ${row.name}: ${row.count} items, ${row.elapsedMs}ms, filters=${row.preferenceApplied.join(' / ')}`),
      '',
      '## Benchmarks',
      '| Scenario | Limit | Count | Avg | P50 | P95 | Max |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...benchmarkResults.map((row) => `| ${row.name} | ${row.limit} | ${row.count} | ${row.avgMs}ms | ${row.p50Ms}ms | ${row.p95Ms}ms | ${row.maxMs}ms |`),
      '',
    ].join('\n'));

    console.log(JSON.stringify(report, null, 2));
    if (!passedP95) process.exitCode = 2;
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
