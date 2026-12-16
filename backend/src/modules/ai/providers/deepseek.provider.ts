import { Injectable, Logger } from '@nestjs/common';
import type { AiProviderConfig } from './ai-provider.interface';
import { AiCallOptions, AiMessage, AiProvider } from './ai-provider.interface';
import { AiSchedulerService } from '../services/ai-scheduler.service';

@Injectable()
export class DeepSeekProvider implements AiProvider {
  private readonly logger = new Logger(DeepSeekProvider.name);
  private readonly config: AiProviderConfig;
  private readonly scheduler?: AiSchedulerService;

  constructor(config: AiProviderConfig, scheduler?: AiSchedulerService) {
    this.config = config;
    this.scheduler = scheduler;
  }

  async chat(messages: AiMessage[], options?: AiCallOptions): Promise<string> {
    const lease = await this.acquireLease(options);
    const controller = new AbortController();
    let abortReason: 'timeout' | 'external' | undefined;
    const abortHandler = () => {
      abortReason = 'external';
      controller.abort();
    };
    const timeoutMs = this.config.timeoutMs ?? 60000;
    const timeout = setTimeout(() => {
      abortReason = 'timeout';
      controller.abort();
    }, timeoutMs);
    if (options?.signal) {
      if (options.signal.aborted) abortHandler();
      else options.signal.addEventListener('abort', abortHandler, { once: true });
    }

    try {
      const body: Record<string, unknown> = {
        model: this.config.model,
        messages,
        temperature: 0.8,
        max_tokens: this.config.maxTokens ?? 4000,
      };
      const userId = this.normalizeUserId(options?.userId);
      if (userId) body.user_id = userId;
      if (this.config.disableThinking) {
        body.thinking = { type: 'disabled' };
      }

      const response = await fetch(this.config.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${lease.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`DeepSeek API错误: ${response.status}`);
        throw this.createProviderError(`DeepSeek API错误: ${response.status}`, response.status, errorText);
      }

      const data = await response.json();
      if (data.choices?.[0]?.finish_reason === 'length') throw this.createProviderError('模型输出达到上限', 422);
      this.logUsage('chat', data?.usage, messages, data?.choices?.[0]?.message?.content);
      return data.choices[0].message.content;
    } catch (error: any) {
      if (error.name === 'AbortError') {
        if (abortReason === 'external') {
          this.logger.warn('DeepSeek API 请求已取消');
          throw new Error('AI请求已取消');
        }
        const timeoutError = this.createProviderError('AI服务响应超时，请稍后重试', 408, 'timeout');
        lease.markFailure(timeoutError);
        this.logger.error(`DeepSeek API 超时 (${Math.round(timeoutMs / 1000)}秒)`);
        throw timeoutError;
      }
      lease.markFailure(error);
      this.logger.error(`DeepSeek调用失败: ${error}`);
      throw this.createProviderError('DeepSeek服务暂时不可用，请稍后重试', this.extractErrorStatus(error));
    } finally {
      clearTimeout(timeout);
      if (options?.signal) options.signal.removeEventListener('abort', abortHandler);
      lease.release();
    }
  }

  async *chatStream(messages: AiMessage[], options?: AiCallOptions): AsyncGenerator<string, void, unknown> {
    const lease = await this.acquireLease(options);
    const controller = new AbortController();
    let externalAbort = false;
    const abortHandler = () => {
      externalAbort = true;
      controller.abort();
    };
    const idleTimeoutMs = this.config.streamTimeoutMs ?? 120000;
    let timeoutReason: 'idle' | undefined;
    let idleTimeout: ReturnType<typeof setTimeout> | undefined;
    const resetIdleTimeout = () => {
      if (idleTimeout) clearTimeout(idleTimeout);
      idleTimeout = setTimeout(() => {
        timeoutReason = 'idle';
        controller.abort();
      }, idleTimeoutMs);
    };
    resetIdleTimeout();
    if (options?.signal) {
      if (options.signal.aborted) abortHandler();
      else options.signal.addEventListener('abort', abortHandler, { once: true });
    }

    try {
      const body: Record<string, unknown> = {
        model: this.config.model,
        messages,
        stream: true,
        max_tokens: this.config.maxTokens ?? 4000,
      };
      const userId = this.normalizeUserId(options?.userId);
      if (userId) body.user_id = userId;
      if (this.config.disableThinking) {
        body.thinking = { type: 'disabled' };
      }

      const response = await fetch(this.config.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${lease.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`DeepSeek Stream API错误: ${response.status}`);
        throw this.createProviderError(`DeepSeek API错误: ${response.status}`, response.status, errorText);
      }

      const reader = response.body?.getReader();
      if (!reader) throw this.createProviderError('DeepSeek API未返回响应内容', 502);

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        resetIdleTimeout();

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const data = trimmed.slice(6);
          if (data === '[DONE]') return;

          let parsed: any;
          try { parsed = JSON.parse(data); } catch { continue; }
          if (parsed.usage) this.logUsage('stream', parsed.usage, messages);
          const choice = parsed.choices?.[0];
          if (choice?.finish_reason === 'length') throw this.createProviderError('模型输出达到上限', 422);
          if (choice?.delta?.content) yield choice.delta.content;
        }
      }
    } catch (error: any) {
      if (error.name === 'AbortError') {
        if (timeoutReason === 'idle') {
          const timeoutError = this.createProviderError('AI服务长时间没有继续输出，请稍后重试', 408, 'stream idle timeout');
          lease.markFailure(timeoutError);
          this.logger.error(`DeepSeek Stream API 空闲超时 (${Math.round(idleTimeoutMs / 1000)}秒无输出)`);
          throw timeoutError;
        }
        if (externalAbort) {
          this.logger.warn('DeepSeek Stream API 请求已取消');
          throw new Error('AI请求已取消');
        }
        const abortError = this.createProviderError('AI服务响应被中断，请稍后重试', 408, 'stream abort');
        lease.markFailure(abortError);
        this.logger.error('DeepSeek Stream API 被中断');
        throw abortError;
      }
      lease.markFailure(error);
      throw error;
    } finally {
      if (idleTimeout) clearTimeout(idleTimeout);
      if (options?.signal) options.signal.removeEventListener('abort', abortHandler);
      lease.release();
    }
  }

  async testConnection(): Promise<boolean> {
    try {
      await this.chat([{ role: 'user', content: '测试连接' }]);
      return true;
    } catch {
      return false;
    }
  }

  private logUsage(
    mode: string,
    usage: any,
    messages: AiMessage[],
    output?: string,
  ): void {
    const label = this.config.label || this.config.model;
    if (usage) {
      this.logger.log(
        `DeepSeek usage[${label}/${mode}]: prompt=${usage.prompt_tokens ?? '-'}, completion=${usage.completion_tokens ?? '-'}, total=${usage.total_tokens ?? '-'}`,
      );
      return;
    }

    const inputChars = messages.reduce((sum, msg) => sum + (msg.content?.length || 0), 0);
    const outputChars = output?.length ?? 0;
    this.logger.log(
      `DeepSeek usage[${label}/${mode}]: usage未返回，inputChars=${inputChars}, outputChars=${outputChars}`,
    );
  }

  private createProviderError(message: string, status?: number, detail?: string): Error {
    const error = new Error(message) as Error & {
      status?: number;
      deepseekStatus?: number;
      deepseekDetail?: string;
    };
    if (Number.isFinite(status)) {
      error.status = status;
      error.deepseekStatus = status;
    }
    if (detail) error.deepseekDetail = String(detail).slice(0, 1000);
    return error;
  }

  private extractErrorStatus(error: unknown): number | undefined {
    const status = Number((error as any)?.status || (error as any)?.deepseekStatus);
    return Number.isFinite(status) ? status : undefined;
  }

  private async acquireLease(options?: AiCallOptions) {
    const apiKeys = this.config.apiKeys?.length ? this.config.apiKeys : [this.config.apiKey || ''];
    const workload = options?.workload || this.config.workload || 'default';
    if (!this.scheduler) {
      const apiKey = apiKeys.find(Boolean);
      if (!apiKey) throw new Error('AI_API_KEY未配置');
      return {
        apiKey,
        workload,
        release: () => undefined,
        markFailure: () => undefined,
      };
    }
    return this.scheduler.acquire({
      workload,
      label: this.config.label,
      apiKeys,
      accountGroup: this.config.accountGroup || 'deepseek-default-account',
      signal: options?.signal,
      onEvent: options?.queueEvents,
    });
  }

  private normalizeUserId(value?: string | number): string | undefined {
    if (value === undefined || value === null || value === '') return undefined;
    return String(value).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 512);
  }
}
