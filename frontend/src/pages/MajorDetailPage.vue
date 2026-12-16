<template>
  <div class="major-detail-page">
    <van-nav-bar title="专业详情" left-arrow fixed placeholder safe-area-inset-top @click-left="$router.back()" />

    <div v-if="loading" class="loading-wrapper">
      <van-loading size="36px" vertical>加载中...</van-loading>
    </div>

    <template v-else-if="major">
      <section class="hero-section">
        <div class="hero-kicker">Major profile</div>
        <div class="title-row">
          <h1>{{ major.name }}</h1>
          <span v-if="major.isSpecial" class="status-pill warning">特设</span>
          <span v-if="major.isNationalKey" class="status-pill danger">国控</span>
        </div>

        <div class="hero-tags">
          <span v-if="major.door" class="hero-tag">{{ major.door }}</span>
          <span v-if="major.category" class="hero-tag">{{ major.category }}</span>
          <span v-if="major.degree" class="hero-tag">{{ major.degree }}</span>
          <span v-if="major.duration" class="hero-tag">{{ major.duration }}年制</span>
        </div>
      </section>

      <main class="detail-content">
        <section v-if="employmentStats.length" class="stats-grid" aria-label="就业数据">
          <div v-for="stat in employmentStats" :key="stat.label" class="stat-card">
            <div class="stat-value" :class="stat.tone">{{ stat.value }}</div>
            <div class="stat-label">{{ stat.label }}</div>
          </div>
        </section>

        <section v-if="major.description" class="section-card">
          <div class="section-heading">
            <van-icon name="description-o" />
            <h2>专业介绍</h2>
          </div>
          <p class="section-text">{{ major.description }}</p>
        </section>

        <section v-if="major.trainingGoal" class="section-card">
          <div class="section-heading">
            <van-icon name="aim" />
            <h2>培养目标</h2>
          </div>
          <p class="section-text">{{ major.trainingGoal }}</p>
        </section>

        <section v-if="courses.length > 0" class="section-card">
          <div class="section-heading">
            <van-icon name="notes-o" />
            <h2>主要课程</h2>
          </div>
          <div class="chip-list">
            <span v-for="course in courses" :key="course" class="text-chip">{{ course }}</span>
          </div>
        </section>

        <section v-if="hasCareerData" class="section-card">
          <div class="section-heading">
            <van-icon name="cluster-o" />
            <h2>就业方向</h2>
          </div>

          <template v-if="isCareerStructured && careerGroupList.length">
            <div v-for="group in careerGroupList" :key="group.category" class="career-group">
              <div class="career-group-header">
                <span>{{ group.category }}</span>
                <strong v-if="group.ratio">{{ group.ratio }}%</strong>
              </div>
              <div class="chip-list">
                <span v-for="job in group.jobs" :key="job" class="text-chip warm">{{ job }}</span>
              </div>
            </div>
          </template>

          <div v-if="careerIndustries.length" class="career-section">
            <h3>行业分类</h3>
            <div class="chip-list">
              <span v-for="industry in careerIndustries" :key="industry" class="text-chip blue">
                {{ industry }}
              </span>
            </div>
          </div>

          <div v-if="careerCities.length" class="career-section">
            <h3>热门城市</h3>
            <div class="chip-list">
              <span v-for="city in careerCities" :key="city" class="text-chip green">{{ city }}</span>
            </div>
          </div>

          <div v-if="careerDirectionsList.length && !careerGroupList.length" class="career-section">
            <h3>职业方向</h3>
            <div class="chip-list">
              <span v-for="career in careerDirectionsList" :key="career" class="text-chip green">
                {{ career }}
              </span>
            </div>
          </div>

          <template v-if="!isCareerStructured && careers.length">
            <div class="chip-list">
              <span v-for="career in careers" :key="career" class="text-chip green">
                {{ career }}
              </span>
            </div>
          </template>
        </section>

        <section v-if="subjects.length > 0" class="section-card">
          <div class="section-heading">
            <van-icon name="bookmark-o" />
            <h2>选科要求</h2>
          </div>
          <div class="chip-list">
            <span v-for="subject in subjects" :key="subject" class="text-chip warm">
              {{ subject }}
            </span>
          </div>
        </section>

        <section class="tabs-card">
          <van-tabs v-model:active="activeTab" shrink animated>
            <van-tab title="录取数据">
              <div class="tab-panel">
                <TrendChart
                  v-if="admissionTrendData.length > 1"
                  :data="admissionTrendData"
                  value-label="最低分"
                  color="#d97706"
                  :height="190"
                />

                <div v-if="admissionLoading" class="tab-loading">
                  <van-loading size="28px" vertical>加载中...</van-loading>
                </div>

                <template v-else>
                  <van-empty v-if="admissionScores.length === 0" description="暂无录取数据" image="search" />
                  <div v-else class="score-list">
                    <article v-for="score in admissionScores" :key="score.id" class="score-card">
                      <div class="score-card-head">
                        <h3>{{ score.collegeName }}</h3>
                        <span>{{ formatScoreYear(score) }}</span>
                      </div>
                      <div class="score-meta">
                        <span v-if="score.province">{{ score.province }}</span>
                        <span v-if="score.batch">{{ score.batch }}</span>
                        <span v-if="score.subjectType">{{ score.subjectType }}</span>
                      </div>
                      <div class="score-data">
                        <div v-if="score.minScore">
                          <span>最低分</span>
                          <strong>{{ score.minScore }}</strong>
                        </div>
                        <div v-if="score.minRank">
                          <span>最低位次</span>
                          <strong>{{ score.minRank }}</strong>
                        </div>
                        <div v-if="score.avgScore">
                          <span>平均分</span>
                          <strong>{{ score.avgScore }}</strong>
                        </div>
                      </div>
                    </article>
                  </div>
                </template>
              </div>
            </van-tab>

            <van-tab title="开设院校">
              <div class="tab-panel">
                <div v-if="collegesLoading" class="tab-loading">
                  <van-loading size="28px" vertical>加载中...</van-loading>
                </div>

                <template v-else>
                  <van-empty v-if="colleges.length === 0" description="暂无院校数据" image="search" />
                  <div v-else class="college-list">
                    <article
                      v-for="item in colleges"
                      :key="item.collegeMajorId"
                      class="college-card"
                      role="button"
                      tabindex="0"
                      @click="goCollege(item.college.id)"
                      @keydown.enter.prevent="goCollege(item.college.id)"
                      @keydown.space.prevent="goCollege(item.college.id)"
                    >
                      <div class="college-card-head">
                        <h3>{{ item.college.name }}</h3>
                        <van-icon name="arrow" />
                      </div>
                      <div class="college-meta">{{ formatCollegeLabel(item) || '院校信息待补充' }}</div>
                      <div class="tag-row">
                        <span v-if="item.ranking" class="data-pill warning-pill">排名 {{ item.ranking }}</span>
                        <span v-if="item.college.is985" class="data-pill danger-pill">985</span>
                        <span v-if="item.college.is211" class="data-pill blue-pill">211</span>
                        <span v-if="item.college.isDoubleFirstClass" class="data-pill success-pill">双一流</span>
                      </div>
                    </article>
                  </div>
                </template>
              </div>
            </van-tab>
          </van-tabs>
        </section>
      </main>
    </template>

    <van-empty v-else class="empty-state" description="专业不存在" image="search" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TrendChart from '@/components/TrendChart.vue'
import {
  getMajorAdmission,
  getMajorColleges,
  getMajorDetail,
} from '@/services/major.service'
import type {
  Major,
  MajorAdmissionScore,
  MajorCollege,
} from '@/types/major.type'

const router = useRouter()
const route = useRoute()

const majorId = computed(() => Number(route.params.id))
const major = ref<Major | null>(null)
const loading = ref(true)
const activeTab = ref(0)

// 录取数据
const admissionScores = ref<MajorAdmissionScore[]>([])
const admissionLoading = ref(false)

// 院校数据
const colleges = ref<MajorCollege[]>([])
const collegesLoading = ref(false)

type CareerGroup = {
  category?: string
  ratio?: number
  jobs?: string[]
}

type CareerData = {
  groups: CareerGroup[]
  industries: string[]
  cities: string[]
  directions: string[]
  structured: boolean
}

type AddCareerOptions = {
  collectCategories?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  const first = trimmed.charAt(0)
  if (!trimmed || (first !== '{' && first !== '[')) return value

  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return value
  }
}

function normalizeString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed || undefined
}

function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => normalizeString(item) || '')
    .filter((item) => item.length > 0)
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)))
}

function toRatio(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value !== 'string' || !value.trim()) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function isCareerGroup(value: unknown): value is CareerGroup {
  return isRecord(value) && (Array.isArray(value.jobs) || typeof value.category === 'string')
}

function addCareerItems(data: CareerData, value: unknown, options: AddCareerOptions = {}) {
  const items = Array.isArray(value)
    ? value
    : value === null || value === undefined
      ? []
      : [value]

  for (const rawItem of items) {
    const item = parseMaybeJson(rawItem)

    if (Array.isArray(item)) {
      addCareerItems(data, item, options)
      continue
    }

    if (isCareerGroup(item)) {
      const category = normalizeString(item.category) || '其他'
      const jobs = toStringList(item.jobs)
      if (options.collectCategories) data.industries.push(category)
      if (jobs.length) {
        data.groups.push({
          category,
          ratio: toRatio(item.ratio),
          jobs,
        })
      }
      continue
    }

    const direction = normalizeString(item)
    if (direction) data.directions.push(direction)
  }
}

function finalizeCareerData(data: CareerData): CareerData {
  const groups = data.groups
    .map((group) => ({
      category: normalizeString(group.category) || '其他',
      ratio: group.ratio,
      jobs: uniqueStrings(group.jobs || []),
    }))
    .filter((group) => group.jobs.length > 0)

  return {
    groups,
    industries: uniqueStrings(data.industries),
    cities: uniqueStrings(data.cities),
    directions: uniqueStrings(data.directions),
    structured: data.structured || groups.length > 0 || data.industries.length > 0 || data.cities.length > 0,
  }
}

function normalizeCareerData(value: unknown): CareerData {
  const data: CareerData = {
    groups: [],
    industries: [],
    cities: [],
    directions: [],
    structured: false,
  }
  const parsed = parseMaybeJson(value)

  if (Array.isArray(parsed)) {
    addCareerItems(data, parsed, { collectCategories: true })
    return finalizeCareerData(data)
  }

  if (isRecord(parsed)) {
    data.structured = true
    data.industries.push(...toStringList(parsed.industries))
    data.cities.push(...toStringList(parsed.regions), ...toStringList(parsed.cities))
    addCareerItems(data, parsed.careerDirections)
    addCareerItems(data, parsed.directions)

    if (isCareerGroup(parsed)) {
      addCareerItems(data, [parsed], { collectCategories: true })
    }

    return finalizeCareerData(data)
  }

  const direction = normalizeString(parsed)
  if (direction) data.directions.push(direction)
  return finalizeCareerData(data)
}

// 计算属性
const courses = computed(() => {
  if (!major.value?.mainCourses) return []
  const mc = major.value.mainCourses
  if (Array.isArray(mc)) return mc
  return []
})

const careerData = computed(() => normalizeCareerData(major.value?.careerDirection))

const careers = computed(() => {
  return careerData.value.structured ? [] : careerData.value.directions
})

const subjects = computed(() => {
  if (!major.value?.selectedSubjects) return []
  const s = major.value.selectedSubjects
  if (Array.isArray(s)) return s
  return []
})

const hasEmploymentData = computed(() => {
  return major.value?.averageSalary || major.value?.employmentRate || major.value?.satisfaction
})

const employmentStats = computed(() => {
  if (!hasEmploymentData.value || !major.value) return []
  const stats: Array<{ label: string; value: string; tone: string }> = []
  if (major.value.averageSalary) {
    stats.push({ label: '平均薪资', value: formatSalary(major.value.averageSalary), tone: 'orange' })
  }
  if (major.value.employmentRate) {
    stats.push({ label: '就业率', value: `${major.value.employmentRate}%`, tone: 'green' })
  }
  if (major.value.satisfaction) {
    stats.push({ label: '满意度', value: `${Math.round(Number(major.value.satisfaction) / 5 * 100)}%`, tone: 'blue' })
  }
  return stats
})

// 就业方向结构化数据
// careerDirection 可能是:
// 1. 字符串数组: ["工程师", "设计师"]
// 2. 对象数组: [{ jobs: [...], category: "工程机械" }, ...]
// 3. 单个对象: { industries: [...], regions: [...], careerDirections: [...] }
const hasCareerData = computed(() => {
  const data = careerData.value
  return data.groups.length > 0
    || data.industries.length > 0
    || data.cities.length > 0
    || data.directions.length > 0
})

const isCareerStructured = computed(() => {
  return careerData.value.structured
})

// 职业方向分组列表：[{ category, ratio, jobs }]
const careerGroupList = computed(() => {
  return careerData.value.groups
    .slice()
    .sort((a, b) => (b.ratio || 0) - (a.ratio || 0))
    .map((item) => ({
      category: item.category || '其他',
      ratio: item.ratio || 0,
      jobs: (item.jobs || []).slice(0, 5),
    }))
    .slice(0, 6)
})

const careerIndustries = computed(() => {
  return careerData.value.industries.slice(0, 10)
})

const careerCities = computed(() => {
  return careerData.value.cities.slice(0, 10)
})

const careerDirectionsList = computed(() => {
  return careerData.value.structured ? careerData.value.directions.slice(0, 10) : []
})

// 录取趋势数据
const admissionTrendData = computed(() => {
  const yearMap = new Map<number, { value: number; label?: string; isReferenceScore?: boolean }>()
  for (const s of admissionScores.value) {
    if (s.minScore) {
      const year = Number(s.scoreYear || s.year)
      const existing = yearMap.get(year)
      if (!existing || s.minScore < existing.value) {
        yearMap.set(year, {
          value: s.minScore,
          label: formatScoreYear(s),
          isReferenceScore: Boolean(s.isReferenceScore),
        })
      }
    }
  }
  return Array.from(yearMap.entries())
    .map(([year, item]) => ({ year, ...item }))
    .sort((a, b) => a.year - b.year)
})

function formatScoreYear(score: MajorAdmissionScore) {
  const label = score.yearLabel || String(score.scoreYear || score.year)
  return label.includes('年') ? label : `${label}年`
}

// 加载专业详情
async function loadMajor() {
  loading.value = true
  try {
    major.value = await getMajorDetail(majorId.value)
  } catch (e) {
    console.error('加载专业详情失败', e)
    major.value = null
  } finally {
    loading.value = false
  }
}

// 加载录取数据
async function loadAdmission() {
  admissionLoading.value = true
  try {
    const result = await getMajorAdmission(majorId.value)
    admissionScores.value = Array.isArray(result) ? result : []
  } catch (e) {
    console.error('加载录取数据失败', e)
    admissionScores.value = []
  } finally {
    admissionLoading.value = false
  }
}

// 加载院校数据
async function loadColleges() {
  collegesLoading.value = true
  try {
    const result = await getMajorColleges(majorId.value)
    colleges.value = Array.isArray(result) ? result : []
  } catch (e) {
    console.error('加载院校数据失败', e)
    colleges.value = []
  } finally {
    collegesLoading.value = false
  }
}

function goCollege(collegeId: number) {
  router.push(`/college/${collegeId}`)
}

function formatSalary(salary: number): string {
  if (salary >= 10000) {
    return `${(salary / 10000).toFixed(1)}万/月`
  }
  return `${salary}/月`
}

function formatCollegeLabel(item: MajorCollege): string {
  const parts: string[] = []
  if (item.college.province) parts.push(item.college.province)
  if (item.college.type) parts.push(item.college.type)
  if (item.college.nature) parts.push(item.college.nature)
  if (item.college.level) parts.push(item.college.level)
  return parts.join(' · ')
}

// Tab 切换时加载对应数据
watch(activeTab, (tab) => {
  if (tab === 0 && admissionScores.value.length === 0) {
    loadAdmission()
  } else if (tab === 1 && colleges.value.length === 0) {
    loadColleges()
  }
})

onMounted(() => {
  loadMajor()
  loadAdmission()
})
</script>

<style scoped>
.major-detail-page {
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
    linear-gradient(180deg, rgba(37, 99, 235, 0.1), transparent 260px),
    var(--page-bg);
  color: var(--ink);
  overflow-x: hidden;
  padding-bottom: calc(28px + env(safe-area-inset-bottom));
}

.loading-wrapper,
.tab-loading {
  display: flex;
  align-items: center;
  justify-content: center;
}

.loading-wrapper {
  min-height: 52vh;
}

.tab-loading {
  min-height: 160px;
}

.hero-section {
  padding: 22px 16px 18px;
  background:
    linear-gradient(135deg, rgba(37, 99, 235, 0.97), rgba(15, 118, 110, 0.98)),
    var(--accent);
  color: #fff;
}

.hero-kicker {
  margin-bottom: 8px;
  color: rgba(255, 255, 255, 0.72);
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
}

.title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.title-row h1 {
  min-width: 0;
  margin: 0;
  font-size: 25px;
  font-weight: 900;
  line-height: 1.22;
  word-break: break-word;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  color: #fff;
  font-size: 12px;
  font-weight: 800;
}

.status-pill.warning {
  background: rgba(217, 119, 6, 0.35);
}

.status-pill.danger {
  background: rgba(220, 38, 38, 0.35);
}

.hero-tags,
.chip-list,
.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.hero-tags {
  margin-top: 14px;
}

.hero-tag,
.text-chip,
.data-pill {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
  line-height: 1;
}

.hero-tag {
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

.detail-content {
  max-width: 680px;
  margin: 0 auto;
  padding: 12px 12px 0;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-top: -28px;
  margin-bottom: 12px;
}

.stat-card,
.section-card,
.tabs-card {
  border: 1px solid rgba(227, 233, 225, 0.92);
  border-radius: 8px;
  background: var(--surface);
  box-shadow: 0 12px 28px rgba(23, 32, 27, 0.07);
}

.stat-card {
  min-height: 78px;
  padding: 14px 10px;
}

.stat-value {
  font-size: 21px;
  font-weight: 900;
  line-height: 1.1;
  word-break: break-word;
}

.stat-value.orange {
  color: var(--warning);
}

.stat-value.green {
  color: var(--primary-dark);
}

.stat-value.blue {
  color: var(--accent);
}

.stat-label {
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 800;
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

.section-text {
  margin: 0;
  color: #40524a;
  font-size: 15px;
  line-height: 1.82;
}

.text-chip {
  background: #eef3f0;
  color: #40524a;
}

.text-chip.warm {
  background: rgba(217, 119, 6, 0.1);
  color: #9a5a00;
}

.text-chip.blue {
  background: rgba(37, 99, 235, 0.09);
  color: #1d4ed8;
}

.text-chip.green {
  background: rgba(15, 118, 110, 0.1);
  color: var(--primary-dark);
}

.career-group {
  padding-bottom: 14px;
  margin-bottom: 14px;
  border-bottom: 1px solid #eef2ec;
}

.career-group:last-child {
  padding-bottom: 0;
  margin-bottom: 0;
  border-bottom: 0;
}

.career-group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 9px;
  color: var(--ink);
  font-size: 14px;
  font-weight: 850;
}

.career-group-header strong {
  flex: 0 0 auto;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(217, 119, 6, 0.1);
  color: #9a5a00;
  font-size: 12px;
}

.career-section {
  margin-top: 14px;
}

.career-section h3 {
  margin: 0 0 8px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 850;
}

.tabs-card {
  margin-bottom: 12px;
  overflow: hidden;
}

.tab-panel {
  padding: 14px;
}

.score-list,
.college-list {
  display: grid;
  gap: 10px;
}

.score-card,
.college-card {
  border: 1px solid #e6ece8;
  border-radius: 8px;
  background: #fbfdfb;
}

.score-card {
  padding: 13px;
}

.score-card-head,
.college-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.score-card-head h3,
.college-card-head h3 {
  min-width: 0;
  margin: 0;
  color: var(--ink);
  font-size: 15px;
  font-weight: 850;
  line-height: 1.4;
  word-break: break-word;
}

.score-card-head span {
  flex: 0 0 auto;
  min-height: 26px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(37, 99, 235, 0.09);
  color: var(--accent);
  font-size: 12px;
  font-weight: 850;
}

.score-meta,
.college-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-top: 7px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
}

.score-data {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 12px;
}

.score-data div {
  min-height: 58px;
  padding: 9px 8px;
  border-radius: 8px;
  background: #ffffff;
}

.score-data span {
  display: block;
  color: var(--muted);
  font-size: 11px;
  font-weight: 800;
}

.score-data strong {
  display: block;
  margin-top: 5px;
  color: var(--primary-dark);
  font-size: 16px;
  font-weight: 900;
  line-height: 1.15;
  word-break: break-word;
}

.college-card {
  min-height: 94px;
  padding: 13px;
  cursor: pointer;
  outline: none;
  transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease;
}

.college-card:active {
  transform: scale(0.985);
}

.college-card:focus-visible {
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.18);
}

.college-card-head .van-icon {
  flex: 0 0 auto;
  margin-top: 3px;
  color: #90a39a;
}

.tag-row {
  margin-top: 10px;
}

.data-pill {
  min-height: 26px;
  padding: 0 8px;
}

.warning-pill {
  background: rgba(217, 119, 6, 0.1);
  color: #9a5a00;
}

.danger-pill {
  background: rgba(220, 38, 38, 0.08);
  color: var(--danger);
}

.blue-pill {
  background: rgba(37, 99, 235, 0.09);
  color: #1d4ed8;
}

.success-pill {
  background: rgba(15, 118, 110, 0.1);
  color: var(--primary-dark);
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

:deep(.van-tabs__wrap) {
  min-height: 48px;
}

:deep(.van-tab) {
  min-height: 48px;
  font-weight: 800;
}

:deep(.van-tabs__line) {
  background: var(--primary);
}

@media (min-width: 640px) {
  .hero-section {
    max-width: 680px;
    margin: 0 auto;
    border-radius: 0 0 18px 18px;
  }
}
</style>
