import { Injectable, Logger } from '@nestjs/common';
import type { AiProviderConfig } from './ai-provider.interface';
import { AiMessage, AiProvider } from './ai-provider.interface';

@Injectable()
export class AnthropicProvider implements AiProvider {
  private readonly logger = new Logger(AnthropicProvider.name);
  private readonly config: AiProviderConfig;

  constructor(config: AiProviderConfig) {
    this.config = config;
  }

  async chat(messages: AiMessage[]): Promise<string> {
    const controller = new AbortController();
    const timeoutMs = this.config.timeoutMs ?? 60000;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    // 分离系统消息和用户消息
    const systemMessages = messages.filter((m) => m.role === 'system');
    const userMessages = messages.filter((m) => m.role !== 'system');

    const systemPrompt = systemMessages.map((m) => m.content).join('\n\n');

    // 构建Anthropic格式的消息
    const anthropicMessages = userMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    try {
      const response = await fetch(this.config.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: this.config.model,
          max_tokens: this.config.maxTokens ?? 4000,
          system: systemPrompt,
          messages: anthropicMessages,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`Anthropic API错误: ${response.status} - ${errorText}`);
        throw new Error(`Anthropic API错误: ${response.status}`);
      }

      const data = await response.json();
      if (data?.usage) {
        this.logger.log(
          `Anthropic usage[${this.config.label || this.config.model}/chat]: input=${data.usage.input_tokens ?? '-'}, output=${data.usage.output_tokens ?? '-'}`,
        );
      }
      return data.content[0].text;
    } catch (error: any) {
      if (error.name === 'AbortError') {
        this.logger.error(`Anthropic API 超时 (${Math.round(timeoutMs / 1000)}秒)`);
        throw new Error('AI服务响应超时，请稍后重试');
      }
      this.logger.error(`Anthropic调用失败: ${error}`);
      throw new Error('Anthropic服务暂时不可用，请稍后重试');
    } finally {
      clearTimeout(timeout);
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
}
