import { Injectable } from '@nestjs/common';
import { AiMessage, AiProvider } from './ai-provider.interface';

@Injectable()
export class MockProvider implements AiProvider {
  async chat(_messages: AiMessage[]): Promise<string> {
    return '【本地演示】未连接在线模型。本页仅演示报告流程，不提供录取判断。请先核对省份、位次、专业组、学费与选科要求，再按 README 配置模型。';
  }

  async testConnection(): Promise<boolean> {
    return false;
  }
}
