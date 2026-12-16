export type BatchCategory = 'regular' | 'early' | 'special' | 'junior' | 'art_sports' | 'art' | 'sports' | 'other' | 'all' | 'unknown';
export type NormalizedGender = '男' | '女' | undefined;

export function normalizeBatchCategory(value?: string | null, fallback: BatchCategory | string = 'regular'): BatchCategory {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return normalizeBatchCategory(fallback, 'regular');
  if (['all', '全部', '不限'].includes(text)) return 'all';
  if (text === 'unknown') return 'unknown';
  if (text === 'other') return 'other';
  if (text === 'junior') return 'junior';
  if (text === 'art_sports' || text.includes('艺术体育') || text.includes('艺体')) return 'art_sports';
  if (text.includes('提前') || text.includes('early')) return 'early';
  if (text.includes('专项') || text.includes('special')) return 'special';
  if (text.includes('艺术') || text.includes('美术') || text.includes('音乐') || text.includes('舞蹈') || text.includes('art')) return 'art';
  if (text.includes('体育') || text.includes('sports')) return 'sports';
  if (text.includes('专科') || text.includes('高职') || text.includes('高专')) return 'junior';
  if (['regular', '普通', '普通批', '本科批', '一段', '本科普通批'].some((item) => text.includes(item))) return 'regular';
  return 'regular';
}

export function normalizeUserGender(value?: string | null): NormalizedGender {
  const text = String(value || '').trim();
  if (text === '男' || /^male$/i.test(text)) return '男';
  if (text === '女' || /^female$/i.test(text)) return '女';
  return undefined;
}

export function userGenderToRequirement(value?: string | null): 'male' | 'female' | undefined {
  const gender = normalizeUserGender(value);
  if (gender === '男') return 'male';
  if (gender === '女') return 'female';
  return undefined;
}
