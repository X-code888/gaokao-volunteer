import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import { signAppJwt, type AppTokenUse } from '../../common/auth/app-jwt';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { AddVolunteerBlacklistDto, ResetPasswordDto, SendSmsCodeDto } from './dto/extra-user.dto';
import { SmsVerificationService } from './sms-verification.service';

const EXPIRES: Record<AppTokenUse, number> = { user: 7 * 86400, agent: 8 * 3600, admin: 2 * 3600 };
const CURRENT_TERMS_VERSION = '2026-06-17';
const USER_INVITE_REBATE_PERCENT_KEY = 'user_invite_rebate_percent_bps';
const DEFAULT_USER_INVITE_REBATE_PERCENT_BPS = 500;

interface RegisterOptions {
  termsAccepted?: boolean;
  termsVersion?: string;
  agentCode?: string;
  inviteCode?: string;
  ip?: string;
  userAgent?: string;
}

interface LoginOptions {
  agentCode?: string;
  ip?: string;
  userAgent?: string;
}

interface UserRow {
  id: number;
  phone: string;
  password?: string;
  role: string | null;
  nickname: string | null;
  avatar: string | null;
  province: string | null;
  admissionCategory: string | null;
  subjectType: string | null;
  rank: number | null;
  score: number | null;
  subjectScores: any;
  gender: string | null;
  heightCm: number | null;
  hasColorBlindness: boolean | number | null;
  hasColorWeakness: boolean | number | null;
  medicalRestrictionNotes: string | null;
  hollandCode: string | null;
  selectedSubjects: string | null;
  examMode: string | null;
  firstSubject: string | null;
  inviteCode: string | null;
  invitedByUserId: number | null;
  invitedAt: Date | null;
  termsAcceptedAt: Date | null;
  termsVersion: string | null;
  createdAt: Date;
}

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly smsVerification: SmsVerificationService,
  ) {}

  async register(phone: string, password: string, smsCode: string, nickname?: string, options: RegisterOptions = {}) {
    if (!options.termsAccepted) throw new BadRequestException('请先阅读并同意平台协议、隐私政策和 AI 免责声明');
    if (await this.findByPhone(phone, true)) throw new ConflictException('手机号已注册');
    await this.smsVerification.verifyCode(phone, 'register', smsCode, options.ip || 'unknown');
    const inviter = options.inviteCode ? await this.findInviterByCode(options.inviteCode) : null;
    if (options.inviteCode && !inviter) throw new BadRequestException('邀请码不存在或已失效');
    const hashed = await bcrypt.hash(password, 10);
    const inviteCode = await this.generateInviteCode();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO users (phone, password, nickname, role, inviteCode, invitedByUserId, invitedAt, termsAcceptedAt, termsVersion, termsAcceptedIpHash, termsAcceptedUserAgent, createdAt, updatedAt)
       VALUES (?, ?, ?, 'user', ?, ?, IF(? IS NULL, NULL, NOW()), NOW(), ?, ?, ?, NOW(), NOW())`,
      phone,
      hashed,
      nickname || `user${phone.slice(-4)}`,
      inviteCode,
      inviter?.id ?? null,
      inviter?.id ?? null,
      this.cleanTermsVersion(options.termsVersion),
      this.hashOptional(options.ip),
      this.truncate(options.userAgent, 300),
    );
    const user = await this.findByPhone(phone);
    if (!user) throw new Error('注册成功但读取账号失败');
    await this.recordAgentAttribution(user.id, options.agentCode, options.ip, options.userAgent);
    return this.withToken(user, 'user');
  }

  async login(phone: string, password: string, tokenUse: AppTokenUse = 'user', options: LoginOptions = {}) {
    const user = await this.findByPhone(phone, true);
    if (!user?.password) throw new UnauthorizedException('手机号或密码错误');
    if (!(await bcrypt.compare(password, user.password))) throw new UnauthorizedException('手机号或密码错误');
    const role = user.role || 'user';
    if (tokenUse === 'admin' && role !== 'admin') throw new UnauthorizedException('手机号或密码错误');
    if (tokenUse === 'agent' && role !== 'agent') throw new UnauthorizedException('当前账号不是代理账号');
    if (tokenUse === 'user') await this.recordAgentAttribution(user.id, options.agentCode, options.ip, options.userAgent);
    return this.withToken(await this.syncHollandCodeFromLatestResult(user), tokenUse);
  }

  async getProfile(userId: number) {
    const user = await this.findById(userId);
    if (!user) throw new NotFoundException('用户不存在');
    return this.toUserVo(await this.syncHollandCodeFromLatestResult(user));
  }

  async getInviteSummary(userId: number, baseUrl: string) {
    const inviteCode = await this.ensureInviteCode(userId);
    const [inviteRows, rebateRows, recentRows, percentBps] = await Promise.all([
      this.prisma.$queryRawUnsafe<any[]>('SELECT COUNT(*) AS count FROM users WHERE invitedByUserId = ?', userId),
      this.prisma.$queryRawUnsafe<any[]>('SELECT status, COUNT(*) AS count, COALESCE(SUM(amountCents), 0) AS amountCents FROM user_invite_rebate_records WHERE inviterUserId = ? GROUP BY status', userId),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT r.publicId, r.status, r.amountCents, r.percentBps, r.createdAt, r.updatedAt, r.paidAt, u.phone, u.nickname, o.orderNo, o.amountCents AS orderAmountCents, o.paidAmountCents
         FROM user_invite_rebate_records r
         LEFT JOIN users u ON u.id = r.inviteeUserId
         LEFT JOIN payment_orders o ON o.id = r.orderId
         WHERE r.inviterUserId = ? ORDER BY r.createdAt DESC LIMIT 20`, userId,
      ),
      this.readInviteRebatePercentBps(),
    ]);
    const byStatus = new Map<string, { count: number; amountCents: number }>();
    for (const row of rebateRows) byStatus.set(row.status, { count: Number(row.count || 0), amountCents: Number(row.amountCents || 0) });
    const pendingAmountCents = (byStatus.get('pending_review')?.amountCents || 0) + (byStatus.get('approved')?.amountCents || 0);
    const paidAmountCents = byStatus.get('paid')?.amountCents || 0;
    const voidedAmountCents = byStatus.get('voided')?.amountCents || 0;
    return {
      inviteCode,
      inviteUrl: `${baseUrl.replace(/\/$/, '')}/login?inviteCode=${encodeURIComponent(inviteCode)}`,
      invitedCount: Number(inviteRows[0]?.count || 0),
      pendingAmountCents,
      paidAmountCents,
      voidedAmountCents,
      totalEarnedCents: pendingAmountCents + paidAmountCents,
      rules: {
        percentBps,
        percentText: `${this.formatPercent(percentBps)}%`,
        text: `邀请好友注册并完成非代理归因的有效订单后，按订单实付金额的 ${this.formatPercent(percentBps)}% 生成返现记录。返现需人工审核，第一版采用线下打款。`,
      },
      recentRecords: recentRows.map((row) => ({
        publicId: row.publicId,
        status: row.status,
        amountCents: Number(row.amountCents || 0),
        percentBps: Number(row.percentBps || 0),
        orderNo: row.orderNo || null,
        orderAmountCents: row.orderAmountCents == null ? null : Number(row.orderAmountCents),
        paidAmountCents: row.paidAmountCents == null ? null : Number(row.paidAmountCents),
        invitee: { phone: this.maskPhone(row.phone), nickname: row.nickname || null },
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        paidAt: row.paidAt || null,
      })),
    };
  }

  async updateProfile(userId: number, dto: UpdateProfileDto) {
    const allowed = ['nickname','avatar','province','admissionCategory','subjectType','rank','score','subjectScores','gender','heightCm','hasColorBlindness','hasColorWeakness','medicalRestrictionNotes','selectedSubjects','examMode','firstSubject'];
    const sets: string[] = [];
    const values: any[] = [];
    for (const key of allowed) {
      if ((dto as any)[key] === undefined) continue;
      sets.push(`\`${key}\` = ?`);
      const value = (dto as any)[key];
      values.push(key === 'subjectScores' && value != null ? JSON.stringify(value) : value);
    }
    if (sets.length) {
      values.push(userId);
      await this.prisma.$executeRawUnsafe(`UPDATE users SET ${sets.join(', ')}, updatedAt = NOW() WHERE id = ?`, ...values);
    }
    return this.getProfile(userId);
  }

  async sendSmsCode(phone: string, scene: 'register' | 'reset_password', ip = 'unknown') {
    const existing = await this.findByPhone(phone, true);
    if (scene === 'register' && existing) {
      throw new ConflictException('手机号已注册');
    }
    await this.smsVerification.sendCode(phone, scene, ip, {
      skipProvider: scene === 'reset_password' && !existing,
    });
  }

  async resetPassword(phone: string, smsCode: string, password: string, ip = 'unknown') {
    const user = await this.findByPhone(phone, true);
    if (!user) throw new UnauthorizedException('验证码错误或已过期');
    await this.smsVerification.verifyCode(phone, 'reset_password', smsCode, ip);
    const hashed = await bcrypt.hash(password, 10);
    await this.prisma.$executeRawUnsafe(
      'UPDATE users SET password = ?, updatedAt = NOW() WHERE id = ?',
      hashed,
      user.id,
    );
    const updated = await this.findById(Number(user.id));
    if (!updated) throw new Error('密码已重置但读取账号失败');
    return this.withToken(updated, 'user');
  }

  async getVolunteerBlacklist(userId: number) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM user_volunteer_blacklist WHERE userId = ? ORDER BY createdAt DESC', userId);
    return rows.map((row) => this.mapBlacklist(row));
  }

  async addVolunteerBlacklist(userId: number, dto: AddVolunteerBlacklistDto) {
    const optionKey = this.buildVolunteerOptionKey(dto as any);
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO user_volunteer_blacklist (userId, province, admissionCategory, subjectType, applicationLevel, batchCategory, gender, collegeName, majorName, majorGroup, groupName, majorGroupMajors, optionKey, reason, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), ?, ?, NOW()) ON DUPLICATE KEY UPDATE reason = VALUES(reason), admissionCategory = VALUES(admissionCategory), batchCategory = VALUES(batchCategory), gender = VALUES(gender), groupName = VALUES(groupName), majorGroupMajors = VALUES(majorGroupMajors)`,
      userId, dto.province, dto.admissionCategory || '未知', dto.subjectType, dto.applicationLevel || null, dto.batchCategory || 'regular', dto.gender || null, dto.collegeName, dto.majorName || null, dto.majorGroup || null, dto.groupName || null, JSON.stringify(dto.majorGroupMajors || []), optionKey, dto.reason || null,
    );
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM user_volunteer_blacklist WHERE userId = ? AND optionKey = ? LIMIT 1', userId, optionKey);
    return this.mapBlacklist(rows[0]);
  }

  async deleteVolunteerBlacklist(userId: number, id: number) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT id, userId FROM user_volunteer_blacklist WHERE id = ? LIMIT 1', id);
    if (!rows[0] || Number(rows[0].userId) !== Number(userId)) throw new NotFoundException('记录不存在');
    await this.prisma.$executeRawUnsafe('DELETE FROM user_volunteer_blacklist WHERE id = ?', id);
  }

  private async recordAgentAttribution(userId: number, agentCode?: string, ip?: string, userAgent?: string) {
    const code = this.normalizeCode(agentCode);
    if (!code) return;
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT id, code FROM agent_profiles WHERE code = ? AND status = \'active\' LIMIT 1', code);
    const agent = rows[0];
    if (!agent) throw new BadRequestException('代理推广码不存在或已停用');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO user_agent_attributions (userId, agentId, agentCode, source, status, firstSeenAt, lastSeenAt, createdAt, updatedAt)
       VALUES (?, ?, ?, 'agent_link', 'active', NOW(), NOW(), NOW(), NOW())
       ON DUPLICATE KEY UPDATE lastSeenAt = NOW(), updatedAt = NOW()`,
      userId, agent.id, agent.code,
    );
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO agent_landing_events (agentId, agentCode, userId, ipHash, userAgent, referer, createdAt)
       VALUES (?, ?, ?, ?, ?, 'login', NOW())`,
      agent.id, agent.code, userId, this.hashOptional(ip), this.truncate(userAgent, 300),
    ).catch(() => undefined);
  }

  private async ensureInviteCode(userId: number): Promise<string> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ inviteCode: string | null }>>('SELECT inviteCode FROM users WHERE id = ? LIMIT 1', userId);
    if (!rows[0]) throw new NotFoundException('用户不存在');
    if (rows[0].inviteCode) return rows[0].inviteCode;
    for (let i = 0; i < 8; i += 1) {
      const code = this.newInviteCode();
      try {
        await this.prisma.$executeRawUnsafe('UPDATE users SET inviteCode = ?, updatedAt = NOW() WHERE id = ? AND inviteCode IS NULL', code, userId);
        const current = await this.prisma.$queryRawUnsafe<Array<{ inviteCode: string | null }>>('SELECT inviteCode FROM users WHERE id = ? LIMIT 1', userId);
        if (current[0]?.inviteCode) return current[0].inviteCode;
      } catch {
        // try another code
      }
    }
    throw new Error('邀请码生成失败，请稍后重试');
  }

  private async findInviterByCode(code: string): Promise<{ id: number; inviteCode: string } | null> {
    const normalized = this.normalizeCode(code);
    if (!normalized) return null;
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: number; inviteCode: string }>>('SELECT id, inviteCode FROM users WHERE inviteCode = ? LIMIT 1', normalized);
    return rows[0] || null;
  }

  private async generateInviteCode(): Promise<string> {
    for (let i = 0; i < 12; i += 1) {
      const code = this.newInviteCode();
      const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT id FROM users WHERE inviteCode = ? LIMIT 1', code);
      if (!rows[0]) return code;
    }
    throw new Error('邀请码生成失败，请稍后重试');
  }

  private async readInviteRebatePercentBps(): Promise<number> {
    const fallback = Number(process.env.USER_INVITE_REBATE_PERCENT_BPS || DEFAULT_USER_INVITE_REBATE_PERCENT_BPS);
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ settingValue: string }>>('SELECT settingValue FROM system_settings WHERE settingKey = ? LIMIT 1', USER_INVITE_REBATE_PERCENT_KEY);
      const value = Number(rows[0]?.settingValue ?? fallback);
      return Number.isInteger(value) && value >= 0 && value <= 10000 ? value : DEFAULT_USER_INVITE_REBATE_PERCENT_BPS;
    } catch {
      return Number.isInteger(fallback) && fallback >= 0 && fallback <= 10000 ? fallback : DEFAULT_USER_INVITE_REBATE_PERCENT_BPS;
    }
  }

  private buildVolunteerOptionKey(item: { province: string; admissionCategory?: string; subjectType: string; applicationLevel?: string; batchCategory?: string; gender?: string; collegeName: string; majorName?: string; majorGroup?: string; }): string {
    return [item.province, item.admissionCategory || '未知', item.subjectType, item.applicationLevel || '', item.batchCategory || 'regular', item.gender || '', item.collegeName, item.majorGroup || item.majorName || ''].map((value) => String(value || '').trim()).join('|');
  }

  private async findByPhone(phone: string, includePassword = false): Promise<UserRow | null> {
    const rows = await this.prisma.$queryRawUnsafe<UserRow[]>(
      `SELECT id, phone, ${includePassword ? 'password,' : ''} COALESCE(role, 'user') AS role, nickname, avatar, province, admissionCategory, subjectType, \`rank\`, score, subjectScores, gender, heightCm, hasColorBlindness, hasColorWeakness, medicalRestrictionNotes, hollandCode, selectedSubjects, examMode, firstSubject, inviteCode, invitedByUserId, invitedAt, termsAcceptedAt, termsVersion, createdAt FROM users WHERE phone = ? LIMIT 1`, phone,
    );
    return rows[0] || null;
  }

  private async findById(id: number): Promise<UserRow | null> {
    const rows = await this.prisma.$queryRawUnsafe<UserRow[]>(
      'SELECT id, phone, COALESCE(role, "user") AS role, nickname, avatar, province, admissionCategory, subjectType, `rank`, score, subjectScores, gender, heightCm, hasColorBlindness, hasColorWeakness, medicalRestrictionNotes, hollandCode, selectedSubjects, examMode, firstSubject, inviteCode, invitedByUserId, invitedAt, termsAcceptedAt, termsVersion, createdAt FROM users WHERE id = ? LIMIT 1', id,
    );
    return rows[0] || null;
  }

  private async syncHollandCodeFromLatestResult(user: UserRow): Promise<UserRow> {
    const latest = await this.prisma.hollandResult.findFirst({
      where: { userId: Number(user.id) },
      orderBy: { createdAt: 'desc' },
      select: { code: true },
    });
    const hollandCode = latest?.code ?? null;
    if ((user.hollandCode || null) !== hollandCode) {
      await this.prisma.user.update({
        where: { id: Number(user.id) },
        data: { hollandCode },
      });
    }
    return { ...user, hollandCode };
  }

  private withToken(user: UserRow, tokenUse: AppTokenUse) {
    const role = user.role || 'user';
    const token = signAppJwt({ sub: Number(user.id), phone: user.phone, role, tokenUse, expiresInSeconds: EXPIRES[tokenUse] });
    return { user: this.toUserVo(user), token, expiresInSeconds: EXPIRES[tokenUse], tokenUse };
  }

  private toUserVo(user: UserRow) {
    return {
      id: Number(user.id), phone: user.phone, role: user.role || 'user', nickname: user.nickname, avatar: user.avatar,
      province: user.province, admissionCategory: user.admissionCategory, subjectType: user.subjectType,
      rank: user.rank == null ? null : Number(user.rank), score: user.score == null ? null : Number(user.score),
      subjectScores: this.parseJson(user.subjectScores), gender: user.gender, heightCm: user.heightCm == null ? null : Number(user.heightCm),
      hasColorBlindness: user.hasColorBlindness == null ? null : Boolean(user.hasColorBlindness),
      hasColorWeakness: user.hasColorWeakness == null ? null : Boolean(user.hasColorWeakness),
      medicalRestrictionNotes: user.medicalRestrictionNotes, hollandCode: user.hollandCode, selectedSubjects: user.selectedSubjects,
      examMode: user.examMode, firstSubject: user.firstSubject, inviteCode: user.inviteCode, invitedByUserId: user.invitedByUserId == null ? null : Number(user.invitedByUserId),
      invitedAt: user.invitedAt, termsAcceptedAt: user.termsAcceptedAt, termsVersion: user.termsVersion, createdAt: user.createdAt,
    };
  }

  private mapBlacklist(row: any) { return { id: Number(row.id), province: row.province, admissionCategory: row.admissionCategory, subjectType: row.subjectType, applicationLevel: row.applicationLevel, batchCategory: row.batchCategory, gender: row.gender, collegeName: row.collegeName, majorName: row.majorName, majorGroup: row.majorGroup, groupName: row.groupName, majorGroupMajors: this.parseJson(row.majorGroupMajors) || [], optionKey: row.optionKey, reason: row.reason, createdAt: row.createdAt }; }

  private parseJson(value: any) {
    if (value == null) return null;
    if (typeof value === 'object') return value;
    try { return JSON.parse(String(value)); } catch { return null; }
  }

  private normalizeCode(value?: string): string | null { const text = String(value || '').trim(); return /^[A-Za-z0-9_-]{1,32}$/.test(text) ? text : null; }
  private newInviteCode(): string { return `U${randomBytes(4).toString('hex').toUpperCase()}`; }
  private hashOptional(value?: string): string | null { const text = String(value || '').trim(); return text ? createHash('sha256').update(text).digest('hex') : null; }
  private truncate(value: unknown, max: number): string | null { const text = String(value ?? '').trim(); return text ? text.slice(0, max) : null; }
  private cleanTermsVersion(value?: string): string { const text = String(value || '').trim(); return text ? text.slice(0, 30) : CURRENT_TERMS_VERSION; }
  private formatPercent(bps: number): string { return (Number(bps || 0) / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1'); }
  private maskPhone(phone?: string | null): string | null { const text = String(phone || ''); return text.length >= 7 ? `${text.slice(0, 3)}****${text.slice(-4)}` : text || null; }
}
