import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiQueueEvent, AiWorkload } from '../providers/ai-provider.interface';

export interface AiSchedulerAcquireOptions {
  workload: AiWorkload;
  label?: string;
  apiKeys: string[];
  accountGroup?: string;
  signal?: AbortSignal;
  onEvent?: (event: AiQueueEvent) => void;
}

export interface AiLease {
  apiKey: string;
  workload: AiWorkload;
  release: () => void;
  markFailure: (error: unknown) => void;
}

interface WorkloadQueueConfig {
  concurrency: number;
  maxWaiting: number;
  waitTimeoutMs: number;
}

interface QueueItem {
  id: number;
  workload: AiWorkload;
  label?: string;
  apiKeys: string[];
  accountGroup: string;
  onEvent?: (event: AiQueueEvent) => void;
  resolve: (lease: AiLease) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
  abortHandler?: () => void;
  signal?: AbortSignal;
}

@Injectable()
export class AiSchedulerService {
  private readonly logger = new Logger(AiSchedulerService.name);
  private readonly workloadConfigs: Record<AiWorkload, WorkloadQueueConfig>;
  private readonly globalConcurrency: number;
  private readonly globalMaxWaiting: number;
  private readonly keyConcurrency: number;
  private readonly keyCooldownMs: number;
  private readonly queues = new Map<AiWorkload, QueueItem[]>();
  private readonly activeByWorkload = new Map<AiWorkload, number>();
  private readonly activeByKey = new Map<string, number>();
  private readonly keyCursorByGroup = new Map<string, number>();
  private readonly keyCooldownUntil = new Map<string, number>();
  private globalActive = 0;
  private nextId = 1;

  constructor(private readonly configService: ConfigService) {
    this.globalConcurrency = this.getNumberConfig('AI_QUEUE_GLOBAL_CONCURRENCY', 8, 1, 500);
    this.globalMaxWaiting = this.getNumberConfig('AI_QUEUE_GLOBAL_MAX_WAITING', 120, 0, 5000);
    this.keyConcurrency = this.getNumberConfig('AI_QUEUE_KEY_CONCURRENCY', 1, 1, 500);
    this.keyCooldownMs = this.getNumberConfig('AI_QUEUE_KEY_COOLDOWN_MS', 45000, 0, 600000);
    this.workloadConfigs = {
      'expert-chat': this.readWorkloadConfig('EXPERT_CHAT', 4, 40, 120000),
      'volunteer-report': this.readWorkloadConfig('VOLUNTEER_REPORT', 1, 20, 300000),
      'volunteer-planner': this.readWorkloadConfig('VOLUNTEER_PLANNER', 1, 8, 300000),
      default: this.readWorkloadConfig('DEFAULT', 4, 40, 120000),
    };
  }

  async acquire(options: AiSchedulerAcquireOptions): Promise<AiLease> {
    const workload = options.workload || 'default';
    const config = this.workloadConfigs[workload] || this.workloadConfigs.default;
    const apiKeys = options.apiKeys.filter(Boolean);
    if (apiKeys.length === 0) {
      throw new Error('AI_API_KEY未配置');
    }

    const accountGroup = options.accountGroup || 'default';
    if (this.canRun(workload, accountGroup, apiKeys)) {
      return this.startLease(workload, apiKeys, accountGroup);
    }

    if (this.totalWaiting() >= this.globalMaxWaiting || this.getQueue(workload).length >= config.maxWaiting) {
      const event = this.buildEvent('queue_rejected', workload, '当前服务人数过多，请稍后再试');
      options.onEvent?.(event);
      throw new Error('当前服务人数过多，请稍后再试');
    }

    return new Promise<AiLease>((resolve, reject) => {
      const item: QueueItem = {
        id: this.nextId++,
        workload,
        label: options.label,
        apiKeys,
        accountGroup,
        onEvent: options.onEvent,
        resolve,
        reject,
        signal: options.signal,
      };

      const queue = this.getQueue(workload);
      queue.push(item);
      item.onEvent?.(this.buildEvent('queue_waiting', workload, 'AI请求已进入队列，正在等待空闲资源', queue.indexOf(item) + 1));

      item.timer = setTimeout(() => {
        if (this.removeQueuedItem(item)) {
          item.onEvent?.(this.buildEvent('queue_timeout', workload, '等待AI资源超时，请稍后再试'));
          reject(new Error('当前服务人数过多，请稍后再试'));
        }
      }, config.waitTimeoutMs);

      if (options.signal) {
        item.abortHandler = () => {
          if (this.removeQueuedItem(item)) {
            reject(new Error('AI请求已取消'));
          }
        };
        if (options.signal.aborted) {
          item.abortHandler();
          return;
        }
        options.signal.addEventListener('abort', item.abortHandler, { once: true });
      }

      this.drain();
    });
  }

  private canRun(workload: AiWorkload, accountGroup: string, apiKeys: string[]): boolean {
    const config = this.workloadConfigs[workload] || this.workloadConfigs.default;
    return this.globalActive < this.globalConcurrency
      && (this.activeByWorkload.get(workload) || 0) < config.concurrency
      && this.hasAvailableApiKey(accountGroup, apiKeys);
  }

  private startLease(workload: AiWorkload, apiKeys: string[], accountGroup: string): AiLease {
    const apiKey = this.pickApiKey(accountGroup, apiKeys);
    if (!apiKey) {
      throw new Error('当前AI资源已满，请稍后再试');
    }
    const keyId = this.buildKeyId(accountGroup, apiKey);
    this.globalActive++;
    this.activeByWorkload.set(workload, (this.activeByWorkload.get(workload) || 0) + 1);
    this.activeByKey.set(keyId, (this.activeByKey.get(keyId) || 0) + 1);
    let released = false;

    return {
      apiKey,
      workload,
      release: () => {
        if (released) return;
        released = true;
        this.globalActive = Math.max(0, this.globalActive - 1);
        this.activeByWorkload.set(workload, Math.max(0, (this.activeByWorkload.get(workload) || 0) - 1));
        this.activeByKey.set(keyId, Math.max(0, (this.activeByKey.get(keyId) || 0) - 1));
        this.drain();
      },
      markFailure: (error) => {
        const status = this.extractStatus(error);
        if (this.isTransientFailure(error)) {
          this.cooldownKey(keyId);
          const reason = status ? `status=${status}` : 'transient_error';
          this.logger.warn(`AI key pressure detected: workload=${workload}, accountGroup=${accountGroup}, reason=${reason}`);
        }
      },
    };
  }

  private drain(): void {
    for (const workload of ['expert-chat', 'volunteer-report', 'volunteer-planner', 'default'] as AiWorkload[]) {
      const queue = this.getQueue(workload);
      while (queue.length > 0) {
        const index = queue.findIndex((item) => this.canRun(workload, item.accountGroup, item.apiKeys));
        if (index < 0) break;
        const [item] = queue.splice(index, 1);
        this.cleanupItem(item);
        item.onEvent?.(this.buildEvent('queue_active', workload, 'AI请求开始处理'));
        item.resolve(this.startLease(workload, item.apiKeys, item.accountGroup));
      }
      queue.forEach((item, index) => {
        item.onEvent?.(this.buildEvent('queue_waiting', workload, 'AI请求仍在排队', index + 1));
      });
    }
  }

  private pickApiKey(accountGroup: string, apiKeys: string[]): string | null {
    const keys = apiKeys.filter(Boolean);
    if (keys.length === 0) return null;
    const cursor = this.keyCursorByGroup.get(accountGroup) || 0;
    for (let offset = 0; offset < keys.length; offset++) {
      const apiKey = keys[(cursor + offset) % keys.length];
      if (this.isKeyAvailable(accountGroup, apiKey)) {
        this.keyCursorByGroup.set(accountGroup, cursor + offset + 1);
        return apiKey;
      }
    }
    return null;
  }

  private hasAvailableApiKey(accountGroup: string, apiKeys: string[]): boolean {
    return apiKeys.some((apiKey) => Boolean(apiKey) && this.isKeyAvailable(accountGroup, apiKey));
  }

  private isKeyAvailable(accountGroup: string, apiKey: string): boolean {
    const keyId = this.buildKeyId(accountGroup, apiKey);
    const cooldownUntil = this.keyCooldownUntil.get(keyId) || 0;
    if (cooldownUntil > Date.now()) return false;
    if (cooldownUntil) this.keyCooldownUntil.delete(keyId);
    return (this.activeByKey.get(keyId) || 0) < this.keyConcurrency;
  }

  private cooldownKey(keyId: string): void {
    if (this.keyCooldownMs <= 0) return;
    this.keyCooldownUntil.set(keyId, Date.now() + this.keyCooldownMs);
    setTimeout(() => this.drain(), this.keyCooldownMs + 10);
  }

  private buildKeyId(accountGroup: string, apiKey: string): string {
    return `${accountGroup}:${apiKey.slice(0, 8)}:${apiKey.slice(-6)}`;
  }

  private removeQueuedItem(item: QueueItem): boolean {
    const queue = this.getQueue(item.workload);
    const index = queue.findIndex((entry) => entry.id === item.id);
    if (index < 0) return false;
    queue.splice(index, 1);
    this.cleanupItem(item);
    this.drain();
    return true;
  }

  private cleanupItem(item: QueueItem): void {
    if (item.timer) clearTimeout(item.timer);
    if (item.signal && item.abortHandler) {
      item.signal.removeEventListener('abort', item.abortHandler);
    }
  }

  private getQueue(workload: AiWorkload): QueueItem[] {
    if (!this.queues.has(workload)) this.queues.set(workload, []);
    return this.queues.get(workload)!;
  }

  private totalWaiting(): number {
    return [...this.queues.values()].reduce((sum, queue) => sum + queue.length, 0);
  }

  private buildEvent(type: AiQueueEvent['type'], workload: AiWorkload, message: string, position?: number): AiQueueEvent {
    return {
      type,
      workload,
      message,
      position,
      waiting: this.getQueue(workload).length,
      active: this.activeByWorkload.get(workload) || 0,
      globalActive: this.globalActive,
    };
  }

  private readWorkloadConfig(prefix: string, concurrency: number, maxWaiting: number, waitTimeoutMs: number): WorkloadQueueConfig {
    return {
      concurrency: this.getNumberConfig(`AI_QUEUE_${prefix}_CONCURRENCY`, concurrency, 1, 500),
      maxWaiting: this.getNumberConfig(`AI_QUEUE_${prefix}_MAX_WAITING`, maxWaiting, 0, 1000),
      waitTimeoutMs: this.getNumberConfig(`AI_QUEUE_${prefix}_WAIT_TIMEOUT_MS`, waitTimeoutMs, 1000, 900000),
    };
  }

  private getNumberConfig(key: string, defaultValue: number, min: number, max: number): number {
    const value = Number(this.configService.get<string>(key));
    if (!Number.isFinite(value)) return defaultValue;
    return Math.max(min, Math.min(max, Math.floor(value)));
  }

  private extractStatus(error: unknown): number | undefined {
    const directStatus = Number((error as any)?.status || (error as any)?.deepseekStatus);
    if (Number.isFinite(directStatus)) return directStatus;
    const text = String((error as any)?.message || error || '');
    const match = text.match(/\b(429|5\d\d)\b/);
    return match ? Number(match[1]) : undefined;
  }

  private isTransientFailure(error: unknown): boolean {
    const status = this.extractStatus(error);
    if (status === 429 || (status !== undefined && status >= 500)) return true;
    const text = String((error as any)?.message || error || '').toLowerCase();
    return /timeout|timed out|fetch failed|econnreset|etimedout|socket hang up|temporarily|overload|rate limit|too many|busy|timeout|temporarily unavailable/.test(text);
  }
}
