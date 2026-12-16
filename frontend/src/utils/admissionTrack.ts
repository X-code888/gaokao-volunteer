export type AdmissionCategory = '普通类' | '艺术类' | '体育类' | '民族类' | '三校生' | '其他';
export type ApplicationLevel = '本科' | '专科' | '全部';
export type BatchCategory = 'regular' | 'early' | 'special' | 'junior' | 'art_sports' | 'art' | 'sports' | 'other' | 'unknown' | 'all';

export interface AdmissionBatchOption {
  label: string;
  value: string;
  rawBatchName: string;
  batchCategory: BatchCategory;
  count?: number;
}

export interface AdmissionApplicationLevelOption {
  level: ApplicationLevel;
  batches: AdmissionBatchOption[];
}

export interface AdmissionSubjectTypeOption {
  subjectType: string;
  applicationLevels: AdmissionApplicationLevelOption[];
}

export interface AdmissionCategoryOption {
  category: AdmissionCategory;
  subjectTypes: Array<string | AdmissionSubjectTypeOption>;
}

export interface AdmissionTrackOption {
  province: string;
  categories: AdmissionCategoryOption[];
}

export const ADMISSION_CATEGORY_ORDER: AdmissionCategory[] = [
  '普通类',
  '艺术类',
  '体育类',
  '民族类',
  '三校生',
  '其他',
];

const ART_KEYWORDS = ['艺术', '美术', '音乐', '舞蹈', '播音', '编导', '表演', '书法', '戏剧', '影视'];

export function inferAdmissionCategory(subjectType?: string | null): AdmissionCategory {
  const value = String(subjectType || '').trim();
  if (!value) return '普通类';
  if (value.includes('体育')) return '体育类';
  if (ART_KEYWORDS.some(keyword => value.includes(keyword))) return '艺术类';
  if (value.includes('民族') || value.includes('蒙授') || value.includes('藏授') || value.includes('少数民族')) return '民族类';
  if (value.includes('三校')) return '三校生';
  return '普通类';
}

export function normalizeAdmissionCategory(
  category?: string | null,
  subjectType?: string | null,
): AdmissionCategory {
  const value = String(category || '').trim();
  if ((ADMISSION_CATEGORY_ORDER as string[]).includes(value)) return value as AdmissionCategory;
  if (value.includes('民族') || value.includes('蒙授') || value.includes('藏授') || value.includes('少数民族')) return '民族类';
  if (value.includes('三校')) return '三校生';
  if (value) return inferAdmissionCategory(value);
  return inferAdmissionCategory(subjectType);
}

export function sortAdmissionCategories<T extends { category: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const ai = ADMISSION_CATEGORY_ORDER.indexOf(normalizeAdmissionCategory(a.category));
    const bi = ADMISSION_CATEGORY_ORDER.indexOf(normalizeAdmissionCategory(b.category));
    return ai - bi || a.category.localeCompare(b.category, 'zh-Hans-CN');
  });
}
