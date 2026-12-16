#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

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

async function columnExists(connection, tableName, columnName) {
  const [rows] = await connection.execute(
    `
      SELECT COUNT(1) AS count
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?
    `,
    [tableName, columnName],
  );
  return Number(rows[0]?.count || 0) > 0;
}

async function firstRows(connection, sql, params = []) {
  const [rows] = await connection.execute(sql, params);
  return rows;
}

async function main() {
  const connection = await mysql.createConnection(createMysqlConfig());
  try {
    const errors = [];
    const warnings = [];

    const requiredColumns = [
      ['users', 'subjectScores'],
      ['users', 'gender'],
      ['ai_reports', 'subjectScores'],
      ['ai_reports', 'gender'],
      ['major_admission_scores', 'rawBatchName'],
      ['major_admission_scores', 'batchCategory'],
      ['major_admission_scores', 'genderRequirement'],
      ['college_admission_scores', 'rawBatchName'],
      ['college_admission_scores', 'batchCategory'],
      ['college_admission_scores', 'genderRequirement'],
      ['major_groups', 'rawBatchName'],
      ['major_groups', 'batchCategory'],
      ['major_groups', 'genderRequirement'],
      ['recommendation_rank_index', 'batchCategory'],
      ['recommendation_rank_index', 'genderRequirement'],
      ['recommendation_major_group_index', 'batchCategory'],
      ['recommendation_major_group_index', 'genderRequirement'],
      ['user_volunteer_blacklist', 'batchCategory'],
      ['user_volunteer_blacklist', 'gender'],
    ];
    for (const [table, column] of requiredColumns) {
      if (!(await columnExists(connection, table, column))) {
        errors.push(`missing column: ${table}.${column}`);
      }
    }

    const [mappingCountRows] = await connection.execute('SELECT COUNT(*) AS count FROM province_batch_mappings');
    const mappingCount = Number(mappingCountRows[0]?.count || 0);
    if (mappingCount === 0) errors.push('province_batch_mappings is empty');

    const rawMissing = await firstRows(connection, `
      SELECT 'major_admission_scores' AS tableName, COUNT(*) AS rowCount
      FROM major_admission_scores
      WHERE batch IS NOT NULL AND batch <> '' AND (rawBatchName IS NULL OR rawBatchName = '')
      UNION ALL
      SELECT 'college_admission_scores' AS tableName, COUNT(*) AS rowCount
      FROM college_admission_scores
      WHERE batch IS NOT NULL AND batch <> '' AND (rawBatchName IS NULL OR rawBatchName = '')
      UNION ALL
      SELECT 'major_groups' AS tableName, COUNT(*) AS rowCount
      FROM major_groups
      WHERE batch IS NOT NULL AND batch <> '' AND (rawBatchName IS NULL OR rawBatchName = '')
    `);
    for (const row of rawMissing) {
      if (Number(row.rowCount || 0) > 0) errors.push(`${row.tableName} has rawBatchName missing for non-empty batch`);
    }

    const invalidCategories = await firstRows(connection, `
      SELECT 'major_admission_scores' AS tableName, batchCategory, COUNT(*) AS rowCount
      FROM major_admission_scores
      WHERE batchCategory NOT IN ('regular','early','special','junior','art_sports','other','unknown')
      GROUP BY batchCategory
      UNION ALL
      SELECT 'college_admission_scores' AS tableName, batchCategory, COUNT(*) AS rowCount
      FROM college_admission_scores
      WHERE batchCategory NOT IN ('regular','early','special','junior','art_sports','other','unknown')
      GROUP BY batchCategory
      UNION ALL
      SELECT 'major_groups' AS tableName, batchCategory, COUNT(*) AS rowCount
      FROM major_groups
      WHERE batchCategory NOT IN ('regular','early','special','junior','art_sports','other','unknown')
      GROUP BY batchCategory
    `);
    if (invalidCategories.length > 0) errors.push(`invalid batchCategory values: ${JSON.stringify(invalidCategories)}`);

    const invalidGenders = await firstRows(connection, `
      SELECT 'major_admission_scores' AS tableName, genderRequirement, COUNT(*) AS rowCount
      FROM major_admission_scores
      WHERE genderRequirement NOT IN ('male','female','both','unknown')
      GROUP BY genderRequirement
      UNION ALL
      SELECT 'college_admission_scores' AS tableName, genderRequirement, COUNT(*) AS rowCount
      FROM college_admission_scores
      WHERE genderRequirement NOT IN ('male','female','both','unknown')
      GROUP BY genderRequirement
      UNION ALL
      SELECT 'major_groups' AS tableName, genderRequirement, COUNT(*) AS rowCount
      FROM major_groups
      WHERE genderRequirement NOT IN ('male','female','both','unknown')
      GROUP BY genderRequirement
    `);
    if (invalidGenders.length > 0) errors.push(`invalid genderRequirement values: ${JSON.stringify(invalidGenders)}`);

    const [subjectGenderRows] = await connection.execute(`
      SELECT subjectType, COUNT(*) AS rowCount
      FROM college_admission_scores
      WHERE subjectType IN ('男生','女生')
      GROUP BY subjectType
    `);
    if (subjectGenderRows.length > 0) {
      warnings.push(`college_admission_scores still has subjectType gender rows: ${JSON.stringify(subjectGenderRows)}`);
    }

    const [majorSubjectGenderRows] = await connection.execute(`
      SELECT subjectType, COUNT(*) AS rowCount
      FROM major_admission_scores
      WHERE subjectType IN ('男生','女生')
      GROUP BY subjectType
    `);
    if (majorSubjectGenderRows.length > 0) {
      warnings.push(`major_admission_scores still has subjectType gender rows: ${JSON.stringify(majorSubjectGenderRows)}`);
    }

    const [regularPollution] = await connection.execute(`
      SELECT batchCategory, rawBatchName, COUNT(*) AS rowCount
      FROM major_admission_scores
      WHERE batchCategory = 'regular'
        AND rawBatchName REGEXP '提前|专项|专科|高职|普通类二段|平行录取二段'
      GROUP BY batchCategory, rawBatchName
      ORDER BY rowCount DESC
      LIMIT 20
    `);
    if (regularPollution.length > 0) {
      errors.push(`regular category includes early/special/junior raw batches: ${JSON.stringify(regularPollution)}`);
    }

    const [coarseDuplicateRows] = await connection.execute(`
      SELECT
        province,
        year,
        subjectType,
        collegeName,
        majorName,
        rawBatchName,
        genderRequirement,
        COUNT(*) AS rowCount
      FROM major_admission_scores
      GROUP BY province, year, subjectType, collegeName, majorName, rawBatchName, genderRequirement
      HAVING COUNT(*) > 20
      ORDER BY rowCount DESC
      LIMIT 10
    `);
    const coarseDuplicateDetails = [];
    const exactDuplicateDetails = [];
    for (const row of coarseDuplicateRows) {
      const [detailRows] = await connection.execute(
        `
          SELECT
            COUNT(DISTINCT CONCAT_WS('|',
              COALESCE(majorGroup, ''),
              COALESCE(batchCategory, ''),
              COALESCE(minScore, ''),
              COALESCE(minRank, ''),
              COALESCE(planCount, ''),
              COALESCE(enrolledCount, ''),
              COALESCE(remark, '')
            )) AS distinctDetailKeys,
            LEFT(GROUP_CONCAT(DISTINCT CONCAT_WS(':',
              COALESCE(majorGroup, '无专业组'),
              COALESCE(minScore, ''),
              COALESCE(minRank, ''),
              LEFT(COALESCE(remark, ''), 24)
            ) ORDER BY majorGroup, minRank SEPARATOR '; '), 500) AS detailSample
          FROM major_admission_scores
          WHERE province = ?
            AND year = ?
            AND subjectType = ?
            AND collegeName = ?
            AND majorName = ?
            AND COALESCE(rawBatchName, '') = COALESCE(?, '')
            AND COALESCE(genderRequirement, 'unknown') = COALESCE(?, 'unknown')
        `,
        [
          row.province,
          row.year,
          row.subjectType,
          row.collegeName,
          row.majorName,
          row.rawBatchName,
          row.genderRequirement,
        ],
      );
      coarseDuplicateDetails.push({
        ...row,
        distinctDetailKeys: Number(detailRows[0]?.distinctDetailKeys || 0),
        detailSample: detailRows[0]?.detailSample || '',
      });

      const [exactRows] = await connection.execute(
        `
          SELECT
            COALESCE(majorGroup, '') AS majorGroup,
            COALESCE(batchCategory, '') AS batchCategory,
            COALESCE(minScore, -1) AS minScore,
            COALESCE(minRank, -1) AS minRank,
            COALESCE(planCount, -1) AS planCount,
            COALESCE(enrolledCount, -1) AS enrolledCount,
            COALESCE(remark, '') AS remark,
            COUNT(*) AS rowCount
          FROM major_admission_scores
          WHERE province = ?
            AND year = ?
            AND subjectType = ?
            AND collegeName = ?
            AND majorName = ?
            AND COALESCE(rawBatchName, '') = COALESCE(?, '')
            AND COALESCE(genderRequirement, 'unknown') = COALESCE(?, 'unknown')
          GROUP BY
            COALESCE(majorGroup, ''),
            COALESCE(batchCategory, ''),
            COALESCE(minScore, -1),
            COALESCE(minRank, -1),
            COALESCE(planCount, -1),
            COALESCE(enrolledCount, -1),
            COALESCE(remark, '')
          HAVING COUNT(*) > 1
          ORDER BY rowCount DESC
          LIMIT 3
        `,
        [
          row.province,
          row.year,
          row.subjectType,
          row.collegeName,
          row.majorName,
          row.rawBatchName,
          row.genderRequirement,
        ],
      );
      if (exactRows.length > 0) {
        exactDuplicateDetails.push({
          province: row.province,
          year: row.year,
          subjectType: row.subjectType,
          collegeName: row.collegeName,
          majorName: row.majorName,
          rawBatchName: row.rawBatchName,
          genderRequirement: row.genderRequirement,
          samples: exactRows,
        });
      }
    }
    if (exactDuplicateDetails.length > 0) {
      warnings.push(`exact duplicate major rows within coarse samples need review: ${JSON.stringify(exactDuplicateDetails)}`);
    }
    if (coarseDuplicateDetails.length > 0) {
      warnings.push(`coarse duplicate-like major rows; detail keys help distinguish direction/group/remark rows: ${JSON.stringify(coarseDuplicateDetails)}`);
    }

    const [batchSummary] = await connection.execute(`
      SELECT batchCategory, COUNT(*) AS rowCount
      FROM major_admission_scores
      GROUP BY batchCategory
      ORDER BY rowCount DESC
    `);
    const [genderSummary] = await connection.execute(`
      SELECT genderRequirement, COUNT(*) AS rowCount
      FROM major_admission_scores
      GROUP BY genderRequirement
      ORDER BY rowCount DESC
    `);
    const [mappingSummary] = await connection.execute(`
      SELECT batchCategory, COUNT(*) AS rawBatchCount, SUM(sampleCount) AS sampleCount
      FROM province_batch_mappings
      GROUP BY batchCategory
      ORDER BY sampleCount DESC
    `);

    console.log(JSON.stringify({
      ok: errors.length === 0,
      mappingCount,
      summaries: {
        majorAdmissionBatch: batchSummary,
        majorAdmissionGender: genderSummary,
        provinceBatchMappings: mappingSummary,
      },
      warnings,
      errors,
    }, null, 2));

    if (errors.length > 0) process.exit(1);
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
