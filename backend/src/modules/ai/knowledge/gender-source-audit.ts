import { normalizeUserGender } from '../../../common/utils/batch-context';
import genderMajorSignalRulesLocal from './gender-major-signal-rules.local.json';
import genderPolicyEvidenceLocal from './gender-policy-evidence.local.json';
import genderSourceAuditReview from './gender-source-audit.review.json';

export type GenderFitLevel = 'preferred' | 'neutral' | 'caution' | 'hard-block';
export type GenderClaimGrade = 'A-硬规则' | 'B-现实趋势' | 'C-经验建议' | 'D-不采用';

export interface GenderFitEvidence {
  level: GenderFitLevel;
  label: string;
  reason: string;
  sources: string[];
  weight: number;
}

export interface GenderSourceClaim {
  id: string;
  source: string;
  sourcePath: string;
  claim: string;
  topics: string[];
  grade: GenderClaimGrade;
  adopted: boolean;
  auditReason: string;
  evidenceLinks: string[];
  localEvidenceFactIds: string[];
  localEvidenceFacts: GenderPolicyEvidenceFact[];
}

export const GENDER_SOURCE_AUDIT_VERSION = 'gender-source-audit-2026-06-14-v1';

export interface GenderPolicyEvidenceFact {
  id: string;
  sourceName: string;
  sourceType: string;
  issuer: string;
  localSummary: string;
  promptUse: string;
  grade: GenderClaimGrade;
  appliesTo: string[];
  auditUrl?: string;
}

export type GenderSignalType = 'special-admission' | 'stem' | 'education' | 'nursing' | 'work-environment';
export type GenderSignalScope = 'male' | 'female' | 'any';

export interface GenderMajorSignalRule {
  id: string;
  signalType: GenderSignalType;
  keywords: string[];
  matchFields: Array<keyof GenderFitEvidenceInput>;
  genderScope: GenderSignalScope;
  level: GenderFitLevel;
  label: string;
  reason: string;
  weight: number;
  allowedUse: string;
  evidenceFactIds: string[];
}

export interface GenderFitEvidenceInput {
  userGender?: string | null;
  genderRequirement?: string | null;
  majorName?: string | null;
  majorGroupMajors?: string[] | null;
  rawBatchName?: string | null;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
}

type GenderAuditReview = {
  claims: Array<{
    id: string;
    sourceFileId?: string;
    claim: string;
    grade: GenderClaimGrade;
    adopted: boolean;
    reason?: string;
    allowedUse?: string;
    evidenceLinks?: string[];
    localEvidenceFactIds?: string[];
  }>;
  sourceFiles?: Array<{
    id: string;
    path: string;
    auditConclusion: string;
  }>;
};

type GenderPolicyEvidence = {
  version: string;
  purpose: string;
  facts: GenderPolicyEvidenceFact[];
};

type GenderMajorSignalRuleSet = {
  version: string;
  purpose: string;
  rules: GenderMajorSignalRule[];
};

const GENDER_SOURCE_REVIEW = genderSourceAuditReview as GenderAuditReview;
const GENDER_POLICY_EVIDENCE = genderPolicyEvidenceLocal as GenderPolicyEvidence;
const GENDER_MAJOR_SIGNAL_RULE_SET = genderMajorSignalRulesLocal as GenderMajorSignalRuleSet;
const SOURCE_FILE_BY_ID = new Map((GENDER_SOURCE_REVIEW.sourceFiles || []).map(source => [source.id, source]));
const GENDER_POLICY_FACT_BY_ID = new Map(GENDER_POLICY_EVIDENCE.facts.map(fact => [fact.id, fact]));

export const GENDER_POLICY_EVIDENCE_VERSION = GENDER_POLICY_EVIDENCE.version;
export const GENDER_POLICY_EVIDENCE_FACTS: GenderPolicyEvidenceFact[] = GENDER_POLICY_EVIDENCE.facts;
export const GENDER_MAJOR_SIGNAL_RULE_VERSION = GENDER_MAJOR_SIGNAL_RULE_SET.version;
export const GENDER_MAJOR_SIGNAL_RULES: GenderMajorSignalRule[] = GENDER_MAJOR_SIGNAL_RULE_SET.rules;

export const GENDER_SOURCE_CLAIMS: GenderSourceClaim[] = GENDER_SOURCE_REVIEW.claims.map(claim => {
  const sourceFile = claim.sourceFileId ? SOURCE_FILE_BY_ID.get(claim.sourceFileId) : undefined;
  const localEvidenceFactIds = claim.localEvidenceFactIds || [];
  return {
    id: claim.id,
    source: sourceFile?.id || claim.id,
    sourcePath: sourceFile?.path || '',
    claim: claim.claim,
    topics: [],
    grade: claim.grade,
    adopted: claim.adopted,
    auditReason: claim.reason || claim.allowedUse || '',
    evidenceLinks: claim.evidenceLinks || [],
    localEvidenceFactIds,
    localEvidenceFacts: localEvidenceFactIds
      .map(id => GENDER_POLICY_FACT_BY_ID.get(id))
      .filter((fact): fact is GenderPolicyEvidenceFact => Boolean(fact)),
  };
});

function normalizeGenderRequirement(value?: string | null): 'male' | 'female' | 'both' | 'unknown' {
  const normalized = String(value || '').trim().toLowerCase();
  if (normalized === 'male' || normalized === '男') return 'male';
  if (normalized === 'female' || normalized === '女') return 'female';
  if (normalized === 'both') return 'both';
  return 'unknown';
}

function formatOfficialGenderRequirement(value: 'male' | 'female' | 'both' | 'unknown'): string {
  if (value === 'male') return '只招男生或男性名额';
  if (value === 'female') return '只招女生或女性名额';
  if (value === 'both') return '男女均有要求或需按章程核验';
  return '未发现官方性别限制';
}

const GENDER_FIT_LEVEL_PRIORITY: Record<GenderFitLevel, number> = {
  'hard-block': 4,
  caution: 3,
  preferred: 2,
  neutral: 1,
};

function getRuleText(input: GenderFitEvidenceInput, rule: GenderMajorSignalRule): string {
  const values = rule.matchFields.flatMap(field => {
    const value = input[field];
    if (Array.isArray(value)) return value;
    return [value];
  });
  return values.map(value => String(value || '')).join(' ');
}

function matchesRuleGender(rule: GenderMajorSignalRule, userGender: string): boolean {
  return rule.genderScope === 'any' ||
    (rule.genderScope === 'male' && userGender === '男') ||
    (rule.genderScope === 'female' && userGender === '女');
}

function ruleMatches(input: GenderFitEvidenceInput, rule: GenderMajorSignalRule, userGender: string): boolean {
  if (!matchesRuleGender(rule, userGender)) return false;
  const text = getRuleText(input, rule);
  return rule.keywords.some(keyword => text.includes(keyword));
}

function findBestGenderSignalRule(input: GenderFitEvidenceInput, userGender: string): GenderMajorSignalRule | undefined {
  const matched = GENDER_MAJOR_SIGNAL_RULES.filter(rule => ruleMatches(input, rule, userGender));
  return matched.sort((a, b) => {
    const priorityDiff = GENDER_FIT_LEVEL_PRIORITY[b.level] - GENDER_FIT_LEVEL_PRIORITY[a.level];
    if (priorityDiff !== 0) return priorityDiff;
    return Math.abs(b.weight) - Math.abs(a.weight);
  })[0];
}

export function buildGenderFitEvidence(input: GenderFitEvidenceInput): GenderFitEvidence | undefined {
  const userGender = normalizeUserGender(input.userGender);
  if (!userGender) return undefined;

  const requirement = normalizeGenderRequirement(input.genderRequirement);
  const incompatible =
    (userGender === '男' && requirement === 'female') ||
    (userGender === '女' && requirement === 'male');

  if (incompatible) {
    return {
      level: 'hard-block',
      label: '官方性别限制冲突',
      reason: `该候选记录标注${formatOfficialGenderRequirement(requirement)}，与考生性别不匹配。必须以招生计划和高校招生章程复核，不能作为可填志愿。`,
      sources: ['招生计划/高校招生章程中的 genderRequirement 字段'],
      weight: -100,
    };
  }

  if (requirement === 'male' || requirement === 'female') {
    return {
      level: 'preferred',
      label: '匹配官方性别名额',
      reason: `该候选记录标注${formatOfficialGenderRequirement(requirement)}，与考生性别匹配。仍需最终核验当年招生章程、体检和政审要求。`,
      sources: ['招生计划/高校招生章程中的 genderRequirement 字段'],
      weight: 5,
    };
  }

  const matchedRule = findBestGenderSignalRule(input, userGender);
  if (matchedRule) {
    return {
      level: matchedRule.level,
      label: matchedRule.label,
      reason: matchedRule.reason,
      sources: [...matchedRule.evidenceFactIds, GENDER_MAJOR_SIGNAL_RULE_VERSION, GENDER_SOURCE_AUDIT_VERSION],
      weight: matchedRule.weight,
    };
  }

  return undefined;
}

export function buildGenderSourceAuditPrompt(): string {
  const adopted = GENDER_SOURCE_CLAIMS.filter(item => item.adopted);
  const rejected = GENDER_SOURCE_CLAIMS.filter(item => !item.adopted);
  const adoptedLines = adopted.map(item => {
    const factLines = item.localEvidenceFacts.length
      ? item.localEvidenceFacts.map(fact => [
        `  - 本地证据 ${fact.id}（${fact.grade}，${fact.sourceName}）：${fact.localSummary}`,
        `    运行时用法：${fact.promptUse}`,
      ].join('\n')).join('\n')
      : '  - 本地证据：暂无结构化证据；不得升级为硬规则。';

    return [
      `- ${item.id}（${item.grade}）：${item.claim}`,
      `  允许用法：${item.auditReason || '只按审查等级谨慎使用。'}`,
      factLines,
    ].join('\n');
  }).join('\n');
  const rejectedLines = rejected.map(item =>
    `- ${item.id}（${item.grade}）：不进入模型推荐链路；处理要求：${item.auditReason || '不得采用。'}`,
  ).join('\n');

  return [
    `## 性别资料审查门禁（${GENDER_SOURCE_AUDIT_VERSION}）`,
    `- 本地证据版本：${GENDER_POLICY_EVIDENCE_VERSION}。专家系统运行时不联网，必须只使用本提示词展开的 localSummary 和 promptUse。`,
    '- auditUrl/evidenceLinks 只供人工审计、复核和后续更新；不得把 URL 当作模型运行时证据，也不得要求专家自行打开网页。',
    '- 两份新增资料仅作为待审素材，不得直接转化为推荐规则、排序规则或硬性过滤。',
    '- 只有招生计划、高校招生章程、体检要求和国家规定特殊院校专业限制可作为 A-硬规则。',
    '- 基于性别直接给出专业优先级、用性别特质解释专业适配等材料不得作为录取或推荐硬依据；如需解释，必须改写为能力、兴趣、课程基础、工作环境和职业路径。',
    '- 未经权威就业数据核验的薪资区间不得在报告中引用。',
    '',
    '### 已采用的结构化依据',
    adoptedLines || '- 无',
    '',
    '### 未采用素材',
    rejectedLines || '- 无',
  ].join('\n');
}
