import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { LockScoreProfileDto } from './dto/lock-score-profile.dto';
import { readPricingSettings } from '../../common/pricing/pricing-settings';

interface ScoreProfileSource { province?: string | null; subjectType?: string | null; score?: number | null; rank?: number | null; subjectScores?: unknown; selectedSubjects?: string[] | string | null; userSubjects?: string[] | null; examMode?: string | null; firstSubject?: string | null; }
export interface ScoreProfileRow { id: number; publicId: string; userId: number; profileHash: string; province: string; subjectType: string; examMode: string | null; firstSubject: string | null; selectedSubjects: any; subjectScores: any; score: number; rank: number; lockedAt: Date; createdAt: Date; updatedAt: Date; }

function getProfileHashSecret(): string { const secret = process.env.SCORE_PROFILE_HMAC_SECRET || process.env.JWT_SECRET || ''; if (secret.length < 32) throw new Error('SCORE_PROFILE_HMAC_SECRET must be configured'); return secret; }

@Injectable()
export class ScoreProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async lockForUser(userId: number, dto: LockScoreProfileDto = {}) {
    const source = await this.withUserDefaults(userId, dto);
    const normalized = await this.normalizeProfileWithDefaults(userId, source);
    const profileHash = this.hashCanonicalProfile(normalized);
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO score_profiles (publicId, userId, profileHash, province, subjectType, examMode, firstSubject, selectedSubjects, subjectScores, score, \`rank\`, lockedAt, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), CAST(? AS JSON), ?, ?, NOW(), NOW(), NOW())
       ON DUPLICATE KEY UPDATE updatedAt = NOW()`,
      this.newPublicId('sp'), userId, profileHash, normalized.province, normalized.subjectType, normalized.examMode, normalized.firstSubject, JSON.stringify(normalized.selectedSubjects), JSON.stringify(normalized.subjectScores), normalized.score, normalized.rank,
    );
    const profile = await this.findByHash(userId, profileHash);
    if (!profile) throw new Error('成绩档案锁定失败，请稍后重试');
    return { profile: this.toVo(profile), canonical: normalized, internalId: Number(profile.id) };
  }

  async getAccessSummary(userId: number) {
    const passRows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT p.publicId, p.source, p.status, p.reason, p.expiresAt, p.createdAt, sp.publicId AS scoreProfilePublicId, o.orderNo
       FROM score_access_passes p
       LEFT JOIN score_profiles sp ON sp.id = p.scoreProfileId
       LEFT JOIN payment_orders o ON o.id = p.orderId
       WHERE p.userId = ? AND p.status = 'active' AND (p.expiresAt IS NULL OR p.expiresAt > NOW())
       ORDER BY p.createdAt DESC`, userId,
    );
    const profileRows = await this.prisma.$queryRawUnsafe<ScoreProfileRow[]>(
      'SELECT * FROM score_profiles WHERE userId = ? ORDER BY lockedAt DESC, createdAt DESC, id DESC', userId,
    );
    const passes = passRows.map((row) => ({
      id: row.publicId,
      source: row.source,
      scoreProfileId: row.scoreProfilePublicId || null,
      orderNo: row.orderNo || null,
      reason: row.reason || null,
      expiresAt: row.expiresAt || null,
      createdAt: row.createdAt,
    }));
    const globalPass = passes.find((pass) => !pass.scoreProfileId) || null;
    const passByProfile = new Map<string, (typeof passes)[number]>();
    for (const pass of passes) {
      if (pass.scoreProfileId && !passByProfile.has(pass.scoreProfileId)) passByProfile.set(pass.scoreProfileId, pass);
    }
    const profiles = profileRows.map((profile) => {
      const pass = passByProfile.get(profile.publicId) || globalPass;
      const source = pass?.source || null;
      return {
        ...this.toVo(profile),
        accessStatus: source ? (source === 'payment' ? 'paid' : source === 'redeem_code' ? 'redeemed' : 'free') : 'none',
        accessSource: source,
        accessPassId: pass?.id || null,
        orderNo: pass?.orderNo || null,
        accessGrantedAt: pass?.createdAt || null,
      };
    });
    const pricing = await readPricingSettings(this.prisma);
    return {
      passes,
      profiles,
      package: {
        name: 'AI 专家服务',
        priceCents: pricing.defaultPriceCents,
        currency: 'CNY',
        freeFeatures: ['智能推荐'],
        features: ['AI 专家报告', 'AI 志愿表生成与复核', 'AI 专家咨询', 'AI 报告和志愿表导出'],
        notice: '智能推荐免费使用；AI 专家能力按成绩档案开通。',
      },
    };
  }

  async resolveCanonicalForUser(userId: number, payload: ScoreProfileSource) {
    const source = await this.withUserDefaults(userId, payload || {});
    const canonical = await this.normalizeProfileWithDefaults(userId, source);
    const profileHash = this.hashCanonicalProfile(canonical);
    return { canonical, profileHash };
  }

  async assertAccessForPayload(userId: number, payload: ScoreProfileSource) {
    const source = await this.withUserDefaults(userId, payload || {});
    const normalized = await this.normalizeProfileWithDefaults(userId, source);
    const profileHash = this.hashCanonicalProfile(normalized);
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT sp.id AS scoreProfileId, sp.publicId AS scoreProfilePublicId, pass.publicId AS accessPassPublicId, pass.source AS accessSource
       FROM score_access_passes pass LEFT JOIN score_profiles sp ON sp.id = pass.scoreProfileId
       WHERE pass.userId = ? AND pass.status = 'active' AND (pass.expiresAt IS NULL OR pass.expiresAt > NOW()) AND (pass.scoreProfileId IS NULL OR sp.profileHash = ? OR (sp.province = ? AND sp.score = ? AND sp.rank = ?))
       ORDER BY pass.scoreProfileId IS NULL ASC, pass.createdAt DESC LIMIT 1`, userId, profileHash, normalized.province, normalized.score, normalized.rank,
    );
    const row = rows[0];
    if (!row) throw new ForbiddenException(await this.buildAccessRequiredPayload(normalized));
    return { scoreProfileId: row.scoreProfileId ? Number(row.scoreProfileId) : null, scoreProfilePublicId: row.scoreProfilePublicId || null, accessPassPublicId: row.accessPassPublicId, source: row.accessSource || null, canonical: normalized };
  }

  async normalizeProfileWithDefaults(userId: number, source: ScoreProfileSource) {
    const normalized = this.normalizeProfile(source);
    if (Object.keys(normalized.subjectScores).length) return normalized;
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT subjectScores FROM users WHERE id = ? LIMIT 1', userId);
    const subjectScores = this.normalizeSubjectScores(this.parseJson(rows[0]?.subjectScores));
    return Object.keys(subjectScores).length ? { ...normalized, subjectScores } : normalized;
  }

  normalizeProfile(source: ScoreProfileSource) {
    const province = String(source.province || '').trim();
    const subjectType = String(source.subjectType || '').trim();
    const score = Number(source.score);
    const rank = Number(source.rank);
    if (!province) throw new BadRequestException('请选择省份');
    if (!subjectType) throw new BadRequestException('请选择科类');
    if (!Number.isInteger(score) || score < 0 || score > 750) throw new BadRequestException('请填写有效总分');
    if (!Number.isInteger(rank) || rank <= 0) throw new BadRequestException('请填写有效位次');
    return { province, subjectType, examMode: this.cleanNullableString(source.examMode, 20), firstSubject: this.cleanNullableString(source.firstSubject, 20), selectedSubjects: this.normalizeSelectedSubjects(source.selectedSubjects ?? source.userSubjects), subjectScores: this.normalizeSubjectScores(source.subjectScores), score, rank };
  }

  hashCanonicalProfile(profile: ReturnType<ScoreProfileService["normalizeProfile"]>): string { const canonical = { province: profile.province, score: profile.score, rank: profile.rank }; return createHmac("sha256", getProfileHashSecret()).update(this.stringifyCanonical(canonical)).digest("hex"); }

  async findByPublicIdForUser(userId: number, publicId: string): Promise<ScoreProfileRow | null> {
    const rows = await this.prisma.$queryRawUnsafe<ScoreProfileRow[]>('SELECT * FROM score_profiles WHERE userId = ? AND publicId = ? LIMIT 1', userId, publicId);
    return rows[0] || null;
  }

  toVo(profile: ScoreProfileRow) {
    return { id: profile.publicId, province: profile.province, subjectType: profile.subjectType, examMode: profile.examMode, firstSubject: profile.firstSubject, selectedSubjects: this.asArray(profile.selectedSubjects), subjectScores: this.normalizeSubjectScores(this.parseJson(profile.subjectScores)), score: Number(profile.score), rank: Number(profile.rank), lockedAt: profile.lockedAt, createdAt: profile.createdAt };
  }

  private async buildAccessRequiredPayload(profile: ReturnType<ScoreProfileService['normalizeProfile']>) {
    const pricing = await readPricingSettings(this.prisma);
    return {
      code: 'SCORE_PROFILE_ACCESS_REQUIRED',
      message: '你当前的成绩没有购买，无法通过授权，请购买成绩档案授权。',
      package: {
        name: 'AI 专家服务',
        priceCents: pricing.defaultPriceCents,
        currency: 'CNY',
        freeFeatures: ['智能推荐'],
        features: ['AI 专家报告', 'AI 志愿表生成与复核', 'AI 专家咨询', 'AI 报告和志愿表导出'],
        notice: '智能推荐免费使用；AI 专家能力需按成绩档案开通。',
      },
      payment: { createOrderUrl: '/api/payment/orders', method: 'POST' },
      scoreProfile: profile,
      correctionPolicy: {
        freeCorrectionWindowMinutes: 60,
        notice: '付款后 1 小时内填错成绩档案可联系客服人工更正；超时或已深度使用/导出后不保证免费更改。',
      },
      supportContacts: this.supportContacts(),
    };
  }

  private supportContacts() {
    return [
      { type: 'wechat_qr', label: '客服 1', url: '/customer-service/wechat-1.jpg' },
      { type: 'wechat_qr', label: '客服 2', url: '/customer-service/wechat-2.jpg' },
    ];
  }

  private async withUserDefaults(userId: number, source: ScoreProfileSource) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT province, subjectType, score, `rank`, subjectScores, selectedSubjects, examMode, firstSubject FROM users WHERE id = ? LIMIT 1', userId);
    const user = rows[0];
    if (!user) throw new NotFoundException('用户不存在');
    const sourceSubjectScores = this.normalizeSubjectScores(source.subjectScores);
    const sourceSelectedSubjects = this.normalizeSelectedSubjects(source.selectedSubjects ?? source.userSubjects);
    return {
      province: source.province ?? user.province,
      subjectType: source.subjectType ?? user.subjectType,
      score: source.score ?? user.score,
      rank: source.rank ?? user.rank,
      subjectScores: Object.keys(sourceSubjectScores).length ? sourceSubjectScores : this.parseJson(user.subjectScores),
      selectedSubjects: sourceSelectedSubjects.length ? sourceSelectedSubjects : user.selectedSubjects,
      examMode: source.examMode ?? user.examMode,
      firstSubject: source.firstSubject ?? user.firstSubject,
    };
  }

  private async findByHash(userId: number, profileHash: string): Promise<ScoreProfileRow | null> {
    const rows = await this.prisma.$queryRawUnsafe<ScoreProfileRow[]>('SELECT * FROM score_profiles WHERE userId = ? AND profileHash = ? LIMIT 1', userId, profileHash);
    return rows[0] || null;
  }

  private normalizeSubjectScores(value: unknown): Record<string, number> {
    const parsed = this.parseJson(value); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, number> = {};
    for (const [rawKey, rawValue] of Object.entries(parsed as Record<string, unknown>)) { const key = String(rawKey || '').trim().slice(0, 20); const score = Number(rawValue); if (key && Number.isFinite(score) && score >= 0 && score <= 300) result[key] = Math.round(score); }
    return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
  }
  private normalizeSelectedSubjects(value: unknown): string[] { const raw = typeof value === 'string' ? this.tryParseArray(value) : value; if (!Array.isArray(raw)) return []; return Array.from(new Set(raw.map((item) => String(item || '').trim().slice(0, 20)).filter(Boolean))).sort(); }
  private asArray(value: unknown): string[] { const parsed = this.parseJson(value); return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : []; }
  private parseJson(value: any) { if (value == null) return null; if (typeof value === 'object') return value; try { return JSON.parse(String(value)); } catch { return value; } }
  private tryParseArray(value: string): unknown { try { return JSON.parse(value); } catch { return value.split(/[,??]/).map((item) => item.trim()); } }
  private cleanNullableString(value: unknown, maxLength: number): string | null { const text = String(value ?? '').trim(); return text ? text.slice(0, maxLength) : null; }
  private stringifyCanonical(value: unknown): string { if (value === null || typeof value !== 'object') return JSON.stringify(value); if (Array.isArray(value)) return `[${value.map((item) => this.stringifyCanonical(item)).join(',')}]`; const obj = value as Record<string, unknown>; return `{${Object.keys(obj).sort().map((key) => `${JSON.stringify(key)}:${this.stringifyCanonical(obj[key])}`).join(',')}}`; }
  private newPublicId(prefix: string): string { return `${prefix}_${randomBytes(12).toString('hex')}`; }
}
