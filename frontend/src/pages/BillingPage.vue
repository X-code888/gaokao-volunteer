<template>
  <div class="page-container billing-page">
    <van-nav-bar title="订单与授权" left-arrow @click-left="$router.back()" />

    <section v-if="agentCode" class="surface-card billing-card agent-billing-card">
      <div class="agent-badge">代理专属通道</div>
      <div class="agent-billing-title">{{ agentPage?.displayName || '代理价格已生效' }}</div>
      <div class="panel-note">
        当前登录和下单会保留代理编号 {{ agentCode }}。
        <span v-if="agentPage">代理价：{{ money(agentPage.publicPriceCents) }}</span>
      </div>
    </section>

    <section class="surface-card billing-card">
      <div class="panel-title">AI 专家成绩档案授权</div>
      <div class="panel-note">
        智能推荐免费使用；AI 专家报告、AI 咨询、志愿表生成复核和导出需要按成绩档案开通授权。
        权益绑定当前成绩档案，按省份 + 总分 + 位次识别。
      </div>
      <div class="service-deadline">系统服务到 2026年7月9日。</div>
      <div v-if="accessSummary?.profiles?.length" class="access-summary">
        <div v-for="item in accessSummary.profiles" :key="item.id" class="access-row">
          <div class="access-main">
            <strong>{{ accessProfileTitle(item) }}</strong>
            <div class="row-meta">{{ accessProfileMeta(item) }}</div>
          </div>
          <span class="access-badge" :class="`status-${item.accessStatus}`">{{ accessStatusText(item) }}</span>
        </div>
      </div>
      <van-empty v-else image-size="64" description="暂无已锁定成绩档案" />
      <van-button block type="primary" :loading="creating" @click="createOrderFromProfile">
        确认当前成绩并创建订单
      </van-button>
    </section>

    <section class="surface-card billing-card">
      <div class="panel-title">兑换码开通</div>
      <div class="panel-note">
        兑换码会绑定你当前个人信息里的省份、总分和位次。兑换前请先确认当前资料是你要使用的那一份。
      </div>
      <div class="service-deadline">系统服务到 2026年7月9日。</div>
      <div class="redeem-actions">
        <van-button size="small" plain type="primary" @click="$router.push('/profile/form')">去修改分数和位次</van-button>
      </div>
      <van-form @submit="redeemWithCode">
        <van-cell-group inset>
          <van-field v-model="redeemForm.code" label="兑换码" placeholder="GK-XXXX-XXXX-XXXX-XXXX" />
        </van-cell-group>
        <div class="form-actions">
          <van-button block type="primary" native-type="submit" :loading="redeeming">兑换并开通</van-button>
        </div>
      </van-form>
      <div v-if="redeemResult" class="redeem-result">
        <strong>已开通</strong>
        <p>{{ redeemResult.accessPassId }}</p>
      </div>
    </section>

    <section class="surface-card billing-card">
      <div class="panel-title">我的订单</div>
      <div class="order-list">
        <div v-for="order in orders" :key="order.orderNo" class="order-row">
          <div>
            <strong>{{ order.subject }}</strong>
            <div class="row-meta">
              {{ order.orderNo }} · {{ orderResultText(order.result || order.status) }} · {{ order.provider }}
              <span v-if="order.agentCode"> · 代理 {{ order.agentCode }}</span>
            </div>
          </div>
          <span>{{ money(order.amountCents) }}</span>
        </div>
      </div>
      <van-empty v-if="!orders.length" image-size="72" description="暂无订单" />
    </section>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'BillingPage' })

import { computed, onMounted, reactive, ref } from 'vue'
import { showDialog, showToast } from 'vant'
import { useUserStore } from '@/stores/user.store'
import { getAgentCode, saveAgentCode } from '@/utils/agentContext'
import { useRoute } from 'vue-router'
import { createPaymentOrder, getAgentPublicPage, getPaymentOrders, getScoreProfileAccessSummary, redeemCode } from '@/services/payment.service'
import type { AgentPublicPage, PaymentOrderVo, RedeemCodeResult, ScoreProfileAccessSummary } from '@/types/payment.type'

const route = useRoute()
const userStore = useUserStore()
const orders = ref<PaymentOrderVo[]>([])
const creating = ref(false)
const redeeming = ref(false)
const agentPage = ref<AgentPublicPage | null>(null)
const accessSummary = ref<ScoreProfileAccessSummary | null>(null)
const redeemResult = ref<RedeemCodeResult | null>(null)
const redeemForm = reactive({ code: '' })
const routeAgentCode = typeof route.query.agentCode === 'string'
  ? saveAgentCode(route.query.agentCode)
  : typeof route.query.agent === 'string'
    ? saveAgentCode(route.query.agent)
    : ''
const agentCode = computed(() => routeAgentCode || getAgentCode())
function money(cents: number) {
  return `¥${(Number(cents || 0) / 100).toFixed(2)}`
}

function accessProfileTitle(item: ScoreProfileAccessSummary['profiles'][number]): string {
  return `${item.province || '--'} · ${item.subjectType || '--'} · 位次 ${item.rank || '--'}${item.score ? ` · 分数 ${item.score}` : ''}`
}

function formatSubjectScores(item: ScoreProfileAccessSummary['profiles'][number]): string {
  const scores = item.subjectScores || {}
  const entries = Object.entries(scores).filter(([, value]) => value !== null && value !== undefined)
  return entries.length ? entries.map(([key, value]) => `${key}${value}`).join('、') : ''
}

function normalizeSelectedSubjectsForAccess(value: unknown): string[] | undefined {
  if (Array.isArray(value)) return value.map(String).filter(Boolean)
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean)
    } catch {
      return value.split(/[,，、]/).map((item) => item.trim()).filter(Boolean)
    }
  }
  return undefined
}

function accessProfileMeta(item: ScoreProfileAccessSummary['profiles'][number]): string {
  const subjectScores = formatSubjectScores(item)
  const pieces = [
    item.examMode || '',
    item.firstSubject || '',
    item.selectedSubjects?.length ? item.selectedSubjects.join('、') : '',
    subjectScores ? `各科 ${subjectScores}` : '',
    item.orderNo ? `订单 ${item.orderNo}` : '',
    item.accessGrantedAt ? `开通 ${item.accessGrantedAt.slice(0, 16).replace('T', ' ')}` : '',
  ].filter(Boolean)
  return pieces.length ? pieces.join(' · ') : '成绩档案已锁定'
}

function accessStatusText(item: ScoreProfileAccessSummary['profiles'][number]): string {
  if (item.accessStatus === 'free') return '免费可用'
  if (item.accessStatus === 'paid') return '已购买'
  if (item.accessStatus === 'redeemed') return '兑换码可用'
  return '未开通'
}

function orderResultText(status: string) {
  const labels: Record<string, string> = {
    pending_payment: '待人工确认支付',
    paid_access_active: '已支付并开通',
    refunded_access_revoked: '已退款并撤权',
    refund_requested_pending_manual_review: '退款审核中',
    pending: '待支付',
    created: '已创建',
    access_granted: '已开通',
    paid: '已支付',
    refunded: '已退款',
  }
  return labels[status] || status || '未知状态'
}

async function loadOrders() {
  orders.value = await getPaymentOrders()
}

async function loadAccessSummary() {
  try {
    accessSummary.value = await getScoreProfileAccessSummary()
  } catch {
    accessSummary.value = null
  }
}

async function loadAgentPage() {
  if (!agentCode.value) return
  try {
    agentPage.value = await getAgentPublicPage(agentCode.value)
  } catch {
    agentPage.value = null
  }
}

async function createOrderFromProfile() {
  const info = userStore.userInfo
  if (!info?.province || !info.subjectType || !info.score || !info.rank) {
    showToast('请先填写省份、科类、总分和位次')
    return
  }
  await showDialog({
    title: '确认成绩信息',
    message: `省份：${info.province}\n科类：${info.subjectType}\n总分：${info.score}\n位次：${info.rank}\n\n成绩档案确认后会锁定。改核心成绩字段需新建档案并重新付款；付款后 1 小时内填错可联系客服申请人工更正。`,
    showCancelButton: true,
  })
  creating.value = true
  try {
    const result = await createPaymentOrder({
      province: info.province,
      subjectType: info.subjectType,
      score: info.score,
      rank: info.rank,
      subjectScores: info.subjectScores,
      selectedSubjects: normalizeSelectedSubjectsForAccess(info.selectedSubjects),
      examMode: info.examMode || undefined,
      firstSubject: info.firstSubject || undefined,
      agentCode: agentCode.value || undefined,
    })
    if (result.freeAccessGranted) {
      showToast('代理免费授权已开通，不会生成订单')
    } else {
      showToast(result.accessGranted ? '已有可用授权' : '订单已创建，请联系客服确认支付')
    }
    await Promise.all([loadOrders(), loadAccessSummary()])
  } catch (error: any) {
    const response = error?.response?.data || error?.data
    if (response?.code === 'SCORE_PROFILE_ACCESS_REQUIRED') {
      showToast(response.message || '你当前的成绩档案未购买授权')
      return
    }
    showToast(error?.message || '创建订单失败')
  } finally {
    creating.value = false
  }
}

async function redeemWithCode() {
  const info = userStore.userInfo
  if (!info?.province || !info.subjectType || !info.score || !info.rank) {
    showToast('请先确认当前个人信息里的省份、科类、分数和位次')
    return
  }
  if (!redeemForm.code.trim()) {
    showToast('请输入兑换码')
    return
  }
  redeeming.value = true
  try {
    const result = await redeemCode({
      code: redeemForm.code.trim(),
      province: info.province,
      subjectType: info.subjectType,
      score: info.score,
      rank: info.rank,
      subjectScores: info.subjectScores,
      selectedSubjects: normalizeSelectedSubjectsForAccess(info.selectedSubjects),
      examMode: info.examMode || undefined,
      firstSubject: info.firstSubject || undefined,
    })
    redeemResult.value = result
    redeemForm.code = ''
    showToast('兑换成功，AI 能力已开通')
    await Promise.all([loadOrders(), loadAccessSummary()])
  } catch (error: any) {
    const message = error?.apiMessage || error?.response?.data?.message || error?.message || '兑换失败'
    showToast(message)
  } finally {
    redeeming.value = false
  }
}

onMounted(async () => {
  await userStore.fetchProfile()
  await Promise.all([loadAgentPage(), loadOrders(), loadAccessSummary()])
})
</script>

<style scoped>
.billing-card,
.agent-billing-card {
  margin: 14px;
  padding: 16px;
}

.agent-billing-card {
  background: linear-gradient(135deg, #eef5ff, #ffffff);
}

.agent-badge {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 0 10px;
  color: #17406f;
  background: #dbeafe;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
}

.agent-billing-title {
  margin-top: 10px;
  font-size: 18px;
  font-weight: 800;
}

.panel-title {
  margin-bottom: 8px;
  font-size: 18px;
  font-weight: 800;
}

.panel-note,
.row-meta {
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
}

.panel-note {
  margin-bottom: 14px;
}

.service-deadline {
  margin: 0 0 14px;
  padding: 10px 12px;
  border: 1px solid #fed7aa;
  border-radius: var(--radius-sm);
  background: #fff7ed;
  color: #9a3412;
  font-size: 13px;
  font-weight: 800;
  line-height: 1.5;
}

.redeem-actions {
  margin-bottom: 12px;
}

.redeem-result {
  margin-top: 12px;
  padding: 12px;
  border-radius: var(--radius-sm);
  background: #eef2ff;
  color: #1e3a8a;
}

.redeem-result strong,
.redeem-result p {
  display: block;
  margin: 0;
}

.agent-free-note {
  margin-bottom: 14px;
  padding: 10px 12px;
  color: #176b3a;
  background: #e9f8ef;
  border: 1px solid #bfe8cf;
  border-radius: var(--radius-sm);
  font-size: 13px;
  line-height: 1.6;
}

.access-summary {
  display: grid;
  gap: 8px;
  margin: 14px 0;
}

.access-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  border-radius: var(--radius-sm);
  background: var(--surface-muted);
}

.access-main {
  min-width: 0;
}

.access-main strong {
  display: block;
  font-size: 14px;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.access-badge {
  flex: 0 0 auto;
  padding: 4px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
}

.access-badge.status-free {
  color: #0f766e;
  background: #ccfbf1;
}

.access-badge.status-paid {
  color: #1d4ed8;
  background: #dbeafe;
}

.access-badge.status-redeemed {
  color: #7c3aed;
  background: #f3e8ff;
}

.access-badge.status-none {
  color: #7c2d12;
  background: #ffedd5;
}

.panel-note span {
  display: block;
  margin-top: 4px;
  color: #17406f;
  font-weight: 800;
}

.order-list {
  display: grid;
  gap: 10px;
}

.order-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  border-radius: var(--radius-sm);
  background: var(--surface-muted);
}

.order-row > div {
  min-width: 0;
}

.order-row strong,
.row-meta {
  overflow-wrap: anywhere;
}

.order-row span {
  flex: 0 0 auto;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
</style>
