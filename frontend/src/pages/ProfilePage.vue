<template>
  <div class="page-container profile-page">
    <van-nav-bar title="我的" />

    <section class="profile-hero">
      <div class="avatar-shell">
        <van-image round width="72" height="72" :src="avatarUrl" fit="cover">
          <template #error>
            <div class="avatar-fallback">{{ avatarFallback }}</div>
          </template>
        </van-image>
      </div>
      <div class="identity">
        <div class="nickname">{{ userStore.userInfo?.nickname || '未设置昵称' }}</div>
        <div class="phone">{{ maskedPhone || '手机号未读取' }}</div>
      </div>
    </section>

    <section class="invite-card surface-card">
      <div class="archive-head">
        <div>
          <div class="section-title">邀请返现</div>
          <div class="section-note">复制你的邀请链接给朋友。符合规则的订单会生成返现记录，第一版人工审核、线下打款。</div>
        </div>
        <van-button size="small" plain :loading="inviteLoading" @click="loadInviteSummary">刷新</van-button>
      </div>
      <div v-if="inviteSummary" class="invite-body">
        <div class="invite-code-row">
          <div>
            <span>我的邀请码</span>
            <strong>{{ inviteSummary.inviteCode }}</strong>
          </div>
          <van-button size="small" type="primary" plain @click="copyInviteUrl">复制链接</van-button>
        </div>
        <div class="invite-stats">
          <div>
            <span>待提现金额</span>
            <strong>{{ money(inviteSummary.pendingAmountCents) }}</strong>
          </div>
          <div>
            <span>已打款</span>
            <strong>{{ money(inviteSummary.paidAmountCents) }}</strong>
          </div>
          <div>
            <span>已邀请</span>
            <strong>{{ inviteSummary.invitedCount }} 人</strong>
          </div>
        </div>
        <div class="invite-rule">{{ inviteSummary.rules.text }}</div>
        <div v-if="inviteSummary.recentRecords.length" class="invite-records">
          <div v-for="record in inviteSummary.recentRecords" :key="record.publicId" class="invite-record">
            <div>
              <strong>{{ money(record.amountCents) }}</strong>
              <span>{{ rebateStatusText(record.status) }}</span>
            </div>
            <small>{{ record.orderNo || '未关联订单' }} · {{ record.invitee.nickname || record.invitee.phone || '被邀请用户' }}</small>
          </div>
        </div>
      </div>
      <van-empty v-else image-size="72" description="邀请返现信息加载中" />
    </section>

    <section class="archive-card surface-card">
      <div class="archive-head">
        <div>
          <div class="section-title">高考档案</div>
          <div class="section-note">{{ archiveStatus }}</div>
        </div>
        <van-button size="small" plain type="primary" @click="$router.push('/profile/form')">编辑</van-button>
      </div>
      <div class="archive-grid">
        <div class="archive-item"><span>省份</span><strong>{{ userStore.userInfo?.province || '未填' }}</strong></div>
        <div class="archive-item"><span>科类</span><strong>{{ userStore.userInfo?.subjectType || '未填' }}</strong></div>
        <div class="archive-item"><span>分数</span><strong>{{ scoreDisplay }}</strong></div>
        <div class="archive-item"><span>位次</span><strong>{{ rankDisplay }}</strong></div>
        <div class="archive-item archive-wide"><span>各科成绩</span><strong>{{ subjectScoresDisplay }}</strong></div>
        <div class="archive-item"><span>性别</span><strong>{{ userStore.userInfo?.gender || '未填' }}</strong></div>
        <div class="archive-item"><span>身高</span><strong>{{ userStore.userInfo?.heightCm ? `${userStore.userInfo.heightCm}cm` : '默认满足' }}</strong></div>
        <div class="archive-item"><span>色觉</span><strong>{{ colorVisionDisplay }}</strong></div>
        <div class="archive-item archive-wide"><span>体检备注</span><strong>{{ userStore.userInfo?.medicalRestrictionNotes || '默认满足' }}</strong></div>
      </div>
    </section>

    <section class="profile-links surface-card">
      <van-cell title="订单与授权" is-link icon="balance-pay" label="查看成绩档案订单、免费授权和支付状态" @click="$router.push('/billing')" />
      <van-cell v-if="userStore.userInfo?.role === 'agent'" title="代理后台" is-link icon="manager-o" label="管理公开页、定价、订单和返现" @click="$router.push('/agent')" />
      <van-cell v-if="userStore.userInfo?.role === 'admin'" title="管理员后台" is-link icon="setting-o" label="管理代理、订单、免费权限和返现审核" @click="$router.push('/admin')" />
      <van-cell title="霍兰德测试" :value="hollandDisplay" is-link icon="aim" @click="$router.push('/test/result')" />
      <van-cell title="我的志愿表" is-link icon="orders-o" label="查看已保存的志愿表" @click="$router.push('/volunteer-tables')" />
      <van-cell title="AI 专家咨询" is-link icon="chat-o" label="继续追问志愿方案" @click="$router.push('/ai/chat')" />
    </section>

    <section v-if="serviceQrs.length" class="service-card surface-card">
      <div class="section-title">客服微信</div>
      <div class="section-note">付款、1 小时内成绩更正、订单售后可联系客服处理。</div>
      <div class="service-qrs">
        <div v-for="item in serviceQrs" :key="item.url" class="service-qr">
          <img :src="item.url" :alt="item.label" />
          <span>{{ item.label }}</span>
        </div>
      </div>
    </section>

    <section class="blacklist-card surface-card">
      <div class="archive-head">
        <div>
          <div class="section-title">志愿选项黑名单</div>
          <div class="section-note">被拉黑的具体院校专业组不会出现在推荐页和 AI 补充候选里。</div>
        </div>
        <van-button size="small" plain :loading="blacklistLoading" @click="loadVolunteerBlacklist">刷新</van-button>
      </div>
      <div v-if="volunteerBlacklist.length" class="blacklist-list">
        <div v-for="item in volunteerBlacklist" :key="item.id" class="blacklist-item">
          <div class="blacklist-main">
            <div class="blacklist-title">{{ item.collegeName }}<span v-if="item.majorGroup">专业组{{ item.majorGroup }}</span></div>
            <div class="blacklist-meta">
              <span>{{ item.province }}</span><span>{{ item.subjectType }}</span><span>{{ item.applicationLevel || '本科' }}</span><span>{{ batchLabel(item.batchCategory) }}</span><span v-if="item.gender">{{ item.gender }}</span>
            </div>
            <div class="blacklist-majors">{{ formatBlacklistMajors(item) }}</div>
          </div>
          <van-button size="small" plain type="primary" :loading="removingBlacklistId === item.id" @click="removeFromBlacklist(item.id)">解除</van-button>
        </div>
      </div>
      <van-empty v-else image-size="72" description="暂无拉黑的志愿选项" />
    </section>

    <div class="logout-block">
      <van-button block plain type="danger" @click="onLogout">退出登录</van-button>
    </div>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'ProfilePage' })

import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { showDialog, showToast } from 'vant'
import { useUserStore } from '@/stores/user.store'
import { deleteVolunteerBlacklist, getInviteSummary, getVolunteerBlacklist } from '@/services/user.service'
import type { VolunteerBlacklistItem } from '@/types/ai.type'
import type { InviteSummary } from '@/types/user.type'

const router = useRouter()
const userStore = useUserStore()
const volunteerBlacklist = ref<VolunteerBlacklistItem[]>([])
const blacklistLoading = ref(false)
const removingBlacklistId = ref<number | null>(null)
const inviteSummary = ref<InviteSummary | null>(null)
const inviteLoading = ref(false)
const serviceQrs: {label:string;url:string}[] = []

const avatarUrl = computed(() => userStore.userInfo?.avatar || '')
const avatarFallback = computed(() => userStore.userInfo?.nickname?.charAt(0) || userStore.userInfo?.phone?.slice(-2) || '我')
const maskedPhone = computed(() => {
  const phone = userStore.userInfo?.phone || ''
  return phone.length >= 7 ? phone.slice(0, 3) + '****' + phone.slice(-4) : phone
})
const hollandDisplay = computed(() => userStore.userInfo?.hollandCode ? `${userStore.userInfo.hollandCode}型` : '未测试')
const scoreDisplay = computed(() => userStore.userInfo?.score ? String(userStore.userInfo.score) : '未填')
const rankDisplay = computed(() => userStore.userInfo?.rank ? String(userStore.userInfo.rank) : '未填')
const subjectScoresDisplay = computed(() => {
  const scores = userStore.userInfo?.subjectScores
  if (!scores || typeof scores !== 'object') return '未填'
  const entries = Object.entries(scores).filter(([, value]) => value !== null && value !== undefined)
  return entries.length ? entries.map(([key, value]) => `${key}${value}`).join('、') : '未填'
})
const colorVisionDisplay = computed(() => {
  const info = userStore.userInfo
  if (info?.hasColorBlindness) return '色盲'
  if (info?.hasColorWeakness) return '色弱'
  return '默认满足'
})
const archiveStatus = computed(() => {
  const info = userStore.userInfo
  if (info?.province && info?.subjectType && (info.score || info.rank)) return '我的成绩档案会用于智能推荐；AI 专家功能需查看是否已购买或免费授权'
  return '补齐省份、科类、分数或位次后再生成推荐'
})

function money(cents: number) {
  return `¥${(Number(cents || 0) / 100).toFixed(2)}`
}

function rebateStatusText(status: string) {
  const labels: Record<string, string> = { pending_review: '待审核', approved: '已通过待打款', rejected: '已驳回', paid: '已打款', voided: '已冲正' }
  return labels[status] || status
}

function formatBlacklistMajors(item: VolunteerBlacklistItem): string {
  const majors = item.majorGroupMajors?.length ? item.majorGroupMajors : ([item.majorName].filter(Boolean) as string[])
  return majors.length ? majors.join('、') : '未记录专业快照'
}

async function loadInviteSummary() {
  inviteLoading.value = true
  try {
    inviteSummary.value = await getInviteSummary()
  } catch (error: any) {
    showToast(error?.message || '邀请返现加载失败')
  } finally {
    inviteLoading.value = false
  }
}

async function copyInviteUrl() {
  if (!inviteSummary.value?.inviteUrl) return
  try {
    await navigator.clipboard.writeText(inviteSummary.value.inviteUrl)
    showToast('邀请链接已复制')
  } catch {
    showToast(inviteSummary.value.inviteUrl)
  }
}

function batchLabel(value?: string | null): string {
  const labels: Record<string, string> = { regular: '普通批', early: '提前批', special: '专项/特殊', junior: '专科批', art_sports: '艺体批', other: '其他批次', unknown: '批次未知' }
  return labels[value || 'regular'] || '普通批'
}

async function loadVolunteerBlacklist() {
  blacklistLoading.value = true
  try {
    volunteerBlacklist.value = await getVolunteerBlacklist()
  } catch (error: any) {
    showToast(error?.message || '加载黑名单失败')
  } finally {
    blacklistLoading.value = false
  }
}

async function removeFromBlacklist(id: number) {
  removingBlacklistId.value = id
  try {
    await deleteVolunteerBlacklist(id)
    volunteerBlacklist.value = volunteerBlacklist.value.filter(item => item.id !== id)
    showToast('已解除拉黑')
  } catch (error: any) {
    showToast(error?.message || '解除失败，请重试')
  } finally {
    removingBlacklistId.value = null
  }
}

async function onLogout() {
  try {
    await showDialog({ title: '提示', message: '确定退出登录吗？', showCancelButton: true })
    userStore.logout()
    router.replace('/login')
  } catch {}
}

onMounted(async () => {
  await userStore.fetchProfile()
  await Promise.all([loadInviteSummary(), loadVolunteerBlacklist()])
})
</script>

<style scoped>
.profile-page {
  padding-bottom: calc(104px + env(safe-area-inset-bottom));
}

.profile-hero {
  display: flex;
  gap: 14px;
  align-items: center;
  margin: 14px 14px 12px;
  padding: 18px;
  color: #fff;
  background: linear-gradient(145deg, #172033, #2454d6);
  border-radius: 18px;
  box-shadow: var(--shadow-md);
}

.avatar-shell {
  display: grid;
  width: 78px;
  height: 78px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 50%;
}

.avatar-fallback {
  display: flex;
  width: 72px;
  height: 72px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: #fff;
  font-size: 28px;
  font-weight: 800;
  background: rgba(255, 255, 255, 0.18);
}

.identity {
  min-width: 0;
}

.nickname {
  font-size: 22px;
  font-weight: 800;
  line-height: 1.25;
}

.phone {
  margin-top: 6px;
  font-size: 14px;
  opacity: 0.76;
}

.invite-card,
.archive-card,
.profile-links,
.service-card,
.blacklist-card {
  margin: 0 14px 12px;
  overflow: hidden;
}

.invite-card,
.archive-card,
.service-card,
.blacklist-card {
  padding: 16px;
}

.archive-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.section-title {
  font-size: 17px;
  font-weight: 750;
}

.section-note {
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.45;
}

.invite-body {
  margin-top: 14px;
}

.invite-code-row {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 12px;
  background: #eef5ff;
  border-radius: var(--radius-sm);
}

.invite-code-row span,
.invite-stats span {
  display: block;
  color: var(--text-secondary);
  font-size: 12px;
}

.invite-code-row strong {
  display: block;
  margin-top: 4px;
  color: var(--primary-color);
  font-size: 20px;
  letter-spacing: 0;
}

.invite-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.invite-stats > div {
  padding: 12px;
  background: var(--surface-muted);
  border-radius: var(--radius-sm);
}

.invite-stats strong {
  display: block;
  margin-top: 6px;
  font-size: 16px;
}

.invite-rule {
  margin-top: 10px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
}

.invite-records {
  display: grid;
  gap: 8px;
  margin-top: 10px;
}

.invite-record {
  padding: 10px 12px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
}

.invite-record div,
.table-row {
  display: flex;
  justify-content: space-between;
  gap: 10px;
}

.invite-record small {
  display: block;
  margin-top: 4px;
  color: var(--text-secondary);
}

.archive-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.archive-item {
  min-width: 0;
  padding: 12px;
  background: #f6f8fc;
  border-radius: 12px;
}

.archive-wide {
  grid-column: 1 / -1;
}

.archive-item span {
  display: block;
  color: var(--text-muted);
  font-size: 12px;
}

.archive-item strong {
  display: block;
  margin-top: 6px;
  overflow: hidden;
  color: var(--text-color);
  font-size: 16px;
  font-weight: 800;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.service-qrs {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  margin-top: 14px;
}

.service-qr {
  display: grid;
  gap: 8px;
  justify-items: center;
  width: min(42vw, 150px);
}

.service-qr img {
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: #fff;
}

.service-qr span {
  color: var(--text-secondary);
  font-size: 12px;
}

.profile-links :deep(.van-cell__title) {
  font-weight: 650;
}

.blacklist-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.blacklist-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 12px;
  background: #f6f8fc;
  border-radius: 12px;
}

.blacklist-main {
  min-width: 0;
  flex: 1;
}

.blacklist-title {
  color: var(--text-color);
  font-size: 15px;
  font-weight: 800;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.blacklist-title span {
  margin-left: 6px;
  color: var(--primary-color);
  font-size: 13px;
}

.blacklist-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.blacklist-meta span {
  padding: 3px 7px;
  color: #4d5a6a;
  background: #eef5ff;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 650;
}

.blacklist-majors {
  margin-top: 8px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.logout-block {
  margin: 18px 14px 0;
}

.logout-block .van-button {
  min-height: 46px;
}

@media (max-width: 340px) {
  .profile-hero {
    align-items: flex-start;
  }

  .avatar-shell {
    width: 66px;
    height: 66px;
  }

  .avatar-fallback {
    width: 60px;
    height: 60px;
    font-size: 24px;
  }

  .invite-stats {
    grid-template-columns: 1fr;
  }
}
</style>
