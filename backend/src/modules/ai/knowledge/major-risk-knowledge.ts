export type MajorRiskDecision = 'allow' | 'warning' | 'penalty' | 'block';

export interface MajorRiskInput {
  majorName?: string;
  majorCategory?: string;
  majorDesc?: string;
  evidenceTexts?: string[];
  subjectType?: string;
  familyCondition?: string;
  targetMajors?: string[];
  selectedByUser?: boolean;
  admissionProbability?: number | null;
}

export interface MajorRiskAssessment {
  decision: MajorRiskDecision;
  score: number;
  category: string;
  tags: string[];
  reasons: string[];
  targetMatched: boolean;
}

export interface MajorGroupRiskAssessment {
  decision: MajorRiskDecision;
  score: number;
  riskyMajors: string[];
  blockMajors: string[];
  penaltyMajors: string[];
  warningMajors: string[];
  riskRatio: number;
  blockRatio: number;
  reasons: string[];
}

interface Rule {
  category: string;
  tag: string;
  decision: MajorRiskDecision;
  patterns: RegExp[];
  exceptions?: RegExp[];
  reason: string;
}

const DECISION_WEIGHT: Record<MajorRiskDecision, number> = {
  allow: 0,
  warning: 1,
  penalty: 2,
  block: 3,
};

const GREEN_MAJOR_PATTERNS = [
  /计算机|软件工程|网络空间安全|人工智能|数据科学|智能科学/,
  /电气工程|电子信息|通信工程|微电子|集成电路|自动化|机器人工程/,
  /临床医学|口腔医学|医学影像|医学检验|麻醉学|护理学/,
  /数学|统计学|物理学/,
];

const HARD_RISK_RULES: Rule[] = [
  {
    category: '生化环材',
    tag: '生物类hard-block',
    decision: 'block',
    patterns: [/生物技术|生物科学|生物工程|应用生物科学|化学生物学|生物制药/],
    exceptions: [/生物医学工程|生物信息学|医学/],
    reason: '生物类本科就业确定性弱，通常依赖深造周期。',
  },
  {
    category: '生化环材',
    tag: '化学类hard-block',
    decision: 'block',
    patterns: [/应用化学|化学工程与工艺|化学\b|能源化学|精细化工|轻化工程/],
    exceptions: [/药学|临床|医学|制药工程/],
    reason: '化学化工类本科岗位环境与薪资确定性偏弱。',
  },
  {
    category: '生化环材',
    tag: '环境类hard-block',
    decision: 'block',
    patterns: [/环境科学|环境工程|环境生态|资源环境科学|环保设备工程/],
    exceptions: [/环境设计/],
    reason: '环境类本科就业岗位有限，家庭承受能力有限时投入产出比偏低。',
  },
  {
    category: '生化环材',
    tag: '材料类hard-block',
    decision: 'block',
    patterns: [/材料科学|材料工程|材料化学|无机非金属|高分子材料|复合材料|金属材料|材料成型|冶金工程/],
    exceptions: [/新能源材料|纳米材料/],
    reason: '材料类普遍深造依赖强，本科就业质量不稳定。',
  },
  {
    category: '土建地矿',
    tag: '土建类hard-block',
    decision: 'block',
    patterns: [/土木工程|建筑学|城乡规划|风景园林|给排水|建筑环境|道路桥梁|城市地下空间/],
    exceptions: [/建筑电气|智能建造/],
    reason: '土建地产链条景气度弱，调剂进入体验和就业风险较高。',
  },
  {
    category: '土建地矿',
    tag: '地矿测绘hard-block',
    decision: 'block',
    patterns: [/测绘工程|地质工程|勘查技术|资源勘查|采矿工程|矿业工程|石油工程/],
    reason: '地矿测绘类工作环境与行业周期风险较高。',
  },
  {
    category: '农林水产',
    tag: '农林水产高风险',
    decision: 'block',
    patterns: [/水产养殖|动物科学|动物医学|植物保护|设施农业|草业科学|林学|园艺|农学/],
    exceptions: [/宠物医学|智慧农业/],
    reason: '农林水产类本科就业面窄，行业和地域约束强。',
  },
];

const SOFT_RISK_RULES: Rule[] = [
  {
    category: '偏文师范/考公',
    tag: '偏文师范考公路径风险',
    decision: 'penalty',
    patterns: [/思想政治教育|小学教育|学前教育|特殊教育|教育学|汉语言文学|历史学|哲学|社会学|政治学|行政管理/],
    exceptions: [/数学|物理|化学|计算机|教育技术|科学教育/],
    reason: '偏文师范/考公路径就业面较窄，和物理类高就业工科策略不一致。',
  },
  {
    category: 'AI替代/行业萎缩',
    tag: '新闻传播风险',
    decision: 'penalty',
    patterns: [/新闻学|传播学|广播电视|网络与新媒体|广告学|编辑出版/],
    reason: '新闻传播受AI内容生产和行业萎缩双重影响。',
  },
  {
    category: '泛商科',
    tag: '泛管理风险',
    decision: 'penalty',
    patterns: [/工商管理|市场营销|人力资源|行政管理|旅游管理|酒店管理|会展经济/],
    reason: '泛管理类技术壁垒弱，本科就业竞争同质化。',
  },
  {
    category: '泛商科',
    tag: '普通财经风险',
    decision: 'warning',
    patterns: [/金融学|金融工程|国际经济与贸易|经济学|投资学|保险学|会计学|财务管理|电子商务/],
    reason: '普通院校财经商科对学校平台和城市资源依赖较强。',
  },
  {
    category: '交叉但不硬',
    tag: '两边不靠风险',
    decision: 'warning',
    patterns: [/信息管理与信息系统|管理科学|物流管理|工业工程/],
    reason: '交叉类专业容易学得杂，需要额外建立技术或证书壁垒。',
  },
  {
    category: '土建地矿',
    tag: '土建关联风险',
    decision: 'penalty',
    patterns: [/智能建造|工程管理|工程造价|房地产开发/],
    reason: '土建地产相关方向仍受行业景气度影响。',
  },
  {
    category: '生化环材',
    tag: '材料战略但本科风险',
    decision: 'penalty',
    patterns: [/新能源材料|纳米材料|功能材料/],
    reason: '材料战略方向有机会，但本科就业仍需谨慎验证。',
  },
  {
    category: '农林水产',
    tag: '农林相关风险',
    decision: 'penalty',
    patterns: [/智慧农业|农业工程|食品科学|食品质量/],
    reason: '农食相关方向行业稳定但薪资和地域上限需核实。',
  },
];

const NEGATIVE_EVIDENCE_PATTERNS = [
  /天坑|慎选|不建议|没读博士|强读研|本科就业困难|投入产出比低|低薪|流水线|工厂|销售岗|郊区工厂|行业萎缩|AI冲击/,
];

export function assessMajorRisk(input: MajorRiskInput): MajorRiskAssessment {
  const majorName = normalizeText(input.majorName);
  const evidence = normalizeText([
    input.majorName,
    input.majorCategory,
    input.majorDesc,
    ...(input.evidenceTexts || []),
  ].join(' '));
  const targetMatched = isTargetMatched(majorName, input.targetMajors);
  const tags: string[] = [];
  const reasons: string[] = [];
  let decision: MajorRiskDecision = 'allow';
  let score = 0;
  let category = '常规';

  for (const rule of [...HARD_RISK_RULES, ...SOFT_RISK_RULES]) {
    if (!matchesRule(rule, evidence)) continue;
    if (DECISION_WEIGHT[rule.decision] > DECISION_WEIGHT[decision]) {
      decision = rule.decision;
      score = rule.decision === 'block' ? 90 : rule.decision === 'penalty' ? 68 : 42;
      category = rule.category;
    }
    tags.push(rule.tag);
    reasons.push(rule.reason);
  }

  const hasNegativeEvidence = NEGATIVE_EVIDENCE_PATTERNS.some(pattern => pattern.test(evidence));
  if (hasNegativeEvidence && decision === 'allow') {
    decision = 'penalty';
    score = 64;
    category = '外部评价风险';
    tags.push('外部评价负面');
    reasons.push('专业评价或外部语录出现明显负面就业信号。');
  } else if (hasNegativeEvidence && decision === 'warning') {
    decision = 'penalty';
    score = Math.max(score, 66);
    tags.push('外部评价负面');
  }

  if (GREEN_MAJOR_PATTERNS.some(pattern => pattern.test(majorName)) && decision === 'allow') {
    tags.push('高确定性方向');
  }

  if (isPhysicsSubject(input.subjectType) && isHumanitiesTeachingMajor(majorName)) {
    if (decision === 'allow' || decision === 'warning') {
      decision = 'penalty';
      score = Math.max(score, 70);
      category = '物理类专业错配';
    }
    tags.push('物理类偏文路径错配');
    reasons.push('物理类考生若以就业确定性为目标，不应优先用工科分数冲偏文师范/考公路径。');
  }

  const probability = Number(input.admissionProbability);
  if (Number.isFinite(probability) && probability < 50 && decision === 'penalty') {
    decision = 'block';
    score = Math.max(score, 86);
    reasons.push('低上岸率冲刺项叠加专业路径错配，不适合作为系统自动生成的冲刺志愿。');
  }

  if (targetMatched && decision === 'block') {
    decision = 'warning';
    score = 48;
    reasons.push('该方向匹配用户明确目标专业，保留时必须标注就业与深造风险。');
    tags.push('因目标偏好降级保留');
  }

  return {
    decision,
    score,
    category,
    tags: unique(tags).slice(0, 8),
    reasons: unique(reasons).slice(0, 4),
    targetMatched,
  };
}

export function assessMajorGroupRisk(
  majors: string[] | undefined,
  options: Omit<MajorRiskInput, 'majorName'> = {},
): MajorGroupRiskAssessment {
  const normalizedMajors = unique((majors || []).map(normalizeText).filter(Boolean));
  if (normalizedMajors.length === 0) {
    return {
      decision: 'allow',
      score: 0,
      riskyMajors: [],
      blockMajors: [],
      penaltyMajors: [],
      warningMajors: [],
      riskRatio: 0,
      blockRatio: 0,
      reasons: [],
    };
  }

  const assessed = normalizedMajors.map(major => ({
    major,
    risk: assessMajorRisk({ ...options, majorName: major, selectedByUser: false }),
  }));
  const blockMajors = assessed.filter(item => item.risk.decision === 'block').map(item => item.major);
  const penaltyMajors = assessed.filter(item => item.risk.decision === 'penalty').map(item => item.major);
  const warningMajors = assessed.filter(item => item.risk.decision === 'warning').map(item => item.major);
  const riskyMajors = [...blockMajors, ...penaltyMajors, ...warningMajors];
  const riskRatio = riskyMajors.length / normalizedMajors.length;
  const blockRatio = blockMajors.length / normalizedMajors.length;

  let decision: MajorRiskDecision = 'allow';
  if (
    blockMajors.length >= 2 ||
    (blockMajors.length >= 1 && normalizedMajors.length <= 6) ||
    blockRatio >= 0.15 ||
    riskRatio >= 0.4
  ) {
    decision = 'block';
  } else if (blockMajors.length >= 1 || penaltyMajors.length >= 2 || riskRatio >= 0.25) {
    decision = 'penalty';
  } else if (penaltyMajors.length >= 1 || warningMajors.length >= 1) {
    decision = 'warning';
  }

  const score = Math.round(blockRatio * 90 + (penaltyMajors.length / normalizedMajors.length) * 60 + (warningMajors.length / normalizedMajors.length) * 35);
  const reasons = [
    blockMajors.length ? `专业组含hard-block专业：${blockMajors.slice(0, 6).join('、')}` : '',
    penaltyMajors.length ? `专业组含强风险专业：${penaltyMajors.slice(0, 6).join('、')}` : '',
    warningMajors.length ? `专业组含提示风险专业：${warningMajors.slice(0, 6).join('、')}` : '',
  ].filter(Boolean);

  return {
    decision,
    score,
    riskyMajors: unique(riskyMajors),
    blockMajors,
    penaltyMajors,
    warningMajors,
    riskRatio,
    blockRatio,
    reasons,
  };
}

export function isRiskBlocking(decision: MajorRiskDecision): boolean {
  return decision === 'block';
}

export function buildVolunteerAuditRiskKnowledge(): string {
  return [
    '专业风险共用口径：判断顺序必须完整表述为：官方硬限制和有调剂省份的严重专业组调剂风险优先于就业确定性；就业确定性、职业路径和本科就业质量优先于学科基础适配风险；学科基础适配风险优先于性格和兴趣偏好。家庭情况缺失时写未提供/未知。',
    '无调剂省份规则：北京、天津、上海、浙江、山东、海南、辽宁、重庆、河北、贵州等专业+院校省份不存在专业组调剂风险。majorGroup 只作为选科组、批次组或数据索引参考；不得因为同一 majorGroup 内其他专业输出“专业组调剂风险”、不得把组内其他专业当成考生可能被调剂录取的专业。',
    '有调剂省份规则：广东、江苏、福建、湖南、湖北等院校+专业组或院校+专业省份必须保留专业组调剂风险判断，并按专业组内最差可接受专业判断 hard-block / warning / pass。专业组调剂风险不得省略，也不得与专业类别数量混为一谈。',
    '专业判断：前置专家、报告专家和追问专家不得把最终志愿表包含多个专业类别作为独立风险点，不得因为最终志愿表包含多个专业类别而批评整张志愿表。必须保留并强化就业路径风险、行业周期风险、深造依赖风险、学科基础适配风险，以及有调剂省份的专业组调剂风险。',
    'hard-block 口径：官方硬限制与考生已填写信息明确冲突、黑名单、重复项、假保底、保区概率底线不达标、有调剂省份严重专业组调剂风险、就业路径明显不成立并叠加低概率冲刺，应放入 removeCandidateIds，而不是只写 warning。',
    'warning 口径：城市机会成本、学费或中外合作/校企培养模式需确认、普通行业周期争议、有调剂省份提示级专业组调剂风险、提示级体检要求、学科基础适配风险，均为提示级可保留风险。warning 可以入表或保留，但必须写具体复核事项，不得解释成整张表失败、必须替换、录上也没有意义。',
    '体检口径：专业备注写明不招色盲、色弱、单色识别能力异常等体检要求时，只有考生明确填写色盲、色弱、单色识别能力异常或相关体检备注冲突，才属于官方硬限制冲突；考生未填写体检、身高或色觉异常信息时默认满足体检、身高和色觉要求，仍建议最终核验当年招生章程和体检结论。',
    '学科基础适配风险：物理、数学、化学、生物、语文、外语等单科成绩只能用于判断学习难度和补基础需求。就业路径较好或专业壁垒较强的候选，如果存在学科基础适配风险，必须写“就业路径较好或专业壁垒较强，但考生当前单科基础与该专业课程强度存在适配风险，建议提前补基础并复核考生学习意愿”。',
    '补位项口径：refill-agent 补位项是三轮终审后为补足数量或分区结构保留的备选项，不是首选志愿或核心推荐。有调剂省份中，refill-agent 可以选择专业组调剂风险为 warning 或录取概率角色不完全理想的候选，但不得突破 hard-block、重复项、用户黑名单和官方硬限制。报告专家和追问专家必须先说明补位性质，再说明复核事项，不得因为补位项批评系统生成的最终志愿表。',
    '质量目标：普通规划阶段宁可自动扩池、补位或保留缺口，也不要为了填满数量放入 hard-block 或后续无法按同一标准解释的低质量志愿。所有专家必须用完整院校名称、专业名称、风险类型、保留理由和复核事项表达关键判断。',
  ].join('\n');
}

function matchesRule(rule: Rule, text: string): boolean {
  if (rule.exceptions?.some(pattern => pattern.test(text))) return false;
  return rule.patterns.some(pattern => pattern.test(text));
}

function isTargetMatched(majorName: string, targetMajors?: string[]): boolean {
  if (!majorName || !Array.isArray(targetMajors)) return false;
  return targetMajors.some(target => {
    const normalized = normalizeText(target);
    return normalized && (majorName.includes(normalized) || normalized.includes(majorName));
  });
}

function isPhysicsSubject(subjectType?: string): boolean {
  return String(subjectType || '').includes('物理') || String(subjectType || '').includes('理科');
}

function isHumanitiesTeachingMajor(majorName: string): boolean {
  return /思想政治教育|小学教育|学前教育|特殊教育|教育学|汉语言文学|历史学|哲学|社会学|政治学|行政管理/.test(majorName)
    && !/数学|物理|化学|计算机|教育技术|科学教育/.test(majorName);
}

function normalizeText(value: unknown): string {
  return String(value || '').replace(/\s+/g, '').trim();
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map(value => String(value || '').trim()).filter(Boolean)));
}
