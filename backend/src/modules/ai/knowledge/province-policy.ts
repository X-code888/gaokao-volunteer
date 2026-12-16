/**
 * 各省志愿填报政策（2025年已验证版）
 * 数据来源：各省教育考试院官方政策
 *
 * 用于志愿表生成：根据省份确定志愿数量、每组专业数、是否服从调剂
 */

export interface ProvincePolicy {
  mode: '专业+院校' | '院校+专业组' | '院校+专业';
  examMode: '3+3' | '3+1+2' | '传统文理';
  volunteers: number;        // 本科批志愿数
  majorsPerVolunteer: number; // 每志愿/每组专业数
  adjustment: boolean;        // 是否有服从调剂选项
  rushRatio: number;          // 冲占比
  stableRatio: number;        // 稳占比
  safeRatio: number;          // 保占比
  // 新增字段
  adjustmentRisk: string;     // 不服从调剂的风险说明
  batchName: string;          // 批次名称
  deliveryRule: string;       // 投档规则
  firstNewGaokaoYear?: number; // 首次新高考年份
  specialNotes?: string;      // 特殊说明
}

const POLICY_DATA: Record<string, ProvincePolicy> = {
  // ====== 新高考3+3模式（6个省）—— 专业+院校模式，无调剂 ======
  '北京': {
    mode: '专业+院校', examMode: '3+3', volunteers: 30, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业，分数不够直接滑到下一个志愿。',
    batchName: '本科普通批', deliveryRule: '平行志愿',
  },
  '天津': {
    mode: '专业+院校', examMode: '3+3', volunteers: 50, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业。',
    batchName: '本科普通批A阶段', deliveryRule: '平行志愿',
  },
  '上海': {
    mode: '专业+院校', examMode: '3+3', volunteers: 24, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业。',
    batchName: '本科普通批', deliveryRule: '平行志愿',
  },
  '浙江': {
    mode: '专业+院校', examMode: '3+3', volunteers: 80, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业。',
    batchName: '普通类', deliveryRule: '平行志愿',
  },
  '山东': {
    mode: '专业+院校', examMode: '3+3', volunteers: 96, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业。',
    batchName: '常规批', deliveryRule: '平行志愿',
  },
  '海南': {
    mode: '专业+院校', examMode: '3+3', volunteers: 24, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业。',
    batchName: '本科普通批', deliveryRule: '平行志愿',
  },

  // ====== 新高考3+1+2 院校+专业组模式（20个省）—— 有调剂 ======
  '广东': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂且所填6个专业均未录取→被退档→该批次后续志愿全部作废，只能等征集志愿（补录），征集志愿院校和专业选择很少。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2021,
  },
  '福建': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 40, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2021,
  },
  '湖南': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2021,
  },
  '湖北': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2021,
  },
  '江苏': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 40, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2021,
  },
  '安徽': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2024,
  },
  '江西': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2024,
  },
  '贵州': {
    mode: '专业+院校', examMode: '3+1+2', volunteers: 96, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业，分数不够直接滑到下一个志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2024,
    specialNotes: '96个志愿，采用专业+院校模式（类似山东、浙江），无调剂',
  },
  '甘肃': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2024,
  },
  '黑龙江': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 40, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2024,
  },
  '吉林': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 40, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2024,
  },
  '广西': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 40, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2024,
  },
  '山西': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2025,
  },
  '河南': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 48, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '本科批必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。提前批为"专业+院校"模式（64个志愿），无调剂。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2025,
    specialNotes: '本科批48个志愿（非标准45）；提前批64个"专业+院校"志愿（无调剂）；特殊类型批1个院校专业组志愿',
  },
  '四川': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2025,
  },
  '云南': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 40, majorsPerVolunteer: 10,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2025,
    specialNotes: '每组可填10个专业（非标准6个），数据来源：云南省招生考试院官网2025年1月23日发布的实施方案',
  },
  '陕西': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2025,
  },
  '内蒙古': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 12,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2025,
    specialNotes: '每组可填12个专业（全国最多，其他省份均为6个）；已取消原来的"动态排名、精确定位"实时填报方式，改为标准平行志愿',
  },
  '宁夏': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2025,
  },
  '青海': {
    mode: '院校+专业组', examMode: '3+1+2', volunteers: 45, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '必须勾选服从调剂！不服从调剂→退档→后续志愿作废，只能等征集志愿。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2025,
  },

  // ====== 新高考3+1+2 专业+院校模式（3个省）—— 无调剂 ======
  '辽宁': {
    mode: '专业+院校', examMode: '3+1+2', volunteers: 112, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业。112个志愿，全国最多。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2021,
    specialNotes: '112个志愿，全国所有省份中最多',
  },
  '重庆': {
    mode: '专业+院校', examMode: '3+1+2', volunteers: 96, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2021,
  },
  '河北': {
    mode: '专业+院校', examMode: '3+1+2', volunteers: 96, majorsPerVolunteer: 1,
    adjustment: false, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '不存在调剂。每个志愿=1个院校+1个专业，投档即录取该专业。',
    batchName: '本科批', deliveryRule: '平行志愿', firstNewGaokaoYear: 2021,
  },

  // ====== 老高考模式（2个省）—— 院校+专业模式，有调剂 ======
  '西藏': {
    mode: '院校+专业', examMode: '传统文理', volunteers: 10, majorsPerVolunteer: 4,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '本科一批/二批必须勾选服从调剂！不服从调剂→退档→后续志愿作废。提前批为顺序志愿（3个志愿），不服从调剂风险更大。',
    batchName: '本科一批/二批', deliveryRule: '本科一批/二批平行志愿，提前批顺序志愿',
    specialNotes: '分汉族和少数民族两套分数线；提前批为顺序志愿，第一志愿极其重要',
  },
  '新疆': {
    mode: '院校+专业', examMode: '传统文理', volunteers: 9, majorsPerVolunteer: 6,
    adjustment: true, rushRatio: 0.20, stableRatio: 0.45, safeRatio: 0.35,
    adjustmentRisk: '本科一批/二批必须勾选服从调剂！不服从调剂→退档→后续志愿作废。提前批（4个志愿）无服从调剂。',
    batchName: '本科一批', deliveryRule: '平行志愿',
    specialNotes: '本科一批9个志愿，本科二批18个志愿；2027年起实施新高考3+1+2',
  },
};

/**
 * 获取省份志愿填报政策
 */
export function getProvincePolicy(province: string): ProvincePolicy | null {
  return POLICY_DATA[province] || null;
}

/**
 * 计算冲/稳/保各档志愿数量
 */
export function calculateVolunteerAllocation(
  province: string,
): { rush: number; stable: number; safe: number; total: number } | null {
  const policy = getProvincePolicy(province);
  if (!policy) return null;

  const total = policy.volunteers;
  const rush = Math.round(total * policy.rushRatio);
  const safe = Math.round(total * policy.safeRatio);
  const stable = total - rush - safe;

  return { rush, stable, safe, total };
}

/**
 * 获取所有省份列表（用于前端展示）
 */
export function getAllProvincePolicies(): Record<string, ProvincePolicy> {
  return { ...POLICY_DATA };
}

/**
 * 生成政策摘要文本（用于 AI prompt）
 */
export function getPolicySummaryForPrompt(province: string): string {
  const policy = getProvincePolicy(province);
  if (!policy) return `${province}的志愿政策数据暂缺，请用户自行确认。`;

  let summary = `${province}志愿填报政策：
- 高考模式：${policy.examMode}
- 志愿模式：${policy.mode}
- 批次：${policy.batchName}
- 本科批志愿数：${policy.volunteers}个
- 每${policy.mode === '院校+专业组' ? '组' : '志愿'}专业数：${policy.majorsPerVolunteer}个
- 投档规则：${policy.deliveryRule}
- 服从调剂：${policy.adjustment ? '有' : '无（不存在调剂）'}`;

  if (policy.adjustment) {
    summary += `\n- ⚠️ 调剂风险：${policy.adjustmentRisk}`;
  } else {
    summary += `\n- 调剂说明：${policy.adjustmentRisk}`;
  }

  const allocation = calculateVolunteerAllocation(province);
  if (allocation) {
    summary += `\n- 建议分配：冲${allocation.rush}个、稳${allocation.stable}个、保${allocation.safe}个`;
  }

  if (policy.specialNotes) {
    summary += `\n- 特别说明：${policy.specialNotes}`;
  }

  if (policy.firstNewGaokaoYear) {
    summary += `\n- 首次新高考：${policy.firstNewGaokaoYear}年`;
  }

  return summary;
}

/**
 * 生成调剂风险提示（用于志愿表生成时的AI提示）
 */
export function getAdjustmentWarningForPrompt(province: string): string {
  const policy = getProvincePolicy(province);
  if (!policy) return '';

  if (!policy.adjustment) {
    return `${province}采用"${policy.mode}"模式，每个志愿精确到1个专业，不存在服从调剂的问题。分数不够该专业分数线直接滑到下一个志愿，不会被退档。`;
  }

  return `${province}采用"${policy.mode}"模式，有服从调剂选项。${policy.adjustmentRisk}`;
}
