import {
  buildGenderFitEvidence,
  buildGenderSourceAuditPrompt,
  GENDER_MAJOR_SIGNAL_RULES,
  GENDER_MAJOR_SIGNAL_RULE_VERSION,
  GENDER_POLICY_EVIDENCE_FACTS,
  GENDER_POLICY_EVIDENCE_VERSION,
  GENDER_SOURCE_CLAIMS,
} from './gender-source-audit';
import { buildStrictExpertStandardPrompt } from './strict-expert-standard';

describe('gender source audit', () => {
  it('keeps user-provided gender-priority materials out of adopted rules', () => {
    const userMaterialClaims = GENDER_SOURCE_CLAIMS.filter((claim) =>
      claim.id.startsWith('pdf-') || claim.id.startsWith('docx-'),
    );

    expect(userMaterialClaims.length).toBeGreaterThan(0);
    expect(userMaterialClaims.every((claim) => claim.adopted === false)).toBe(true);
    expect(userMaterialClaims.map((claim) => claim.grade)).toEqual(
      expect.arrayContaining(['C-经验建议', 'D-不采用']),
    );
  });

  it('turns official gender mismatch into a hard block', () => {
    const evidence = buildGenderFitEvidence({
      userGender: '女',
      genderRequirement: 'male',
      majorName: '航海技术',
    });

    expect(evidence).toMatchObject({
      level: 'hard-block',
      label: '官方性别限制冲突',
      weight: -100,
    });
  });

  it('does not hard filter ordinary majors by gender', () => {
    const evidence = buildGenderFitEvidence({
      userGender: '男',
      genderRequirement: 'unknown',
      majorName: '金融学',
    });

    expect(evidence).toBeUndefined();
  });

  it('uses female STEM policy only as low-weight positive context', () => {
    const evidence = buildGenderFitEvidence({
      userGender: '女',
      majorName: '计算机科学与技术',
    });

    expect(evidence).toMatchObject({
      level: 'preferred',
      label: '理工方向不因性别降权',
      weight: 2,
    });
    expect(evidence?.reason).not.toContain('女生天然');
  });

  it('uses male teacher structure demand only as low-weight context', () => {
    const evidence = buildGenderFitEvidence({
      userGender: '男',
      majorName: '小学教育',
    });

    expect(evidence).toMatchObject({
      level: 'preferred',
      label: '基础教育男教师结构需求提示',
      weight: 2,
    });
  });

  it('keeps nursing demand gender-neutral', () => {
    const evidence = buildGenderFitEvidence({
      userGender: '女',
      majorName: '护理学',
    });

    expect(evidence).toMatchObject({
      level: 'neutral',
      label: '护理行业需求中性提示',
      weight: 0,
    });
    expect(evidence?.reason).not.toContain('女生更适合');
  });

  it('marks restricted or heavy-work environments as a female caution, not a ban', () => {
    const evidence = buildGenderFitEvidence({
      userGender: '女',
      genderRequirement: 'unknown',
      majorName: '采矿工程',
    });

    expect(evidence).toMatchObject({
      level: 'caution',
      label: '职业环境与劳动保护重点核验',
      weight: -3,
    });
  });

  it('returns no evidence when gender is missing', () => {
    const evidence = buildGenderFitEvidence({
      majorName: '计算机科学与技术',
    });

    expect(evidence).toBeUndefined();
  });

  it('includes the audit gate in strict expert prompt', () => {
    const auditPrompt = buildGenderSourceAuditPrompt();
    const strictPrompt = buildStrictExpertStandardPrompt();

    expect(auditPrompt).toContain('两份新增资料仅作为待审素材');
    expect(auditPrompt).toContain(`本地证据版本：${GENDER_POLICY_EVIDENCE_VERSION}`);
    expect(auditPrompt).toContain('专家系统运行时不联网');
    expect(auditPrompt).toContain('localSummary 和 promptUse');
    expect(auditPrompt).toContain('除军事、国防、公共安全等部分特殊院校（专业）外，高校不得规定男女生录取比例');
    expect(auditPrompt).toContain('普通专业不得因考生性别过滤、降权、提高录取标准或设置男女比例');
    expect(auditPrompt).not.toContain('https://');
    expect(auditPrompt).not.toContain('男生逻辑思维/动手能力更强');
    expect(auditPrompt).not.toContain('女生细腻耐心');
    expect(strictPrompt).toContain('统一专家判定标准');
    expect(strictPrompt).toContain('性别资料审查门禁');
    expect(strictPrompt).toContain('不得直接转化为推荐规则');
  });

  it('links adopted claims to local evidence facts instead of URL-only evidence', () => {
    const adoptedClaims = GENDER_SOURCE_CLAIMS.filter((claim) => claim.adopted);

    expect(GENDER_POLICY_EVIDENCE_FACTS.length).toBeGreaterThan(0);
    expect(adoptedClaims.length).toBeGreaterThan(0);
    expect(adoptedClaims.every((claim) => claim.localEvidenceFactIds.length > 0)).toBe(true);
    expect(adoptedClaims.every((claim) => claim.localEvidenceFacts.length === claim.localEvidenceFactIds.length)).toBe(true);
  });

  it('loads major signal matching rules from local structured JSON', () => {
    const factIds = new Set(GENDER_POLICY_EVIDENCE_FACTS.map((fact) => fact.id));

    expect(GENDER_MAJOR_SIGNAL_RULE_VERSION).toContain('gender-major-signal-rules');
    expect(GENDER_MAJOR_SIGNAL_RULES.map((rule) => rule.id)).toEqual(
      expect.arrayContaining([
        'special-admission-physical-review-signal',
        'female-stem-policy-support',
        'male-teacher-structure-signal',
        'nursing-service-demand-neutral',
        'female-heavy-work-environment-caution',
      ]),
    );
    expect(GENDER_MAJOR_SIGNAL_RULES.every((rule) => rule.evidenceFactIds.length > 0)).toBe(true);
    expect(GENDER_MAJOR_SIGNAL_RULES.flatMap((rule) => rule.evidenceFactIds).every((id) => factIds.has(id))).toBe(true);
  });
});
