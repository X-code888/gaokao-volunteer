#!/usr/bin/env node

const { RecommendService } = require('../dist/modules/recommend/recommend.service');

const service = Object.create(RecommendService.prototype);

const cases = [
  { subjects: ['物理', '化学', '生物'], requirement: '不限', expected: true },
  { subjects: ['物理', '生物'], requirement: '物理,化学', expected: false },
  { subjects: ['物理', '化学'], requirement: '物理+化学', expected: true },
  { subjects: ['物理', '生物'], requirement: '物理或化学', expected: true },
  { subjects: ['物理', '地理'], requirement: '化学、生物（2门科目考生选考其中一门即可报考）', expected: false },
  { subjects: ['物理', '生物'], requirement: '化学、生物（2门科目考生选考其中一门即可报考）', expected: true },
  { subjects: ['历史', '政治', '地理'], requirement: '首选科目要求：历史 再选科目要求：思想政治', expected: true },
  { subjects: ['历史', '地理'], requirement: '首选科目要求：历史 再选科目要求：思想政治', expected: false },
  { subjects: ['化学', '生物'], requirement: '物理+化学', subjectType: '物理类', expected: true },
];

let failures = 0;
for (const item of cases) {
  const subjects = item.subjectType
    ? service.normalizeUserSubjects(item.subjects, item.subjectType)
    : item.subjects;
  const actual = service.checkSelectionMatch(subjects, item.requirement);
  const ok = actual === item.expected;
  console.log(`${ok ? 'OK' : 'FAIL'} subjects=${subjects.join(',')} requirement=${item.requirement} actual=${actual} expected=${item.expected}`);
  if (!ok) failures += 1;
}

if (failures > 0) process.exit(1);
