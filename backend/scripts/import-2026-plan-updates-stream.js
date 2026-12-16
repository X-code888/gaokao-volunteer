#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const mysql = require('mysql2/promise');

const backendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(backendRoot, '..');

require('dotenv').config({ path: path.join(repoRoot, '.env') });
require('dotenv').config({ path: path.join(backendRoot, '.env'), override: true });

const DATA_DIR = path.join(backendRoot, 'data', 'updates_20260625_stream');
const YEAR = 2026;
const PROVINCES = [
  '江苏', '河南', '四川', '河北', '湖南', '江西', '广东', '湖北', '甘肃', '福建', '贵州', '山西',
  '内蒙古', '黑龙江', '重庆', '浙江', '山东', '辽宁', '吉林', '宁夏', '上海', '天津', '陕西', '青海',
  '北京', '广西',
];
const GROUP_PROVINCES = new Set([
  '上海', '内蒙古', '吉林', '四川', '天津', '宁夏', '山西', '广东', '江苏', '江西',
  '河南', '湖北', '湖南', '甘肃', '福建', '陕西', '黑龙江',
  '北京', '广西',
]);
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
  const provinceArg = args.find((arg) => arg.startsWith('--provinces='));
  const dataDirArg = args.find((arg) => arg.startsWith('--data-dir='));
  return {
    apply: args.includes('--apply'),
    skipBackup: args.includes('--skip-backup'),
    dataDir: dataDirArg ? path.resolve(dataDirArg.split('=').slice(1).join('=')) : DATA_DIR,
    provinces: provinceArg
      ? provinceArg.split('=').slice(1).join('=').split(',').map((item) => item.trim()).filter(Boolean)
      : PROVINCES,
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
    multipleStatements: false,
  };
}

function compactText(value, maxLength) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}

function firstNumber(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function deriveScoreFields(item) {
  const referenceYear = item.referenceYear ? Number(item.referenceYear) : null;
  const referenceScore = firstNumber(item.referenceScore);
  const referenceRank = firstNumber(item.referenceRank);
  const hasReferencePair = referenceYear && referenceScore !== null && referenceRank !== null;
  const dataQualityFlags = Array.isArray(item.dataQualityFlags)
    ? item.dataQualityFlags
    : (item.dataQualityFlags ? [String(item.dataQualityFlags)] : []);
  return {
    ...item,
    planYear: item.planYear || YEAR,
    referenceYear: hasReferencePair ? referenceYear : null,
    referenceScore: hasReferencePair ? referenceScore : null,
    referenceRank: hasReferencePair ? referenceRank : null,
    referenceAvgScore: hasReferencePair ? firstNumber(item.referenceAvgScore) : null,
    referenceMaxScore: hasReferencePair ? firstNumber(item.referenceMaxScore) : null,
    referenceEnrolledCount: hasReferencePair ? firstNumber(item.referenceEnrolledCount) : null,
    referenceSourceFields: item.referenceSourceFields || null,
    dataQualityFlags: hasReferencePair ? dataQualityFlags : Array.from(new Set([...dataQualityFlags, 'reference_missing'])),
    minScore: hasReferencePair ? referenceScore : null,
    minRank: hasReferencePair ? referenceRank : null,
    avgScore: hasReferencePair ? firstNumber(item.referenceAvgScore) : null,
    maxScore: hasReferencePair ? firstNumber(item.referenceMaxScore) : null,
    enrolledCount: hasReferencePair ? firstNumber(item.referenceEnrolledCount) : null,
  };
}

function normalizeRate(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 10000) / 10000;
}

function jsonFeatures(features) {
  return JSON.stringify(Array.isArray(features) ? features.filter(Boolean) : []);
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

async function ensureIndex(connection, table, indexName, ddl) {
  const [rows] = await connection.execute(`SHOW INDEX FROM ${table} WHERE Key_name = ?`, [indexName]);
  if (rows.length) return false;
  await connection.execute(ddl);
  return true;
}

async function ensureImportSchema(connection) {
  const columns = [
    ['sourceCollegeCode', 'ALTER TABLE major_admission_scores ADD COLUMN sourceCollegeCode VARCHAR(20) NULL'],
    ['sourceMajorCode', 'ALTER TABLE major_admission_scores ADD COLUMN sourceMajorCode VARCHAR(20) NULL'],
    ['sourceMajorFullName', 'ALTER TABLE major_admission_scores ADD COLUMN sourceMajorFullName VARCHAR(300) NULL'],
    ['sourceCollegeGroupCode', 'ALTER TABLE major_admission_scores ADD COLUMN sourceCollegeGroupCode VARCHAR(30) NULL'],
    ['sourceMajorGroupCode', 'ALTER TABLE major_admission_scores ADD COLUMN sourceMajorGroupCode VARCHAR(30) NULL'],
    ['selectionRequirement', 'ALTER TABLE major_admission_scores ADD COLUMN selectionRequirement VARCHAR(200) NULL'],
    ['planCategory', 'ALTER TABLE major_admission_scores ADD COLUMN planCategory VARCHAR(100) NULL'],
    ['duration', 'ALTER TABLE major_admission_scores ADD COLUMN duration VARCHAR(20) NULL'],
    ['tuitionFee', 'ALTER TABLE major_admission_scores ADD COLUMN tuitionFee VARCHAR(50) NULL'],
    ['admissionCategory', 'ALTER TABLE major_admission_scores ADD COLUMN admissionCategory VARCHAR(20) NULL'],
    ['planYear', 'ALTER TABLE major_admission_scores ADD COLUMN planYear SMALLINT NULL'],
    ['referenceYear', 'ALTER TABLE major_admission_scores ADD COLUMN referenceYear SMALLINT NULL'],
    ['referenceScore', 'ALTER TABLE major_admission_scores ADD COLUMN referenceScore INT NULL'],
    ['referenceRank', 'ALTER TABLE major_admission_scores ADD COLUMN referenceRank INT NULL'],
    ['referenceAvgScore', 'ALTER TABLE major_admission_scores ADD COLUMN referenceAvgScore DECIMAL(6,1) NULL'],
    ['referenceMaxScore', 'ALTER TABLE major_admission_scores ADD COLUMN referenceMaxScore INT NULL'],
    ['referenceEnrolledCount', 'ALTER TABLE major_admission_scores ADD COLUMN referenceEnrolledCount INT NULL'],
    ['referenceSourceFields', 'ALTER TABLE major_admission_scores ADD COLUMN referenceSourceFields JSON NULL'],
    ['dataQualityFlags', 'ALTER TABLE major_admission_scores ADD COLUMN dataQualityFlags JSON NULL'],
  ];
  for (const [column, ddl] of columns) {
    const added = await ensureColumn(connection, 'major_admission_scores', column, ddl);
    if (added) console.log(`[schema] added major_admission_scores.${column}`);
  }
  const groupColumns = [
    ['planYear', 'ALTER TABLE major_groups ADD COLUMN planYear SMALLINT NULL'],
    ['referenceYear', 'ALTER TABLE major_groups ADD COLUMN referenceYear SMALLINT NULL'],
    ['referenceScore', 'ALTER TABLE major_groups ADD COLUMN referenceScore INT NULL'],
    ['referenceRank', 'ALTER TABLE major_groups ADD COLUMN referenceRank INT NULL'],
    ['referenceAvgScore', 'ALTER TABLE major_groups ADD COLUMN referenceAvgScore DECIMAL(6,1) NULL'],
    ['referenceMaxScore', 'ALTER TABLE major_groups ADD COLUMN referenceMaxScore INT NULL'],
    ['referenceEnrolledCount', 'ALTER TABLE major_groups ADD COLUMN referenceEnrolledCount INT NULL'],
    ['dataQualityFlags', 'ALTER TABLE major_groups ADD COLUMN dataQualityFlags JSON NULL'],
  ];
  for (const [column, ddl] of groupColumns) {
    const added = await ensureColumn(connection, 'major_groups', column, ddl);
    if (added) console.log(`[schema] added major_groups.${column}`);
  }
  await ensureIndex(
    connection,
    'major_admission_scores',
    'major_admission_scores_plan_gate_idx',
    'CREATE INDEX major_admission_scores_plan_gate_idx ON major_admission_scores (province, subjectType, year, minRank)',
  );
  await ensureIndex(
    connection,
    'major_admission_scores',
    'major_admission_scores_source_code_idx',
    'CREATE INDEX major_admission_scores_source_code_idx ON major_admission_scores (province, year, sourceCollegeCode, sourceMajorGroupCode, sourceMajorCode)',
  );
}

async function* readNdjson(filePath) {
  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) {
    const text = line.trim();
    if (!text) continue;
    yield JSON.parse(text);
  }
}

async function insertRows(connection, sql, rows, batchSize = 500) {
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    if (!batch.length) continue;
    const placeholders = batch.map(() => `(${batch[0].map(() => '?').join(',')})`).join(',');
    await connection.execute(sql.replace('__VALUES__', placeholders), batch.flat());
  }
}

async function loadIdMaps(connection) {
  const [colleges] = await connection.execute('SELECT id, name FROM colleges');
  const [majors] = await connection.execute('SELECT id, name FROM majors');
  return {
    collegeIdByName: new Map(colleges.map((row) => [row.name, row.id])),
    majorIdByName: new Map(majors.map((row) => [row.name, row.id])),
  };
}

async function backupTargetedTables(connection, provinces) {
  const tag = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const provinceParams = provinces.map(() => '?').join(',');
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS major_admission_scores_bak_2026_plan_${tag}
     AS SELECT * FROM major_admission_scores WHERE year = ? AND province IN (${provinceParams})`,
    [YEAR, ...provinces],
  );
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS major_groups_bak_2026_plan_${tag}
     AS SELECT * FROM major_groups WHERE year = ? AND province IN (${provinceParams})`,
    [YEAR, ...provinces],
  );
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS group_majors_bak_2026_plan_${tag}
     AS SELECT gm.*
     FROM group_majors gm
     INNER JOIN major_groups mg ON mg.id = gm.groupId
     WHERE mg.year = ? AND mg.province IN (${provinceParams})`,
    [YEAR, ...provinces],
  );
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS colleges_bak_2026_plan_${tag} AS SELECT * FROM colleges`,
  );
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS rec_rank_idx_bak_2026_plan_${tag}
     AS SELECT * FROM recommendation_rank_index WHERE province IN (${provinceParams})`,
    provinces,
  );
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS rec_rank_cov_bak_2026_plan_${tag}
     AS SELECT * FROM recommendation_rank_index_coverage WHERE province IN (${provinceParams})`,
    provinces,
  );
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS rec_major_group_idx_bak_2026_plan_${tag}
     AS SELECT * FROM recommendation_major_group_index WHERE province IN (${provinceParams})`,
    provinces,
  );
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS rec_major_group_cov_bak_2026_plan_${tag}
     AS SELECT * FROM recommendation_major_group_index_coverage WHERE province IN (${provinceParams})`,
    provinces,
  );
  return tag;
}

async function deleteProvinceData(connection, province) {
  await connection.execute(
    `DELETE gm FROM group_majors gm
     INNER JOIN major_groups mg ON mg.id = gm.groupId
     WHERE mg.year = ? AND mg.province = ?`,
    [YEAR, province],
  );
  await connection.execute('DELETE FROM major_groups WHERE year = ? AND province = ?', [YEAR, province]);
  await connection.execute('DELETE FROM major_admission_scores WHERE year = ? AND province = ?', [YEAR, province]);
  await connection.execute('DELETE FROM recommendation_rank_index WHERE province = ?', [province]);
  await connection.execute('DELETE FROM recommendation_rank_index_coverage WHERE province = ?', [province]);
  await connection.execute('DELETE FROM recommendation_major_group_index WHERE province = ?', [province]);
  await connection.execute('DELETE FROM recommendation_major_group_index_coverage WHERE province = ?', [province]);
}

function admissionRow(item, idMaps) {
  const collegeId = idMaps.collegeIdByName.get(item.collegeName) || null;
  const majorId = idMaps.majorIdByName.get(item.majorName) || null;
  return [
    collegeId,
    compactText(item.collegeName, 100),
    compactText(item.collegeCode, 20),
    majorId,
    compactText(item.majorName, 100),
    compactText(item.majorCode, 20),
    compactText(item.sourceMajorFullName, 300),
    YEAR,
    item.planYear || YEAR,
    item.referenceYear ?? null,
    item.referenceScore ?? null,
    item.referenceRank ?? null,
    item.referenceAvgScore ?? null,
    item.referenceMaxScore ?? null,
    item.referenceEnrolledCount ?? null,
    item.referenceSourceFields ? JSON.stringify(item.referenceSourceFields) : null,
    JSON.stringify(Array.isArray(item.dataQualityFlags) ? item.dataQualityFlags : []),
    item.province,
    compactText(item.admissionCategory || '普通类', 20),
    compactText(item.batch, 50),
    compactText(item.batch, 100),
    item.batchCategory || 'regular',
    item.genderRequirement || 'unknown',
    compactText(item.subjectType, 20),
    compactText(item.collegeGroupCode, 30),
    compactText(item.majorGroupCode, 30),
    compactText(item.selectionRequirement, 200),
    compactText(item.planCategory, 100),
    compactText(item.majorGroupCode, 50),
    item.minScore ?? null,
    item.minRank ?? null,
    item.avgScore ?? null,
    item.maxScore ?? null,
    item.planCount ?? null,
    compactText(item.duration, 20),
    compactText(item.tuition, 50),
    item.enrolledCount ?? null,
    compactText(item.remark, 500),
    new Date(),
    new Date(),
  ];
}

function mergeGroup(groupMap, groupMajorMap, item) {
  if (!GROUP_PROVINCES.has(item.province) || !item.majorGroupCode) return;
  const groupKey = [
    item.province,
    item.collegeCode || item.collegeName,
    item.collegeName,
    item.majorGroupCode,
    item.subjectType || '',
    item.batchCategory || 'regular',
    item.genderRequirement || 'unknown',
  ].join('|');
  const group = groupMap.get(groupKey) || {
    key: groupKey,
    province: item.province,
    subjectType: item.subjectType || null,
    batch: item.batch || null,
    rawBatchName: item.batch || null,
    batchCategory: item.batchCategory || 'regular',
    genderRequirement: item.genderRequirement || 'unknown',
    collegeCode: item.collegeCode || null,
    collegeName: item.collegeName,
    groupCode: item.majorGroupCode,
    groupName: item.majorGroupName || `第${item.majorGroupCode}组`,
    selectionRequirement: item.selectionRequirement || null,
    planCount: 0,
    minScore: null,
    minRank: null,
    referenceYear: null,
    referenceScore: null,
    referenceRank: null,
    referenceAvgScore: null,
    referenceMaxScore: null,
    referenceEnrolledCount: null,
    qualityFlags: new Set(),
    remark: item.remark || null,
  };
  group.collegeCode = group.collegeCode || item.collegeCode || null;
  group.selectionRequirement = group.selectionRequirement || item.selectionRequirement || null;
  group.subjectType = group.subjectType || item.subjectType || null;
  group.batch = group.batch || item.batch || null;
  group.rawBatchName = group.rawBatchName || item.batch || null;
  group.planCount += item.planCount ?? 0;
  for (const flag of item.dataQualityFlags || []) group.qualityFlags.add(flag);
  if (item.minRank && (!group.minRank || item.minRank < group.minRank)) {
    group.minRank = item.minRank;
    group.minScore = item.minScore ?? null;
    group.referenceYear = item.referenceYear ?? null;
    group.referenceScore = item.referenceScore ?? null;
    group.referenceRank = item.referenceRank ?? null;
    group.referenceAvgScore = item.referenceAvgScore ?? null;
    group.referenceMaxScore = item.referenceMaxScore ?? null;
    group.referenceEnrolledCount = item.referenceEnrolledCount ?? null;
  }
  if (!group.remark && item.remark) group.remark = item.remark;
  groupMap.set(groupKey, group);

  const majorKey = `${groupKey}|${item.majorCode || ''}|${item.majorName}`;
  if (!groupMajorMap.has(majorKey)) {
    groupMajorMap.set(majorKey, {
      groupKey,
      majorCode: item.majorCode || null,
      majorName: item.majorName,
      selectionReq: item.selectionRequirement || null,
      planCount: item.planCount ?? null,
      duration: item.duration || null,
      tuitionFee: item.tuition || null,
    });
  }
}

async function importProvince(connection, dataDir, province, idMaps) {
  const slug = PROVINCE_SLUGS[province] || province;
  const itemPath = path.join(dataDir, `${slug}.items.ndjson`);
  const collegePath = path.join(dataDir, `${slug}.colleges.ndjson`);
  if (!fs.existsSync(itemPath)) throw new Error(`Missing ${itemPath}`);
  if (!fs.existsSync(collegePath)) throw new Error(`Missing ${collegePath}`);

  const groupMap = new Map();
  const groupMajorMap = new Map();
  let rowCount = 0;
  let batch = [];

  await connection.beginTransaction();
  try {
    await deleteProvinceData(connection, province);
    for await (const rawItem of readNdjson(itemPath)) {
      const item = deriveScoreFields(rawItem);
      batch.push(admissionRow(item, idMaps));
      mergeGroup(groupMap, groupMajorMap, item);
      rowCount += 1;
      if (batch.length >= 500) {
        await insertRows(connection, ADMISSION_INSERT_SQL, batch, 500);
        batch = [];
      }
    }
    if (batch.length) await insertRows(connection, ADMISSION_INSERT_SQL, batch, 500);

    const groupRows = Array.from(groupMap.values()).map((group) => [
      YEAR,
      YEAR,
      group.province,
      compactText(group.collegeCode, 20),
      compactText(group.collegeName, 100),
      compactText(group.groupCode, 20),
      compactText(group.groupName, 100),
      compactText(group.selectionRequirement, 200),
      compactText(group.subjectType, 20),
      compactText(group.batch, 50),
      compactText(group.rawBatchName, 100),
      group.batchCategory || 'regular',
      group.genderRequirement || 'unknown',
      group.planCount ?? null,
      group.minScore ?? null,
      group.minRank ?? null,
      group.referenceYear ?? null,
      group.referenceScore ?? null,
      group.referenceRank ?? null,
      group.referenceAvgScore ?? null,
      group.referenceMaxScore ?? null,
      group.referenceEnrolledCount ?? null,
      JSON.stringify(Array.from(group.qualityFlags || [])),
      null,
      null,
      compactText(group.remark, 500),
      new Date(),
      new Date(),
    ]);
    if (groupRows.length) await insertRows(connection, GROUP_INSERT_SQL, groupRows, 500);

    if (groupRows.length) {
      const [groups] = await connection.execute(
        `SELECT id, province, collegeCode, collegeName, groupCode, subjectType, batchCategory, genderRequirement
         FROM major_groups
         WHERE year = ? AND province = ?`,
        [YEAR, province],
      );
      const idByGroupKey = new Map();
      for (const group of groups) {
        idByGroupKey.set([
          group.province,
          group.collegeCode || group.collegeName,
          group.collegeName,
          group.groupCode,
          group.subjectType || '',
          group.batchCategory || 'regular',
          group.genderRequirement || 'unknown',
        ].join('|'), group.id);
      }
      const groupMajorRows = Array.from(groupMajorMap.values())
        .map((row) => [
          idByGroupKey.get(row.groupKey),
          compactText(row.majorCode, 20),
          compactText(row.majorName, 100),
          compactText(row.selectionReq, 200),
          row.planCount ?? null,
          compactText(row.duration, 20),
          compactText(row.tuitionFee, 50),
        ])
        .filter((row) => row[0]);
      if (groupMajorRows.length) await insertRows(connection, GROUP_MAJOR_INSERT_SQL, groupMajorRows, 500);
    }

    let colleges = 0;
    for await (const college of readNdjson(collegePath)) {
      const fields = [];
      const params = [];
      if (college.province) { fields.push('province = ?'); params.push(compactText(college.province, 20)); }
      if (college.city) { fields.push('city = ?'); params.push(compactText(college.city, 50)); }
      if (college.type) { fields.push('type = ?'); params.push(compactText(college.type, 50)); }
      if (college.nature) { fields.push('nature = ?'); params.push(compactText(college.nature, 20)); }
      if (college.level) { fields.push('level = ?'); params.push(compactText(college.level, 50)); }
      if (college.postgradRate !== null && college.postgradRate !== undefined) {
        fields.push('postgradRate = ?');
        params.push(normalizeRate(college.postgradRate));
      }
      if (college.rankScore) { fields.push('rankScore = ?'); params.push(college.rankScore); }
      if (Array.isArray(college.features) && college.features.length) {
        const joined = college.features.join(',');
        fields.push('features = ?'); params.push(jsonFeatures(college.features));
        fields.push('is985 = IF(? LIKE "%985%", 1, is985)'); params.push(joined);
        fields.push('is211 = IF(? LIKE "%211%", 1, is211)'); params.push(joined);
        fields.push('isDoubleFirstClass = IF(? LIKE "%双一流%", 1, isDoubleFirstClass)'); params.push(joined);
      }
      if (!fields.length) continue;
      params.push(college.collegeName);
      const [result] = await connection.execute(
        `UPDATE colleges SET ${fields.join(', ')}, updatedAt = CURRENT_TIMESTAMP(3) WHERE name = ?`,
        params,
      );
      if (result.affectedRows) colleges += 1;
    }

    await connection.commit();
    return { province, rowCount, groups: groupRows.length, colleges };
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

const ADMISSION_INSERT_SQL = `
  INSERT INTO major_admission_scores (
    collegeId, collegeName, sourceCollegeCode, majorId, majorName, sourceMajorCode, sourceMajorFullName,
    year, planYear, referenceYear, referenceScore, referenceRank, referenceAvgScore, referenceMaxScore,
    referenceEnrolledCount, referenceSourceFields, dataQualityFlags,
    province, admissionCategory, batch, rawBatchName, batchCategory, genderRequirement, subjectType,
    sourceCollegeGroupCode, sourceMajorGroupCode, selectionRequirement, planCategory, majorGroup,
    minScore, minRank, avgScore, maxScore, planCount, duration, tuitionFee, enrolledCount, remark, createdAt, updatedAt
  ) VALUES __VALUES__
`;

const GROUP_INSERT_SQL = `
  INSERT INTO major_groups (
    year, planYear, province, collegeCode, collegeName, groupCode, groupName, selectionRequirement, subjectType,
    batch, rawBatchName, batchCategory, genderRequirement, planCount, minScore, minRank,
    referenceYear, referenceScore, referenceRank, referenceAvgScore, referenceMaxScore, referenceEnrolledCount, dataQualityFlags,
    avgScore, maxScore, remark, createdAt, updatedAt
  ) VALUES __VALUES__
  ON DUPLICATE KEY UPDATE
    groupName = COALESCE(VALUES(groupName), groupName),
    selectionRequirement = COALESCE(selectionRequirement, VALUES(selectionRequirement)),
    subjectType = COALESCE(subjectType, VALUES(subjectType)),
    batch = COALESCE(batch, VALUES(batch)),
    rawBatchName = COALESCE(rawBatchName, VALUES(rawBatchName)),
    batchCategory = COALESCE(batchCategory, VALUES(batchCategory)),
    genderRequirement = COALESCE(genderRequirement, VALUES(genderRequirement)),
    planCount = COALESCE(planCount, 0) + COALESCE(VALUES(planCount), 0),
    minScore = IF(minRank IS NULL OR (VALUES(minRank) IS NOT NULL AND VALUES(minRank) < minRank), VALUES(minScore), minScore),
    minRank = IF(minRank IS NULL OR (VALUES(minRank) IS NOT NULL AND VALUES(minRank) < minRank), VALUES(minRank), minRank),
    referenceYear = IF(referenceRank IS NULL OR (VALUES(referenceRank) IS NOT NULL AND VALUES(referenceRank) < referenceRank), VALUES(referenceYear), referenceYear),
    referenceScore = IF(referenceRank IS NULL OR (VALUES(referenceRank) IS NOT NULL AND VALUES(referenceRank) < referenceRank), VALUES(referenceScore), referenceScore),
    referenceRank = IF(referenceRank IS NULL OR (VALUES(referenceRank) IS NOT NULL AND VALUES(referenceRank) < referenceRank), VALUES(referenceRank), referenceRank),
    referenceAvgScore = IF(referenceRank IS NULL OR (VALUES(referenceRank) IS NOT NULL AND VALUES(referenceRank) < referenceRank), VALUES(referenceAvgScore), referenceAvgScore),
    referenceMaxScore = IF(referenceRank IS NULL OR (VALUES(referenceRank) IS NOT NULL AND VALUES(referenceRank) < referenceRank), VALUES(referenceMaxScore), referenceMaxScore),
    referenceEnrolledCount = IF(referenceRank IS NULL OR (VALUES(referenceRank) IS NOT NULL AND VALUES(referenceRank) < referenceRank), VALUES(referenceEnrolledCount), referenceEnrolledCount),
    dataQualityFlags = COALESCE(dataQualityFlags, VALUES(dataQualityFlags)),
    remark = COALESCE(remark, VALUES(remark)),
    updatedAt = CURRENT_TIMESTAMP(3)
`;

const GROUP_MAJOR_INSERT_SQL = `
  INSERT INTO group_majors (groupId, majorCode, majorName, selectionReq, planCount, duration, tuitionFee)
  VALUES __VALUES__
  ON DUPLICATE KEY UPDATE
    majorCode = COALESCE(majorCode, VALUES(majorCode)),
    selectionReq = COALESCE(selectionReq, VALUES(selectionReq)),
    planCount = COALESCE(planCount, 0) + COALESCE(VALUES(planCount), 0),
    duration = COALESCE(duration, VALUES(duration)),
    tuitionFee = COALESCE(tuitionFee, VALUES(tuitionFee))
`;

async function main() {
  const options = parseArgs();
  const selected = options.provinces;
  const missing = selected.filter((province) => !PROVINCES.includes(province));
  if (missing.length) throw new Error(`Unknown provinces: ${missing.join(',')}`);

  const summaryPath = path.join(options.dataDir, 'summary.json');
  if (!fs.existsSync(summaryPath)) throw new Error(`Missing ${summaryPath}`);
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  console.log(`[input] ${options.dataDir}`);
  console.log(`[input] summary provinces=${summary?.totals?.provinces} rows=${summary?.totals?.rows} selected=${selected.length}`);

  if (!options.apply) {
    for (const province of selected) {
      const slug = PROVINCE_SLUGS[province] || province;
      const itemPath = path.join(options.dataDir, `${slug}.items.ndjson`);
      const collegePath = path.join(options.dataDir, `${slug}.colleges.ndjson`);
      console.log(`[dry-run] ${province} items=${fs.existsSync(itemPath)} colleges=${fs.existsSync(collegePath)}`);
    }
    return;
  }

  const connection = await mysql.createConnection(createMysqlConfig());
  try {
    await connection.execute('SET SESSION group_concat_max_len = 65535');
    await ensureImportSchema(connection);
    const backupTag = options.skipBackup ? 'skipped' : await backupTargetedTables(connection, selected);
    console.log(`[backup] ${backupTag}`);
    const idMaps = await loadIdMaps(connection);
    const results = [];
    for (const province of selected) {
      const startedAt = Date.now();
      console.log(`[apply] ${province} start`);
      const result = await importProvince(connection, options.dataDir, province, idMaps);
      results.push(result);
      console.log(`[apply] ${province} rows=${result.rowCount} groups=${result.groups} colleges=${result.colleges} ${Date.now() - startedAt}ms`);
    }
    console.log(JSON.stringify({ backupTag, results }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
