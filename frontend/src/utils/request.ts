/**
 * 统一请求工具
 * 自动添加认证token，统一错误处理
 */

import type { ApiResponse } from '@/types/ai.type';
import { clearAuthSession, getAuthToken } from '@/utils/authStorage';
import { clearRecommendCache } from '@/utils/recommendCache';

const BASE_URL = '/api';

type ApiRequestError = Error & {
  status?: number;
  code?: string | number;
  data?: unknown;
  apiMessage?: string;
};

function unwrapApiErrorData(errorData: any): any {
  const message = errorData?.message;
  if (Array.isArray(message)) {
    const first = message[0];
    if (first && typeof first === 'object') {
      return { ...first, statusCode: errorData?.statusCode, error: errorData?.error };
    }
  }
  if (message && typeof message === 'object') {
    return { ...message, statusCode: errorData?.statusCode, error: errorData?.error };
  }
  return errorData;
}

function normalizeErrorMessage(message: unknown, fallback: string): string {
  if (Array.isArray(message)) {
    return normalizeErrorMessage(message[0], fallback);
  }
  if (typeof message === 'string' && message.trim()) {
    return message.trim();
  }
  return fallback;
}

function buildApiRequestError(status: number | undefined, errorData: any, fallback: string): ApiRequestError {
  const apiErrorData = unwrapApiErrorData(errorData);
  const message = normalizeErrorMessage(apiErrorData?.message, fallback);
  const error = new Error(message) as ApiRequestError;
  error.name = 'ApiRequestError';
  error.status = status;
  error.data = apiErrorData;
  error.code = apiErrorData?.code;
  error.apiMessage = message;
  return error;
}

/**
 * 获取存储的token
 */
function getToken(): string {
  return getAuthToken();
}

/**
 * 统一请求方法
 */
async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = getToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };

  // 自动添加token
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${BASE_URL}${url}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    if (response.status === 401) {
      clearAuthSession();
      localStorage.removeItem('userProfile');
      clearRecommendCache();

      if (window.location.pathname !== '/login') {
        const redirect = `${window.location.pathname}${window.location.search}`;
        window.location.replace(`/login?redirect=${encodeURIComponent(redirect)}`);
      }
    }

    // 后端验证错误 message 可能是数组，取第一条
    throw buildApiRequestError(response.status, errorData, `请求失败: ${response.status}`);
  }

  const result: ApiResponse<T> = await response.json();
  if (!result || result.code !== 0) {
    throw buildApiRequestError(undefined, result, '请求失败');
  }

  return result.data as T;
}

/**
 * GET请求
 */
export function get<T>(url: string): Promise<T> {
  return request<T>(url, { method: 'GET' });
}

/**
 * POST请求
 */
export function post<T>(url: string, data?: unknown): Promise<T> {
  return request<T>(url, {
    method: 'POST',
    body: data ? JSON.stringify(data) : undefined,
  });
}

/**
 * PUT请求
 */
export function put<T>(url: string, data?: unknown): Promise<T> {
  return request<T>(url, {
    method: 'PUT',
    body: data ? JSON.stringify(data) : undefined,
  });
}

/**
 * DELETE请求
 */
export function del<T>(url: string): Promise<T> {
  return request<T>(url, { method: 'DELETE' });
}

export default { get, post, put, del };
