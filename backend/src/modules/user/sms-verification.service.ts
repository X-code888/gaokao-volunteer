import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import Dypnsapi20170525, {
  CheckSmsVerifyCodeRequest,
  SendSmsVerifyCodeRequest,
} from '@alicloud/dypnsapi20170525';
import { $OpenApiUtil } from '@alicloud/openapi-core';
import { Prisma } from '@prisma/client';
import { createHmac, randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

export type SmsScene = 'register' | 'reset_password';
type SmsAction = 'send' | 'check';
type SmsStatus = 'sent' | 'skipped' | 'verified' | 'failed' | 'blocked';

interface SmsLogInput {
  phone: string;
  ip: string;
  scene: SmsScene;
  action: SmsAction;
  status: SmsStatus;
  blockedReason?: string;
  providerCode?: string;
  providerRequestId?: string;
  bizId?: string;
  outId?: string;
}

interface SendCodeOptions {
  skipProvider?: boolean;
}

interface AliyunSmsConfig {
  accessKeyId: string;
  accessKeySecret: string;
  signName: string;
  templateCode: string;
  schemeName?: string;
  endpoint: string;
  validSeconds: number;
  intervalSeconds: number;
}

@Injectable()
export class SmsVerificationService implements OnModuleInit {
  private readonly logger = new Logger(SmsVerificationService.name);
  private client?: Dypnsapi20170525;
  private readonly hashSecret =
    process.env.SMS_HASH_SECRET ||
    process.env.JWT_SECRET ||
    'gaokao-sms-verification-log';

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await this.prisma.smsVerificationLog.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
      });
    } catch (error) {
      this.logger.warn(`短信验证码日志清理失败: ${this.getErrorMessage(error)}`);
    }
  }

  async sendCode(
    phone: string,
    scene: SmsScene,
    ip: string,
    options: SendCodeOptions = {},
  ): Promise<void> {
    await this.enforceSendLimits(phone, scene, ip);

    const outId = `${scene}-${Date.now()}-${randomUUID()}`;
    if (options.skipProvider) {
      await this.recordEvent({ phone, scene, ip, action: 'send', status: 'skipped', outId });
      return;
    }

    const config = this.getAliyunConfig();

    try {
      const response = await this.getClient(config).sendSmsVerifyCode(
        new SendSmsVerifyCodeRequest({
          phoneNumber: phone,
          countryCode: '86',
          signName: config.signName,
          templateCode: config.templateCode,
          schemeName: config.schemeName,
          templateParam: JSON.stringify({
            code: '##code##',
            min: String(Math.ceil(config.validSeconds / 60)),
          }),
          validTime: config.validSeconds,
          interval: config.intervalSeconds,
          codeType: 1,
          codeLength: 6,
          duplicatePolicy: 1,
          returnVerifyCode: false,
          outId,
        }),
      );

      const body = response.body;
      if (!body?.success || body.code !== 'OK') {
        await this.recordEvent({
          phone,
          scene,
          ip,
          action: 'send',
          status: 'failed',
          providerCode: body?.code,
          providerRequestId: body?.model?.requestId || body?.requestId,
          bizId: body?.model?.bizId,
          outId,
        });
        this.logger.warn(`短信验证码发送失败: code=${body?.code || 'UNKNOWN'}`);
        throw new ServiceUnavailableException('验证码发送失败，请稍后再试');
      }

      await this.recordEvent({
        phone,
        scene,
        ip,
        action: 'send',
        status: 'sent',
        providerCode: body.code,
        providerRequestId: body.model?.requestId || body.requestId,
        bizId: body.model?.bizId,
        outId: body.model?.outId || outId,
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;

      await this.recordEvent({
        phone,
        scene,
        ip,
        action: 'send',
        status: 'failed',
        providerCode: this.getProviderCode(error),
        providerRequestId: this.getProviderRequestId(error),
        outId,
      });
      this.logger.warn(`短信验证码发送异常: ${this.getErrorMessage(error)}`);
      throw new ServiceUnavailableException('验证码服务暂不可用，请稍后再试');
    }
  }

  async verifyCode(
    phone: string,
    scene: SmsScene,
    smsCode: string,
    ip: string,
  ): Promise<void> {
    await this.enforceCheckLimits(phone, scene, ip);

    const config = this.getAliyunConfig();
    const outId = `${scene}-check-${Date.now()}-${randomUUID()}`;

    try {
      const response = await this.getClient(config).checkSmsVerifyCode(
        new CheckSmsVerifyCodeRequest({
          phoneNumber: phone,
          countryCode: '86',
          schemeName: config.schemeName,
          verifyCode: smsCode,
          caseAuthPolicy: 1,
          outId,
        }),
      );

      const body = response.body;
      const passed =
        body?.success === true &&
        body.code === 'OK' &&
        body.model?.verifyResult === 'PASS';

      await this.recordEvent({
        phone,
        scene,
        ip,
        action: 'check',
        status: passed ? 'verified' : 'failed',
        providerCode: body?.code,
        outId: body?.model?.outId || outId,
      });

      if (!passed) throw new BadRequestException('验证码错误或已过期');
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof HttpException) throw error;

      const providerCode = this.getProviderCode(error);
      const providerRequestId = this.getProviderRequestId(error);
      await this.recordEvent({
        phone,
        scene,
        ip,
        action: 'check',
        status: 'failed',
        providerCode,
        providerRequestId,
        outId,
      });
      if (providerCode === 'isv.ValidateFail') {
        throw new BadRequestException('验证码错误或已过期');
      }
      this.logger.warn(`短信验证码校验异常: ${this.getErrorMessage(error)}`);
      throw new ServiceUnavailableException('验证码服务暂不可用，请稍后再试');
    }
  }

  private async enforceSendLimits(phone: string, scene: SmsScene, ip: string): Promise<void> {
    const phoneHash = this.hash(phone);
    const ipHash = this.hash(this.normalizeIp(ip));
    const now = Date.now();
    const intervalSeconds = this.getIntEnv('SMS_LIMIT_PHONE_INTERVAL_SECONDS', 60);

    const lastInterval = await this.countEvents({
      phoneHash,
      action: 'send',
      status: { in: ['sent', 'skipped'] },
      createdAt: { gte: new Date(now - intervalSeconds * 1000) },
    });
    if (lastInterval > 0) await this.blockAndThrow(phone, scene, ip, 'send', 'phone_interval');

    const hourlyByPhone = await this.countEvents({
      phoneHash,
      action: 'send',
      status: { in: ['sent', 'skipped'] },
      createdAt: { gte: new Date(now - 60 * 60 * 1000) },
    });
    if (hourlyByPhone >= this.getIntEnv('SMS_LIMIT_PHONE_HOURLY', 5)) {
      await this.blockAndThrow(phone, scene, ip, 'send', 'phone_hourly');
    }

    const dailyByPhone = await this.countEvents({
      phoneHash,
      action: 'send',
      status: { in: ['sent', 'skipped'] },
      createdAt: { gte: new Date(now - 24 * 60 * 60 * 1000) },
    });
    if (dailyByPhone >= this.getIntEnv('SMS_LIMIT_PHONE_DAILY', 10)) {
      await this.blockAndThrow(phone, scene, ip, 'send', 'phone_daily');
    }

    const hourlyByIp = await this.countEvents({
      ipHash,
      action: 'send',
      status: { in: ['sent', 'skipped'] },
      createdAt: { gte: new Date(now - 60 * 60 * 1000) },
    });
    if (hourlyByIp >= this.getIntEnv('SMS_LIMIT_IP_HOURLY', 30)) {
      await this.blockAndThrow(phone, scene, ip, 'send', 'ip_hourly');
    }

    const dailyByIp = await this.countEvents({
      ipHash,
      action: 'send',
      status: { in: ['sent', 'skipped'] },
      createdAt: { gte: new Date(now - 24 * 60 * 60 * 1000) },
    });
    if (dailyByIp >= this.getIntEnv('SMS_LIMIT_IP_DAILY', 200)) {
      await this.blockAndThrow(phone, scene, ip, 'send', 'ip_daily');
    }
  }

  private async enforceCheckLimits(phone: string, scene: SmsScene, ip: string): Promise<void> {
    const phoneHash = this.hash(phone);
    const ipHash = this.hash(this.normalizeIp(ip));
    const since = new Date(Date.now() - 60 * 60 * 1000);

    const hourlyByPhone = await this.countEvents({
      phoneHash,
      action: 'check',
      status: { in: ['failed'] },
      createdAt: { gte: since },
    });
    if (hourlyByPhone >= this.getIntEnv('SMS_LIMIT_VERIFY_PHONE_HOURLY', 10)) {
      await this.blockAndThrow(phone, scene, ip, 'check', 'verify_phone_hourly');
    }

    const hourlyByIp = await this.countEvents({
      ipHash,
      action: 'check',
      status: { in: ['failed'] },
      createdAt: { gte: since },
    });
    if (hourlyByIp >= this.getIntEnv('SMS_LIMIT_VERIFY_IP_HOURLY', 60)) {
      await this.blockAndThrow(phone, scene, ip, 'check', 'verify_ip_hourly');
    }
  }

  private countEvents(where: Prisma.SmsVerificationLogWhereInput) {
    return this.prisma.smsVerificationLog.count({ where });
  }

  private async blockAndThrow(
    phone: string,
    scene: SmsScene,
    ip: string,
    action: SmsAction,
    reason: string,
  ): Promise<never> {
    await this.recordEvent({ phone, scene, ip, action, status: 'blocked', blockedReason: reason });
    const message =
      action === 'send'
        ? '验证码发送过于频繁，请稍后再试'
        : '验证码校验过于频繁，请稍后再试';
    throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
  }

  private async recordEvent(input: SmsLogInput): Promise<void> {
    await this.prisma.smsVerificationLog.create({
      data: {
        phoneHash: this.hash(input.phone),
        ipHash: this.hash(this.normalizeIp(input.ip)),
        phoneMasked: this.maskPhone(input.phone),
        scene: input.scene,
        action: input.action,
        status: input.status,
        blockedReason: input.blockedReason,
        providerCode: input.providerCode,
        providerRequestId: input.providerRequestId,
        bizId: input.bizId,
        outId: input.outId,
      },
    });
  }

  private getAliyunConfig(): AliyunSmsConfig {
    const accessKeyId = process.env.ALIBABA_CLOUD_ACCESS_KEY_ID || '';
    const accessKeySecret = process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET || '';
    const signName = process.env.ALIYUN_SMS_SIGN_NAME || '';
    const templateCode = process.env.ALIYUN_SMS_TEMPLATE_CODE || '';
    const missing = [
      ['ALIBABA_CLOUD_ACCESS_KEY_ID', accessKeyId],
      ['ALIBABA_CLOUD_ACCESS_KEY_SECRET', accessKeySecret],
      ['ALIYUN_SMS_SIGN_NAME', signName],
      ['ALIYUN_SMS_TEMPLATE_CODE', templateCode],
    ]
      .filter(([, value]) => !value)
      .map(([name]) => name);

    if (missing.length > 0) {
      throw new ServiceUnavailableException(`短信服务配置缺失: ${missing.join(', ')}`);
    }

    const validMinutes = this.getIntEnv('ALIYUN_SMS_VALID_MINUTES', 5);
    return {
      accessKeyId,
      accessKeySecret,
      signName,
      templateCode,
      schemeName: process.env.ALIYUN_SMS_SCHEME_NAME || undefined,
      endpoint: process.env.ALIYUN_SMS_ENDPOINT || 'dypnsapi.aliyuncs.com',
      validSeconds: validMinutes * 60,
      intervalSeconds: this.getIntEnv('SMS_LIMIT_PHONE_INTERVAL_SECONDS', 60),
    };
  }

  private getClient(config: AliyunSmsConfig): Dypnsapi20170525 {
    if (!this.client) {
      this.client = new Dypnsapi20170525(
        new $OpenApiUtil.Config({
          accessKeyId: config.accessKeyId,
          accessKeySecret: config.accessKeySecret,
          endpoint: config.endpoint,
        }),
      );
    }
    return this.client;
  }

  private getIntEnv(name: string, fallback: number): number {
    const value = Number.parseInt(process.env[name] || '', 10);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }

  private hash(value: string): string {
    return createHmac('sha256', this.hashSecret).update(value).digest('hex');
  }

  private maskPhone(phone: string): string {
    return phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
  }

  private normalizeIp(ip: string): string {
    return (ip || 'unknown').replace(/^::ffff:/, '').trim() || 'unknown';
  }

  private getProviderCode(error: unknown): string | undefined {
    return this.getErrorDataField(error, 'Code') || this.getErrorDataField(error, 'code');
  }

  private getProviderRequestId(error: unknown): string | undefined {
    return (
      this.getErrorDataField(error, 'RequestId') ||
      this.getErrorDataField(error, 'requestId')
    );
  }

  private getErrorDataField(error: unknown, field: string): string | undefined {
    const data = (error as { data?: Record<string, unknown> })?.data;
    const value = data?.[field];
    return typeof value === 'string' ? value : undefined;
  }

  private getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
