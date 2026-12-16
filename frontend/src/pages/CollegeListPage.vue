<template>
  <div class="college-list-page">
    <van-nav-bar title="院校查询" left-arrow fixed placeholder safe-area-inset-top @click-left="$router.back()" />

    <section class="search-panel" aria-label="院校搜索和筛选">
      <div class="panel-heading">
        <div>
          <p class="eyebrow">College finder</p>
          <h1>按地区、层次和标签筛院校</h1>
        </div>
        <span v-if="activeFilterCount" class="filter-count">{{ activeFilterCount }} 项筛选</span>
      </div>

      <van-search
        v-model="keyword"
        class="college-search"
        placeholder="搜索院校名称"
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

      <div class="filter-menu" role="group" aria-label="院校筛选">
        <button type="button" class="filter-trigger" @click="openFilter('province')">
          <span>{{ filterProvince || '地区' }}</span>
          <van-icon name="arrow-down" />
        </button>
        <button type="button" class="filter-trigger" @click="openFilter('level')">
          <span>{{ filterLevel || '层次' }}</span>
          <van-icon name="arrow-down" />
        </button>
        <button type="button" class="filter-trigger" @click="openFilter('type')">
          <span>{{ filterType || '类型' }}</span>
          <van-icon name="arrow-down" />
        </button>
      </div>

      <div class="quick-filters" aria-label="快捷筛选">
        <button
          type="button"
          class="quick-filter"
          :class="{ active: filterIs985 }"
          @click="toggle985"
        >
          985
        </button>
        <button
          type="button"
          class="quick-filter"
          :class="{ active: filterIs211 }"
          @click="toggle211"
        >
          211
        </button>
        <button
          type="button"
          class="quick-filter"
          :class="{ active: filterIsDoubleFirstClass }"
          @click="toggleDoubleFirstClass"
        >
          双一流
        </button>
      </div>
    </section>

    <div class="result-summary">
      <span>{{ resultSummary }}</span>
      <van-icon name="filter-o" />
    </div>

    <van-list
      v-model:loading="loading"
      class="college-list"
      :finished="finished"
      :finished-text="collegeList.length ? '没有更多了' : ''"
      @load="loadData"
    >
      <div v-if="collegeList.length" class="result-list">
        <article
          v-for="college in collegeList"
          :key="college.id"
          class="college-card"
          role="button"
          tabindex="0"
          @click="goDetail(college)"
          @keydown.enter.prevent="goDetail(college)"
          @keydown.space.prevent="goDetail(college)"
        >
          <div class="college-card-main">
            <div class="card-title-row">
              <h2>{{ college.name }}</h2>
              <van-icon name="arrow" class="arrow-icon" />
            </div>

            <div class="meta-line">
              <van-icon name="location-o" />
              <span>{{ getCellLabel(college) || '位置信息待补充' }}</span>
            </div>

            <div class="tag-row">
              <span v-if="getRankDisplay(college)" class="data-pill rank-pill">
                {{ getRankDisplay(college) }}
              </span>
              <span v-if="college.is985" class="data-pill highlight-pill">985</span>
              <span v-if="college.is211" class="data-pill highlight-pill">211</span>
              <span v-if="college.isDoubleFirstClass" class="data-pill success-pill">双一流</span>
              <span v-if="college.type" class="data-pill neutral-pill">{{ college.type }}</span>
              <span v-if="college.level" class="data-pill neutral-pill">{{ college.level }}</span>
            </div>
          </div>
        </article>
      </div>
    </van-list>

    <van-empty
      v-if="!loading && finished && collegeList.length === 0"
      class="empty-state"
      description="暂无符合条件的院校"
      image="search"
    />

    <van-popup
      v-model:show="showFilterSheet"
      position="bottom"
      round
      teleport="body"
      :z-index="3000"
      safe-area-inset-bottom
    >
      <div class="filter-sheet">
        <div class="filter-sheet-header">
          <div>
            <div class="filter-sheet-eyebrow">筛选条件</div>
            <h2>{{ activeFilterTitle }}</h2>
          </div>
          <button type="button" class="filter-sheet-close" aria-label="关闭筛选" @click="showFilterSheet = false">
            <van-icon name="cross" />
          </button>
        </div>
        <div class="filter-options">
          <button
            v-for="option in activeFilterOptions"
            :key="String(option.value)"
            type="button"
            class="filter-option"
            :class="{ active: option.value === activeFilterValue }"
            @click="selectFilterOption(option.value)"
          >
            <span>{{ option.text }}</span>
            <van-icon v-if="option.value === activeFilterValue" name="success" />
          </button>
        </div>
      </div>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showToast } from 'vant'
import { fetchCollegeList, fetchCollegeTypes, fetchProvinces } from '@/services/college.service'
import type { College } from '@/types/college.type'

const router = useRouter()
const route = useRoute()

function getRouteKeyword(): string {
  const value = route.query.keyword ?? route.query.q
  if (Array.isArray(value)) return value[0] || ''
  return typeof value === 'string' ? value : ''
}

// 搜索关键词
const keyword = ref(getRouteKeyword())

// 筛选条件
const filterProvince = ref('')
const filterLevel = ref('')
const filterType = ref('')
const filterIs985 = ref(false)
const filterIs211 = ref(false)
const filterIsDoubleFirstClass = ref(false)
type FilterKey = 'province' | 'level' | 'type'
type FilterOption = { text: string; value: string }
const showFilterSheet = ref(false)
const activeFilter = ref<FilterKey>('province')

// 列表数据
const collegeList = ref<College[]>([])
const loading = ref(false)
const finished = ref(false)
const page = ref(1)
const pageSize = 20
let collegeListRequestSeq = 0

// 筛选选项
const provinceOptions = ref<Array<{ text: string; value: string }>>([
  { text: '全部省份', value: '' },
])

const levelOptions = [
  { text: '全部层次', value: '' },
  { text: '本科', value: '本科' },
  { text: '专科', value: '专科' },
]

const typeOptions = ref<Array<{ text: string; value: string }>>([
  { text: '全部类型', value: '' },
])

const activeFilterTitle = computed(() => {
  if (activeFilter.value === 'province') return '选择地区'
  if (activeFilter.value === 'level') return '选择层次'
  return '选择类型'
})

const activeFilterOptions = computed<FilterOption[]>(() => {
  if (activeFilter.value === 'province') return provinceOptions.value
  if (activeFilter.value === 'level') return levelOptions
  return typeOptions.value
})

const activeFilterValue = computed(() => {
  if (activeFilter.value === 'province') return filterProvince.value
  if (activeFilter.value === 'level') return filterLevel.value
  return filterType.value
})

const activeFilterCount = computed(() => {
  return [
    keyword.value.trim(),
    filterProvince.value,
    filterLevel.value,
    filterType.value,
    filterIs985.value,
    filterIs211.value,
    filterIsDoubleFirstClass.value,
  ].filter(Boolean).length
})

const resultSummary = computed(() => {
  if (loading.value && collegeList.value.length === 0) return '正在加载院校'
  if (collegeList.value.length > 0) return `已加载 ${collegeList.value.length} 所院校`
  if (activeFilterCount.value > 0) return '暂无符合条件的院校'
  return '输入关键词或选择筛选条件'
})

/** 加载筛选选项 */
async function loadFilterOptions() {
  try {
    const [provinces, types] = await Promise.all([
      fetchProvinces(),
      fetchCollegeTypes(),
    ])

    provinceOptions.value = [
      { text: '全部省份', value: '' },
      ...provinces.map((p) => ({ text: p, value: p })),
    ]

    typeOptions.value = [
      { text: '全部类型', value: '' },
      ...types.map((t) => ({ text: t, value: t })),
    ]
  } catch (err) {
    console.error('加载筛选选项失败:', err)
  }
}

/** 加载院校列表 */
async function loadData() {
  if (finished.value) return

  const requestSeq = ++collegeListRequestSeq
  const requestPage = page.value
  const requestParams = {
    keyword: keyword.value || undefined,
    province: filterProvince.value || undefined,
    level: filterLevel.value || undefined,
    type: filterType.value || undefined,
    is985: filterIs985.value || undefined,
    is211: filterIs211.value || undefined,
    isDoubleFirstClass: filterIsDoubleFirstClass.value || undefined,
    page: requestPage,
    pageSize,
  }

  loading.value = true
  try {
    const result = await fetchCollegeList(requestParams)

    if (requestSeq !== collegeListRequestSeq) return

    if (requestPage === 1) {
      collegeList.value = result.items
    } else {
      collegeList.value.push(...result.items)
    }

    if (collegeList.value.length >= result.total) {
      finished.value = true
    } else {
      page.value = requestPage + 1
    }
  } catch (err) {
    if (requestSeq !== collegeListRequestSeq) return
    console.error('加载院校列表失败:', err)
  } finally {
    if (requestSeq === collegeListRequestSeq) {
      loading.value = false
    }
  }
}

/** 搜索 */
function onSearch() {
  collegeListRequestSeq++
  page.value = 1
  finished.value = false
  collegeList.value = []
  loadData()
}

watch(
  () => route.query.keyword ?? route.query.q,
  () => {
    const nextKeyword = getRouteKeyword()
    if (nextKeyword === keyword.value) return
    keyword.value = nextKeyword
    onSearch()
  },
)

/** 筛选条件变化 */
function onFilterChange() {
  onSearch()
}

function openFilter(key: FilterKey) {
  activeFilter.value = key
  showFilterSheet.value = true
}

function selectFilterOption(value: string) {
  if (activeFilter.value === 'province') {
    filterProvince.value = value
  } else if (activeFilter.value === 'level') {
    filterLevel.value = value
  } else {
    filterType.value = value
  }
  showFilterSheet.value = false
  onFilterChange()
}

/** 切换985标签 */
function toggle985() {
  filterIs985.value = !filterIs985.value
  onFilterChange()
}

/** 切换211标签 */
function toggle211() {
  filterIs211.value = !filterIs211.value
  onFilterChange()
}

/** 切换双一流标签 */
function toggleDoubleFirstClass() {
  filterIsDoubleFirstClass.value = !filterIsDoubleFirstClass.value
  onFilterChange()
}

/** 获取单元格副标签 */
function getCellLabel(college: College): string {
  const parts: string[] = []
  if (college.province) parts.push(college.province)
  if (college.city) parts.push(college.city)
  if (college.nature) parts.push(college.nature)
  return parts.join(' · ')
}

/** 获取排名显示文本 */
function getRankDisplay(college: College): string {
  if (!college.ranking) return ''
  let rankObj: Record<string, unknown>
  if (typeof college.ranking === 'string') {
    try {
      rankObj = JSON.parse(college.ranking)
    } catch {
      return ''
    }
  } else {
    rankObj = college.ranking as Record<string, unknown>
  }
  const ruanke = rankObj.ruanke2025
  if (ruanke && typeof ruanke === 'number') {
    return `软科 ${ruanke}`
  }
  const national = rankObj.national
  if (national && typeof national === 'number') {
    return `全国 ${national}`
  }
  return ''
}

/** 跳转详情页 */
function goDetail(college: College) {
  const id = Number(college.id)
  if (!Number.isFinite(id) || id <= 0) {
    showToast('院校详情编号缺失，请刷新后重试')
    return
  }

  router.push({ name: 'college-detail', params: { id: String(id) } }).catch((err) => {
    console.error('打开院校详情失败:', err)
    showToast('打开院校详情失败，请稍后重试')
  })
}

onMounted(() => {
  loadFilterOptions()
})
</script>

<style scoped>
.college-list-page {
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
    radial-gradient(circle at top left, rgba(15, 118, 110, 0.12), transparent 34%),
    var(--page-bg);
  color: var(--ink);
  overflow-x: hidden;
  padding-bottom: calc(24px + env(safe-area-inset-bottom));
}

.search-panel {
  position: sticky;
  top: var(--van-nav-bar-height);
  z-index: 20;
  padding: 14px 14px 12px;
  background: rgba(246, 248, 245, 0.96);
  border-bottom: 1px solid rgba(227, 233, 225, 0.86);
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
  font-size: 11px;
  font-weight: 700;
  line-height: 1.2;
  color: var(--primary);
  text-transform: uppercase;
}

.panel-heading h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
  line-height: 1.28;
  color: var(--ink);
}

.filter-count {
  flex: 0 0 auto;
  padding: 5px 9px;
  border: 1px solid rgba(15, 118, 110, 0.2);
  border-radius: 999px;
  background: rgba(15, 118, 110, 0.08);
  color: var(--primary-dark);
  font-size: 12px;
  font-weight: 700;
}

.college-search {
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
  font-weight: 700;
}

.filter-menu {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  margin-top: 10px;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 14px;
}

.filter-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  min-height: 50px;
  padding: 0 8px;
  color: var(--ink);
  font-size: 15px;
  font-weight: 800;
  background: transparent;
  border: 0;
  touch-action: manipulation;
}

.filter-trigger + .filter-trigger {
  border-left: 1px solid var(--line);
}

.filter-trigger span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.filter-trigger .van-icon {
  flex: 0 0 auto;
  color: #a0aaa5;
  font-size: 12px;
}

.filter-trigger:active {
  background: #f1f6f3;
}

.quick-filters {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.quick-filter {
  min-height: 44px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  color: var(--muted);
  font-size: 14px;
  font-weight: 700;
  touch-action: manipulation;
}

.quick-filter.active {
  border-color: rgba(15, 118, 110, 0.26);
  background: #0f766e;
  color: #fff;
  box-shadow: 0 8px 18px rgba(15, 118, 110, 0.18);
}

.quick-filter:active,
.college-card:active {
  transform: scale(0.985);
}

.result-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  max-width: 640px;
  min-height: 44px;
  margin: 0 auto;
  padding: 12px 16px 2px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 600;
}

.result-summary .van-icon {
  color: var(--primary);
}

.college-list {
  max-width: 640px;
  margin: 0 auto;
}

.result-list {
  display: grid;
  gap: 10px;
  padding: 8px 14px 18px;
}

.college-card {
  min-height: 104px;
  border: 1px solid rgba(227, 233, 225, 0.9);
  border-radius: 8px;
  background: var(--surface);
  box-shadow: 0 10px 26px rgba(23, 32, 27, 0.06);
  cursor: pointer;
  transition: transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease;
  outline: none;
}

.college-card:focus-visible {
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.18);
}

.college-card-main {
  padding: 14px;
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
  font-weight: 800;
  line-height: 1.35;
  word-break: break-word;
}

.arrow-icon {
  margin-top: 3px;
  color: #90a39a;
}

.meta-line {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 7px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.45;
}

.meta-line span {
  min-width: 0;
  word-break: break-word;
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 11px;
}

.data-pill {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
}

.rank-pill {
  background: rgba(220, 38, 38, 0.08);
  color: var(--danger);
}

.highlight-pill {
  background: rgba(217, 119, 6, 0.1);
  color: #9a5a00;
}

.success-pill {
  background: rgba(15, 118, 110, 0.1);
  color: var(--primary-dark);
}

.neutral-pill {
  background: #eef3f0;
  color: var(--muted);
}

.empty-state {
  max-width: 640px;
  margin: 28px auto 0;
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

:deep(.van-dropdown-menu__bar) {
  height: 44px;
  box-shadow: none;
  background: var(--surface);
}

:deep(.van-dropdown-menu__title) {
  color: var(--ink);
  font-weight: 700;
}

.filter-sheet {
  max-height: min(72vh, 620px);
  display: flex;
  flex-direction: column;
  padding: 18px 16px max(16px, env(safe-area-inset-bottom));
  background: #fff;
}

.filter-sheet-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.filter-sheet-eyebrow {
  color: var(--primary);
  font-size: 12px;
  font-weight: 800;
}

.filter-sheet h2 {
  margin: 4px 0 0;
  color: var(--ink);
  font-size: 20px;
  font-weight: 850;
  line-height: 1.3;
}

.filter-sheet-close {
  display: inline-flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  background: #f3f7f5;
  border: 0;
  border-radius: 50%;
}

.filter-options {
  display: grid;
  gap: 8px;
  overflow-y: auto;
  padding-bottom: 2px;
  -webkit-overflow-scrolling: touch;
}

.filter-option {
  display: flex;
  min-height: 48px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 14px;
  color: var(--ink);
  text-align: left;
  background: #f8faf8;
  border: 1px solid var(--line);
  border-radius: 12px;
  font-size: 15px;
  font-weight: 700;
}

.filter-option.active {
  color: var(--primary-dark);
  background: rgba(15, 118, 110, 0.08);
  border-color: rgba(15, 118, 110, 0.28);
}

.filter-option .van-icon {
  color: var(--primary);
}

@media (min-width: 640px) {
  .search-panel {
    max-width: 640px;
    margin: 0 auto;
    border-right: 1px solid rgba(227, 233, 225, 0.7);
    border-left: 1px solid rgba(227, 233, 225, 0.7);
    border-radius: 0 0 18px 18px;
  }
}
</style>
