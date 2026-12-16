import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCustomerPriceDto, UpdateAgentPageDto } from './dto/update-agent-page.dto';
import { readPricingSettings } from '../../common/pricing/pricing-settings';

@Injectable()
export class AgentService {
  constructor(private readonly prisma: PrismaService) {}

  async getPublicPage(agentCode: string, meta: { userId?: number; ip?: string; userAgent?: string; referer?: string }) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM agent_profiles WHERE code = ? LIMIT 1', agentCode);
    const agent = rows[0];
    if (!agent || agent.status !== 'active') throw new NotFoundException('代理推广页不可用');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO agent_landing_events (agentId, agentCode, userId, ipHash, userAgent, referer, createdAt) VALUES (?, ?, ?, ?, ?, ?, NOW())`,
      agent.id, agent.code, meta.userId ?? null, this.hashOptional(meta.ip), this.truncate(meta.userAgent, 300), this.truncate(meta.referer, 300),
    ).catch(() => undefined);
    return {
      code: agent.code,
      displayName: agent.displayName,
      contactEmail: agent.contactEmail,
      pageTitle: agent.pageTitle || `${agent.displayName}的代理服务`,
      pageIntro: agent.pageIntro || '通过本页下单将归因到该代理；购买和使用服务前需要先登录。',
      avatarUrl: agent.avatarUrl,
      publicPriceCents: Number(agent.defaultPublicPriceCents),
      exclusivePriceCents: null,
      customerService: ['/customer-service/wechat-1.jpg', '/customer-service/wechat-2.jpg'],
      correctionNotice: '付款后 1 小时内填错成绩档案可联系客服人工更正；超时或已深度使用/导出后不保证免费更改。',
    };
  }

  async getMyAgent(userId: number) {
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM agent_profiles WHERE userId = ? LIMIT 1', userId);
    if (!rows[0]) throw new ForbiddenException('当前账号不是代理账号');
    return rows[0];
  }

  async getDashboard(userId: number) {
    const agent = await this.getMyAgent(userId);
    const [orders, rebates, visits, customerPrices, pricing, customers, refundSummary] = await Promise.all([
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT o.orderNo, o.status, o.amountCents, o.paidAmountCents, o.createdAt, o.paidAt, o.refundedAt,
          u.id AS userId, u.phone, u.nickname,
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
         LIMIT 200`,
        agent.id,
      ),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT r.*, o.orderNo, o.amountCents AS orderAmountCents, o.paidAmountCents, u.phone AS customerPhone, u.nickname AS customerNickname
         FROM rebate_records r
         LEFT JOIN payment_orders o ON o.id = r.orderId
         LEFT JOIN users u ON u.id = r.userId
         WHERE r.agentId = ?
         ORDER BY r.createdAt DESC
         LIMIT 200`,
        agent.id,
      ),
      this.prisma.$queryRawUnsafe<any[]>('SELECT COUNT(*) AS count FROM agent_landing_events WHERE agentId = ?', agent.id),
      this.prisma.$queryRawUnsafe<any[]>('SELECT * FROM customer_price_overrides WHERE agentId = ? AND status = \'active\' ORDER BY createdAt DESC LIMIT 50', agent.id),
      readPricingSettings(this.prisma),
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
           SELECT userId,
             SUBSTRING_INDEX(GROUP_CONCAT(status ORDER BY createdAt DESC SEPARATOR ','), ',', 1) AS latestRebateStatus,
             SUM(amountCents) AS rebateAmountCents
           FROM rebate_records
           WHERE agentId = ?
           GROUP BY userId
         ) rebateStats ON rebateStats.userId = attr.userId
         WHERE attr.agentId = ?
         ORDER BY attr.lastSeenAt DESC, attr.id DESC
         LIMIT 500`,
        agent.id, agent.id, agent.id,
      ),
      this.prisma.$queryRawUnsafe<any[]>(
        `SELECT
           COUNT(DISTINCT CASE WHEN pr.status = 'succeeded' THEN pr.orderId END) AS refundOrderCount,
           COALESCE(SUM(CASE WHEN pr.status = 'succeeded' THEN pr.amountCents ELSE 0 END), 0) AS refundAmountCents
         FROM payment_refunds pr
         LEFT JOIN payment_orders o ON o.id = pr.orderId
         WHERE o.agentId = ?`,
        agent.id,
      ),
    ]);
    const paidOrders = orders.filter((order) => ['paid', 'access_granted', 'refunded'].includes(order.status));
    return {
      agent: this.toAgentVo(agent, pricing),
      stats: {
        visits: Number(visits[0]?.count || 0),
        attributedCustomers: customers.length,
        orders: orders.length,
        paidOrders: paidOrders.length,
        paidAmountCents: paidOrders.reduce((sum, order) => sum + Number(order.paidAmountCents ?? order.amountCents), 0),
        refundOrders: Number(refundSummary[0]?.refundOrderCount || 0),
        refundAmountCents: Number(refundSummary[0]?.refundAmountCents || 0),
        pendingRebateCents: rebates.filter((r) => r.status === 'pending_review').reduce((sum, r) => sum + Number(r.amountCents), 0),
      },
      customers: customers.map((row) => this.toCustomerVo(row)),
      orders: orders.map((order) => ({
        orderNo: order.orderNo,
        status: order.status,
        amountCents: Number(order.amountCents),
        paidAmountCents: order.paidAmountCents == null ? null : Number(order.paidAmountCents),
        user: { id: order.userId, phone: order.phone, nickname: order.nickname },
        createdAt: order.createdAt,
        paidAt: order.paidAt,
        refundedAt: order.refundedAt,
        refundCount: Number(order.refundCount || 0),
        refundAmountCents: Number(order.refundAmountCents || 0),
        refundStatus: order.latestRefundStatus || (order.refundedAt ? 'succeeded' : 'none'),
        refundTime: order.latestRefundAt || order.refundedAt || null,
      })),
      rebates: rebates.map((rebate) => ({
        ...rebate,
        id: Number(rebate.id),
        orderId: Number(rebate.orderId),
        agentId: Number(rebate.agentId),
        userId: Number(rebate.userId),
        amountCents: Number(rebate.amountCents),
        percentBps: Number(rebate.percentBps),
        orderAmountCents: rebate.orderAmountCents == null ? null : Number(rebate.orderAmountCents),
        paidAmountCents: rebate.paidAmountCents == null ? null : Number(rebate.paidAmountCents),
        customer: { phone: rebate.customerPhone, nickname: rebate.customerNickname },
      })),
      customerPrices: customerPrices.map((price) => ({ ...price, id: Number(price.id), agentId: Number(price.agentId), userId: price.userId == null ? null : Number(price.userId), priceCents: Number(price.priceCents) })),
    };
  }

  async updateMyPage(userId: number, dto: UpdateAgentPageDto) {
    const agent = await this.getMyAgent(userId);
    const pricing = await readPricingSettings(this.prisma);
    const publicPrice = dto.defaultPublicPriceCents ?? Number(agent.defaultPublicPriceCents);
    if (!Number.isFinite(Number(publicPrice)) || Number(publicPrice) <= 0) throw new BadRequestException('代理全局价必须大于 0');
    if (Number(publicPrice) < pricing.minPriceCents) throw new BadRequestException('代理全局价不能低于全局最低成交价');
    await this.prisma.$executeRawUnsafe(
      'UPDATE agent_profiles SET displayName = COALESCE(?, displayName), contactEmail = ?, pageTitle = ?, pageIntro = ?, avatarUrl = ?, defaultPublicPriceCents = COALESCE(?, defaultPublicPriceCents), defaultExclusivePriceCents = NULL, updatedAt = NOW() WHERE id = ?',
      dto.displayName ?? null, dto.contactEmail ?? agent.contactEmail, dto.pageTitle ?? agent.pageTitle, dto.pageIntro ?? agent.pageIntro, dto.avatarUrl ?? agent.avatarUrl, dto.defaultPublicPriceCents ?? null, agent.id,
    );
    return this.toAgentVo(await this.getMyAgent(userId), pricing);
  }

  async createCustomerPrice(userId: number, dto: CreateCustomerPriceDto) {
    const agent = await this.getMyAgent(userId);
    const pricing = await readPricingSettings(this.prisma);
    if (dto.priceCents <= 0) throw new BadRequestException('客户专属价必须大于 0');
    if (dto.priceCents < pricing.minPriceCents) throw new BadRequestException('客户专属价不能低于全局最低成交价');
    if (!dto.userId && !dto.customerPhone && !dto.customerEmail) throw new BadRequestException('请填写用户 ID、客户手机号或客户邮箱之一');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO customer_price_overrides (agentId, userId, customerPhone, customerEmail, priceCents, status, note, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, 'active', ?, NOW(), NOW())`,
      agent.id, dto.userId ?? null, dto.customerPhone ?? null, dto.customerEmail ?? null, dto.priceCents, dto.note ?? null,
    );
    return { ok: true };
  }

  toAgentVo(agent: any, pricing?: { minPriceCents?: number }) {
    return { code: agent.code, displayName: agent.displayName, contactEmail: agent.contactEmail, pageTitle: agent.pageTitle, pageIntro: agent.pageIntro, avatarUrl: agent.avatarUrl, status: agent.status, defaultPublicPriceCents: Number(agent.defaultPublicPriceCents), defaultExclusivePriceCents: null, minPriceCents: pricing?.minPriceCents ?? Number(agent.minPriceCents), rebatePercentBps: Number(agent.rebatePercentBps), publicUrl: this.agentPublicUrl(agent.code) };
  }
  private toCustomerVo(row: any) {
    return {
      ...row,
      userId: Number(row.userId),
      agentId: Number(row.agentId),
      orderCount: Number(row.orderCount || 0),
      paidOrderCount: Number(row.paidOrderCount || 0),
      paidAmountCents: Number(row.paidAmountCents || 0),
      refundCount: Number(row.refundCount || 0),
      refundAmountCents: Number(row.refundAmountCents || 0),
      rebateAmountCents: Number(row.rebateAmountCents || 0),
      hasOrdered: Number(row.orderCount || 0) > 0,
      hasPaid: Number(row.paidOrderCount || 0) > 0,
    };
  }
  private agentPublicUrl(code: string) { return `${(process.env.PUBLIC_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')}/a/${code}`; }
  private hashOptional(value?: string): string | null { const text = String(value || '').trim(); return text ? createHash('sha256').update(text).digest('hex') : null; }
  private truncate(value: unknown, max: number): string | null { const text = String(value ?? '').trim(); return text ? text.slice(0, max) : null; }
}
