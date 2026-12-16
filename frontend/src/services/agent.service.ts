import { get, post, put } from '@/utils/request';

export function getAgentDashboard() {
  return get<any>('/agent/me');
}

export function updateAgentPage(payload: {
  displayName?: string;
  contactEmail?: string | null;
  pageTitle?: string | null;
  pageIntro?: string | null;
  avatarUrl?: string | null;
  defaultPublicPriceCents?: number;
}) {
  return put<any>('/agent/page', payload);
}

export function createCustomerPrice(payload: {
  userId?: number;
  customerPhone?: string;
  customerEmail?: string;
  priceCents: number;
  note?: string;
}) {
  return post<any>('/agent/customer-prices', payload);
}
