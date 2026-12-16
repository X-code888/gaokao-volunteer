import { get, post } from '@/utils/request';
import type { AgentPublicPage, CreatePaymentResult, PaymentOrderVo, RedeemCodeResult, ScoreProfileAccessSummary, ScoreProfileVo } from '@/types/payment.type';

export interface LockScoreProfilePayload {
  province?: string | null;
  subjectType?: string | null;
  score?: number | null;
  rank?: number | null;
  subjectScores?: Record<string, number | null> | null;
  selectedSubjects?: string[] | null;
  examMode?: string | null;
  firstSubject?: string | null;
}

export async function lockScoreProfile(payload: LockScoreProfilePayload): Promise<ScoreProfileVo> {
  return post<ScoreProfileVo>('/score-profiles/lock', payload);
}

export async function createPaymentOrder(
  payload: LockScoreProfilePayload & { agentCode?: string },
): Promise<CreatePaymentResult> {
  return post<CreatePaymentResult>('/payment/orders', payload);
}

export async function getPaymentOrders(): Promise<PaymentOrderVo[]> {
  return get<PaymentOrderVo[]>('/payment/orders');
}

export async function getAgentPublicPage(agentCode: string): Promise<AgentPublicPage> {
  return get<AgentPublicPage>(`/agent-page/${agentCode}`);
}


export async function getScoreProfileAccessSummary(): Promise<ScoreProfileAccessSummary> {
  return get<ScoreProfileAccessSummary>('/score-profiles/access');
}

export async function redeemCode(
  payload: LockScoreProfilePayload & { code: string },
): Promise<RedeemCodeResult> {
  return post<RedeemCodeResult>('/redeem-codes/redeem', payload);
}
