/**
 * 测试服务
 * 处理霍兰德职业兴趣测试等功能
 */

import { del, get, post } from '@/utils/request';
import type {
  HollandQuestion,
  HollandAnswer,
  HollandResultVo,
  HollandResultRecord,
} from '@/types/test.type';

/**
 * 获取霍兰德测试题目
 * GET /api/test/holland/questions
 */
export async function getHollandQuestions(): Promise<HollandQuestion[]> {
  return get<HollandQuestion[]>('/test/holland/questions');
}

/**
 * 提交霍兰德测试答案
 * POST /api/test/holland/submit
 */
export async function submitHolland(
  answers: HollandAnswer[],
): Promise<HollandResultVo> {
  return post<HollandResultVo>('/test/holland/submit', { answers });
}

/**
 * 获取霍兰德测试结果历史
 * GET /api/test/holland/result
 */
export async function getHollandResults(): Promise<HollandResultRecord[]> {
  return get<HollandResultRecord[]>('/test/holland/result');
}

/**
 * 清空当前账号的霍兰德测试结果
 * DELETE /api/test/holland/result
 */
export async function clearHollandResults(): Promise<{ deleted: number }> {
  return del<{ deleted: number }>('/test/holland/result');
}
