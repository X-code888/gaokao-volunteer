<template>
  <div class="agent-page">
    <van-nav-bar title="代理后台" left-arrow @click-left="$router.back()" />

    <header class="agent-header">
      <div>
        <p class="eyebrow">代理工作台</p>
        <h1>{{ dashboard?.agent?.displayName || '代理后台' }}</h1>
        <p>查看归因客户、订单、退款和返现进度。</p>
      </div>
      <van-button size="small" type="primary" :loading="loading" @click="reload">刷新</van-button>
    </header>

    <section class="link-panel">
      <div>
        <span>完整专属链接</span>
        <strong>{{ agentUrl }}</strong>
      </div>
      <van-button size="small" type="primary" plain @click="copyAgentUrl">复制</van-button>
    </section>

    <section class="stat-strip">
      <div v-for="item in statItems" :key="item.label" class="metric">
        <span>{{ item.label }}</span>
        <strong>{{ item.value }}</strong>
      </div>
    </section>

    <van-tabs v-model:active="activeTab" sticky class="work-tabs">
      <van-tab title="客户跟进">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>客户跟进</h2>
              <p>包含只注册未下单客户，手机号用于后续跟进。</p>
            </div>
          </div>
          <div class="data-list">
            <article v-for="customer in dashboard?.customers || []" :key="customer.userId" class="customer-row">
              <div class="row-main">
                <div class="row-title">
                  <strong>{{ customer.phone || customer.nickname || customer.userId }}</strong>
                  <van-tag :type="customer.hasOrdered ? 'primary' : 'default'" plain>{{ customer.hasOrdered ? '已下单' : '未下单' }}</van-tag>
                  <van-tag v-if="customer.refundCount" type="danger" plain>有退款</van-tag>
                </div>
                <div class="row-meta">昵称 {{ customer.nickname || '-' }} · 注册 {{ formatTime(customer.userCreatedAt) }}</div>
                <div class="row-meta">首次归因 {{ formatTime(customer.firstSeenAt) }} · 最近归因 {{ formatTime(customer.lastSeenAt) }}</div>
                <div class="mini-metrics">
                  <span>订单 {{ customer.orderCount }}</span>
                  <span>已支付 {{ customer.paidOrderCount }}</span>
                  <span>支付 {{ money(customer.paidAmountCents) }}</span>
                  <span>退款 {{ customer.refundCount }}</span>
                  <span>退款额 {{ money(customer.refundAmountCents) }}</span>
                  <span>返现 {{ rebateStatusText(customer.latestRebateStatus || 'none') }}</span>
                </div>
              </div>
              <div class="side-status">
                <strong>{{ orderStatusText(customer.latestOrderStatus || '未下单') }}</strong>
                <span>{{ customer.latestOrderNo || '-' }}</span>
              </div>
            </article>
          </div>
          <van-empty v-if="!(dashboard?.customers || []).length" image-size="72" description="暂无归因客户" />
        </section>
      </van-tab>

      <van-tab title="推广订单">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>推广订单</h2>
              <p>显示客户手机号、支付时间、退款状态和退款时间。</p>
            </div>
          </div>
          <div class="data-list">
            <article v-for="order in dashboard?.orders || []" :key="order.orderNo" class="order-row">
              <div class="row-main">
                <div class="row-title">
                  <strong>{{ order.orderNo }}</strong>
                  <van-tag plain>{{ orderStatusText(order.status) }}</van-tag>
                  <van-tag v-if="order.refundStatus && order.refundStatus !== 'none'" type="danger" plain>{{ refundStatusText(order.refundStatus) }}</van-tag>
                </div>
                <div class="row-meta">客户 {{ order.user?.phone || '-' }} · 昵称 {{ order.user?.nickname || '-' }}</div>
                <div class="row-meta">创建 {{ formatTime(order.createdAt) }} · 支付 {{ formatTime(order.paidAt) }} · 退款 {{ formatTime(order.refundTime) }}</div>
              </div>
              <div class="amount-block">
                <strong>{{ money(order.paidAmountCents || order.amountCents) }}</strong>
                <span>退款 {{ money(order.refundAmountCents) }}</span>
              </div>
            </article>
          </div>
          <van-empty v-if="!(dashboard?.orders || []).length" image-size="72" description="暂无推广订单" />
        </section>
      </van-tab>

      <van-tab title="返现记录">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>返现记录</h2>
              <p>显示关联订单号、客户手机号、订单金额、返现金额和审核/打款状态。</p>
            </div>
          </div>
          <div class="data-list">
            <article v-for="rebate in dashboard?.rebates || []" :key="rebate.publicId" class="rebate-row">
              <div class="row-main">
                <div class="row-title">
                  <strong>{{ rebate.publicId }}</strong>
                  <van-tag plain>{{ rebateStatusText(rebate.status) }}</van-tag>
                </div>
                <div class="row-meta">订单 {{ rebate.orderNo || '-' }} · 客户 {{ rebate.customer?.phone || '-' }}</div>
                <div class="row-meta">订单金额 {{ money(rebate.orderAmountCents) }} · 比例 {{ percentText(rebate.percentBps) }} · 打款 {{ formatTime(rebate.paidAt) }}</div>
              </div>
              <strong class="amount">{{ money(rebate.amountCents) }}</strong>
            </article>
          </div>
          <van-empty v-if="!(dashboard?.rebates || []).length" image-size="72" description="暂无返现记录" />
        </section>
      </van-tab>

      <van-tab title="公开页与定价">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>公开页与定价</h2>
              <p>代理公开页不展示最低价、返现比例和封顶规则。</p>
            </div>
          </div>
          <van-form @submit="savePage">
            <van-cell-group inset>
              <van-field v-model="pageForm.displayName" label="名称" />
              <van-field v-model="pageForm.pageTitle" label="页面标题" />
              <van-field v-model="pageForm.pageIntro" label="页面介绍" rows="3" type="textarea" />
              <van-field v-model="pageForm.defaultPublicPriceYuan" type="number" label="代理全局价" placeholder="元" />
            </van-cell-group>
            <div class="hint-line">最低成交价：{{ money(dashboard?.agent?.minPriceCents || 0) }}，低于此价格会被后端拒绝。</div>
            <div class="form-actions">
              <van-button type="primary" native-type="submit">保存页面与价格</van-button>
            </div>
          </van-form>
        </section>
      </van-tab>

      <van-tab title="客户专属价">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>客户专属价</h2>
              <p>给指定客户单独设置成交价，不能低于管理员最低成交价。</p>
            </div>
          </div>
          <van-form @submit="saveCustomerPrice">
            <van-cell-group inset>
              <van-field v-model="customerForm.userId" type="digit" label="用户ID" placeholder="可选" />
              <van-field v-model="customerForm.customerPhone" type="tel" label="手机号" placeholder="推荐填写" />
              <van-field v-model="customerForm.customerEmail" label="邮箱" placeholder="可选" />
              <van-field v-model="customerForm.priceYuan" type="number" label="专属价" placeholder="元" />
              <van-field v-model="customerForm.note" label="备注" />
            </van-cell-group>
            <div class="form-actions">
              <van-button type="primary" native-type="submit">添加专属价</van-button>
            </div>
          </van-form>
          <div class="data-list price-list">
            <article v-for="price in dashboard?.customerPrices || []" :key="price.id" class="price-row">
              <strong>{{ money(price.priceCents) }}</strong>
              <span>用户 {{ price.userId || '-' }} · 手机 {{ price.customerPhone || '-' }} · {{ price.status }}</span>
              <small>{{ price.note || '无备注' }}</small>
            </article>
          </div>
        </section>
      </van-tab>
    </van-tabs>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'AgentDashboardPage' })

import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import { createCustomerPrice, getAgentDashboard, updateAgentPage } from '@/services/agent.service'

const router = useRouter()
const activeTab = ref(0)
const loading = ref(false)
const dashboard = ref<any>(null)
const pageForm = reactive({ displayName: '', pageTitle: '', pageIntro: '', defaultPublicPriceYuan: '' })
const customerForm = reactive({ userId: '', customerPhone: '', customerEmail: '', priceYuan: '', note: '' })

const agentUrl = computed(() => dashboard.value?.agent?.publicUrl || (dashboard.value?.agent?.code ? `${window.location.origin}/a/${dashboard.value.agent.code}` : '-'))
const statItems = computed(() => {
  const stats = dashboard.value?.stats || {}
  return [
    { label: '访问', value: stats.visits || 0 },
    { label: '归因客户', value: stats.attributedCustomers || 0 },
    { label: '订单', value: stats.orders || 0 },
    { label: '付款', value: stats.paidOrders || 0 },
    { label: '支付金额', value: money(stats.paidAmountCents || 0) },
    { label: '退款金额', value: money(stats.refundAmountCents || 0) },
    { label: '待审返现', value: money(stats.pendingRebateCents || 0) },
  ]
})

function centsFromYuan(value: string | number) {
  return Math.round(Number(value || 0) * 100)
}
function yuanFromCents(value: number) {
  return (Number(value || 0) / 100).toFixed(2).replace(/\.00$/, '')
}
function money(cents?: number | null) {
  return `¥${(Number(cents || 0) / 100).toFixed(2)}`
}
function percentText(bps?: number | null) {
  return `${(Number(bps || 0) / 100).toFixed(2).replace(/\.00$/, '')}%`
}
function formatTime(value?: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
function orderStatusText(status: string) {
  const labels: Record<string, string> = {
    pending: '待支付',
    created: '已创建',
    paid: '已支付',
    access_granted: '已开通',
    refunded: '已退款',
    未下单: '未下单',
  }
  return labels[status] || status
}
function refundStatusText(status: string) {
  const labels: Record<string, string> = { requested: '退款申请', succeeded: '退款成功', rejected: '退款驳回', none: '无退款' }
  return labels[status] || status
}
function rebateStatusText(status: string) {
  const labels: Record<string, string> = { pending_review: '待审核', approved: '已通过待打款', rejected: '已驳回', paid: '已打款', voided: '已冲正', none: '无返现' }
  return labels[status] || status
}
function fillForm() {
  const agent = dashboard.value?.agent
  if (!agent) return
  pageForm.displayName = agent.displayName || ''
  pageForm.pageTitle = agent.pageTitle || ''
  pageForm.pageIntro = agent.pageIntro || ''
  pageForm.defaultPublicPriceYuan = yuanFromCents(agent.defaultPublicPriceCents || 0)
}
async function reload() {
  loading.value = true
  try {
    dashboard.value = await getAgentDashboard()
    fillForm()
  } catch (error: any) {
    dashboard.value = null
    showToast(error?.message || '请先使用代理账号登录')
    router.replace({ name: 'login', query: { redirect: '/agent' } })
  } finally {
    loading.value = false
  }
}
async function copyAgentUrl() {
  if (!dashboard.value?.agent?.code) {
    showToast('请先使用代理账号登录')
    router.replace({ name: 'login', query: { redirect: '/agent' } })
    return
  }
  try {
    await navigator.clipboard.writeText(agentUrl.value)
    showToast('代理专属网址已复制')
  } catch {
    showToast(agentUrl.value)
  }
}
async function savePage() {
  try {
    await updateAgentPage({
      displayName: pageForm.displayName,
      pageTitle: pageForm.pageTitle,
      pageIntro: pageForm.pageIntro,
      defaultPublicPriceCents: centsFromYuan(pageForm.defaultPublicPriceYuan),
    })
    showToast('页面与代理价已保存')
    reload()
  } catch (error: any) {
    showToast(error?.message || '保存失败')
  }
}
async function saveCustomerPrice() {
  try {
    await createCustomerPrice({
      userId: customerForm.userId ? Number(customerForm.userId) : undefined,
      customerPhone: customerForm.customerPhone || undefined,
      customerEmail: customerForm.customerEmail || undefined,
      priceCents: centsFromYuan(customerForm.priceYuan),
      note: customerForm.note || undefined,
    })
    showToast('客户专属价已添加')
    customerForm.userId = ''
    customerForm.customerPhone = ''
    customerForm.customerEmail = ''
    customerForm.priceYuan = ''
    customerForm.note = ''
    reload()
  } catch (error: any) {
    showToast(error?.message || '添加失败')
  }
}

onMounted(reload)
</script>

<style scoped>
.agent-page {
  min-height: 100vh;
  background: #f5f7fb;
  color: #182235;
  padding-bottom: 32px;
}

.agent-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 22px 12px;
}

.eyebrow {
  margin: 0 0 6px;
  color: #0f7a5f;
  font-size: 12px;
  font-weight: 800;
}

h1,
h2 {
  margin: 0;
  line-height: 1.25;
}

h1 {
  font-size: 26px;
}

h2 {
  font-size: 18px;
}

.agent-header p,
.panel p,
.row-meta,
.hint-line,
.price-row span,
.price-row small {
  color: #667085;
  font-size: 13px;
  line-height: 1.55;
}

.agent-header p {
  margin: 6px 0 0;
}

.link-panel,
.metric,
.panel {
  border: 1px solid #dde5f2;
  background: #fff;
  border-radius: 8px;
}

.link-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0 14px 14px;
  padding: 14px;
}

.link-panel span {
  display: block;
  color: #667085;
  font-size: 12px;
}

.link-panel strong {
  display: block;
  margin-top: 4px;
  color: #1b65d8;
  font-size: 14px;
  overflow-wrap: anywhere;
}

.stat-strip {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 10px;
  padding: 0 14px 14px;
}

.metric {
  padding: 12px;
}

.metric span {
  color: #667085;
  font-size: 12px;
}

.metric strong {
  display: block;
  margin-top: 4px;
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}

.work-tabs {
  --van-tabs-bottom-bar-color: #0f7a5f;
}

.panel {
  margin: 14px;
  padding: 16px;
}

.panel-head {
  margin-bottom: 12px;
}

.panel-head p {
  margin: 5px 0 0;
}

.data-list {
  display: grid;
  gap: 10px;
}

.customer-row,
.order-row,
.rebate-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  border: 1px solid #e5ebf5;
  background: #f9fbff;
  border-radius: 8px;
}

.row-main {
  min-width: 0;
}

.row-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.row-title strong,
.row-meta {
  overflow-wrap: anywhere;
}

.mini-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.mini-metrics span {
  padding: 3px 7px;
  color: #2f4a40;
  background: #eaf8f3;
  border-radius: 999px;
  font-size: 12px;
}

.side-status,
.amount-block {
  display: grid;
  gap: 4px;
  text-align: right;
  flex: 0 0 auto;
}

.side-status span,
.amount-block span {
  color: #667085;
  font-size: 12px;
}

.amount,
.amount-block strong {
  color: #0a7a5a;
  font-variant-numeric: tabular-nums;
}

.hint-line {
  margin: 10px 16px 0;
}

.form-actions {
  display: flex;
  padding: 14px 16px 0;
}

.price-list {
  margin-top: 14px;
}

.price-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  padding: 10px 12px;
  border: 1px solid #e5ebf5;
  background: #f9fbff;
  border-radius: 8px;
}

@media (max-width: 1080px) {
  .stat-strip {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (max-width: 680px) {
  .agent-header,
  .link-panel,
  .customer-row,
  .order-row,
  .rebate-row {
    align-items: stretch;
    flex-direction: column;
  }

  .stat-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .side-status,
  .amount-block {
    text-align: left;
  }

  .price-row {
    grid-template-columns: 1fr;
  }
}
</style>
