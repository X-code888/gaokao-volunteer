import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { UserService } from '../user/user.service';
import { PaymentService } from '../payment/payment.service';
import { FinanceService, type LedgerQuery } from '../finance/finance.service';
import { RedeemCodeService } from '../redeem-code/redeem-code.service';
import { verifyOperationPassword } from '../../common/security/operation-verify';
import { ConfirmRefundDto, CorrectScoreProfileDto, ManualConfirmPaymentDto, RecordSupportResultDto, RefundPaymentDto } from '../payment/dto/admin-payment.dto';
import { GenerateRedeemCodesDto, GrantFreeAccessDto, ManualLedgerEntryDto, ReviewRebateDto, RevokeRedeemCodeDto, UpdateGlobalPricingDto, UpdateRedeemCodeQuotaDto, UpsertAgentDto } from './dto/admin-agent.dto';
import { readPricingSettings, writePricingSettings } from '../../common/pricing/pricing-settings';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService, private readonly userService: UserService, private readonly paymentService: PaymentService, private readonly finance: FinanceService, private readonly redeemCodeService: RedeemCodeService) {}

  adminLogin(phone: string, password: string) { return this.userService.login(phone, password, 'admin'); }
  agentLogin(phone: string, password: string) { return this.userService.login(phone, password, 'agent'); }

  async dashboard() {
    const rows = await Promise.all([
      this.count('users'), this.count('agent_profiles'), this.countWhere('payment_orders', "status = 'pending'"), this.countWhere('payment_orders', "status IN ('paid','access_granted')"), this.countWhere('rebate_records', "status = 'pending_review'"),
    ]);
    return { users: rows[0], agents: rows[1], pendingOrders: rows[2], paidOrders: rows[3], pendingRebates: rows[4] };
  }

  async listAgents() {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT a.*, u.phone, u.nickname,
        COALESCE(v.visitCount, 0) AS visitCount,
        COALESCE(attribution.customerCount, 0) AS attributedCustomerCount,
        COALESCE(orderStats.orderCount, 0) AS orderCount,
        COALESCE(orderStats.orderUserCount, 0) AS orderUserCount,
        COALESCE(orderStats.paidOrderCount, 0) AS paidOrderCount,
        COALESCE(orderStats.paidUserCount, 0) AS paidUserCount,
        COALESCE(orderStats.refundOrderCount, 0) AS refundOrderCount,
        COALESCE(orderStats.refundUserCount, 0) AS refundUserCount,
        COALESCE(orderStats.paidAmountCents, 0) AS paidAmountCents,
        COALESCE(orderStats.refundAmountCents, 0) AS refundAmountCents,
        COALESCE(rebateStats.rebateAmountCents, 0) AS rebateAmountCents,
        COALESCE(rebateStats.pendingRebateCents, 0) AS pendingRebateCents,
        COALESCE(rebateStats.paidRebateCents, 0) AS paidRebateCents
       FROM agent_profiles a
       LEFT JOIN users u ON u.id = a.userId
       LEFT JOIN (
         SELECT agentId, COUNT(*) AS visitCount FROM agent_landing_events GROUP BY agentId
       ) v ON v.agentId = a.id
       LEFT JOIN (
         SELECT agentId, COUNT(*) AS customerCount FROM user_agent_attributions WHERE status = 'active' GROUP BY agentId
       ) attribution ON attribution.agentId = a.id
       LEFT JOIN (
         SELECT o.agentId,
           COUNT(*) AS orderCount,
           COUNT(DISTINCT o.userId) AS orderUserCount,
           SUM(CASE WHEN o.paidAt IS NOT NULL OR o.status IN ('paid','access_granted','refunded') THEN 1 ELSE 0 END) AS paidOrderCount,
           COUNT(DISTINCT CASE WHEN o.paidAt IS NOT NULL OR o.status IN ('paid','access_granted','refunded') THEN o.userId END) AS paidUserCount,
           SUM(CASE WHEN o.refundedAt IS NOT NULL OR o.status = 'refunded' THEN 1 ELSE 0 END) AS refundOrderCount,
           COUNT(DISTINCT CASE WHEN o.refundedAt IS NOT NULL OR o.status = 'refunded' THEN o.userId END) AS refundUserCount,
           SUM(CASE WHEN o.paidAt IS NOT NULL OR o.status IN ('paid','access_granted','refunded') THEN COALESCE(o.paidAmountCents, o.amountCents) ELSE 0 END) AS paidAmountCents,
           SUM(COALESCE(refundStats.refundAmountCents, 0)) AS refundAmountCents
         FROM payment_orders o
         LEFT JOIN (
           SELECT orderId, SUM(CASE WHEN status = 'succeeded' THEN amountCents ELSE 0 END) AS refundAmountCents
           FROM payment_refunds
           GROUP BY orderId
         ) refundStats ON refundStats.orderId = o.id
         WHERE o.agentId IS NOT NULL
         GROUP BY o.agentId
       ) orderStats ON orderStats.agentId = a.id
       LEFT JOIN (
         SELECT agentId,
           SUM(amountCents) AS rebateAmountCents,
           SUM(CASE WHEN status = 'pending_review' THEN amountCents ELSE 0 END) AS pendingRebateCents,
           SUM(CASE WHEN status = 'paid' THEN amountCents ELSE 0 END) AS paidRebateCents
         FROM rebate_records
         GROUP BY agentId
       ) rebateStats ON rebateStats.agentId = a.id
       ORDER BY a.createdAt DESC
       LIMIT 200`,
    );
    return rows.map((row) => this.toAgentSummary(row));
  }

  async getAgentDetail(code: string) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      'SELECT a.*, u.phone, u.nickname FROM agent_profiles a LEFT JOIN users u ON u.id = a.userId WHERE a.code = ? LIMIT 1',
      code,
    );
    const agent = rows[0];
    if (!agent) throw new NotFoundException('代理不存在');
    const [customers, orders, refunds, rebates, customerPrices] = await Promise.all([
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT attr.userId, attr.agentId, attr.agentCode, attr.source, attr.status AS attributionStatus, attr.firstSeenAt, attr.lastSeenAt,
          u.phone, u.nickname, u.createdAt AS userCreatedAt,
          COALESCE(orderStats.orderCount, 0) AS orderCount,
          COALESCE(orderStats.paidOrderCount, 0) AS paidOrderCount,
          COALESCE(orderStats.paidAmountCents, 0) AS paidAmountCents,
          COALESCE(orderStats.refundCount, 0) AS refundCount,
          COALESCE(orderStats.refundAmountCents, 0) AS refundAmountCents,
          orderStats.latestOrderNo, orderStats.latestOrderStatus, orderStats.latestOrderAt, orderStats.latestPaidAt,
          rebateStats.latestRebateStatus, COALESCE(rebateStats.rebateAmountCents, 0) AS rebateAmountCents
         FROM user_agent_attributions attr
         LEFT JOIN users u ON u.id = attr.userId
         LEFT JOIN (
           SELECT o.userId,
             COUNT(*) AS orderCount,
             SUM(CASE WHEN o.paidAt IS NOT NULL OR o.status IN ('paid','access_granted','refunded') THEN 1 ELSE 0 END) AS paidOrderCount,
             SUM(CASE WHEN o.paidAt IS NOT NULL OR o.status IN ('paid','access_granted','refunded') THEN COALESCE(o.paidAmountCents, o.amountCents) ELSE 0 END) AS paidAmountCents,
             SUM(COALESCE(refundStats.refundCount, 0)) AS refundCount,
             SUM(COALESCE(refundStats.refundAmountCents, 0)) AS refundAmountCents,
             SUBSTRING_INDEX(GROUP_CONCAT(o.orderNo ORDER BY o.createdAt DESC SEPARATOR ','), ',', 1) AS latestOrderNo,
             SUBSTRING_INDEX(GROUP_CONCAT(o.status ORDER BY o.createdAt DESC SEPARATOR ','), ',', 1) AS latestOrderStatus,
             MAX(o.createdAt) AS latestOrderAt,
             MAX(o.paidAt) AS latestPaidAt
           FROM payment_orders o
           LEFT JOIN (
             SELECT orderId,
               SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS refundCount,
               SUM(CASE WHEN status = 'succeeded' THEN amountCents ELSE 0 END) AS refundAmountCents
             FROM payment_refunds
             GROUP BY orderId
           ) refundStats ON refundStats.orderId = o.id
           WHERE o.agentId = ?
           GROUP BY o.userId
         ) orderStats ON orderStats.userId = attr.userId
         LEFT JOIN (
           SELECT r.userId,
             SUBSTRING_INDEX(GROUP_CONCAT(r.status ORDER BY r.createdAt DESC SEPARATOR ','), ',', 1) AS latestRebateStatus,
             SUM(r.amountCents) AS rebateAmountCents
           FROM rebate_records r
           WHERE r.agentId = ?
           GROUP BY r.userId
         ) rebateStats ON rebateStats.userId = attr.userId
         WHERE attr.agentId = ?
         ORDER BY attr.lastSeenAt DESC, attr.id DESC
         LIMIT 500`,
        agent.id, agent.id, agent.id,
      ),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT o.*, u.phone, u.nickname,
          COALESCE(refundStats.refundCount, 0) AS refundCount,
          COALESCE(refundStats.refundAmountCents, 0) AS refundAmountCents,
          refundStats.latestRefundStatus, refundStats.latestRefundAt
         FROM payment_orders o
         LEFT JOIN users u ON u.id = o.userId
         LEFT JOIN (
           SELECT orderId,
             COUNT(*) AS refundCount,
             SUM(CASE WHEN status = 'succeeded' THEN amountCents ELSE 0 END) AS refundAmountCents,
             SUBSTRING_INDEX(GROUP_CONCAT(status ORDER BY createdAt DESC SEPARATOR ','), ',', 1) AS latestRefundStatus,
             MAX(refundedAt) AS latestRefundAt
           FROM payment_refunds
           GROUP BY orderId
         ) refundStats ON refundStats.orderId = o.id
         WHERE o.agentId = ?
         ORDER BY o.createdAt DESC
         LIMIT 300`,
        agent.id,
      ),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT pr.*, o.orderNo, o.amountCents AS orderAmountCents, u.phone, u.nickname
         FROM payment_refunds pr
         LEFT JOIN payment_orders o ON o.id = pr.orderId
         LEFT JOIN users u ON u.id = o.userId
         WHERE o.agentId = ?
         ORDER BY pr.createdAt DESC
         LIMIT 300`,
        agent.id,
      ),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT r.*, o.orderNo, o.amountCents AS orderAmountCents, o.paidAmountCents, u.phone, u.nickname
         FROM rebate_records r
         LEFT JOIN payment_orders o ON o.id = r.orderId
         LEFT JOIN users u ON u.id = r.userId
         WHERE r.agentId = ?
         ORDER BY r.createdAt DESC
         LIMIT 300`,
        agent.id,
      ),
      this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM customer_price_overrides WHERE agentId = ? ORDER BY createdAt DESC LIMIT 200', agent.id),
    ]);
    return {
      agent: this.toAgentSummary(agent),
      customers: customers.map((row) => this.toAgentCustomer(row)),
      orders: orders.map((row) => this.toAgentOrder(row)),
      refunds: refunds.map((row) => this.toRefundVo(row)),
      rebates: rebates.map((row) => this.toRebateVo(row, 'agent')),
      customerPrices: customerPrices.map((row) => this.normalizeNumbers(row, ['id', 'agentId', 'userId', 'priceCents'])),
    };
  }

  async getPricing() { return readPricingSettings(this.prisma); }

  async updatePricing(actorUserId: number, dto: UpdateGlobalPricingDto) {
    verifyOperationPassword(dto.operationPassword);
    if (dto.defaultPriceCents <= 0 || dto.minPriceCents <= 0) throw new BadRequestException('面向用户的价格必须大于 0');
    if (dto.defaultPriceCents < dto.minPriceCents) throw new BadRequestException('全局公开价不能低于全局最低成交价');
    const data = await writePricingSettings(this.prisma, { defaultPriceCents: dto.defaultPriceCents, minPriceCents: dto.minPriceCents });
    await this.audit(actorUserId, 'pricing.update', 'system_settings', 'score_profile_price', { ...data });
    return data;
  }

  async upsertAgent(actorUserId: number, dto: UpsertAgentDto) {
    verifyOperationPassword(dto.operationPassword);
    const pricing = await readPricingSettings(this.prisma);
    const bindingUserId = await this.resolveAgentUserId(dto);
    if (!bindingUserId && !dto.code) throw new BadRequestException('请填写代理用户手机号');
    const existing = bindingUserId ? await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM agent_profiles WHERE userId = ? LIMIT 1', bindingUserId) : [];
    const code = dto.code?.trim() || existing[0]?.code || await this.generateAgentCode();
    const rebatePercentBps = dto.rebatePercentBps ?? existing[0]?.rebatePercentBps ?? 2000;
    await this.prisma.$transaction(async (tx) => {
      if (bindingUserId) await tx.$executeRawUnsafe("UPDATE users SET role = 'agent', updatedAt = NOW() WHERE id = ?", bindingUserId);
      await tx.$executeRawUnsafe(
        `INSERT INTO agent_profiles (userId, code, displayName, status, defaultPublicPriceCents, defaultExclusivePriceCents, minPriceCents, rebatePercentBps, rebateSingleCapCents, rebateMonthlyCapCents, rebateTotalCapCents, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL, NULL, NULL, NOW(), NOW())
         ON DUPLICATE KEY UPDATE userId = VALUES(userId), displayName = VALUES(displayName), status = VALUES(status), minPriceCents = VALUES(minPriceCents), rebatePercentBps = VALUES(rebatePercentBps), rebateSingleCapCents = NULL, rebateMonthlyCapCents = NULL, rebateTotalCapCents = NULL, updatedAt = NOW()`,
        bindingUserId ?? null, code, dto.displayName, dto.status || 'active', pricing.defaultPriceCents, pricing.minPriceCents, rebatePercentBps,
      );
    });
    await this.audit(actorUserId, 'agent.upsert', 'agent', code, this.cleanSensitive({ ...dto, code, userId: bindingUserId ?? dto.userId, rebatePercentBps }));
    return { ok: true, code, userId: bindingUserId ?? null };
  }

  listOrders() { return this.paymentService.adminListOrders(); }
  getOrder(orderNo: string) { return this.paymentService.adminGetOrder(orderNo); }

  async manualConfirmPayment(actorUserId: number, orderNo: string, dto: ManualConfirmPaymentDto) { verifyOperationPassword(dto.operationPassword); return this.paymentService.manualConfirm(orderNo, actorUserId, dto); }
  async requestRefund(actorUserId: number, orderNo: string, dto: RefundPaymentDto) { verifyOperationPassword(dto.operationPassword); return this.paymentService.requestRefund(orderNo, actorUserId, dto); }
  async confirmRefund(actorUserId: number, orderNo: string, refundNo: string, dto: ConfirmRefundDto) { verifyOperationPassword(dto.operationPassword); return this.paymentService.confirmRefundSuccess(orderNo, refundNo, actorUserId, dto); }
  async correctScoreProfile(actorUserId: number, orderNo: string, dto: CorrectScoreProfileDto) { verifyOperationPassword(dto.operationPassword); return this.paymentService.correctScoreProfile(orderNo, actorUserId, dto); }
  async recordSupportResult(actorUserId: number, orderNo: string, dto: RecordSupportResultDto) { verifyOperationPassword(dto.operationPassword); return this.paymentService.recordSupportResult(orderNo, actorUserId, dto); }

  async grantFreeAccess(actorUserId: number, dto: GrantFreeAccessDto) {
    verifyOperationPassword(dto.operationPassword);
    let scoreProfileId: number | null = null;
    if (dto.scoreProfilePublicId) {
      const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT id, userId FROM score_profiles WHERE publicId = ? LIMIT 1', dto.scoreProfilePublicId);
      if (!rows[0] || Number(rows[0].userId) !== Number(dto.userId)) throw new BadRequestException('成绩档案不属于该用户');
      scoreProfileId = Number(rows[0].id);
    }
    const publicId = this.newPublicId('pass');
    await this.prisma.$executeRawUnsafe(`INSERT INTO score_access_passes (publicId, userId, scoreProfileId, source, status, grantedByAdminId, reason, createdAt, updatedAt) VALUES (?, ?, ?, 'admin_free', 'active', ?, ?, NOW(), NOW())`, publicId, dto.userId, scoreProfileId, actorUserId, dto.reason || 'admin_free_access');
    await this.audit(actorUserId, 'access.grant_free', 'user', String(dto.userId), { scoreProfilePublicId: dto.scoreProfilePublicId, reason: dto.reason });
    return { publicId, status: 'active' };
  }

  async generateRedeemCodes(actorUserId: number, dto: GenerateRedeemCodesDto) {
    verifyOperationPassword(dto.operationPassword);
    const data = await this.redeemCodeService.generateCodes(actorUserId, dto);
    await this.audit(actorUserId, 'redeem_code.generate', 'redeem_code_batch', data.batchId, { count: data.count, note: dto.note || null, volunteerTableQuotaTotal: data.volunteerTableQuotaTotal });
    return data;
  }

  listRedeemCodes() {
    return this.redeemCodeService.listCodes();
  }

  async updateRedeemCodeQuota(actorUserId: number, id: number, dto: UpdateRedeemCodeQuotaDto) {
    verifyOperationPassword(dto.operationPassword);
    const data = await this.redeemCodeService.updateCodeQuota(id, actorUserId, dto);
    await this.audit(actorUserId, 'redeem_code.update_volunteer_table_quota', 'redeem_code', String(id), {
      volunteerTableQuotaTotal: data.volunteerTableQuotaTotal,
      volunteerTableQuotaUsed: data.volunteerTableQuotaUsed,
      reason: dto.reason || null,
    });
    return data;
  }

  async updateRedeemCodeBatchQuota(actorUserId: number, batchId: string, dto: UpdateRedeemCodeQuotaDto) {
    verifyOperationPassword(dto.operationPassword);
    const data = await this.redeemCodeService.updateBatchQuota(batchId, actorUserId, dto);
    await this.audit(actorUserId, 'redeem_code_batch.update_volunteer_table_quota', 'redeem_code_batch', batchId, {
      count: data.count,
      volunteerTableQuotaTotal: data.volunteerTableQuotaTotal,
      maxVolunteerTableQuotaUsed: data.maxVolunteerTableQuotaUsed,
      reason: dto.reason || null,
    });
    return data;
  }

  async revokeRedeemCode(actorUserId: number, id: number, dto: RevokeRedeemCodeDto) {
    verifyOperationPassword(dto.operationPassword);
    const data = await this.redeemCodeService.revokeCode(id, actorUserId, dto);
    await this.audit(actorUserId, 'redeem_code.revoke', 'redeem_code', String(id), {
      batchId: data.batchId,
      codePreview: data.codePreview,
      usedByUserId: data.usedByUserId,
      usedScoreProfileId: data.usedScoreProfileId,
      accessPassId: data.accessPassId,
      reason: dto.reason || null,
    });
    return data;
  }

  async listRebates() {
    const rows = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT 'agent' AS rebateKind, r.id, r.publicId, r.orderId, r.agentId, r.userId, NULL AS inviterUserId, NULL AS inviteeUserId,
        r.amountCents, r.percentBps, r.status, r.reviewNote, r.paidAt, r.createdAt, r.updatedAt,
        a.code AS agentCode, a.displayName AS agentName, o.orderNo, o.amountCents AS orderAmountCents, o.paidAmountCents,
        u.phone AS customerPhone, u.nickname AS customerNickname, NULL AS inviterPhone, NULL AS inviterNickname
       FROM rebate_records r
       LEFT JOIN agent_profiles a ON a.id = r.agentId
       LEFT JOIN payment_orders o ON o.id = r.orderId
       LEFT JOIN users u ON u.id = r.userId
       UNION ALL
       SELECT 'user_invite' AS rebateKind, r.id, r.publicId, r.orderId, NULL AS agentId, NULL AS userId, r.inviterUserId, r.inviteeUserId,
        r.amountCents, r.percentBps, r.status, r.reviewNote, r.paidAt, r.createdAt, r.updatedAt,
        NULL AS agentCode, NULL AS agentName, o.orderNo, o.amountCents AS orderAmountCents, o.paidAmountCents,
        invitee.phone AS customerPhone, invitee.nickname AS customerNickname, inviter.phone AS inviterPhone, inviter.nickname AS inviterNickname
       FROM user_invite_rebate_records r
       LEFT JOIN payment_orders o ON o.id = r.orderId
       LEFT JOIN users inviter ON inviter.id = r.inviterUserId
       LEFT JOIN users invitee ON invitee.id = r.inviteeUserId
       ORDER BY createdAt DESC
       LIMIT 300`,
    );
    return rows.map((row) => this.toRebateVo(row, row.rebateKind));
  }

  async reviewRebate(actorUserId: number, publicId: string, dto: ReviewRebateDto) {
    verifyOperationPassword(dto.operationPassword);
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM rebate_records WHERE publicId = ? LIMIT 1', publicId);
    const rebate = rows[0];
    if (!rebate) return this.reviewUserInviteRebate(actorUserId, publicId, dto);
    const allowed: Record<string, string[]> = { pending_review: ['approved', 'rejected'], approved: ['paid'], rejected: [], paid: [] };
    if (!allowed[rebate.status]?.includes(dto.status)) throw new BadRequestException('返现状态流转不合法');
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('UPDATE rebate_records SET status = ?, reviewedByAdminId = ?, reviewNote = ?, paidAt = IF(? = \'paid\', NOW(), paidAt), updatedAt = NOW() WHERE id = ?', dto.status, actorUserId, dto.note || null, dto.status, rebate.id);
      if (dto.status === 'paid') {
        await this.finance.addLedgerEntry({ type: 'rebate_payout', direction: 'debit', amountCents: Number(rebate.amountCents), orderId: rebate.orderId, rebateId: rebate.id, userId: rebate.userId, agentId: rebate.agentId, subject: `线下返现打款 ${publicId}`, evidenceUrl: dto.evidenceUrl, metadata: { note: dto.note }, createdByAdminId: actorUserId }, tx);
      }
    });
    await this.audit(actorUserId, 'rebate.review', 'rebate', publicId, { status: dto.status, note: dto.note, evidenceUrl: dto.evidenceUrl });
    return { publicId, status: dto.status };
  }

  async reviewUserInviteRebate(actorUserId: number, publicId: string, dto: ReviewRebateDto) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM user_invite_rebate_records WHERE publicId = ? LIMIT 1', publicId);
    const rebate = rows[0];
    if (!rebate) throw new NotFoundException('返现记录不存在');
    const allowed: Record<string, string[]> = { pending_review: ['approved', 'rejected'], approved: ['paid'], rejected: [], paid: [] };
    if (!allowed[rebate.status]?.includes(dto.status)) throw new BadRequestException('返现状态流转不合法');
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('UPDATE user_invite_rebate_records SET status = ?, reviewedByAdminId = ?, reviewNote = ?, paidAt = IF(? = \'paid\', NOW(), paidAt), updatedAt = NOW() WHERE id = ?', dto.status, actorUserId, dto.note || null, dto.status, rebate.id);
      if (dto.status === 'paid') {
        await this.finance.addLedgerEntry({
          type: 'user_invite_rebate_payout',
          direction: 'debit',
          amountCents: Number(rebate.amountCents),
          orderId: rebate.orderId,
          userId: rebate.inviterUserId,
          subject: `用户邀请返现线下打款 ${publicId}`,
          evidenceUrl: dto.evidenceUrl,
          metadata: { note: dto.note, inviteeUserId: rebate.inviteeUserId, publicId },
          createdByAdminId: actorUserId,
        }, tx);
      }
    });
    await this.audit(actorUserId, 'user_invite_rebate.review', 'rebate', publicId, { status: dto.status, note: dto.note, evidenceUrl: dto.evidenceUrl });
    return { publicId, status: dto.status, rebateKind: 'user_invite' };
  }

  ledger(query?: LedgerQuery) { return this.finance.listLedger(query || {}); }
  financeStats() { return this.finance.stats(); }

  async createManualLedgerEntry(actorUserId: number, dto: ManualLedgerEntryDto) {
    verifyOperationPassword(dto.operationPassword);
    let orderId: number | null = null;
    let userId: number | null = dto.userId ?? null;
    let agentId: number | null = dto.agentId ?? null;
    if (dto.orderNo) {
      const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT id, userId, agentId FROM payment_orders WHERE orderNo = ? LIMIT 1', dto.orderNo);
      if (!rows[0]) throw new NotFoundException('关联订单不存在');
      orderId = Number(rows[0].id);
      userId = userId ?? Number(rows[0].userId);
      agentId = agentId ?? (rows[0].agentId == null ? null : Number(rows[0].agentId));
    }
    await this.finance.addLedgerEntry({
      type: 'manual_adjustment',
      direction: dto.direction,
      amountCents: Number(dto.amountCents),
      orderId,
      userId,
      agentId,
      subject: dto.subject,
      evidenceUrl: dto.evidenceUrl || null,
      metadata: { note: dto.note || null, orderNo: dto.orderNo || null },
      createdByAdminId: actorUserId,
    });
    await this.audit(actorUserId, 'finance.manual_ledger.create', 'finance_ledger', dto.orderNo || 'manual_adjustment', this.cleanSensitive(dto));
    return { ok: true };
  }

  private async count(table: string) { const rows = await this.prisma.$queryRawUnsafe<any[]>(`SELECT COUNT(*) AS count FROM ${table}`); return Number(rows[0]?.count || 0); }
  private async countWhere(table: string, where: string) { const rows = await this.prisma.$queryRawUnsafe<any[]>(`SELECT COUNT(*) AS count FROM ${table} WHERE ${where}`); return Number(rows[0]?.count || 0); }
  private async audit(actorUserId: number, action: string, targetType: string, targetId: string, metadata?: Record<string, unknown>) { await this.prisma.$executeRawUnsafe('INSERT INTO admin_audit_logs (actorUserId, actorRole, action, targetType, targetId, metadata, createdAt) VALUES (?, \'admin\', ?, ?, ?, CAST(? AS JSON), NOW())', actorUserId, action, targetType, targetId, JSON.stringify(metadata ?? null)); }

  private toAgentSummary(row: any) {
    const numberFields = [
      'id', 'userId', 'defaultPublicPriceCents', 'defaultExclusivePriceCents', 'minPriceCents', 'rebatePercentBps',
      'visitCount', 'attributedCustomerCount', 'orderCount', 'orderUserCount', 'paidOrderCount', 'paidUserCount',
      'refundOrderCount', 'refundUserCount', 'paidAmountCents', 'refundAmountCents', 'rebateAmountCents',
      'pendingRebateCents', 'paidRebateCents',
    ];
    const data = this.normalizeNumbers(row, numberFields);
    data.publicUrl = this.agentPublicUrl(data.code);
    data.user = data.userId ? { id: data.userId, phone: data.phone, nickname: data.nickname } : null;
    return data;
  }

  private toAgentCustomer(row: any) {
    const data = this.normalizeNumbers(row, ['userId', 'agentId', 'orderCount', 'paidOrderCount', 'paidAmountCents', 'refundCount', 'refundAmountCents', 'rebateAmountCents']);
    data.hasOrdered = Number(data.orderCount || 0) > 0;
    data.hasPaid = Number(data.paidOrderCount || 0) > 0;
    data.refundStatus = Number(data.refundCount || 0) > 0 ? 'refunded' : 'none';
    return data;
  }

  private toAgentOrder(row: any) {
    const data = this.normalizeNumbers(row, ['id', 'userId', 'scoreProfileId', 'agentId', 'amountCents', 'paidAmountCents', 'refundCount', 'refundAmountCents']);
    data.user = { id: data.userId, phone: data.phone, nickname: data.nickname };
    data.refundStatus = data.latestRefundStatus || (data.refundedAt ? 'succeeded' : 'none');
    return data;
  }

  private toRefundVo(row: any) {
    const data = this.normalizeNumbers(row, ['id', 'orderId', 'amountCents', 'requestedByAdminId', 'reviewedByAdminId', 'orderAmountCents']);
    data.user = { phone: data.phone, nickname: data.nickname };
    return data;
  }

  private toRebateVo(row: any, kind = 'agent') {
    const data = this.normalizeNumbers(row, ['id', 'orderId', 'agentId', 'userId', 'inviterUserId', 'inviteeUserId', 'amountCents', 'percentBps', 'orderAmountCents', 'paidAmountCents']);
    data.rebateKind = kind || data.rebateKind || 'agent';
    data.customer = { phone: data.customerPhone || data.phone || null, nickname: data.customerNickname || data.nickname || null };
    data.inviter = data.inviterUserId ? { id: data.inviterUserId, phone: data.inviterPhone, nickname: data.inviterNickname } : null;
    data.agent = data.agentId ? { id: data.agentId, code: data.agentCode, displayName: data.agentName } : null;
    return data;
  }

  private normalizeNumbers<T extends Record<string, any>>(row: T, fields: string[]) {
    const data: any = { ...row };
    fields.forEach((field) => {
      if (data[field] !== undefined && data[field] !== null) data[field] = Number(data[field]);
    });
    return data;
  }

  private agentPublicUrl(code: string) {
    return `${(process.env.PUBLIC_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')}/a/${code}`;
  }

  private async generateAgentCode(): Promise<string> {
    for (let i = 0; i < 12; i += 1) {
      const code = `a${randomBytes(4).toString('hex')}`;
      const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT id FROM agent_profiles WHERE code = ? LIMIT 1', code);
      if (!rows[0]) return code;
    }
    throw new Error('代理邀请码生成失败，请稍后重试');
  }

  private async resolveAgentUserId(dto: UpsertAgentDto): Promise<number | null> {
    if (!dto.userPhone) return dto.userId ?? null;
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: number; phone: string }>>('SELECT id, phone FROM users WHERE phone = ? LIMIT 1', dto.userPhone);
    const user = rows[0];
    if (!user) throw new NotFoundException('代理用户手机号尚未注册');
    if (dto.userId && Number(dto.userId) !== Number(user.id)) throw new BadRequestException('用户 ID 与手机号不匹配');
    return Number(user.id);
  }

  private cleanSensitive(dto: any) { const copy = { ...dto }; delete copy.operationPassword; return copy; }
  private newPublicId(prefix: string) { return `${prefix}_${randomBytes(12).toString('hex')}`; }
}
