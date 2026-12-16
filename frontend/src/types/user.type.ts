/** 用户信息 */
export interface UserInfo {
  id: number;
  phone: string;
  role?: string;
  nickname: string | null;
  avatar: string | null;
  province: string | null;
  admissionCategory: string | null;
  subjectType: string | null;
  rank: number | null;
  score: number | null;
  subjectScores: Record<string, number> | null;
  gender: '男' | '女' | null;
  heightCm: number | null;
  hasColorBlindness: boolean | null;
  hasColorWeakness: boolean | null;
  medicalRestrictionNotes: string | null;
  hollandCode: string | null;
  selectedSubjects: string | null;  // JSON: ["物理","化学","生物"]
  examMode: string | null;          // "3+3" | "3+1+2"
  firstSubject: string | null;      // 首选科目（3+1+2模式）
  createdAt: string;
}

/** 登录/注册响应 */
export interface LoginResult {
  user: UserInfo;
  token: string;
}

export interface RegisterOptions {
  termsAccepted: boolean;
  termsVersion?: string;
  agentCode?: string;
  inviteCode?: string;
}

export interface InviteSummary {
  inviteCode: string;
  inviteUrl: string;
  invitedCount: number;
  pendingAmountCents: number;
  paidAmountCents: number;
  voidedAmountCents: number;
  totalEarnedCents: number;
  rules: {
    percentBps: number;
    percentText: string;
    text: string;
  };
  recentRecords: Array<{
    publicId: string;
    status: string;
    amountCents: number;
    percentBps: number;
    orderNo: string | null;
    orderAmountCents: number | null;
    paidAmountCents: number | null;
    invitee: { phone: string | null; nickname: string | null };
    createdAt: string;
    updatedAt: string;
    paidAt: string | null;
  }>;
}

export type SmsScene = 'register' | 'reset_password';

/** 更新资料请求 */
export interface UpdateProfilePayload {
  nickname?: string;
  avatar?: string;
  province?: string;
  admissionCategory?: string;
  subjectType?: string;
  rank?: number | null;
  score?: number | null;
  subjectScores?: Record<string, number> | null;
  gender?: '男' | '女' | null;
  heightCm?: number | null;
  hasColorBlindness?: boolean | null;
  hasColorWeakness?: boolean | null;
  medicalRestrictionNotes?: string | null;
  selectedSubjects?: string;
  examMode?: string;
  firstSubject?: string;
}
