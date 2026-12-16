<template>
  <div class="major-list-page">
    <van-nav-bar title="专业查询" left-arrow fixed placeholder safe-area-inset-top @click-left="$router.back()" />

    <section class="search-panel" aria-label="专业搜索和筛选">
      <div class="panel-heading">
        <div>
          <p class="eyebrow">Major finder</p>
          <h1>查专业、看就业和学制</h1>
        </div>
        <span class="page-indicator">{{ currentPage }} / {{ totalPages }}</span>
      </div>

      <van-search
        v-model="keyword"
        class="major-search"
        placeholder="搜索专业名称或代码"
        shape="round"
        background="transparent"
        show-action
        @search="onSearch"
        @clear="onSearch"
      >
        <template #action>
          <button class="search-action" type="button" @click="onSearch">搜索</button>
        </template>
      </van-search>

      <div class="door-section">
        <div class="section-label">
          <span>门类筛选</span>
          <button
            v-if="hasHiddenDoors"
            class="toggle-doors"
            type="button"
            @click="showAllDoors = !showAllDoors"
          >
            {{ showAllDoors ? '收起' : '展开' }}
          </button>
        </div>
        <div class="door-grid">
          <button
            type="button"
            class="door-chip"
            :class="{ active: activeDoor === '' }"
            @click="selectDoor('')"
          >
            全部
          </button>
          <button
            v-for="door in visibleDoors"
            :key="door"
            type="button"
            class="door-chip"
            :class="{ active: activeDoor === door }"
            @click="selectDoor(door)"
          >
            {{ door }}
          </button>
        </div>
      </div>
    </section>

    <main class="major-content">
      <div class="result-summary">
        <span>{{ resultSummary }}</span>
        <van-icon name="search" />
      </div>

      <div v-if="loading" class="loading-wrapper">
        <van-loading size="32px" vertical>加载中...</van-loading>
      </div>

      <template v-else>
        <van-empty v-if="majors.length === 0" description="暂无专业数据" image="search" />

        <div v-else class="major-list">
          <article
            v-for="major in majors"
            :key="major.id"
            class="major-card"
            role="button"
            tabindex="0"
            @click="goDetail(major.id)"
            @keydown.enter.prevent="goDetail(major.id)"
            @keydown.space.prevent="goDetail(major.id)"
          >
            <div class="card-title-row">
              <h2>{{ major.name }}</h2>
              <van-icon name="arrow" />
            </div>

            <div class="major-meta">
              <span v-if="major.door">{{ major.door }}</span>
              <span v-if="major.category">{{ major.category }}</span>
              <span v-if="major.degree">{{ major.degree }}</span>
              <span v-if="major.duration">{{ major.duration }}年</span>
            </div>

            <div class="major-footer">
              <div class="tag-row">
                <span v-if="major.isSpecial" class="data-pill warning-pill">特设</span>
                <span v-if="major.isNationalKey" class="data-pill danger-pill">国控</span>
                <span v-if="major.employmentRate" class="data-pill success-pill">
                  就业率 {{ major.employmentRate }}%
                </span>
              </div>
              <strong v-if="major.averageSalary" class="salary-text">
                {{ formatSalary(major.averageSalary) }}
              </strong>
            </div>
          </article>
        </div>

        <div v-if="total > pageSize" class="pagination-wrap">
          <van-pagination
            v-model="currentPage"
            :total-items="total"
            :items-per-page="pageSize"
            :show-page-size="3"
            force-ellipses
            @change="onPageChange"
          />
        </div>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getDoors, getMajors } from '@/services/major.service'
import type { Major } from '@/types/major.type'

const router = useRouter()
const route = useRoute()

const keyword = ref('')
const activeDoor = ref('')
const doors = ref<string[]>([])
const majors = ref<Major[]>([])
const total = ref(0)
const currentPage = ref(1)
const pageSize = 20
const loading = ref(false)
const showAllDoors = ref(false)

const visibleDoors = computed(() => {
  return showAllDoors.value ? doors.value : doors.value.slice(0, 8)
})

const hasHiddenDoors = computed(() => doors.value.length > 8)

const totalPages = computed(() => {
  return Math.max(1, Math.ceil(total.value / pageSize))
})

const resultSummary = computed(() => {
  if (loading.value) return '正在加载专业'
  if (total.value > 0) return `共 ${total.value} 个专业，当前显示 ${majors.value.length} 个`
  if (keyword.value || activeDoor.value) return '暂无符合条件的专业'
  return '选择门类或输入关键词开始查找'
})

async function loadDoors() {
  try {
    doors.value = await getDoors()
  } catch (e) {
    console.error('加载门类失败', e)
  }
}

async function loadMajors() {
  loading.value = true
  try {
    const result = await getMajors({
      door: activeDoor.value || undefined,
      keyword: keyword.value || undefined,
      page: currentPage.value,
      pageSize,
    })
    majors.value = result.items
    total.value = result.total
  } catch (e) {
    console.error('加载专业列表失败', e)
  } finally {
    loading.value = false
  }
}

function selectDoor(door: string) {
  activeDoor.value = door
  currentPage.value = 1
  loadMajors()
}

function onSearch() {
  currentPage.value = 1
  loadMajors()
}

function onPageChange(page: number) {
  currentPage.value = page
  loadMajors()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function goDetail(id: number) {
  router.push(`/majors/${id}`)
}

function formatSalary(salary: number): string {
  if (salary >= 10000) {
    return `${(salary / 10000).toFixed(1)}万/月`
  }
  return `${salary}元/月`
}

onMounted(() => {
  const queryKeyword = route.query.keyword
  if (typeof queryKeyword === 'string') {
    keyword.value = queryKeyword
  }
  loadDoors()
  loadMajors()
})
</script>

<style scoped>
.major-list-page {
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
    radial-gradient(circle at top right, rgba(37, 99, 235, 0.1), transparent 34%),
    var(--page-bg);
  color: var(--ink);
  overflow-x: hidden;
  padding-bottom: calc(28px + env(safe-area-inset-bottom));
}

.search-panel {
  position: sticky;
  top: var(--van-nav-bar-height);
  z-index: 20;
  padding: 14px;
  border-bottom: 1px solid rgba(227, 233, 225, 0.86);
  background: rgba(246, 248, 245, 0.96);
  backdrop-filter: blur(14px);
}

.panel-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.eyebrow {
  margin: 0 0 3px;
  color: var(--accent);
  font-size: 11px;
  font-weight: 800;
  line-height: 1.2;
  text-transform: uppercase;
}

.panel-heading h1 {
  margin: 0;
  color: var(--ink);
  font-size: 18px;
  font-weight: 850;
  line-height: 1.28;
}

.page-indicator {
  flex: 0 0 auto;
  padding: 5px 9px;
  border: 1px solid rgba(37, 99, 235, 0.2);
  border-radius: 999px;
  background: rgba(37, 99, 235, 0.08);
  color: var(--accent);
  font-size: 12px;
  font-weight: 800;
}

.major-search {
  padding: 0;
}

.search-action {
  min-width: 50px;
  min-height: 44px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: var(--primary);
  font-size: 15px;
  font-weight: 800;
}

.door-section {
  margin-top: 12px;
}

.section-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 32px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 800;
}

.toggle-doors {
  min-width: 52px;
  min-height: 32px;
  border: 0;
  background: transparent;
  color: var(--primary);
  font-size: 13px;
  font-weight: 800;
}

.door-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.door-chip {
  min-width: 0;
  min-height: 44px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--muted);
  font-size: 14px;
  font-weight: 800;
  line-height: 1.2;
  word-break: keep-all;
  overflow-wrap: anywhere;
  touch-action: manipulation;
}

.door-chip.active {
  border-color: rgba(15, 118, 110, 0.24);
  background: #0f766e;
  color: #fff;
  box-shadow: 0 8px 18px rgba(15, 118, 110, 0.16);
}

.door-chip:active,
.major-card:active {
  transform: scale(0.985);
}

.major-content {
  max-width: 640px;
  margin: 0 auto;
  padding: 0 14px;
}

.result-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
}

.result-summary .van-icon {
  color: var(--primary);
}

.loading-wrapper {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 220px;
}

.major-list {
  display: grid;
  gap: 10px;
  padding-bottom: 14px;
}

.major-card {
  min-height: 112px;
  padding: 14px;
  border: 1px solid rgba(227, 233, 225, 0.92);
  border-radius: 8px;
  background: var(--surface);
  box-shadow: 0 10px 26px rgba(23, 32, 27, 0.06);
  cursor: pointer;
  outline: none;
  transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease;
}

.major-card:focus-visible {
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.18);
}

.card-title-row {
  display: grid;
  grid-template-columns: 1fr 20px;
  gap: 8px;
  align-items: start;
}

.card-title-row h2 {
  min-width: 0;
  margin: 0;
  color: var(--ink);
  font-size: 17px;
  font-weight: 850;
  line-height: 1.35;
  word-break: break-word;
}

.card-title-row .van-icon {
  margin-top: 3px;
  color: #90a39a;
}

.major-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-top: 8px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
}

.major-meta span:not(:last-child)::after {
  content: '';
  display: inline-block;
  width: 3px;
  height: 3px;
  margin-left: 10px;
  border-radius: 50%;
  background: #a8b6af;
  vertical-align: middle;
}

.major-footer {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
}

.tag-row {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.data-pill {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
  line-height: 1;
}

.warning-pill {
  background: rgba(217, 119, 6, 0.1);
  color: #9a5a00;
}

.danger-pill {
  background: rgba(220, 38, 38, 0.08);
  color: var(--danger);
}

.success-pill {
  background: rgba(15, 118, 110, 0.1);
  color: var(--primary-dark);
}

.salary-text {
  flex: 0 0 auto;
  color: var(--warning);
  font-size: 15px;
  font-weight: 900;
  line-height: 1.4;
  white-space: nowrap;
}

.pagination-wrap {
  display: flex;
  justify-content: center;
  padding: 14px 0 20px;
}

:deep(.van-nav-bar) {
  background: rgba(255, 255, 255, 0.98);
}

:deep(.van-nav-bar__title) {
  color: var(--ink);
  font-weight: 800;
}

:deep(.van-search__content) {
  min-height: 44px;
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: 0 8px 18px rgba(23, 32, 27, 0.04);
}

:deep(.van-field__control) {
  font-size: 15px;
}

:deep(.van-pagination__item) {
  min-width: 44px;
  min-height: 44px;
}

@media (min-width: 640px) {
  .search-panel {
    max-width: 640px;
    margin: 0 auto;
    border-right: 1px solid rgba(227, 233, 225, 0.7);
    border-left: 1px solid rgba(227, 233, 225, 0.7);
    border-radius: 0 0 18px 18px;
  }

  .door-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
