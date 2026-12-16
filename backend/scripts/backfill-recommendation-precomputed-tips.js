#!/usr/bin/env node

const path = require('path');
const mysql = require('mysql2/promise');

const backendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(backendRoot, '..');

require('dotenv').config({ path: path.join(repoRoot, '.env'), quiet: true });
require('dotenv').config({ path: path.join(backendRoot, '.env'), override: true, quiet: true });

function parseCsvEnv(name) {
  const raw = process.env[name];
  if (!raw) return null;
  const values = raw.split(',').map((item) => item.trim()).filter(Boolean);
  return values.length ? values : null;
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

function buildFilter(alias, provinces, batchCategories, genderRequirements) {
  const where = [];
  const params = [];
  if (provinces?.length) {
    where.push(`${alias}.province IN (${provinces.map(() => '?').join(', ')})`);
    params.push(...provinces);
  }
  if (batchCategories?.length) {
    where.push(`${alias}.batchCategory IN (${batchCategories.map(() => '?').join(', ')})`);
    params.push(...batchCategories);
  }
  if (genderRequirements?.length) {
    where.push(`${alias}.genderRequirement IN (${genderRequirements.map(() => '?').join(', ')})`);
    params.push(...genderRequirements);
  }
  return {
    sql: where.length ? ` AND ${where.join(' AND ')}` : '',
    params,
  };
}

async function getTracks(connection, filters) {
  const filter = buildFilter('c', filters.provinces, filters.batchCategories, filters.genderRequirements);
  const [rows] = await connection.execute(
    `
      SELECT c.province, c.subjectType, c.batchCategory, c.genderRequirement
      FROM recommendation_rank_index_coverage c
      WHERE c.indexedRows > 0
        ${filter.sql}
      ORDER BY c.province, c.subjectType, c.batchCategory, c.genderRequirement
    `,
    filter.params,
  );
  return rows;
}

async function backfillRankTips(connection, track) {
  const [result] = await connection.execute(
    `
      UPDATE recommendation_rank_index r
      LEFT JOIN (
        SELECT
          province,
          subjectType,
          COALESCE(batchCategory, 'unknown') AS batchCategory,
          COALESCE(genderRequirement, 'unknown') AS genderRequirement,
          collegeName,
          majorName,
          SUBSTRING(
            SUBSTRING_INDEX(
              GROUP_CONCAT(COALESCE(rawBatchName, batch) ORDER BY year DESC SEPARATOR '||'),
              '||',
              1
            ),
            1,
            100
          ) AS rawBatchName,
          SUBSTRING(
            SUBSTRING_INDEX(
              GROUP_CONCAT(NULLIF(remark, '') ORDER BY year DESC SEPARATOR '；'),
              '；',
              3
            ),
            1,
            500
          ) AS admissionRemark
        FROM major_admission_scores
        WHERE minRank IS NOT NULL
          AND province = ?
          AND subjectType = ?
          AND COALESCE(batchCategory, 'unknown') = ?
          AND COALESCE(genderRequirement, 'unknown') = ?
          AND collegeName IS NOT NULL
          AND collegeName <> ''
          AND majorName IS NOT NULL
          AND majorName <> ''
        GROUP BY
          province,
          subjectType,
          COALESCE(batchCategory, 'unknown'),
          COALESCE(genderRequirement, 'unknown'),
          collegeName,
          majorName
      ) tip
        ON tip.province = r.province
       AND tip.subjectType = r.subjectType
       AND tip.batchCategory = r.batchCategory
       AND tip.genderRequirement = r.genderRequirement
       AND tip.collegeName = r.collegeName
       AND tip.majorName = r.majorName
      SET
        r.rawBatchName = COALESCE(r.rawBatchName, tip.rawBatchName),
        r.admissionRemark = tip.admissionRemark,
        r.tipDataVersion = 1,
        r.updatedAt = CURRENT_TIMESTAMP(3)
      WHERE r.tipDataVersion = 0
        AND r.province = ?
        AND r.subjectType = ?
        AND r.batchCategory = ?
        AND r.genderRequirement = ?
    `,
    [
      track.province,
      track.subjectType,
      track.batchCategory,
      track.genderRequirement,
      track.province,
      track.subjectType,
      track.batchCategory,
      track.genderRequirement,
    ],
  );
  return Number(result.affectedRows || 0);
}

async function backfillMajorGroupTips(connection, track) {
  const [result] = await connection.execute(
    `
      UPDATE recommendation_major_group_index g
      LEFT JOIN (
        SELECT
          province,
          subjectType,
          COALESCE(batchCategory, 'unknown') AS batchCategory,
          COALESCE(genderRequirement, 'unknown') AS genderRequirement,
          collegeName,
          majorGroup,
          SUBSTRING(
            SUBSTRING_INDEX(
              GROUP_CONCAT(COALESCE(rawBatchName, batch) ORDER BY year DESC SEPARATOR '||'),
              '||',
              1
            ),
            1,
            100
          ) AS rawBatchName,
          SUBSTRING(
            SUBSTRING_INDEX(
              GROUP_CONCAT(NULLIF(remark, '') ORDER BY year DESC SEPARATOR '；'),
              '；',
              3
            ),
            1,
            500
          ) AS admissionRemark
        FROM major_admission_scores
        WHERE minRank IS NOT NULL
          AND province = ?
          AND subjectType = ?
          AND COALESCE(batchCategory, 'unknown') = ?
          AND COALESCE(genderRequirement, 'unknown') = ?
          AND collegeName IS NOT NULL
          AND collegeName <> ''
          AND majorGroup IS NOT NULL
          AND majorGroup <> ''
        GROUP BY
          province,
          subjectType,
          COALESCE(batchCategory, 'unknown'),
          COALESCE(genderRequirement, 'unknown'),
          collegeName,
          majorGroup
      ) tip
        ON tip.province = g.province
       AND tip.subjectType = g.subjectType
       AND tip.batchCategory = g.batchCategory
       AND tip.genderRequirement = g.genderRequirement
       AND tip.collegeName = g.collegeName
       AND tip.majorGroup = g.majorGroup
      SET
        g.rawBatchName = COALESCE(g.rawBatchName, tip.rawBatchName),
        g.admissionRemark = tip.admissionRemark,
        g.tipDataVersion = 1,
        g.updatedAt = CURRENT_TIMESTAMP(3)
      WHERE g.tipDataVersion = 0
        AND g.province = ?
        AND g.subjectType = ?
        AND g.batchCategory = ?
        AND g.genderRequirement = ?
    `,
    [
      track.province,
      track.subjectType,
      track.batchCategory,
      track.genderRequirement,
      track.province,
      track.subjectType,
      track.batchCategory,
      track.genderRequirement,
    ],
  );
  return Number(result.affectedRows || 0);
}

async function summarize(connection) {
  const [rows] = await connection.execute(`
    SELECT 'rank' AS tableName, batchCategory, genderRequirement, COUNT(*) AS rowCount, SUM(tipDataVersion > 0) AS tipReady
    FROM recommendation_rank_index
    GROUP BY batchCategory, genderRequirement
    UNION ALL
    SELECT 'major_group', batchCategory, genderRequirement, COUNT(*) AS rowCount, SUM(tipDataVersion > 0) AS tipReady
    FROM recommendation_major_group_index
    GROUP BY batchCategory, genderRequirement
    ORDER BY tableName, batchCategory, genderRequirement
  `);
  return rows;
}

async function main() {
  const config = createMysqlConfig();
  const filters = {
    provinces: parseCsvEnv('BACKFILL_RECOMMENDATION_PROVINCES'),
    batchCategories: parseCsvEnv('BACKFILL_RECOMMENDATION_BATCH_CATEGORIES') || ['regular'],
    genderRequirements: parseCsvEnv('BACKFILL_RECOMMENDATION_GENDER_REQUIREMENTS') || ['unknown', 'both', 'male', 'female'],
  };
  const connection = await mysql.createConnection(config);
  try {
    await connection.query('SET SESSION group_concat_max_len = 65535');
    const startedAt = Date.now();
    const tracks = await getTracks(connection, filters);
    let rankRows = 0;
    let majorGroupRows = 0;
    for (const [index, track] of tracks.entries()) {
      const trackStartedAt = Date.now();
      const rankUpdated = await backfillRankTips(connection, track);
      const groupUpdated = await backfillMajorGroupTips(connection, track);
      rankRows += rankUpdated;
      majorGroupRows += groupUpdated;
      console.log(`[${index + 1}/${tracks.length}] ${track.province}/${track.subjectType}/${track.batchCategory}/${track.genderRequirement}: rank=${rankUpdated}, groups=${groupUpdated}, ${Date.now() - trackStartedAt}ms`);
    }
    const summary = await summarize(connection);
    console.log(JSON.stringify({
      filters,
      tracks: tracks.length,
      updated: { rankRows, majorGroupRows },
      ms: Date.now() - startedAt,
      summary,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
