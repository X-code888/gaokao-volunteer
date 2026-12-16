import { get, post } from '@/utils/request';

export interface AdminDashboard {
  users: number;
  agents: number;
  pendingOrders: number;
  paidOrders: number;
  pendingRebates: number;
}

export interface UpsertAgentPayload {
  userId?: number;
  userPhone?: string;
  code?: string;
  displayName: string;
  status?: string;
  rebatePercentBps?: number;
  operationPassword: string;
}

export interface UpdateGlobalPricingPayload {
  defaultPriceCents: number;
  minPriceCents: number;
  operationPassword: string;
}

export interface GenerateRedeemCodesPayload {
  count: number;
  note?: string;
  volunteerTableQuotaTotal?: number | null;
  operationPassword: string;
}

export interface GenerateRedeemCodesResult {
  batchId: string;
  count: number;
  codes: string[];
  note: string | null;
  volunteerTableQuotaTotal?: number | null;
  createdAt: string;
}

export interface AdminRedeemCode {
  id: number;
  batchId: string;
  codePreview: string;
  scope: string;
  status: 'unused' | 'used' | 'disabled' | string;
  generatedByAdminId?: number | null;
  usedByUserId?: number | null;
  usedByPhone?: string | null;
  usedScoreProfileId?: string | null;
  accessPassId?: string | null;
  accessPassStatus?: string | null;
  accessPassRevokedAt?: string | null;
  volunteerTableQuota?: {
    total: number | null;
    used: number;
    remaining: number | null;
    unlimited: boolean;
    lastUsedAt?: string | null;
    updatedByAdminId?: number | null;
    updatedAt?: string | null;
    updateReason?: string | null;
  };
  volunteerTableQuotaTotal?: number | null;
  volunteerTableQuotaUsed?: number;
  volunteerTableQuotaRemaining?: number | null;
  volunteerTableQuotaLastUsedAt?: string | null;
  volunteerTableQuotaUpdatedByAdminId?: number | null;
  volunteerTableQuotaUpdatedAt?: string | null;
  volunteerTableQuotaUpdateReason?: string | null;
  note?: string | null;
  expiresAt?: string | null;
  usedAt?: string | null;
  disabledAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export function getAdminDashboard() {
  return get<AdminDashboard>('/admin/dashboard');
}

export function getAdminPricing() {
  return get<{ defaultPriceCents: number; minPriceCents: number }>('/admin/pricing');
}

export function updateAdminPricing(payload: UpdateGlobalPricingPayload) {
  return post<any>('/admin/pricing', payload);
}

export function getAdminAgents() {
  return get<any[]>('/admin/agents');
}

export function getAdminAgentDetail(code: string) {
  return get<any>(`/admin/agents/${encodeURIComponent(code)}/detail`);
}

export function saveAdminAgent(payload: UpsertAgentPayload) {
  return post<any>('/admin/agents', payload);
}

export function getAdminOrders() {
  return get<any[]>('/admin/orders');
}

export function manualConfirmOrder(orderNo: string, payload: { paidAmountCents?: number; providerTradeNo?: string; note?: string; operationPassword: string }) {
  return post<any>(`/admin/orders/${orderNo}/manual-confirm`, payload);
}

export function requestRefund(orderNo: string, payload: { amountCents: number; reason?: string; operationPassword: string }) {
  return post<any>(`/admin/orders/${orderNo}/refund`, payload);
}

export function correctScoreProfile(orderNo: string, payload: { province?: string; subjectType?: string; score?: number; rank?: number; subjectScores?: Record<string, number>; selectedSubjects?: string[]; note?: string; operationPassword: string }) {
  return post<any>(`/admin/orders/${orderNo}/correct-score-profile`, payload);
}

export function recordSupportResult(orderNo: string, payload: { result: string; note?: string; operationPassword: string }) {
  return post<any>(`/admin/orders/${orderNo}/support-result`, payload);
}

export function grantFreeAccess(payload: { userId: number; scoreProfilePublicId?: string; reason?: string; operationPassword: string }) {
  return post<any>('/admin/access/free', payload);
}

export function getAdminRedeemCodes() {
  return get<AdminRedeemCode[]>('/admin/redeem-codes');
}

export function generateRedeemCodes(payload: GenerateRedeemCodesPayload) {
  return post<GenerateRedeemCodesResult>('/admin/redeem-codes/generate', payload);
}

export function updateRedeemCodeQuota(id: number, payload: { volunteerTableQuotaTotal: number | null; operationPassword: string; reason?: string }) {
  return post<any>(`/admin/redeem-codes/${id}/volunteer-table-quota`, payload);
}

export function updateRedeemCodeBatchQuota(batchId: string, payload: { volunteerTableQuotaTotal: number | null; operationPassword: string; reason?: string }) {
  return post<any>(`/admin/redeem-code-batches/${encodeURIComponent(batchId)}/volunteer-table-quota`, payload);
}

export function revokeRedeemCode(id: number, payload: { operationPassword: string; reason?: string }) {
  return post<any>(`/admin/redeem-codes/${id}/revoke`, payload);
}

export function getAdminRebates() {
  return get<any[]>('/admin/rebates');
}

export function reviewRebate(publicId: string, payload: { status: string; note?: string; evidenceUrl?: string; operationPassword: string }) {
  return post<any>(`/admin/rebates/${publicId}/review`, payload);
}

function buildQuery(params?: Record<string, unknown>) {
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') query.set(key, String(value));
  });
  const text = query.toString();
  return text ? `?${text}` : '';
}

export function getFinanceLedger(params?: {
  type?: string;
  direction?: string;
  agentId?: number | string;
  orderNo?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number | string;
}) {
  return get<any[]>(`/admin/finance/ledger${buildQuery(params)}`);
}

export function getFinanceStats() {
  return get<any[]>('/admin/finance/stats');
}

export function createManualLedgerEntry(payload: {
  direction: 'credit' | 'debit';
  amountCents: number;
  subject: string;
  agentId?: number;
  userId?: number;
  orderNo?: string;
  evidenceUrl?: string;
  note?: string;
  operationPassword: string;
}) {
  return post<any>('/admin/finance/ledger/manual', payload);
}
