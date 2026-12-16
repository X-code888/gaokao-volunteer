#!/usr/bin/env node

const path = require('path');
const mysql = require('mysql2/promise');

const backendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(backendRoot, '..');

require('dotenv').config({ path: path.join(repoRoot, '.env') });
require('dotenv').config({ path: path.join(backendRoot, '.env'), override: true });

const YEAR = 2026;
const GROUP_PROVINCES = [
  '上海', '内蒙古', '吉林', '四川', '天津', '宁夏', '山西', '广东', '江苏', '江西',
  '河南', '湖北', '湖南', '甘肃', '福建', '陕西', '黑龙江',
];

function parseArgs() {
  const args = process.argv.slice(2);
  const provinceArg = args.find((arg) => arg.startsWith('--provinces='));
  return {
    apply: args.includes('--apply'),
    skipBackup: args.includes('--skip-backup'),
    provinces: provinceArg
      ? provinceArg.split('=').slice(1).join('=').split(',').map((item) => item.trim()).filter(Boolean)
      : GROUP_PROVINCES,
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

function placeholders(values) {
  return values.map(() => '?').join(',');
}

async function indexExists(connection, table, indexName) {
  const [rows] = await connection.execute(`SHOW INDEX FROM ${table} WHERE Key_name = ?`, [indexName]);
  return rows.length > 0;
}

async function dropIndexIfExists(connection, table, indexName) {
  if (!(await indexExists(connection, table, indexName))) return false;
  await connection.execute(`ALTER TABLE ${table} DROP INDEX ${indexName}`);
  return true;
}

async function ensureUniqueIndex(connection, table, indexName, ddl) {
  if (await indexExists(connection, table, indexName)) return false;
  await connection.execute(ddl);
  return true;
}

async function ensureMajorGroupContextKeys(connection) {
  await dropIndexIfExists(connection, 'major_groups', 'major_groups_year_province_collegeName_groupCode_key');
  await dropIndexIfExists(connection, 'major_groups', 'major_groups_year_province_collegeCode_groupCode_key');
  await dropIndexIfExists(connection, 'major_groups', 'major_groups_context_collegeCode_key');
  await dropIndexIfExists(connection, 'major_groups', 'major_groups_context_collegeName_key');
  const byCode = await ensureUniqueIndex(
    connection,
    'major_groups',
    'major_groups_context_collegeCode_key',
    `CREATE UNIQUE INDEX major_groups_context_collegeCode_key
     ON major_groups (year, province, collegeCode, collegeName, groupCode, subjectType, batchCategory, genderRequirement)`,
  );
  if (byCode) {
    console.log(`[schema] context unique key ensured byCode=${byCode}`);
  }
}

async function backupTables(connection, provinces) {
  const tag = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const provinceSql = placeholders(provinces);
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS major_groups_bak_2026_context_${tag}
     AS SELECT * FROM major_groups WHERE year = ? AND province IN (${provinceSql})`,
    [YEAR, ...provinces],
  );
  await connection.execute(
    `CREATE TABLE IF NOT EXISTS group_majors_bak_2026_context_${tag}
     AS SELECT gm.*
     FROM group_majors gm
     INNER JOIN major_groups mg ON mg.id = gm.groupId
     WHERE mg.year = ? AND mg.province IN (${provinceSql})`,
    [YEAR, ...provinces],
  );
  return tag;
}

async function summarizeSource(connection, provinces) {
  const provinceSql = placeholders(provinces);
  const [rows] = await connection.execute(
    `
      SELECT province,
             COUNT(*) AS sourceRows,
             COUNT(DISTINCT CONCAT_WS('|',
               COALESCE(sourceCollegeCode, ''),
               collegeName,
               majorGroup,
               COALESCE(subjectType, ''),
               COALESCE(batchCategory, 'regular'),
               COALESCE(genderRequirement, 'unknown')
             )) AS groups
      FROM major_admission_scores
      WHERE year = ?
        AND province IN (${provinceSql})
        AND majorGroup IS NOT NULL
        AND majorGroup <> ''
      GROUP BY province
      ORDER BY FIELD(province, ${provinceSql})
    `,
    [YEAR, ...provinces, ...provinces],
  );
  return rows;
}

async function rebuild(connection, provinces) {
  const provinceSql = placeholders(provinces);

  await connection.beginTransaction();
  try {
    await connection.execute(
      `
        DELETE gm FROM group_majors gm
        INNER JOIN major_groups mg ON mg.id = gm.groupId
        WHERE mg.year = ? AND mg.province IN (${provinceSql})
      `,
      [YEAR, ...provinces],
    );
    await connection.execute(
      `DELETE FROM major_groups WHERE year = ? AND province IN (${provinceSql})`,
      [YEAR, ...provinces],
    );

    const [groupResult] = await connection.execute(
      `
        INSERT INTO major_groups (
          year, province, collegeCode, collegeName, groupCode, groupName, selectionRequirement,
          subjectType, batch, rawBatchName, batchCategory, genderRequirement,
          planCount, minScore, minRank, avgScore, maxScore, remark, createdAt, updatedAt
        )
        SELECT
          mas.year,
          mas.province,
          NULLIF(mas.sourceCollegeCode, '') AS collegeCode,
          mas.collegeName,
          mas.majorGroup AS groupCode,
          CONCAT('专业组:', mas.majorGroup,
            CASE
              WHEN MIN(NULLIF(mas.selectionRequirement, '')) IS NULL THEN ''
              ELSE CONCAT('(', MIN(NULLIF(mas.selectionRequirement, '')), ')')
            END
          ) AS groupName,
          MIN(NULLIF(mas.selectionRequirement, '')) AS selectionRequirement,
          mas.subjectType,
          MIN(mas.batch) AS batch,
          MIN(COALESCE(mas.rawBatchName, mas.batch)) AS rawBatchName,
          COALESCE(mas.batchCategory, 'regular') AS batchCategory,
          COALESCE(mas.genderRequirement, 'unknown') AS genderRequirement,
          SUM(COALESCE(mas.planCount, 0)) AS planCount,
          MIN(mas.minScore) AS minScore,
          MIN(mas.minRank) AS minRank,
          ROUND(COALESCE(AVG(mas.avgScore), AVG(mas.minScore)), 1) AS avgScore,
          MAX(mas.maxScore) AS maxScore,
          SUBSTRING(MIN(NULLIF(mas.remark, '')), 1, 500) AS remark,
          CURRENT_TIMESTAMP(3),
          CURRENT_TIMESTAMP(3)
        FROM major_admission_scores mas
        WHERE mas.year = ?
          AND mas.province IN (${provinceSql})
          AND mas.majorGroup IS NOT NULL
          AND mas.majorGroup <> ''
        GROUP BY
          mas.year,
          mas.province,
          NULLIF(mas.sourceCollegeCode, ''),
          mas.collegeName,
          mas.majorGroup,
          mas.subjectType,
          COALESCE(mas.batchCategory, 'regular'),
          COALESCE(mas.genderRequirement, 'unknown')
      `,
      [YEAR, ...provinces],
    );

    const [majorResult] = await connection.execute(
      `
        INSERT INTO group_majors (groupId, majorCode, majorName, selectionReq, planCount, duration, tuitionFee)
        SELECT
          mg.id,
          MIN(NULLIF(mas.sourceMajorCode, '')) AS majorCode,
          mas.majorName,
          MIN(NULLIF(mas.selectionRequirement, '')) AS selectionReq,
          SUM(COALESCE(mas.planCount, 0)) AS planCount,
          MIN(NULLIF(mas.duration, '')) AS duration,
          MIN(NULLIF(mas.tuitionFee, '')) AS tuitionFee
        FROM major_admission_scores mas
        INNER JOIN major_groups mg
          ON mg.year = mas.year
         AND mg.province = mas.province
         AND mg.collegeName = mas.collegeName
         AND (mg.collegeCode <=> mas.sourceCollegeCode)
         AND mg.groupCode = mas.majorGroup
         AND (mg.subjectType <=> mas.subjectType)
         AND COALESCE(mg.batchCategory, 'regular') = COALESCE(mas.batchCategory, 'regular')
         AND COALESCE(mg.genderRequirement, 'unknown') = COALESCE(mas.genderRequirement, 'unknown')
        WHERE mas.year = ?
          AND mas.province IN (${provinceSql})
          AND mas.majorGroup IS NOT NULL
          AND mas.majorGroup <> ''
          AND mas.majorName IS NOT NULL
          AND mas.majorName <> ''
        GROUP BY mg.id, mas.majorName
      `,
      [YEAR, ...provinces],
    );

    await connection.commit();
    return { groups: groupResult.affectedRows, groupMajors: majorResult.affectedRows };
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

async function main() {
  const options = parseArgs();
  const unknown = options.provinces.filter((province) => !GROUP_PROVINCES.includes(province));
  if (unknown.length) throw new Error(`Unknown/non-group provinces: ${unknown.join(',')}`);

  const connection = await mysql.createConnection(createMysqlConfig());
  try {
    await connection.execute('SET SESSION group_concat_max_len = 65535');
    const source = await summarizeSource(connection, options.provinces);
    console.table(source);
    if (!options.apply) {
      console.log('[dry-run] pass --apply to rebuild major_groups/group_majors');
      return;
    }
    await ensureMajorGroupContextKeys(connection);
    const backupTag = options.skipBackup ? 'skipped' : await backupTables(connection, options.provinces);
    const results = [];
    for (const province of options.provinces) {
      const startedAt = Date.now();
      console.log(`[apply] ${province} start`);
      const result = await rebuild(connection, [province]);
      results.push({ province, ...result, ms: Date.now() - startedAt });
      console.log(`[apply] ${province} groups=${result.groups} groupMajors=${result.groupMajors} ${Date.now() - startedAt}ms`);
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
