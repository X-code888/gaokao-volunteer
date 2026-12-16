import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiProvider, AiProviderConfig, AiWorkload } from './ai-provider.interface';
import { DeepSeekProvider } from './deepseek.provider';
import { AnthropicProvider } from './anthropic.provider';
import { MockProvider } from './mock.provider';
import { AiSchedulerService } from '../services/ai-scheduler.service';

export enum AiProviderType {
  DEEPSEEK = 'deepseek',
  ANTHROPIC = 'anthropic',
  MOCK = 'mock',
}

@Injectable()
export class AiProviderFactory {
  private readonly logger = new Logger(AiProviderFactory.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly scheduler: AiSchedulerService,
  ) {}

  createProvider(): AiProvider {
    return this.createConfiguredProvider({
      label: 'default',
      providerType: this.configService.get<string>('AI_PROVIDER', AiProviderType.DEEPSEEK),
      apiKey: this.configService.get<string>('AI_API_KEY', ''),
      apiKeys: this.getApiKeysConfig('AI_API_KEYS', this.configService.get<string>('AI_API_KEY', '')),
      apiUrl: this.configService.get<string>('AI_API_URL', ''),
      model: this.configService.get<string>('AI_MODEL', 'deepseek-v4-pro'),
      workload: 'default',
      accountGroup: this.configService.get<string>('AI_ACCOUNT_GROUP', 'deepseek-default-account'),
      disableThinking: this.getBooleanConfig('AI_DISABLE_THINKING', true),
      timeoutMs: this.getNumberConfig('AI_TIMEOUT_MS', 60000, 10000, 300000),
      streamTimeoutMs: this.getNumberConfig('AI_STREAM_TIMEOUT_MS', 120000, 30000, 600000),
      maxTokens: this.getNumberConfig('AI_MAX_TOKENS', 4000, 1000, 64000),
    });
  }

  createVolunteerPlannerProvider(): AiProvider {
    return this.createConfiguredProvider({
      label: 'volunteer-planner',
      providerType: this.configService.get<string>('AI_VOLUNTEER_PLANNER_PROVIDER')
        || this.configService.get<string>('AI_PROVIDER', AiProviderType.DEEPSEEK),
      apiKey: this.configService.get<string>('AI_VOLUNTEER_PLANNER_API_KEY')
        || this.configService.get<string>('AI_API_KEY', ''),
      apiKeys: this.getApiKeysConfig('AI_VOLUNTEER_PLANNER_API_KEYS',
        this.configService.get<string>('AI_VOLUNTEER_PLANNER_API_KEY')
        || this.configService.get<string>('AI_API_KEY', '')),
      apiUrl: this.configService.get<string>('AI_VOLUNTEER_PLANNER_API_URL')
        || this.configService.get<string>('AI_API_URL', ''),
      model: this.configService.get<string>('AI_VOLUNTEER_PLANNER_MODEL')
        || this.configService.get<string>('AI_MODEL', 'deepseek-v4-pro'),
      workload: 'volunteer-planner',
      accountGroup: this.configService.get<string>('AI_VOLUNTEER_PLANNER_ACCOUNT_GROUP')
        || this.configService.get<string>('AI_ACCOUNT_GROUP', 'deepseek-default-account'),
      disableThinking: this.getBooleanConfig('AI_VOLUNTEER_PLANNER_DISABLE_THINKING',
        this.getBooleanConfig('AI_DISABLE_THINKING', true)),
      timeoutMs: this.getNumberConfig('AI_VOLUNTEER_PLANNER_TIMEOUT_MS', 150000, 30000, 300000),
      streamTimeoutMs: this.getNumberConfig('AI_STREAM_TIMEOUT_MS', 120000, 30000, 600000),
      maxTokens: this.getNumberConfig('AI_VOLUNTEER_PLANNER_MAX_TOKENS', 4000, 1000, 64000),
    });
  }

  createVolunteerReportProvider(): AiProvider {
    return this.createConfiguredProvider({
      label: 'volunteer-report',
      providerType: this.configService.get<string>('AI_VOLUNTEER_REPORT_PROVIDER')
        || this.configService.get<string>('AI_PROVIDER', AiProviderType.DEEPSEEK),
      apiKey: this.configService.get<string>('AI_VOLUNTEER_REPORT_API_KEY')
        || this.configService.get<string>('AI_API_KEY', ''),
      apiKeys: this.getApiKeysConfig('AI_VOLUNTEER_REPORT_API_KEYS',
        this.configService.get<string>('AI_VOLUNTEER_REPORT_API_KEY')
        || this.configService.get<string>('AI_API_KEY', '')),
      apiUrl: this.configService.get<string>('AI_VOLUNTEER_REPORT_API_URL')
        || this.configService.get<string>('AI_API_URL', ''),
      model: this.configService.get<string>('AI_VOLUNTEER_REPORT_MODEL')
        || this.configService.get<string>('AI_MODEL', 'deepseek-v4-pro'),
      workload: 'volunteer-report',
      accountGroup: this.configService.get<string>('AI_VOLUNTEER_REPORT_ACCOUNT_GROUP')
        || this.configService.get<string>('AI_ACCOUNT_GROUP', 'deepseek-default-account'),
      disableThinking: this.getBooleanConfig('AI_VOLUNTEER_REPORT_DISABLE_THINKING',
        this.getBooleanConfig('AI_DISABLE_THINKING', true)),
      timeoutMs: this.getNumberConfig('AI_VOLUNTEER_REPORT_TIMEOUT_MS', 180000, 30000, 600000),
      streamTimeoutMs: this.getNumberConfig('AI_VOLUNTEER_REPORT_STREAM_TIMEOUT_MS', 240000, 30000, 900000),
      maxTokens: this.getNumberConfig('AI_VOLUNTEER_REPORT_MAX_TOKENS', 12000, 4000, 64000),
    });
  }

  createExpertChatProvider(): AiProvider {
    return this.createConfiguredProvider({
      label: 'expert-chat',
      providerType: this.configService.get<string>('AI_EXPERT_CHAT_PROVIDER')
        || this.configService.get<string>('AI_PROVIDER', AiProviderType.DEEPSEEK),
      apiKey: this.configService.get<string>('AI_EXPERT_CHAT_API_KEY')
        || this.configService.get<string>('AI_API_KEY', ''),
      apiKeys: this.getApiKeysConfig('AI_EXPERT_CHAT_API_KEYS',
        this.configService.get<string>('AI_EXPERT_CHAT_API_KEY')
        || this.configService.get<string>('AI_API_KEY', '')),
      apiUrl: this.configService.get<string>('AI_EXPERT_CHAT_API_URL')
        || this.configService.get<string>('AI_API_URL', ''),
      model: this.configService.get<string>('AI_EXPERT_CHAT_MODEL')
        || this.configService.get<string>('AI_MODEL', 'deepseek-v4-pro'),
      workload: 'expert-chat',
      accountGroup: this.configService.get<string>('AI_EXPERT_CHAT_ACCOUNT_GROUP')
        || this.configService.get<string>('AI_ACCOUNT_GROUP', 'deepseek-default-account'),
      disableThinking: this.getBooleanConfig('AI_EXPERT_CHAT_DISABLE_THINKING', true),
      timeoutMs: this.getNumberConfig('AI_EXPERT_CHAT_TIMEOUT_MS', 60000, 10000, 300000),
      streamTimeoutMs: this.getNumberConfig('AI_STREAM_TIMEOUT_MS', 120000, 30000, 600000),
      maxTokens: this.getNumberConfig('AI_EXPERT_CHAT_MAX_TOKENS', 4000, 1000, 64000),
    });
  }

  private createConfiguredProvider(options: {
    label: string;
    providerType: string;
    apiKey: string;
    apiKeys?: string[];
    apiUrl: string;
    model: string;
    workload: AiWorkload;
    accountGroup: string;
    disableThinking: boolean;
    timeoutMs?: number;
    streamTimeoutMs?: number;
    maxTokens?: number;
  }): AiProvider {
    const providerType = options.providerType;
    const apiKeys = options.apiKeys?.filter(Boolean) || [];
    const apiKey = options.apiKey || apiKeys[0] || '';

    // 如果没有配置API密钥，使用模拟Provider
    if (providerType === AiProviderType.MOCK || (!apiKey && apiKeys.length === 0)) {
      this.logger.warn(`${options.label}: 使用本地模拟响应`);
      return new MockProvider();
    }

    const config: AiProviderConfig = {
      apiKey,
      apiKeys: apiKeys.length ? apiKeys : [apiKey],
      apiUrl: options.apiUrl,
      model: options.model,
      disableThinking: options.disableThinking,
      label: options.label,
      workload: options.workload,
      accountGroup: options.accountGroup,
      timeoutMs: options.timeoutMs,
      streamTimeoutMs: options.streamTimeoutMs,
      maxTokens: options.maxTokens,
    };

    this.logger.log(`创建AI Provider[${options.label}]: ${providerType}`);
    this.logger.log(`Model: ${config.model}`);
    this.logger.log(`Workload: ${config.workload}, keyCount=${config.apiKeys?.length || 0}`);
    if (config.disableThinking) this.logger.log('Thinking: disabled');

    switch (providerType) {
      case AiProviderType.ANTHROPIC:
        return new AnthropicProvider(config);
      case AiProviderType.DEEPSEEK:
      default:
        return new DeepSeekProvider(config, this.scheduler);
    }
  }

  private getBooleanConfig(key: string, defaultValue: boolean): boolean {
    const value = this.configService.get<string>(key);
    if (value === undefined || value === null || value === '') return defaultValue;
    return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
  }

  private getNumberConfig(key: string, defaultValue: number, min: number, max: number): number {
    const value = Number(this.configService.get<string>(key));
    if (!Number.isFinite(value)) return defaultValue;
    return Math.max(min, Math.min(max, Math.floor(value)));
  }

  private getApiKeysConfig(keysName: string, singleFallback: string): string[] {
    const raw = this.configService.get<string>(keysName)
      || this.configService.get<string>('AI_API_KEYS')
      || singleFallback
      || '';
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
}
