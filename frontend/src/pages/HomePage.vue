<template>
  <div class="page-container home-page">
    <van-nav-bar title="志愿助手">
      <template #right>
        <router-link v-if="userStore.isLoggedIn" class="nav-user" to="/profile">
          {{ userStore.displayName }}
        </router-link>
        <router-link v-else class="nav-user" to="/login">
          登录
        </router-link>
      </template>
    </van-nav-bar>

    <section class="home-hero">
      <div class="hero-copy">
        <div class="eyebrow">志愿填报助手</div>
        <h1>涨学分高考志愿推荐系统</h1>
        <p>按步骤完善档案，先看免费智能推荐，再按需使用 AI 报告和导出。</p>
        <div class="hero-actions">
          <router-link class="hero-button hero-button--primary" to="/profile/form">
            <van-icon name="records-o" />
            <span>完善档案</span>
          </router-link>
          <button type="button" class="hero-button hero-button--ghost" @click="goRecommend">
            <van-icon name="orders-o" />
            <span>查看推荐</span>
          </button>
        </div>
        <div class="hero-tags">
          <span>职业测评可选</span>
          <span>智能推荐免费</span>
          <span>报告按需生成</span>
        </div>
      </div>
      <div class="score-slab">
        <span class="score-label">当前分数</span>
        <strong>{{ scoreText }}</strong>
        <span class="score-sub">{{ rankText }}</span>
      </div>
    </section>

    <section class="profile-panel surface-card">
      <div class="panel-head">
        <div>
          <div class="panel-title">我的信息</div>
          <div class="panel-subtitle">{{ profileStatusText }}</div>
        </div>
        <van-button size="small" type="primary" plain @click="$router.push('/profile/form')">
          {{ profileActionText }}
        </van-button>
      </div>

      <div class="metric-grid">
        <div class="metric-item">
          <span>省份</span>
          <strong>{{ userStore.userInfo?.province || '未填' }}</strong>
        </div>
        <div class="metric-item">
          <span>科类</span>
          <strong>{{ userStore.userInfo?.subjectType || '未填' }}</strong>
        </div>
        <div class="metric-item">
          <span>分数</span>
          <strong>{{ userStore.userInfo?.score || '未填' }}</strong>
        </div>
        <div class="metric-item">
          <span>位次</span>
          <strong>{{ userStore.userInfo?.rank || '未填' }}</strong>
        </div>
      </div>

      <van-progress
        :percentage="profileCompletion"
        stroke-width="8"
        color="#2454d6"
        track-color="#e8eefc"
        :show-pivot="false"
      />
    </section>

    <section class="guide-panel surface-card" aria-labelledby="home-guide-title">
      <div class="panel-head guide-head">
        <div>
          <div class="guide-kicker">按需完成</div>
          <div id="home-guide-title" class="panel-title">用户操作指南</div>
          <div class="panel-subtitle">第一次使用按顺序操作，信息越完整推荐越准确。</div>
        </div>
        <van-button size="small" type="primary" plain @click="$router.push('/profile/form')">
          开始填写
        </van-button>
      </div>

      <ol class="guide-list">
        <li>
          <span class="guide-step">1</span>
          <div>
            <strong>填写高考档案</strong>
            <p>录入省份、科类、分数或位次，补充选科和偏好。</p>
          </div>
        </li>
        <li>
          <span class="guide-step">2</span>
          <div>
            <strong>职业测评（可选）</strong>
            <p>不确定专业方向时，可以先做测评，作为兴趣参考。</p>
          </div>
        </li>
        <li>
          <span class="guide-step">3</span>
          <div>
            <strong>查看智能推荐</strong>
            <p>进入智能推荐，按冲、稳、保查看院校和专业。</p>
          </div>
        </li>
        <li>
          <span class="guide-step">4</span>
          <div>
            <strong>生成 AI 报告</strong>
            <p>需要深度分析时，再生成报告或向 AI 专家追问。</p>
          </div>
        </li>
        <li>
          <span class="guide-step">5</span>
          <div>
            <strong>保存志愿表</strong>
            <p>确认方案后保存志愿表，需要时再导出或联系客服。</p>
          </div>
        </li>
      </ol>

      <div class="guide-note">
        <van-icon name="info-o" />
        <span>智能推荐免费；AI 报告、AI 咨询、志愿表复核和导出按页面提示付费。</span>
      </div>
    </section>

    <section class="action-grid">
      <button type="button" class="action-card action-card--primary touch-card" @click="goRecommend">
        <van-icon name="orders-o" />
        <span>智能推荐</span>
        <small>生成冲稳保列表</small>
      </button>
      <router-link class="action-card touch-card" to="/profile/form">
        <van-icon name="records-o" />
        <span>完善档案</span>
        <small>分数、位次、偏好</small>
      </router-link>
      <router-link class="action-card touch-card" to="/test/holland">
        <van-icon name="aim" />
        <span>职业测评</span>
        <small>{{ hollandText }}</small>
      </router-link>
      <router-link class="action-card touch-card" to="/ai/chat">
        <van-icon name="chat-o" />
        <span>AI 专家咨询</span>
        <small>继续追问志愿方案</small>
      </router-link>
    </section>

    <section class="quick-links surface-card">
      <van-cell title="院校查询" is-link clickable icon="shop-o" label="按地区、层次查看院校" @click="goCollegeList" />
      <van-cell title="专业查询" is-link clickable icon="description" label="了解专业方向和就业数据" @click="goMajorList" />
      <van-cell title="我的志愿表" is-link clickable icon="bookmark-o" label="查看已生成或保存的方案" @click="goVolunteerTables" />
      <van-cell>
        <van-button block plain type="danger" @click="onLogout">退出登录</van-button>
      </van-cell>
    </section>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'HomePage' })

import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { showToast } from 'vant';
import { useUserStore } from '@/stores/user.store';
import { useProfileStore } from '@/stores/profile.store';

const router = useRouter();
const userStore = useUserStore();
const profileStore = useProfileStore();

const profileCompletion = computed(() => {
  const info = userStore.userInfo;
  const checks = [
    !!info?.province,
    !!info?.subjectType,
    !!info?.score || !!info?.rank,
    !!info?.hollandCode,
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
});

const profileStatusText = computed(() => {
  if (profileCompletion.value >= 75) return '档案基本完整，可以查看推荐结果';
  if (profileCompletion.value >= 50) return '还差测评或偏好信息，推荐会更准';
  return '先填写省份、科类、分数或位次';
});

const profileActionText = computed(() => profileCompletion.value >= 50 ? '更新' : '去填写');
const scoreText = computed(() => userStore.userInfo?.score ? String(userStore.userInfo.score) : '--');
const rankText = computed(() => userStore.userInfo?.rank ? `位次 ${userStore.userInfo.rank}` : '位次未填写');
const hollandText = computed(() => userStore.userInfo?.hollandCode ? `${userStore.userInfo.hollandCode} 型` : '补充兴趣倾向');

function onLogout() {
  userStore.logout();
  profileStore.resetProfile();
  router.replace('/login');
}

function goRecommend() {
  if (!userStore.isLoggedIn) {
    showToast('请先登录');
    router.push('/login?redirect=/recommend');
    return;
  }

  // 检查必填项
  const ps = profileStore.profile;
  const user = userStore.userInfo;
  const province = user?.province || ps.province || '';
  const subjectType = user?.subjectType || ps.subjectType || '';

  if (!province || !subjectType) {
    showToast('请先填写高考省份和科目，再到智能推荐');
    router.push('/profile/form');
    return;
  }
  router.push('/recommend');
}

function goMajorList() {
  router.push({ name: 'major-list' });
}

function goCollegeList() {
  router.push({ name: 'college-list' });
}

function goVolunteerTables() {
  router.push({ name: 'volunteer-tables' });
}

onMounted(() => {
  if (userStore.isLoggedIn) {
    userStore.fetchProfile();
  }
});
</script>

<style scoped>
.home-page {
  padding-bottom: calc(104px + env(safe-area-inset-bottom));
}

.nav-user {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 36px;
  padding: 0 4px;
  color: var(--primary-color);
  font: inherit;
  font-size: 14px;
  font-weight: 650;
  background: transparent;
  border: 0;
  text-decoration: none;
}

.home-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 128px;
  gap: 16px;
  align-items: center;
  padding: 20px 14px 16px;
}

.hero-copy {
  min-width: 0;
}

.eyebrow {
  margin-bottom: 8px;
  color: var(--primary-color);
  font-size: 12px;
  font-weight: 700;
}

.hero-copy h1 {
  color: var(--text-color);
  font-size: 24px;
  line-height: 1.22;
  font-weight: 800;
}

.hero-copy p {
  margin-top: 10px;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 1.5;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 16px;
}

.hero-button {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 0 13px;
  font: inherit;
  font-size: 13px;
  font-weight: 750;
  text-decoration: none;
  border-radius: 999px;
  appearance: none;
}

.hero-button--primary {
  color: #fff;
  background: #2454d6;
  border: 1px solid #2454d6;
  box-shadow: 0 8px 18px rgba(36, 84, 214, 0.2);
}

.hero-button--ghost {
  color: #172033;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid rgba(36, 84, 214, 0.16);
}

.hero-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 12px;
}

.hero-tags span {
  display: inline-flex;
  align-items: center;
  min-height: 25px;
  padding: 0 9px;
  color: #42617c;
  font-size: 12px;
  font-weight: 650;
  background: rgba(255, 255, 255, 0.68);
  border: 1px solid rgba(114, 132, 166, 0.16);
  border-radius: 999px;
}

.score-slab {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-height: 118px;
  padding: 15px;
  color: #fff;
  background: linear-gradient(160deg, #173a9f, #2454d6 58%, #0f9f8f);
  border-radius: 20px;
  box-shadow: var(--shadow-md);
}

.score-label,
.score-sub {
  font-size: 12px;
  opacity: 0.82;
}

.score-slab strong {
  margin: 7px 0 6px;
  font-size: 32px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.profile-panel {
  margin: 0 14px 14px;
  padding: 16px;
}

.panel-head {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 14px;
}

.panel-title {
  font-size: 17px;
  font-weight: 750;
}

.panel-subtitle {
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 13px;
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 14px;
}

.metric-item {
  min-width: 0;
  padding: 10px 8px;
  background: #f6f8fc;
  border-radius: 10px;
}

.metric-item span {
  display: block;
  color: var(--text-muted);
  font-size: 11px;
}

.metric-item strong {
  display: block;
  margin-top: 5px;
  overflow: hidden;
  color: var(--text-color);
  font-size: 14px;
  font-weight: 750;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.guide-panel {
  margin: 0 14px 14px;
  padding: 16px;
}

.guide-head {
  margin-bottom: 12px;
}

.guide-kicker {
  margin-bottom: 5px;
  color: #0f766e;
  font-size: 12px;
  font-weight: 800;
}

.guide-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 16px;
  margin: 0;
  padding: 0;
  border-top: 1px solid #edf1f8;
  list-style: none;
}

.guide-list li {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr);
  gap: 10px;
  min-width: 0;
  padding: 14px 0;
  border-bottom: 1px solid #edf1f8;
}

.guide-step {
  display: inline-grid;
  width: 26px;
  height: 26px;
  place-items: center;
  color: #0f766e;
  font-size: 13px;
  font-weight: 800;
  background: #e8f5f2;
  border-radius: 999px;
}

.guide-list strong {
  display: block;
  color: var(--text-color);
  font-size: 14px;
  font-weight: 800;
  line-height: 1.35;
}

.guide-list p {
  margin: 4px 0 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.45;
}

.guide-note {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin-top: 12px;
  padding-top: 12px;
  color: #8a4b0f;
  font-size: 12px;
  line-height: 1.45;
}

.guide-note .van-icon {
  margin-top: 2px;
  font-size: 15px;
}

.action-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  padding: 0 14px 14px;
}

.action-card {
  display: block;
  min-height: 114px;
  padding: 16px;
  color: inherit;
  font: inherit;
  text-align: left;
  text-decoration: none;
  background: var(--surface-color);
  border: 1px solid rgba(23, 32, 51, 0.07);
  border-radius: 16px;
  appearance: none;
  cursor: pointer;
  box-shadow: var(--shadow-sm);
}

.action-card--primary {
  color: #fff;
  background: #172033;
}

.action-card .van-icon {
  display: block;
  margin-bottom: 16px;
  font-size: 24px;
  color: var(--primary-color);
}

.action-card--primary .van-icon {
  color: #7dd8cf;
}

.action-card span,
.action-card small {
  display: block;
}

.action-card span {
  font-size: 17px;
  font-weight: 750;
}

.action-card small {
  margin-top: 6px;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.35;
}

.action-card--primary small {
  color: rgba(255, 255, 255, 0.76);
}

.quick-links {
  margin: 0 14px;
  overflow: hidden;
}

.quick-links :deep(.van-cell__title) {
  font-weight: 650;
}

@media (max-width: 640px) {
  .home-hero {
    grid-template-columns: 1fr;
  }

  .score-slab {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
    min-height: 96px;
  }

  .score-slab strong {
    grid-row: 2;
  }

  .score-sub {
    grid-column: 2;
    grid-row: 2;
    padding-bottom: 3px;
  }
}

@media (max-width: 360px) {
  .metric-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 520px) {
  .guide-list {
    grid-template-columns: 1fr;
  }
}
</style>
