import type { RecommendResult } from '@/types/recommend.type';

const CACHE_PREFIX = 'recommend:result:';
const CACHE_VERSION = 'v5-major-reference-rank';
const CACHE_TTL = 30 * 60 * 1000;

interface CachedRecommendResult {
  key: string;
  savedAt: number;
  data: RecommendResult;
}

function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    const normalized = value.map(normalizeValue);
    if (normalized.every((item) => ['string', 'number', 'boolean'].includes(typeof item))) {
      return [...normalized].sort();
    }
    return normalized;
  }

  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        const nextValue = (value as Record<string, unknown>)[key];
        if (nextValue !== undefined && nextValue !== null && nextValue !== '') {
          acc[key] = normalizeValue(nextValue);
        }
        return acc;
      }, {});
  }

  return value;
}

export function getRecommendCacheKey(userId: number | null | undefined, params: Record<string, unknown>) {
  return `${CACHE_PREFIX}${CACHE_VERSION}:${userId ?? 'anonymous'}:${JSON.stringify(normalizeValue(params))}`;
}

export function readRecommendCache(key: string): RecommendResult | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as CachedRecommendResult;
    if (parsed.key !== key || Date.now() - parsed.savedAt > CACHE_TTL) {
      sessionStorage.removeItem(key);
      return null;
    }

    return parsed.data;
  } catch {
    sessionStorage.removeItem(key);
    return null;
  }
}

export function writeRecommendCache(key: string, data: RecommendResult) {
  const payload: CachedRecommendResult = {
    key,
    savedAt: Date.now(),
    data,
  };
  try {
    sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    clearRecommendCache();
  }
}

export function clearRecommendCache() {
  const keys: string[] = [];
  for (let i = 0; i < sessionStorage.length; i += 1) {
    const key = sessionStorage.key(i);
    if (key?.startsWith(CACHE_PREFIX)) keys.push(key);
  }
  keys.forEach((key) => sessionStorage.removeItem(key));
}
