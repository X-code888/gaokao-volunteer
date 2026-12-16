<template>
  <div class="page-container profile-form-page">
    <van-nav-bar title="个人信息" left-arrow @click-left="$router.back()" />

    <section class="form-brief surface-card">
      <div class="brief-head">
        <div>
          <div class="brief-eyebrow">高考档案</div>
          <h1>让推荐结果使用最新信息</h1>
          <p>{{ formBriefText }}</p>
        </div>
        <div class="completion-pill">{{ profileCompletion }}%</div>
      </div>
      <van-progress
        :percentage="profileCompletion"
        stroke-width="8"
        color="#2454d6"
        track-color="#e8eefc"
        :show-pivot="false"
      />
      <div class="brief-facts">
        <div>
          <span>分数</span>
          <strong>{{ profile.score || '未填' }}</strong>
        </div>
        <div>
          <span>位次</span>
          <strong>{{ profile.rank || '未填' }}</strong>
        </div>
        <div>
          <span>选科</span>
          <strong>{{ subjectSelectionText }}</strong>
        </div>
      </div>
    </section>

    <!-- 模块1：高考信息 -->
    <van-cell-group inset class="section-card">
      <template #title>
        <div class="section-title">
          <van-icon name="medal-o" /> 高考信息
        </div>
      </template>

      <!-- 高考省份 -->
      <van-field
        v-model="provinceDisplay"
        label="高考省份"
        placeholder="请选择省份"
        readonly
        is-link
        required
        @click="showProvincePicker = true"
      />

      <!-- 报考类别 -->
      <van-cell v-if="admissionCategoryOptions.length > 1" title="报考类别" required :border="false">
        <template #label>
          <div class="tag-group">
            <van-tag
              v-for="item in admissionCategoryOptions"
              :key="item"
              :type="profile.admissionCategory === item ? 'primary' : 'default'"
              size="medium"
              class="selectable-tag"
              @click="selectAdmissionCategory(item)"
            >
              {{ item }}
            </van-tag>
          </div>
        </template>
      </van-cell>

      <!-- 高考科目 -->
      <van-field
        v-model="subjectTypeDisplay"
        label="高考科目"
        :placeholder="profile.province ? '请选择科类' : '请先选择省份'"
        readonly
        is-link
        required
        :disabled="!profile.province"
        @click="showSubjectTypePicker = true"
      />

      <!-- 报考层次 -->
      <van-cell title="报考层次" required :border="false">
        <template #label>
          <div class="tag-group">
            <van-tag
              v-for="item in applicationLevelOptions"
              :key="item"
              :type="profile.applicationLevel === item ? 'primary' : 'default'"
              size="medium"
              class="selectable-tag"
              @click="selectApplicationLevel(item)"
            >
              {{ item }}
            </van-tag>
          </div>
        </template>
      </van-cell>

      <!-- 报考批次 -->
      <van-field
        v-model="batchDisplay"
        label="报考批次"
        :placeholder="profile.subjectType ? '请选择批次' : '请先选择科类'"
        readonly
        is-link
        required
        :disabled="batchOptions.length === 0"
        @click="openBatchPicker"
      />

      <!-- 选考科目（新高考3+3省份） -->
      <van-cell v-if="profileHydrated && is33Mode" title="选考科目" :border="false">
        <template #label>
          <div class="field-hint">{{ profile.province === '浙江' ? '从7门科目中选择3门' : '从6门科目中选择3门' }}</div>
          <div class="tag-group">
            <van-tag
              v-for="sub in availableSubjects33"
              :key="sub"
              :type="selectedSubjects33.includes(sub) ? 'primary' : 'default'"
              size="medium"
              class="selectable-tag"
              @click="toggleSubject33(sub)"
            >
              {{ sub }}
            </van-tag>
          </div>
        </template>
      </van-cell>

      <!-- 选考科目（新高考3+1+2省份） -->
      <template v-if="profileHydrated && is312Mode">
        <van-cell title="首选科目" required :border="false">
          <template #label>
            <div class="field-hint">物理或历史二选一</div>
            <div class="tag-group">
              <van-radio-group v-model="firstSubject312" direction="horizontal">
                <van-radio v-for="sub in firstSubjectOptions" :key="sub" :name="sub" class="tag-radio">
                  {{ sub }}
                </van-radio>
              </van-radio-group>
            </div>
          </template>
        </van-cell>
        <van-cell title="再选科目" required :border="false">
          <template #label>
            <div class="field-hint">从4门中选择2门</div>
            <div class="tag-group">
              <van-tag
                v-for="sub in secondSubjectOptions"
                :key="sub"
                :type="secondSubjects312.includes(sub) ? 'primary' : 'default'"
                size="medium"
                class="selectable-tag"
                @click="toggleSecondSubject(sub)"
              >
                {{ sub }}
              </van-tag>
            </div>
          </template>
        </van-cell>
      </template>

      <!-- 高考成绩 -->
      <van-cell title="高考成绩" required :border="false">
        <template #label>
          <div class="field-hint">两种方式只能选一种，保存时按当前方式记录成绩。</div>
          <div class="score-mode-group">
            <button
              type="button"
              class="score-mode-button"
              :class="{ active: scoreInputMode === 'subject' }"
              :aria-pressed="scoreInputMode === 'subject'"
              @click="selectScoreInputMode('subject')"
            >
              <span>按各科计算</span>
              <em>填写各科分数，自动合计总分</em>
            </button>
            <button
              type="button"
              class="score-mode-button"
              :class="{ active: scoreInputMode === 'direct' }"
              :aria-pressed="scoreInputMode === 'direct'"
              @click="selectScoreInputMode('direct')"
            >
              <span>直接填总分</span>
              <em>适合各科不全或含加分</em>
            </button>
          </div>

          <div v-if="scoreInputMode === 'subject'" class="score-mode-panel">
            <div class="field-hint">填写各科分数后自动汇总总分，AI专家会按各科强弱做个性化分析。</div>
            <div class="subject-score-grid">
              <van-field
                v-for="subject in scoreSubjectNames"
                :key="subject"
                :model-value="subjectScoreInput(subject)"
                :label="subject"
                type="digit"
                input-align="right"
                placeholder="0"
                class="subject-score-field"
                @update:model-value="setSubjectScore(subject, $event)"
              />
            </div>
            <div class="score-total-card">
              <span>高考总分</span>
              <strong :class="{ pending: completedSubjectScoreTotal === null }">
                {{ completedSubjectScoreTotal !== null ? completedSubjectScoreTotal : '待完整填写' }}
              </strong>
              <em>{{ completedSubjectScoreTotal !== null ? '由各科分数自动合计' : '各科填完后再计算总分' }}</em>
            </div>
          </div>

          <div v-else class="score-mode-panel">
            <van-field
              :model-value="scoreDirectInput"
              label="高考总分"
              type="digit"
              input-align="right"
              placeholder="请输入总分"
              class="inline-field"
              @update:model-value="scoreDirectInput = $event"
            />
          </div>
        </template>
      </van-cell>

      <!-- 高考排名 -->
      <van-field
        v-model="rankInput"
        label="高考排名"
        type="digit"
        required
        placeholder="请输入省排名位次"
      />
      <div class="rank-important-hint">系统以排名作为推荐依据，请认真填写省排名位次。</div>

      <van-cell title="性别" :border="false">
        <template #label>
          <div class="tag-group">
            <van-tag
              v-for="item in genderOptions"
              :key="item"
              :type="profile.gender === item ? 'primary' : 'default'"
              size="medium"
              class="selectable-tag"
              @click="profile.gender = profile.gender === item ? '' : item"
            >
              {{ item }}
            </van-tag>
          </div>
        </template>
      </van-cell>

      <van-cell title="特殊报考条件" :border="false">
        <template #label>
          <div class="field-hint">非必填；未填写时默认满足体检、身高和色觉要求。</div>
          <van-field
            v-model="heightInput"
            label="身高"
            type="digit"
            input-align="right"
            placeholder="非必填"
            class="inline-field"
          >
            <template #button>cm</template>
          </van-field>
          <div class="tag-group compact-tags">
            <van-tag
              :type="profile.hasColorBlindness === true ? 'warning' : 'default'"
              size="medium"
              class="selectable-tag"
              @click="profile.hasColorBlindness = profile.hasColorBlindness === true ? null : true"
            >
              我有色盲
            </van-tag>
            <van-tag
              :type="profile.hasColorWeakness === true ? 'warning' : 'default'"
              size="medium"
              class="selectable-tag"
              @click="profile.hasColorWeakness = profile.hasColorWeakness === true ? null : true"
            >
              我有色弱
            </van-tag>
            <van-tag
              :type="profile.hasColorBlindness !== true && profile.hasColorWeakness !== true ? 'success' : 'default'"
              size="medium"
              class="selectable-tag"
              @click="clearColorVisionFlags"
            >
              默认满足色觉要求
            </van-tag>
          </div>
          <van-field
            v-model="profile.medicalRestrictionNotes"
            label="体检备注"
            type="textarea"
            rows="2"
            autosize
            maxlength="500"
            show-word-limit
            placeholder="非必填；如有已知体检限制可填写"
            class="inline-field"
          />
        </template>
      </van-cell>
    </van-cell-group>

    <!-- 模块2：地域偏好 -->
    <van-cell-group inset class="section-card">
      <template #title>
        <div class="section-title">
          <van-icon name="location-o" /> 地域偏好
        </div>
      </template>

      <!-- 按区域 -->
      <div class="tag-group-cell">
        <div class="field-hint">按区域</div>
        <div class="tag-group">
          <van-tag
            v-for="region in regionOptions"
            :key="region"
            :type="(profile.regionPreference || []).includes(region) ? 'primary' : 'default'"
            size="medium"
            class="selectable-tag"
            @click="toggleRegion(region)"
          >
            {{ region }}
          </van-tag>
        </div>
      </div>

      <!-- 按省份 -->
      <div class="tag-group-cell">
        <div class="field-hint">按省份</div>
        <div class="tag-group">
          <van-tag
            v-for="prov in provinceOptions"
            :key="prov"
            :type="(profile.regionPreference || []).includes(prov) ? 'primary' : 'default'"
            size="medium"
            class="selectable-tag"
            @click="toggleRegion(prov)"
          >
            {{ prov }}
          </van-tag>
        </div>
      </div>
    </van-cell-group>

    <!-- 模块3：毕业规划 -->
    <van-cell-group inset class="section-card">
      <template #title>
        <div class="section-title">
          <van-icon name="flag-o" /> 毕业规划（可多选）
        </div>
      </template>
      <div class="tag-group-cell">
        <div class="tag-group">
          <van-tag
            v-for="plan in graduationPlanOptions"
            :key="plan.value"
            :type="(profile.graduationPlan || []).includes(plan.value) ? 'primary' : 'default'"
            size="medium"
            class="selectable-tag"
            @click="toggleGraduationPlan(plan.value)"
          >
            {{ plan.label }}
          </van-tag>
        </div>
      </div>
    </van-cell-group>

    <!-- 模块4：优先策略 -->
    <van-cell-group inset class="section-card">
      <template #title>
        <div class="section-title">
          <van-icon name="sort-o" /> 优先策略
        </div>
      </template>
      <div class="tag-group-cell">
        <div class="tag-group">
          <van-tag
            v-for="item in priorityStrategyOptions"
            :key="item.value"
            :type="profile.priorityStrategy === item.value ? 'primary' : 'default'"
            size="medium"
            class="selectable-tag"
            @click="profile.priorityStrategy = item.value"
          >
            {{ item.label }}
          </van-tag>
        </div>
        <div v-if="profile.priorityStrategy" class="field-hint">
          {{ priorityStrategyOptions.find(o => o.value === profile.priorityStrategy)?.desc }}
        </div>
      </div>
    </van-cell-group>

    <!-- 模块5：目标专业 -->
    <van-cell-group inset class="section-card">
      <template #title>
        <div class="section-title">
          <van-icon name="bookmark-o" /> 目标专业（可多选）
        </div>
      </template>
      <MajorSelector v-model="profile.targetMajors" :major-tree="majorTree" />
    </van-cell-group>

    <!-- 模块6：费用偏好 -->
    <van-cell-group inset class="section-card">
      <template #title>
        <div class="section-title">
          <van-icon name="gold-coin-o" /> 费用偏好
        </div>
      </template>
      <div class="tag-group-cell">
        <div class="tag-group">
          <van-tag
            v-for="item in tuitionBaseOptions"
            :key="item.value"
            :type="tuitionBaseValue === item.value ? 'primary' : 'default'"
            size="medium"
            class="selectable-tag"
            @click="setTuitionBase(item.value)"
          >
            {{ item.label }}
          </van-tag>
          <van-tag
            v-for="item in tuitionCooperationOptions"
            :key="item.value"
            :type="isTuitionCooperationAllowed(item.value) ? 'primary' : 'default'"
            size="medium"
            class="selectable-tag"
            @click="toggleTuitionCooperation(item.value)"
          >
            {{ item.label }}
          </van-tag>
        </div>
      </div>
    </van-cell-group>

    <!-- 模块6.5：家庭条件 -->
    <van-cell-group inset class="section-card">
      <template #title>
        <div class="section-title">
          <van-icon name="home-o" /> 家庭条件
        </div>
      </template>
      <div class="tag-group-cell">
        <div class="tag-group">
          <van-tag
            v-for="item in familyConditionOptions"
            :key="item.value"
            :type="profile.familyCondition === item.value ? 'primary' : 'default'"
            size="medium"
            class="selectable-tag"
            @click="profile.familyCondition = item.value"
          >
            {{ item.label }}
          </van-tag>
        </div>
        <div v-if="profile.familyCondition" class="field-hint">
          {{ familyConditionOptions.find(o => o.value === profile.familyCondition)?.desc }}
        </div>
      </div>
    </van-cell-group>

    <!-- 模块7：院校倾向 -->
    <van-cell-group inset class="section-card">
      <template #title>
        <div class="section-title">
          <van-icon name="shop-o" /> 院校倾向
        </div>
      </template>
      <div class="tag-group-cell">
        <div class="tag-group">
          <van-tag
            v-for="item in collegePreferenceOptions"
            :key="item"
            :type="(profile.collegePreference || []).includes(item) ? 'primary' : 'default'"
            size="medium"
            class="selectable-tag"
            @click="toggleCollegePreference(item)"
          >
            {{ item }}
          </van-tag>
        </div>
      </div>
    </van-cell-group>

    <!-- 底部按钮 -->
    <div class="bottom-actions">
      <van-button round block type="primary" :loading="saving" @click="onSave">
        保存信息
      </van-button>
      <van-button round block plain type="default" style="margin-top: 12px" @click="onReset">
        重置
      </van-button>
    </div>

    <!-- 省份选择器弹窗 -->
    <van-popup v-model:show="showProvincePicker" position="bottom" round>
      <van-picker
        :columns="provinceColumns"
        @confirm="onProvinceConfirm"
        @cancel="showProvincePicker = false"
      />
    </van-popup>

    <!-- 科类选择器弹窗 -->
    <van-popup v-model:show="showSubjectTypePicker" position="bottom" round>
      <van-picker
        :columns="subjectTypeColumns"
        @confirm="onSubjectTypeConfirm"
        @cancel="showSubjectTypePicker = false"
      />
    </van-popup>

    <!-- 批次选择器弹窗 -->
    <van-popup v-model:show="showBatchPicker" position="bottom" round>
      <van-picker
        :columns="batchColumns"
        @confirm="onBatchConfirm"
        @cancel="showBatchPicker = false"
      />
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { showConfirmDialog, showFailToast, showSuccessToast, showToast } from 'vant'
import { storeToRefs } from 'pinia'
import { useProfileStore } from '@/stores/profile.store'
import { useUserStore } from '@/stores/user.store'
import { getAuthHeaders } from '@/utils/authStorage'
import MajorSelector from '@/components/MajorSelector.vue'
import {
  type AdmissionApplicationLevelOption,
  type AdmissionBatchOption,
  type AdmissionCategory,
  type AdmissionSubjectTypeOption,
  type AdmissionTrackOption,
  normalizeAdmissionCategory,
  sortAdmissionCategories,
} from '@/utils/admissionTrack'

const router = useRouter()
const profileStore = useProfileStore()
const userStore = useUserStore()

// 用 storeToRefs 获取响应式引用，确保与 Pinia store 正确联动
const { profile } = storeToRefs(profileStore)
type SelectableApplicationLevel = '本科' | '专科'

const saving = ref(false)
const initializingProfile = ref(false)
const profileHydrated = ref(false)
type ScoreInputMode = 'subject' | 'direct'
const scoreInputMode = ref<ScoreInputMode>('direct')

function setProfileScore(newScore: number | null, notifyRankReset = true) {
  const oldScore = profile.value.score
  profile.value.score = newScore
  if (oldScore !== newScore && oldScore !== null && newScore !== null) {
    profile.value.rank = null
    if (notifyRankReset && !initializingProfile.value) {
      showToast('总分已变更，位次已清空，请重新填写位次')
    }
  }
}

const scoreDirectInput = computed({
  get: () => profile.value.score ?? '',
  set: (value: string | number) => {
    const score = Math.floor(Number(value))
    const newScore = Number.isFinite(score) && score > 0 ? score : null
    setProfileScore(newScore)
  },
})
const rankInput = computed({
  get: () => profile.value.rank ?? '',
  set: (value: string | number) => {
    const rank = Number(value)
    profile.value.rank = rank > 0 ? rank : null
  },
})

function authHeaders(): HeadersInit {
  return getAuthHeaders()
}

// ---- 学科树形数据 ----
interface CategoryNode { category: string; majors: string[] }
interface DoorNode { door: string; categories: CategoryNode[] }
const majorTree = ref<DoorNode[]>([])

// ---- 分数推导位次 ----
const admissionTracks = ref<AdmissionTrackOption[]>([])



// ---- 省份选科模式映射（与 RecommendPage 保持一致）----
const provinceExamModes: Record<string, string> = {
  '北京': '综合', '天津': '综合', '上海': '综合', '浙江': '综合', '山东': '综合', '海南': '综合',
  '广东': '物理类/历史类', '福建': '物理类/历史类', '湖南': '物理类/历史类', '湖北': '物理类/历史类',
  '江苏': '物理类/历史类', '辽宁': '物理类/历史类', '重庆': '物理类/历史类', '河北': '物理类/历史类',
  '安徽': '物理类/历史类', '江西': '物理类/历史类', '贵州': '物理类/历史类', '广西': '物理类/历史类',
  '甘肃': '物理类/历史类', '黑龙江': '物理类/历史类', '吉林': '物理类/历史类',
  '山西': '物理类/历史类', '内蒙古': '物理类/历史类', '河南': '物理类/历史类', '四川': '物理类/历史类',
  '陕西': '物理类/历史类', '青海': '物理类/历史类', '宁夏': '物理类/历史类',
  '云南': '理科/文科', '西藏': '理科/文科', '新疆': '理科/文科',
}

const provinceList = Object.keys(provinceExamModes)

// ---- 选科相关 ----
const allSubjects33 = ['物理', '化学', '生物', '历史', '地理', '政治', '技术']
const firstSubjectOptions = ['物理', '历史']
const secondSubjectOptions = ['化学', '生物', '地理', '政治']
const baseScoreSubjects = ['语文', '数学', '外语']

const selectedSubjects33 = ref<string[]>([])
const firstSubject312 = ref('')
const secondSubjects312 = ref<string[]>([])

// ---- 选择器状态 ----
const showProvincePicker = ref(false)
const showSubjectTypePicker = ref(false)
const showBatchPicker = ref(false)

function defaultBatchForLevel(level: SelectableApplicationLevel): AdmissionBatchOption {
  const isJunior = level === '专科'
  const rawBatchName = isJunior ? '专科批' : '本科批'
  return {
    label: rawBatchName,
    value: rawBatchName,
    rawBatchName,
    batchCategory: isJunior ? 'junior' : 'regular',
    count: 0,
  }
}

function normalizeSubjectTrack(item: string | AdmissionSubjectTypeOption): AdmissionSubjectTypeOption {
  if (typeof item !== 'string') return item
  return {
    subjectType: item,
    applicationLevels: [
      { level: '本科', batches: [defaultBatchForLevel('本科')] },
      { level: '专科', batches: [defaultBatchForLevel('专科')] },
    ],
  }
}

const fallbackAdmissionTracks = computed<AdmissionTrackOption[]>(() => provinceList.map(province => {
  const mode = provinceExamModes[province]
  const subjectTypes = mode === '综合'
    ? ['综合']
    : mode === '物理类/历史类'
      ? ['物理类', '历史类']
      : ['理科', '文科']
  return {
    province,
    categories: [{
      category: '普通类',
      subjectTypes: subjectTypes.map(item => normalizeSubjectTrack(item)),
    }],
  }
}))

const effectiveAdmissionTracks = computed(() => admissionTracks.value.length > 0 ? admissionTracks.value : fallbackAdmissionTracks.value)
const currentProvinceTrack = computed(() => effectiveAdmissionTracks.value.find(item => item.province === profile.value.province))
const currentCategoryTrack = computed(() => {
  const categories = currentProvinceTrack.value?.categories || []
  if (categories.length === 0) return null
  const category = normalizeAdmissionCategory(profile.value.admissionCategory, profile.value.subjectType)
  return categories.find(item => item.category === category) || categories[0]
})
const currentSubjectTracks = computed(() => (currentCategoryTrack.value?.subjectTypes || []).map(item => normalizeSubjectTrack(item)))
const currentSubjectTrack = computed(() => currentSubjectTracks.value.find(item => item.subjectType === profile.value.subjectType) || null)
const admissionCategoryOptions = computed(() => {
  const categories = currentProvinceTrack.value?.categories || [{ category: '普通类' as AdmissionCategory, subjectTypes: currentSubjectTracks.value }]
  return sortAdmissionCategories(categories).map(item => item.category)
})

function provinceSubjectTypes(province: string): string[] {
  const track = effectiveAdmissionTracks.value.find(item => item.province === province)
  const values = (track?.categories || []).flatMap(category => (
    category.subjectTypes || []
  ).map(item => normalizeSubjectTrack(item).subjectType))
  return Array.from(new Set(values.filter(Boolean)))
}

function inferProvinceExamMode(province: string, subjectType = profile.value.subjectType) {
  const subjectTypes = provinceSubjectTypes(province)
  if (subjectType === '综合' || subjectTypes.includes('综合')) return '综合'
  if (subjectType === '物理类' || subjectType === '历史类' || subjectTypes.includes('物理类') || subjectTypes.includes('历史类')) {
    return '物理类/历史类'
  }
  if (subjectType === '理科' || subjectType === '文科' || subjectTypes.includes('理科') || subjectTypes.includes('文科')) {
    return '理科/文科'
  }
  return provinceExamModes[province] || ''
}

// ---- 计算属性：科类选项 ----
const subjectTypeOptions = computed(() => {
  if (!profile.value.province) return []
  const tracks = currentSubjectTracks.value
  if (tracks.length > 0) {
    return tracks.map(item => ({ text: item.subjectType, value: item.subjectType }))
  }
  const mode = inferProvinceExamMode(profile.value.province)
  if (mode === '综合') return [{ text: '综合', value: '综合' }]
  if (mode === '物理类/历史类') return [{ text: '物理类', value: '物理类' }, { text: '历史类', value: '历史类' }]
  if (mode === '理科/文科') return [{ text: '理科', value: '理科' }, { text: '文科', value: '文科' }]
  return []
})

const applicationLevelOptions = computed<SelectableApplicationLevel[]>(() => {
  const levels = (currentSubjectTrack.value?.applicationLevels || [])
    .map(item => item.level)
    .filter((level): level is SelectableApplicationLevel => level === '本科' || level === '专科')
  const unique = Array.from(new Set(levels))
  return unique.length > 0 ? unique : ['本科', '专科']
})

const currentApplicationLevelTrack = computed<AdmissionApplicationLevelOption | null>(() => {
  const levels = currentSubjectTrack.value?.applicationLevels || []
  return levels.find(item => item.level === profile.value.applicationLevel) || null
})

const batchOptions = computed<AdmissionBatchOption[]>(() => currentApplicationLevelTrack.value?.batches || [])
const batchColumns = computed(() => batchOptions.value.map(item => ({
  text: item.count ? `${item.label}（${item.count}）` : item.label,
  value: item.value || item.rawBatchName,
  rawBatchName: item.rawBatchName,
  batchCategory: item.batchCategory,
})))

const provinceColumns = computed(() => provinceList.map(p => ({ text: p, value: p })))
const subjectTypeColumns = computed(() => subjectTypeOptions.value)

const is33Mode = computed(() => profile.value.province ? inferProvinceExamMode(profile.value.province) === '综合' : false)
const is312Mode = computed(() => profile.value.province ? inferProvinceExamMode(profile.value.province) === '物理类/历史类' : false)

const availableSubjects33 = computed(() => {
  if (profile.value.province === '浙江') return allSubjects33
  return allSubjects33.filter(s => s !== '技术')
})

const selectedExamSubjects = computed(() => {
  if (is33Mode.value) return selectedSubjects33.value
  if (is312Mode.value) {
    return [
      firstSubject312.value,
      ...secondSubjects312.value,
    ].filter(Boolean)
  }
  if (profile.value.subjectType === '理科') return ['理综']
  if (profile.value.subjectType === '文科') return ['文综']
  return []
})

const scoreSubjectNames = computed(() => [...baseScoreSubjects, ...selectedExamSubjects.value])
const subjectScoreTotal = computed(() => {
  return scoreSubjectNames.value.reduce((total, subject) => {
    const value = Number(profile.value.subjectScores?.[subject])
    return Number.isFinite(value) && value > 0 ? total + value : total
  }, 0)
})

function subjectScoreInput(subject: string) {
  const value = profile.value.subjectScores?.[subject]
  return value ?? ''
}

function setSubjectScore(subject: string, value: string | number) {
  const score = Math.floor(Number(value))
  const nextScores = { ...(profile.value.subjectScores || {}) }
  if (Number.isFinite(score) && score >= 0) {
    nextScores[subject] = score
  } else {
    delete nextScores[subject]
  }
  profile.value.subjectScores = cleanSubjectScores(nextScores)
}

function cleanSubjectScores(source: unknown, allowedSubjects = scoreSubjectNames.value): Record<string, number> {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return {}
  const allowed = new Set(allowedSubjects)
  const result: Record<string, number> = {}
  for (const [subject, rawValue] of Object.entries(source as Record<string, unknown>)) {
    const key = String(subject || '').trim()
    const value = Math.floor(Number(rawValue))
    if (!allowed.has(key) || !Number.isFinite(value) || value < 0 || value > 300) continue
    result[key] = value
  }
  return result
}

const provinceDisplay = computed(() => profile.value.province || '')
const subjectTypeDisplay = computed(() => profile.value.subjectType || '')
const batchDisplay = computed(() => profile.value.rawBatchName || '')
const heightInput = computed({
  get: () => profile.value.heightCm ?? '',
  set: (value: string | number) => {
    const height = Math.floor(Number(value))
    profile.value.heightCm = Number.isFinite(height) && height >= 100 && height <= 230 ? height : null
  },
})

const profileCompletion = computed(() => {
  const checks = [
    !!profile.value.province,
    !!profile.value.subjectType,
    !!profile.value.applicationLevel,
    scoreInputComplete.value,
    !!profile.value.rank,
    is33Mode.value ? selectedSubjects33.value.length === 3 : true,
    is312Mode.value ? !!firstSubject312.value && secondSubjects312.value.length === 2 : true,
  ]
  return Math.round((checks.filter(Boolean).length / checks.length) * 100)
})

const subjectScoresComplete = computed(() => {
  if (scoreSubjectNames.value.length === 0) return false
  return scoreSubjectNames.value.every(subject => {
    const value = profile.value.subjectScores?.[subject]
    return Number.isFinite(Number(value)) && Number(value) >= 0
  })
})

const subjectSetupComplete = computed(() => {
  if (!profile.value.province || !profile.value.subjectType) return false
  if (is33Mode.value) return selectedSubjects33.value.length === 3
  if (is312Mode.value) return !!firstSubject312.value && secondSubjects312.value.length === 2
  return true
})

const completedSubjectScoreTotal = computed(() => {
  return subjectSetupComplete.value && subjectScoresComplete.value ? subjectScoreTotal.value : null
})

const scoreInputComplete = computed(() => {
  if (scoreInputMode.value === 'subject') {
    return completedSubjectScoreTotal.value !== null && completedSubjectScoreTotal.value > 0
  }
  const score = Number(profile.value.score)
  return Number.isFinite(score) && score > 0
})

function syncScoreFromSubjects(notifyRankReset = true) {
  const total = completedSubjectScoreTotal.value
  setProfileScore(total !== null && total > 0 ? total : null, notifyRankReset)
}

function selectScoreInputMode(mode: ScoreInputMode) {
  if (scoreInputMode.value === mode) return
  scoreInputMode.value = mode
  if (mode === 'subject') {
    syncScoreFromSubjects()
  }
}

const subjectSelectionText = computed(() => {
  if (!profileHydrated.value) return '读取中'
  if (is33Mode.value) return selectedSubjects33.value.length ? `${selectedSubjects33.value.length}/3` : '未选'
  if (is312Mode.value) {
    const total = (firstSubject312.value ? 1 : 0) + secondSubjects312.value.length
    return total ? `${total}/3` : '未选'
  }
  return profile.value.subjectType || '未填'
})

const formBriefText = computed(() => {
  if (profileCompletion.value >= 80) return '信息已基本完整，保存后首页和智能推荐会同步使用这些数据。'
  if (!profile.value.province || !profile.value.subjectType) return '先填写省份和科类，这是生成推荐的基础条件。'
  return '继续补充成绩、位次、选科和偏好，推荐列表会更贴近你的目标。'
})

// ---- 选项数据 ----
const regionOptions = ['不限', '华东', '华北', '华南', '华中', '西南', '西北', '东北']
const provinceOptions = [
  '不限',
  '北京', '天津', '上海', '重庆',
  '河北', '山西', '辽宁', '吉林', '黑龙江',
  '江苏', '浙江', '安徽', '福建', '江西', '山东',
  '河南', '湖北', '湖南', '广东', '海南',
  '四川', '贵州', '云南', '陕西', '甘肃', '青海',
  '台湾', '内蒙古', '广西', '西藏', '宁夏', '新疆',
  '香港', '澳门',
]

const graduationPlanOptions = [
  { label: '不限', value: '不限' },
  { label: '国内读研', value: '国内读研' },
  { label: '直接就业', value: '直接就业' },
  { label: '考公考编', value: '考公考编' },
  { label: '专升本', value: '专升本' },
  { label: '出国留学', value: '出国留学' },
]

const priorityStrategyOptions = [
  { label: '不限', value: '', desc: '默认院校优先：先按院校排名分组，再按推荐模式排序' },
  { label: '院校优先', value: '院校优先', desc: '先按院校排名分组，组内按推荐模式（性格/就业/综合）排序' },
  { label: '专业优先', value: '专业优先', desc: '先按目标专业匹配分组，组内按推荐模式（性格/就业/综合）排序' },
]

const tuitionBaseOptions = [
  { label: '不限', value: '不限' },
  { label: '8千以内（公办）', value: '8千以内' },
  { label: '3万以内', value: '3万以内' },
  { label: '不限费用', value: '不限费用' },
]

const tuitionCooperationOptions = [
  { label: '中外合作许可', value: '中外合作许可' },
  { label: '闽台合作许可', value: '闽台合作许可' },
]

const tuitionPreferenceParts = computed(() => String(profile.value.tuitionPreference || '')
  .split('+')
  .map(item => item.trim())
  .filter(Boolean))

const tuitionBaseValue = computed(() => {
  const parts = tuitionPreferenceParts.value
  if (parts.some(item => item.includes('8'))) return '8千以内'
  if (parts.some(item => item.includes('3'))) return '3万以内'
  if (parts.some(item => item.includes('不限费用'))) return '不限费用'
  return '不限'
})

function writeTuitionPreference(base: string, cooperationParts = tuitionPreferenceParts.value) {
  const extras = tuitionCooperationOptions
    .map(item => item.value)
    .filter(value => cooperationParts.includes(value))
  profile.value.tuitionPreference = [base || '不限', ...extras].join('+')
}

function setTuitionBase(base: string) {
  writeTuitionPreference(base)
}

function isTuitionCooperationAllowed(value: string): boolean {
  return tuitionPreferenceParts.value.includes(value)
}

function toggleTuitionCooperation(value: string) {
  const parts = new Set(tuitionPreferenceParts.value.filter(item => item !== tuitionBaseValue.value))
  if (parts.has(value)) {
    parts.delete(value)
  } else {
    parts.add(value)
  }
  writeTuitionPreference(tuitionBaseValue.value, Array.from(parts))
}

const genderOptions = ['男', '女'] as const

const collegePreferenceOptions = ['不限', '985', '211', '双一流', '一本', '公办']

const familyConditionOptions = [
  { label: '不限', value: '不限', desc: '不特别限制，综合考虑所有选项' },
  { label: '条件较差', value: '较差', desc: '优先考虑公办低学费，谨慎选择高成本方案' },
  { label: '普通家庭', value: '普通', desc: '优先考虑性价比，慎选高学费和长学制' },
  { label: '中等家庭', value: '中等', desc: '可以适当考虑中外合作和长学制' },
  { label: '条件较好', value: '较好', desc: '可以追求热爱，不局限于就业' },
]

// ---- 交互方法 ----
function onProvinceConfirm({ selectedOptions }: any) {
  if (selectedOptions?.length > 0) {
    const nextProvince = selectedOptions[0].value
    if (nextProvince !== profile.value.province) {
      profile.value.province = nextProvince
      profile.value.admissionCategory = '普通类'
      profile.value.subjectType = ''
      profile.value.applicationLevel = '本科'
      clearBatchSelection()
      resetSubjectSelection()
    }
  }
  showProvincePicker.value = false
}

function onSubjectTypeConfirm({ selectedOptions }: any) {
  if (selectedOptions?.length > 0) {
    profile.value.subjectType = selectedOptions[0].value
    clearBatchSelection()
    ensureApplicationLevelSelection()
    ensureBatchSelection()
  }
  showSubjectTypePicker.value = false
}

function selectAdmissionCategory(category: AdmissionCategory) {
  if (profile.value.admissionCategory === category) return
  profile.value.admissionCategory = category
  profile.value.subjectType = ''
  profile.value.applicationLevel = '本科'
  clearBatchSelection()
  resetSubjectSelection()
}

function clearBatchSelection() {
  profile.value.batchCategory = ''
  profile.value.rawBatchName = ''
}

function selectApplicationLevel(level: SelectableApplicationLevel) {
  if (profile.value.applicationLevel === level) return
  profile.value.applicationLevel = level
  clearBatchSelection()
  ensureBatchSelection()
}

function ensureApplicationLevelSelection() {
  const levels = applicationLevelOptions.value
  if (levels.length > 0 && !levels.includes(profile.value.applicationLevel)) {
    const firstLevel = levels[0]
    if (firstLevel) profile.value.applicationLevel = firstLevel
  }
}

function ensureBatchSelection() {
  const options = batchOptions.value
  if (options.length === 0) {
    clearBatchSelection()
    return
  }
  const matched = options.find(item => item.rawBatchName === profile.value.rawBatchName)
  const target = matched || options[0]
  if (!target) return
  profile.value.rawBatchName = target.rawBatchName
  profile.value.batchCategory = target.batchCategory
}

function openBatchPicker() {
  if (batchOptions.value.length === 0) return
  showBatchPicker.value = true
}

function onBatchConfirm({ selectedOptions }: any) {
  const selected = selectedOptions?.[0]
  if (selected) {
    profile.value.rawBatchName = selected.rawBatchName || selected.value || ''
    profile.value.batchCategory = selected.batchCategory || ''
  }
  showBatchPicker.value = false
}

function toggleSubject33(subject: string) {
  const arr = selectedSubjects33.value
  if (arr.includes(subject)) {
    selectedSubjects33.value = arr.filter(s => s !== subject)
  } else {
    if (arr.length >= 3) {
      showToast('最多选择3门科目')
      return
    }
    selectedSubjects33.value = [...arr, subject]
  }
}

function toggleSecondSubject(subject: string) {
  const arr = secondSubjects312.value
  if (arr.includes(subject)) {
    secondSubjects312.value = arr.filter(s => s !== subject)
  } else {
    if (arr.length >= 2) {
      showToast('再选科目最多选择2门')
      return
    }
    secondSubjects312.value = [...arr, subject]
  }
}

function toggleRegion(region: string) {
  const arr = profile.value.regionPreference || []
  if (arr.includes(region)) {
    profile.value.regionPreference = arr.filter(r => r !== region)
  } else if (region === '不限') {
    profile.value.regionPreference = ['不限']
  } else {
    profile.value.regionPreference = arr.filter(r => r !== '不限').concat(region)
  }
  profileStore.saveToLocalStorage()
}

function toggleGraduationPlan(plan: string) {
  const arr = profile.value.graduationPlan || []
  if (arr.includes(plan)) {
    profile.value.graduationPlan = arr.filter(p => p !== plan)
  } else if (plan === '不限') {
    profile.value.graduationPlan = ['不限']
  } else {
    profile.value.graduationPlan = arr.filter(p => p !== '不限').concat(plan)
  }
  profileStore.saveToLocalStorage()
}

function toggleCollegePreference(item: string) {
  const arr = profile.value.collegePreference || []
  if (arr.includes(item)) {
    profile.value.collegePreference = arr.filter(p => p !== item)
  } else if (item === '不限') {
    profile.value.collegePreference = ['不限']
  } else {
    profile.value.collegePreference = arr.filter(p => p !== '不限').concat(item)
  }
  profileStore.saveToLocalStorage()
}

function clearColorVisionFlags() {
  profile.value.hasColorBlindness = null
  profile.value.hasColorWeakness = null
}

function resetSubjectSelection() {
  selectedSubjects33.value = []
  firstSubject312.value = ''
  secondSubjects312.value = []
  profile.value.selectedSubjects = []
  profile.value.firstSubject = ''
  profile.value.subjectScores = cleanSubjectScores(profile.value.subjectScores, baseScoreSubjects)
}

function parseSavedSubjects(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && !!item.trim())
  }
  if (typeof value !== 'string' || !value.trim()) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string' && !!item.trim()) : []
  } catch {
    return []
  }
}

function restoreSubjectSelection(subjects: string[], province = profile.value.province, fallbackFirstSubject = '') {
  const normalizedSubjects = subjects.filter(Boolean)
  profile.value.selectedSubjects = normalizedSubjects
  const mode = inferProvinceExamMode(province || '')
  selectedSubjects33.value = []
  firstSubject312.value = ''
  secondSubjects312.value = []

  if (mode === '综合') {
    const available = province === '浙江' ? allSubjects33 : allSubjects33.filter(s => s !== '技术')
    selectedSubjects33.value = normalizedSubjects.filter(s => available.includes(s)).slice(0, 3)
    return
  }

  if (mode === '物理类/历史类') {
    const first = normalizedSubjects.find(s => firstSubjectOptions.includes(s)) || fallbackFirstSubject
    if (first && firstSubjectOptions.includes(first)) firstSubject312.value = first
    profile.value.firstSubject = firstSubject312.value
    secondSubjects312.value = normalizedSubjects.filter(s => secondSubjectOptions.includes(s)).slice(0, 2)
  }
}

function hydrateSubjectsFromLocalProfile() {
  const subjects = parseSavedSubjects(profile.value.selectedSubjects)
  if (subjects.length === 0 && !profile.value.firstSubject) return
  restoreSubjectSelection(subjects, profile.value.province, profile.value.firstSubject)
  profileHydrated.value = true
}

hydrateSubjectsFromLocalProfile()

// ---- 监听省份变化，重置选科状态 ----
watch(() => profile.value.province, () => {
  profile.value.subjectScores = cleanSubjectScores(profile.value.subjectScores)
})

watch([() => profile.value.province, () => profile.value.admissionCategory, subjectTypeOptions], () => {
  if (initializingProfile.value) return
  const options = subjectTypeOptions.value.map(item => item.value)
  if (profile.value.subjectType && !options.includes(profile.value.subjectType)) {
    profile.value.subjectType = ''
    profile.value.applicationLevel = '本科'
    clearBatchSelection()
    resetSubjectSelection()
  }
  ensureApplicationLevelSelection()
  ensureBatchSelection()
})

watch([() => profile.value.subjectType, applicationLevelOptions], () => {
  if (initializingProfile.value) return
  ensureApplicationLevelSelection()
  ensureBatchSelection()
}, { deep: true })

watch([() => profile.value.applicationLevel, batchOptions], () => {
  if (initializingProfile.value) return
  ensureBatchSelection()
}, { deep: true })

// ---- 监听科类变化，重新推导位次 ----
watch(() => profile.value.subjectType, () => {
  profile.value.subjectScores = cleanSubjectScores(profile.value.subjectScores)
  if (scoreInputMode.value === 'subject') syncScoreFromSubjects()
})

watch(scoreSubjectNames, () => {
  if (initializingProfile.value) return
  profile.value.subjectScores = cleanSubjectScores(profile.value.subjectScores)
}, { deep: true })

watch(completedSubjectScoreTotal, () => {
  if (initializingProfile.value) return
  if (scoreInputMode.value !== 'subject') return
  syncScoreFromSubjects()
})

// ---- 保存 ----
async function onSave() {
  if (!profile.value.province) {
    showToast('请选择高考省份')
    return
  }
  if (!profile.value.subjectType) {
    showToast('请选择高考科类')
    return
  }
  if (!profile.value.admissionCategory) {
    showToast('请选择报考类别')
    return
  }
  if (!profile.value.applicationLevel) {
    showToast('请选择报考层次')
    return
  }
  if (batchOptions.value.length > 0 && !profile.value.rawBatchName) {
    showToast('请选择报考批次')
    return
  }

  // 新高考省份必须填写选科
  if (is33Mode.value && selectedSubjects33.value.length < 3) {
    showToast('请选择3门选考科目')
    return
  }
  if (is312Mode.value) {
    if (!firstSubject312.value) {
      showToast('请选择首选科目')
      return
    }
    if (secondSubjects312.value.length < 2) {
      showToast('再选科目需选择2门')
      return
    }
  }
  const subjectScores = scoreInputMode.value === 'subject'
    ? cleanSubjectScores(profile.value.subjectScores)
    : {}
  if (scoreInputMode.value === 'subject') {
    profile.value.subjectScores = subjectScores
    if (!scoreInputComplete.value) {
      showToast('请完整填写各科成绩')
      return
    }
  } else if (!scoreInputComplete.value) {
    showToast('请填写高考总分')
    return
  }

  // 分数和位次至少填一个
  const score = scoreInputMode.value === 'subject'
    ? completedSubjectScoreTotal.value || 0
    : Math.floor(Number(profile.value.score)) || 0
  profile.value.score = score > 0 ? score : null
  const rank = Number(profile.value.rank) || 0
  if (!score && !rank) {
    showToast('请填写高考成绩或高考排名')
    return
  }

  // 组装选科数据
  let subjects: string[] = []
  if (is33Mode.value) {
    subjects = [...selectedSubjects33.value]
  } else if (is312Mode.value) {
    if (firstSubject312.value) subjects.push(firstSubject312.value)
    subjects.push(...secondSubjects312.value)
  }

  // 确定 examMode
  const mode = inferProvinceExamMode(profile.value.province)
  const examMode = mode === '综合' ? '3+3' : mode === '物理类/历史类' ? '3+1+2' : ''
  const localProfileSnapshot = {
    applicationLevel: profile.value.applicationLevel || '本科',
    batchCategory: profile.value.batchCategory || '',
    rawBatchName: profile.value.rawBatchName || '',
    regionPreference: [...(profile.value.regionPreference || [])],
    graduationPlan: [...(profile.value.graduationPlan || [])],
    priorityStrategy: profile.value.priorityStrategy || '',
    targetMajors: [...(profile.value.targetMajors || [])],
    tuitionPreference: profile.value.tuitionPreference || '',
    collegePreference: [...(profile.value.collegePreference || [])],
    requirePostgrad: !!profile.value.requirePostgrad,
    familyCondition: profile.value.familyCondition || '',
  }

  // 同步到后端用户表
  saving.value = true
  try {
    await userStore.updateProfile({
      province: profile.value.province,
      admissionCategory: profile.value.admissionCategory,
      subjectType: profile.value.subjectType,
      score: score || null,
      subjectScores,
      rank: rank || null,
      gender: profile.value.gender || null,
      heightCm: profile.value.heightCm || null,
      hasColorBlindness: profile.value.hasColorBlindness,
      hasColorWeakness: profile.value.hasColorWeakness,
      medicalRestrictionNotes: profile.value.medicalRestrictionNotes || null,
      selectedSubjects: JSON.stringify(subjects),
      examMode,
      firstSubject: firstSubject312.value || undefined,
    })

    restoreSubjectSelection(subjects, profile.value.province, firstSubject312.value)

    // 以后端保存成功为准，再同步到本地缓存，避免推荐页读取到旧/脏数据。
    profileStore.updateProfile({
      province: profile.value.province,
      admissionCategory: profile.value.admissionCategory,
      subjectType: profile.value.subjectType,
      applicationLevel: localProfileSnapshot.applicationLevel,
      batchCategory: localProfileSnapshot.batchCategory,
      rawBatchName: localProfileSnapshot.rawBatchName,
      score: score || null,
      subjectScores,
      rank: rank || null,
      gender: profile.value.gender || '',
      heightCm: profile.value.heightCm || null,
      hasColorBlindness: profile.value.hasColorBlindness,
      hasColorWeakness: profile.value.hasColorWeakness,
      medicalRestrictionNotes: profile.value.medicalRestrictionNotes || '',
      selectedSubjects: subjects,
      firstSubject: firstSubject312.value || '',
      regionPreference: localProfileSnapshot.regionPreference,
      graduationPlan: localProfileSnapshot.graduationPlan,
      priorityStrategy: localProfileSnapshot.priorityStrategy,
      targetMajors: localProfileSnapshot.targetMajors,
      tuitionPreference: localProfileSnapshot.tuitionPreference,
      collegePreference: localProfileSnapshot.collegePreference,
      requirePostgrad: localProfileSnapshot.requirePostgrad,
      familyCondition: localProfileSnapshot.familyCondition,
    })
    try {
      await showConfirmDialog({
        title: '保存成功',
        message: '信息已保存，可以继续完善档案，也可以返回首页查看推荐。',
        confirmButtonText: '返回首页',
        cancelButtonText: '继续填写',
        closeOnClickOverlay: true,
      })
      router.push('/')
    } catch {
      // User chose to keep editing; stay on the current page.
    }
  } catch {
    showFailToast('保存失败')
  } finally {
    saving.value = false
  }
}

// ---- 重置 ----
async function onReset() {
  // 1. 清空本地 profileStore（localStorage）
  profileStore.resetProfile()
  // 2. 清空 userStore.userInfo（内存 + localStorage）
  userStore.userInfo = null
  // 3. 清空选科状态
  selectedSubjects33.value = []
  firstSubject312.value = ''
  secondSubjects312.value = []
  scoreInputMode.value = 'direct'
  profile.value.subjectScores = {}
  profile.value.heightCm = null
  profile.value.hasColorBlindness = null
  profile.value.hasColorWeakness = null
  profile.value.medicalRestrictionNotes = ''
  // 4. 清空 sessionStorage 中的 Holland 测试结果
  sessionStorage.removeItem('hollandResult')
  // 5. 调用后端清空用户的高考资料
  try {
    await userStore.resetProfile()
  } catch {
    // 后端失败时静默处理，本地已清空
  }
  showSuccessToast('已重置')
}

// ---- 初始化：加载数据 ----
onMounted(async () => {
  try {
    const trackRes = await fetch('/api/recommend/admission-tracks', { headers: authHeaders() })
    const trackData = await trackRes.json()
    if (trackData.code === 0 && Array.isArray(trackData.data)) {
      admissionTracks.value = trackData.data
    }
  } catch (e) {
    console.warn('获取报考类别数据失败', e)
  }

  // 加载学科树形数据
  try {
    const treeRes = await fetch('/api/majors/tree', { headers: authHeaders() })
    const treeData = await treeRes.json()
    if (treeData.code === 0) {
      majorTree.value = treeData.data || []
    }
  } catch (e) {
    console.warn('获取学科树数据失败:', e)
  }

  await userStore.fetchProfile()
  const user = userStore.userInfo
  if (!user) {
    profileHydrated.value = true
    return
  }
  initializingProfile.value = true

  // 将用户已有数据回填到 profile store
  profileStore.updateProfile({
    province: user.province || profile.value.province,
    admissionCategory: normalizeAdmissionCategory(user.admissionCategory || profile.value.admissionCategory, user.subjectType || profile.value.subjectType),
    subjectType: user.subjectType || profile.value.subjectType,
    score: user.score ?? profile.value.score,
    subjectScores: user.subjectScores || profile.value.subjectScores || {},
    rank: user.rank ?? profile.value.rank,
    gender: user.gender || profile.value.gender || '',
    heightCm: user.heightCm ?? profile.value.heightCm ?? null,
    hasColorBlindness: user.hasColorBlindness ?? profile.value.hasColorBlindness ?? null,
    hasColorWeakness: user.hasColorWeakness ?? profile.value.hasColorWeakness ?? null,
    medicalRestrictionNotes: user.medicalRestrictionNotes || profile.value.medicalRestrictionNotes || '',
  })

  const savedSubjects = parseSavedSubjects(user.selectedSubjects)
  const fallbackSubjects = savedSubjects.length > 0 ? savedSubjects : parseSavedSubjects(profile.value.selectedSubjects)
  restoreSubjectSelection(fallbackSubjects, user.province || profile.value.province, user.firstSubject || profile.value.firstSubject || '')
  await nextTick()
  ensureApplicationLevelSelection()
  ensureBatchSelection()
  profile.value.subjectScores = cleanSubjectScores(profile.value.subjectScores)
  const subjectTotal = completedSubjectScoreTotal.value
  const currentScore = Number(profile.value.score)
  scoreInputMode.value = subjectTotal !== null
    && subjectTotal > 0
    && (!Number.isFinite(currentScore) || currentScore <= 0 || currentScore === subjectTotal)
    ? 'subject'
    : 'direct'
  if (scoreInputMode.value === 'subject') {
    syncScoreFromSubjects(false)
  }
  initializingProfile.value = false
  profileHydrated.value = true
})
</script>

<style scoped>
.profile-form-page {
  padding-bottom: calc(112px + env(safe-area-inset-bottom));
}

.form-brief {
  margin: 14px 14px 12px;
  padding: 16px;
}

.brief-head {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 14px;
}

.brief-eyebrow {
  color: var(--primary-color);
  font-size: 12px;
  font-weight: 750;
}

.brief-head h1 {
  margin-top: 6px;
  color: var(--text-color);
  font-size: 22px;
  font-weight: 800;
  line-height: 1.25;
}

.brief-head p {
  margin-top: 8px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.completion-pill {
  display: grid;
  min-width: 58px;
  height: 58px;
  flex: 0 0 auto;
  place-items: center;
  color: #fff;
  font-size: 16px;
  font-weight: 800;
  background: #172033;
  border-radius: 16px;
}

.brief-facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
}

.brief-facts div {
  min-width: 0;
  padding: 10px;
  background: #f6f8fc;
  border-radius: 10px;
}

.brief-facts span {
  display: block;
  color: var(--text-muted);
  font-size: 11px;
}

.brief-facts strong {
  display: block;
  margin-top: 6px;
  overflow: hidden;
  color: var(--text-color);
  font-size: 15px;
  font-weight: 800;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.section-card {
  margin-top: 14px;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-color);
  font-size: 16px;
  font-weight: 750;
  line-height: 1.4;
}

.section-title .van-icon {
  color: var(--primary-color);
}

.tag-group-cell {
  padding: 10px 16px 14px;
}

.field-hint {
  margin-bottom: 8px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.45;
}

.tag-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 6px 0 2px;
}

.selectable-tag {
  min-height: 38px;
  padding: 0 14px;
  cursor: pointer;
  user-select: none;
  transition: all 0.15s ease;
}

.selectable-tag :deep(.van-tag__content) {
  line-height: 36px;
}

.selectable-tag:active {
  transform: scale(0.96);
  opacity: 0.78;
}

.selected-tag {
  cursor: pointer;
}

.tag-group :deep(.van-radio-group) {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.tag-radio {
  min-height: 40px;
  margin-right: 0;
  padding: 8px 12px;
  background: #f6f8fc;
  border: 1px solid var(--border-color);
  border-radius: 999px;
}

.bottom-actions {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 100;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  padding: 12px 14px;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-top: 1px solid rgba(23, 32, 51, 0.08);
  box-shadow: 0 -10px 30px rgba(23, 32, 51, 0.08);
  padding-bottom: max(12px, env(safe-area-inset-bottom));
}

.bottom-actions .van-button {
  min-height: 48px;
}

.bottom-actions .van-button + .van-button {
  margin-top: 0 !important;
}

.derived-rank-preview {
  margin: 0 12px 8px;
  padding: 10px 12px;
  color: var(--primary-color);
  font-size: 13px;
  line-height: 1.6;
  background: #eef3ff;
  border-radius: 12px;
}

.derived-rank-preview strong {
  color: var(--danger-color);
  font-weight: 800;
}

.derived-rank-year {
  font-size: 11px;
  color: var(--text-muted);
}

.derived-rank-note {
  color: var(--text-secondary);
  font-size: 12px;
}

.derived-rank-loading {
  color: var(--text-secondary);
  font-size: 12px;
}

.score-mode-group {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 12px;
}

.score-mode-button {
  min-width: 0;
  padding: 11px 10px;
  text-align: left;
  background: #f6f8fc;
  border: 1px solid rgba(23, 32, 51, 0.1);
  border-radius: 10px;
  cursor: pointer;
}

.score-mode-button.active {
  background: #eef3ff;
  border-color: var(--primary-color);
  box-shadow: 0 0 0 1px rgba(36, 84, 214, 0.1);
}

.score-mode-button span {
  display: block;
  color: var(--text-color);
  font-size: 14px;
  font-weight: 750;
  line-height: 1.35;
}

.score-mode-button em {
  display: block;
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 12px;
  font-style: normal;
  line-height: 1.4;
}

.score-mode-panel {
  margin-top: 2px;
}

.subject-score-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 2px 0 10px;
}

.subject-score-field {
  overflow: hidden;
  padding: 0 10px;
  background: #f6f8fc;
  border: 1px solid rgba(23, 32, 51, 0.08);
  border-radius: 10px;
}

.subject-score-field :deep(.van-field__label) {
  width: 44px;
  margin-right: 6px;
  color: var(--text-color);
  font-weight: 700;
}

.score-total-card {
  display: grid;
  grid-template-columns: auto auto 1fr;
  gap: 8px;
  align-items: baseline;
  padding: 10px 12px;
  color: var(--text-secondary);
  background: #eef3ff;
  border-radius: 12px;
}

.score-total-card span {
  color: var(--text-color);
  font-weight: 700;
}

.score-total-card strong {
  color: var(--danger-color);
  font-size: 20px;
  font-weight: 850;
}

.score-total-card strong.pending {
  color: var(--text-secondary);
  font-size: 15px;
}

.score-total-card em {
  justify-self: end;
  font-size: 12px;
  font-style: normal;
}

.rank-important-hint {
  margin: -2px 16px 10px;
  padding: 10px 12px;
  color: #7a4a00;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.5;
  background: #fff6dd;
  border: 1px solid #f1d48a;
  border-radius: 10px;
}

.section-card :deep(.van-cell__title) {
  font-weight: 650;
}

.section-card :deep(.van-field__label) {
  font-weight: 650;
}

@media (max-width: 350px) {
  .brief-head {
    flex-direction: column;
  }

  .completion-pill {
    width: 100%;
    height: 44px;
  }

  .brief-facts {
    grid-template-columns: 1fr;
  }

  .score-mode-group {
    grid-template-columns: 1fr;
  }

  .subject-score-grid {
    grid-template-columns: 1fr;
  }

  .score-total-card {
    grid-template-columns: 1fr auto;
  }

  .score-total-card em {
    grid-column: 1 / -1;
    justify-self: start;
  }
}

.score-direct-hint {
  margin-top: 6px;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.5;
}
</style>
