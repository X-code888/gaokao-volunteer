// Builds a fresh local demo from the Jiangsu sample or a verified public archive.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const dotenv = require('dotenv');
const here = path.join(__dirname, '..', '.env');
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const random = () => crypto.randomBytes(32).toString('hex');

async function main() {
  if (process.env.NODE_ENV === 'production') throw Error('禁止在生产环境运行');
  const nationalFile = process.env.DEMO_NATIONAL_FILE;
  if (nationalFile) await require('./national.cjs').verify(nationalFile);
  if (!fs.existsSync(here)) {
    const names = ['JWT_SECRET','SCORE_PROFILE_HMAC_SECRET','ADMIN_OPERATION_SECRET','DEMO_PASSWORD'];
    const config = ['DATABASE_URL=' + (process.env.DEMO_DATABASE_URL || ''), 'AI_PROVIDER=mock',
      'HOST=127.0.0.1','PORT=3000','PUBLIC_ORIGIN=http://localhost:5173',
      ...names.map(k => k+'='+random().slice(0,k==='DEMO_PASSWORD'?16:64))];
    if (!process.env.DEMO_DATABASE_URL) throw Error('请先设置 DEMO_DATABASE_URL 或填写 backend/.env');
    fs.writeFileSync(here, config.join('\n')+'\n', {flag:'wx',mode:0o600});
  }
  const config = dotenv.parse(fs.readFileSync(here));
  const url = new URL(config.DATABASE_URL);
  if (url.protocol !== 'mysql:' || !['127.0.0.1','localhost'].includes(url.hostname)
      || url.pathname !== '/gaokao_demo_js' || url.search || url.hash || !config.DEMO_PASSWORD
      || config.DEMO_PASSWORD.length < 10 || config.DEMO_PASSWORD.length > 20) {
    throw Error('需要本机专用 gaokao_demo_js 空库、无查询参数的连接串和 10–20 位测试密码');
  }
  const db = await mysql.createConnection({host:url.hostname,port:Number(url.port)||3306,
    user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),
    database:'gaokao_demo_js',charset:'utf8mb4'});
  try {
    if ((await db.query('SHOW TABLES'))[0].length) throw Error('数据库非空，拒绝覆盖');
    for (const sql of fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8').split(/;\s*(?:\n|$)/)) {
      if(sql.trim()) await db.query(sql);
    }
    const add = async (table, row) => (await db.query('INSERT INTO ?? SET ?', [table,row]))[0].insertId;
    await db.beginTransaction();
    const now = new Date();
    const province = '江苏', subjectType='物理类', applicationLevel='本科';
    const userId = await add('users',{phone:'19900000000',nickname:'演示考生',role:'user',
      password:await bcrypt.hash(config.DEMO_PASSWORD,10),updatedAt:now,termsAcceptedAt:now});
    await add('score_access_passes',{publicId:'demo-only',userId,source:'admin_free',status:'active',reason:'本地演示权益'});
    for (const item of require('../../data/holland_questions.json').questions)
      await add('holland_questions',{text:item.text,type:item.type,order:item.id,reverse:!!item.reverse});
    if (nationalFile) {
      await require('./national.cjs').load(db, nationalFile);
      await db.commit();
      console.log('全国公开数据导入完成。测试账号 19900000000，密码见本机 backend/.env 的 DEMO_PASSWORD。');
      return;
    }
    const provinceId=await add('provinces',{code:'32',name:province,examMode:'3+1+2'});
    const {groups, plans, colleges, majors, scores} = require('./jiangsu.json');
    const track = {province, subjectType, applicationLevel, admissionCategory:'普通类', batchCategory:'regular', genderRequirement:'unknown'};
    for (const row of scores) await add('score_rank',{provinceId, province, subjectType, year:2025, ...row});
    for (const row of colleges) await add('colleges',{...row, updatedAt:now});
    for (const row of majors) await add('majors',row);
    const links = new Set();
    let ranked = 0;
    for (const g of groups) {
      const {collegeName, majorGroup, sourceCollegeCode, rawBatchName, selectionRequirement} = g;
      const base = {province,subjectType,collegeName,batch:rawBatchName,rawBatchName,batchCategory:'regular',genderRequirement:'unknown',updatedAt:now};
      const groupId = await add('major_groups',{...base, year:2026, planYear:2026, collegeCode:sourceCollegeCode,
        groupCode:majorGroup, groupName:g.groupDisplayName, selectionRequirement, planCount:g.planCount,
        minRank:g.avgRank, minScore:g.avgScore, referenceYear:g.latestYear, referenceRank:g.avgRank, referenceScore:g.avgScore});
      const members = plans.filter(p=>p.collegeName===collegeName && p.majorGroup===majorGroup);
      const detail = [], names = new Set();
      for (const p of members) {
        const {collegeId,majorId,majorName,sourceMajorCode,planCount,tuitionFee,duration,referenceRank,referenceYear,referenceScore} = p;
        const link = collegeId+'-'+majorId;
        if (!links.has(link)) {
          await add('college_majors',{collegeId, majorId});
          links.add(link);
        }
        if (!names.has(majorName)) {
          await add('group_majors',{groupId,majorName,majorCode:sourceMajorCode,selectionReq:p.selectionRequirement,planCount,tuitionFee,duration});
          names.add(majorName);
        }
        await add('major_admission_scores',{...base,...p,year:2026,planYear:2026,provinceId,admissionCategory:'普通类',
          minRank:referenceRank,minScore:referenceScore});
        if (!referenceRank || !referenceYear) continue;
        const ref = {avgRank:referenceRank,strictestRank:referenceRank,avgScore:referenceScore,yearCount:1,latestYear:referenceYear};
        detail.push({...ref,majorName,referenceBasis:'major',selectionRequirement:p.selectionRequirement});
        await add('recommendation_rank_index',{...track,...ref,rawBatchName,collegeId,majorId,majorName,collegeName,
          sourceMajorCode,sourceCollegeCode,sourceMajorGroupCode:majorGroup,selectionRequirement:p.selectionRequirement,planCount,
          optionHash:hash([collegeName,majorGroup,majorName,sourceMajorCode,ranked].join('|')),
          yearData:JSON.stringify([{year:referenceYear,minRank:referenceRank}]), updatedAt:now});
        ranked++;
      }
      await add('recommendation_major_group_index',{...track,...g,optionHash:hash(collegeName+'|'+majorGroup),
        majorRemarkData:JSON.stringify(detail),updatedAt:now});
    }
    for (const [table,indexedRows] of [['recommendation_rank_index_coverage',ranked],['recommendation_major_group_index_coverage',groups.length]])
      await add(table,{...track,indexedRows,sourceRows:plans.length,updatedAt:now});
    await db.commit();
    console.log('示例库就绪。测试账号 19900000000，密码见本机 backend/.env 的 DEMO_PASSWORD，请勿公开。');
  } finally { await db.end(); }
}
main().catch(e=>{console.error(e.code || (e.constructor===Error && !e.sql ? e.message : '检查本地配置和数据库'));process.exitCode=1;});

