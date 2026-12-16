export { IDENTITY_SYSTEM, IDENTITY_REPLY, isIdentityQuestion } from './identity';
export { getZhangxuefengKnowledge, getHighRiskWarnings, ZHANGXUEFENG_CORE_PRINCIPLES } from './zhangxuefeng-knowledge';
export { getProvincePolicy, calculateVolunteerAllocation, getAllProvincePolicies, getPolicySummaryForPrompt, getAdjustmentWarningForPrompt } from './province-policy';
export type { ProvincePolicy } from './province-policy';
export {
  GENDER_SOURCE_AUDIT_VERSION,
  GENDER_SOURCE_CLAIMS,
  buildGenderFitEvidence,
  buildGenderSourceAuditPrompt,
} from './gender-source-audit';
export type { GenderFitEvidence, GenderFitLevel, GenderClaimGrade, GenderSourceClaim } from './gender-source-audit';
export {
  STRICT_EXPERT_STANDARD_VERSION,
  buildStrictExpertStandardPrompt,
  buildStrictCandidateInstruction,
} from './strict-expert-standard';
