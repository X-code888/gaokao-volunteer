import { defineStore } from 'pinia';
import { ref, computed } from 'vue';

export type ApplicationLevel = '本科' | '专科';
export type AdmissionCategory = '普通类' | '艺术类' | '体育类' | '民族类' | '三校生' | '其他';
export type UserGender = '男' | '女' | '';
export type SubjectScores = Record<string, number>;

export interface UserProfile {
  // 高考信息
  province: string;           // 高考省份
  admissionCategory: AdmissionCategory; // 报考类别：普通类/艺术类/体育类等
  subjectType: string;        // 高考科目：物理类/历史类/综合/理科/文科
  applicationLevel: ApplicationLevel; // 报考层次：本科/专科
  batchCategory: string;      // 标准批次：regular/early/special/junior 等
  rawBatchName: string;       // 省内真实批次名
  score: number | null;       // 高考成绩
  subjectScores: SubjectScores; // 各科成绩
  rank: number | null;        // 高考排名
  gender: UserGender;         // 性别：用于警校、军校等存在男女线差异的候选池过滤
  heightCm: number | null;    // 身高，非必填；未填默认满足身高要求
  hasColorBlindness: boolean | null; // 是否色盲，非必填；未填默认满足色觉要求
  hasColorWeakness: boolean | null;  // 是否色弱，非必填；未填默认满足色觉要求
  medicalRestrictionNotes: string;   // 其他体检备注，非必填

  // 选科信息（新高考）
  selectedSubjects: string[]; // 选考科目列表
  firstSubject: string;       // 首选科目（3+1+2模式）

  // 个人偏好
  regionPreference: string[]; // 地域选择：['北京','上海','广东'] 或 ['华东','华北']
  graduationPlan: string[];   // 毕业规划：['国内读研','直接就业','考公考编','专升本','出国留学']（多选）
  priorityStrategy: string;   // 优先策略：院校优先/专业优先
  targetMajors: string[];     // 目标专业列表
  tuitionPreference: string;  // 学费倾向：不限/8千以内/3万以内，可叠加中外合作许可/闽台合作许可
  collegePreference: string[]; // 院校倾向：['985','211','一本','双一流']
  requirePostgrad: boolean;   // 只看有保研率或保研资格的院校
  familyCondition: string;    // 家庭条件：不限/普通/中等/较好
}

const defaultProfile: UserProfile = {
  province: '',
  admissionCategory: '普通类',
  subjectType: '',
  applicationLevel: '本科',
  batchCategory: '',
  rawBatchName: '',
  score: null,
  subjectScores: {},
  rank: null,
  gender: '',
  heightCm: null,
  hasColorBlindness: null,
  hasColorWeakness: null,
  medicalRestrictionNotes: '',
  selectedSubjects: [],
  firstSubject: '',
  regionPreference: [],
  graduationPlan: [],
  priorityStrategy: '',
  targetMajors: [],
  tuitionPreference: '',
  collegePreference: [],
  requirePostgrad: false,
  familyCondition: '',
};

export const useProfileStore = defineStore('profile', () => {
  // 状态
  const profile = ref<UserProfile>({ ...defaultProfile });
  const ownerUserId = ref<number | null>(null);

  const isComplete = computed(() => {
    return !!(profile.value.province && profile.value.subjectType);
  });

  // 方法
  function updateProfile(data: Partial<UserProfile>) {
    Object.assign(profile.value, data);
    saveToLocalStorage();
  }

  function getStorageKey(userId: number | null = ownerUserId.value) {
    return userId ? `userProfile:${userId}` : '';
  }

  function setProfileOwner(userId: number | null | undefined) {
    ownerUserId.value = userId ?? null;
    loadFromLocalStorage();
  }

  function loadFromLocalStorage() {
    const key = getStorageKey();
    if (!key) {
      profile.value = { ...defaultProfile };
      return;
    }

    const saved = localStorage.getItem(key);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // 防御性合并：以 defaultProfile 为基础，只覆盖合法字段
        const merged: Record<string, any> = { ...defaultProfile };
        for (const key of Object.keys(defaultProfile) as (keyof UserProfile)[]) {
          if (parsed[key] !== undefined && parsed[key] !== null) {
            // 数组字段必须是数组，否则用默认值
            if (Array.isArray(defaultProfile[key])) {
              merged[key] = Array.isArray(parsed[key]) ? parsed[key] : defaultProfile[key];
            } else {
              merged[key] = parsed[key];
            }
          }
        }
        Object.assign(profile.value, merged);
        localStorage.removeItem('userProfile');
        return;
      } catch {
        // 解析失败时忽略
      }
    }

    profile.value = { ...defaultProfile };
    localStorage.removeItem('userProfile');
  }

  function saveToLocalStorage() {
    const key = getStorageKey();
    if (!key) return;
    localStorage.setItem(key, JSON.stringify(profile.value));
    localStorage.removeItem('userProfile');
  }

  function resetProfile() {
    profile.value = { ...defaultProfile };
    const key = getStorageKey();
    if (key) localStorage.removeItem(key);
    localStorage.removeItem('userProfile');
  }

  return {
    profile,
    ownerUserId,
    isComplete,
    setProfileOwner,
    updateProfile,
    loadFromLocalStorage,
    saveToLocalStorage,
    resetProfile,
  };
});
