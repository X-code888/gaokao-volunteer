import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { RegisterOptions, UserInfo, LoginResult, SmsScene } from '@/types/user.type';
import * as userService from '@/services/user.service';
import { useProfileStore } from '@/stores/profile.store';
import {
  clearAuthSession,
  clearStoredUserInfo,
  migrateLegacyAuthSession,
  setAuthSession,
  setStoredUserInfo,
} from '@/utils/authStorage';
import { clearRecommendCache } from '@/utils/recommendCache';

const SUBJECT_CACHE_PREFIX = 'userSubjectSelection:';

function parseSelectedSubjects(value: UserInfo['selectedSubjects']): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string' && !!item.trim()) : [];
  } catch {
    return [];
  }
}

function getSubjectCacheKey(userId: number | null | undefined) {
  return userId ? `${SUBJECT_CACHE_PREFIX}${userId}` : '';
}

function readSubjectCache(userId: number | null | undefined) {
  const key = getSubjectCacheKey(userId);
  if (!key) return null;
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    const selectedSubjects = Array.isArray(cached?.selectedSubjects)
      ? cached.selectedSubjects.filter((item: unknown): item is string => typeof item === 'string' && !!item.trim())
      : [];
    return {
      selectedSubjects,
      firstSubject: typeof cached?.firstSubject === 'string' ? cached.firstSubject : '',
      examMode: typeof cached?.examMode === 'string' ? cached.examMode : '',
    };
  } catch {
    return null;
  }
}

function writeSubjectCache(
  userId: number | null | undefined,
  selectedSubjects: string[],
  firstSubject?: string | null,
  examMode?: string | null,
) {
  const key = getSubjectCacheKey(userId);
  if (!key) return;
  const normalizedSubjects = selectedSubjects.filter(Boolean);
  if (normalizedSubjects.length === 0 && !firstSubject) return;
  localStorage.setItem(key, JSON.stringify({
    selectedSubjects: normalizedSubjects,
    firstSubject: firstSubject || '',
    examMode: examMode || '',
    updatedAt: Date.now(),
  }));
}

function clearSubjectCache(userId: number | null | undefined) {
  const key = getSubjectCacheKey(userId);
  if (key) localStorage.removeItem(key);
}

export const useUserStore = defineStore('user', () => {
  const profileStore = useProfileStore();
  const initialSession = migrateLegacyAuthSession<UserInfo>();

  // ========== State ==========
  const token = ref<string>(initialSession.token);
  // 从当前窗口的 sessionStorage 恢复 userInfo，避免刷新后丢失，同时隔离多窗口账号
  const userInfo = ref<UserInfo | null>(initialSession.userInfo);
  const loading = ref(false);

  profileStore.setProfileOwner(userInfo.value?.id ?? null);

  function syncProfileStoreFromUserInfo(profile: UserInfo) {
    profileStore.setProfileOwner(profile.id);
    const parsedSubjects = parseSelectedSubjects(profile.selectedSubjects);
    const cachedSubjects = readSubjectCache(profile.id);
    const selectedSubjects = parsedSubjects.length > 0
      ? parsedSubjects
      : cachedSubjects?.selectedSubjects.length
        ? cachedSubjects.selectedSubjects
        : profileStore.profile.selectedSubjects;
    const firstSubject = profile.firstSubject || cachedSubjects?.firstSubject || profileStore.profile.firstSubject || '';
    if (parsedSubjects.length > 0 || profile.firstSubject) {
      writeSubjectCache(profile.id, parsedSubjects, profile.firstSubject, profile.examMode);
    }
    profileStore.updateProfile({
      province: profile.province || '',
      admissionCategory: (profile.admissionCategory as any) || '普通类',
      subjectType: profile.subjectType || '',
      applicationLevel: profileStore.profile.applicationLevel || '本科',
      batchCategory: profileStore.profile.batchCategory || '',
      rawBatchName: profileStore.profile.rawBatchName || '',
      score: profile.score,
      subjectScores: profile.subjectScores || {},
      rank: profile.rank,
      gender: profile.gender || '',
      heightCm: profile.heightCm,
      hasColorBlindness: profile.hasColorBlindness,
      hasColorWeakness: profile.hasColorWeakness,
      medicalRestrictionNotes: profile.medicalRestrictionNotes || '',
      selectedSubjects,
      firstSubject,
    });
  }

  // ========== Getters ==========
  const isLoggedIn = computed(() => !!token.value);
  const displayName = computed(() => userInfo.value?.nickname || userInfo.value?.phone || '');

  // ========== Actions ==========

  /** 保存登录信息 */
  function saveLoginResult(result: LoginResult) {
    const previousUserId = userInfo.value?.id ?? null;
    clearRecommendCache();
    if (previousUserId !== result.user.id) {
      sessionStorage.removeItem('hollandResult');
      sessionStorage.removeItem('aiReportData');
    }
    token.value = result.token;
    userInfo.value = result.user;
    setAuthSession(result.token, result.user);
    syncProfileStoreFromUserInfo(result.user);
  }

  /** 注册 */
  async function register(phone: string, password: string, smsCode: string, nickname?: string, options?: RegisterOptions) {
    loading.value = true;
    try {
      const result = await userService.register(phone, password, smsCode, nickname, options);
      saveLoginResult(result);
      return result;
    } finally {
      loading.value = false;
    }
  }

  async function sendSmsCode(phone: string, scene: SmsScene) {
    return userService.sendSmsCode(phone, scene);
  }

  /** 登录 */
  async function doLogin(phone: string, password: string, agentCode?: string) {
    loading.value = true;
    try {
      const result = await userService.login(phone, password, agentCode);
      saveLoginResult(result);
      return result;
    } finally {
      loading.value = false;
    }
  }

  async function doAdminLogin(phone: string, password: string) {
    loading.value = true;
    try {
      const result = await userService.adminLogin(phone, password);
      saveLoginResult(result);
      return result;
    } finally {
      loading.value = false;
    }
  }

  async function doAgentLogin(phone: string, password: string) {
    loading.value = true;
    try {
      const result = await userService.agentLogin(phone, password);
      saveLoginResult(result);
      return result;
    } finally {
      loading.value = false;
    }
  }

  async function resetPassword(phone: string, smsCode: string, password: string) {
    loading.value = true;
    try {
      const result = await userService.resetPassword(phone, smsCode, password);
      saveLoginResult(result);
      return result;
    } finally {
      loading.value = false;
    }
  }

  /** 获取用户资料 */
  async function fetchProfile() {
    if (!token.value) return;
    loading.value = true;
    try {
      const profile = await userService.getProfile();
      userInfo.value = profile;
      setStoredUserInfo(profile);
      syncProfileStoreFromUserInfo(profile);
      return profile;
    } catch {
      // token 失效时清除登录状态
      logout();
    } finally {
      loading.value = false;
    }
  }

  /** 更新用户资料 */
  async function updateProfile(payload: Parameters<typeof userService.updateProfile>[0]) {
    loading.value = true;
    try {
      const profile = await userService.updateProfile(payload);
      const payloadSubjects = parseSelectedSubjects(payload.selectedSubjects ?? null);
      const responseSubjects = parseSelectedSubjects(profile.selectedSubjects);
      const mergedProfile = { ...profile };
      if (payloadSubjects.length > 0 && responseSubjects.length === 0) {
        mergedProfile.selectedSubjects = JSON.stringify(payloadSubjects);
      }
      if (payload.firstSubject !== undefined && !mergedProfile.firstSubject) {
        mergedProfile.firstSubject = payload.firstSubject || null;
      }
      if (payload.examMode !== undefined && !mergedProfile.examMode) {
        mergedProfile.examMode = payload.examMode || null;
      }
      if (payloadSubjects.length > 0 || payload.firstSubject) {
        writeSubjectCache(mergedProfile.id, payloadSubjects, mergedProfile.firstSubject, mergedProfile.examMode);
      }
      userInfo.value = mergedProfile;
      setStoredUserInfo(mergedProfile);
      syncProfileStoreFromUserInfo(mergedProfile);
      clearRecommendCache();
      return mergedProfile;
    } finally {
      loading.value = false;
    }
  }

  /** 退出登录 */
  function logout() {
    clearSubjectCache(userInfo.value?.id);
    token.value = '';
    userInfo.value = null;
    clearAuthSession();
    profileStore.resetProfile();
    profileStore.setProfileOwner(null);
    sessionStorage.removeItem('hollandResult');
    sessionStorage.removeItem('aiReportData');
    clearRecommendCache();
  }

  /** 重置高考资料（清空后端所有高考相关字段） */
  async function resetProfile() {
    loading.value = true;
    try {
      const profile = await userService.resetProfile();
      userInfo.value = profile;
      setStoredUserInfo(profile);
      profileStore.setProfileOwner(profile.id);
      clearSubjectCache(profile.id);
      profileStore.resetProfile();
      clearRecommendCache();
      return profile;
    } catch {
      // 即使后端失败也清空本地状态
      clearStoredUserInfo();
      clearSubjectCache(userInfo.value?.id);
      profileStore.resetProfile();
      clearRecommendCache();
    } finally {
      loading.value = false;
    }
  }

  function setHollandCode(hollandCode: string | null) {
    if (!userInfo.value) return;
    const nextProfile = { ...userInfo.value, hollandCode };
    userInfo.value = nextProfile;
    setStoredUserInfo(nextProfile);
    sessionStorage.removeItem('hollandResult');
    clearRecommendCache();
  }

  function clearHollandCode() {
    setHollandCode(null);
  }

  return {
    token,
    userInfo,
    loading,
    isLoggedIn,
    displayName,
    register,
    sendSmsCode,
    doLogin,
    doAdminLogin,
    doAgentLogin,
    resetPassword,
    fetchProfile,
    updateProfile,
    resetProfile,
    setHollandCode,
    clearHollandCode,
    logout,
  };
});
