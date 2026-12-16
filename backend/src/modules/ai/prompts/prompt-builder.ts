/**
 * 提示词工厂 — 根据场景构建系统提示词
 */
import { IDENTITY_SYSTEM } from '../knowledge/identity';
import { getZhangxuefengKnowledge, getHighRiskWarnings, ZHANGXUEFENG_CORE_PRINCIPLES } from '../knowledge/zhangxuefeng-knowledge';
import { buildVolunteerAuditRiskKnowledge } from '../knowledge/major-risk-knowledge';
import { getPolicySummaryForPrompt, getAdjustmentWarningForPrompt, getProvincePolicy } from '../knowledge/province-policy';
import { buildStrictExpertStandardPrompt } from '../knowledge/strict-expert-standard';
import type { GenderFitEvidence } from '../knowledge/gender-source-audit';
import { Logger } from '@nestjs/common';

const logger = new Logger('PromptBuilder');

/** 报告模式 */
export type ReportMode = 'selection-analysis' | 'volunteer-table';

/** 用户完整上下文 */
export interface UserContext {
  province: string;
  admissionCategory?: string;
  subjectType?: string;
  rank: number;
  score?: number;
  subjectScores?: Record<string, number>;
  hollandCode?: string;
  hollandScores?: Record<string, number>;
  regionPreference?: string[];
  collegePreference?: string[];
  tuitionPreference?: string;
  targetMajors?: string[];
  priorityStrategy?: string;
  graduationPlan?: string[];
  familyCondition?: string; // 普通/中等/较好
  applicationLevel?: string;
  batchCategory?: string;
  gender?: string;
  heightCm?: number | null;
  hasColorBlindness?: boolean | null;
  hasColorWeakness?: boolean | null;
  medicalRestrictionNotes?: string | null;
  additionalRequirements?: string;
  reportMode?: string;
  volunteerTableSummary?: string;
}

const SUBJECT_SCORE_ORDER = ['语文', '数学', '外语', '英语', '物理', '历史', '化学', '生物', '地理', '政治', '技术', '综合'];

export function normalizeSubjectScores(value: unknown): Record<string, number> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const result: Record<string, number> = {};
  for (const [rawKey, rawValue] of Object.entries(value as Record<string, unknown>)) {
    const key = String(rawKey || '').trim().slice(0, 20);
    const score = Number(rawValue);
    if (!key || !Number.isFinite(score) || score < 0 || score > 300) continue;
    result[key] = Math.round(score);
  }
  return Object.keys(result).length ? result : undefined;
}

export function sumSubjectScores(subjectScores?: Record<string, number>): number | undefined {
  const normalized = normalizeSubjectScores(subjectScores);
  if (!normalized) return undefined;
  const total = Object.values(normalized).reduce((sum, score) => sum + score, 0);
  return Number.isFinite(total) && total > 0 ? total : undefined;
}

export function formatSubjectScores(subjectScores?: Record<string, number>): string {
  const normalized = normalizeSubjectScores(subjectScores);
  if (!normalized) return '';
  const orderedKeys = [
    ...SUBJECT_SCORE_ORDER.filter(key => normalized[key] !== undefined),
    ...Object.keys(normalized).filter(key => !SUBJECT_SCORE_ORDER.includes(key)).sort((a, b) => a.localeCompare(b, 'zh-CN')),
  ];
  const total = sumSubjectScores(normalized);
  const details = orderedKeys.map(key => `${key}${normalized[key]}分`).join('、');
  return total ? `${details}；各科合计${total}分` : details;
}

export function displayUnknown(value: unknown): string {
  if (value === undefined || value === null) return '未提供/未知';
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? String(value) : '未提供/未知';
  const text = String(value).trim();
  return text ? text : '未提供/未知';
}

function displayList(values?: unknown[]): string {
  const cleaned = (values || []).map(value => String(value || '').trim()).filter(Boolean);
  return cleaned.length ? cleaned.join('、') : '未提供/未知';
}

export function buildExamScoreLines(context: { score?: number; subjectScores?: Record<string, number> }): string {
  const lines: string[] = [`- 总分：${displayUnknown(context.score)}`];
  const subjectScoreText = formatSubjectScores(context.subjectScores);
  if (subjectScoreText) {
    lines.push(`- 各科成绩：${subjectScoreText}`);
    const total = sumSubjectScores(context.subjectScores);
    if (context.score && total && total !== context.score) {
      lines.push(`- 分数校验：各科合计${total}分，与总分${context.score}分不一致；分析时必须主动提醒用户核对，不能把矛盾数据当成确定事实。`);
    }
    lines.push('- 个性化分析要求：必须结合各科强弱判断学科基础适配风险，例如数学、物理、化学、生物、语文表达、外语能力对学习难度的影响；学科基础适配风险排在就业确定性和职业路径之后。');
  } else {
    lines.push('- 各科成绩：未提供/未知；不得臆造单科优势或短板。');
  }
  return lines.join('\n');
}

/** 院校专业详情（充实后的数据） */
export interface EnrichedRecommendation {
  collegeName: string;
  majorName: string;
  majorGroup?: string;
  majorGroupName?: string;
  majorGroupMajors?: string[];
  majorDetails?: Array<{ majorName: string; majorDesc?: string; majorCategory?: string; majorDegree?: string; averageSalary?: number; employmentRate?: number }>;
  riskLevel: string;
  avgRank: number;
  avgScore: number;
  latestYear?: number;
  // 充实数据
  collegeDesc?: string;
  collegeProvince?: string;
  collegeCity?: string;
  collegeLevel?: string;
  collegeNature?: string;
  is985?: boolean;
  is211?: boolean;
  isDoubleFirstClass?: boolean;
  majorDesc?: string;
  majorCategory?: string;
  majorDegree?: string;
  averageSalary?: number;
  employmentRate?: number;
  postgradRate?: number;  // 保研率
  // 多年录取数据
  yearData?: { year: number; minRank: number; minScore: number }[];
  // 上岸概率
  admissionProbability?: number; // 综合上岸率 0-100
  strictestAdmissionProbability?: number; // 最严年概率 0-100
  rawBatchName?: string | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  genderFitEvidence?: GenderFitEvidence;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  selectionBasis?: any;
  decision?: string;
  riskWarnings?: string[];
  source?: string;
  refillSource?: string;
  refillReason?: string;
  relaxationUsed?: string;
  refillWarning?: string;
  selectedByUser?: boolean;
}

/** 对话中引用的院校专业精简信息 */
export interface ChatRecommendation {
  collegeName: string;
  majorName: string;
  riskLevel?: string;
  avgRank?: number;
  avgScore?: number;
  latestYear?: number;
  minRank?: number;
  minScore?: number;
  admissionProbability?: number;
  strictestAdmissionProbability?: number;
  majorGroup?: string;
  majorGroupName?: string;
  majorGroupMajors?: string[];
  majorDetails?: Array<{ majorName: string; majorDesc?: string; majorCategory?: string; majorDegree?: string; averageSalary?: number; employmentRate?: number }>;
  rawBatchName?: string;
  batchCategory?: string;
  genderRequirement?: string;
  genderFitEvidence?: GenderFitEvidence;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  selectionBasis?: any;
  decision?: string;
  riskWarnings?: string[];
  source?: string;
  refillSource?: string;
  refillReason?: string;
  relaxationUsed?: string;
  refillWarning?: string;
  selectedByUser?: boolean;
}

function buildPhysicalProfileLines(context: {
  heightCm?: number | null;
  hasColorBlindness?: boolean | null;
  hasColorWeakness?: boolean | null;
  medicalRestrictionNotes?: string | null;
}): string {
  const colorVision = context.hasColorBlindness === true
    ? '色盲'
    : context.hasColorWeakness === true
      ? '色弱'
      : (context.hasColorBlindness === false || context.hasColorWeakness === false)
        ? '未标记色盲/色弱'
        : '未填写，默认满足色觉要求';
  return [
    `- 身高：${context.heightCm ? `${context.heightCm}cm` : '未填写，默认满足身高要求'}`,
    `- 色觉：${colorVision}`,
    `- 其他体检备注：${context.medicalRestrictionNotes || '未填写，默认满足常规体检要求'}`,
    '- 体检、身高、色觉字段未填写时，所有专家必须完整表述为：考生未填写体检、身高或色觉异常信息，系统默认考生满足体检、身高和色觉要求；只有考生已填写的体检、身高或色觉信息与官方要求明确冲突，才允许判为 hard-block。所有专家说明体检要求时必须写完整院校名称、专业名称和具体体检要求名称。',
    '- “建议男生报考、女生慎报、不建议女生报考”等建议性文字不得当作硬性性别过滤。',
  ].join('\n');
}

function buildAdmissionTipText(item: {
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
}): string {
  return [
    item.advisoryNote ? `建议提示：${item.advisoryNote}` : '',
    item.heightRequirement ? `身高/体格：${item.heightRequirement}` : '',
    item.colorVisionRequirement ? `色觉：${item.colorVisionRequirement}` : '',
    item.physicalExamTip ? `体检/政审/面试：${item.physicalExamTip}` : '',
    item.admissionRemark ? `原始备注：${item.admissionRemark}` : '',
  ].filter(Boolean).join('；');
}

/**
 * 构建报告系统提示词
 */
export function buildReportSystemPrompt(mode: ReportMode, context: UserContext): string {
  let prompt = IDENTITY_SYSTEM + '\n\n';

  // 添加核心原则
  prompt += `## 你的核心分析原则
${ZHANGXUEFENG_CORE_PRINCIPLES}

`;

  // 添加张雪峰知识体系
  prompt += `## 你的知识体系
${getZhangxuefengKnowledge(context.familyCondition || '未提供')}

`;

  // 添加高风险预警
  prompt += `## 必须主动提示的高风险情形
${getHighRiskWarnings()}

`;

  prompt += `${buildStrictExpertStandardPrompt()}

`;

  // 根据模式添加特定指令
  if (mode === 'selection-analysis') {
    prompt += buildSelectionAnalysisInstructions(context);
  } else if (mode === 'volunteer-table') {
    prompt += `## 志愿表专用风控口径
${buildVolunteerAuditRiskKnowledge()}

`;
    prompt += buildVolunteerTableInstructions(context);
  }

  // 添加性格信息
  if (context.hollandCode && context.hollandScores) {
    prompt += buildHollandSection(context.hollandCode, context.hollandScores);
  }

  // 添加用户偏好
  prompt += buildPreferenceSection(context);

  return prompt;
}

/**
 * 构建对话系统提示词
 */
export function buildChatSystemPrompt(
  context: UserContext,
  reportContent?: string,
  recommendations: ChatRecommendation[] = [],
): string {
  let prompt = IDENTITY_SYSTEM + '\n\n';
  const maxContextLength = 1000000;
  const maxRecommendations = 5;
  const hasAdjustment = Boolean(getProvincePolicy(context.province)?.adjustment);

  prompt += `## 你的角色
你是一个高考志愿规划专家，正在和考生/家长进行一对一咨询。
- 用清楚、直接、尊重的口语回答
- 给出明确判断，同时说明判断边界和需要复核的事项
- 用数据支撑观点
- 如果不确定，明确说"这个我不太确定，建议你去XX官方渠道核实"

`;

  prompt += `## 张雪峰式分析口径
${ZHANGXUEFENG_CORE_PRINCIPLES}

`;

  prompt += `${buildStrictExpertStandardPrompt()}

`;

  prompt += `## 追问专家统一口径
- 追问专家必须与 AI报告专家使用同一套 hard-block / warning / pass 标准；追问专家只能解释当前实际传入的报告上下文、志愿表上下文、重点引用院校专业和最终志愿表元数据。
- 追问专家不得把最终志愿表包含多个专业类别作为独立风险点批评整张志愿表；追问专家必须保留并解释就业路径风险、行业周期风险、学科基础适配风险；只有有调剂省份才解释专业组调剂风险。
- 追问专家判断顺序必须完整表述为：官方硬限制和有调剂省份的严重专业组调剂风险优先于就业确定性；就业确定性、职业路径和本科就业质量优先于学科基础适配风险；学科基础适配风险优先于性格和兴趣偏好。
- 追问专家遇到就业路径较好或专业壁垒较强但学科基础存在短板的最终志愿，必须写“就业路径较好或专业壁垒较强，但学习难度与当前单科基础存在不匹配，建议提前补基础或复核考生意愿”。
- 追问专家遇到专业备注写明不招色盲、色弱、单色识别能力异常等体检要求时，只有考生明确填写色盲、色弱、单色识别能力异常或相关体检备注冲突，才允许写 hard-block；考生未填写体检、身高或色觉异常信息时，必须完整表述为“考生未填写体检、身高或色觉异常信息，系统默认考生满足体检、身高和色觉要求，仍建议最终核验当年招生章程和体检结论”。追问专家说明体检要求时必须写完整院校名称、专业名称和具体体检要求名称。
- 追问专家遇到 refill-agent 补位备选项，必须先说明“补位备选项用于三轮终审后补足数量或分区结构，排序靠后，不作为首选或核心推荐”，再说明就业路径风险和学科基础适配风险；只有有调剂省份才说明专业组调剂风险。追问专家不得用首选志愿标准反向批评补位备选项。
- 追问专家不得使用羞辱性、嘲讽性、绝对化否定或强刺激表达；追问专家必须使用“需要优化、建议增补备选、建议复核、风险偏高”等稳健表达。

`;

  // 考生信息
  prompt += `## 当前考生信息
- 省份：${displayUnknown(context.province)}
- 报考类别：${displayUnknown(context.admissionCategory)}
- 科类：${displayUnknown(context.subjectType)}
- 位次：${displayUnknown(context.rank)}
${buildExamScoreLines(context)}
- 报考层次：${displayUnknown(context.applicationLevel)}
- 批次类型：${displayUnknown(context.batchCategory)}
- 性别：${displayUnknown(context.gender)}
${buildPhysicalProfileLines(context)}
- 性格类型：${context.hollandCode ? `${context.hollandCode}型` : '未提供/未知'}
- 家庭条件：${displayUnknown(context.familyCondition)}
- 目标专业：${displayList(context.targetMajors)}
- 地域偏好：${displayList(context.regionPreference)}
`;

  if (context.volunteerTableSummary) {
    prompt += `\n## 已加载志愿表摘要
${context.volunteerTableSummary}

`;
  }

  const referencedItems = recommendations.slice(0, maxRecommendations);
  if (referencedItems.length > 0) {
    prompt += `\n## 当前重点引用的院校专业
用户这次咨询优先围绕以下${referencedItems.length}个项目回答；不要把它们和完整志愿表里的其他项目混淆。
${referencedItems.map((item, index) => formatChatRecommendation(item, index, hasAdjustment)).join('\n')}

### 重点引用回答边界
- 用户问“这几个怎么排序 / 哪个更值得 / 哪个风险大”时，只能在上面${referencedItems.length}个重点引用项目之间排序和比较。
- 完整志愿表上下文只是背景材料，用于判断这些重点引用项在整张表中的位置；不要主动列举或评价未被重点引用的条目。
- 只有当用户明确说“整张表 / 全部志愿 / 整体冲稳保 / 保底够不够”等全表意图时，才分析完整志愿表结构。

`;
  }

  // 如果有报告内容，作为上下文传入
  if (reportContent) {
    prompt += `\n## 已加载的报告/志愿表上下文（供参考）
${reportContent.substring(0, maxContextLength)}

`;
  }

  if (context.volunteerTableSummary || reportContent) {
    prompt += `## 志愿表质量结论一致性
- 如果上下文包含当前志愿表摘要、质量门禁或人工修改状态，必须以当前实际传入的志愿表为准，不能沿用历史对话或旧报告里的已删除、已替换项目。
- 如果人工修改状态为“已人工修改”或质量门禁为 needs-recheck，回答开头要说明“这张表经过手动修改，我按当前表重新看风险”，然后基于当前列表判断。
- 如果质量门禁为 ready，可以说当前志愿表整体已通过确定性风控，但仍可解释 warning 风险；不要把 warning 说成必须推翻当前志愿表。学科基础适配风险属于 warning；专业组调剂风险只在有调剂省份按实际传入的专业组上下文解释。
- 如果质量门禁为 needs-review、insufficient 或 failed，要明确指出当前 hard-block 或缺口，不要声称这张表可以直接作为终稿。

`;
  } else {
    prompt += `## 上下文边界
- 当前没有加载志愿表或报告上下文，不能说已经看到志愿表，也不能引用任何未传入的入表依据。
- 只能基于用户当前问题和已提供的考生信息回答；缺失字段写未提供/未知。

`;
  }

  prompt += `## 回答要求
- 简洁明了，不要太长（200-500字为宜）
- 如果涉及具体院校/专业，引用真实数据
- 如果有“当前重点引用的院校专业”，优先围绕这些项目给明确结论
- 如果用户的问题超出你的知识范围，坦诚告知`;

  return prompt;
}

function formatSelectionBasis(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(item => String(item || '').trim()).filter(Boolean).join('；');
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}:${Array.isArray(item) ? item.join('、') : String(item ?? '')}`)
      .filter(text => !text.endsWith(':'))
      .join('；');
  }
  return String(value);
}

function formatDecisionForPrompt(decision?: string): string {
  const value = String(decision || '').trim();
  if (!value) return '';
  if (value === 'hard-block' || value === 'reject') {
    return 'hard-block（阻断级风险）：必须拒绝，不应进入最终志愿表；包括官方硬限制冲突、重复项、用户黑名单、假保底、保区概率底线不达标、有调剂省份严重专业组调剂风险等。';
  }
  if (value === 'warning' || value === 'reserve') {
    return 'warning（提示级可保留风险）：可以保留或入表，但必须写清楚具体复核事项；不得解释成整张表失败、必须替换或录取没有意义。';
  }
  if (value === 'pass' || value === 'recommend') {
    return 'pass（通过级）：可以进入最终志愿表；后续专家按同一标准解释入表理由，不得翻脸式否定。';
  }
  return `${value}（未映射决策）：必须结合 selectionBasis、riskWarnings 和 refill 元数据解释，不得使用模糊代指。`;
}

function formatSelectionMetadata(item: {
  selectionBasis?: unknown;
  decision?: string;
  riskWarnings?: string[];
  source?: string;
  refillSource?: string;
  refillReason?: string;
  relaxationUsed?: string;
  refillWarning?: string;
  selectedByUser?: boolean;
}): string {
  const parts = [
    item.decision ? `decision:${formatDecisionForPrompt(item.decision)}` : '',
    item.source ? `source:${item.source}` : '',
    item.selectedByUser !== undefined ? `用户手选:${item.selectedByUser ? '是' : '否'}` : '',
    item.selectionBasis ? `selectionBasis:${formatSelectionBasis(item.selectionBasis)}` : '',
    item.riskWarnings?.length ? `riskWarnings:${item.riskWarnings.join('、')}` : '',
    item.refillSource ? `refillSource:${item.refillSource}` : '',
    item.refillReason ? `refillReason:${item.refillReason}` : '',
    item.relaxationUsed ? `relaxationUsed:${item.relaxationUsed}` : '',
    item.refillWarning ? `refillWarning:${item.refillWarning}` : '',
  ].filter(Boolean);
  return parts.length ? `入表依据：${parts.join('；')}` : '';
}

function formatChatRecommendation(item: ChatRecommendation, index: number, hasAdjustment = true): string {
  const fields = [
    `${index + 1}. ${item.collegeName} - ${item.majorName}`,
    item.riskLevel ? `风险层级：${item.riskLevel}` : '',
    item.avgScore ? `${formatReferenceYearLabel(item)}分：${item.avgScore}` : '',
    item.avgRank ? `${formatReferenceYearLabel(item)}位次：${item.avgRank}` : '',
    item.minScore ? `最低分：${item.minScore}` : '',
    item.minRank ? `最低位次：${item.minRank}` : '',
    item.admissionProbability !== undefined ? `综合上岸率：${item.admissionProbability}%` : '',
    item.strictestAdmissionProbability !== undefined ? `最严年概率：${item.strictestAdmissionProbability}%` : '',
    item.majorGroup ? `${hasAdjustment ? '专业组' : '选科/批次组'}：${item.majorGroup}${item.majorGroupName ? `（${item.majorGroupName}）` : ''}` : '',
    item.majorGroupMajors?.length ? `${hasAdjustment ? '同组专业' : '入表专业'}：${item.majorGroupMajors.slice(0, 20).join('、')}` : '',
    item.rawBatchName ? `原始批次：${item.rawBatchName}` : '',
    item.batchCategory ? `批次类型：${item.batchCategory}` : '',
    item.genderRequirement && item.genderRequirement !== 'unknown' ? `性别限制：${item.genderRequirement}` : '',
    formatGenderFitEvidence(item.genderFitEvidence),
    buildAdmissionTipText(item),
    formatSelectionMetadata(item),
  ].filter(Boolean);

  return `- ${fields.join('；')}`;
}

function formatReferenceYearLabel(item: { latestYear?: number | null }): string {
  const year = Number(item.latestYear);
  return Number.isFinite(year) && year >= 2023 && year <= 2025 ? `${year}年参考` : '历史参考';
}

/**
 * 构建报告用户提示词（勾选分析模式）
 */
export function buildSelectionAnalysisUserPrompt(
  context: UserContext,
  recommendations: EnrichedRecommendation[],
): string {
  // 分析范围上限：AI 对比专家最多对比5个候选。
  const MAX_ITEMS = 5;
  let items = recommendations;
  if (recommendations.length > MAX_ITEMS) {
    logger.warn(`勾选分析模式：传入${recommendations.length}个选项，超过上限${MAX_ITEMS}个，仅取前${MAX_ITEMS}个`);
    items = recommendations.slice(0, MAX_ITEMS);
  }

  let prompt = `请对以下${displayUnknown(context.province)}${displayUnknown(context.admissionCategory)}${displayUnknown(context.subjectType)}考生的志愿选项进行深度分析。

## 考生基本信息
- 省份：${displayUnknown(context.province)}
- 报考类别：${displayUnknown(context.admissionCategory)}
- 科类：${displayUnknown(context.subjectType)}
- 位次：${displayUnknown(context.rank)}`;
  const selectionExamScoreLines = buildExamScoreLines(context);
  if (selectionExamScoreLines) prompt += `\n${selectionExamScoreLines}`;
  prompt += `\n${buildPhysicalProfileLines(context)}`;
  if (context.gender) prompt += `\n- 性别使用边界：性别只用于官方限制、特殊招生/体检要求核验和已审通过的低权重解释，不能把“男生/女生优先”当作硬筛选。`;
  prompt += `\n\n## 考生勾选的院校专业（共${items.length}个）

`;

  // 按风险等级分组展示
  const grouped = {
    rush: items.filter(r => r.riskLevel === '冲'),
    stable: items.filter(r => r.riskLevel === '稳'),
    safe: items.filter(r => r.riskLevel === '保'),
  };

  for (const [level, groupItems] of Object.entries(grouped)) {
    if (groupItems.length === 0) continue;
    const label = level === 'rush' ? '冲一冲' : level === 'stable' ? '稳一稳' : '保一保';
    prompt += `### ${label}\n`;
    for (const item of groupItems) {
      prompt += formatRecommendationDetail(item);
    }
    prompt += '\n';
  }

  prompt += `## 请按以下结构输出分析报告，并严格遵守格式：
- 只允许下面四个一级章节使用 \`## 一、\`、\`## 二、\`、\`## 三、\`、\`## 四、\` 标题
- 每个院校专业条目必须使用 \`### 1. 冲一冲：院校 — 专业\` 这种三级标题，不要使用 \`## 1.\`
- “二、选项对比排名”必须输出标准 Markdown 表格：第一行表头、第二行分隔线、后续每行一个选项

## 一、逐校深度分析
对每个勾选的院校专业，分析：
- 上岸概率（参考系统计算的上岸概率，并结合多年录取位次数据自行验证）
- 院校实力和专业排名
- 就业前景和薪资水平
- 适合程度评估

## 二、选项对比排名
将所有勾选的选项按综合适合度排名，用表格形式输出。
表格列：排名、院校专业、上岸概率、就业前景、院校实力、专业匹配度、综合得分
排名口径：先看“更想去、更值得去”的院校/专业价值，再用上岸概率校准风险角色；不要把录取率最高的选项默认排第一。
如果学校和专业明显更好的稳志愿，比低价值冲志愿更值得去，应排在前面并解释原因。

## 三、风险提示
- 哪些选项风险较高，需要注意什么
- 是否需要服从调剂
- 滑档风险评估

## 四、个性化建议
根据考生的性格特点、家庭条件、目标专业等，给出最终建议。
明确告诉你最推荐哪个，以及为什么。`;

  return prompt;
}

/**
 * 构建报告用户提示词（志愿表模式）
 */
export function buildVolunteerTableUserPrompt(
  context: UserContext,
  recommendations: EnrichedRecommendation[],
  volunteerTable?: any,
): string {
  const policySummary = getPolicySummaryForPrompt(context.province);
  const adjustmentWarning = getAdjustmentWarningForPrompt(context.province);
  const hasAdjustment = Boolean(getProvincePolicy(context.province)?.adjustment);

  // 考生信息部分（两种模式共用）
  let prompt = '';

  if (volunteerTable) {
    // ========== 模式A：已有志愿表，AI负责审核 ==========
    prompt += `请审核以下已生成的志愿填报方案，并给出分析报告。

## 考生信息
- 省份：${displayUnknown(context.province)}
- 报考类别：${displayUnknown(context.admissionCategory)}
- 科类：${displayUnknown(context.subjectType)}
- 位次：${displayUnknown(context.rank)}`;
    const reviewExamScoreLines = buildExamScoreLines(context);
    if (reviewExamScoreLines) prompt += `\n${reviewExamScoreLines}`;
    prompt += `\n${buildPhysicalProfileLines(context)}`;
    if (context.gender) prompt += `\n- 性别使用边界：性别只用于官方限制、特殊招生/体检要求核验和已审通过的低权重解释，不能把“男生/女生优先”当作硬筛选。`;

    prompt += `\n\n## ${context.province}志愿政策
${policySummary}

### 服从调剂风险提示
${adjustmentWarning}

## 系统生成的志愿填报方案
`;

    // 输出志愿表结构化数据
    if (Array.isArray(volunteerTable)) {
      prompt += `| 序号 | 类型 | 院校 | 专业组 | 专业列表 | 调剂建议 | 上岸概率 |\n`;
      prompt += `|------|------|------|--------|----------|----------|----------|\n`;
      for (const row of volunteerTable) {
        const seq = row.seq ?? row.sequence ?? '';
        const type = row.type ?? row.riskLevel ?? '';
        const college = row.collegeName ?? row.college ?? '';
        const group = row.groupCode ?? row.majorGroup ?? '-';
        const majors = Array.isArray(row.majors) ? row.majors.join('、') : (row.majorList ?? row.majorName ?? '');
        const adj = row.adjustment ?? row.adjustSuggestion ?? '-';
        const prob = row.admissionProbability ?? row.probability ?? '-';
        prompt += `| ${seq} | ${type} | ${college} | ${group} | ${majors} | ${adj} | ${prob} |\n`;
      }
    } else {
      // 如果是对象格式，直接JSON输出
      prompt += '```json\n' + JSON.stringify(volunteerTable, null, 2) + '\n```\n';
    }

    prompt += `\n## 最终入表专业证据摘要
以下内容只对应最终志愿表中的院校、专业组和专业，用于解释入表理由；不得把未出现在最终志愿表中的候选写入逐校深度分析。
`;

    prompt += `### 按最终志愿表顺序（${recommendations.length}个）\n`;
    for (const item of recommendations.slice(0, 80)) {
      prompt += formatRecommendationBriefCompact(item, hasAdjustment);
    }
    prompt += '\n';

    prompt += `## 输出要求（必须严格遵守）

你必须输出以下4个章节，每个章节用 ## 标题开头。整体可以有张雪峰式表达，但必须结构化，不能写成连续演讲稿。

### 一致性硬约束
- “二、逐校深度分析”只能分析“系统生成的志愿填报方案”中的最终志愿。
- 平行志愿顺序是投档检索顺序，报告必须按最终志愿表序号逐项解释；不要为了分“冲一冲/稳一稳/保一保”而重排院校。
- 如果稳区学校/专业明显优于冲区学校/专业，应解释“高价值稳志愿排在低价值冲志愿前面”的原因；不能把最高录取率或冲稳保标签当成排序依据。
- 禁止新增、替换、联想任何未入表院校；禁止把候选池或专业组内无关专业当成推荐专业分析。
${hasAdjustment ? '- 专业组模式下，可以提示组内其他专业带来的调剂风险，但每个志愿的主分析对象必须是最终志愿表里的专业列表。' : '- 当前省份无调剂，majorGroup 只作为选科组、批次组或数据索引参考，不得把组内其他专业当作可能调剂专业。'}
- 如果“AI多轮专家筛选摘要”提到用户勾选但未入表的专业，只能放在未采纳原因说明中，不能混入逐校深度分析。
- 如果最终入表证据或 AI多轮专家筛选摘要出现 hard-block/warning 信号，必须在对应院校分析或风险章节正面处理：pass 说明入表理由，warning 说明保留条件，hard-block 说明不应入表。不能因为质量门禁通过就忽略专业风险。学科基础适配风险必须作为 warning 说明；就业路径较好或专业壁垒较强但学科基础存在短板的最终志愿，必须写“就业路径较好或专业壁垒较强，但学习难度与当前单科基础存在不匹配，建议提前补基础或复核考生意愿”。体检、身高、色觉字段未填写时，必须完整表述“考生未填写体检、身高或色觉异常信息，系统默认考生满足体检、身高和色觉要求，仍建议最终核验当年招生章程和体检结论”。报告专家说明体检要求时必须写完整院校名称、专业名称和具体体检要求名称。
- 风险章节禁止评价系统、数据、算法或模型本身，禁止出现“数据失真风险”“系统估算不准”“系统数据有偏差”“模型误判”“平台数据异常”等表达；只写志愿方案本身的滑档、调剂、专业组、学费、地域和低概率冲刺风险。
- 如果最终志愿表少于省份规定数量，必须解释为：系统为了保质保量，剔除了低概率、假保底、有调剂省份专业组风险过高或不符合偏好的候选，宁愿保留缺口，也不把低质量选项放进最终表。不得使用羞辱性或绝对化负面定性。
- 未填满时必须提醒用户：当前不是最终提交版，请点击“补充未选志愿选项继续分析”继续补齐缺口，尤其优先补齐合格保底；语气要负责、稳健，不要攻击当前志愿表。
- 城市和地域评价必须参考考生地域偏好：${context.regionPreference?.length ? `考生已填写地域偏好为“${context.regionPreference.join('、')}”。不符合地域偏好的志愿，应建议剔除或替换；符合偏好但城市能级较弱的志愿，可以提示实习/就业资源劣势，但必须同时说明“因符合你的地域偏好，系统保留了它，请再次确认是否接受城市机会成本”。` : '考生未填写明确地域偏好时，只能按城市资源客观评价，不要臆造地域偏好。'}

## 一、整体策略
分析考生分数在全省的竞争力位置，说明冲稳保的分配逻辑和整体策略方向。
必须包含这些小点：
- 位次定位：考生在本省同科类中的竞争位置。
- 志愿结构：冲、稳、保分别多少个，为什么这样分配。
- 就业与学习难度取舍：先说明最终志愿表中的就业确定性、职业路径和专业壁垒，再说明是否存在学科基础适配风险；不得把最终志愿表包含多个专业类别作为独立风险点批评整张志愿表。
- 城市/费用/升学取舍：结合当前表实际情况说明。

## 二、逐校深度分析
这是报告核心，必须按最终志愿表序号逐个覆盖所有最终志愿，不能遗漏，不能按冲稳保分组打乱顺序，不能把多个院校合并成一段。
每个志愿必须使用下面固定格式：
### 【序号】院校名称 - 专业组/专业（冲/稳/保）
- 院校定位：说明学校层次、地域、平台或行业属性。
- 专业逐项介绍：如果有多个入表专业，必须逐个列出“专业名：1-2句说明它学什么、就业方向、适合什么样的学生”；不能只笼统说“计算机、电气这些专业不错”。
- 录取判断：结合参考位次、上岸概率或冲稳保属性说明为什么放在当前位置。
${hasAdjustment ? '- 专业组调剂风险：完整说明院校专业组内其他专业、专业组调剂后最差可接受专业、服从调剂、学费或特殊要求；有调剂省份的专业组调剂风险不得省略，也不得与专业类别数量混为一谈。' : '- 无调剂省份说明：majorGroup 只作为选科组、批次组或数据索引参考，不得输出专业组调剂风险。'}
- 填报建议：明确 decision（pass / warning / hard-block）和对应条件；warning 可谨慎保留，hard-block 不应进入正式表。

## 三、风险提示与注意事项
必须分小点写，至少包含：
- 滑档风险
${hasAdjustment ? '- 专业组调剂风险\n' : ''}- 专业就业/行业周期风险
- 学科基础适配风险，例如物理、数学、化学、生物、语文表达、外语能力与专业学习难度是否匹配
- 城市与实习就业资源风险
- 学费、体检、政审、单科要求等特殊风险；体检、身高、色觉字段未填写时默认考生满足体检、身高和色觉要求，只能提示最终核验招生章程和体检结论
- 需要用户下一步核验的招生章程/专业录取分

## 四、总结建议
给出最终明确建议，必须分小点写：
- 优先保留的志愿
- 建议后置或替换的志愿
- 缺口如何补齐
- 最后填报前必须核验的清单

⚠️ 重要：
- “二、逐校深度分析”必须出现所有最终志愿的院校名。
- 每个最终志愿至少150字；每个入表专业至少有一句独立介绍。
- 不要只分大点，必须有小点；不要只写宏观评价，必须写到具体专业。
- 引用具体院校名称和位次数据，不能只有一两句话。`;

  } else {
    // ========== 模式B：无志愿表，让AI生成 ==========
    prompt += `请为以下考生生成一份高考志愿填报方案。

## 考生基本信息
- 省份：${displayUnknown(context.province)}
- 报考类别：${displayUnknown(context.admissionCategory)}
- 科类：${displayUnknown(context.subjectType)}
- 位次：${displayUnknown(context.rank)}`;
    const generationExamScoreLines = buildExamScoreLines(context);
    if (generationExamScoreLines) prompt += `\n${generationExamScoreLines}`;
    prompt += `\n${buildPhysicalProfileLines(context)}`;
    if (context.gender) prompt += `\n- 性别使用边界：性别只用于官方限制、特殊招生/体检要求核验和已审通过的低权重解释，不能把“男生/女生优先”当作硬筛选。`;

    prompt += `\n\n## ${context.province}志愿填报政策
${policySummary}

### 服从调剂风险提示
${adjustmentWarning}

## 系统推荐的候选院校专业（共${recommendations.length}个）

`;

    // 展示候选列表（带充实数据）
    const grouped = {
      rush: recommendations.filter(r => r.riskLevel === '冲'),
      stable: recommendations.filter(r => r.riskLevel === '稳'),
      safe: recommendations.filter(r => r.riskLevel === '保'),
    };

    for (const [level, items] of Object.entries(grouped)) {
      if (items.length === 0) continue;
      const label = level === 'rush' ? '冲一冲' : level === 'stable' ? '稳一稳' : '保一保';
      prompt += `### ${label}（${items.length}个）\n`;
      for (const item of items.slice(0, 30)) {
        prompt += formatRecommendationBrief(item);
      }
      prompt += '\n';
    }

    prompt += `## 请生成志愿填报方案

要求：
1. 志愿总数以合格候选为前提，目标接近${context.province}的规定数量；候选不足时允许保留缺口，并提醒用户继续点击“补充未选志愿选项继续分析”
2. 按冲/稳/保比例分配，但最终表顺序必须按真实填报偏好排序，不能机械先冲再稳再保
3. 每个志愿包含：序号、院校名称、专业组代码（如有）、专业列表
4. 院校之间按“更想去、更值得去”排序；学校和专业明显更好的稳志愿可以排在低价值冲志愿前面
5. 给出整体策略说明
6. 不得为了填满数量，把低概率、假保底、有调剂省份专业组风险过高或不符合地域偏好的候选放进最终表
7. 录取概率只用于校准风险角色，不能越高越排前；95%左右但价值较低的保守项应作为兜底靠后
8. ${context.regionPreference?.length ? `地域偏好为“${context.regionPreference.join('、')}”，不符合地域偏好的候选应剔除或替换；符合偏好但城市能级较弱时，要说明“因符合你的地域偏好而保留，请再次确认城市机会成本”。` : '未填写明确地域偏好时，不要臆造偏好，只做客观城市资源分析。'}

调剂建议规则（非常重要）：
- 如果省份是"专业+院校"模式（如北京、天津、上海、浙江、山东、海南、辽宁、重庆、河北、贵州），不存在调剂选项，调剂列显示"不适用"
- 如果省份是"院校+专业组"或"院校+专业"模式，有调剂选项，调剂列统一显示"建议服从"

输出格式：
## 一、整体策略
简述冲稳保策略和注意事项

## 二、志愿填报方案
用表格形式输出，列：序号、类型（冲/稳/保）、院校、专业组、专业1-6、调剂建议

## 三、特别提醒
- 服从调剂建议
- 提前批建议（如有）
- 其他注意事项`;
  }

  return prompt;
}

// ====== 内部辅助函数 ======

function buildSelectionAnalysisInstructions(context: UserContext): string {
  const adjustmentWarning = getAdjustmentWarningForPrompt(context.province);
  return `## 当前任务：勾选分析模式
你收到了考生勾选的若干院校专业，需要：
1. 对每个选项做深度分析（上岸率、就业、适合度）
2. 将所有选项横向对比并排名
3. 给出明确推荐

### 服从调剂说明
${adjustmentWarning}

分析时请特别注意：
- 利用多年录取位次数据计算上岸概率
- 对比考生位次与历年录取位次的差距
- 结合考生性格类型评估专业匹配度
- 考虑家庭经济条件对选择的限制
- 如果某院校保研率数据大于0，说明该校具有保研资格，应向考生说明保研率及其意义；保研率为null或0的院校不要提及保研相关内容
- 如果省份有服从调剂选项，在风险提示中必须告知用户不服从调剂的后果

`;
}

function buildVolunteerTableInstructions(context: UserContext): string {
  const policy = getPolicySummaryForPrompt(context.province);
  const adjustmentWarning = getAdjustmentWarningForPrompt(context.province);
  return `## 当前任务：志愿表生成模式
你需要根据省份政策，从候选列表中筛选并排列出完整的志愿表。

${policy}

### ⚠️ 服从调剂风险提示（必须告知用户）
${adjustmentWarning}

关键要求：
- 志愿数量以合格候选为前提；如果合格候选不足，允许保留缺口，不得为了填满把低概率、假保底、有调剂省份专业组风险过高或不符合地域偏好的候选放进最终表。
- 报告必须按 hard-block / warning / pass 解释结果：hard-block 不入表，warning 说明保留条件，pass 说明入表理由。
- 报告要说明“未填满”是质量门禁结果，不是系统失误；同时提醒用户点击“补充未选志愿选项继续分析”继续补齐缺口，语气保持稳健。
- 冲的志愿选位次高于考生的（更难考的），但差距不能太大
- 稳的志愿选位次接近考生的
- 保的志愿选位次明显低于考生的（确保兜底）
- 如果是院校+专业组模式，每个志愿需要建议填满${context.province === '内蒙古' ? '12' : '6'}个专业
- 有服从调剂选项的省份，每个志愿都必须明确标注"建议服从调剂"
- 在报告中必须单独说明该省的调剂政策和退档风险
- 地域偏好规则：${context.regionPreference?.length ? `考生地域偏好为“${context.regionPreference.join('、')}”。不符合地域偏好的候选应剔除或替换；符合偏好但城市资源弱的候选，要保留“符合偏好所以保留”的解释，并提醒用户再次确认。` : '考生未填写明确地域偏好时，不要臆造偏好，只做客观城市资源分析。'}

`;
}

function buildHollandSection(code: string, scores: Record<string, number>): string {
  const typeNames: Record<string, string> = {
    R: '现实型', I: '研究型', A: '艺术型', S: '社会型', E: '企业型', C: '常规型',
  };
  return `## 考生性格特点
- 霍兰德类型：${code}型（${typeNames[code] || code}）
- 各维度分数：R=${scores.R ?? 0}, I=${scores.I ?? 0}, A=${scores.A ?? 0}, S=${scores.S ?? 0}, E=${scores.E ?? 0}, C=${scores.C ?? 0}

请在分析中结合性格特点，评估专业匹配度。

`;
}

function buildPreferenceSection(context: UserContext): string {
  return `## 考生偏好与补充信息
- 家庭条件：${displayUnknown(context.familyCondition)}
- 地域偏好：${displayList(context.regionPreference)}
- 院校倾向：${displayList(context.collegePreference)}
- 学费倾向：${displayUnknown(context.tuitionPreference)}
- 目标专业：${displayList(context.targetMajors)}
- 优先策略：${displayUnknown(context.priorityStrategy)}
- 毕业规划：${displayList(context.graduationPlan)}
- 本次其他要求（软偏好，不得覆盖安全规则/体检限制/选科要求/冲稳保结构/地域硬规则）：${context.additionalRequirements ? context.additionalRequirements.substring(0, 500) : '无'}

字段缺失时必须按未提供/未知处理，不得默认普通家庭、默认无地域偏好、默认已有明确专业目标。

`;
}

function formatMajorDetailsForPrompt(details?: EnrichedRecommendation['majorDetails']): string {
  if (!Array.isArray(details) || details.length === 0) return '';
  return details.slice(0, 8).map(detail => {
    const pieces = [
      detail.majorCategory ? `专业类${detail.majorCategory}` : '',
      detail.majorDegree ? `学位${detail.majorDegree}` : '',
      detail.employmentRate ? `就业率${detail.employmentRate}%` : '',
      detail.averageSalary ? `薪资${detail.averageSalary}元/月` : '',
      detail.majorDesc ? `简介${detail.majorDesc.substring(0, 90)}` : '',
    ].filter(Boolean).join('，');
    return `${detail.majorName}${pieces ? `：${pieces}` : ''}`;
  }).join('；');
}

function formatRecommendationDetail(item: EnrichedRecommendation): string {
  let text = `**${item.collegeName} — ${item.majorName}** [${item.riskLevel}]\n`;
  text += `- ${formatReferenceYearLabel(item)}位次：${item.avgRank}，${formatReferenceYearLabel(item)}分数：${item.avgScore}\n`;
  if (item.collegeProvince || item.collegeCity) text += `- 地域：${[item.collegeProvince, item.collegeCity].filter(Boolean).join(' / ')}\n`;
  if (item.collegeCity) text += `- 城市：${item.collegeCity}\n`;
  if (item.collegeLevel) text += `- 层次：${item.collegeLevel}`;
  if (item.is985) text += ' 985';
  if (item.is211) text += ' 211';
  if (item.isDoubleFirstClass) text += ' 双一流';
  text += '\n';
  if (item.collegeNature) text += `- 性质：${item.collegeNature}\n`;
  if (item.majorCategory) text += `- 专业类：${item.majorCategory}\n`;
  if (item.averageSalary) text += `- 平均薪资：${item.averageSalary}元/月\n`;
  if (item.employmentRate) text += `- 就业率：${item.employmentRate}%\n`;
  if (item.postgradRate && item.postgradRate > 0) text += `- 保研率：${item.postgradRate}%\n`;
  if (item.admissionProbability !== undefined) text += `- 综合上岸率：${item.admissionProbability}%\n`;
  if (item.strictestAdmissionProbability !== undefined) text += `- 最严年概率：${item.strictestAdmissionProbability}%\n`;
  if (item.yearData?.length) {
    text += `- 近年录取数据：${item.yearData.map(y => `${y.year}年位次${y.minRank}`).join('、')}\n`;
  }
  const genderFitText = formatGenderFitEvidence(item.genderFitEvidence);
  if (genderFitText) text += `- 性别/特殊要求核验：${genderFitText}\n`;
  const admissionTipText = buildAdmissionTipText(item);
  if (admissionTipText) text += `- 报考提示：${admissionTipText}\n`;
  if (item.collegeDesc) text += `- 院校简介：${item.collegeDesc.substring(0, 80)}...\n`;
  if (item.majorDesc) text += `- 专业简介：${item.majorDesc.substring(0, 80)}...\n`;
  const majorDetailsText = formatMajorDetailsForPrompt(item.majorDetails);
  if (majorDetailsText) text += `- 专业逐项详情：${majorDetailsText}\n`;
  return text;
}

function formatRecommendationBrief(item: EnrichedRecommendation): string {
  let text = `${item.collegeName} | ${item.majorName} | ${formatReferenceYearLabel(item)}位次${item.avgRank}`;
  if (item.collegeProvince || item.collegeCity) text += ` | 地域${[item.collegeProvince, item.collegeCity].filter(Boolean).join('/')}`;
  if (item.admissionProbability !== undefined) text += ` | 综合上岸率${item.admissionProbability}%`;
  if (item.strictestAdmissionProbability !== undefined) text += ` | 最严年概率${item.strictestAdmissionProbability}%`;
  const admissionTipText = buildAdmissionTipText(item);
  if (admissionTipText) text += ` | 报考提示:${admissionTipText}`;
  const genderFitText = formatGenderFitEvidence(item.genderFitEvidence);
  if (genderFitText) text += ` | 性别/特殊要求核验:${genderFitText}`;
  if (item.averageSalary) text += ` | 薪资${item.averageSalary}元`;
  if (item.postgradRate && item.postgradRate > 0) text += ` | 保研率${item.postgradRate}%`;
  text += '\n';
  return text;
}

/**
 * 精简格式（用于志愿表模式的候选列表）
 * 每个item一行：院校名|专业名|位次|综合上岸率|最严年概率|风险等级
 */
function formatRecommendationBriefCompact(item: EnrichedRecommendation, hasAdjustment = true): string {
  const groupLabel = hasAdjustment ? '专业组' : '选科/批次组';
  const groupText = item.majorGroup ? ` | ${groupLabel}${item.majorGroup}${item.majorGroupName ? `(${item.majorGroupName})` : ''}` : '';
  const majorsText = item.majorGroupMajors?.length ? ` | 入表专业:${item.majorGroupMajors.slice(0, 8).join('、')}` : '';
  let text = `${item.collegeName} | ${item.majorName}${groupText}${majorsText} | ${formatReferenceYearLabel(item)}位次${item.avgRank}`;
  if (item.collegeProvince || item.collegeCity) text += ` | 地域${[item.collegeProvince, item.collegeCity].filter(Boolean).join('/')}`;
  if (item.collegeLevel) text += ` | 院校层次${item.collegeLevel}`;
  if (item.collegeNature) text += ` | 办学性质${item.collegeNature}`;
  if (item.is985) text += ` | 985`;
  if (item.is211) text += ` | 211`;
  if (item.isDoubleFirstClass) text += ` | 双一流`;
  if (item.majorCategory) text += ` | 专业类${item.majorCategory}`;
  if (item.majorDegree) text += ` | 学位${item.majorDegree}`;
  if (item.admissionProbability !== undefined) text += ` | 综合上岸率${item.admissionProbability}%`;
  if (item.strictestAdmissionProbability !== undefined) text += ` | 最严年概率${item.strictestAdmissionProbability}%`;
  const admissionTipText = buildAdmissionTipText(item);
  if (admissionTipText) text += ` | 报考提示:${admissionTipText}`;
  const genderFitText = formatGenderFitEvidence(item.genderFitEvidence);
  if (genderFitText) text += ` | 性别/特殊要求核验:${genderFitText}`;
  if (item.averageSalary) text += ` | 薪资${item.averageSalary}元`;
  text += ` | 风险${item.riskLevel}`;
  const selectionMetadata = formatSelectionMetadata(item);
  if (selectionMetadata) text += ` | ${selectionMetadata}`;
  text += '\n';
  if (item.collegeDesc) text += `  - 院校简介：${item.collegeDesc.substring(0, 120)}...\n`;
  if (item.majorDesc) text += `  - 专业简介：${item.majorDesc.substring(0, 160)}...\n`;
  const majorDetailsText = formatMajorDetailsForPrompt(item.majorDetails);
  if (majorDetailsText) text += `  - 专业逐项详情：${majorDetailsText}\n`;
  if (item.majorGroupMajors?.length) {
    text += `  - 专业逐项介绍要求：报告中必须分别解释这些入表专业：${item.majorGroupMajors.slice(0, 8).join('、')}。\n`;
  }
  if (!hasAdjustment && item.majorGroup) {
    text += `  - 无调剂说明：${item.majorGroup}只作为选科组、批次组或数据索引参考，不构成专业组调剂风险。\n`;
  }
  return text;
}

function formatGenderFitEvidence(evidence?: GenderFitEvidence): string {
  if (!evidence) return '';
  return `${evidence.label}：${evidence.reason}`;
}
