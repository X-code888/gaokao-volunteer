<template>
  <div class="college-detail-page">
    <van-nav-bar title="院校详情" left-arrow fixed placeholder safe-area-inset-top @click-left="$router.back()" />

    <div v-if="loading" class="loading-wrapper">
      <van-loading size="36px" vertical>加载中...</van-loading>
    </div>

    <template v-else-if="college">
      <section class="hero-section">
        <div class="hero-kicker">College profile</div>
        <div class="college-title-row">
          <h1>{{ college.name }}</h1>
          <span v-if="college.shortName" class="short-name">{{ college.shortName }}</span>
        </div>

        <div class="hero-location">
          <van-icon name="location-o" />
          <span>{{ getLocationText() || '位置信息待补充' }}</span>
        </div>

        <div class="hero-tags">
          <span v-if="college.is985" class="hero-tag danger">985</span>
          <span v-if="college.is211" class="hero-tag warning">211</span>
          <span v-if="college.isDoubleFirstClass" class="hero-tag success">双一流</span>
          <span v-if="college.type" class="hero-tag">{{ college.type }}</span>
          <span v-if="college.nature" class="hero-tag">{{ college.nature }}</span>
          <span v-if="college.level" class="hero-tag">{{ college.level }}</span>
          <span v-for="feature in featuresList" :key="feature" class="hero-tag">
            {{ feature }}
          </span>
        </div>
      </section>

      <main class="detail-content">
        <section v-if="keyStats.length" class="stats-grid" aria-label="关键数据">
          <div v-for="stat in keyStats" :key="stat.label" class="stat-card">
            <div class="stat-value">{{ stat.value }}</div>
            <div class="stat-label">{{ stat.label }}</div>
          </div>
        </section>

        <section class="section-card">
          <div class="section-heading">
            <van-icon name="records-o" />
            <h2>基本信息</h2>
          </div>
          <div class="info-list">
            <div v-if="college.province" class="info-row">
              <span class="info-label">所在地</span>
              <span class="info-value">{{ getLocationText() }}</span>
            </div>
            <div v-if="college.address" class="info-row">
              <span class="info-label">详细地址</span>
              <span class="info-value">{{ college.address }}</span>
            </div>
            <div v-if="college.website" class="info-row">
              <span class="info-label">官网</span>
              <a :href="college.website" target="_blank" rel="noopener noreferrer" class="info-link">
                {{ college.website }}
              </a>
            </div>
            <div v-if="college.phone" class="info-row">
              <span class="info-label">联系电话</span>
              <span class="info-value">{{ college.phone }}</span>
            </div>
            <div v-if="college.satisfaction" class="info-row">
              <span class="info-label">满意度</span>
              <span class="info-value emphasis">{{ satisfactionPercent }}%</span>
            </div>
          </div>
        </section>

        <section v-if="hasRanking" class="section-card">
          <div class="section-heading">
            <van-icon name="medal-o" />
            <h2>院校排名</h2>
          </div>
          <div class="ranking-grid">
            <div v-if="ranking.ruanke2025" class="ranking-item">
              <span class="ranking-source">软科排名</span>
              <strong>{{ ranking.ruanke2025 }}</strong>
              <span>2025</span>
            </div>
            <div v-if="ranking.xiaoyouhui2025" class="ranking-item">
              <span class="ranking-source">校友会排名</span>
              <strong>{{ ranking.xiaoyouhui2025 }}</strong>
              <span>2025</span>
            </div>
            <div v-if="ranking.usnews2025" class="ranking-item">
              <span class="ranking-source">US News</span>
              <strong>{{ ranking.usnews2025 }}</strong>
              <span>2025</span>
            </div>
            <div v-if="ranking.ruanke2024" class="ranking-item">
              <span class="ranking-source">软科排名</span>
              <strong>{{ ranking.ruanke2024 }}</strong>
              <span>2024</span>
            </div>
            <div v-if="ranking.xiaoyouhui2024" class="ranking-item">
              <span class="ranking-source">校友会排名</span>
              <strong>{{ ranking.xiaoyouhui2024 }}</strong>
              <span>2024</span>
            </div>
            <div v-if="ranking.national" class="ranking-item">
              <span class="ranking-source">综合排名</span>
              <strong>{{ ranking.national }}</strong>
              <span>全国</span>
            </div>
          </div>
        </section>

        <section v-if="college.description" class="section-card">
          <div class="section-heading">
            <van-icon name="description-o" />
            <h2>院校介绍</h2>
          </div>
          <div class="article-content">
            <p v-for="(para, idx) in descriptionParagraphs" :key="idx">
              {{ para }}
            </p>
          </div>
        </section>

        <section v-if="employmentFlow" class="section-card">
          <div class="section-heading">
            <van-icon name="chart-trending-o" />
            <h2>就业流向</h2>
          </div>

          <p v-if="employmentFlow.employerDesc" class="flow-summary">
            {{ employmentFlow.employerDesc }}
          </p>

          <div v-if="regionFlowList.length" class="flow-block">
            <h3>地域分布</h3>
            <div v-for="region in regionFlowList" :key="region.name" class="flow-row">
              <div class="flow-row-top">
                <span>{{ region.name }}</span>
                <strong>{{ region.pct }}%</strong>
              </div>
              <div class="flow-track">
                <div class="flow-fill" :style="{ width: region.pct + '%' }"></div>
              </div>
            </div>
          </div>

          <div v-if="unitTypeList.length" class="flow-block">
            <h3>单位类型分布</h3>
            <div v-for="unit in unitTypeList" :key="unit.name" class="flow-row">
              <div class="flow-row-top">
                <span>{{ unit.name }}</span>
                <strong>{{ unit.pct }}%</strong>
              </div>
              <div class="flow-track">
                <div class="flow-fill unit-fill" :style="{ width: unit.pct + '%' }"></div>
              </div>
            </div>
          </div>

          <div v-if="employmentFlow.topEmployers?.length" class="flow-block">
            <h3>主要雇主</h3>
            <div class="chip-list">
              <span v-for="emp in employmentFlow.topEmployers" :key="emp" class="text-chip">
                {{ emp }}
              </span>
            </div>
          </div>
        </section>
      </main>
    </template>

    <van-empty v-else class="empty-state" description="未找到院校信息" image="search" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { fetchCollegeDetail } from '@/services/college.service'
import type { College } from '@/types/college.type'

const route = useRoute()
const collegeId = Number(route.params.id)

// 基本数据
const college = ref<College | null>(null)
const loading = ref(true)

// 标签
const featuresList = computed(() => {
  if (!college.value?.features) return []
  return Array.isArray(college.value.features)
    ? college.value.features
    : []
})

const splitLongIntroParagraph = (text: string) => {
  const sentences = text
    .split(/(?<=[。！？；])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)

  const paragraphs: string[] = []
  let current = ''

  sentences.forEach((sentence) => {
    const shouldStartNewParagraph =
      current.length >= 180 &&
      /^(学校|学院|目前|面向未来|大事记|20\d{2}年|19\d{2}年|18\d{2}年|\d{4}年)/.test(sentence)

    if (shouldStartNewParagraph) {
      paragraphs.push(current)
      current = sentence
      return
    }

    if (!current) {
      current = sentence
      return
    }

    current += sentence

    if (current.length >= 520) {
      paragraphs.push(current)
      current = ''
    }
  })

  if (current) paragraphs.push(current)
  return paragraphs
}

// 院校介绍分段：保留已有段落；无换行时按自然语义合并成较长段落，避免一句一段。
const descriptionParagraphs = computed(() => {
  if (!college.value?.description) return []

  return college.value.description
    .split(/(?:\r?\n|\s{2,})+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .flatMap((s) => (s.length > 700 ? splitLongIntroParagraph(s) : [s]))
})

// 排名
interface Ranking {
  ruanke2024?: number
  ruanke2025?: number
  xiaoyouhui2024?: number
  xiaoyouhui2025?: number
  usnews2025?: number
  national?: number
  total?: number
}

const ranking = computed<Ranking>(() => {
  const value = college.value?.ranking
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as Ranking
    } catch {
      return {}
    }
  }
  return value as Ranking
})

const hasRanking = computed(() => {
  const r = ranking.value
  return !!(r.ruanke2025 || r.xiaoyouhui2025 || r.usnews2025 || r.ruanke2024 || r.xiaoyouhui2024 || r.national)
})

const satisfactionPercent = computed(() => {
  return Math.round(Number(college.value?.satisfaction || 0) / 5 * 100)
})

const keyStats = computed(() => {
  const stats: Array<{ label: string; value: string | number }> = []
  if (ranking.value.ruanke2025) stats.push({ label: '软科排名', value: ranking.value.ruanke2025 })
  if (ranking.value.xiaoyouhui2025) stats.push({ label: '校友会排名', value: ranking.value.xiaoyouhui2025 })
  if (college.value?.postgradRate) stats.push({ label: '保研率', value: `${college.value.postgradRate}%` })
  if (college.value?.employmentRate) stats.push({ label: '就业率', value: `${college.value.employmentRate}%` })
  return stats
})

const employmentFlow = computed(() => {
  return (college.value?.employmentFlow as any) || null
})

const regionFlowList = computed(() => {
  const rf = employmentFlow.value?.regionFlow
  if (!rf || typeof rf !== 'object') return []
  return Object.entries(rf)
    .map(([name, value]) => ({ name, pct: Math.round(Number(value) * 100) / 100 }))
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 8)
})

const unitTypeList = computed(() => {
  const ut = employmentFlow.value?.unitType
  if (!ut || typeof ut !== 'object') return []
  return Object.entries(ut)
    .map(([name, value]) => ({ name, pct: Math.round(Number(value) * 100) / 100 }))
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 8)
})

/** 加载院校详情 */
async function loadCollege() {
  loading.value = true
  try {
    college.value = await fetchCollegeDetail(collegeId)
  } catch (err) {
    console.error('加载院校详情失败:', err)
    college.value = null
  } finally {
    loading.value = false
  }
}

/** 获取位置文本 */
function getLocationText(): string {
  if (!college.value) return ''
  const parts: string[] = []
  if (college.value.province) parts.push(college.value.province)
  if (college.value.city) parts.push(college.value.city)
  return parts.join(' · ')
}

onMounted(() => {
  loadCollege()
})
</script>

<style scoped>
.college-detail-page {
  --page-bg: #f6f8f5;
  --surface: #ffffff;
  --ink: #17201b;
  --muted: #66756d;
  --line: #e3e9e1;
  --primary: #0f766e;
  --primary-dark: #0b4f4a;
  --accent: #2563eb;
  --warning: #d97706;
  --danger: #dc2626;

  min-height: 100vh;
  background:
    linear-gradient(180deg, rgba(15, 118, 110, 0.1), transparent 260px),
    var(--page-bg);
  color: var(--ink);
  overflow-x: hidden;
  padding-bottom: calc(28px + env(safe-area-inset-bottom));
}

.loading-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 52vh;
}

.hero-section {
  padding: 22px 16px 18px;
  background:
    linear-gradient(135deg, rgba(15, 118, 110, 0.97), rgba(11, 79, 74, 0.98)),
    var(--primary);
  color: #fff;
}

.hero-kicker {
  margin-bottom: 8px;
  color: rgba(255, 255, 255, 0.72);
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
}

.college-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
}

.college-title-row h1 {
  min-width: 0;
  margin: 0;
  font-size: 25px;
  font-weight: 900;
  line-height: 1.22;
  word-break: break-word;
}

.short-name {
  color: rgba(255, 255, 255, 0.76);
  font-size: 14px;
  font-weight: 700;
}

.hero-location {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 10px;
  color: rgba(255, 255, 255, 0.84);
  font-size: 14px;
}

.hero-tags,
.chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.hero-tags {
  margin-top: 14px;
}

.hero-tag,
.text-chip {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
}

.hero-tag {
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

.hero-tag.danger {
  background: rgba(220, 38, 38, 0.3);
}

.hero-tag.warning {
  background: rgba(217, 119, 6, 0.3);
}

.hero-tag.success {
  background: rgba(255, 255, 255, 0.2);
}

.detail-content {
  max-width: 680px;
  margin: 0 auto;
  padding: 12px 12px 0;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: -28px;
  margin-bottom: 12px;
}

.stat-card,
.section-card {
  border: 1px solid rgba(227, 233, 225, 0.92);
  border-radius: 8px;
  background: var(--surface);
  box-shadow: 0 12px 28px rgba(23, 32, 27, 0.07);
}

.stat-card {
  min-height: 78px;
  padding: 14px 12px;
}

.stat-value {
  color: var(--primary-dark);
  font-size: 24px;
  font-weight: 900;
  line-height: 1.1;
}

.stat-label {
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
}

.section-card {
  margin-bottom: 12px;
  padding: 16px;
}

.section-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}

.section-heading .van-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: rgba(15, 118, 110, 0.1);
  color: var(--primary);
  font-size: 17px;
}

.section-heading h2 {
  margin: 0;
  color: var(--ink);
  font-size: 17px;
  font-weight: 850;
  line-height: 1.25;
}

.info-list {
  display: grid;
  gap: 2px;
}

.info-row {
  display: grid;
  grid-template-columns: 74px minmax(0, 1fr);
  gap: 12px;
  align-items: start;
  min-height: 44px;
  padding: 10px 0;
  border-bottom: 1px solid #eef2ec;
}

.info-row:last-child {
  border-bottom: 0;
}

.info-label {
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
}

.info-value,
.info-link {
  min-width: 0;
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
  text-align: right;
  word-break: break-word;
}

.info-link {
  color: var(--primary);
  text-decoration: none;
}

.emphasis {
  color: var(--warning);
}

.ranking-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.ranking-item {
  min-height: 92px;
  padding: 12px;
  border: 1px solid #dbe7e1;
  border-radius: 8px;
  background: #f7fbf8;
}

.ranking-source {
  display: block;
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
}

.ranking-item strong {
  display: block;
  margin-top: 8px;
  color: var(--primary-dark);
  font-size: 28px;
  font-weight: 900;
  line-height: 1;
}

.ranking-item span:last-child {
  display: block;
  margin-top: 8px;
  color: #8a9a93;
  font-size: 12px;
  font-weight: 700;
}

.article-content {
  color: #40524a;
  font-size: 15px;
  line-height: 1.82;
}

.article-content p,
.flow-summary {
  margin: 0 0 12px;
}

.article-content p {
  text-indent: 2em;
}

.article-content p:last-child,
.flow-summary:last-child {
  margin-bottom: 0;
}

.flow-summary {
  color: #40524a;
  font-size: 14px;
  line-height: 1.7;
}

.flow-block {
  margin-top: 16px;
}

.flow-block h3 {
  margin: 0 0 10px;
  color: var(--ink);
  font-size: 14px;
  font-weight: 800;
}

.flow-row {
  margin-bottom: 12px;
}

.flow-row:last-child {
  margin-bottom: 0;
}

.flow-row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
  color: #40524a;
  font-size: 13px;
  font-weight: 700;
}

.flow-row-top span {
  min-width: 0;
  word-break: break-word;
}

.flow-row-top strong {
  flex: 0 0 auto;
  color: var(--primary-dark);
}

.flow-track {
  height: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: #edf2ef;
}

.flow-fill {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--primary), #2dd4bf);
  transition: width 500ms ease;
}

.flow-fill.unit-fill {
  background: linear-gradient(90deg, var(--accent), #38bdf8);
}

.text-chip {
  background: #eef3f0;
  color: #40524a;
}

.empty-state {
  margin-top: 64px;
}

:deep(.van-nav-bar) {
  background: rgba(255, 255, 255, 0.98);
}

:deep(.van-nav-bar__title) {
  color: var(--ink);
  font-weight: 800;
}

@media (min-width: 640px) {
  .hero-section {
    max-width: 680px;
    margin: 0 auto;
    border-radius: 0 0 18px 18px;
  }

  .stats-grid,
  .ranking-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (prefers-reduced-motion: reduce) {
  .flow-fill {
    transition: none;
  }
}
</style>
