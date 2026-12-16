import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ScoreProfileService } from '../score-profile/score-profile.service';
import { FinanceService } from '../finance/finance.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { ConfirmRefundDto, CorrectScoreProfileDto, ManualConfirmPaymentDto, RecordSupportResultDto, RefundPaymentDto } from './dto/admin-payment.dto';
import { readPricingSettings } from '../../common/pricing/pricing-settings';

const PAID_STATUSES = ['paid', 'access_granted'];
const ACTIVE_PENDING_STATUSES = ['pending', 'created'];
const USER_INVITE_REBATE_PERCENT_KEY = 'user_invite_rebate_percent_bps';
const DEFAULT_USER_INVITE_REBATE_PERCENT_BPS = 500;

@Injectable()
export class PaymentService {
  constructor(private readonly prisma: PrismaService, private readonly scoreProfileService: ScoreProfileService, private readonly finance: FinanceService) {}

  async createOrder(userId: number, dto: CreatePaymentDto) {
    const locked = await this.scoreProfileService.lockForUser(userId, dto);
    const scoreProfileId = locked.internalId;

    const existingPass = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT p.publicId, p.source, o.orderNo FROM score_access_passes p LEFT JOIN payment_orders o ON o.id = p.orderId WHERE p.userId = ? AND p.scoreProfileId = ? AND p.status = 'active' AND (p.expiresAt IS NULL OR p.expiresAt > NOW()) ORDER BY p.createdAt DESC LIMIT 1`, userId, scoreProfileId,
    );
    if (existingPass[0]) {
      return {
        accessGranted: true,
        accessPassId: existingPass[0].publicId,
        orderNo: existingPass[0].orderNo || null,
        order: null,
        scoreProfile: locked.profile,
        freeAccessGranted: existingPass[0].source === 'agent_self_free',
      };
    }

    // 代理不再自动获得免费权益，通过正常购买/兑换码/管理员发放

    const existingOrder = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM payment_orders WHERE userId = ? AND scoreProfileId = ? AND status IN ('pending','created') ORDER BY createdAt DESC LIMIT 1`, userId, scoreProfileId,
    );
    if (existingOrder[0]) return { accessGranted: false, order: this.toOrderVo(existingOrder[0]), scoreProfile: locked.profile };

    const effectiveAgentCode = dto.agentCode || await this.getAttributedAgentCode(userId);
    const pricing = await this.resolvePricing(userId, effectiveAgentCode || undefined);
    const orderNo = this.newOrderNo();
    const subject = `${locked.profile.province}${locked.profile.subjectType} AI 专家成绩档案授权`;
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO payment_orders (orderNo, userId, scoreProfileId, agentId, agentCodeSnapshot, status, provider, subject, amountCents, currency, expiresAt, priceSnapshot, attributionSnapshot, rebateSnapshot, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, 'pending', 'manual', ?, ?, 'CNY', DATE_ADD(NOW(), INTERVAL 30 MINUTE), CAST(? AS JSON), CAST(? AS JSON), CAST(? AS JSON), NOW(), NOW())`,
      orderNo, userId, scoreProfileId, pricing.agent?.id ?? null, pricing.agent?.code ?? null, subject, pricing.amountCents, JSON.stringify(pricing.priceSnapshot), JSON.stringify(pricing.attributionSnapshot), JSON.stringify(pricing.rebateSnapshot),
    );
    const order = await this.getOrderRow(orderNo);
    await this.addPaymentEvent(order.id, orderNo, 'manual', 'order_created', true, null, { notice: '订单已创建，等待人工确认支付' });
    return { accessGranted: false, order: this.toOrderVo(order), scoreProfile: locked.profile, paymentNotice: '订单已创建，请联系客服完成支付并由管理员人工确认。' };
  }

  private async isAgentSelfAccount(_userId: number): Promise<boolean> { return false; }

  private async grantAgentSelfFreeAccess(userId: number, locked: any) {
    const profileHash = this.scoreProfileService.hashCanonicalProfile(locked.canonical);
    const existing = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT p.publicId, p.status, p.expiresAt, sp.profileHash FROM score_access_passes p LEFT JOIN score_profiles sp ON sp.id = p.scoreProfileId WHERE p.userId = ? AND p.source = 'agent_self_free' ORDER BY p.createdAt ASC, p.id ASC LIMIT 1`,
      userId,
    );
    if (existing[0]) {
      const current = existing[0];
      const active = current.status === 'active' && (!current.expiresAt || new Date(current.expiresAt).getTime() > Date.now());
      if (!active || String(current.profileHash || '') !== profileHash) {
        throw new BadRequestException('代理本人免费权益只能绑定一个成绩档案');
      }
      return {
        accessGranted: true,
        accessPassId: current.publicId,
        order: null,
        scoreProfile: locked.profile,
        freeAccessGranted: true,
        paymentNotice: '代理本人免费授权已开通，无需生成订单。',
      };
    }

    const publicId = this.newPublicId('pass');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO score_access_passes (publicId, userId, scoreProfileId, source, status, reason, createdAt, updatedAt) VALUES (?, ?, ?, 'agent_self_free', 'active', 'active_agent_self_access', NOW(), NOW())`,
      publicId,
      userId,
      locked.internalId,
    );
    return {
      accessGranted: true,
      accessPassId: publicId,
      order: null,
      scoreProfile: locked.profile,
      freeAccessGranted: true,
      paymentNotice: '代理本人免费授权已开通，无需生成订单。',
    };
  }

  async getOrderForUser(userId: number, orderNo: string) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM payment_orders WHERE userId = ? AND orderNo = ? LIMIT 1', userId, orderNo);
    if (!rows[0]) throw new NotFoundException('订单不存在');
    return this.toOrderVo(rows[0], await this.getOrderTimeline(rows[0].id));
  }

  async listOrdersForUser(userId: number) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM payment_orders WHERE userId = ? ORDER BY createdAt DESC LIMIT 50', userId);
    return rows.map((row) => this.toOrderVo(row));
  }

  async manualConfirm(orderNo: string, adminUserId: number, dto: ManualConfirmPaymentDto) {
    const order = await this.markOrderPaid(orderNo, { paidAmountCents: dto.paidAmountCents, providerTradeNo: dto.providerTradeNo, note: dto.note || 'manual_confirm' }, adminUserId);
    await this.audit(adminUserId, 'payment.manual_confirm', 'payment_order', orderNo, { paidAmountCents: dto.paidAmountCents, note: dto.note });
    return this.toOrderVo(order, await this.getOrderTimeline(order.id));
  }

  async requestRefund(orderNo: string, adminUserId: number, dto: RefundPaymentDto) {
    const order = await this.getOrderRow(orderNo);
    if (!PAID_STATUSES.includes(order.status)) throw new BadRequestException('只有已支付或已开通权益的订单才能申请退款');
    const paid = Number(order.paidAmountCents ?? order.amountCents);
    if (dto.amountCents > paid) throw new BadRequestException('退款金额不能超过实付金额');
    const refundNo = this.newRefundNo();
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO payment_refunds (refundNo, orderId, status, amountCents, reason, requestedByAdminId, createdAt, updatedAt) VALUES (?, ?, 'requested', ?, ?, ?, NOW(), NOW())`, refundNo, order.id, dto.amountCents, dto.reason || null, adminUserId,
    );
    await this.addPaymentEvent(order.id, orderNo, order.provider, 'refund_requested', true, dto.reason || null, { refundNo, amountCents: dto.amountCents });
    await this.audit(adminUserId, 'payment.refund_request', 'payment_order', orderNo, { refundNo, amountCents: dto.amountCents, reason: dto.reason });
    return { refundNo, status: 'requested' };
  }

  async confirmRefundSuccess(orderNo: string, refundNo: string, adminUserId: number, dto: ConfirmRefundDto) {
    const order = await this.getOrderRow(orderNo);
    const refunds = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM payment_refunds WHERE refundNo = ? AND orderId = ? LIMIT 1', refundNo, order.id);
    const refund = refunds[0];
    if (!refund) throw new NotFoundException('退款记录不存在');
    if (refund.status === 'succeeded') return { refundNo, status: 'succeeded' };
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('UPDATE payment_refunds SET status = \'succeeded\', providerRefundNo = ?, reviewedByAdminId = ?, refundedAt = NOW(), updatedAt = NOW() WHERE id = ?', dto.providerRefundNo || null, adminUserId, refund.id);
      await tx.$executeRawUnsafe('UPDATE payment_orders SET status = \'refunded\', refundedAt = NOW(), updatedAt = NOW() WHERE id = ?', order.id);
      await tx.$executeRawUnsafe('UPDATE score_access_passes SET status = \'revoked\', revokedAt = NOW(), reason = \'refund_succeeded\' WHERE orderId = ?', order.id);
      await tx.$executeRawUnsafe('UPDATE rebate_records SET status = \'voided\', reviewNote = \'refund_succeeded\' WHERE orderId = ? AND status IN (\'pending_review\',\'approved\')', order.id);
      await tx.$executeRawUnsafe('UPDATE user_invite_rebate_records SET status = \'voided\', reviewNote = \'refund_succeeded\' WHERE orderId = ? AND status IN (\'pending_review\',\'approved\')', order.id);
      await this.finance.addLedgerEntry({ type: 'refund', direction: 'debit', amountCents: Number(refund.amountCents), orderId: order.id, refundId: refund.id, userId: order.userId, agentId: order.agentId, subject: `订单退款 ${order.orderNo}`, metadata: { refundNo, note: dto.note }, createdByAdminId: adminUserId }, tx);
    });
    await this.addPaymentEvent(order.id, orderNo, order.provider, 'refund_succeeded', true, dto.note || null, { refundNo });
    await this.audit(adminUserId, 'payment.refund_confirm_success', 'payment_order', orderNo, { refundNo, note: dto.note });
    return { refundNo, status: 'succeeded' };
  }

  async adminListOrders() {
    const orders = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT o.*, u.phone, u.nickname, a.code AS agentCode, a.displayName AS agentName
       FROM payment_orders o LEFT JOIN users u ON u.id = o.userId LEFT JOIN agent_profiles a ON a.id = o.agentId
       ORDER BY o.createdAt DESC LIMIT 200`,
    );
    return orders.map((order) => ({ ...this.toOrderVo(order), user: { id: order.userId, phone: order.phone, nickname: order.nickname }, agent: order.agentId ? { id: order.agentId, code: order.agentCode, displayName: order.agentName } : null }));
  }

  async adminGetOrder(orderNo: string) {
    const order = await this.getOrderRow(orderNo);
    return { ...this.toOrderVo(order, await this.getOrderTimeline(order.id)), refunds: await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM payment_refunds WHERE orderId = ? ORDER BY createdAt DESC', order.id) };
  }

  async correctScoreProfile(orderNo: string, adminUserId: number, dto: CorrectScoreProfileDto) {
    const order = await this.getOrderRow(orderNo);
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM score_profiles WHERE id = ? LIMIT 1', order.scoreProfileId);
    const profile = rows[0];
    if (!profile) throw new NotFoundException('成绩档案不存在');
    if (order.paidAt && Date.now() - new Date(order.paidAt).getTime() > 60 * 60 * 1000) throw new BadRequestException('付款超过 1 小时，不能免费更改成绩档案');
    const next = { province: dto.province ?? profile.province, subjectType: dto.subjectType ?? profile.subjectType, score: dto.score ?? profile.score, rank: dto.rank ?? profile.rank, subjectScores: dto.subjectScores ?? this.parseJson(profile.subjectScores), selectedSubjects: dto.selectedSubjects ?? this.parseJson(profile.selectedSubjects), examMode: profile.examMode, firstSubject: profile.firstSubject };
    const normalized = this.scoreProfileService.normalizeProfile(next as any);
    const profileHash = this.scoreProfileService.hashCanonicalProfile(normalized);
    await this.prisma.$executeRawUnsafe('UPDATE score_profiles SET profileHash = ?, province = ?, subjectType = ?, selectedSubjects = CAST(? AS JSON), subjectScores = CAST(? AS JSON), score = ?, `rank` = ?, updatedAt = NOW() WHERE id = ?', profileHash, normalized.province, normalized.subjectType, JSON.stringify(normalized.selectedSubjects), JSON.stringify(normalized.subjectScores), normalized.score, normalized.rank, profile.id);
    await this.audit(adminUserId, 'score_profile.correct', 'payment_order', orderNo, { before: this.redactProfile(profile), after: normalized, note: dto.note });
    return { orderNo, scoreProfile: { ...normalized, id: profile.publicId } };
  }

  async recordSupportResult(orderNo: string, adminUserId: number, dto: RecordSupportResultDto) {
    const order = await this.getOrderRow(orderNo);
    await this.addPaymentEvent(order.id, orderNo, order.provider, 'support_result_recorded', true, dto.note || null, { result: dto.result });
    await this.audit(adminUserId, 'support.result_recorded', 'payment_order', orderNo, { result: dto.result, note: dto.note });
    return this.toOrderVo(order, await this.getOrderTimeline(order.id));
  }

  async handleNotify(provider: string, payload: unknown, headers: Record<string, unknown>) {
    await this.addPaymentEvent(null, null, provider, 'notify_rejected', false, '支付回调暂未接入官方验签，已拒绝处理', { headers: Object.keys(headers || {}), payloadType: typeof payload });
    return { ok: false };
  }

  private async markOrderPaid(orderNo: string, input: { paidAmountCents?: number; providerTradeNo?: string; note?: string }, adminUserId?: number) {
    const order = await this.getOrderRow(orderNo);
    if (PAID_STATUSES.includes(order.status)) return order;
    if (!ACTIVE_PENDING_STATUSES.includes(order.status)) throw new BadRequestException('当前订单状态不能确认支付');
    const paidAmountCents = input.paidAmountCents ?? order.amountCents;
    if (Number(paidAmountCents) !== Number(order.amountCents)) throw new BadRequestException('实付金额必须等于订单金额');
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('UPDATE payment_orders SET status = \'access_granted\', paidAmountCents = ?, providerTradeNo = ?, notifyVerifiedAt = NOW(), paidAt = NOW(), updatedAt = NOW() WHERE id = ?', paidAmountCents, input.providerTradeNo || null, order.id);
      await tx.$executeRawUnsafe(`INSERT INTO score_access_passes (publicId, userId, scoreProfileId, orderId, source, status, reason, createdAt, updatedAt) VALUES (?, ?, ?, ?, 'payment', 'active', 'paid_order', NOW(), NOW()) ON DUPLICATE KEY UPDATE status = 'active', revokedAt = NULL, reason = 'paid_order', updatedAt = NOW()`, this.newPublicId('pass'), order.userId, order.scoreProfileId, order.id);
      if (order.agentId) {
        const rebate = await this.calculateRebate(order, tx);
        await tx.$executeRawUnsafe(`INSERT INTO rebate_records (publicId, orderId, agentId, userId, amountCents, percentBps, status, snapshot, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, 'pending_review', CAST(? AS JSON), NOW(), NOW()) ON DUPLICATE KEY UPDATE updatedAt = updatedAt`, this.newPublicId('rebate'), order.id, order.agentId, order.userId, rebate.amountCents, rebate.percentBps, JSON.stringify(rebate.snapshot));
        await this.finance.addLedgerEntry({ type: 'rebate_accrual', direction: 'debit', amountCents: rebate.amountCents, orderId: order.id, userId: order.userId, agentId: order.agentId, subject: `代理返现计提 ${order.orderNo}`, metadata: rebate.snapshot, createdByAdminId: adminUserId ?? null }, tx);
      } else {
        await this.createUserInviteRebate(order, paidAmountCents, adminUserId ?? null, tx);
      }
      await this.finance.addLedgerEntry({ type: 'order_income', direction: 'credit', amountCents: paidAmountCents, orderId: order.id, userId: order.userId, agentId: order.agentId, subject: order.subject, metadata: { orderNo: order.orderNo }, createdByAdminId: adminUserId ?? null }, tx);
    });
    await this.addPaymentEvent(order.id, order.orderNo, order.provider, 'order_paid', true, input.note || null, { paidAmountCents });
    return this.getOrderRow(orderNo);
  }

  private async getAttributedAgentCode(userId: number): Promise<string | null> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ agentCode: string }>>(
      `SELECT agentCode FROM user_agent_attributions WHERE userId = ? AND status = 'active' ORDER BY firstSeenAt ASC, id ASC LIMIT 1`,
      userId,
    );
    return rows[0]?.agentCode || null;
  }

  private async createUserInviteRebate(order: any, paidAmountCents: number, adminUserId: number | null, tx: any) {
    const inviterRows = await tx.$queryRawUnsafe('SELECT invitedByUserId FROM users WHERE id = ? LIMIT 1', order.userId);
    const inviterUserId = inviterRows[0]?.invitedByUserId == null ? null : Number(inviterRows[0].invitedByUserId);
    if (!inviterUserId || inviterUserId === Number(order.userId)) return;
    const percentBps = await this.readUserInviteRebatePercentBps(tx);
    if (percentBps <= 0) return;
    const baseAmountCents = Number(paidAmountCents || order.amountCents);
    const amountCents = Math.floor((baseAmountCents * percentBps) / 10000);
    if (amountCents <= 0) return;
    const snapshot = { percentBps, baseAmountCents, calculatedAt: new Date().toISOString(), source: 'user_invite' };
    await tx.$executeRawUnsafe(
      `INSERT INTO user_invite_rebate_records (publicId, orderId, inviterUserId, inviteeUserId, amountCents, percentBps, status, snapshot, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, 'pending_review', CAST(? AS JSON), NOW(), NOW())
       ON DUPLICATE KEY UPDATE updatedAt = updatedAt`,
      this.newPublicId('uirebate'), order.id, inviterUserId, order.userId, amountCents, percentBps, JSON.stringify(snapshot),
    );
    await this.finance.addLedgerEntry({ type: 'user_invite_rebate_accrual', direction: 'debit', amountCents, orderId: order.id, userId: inviterUserId, subject: `用户邀请返现计提 ${order.orderNo}`, metadata: snapshot, createdByAdminId: adminUserId }, tx);
  }

  private async readUserInviteRebatePercentBps(tx: any = this.prisma): Promise<number> {
    const fallback = Number(process.env.USER_INVITE_REBATE_PERCENT_BPS || DEFAULT_USER_INVITE_REBATE_PERCENT_BPS);
    try {
      const rows = await tx.$queryRawUnsafe('SELECT settingValue FROM system_settings WHERE settingKey = ? LIMIT 1', USER_INVITE_REBATE_PERCENT_KEY);
      const value = Number(rows[0]?.settingValue ?? fallback);
      return Number.isInteger(value) && value >= 0 && value <= 10000 ? value : DEFAULT_USER_INVITE_REBATE_PERCENT_BPS;
    } catch {
      return Number.isInteger(fallback) && fallback >= 0 && fallback <= 10000 ? fallback : DEFAULT_USER_INVITE_REBATE_PERCENT_BPS;
    }
  }

  private async resolvePricing(userId: number, agentCode?: string) {
    const pricing = await readPricingSettings(this.prisma);
    const defaultPriceCents = pricing.defaultPriceCents;
    let amountCents = defaultPriceCents;
    let source = 'global';
    let agent: any = null;
    if (agentCode) {
      const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM agent_profiles WHERE code = ? LIMIT 1', agentCode);
      agent = rows[0];
      if (!agent || agent.status !== 'active') throw new BadRequestException('代理推广码不可用');
      const userRows = await this.prisma.$queryRawUnsafe<any[]>('SELECT phone FROM users WHERE id = ? LIMIT 1', userId);
      const phone = userRows[0]?.phone || null;
      const overrides = await this.prisma.$queryRawUnsafe<any[]>(
        `SELECT * FROM customer_price_overrides WHERE agentId = ? AND status = 'active' AND (userId = ? OR (customerPhone IS NOT NULL AND customerPhone = ?)) ORDER BY createdAt DESC LIMIT 1`,
        agent.id, userId, phone,
      );
      amountCents = overrides[0]?.priceCents ?? (agent.defaultPublicPriceCents > 0 ? agent.defaultPublicPriceCents : defaultPriceCents);
      source = overrides[0] ? 'agent_customer_override' : 'agent_global_price';
      if (amountCents < pricing.minPriceCents) throw new BadRequestException('代理价格不能低于平台最低成交价');
    }
    amountCents = Number(amountCents);
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      throw new BadRequestException('订单金额必须大于 0');
    }
    return { amountCents, agent, priceSnapshot: { source, amountCents, defaultPriceCents, minPriceCents: pricing.minPriceCents, createdAt: new Date().toISOString() }, attributionSnapshot: agent ? { agentId: agent.id, agentCode: agent.code, agentName: agent.displayName } : null, rebateSnapshot: agent ? { percentBps: agent.rebatePercentBps } : null };
  }

  private async calculateRebate(order: any, tx: any) {
    void tx;
    const snapshot = this.parseJson(order.rebateSnapshot) || {};
    const percentBps = Number(snapshot.percentBps ?? 2000);
    const base = Number(order.paidAmountCents ?? order.amountCents);
    const raw = Math.floor((base * percentBps) / 10000);
    return { amountCents: raw, percentBps, snapshot: { percentBps, baseAmountCents: base, rawAmountCents: raw, calculatedAt: new Date().toISOString() } };
  }

  private async getOrderRow(orderNo: string) { const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM payment_orders WHERE orderNo = ? LIMIT 1', orderNo); if (!rows[0]) throw new NotFoundException('订单不存在'); return rows[0]; }
  private async getOrderTimeline(orderId: number) { return this.prisma.$queryRawUnsafe<any[]>('SELECT eventType, signatureValid, message, createdAt FROM payment_events WHERE orderId = ? ORDER BY createdAt ASC, id ASC', orderId); }
  private async addPaymentEvent(orderId: number | null, orderNo: string | null, provider: string, eventType: string, signatureValid: boolean, message?: string | null, payload?: unknown) { await this.prisma.$executeRawUnsafe('INSERT INTO payment_events (orderId, orderNo, provider, eventType, signatureValid, message, payload, createdAt) VALUES (?, ?, ?, ?, ?, ?, CAST(? AS JSON), NOW())', orderId, orderNo, provider, eventType, signatureValid ? 1 : 0, message || null, JSON.stringify(payload ?? null)); }
  private async audit(actorUserId: number, action: string, targetType: string, targetId: string, metadata?: Record<string, unknown>) { await this.prisma.$executeRawUnsafe('INSERT INTO admin_audit_logs (actorUserId, actorRole, action, targetType, targetId, metadata, createdAt) VALUES (?, \'admin\', ?, ?, ?, CAST(? AS JSON), NOW())', actorUserId, action, targetType, targetId, JSON.stringify(metadata ?? null)); }
  toOrderVo(order: any, timeline?: any[]) {
    return {
      orderNo: order.orderNo,
      status: order.status,
      provider: order.provider,
      subject: order.subject,
      amountCents: Number(order.amountCents),
      paidAmountCents: order.paidAmountCents == null ? null : Number(order.paidAmountCents),
      currency: order.currency || 'CNY',
      payUrl: order.payUrl || null,
      agentCode: order.agentCodeSnapshot || order.agentCode || null,
      paidAt: order.paidAt || null,
      refundedAt: order.refundedAt || null,
      expiresAt: order.expiresAt || null,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      result: this.orderResult(order),
      supportContacts: this.supportContacts(),
      correctionPolicy: {
        freeCorrectionWindowMinutes: 60,
        notice: '付款后 1 小时内填错成绩档案可联系客服人工更正；超时或已深度使用/导出后不保证免费更改。',
      },
      adminActions: {
        manualConfirm: `/api/admin/orders/${order.orderNo}/manual-confirm`,
        requestRefund: `/api/admin/orders/${order.orderNo}/refund`,
        correctScoreProfile: `/api/admin/orders/${order.orderNo}/correct-score-profile`,
        recordSupportResult: `/api/admin/orders/${order.orderNo}/support-result`,
      },
      timeline,
    };
  }
  private orderResult(order: any) {
    if (order.status === 'access_granted' || order.status === 'paid') return 'paid_access_active';
    if (order.status === 'refunded') return 'refunded_access_revoked';
    if (order.status === 'refund_requested') return 'refund_requested_pending_manual_review';
    if (order.status === 'pending' || order.status === 'created') return 'pending_payment';
    return String(order.status || 'unknown');
  }

  private supportContacts() {
    return [
      { type: 'wechat_qr', label: '客服 1', url: '/customer-service/wechat-1.jpg' },
      { type: 'wechat_qr', label: '客服 2', url: '/customer-service/wechat-2.jpg' },
    ];
  }

  private parseJson(value: any) { if (value == null) return null; if (typeof value === 'object') return value; try { return JSON.parse(String(value)); } catch { return null; } }
  private redactProfile(profile: any) { return { publicId: profile.publicId, province: profile.province, subjectType: profile.subjectType, score: profile.score, rank: profile.rank, subjectScores: this.parseJson(profile.subjectScores), selectedSubjects: this.parseJson(profile.selectedSubjects) }; }
  private newOrderNo(): string { return `P${Date.now()}${randomBytes(8).toString('hex')}`; }
  private newRefundNo(): string { return `R${Date.now()}${randomBytes(8).toString('hex')}`; }
  private newPublicId(prefix: string): string { return `${prefix}_${randomBytes(12).toString('hex')}`; }
}
