export interface ScoreProfileVo {
  id: string;
  province: string;
  subjectType: string;
  examMode: string | null;
  firstSubject: string | null;
  selectedSubjects: string[];
  subjectScores: Record<string, number>;
  score: number;
  rank: number;
  lockedAt: string;
  createdAt: string;
}

export interface PaymentOrderVo {
  orderNo: string;
  status: string;
  provider: string;
  subject: string;
  amountCents: number;
  paidAmountCents: number | null;
  currency: string;
  payUrl: string | null;
  agentCode: string | null;
  result?: string | null;
  paidAt: string | null;
  refundedAt?: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePaymentResult {
  accessGranted: boolean;
  accessPassId?: string;
  order: PaymentOrderVo | null;
  scoreProfile: ScoreProfileVo;
  paymentNotice?: string | null;
  freeAccessGranted?: boolean;
}

export interface RedeemCodeResult {
  accessGranted: boolean;
  accessPassId: string;
  source: 'redeem_code';
  codePreview: string;
  scoreProfile: ScoreProfileVo;
}


export interface AgentPublicPage {
  code: string;
  displayName: string;
  contactEmail: string | null;
  pageTitle: string;
  pageIntro: string;
  avatarUrl: string | null;
  publicPriceCents: number;
  exclusivePriceCents: number | null;
  minPriceCents: number;
}


export interface ScoreProfileAccessItem {
  id: string;
  province: string;
  subjectType: string;
  examMode: string | null;
  firstSubject: string | null;
  selectedSubjects: string[];
  subjectScores: Record<string, number>;
  score: number;
  rank: number;
  lockedAt: string;
  createdAt: string;
  accessStatus: 'paid' | 'free' | 'redeemed' | 'none';
  accessSource: string | null;
  accessPassId: string | null;
  orderNo: string | null;
  accessGrantedAt: string | null;
}

export interface ScoreProfileAccessSummary {
  passes: Array<{
    id: string;
    source: string;
    scoreProfileId: string | null;
    orderNo: string | null;
    reason: string | null;
    expiresAt: string | null;
    createdAt: string;
  }>;
  profiles: ScoreProfileAccessItem[];
  package: {
    name: string;
    priceCents: number;
    currency: string;
    freeFeatures: string[];
    features: string[];
    notice: string;
  };
}
