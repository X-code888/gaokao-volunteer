import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, randomBytes } from 'crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ScoreProfileService } from '../score-profile/score-profile.service';
import { GenerateRedeemCodesDto, RedeemCodeDto, RevokeRedeemCodeDto, UpdateRedeemCodeQuotaDto } from './dto/redeem-code.dto';

const CODE_SCOPE = 'score_profile_ai';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_VOLUNTEER_TABLE_QUOTA_TOTAL = 3;

function getRedeemCodeSecret(): string {
  const secret = process.env.REDEEM_CODE_HMAC_SECRET
    || process.env.SCORE_PROFILE_HMAC_SECRET
    || process.env.JWT_SECRET
    || '';
  if (secret.length < 32) throw new Error('REDEEM_CODE_HMAC_SECRET, SCORE_PROFILE_HMAC_SECRET or JWT_SECRET must be configured');
  return secret;
}

@Injectable()
export class RedeemCodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scoreProfileService: ScoreProfileService,
  ) {}

  async generateCodes(adminUserId: number, dto: GenerateRedeemCodesDto) {
    const count = Number(dto.count);
    if (!Number.isInteger(count) || count < 1 || count > 200) {
      throw new BadRequestException('生成数量必须在 1 到 200 之间');
    }
    const volunteerTableQuotaTotal = this.normalizeQuotaTotal(dto.volunteerTableQuotaTotal, DEFAULT_VOLUNTEER_TABLE_QUOTA_TOTAL);

    const batchId = this.newBatchId();
    const codes: string[] = [];

    await this.prisma.$transaction(async (tx) => {
      for (let i = 0; i < count; i += 1) {
        const code = await this.generateUniqueCode(tx);
        codes.push(code);
        await tx.$executeRawUnsafe(
          `INSERT INTO redeem_codes
             (batchId, codeHash, codePreview, scope, status, generatedByAdminId, note,
              volunteerTableQuotaTotal, volunteerTableQuotaUsed, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, 'unused', ?, ?, ?, 0, NOW(), NOW())`,
          batchId,
          this.hashCode(code),
          this.previewCode(code),
          CODE_SCOPE,
          adminUserId,
          dto.note || null,
          volunteerTableQuotaTotal,
        );
      }
    });

    return {
      batchId,
      count,
      codes,
      note: dto.note || null,
      volunteerTableQuotaTotal,
      createdAt: new Date().toISOString(),
    };
  }

  async listCodes(limit = 300) {
    const take = Math.min(Math.max(Number(limit) || 300, 1), 500);
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT rc.id, rc.batchId, rc.codePreview, rc.scope, rc.status, rc.generatedByAdminId, rc.usedByUserId,
        rc.usedScoreProfileId, rc.accessPassId, rc.note, rc.expiresAt, rc.usedAt, rc.disabledAt, rc.createdAt, rc.updatedAt,
        rc.volunteerTableQuotaTotal, rc.volunteerTableQuotaUsed, rc.volunteerTableQuotaLastUsedAt,
        rc.volunteerTableQuotaUpdatedByAdminId, rc.volunteerTableQuotaUpdatedAt, rc.volunteerTableQuotaUpdateReason,
        u.phone AS usedByPhone, sp.publicId AS usedScoreProfilePublicId,
        pass.publicId AS accessPassPublicId, pass.status AS accessPassStatus, pass.revokedAt AS accessPassRevokedAt
       FROM redeem_codes rc
       LEFT JOIN users u ON u.id = rc.usedByUserId
       LEFT JOIN score_profiles sp ON sp.id = rc.usedScoreProfileId
       LEFT JOIN score_access_passes pass ON pass.id = rc.accessPassId
       ORDER BY rc.createdAt DESC, rc.id DESC
       LIMIT ?`,
      take,
    );

    return rows.map((row) => ({
      id: Number(row.id),
      batchId: row.batchId,
      codePreview: row.codePreview,
      scope: row.scope,
      status: row.status,
      generatedByAdminId: row.generatedByAdminId == null ? null : Number(row.generatedByAdminId),
      usedByUserId: row.usedByUserId == null ? null : Number(row.usedByUserId),
      usedByPhone: row.usedByPhone || null,
      usedScoreProfileId: row.usedScoreProfilePublicId || null,
      accessPassId: row.accessPassPublicId || null,
      accessPassStatus: row.accessPassStatus || null,
      accessPassRevokedAt: row.accessPassRevokedAt || null,
      note: row.note || null,
      expiresAt: row.expiresAt || null,
      usedAt: row.usedAt || null,
      disabledAt: row.disabledAt || null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      volunteerTableQuota: this.toQuotaVo(row),
      volunteerTableQuotaTotal: this.nullableNumber(row.volunteerTableQuotaTotal),
      volunteerTableQuotaUsed: Number(row.volunteerTableQuotaUsed || 0),
      volunteerTableQuotaRemaining: this.quotaRemaining(row.volunteerTableQuotaTotal, row.volunteerTableQuotaUsed),
      volunteerTableQuotaLastUsedAt: row.volunteerTableQuotaLastUsedAt || null,
      volunteerTableQuotaUpdatedByAdminId: this.nullableNumber(row.volunteerTableQuotaUpdatedByAdminId),
      volunteerTableQuotaUpdatedAt: row.volunteerTableQuotaUpdatedAt || null,
      volunteerTableQuotaUpdateReason: row.volunteerTableQuotaUpdateReason || null,
    }));
  }

  async updateCodeQuota(codeId: number, adminUserId: number, dto: UpdateRedeemCodeQuotaDto) {
    const id = Number(codeId);
    if (!Number.isInteger(id) || id < 1) throw new BadRequestException('兑换码 ID 不正确');
    const total = this.normalizeQuotaTotalForUpdate(dto);
    const reason = dto.reason?.trim() || 'admin_update_redeem_code_quota';

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<any[]>(
        'SELECT id, batchId, codePreview, volunteerTableQuotaUsed FROM redeem_codes WHERE id = ? FOR UPDATE',
        id,
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('兑换码不存在');
      this.assertQuotaNotBelowUsed(total, row.volunteerTableQuotaUsed);

      await tx.$executeRawUnsafe(
        `UPDATE redeem_codes
         SET volunteerTableQuotaTotal = ?,
             volunteerTableQuotaUpdatedByAdminId = ?,
             volunteerTableQuotaUpdatedAt = NOW(),
             volunteerTableQuotaUpdateReason = ?,
             updatedAt = NOW()
         WHERE id = ?`,
        total,
        adminUserId,
        reason,
        id,
      );

      return {
        id: Number(row.id),
        batchId: row.batchId,
        codePreview: row.codePreview,
        volunteerTableQuotaTotal: total,
        volunteerTableQuotaUsed: Number(row.volunteerTableQuotaUsed || 0),
        volunteerTableQuotaRemaining: this.quotaRemaining(total, row.volunteerTableQuotaUsed),
      };
    });
  }

  async updateBatchQuota(batchId: string, adminUserId: number, dto: UpdateRedeemCodeQuotaDto) {
    const cleanBatchId = String(batchId || '').trim();
    if (!cleanBatchId || cleanBatchId.length > 80) throw new BadRequestException('兑换码批次不正确');
    const total = this.normalizeQuotaTotalForUpdate(dto);
    const reason = dto.reason?.trim() || 'admin_update_redeem_code_batch_quota';

    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<Array<{ id: number; volunteerTableQuotaUsed: number }>>(
        'SELECT id, volunteerTableQuotaUsed FROM redeem_codes WHERE batchId = ? FOR UPDATE',
        cleanBatchId,
      );
      if (!rows.length) throw new NotFoundException('兑换码批次不存在');
      const maxUsed = rows.reduce((max, row) => Math.max(max, Number(row.volunteerTableQuotaUsed || 0)), 0);
      this.assertQuotaNotBelowUsed(total, maxUsed);

      await tx.$executeRawUnsafe(
        `UPDATE redeem_codes
         SET volunteerTableQuotaTotal = ?,
             volunteerTableQuotaUpdatedByAdminId = ?,
             volunteerTableQuotaUpdatedAt = NOW(),
             volunteerTableQuotaUpdateReason = ?,
             updatedAt = NOW()
         WHERE batchId = ?`,
        total,
        adminUserId,
        reason,
        cleanBatchId,
      );

      return {
        batchId: cleanBatchId,
        count: rows.length,
        volunteerTableQuotaTotal: total,
        maxVolunteerTableQuotaUsed: maxUsed,
      };
    });
  }

  async assertVolunteerTableQuotaAvailable(accessPassPublicId?: string | null) {
    const row = await this.findQuotaRowByAccessPassPublicId(accessPassPublicId);
    if (!row || row.volunteerTableQuotaTotal == null) return { limited: false };
    const total = Number(row.volunteerTableQuotaTotal);
    const used = Number(row.volunteerTableQuotaUsed || 0);
    if (used >= total) throw new BadRequestException('一键生成志愿表次数已用完，其它已授权功能仍可继续使用。');
    return { limited: true, codeId: Number(row.id), total, used, remaining: total - used };
  }

  async consumeVolunteerTableQuota(accessPassPublicId?: string | null) {
    if (!accessPassPublicId) return { limited: false };
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<any[]>(
        `SELECT rc.id, rc.volunteerTableQuotaTotal, rc.volunteerTableQuotaUsed
         FROM redeem_codes rc
         INNER JOIN score_access_passes pass ON pass.id = rc.accessPassId
         WHERE pass.publicId = ? AND rc.status = 'used'
         LIMIT 1
         FOR UPDATE`,
        accessPassPublicId,
      );
      const row = rows[0];
      if (!row || row.volunteerTableQuotaTotal == null) return { limited: false };
      const total = Number(row.volunteerTableQuotaTotal);
      const used = Number(row.volunteerTableQuotaUsed || 0);
      if (used >= total) throw new BadRequestException('一键生成志愿表次数已用完，其它已授权功能仍可继续使用。');

      await tx.$executeRawUnsafe(
        `UPDATE redeem_codes
         SET volunteerTableQuotaUsed = volunteerTableQuotaUsed + 1,
             volunteerTableQuotaLastUsedAt = NOW(),
             updatedAt = NOW()
         WHERE id = ?`,
        row.id,
      );

      return {
        limited: true,
        codeId: Number(row.id),
        total,
        used: used + 1,
        remaining: Math.max(total - used - 1, 0),
      };
    });
  }

  async revokeCode(codeId: number, adminUserId: number, dto: RevokeRedeemCodeDto) {
    const id = Number(codeId);
    if (!Number.isInteger(id) || id < 1) throw new BadRequestException('兑换码 ID 不正确');
    const reason = dto.reason?.trim() || 'admin_revoke_redeem_code';

    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<any[]>(
        'SELECT * FROM redeem_codes WHERE id = ? FOR UPDATE',
        id,
      );
      const redeemCode = rows[0];
      if (!redeemCode) throw new NotFoundException('兑换码不存在');
      if (redeemCode.status !== 'used') throw new BadRequestException('只有已使用兑换码可以撤销');

      if (redeemCode.accessPassId) {
        await tx.$executeRawUnsafe(
          `UPDATE score_access_passes
           SET status = 'revoked',
             revokedAt = COALESCE(revokedAt, NOW()),
             reason = LEFT(CONCAT(COALESCE(reason, ''), CASE WHEN COALESCE(reason, '') = '' THEN '' ELSE '; ' END, ?), 300),
             updatedAt = NOW()
           WHERE id = ? AND source = 'redeem_code'`,
          reason,
          redeemCode.accessPassId,
        );
      }

      await tx.$executeRawUnsafe(
        `UPDATE redeem_codes
         SET status = 'disabled', disabledAt = COALESCE(disabledAt, NOW()), updatedAt = NOW()
         WHERE id = ?`,
        redeemCode.id,
      );

      return {
        id: Number(redeemCode.id),
        batchId: redeemCode.batchId,
        codePreview: redeemCode.codePreview,
        usedByUserId: redeemCode.usedByUserId == null ? null : Number(redeemCode.usedByUserId),
        usedScoreProfileId: redeemCode.usedScoreProfileId == null ? null : Number(redeemCode.usedScoreProfileId),
        accessPassId: redeemCode.accessPassId == null ? null : Number(redeemCode.accessPassId),
        revokedByAdminId: adminUserId,
      };
    });

    return { ...result, status: 'disabled' };
  }

  async redeem(userId: number, dto: RedeemCodeDto) {
    const code = this.normalizeCode(dto.code);
    const codeHash = this.hashCode(code);

    await this.assertRedeemable(codeHash);
    const locked = await this.scoreProfileService.lockForUser(userId, dto);
    const existingPass = await this.findExistingActivePass(userId, locked.internalId);
    if (existingPass) {
      throw new BadRequestException('当前成绩档案已有授权，无需兑换');
    }

    const accessPassPublicId = this.newPublicId('pass');
    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<any[]>(
        'SELECT * FROM redeem_codes WHERE codeHash = ? FOR UPDATE',
        codeHash,
      );
      const redeemCode = rows[0];
      this.assertRedeemableRow(redeemCode);

      await tx.$executeRawUnsafe(
        `INSERT INTO score_access_passes (publicId, userId, scoreProfileId, source, status, reason, createdAt, updatedAt)
         VALUES (?, ?, ?, 'redeem_code', 'active', ?, NOW(), NOW())`,
        accessPassPublicId,
        userId,
        locked.internalId,
        `redeem_code:${redeemCode.codePreview}`,
      );

      const passRows = await tx.$queryRawUnsafe<Array<{ id: number }>>(
        'SELECT id FROM score_access_passes WHERE publicId = ? LIMIT 1',
        accessPassPublicId,
      );
      const accessPassId = Number(passRows[0]?.id || 0);
      if (!accessPassId) throw new Error('兑换授权写入失败');

      await tx.$executeRawUnsafe(
        `UPDATE redeem_codes
         SET status = 'used', usedByUserId = ?, usedScoreProfileId = ?, accessPassId = ?, usedAt = NOW(), updatedAt = NOW()
         WHERE id = ? AND status = 'unused'`,
        userId,
        locked.internalId,
        accessPassId,
        redeemCode.id,
      );

      return {
        codePreview: redeemCode.codePreview,
        accessPassId: accessPassPublicId,
      };
    });

    return {
      accessGranted: true,
      accessPassId: result.accessPassId,
      source: 'redeem_code',
      codePreview: result.codePreview,
      scoreProfile: locked.profile,
    };
  }

  private async assertRedeemable(codeHash: string) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      'SELECT status, expiresAt FROM redeem_codes WHERE codeHash = ? AND scope = ? LIMIT 1',
      codeHash,
      CODE_SCOPE,
    );
    this.assertRedeemableRow(rows[0]);
  }

  private async findQuotaRowByAccessPassPublicId(accessPassPublicId?: string | null) {
    if (!accessPassPublicId) return null;
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT rc.id, rc.volunteerTableQuotaTotal, rc.volunteerTableQuotaUsed
       FROM redeem_codes rc
       INNER JOIN score_access_passes pass ON pass.id = rc.accessPassId
       WHERE pass.publicId = ? AND rc.status = 'used'
       LIMIT 1`,
      accessPassPublicId,
    );
    return rows[0] || null;
  }

  private assertRedeemableRow(row: any) {
    if (!row) throw new BadRequestException('兑换码不存在或格式错误');
    if (row.scope && row.scope !== CODE_SCOPE) throw new BadRequestException('兑换码类型不支持');
    if (row.status === 'used') throw new BadRequestException('兑换码已被使用');
    if (row.status !== 'unused') throw new BadRequestException('兑换码不可用');
    if (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now()) {
      throw new BadRequestException('兑换码已过期');
    }
  }

  private async findExistingActivePass(userId: number, scoreProfileId: number) {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ publicId: string }>>(
      `SELECT publicId FROM score_access_passes
       WHERE userId = ? AND scoreProfileId = ? AND status = 'active' AND (expiresAt IS NULL OR expiresAt > NOW())
       ORDER BY createdAt DESC, id DESC LIMIT 1`,
      userId,
      scoreProfileId,
    );
    return rows[0] || null;
  }

  private normalizeQuotaTotal(value: unknown, fallback: number | null): number | null {
    if (value === undefined) return fallback;
    if (value === null || value === '') return null;
    const total = Number(value);
    if (!Number.isInteger(total) || total < 0 || total > 999) {
      throw new BadRequestException('志愿表生成次数必须在 0 到 999 之间，或设为无限');
    }
    return total;
  }

  private normalizeQuotaTotalForUpdate(dto: UpdateRedeemCodeQuotaDto): number | null {
    if (!Object.prototype.hasOwnProperty.call(dto, 'volunteerTableQuotaTotal')) {
      throw new BadRequestException('请填写志愿表生成次数');
    }
    return this.normalizeQuotaTotal(dto.volunteerTableQuotaTotal, DEFAULT_VOLUNTEER_TABLE_QUOTA_TOTAL);
  }

  private assertQuotaNotBelowUsed(total: number | null, usedValue: unknown) {
    const used = Number(usedValue || 0);
    if (total != null && total < used) {
      throw new BadRequestException(`志愿表生成次数不能低于已使用次数 ${used}`);
    }
  }

  private nullableNumber(value: unknown): number | null {
    return value == null ? null : Number(value);
  }

  private quotaRemaining(totalValue: unknown, usedValue: unknown): number | null {
    if (totalValue == null) return null;
    return Math.max(Number(totalValue) - Number(usedValue || 0), 0);
  }

  private toQuotaVo(row: any) {
    const total = this.nullableNumber(row.volunteerTableQuotaTotal);
    const used = Number(row.volunteerTableQuotaUsed || 0);
    return {
      total,
      used,
      remaining: this.quotaRemaining(total, used),
      unlimited: total == null,
      lastUsedAt: row.volunteerTableQuotaLastUsedAt || null,
      updatedByAdminId: this.nullableNumber(row.volunteerTableQuotaUpdatedByAdminId),
      updatedAt: row.volunteerTableQuotaUpdatedAt || null,
      updateReason: row.volunteerTableQuotaUpdateReason || null,
    };
  }

  private async generateUniqueCode(tx: Prisma.TransactionClient): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const code = this.formatCode(this.randomCodeBody());
      const rows = await tx.$queryRawUnsafe<Array<{ id: number }>>(
        'SELECT id FROM redeem_codes WHERE codeHash = ? LIMIT 1',
        this.hashCode(code),
      );
      if (!rows[0]) return code;
    }
    throw new Error('兑换码生成失败，请重试');
  }

  private randomCodeBody(): string {
    const bytes = randomBytes(16);
    let text = '';
    for (const byte of bytes) text += CODE_ALPHABET[byte % CODE_ALPHABET.length];
    return text;
  }

  private formatCode(body: string): string {
    const groups = body.match(/.{1,4}/g) || [body];
    return `GK-${groups.join('-')}`;
  }

  private normalizeCode(input: string): string {
    let normalized = String(input || '').toUpperCase().replace(/[\s-]+/g, '');
    if (!normalized.startsWith('GK') && normalized.length === 16) normalized = `GK${normalized}`;
    if (!/^GK[A-Z2-9]{16}$/.test(normalized)) throw new BadRequestException('兑换码格式错误');
    return this.formatCode(normalized.slice(2));
  }

  private hashCode(code: string): string {
    const normalized = String(code || '').toUpperCase().replace(/[\s-]+/g, '');
    return createHmac('sha256', getRedeemCodeSecret()).update(normalized).digest('hex');
  }

  private previewCode(code: string): string {
    const normalized = String(code || '').toUpperCase().replace(/[\s-]+/g, '');
    return `***-${normalized.slice(-4)}`;
  }

  private newBatchId(): string {
    return `rc_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
  }

  private newPublicId(prefix: string): string {
    return `${prefix}_${randomBytes(12).toString('hex')}`;
  }
}
