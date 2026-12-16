import { Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

export interface LedgerQuery {
  type?: string;
  direction?: string;
  agentId?: string | number;
  orderNo?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: string | number;
}

@Injectable()
export class FinanceService {
  constructor(private readonly prisma: PrismaService) {}

  async addLedgerEntry(input: { type: string; direction: 'credit' | 'debit'; amountCents: number; orderId?: number | null; refundId?: number | null; rebateId?: number | null; userId?: number | null; agentId?: number | null; subject?: string | null; evidenceUrl?: string | null; metadata?: unknown; createdByAdminId?: number | null }, tx: any = this.prisma) {
    await tx.$executeRawUnsafe(
      `INSERT INTO finance_ledger_entries (entryNo, type, direction, amountCents, currency, orderId, refundId, rebateId, userId, agentId, subject, status, occurredAt, evidenceUrl, metadata, createdByAdminId, createdAt) VALUES (?, ?, ?, ?, 'CNY', ?, ?, ?, ?, ?, ?, 'posted', NOW(), ?, CAST(? AS JSON), ?, NOW())`,
      this.newEntryNo(), input.type, input.direction, input.amountCents, input.orderId ?? null, input.refundId ?? null, input.rebateId ?? null, input.userId ?? null, input.agentId ?? null, input.subject ?? null, input.evidenceUrl ?? null, JSON.stringify(input.metadata ?? null), input.createdByAdminId ?? null,
    );
  }

  async listLedger(query: LedgerQuery | number = 200) {
    const filters: LedgerQuery = typeof query === 'number' ? { limit: query } : (query || {});
    const where: string[] = ['1 = 1'];
    const params: any[] = [];
    if (filters.type) {
      where.push('l.type = ?');
      params.push(filters.type);
    }
    if (filters.direction) {
      where.push('l.direction = ?');
      params.push(filters.direction);
    }
    if (filters.agentId) {
      where.push('l.agentId = ?');
      params.push(Number(filters.agentId));
    }
    if (filters.orderNo) {
      where.push('o.orderNo = ?');
      params.push(filters.orderNo);
    }
    if (filters.dateFrom) {
      where.push('l.occurredAt >= ?');
      params.push(filters.dateFrom);
    }
    if (filters.dateTo) {
      where.push('l.occurredAt <= ?');
      params.push(filters.dateTo);
    }
    const limit = Math.min(Math.max(Number(filters.limit) || 200, 1), 500);
    params.push(limit);
    return this.prisma.$queryRawUnsafe<any[]>(
      `SELECT l.*, o.orderNo, r.refundNo, rb.publicId AS rebatePublicId, a.code AS agentCode, a.displayName AS agentName, u.phone AS userPhone, u.nickname AS userNickname
       FROM finance_ledger_entries l
       LEFT JOIN payment_orders o ON o.id = l.orderId
       LEFT JOIN payment_refunds r ON r.id = l.refundId
       LEFT JOIN rebate_records rb ON rb.id = l.rebateId
       LEFT JOIN agent_profiles a ON a.id = l.agentId
       LEFT JOIN users u ON u.id = l.userId
       WHERE ${where.join(' AND ')}
       ORDER BY l.occurredAt DESC, l.id DESC
       LIMIT ?`,
      ...params,
    );
  }

  async stats() {
    const rows = await this.prisma.$queryRawUnsafe<any[]>('SELECT type, direction, COUNT(*) AS count, COALESCE(SUM(amountCents), 0) AS amountCents FROM finance_ledger_entries GROUP BY type, direction ORDER BY type, direction');
    return rows.map((row) => ({ type: row.type, direction: row.direction, count: Number(row.count), amountCents: Number(row.amountCents) }));
  }

  private newEntryNo(): string { return `F${Date.now()}${randomBytes(6).toString('hex')}`; }
}
