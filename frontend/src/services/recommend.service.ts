/**
 * 推荐服务
 * 处理院校推荐、专业推荐等功能
 */

import { post } from '@/utils/request';
import type {
  RecommendResult,
  ByCollegeResult,
  GenerateRecommendParams,
  ByCollegeRecommendParams,
} from '@/types/recommend.type';

/**
 * 生成推荐结果
 * POST /api/recommend/generate
 */
export async function generateRecommend(
  params: GenerateRecommendParams,
): Promise<RecommendResult> {
  return post<RecommendResult>('/recommend/generate', params);
}

/**
 * 按院校查询推荐专业
 * POST /api/recommend/by-college
 */
export async function byCollegeRecommend(
  params: ByCollegeRecommendParams,
): Promise<ByCollegeResult> {
  return post<ByCollegeResult>('/recommend/by-college', params);
}
