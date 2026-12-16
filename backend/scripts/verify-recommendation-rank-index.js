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

function inferAdmissionCategory(subjectType) {
  const value = String(subjectType || '').trim();
  if (!value) return '普通类';
  if (value.includes('体育')) return '体育类';
  if (
    value.includes('艺术') ||
    value.includes('美术') ||
    value.includes('音乐') ||
    value.includes('舞蹈') ||
    value.includes('播音') ||
    value.includes('编导') ||
    value.includes('表演') ||
    value.includes('书法') ||
    value.includes('戏剧') ||
    value.includes('影视')
  ) return '艺术类';
  if (value.includes('蒙授')) return '民族类';
  if (value.includes('三校')) return '三校生';
  return '普通类';
}

async function main() {
  const connection = await mysql.createConnection(createMysqlConfig());
  try {
    const errors = [];
    const tableExists = async (tableName) => {
      const [rows] = await connection.execute(
        `
          SELECT 1 AS ok
          FROM INFORMATION_SCHEMA.TABLES
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME = ?
          LIMIT 1
        `,
        [tableName],
      );
      return rows.length > 0;
    };

    const hasMajorGroupIndex = await tableExists('recommendation_major_group_index');
    const hasMajorGroupCoverage = await tableExists('recommendation_major_group_index_coverage');

    const [tableRows] = await connection.execute(`
      SELECT COUNT(*) AS rankRows
      FROM recommendation_rank_index
    `);
    const rankRows = Number(tableRows[0]?.rankRows || 0);

    const [duplicateHashes] = await connection.execute(`
      SELECT optionHash, COUNT(*) AS rowCount
      FROM recommendation_rank_index
      GROUP BY optionHash
      HAVING COUNT(*) > 1
      LIMIT 10
    `);
    if (duplicateHashes.length > 0) {
      errors.push(`duplicate optionHash rows: ${JSON.stringify(duplicateHashes)}`);
    }

    const [duplicateKeys] = await connection.execute(`
      SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, collegeName, majorName, COUNT(*) AS rowCount
      FROM recommendation_rank_index
      GROUP BY province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, collegeName, majorName
      HAVING COUNT(*) > 1
      LIMIT 10
    `);
    if (duplicateKeys.length > 0) {
      errors.push(`duplicate logical rows: ${JSON.stringify(duplicateKeys)}`);
    }

    const [coverageDuplicates] = await connection.execute(`
      SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, COUNT(*) AS rowCount
      FROM recommendation_rank_index_coverage
      GROUP BY province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement
      HAVING COUNT(*) > 1
      LIMIT 10
    `);
    if (coverageDuplicates.length > 0) {
      errors.push(`duplicate coverage rows: ${JSON.stringify(coverageDuplicates)}`);
    }

    const [coverageMismatches] = await connection.execute(`
      SELECT
        c.province,
        c.admissionCategory,
        c.subjectType,
        c.applicationLevel,
        c.batchCategory,
        c.genderRequirement,
        c.indexedRows,
        COALESCE(a.actualRows, 0) AS actualRows
      FROM recommendation_rank_index_coverage c
      LEFT JOIN (
        SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, COUNT(*) AS actualRows
        FROM recommendation_rank_index
        GROUP BY province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement
      ) a
        ON a.province = c.province
       AND a.admissionCategory = c.admissionCategory
       AND a.subjectType = c.subjectType
       AND a.applicationLevel = c.applicationLevel
       AND a.batchCategory = c.batchCategory
       AND a.genderRequirement = c.genderRequirement
      WHERE c.indexedRows <> COALESCE(a.actualRows, 0)
      LIMIT 10
    `);
    if (coverageMismatches.length > 0) {
      errors.push(`rank coverage count mismatches: ${JSON.stringify(coverageMismatches)}`);
    }

    const [tracks] = await connection.execute(`
      SELECT admissionCategory, subjectType, SUM(indexedRows) AS rowCount
      FROM recommendation_rank_index_coverage
      GROUP BY admissionCategory, subjectType
    `);
    const mismatches = tracks.filter((row) => inferAdmissionCategory(row.subjectType) !== row.admissionCategory);
    if (mismatches.length > 0) {
      errors.push(`admissionCategory mismatches: ${JSON.stringify(mismatches.slice(0, 10))}`);
    }

    const [summaryRows] = await connection.execute(`
      SELECT admissionCategory, SUM(indexedRows) AS rowCount, COUNT(DISTINCT province) AS provinces
      FROM recommendation_rank_index_coverage
      GROUP BY admissionCategory
      ORDER BY rowCount DESC
    `);

    let majorGroupRows = 0;
    let majorGroupSummaryRows = [];

    if (!hasMajorGroupIndex || !hasMajorGroupCoverage) {
      errors.push('recommendation_major_group_index tables are missing');
    } else {
      const [mgRows] = await connection.execute(`
        SELECT COUNT(*) AS rowCount
        FROM recommendation_major_group_index
      `);
      majorGroupRows = Number(mgRows[0]?.rowCount || 0);

      const [mgDuplicateHashes] = await connection.execute(`
        SELECT optionHash, COUNT(*) AS rowCount
        FROM recommendation_major_group_index
        GROUP BY optionHash
        HAVING COUNT(*) > 1
        LIMIT 10
      `);
      if (mgDuplicateHashes.length > 0) {
        errors.push(`duplicate major-group optionHash rows: ${JSON.stringify(mgDuplicateHashes)}`);
      }

      const [mgDuplicateKeys] = await connection.execute(`
      SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, collegeName, majorGroup, COUNT(*) AS rowCount
        FROM recommendation_major_group_index
        GROUP BY province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, collegeName, majorGroup
        HAVING COUNT(*) > 1
        LIMIT 10
      `);
      if (mgDuplicateKeys.length > 0) {
        errors.push(`duplicate major-group logical rows: ${JSON.stringify(mgDuplicateKeys)}`);
      }

      const [mgCoverageDuplicates] = await connection.execute(`
        SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, COUNT(*) AS rowCount
        FROM recommendation_major_group_index_coverage
        GROUP BY province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement
        HAVING COUNT(*) > 1
        LIMIT 10
      `);
      if (mgCoverageDuplicates.length > 0) {
        errors.push(`duplicate major-group coverage rows: ${JSON.stringify(mgCoverageDuplicates)}`);
      }

      const [mgCoverageMismatches] = await connection.execute(`
        SELECT
          c.province,
          c.admissionCategory,
          c.subjectType,
          c.applicationLevel,
          c.batchCategory,
          c.genderRequirement,
          c.indexedRows,
          COALESCE(a.actualRows, 0) AS actualRows
        FROM recommendation_major_group_index_coverage c
        LEFT JOIN (
          SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, COUNT(*) AS actualRows
          FROM recommendation_major_group_index
          GROUP BY province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement
        ) a
          ON a.province = c.province
         AND a.admissionCategory = c.admissionCategory
         AND a.subjectType = c.subjectType
         AND a.applicationLevel = c.applicationLevel
         AND a.batchCategory = c.batchCategory
         AND a.genderRequirement = c.genderRequirement
        WHERE c.indexedRows <> COALESCE(a.actualRows, 0)
        LIMIT 10
      `);
      if (mgCoverageMismatches.length > 0) {
        errors.push(`major-group coverage count mismatches: ${JSON.stringify(mgCoverageMismatches)}`);
      }

      const [mgBadRows] = await connection.execute(`
        SELECT id, province, admissionCategory, subjectType, applicationLevel, collegeName, majorGroup, avgRank, latestYear, majorCount
        FROM recommendation_major_group_index
        WHERE avgRank <= 0
           OR latestYear IS NULL
           OR yearCount <= 0
           OR majorCount < 0
           OR collegeName = ''
           OR majorGroup = ''
        LIMIT 10
      `);
      if (mgBadRows.length > 0) {
        errors.push(`bad major-group rows: ${JSON.stringify(mgBadRows)}`);
      }

      const [mgTracks] = await connection.execute(`
        SELECT admissionCategory, subjectType, SUM(indexedRows) AS rowCount
        FROM recommendation_major_group_index_coverage
        GROUP BY admissionCategory, subjectType
      `);
      const mgMismatches = mgTracks.filter((row) => inferAdmissionCategory(row.subjectType) !== row.admissionCategory);
      if (mgMismatches.length > 0) {
        errors.push(`major-group admissionCategory mismatches: ${JSON.stringify(mgMismatches.slice(0, 10))}`);
      }

      const [mgSummary] = await connection.execute(`
        SELECT admissionCategory, SUM(indexedRows) AS rowCount, COUNT(DISTINCT province) AS provinces
        FROM recommendation_major_group_index_coverage
        GROUP BY admissionCategory
        ORDER BY rowCount DESC
      `);
      majorGroupSummaryRows = mgSummary;
    }

    console.log(JSON.stringify({
      ok: errors.length === 0,
      rankRows,
      majorGroupRows,
      summary: summaryRows,
      majorGroupSummary: majorGroupSummaryRows,
      errors,
    }, null, 2));

    if (errors.length > 0) process.exit(1);
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
