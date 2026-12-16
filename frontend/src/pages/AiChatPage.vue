<template>
  <div class="chat-container">
    <van-nav-bar title="AI 志愿顾问" left-arrow @click-left="$router.back()" class="chat-nav" />

    <!-- 考生信息提示 -->
    <div v-if="context.province" class="context-bar">
      <span class="context-tag">
        <van-icon name="location-o" size="14" />
        {{ context.province }}
      </span>
      <span class="context-tag">
        <van-icon name="label-o" size="14" />
        {{ context.subjectType || '未选科类' }}
      </span>
      <span v-if="context.gender" class="context-tag">
        <van-icon name="contact-o" size="14" />
        {{ context.gender }}
      </span>
      <span class="context-tag">
        <van-icon name="bar-chart-o" size="14" />
        位次 {{ context.rank || '--' }}
      </span>
    </div>

    <section class="volunteer-context-panel">
      <div class="volunteer-context-top">
        <div>
          <div class="context-panel-title">志愿表上下文</div>
          <div class="context-panel-subtitle">
            {{ selectedTableDetail ? `${selectedTableDetail.province}${selectedTableDetail.subjectType} · ${selectedTableDetail.volunteerTable?.entries?.length || 0}个志愿` : '未加载志愿表' }}
          </div>
        </div>
        <van-button size="small" plain type="primary" icon="records-o" @click="openTablePicker">
          {{ selectedTableDetail ? '更换' : '加载' }}
        </van-button>
      </div>
      <div v-if="hasReferencedVolunteerContext" class="referenced-volunteer">
        <div class="referenced-head">
          <div>
            <span class="referenced-kicker">已引用到专家上下文</span>
            <strong>已引用 {{ referencedVolunteerCount }} 个重点项目</strong>
            <p class="referenced-summary">AI 专家能看到整张志愿表，但会优先围绕你引用的学校和专业回答。</p>
          </div>
          <van-button size="mini" plain icon="cross" @click="clearReferencedVolunteers">移除</van-button>
        </div>
        <div class="referenced-list">
          <span
            v-for="title in referencedVolunteerTitles"
            :key="title"
            class="referenced-chip"
          >
            {{ title }}
          </span>
        </div>
      </div>
      <div v-else-if="selectedTableDetail" class="table-context-hint">
        AI 专家已能看到整张志愿表，可继续选择最多 5 个重点项目让它优先分析。
      </div>
    </section>

    <!-- 消息列表 -->
    <div class="message-list" ref="messageListRef">
      <!-- 欢迎消息 -->
      <div v-if="messages.length === 0" class="welcome-container">
        <div class="welcome-card">
          <div class="welcome-icon">
            <van-icon name="chat-o" size="30" />
          </div>
          <div class="welcome-title">AI 志愿顾问</div>
          <div class="welcome-desc">
            可以围绕院校层次、专业取舍和志愿风险继续追问。
          </div>
          <div class="welcome-suggestions">
            <button
              v-for="(item, index) in defaultSuggestions"
              :key="index"
              type="button"
              class="suggestion-tag"
              @click="sendMessage(item)"
            >
              {{ item }}
            </button>
          </div>
        </div>
      </div>

      <!-- 消息气泡 -->
      <div
        v-for="(msg, index) in visibleMessages"
        :key="index"
        class="message-wrapper"
        :class="msg.role === 'user' ? 'user-wrapper' : 'assistant-wrapper'"
      >
        <!-- AI头像 -->
        <div v-if="msg.role === 'assistant'" class="avatar ai-avatar">AI</div>

        <div class="message-content">
          <!-- 消息气泡 -->
          <div
            class="message-bubble"
            :class="msg.role === 'user' ? 'user-bubble' : 'ai-bubble'"
          >
            <div class="message-text" v-html="formatMessage(msg.content)"></div>
          </div>

          <!-- 建议追问 -->
          <div
            v-if="msg.role === 'assistant' && msg.suggestions && msg.suggestions.length > 0 && index === visibleMessages.length - 1"
            class="suggestions-container"
          >
            <div class="suggestions-title">你可能还想问：</div>
            <div class="suggestions-list">
              <span
                v-for="(suggestion, sIndex) in msg.suggestions"
                :key="sIndex"
                class="suggestion-tag"
                @click="sendMessage(suggestion)"
              >
                {{ suggestion }}
              </span>
            </div>
          </div>
        </div>

        <!-- 用户头像 -->
        <div v-if="msg.role === 'user'" class="avatar user-avatar">我</div>
      </div>

      <!-- 加载状态 -->
      <div v-if="loading && !hasStreamingAssistantContent" class="message-wrapper assistant-wrapper">
        <div class="avatar ai-avatar">AI</div>
        <div class="message-bubble ai-bubble">
          <div class="typing-indicator">
            <span></span>
            <span></span>
            <span></span>
          </div>
        </div>
      </div>
    </div>

    <!-- 输入区域 -->
    <div class="input-area">
      <div class="input-wrapper">
        <input
          v-model="inputMessage"
          class="message-input"
          placeholder="输入你的问题..."
          @keyup.enter="sendMessage()"
          :disabled="loading"
        />
        <button
          type="button"
          class="send-btn"
          :class="{ active: inputMessage.trim() }"
          @click="sendMessage()"
          :disabled="loading || !inputMessage.trim()"
          aria-label="发送消息"
        >
          <van-icon name="guide-o" size="20" />
        </button>
      </div>
    </div>

    <van-popup v-model:show="showTablePicker" position="bottom" round closeable class="table-picker-popup">
      <div class="table-picker">
        <div class="picker-head">
          <div>
            <h3>{{ selectedTableDetail ? '引用志愿' : '选择志愿表' }}</h3>
            <p>{{ selectedTableDetail ? `最多引用5个重点项目，已引用${referencedVolunteerCount}个` : '从已保存的志愿表中选择一份' }}</p>
          </div>
          <div v-if="selectedTableDetail" class="picker-actions">
            <van-button size="small" plain icon="arrow-left" @click="selectedTableDetail = null">返回</van-button>
            <van-button size="small" type="primary" plain @click="showTablePicker = false">完成</van-button>
          </div>
        </div>

        <div v-if="tablesLoading || tableDetailLoading" class="picker-loading">
          <van-loading size="28px" vertical>加载中...</van-loading>
        </div>

        <div v-else-if="!selectedTableDetail" class="saved-table-list">
          <van-empty v-if="volunteerTables.length === 0" description="暂无保存的志愿表" image="search" />
          <button
            v-for="table in volunteerTables"
            :key="table.id"
            type="button"
            class="saved-table-option"
            @click="loadVolunteerTable(table.id)"
          >
            <span class="table-option-main">
              <strong>{{ table.province || '省份未填' }}志愿表</strong>
              <small>{{ table.subjectType || '科类未填' }} · 位次{{ formatRank(table.rank) }} · {{ table.entriesCount }}个志愿</small>
              <em>{{ formatDate(table.createdAt) }}</em>
            </span>
            <van-icon name="arrow" />
          </button>
        </div>

        <div v-else class="entry-picker">
          <div class="loaded-table-summary">
            <strong>{{ selectedTableDetail.province }}志愿表</strong>
            <span>{{ selectedTableDetail.volunteerTable?.summary || '已加载整表摘要' }}</span>
          </div>
          <div class="probability-guide chat-probability-guide">
            <span><strong>综合上岸率</strong>看常规录取机会，<strong>最严年概率</strong>看历史最难年份下的风险底线。</span>
          </div>
          <div
            v-for="entry in selectedTableDetail.volunteerTable?.entries || []"
            :key="entry.order"
            class="volunteer-entry-card"
          >
            <button
              type="button"
              class="volunteer-entry-option"
              :class="{ active: isVolunteerReferenced(entry) }"
              @click="toggleReferencedVolunteer(entry)"
            >
              <span class="entry-order">{{ entry.order }}</span>
              <span class="entry-main">
                <strong>{{ entry.collegeName }}</strong>
                <small>{{ entry.majors?.join('、') || '专业未填' }}</small>
                <em>
                  {{ entry.type }} · 位次{{ formatRank(entry.avgRank) }}
                </em>
                <span v-if="entry.admissionProbability !== undefined || entry.strictestAdmissionProbability !== undefined" class="entry-probability-pair">
                  <span v-if="entry.admissionProbability !== undefined" class="entry-prob comprehensive">综合{{ entry.admissionProbability }}%</span>
                  <span v-if="entry.strictestAdmissionProbability !== undefined" class="entry-prob strictest">最严{{ entry.strictestAdmissionProbability }}%</span>
                </span>
              </span>
              <span class="entry-action">{{ isVolunteerReferenced(entry) ? '已引用' : '引用' }}</span>
            </button>
            <div v-if="getEntryMajorOptions(entry).length" class="entry-major-options">
              <button
                v-for="major in getEntryMajorOptions(entry)"
                :key="`${entry.order}-${major}`"
                type="button"
                class="major-reference-chip"
                :class="{ active: isMajorReferenced(entry, major) }"
                @click="toggleReferencedMajor(entry, major)"
              >
                {{ major }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import { showToast } from 'vant'
import { expertChat, expertChatStream, getVolunteerTable, getVolunteerTables } from '@/services/ai.service'
import type {
  ChatMessage,
  MajorDetail,
  RecommendationParam,
  SavedVolunteerTableDetail,
  VolunteerEntry,
  VolunteerTableSummary,
} from '@/types/ai.type'
import { useProfileStore } from '@/stores/profile.store'
import { useUserStore } from '@/stores/user.store'

const route = useRoute()
const profileStore = useProfileStore()
const userStore = useUserStore()

const messages = ref<ChatMessage[]>([])
const inputMessage = ref('')
const loading = ref(false)
const sessionId = ref('')
const messageListRef = ref<HTMLElement | null>(null)

const visibleMessages = computed(() => messages.value.filter((msg) => {
  if (msg.role !== 'assistant') return true
  return Boolean(msg.content.trim() || msg.suggestions?.length)
}))

const hasStreamingAssistantContent = computed(() => {
  const lastMessage = messages.value[messages.value.length - 1]
  return lastMessage?.role === 'assistant' && Boolean(lastMessage.content.trim())
})

const context = reactive({
  province: (route.query.province as string) || '',
  subjectType: (route.query.subjectType as string) || '',
  rank: (route.query.rank as string) || '',
  score: (route.query.score as string) || '',
  applicationLevel: (route.query.applicationLevel as string) || '',
  batchCategory: (route.query.batchCategory as string) || 'regular',
  gender: (route.query.gender as string) || '',
  // New fields for volunteer-table context
  recommendations: [] as Array<{
    collegeName: string;
    majorName: string;
    riskLevel?: string;
    avgRank?: number;
    avgScore?: number;
    minRank?: number;
    minScore?: number;
    majorGroup?: string;
    majorGroupName?: string;
    majorGroupMajors?: string[];
    rawBatchName?: string | null;
    batchCategory?: string | null;
    genderRequirement?: string | null;
    admissionRemark?: string | null;
    advisoryNote?: string | null;
    heightRequirement?: string | null;
    colorVisionRequirement?: string | null;
    physicalExamTip?: string | null;
  }>,
  volunteerTableSummary: '' as string,
  volunteerTableContext: '' as string,
  referencedVolunteerContext: '' as string,
  reportMode: '' as string,
})

function parsePositiveNumber(value: unknown): number | undefined {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

function normalizeSubjectScores(value: unknown): Record<string, number> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const result: Record<string, number> = {}
  for (const [subject, rawValue] of Object.entries(value as Record<string, unknown>)) {
    const key = String(subject || '').trim()
    const score = Math.floor(Number(rawValue))
    if (!key || !Number.isFinite(score) || score < 0 || score > 300) continue
    result[key] = score
  }
  return Object.keys(result).length ? result : undefined
}

function applyProfileFallback() {
  const ps = profileStore.profile
  if (!context.province && ps.province) context.province = ps.province
  if (!context.subjectType && ps.subjectType) context.subjectType = ps.subjectType
  if (!context.applicationLevel && ps.applicationLevel) context.applicationLevel = ps.applicationLevel
  if (!context.batchCategory) context.batchCategory = 'regular'
  if (!context.gender && ps.gender) context.gender = ps.gender
  if (!context.rank && ps.rank) context.rank = String(ps.rank)
  if (!context.score && ps.score) context.score = String(ps.score)
}

function buildExpertChatContext() {
  const ps = profileStore.profile
  return {
    province: context.province || ps.province || '',
    subjectType: context.subjectType || ps.subjectType || '',
    applicationLevel: context.applicationLevel || ps.applicationLevel || '本科',
    batchCategory: context.batchCategory || 'regular',
    gender: context.gender || ps.gender || undefined,
    heightCm: ps.heightCm ?? null,
    hasColorBlindness: ps.hasColorBlindness ?? null,
    hasColorWeakness: ps.hasColorWeakness ?? null,
    medicalRestrictionNotes: ps.medicalRestrictionNotes || null,
    rank: parsePositiveNumber(context.rank) ?? parsePositiveNumber(ps.rank),
    score: parsePositiveNumber(context.score) ?? parsePositiveNumber(ps.score),
    subjectScores: normalizeSubjectScores(ps.subjectScores),
    familyCondition: ps.familyCondition && ps.familyCondition !== '不限' ? ps.familyCondition : undefined,
    targetMajors: ps.targetMajors?.length ? ps.targetMajors : undefined,
    regionPreference: ps.regionPreference?.length ? ps.regionPreference : undefined,
    reportMode: context.reportMode || undefined,
    volunteerTableSummary: context.volunteerTableSummary || undefined,
  }
}

const showTablePicker = ref(false)
const tablesLoading = ref(false)
const tableDetailLoading = ref(false)
const volunteerTables = ref<VolunteerTableSummary[]>([])
const selectedTableDetail = ref<SavedVolunteerTableDetail | null>(null)
const selectedVolunteers = ref<VolunteerEntry[]>([])
interface ReferencedMajor {
  entryOrder: number
  collegeName: string
  majorName: string
}

const selectedMajors = ref<ReferencedMajor[]>([])
const MAX_REFERENCED_VOLUNTEERS = 5
const MAX_CHAT_RECOMMENDATIONS = 5
const MAX_TABLE_CONTEXT_ENTRIES = 30

function clipText(value: unknown, maxLength: number): string {
  const text = String(value || '').trim()
  if (!text) return ''
  return text.length > maxLength ? `${text.slice(0, maxLength)}\n...` : text
}

function clipOneLine(value: unknown, maxLength: number): string {
  return clipText(value, maxLength).replace(/\s+/g, ' ').trim()
}

function summarizeList(items: string[] | undefined, maxItems: number): string {
  const list = (items || []).filter(Boolean)
  if (list.length <= maxItems) return list.join('、')
  return `${list.slice(0, maxItems).join('、')}等${list.length}个`
}

function normalizeMajorDetails(values: unknown, maxItems = 30): MajorDetail[] | undefined {
  if (!Array.isArray(values)) return undefined
  const result: MajorDetail[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const item = value && typeof value === 'object' ? value as Record<string, unknown> : null
    const majorName = clipOneLine(item?.majorName, 80)
    if (!item || !majorName || seen.has(majorName)) continue
    seen.add(majorName)
    result.push({
      majorName,
      majorId: parsePositiveNumber(item.majorId),
      majorDesc: clipOneLine(item.majorDesc, 300) || undefined,
      majorCategory: clipOneLine(item.majorCategory, 80) || undefined,
      majorDegree: clipOneLine(item.majorDegree, 80) || undefined,
      averageSalary: parsePositiveNumber(item.averageSalary),
      employmentRate: parsePositiveNumber(item.employmentRate),
    })
    if (result.length >= maxItems) break
  }
  return result.length ? result : undefined
}

function primaryEntryMajor(entry: VolunteerEntry): string {
  return Array.isArray(entry.majors) ? String(entry.majors[0] || '').trim() : ''
}

function entryMajorDetail(entry: VolunteerEntry, majorName = primaryEntryMajor(entry)): MajorDetail | undefined {
  const details = normalizeMajorDetails(entry.majorDetails, 30) || []
  return details.find(detail => detail.majorName === majorName)
    || details.find(detail => detail.majorName === primaryEntryMajor(entry))
    || details[0]
}

function entryMajorDesc(entry: VolunteerEntry, majorName?: string): string {
  return clipOneLine(entryMajorDetail(entry, majorName)?.majorDesc || entry.majorDesc, 180)
}

function entryMajorCategory(entry: VolunteerEntry, majorName?: string): string {
  return clipOneLine(entryMajorDetail(entry, majorName)?.majorCategory || entry.majorCategory, 80)
}

function entryMajorDegree(entry: VolunteerEntry, majorName?: string): string {
  return clipOneLine(entryMajorDetail(entry, majorName)?.majorDegree || entry.majorDegree, 80)
}

function entryAverageSalary(entry: VolunteerEntry, majorName?: string): number | undefined {
  return parsePositiveNumber(entryMajorDetail(entry, majorName)?.averageSalary ?? entry.averageSalary)
}

function entryEmploymentRate(entry: VolunteerEntry, majorName?: string): number | undefined {
  return parsePositiveNumber(entryMajorDetail(entry, majorName)?.employmentRate ?? entry.employmentRate)
}

function formatEntryMetadataValue(value: unknown, maxLength = 220): string {
  if (value === undefined || value === null || value === '') return ''
  if (Array.isArray(value)) return clipOneLine(value.filter(Boolean).join('、'), maxLength)
  if (typeof value === 'object') {
    const text = Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}:${Array.isArray(item) ? item.filter(Boolean).join('、') : String(item ?? '')}`)
      .filter(item => !item.endsWith(':'))
      .join('；')
    return clipOneLine(text, maxLength)
  }
  return clipOneLine(value, maxLength)
}

function buildEntryMetadataLines(entry: VolunteerEntry): string[] {
  return [
    entry.decision ? `- 入表决策：${entry.decision}` : '',
    entry.source ? `- 入表来源：${entry.source}` : '',
    typeof entry.selectedByUser === 'boolean' ? `- 是否用户手选：${entry.selectedByUser ? '是' : '否'}` : '',
    entry.selectionBasis ? `- 入表依据：${formatEntryMetadataValue(entry.selectionBasis, 260)}` : '',
    entry.riskWarnings?.length ? `- 风险提示：${entry.riskWarnings.join('；')}` : '',
    entry.refillReason ? `- 补位原因：${entry.refillReason}` : '',
    entry.relaxationUsed ? `- 补位放宽项：${entry.relaxationUsed}` : '',
    entry.refillWarning ? `- 补位复核提示：${entry.refillWarning}` : '',
    entry.refillSource ? `- 补位来源：${entry.refillSource}` : '',
  ].filter(Boolean)
}

function buildEntryMetadataPieces(entry: VolunteerEntry): string[] {
  return [
    entry.decision ? `decision=${entry.decision}` : '',
    entry.source ? `source=${entry.source}` : '',
    entry.selectionBasis ? `selectionBasis=${formatEntryMetadataValue(entry.selectionBasis, 160)}` : '',
    entry.riskWarnings?.length ? `riskWarnings=${entry.riskWarnings.slice(0, 4).join('、')}` : '',
    entry.refillReason ? `refillReason=${entry.refillReason}` : '',
    entry.relaxationUsed ? `relaxationUsed=${entry.relaxationUsed}` : '',
    entry.refillWarning ? `refillWarning=${entry.refillWarning}` : '',
    entry.refillSource ? `refillSource=${entry.refillSource}` : '',
  ].filter(Boolean)
}

function entryMetadataPayload(entry: VolunteerEntry): Record<string, unknown> {
  return {
    source: entry.source,
    selectionBasis: entry.selectionBasis,
    decision: entry.decision,
    riskWarnings: entry.riskWarnings,
    selectedByUser: entry.selectedByUser,
    refillSource: entry.refillSource,
    refillReason: entry.refillReason,
    relaxationUsed: entry.relaxationUsed,
    refillWarning: entry.refillWarning,
  }
}

const defaultSuggestions = computed(() => {
  if (selectedVolunteers.value.length > 0 || context.referencedVolunteerContext) {
    return [
      '这几个学校怎么排序？',
      '哪些学校值得保留？',
      '这几个志愿有没有退档风险？',
      '用张雪峰风格直接给我结论'
    ]
  }
  return [
    '你是谁？',
    '哪些专业就业前景好？',
    '普通家庭应该选什么专业？',
    '计算机和金融哪个好？'
  ]
})

const hasReferencedVolunteerContext = computed(() => {
  return selectedVolunteers.value.length > 0 || selectedMajors.value.length > 0 || Boolean(context.referencedVolunteerContext)
})

const referencedVolunteerCount = computed(() => {
  if (selectedVolunteers.value.length > 0 || selectedMajors.value.length > 0) {
    return selectedVolunteers.value.length + selectedMajors.value.length
  }
  return context.referencedVolunteerContext ? 1 : 0
})

const referencedVolunteerTitles = computed(() => {
  if (selectedVolunteers.value.length === 0 && selectedMajors.value.length === 0) {
    return context.referencedVolunteerContext ? ['已引用志愿详情'] : []
  }
  return [
    ...selectedVolunteers.value.map((entry) => `第${entry.order}志愿 ${entry.collegeName}`),
    ...selectedMajors.value.map((item) => `第${item.entryOrder}志愿 ${item.collegeName} · ${item.majorName}`),
  ]
})

const formatMessage = (content: string): string => {
  // 简单的Markdown格式化
  return content
    // 移除AI生成的分隔线标记
    .replace(/^---+$/gm, '')
    // 加粗
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    // 斜体
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    // 换行
    .replace(/\n/g, '<br>')
}


const SCORE_PROFILE_ACCESS_REQUIRED = 'SCORE_PROFILE_ACCESS_REQUIRED'

const normalizeErrorText = (value: unknown): string => {
  if (Array.isArray(value)) return normalizeErrorText(value[0])
  return typeof value === 'string' ? value.trim() : ''
}

const isScoreProfileAccessError = (error: any): boolean => {
  const data = error?.data || {}
  const code = data.code || error?.code
  const message = normalizeErrorText(data.message) || normalizeErrorText(error?.apiMessage) || normalizeErrorText(error?.message)
  return code === SCORE_PROFILE_ACCESS_REQUIRED || message.includes('无法通过授权') || message.includes('成绩没有购买')
}

const buildScoreProfileAccessMessage = (error: any): string => {
  const data = error?.data || {}
  const backendMessage = normalizeErrorText(data.message) || normalizeErrorText(error?.apiMessage) || normalizeErrorText(error?.message)
  const lead = backendMessage || '你当前的成绩档案没有购买授权，AI 专家功能没有权限使用。'
  return `${lead}

智能推荐可以免费使用；AI 专家咨询需要购买当前成绩档案授权。
<a class="chat-pay-link" href="/billing">前往订单与授权</a>`
}

const scrollToBottom = () => {
  nextTick(() => {
    if (messageListRef.value) {
      messageListRef.value.scrollTop = messageListRef.value.scrollHeight
    }
  })
}

function formatDate(dateStr?: string): string {
  if (!dateStr) return '时间未知'
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return dateStr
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

function formatAdjustment(value: boolean | null | undefined): string {
  if (value === true) return '建议服从调剂'
  if (value === false) return '可不服从调剂'
  return '不适用'
}

function compactEntryLine(entry: VolunteerEntry): string {
  const pieces = [
    `${entry.order}. [${entry.type}] ${entry.collegeName}`,
    entry.majorGroup ? `专业组${entry.majorGroup}` : '',
    entry.groupName || '',
    `专业：${summarizeList(entry.majors, 6) || '未填'}`,
    entry.avgScore ? `参考分${entry.avgScore}` : '',
    entry.avgRank ? `参考位次${entry.avgRank}` : '',
    entry.admissionProbability ? `综合上岸率${entry.admissionProbability}%` : '',
    entry.strictestAdmissionProbability ? `最严年${entry.strictestAdmissionProbability}%` : '',
    ...buildEntryMetadataPieces(entry),
  ].filter(Boolean)
  return pieces.join('；')
}

function buildTableContext(detail: SavedVolunteerTableDetail): string {
  const table = detail.volunteerTable
  if (!table) return ''

  const lines = [
    '## 已加载的保存志愿表',
    `- 保存编号：${detail.id}`,
    `- 保存时间：${formatDate(detail.createdAt)}`,
    `- 考生：${detail.province}${detail.subjectType}，位次${formatRank(detail.rank)}${detail.score ? `，分数${detail.score}` : ''}`,
    detail.subjectScores ? `- 各科成绩：${Object.entries(detail.subjectScores).map(([subject, score]) => `${subject}${score}分`).join('、')}` : '',
    `- 志愿模式：${table.policy?.mode || '未知'}，计划志愿数${table.policy?.volunteers || table.entries?.length || 0}，每志愿专业数${table.policy?.majorsPerVolunteer || '-'}`,
    `- 分配：冲${table.allocation?.rush ?? 0}、稳${table.allocation?.stable ?? 0}、保${table.allocation?.safe ?? 0}`,
    table.summary ? `- 填报策略：${table.summary}` : '',
    table.warnings?.length ? `- 风险提示：${table.warnings.join('；')}` : '',
    '',
    '### 志愿列表摘要',
    ...(table.entries || []).slice(0, MAX_TABLE_CONTEXT_ENTRIES).map(compactEntryLine),
    (table.entries || []).length > MAX_TABLE_CONTEXT_ENTRIES
      ? `- 其余${(table.entries || []).length - MAX_TABLE_CONTEXT_ENTRIES}条志愿已省略；如需单条分析，请先引用该志愿。`
      : '',
  ].filter((line) => line !== '')

  return lines.join('\n')
}

function buildVolunteerDetailContext(entry: VolunteerEntry, detail: SavedVolunteerTableDetail, index: number): string {
  const table = detail.volunteerTable
  const labels = [
    entry.is985 ? '985' : '',
    entry.is211 ? '211' : '',
    entry.isDoubleFirstClass ? '双一流' : '',
    entry.collegeNature || '',
    entry.collegeLevel || '',
  ].filter(Boolean).join('、') || '无特殊标签'

  const readable = [
    `## 重点引用志愿 ${index + 1}`,
    `- 志愿序号：第${entry.order}志愿`,
    `- 风险层级：${entry.type}`,
    `- 院校：${entry.collegeName}`,
    `- 院校标签：${labels}`,
    entry.collegeCity ? `- 城市：${entry.collegeCity}` : '',
    entry.majorGroup ? `- 专业组：${entry.majorGroup}${entry.groupName ? `（${entry.groupName}）` : ''}` : '',
    `- 填报专业：${summarizeList(entry.majors, 8) || '未填'}`,
    entry.allGroupMajors?.length ? `- 同组全部专业：${summarizeList(entry.allGroupMajors, 20)}` : '',
    `- 是否服从调剂：${formatAdjustment(entry.adjustment)}`,
    entry.avgScore ? `- 参考分数：${entry.avgScore}` : '',
    entry.avgRank ? `- 参考位次：${entry.avgRank}` : '',
    entry.admissionProbability ? `- 综合上岸率：${entry.admissionProbability}%` : '',
    entry.strictestAdmissionProbability ? `- 最严年概率：${entry.strictestAdmissionProbability}%` : '',
    entryMajorCategory(entry) ? `- 专业类：${entryMajorCategory(entry)}` : '',
    entryMajorDegree(entry) ? `- 学位类型：${entryMajorDegree(entry)}` : '',
    entryEmploymentRate(entry) ? `- 就业率：${entryEmploymentRate(entry)}%` : '',
    entryAverageSalary(entry) ? `- 平均薪资：${entryAverageSalary(entry)}元/月` : '',
    entry.postgradRate ? `- 保研率：${entry.postgradRate}%` : '',
    entry.advisoryNote ? `- 建议提示：${clipOneLine(entry.advisoryNote, 180)}` : '',
    entry.heightRequirement ? `- 身高/体格：${clipOneLine(entry.heightRequirement, 180)}` : '',
    entry.colorVisionRequirement ? `- 色觉要求：${clipOneLine(entry.colorVisionRequirement, 180)}` : '',
    entry.physicalExamTip ? `- 体检提示：${clipOneLine(entry.physicalExamTip, 180)}` : '',
    entry.admissionRemark ? `- 原始备注：${clipOneLine(entry.admissionRemark, 180)}` : '',
    entry.collegeDesc ? `- 院校简介：${clipOneLine(entry.collegeDesc, 180)}` : '',
    entryMajorDesc(entry) ? `- 专业简介：${entryMajorDesc(entry)}` : '',
    ...buildEntryMetadataLines(entry),
    table?.summary ? `- 所在志愿表策略：${table.summary}` : '',
  ].filter((line) => line !== '')

  return readable.join('\n')
}

function getEntryMajorOptions(entry: VolunteerEntry): string[] {
  return Array.from(new Set([...(entry.majors || []), ...(entry.allGroupMajors || [])].filter(Boolean)))
}

function findEntryByOrder(order: number): VolunteerEntry | undefined {
  return selectedTableDetail.value?.volunteerTable?.entries?.find((entry) => entry.order === order)
}

function majorKey(entry: VolunteerEntry, majorName: string): string {
  return `${entry.order}::${majorName}`
}

function referencedMajorKey(item: ReferencedMajor): string {
  return `${item.entryOrder}::${item.majorName}`
}

function buildMajorDetailContext(item: ReferencedMajor, detail: SavedVolunteerTableDetail, index: number): string {
  const entry = findEntryByOrder(item.entryOrder)
  if (!entry) return ''

  const isFilledMajor = (entry.majors || []).includes(item.majorName)
  const lines = [
    `## 重点引用专业 ${index + 1}`,
    `- 所属志愿：第${entry.order}志愿`,
    `- 院校：${entry.collegeName}`,
    entry.majorGroup ? `- 专业组：${entry.majorGroup}${entry.groupName ? `（${entry.groupName}）` : ''}` : '',
    `- 引用专业：${item.majorName}`,
    `- 专业来源：${isFilledMajor ? '已填报专业' : '专业组内专业'}`,
    `- 志愿风险层级：${entry.type}`,
    `- 是否服从调剂：${formatAdjustment(entry.adjustment)}`,
    entry.avgScore ? `- 参考分数：${entry.avgScore}` : '',
    entry.avgRank ? `- 参考位次：${entry.avgRank}` : '',
    entry.admissionProbability ? `- 综合上岸率：${entry.admissionProbability}%` : '',
    entry.strictestAdmissionProbability ? `- 最严年概率：${entry.strictestAdmissionProbability}%` : '',
    entryMajorCategory(entry, item.majorName) ? `- 专业类：${entryMajorCategory(entry, item.majorName)}` : '',
    entryMajorDegree(entry, item.majorName) ? `- 学位类型：${entryMajorDegree(entry, item.majorName)}` : '',
    entryEmploymentRate(entry, item.majorName) ? `- 就业率：${entryEmploymentRate(entry, item.majorName)}%` : '',
    entryAverageSalary(entry, item.majorName) ? `- 平均薪资：${entryAverageSalary(entry, item.majorName)}元/月` : '',
    entry.postgradRate ? `- 保研率：${entry.postgradRate}%` : '',
    entry.allGroupMajors?.length ? `- 同组全部专业：${summarizeList(entry.allGroupMajors, 20)}` : '',
    entry.advisoryNote ? `- 建议提示：${clipOneLine(entry.advisoryNote, 180)}` : '',
    entry.heightRequirement ? `- 身高/体格：${clipOneLine(entry.heightRequirement, 180)}` : '',
    entry.colorVisionRequirement ? `- 色觉要求：${clipOneLine(entry.colorVisionRequirement, 180)}` : '',
    entry.physicalExamTip ? `- 体检提示：${clipOneLine(entry.physicalExamTip, 180)}` : '',
    entry.admissionRemark ? `- 原始备注：${clipOneLine(entry.admissionRemark, 180)}` : '',
    entry.collegeDesc ? `- 院校简介：${clipOneLine(entry.collegeDesc, 180)}` : '',
    entryMajorDesc(entry, item.majorName) ? `- 专业简介：${entryMajorDesc(entry, item.majorName)}` : '',
    ...buildEntryMetadataLines(entry),
    detail.volunteerTable?.summary ? `- 所在志愿表策略：${detail.volunteerTable.summary}` : '',
  ].filter((line) => line !== '')

  return lines.join('\n')
}

function recommendationFromVolunteer(entry: VolunteerEntry): RecommendationParam {
  return {
    collegeName: entry.collegeName,
    majorName: entry.majors?.[0] || entry.groupName || entry.majorGroup || '',
    riskLevel: entry.type,
    avgRank: entry.avgRank,
    avgScore: entry.avgScore,
    admissionProbability: entry.admissionProbability,
    strictestAdmissionProbability: entry.strictestAdmissionProbability,
    majorGroup: entry.majorGroup,
    majorGroupName: entry.groupName,
    majorGroupMajors: entry.allGroupMajors?.slice(0, 20) || entry.majors?.slice(0, 8),
    rawBatchName: entry.rawBatchName,
    batchCategory: entry.batchCategory || context.batchCategory || 'regular',
    genderRequirement: entry.genderRequirement,
    admissionRemark: entry.admissionRemark,
    advisoryNote: entry.advisoryNote,
    heightRequirement: entry.heightRequirement,
    colorVisionRequirement: entry.colorVisionRequirement,
    physicalExamTip: entry.physicalExamTip,
    majorDetails: normalizeMajorDetails(entry.majorDetails, 20),
    majorDesc: entryMajorDesc(entry),
    majorCategory: entryMajorCategory(entry),
    majorDegree: entryMajorDegree(entry),
    averageSalary: entryAverageSalary(entry),
    employmentRate: entryEmploymentRate(entry),
    ...entryMetadataPayload(entry),
  }
}

function recommendationFromReferencedMajor(item: ReferencedMajor): RecommendationParam | null {
  const entry = findEntryByOrder(item.entryOrder)
  if (!entry) return null
  return {
    collegeName: entry.collegeName,
    majorName: item.majorName,
    riskLevel: entry.type,
    avgRank: entry.avgRank,
    avgScore: entry.avgScore,
    admissionProbability: entry.admissionProbability,
    strictestAdmissionProbability: entry.strictestAdmissionProbability,
    majorGroup: entry.majorGroup,
    majorGroupName: entry.groupName,
    majorGroupMajors: getEntryMajorOptions(entry).slice(0, 20),
    rawBatchName: entry.rawBatchName,
    batchCategory: entry.batchCategory || context.batchCategory || 'regular',
    genderRequirement: entry.genderRequirement,
    admissionRemark: entry.admissionRemark,
    advisoryNote: entry.advisoryNote,
    heightRequirement: entry.heightRequirement,
    colorVisionRequirement: entry.colorVisionRequirement,
    physicalExamTip: entry.physicalExamTip,
    majorDetails: normalizeMajorDetails(entry.majorDetails, 20),
    majorDesc: entryMajorDesc(entry, item.majorName),
    majorCategory: entryMajorCategory(entry, item.majorName),
    majorDegree: entryMajorDegree(entry, item.majorName),
    averageSalary: entryAverageSalary(entry, item.majorName),
    employmentRate: entryEmploymentRate(entry, item.majorName),
    ...entryMetadataPayload(entry),
  }
}

function normalizeRecommendation(item: any): RecommendationParam | null {
  if (!item?.collegeName || !item?.majorName) return null
  return {
    collegeName: item.collegeName,
    majorName: item.majorName,
    riskLevel: item.riskLevel,
    avgRank: parsePositiveNumber(item.avgRank),
    avgScore: parsePositiveNumber(item.avgScore),
    minRank: parsePositiveNumber(item.minRank),
    minScore: parsePositiveNumber(item.minScore),
    admissionProbability: parsePositiveNumber(item.admissionProbability),
    strictestAdmissionProbability: parsePositiveNumber(item.strictestAdmissionProbability),
    majorGroup: item.majorGroup,
    majorGroupName: item.majorGroupName,
    majorGroupMajors: Array.isArray(item.majorGroupMajors)
      ? item.majorGroupMajors.filter(Boolean).slice(0, 20)
      : undefined,
    majorDetails: normalizeMajorDetails(item.majorDetails, 20),
    rawBatchName: item.rawBatchName,
    batchCategory: item.batchCategory || context.batchCategory || 'regular',
    genderRequirement: item.genderRequirement,
    admissionRemark: item.admissionRemark,
    advisoryNote: item.advisoryNote,
    heightRequirement: item.heightRequirement,
    colorVisionRequirement: item.colorVisionRequirement,
    physicalExamTip: item.physicalExamTip,
    majorDesc: item.majorDesc,
    majorCategory: item.majorCategory,
    majorDegree: item.majorDegree,
    averageSalary: item.averageSalary,
    employmentRate: item.employmentRate,
    source: item.source,
    selectionBasis: item.selectionBasis,
    decision: item.decision,
    riskWarnings: Array.isArray(item.riskWarnings) ? item.riskWarnings : undefined,
    selectedByUser: typeof item.selectedByUser === 'boolean' ? item.selectedByUser : undefined,
    refillSource: item.refillSource,
    refillReason: item.refillReason,
    relaxationUsed: item.relaxationUsed,
    refillWarning: item.refillWarning,
  }
}

function buildChatRecommendationsForRequest(): RecommendationParam[] | undefined {
  const referencedMajorRecommendations = selectedMajors.value
    .map(recommendationFromReferencedMajor)
    .filter((item): item is RecommendationParam => Boolean(item))

  const source = selectedVolunteers.value.length > 0 || referencedMajorRecommendations.length > 0
    ? [
        ...referencedMajorRecommendations,
        ...selectedVolunteers.value.map(recommendationFromVolunteer),
      ]
    : context.recommendations

  const normalized = source
    .map(normalizeRecommendation)
    .filter((item): item is RecommendationParam => Boolean(item))
    .slice(0, MAX_CHAT_RECOMMENDATIONS)

  return normalized.length ? normalized : undefined
}

function syncReferencedVolunteerContext() {
  if (!selectedTableDetail.value || (selectedVolunteers.value.length === 0 && selectedMajors.value.length === 0)) {
    context.referencedVolunteerContext = ''
    return
  }

  const detail = selectedTableDetail.value
  const selectedCollegeNames = Array.from(new Set([
    ...selectedVolunteers.value.map((entry) => entry.collegeName),
    ...selectedMajors.value.map((item) => item.collegeName),
  ]))
  const header = [
    `## 当前重点引用的志愿和专业（共${selectedVolunteers.value.length}个学校、${selectedMajors.value.length}个专业）`,
    `- 引用学校：${selectedCollegeNames.join('、')}`,
    selectedMajors.value.length ? `- 引用专业：${selectedMajors.value.map((item) => `${item.collegeName}-${item.majorName}`).join('、')}` : '',
    '',
  ].filter((line) => line !== '').join('\n')

  context.referencedVolunteerContext = [
    header,
    ...selectedVolunteers.value.map((entry, index) => buildVolunteerDetailContext(entry, detail, index)),
    ...selectedMajors.value.map((item, index) => buildMajorDetailContext(item, detail, index)),
  ].join('\n\n')
}

function syncTableContext(detail: SavedVolunteerTableDetail) {
  context.province = detail.province || context.province
  context.subjectType = detail.subjectType || context.subjectType
  context.applicationLevel = detail.applicationLevel || context.applicationLevel
  context.batchCategory = detail.volunteerTable?.batchCategory || context.batchCategory || 'regular'
  context.gender = detail.volunteerTable?.gender || context.gender || profileStore.profile.gender || ''
  context.rank = detail.rank ? String(detail.rank) : context.rank
  context.score = detail.score ? String(detail.score) : context.score
  context.reportMode = 'volunteer-table'
  context.volunteerTableSummary = detail.volunteerTable?.summary || ''
  context.volunteerTableContext = buildTableContext(detail)
  context.recommendations = []
}

function buildReportContentForRequest(): string | undefined {
  const parts = [
    context.referencedVolunteerContext,
    context.volunteerTableContext,
  ].filter(Boolean)
  return parts.length ? parts.join('\n\n') : undefined
}

async function fetchVolunteerTables(force = false) {
  if (volunteerTables.value.length > 0 && !force) return
  tablesLoading.value = true
  try {
    volunteerTables.value = await getVolunteerTables()
  } catch (error: any) {
    showToast(error?.message || '志愿表加载失败')
  } finally {
    tablesLoading.value = false
  }
}

async function openTablePicker() {
  showTablePicker.value = true
  await fetchVolunteerTables()
}

async function loadVolunteerTable(id: number) {
  tableDetailLoading.value = true
  try {
    const detail = await getVolunteerTable(id)
    selectedTableDetail.value = detail
    selectedVolunteers.value = []
    selectedMajors.value = []
    context.referencedVolunteerContext = ''
    syncTableContext(detail)
  } catch (error: any) {
    showToast(error?.message || '志愿表详情加载失败')
  } finally {
    tableDetailLoading.value = false
  }
}

function isVolunteerReferenced(entry: VolunteerEntry): boolean {
  return selectedVolunteers.value.some((item) => item.order === entry.order)
}

function toggleReferencedVolunteer(entry: VolunteerEntry) {
  if (!selectedTableDetail.value) return
  if (isVolunteerReferenced(entry)) {
    selectedVolunteers.value = selectedVolunteers.value.filter((item) => item.order !== entry.order)
    syncReferencedVolunteerContext()
    showToast('已取消引用')
    return
  }

  if (selectedVolunteers.value.length >= MAX_REFERENCED_VOLUNTEERS) {
    showToast('一次最多引用5个重点项目')
    return
  }

  selectedVolunteers.value = [...selectedVolunteers.value, entry]
  syncReferencedVolunteerContext()
  syncTableContext(selectedTableDetail.value)
  showToast(`已引用${selectedVolunteers.value.length}个重点项目`)
}

function isMajorReferenced(entry: VolunteerEntry, majorName: string): boolean {
  const key = majorKey(entry, majorName)
  return selectedMajors.value.some((item) => referencedMajorKey(item) === key)
}

function toggleReferencedMajor(entry: VolunteerEntry, majorName: string) {
  if (!selectedTableDetail.value) return
  const key = majorKey(entry, majorName)
  if (isMajorReferenced(entry, majorName)) {
    selectedMajors.value = selectedMajors.value.filter((item) => referencedMajorKey(item) !== key)
    syncReferencedVolunteerContext()
    showToast('已取消引用专业')
    return
  }

  selectedMajors.value = [
    ...selectedMajors.value,
    {
      entryOrder: entry.order,
      collegeName: entry.collegeName,
      majorName,
    },
  ]
  syncReferencedVolunteerContext()
  syncTableContext(selectedTableDetail.value)
  showToast(`已引用${selectedMajors.value.length}个专业`)
}

function clearReferencedVolunteers() {
  selectedVolunteers.value = []
  selectedMajors.value = []
  context.referencedVolunteerContext = ''
}

const sendMessage = async (text?: string) => {
  const message = text || inputMessage.value.trim()
  if (!message || loading.value) return

  messages.value.push({
    role: 'user',
    content: message
  })
  const assistantIndex = messages.value.length
  messages.value.push({
    role: 'assistant' as const,
    content: '',
    suggestions: [] as string[]
  })
  const getAssistantMessage = () => messages.value[assistantIndex]
  const setAssistantMessage = (content: string, suggestions: string[] = []) => {
    const assistantMessage = getAssistantMessage()
    if (!assistantMessage) return
    assistantMessage.content = content
    assistantMessage.suggestions = suggestions
  }
  const appendAssistantMessage = (chunk: string) => {
    const assistantMessage = getAssistantMessage()
    if (!assistantMessage) return
    assistantMessage.content += chunk
  }
  const assistantHasContent = () => Boolean(getAssistantMessage()?.content.trim())
  inputMessage.value = ''
  scrollToBottom()

  loading.value = true
  let streamFinished = false
  let streamHadContent = false
  let fallbackStarted = false
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined
  const requestPayload = {
    message,
    sessionId: sessionId.value || undefined,
    context: buildExpertChatContext(),
    reportContent: buildReportContentForRequest(),
    recommendations: buildChatRecommendationsForRequest(),
  }
  const clearFallbackTimer = () => {
    if (fallbackTimer) {
      clearTimeout(fallbackTimer)
      fallbackTimer = undefined
    }
  }
  const showErrorMessage = (error: any) => {
    setAssistantMessage(
      isScoreProfileAccessError(error)
        ? buildScoreProfileAccessMessage(error)
        : typeof error === 'string'
          ? error
          : error?.apiMessage || error?.message || 'AI service is temporarily unavailable. Please try again later.'
    )
    loading.value = false
    scrollToBottom()
  }
  const runFallbackChat = async (sourceError?: unknown) => {
    if (fallbackStarted) return
    fallbackStarted = true
    clearFallbackTimer()
    try {
      const result = await expertChat(requestPayload)
      streamFinished = true
      if (!sessionId.value && result.sessionId) {
        sessionId.value = result.sessionId
      }
      setAssistantMessage(result.reply || getAssistantMessage()?.content || '', result.suggestions || [])
      loading.value = false
      scrollToBottom()
    } catch (error: any) {
      streamFinished = true
      showErrorMessage(error || sourceError)
    }
  }
  const streamController = expertChatStream(
    requestPayload,
    undefined,
    (chunk) => {
      streamHadContent = true
      appendAssistantMessage(chunk)
      scrollToBottom()
    },
    (result) => {
      streamFinished = true
      clearFallbackTimer()
      if (!sessionId.value && result.sessionId) {
        sessionId.value = result.sessionId
      }
      if (!assistantHasContent() && !result.reply) {
        void runFallbackChat()
        return
      }
      setAssistantMessage(result.reply || getAssistantMessage()?.content || '', result.suggestions || [])
      loading.value = false
      scrollToBottom()
    },
    (error) => {
      streamFinished = true
      clearFallbackTimer()
      if (!isScoreProfileAccessError(error) && !streamHadContent && !assistantHasContent()) {
        void runFallbackChat(error)
        return
      }
      if (streamHadContent && assistantHasContent()) {
        loading.value = false
        scrollToBottom()
        return
      }
      showErrorMessage(error)
    },
    (event) => {
      const assistantMessage = getAssistantMessage()
      if (!assistantMessage) return
      if (event?.type === 'queue_waiting' && !assistantMessage.content) {
        setAssistantMessage(event.message || 'AI request is queued...')
      } else if (event?.type === 'queue_active' && /^AI request is queued/.test(assistantMessage.content)) {
        setAssistantMessage('')
      }
      scrollToBottom()
    },
  )

  fallbackTimer = setTimeout(() => {
    if (!streamFinished && loading.value && !streamHadContent) {
      streamController.abort()
      void runFallbackChat()
    }
  }, 20000)

  setTimeout(() => {
    if (!streamFinished && loading.value) scrollToBottom()
  }, 0)
}

onMounted(async () => {
  await userStore.fetchProfile()

  // Load context from sessionStorage (from report page)
  const storedContext = sessionStorage.getItem('aiChatContext')
  if (storedContext) {
    try {
      const data = JSON.parse(storedContext)
      context.province = data.province || context.province
      context.subjectType = data.subjectType || context.subjectType
      context.applicationLevel = data.applicationLevel || context.applicationLevel
      context.batchCategory = data.batchCategory || context.batchCategory
      context.gender = data.gender || context.gender
      context.rank = data.rank || context.rank
      context.score = data.score || context.score
      context.recommendations = data.recommendations || []
      context.volunteerTableSummary = data.volunteerTableSummary || ''
      context.volunteerTableContext = data.volunteerTableContext || ''
      context.referencedVolunteerContext = data.referencedVolunteerContext || ''
      context.reportMode = data.reportMode || ''
      sessionStorage.removeItem('aiChatContext')
    } catch (e) {
      console.error('解析聊天上下文失败:', e)
    }
  }
  // Also load from route query params
  if (route.query.province) context.province = route.query.province as string
  if (route.query.subjectType) context.subjectType = route.query.subjectType as string
  if (route.query.applicationLevel) context.applicationLevel = route.query.applicationLevel as string
  if (route.query.batchCategory) context.batchCategory = route.query.batchCategory as string
  if (route.query.gender) context.gender = route.query.gender as string
  if (route.query.rank) context.rank = route.query.rank as string
  if (route.query.score) context.score = route.query.score as string
  applyProfileFallback()

  const volunteerTableId = Number(route.query.volunteerTableId)
  if (volunteerTableId) {
    await fetchVolunteerTables()
    await loadVolunteerTable(volunteerTableId)
  }

  // If there's report context, show a welcome message
  if (context.referencedVolunteerContext) {
    messages.value.push({
      role: 'assistant',
      content: `我已经引用了${referencedVolunteerCount.value}个学校，可以直接问这些学校值不值得报、风险在哪、怎么排序。`,
      suggestions: defaultSuggestions.value
    })
  } else if (context.volunteerTableContext) {
    messages.value.push({
      role: 'assistant',
      content: `我已经加载了这张志愿表。你可以继续引用某一条志愿，或者直接让我看整体冲稳保结构。`,
      suggestions: [
        '帮我检查整张志愿表的风险',
        '哪些志愿建议优先优化或复核？',
        '保底够不够稳？',
        '帮我按张雪峰风格讲一下'
      ]
    })
  }

  if (route.query.question) {
    sendMessage(route.query.question as string)
  }
})
</script>

<style scoped>
.chat-container {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background:
    radial-gradient(circle at top left, rgba(37, 99, 235, 0.12), transparent 34%),
    linear-gradient(180deg, #f8fafc 0%, #eef3f8 100%);
  color: #172033;
}

.chat-nav {
  flex: 0 0 auto;
  --van-nav-bar-background: rgba(255, 255, 255, 0.96);
  --van-nav-bar-title-font-size: 16px;
  --van-nav-bar-title-text-color: #172033;
  --van-nav-bar-icon-color: #2563eb;
}

:deep(.chat-nav .van-nav-bar__content) {
  min-height: 48px;
}

.context-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 16px;
  background: rgba(255, 255, 255, 0.88);
  border-bottom: 1px solid rgba(37, 99, 235, 0.08);
  box-shadow: 0 8px 24px rgba(21, 32, 51, 0.04);
}

.context-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  font-size: 12px;
  padding: 4px 10px;
  background: #eef5ff;
  color: #2563eb;
  border: 1px solid rgba(37, 99, 235, 0.1);
  border-radius: 999px;
  line-height: 1;
}

.context-report {
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #2563eb;
  background: #f0f7ff;
  border-bottom: 1px solid #dbeafe;
}

.volunteer-context-panel {
  flex: 0 0 auto;
  margin: 10px 14px 0;
  padding: 12px;
  background: rgba(255, 255, 255, 0.96);
  border: 1px solid rgba(15, 159, 122, 0.16);
  border-radius: 14px;
  box-shadow: 0 10px 26px rgba(21, 32, 51, 0.06);
}

.volunteer-context-top,
.referenced-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.context-panel-title {
  color: #172033;
  font-size: 14px;
  font-weight: 850;
  line-height: 1.3;
}

.context-panel-subtitle {
  margin-top: 3px;
  color: #6b7788;
  font-size: 12px;
  line-height: 1.35;
}

.referenced-volunteer {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed #d9e8df;
}

.referenced-kicker {
  display: block;
  margin-bottom: 3px;
  color: #0f9f7a;
  font-size: 11px;
  font-weight: 850;
}

.referenced-head strong {
  display: block;
  color: #172033;
  font-size: 13px;
  line-height: 1.45;
}

.referenced-summary {
  margin: 4px 0 0;
  color: #6b7788;
  font-size: 12px;
  line-height: 1.45;
}

.referenced-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.referenced-chip {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-height: 26px;
  padding: 4px 8px;
  color: #0f766e;
  background: #effaf6;
  border: 1px solid #cfebdd;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.35;
}

.table-context-hint {
  margin-top: 10px;
  padding-top: 10px;
  color: #4f6b61;
  border-top: 1px dashed #d9e8df;
  font-size: 12px;
  line-height: 1.5;
}

.message-list {
  flex: 1;
  overflow-y: auto;
  padding: 18px 14px 16px;
  scroll-behavior: smooth;
}

.welcome-container {
  display: flex;
  justify-content: center;
  align-items: flex-start;
  min-height: 100%;
  padding-top: 32px;
}

.welcome-card {
  width: min(100%, 360px);
  text-align: left;
  padding: 22px;
  background: rgba(255, 255, 255, 0.96);
  border: 1px solid rgba(37, 99, 235, 0.08);
  border-radius: 18px;
  box-shadow: 0 16px 36px rgba(21, 32, 51, 0.08);
}

.welcome-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 54px;
  height: 54px;
  margin-bottom: 16px;
  color: #fff;
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  border-radius: 16px;
  box-shadow: 0 12px 28px rgba(37, 99, 235, 0.24);
}

.welcome-title {
  font-size: 21px;
  font-weight: 800;
  color: #172033;
  margin-bottom: 8px;
  letter-spacing: 0;
}

.welcome-desc {
  font-size: 14px;
  color: #5f6b7a;
  line-height: 1.7;
  margin-bottom: 18px;
}

.welcome-suggestions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.message-wrapper {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 18px;
}

.user-wrapper {
  flex-direction: row-reverse;
}

.avatar {
  width: 38px;
  height: 38px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  flex-shrink: 0;
}

.ai-avatar {
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  color: white;
}

.user-avatar {
  background: #172033;
  color: white;
}

.message-content {
  max-width: min(82%, 560px);
  min-width: 0;
}

.message-bubble {
  padding: 12px 14px;
  border-radius: 16px;
  font-size: 14px;
  line-height: 1.7;
  word-break: break-word;
}

.user-bubble {
  background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
  color: white;
  border-top-right-radius: 6px;
  box-shadow: 0 10px 22px rgba(37, 99, 235, 0.18);
}

.ai-bubble {
  background: rgba(255, 255, 255, 0.98);
  color: #243044;
  border: 1px solid rgba(21, 32, 51, 0.06);
  border-top-left-radius: 6px;
  box-shadow: 0 10px 24px rgba(21, 32, 51, 0.06);
}

.message-text {
  word-break: break-word;
}


:deep(.message-text .chat-pay-link) {
  display: inline-flex;
  align-items: center;
  margin-top: 8px;
  color: #2563eb;
  font-weight: 700;
  text-decoration: none;
}

.suggestions-container {
  margin-top: 10px;
}

.suggestions-title {
  font-size: 12px;
  color: #708090;
  margin-bottom: 8px;
}

.suggestions-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.suggestion-tag {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 9px 13px;
  background: #eef5ff;
  color: #2563eb;
  border: 1px solid rgba(37, 99, 235, 0.14);
  border-radius: 14px;
  font-size: 13px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition: all 0.2s;
  appearance: none;
}

.suggestion-tag:hover,
.suggestion-tag:focus-visible {
  background: #dbeafe;
  outline: none;
  border-color: rgba(37, 99, 235, 0.28);
}

.typing-indicator {
  display: flex;
  gap: 4px;
  padding: 4px 0;
}

.typing-indicator span {
  width: 8px;
  height: 8px;
  background: #7b8aa0;
  border-radius: 50%;
  animation: typing 1.4s infinite ease-in-out;
}

.typing-indicator span:nth-child(1) {
  animation-delay: -0.32s;
}

.typing-indicator span:nth-child(2) {
  animation-delay: -0.16s;
}

@keyframes typing {
  0%, 80%, 100% {
    transform: scale(0.6);
    opacity: 0.6;
  }
  40% {
    transform: scale(1);
    opacity: 1;
  }
}

.input-area {
  flex: 0 0 auto;
  padding: 10px 14px;
  padding-bottom: max(10px, env(safe-area-inset-bottom));
  background: rgba(255, 255, 255, 0.96);
  border-top: 1px solid rgba(21, 32, 51, 0.08);
  box-shadow: 0 -12px 28px rgba(21, 32, 51, 0.06);
}

.input-wrapper {
  display: flex;
  align-items: center;
  gap: 10px;
}

.message-input {
  flex: 1;
  min-width: 0;
  min-height: 46px;
  padding: 0 16px;
  border: 1px solid #d8e1ec;
  border-radius: 16px;
  font-size: 14px;
  outline: none;
  color: #172033;
  background: #f8fafc;
  transition: border-color 0.2s, box-shadow 0.2s, background 0.2s;
}

.message-input:focus {
  background: #fff;
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
}

.send-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  padding: 0;
  background: #cbd5e1;
  color: white;
  border: none;
  border-radius: 16px;
  cursor: pointer;
  transition: transform 0.2s, background 0.2s, opacity 0.2s;
  flex: 0 0 46px;
}

.send-btn.active {
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  box-shadow: 0 10px 20px rgba(37, 99, 235, 0.22);
}

.send-btn:active {
  transform: scale(0.96);
}

.send-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.table-picker-popup {
  max-height: 82vh;
  overflow: hidden;
}

.table-picker {
  display: flex;
  flex-direction: column;
  max-height: 82vh;
  padding: 18px 14px max(18px, env(safe-area-inset-bottom));
}

.picker-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.picker-head h3 {
  margin: 0;
  color: #172033;
  font-size: 18px;
  font-weight: 900;
  line-height: 1.3;
}

.picker-head p {
  margin: 4px 0 0;
  color: #6b7788;
  font-size: 12px;
  line-height: 1.45;
}

.picker-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
}

.picker-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 220px;
}

.saved-table-list,
.entry-picker {
  display: grid;
  gap: 10px;
  overflow-y: auto;
  padding-right: 2px;
}

.saved-table-option,
.volunteer-entry-option {
  display: flex;
  width: 100%;
  min-width: 0;
  align-items: center;
  gap: 10px;
  padding: 12px;
  color: inherit;
  text-align: left;
  background: #fff;
  border: 1px solid #e3eaf2;
  border-radius: 12px;
  cursor: pointer;
  appearance: none;
}

.volunteer-entry-card {
  display: grid;
  gap: 8px;
}

.saved-table-option:active,
.volunteer-entry-option:active {
  transform: scale(0.99);
}

.table-option-main,
.entry-main {
  display: grid;
  min-width: 0;
  flex: 1;
  gap: 4px;
}

.table-option-main strong,
.entry-main strong {
  overflow: hidden;
  color: #172033;
  font-size: 14px;
  font-weight: 850;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.table-option-main small,
.entry-main small {
  overflow: hidden;
  color: #4f5f73;
  font-size: 12px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.table-option-main em,
.entry-main em {
  color: #7b8797;
  font-size: 11px;
  font-style: normal;
  line-height: 1.35;
}

.probability-guide {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  color: #5f6b7a;
  font-size: 12px;
  line-height: 1.55;
  background: #f7fbff;
  border: 1px solid #dbeafe;
  border-radius: 12px;
}

.probability-guide strong {
  color: #172033;
  font-weight: 850;
}

.chat-probability-guide {
  margin-top: -2px;
}

.entry-probability-pair {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.entry-prob {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  min-height: 24px;
  padding: 2px 7px;
  color: #d97706;
  background: #fff;
  border: 1px solid #e5edf7;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 850;
  font-variant-numeric: tabular-nums;
}

.entry-prob.strictest {
  color: #92400e;
  background: #fff8e8;
  border-color: #ffe0a3;
}

.loaded-table-summary {
  display: grid;
  gap: 6px;
  padding: 12px;
  background: #effaf6;
  border: 1px solid #cfebdd;
  border-radius: 12px;
}

.loaded-table-summary strong {
  color: #0f766e;
  font-size: 14px;
  font-weight: 900;
}

.loaded-table-summary span {
  color: #476257;
  font-size: 12px;
  line-height: 1.55;
}

.entry-order {
  display: inline-flex;
  width: 34px;
  height: 34px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: #172033;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 900;
}

.entry-action {
  flex: 0 0 auto;
  color: #2563eb;
  font-size: 12px;
  font-weight: 850;
}

.volunteer-entry-option.active {
  border-color: #0f9f7a;
  background: #f1fbf7;
}

.entry-major-options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0 4px 4px 46px;
}

.major-reference-chip {
  display: inline-flex;
  max-width: 100%;
  min-height: 28px;
  align-items: center;
  padding: 5px 9px;
  color: #4f5f73;
  background: #f8fafc;
  border: 1px solid #d8e1ec;
  border-radius: 999px;
  font-size: 12px;
  line-height: 1.35;
  cursor: pointer;
  appearance: none;
}

.major-reference-chip.active {
  color: #0f766e;
  background: #effaf6;
  border-color: #0f9f7a;
  font-weight: 800;
}

@media (min-width: 768px) {
  .message-list {
    padding-inline: max(18px, calc((100vw - 760px) / 2));
  }

  .input-area {
    padding-inline: max(14px, calc((100vw - 760px) / 2));
  }
}
</style>
