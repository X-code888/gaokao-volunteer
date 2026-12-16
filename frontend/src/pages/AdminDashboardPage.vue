<template>
  <div class="admin-page">
    <van-nav-bar title="管理员后台" left-arrow @click-left="$router.back()" />

    <header class="admin-header">
      <div>
        <p class="eyebrow">运营工作台</p>
        <h1>代理、订单、返现和记账统一管理</h1>
      </div>
      <van-button size="small" type="primary" :loading="loading" @click="reload">刷新</van-button>
    </header>

    <section class="stat-strip">
      <div v-for="item in stats" :key="item.label" class="metric">
        <span>{{ item.label }}</span>
        <strong>{{ item.value }}</strong>
      </div>
    </section>

    <van-tabs v-model:active="activeTab" class="work-tabs" sticky>
      <van-tab title="概览">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>全局价格</h2>
              <p>管理员只维护全局公开价和最低成交价，代理公开价与客户专属价由代理后台设置。</p>
            </div>
          </div>
          <van-form @submit="savePricing">
            <van-cell-group inset>
              <van-field v-model="pricingForm.defaultPriceYuan" type="number" label="全局公开价" placeholder="元" />
              <van-field v-model="pricingForm.minPriceYuan" type="number" label="最低成交价" placeholder="元" />
            </van-cell-group>
            <div class="form-actions">
              <van-button type="primary" native-type="submit">保存全局价格</van-button>
            </div>
          </van-form>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>财务摘要</h2>
              <p>按流水类型统计收入、退款、返现计提和打款。</p>
            </div>
          </div>
          <div class="compact-grid">
            <div v-for="item in financeSummary" :key="`${item.type}-${item.direction}`" class="compact-row">
              <span>{{ ledgerTypeText(item.type) }} / {{ directionText(item.direction) }}</span>
              <strong>{{ money(item.amountCents) }}</strong>
              <small>{{ item.count }} 笔</small>
            </div>
          </div>
          <van-empty v-if="!financeSummary.length" image-size="72" description="暂无财务流水" />
        </section>
      </van-tab>

      <van-tab title="代理">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>保存代理</h2>
              <p>绑定代理账号、设置 code、状态和返现比例。code 留空会自动生成。</p>
            </div>
          </div>
          <van-form @submit="saveAgent">
            <van-cell-group inset>
              <van-field v-model="agentForm.userPhone" label="绑定账号" placeholder="手机号或管理员设定账号" />
              <van-field v-model="agentForm.code" label="代理 code" placeholder="留空自动生成" />
              <van-field v-model="agentForm.displayName" label="代理名称" placeholder="例如 张老师" />
              <van-field v-model="agentForm.status" label="状态" placeholder="active / disabled" />
              <van-field v-model="agentForm.rebatePercent" type="number" label="返现比例" placeholder="例如 20" />
            </van-cell-group>
            <div class="form-actions">
              <van-button type="primary" native-type="submit">保存代理</van-button>
            </div>
          </van-form>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>代理列表</h2>
              <p>查看账号、专属链接、客户、订单、退款和返现统计。</p>
            </div>
          </div>
          <div class="data-list">
            <article v-for="agent in agents" :key="agent.code" class="agent-row">
              <div class="row-main">
                <div class="row-title">
                  <strong>{{ agent.displayName }}</strong>
                  <van-tag :type="agent.status === 'active' ? 'success' : 'default'" plain>{{ agent.status }}</van-tag>
                </div>
                <div class="row-meta">
                  账号 {{ agent.phone || '-' }} · code {{ agent.code }} · 公开价 {{ money(agent.defaultPublicPriceCents) }} · 最低价 {{ money(agent.minPriceCents) }} · 返现 {{ percentText(agent.rebatePercentBps) }}
                </div>
                <div class="link-line">{{ agent.publicUrl }}</div>
                <div class="mini-metrics">
                  <span>访问 {{ agent.visitCount || 0 }}</span>
                  <span>归因客户 {{ agent.attributedCustomerCount || 0 }}</span>
                  <span>下单 {{ agent.orderUserCount || 0 }}</span>
                  <span>支付 {{ agent.paidUserCount || 0 }}</span>
                  <span>退款 {{ agent.refundUserCount || 0 }}</span>
                  <span>支付额 {{ money(agent.paidAmountCents) }}</span>
                  <span>返现 {{ money(agent.rebateAmountCents) }}</span>
                </div>
              </div>
              <div class="row-actions">
                <van-button size="small" plain type="primary" @click="copyText(agent.publicUrl)">复制链接</van-button>
                <van-button size="small" type="primary" @click="openAgentDetail(agent)">详情</van-button>
              </div>
            </article>
          </div>
          <van-empty v-if="!agents.length" image-size="72" description="暂无代理" />
        </section>
      </van-tab>

      <van-tab title="订单">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>订单管理</h2>
              <p>人工确认支付、退款申请、客服处理和成绩更正仍需要操作密码。</p>
            </div>
          </div>
          <div class="data-list">
            <article v-for="order in orders" :key="order.orderNo" class="order-row">
              <div class="row-main">
                <div class="row-title">
                  <strong>{{ order.orderNo }}</strong>
                  <van-tag plain>{{ orderStatusText(order.result || order.status) }}</van-tag>
                </div>
                <div class="row-meta">
                  {{ order.user?.phone || '未知用户' }} · {{ money(order.paidAmountCents || order.amountCents) }}
                  <span v-if="order.agentCode"> · 代理 {{ order.agentCode }}</span>
                </div>
                <div class="row-meta">创建 {{ formatTime(order.createdAt) }}<span v-if="order.paidAt"> · 支付 {{ formatTime(order.paidAt) }}</span></div>
              </div>
              <div class="row-actions">
                <van-button size="small" plain type="primary" @click="confirmOrder(order)">确认支付</van-button>
                <van-button size="small" plain type="warning" @click="supportResult(order)">客服</van-button>
                <van-button size="small" plain type="success" @click="correctOrder(order)">改成绩</van-button>
                <van-button size="small" plain type="danger" @click="refundOrder(order)">退款</van-button>
              </div>
            </article>
          </div>
          <van-empty v-if="!orders.length" image-size="72" description="暂无订单" />
        </section>
      </van-tab>

      <van-tab title="返现">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>返现审核</h2>
              <p>包含代理返现和普通用户邀请返现，第一版仍为人工审核、线下打款。</p>
            </div>
          </div>
          <div class="data-list">
            <article v-for="rebate in rebates" :key="rebate.publicId" class="rebate-row">
              <div class="row-main">
                <div class="row-title">
                  <strong>{{ rebate.publicId }}</strong>
                  <van-tag :type="rebate.rebateKind === 'agent' ? 'primary' : 'success'" plain>{{ rebateKindText(rebate.rebateKind) }}</van-tag>
                  <van-tag plain>{{ rebateStatusText(rebate.status) }}</van-tag>
                </div>
                <div class="row-meta">
                  订单 {{ rebate.orderNo || '-' }} · 客户 {{ rebate.customer?.phone || rebate.customerPhone || '-' }} · 订单 {{ money(rebate.orderAmountCents) }} · 返现 {{ money(rebate.amountCents) }}
                </div>
                <div class="row-meta" v-if="rebate.agent">代理 {{ rebate.agent.displayName || rebate.agent.code }}</div>
                <div class="row-meta" v-if="rebate.inviter">邀请人 {{ rebate.inviter.phone || rebate.inviter.nickname || rebate.inviter.id }}</div>
              </div>
              <div class="row-actions">
                <van-button size="small" plain type="primary" @click="reviewRebateItem(rebate.publicId, 'approved')">通过</van-button>
                <van-button size="small" plain type="danger" @click="reviewRebateItem(rebate.publicId, 'rejected')">驳回</van-button>
                <van-button size="small" type="success" @click="reviewRebateItem(rebate.publicId, 'paid')">打款</van-button>
              </div>
            </article>
          </div>
          <van-empty v-if="!rebates.length" image-size="72" description="暂无返现记录" />
        </section>
      </van-tab>

      <van-tab title="记账台">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>流水筛选</h2>
              <p>查看订单收入、退款支出、返现计提、返现打款和手工调整。</p>
            </div>
          </div>
          <van-form @submit="loadLedger">
            <van-cell-group inset>
              <van-field v-model="ledgerFilter.type" label="类型" placeholder="order_income / refund / manual_adjustment" />
              <van-field v-model="ledgerFilter.direction" label="方向" placeholder="credit / debit" />
              <van-field v-model="ledgerFilter.agentId" type="digit" label="代理ID" placeholder="可选" />
              <van-field v-model="ledgerFilter.orderNo" label="订单号" placeholder="可选" />
              <van-field v-model="ledgerFilter.dateFrom" label="开始时间" placeholder="2026-06-01" />
              <van-field v-model="ledgerFilter.dateTo" label="结束时间" placeholder="2026-06-30" />
            </van-cell-group>
            <div class="form-actions">
              <van-button type="primary" native-type="submit">查询流水</van-button>
            </div>
          </van-form>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>手工记账</h2>
              <p>只追加流水，不编辑、不删除。错误账通过反向流水调整。</p>
            </div>
          </div>
          <van-form @submit="saveManualLedger">
            <van-cell-group inset>
              <van-field label="类型" model-value="手工调整 manual_adjustment" readonly />
              <van-field label="收支方向">
                <template #input>
                  <van-radio-group v-model="manualLedgerForm.direction" direction="horizontal">
                    <van-radio name="credit">收入</van-radio>
                    <van-radio name="debit">支出</van-radio>
                  </van-radio-group>
                </template>
              </van-field>
              <van-field v-model="manualLedgerForm.amountYuan" type="number" label="金额" placeholder="元" />
              <van-field v-model="manualLedgerForm.subject" label="摘要" placeholder="例如 线下补贴调整" />
              <van-field v-model="manualLedgerForm.agentId" type="digit" label="关联代理ID" placeholder="可选" />
              <van-field v-model="manualLedgerForm.userId" type="digit" label="关联用户ID" placeholder="可选" />
              <van-field v-model="manualLedgerForm.orderNo" label="关联订单号" placeholder="可选" />
              <van-field v-model="manualLedgerForm.evidenceUrl" label="凭证链接" placeholder="可选" />
              <van-field v-model="manualLedgerForm.note" label="备注" type="textarea" rows="2" placeholder="可选" />
              <van-field v-model="manualLedgerForm.operationPassword" type="password" label="操作密码" placeholder="不保存" />
            </van-cell-group>
            <div class="form-actions">
              <van-button type="primary" native-type="submit">追加手工流水</van-button>
            </div>
          </van-form>
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>财务流水</h2>
              <p>按发生时间倒序显示最近流水。</p>
            </div>
          </div>
          <div class="data-list">
            <article v-for="entry in ledger" :key="entry.entryNo" class="ledger-row">
              <div class="row-main">
                <div class="row-title">
                  <strong>{{ ledgerTypeText(entry.type) }}</strong>
                  <van-tag :type="entry.direction === 'credit' ? 'success' : 'warning'" plain>{{ directionText(entry.direction) }}</van-tag>
                </div>
                <div class="row-meta">{{ entry.subject || entry.entryNo }}</div>
                <div class="row-meta">
                  {{ formatTime(entry.occurredAt) }} · 订单 {{ entry.orderNo || '-' }} · 代理 {{ entry.agentCode || '-' }} · 用户 {{ entry.userPhone || '-' }}
                </div>
              </div>
              <strong class="amount">{{ money(entry.amountCents) }}</strong>
            </article>
          </div>
          <van-empty v-if="!ledger.length" image-size="72" description="暂无流水" />
        </section>
      </van-tab>

      <van-tab title="授权">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>兑换码生成</h2>
              <p>批量生成一次性兑换码。明文只在生成后显示一次，请及时复制保存。</p>
            </div>
          </div>
          <van-form @submit="generateCodes">
            <van-cell-group inset>
              <van-field v-model="redeemForm.count" type="digit" label="生成数量" placeholder="1-200" />
              <van-field v-model="redeemForm.volunteerTableQuotaTotal" type="digit" label="志愿表次数" placeholder="默认 3，留空为无限" />
              <van-field v-model="redeemForm.note" label="批次备注" placeholder="可选" />
            </van-cell-group>
            <div class="form-actions">
              <van-button type="primary" native-type="submit">生成兑换码</van-button>
              <van-button v-if="generatedCodes.length" plain type="primary" native-type="button" @click="copyGeneratedCodes">复制本批</van-button>
              <van-button v-if="generatedCodes.length" plain type="success" native-type="button" @click="downloadGeneratedCodes">导出 TXT</van-button>
            </div>
          </van-form>
          <div v-if="generatedCodes.length" class="code-grid">
            <div v-for="code in generatedCodes" :key="code" class="code-chip">{{ code }}</div>
          </div>
          <div v-if="redeemBatches.length" class="redeem-summary">
            <span><b>{{ redeemBatchSummary.totalBatches }}</b> 批次总数</span>
            <span><b>{{ redeemBatchSummary.usedBatches }}</b> 有使用记录</span>
            <span><b>{{ redeemBatchSummary.freshBatches }}</b> 尚未使用</span>
            <span><b>{{ redeemBatchSummary.usedCodes }}</b> 已使用兑换码</span>
          </div>
          <div v-if="redeemBatches.length" class="redeem-toolbar">
            <van-button size="small" plain type="primary" native-type="button" @click="expandUsedRedeemBatches">展开有使用记录</van-button>
            <van-button size="small" plain type="primary" native-type="button" @click="expandAllRedeemBatches">展开全部</van-button>
            <van-button size="small" plain native-type="button" @click="collapseAllRedeemBatches">全部收起</van-button>
          </div>
          <div class="redeem-batch-groups">
            <section v-for="group in redeemBatchGroups" :key="group.key" v-show="group.items.length" class="redeem-batch-group">
              <div class="batch-group-head">
                <h3>{{ group.title }}</h3>
                <span>{{ group.items.length }} 个批次</span>
              </div>
              <div class="redeem-batches">
                <article v-for="batch in group.items" :key="batch.batchId" class="redeem-batch-card" :class="{ 'is-open': isRedeemBatchExpanded(batch.batchId) }">
                  <div class="batch-summary-row" role="button" tabindex="0" @click="toggleRedeemBatch(batch.batchId)" @keyup.enter="toggleRedeemBatch(batch.batchId)">
                    <div>
                      <div class="row-title">
                        <strong>{{ batch.batchId }}</strong>
                        <van-tag plain>{{ batch.note || '无备注' }}</van-tag>
                        <van-tag v-if="batch.usedCount || batch.disabledCount" type="primary" plain>有使用记录</van-tag>
                      </div>
                      <div class="row-meta">
                        创建 {{ formatTime(batch.createdAt) }} · 最近更新 {{ formatTime(batch.updatedAt) }}
                        <span v-if="batch.latestUsedAt"> · 最近使用 {{ formatTime(batch.latestUsedAt) }}</span>
                      </div>
                      <div class="row-meta">志愿表生成 {{ batch.quotaUsed }} 次 · {{ batch.quotaSummary }}</div>
                    </div>
                    <div class="batch-stats">
                      <span><b>{{ batch.totalCount }}</b> 总数</span>
                      <span class="is-unused"><b>{{ batch.unusedCount }}</b> 未使用</span>
                      <span class="is-used"><b>{{ batch.usedCount }}</b> 已使用</span>
                      <span class="is-disabled"><b>{{ batch.disabledCount }}</b> 已撤销</span>
                    </div>
                    <div class="batch-actions" @click.stop>
                      <van-button size="small" plain type="primary" native-type="button" @click="adjustBatchQuota(batch)">调整次数</van-button>
                    </div>
                    <span class="batch-toggle">{{ isRedeemBatchExpanded(batch.batchId) ? '收起' : '展开' }}</span>
                  </div>

                  <div v-if="isRedeemBatchExpanded(batch.batchId)" class="status-columns">
                    <section v-for="section in redeemStatusSections" :key="section.key" class="status-section">
                      <div class="status-section-head">
                        <strong>{{ section.title }}</strong>
                        <span>{{ batch.codes[section.key].length }} 个</span>
                      </div>
                      <div class="data-list compact-redeem-list">
                        <article v-for="item in batch.codes[section.key]" :key="item.id" class="redeem-row">
                          <div class="row-main">
                            <div class="row-title">
                              <strong>{{ item.codePreview }}</strong>
                              <van-tag :type="redeemStatusTagType(item.status)" plain>{{ redeemStatusText(item.status) }}</van-tag>
                            </div>
                            <div class="row-meta">创建 {{ formatTime(item.createdAt) }}</div>
                            <div v-if="item.usedAt || item.disabledAt" class="row-meta">
                              <span v-if="item.usedAt">使用 {{ formatTime(item.usedAt) }}</span>
                              <span v-if="item.disabledAt">{{ item.usedAt ? ' · ' : '' }}撤销 {{ formatTime(item.disabledAt) }}</span>
                            </div>
                            <div v-if="item.usedByPhone || item.usedByUserId || item.usedScoreProfileId || item.accessPassId" class="row-meta">
                              用户 {{ item.usedByPhone || item.usedByUserId || '-' }} · 档案 {{ item.usedScoreProfileId || '-' }} · 授权 {{ item.accessPassId || '-' }}
                            </div>
                            <div class="row-meta">
                              一键生成志愿表 {{ quotaText(item) }}
                              <span v-if="item.volunteerTableQuotaLastUsedAt"> · 最近生成 {{ formatTime(item.volunteerTableQuotaLastUsedAt) }}</span>
                            </div>
                          </div>
                          <div class="row-actions">
                            <van-button size="small" plain type="primary" @click="adjustCodeQuota(item)">调整次数</van-button>
                            <van-button v-if="item.status === 'used'" size="small" plain type="danger" @click="revokeRedeemItem(item)">撤销授权</van-button>
                          </div>
                        </article>
                        <div v-if="!batch.codes[section.key].length" class="status-empty">{{ section.empty }}</div>
                      </div>
                    </section>
                  </div>
                </article>
              </div>
            </section>
          </div>
          <van-empty v-if="!redeemBatches.length" image-size="72" description="暂无兑换码" />
        </section>

        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>免费授权</h2>
              <p>指定账号免费使用收费能力。建议绑定某个锁定成绩档案。</p>
            </div>
          </div>
          <van-form @submit="grantAccess">
            <van-cell-group inset>
              <van-field v-model="freeForm.userId" type="digit" label="用户ID" />
              <van-field v-model="freeForm.scoreProfilePublicId" label="成绩档案ID" placeholder="可选，不填则全局免费" />
              <van-field v-model="freeForm.reason" label="原因" placeholder="可选" />
            </van-cell-group>
            <div class="form-actions">
              <van-button type="primary" native-type="submit">开通免费权限</van-button>
            </div>
          </van-form>
        </section>
      </van-tab>
    </van-tabs>

    <van-popup v-model:show="agentDetailVisible" position="right" class="detail-popup">
      <div class="detail-head">
        <div>
          <p class="eyebrow">代理详情</p>
          <h2>{{ agentDetail?.agent?.displayName || '-' }}</h2>
          <p>{{ agentDetail?.agent?.publicUrl || '' }}</p>
        </div>
        <van-button size="small" plain @click="agentDetailVisible = false">关闭</van-button>
      </div>

      <van-tabs v-model:active="agentDetailTab">
        <van-tab title="客户">
          <div class="popup-list">
            <article v-for="customer in agentDetail?.customers || []" :key="customer.userId" class="popup-row">
              <strong>{{ customer.phone || customer.nickname || customer.userId }}</strong>
              <p>首次 {{ formatTime(customer.firstSeenAt) }} · 最近 {{ formatTime(customer.lastSeenAt) }}</p>
              <p>订单 {{ customer.orderCount }} · 支付 {{ money(customer.paidAmountCents) }} · 退款 {{ customer.refundCount }} / {{ money(customer.refundAmountCents) }}</p>
              <p>最近订单 {{ customer.latestOrderNo || '-' }} · {{ orderStatusText(customer.latestOrderStatus || '未下单') }} · 返现 {{ rebateStatusText(customer.latestRebateStatus || 'none') }}</p>
            </article>
          </div>
        </van-tab>
        <van-tab title="订单">
          <div class="popup-list">
            <article v-for="order in agentDetail?.orders || []" :key="order.orderNo" class="popup-row">
              <strong>{{ order.orderNo }}</strong>
              <p>{{ order.user?.phone || '-' }} · {{ orderStatusText(order.status) }} · {{ money(order.paidAmountCents || order.amountCents) }}</p>
              <p>支付 {{ formatTime(order.paidAt) }} · 退款 {{ order.refundStatus || 'none' }} / {{ money(order.refundAmountCents) }}</p>
            </article>
          </div>
        </van-tab>
        <van-tab title="退款">
          <div class="popup-list">
            <article v-for="refund in agentDetail?.refunds || []" :key="refund.refundNo" class="popup-row">
              <strong>{{ refund.refundNo }}</strong>
              <p>订单 {{ refund.orderNo }} · {{ refund.user?.phone || '-' }} · {{ refund.status }}</p>
              <p>{{ money(refund.amountCents) }} · {{ formatTime(refund.refundedAt || refund.createdAt) }}</p>
            </article>
          </div>
        </van-tab>
        <van-tab title="返现">
          <div class="popup-list">
            <article v-for="rebate in agentDetail?.rebates || []" :key="rebate.publicId" class="popup-row">
              <strong>{{ rebate.publicId }}</strong>
              <p>订单 {{ rebate.orderNo }} · 客户 {{ rebate.customer?.phone || '-' }}</p>
              <p>{{ rebateStatusText(rebate.status) }} · {{ money(rebate.amountCents) }}</p>
            </article>
          </div>
        </van-tab>
        <van-tab title="专属价">
          <div class="popup-list">
            <article v-for="price in agentDetail?.customerPrices || []" :key="price.id" class="popup-row">
              <strong>{{ money(price.priceCents) }}</strong>
              <p>用户 {{ price.userId || '-' }} · 手机 {{ price.customerPhone || '-' }} · {{ price.status }}</p>
              <p>{{ price.note || '无备注' }}</p>
            </article>
          </div>
        </van-tab>
      </van-tabs>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'AdminDashboardPage' })

import { computed, onMounted, reactive, ref } from 'vue'
import { showToast } from 'vant'
import {
  correctScoreProfile,
  createManualLedgerEntry,
  generateRedeemCodes,
  getAdminAgentDetail,
  getAdminAgents,
  getAdminDashboard,
  getAdminOrders,
  getAdminPricing,
  getAdminRebates,
  getAdminRedeemCodes,
  getFinanceLedger,
  getFinanceStats,
  grantFreeAccess,
  manualConfirmOrder,
  recordSupportResult,
  requestRefund,
  revokeRedeemCode,
  reviewRebate,
  saveAdminAgent,
  updateAdminPricing,
  updateRedeemCodeBatchQuota,
  updateRedeemCodeQuota,
} from '@/services/admin.service'

const activeTab = ref(0)
const loading = ref(false)
const stats = ref<{ label: string; value: number | string }[]>([])
const agents = ref<any[]>([])
const orders = ref<any[]>([])
const rebates = ref<any[]>([])
const redeemCodes = ref<any[]>([])
const generatedCodes = ref<string[]>([])
const expandedRedeemBatchIds = ref<string[]>([])
const ledger = ref<any[]>([])
const financeSummary = ref<any[]>([])
const agentDetail = ref<any | null>(null)
const agentDetailVisible = ref(false)
const agentDetailTab = ref(0)

const pricingForm = reactive({ defaultPriceYuan: '', minPriceYuan: '' })
const agentForm = reactive({ userPhone: '', code: '', displayName: '', status: 'active', rebatePercent: '20' })
const freeForm = reactive({ userId: '', scoreProfilePublicId: '', reason: '' })
const redeemForm = reactive({ count: '10', volunteerTableQuotaTotal: '3', note: '' })
const ledgerFilter = reactive({ type: '', direction: '', agentId: '', orderNo: '', dateFrom: '', dateTo: '', limit: '200' })
const manualLedgerForm = reactive({
  direction: 'credit' as 'credit' | 'debit',
  amountYuan: '',
  subject: '',
  agentId: '',
  userId: '',
  orderNo: '',
  evidenceUrl: '',
  note: '',
  operationPassword: '',
})

const paidAmountTotal = computed(() => agents.value.reduce((sum, item) => sum + Number(item.paidAmountCents || 0), 0))
const redeemStatusSections = [
  { key: 'unused', title: '未使用', empty: '本批次暂无未使用兑换码' },
  { key: 'used', title: '已使用', empty: '本批次暂无已使用兑换码' },
  { key: 'disabled', title: '已撤销', empty: '本批次暂无已撤销兑换码' },
] as const
const redeemBatches = computed(() => {
  const map = new Map<string, any>()
  for (const code of redeemCodes.value) {
    const batchId = code.batchId || 'unknown'
    if (!map.has(batchId)) {
      map.set(batchId, {
        batchId,
        note: code.note || '',
        createdAt: code.createdAt,
        updatedAt: code.updatedAt || code.createdAt,
        totalCount: 0,
        unusedCount: 0,
        usedCount: 0,
        disabledCount: 0,
        latestUsedAt: '',
        quotaUsed: 0,
        quotaTotalSet: new Set<number | null>(),
        codes: { unused: [], used: [], disabled: [] } as Record<'unused' | 'used' | 'disabled', any[]>,
      })
    }
    const batch = map.get(batchId)
    const quotaTotal = quotaTotalOf(code)
    const quotaUsed = quotaUsedOf(code)
    batch.totalCount += 1
    batch.quotaUsed += quotaUsed
    batch.quotaTotalSet.add(quotaTotal)
    if (code.note && !batch.note) batch.note = code.note
    if (new Date(code.createdAt).getTime() < new Date(batch.createdAt).getTime()) batch.createdAt = code.createdAt
    if (new Date(code.updatedAt || code.createdAt).getTime() > new Date(batch.updatedAt).getTime()) batch.updatedAt = code.updatedAt || code.createdAt
    const status = code.status === 'used' ? 'used' : code.status === 'unused' ? 'unused' : 'disabled'
    batch[`${status}Count`] += 1
    if (code.usedAt && (!batch.latestUsedAt || new Date(code.usedAt).getTime() > new Date(batch.latestUsedAt).getTime())) {
      batch.latestUsedAt = code.usedAt
    }
    batch.codes[status].push(code)
  }
  return Array.from(map.values())
    .map((batch) => {
      redeemStatusSections.forEach((section) => {
        batch.codes[section.key].sort((a: any, b: any) => new Date(b.usedAt || b.disabledAt || b.createdAt).getTime() - new Date(a.usedAt || a.disabledAt || a.createdAt).getTime())
      })
      batch.quotaSummary = batchQuotaSummary(batch)
      return batch
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
})
const redeemBatchSummary = computed(() => {
  const batches = redeemBatches.value
  return {
    totalBatches: batches.length,
    usedBatches: batches.filter((batch) => batch.usedCount > 0 || batch.disabledCount > 0).length,
    freshBatches: batches.filter((batch) => batch.usedCount === 0 && batch.disabledCount === 0).length,
    usedCodes: batches.reduce((sum, batch) => sum + batch.usedCount, 0),
  }
})
const redeemBatchGroups = computed(() => {
  const batches = redeemBatches.value
  return [
    { key: 'used', title: '有使用记录的批次', items: batches.filter((batch) => batch.usedCount > 0 || batch.disabledCount > 0) },
    { key: 'fresh', title: '尚未使用的批次', items: batches.filter((batch) => batch.usedCount === 0 && batch.disabledCount === 0) },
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
    pending_payment: '待人工确认支付',
    paid_access_active: '已支付并开通',
    refunded_access_revoked: '已退款并撤权',
    refund_requested_pending_manual_review: '退款审核中',
    pending: '待支付',
    created: '已创建',
    paid: '已支付',
    access_granted: '已开通',
    refunded: '已退款',
    none: '无',
    未下单: '未下单',
  }
  return labels[status] || status
}
function rebateStatusText(status: string) {
  const labels: Record<string, string> = { pending_review: '待审核', approved: '已通过待打款', rejected: '已驳回', paid: '已打款', voided: '已冲正', none: '无返现' }
  return labels[status] || status
}
function rebateKindText(kind: string) {
  return kind === 'user_invite' ? '用户邀请' : '代理返现'
}
function redeemStatusText(status: string) {
  const labels: Record<string, string> = { unused: '未使用', used: '已使用', disabled: '已撤销' }
  return labels[status] || status
}
function redeemStatusTagType(status: string) {
  if (status === 'unused') return 'success'
  if (status === 'used') return 'primary'
  return 'default'
}
function quotaTotalOf(item: any): number | null {
  const value = item?.volunteerTableQuota?.total ?? item?.volunteerTableQuotaTotal
  return value == null ? null : Number(value)
}
function quotaUsedOf(item: any): number {
  return Number(item?.volunteerTableQuota?.used ?? item?.volunteerTableQuotaUsed ?? 0)
}
function quotaRemainingOf(item: any): number | null {
  const total = quotaTotalOf(item)
  if (total == null) return null
  return Math.max(total - quotaUsedOf(item), 0)
}
function quotaText(item: any): string {
  const used = quotaUsedOf(item)
  const total = quotaTotalOf(item)
  if (total == null) return `${used} / 无限`
  return `${used} / ${total}，剩余 ${quotaRemainingOf(item)}`
}
function batchQuotaSummary(batch: any): string {
  const totals = Array.from(batch.quotaTotalSet || []) as Array<number | null>
  if (!totals.length) return '额度 -'
  if (totals.length === 1) {
    const total = totals[0]
    return total == null ? '额度无限' : `额度 ${batch.quotaUsed}/${total * batch.totalCount}`
  }
  return '额度不一致'
}
function parseQuotaInput(value: string | null): number | null | undefined {
  if (value == null) return undefined
  const text = value.trim()
  if (!text || text === '无限') return null
  const quota = Number(text)
  if (!Number.isInteger(quota) || quota < 0 || quota > 999) {
    throw new Error('志愿表次数必须是 0-999，留空表示无限')
  }
  return quota
}
function ledgerTypeText(type: string) {
  const labels: Record<string, string> = {
    order_income: '订单收入',
    refund: '退款支出',
    rebate_accrual: '代理返现计提',
    rebate_payout: '代理返现打款',
    user_invite_rebate_accrual: '用户邀请返现计提',
    user_invite_rebate_payout: '用户邀请返现打款',
    manual_adjustment: '手工调整',
  }
  return labels[type] || type
}
function directionText(direction: string) {
  return direction === 'credit' ? '收入' : direction === 'debit' ? '支出' : direction
}
function optionalNumber(value: string) {
  return value ? Number(value) : undefined
}
function syncRedeemBatchExpansion() {
  const batches = redeemBatches.value
  const validIds = new Set(batches.map((batch) => batch.batchId))
  const kept = expandedRedeemBatchIds.value.filter((id) => validIds.has(id))
  if (kept.length) {
    expandedRedeemBatchIds.value = kept
    return
  }
  const firstUsed = batches.find((batch) => batch.usedCount > 0 || batch.disabledCount > 0)
  expandedRedeemBatchIds.value = firstUsed ? [firstUsed.batchId] : []
}
function isRedeemBatchExpanded(batchId: string) {
  return expandedRedeemBatchIds.value.includes(batchId)
}
function toggleRedeemBatch(batchId: string) {
  if (isRedeemBatchExpanded(batchId)) {
    expandedRedeemBatchIds.value = expandedRedeemBatchIds.value.filter((id) => id !== batchId)
  } else {
    expandedRedeemBatchIds.value = [...expandedRedeemBatchIds.value, batchId]
  }
}
function expandUsedRedeemBatches() {
  expandedRedeemBatchIds.value = redeemBatches.value
    .filter((batch) => batch.usedCount > 0 || batch.disabledCount > 0)
    .map((batch) => batch.batchId)
}
function expandAllRedeemBatches() {
  expandedRedeemBatchIds.value = redeemBatches.value.map((batch) => batch.batchId)
}
function collapseAllRedeemBatches() {
  expandedRedeemBatchIds.value = []
}
async function promptOperationPassword(title = '操作验证') {
  const password = window.prompt(`${title}\n请输入管理员操作密码`)
  if (!password) throw new Error('已取消操作')
  return password
}
async function promptText(title: string, placeholder = '') {
  const value = window.prompt(title, placeholder)
  return value == null ? '' : value.trim()
}
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    showToast('已复制')
  } catch {
    showToast(text)
  }
}

async function reload() {
  loading.value = true
  try {
    const [dashboard, pricing, agentData, orderData, rebateData, redeemData, ledgerData, financeData] = await Promise.all([
      getAdminDashboard(),
      getAdminPricing(),
      getAdminAgents(),
      getAdminOrders(),
      getAdminRebates(),
      getAdminRedeemCodes(),
      getFinanceLedger({ limit: 200 }),
      getFinanceStats(),
    ])
    agents.value = agentData
    orders.value = orderData
    rebates.value = rebateData
    redeemCodes.value = redeemData
    syncRedeemBatchExpansion()
    ledger.value = ledgerData
    financeSummary.value = financeData
    stats.value = [
      { label: '用户数', value: dashboard.users },
      { label: '代理数', value: dashboard.agents },
      { label: '待确认订单', value: dashboard.pendingOrders },
      { label: '已支付订单', value: dashboard.paidOrders },
      { label: '待审核返现', value: dashboard.pendingRebates },
      { label: '代理支付额', value: money(paidAmountTotal.value) },
    ]
    pricingForm.defaultPriceYuan = yuanFromCents(pricing.defaultPriceCents)
    pricingForm.minPriceYuan = yuanFromCents(pricing.minPriceCents)
  } finally {
    loading.value = false
  }
}

async function loadLedger() {
  ledger.value = await getFinanceLedger({
    type: ledgerFilter.type,
    direction: ledgerFilter.direction,
    agentId: ledgerFilter.agentId,
    orderNo: ledgerFilter.orderNo,
    dateFrom: ledgerFilter.dateFrom,
    dateTo: ledgerFilter.dateTo,
    limit: ledgerFilter.limit,
  })
}

async function savePricing() {
  try {
    const operationPassword = await promptOperationPassword('保存全局价格')
    await updateAdminPricing({ defaultPriceCents: centsFromYuan(pricingForm.defaultPriceYuan), minPriceCents: centsFromYuan(pricingForm.minPriceYuan), operationPassword })
    showToast('全局价格已保存')
    reload()
  } catch (error: any) {
    showToast(error?.message || '保存失败')
  }
}

async function saveAgent() {
  try {
    const operationPassword = await promptOperationPassword('保存代理')
    await saveAdminAgent({
      userPhone: agentForm.userPhone || undefined,
      code: agentForm.code || undefined,
      displayName: agentForm.displayName,
      status: agentForm.status || 'active',
      rebatePercentBps: Math.round(Number(agentForm.rebatePercent || 0) * 100),
      operationPassword,
    })
    showToast('代理已保存')
    reload()
  } catch (error: any) {
    showToast(error?.message || '保存代理失败')
  }
}

async function openAgentDetail(agent: any) {
  agentDetailVisible.value = true
  agentDetailTab.value = 0
  agentDetail.value = await getAdminAgentDetail(agent.code)
}

async function grantAccess() {
  try {
    const operationPassword = await promptOperationPassword('开通免费授权')
    await grantFreeAccess({ userId: Number(freeForm.userId), scoreProfilePublicId: freeForm.scoreProfilePublicId || undefined, reason: freeForm.reason || undefined, operationPassword })
    showToast('已开通免费权限')
  } catch (error: any) {
    showToast(error?.message || '开通失败')
  }
}

async function generateCodes() {
  try {
    const count = Number(redeemForm.count || 0)
    if (!Number.isInteger(count) || count < 1 || count > 200) {
      showToast('生成数量必须在 1 到 200 之间')
      return
    }
    const operationPassword = await promptOperationPassword('生成兑换码')
    const volunteerTableQuotaTotal = parseQuotaInput(redeemForm.volunteerTableQuotaTotal)
    const result = await generateRedeemCodes({
      count,
      note: redeemForm.note || undefined,
      volunteerTableQuotaTotal,
      operationPassword,
    })
    generatedCodes.value = result.codes
    showToast(`已生成 ${result.count} 个兑换码`)
    redeemCodes.value = await getAdminRedeemCodes()
    expandedRedeemBatchIds.value = [result.batchId]
  } catch (error: any) {
    showToast(error?.message || '生成兑换码失败')
  }
}

async function adjustCodeQuota(item: any) {
  try {
    const current = quotaTotalOf(item)
    const value = await promptText(
      `调整兑换码 ${item.codePreview || item.id} 的一键生成志愿表次数\n已使用 ${quotaUsedOf(item)} 次，留空表示无限`,
      current == null ? '' : String(current),
    )
    if (value == null) return
    const volunteerTableQuotaTotal = parseQuotaInput(value)
    if (volunteerTableQuotaTotal === undefined) return
    const reason = await promptText('调整原因（可选）', '管理员调整兑换码志愿表次数')
    const operationPassword = await promptOperationPassword('调整兑换码志愿表次数')
    await updateRedeemCodeQuota(Number(item.id), { volunteerTableQuotaTotal, operationPassword, reason: reason || undefined })
    showToast('已调整兑换码次数')
    redeemCodes.value = await getAdminRedeemCodes()
    syncRedeemBatchExpansion()
  } catch (error: any) {
    showToast(error?.message || '调整失败')
  }
}

async function adjustBatchQuota(batch: any) {
  try {
    const totals = Array.from(batch.quotaTotalSet || []) as Array<number | null>
    const current = totals.length === 1 ? totals[0] : null
    const value = await promptText(
      `调整批次 ${batch.batchId} 的一键生成志愿表次数\n本批 ${batch.totalCount} 个兑换码，最高已使用次数请以后台校验为准，留空表示无限`,
      current == null ? '' : String(current),
    )
    if (value == null) return
    const volunteerTableQuotaTotal = parseQuotaInput(value)
    if (volunteerTableQuotaTotal === undefined) return
    const confirmed = window.confirm(`确认将批次 ${batch.batchId} 的 ${batch.totalCount} 个兑换码统一调整为 ${volunteerTableQuotaTotal == null ? '无限' : `${volunteerTableQuotaTotal} 次`}？`)
    if (!confirmed) return
    const reason = await promptText('调整原因（可选）', '管理员批量调整兑换码志愿表次数')
    const operationPassword = await promptOperationPassword('批量调整兑换码志愿表次数')
    await updateRedeemCodeBatchQuota(batch.batchId, { volunteerTableQuotaTotal, operationPassword, reason: reason || undefined })
    showToast('已调整批次次数')
    redeemCodes.value = await getAdminRedeemCodes()
    syncRedeemBatchExpansion()
  } catch (error: any) {
    showToast(error?.message || '调整失败')
  }
}

async function copyGeneratedCodes() {
  if (!generatedCodes.value.length) return
  await copyText(generatedCodes.value.join('\n'))
}

function downloadGeneratedCodes() {
  if (!generatedCodes.value.length) return
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const content = generatedCodes.value.join('\n')
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `redeem-codes-${stamp}.txt`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  showToast('已导出 TXT')
}

async function revokeRedeemItem(item: any) {
  try {
    const label = `${item.codePreview || item.id}`
    const confirmed = window.confirm(`确认撤销兑换码 ${label} 的授权？\n撤销后，该用户绑定档案的兑换码权限会失效，兑换码不会重新变成可用。`)
    if (!confirmed) return
    const reason = await promptText('撤销原因（可选）', '管理员撤销兑换码授权')
    const operationPassword = await promptOperationPassword('撤销兑换码授权')
    await revokeRedeemCode(Number(item.id), { operationPassword, reason: reason || undefined })
    showToast('已撤销兑换码授权')
    redeemCodes.value = await getAdminRedeemCodes()
    syncRedeemBatchExpansion()
  } catch (error: any) {
    showToast(error?.message || '撤销失败')
  }
}

async function saveManualLedger() {
  try {
    await createManualLedgerEntry({
      direction: manualLedgerForm.direction,
      amountCents: centsFromYuan(manualLedgerForm.amountYuan),
      subject: manualLedgerForm.subject,
      agentId: optionalNumber(manualLedgerForm.agentId),
      userId: optionalNumber(manualLedgerForm.userId),
      orderNo: manualLedgerForm.orderNo || undefined,
      evidenceUrl: manualLedgerForm.evidenceUrl || undefined,
      note: manualLedgerForm.note || undefined,
      operationPassword: manualLedgerForm.operationPassword,
    })
    manualLedgerForm.operationPassword = ''
    showToast('手工流水已追加')
    await Promise.all([loadLedger(), getFinanceStats().then((data) => { financeSummary.value = data })])
  } catch (error: any) {
    showToast(error?.message || '记账失败')
  }
}

async function confirmOrder(order: any) {
  try {
    const operationPassword = await promptOperationPassword('人工确认支付')
    await manualConfirmOrder(order.orderNo, { paidAmountCents: Number(order.amountCents), note: '后台人工确认', operationPassword })
    showToast('已确认支付并开通权益')
    reload()
  } catch (error: any) {
    showToast(error?.message || '确认失败')
  }
}

async function refundOrder(order: any) {
  try {
    const amount = await promptText('请输入退款金额（元）', yuanFromCents(order.paidAmountCents || order.amountCents))
    if (!amount) return
    const reason = await promptText('请输入退款原因', '人工退款')
    const operationPassword = await promptOperationPassword('申请退款')
    await requestRefund(order.orderNo, { amountCents: centsFromYuan(amount), reason, operationPassword })
    showToast('退款申请已记录')
    reload()
  } catch (error: any) {
    showToast(error?.message || '退款失败')
  }
}

async function correctOrder(order: any) {
  try {
    const note = await promptText('请输入更改说明', '客服 1 小时内更正')
    const operationPassword = await promptOperationPassword('更改成绩档案')
    await correctScoreProfile(order.orderNo, { note, operationPassword })
    showToast('成绩档案更改已记录')
    reload()
  } catch (error: any) {
    showToast(error?.message || '更改失败')
  }
}

async function supportResult(order: any) {
  try {
    const result = await promptText('请输入客服处理结果', '已联系用户处理')
    if (!result) return
    const note = await promptText('客服备注', '')
    const operationPassword = await promptOperationPassword('记录客服结果')
    await recordSupportResult(order.orderNo, { result, note, operationPassword })
    showToast('客服处理结果已记录')
    reload()
  } catch (error: any) {
    showToast(error?.message || '记录失败')
  }
}

async function reviewRebateItem(publicId: string, status: string) {
  try {
    const note = await promptText('审核备注', '')
    const evidenceUrl = status === 'paid' ? await promptText('凭证链接（可选）', '') : ''
    const operationPassword = await promptOperationPassword('返现审核')
    await reviewRebate(publicId, { status, note, evidenceUrl: evidenceUrl || undefined, operationPassword })
    showToast('返现状态已更新')
    reload()
  } catch (error: any) {
    showToast(error?.message || '返现操作失败')
  }
}

onMounted(reload)
</script>

<style scoped>
.admin-page {
  min-height: 100vh;
  background: #f5f7fb;
  color: #182235;
  padding-bottom: 32px;
}

.admin-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 22px 12px;
}

.eyebrow {
  margin: 0 0 6px;
  color: #1b65d8;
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

.stat-strip {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  padding: 0 14px 14px;
}

.metric,
.panel {
  border: 1px solid #dde5f2;
  background: #fff;
  border-radius: 8px;
}

.metric {
  padding: 12px;
}

.metric span,
.panel p,
.row-meta,
.compact-row small,
.popup-row p {
  color: #667085;
  font-size: 13px;
  line-height: 1.55;
}

.metric strong {
  display: block;
  margin-top: 4px;
  font-size: 20px;
  font-variant-numeric: tabular-nums;
}

.work-tabs {
  --van-tabs-bottom-bar-color: #1b65d8;
}

.panel {
  margin: 14px;
  padding: 16px;
}

.panel-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.panel-head p {
  margin: 5px 0 0;
}

.form-actions {
  display: flex;
  gap: 10px;
  padding: 14px 16px 0;
}

.data-list,
.compact-grid,
.popup-list {
  display: grid;
  gap: 10px;
}

.agent-row,
.order-row,
.rebate-row,
.ledger-row,
.redeem-row,
.compact-row,
.popup-row {
  border: 1px solid #e5ebf5;
  background: #f9fbff;
  border-radius: 8px;
}

.agent-row,
.order-row,
.rebate-row,
.ledger-row,
.redeem-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
}

.redeem-list {
  margin-top: 12px;
}

.redeem-batches {
  display: grid;
  gap: 12px;
  margin-top: 14px;
}

.redeem-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
}

.redeem-summary span {
  min-height: 56px;
  padding: 10px;
  border: 1px solid #dce6f4;
  background: #f8fbff;
  border-radius: 8px;
  color: #667085;
  font-size: 12px;
}

.redeem-summary b {
  display: block;
  color: #182235;
  font-size: 20px;
  font-variant-numeric: tabular-nums;
}

.redeem-batch-groups {
  display: grid;
  gap: 16px;
  margin-top: 14px;
}

.redeem-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.batch-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.batch-group-head h3 {
  margin: 0;
  color: #182235;
  font-size: 16px;
  line-height: 1.35;
}

.batch-group-head span {
  color: #667085;
  font-size: 13px;
}

.redeem-batch-card {
  border: 1px solid #d9e3f2;
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
}

.redeem-batch-card.is-open {
  border-color: #b8cdec;
}

.batch-summary-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 12px;
  border: 0;
  background: #fff;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.batch-summary-row:hover,
.batch-summary-row:focus-visible {
  background: #f8fbff;
}

.batch-summary-row:focus-visible {
  outline: 2px solid #8bb8ff;
  outline-offset: -2px;
}

.batch-toggle {
  flex: 0 0 auto;
  min-width: 42px;
  color: #1b65d8;
  font-size: 13px;
  font-weight: 800;
  text-align: right;
}

.batch-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(64px, 1fr));
  gap: 8px;
  flex: 0 0 min(420px, 46%);
}

.batch-actions {
  display: flex;
  flex: 0 0 auto;
  justify-content: flex-end;
}

.batch-stats span {
  min-height: 52px;
  padding: 8px;
  border: 1px solid #e4eaf4;
  background: #f9fbff;
  border-radius: 8px;
  color: #667085;
  font-size: 12px;
  line-height: 1.35;
}

.batch-stats b {
  display: block;
  color: #182235;
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}

.batch-stats .is-unused b {
  color: #0a7a5a;
}

.batch-stats .is-used b {
  color: #1b65d8;
}

.batch-stats .is-disabled b {
  color: #8a94a6;
}

.status-columns {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  padding: 12px;
  border-top: 1px solid #edf1f7;
  background: #f8fbff;
}

.status-section {
  min-width: 0;
  border: 1px solid #e8edf6;
  background: #fbfdff;
  border-radius: 8px;
  padding: 10px;
}

.status-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.status-section-head span,
.status-empty {
  color: #8a94a6;
  font-size: 12px;
}

.compact-redeem-list {
  gap: 8px;
}

.compact-redeem-list .redeem-row {
  align-items: flex-start;
  background: #fff;
  padding: 10px;
}

.status-empty {
  padding: 16px 8px;
  text-align: center;
  border: 1px dashed #d8e0ee;
  border-radius: 8px;
}

.code-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 8px;
  margin-top: 12px;
}

.code-chip {
  padding: 8px 10px;
  color: #1f2937;
  background: #f4f7fb;
  border: 1px dashed #b8c4d8;
  border-radius: 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  font-weight: 800;
  overflow-wrap: anywhere;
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
.link-line,
.row-meta {
  overflow-wrap: anywhere;
}

.link-line {
  margin-top: 6px;
  color: #1b65d8;
  font-size: 13px;
  font-weight: 700;
}

.mini-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.mini-metrics span {
  padding: 3px 7px;
  color: #32445e;
  background: #edf3ff;
  border-radius: 999px;
  font-size: 12px;
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  flex: 0 0 auto;
}

.amount {
  color: #0a7a5a;
  font-variant-numeric: tabular-nums;
}

.compact-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 10px;
  align-items: center;
  padding: 10px 12px;
}

.compact-row strong {
  font-variant-numeric: tabular-nums;
}

.detail-popup {
  width: min(920px, 100vw);
  height: 100%;
  background: #f5f7fb;
}

.detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px;
  background: #fff;
  border-bottom: 1px solid #dde5f2;
}

.detail-head p {
  margin: 6px 0 0;
  color: #667085;
  overflow-wrap: anywhere;
}

.popup-list {
  padding: 12px;
}

.popup-row {
  padding: 12px;
}

.popup-row p {
  margin: 4px 0 0;
}

@media (max-width: 980px) {
  .stat-strip {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .batch-summary-row {
    flex-direction: column;
  }

  .redeem-summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .batch-stats {
    width: 100%;
    flex-basis: auto;
  }

  .batch-toggle {
    width: 100%;
    text-align: left;
  }

  .status-columns {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 680px) {
  .admin-header,
  .agent-row,
  .order-row,
  .rebate-row,
  .ledger-row,
  .redeem-row {
    align-items: stretch;
    flex-direction: column;
  }

  .stat-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .batch-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .row-actions {
    justify-content: flex-start;
  }
}
</style>
