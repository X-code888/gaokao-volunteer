/**
 * 用户服务
 * 处理用户注册、登录、资料管理等功能
 */

import { post, get, put, del } from '@/utils/request';
import type { InviteSummary, LoginResult, RegisterOptions, SmsScene, UserInfo, UpdateProfilePayload } from '@/types/user.type';
import type { AddVolunteerBlacklistPayload, VolunteerBlacklistItem } from '@/types/ai.type';

/**
 * 用户注册
 * POST /api/user/register
 */
export async function register(
  phone: string,
  password: string,
  smsCode: string,
  nickname?: string,
  options?: RegisterOptions,
): Promise<LoginResult> {
  return post<LoginResult>('/user/register', { phone, password, smsCode, nickname, ...(options || {}) });
}

export async function sendSmsCode(
  phone: string,
  scene: SmsScene,
): Promise<null> {
  return post<null>('/user/sms/send-code', { phone, scene });
}

/**
 * 用户登录
 * POST /api/user/login
 */
export async function login(
  phone: string,
  password: string,
  agentCode?: string,
): Promise<LoginResult> {
  return post<LoginResult>('/user/login', { phone, password, agentCode });
}

export async function adminLogin(
  phone: string,
  password: string,
): Promise<LoginResult> {
  return post<LoginResult>('/admin/login', { phone, password });
}

export async function agentLogin(
  phone: string,
  password: string,
): Promise<LoginResult> {
  return post<LoginResult>('/admin/agent-login', { phone, password });
}

export async function resetPassword(
  phone: string,
  smsCode: string,
  password: string,
): Promise<LoginResult> {
  return post<LoginResult>('/user/password/reset', { phone, smsCode, password });
}

/**
 * 获取用户资料
 * GET /api/user/profile
 */
export async function getProfile(): Promise<UserInfo> {
  return get<UserInfo>('/user/profile');
}

export async function getInviteSummary(): Promise<InviteSummary> {
  return get<InviteSummary>('/user/invite-summary');
}

/**
 * 更新用户资料
 * PUT /api/user/profile
 */
export async function updateProfile(
  payload: UpdateProfilePayload,
): Promise<UserInfo> {
  return put<UserInfo>('/user/profile', payload);
}

/**
 * 重置用户高考资料（清空所有高考相关字段）
 * DELETE /api/user/profile/reset
 */
export async function resetProfile(): Promise<UserInfo> {
  return del<UserInfo>('/user/profile/reset');
}

export async function getVolunteerBlacklist(): Promise<VolunteerBlacklistItem[]> {
  return get<VolunteerBlacklistItem[]>('/user/volunteer-blacklist');
}

export async function addVolunteerBlacklist(
  payload: AddVolunteerBlacklistPayload,
): Promise<VolunteerBlacklistItem> {
  return post<VolunteerBlacklistItem>('/user/volunteer-blacklist', payload);
}

export async function deleteVolunteerBlacklist(id: number): Promise<null> {
  return del<null>(`/user/volunteer-blacklist/${id}`);
}
