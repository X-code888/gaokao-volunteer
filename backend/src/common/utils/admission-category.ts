export type AdmissionCategory = '普通类' | '艺术类' | '体育类' | '民族类' | '三校生' | '其他';

const CATEGORY_ORDER: AdmissionCategory[] = ['普通类', '艺术类', '体育类', '民族类', '三校生', '其他'];

const ART_KEYWORDS = ['艺术', '美术', '音乐', '舞蹈', '编导', '播音', '表演', '书法', '戏剧', '影视'];

export function inferAdmissionCategory(subjectType?: string | null): AdmissionCategory {
  const text = String(subjectType || '').trim();
  if (!text) return '普通类';
  if (text.includes('体育')) return '体育类';
  if (ART_KEYWORDS.some(keyword => text.includes(keyword))) return '艺术类';
  if (text.includes('民族') || text.includes('蒙授') || text.includes('藏授') || text.includes('少数民族')) return '民族类';
  if (text.includes('三校')) return '三校生';
  return '普通类';
}

export function normalizeAdmissionCategory(
  admissionCategory?: string | null,
  subjectType?: string | null,
): AdmissionCategory {
  const text = String(admissionCategory || '').trim();
  if ((CATEGORY_ORDER as string[]).includes(text)) return text as AdmissionCategory;
  if (/艺术|美术|音乐|舞蹈|编导|播音|表演|书法|戏剧|影视/.test(text)) return '艺术类';
  if (/体育/.test(text)) return '体育类';
  if (/民族|蒙授|藏授|少数民族/.test(text)) return '民族类';
  if (/三校/.test(text)) return '三校生';
  if (/普通|综合|本科|专科/.test(text)) return '普通类';
  if (text) return '其他';
  return inferAdmissionCategory(subjectType);
}

export function compareAdmissionCategory(a: AdmissionCategory, b: AdmissionCategory): number {
  const ai = CATEGORY_ORDER.indexOf(a);
  const bi = CATEGORY_ORDER.indexOf(b);
  return (ai === -1 ? CATEGORY_ORDER.length : ai) - (bi === -1 ? CATEGORY_ORDER.length : bi);
}
