#!/usr/bin/env node

/**
 * Rebuilds the indexed recommendation candidate table for every available
 * province + subjectType + applicationLevel combination.
 *
 * Optional env:
 *   PRECOMPUTE_PROVINCES=山东,广东
 *   PRECOMPUTE_SUBJECT_TYPES=综合,物理类
 *   PRECOMPUTE_APPLICATION_LEVELS=本科,专科,全部
 *   PRECOMPUTE_BATCH_CATEGORIES=regular,early,special,junior
 *   PRECOMPUTE_GENDER_REQUIREMENTS=unknown,both,male,female
 *   PRECOMPUTE_CONCURRENCY=1
 *   PRECOMPUTE_SKIP_COVERED=1
 */

const path = require('path');
const mysql = require('mysql2/promise');

const backendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(backendRoot, '..');

require('dotenv').config({ path: path.join(repoRoot, '.env') });
require('dotenv').config({ path: path.join(backendRoot, '.env'), override: true });

const APPLICATION_LEVELS = ['本科', '专科', '全部'];
const ADMISSION_CATEGORIES = ['普通类', '艺术类', '体育类', '民族类', '三校生', '其他'];
const BATCH_CATEGORIES = ['regular', 'early', 'special', 'junior', 'art_sports', 'other', 'unknown'];
const GENDER_REQUIREMENTS = ['unknown', 'both', 'male', 'female'];
const GROUP_CONCAT_MAX_LEN = 16 * 1024 * 1024;

const JUNIOR_BATCH_HEX_CONDITIONS = [
  // 专科
  "HEX(mas.batch) LIKE '%E4B893E7A791%'",
  // 高职
  "HEX(mas.batch) LIKE '%E9AB98E8818C%'",
  // 山东普通类二段
  "HEX(mas.batch) LIKE '%E699AEE9809AE7B1BBE4BA8CE6AEB5%'",
  // 浙江平行录取二段
  "HEX(mas.batch) LIKE '%E5B9B3E8A18CE5BD95E58F96E4BA8CE6AEB5%'",
];

function parseCsvEnv(name) {
  const raw = process.env[name];
  if (!raw) return null;
  const values = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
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

function parseBooleanEnv(name, defaultValue = false) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function normalizeApplicationLevel(level) {
  if (level === '专科') return '专科';
  if (level === '全部') return '全部';
  return '本科';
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

function normalizeAdmissionCategory(category, subjectType) {
  const value = String(category || '').trim();
  return ADMISSION_CATEGORIES.includes(value) ? value : inferAdmissionCategory(subjectType);
}

function normalizeBatchCategory(category) {
  const value = String(category || '').trim();
  return BATCH_CATEGORIES.includes(value) ? value : 'unknown';
}

function normalizeGenderRequirement(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return GENDER_REQUIREMENTS.includes(normalized) ? normalized : 'unknown';
}

function compactTipText(value, maxLength = 220) {
  const text = String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/^[;；,，、\s]+|[;；,，、\s]+$/g, '')
    .trim();
  if (!text) return null;
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function extractTipByRegex(text, regexes) {
  const source = String(text || '').trim();
  if (!source) return null;
  const parts = source
    .split(/[。；;，,\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const matched = parts.filter((part) => regexes.some((regex) => regex.test(part)));
  return compactTipText(matched.length ? matched.join('；') : null);
}

function buildAdmissionTips(remark) {
  const normalized = compactTipText(remark, 500);
  return {
    admissionRemark: normalized,
    advisoryNote: extractTipByRegex(normalized, [
      /建议.*报考/,
      /宜.*报考/,
      /慎报/,
      /不宜.*报考/,
      /原则上/,
    ]),
    heightRequirement: extractTipByRegex(normalized, [/身高/, /身材/, /体重/]),
    colorVisionRequirement: extractTipByRegex(normalized, [/色盲/, /色弱/, /色觉/, /单色识别/]),
    physicalExamTip: extractTipByRegex(normalized, [/体检/, /视力/, /裸眼/, /矫正视力/, /听力/, /嗅觉/, /政审/, /面试/]),
  };
}

function buildContextCondition(alias, batchCategory, genderRequirement) {
  const prefix = alias ? `${alias}.` : '';
  const conditions = [];
  const params = [];

  if (batchCategory && batchCategory !== 'all') {
    conditions.push(`COALESCE(${prefix}batchCategory, 'unknown') = ?`);
    params.push(normalizeBatchCategory(batchCategory));
  }

  if (genderRequirement && genderRequirement !== 'all') {
    conditions.push(`COALESCE(${prefix}genderRequirement, 'unknown') = ?`);
    params.push(normalizeGenderRequirement(genderRequirement));
  }

  return {
    sql: conditions.length ? ` AND ${conditions.join(' AND ')}` : '',
    params,
  };
}

function buildBatchCondition(level) {
  const normalized = normalizeApplicationLevel(level);
  if (normalized === '全部') return '';
  const juniorCondition = JUNIOR_BATCH_HEX_CONDITIONS.join(' OR ');
  if (normalized === '专科') {
    return ` AND (mas.batch IS NOT NULL AND (${juniorCondition}))`;
  }
  return ` AND (mas.batch IS NULL OR NOT (${juniorCondition}))`;
}

function createMysqlConfig() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const parsed = new URL(databaseUrl);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database) {
    throw new Error('DATABASE_URL must include a database name');
  }

  return {
    host: parsed.hostname || '127.0.0.1',
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database,
    charset: parsed.searchParams.get('charset') || 'utf8mb4',
    supportBigNumbers: true,
    dateStrings: true,
  };
}

async function ensureColumn(connection, table, column, ddl) {
  const [rows] = await connection.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
     LIMIT 1`,
    [table, column],
  );
  if (rows.length) return false;
  await connection.execute(ddl);
  return true;
}

async function ensureTable(connection) {
  const sourceColumns = [
    ['planYear', 'ALTER TABLE major_admission_scores ADD COLUMN planYear SMALLINT NULL'],
    ['referenceYear', 'ALTER TABLE major_admission_scores ADD COLUMN referenceYear SMALLINT NULL'],
    ['referenceScore', 'ALTER TABLE major_admission_scores ADD COLUMN referenceScore INT NULL'],
    ['referenceRank', 'ALTER TABLE major_admission_scores ADD COLUMN referenceRank INT NULL'],
    ['referenceAvgScore', 'ALTER TABLE major_admission_scores ADD COLUMN referenceAvgScore DECIMAL(6,1) NULL'],
    ['referenceMaxScore', 'ALTER TABLE major_admission_scores ADD COLUMN referenceMaxScore INT NULL'],
    ['referenceEnrolledCount', 'ALTER TABLE major_admission_scores ADD COLUMN referenceEnrolledCount INT NULL'],
  ];
  for (const [column, ddl] of sourceColumns) {
    const added = await ensureColumn(connection, 'major_admission_scores', column, ddl);
    if (added) console.log(`[schema] added major_admission_scores.${column}`);
  }

  const [sourceIndexes] = await connection.execute(
    "SHOW INDEX FROM major_admission_scores WHERE Key_name = 'major_admission_scores_recommend_lookup_idx'",
  );
  if (sourceIndexes.length === 0) {
    console.log('Creating source lookup index major_admission_scores_recommend_lookup_idx ...');
    await connection.execute(`
      CREATE INDEX major_admission_scores_recommend_lookup_idx
      ON major_admission_scores (province, subjectType, year, minRank)
    `);
  }

  await connection.execute(`
    CREATE TABLE IF NOT EXISTS recommendation_rank_index (
      id INT NOT NULL AUTO_INCREMENT,
      optionHash CHAR(64) NOT NULL,
      province VARCHAR(20) NOT NULL,
      admissionCategory VARCHAR(20) NOT NULL DEFAULT '普通类',
      subjectType VARCHAR(20) NOT NULL,
      applicationLevel VARCHAR(20) NOT NULL,
      batchCategory VARCHAR(20) NOT NULL DEFAULT 'regular',
      genderRequirement VARCHAR(20) NOT NULL DEFAULT 'unknown',
      collegeId INT NULL,
      collegeName VARCHAR(100) NOT NULL,
      majorId INT NULL,
      majorName VARCHAR(100) NOT NULL,
      rawBatchName VARCHAR(100) NULL,
      sourceCollegeCode VARCHAR(20) NULL,
      sourceMajorCode VARCHAR(20) NULL,
      sourceMajorFullName VARCHAR(300) NULL,
      sourceCollegeGroupCode VARCHAR(30) NULL,
      sourceMajorGroupCode VARCHAR(30) NULL,
      selectionRequirement VARCHAR(200) NULL,
      planCount INT NULL,
      avgRank INT NOT NULL,
      avgScore INT NULL,
      strictestRank INT NULL,
      yearData LONGTEXT NULL,
      yearCount INT NOT NULL,
      latestYear SMALLINT NOT NULL,
      tipDataVersion TINYINT NOT NULL DEFAULT 0,
      admissionRemark VARCHAR(500) NULL,
      advisoryNote VARCHAR(300) NULL,
      heightRequirement VARCHAR(200) NULL,
      colorVisionRequirement VARCHAR(200) NULL,
      physicalExamTip VARCHAR(200) NULL,
      createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY recommendation_rank_index_optionHash_key (optionHash),
      KEY recommendation_rank_lookup_idx (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, avgRank),
      KEY recommendation_rank_latest_year_idx (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, latestYear),
      KEY recommendation_rank_index_collegeId_idx (collegeId),
      KEY recommendation_rank_index_majorId_idx (majorId)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  await connection.execute(`
    CREATE TABLE IF NOT EXISTS recommendation_rank_index_coverage (
      id INT NOT NULL AUTO_INCREMENT,
      province VARCHAR(20) NOT NULL,
      admissionCategory VARCHAR(20) NOT NULL DEFAULT '普通类',
      subjectType VARCHAR(20) NOT NULL,
      applicationLevel VARCHAR(20) NOT NULL,
      batchCategory VARCHAR(20) NOT NULL DEFAULT 'regular',
      genderRequirement VARCHAR(20) NOT NULL DEFAULT 'unknown',
      sourceRows INT NOT NULL DEFAULT 0,
      indexedRows INT NOT NULL DEFAULT 0,
      rebuiltAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY recommendation_rank_coverage_track_key (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  const rankAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'admissionCategory',
    "ALTER TABLE recommendation_rank_index ADD COLUMN admissionCategory VARCHAR(20) NOT NULL DEFAULT '普通类' AFTER province",
  );
  const rankBatchAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'batchCategory',
    "ALTER TABLE recommendation_rank_index ADD COLUMN batchCategory VARCHAR(20) NOT NULL DEFAULT 'regular' AFTER applicationLevel",
  );
  const rankGenderAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'genderRequirement',
    "ALTER TABLE recommendation_rank_index ADD COLUMN genderRequirement VARCHAR(20) NOT NULL DEFAULT 'unknown' AFTER batchCategory",
  );
  const rankRawBatchAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'rawBatchName',
    "ALTER TABLE recommendation_rank_index ADD COLUMN rawBatchName VARCHAR(100) NULL AFTER majorName",
  );
  const rankSourceCollegeCodeAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'sourceCollegeCode',
    "ALTER TABLE recommendation_rank_index ADD COLUMN sourceCollegeCode VARCHAR(20) NULL AFTER rawBatchName",
  );
  const rankSourceMajorCodeAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'sourceMajorCode',
    "ALTER TABLE recommendation_rank_index ADD COLUMN sourceMajorCode VARCHAR(20) NULL AFTER sourceCollegeCode",
  );
  const rankSourceMajorFullNameAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'sourceMajorFullName',
    "ALTER TABLE recommendation_rank_index ADD COLUMN sourceMajorFullName VARCHAR(300) NULL AFTER sourceMajorCode",
  );
  const rankSourceCollegeGroupCodeAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'sourceCollegeGroupCode',
    "ALTER TABLE recommendation_rank_index ADD COLUMN sourceCollegeGroupCode VARCHAR(30) NULL AFTER sourceMajorFullName",
  );
  const rankSourceMajorGroupCodeAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'sourceMajorGroupCode',
    "ALTER TABLE recommendation_rank_index ADD COLUMN sourceMajorGroupCode VARCHAR(30) NULL AFTER sourceCollegeGroupCode",
  );
  const rankSelectionRequirementAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'selectionRequirement',
    "ALTER TABLE recommendation_rank_index ADD COLUMN selectionRequirement VARCHAR(200) NULL AFTER sourceMajorGroupCode",
  );
  const rankPlanCountAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'planCount',
    "ALTER TABLE recommendation_rank_index ADD COLUMN planCount INT NULL AFTER selectionRequirement",
  );
  const rankTipVersionAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'tipDataVersion',
    "ALTER TABLE recommendation_rank_index ADD COLUMN tipDataVersion TINYINT NOT NULL DEFAULT 0 AFTER latestYear",
  );
  const rankAdmissionRemarkAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'admissionRemark',
    "ALTER TABLE recommendation_rank_index ADD COLUMN admissionRemark VARCHAR(500) NULL AFTER tipDataVersion",
  );
  const rankAdvisoryNoteAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'advisoryNote',
    "ALTER TABLE recommendation_rank_index ADD COLUMN advisoryNote VARCHAR(300) NULL AFTER admissionRemark",
  );
  const rankHeightAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'heightRequirement',
    "ALTER TABLE recommendation_rank_index ADD COLUMN heightRequirement VARCHAR(200) NULL AFTER advisoryNote",
  );
  const rankColorAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'colorVisionRequirement',
    "ALTER TABLE recommendation_rank_index ADD COLUMN colorVisionRequirement VARCHAR(200) NULL AFTER heightRequirement",
  );
  const rankPhysicalAdded = await ensureColumn(
    connection,
    'recommendation_rank_index',
    'physicalExamTip',
    "ALTER TABLE recommendation_rank_index ADD COLUMN physicalExamTip VARCHAR(200) NULL AFTER colorVisionRequirement",
  );
  const resetRankIndex = (
    rankAdded ||
    rankBatchAdded ||
    rankGenderAdded ||
    rankRawBatchAdded ||
    rankSourceCollegeCodeAdded ||
    rankSourceMajorCodeAdded ||
    rankSourceMajorFullNameAdded ||
    rankSourceCollegeGroupCodeAdded ||
    rankSourceMajorGroupCodeAdded ||
    rankSelectionRequirementAdded ||
    rankPlanCountAdded ||
    rankTipVersionAdded ||
    rankAdmissionRemarkAdded ||
    rankAdvisoryNoteAdded ||
    rankHeightAdded ||
    rankColorAdded ||
    rankPhysicalAdded
  );
  if (resetRankIndex) {
    await connection.execute('TRUNCATE TABLE recommendation_rank_index');
  }

  const coverageAdded = await ensureColumn(
    connection,
    'recommendation_rank_index_coverage',
    'admissionCategory',
    "ALTER TABLE recommendation_rank_index_coverage ADD COLUMN admissionCategory VARCHAR(20) NOT NULL DEFAULT '普通类' AFTER province",
  );
  const coverageBatchAdded = await ensureColumn(
    connection,
    'recommendation_rank_index_coverage',
    'batchCategory',
    "ALTER TABLE recommendation_rank_index_coverage ADD COLUMN batchCategory VARCHAR(20) NOT NULL DEFAULT 'regular' AFTER applicationLevel",
  );
  const coverageGenderAdded = await ensureColumn(
    connection,
    'recommendation_rank_index_coverage',
    'genderRequirement',
    "ALTER TABLE recommendation_rank_index_coverage ADD COLUMN genderRequirement VARCHAR(20) NOT NULL DEFAULT 'unknown' AFTER batchCategory",
  );
  if (coverageAdded || coverageBatchAdded || coverageGenderAdded || resetRankIndex) {
    await connection.execute('TRUNCATE TABLE recommendation_rank_index_coverage');
  }

  await recreateIndexIfNeeded(connection, 'recommendation_rank_index', 'recommendation_rank_lookup_idx', `
    CREATE INDEX recommendation_rank_lookup_idx
    ON recommendation_rank_index (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, avgRank)
  `);
  await recreateIndexIfNeeded(connection, 'recommendation_rank_index', 'recommendation_rank_latest_year_idx', `
    CREATE INDEX recommendation_rank_latest_year_idx
    ON recommendation_rank_index (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, latestYear)
  `);
  await recreateIndexIfNeeded(connection, 'recommendation_rank_index_coverage', 'recommendation_rank_coverage_track_key', `
    CREATE UNIQUE INDEX recommendation_rank_coverage_track_key
    ON recommendation_rank_index_coverage (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement)
  `);

  await connection.execute(`
    CREATE TABLE IF NOT EXISTS recommendation_major_group_index (
      id INT NOT NULL AUTO_INCREMENT,
      optionHash CHAR(64) NOT NULL,
      province VARCHAR(20) NOT NULL,
      admissionCategory VARCHAR(20) NOT NULL DEFAULT '普通类',
      subjectType VARCHAR(20) NOT NULL,
      applicationLevel VARCHAR(20) NOT NULL,
      batchCategory VARCHAR(20) NOT NULL DEFAULT 'regular',
      genderRequirement VARCHAR(20) NOT NULL DEFAULT 'unknown',
      collegeName VARCHAR(100) NOT NULL,
      majorGroup VARCHAR(50) NOT NULL,
      groupDisplayName VARCHAR(120) NULL,
      rawBatchName VARCHAR(100) NULL,
      selectionRequirement VARCHAR(200) NULL,
      sourceCollegeCode VARCHAR(20) NULL,
      sourceMajorGroupCode VARCHAR(30) NULL,
      planCount INT NULL,
      avgRank INT NOT NULL,
      avgScore INT NULL,
      strictestRank INT NULL,
      yearData LONGTEXT NULL,
      yearCount INT NOT NULL,
      latestYear SMALLINT NOT NULL,
      majorList LONGTEXT NULL,
      majorRemarkData LONGTEXT NULL,
      majorCount INT NOT NULL DEFAULT 0,
      tipDataVersion TINYINT NOT NULL DEFAULT 0,
      admissionRemark VARCHAR(500) NULL,
      advisoryNote VARCHAR(300) NULL,
      heightRequirement VARCHAR(200) NULL,
      colorVisionRequirement VARCHAR(200) NULL,
      physicalExamTip VARCHAR(200) NULL,
      createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY recommendation_major_group_index_optionHash_key (optionHash),
      KEY recommendation_mg_lookup_idx (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, avgRank),
      KEY recommendation_mg_latest_year_idx (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, latestYear),
      KEY recommendation_mg_group_idx (province, subjectType, collegeName, majorGroup)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  await connection.execute(`
    CREATE TABLE IF NOT EXISTS recommendation_major_group_index_coverage (
      id INT NOT NULL AUTO_INCREMENT,
      province VARCHAR(20) NOT NULL,
      admissionCategory VARCHAR(20) NOT NULL DEFAULT '普通类',
      subjectType VARCHAR(20) NOT NULL,
      applicationLevel VARCHAR(20) NOT NULL,
      batchCategory VARCHAR(20) NOT NULL DEFAULT 'regular',
      genderRequirement VARCHAR(20) NOT NULL DEFAULT 'unknown',
      sourceRows INT NOT NULL DEFAULT 0,
      indexedRows INT NOT NULL DEFAULT 0,
      rebuiltAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updatedAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      UNIQUE KEY recommendation_mg_coverage_track_key (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement)
    ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  const mgBatchAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'batchCategory',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN batchCategory VARCHAR(20) NOT NULL DEFAULT 'regular' AFTER applicationLevel",
  );
  const mgGenderAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'genderRequirement',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN genderRequirement VARCHAR(20) NOT NULL DEFAULT 'unknown' AFTER batchCategory",
  );
  const mgRawBatchAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'rawBatchName',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN rawBatchName VARCHAR(100) NULL AFTER groupDisplayName",
  );
  const mgSelectionAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'selectionRequirement',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN selectionRequirement VARCHAR(200) NULL AFTER rawBatchName",
  );
  const mgMajorRemarkAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'majorRemarkData',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN majorRemarkData LONGTEXT NULL AFTER majorList",
  );
  const mgSourceCollegeCodeAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'sourceCollegeCode',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN sourceCollegeCode VARCHAR(20) NULL AFTER selectionRequirement",
  );
  const mgSourceMajorGroupCodeAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'sourceMajorGroupCode',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN sourceMajorGroupCode VARCHAR(30) NULL AFTER sourceCollegeCode",
  );
  const mgPlanCountAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'planCount',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN planCount INT NULL AFTER sourceMajorGroupCode",
  );
  const mgTipVersionAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'tipDataVersion',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN tipDataVersion TINYINT NOT NULL DEFAULT 0 AFTER majorCount",
  );
  const mgAdmissionRemarkAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'admissionRemark',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN admissionRemark VARCHAR(500) NULL AFTER tipDataVersion",
  );
  const mgAdvisoryNoteAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'advisoryNote',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN advisoryNote VARCHAR(300) NULL AFTER admissionRemark",
  );
  const mgHeightAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'heightRequirement',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN heightRequirement VARCHAR(200) NULL AFTER advisoryNote",
  );
  const mgColorAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'colorVisionRequirement',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN colorVisionRequirement VARCHAR(200) NULL AFTER heightRequirement",
  );
  const mgPhysicalAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index',
    'physicalExamTip',
    "ALTER TABLE recommendation_major_group_index ADD COLUMN physicalExamTip VARCHAR(200) NULL AFTER colorVisionRequirement",
  );
  const resetMajorGroupIndex = (
    mgBatchAdded ||
    mgGenderAdded ||
    mgRawBatchAdded ||
    mgSelectionAdded ||
    mgSourceCollegeCodeAdded ||
    mgSourceMajorGroupCodeAdded ||
    mgPlanCountAdded ||
    mgMajorRemarkAdded ||
    mgTipVersionAdded ||
    mgAdmissionRemarkAdded ||
    mgAdvisoryNoteAdded ||
    mgHeightAdded ||
    mgColorAdded ||
    mgPhysicalAdded
  );
  if (resetMajorGroupIndex) {
    await connection.execute('TRUNCATE TABLE recommendation_major_group_index');
  }

  const mgCoverageBatchAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index_coverage',
    'batchCategory',
    "ALTER TABLE recommendation_major_group_index_coverage ADD COLUMN batchCategory VARCHAR(20) NOT NULL DEFAULT 'regular' AFTER applicationLevel",
  );
  const mgCoverageGenderAdded = await ensureColumn(
    connection,
    'recommendation_major_group_index_coverage',
    'genderRequirement',
    "ALTER TABLE recommendation_major_group_index_coverage ADD COLUMN genderRequirement VARCHAR(20) NOT NULL DEFAULT 'unknown' AFTER batchCategory",
  );
  if (mgCoverageBatchAdded || mgCoverageGenderAdded || resetMajorGroupIndex) {
    await connection.execute('TRUNCATE TABLE recommendation_major_group_index_coverage');
  }

  await recreateIndexIfNeeded(connection, 'recommendation_major_group_index', 'recommendation_mg_lookup_idx', `
    CREATE INDEX recommendation_mg_lookup_idx
    ON recommendation_major_group_index (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, avgRank)
  `);
  await recreateIndexIfNeeded(connection, 'recommendation_major_group_index', 'recommendation_mg_latest_year_idx', `
    CREATE INDEX recommendation_mg_latest_year_idx
    ON recommendation_major_group_index (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement, latestYear)
  `);
  await recreateIndexIfNeeded(connection, 'recommendation_major_group_index', 'recommendation_mg_group_idx', `
    CREATE INDEX recommendation_mg_group_idx
    ON recommendation_major_group_index (province, subjectType, collegeName, majorGroup)
  `);
  await recreateIndexIfNeeded(connection, 'recommendation_major_group_index_coverage', 'recommendation_mg_coverage_track_key', `
    CREATE UNIQUE INDEX recommendation_mg_coverage_track_key
    ON recommendation_major_group_index_coverage (province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement)
  `);
}

async function ensureColumn(connection, tableName, columnName, ddl) {
  if (!/^[A-Za-z0-9_]+$/.test(tableName)) {
    throw new Error(`Invalid table name: ${tableName}`);
  }
  const [columns] = await connection.execute(
    `
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?
      LIMIT 1
    `,
    [tableName, columnName],
  );
  if (columns.length > 0) return false;
  await connection.execute(ddl);
  return true;
}

async function recreateIndexIfNeeded(connection, tableName, indexName, createSql) {
  const [indexes] = await connection.execute(
    `
      SELECT GROUP_CONCAT(Column_name ORDER BY Seq_in_index SEPARATOR ',') AS columns
      FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND INDEX_NAME = ?
      GROUP BY INDEX_NAME
    `,
    [tableName, indexName],
  );
  const expectedColumnsByIndex = {
    recommendation_rank_coverage_track_key: 'province,admissionCategory,subjectType,applicationLevel,batchCategory,genderRequirement',
    recommendation_rank_latest_year_idx: 'province,admissionCategory,subjectType,applicationLevel,batchCategory,genderRequirement,latestYear',
    recommendation_rank_lookup_idx: 'province,admissionCategory,subjectType,applicationLevel,batchCategory,genderRequirement,avgRank',
    recommendation_mg_coverage_track_key: 'province,admissionCategory,subjectType,applicationLevel,batchCategory,genderRequirement',
    recommendation_mg_latest_year_idx: 'province,admissionCategory,subjectType,applicationLevel,batchCategory,genderRequirement,latestYear',
    recommendation_mg_lookup_idx: 'province,admissionCategory,subjectType,applicationLevel,batchCategory,genderRequirement,avgRank',
    recommendation_mg_group_idx: 'province,subjectType,collegeName,majorGroup',
  };
  const expectedColumns = expectedColumnsByIndex[indexName];
  if (!expectedColumns) {
    throw new Error(`Unknown index expectation for ${indexName}`);
  }
  if (indexes.length > 0 && indexes[0].columns === expectedColumns) return;
  if (indexes.length > 0) {
    await connection.execute(`ALTER TABLE ${tableName} DROP INDEX ${indexName}`);
  }
  await connection.execute(createSql);
}

async function getTracks(connection, provinces, subjectTypes) {
  const where = [
    'province IS NOT NULL',
    "province <> ''",
    'subjectType IS NOT NULL',
    "subjectType <> ''",
    'minRank IS NOT NULL',
  ];
  const params = [];

  if (provinces?.length) {
    where.push(`province IN (${provinces.map(() => '?').join(', ')})`);
    params.push(...provinces);
  }

  if (subjectTypes?.length) {
    where.push(`subjectType IN (${subjectTypes.map(() => '?').join(', ')})`);
    params.push(...subjectTypes);
  }

  const [rows] = await connection.execute(
    `
      SELECT
        province,
        subjectType,
        COALESCE(batchCategory, 'unknown') AS batchCategory,
        COALESCE(genderRequirement, 'unknown') AS genderRequirement,
        COUNT(*) AS sourceRows
      FROM major_admission_scores
      WHERE ${where.join(' AND ')}
      GROUP BY province, subjectType, COALESCE(batchCategory, 'unknown'), COALESCE(genderRequirement, 'unknown')
      ORDER BY province ASC, subjectType ASC, batchCategory ASC, genderRequirement ASC
    `,
    params,
  );

  return rows.map((row) => ({
    province: row.province,
    admissionCategory: inferAdmissionCategory(row.subjectType),
    subjectType: row.subjectType,
    batchCategory: normalizeBatchCategory(row.batchCategory),
    genderRequirement: normalizeGenderRequirement(row.genderRequirement),
    sourceRows: Number(row.sourceRows || 0),
  }));
}

async function rebuildOne(connection, track, applicationLevel) {
  const batchCondition = buildBatchCondition(applicationLevel);
  const contextCondition = buildContextCondition('mas', track.batchCategory, track.genderRequirement);
  const startedAt = Date.now();

  await connection.beginTransaction();
  try {
    await connection.execute(
      `
        DELETE FROM recommendation_rank_index
        WHERE province = ? AND subjectType = ? AND applicationLevel = ?
          AND admissionCategory = ?
          AND batchCategory = ?
          AND genderRequirement = ?
      `,
      [
        track.province,
        track.subjectType,
        applicationLevel,
        track.admissionCategory,
        track.batchCategory,
        track.genderRequirement,
      ],
    );

    const [result] = await connection.execute(
      `
        INSERT INTO recommendation_rank_index (
          optionHash,
          province,
          admissionCategory,
          subjectType,
          applicationLevel,
          batchCategory,
          genderRequirement,
          collegeId,
          collegeName,
          majorId,
          majorName,
          rawBatchName,
          sourceCollegeCode,
          sourceMajorCode,
          sourceMajorFullName,
          sourceCollegeGroupCode,
          sourceMajorGroupCode,
          selectionRequirement,
          planCount,
          avgRank,
          avgScore,
          strictestRank,
          yearData,
          yearCount,
          latestYear,
          tipDataVersion,
          admissionRemark,
          advisoryNote,
          heightRequirement,
          colorVisionRequirement,
          physicalExamTip,
          createdAt,
          updatedAt
        )
        SELECT
          SHA2(CONCAT_WS(
            '|',
            ?, ?, ?, ?, ?, ?,
            grouped.collegeName,
            COALESCE(grouped.rawBatchName, ''),
            COALESCE(grouped.sourceCollegeCode, ''),
            COALESCE(grouped.sourceCollegeGroupCode, ''),
            COALESCE(grouped.sourceMajorGroupCode, ''),
            COALESCE(grouped.sourceMajorCode, ''),
            grouped.majorName,
            COALESCE(grouped.sourceMajorFullName, '')
          ), 256) AS optionHash,
          ? AS province,
          ? AS admissionCategory,
          ? AS subjectType,
          ? AS applicationLevel,
          ? AS batchCategory,
          ? AS genderRequirement,
          grouped.collegeId,
          grouped.collegeName,
          grouped.majorId,
          grouped.majorName,
          grouped.rawBatchName,
          grouped.sourceCollegeCode,
          grouped.sourceMajorCode,
          grouped.sourceMajorFullName,
          grouped.sourceCollegeGroupCode,
          grouped.sourceMajorGroupCode,
          grouped.selectionRequirement,
          grouped.planCount,
          grouped.avgRank,
          grouped.avgScore,
          grouped.strictestRank,
          grouped.yearData,
          grouped.yearCount,
          grouped.latestYear,
          1 AS tipDataVersion,
          grouped.admissionRemark,
          NULL AS advisoryNote,
          NULL AS heightRequirement,
          NULL AS colorVisionRequirement,
          NULL AS physicalExamTip,
          CURRENT_TIMESTAMP(3),
          CURRENT_TIMESTAMP(3)
        FROM (
          SELECT
            MIN(weighted.collegeId) AS collegeId,
            weighted.collegeName,
            MIN(weighted.majorId) AS majorId,
            weighted.majorName,
            SUBSTRING_INDEX(
              GROUP_CONCAT(weighted.rawBatchName ORDER BY weighted.year DESC SEPARATOR '||'),
              '||',
              1
            ) AS rawBatchName,
            SUBSTRING_INDEX(GROUP_CONCAT(weighted.sourceCollegeCode ORDER BY weighted.year DESC SEPARATOR '||'), '||', 1) AS sourceCollegeCode,
            SUBSTRING_INDEX(GROUP_CONCAT(weighted.sourceMajorCode ORDER BY weighted.year DESC SEPARATOR '||'), '||', 1) AS sourceMajorCode,
            SUBSTRING_INDEX(GROUP_CONCAT(weighted.sourceMajorFullName ORDER BY weighted.year DESC SEPARATOR '||'), '||', 1) AS sourceMajorFullName,
            SUBSTRING_INDEX(GROUP_CONCAT(weighted.sourceCollegeGroupCode ORDER BY weighted.year DESC SEPARATOR '||'), '||', 1) AS sourceCollegeGroupCode,
            SUBSTRING_INDEX(GROUP_CONCAT(weighted.sourceMajorGroupCode ORDER BY weighted.year DESC SEPARATOR '||'), '||', 1) AS sourceMajorGroupCode,
            SUBSTRING_INDEX(GROUP_CONCAT(weighted.selectionRequirement ORDER BY weighted.year DESC SEPARATOR '||'), '||', 1) AS selectionRequirement,
            SUM(COALESCE(weighted.planCount, 0)) AS planCount,
            ROUND(SUM(weighted.minRank * weighted.weight) / SUM(weighted.weight)) AS avgRank,
            ROUND(AVG(weighted.minScore)) AS avgScore,
            MIN(weighted.minRank) AS strictestRank,
            CONCAT(
              '[',
              GROUP_CONCAT(
                CONCAT('{"year":', weighted.year, ',"minRank":', weighted.minRank, '}')
                ORDER BY weighted.year ASC
                SEPARATOR ','
              ),
              ']'
            ) AS yearData,
            COUNT(*) AS yearCount,
            MAX(weighted.year) AS latestYear,
            SUBSTRING(
              SUBSTRING_INDEX(
                GROUP_CONCAT(weighted.remark ORDER BY weighted.year DESC SEPARATOR '；'),
                '；',
                3
              ),
              1,
              500
            ) AS admissionRemark
          FROM (
            SELECT
              d.collegeId,
              d.collegeName,
              d.majorId,
              d.majorName,
              d.referenceYear AS year,
              d.rawBatchName,
              d.remark,
              d.sourceCollegeCode,
              d.sourceMajorCode,
              d.sourceMajorFullName,
              d.sourceCollegeGroupCode,
              d.sourceMajorGroupCode,
              d.selectionRequirement,
              d.planCount,
              d.minRank,
              d.minScore,
              POWER(2, -0.5 * (latest_year.latestYear - d.referenceYear)) AS weight
            FROM (
              SELECT
                MIN(mas.collegeId) AS collegeId,
                mas.collegeName,
                MIN(mas.majorId) AS majorId,
                mas.majorName,
                COALESCE(mas.referenceYear, mas.year) AS referenceYear,
                MIN(COALESCE(mas.rawBatchName, mas.batch)) AS rawBatchName,
                MIN(mas.sourceCollegeCode) AS sourceCollegeCode,
                MIN(mas.sourceMajorCode) AS sourceMajorCode,
                MIN(mas.sourceMajorFullName) AS sourceMajorFullName,
                MIN(mas.sourceCollegeGroupCode) AS sourceCollegeGroupCode,
                MIN(COALESCE(NULLIF(mas.sourceMajorGroupCode, ''), mas.majorGroup)) AS sourceMajorGroupCode,
                MIN(mas.selectionRequirement) AS selectionRequirement,
                SUM(COALESCE(mas.planCount, 0)) AS planCount,
                SUBSTRING(
                  SUBSTRING_INDEX(
                    GROUP_CONCAT(NULLIF(mas.remark, '') ORDER BY COALESCE(mas.referenceYear, mas.year) DESC SEPARATOR '；'),
                    '；',
                    1
                  ),
                  1,
                  500
                ) AS remark,
                MIN(COALESCE(mas.referenceRank, mas.minRank)) AS minRank,
                MIN(COALESCE(mas.referenceScore, mas.minScore)) AS minScore
              FROM major_admission_scores mas
              WHERE mas.province = ?
                AND mas.subjectType = ?
                AND COALESCE(mas.referenceRank, mas.minRank) IS NOT NULL
                AND COALESCE(mas.referenceScore, mas.minScore) IS NOT NULL
                AND (
                  (
                    mas.year = 2026
                    AND mas.referenceYear IN (2025, 2024, 2023)
                    AND mas.referenceRank IS NOT NULL
                    AND mas.referenceScore IS NOT NULL
                  )
                  OR (
                    mas.year IN (2025, 2024, 2023)
                    AND NOT EXISTS (
                      SELECT 1 FROM major_admission_scores gate
                      WHERE gate.province = ?
                        AND gate.subjectType = ?
                        AND gate.year = 2026
                        AND gate.referenceYear IN (2025, 2024, 2023)
                        AND gate.referenceRank IS NOT NULL
                        AND gate.referenceScore IS NOT NULL
                      LIMIT 1
                    )
                  )
                )
                ${batchCondition}
                ${contextCondition.sql}
              GROUP BY
                mas.collegeName,
                COALESCE(mas.rawBatchName, mas.batch, ''),
                COALESCE(mas.sourceCollegeCode, ''),
                COALESCE(mas.sourceCollegeGroupCode, ''),
                COALESCE(NULLIF(mas.sourceMajorGroupCode, ''), mas.majorGroup, ''),
                COALESCE(mas.sourceMajorCode, ''),
                mas.majorName,
                COALESCE(mas.sourceMajorFullName, ''),
                COALESCE(mas.referenceYear, mas.year)
            ) d
            CROSS JOIN (
              SELECT MAX(COALESCE(mas.referenceYear, mas.year)) AS latestYear
              FROM major_admission_scores mas
              WHERE mas.province = ?
                AND mas.subjectType = ?
                AND COALESCE(mas.referenceRank, mas.minRank) IS NOT NULL
                AND COALESCE(mas.referenceScore, mas.minScore) IS NOT NULL
                AND (
                  (
                    mas.year = 2026
                    AND mas.referenceYear IN (2025, 2024, 2023)
                    AND mas.referenceRank IS NOT NULL
                    AND mas.referenceScore IS NOT NULL
                  )
                  OR (
                    mas.year IN (2025, 2024, 2023)
                    AND NOT EXISTS (
                      SELECT 1 FROM major_admission_scores gate
                      WHERE gate.province = ?
                        AND gate.subjectType = ?
                        AND gate.year = 2026
                        AND gate.referenceYear IN (2025, 2024, 2023)
                        AND gate.referenceRank IS NOT NULL
                        AND gate.referenceScore IS NOT NULL
                      LIMIT 1
                    )
                  )
                )
                ${batchCondition}
                ${contextCondition.sql}
            ) latest_year
            WHERE latest_year.latestYear IS NOT NULL
          ) weighted
          GROUP BY
            weighted.collegeName,
            COALESCE(weighted.rawBatchName, ''),
            COALESCE(weighted.sourceCollegeCode, ''),
            COALESCE(weighted.sourceCollegeGroupCode, ''),
            COALESCE(weighted.sourceMajorGroupCode, ''),
            COALESCE(weighted.sourceMajorCode, ''),
            weighted.majorName,
            COALESCE(weighted.sourceMajorFullName, '')
        ) grouped
      `,
      [
        track.province,
        track.admissionCategory,
        track.subjectType,
        applicationLevel,
        track.batchCategory,
        track.genderRequirement,
        track.province,
        track.admissionCategory,
        track.subjectType,
        applicationLevel,
        track.batchCategory,
        track.genderRequirement,
        track.province,
        track.subjectType,
        track.province,
        track.subjectType,
        ...contextCondition.params,
        track.province,
        track.subjectType,
        track.province,
        track.subjectType,
        ...contextCondition.params,
      ],
    );

    await connection.execute(
      `
        INSERT INTO recommendation_rank_index_coverage (
          province,
          admissionCategory,
          subjectType,
          applicationLevel,
          batchCategory,
          genderRequirement,
          sourceRows,
          indexedRows,
          rebuiltAt,
          createdAt,
          updatedAt
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))
        ON DUPLICATE KEY UPDATE
          sourceRows = VALUES(sourceRows),
          indexedRows = VALUES(indexedRows),
          rebuiltAt = VALUES(rebuiltAt),
          updatedAt = VALUES(updatedAt)
      `,
      [
        track.province,
        track.admissionCategory,
        track.subjectType,
        applicationLevel,
        track.batchCategory,
        track.genderRequirement,
        Number(track.sourceRows || 0),
        Number(result.affectedRows || 0),
      ],
    );

    await connection.commit();
    return {
      inserted: Number(result.affectedRows || 0),
      ms: Date.now() - startedAt,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

async function rebuildMajorGroupOne(connection, track, applicationLevel) {
  const batchCondition = buildBatchCondition(applicationLevel);
  const contextCondition = buildContextCondition('mas', track.batchCategory, track.genderRequirement);
  const startedAt = Date.now();

  await connection.beginTransaction();
  try {
    await connection.execute(
      `
        DELETE FROM recommendation_major_group_index
        WHERE province = ? AND subjectType = ? AND applicationLevel = ?
          AND admissionCategory = ?
          AND batchCategory = ?
          AND genderRequirement = ?
      `,
      [
        track.province,
        track.subjectType,
        applicationLevel,
        track.admissionCategory,
        track.batchCategory,
        track.genderRequirement,
      ],
    );

    const [result] = await connection.execute(
      `
        INSERT INTO recommendation_major_group_index (
          optionHash,
          province,
          admissionCategory,
          subjectType,
          applicationLevel,
          batchCategory,
          genderRequirement,
          collegeName,
          majorGroup,
          groupDisplayName,
          rawBatchName,
          selectionRequirement,
          sourceCollegeCode,
          sourceMajorGroupCode,
          planCount,
          avgRank,
          avgScore,
          strictestRank,
          yearData,
          yearCount,
          latestYear,
          majorList,
          majorRemarkData,
          majorCount,
          tipDataVersion,
          admissionRemark,
          advisoryNote,
          heightRequirement,
          colorVisionRequirement,
          physicalExamTip,
          createdAt,
          updatedAt
        )
        SELECT
          SHA2(CONCAT_WS(
            '|',
            ?, ?, ?, ?, ?, ?,
            grouped.collegeName,
            COALESCE(grouped.rawBatchName, ''),
            COALESCE(grouped.sourceCollegeCode, ''),
            COALESCE(grouped.sourceMajorGroupCode, grouped.majorGroup, ''),
            grouped.majorGroup
          ), 256) AS optionHash,
          ? AS province,
          ? AS admissionCategory,
          ? AS subjectType,
          ? AS applicationLevel,
          ? AS batchCategory,
          ? AS genderRequirement,
          grouped.collegeName,
          grouped.majorGroup,
          CONCAT(grouped.majorGroup, '组（含', grouped.majorCount, '个专业）') AS groupDisplayName,
          grouped.rawBatchName,
          grouped.selectionRequirement,
          grouped.sourceCollegeCode,
          grouped.sourceMajorGroupCode,
          grouped.planCount,
          grouped.avgRank,
          grouped.avgScore,
          grouped.strictestRank,
          grouped.yearData,
          grouped.yearCount,
          grouped.latestYear,
          grouped.majorList,
          grouped.majorRemarkData,
          grouped.majorCount,
          1 AS tipDataVersion,
          grouped.admissionRemark,
          NULL AS advisoryNote,
          NULL AS heightRequirement,
          NULL AS colorVisionRequirement,
          NULL AS physicalExamTip,
          CURRENT_TIMESTAMP(3),
          CURRENT_TIMESTAMP(3)
        FROM (
          SELECT
            weighted.collegeName,
            weighted.majorGroup,
            SUBSTRING_INDEX(
              GROUP_CONCAT(weighted.rawBatchName ORDER BY weighted.year DESC SEPARATOR '||'),
              '||',
              1
            ) AS rawBatchName,
            SUBSTRING_INDEX(GROUP_CONCAT(weighted.sourceCollegeCode ORDER BY weighted.year DESC SEPARATOR '||'), '||', 1) AS sourceCollegeCode,
            SUBSTRING_INDEX(GROUP_CONCAT(weighted.sourceMajorGroupCode ORDER BY weighted.year DESC SEPARATOR '||'), '||', 1) AS sourceMajorGroupCode,
            SUBSTRING_INDEX(GROUP_CONCAT(weighted.selectionRequirement ORDER BY weighted.year DESC SEPARATOR '||'), '||', 1) AS selectionRequirement,
            SUM(COALESCE(weighted.planCount, 0)) AS planCount,
            ROUND(SUM(weighted.minRank * weighted.weight) / SUM(weighted.weight)) AS avgRank,
            ROUND(AVG(weighted.minScore)) AS avgScore,
            MIN(weighted.minRank) AS strictestRank,
            CONCAT(
              '[',
              GROUP_CONCAT(
                CONCAT('{"year":', weighted.year, ',"minRank":', weighted.minRank, '}')
                ORDER BY weighted.year DESC
                SEPARATOR ','
              ),
              ']'
            ) AS yearData,
            COUNT(*) AS yearCount,
            MAX(weighted.year) AS latestYear,
            majors.majorList,
            majors.majorRemarkData,
            majors.majorCount,
            SUBSTRING(
              SUBSTRING_INDEX(
                GROUP_CONCAT(weighted.remark ORDER BY weighted.year DESC SEPARATOR '；'),
                '；',
                3
              ),
              1,
              500
            ) AS admissionRemark
          FROM (
            SELECT
              d.collegeName,
              d.majorGroup,
              d.referenceYear AS year,
              d.rawBatchName,
              d.remark,
              d.sourceCollegeCode,
              d.sourceMajorGroupCode,
              d.selectionRequirement,
              d.planCount,
              d.minRank,
              d.minScore,
              POWER(2, -0.5 * (latest_year.latestYear - d.referenceYear)) AS weight
            FROM (
              SELECT
                mas.collegeName,
                mas.majorGroup,
                COALESCE(mas.referenceYear, mas.year) AS referenceYear,
                MIN(COALESCE(mas.rawBatchName, mas.batch)) AS rawBatchName,
                MIN(mas.selectionRequirement) AS selectionRequirement,
                MIN(mas.sourceCollegeCode) AS sourceCollegeCode,
                MIN(COALESCE(NULLIF(mas.sourceMajorGroupCode, ''), mas.majorGroup)) AS sourceMajorGroupCode,
                SUM(COALESCE(mas.planCount, 0)) AS planCount,
                SUBSTRING(
                  SUBSTRING_INDEX(
                    GROUP_CONCAT(NULLIF(mas.remark, '') ORDER BY COALESCE(mas.referenceYear, mas.year) DESC SEPARATOR '；'),
                    '；',
                    3
                  ),
                  1,
                  500
                ) AS remark,
                MIN(COALESCE(mas.referenceRank, mas.minRank)) AS minRank,
                MIN(COALESCE(mas.referenceScore, mas.minScore)) AS minScore
              FROM major_admission_scores mas
              WHERE mas.province = ?
                AND mas.subjectType = ?
                AND mas.majorGroup IS NOT NULL
                AND mas.majorGroup <> ''
                AND COALESCE(mas.referenceRank, mas.minRank) IS NOT NULL
                AND COALESCE(mas.referenceScore, mas.minScore) IS NOT NULL
                AND (
                  (
                    mas.year = 2026
                    AND mas.referenceYear IN (2025, 2024, 2023)
                    AND mas.referenceRank IS NOT NULL
                    AND mas.referenceScore IS NOT NULL
                  )
                  OR (
                    mas.year IN (2025, 2024, 2023)
                    AND NOT EXISTS (
                      SELECT 1 FROM major_admission_scores gate
                      WHERE gate.province = ?
                        AND gate.subjectType = ?
                        AND gate.year = 2026
                        AND gate.referenceYear IN (2025, 2024, 2023)
                        AND gate.referenceRank IS NOT NULL
                        AND gate.referenceScore IS NOT NULL
                      LIMIT 1
                    )
                  )
                )
                ${batchCondition}
                ${contextCondition.sql}
              GROUP BY
                mas.collegeName,
                COALESCE(mas.rawBatchName, mas.batch, ''),
                COALESCE(mas.sourceCollegeCode, ''),
                COALESCE(NULLIF(mas.sourceMajorGroupCode, ''), mas.majorGroup, ''),
                mas.majorGroup,
                COALESCE(mas.referenceYear, mas.year)
            ) d
            CROSS JOIN (
              SELECT MAX(COALESCE(mas.referenceYear, mas.year)) AS latestYear
              FROM major_admission_scores mas
              WHERE mas.province = ?
                AND mas.subjectType = ?
                AND mas.majorGroup IS NOT NULL
                AND mas.majorGroup <> ''
                AND COALESCE(mas.referenceRank, mas.minRank) IS NOT NULL
                AND COALESCE(mas.referenceScore, mas.minScore) IS NOT NULL
                AND (
                  (
                    mas.year = 2026
                    AND mas.referenceYear IN (2025, 2024, 2023)
                    AND mas.referenceRank IS NOT NULL
                    AND mas.referenceScore IS NOT NULL
                  )
                  OR (
                    mas.year IN (2025, 2024, 2023)
                    AND NOT EXISTS (
                      SELECT 1 FROM major_admission_scores gate
                      WHERE gate.province = ?
                        AND gate.subjectType = ?
                        AND gate.year = 2026
                        AND gate.referenceYear IN (2025, 2024, 2023)
                        AND gate.referenceRank IS NOT NULL
                        AND gate.referenceScore IS NOT NULL
                      LIMIT 1
                    )
                  )
                )
                ${batchCondition}
                ${contextCondition.sql}
            ) latest_year
            WHERE latest_year.latestYear IS NOT NULL
          ) weighted
          INNER JOIN (
            SELECT
              major_source.collegeName,
              major_source.rawBatchName,
              major_source.sourceCollegeCode,
              major_source.sourceMajorGroupCode,
              major_source.majorGroup,
              GROUP_CONCAT(major_source.majorName ORDER BY major_source.firstRank ASC, major_source.majorName ASC SEPARATOR '、') AS majorList,
              CONCAT(
                '[',
                GROUP_CONCAT(
                  JSON_OBJECT(
                    'majorName', major_source.majorName,
                    'selectionRequirement', major_source.selectionRequirement,
                    'admissionRemark', major_source.admissionRemark,
                    'avgRank', major_source.avgRank,
                    'avgScore', major_source.avgScore,
                    'strictestRank', major_source.strictestRank,
                    'yearCount', major_source.yearCount,
                    'latestYear', major_source.latestYear,
                    'referenceBasis', 'major'
                  )
                  ORDER BY major_source.firstRank ASC, major_source.majorName ASC
                  SEPARATOR ','
                ),
                ']'
              ) AS majorRemarkData,
              COUNT(*) AS majorCount
            FROM (
              SELECT
                mas.collegeName,
                COALESCE(mas.rawBatchName, mas.batch, '') AS rawBatchName,
                COALESCE(mas.sourceCollegeCode, '') AS sourceCollegeCode,
                COALESCE(NULLIF(mas.sourceMajorGroupCode, ''), mas.majorGroup, '') AS sourceMajorGroupCode,
                mas.majorGroup,
                mas.majorName,
                SUBSTRING_INDEX(
                  GROUP_CONCAT(NULLIF(mas.selectionRequirement, '') ORDER BY COALESCE(mas.referenceYear, mas.year) DESC SEPARATOR '||'),
                  '||',
                  1
                ) AS selectionRequirement,
                SUBSTRING(
                  SUBSTRING_INDEX(
                    GROUP_CONCAT(NULLIF(mas.remark, '') ORDER BY COALESCE(mas.referenceYear, mas.year) DESC SEPARATOR '；'),
                    '；',
                    3
                  ),
                  1,
                  500
                ) AS admissionRemark,
                ROUND(AVG(COALESCE(mas.referenceScore, mas.minScore))) AS avgScore,
                ROUND(AVG(COALESCE(mas.referenceRank, mas.minRank))) AS avgRank,
                MIN(COALESCE(mas.referenceRank, mas.minRank)) AS strictestRank,
                COUNT(DISTINCT COALESCE(mas.referenceYear, mas.year)) AS yearCount,
                MAX(COALESCE(mas.referenceYear, mas.year)) AS latestYear,
                MIN(COALESCE(mas.referenceRank, mas.minRank)) AS firstRank
              FROM major_admission_scores mas
              WHERE mas.province = ?
                AND mas.subjectType = ?
                AND mas.majorGroup IS NOT NULL
                AND mas.majorGroup <> ''
                AND mas.majorName IS NOT NULL
                AND mas.majorName <> ''
                AND COALESCE(mas.referenceRank, mas.minRank) IS NOT NULL
                AND COALESCE(mas.referenceScore, mas.minScore) IS NOT NULL
                AND (
                  (
                    mas.year = 2026
                    AND mas.referenceYear IN (2025, 2024, 2023)
                    AND mas.referenceRank IS NOT NULL
                    AND mas.referenceScore IS NOT NULL
                  )
                  OR (
                    mas.year IN (2025, 2024, 2023)
                    AND NOT EXISTS (
                      SELECT 1 FROM major_admission_scores gate
                      WHERE gate.province = ?
                        AND gate.subjectType = ?
                        AND gate.year = 2026
                        AND gate.referenceYear IN (2025, 2024, 2023)
                        AND gate.referenceRank IS NOT NULL
                        AND gate.referenceScore IS NOT NULL
                      LIMIT 1
                    )
                  )
                )
                ${batchCondition}
                ${contextCondition.sql}
              GROUP BY
                mas.collegeName,
                COALESCE(mas.rawBatchName, mas.batch, ''),
                COALESCE(mas.sourceCollegeCode, ''),
                COALESCE(NULLIF(mas.sourceMajorGroupCode, ''), mas.majorGroup, ''),
                mas.majorGroup,
                COALESCE(mas.sourceMajorCode, ''),
                mas.majorName,
                COALESCE(mas.sourceMajorFullName, '')
            ) major_source
            GROUP BY
              major_source.collegeName,
              major_source.rawBatchName,
              major_source.sourceCollegeCode,
              major_source.sourceMajorGroupCode,
              major_source.majorGroup
          ) majors
            ON majors.collegeName = weighted.collegeName
           AND majors.majorGroup = weighted.majorGroup
           AND majors.rawBatchName = COALESCE(weighted.rawBatchName, '')
           AND majors.sourceCollegeCode = COALESCE(weighted.sourceCollegeCode, '')
           AND majors.sourceMajorGroupCode = COALESCE(weighted.sourceMajorGroupCode, '')
          GROUP BY
            weighted.collegeName,
            COALESCE(weighted.rawBatchName, ''),
            COALESCE(weighted.sourceCollegeCode, ''),
            COALESCE(weighted.sourceMajorGroupCode, ''),
            weighted.majorGroup,
            majors.majorList,
            majors.majorRemarkData,
            majors.majorCount
        ) grouped
      `,
      [
        track.province,
        track.admissionCategory,
        track.subjectType,
        applicationLevel,
        track.batchCategory,
        track.genderRequirement,
        track.province,
        track.admissionCategory,
        track.subjectType,
        applicationLevel,
        track.batchCategory,
        track.genderRequirement,
        track.province,
        track.subjectType,
        track.province,
        track.subjectType,
        ...contextCondition.params,
        track.province,
        track.subjectType,
        track.province,
        track.subjectType,
        ...contextCondition.params,
        track.province,
        track.subjectType,
        track.province,
        track.subjectType,
        ...contextCondition.params,
      ],
    );

    await connection.execute(
      `
        INSERT INTO recommendation_major_group_index_coverage (
          province,
          admissionCategory,
          subjectType,
          applicationLevel,
          batchCategory,
          genderRequirement,
          sourceRows,
          indexedRows,
          rebuiltAt,
          createdAt,
          updatedAt
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))
        ON DUPLICATE KEY UPDATE
          sourceRows = VALUES(sourceRows),
          indexedRows = VALUES(indexedRows),
          rebuiltAt = VALUES(rebuiltAt),
          updatedAt = VALUES(updatedAt)
      `,
      [
        track.province,
        track.admissionCategory,
        track.subjectType,
        applicationLevel,
        track.batchCategory,
        track.genderRequirement,
        Number(track.sourceRows || 0),
        Number(result.affectedRows || 0),
      ],
    );

    await connection.commit();
    return {
      inserted: Number(result.affectedRows || 0),
      ms: Date.now() - startedAt,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await worker(items[index], index);
    }
  });
  await Promise.all(workers);
}

async function filterCoveredJobs(connection, jobs) {
  const [rankRows] = await connection.execute(`
    SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement
    FROM recommendation_rank_index_coverage
  `);
  const [groupRows] = await connection.execute(`
    SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement
    FROM recommendation_major_group_index_coverage
  `);
  const rankCovered = new Set(
    rankRows.map((row) => makeTrackKey(row)),
  );
  const groupCovered = new Set(
    groupRows.map((row) => makeTrackKey(row)),
  );
  return jobs
    .map((job) => {
      const key = makeTrackKey(job);
      return {
        ...job,
        needsRank: !rankCovered.has(key),
        needsGroup: !groupCovered.has(key),
      };
    })
    .filter((job) => job.needsRank || job.needsGroup);
}

function markAllJobsForRebuild(jobs) {
  return jobs.map((job) => ({
    ...job,
    needsRank: true,
    needsGroup: true,
  }));
}

function shouldRebuildRank(job) {
  return job.needsRank !== false;
}

function shouldRebuildGroup(job) {
  return job.needsGroup !== false;
}

function formatRebuildResult(result) {
  if (!result) return 'skipped';
  return `${result.inserted} rows/${result.ms}ms`;
}

function hasAnyPendingRebuild(job) {
  return shouldRebuildRank(job) || shouldRebuildGroup(job);
}

async function summarizeCoverage(connection) {
  const [summaryRows] = await connection.execute(`
    SELECT COUNT(*) AS totalRows,
           COUNT(DISTINCT province) AS provinces,
           COUNT(DISTINCT CONCAT(province, '|', subjectType)) AS tracks
    FROM recommendation_rank_index
  `);
  const [groupSummaryRows] = await connection.execute(`
    SELECT COUNT(*) AS totalRows,
           COUNT(DISTINCT province) AS provinces,
           COUNT(DISTINCT CONCAT(province, '|', subjectType)) AS tracks
    FROM recommendation_major_group_index
  `);
  return {
    rank: summaryRows[0] || {},
    group: groupSummaryRows[0] || {},
  };
}

function makeTrackKey(job) {
  return `${job.province}|${job.admissionCategory}|${job.subjectType}|${job.applicationLevel}|${job.batchCategory}|${job.genderRequirement}`;
}

async function getCoveredJobCounts(connection, jobs) {
  const [rankRows] = await connection.execute(`
    SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement
    FROM recommendation_rank_index_coverage
  `);
  const [groupRows] = await connection.execute(`
    SELECT province, admissionCategory, subjectType, applicationLevel, batchCategory, genderRequirement
    FROM recommendation_major_group_index_coverage
  `);
  const rankCovered = new Set(
    rankRows.map((row) => makeTrackKey(row)),
  );
  const groupCovered = new Set(
    groupRows.map((row) => makeTrackKey(row)),
  );
  let rank = 0;
  let group = 0;
  for (const job of jobs) {
    const key = makeTrackKey(job);
    if (rankCovered.has(key)) rank += 1;
    if (groupCovered.has(key)) group += 1;
  }
  return { rank, group };
}

async function main() {
  const config = createMysqlConfig();
  const provinces = parseCsvEnv('PRECOMPUTE_PROVINCES');
  const subjectTypes = parseCsvEnv('PRECOMPUTE_SUBJECT_TYPES');
  const admissionCategories = parseCsvEnv('PRECOMPUTE_ADMISSION_CATEGORIES')?.map((value) => normalizeAdmissionCategory(value));
  const batchCategories = parseCsvEnv('PRECOMPUTE_BATCH_CATEGORIES')?.map(normalizeBatchCategory);
  const genderRequirements = parseCsvEnv('PRECOMPUTE_GENDER_REQUIREMENTS')?.map(normalizeGenderRequirement);
  const applicationLevels = (parseCsvEnv('PRECOMPUTE_APPLICATION_LEVELS') || APPLICATION_LEVELS)
    .map(normalizeApplicationLevel)
    .filter((value, index, arr) => arr.indexOf(value) === index);
  const concurrency = parsePositiveIntEnv('PRECOMPUTE_CONCURRENCY', 1);
  const skipCovered = parseBooleanEnv('PRECOMPUTE_SKIP_COVERED', false);

  const pool = mysql.createPool({
    ...config,
    waitForConnections: true,
    connectionLimit: Math.max(concurrency + 2, 4),
    queueLimit: 0,
  });
  const connection = await pool.getConnection();
  try {
    await connection.query(`SET SESSION group_concat_max_len = ${GROUP_CONCAT_MAX_LEN}`);
    await ensureTable(connection);

    let tracks = await getTracks(connection, provinces, subjectTypes);
    if (admissionCategories?.length) {
      tracks = tracks.filter((track) => admissionCategories.includes(track.admissionCategory));
    }
    if (batchCategories?.length) {
      tracks = tracks.filter((track) => batchCategories.includes(track.batchCategory));
    }
    if (genderRequirements?.length) {
      tracks = tracks.filter((track) => genderRequirements.includes(track.genderRequirement));
    }
    if (tracks.length === 0) {
      console.log('No source province + subjectType tracks found.');
      return;
    }

    let jobs = [];
    for (const track of tracks) {
      for (const applicationLevel of applicationLevels) {
        jobs.push({ ...track, applicationLevel });
      }
    }

    if (skipCovered) {
      const originalCount = jobs.length;
      jobs = await filterCoveredJobs(connection, jobs);
      const covered = await getCoveredJobCounts(connection, markAllJobsForRebuild(jobs));
      console.log(`Skipping ${originalCount - jobs.length} fully covered partitions. Already covered in pending set: rank=${covered.rank}, groups=${covered.group}.`);
    } else {
      jobs = markAllJobsForRebuild(jobs);
    }

    console.log(`Found ${tracks.length} tracks, rebuilding ${jobs.length} index partitions.`);
    console.log(`Application levels: ${applicationLevels.join(', ')}`);
    console.log(`Concurrency: ${concurrency}`);
    if (jobs.length === 0 || !jobs.some(hasAnyPendingRebuild)) {
      console.log('All requested partitions are already covered.');
      return;
    }

    let totalInserted = 0;
    let totalGroupInserted = 0;
    await runPool(jobs, concurrency, async (job, index) => {
      const jobConnection = await pool.getConnection();
      try {
        await jobConnection.query(`SET SESSION group_concat_max_len = ${GROUP_CONCAT_MAX_LEN}`);
        const result = shouldRebuildRank(job)
          ? await rebuildOne(jobConnection, job, job.applicationLevel)
          : null;
        const groupResult = shouldRebuildGroup(job)
          ? await rebuildMajorGroupOne(jobConnection, job, job.applicationLevel)
          : null;
        totalInserted += result ? result.inserted : 0;
        totalGroupInserted += groupResult ? groupResult.inserted : 0;
        console.log(
          `[${index + 1}/${jobs.length}] ${job.province}/${job.admissionCategory}/${job.subjectType}/${job.applicationLevel}/${job.batchCategory}/${job.genderRequirement}: rank=${formatRebuildResult(result)}, groups=${formatRebuildResult(groupResult)}`,
        );
      } finally {
        jobConnection.release();
      }
    });

    const { rank: summary, group: groupSummary } = await summarizeCoverage(connection);
    console.log(
      `Done. Rebuilt rows this run: ${totalInserted}. Table rows: ${summary.totalRows || 0}, provinces: ${summary.provinces || 0}, tracks: ${summary.tracks || 0}.`,
    );
    console.log(
      `Major group index rebuilt rows this run: ${totalGroupInserted}. Table rows: ${groupSummary.totalRows || 0}, provinces: ${groupSummary.provinces || 0}, tracks: ${groupSummary.tracks || 0}.`,
    );
  } finally {
    connection.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
