import { ForbiddenException, Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import type { JwtPayload } from '../../common/decorators/current-user.decorator';
import { ScoreProfileService } from '../score-profile/score-profile.service';

type AccessUser = Pick<JwtPayload, 'id' | 'role' | 'tokenUse'> | number;


const WHITELIST_PHONES = (process.env.ACCESS_ALLOWLIST || '').split(',').map(s => s.trim()).filter(Boolean);

@Injectable()
export class AccessService {
  constructor(private readonly scoreProfileService: ScoreProfileService, private readonly prisma: PrismaService) {}

  async assertScoreAccess(user: AccessUser, payload: any) {
    const userId = this.getUserId(user);
    const scorePayload = payload || {};
    // 白名单手机号全局不受限
    const whitelistUser = await this.findWhitelistUser(userId);
    if (whitelistUser) {
      return this.grantWhitelistAccess(userId, scorePayload, whitelistUser);
    }
    const globalPass = await this.findGlobalScoreAccessPass(userId);
    if (globalPass) {
      return this.grantGlobalAccessForPayload(userId, scorePayload, globalPass);
    }

    try {
      return await this.scoreProfileService.assertAccessForPayload(userId, scorePayload);
    } catch (error) {
      if (!(error instanceof ForbiddenException)) throw error;
      if (await this.canUseAgentSelfAccess(user)) {
        return this.grantOrReadAgentSelfAccess(userId, scorePayload);
      }
      throw error;
    }
  }

  async assertAiExpertAccess(user: AccessUser, payload: any) {
    const userId = this.getUserId(user);
    // 白名单手机号全局不受限
    const whitelistUser = await this.findWhitelistUser(userId);
    if (whitelistUser) {
      return this.grantWhitelistAccess(userId, payload || {}, whitelistUser);
    }
    // 任意有效授权即可放行 AI 专家
    if (await this.hasAnyActivePass(userId)) {
      return this.readAiExpertAccess(userId);
    }
    return this.assertScoreAccess(user, payload || {});
  }

  private async hasAnyGlobalFreeAccessPass(userId: number): Promise<boolean> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: number }>>(
      `SELECT id FROM score_access_passes WHERE userId = ? AND source IN ('payment', 'agent_self_free', 'admin_free') AND status = 'active' AND (expiresAt IS NULL OR expiresAt > NOW()) ORDER BY createdAt DESC LIMIT 1`,
      userId,
    );
    return Boolean(rows[0]);
  }

  private readAiExpertAccess(userId: number) {
    return { userId, source: 'ai_expert_unlimited', reason: 'ai_expert_unlimited_active_pass' };
  }

  private async findGlobalScoreAccessPass(userId: number): Promise<{ publicId: string; source: string } | null> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ publicId: string; source: string }>>(
      `SELECT publicId, source
       FROM score_access_passes
       WHERE userId = ?
         AND source IN ('admin_free', 'payment')
         AND scoreProfileId IS NULL
         AND status = 'active'
         AND (expiresAt IS NULL OR expiresAt > NOW())
       ORDER BY createdAt DESC, id DESC
       LIMIT 1`,
      userId,
    );
    return rows[0] || null;
  }

  private async grantGlobalAccessForPayload(userId: number, payload: any, pass: { publicId: string; source: string }) {
    const locked = await this.scoreProfileService.lockForUser(userId, payload || {});
    return {
      scoreProfileId: locked.internalId,
      scoreProfilePublicId: locked.profile.id,
      accessPassPublicId: pass.publicId,
      source: pass.source,
      reason: 'global_free_access',
      canonical: locked.canonical,
    };
  }

  private async grantOrReadAgentSelfAccess(userId: number, payload: any) {
    const current = await this.scoreProfileService.resolveCanonicalForUser(userId, payload || {});
    const existing = await this.findAgentSelfPass(userId);
    if (existing) {
      const active = existing.status === 'active' && (!existing.expiresAt || new Date(existing.expiresAt).getTime() > Date.now());
      if (active && existing.scoreProfileId && existing.profileHash === current.profileHash) {
        return this.agentSelfAccessResult(existing, current.canonical);
      }
      throw new ForbiddenException('代理本人免费权益只能绑定一个成绩档案');
    }

    const locked = await this.scoreProfileService.lockForUser(userId, payload || {});
    const publicId = this.newPublicId('pass');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO score_access_passes (publicId, userId, scoreProfileId, source, status, reason, createdAt, updatedAt)
       VALUES (?, ?, ?, 'agent_self_free', 'active', 'active_agent_self_access', NOW(), NOW())`,
      publicId,
      userId,
      locked.internalId,
    );
    return {
      scoreProfileId: locked.internalId,
      scoreProfilePublicId: locked.profile.id,
      accessPassPublicId: publicId,
      source: 'agent_self_free',
      reason: 'active_agent_self_access',
      canonical: locked.canonical,
    };
  }

  private async findAgentSelfPass(userId: number): Promise<{ publicId: string; scoreProfileId: number | null; scoreProfilePublicId: string | null; profileHash: string | null; status: string; expiresAt: Date | null } | null> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ publicId: string; scoreProfileId: number | null; scoreProfilePublicId: string | null; profileHash: string | null; status: string; expiresAt: Date | null }>>(
      `SELECT p.publicId, p.scoreProfileId, p.status, p.expiresAt, sp.publicId AS scoreProfilePublicId, sp.profileHash
       FROM score_access_passes p
       LEFT JOIN score_profiles sp ON sp.id = p.scoreProfileId
       WHERE p.userId = ? AND p.source = 'agent_self_free'
       ORDER BY p.createdAt ASC, p.id ASC
       LIMIT 1`,
      userId,
    );
    return rows[0] || null;
  }

  private agentSelfAccessResult(pass: { publicId: string; scoreProfileId: number | null; scoreProfilePublicId: string | null }, canonical: unknown) {
    return {
      scoreProfileId: pass.scoreProfileId ? Number(pass.scoreProfileId) : null,
      scoreProfilePublicId: pass.scoreProfilePublicId || null,
      accessPassPublicId: pass.publicId,
      source: 'agent_self_free',
      reason: 'active_agent_self_access',
      canonical,
    };
  }

  private async canUseAgentSelfAccess(_user: AccessUser): Promise<boolean> { return false; }

  private getUserId(user: AccessUser): number { return typeof user === 'number' ? Number(user) : Number(user.id); }

  private newPublicId(prefix: string): string { return `${prefix}_${randomBytes(12).toString('hex')}`; }
  private async findWhitelistUser(userId: number): Promise<{ phone: string } | null> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ phone: string }>>(
      "SELECT phone FROM users WHERE id = ? LIMIT 1",
      userId,
    );
    const phone = rows[0]?.phone;
    return phone && WHITELIST_PHONES.includes(phone) ? { phone } : null;
  }

  private async grantWhitelistAccess(userId: number, payload: any, _whitelist: { phone: string }) {
    try {
      return await this.scoreProfileService.assertAccessForPayload(userId, payload || {});
    } catch {
      // 白名单用户没有授权记录时，锁定档案并赋予全局通过
      const locked = await this.scoreProfileService.lockForUser(userId, payload || {});
      return {
        scoreProfileId: locked.internalId,
        scoreProfilePublicId: locked.profile.id,
        accessPassPublicId: null,
        source: 'whitelist',
        reason: 'whitelist_global_access',
        canonical: locked.canonical,
      };
    }
  }

  private async hasAnyActivePass(userId: number): Promise<boolean> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: number }>>(
      `SELECT id FROM score_access_passes WHERE userId = ? AND status = 'active' AND (expiresAt IS NULL OR expiresAt > NOW()) ORDER BY createdAt DESC LIMIT 1`,
      userId,
    );
    return Boolean(rows[0]);
  }

}
