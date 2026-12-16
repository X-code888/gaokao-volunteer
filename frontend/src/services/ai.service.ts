/**
 * AI服务
 * 处理AI专家报告、对话等功能
 */

import { post, get, put } from '@/utils/request';
import { getAuthToken } from '@/utils/authStorage';

type ApiStreamError = Error & {
  status?: number;
  code?: string | number;
  data?: unknown;
  apiMessage?: string;
};

const STREAM_BUSY_MESSAGE = '当前服务人数过多，请稍后再试';
const STREAM_REPORT_RECOVERY_MESSAGE = '网络不稳定，报告生成中断，可继续生成';
const STREAM_NETWORK_RETRY_MESSAGE = '网络不稳定，连接中断，请稍后重试';
const STREAM_REQUEST_FAILED_MESSAGE = '请求失败，请稍后重试';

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

function buildApiStreamError(
  status: number | undefined,
  errorData: any,
  fallback: string,
  networkMessage = STREAM_NETWORK_RETRY_MESSAGE,
): ApiStreamError {
  const apiErrorData = unwrapApiErrorData(errorData);
  const message = normalizeStreamError(apiErrorData?.message || fallback, networkMessage);
  const error = new Error(message) as ApiStreamError;
  error.name = 'ApiStreamError';
  error.status = status;
  error.data = apiErrorData;
  error.code = apiErrorData?.code;
  error.apiMessage = message;
  return error;
}

import type {
  ExpertReportData,
  ExpertReportParams,
  ExpertChatData,
  ExpertChatParams,
  ChatMessage,
  SaveVolunteerTablePayload,
  SaveVolunteerTableResult,
  SavedVolunteerTableDetail,
  VolunteerTableRecheckResult,
  VolunteerTableSummary,
  VolunteerTableSupplementParams,
} from '@/types/ai.type';

/**
 * 生成AI专家报告
 */
export async function generateExpertReport(
  params: ExpertReportParams,
): Promise<ExpertReportData> {
  return post<ExpertReportData>('/ai/expert-report', params);
}

/**
 * AI专家对话
 */
export async function expertChat(
  params: ExpertChatParams,
): Promise<ExpertChatData> {
  return post<ExpertChatData>('/ai/expert-chat', params);
}

export function expertChatStream(
  params: ExpertChatParams,
  onProgress?: (message: string) => void,
  onChunk?: (chunk: string) => void,
  onDone?: (data: any) => void,
  onError?: (error: unknown) => void,
  onEvent?: (event: any) => void,
): AbortController {
  return streamPost('/api/ai/expert-chat-stream', params, onProgress, onChunk, onDone, onError, onEvent);
}

/**
 * 获取会话历史
 */
export async function getSessionHistory(
  sessionId: string,
): Promise<ChatMessage[]> {
  return get<ChatMessage[]>(`/ai/session-history?sessionId=${sessionId}`);
}

/**
 * 获取已保存志愿表列表
 */
export async function getVolunteerTables(): Promise<VolunteerTableSummary[]> {
  return get<VolunteerTableSummary[]>('/ai/volunteer-tables');
}

/**
 * 获取已保存志愿表详情
 */
export async function getVolunteerTable(id: number): Promise<SavedVolunteerTableDetail> {
  return get<SavedVolunteerTableDetail>(`/ai/volunteer-table/${id}`);
}

/**
 * 保存志愿表
 */
export async function saveVolunteerTable(
  payload: SaveVolunteerTablePayload,
): Promise<SaveVolunteerTableResult> {
  return post<SaveVolunteerTableResult>('/ai/save-volunteer-table', payload);
}

/**
 * 更新已保存志愿表
 */
export async function updateVolunteerTable(
  id: number,
  payload: SaveVolunteerTablePayload,
): Promise<SaveVolunteerTableResult> {
  return put<SaveVolunteerTableResult>(`/ai/volunteer-table/${id}`, payload);
}

/**
 * 重新风控当前志愿表（不重新生成、不覆盖用户选择）
 */
export async function recheckVolunteerTable(
  payload: SaveVolunteerTablePayload,
): Promise<VolunteerTableRecheckResult> {
  return post<VolunteerTableRecheckResult>('/ai/volunteer-table/recheck', payload);
}

/**
 * 生成AI专家报告（流式 SSE）
 */
export function generateExpertReportStream(
  params: ExpertReportParams,
  onProgress?: (message: string) => void,
  onChunk?: (chunk: string) => void,
  onDone?: (data: any) => void,
  onError?: (error: unknown) => void,
  onEvent?: (event: any) => void,
): AbortController {
  return streamPost('/api/ai/expert-report-stream', params, onProgress, onChunk, onDone, onError, onEvent);
}

export function supplementVolunteerTableStream(
  params: VolunteerTableSupplementParams,
  onProgress?: (message: string) => void,
  onDone?: (data: any) => void,
  onError?: (error: unknown) => void,
  onEvent?: (event: any) => void,
): AbortController {
  return streamPost('/api/ai/volunteer-table/supplement-stream', params, onProgress, undefined, onDone, onError, onEvent);
}

function streamPost(
  url: string,
  params: unknown,
  onProgress?: (message: string) => void,
  onChunk?: (chunk: string) => void,
  onDone?: (data: any) => void,
  onError?: (error: unknown) => void,
  onEvent?: (event: any) => void,
): AbortController {
  const controller = new AbortController();
  const networkMessage = url.includes('expert-report-stream')
    ? STREAM_REPORT_RECOVERY_MESSAGE
    : STREAM_NETWORK_RETRY_MESSAGE;

  (async () => {
    let buffer = '';
    let finished = false;
    let receivedContent = false;

    const dispatchLine = (line: string) => {
      const normalizedLine = line.replace(/\r$/, '');
      if (!normalizedLine.startsWith('data: ')) return;

      try {
        const data = JSON.parse(normalizedLine.slice(6));
        if (data.type === 'progress') onProgress?.(data.message);
        else if (data.type === 'content') {
          receivedContent = true;
          onChunk?.(data.chunk);
        }
        else if (data.type === 'done') {
          finished = true;
          onDone?.(data);
        }
        else if (data.type === 'error') {
          finished = true;
          onError?.(typeof data.message === 'object' ? data.message : normalizeStreamError(data.message));
        }
        else onEvent?.(data);
      } catch {}
    };

    const token = getAuthToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
        signal: controller.signal,
      });

      if (!response.ok) {
        let errorData: any = {};
        const rawText = await response.text();
        if (rawText) {
          try {
            errorData = JSON.parse(rawText);
          } catch {
            errorData = { message: rawText };
          }
        }
        throw buildApiStreamError(response.status, errorData, `Request failed: ${response.status}`, networkMessage);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('No response body');

      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          dispatchLine(line);
        }
      }

      const tail = decoder.decode();
      if (tail) buffer += tail;
      if (buffer) {
        for (const line of buffer.split('\n')) {
          if (line.trim()) dispatchLine(line);
        }
      }

      if (!finished) {
        if (receivedContent) {
          onDone?.({});
        } else {
          onError?.(STREAM_BUSY_MESSAGE);
        }
      }
    } catch (e: any) {
      if (e.name !== 'AbortError') {
        onError?.(e?.data || e?.code ? e : normalizeStreamError(e?.apiMessage || e?.message || e, networkMessage));
      }
    }
  })();

  return controller;
}

function normalizeStreamError(message: unknown, networkMessage = STREAM_NETWORK_RETRY_MESSAGE): string {
  const text = String(message || '').trim();
  if (!text) return STREAM_BUSY_MESSAGE;
  if (/JSON parse failed|parse failed|No response body/i.test(text)) {
    return networkMessage;
  }
  if (/Failed to fetch|NetworkError|Load failed|timeout|timed out|aborted|AbortError|ECONNRESET|ECONNABORTED|socket hang up|ERR_NETWORK|ERR_INTERNET_DISCONNECTED/i.test(text)) {
    return networkMessage;
  }
  if (/Request failed:\s*(408|499|502|503|504)\b|HTTP\s*(408|499|502|503|504)\b/i.test(text)) {
    return networkMessage;
  }
  if (/Request failed:\s*\d+\b/i.test(text)) {
    return STREAM_REQUEST_FAILED_MESSAGE;
  }
  return text;
}
