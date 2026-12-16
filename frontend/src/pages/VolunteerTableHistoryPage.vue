<template>
  <div class="history-page">
    <van-nav-bar title="我的志愿表" left-arrow fixed placeholder safe-area-inset-top @click-left="$router.back()" />

    <section class="hero-panel">
      <div>
        <p class="eyebrow">Volunteer archive</p>
        <h1>已保存的志愿方案</h1>
      </div>
      <van-button class="hero-action" type="primary" round icon="plus" @click="$router.push('/recommend')">
        新建
      </van-button>
    </section>

    <div v-if="loading" class="loading-wrapper">
      <van-loading size="36px" vertical>加载中...</van-loading>
    </div>

    <div v-else-if="tables.length === 0" class="empty-wrapper">
      <van-empty description="暂无保存的志愿表" image="search">
        <van-button round type="primary" icon="plus" @click="$router.push('/recommend')">
          去生成志愿表
        </van-button>
      </van-empty>
    </div>

    <main v-else class="table-list" aria-label="志愿表历史">
      <article
        v-for="item in tables"
        :key="item.id"
        class="table-card"
        role="button"
        tabindex="0"
        @click="goToDetail(item.id)"
        @keydown.enter.prevent="goToDetail(item.id)"
        @keydown.space.prevent="goToDetail(item.id)"
      >
        <div class="card-top">
          <div>
            <div class="card-kicker">{{ item.subjectType || '科类未填写' }}</div>
            <h2>{{ item.province || '省份未填写' }}志愿表</h2>
          </div>
          <van-icon name="arrow" />
        </div>

        <div class="metrics-grid">
          <div class="metric-item">
            <span>位次</span>
            <strong>{{ formatRank(item.rank) }}</strong>
          </div>
          <div v-if="item.score" class="metric-item">
            <span>分数</span>
            <strong>{{ item.score }}</strong>
          </div>
          <div class="metric-item">
            <span>志愿数</span>
            <strong>{{ item.entriesCount }}</strong>
          </div>
        </div>

        <div class="card-bottom">
          <div class="date-line">
            <van-icon name="clock-o" />
            <span>{{ formatDate(item.createdAt) }}</span>
          </div>
          <div class="card-actions">
            <button type="button" class="chat-link" @click.stop="goToChat(item.id)">
              <van-icon name="chat-o" />
              AI咨询
            </button>
            <span class="detail-link">查看详情</span>
          </div>
        </div>
      </article>
    </main>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import { getAuthToken } from '@/utils/authStorage'

interface VolunteerTableSummary {
  id: number
  createdAt: string
  province: string
  subjectType: string
  rank: number
  score?: number
  entriesCount: number
}

const router = useRouter()
const loading = ref(true)
const tables = ref<VolunteerTableSummary[]>([])

function formatDate(dateStr: string): string {
  const d = new Date(dateStr)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const h = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${h}:${min}`
}

function formatRank(rank?: number): string {
  return rank ? rank.toLocaleString() : '未填写'
}

function goToDetail(id: number) {
  router.push(`/volunteer-table/${id}`)
}

function goToChat(id: number) {
  router.push({
    path: '/ai/chat',
    query: { volunteerTableId: id },
  })
}

async function fetchTables() {
  loading.value = true
  try {
    const token = getAuthToken()
    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`

    const res = await fetch('/api/ai/volunteer-tables', { headers })
    if (!res.ok) throw new Error('请求失败')

    const result = await res.json()
    if (result.code !== 0) throw new Error(result.message || '请求失败')

    tables.value = result.data || []
  } catch (err: any) {
    showToast(err.message || '加载失败，请重试')
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  fetchTables()
})
</script>

<style scoped>
.history-page {
  --page-bg: #f6f8f5;
  --surface: #ffffff;
  --ink: #17201b;
  --muted: #66756d;
  --line: #e3e9e1;
  --primary: #0f766e;
  --primary-dark: #0b4f4a;
  --accent: #2563eb;
  --warning: #d97706;

  min-height: 100vh;
  background:
    radial-gradient(circle at top left, rgba(15, 118, 110, 0.12), transparent 34%),
    var(--page-bg);
  color: var(--ink);
  overflow-x: hidden;
  padding-bottom: calc(28px + env(safe-area-inset-bottom));
}

.hero-panel {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  max-width: 640px;
  margin: 0 auto;
  padding: 18px 16px 12px;
}

.eyebrow {
  margin: 0 0 4px;
  color: var(--primary);
  font-size: 11px;
  font-weight: 800;
  line-height: 1.2;
  text-transform: uppercase;
}

.hero-panel h1 {
  margin: 0;
  color: var(--ink);
  font-size: 22px;
  font-weight: 900;
  line-height: 1.25;
}

.hero-action {
  flex: 0 0 auto;
  min-width: 82px;
  min-height: 44px;
  font-weight: 800;
}

.loading-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 52vh;
}

.empty-wrapper {
  max-width: 640px;
  margin: 0 auto;
  padding-top: 54px;
}

.table-list {
  display: grid;
  gap: 12px;
  max-width: 640px;
  margin: 0 auto;
  padding: 6px 14px 18px;
}

.table-card {
  min-height: 184px;
  padding: 15px;
  border: 1px solid rgba(227, 233, 225, 0.92);
  border-radius: 8px;
  background: var(--surface);
  box-shadow: 0 12px 28px rgba(23, 32, 27, 0.07);
  cursor: pointer;
  outline: none;
  transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease;
}

.table-card:active {
  transform: scale(0.985);
}

.table-card:focus-visible {
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.18);
}

.card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.card-kicker {
  margin-bottom: 4px;
  color: var(--primary);
  font-size: 12px;
  font-weight: 850;
}

.card-top h2 {
  min-width: 0;
  margin: 0;
  color: var(--ink);
  font-size: 18px;
  font-weight: 900;
  line-height: 1.35;
  word-break: break-word;
}

.card-top .van-icon {
  flex: 0 0 auto;
  margin-top: 3px;
  color: #90a39a;
}

.metrics-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 15px;
}

.metric-item {
  min-height: 66px;
  padding: 10px 8px;
  border: 1px solid #e6ece8;
  border-radius: 8px;
  background: #fbfdfb;
}

.metric-item span {
  display: block;
  color: var(--muted);
  font-size: 11px;
  font-weight: 800;
}

.metric-item strong {
  display: block;
  margin-top: 6px;
  color: var(--primary-dark);
  font-size: 17px;
  font-weight: 900;
  line-height: 1.15;
  word-break: break-word;
}

.card-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 44px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #eef2ec;
}

.card-actions {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 10px;
}

.chat-link {
  display: inline-flex;
  min-height: 32px;
  align-items: center;
  gap: 4px;
  padding: 0 9px;
  color: #2563eb;
  background: #eef5ff;
  border: 1px solid rgba(37, 99, 235, 0.16);
  border-radius: 8px;
  font-size: 12px;
  font-weight: 850;
  cursor: pointer;
  appearance: none;
}

.chat-link:active {
  transform: scale(0.97);
}

.date-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
}

.date-line span {
  min-width: 0;
  word-break: break-word;
}

.detail-link {
  flex: 0 0 auto;
  color: var(--primary);
  font-size: 13px;
  font-weight: 850;
}

:deep(.van-nav-bar) {
  background: rgba(255, 255, 255, 0.98);
}

:deep(.van-nav-bar__title) {
  color: var(--ink);
  font-weight: 800;
}

:deep(.van-button--primary) {
  background: var(--primary);
  border-color: var(--primary);
}
</style>
