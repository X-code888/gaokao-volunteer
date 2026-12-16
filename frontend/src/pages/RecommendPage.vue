<template>
  <div class="page-container recommend-page">
    <!-- 顶部导航 -->
    <van-nav-bar title="智能推荐" left-arrow @click-left="goBack" />

    <!-- 用户信息摘要 -->
    <section class="recommend-brief surface-card">
      <div class="brief-title-row">
        <div>
          <div class="brief-kicker">当前使用的档案</div>
          <h1>{{ currentProfileSummary }}</h1>
        </div>
        <van-button size="small" plain type="primary" @click="goProfileForm">更新档案</van-button>
      </div>
      <div class="info-bar">
        <van-tag type="primary" size="medium">{{ form.province || '未填省份' }}</van-tag>
        <van-tag type="primary" plain size="medium">{{ form.admissionCategory || '普通类' }}</van-tag>
        <van-tag type="success" size="medium">{{ form.subjectType || '未填科类' }}</van-tag>
        <van-tag type="primary" size="medium" plain>{{ form.applicationLevel }}</van-tag>
        <van-tag v-if="form.gender" size="medium" plain>{{ form.gender }}</van-tag>
        <van-tag v-if="form.score" size="medium">分数 {{ form.score }}</van-tag>
        <van-tag v-if="recommendRankForDisplay" size="medium">
          位次 {{ recommendRankForDisplay }}
        </van-tag>
        <van-tag v-if="userStore.userInfo?.hollandCode" type="warning" size="medium">
          {{ userStore.userInfo.hollandCode }}型
        </van-tag>
      </div>
    </section>

    <!-- 已应用的偏好筛选标签 -->
    <div v-if="submitted && result?.meta?.preferenceApplied?.length" class="preference-bar">
      <span class="preference-label">已应用筛选：</span>
      <van-tag v-for="pref in result.meta.preferenceApplied" :key="pref" type="primary" plain>
        {{ pref }}
      </van-tag>
    </div>

    <!-- 性格匹配图例（性格矫正模式下显示） -->
    <div v-if="submitted && sortStrategy === 'rank' && userStore.userInfo?.hollandCode" class="legend-bar">
      <span class="legend-title">性格匹配度：</span>
      <span class="legend-item"><span class="legend-dot match-high"></span>高度匹配</span>
      <span class="legend-item"><span class="legend-dot match-medium"></span>较匹配</span>
      <span class="legend-item"><span class="legend-dot match-low"></span>一般</span>
    </div>

    <!-- 全局加载状态（页面首次加载时显示） -->
    <div v-if="loading && !submitted" class="global-loading">
      <div class="loading-content">
        <van-loading type="spinner" color="#4f6ef7" size="48px" />
        <div class="loading-text">正在为你查找最佳院校...</div>
        <div class="loading-sub">基于位次、省份、选科等多维度分析</div>
      </div>
    </div>

    <!-- 推荐结果 -->
    <template v-if="submitted && result">
      <section class="result-overview surface-card">
        <div class="overview-main">
          <span>推荐结果</span>
          <strong>{{ totalRecommendations }}</strong>
          <small>条候选</small>
        </div>
        <div class="overview-grid">
          <div>
            <span>冲</span>
            <strong>{{ riskCounts.rush }}</strong>
          </div>
          <div>
            <span>稳</span>
            <strong>{{ riskCounts.stable }}</strong>
          </div>
          <div>
            <span>保</span>
            <strong>{{ riskCounts.safe }}</strong>
          </div>
        </div>
      </section>
      <div class="probability-guide">
        <span><strong>参考上岸率</strong>：按当前历史参考位次估算，用于辅助判断冲稳保风险。</span>
      </div>

      <!-- 性格矫正选项（结果页面） -->
      <van-cell-group inset class="filter-section">
        <van-cell title="排序策略">
          <template #value>
            <van-radio-group v-model="sortStrategy" direction="horizontal" @change="onSortStrategyChange">
              <van-radio name="employment">就业优先</van-radio>
              <van-radio name="rank">性格推荐</van-radio>
              <van-radio name="comprehensive">综合推荐</van-radio>
            </van-radio-group>
          </template>
        </van-cell>
      </van-cell-group>

      <!-- Tab 切换 -->
      <van-tabs v-model:active="activeTab" sticky>
        <van-tab :title="`冲一冲 (${riskCounts.rush})`" name="rush" />
        <van-tab :title="`稳一稳 (${riskCounts.stable})`" name="stable" />
        <van-tab :title="`保一保 (${riskCounts.safe})`" name="safe" />
      </van-tabs>

      <!-- 筛选栏 -->
      <div class="filter-bar">
        <div class="filter-controls">
          <van-dropdown-menu class="quick-filter-menu">
            <van-dropdown-item v-model="filter.only985" :options="boolOptions" title="985" />
            <van-dropdown-item v-model="filter.only211" :options="boolOptions" title="211" />
          </van-dropdown-menu>
          <button
            type="button"
            class="postgrad-filter-button"
            :class="{ active: profileStore.profile.requirePostgrad }"
            @click="toggleRequirePostgrad"
          >
            <van-icon name="certificate" size="15" />
            <span>只看可保研</span>
          </button>
          <button type="button" class="region-filter-button" @click="showRegionFilterPopup = true">
            <van-icon name="location-o" size="15" />
            <span>{{ regionFilterTitle }}</span>
          </button>
        </div>
        <div v-if="activeRegionPreference.length > 0" class="region-filter-summary">
          {{ regionFilterSummary }}
        </div>
      </div>

      <div class="major-search-panel">
        <van-search
          v-model="majorSearchKeyword"
          shape="round"
          clearable
          placeholder="搜索专业或院校名称"
          @search="searchMajorCandidates"
          @clear="clearMajorSearch"
        />
        <van-button
          size="small"
          type="primary"
          :loading="majorSearchLoading"
          @click="searchMajorCandidates"
        >
          搜索
        </van-button>
      </div>
      <div v-if="majorSearchActive" class="major-search-summary">
        <span>跨冲稳保显示 {{ filteredList.length }} 条匹配候选</span>
        <van-button size="mini" plain @click="clearMajorSearch">清空</van-button>
      </div>

      <!-- 列表 -->
      <van-list :finished="true" finished-text="">
        <div
          v-for="(item, idx) in displayList"
          :key="recommendationKey(item)"
          class="recommend-card"
        >
          <!-- 勾选框 -->
          <div class="card-checkbox" @click.stop="toggleSelect(item)">
            <van-checkbox :model-value="isSelected(item)" />
          </div>

          <!-- 风险色条 -->
          <div class="risk-stripe" :class="riskClass(item.riskLevel)" />

          <div class="card-body" @click="toggleExpand(idx)">
            <!-- 第一行：院校 -->
            <div class="card-header">
              <div class="college-name clickable-name" @click.stop="goCollegeDetail(item)">
                {{ item.collegeName }}
                <van-icon name="arrow" size="12" class="name-arrow" />
              </div>
              <div class="card-actions">
                <van-tag :type="riskTagType(item.riskLevel)">{{ item.riskLevel }}</van-tag>
                <van-button
                  class="blacklist-btn"
                  size="mini"
                  plain
                  type="danger"
                  icon="delete-o"
                  :loading="isBlacklistLoading(item)"
                  @click.stop="blacklistRecommendation(item)"
                >
                  拉黑
                </van-button>
              </div>
            </div>

            <!-- 院校标签 -->
            <div class="tag-row">
              <van-tag v-if="item.is985" type="warning">985</van-tag>
              <van-tag v-if="item.is211" type="warning">211</van-tag>
              <van-tag v-if="item.isDoubleFirstClass" type="primary">双一流</van-tag>
              <van-tag v-if="getPostgradTagText(item)" type="success">{{ getPostgradTagText(item) }}</van-tag>
              <van-tag v-if="item.collegeNature">{{ item.collegeNature }}</van-tag>
              <van-tag v-if="item.isSpecialMajor" type="danger">特色专业</van-tag>
              <span v-if="item.collegeCity" class="city-text">{{ item.collegeCity }}</span>
            </div>

            <!-- 专业名称（核心显示） -->
            <div class="major-row clickable-name" @click.stop="goMajorDetail(item)">
              <span class="major-name">{{ item.majorName }}</span>
              <van-icon name="arrow" size="12" class="name-arrow" />
              <span v-if="item.majorDegree" class="major-degree">{{ item.majorDegree }}</span>
            </div>
            <div v-if="majorSearchActive" class="search-hit-row">
              匹配：{{ majorSearchHit(item, majorSearchKeyword) || item.majorName }}
            </div>

            <!-- 专业组信息（附带显示） -->
            <template v-if="item.majorGroup">
              <div class="group-info-row">
                <van-tag type="primary">专业组</van-tag>
                <span class="group-name">{{ item.majorGroup }}</span>
              </div>

              <!-- 选科要求 + 匹配状态 -->
              <div v-if="item.selectionRequirement !== undefined && item.selectionRequirement !== null" class="selection-row">
                <van-tag :type="getSelectionTagType(item.selectionRequirement)">
                  选科: {{ item.selectionRequirement || '不限' }}
                </van-tag>
                <span v-if="userSubjects.length > 0" class="match-status" :class="isSelectionMatch(item.selectionRequirement) ? 'match-ok' : 'match-fail'">
                  {{ isSelectionMatch(item.selectionRequirement) ? '符合' : '不符合' }}
                </span>
              </div>

              <!-- 同组其他专业 -->
              <div v-if="otherMajors(item).length > 0" class="group-majors-row">
                <span class="group-majors-label">同组其他专业：</span>
                <div class="group-majors-content">
                  <span v-if="!expandedMajors[idx]" class="group-majors-text">
                    {{ otherMajors(item).slice(0, 3).join('、') }}
                    <span v-if="otherMajorsTotal(item) > 3" class="more-majors" @click.stop="toggleExpandMajors(idx)">
                      ...（共{{ otherMajorsTotal(item) }}个，点击展开）
                    </span>
                  </span>
                  <span v-else class="group-majors-text">
                    {{ otherMajors(item).join('、') }}
                    <span v-if="otherMajorsTotal(item) > otherMajors(item).length"> 等</span>
                    <span class="more-majors" @click.stop="toggleExpandMajors(idx)">收起</span>
                  </span>
                </div>
              </div>
            </template>

            <!-- 无专业组时的选科要求 -->
            <template v-else>
              <div v-if="item.selectionRequirement !== undefined && item.selectionRequirement !== null" class="selection-row">
                <van-tag :type="getSelectionTagType(item.selectionRequirement)">
                  选科: {{ item.selectionRequirement || '不限' }}
                </van-tag>
                <span v-if="userSubjects.length > 0" class="match-status" :class="isSelectionMatch(item.selectionRequirement) ? 'match-ok' : 'match-fail'">
                  {{ isSelectionMatch(item.selectionRequirement) ? '符合' : '不符合' }}
                </span>
              </div>
            </template>

            <!-- 数据行 -->
            <div class="data-row">
              <div class="data-item">
                <span class="data-label">{{ referenceYearLabel(item) }}分数</span>
                <span class="data-value score">{{ item.avgScore }}</span>
              </div>
              <div class="data-item">
                <span class="data-label">{{ referenceYearLabel(item) }}位次</span>
                <span class="data-value rank">{{ item.avgRank }}</span>
              </div>
              <div v-if="displayAdmissionProbability(item) !== undefined" class="data-item probability-pair-item">
                <span class="data-label">参考上岸率</span>
                <div class="probability-pair">
                  <span class="probability-chip comprehensive">
                    <strong :class="getProbabilityClass(displayAdmissionProbability(item)!)">{{ displayAdmissionProbability(item) }}%</strong>
                  </span>
                </div>
              </div>
              <!-- 性格匹配度（仅在性格矫正模式下显示） -->
              <div v-if="sortStrategy === 'rank' && item.matchScore !== undefined" class="data-item">
                <span class="data-label">性格匹配</span>
                <span class="data-value match" :class="getMatchClass(item.matchScore)">
                  {{ item.matchScore }}%
                </span>
              </div>
            </div>

            <!-- 匹配详情行（仅在性格矫正模式下且有匹配详情时显示） -->
            <div v-if="sortStrategy === 'rank' && item.matchDetails" class="match-detail-row">
              <van-tag type="primary">{{ item.matchDetails.userHollandCode }}型</van-tag>
              <span class="match-arrow">→</span>
              <van-tag :type="getMatchClass(item.matchScore ?? 0) === 'match-high' ? 'success' : getMatchClass(item.matchScore ?? 0) === 'match-medium' ? 'warning' : 'default'">
                {{ item.matchDetails.majorHollandCode }}
              </van-tag>
              <span class="match-types-text">匹配: {{ item.matchDetails.matchedTypes.join('+') }}</span>
            </div>

            <!-- 展开详情 -->
            <div v-if="expandedIdx === idx" class="expand-detail">
              <van-divider />
              <!-- 院校评价摘要 -->
              <div v-if="item.collegeReviewSummary" class="review-summary">
                <div class="review-icon"><van-icon name="chat-o" /></div>
                <div class="review-content">
                  <div class="review-label">院校评价</div>
                  <div class="review-text">{{ item.collegeReviewSummary }}</div>
                </div>
              </div>
              <!-- 简介摘要 -->
              <div v-if="item.collegeDesc || item.majorDesc" class="desc-section">
                <div v-if="item.collegeDesc" class="desc-item">
                  <span class="desc-label">院校简介</span>
                  <span class="desc-text">{{ item.collegeDesc }}...</span>
                </div>
                <div v-if="item.majorDesc" class="desc-item">
                  <span class="desc-label">专业简介</span>
                  <span class="desc-text">{{ item.majorDesc }}...</span>
                </div>
              </div>
              <div v-if="recommendationTips(item).length" class="admission-tip-section">
                <div class="detail-label">报考提示</div>
                <div class="admission-tip-list">
                  <div v-for="tip in recommendationTips(item)" :key="tip.label" class="admission-tip-item">
                    <van-tag plain type="warning">{{ tip.label }}</van-tag>
                    <span>{{ tip.text }}</span>
                  </div>
                </div>
              </div>
              <div class="detail-grid">
                <div v-if="item.collegeLevel" class="detail-item">
                  <span class="detail-label">院校层次</span>
                  <span>{{ item.collegeLevel }}</span>
                </div>
                <div v-if="item.collegeNature" class="detail-item">
                  <span class="detail-label">办学性质</span>
                  <span>{{ item.collegeNature }}</span>
                </div>
                <div v-if="item.postgradRate && item.postgradRate > 0" class="detail-item">
                  <span class="detail-label">保研率</span>
                  <span style="color: #07c160; font-weight: 600;">{{ item.postgradRate }}%</span>
                </div>
                <div v-if="item.majorCategory" class="detail-item">
                  <span class="detail-label">专业类</span>
                  <span>{{ item.majorCategory }}</span>
                </div>
                <div v-if="item.majorDegree" class="detail-item">
                  <span class="detail-label">学位类型</span>
                  <span>{{ item.majorDegree }}</span>
                </div>
                <div v-if="item.majorGroup" class="detail-item detail-full">
                  <span class="detail-label">专业组代码</span>
                  <span>{{ item.majorGroup }}</span>
                </div>
                <div v-if="sortStrategy === 'rank' && item.matchScore !== undefined" class="detail-item detail-full">
                  <span class="detail-label">性格匹配分析</span>
                  <div class="match-analysis">
                    <div v-if="item.matchDetails" class="match-analysis-row">
                      <span class="match-analysis-label">您的类型:</span>
                      <van-tag type="primary">{{ item.matchDetails.userHollandCode }}型</van-tag>
                    </div>
                    <div v-if="item.matchDetails" class="match-analysis-row">
                      <span class="match-analysis-label">专业匹配:</span>
                      <van-tag>{{ item.matchDetails.majorHollandCode }}</van-tag>
                      <span class="match-analysis-types">{{ item.matchDetails.matchedTypes.join('+') }}</span>
                    </div>
                    <div class="match-analysis-desc">{{ getMatchDescription(item, userStore.userInfo?.hollandCode || '') }}</div>
                  </div>
                </div>
              </div>
              <!-- 录取趋势 -->
              <div v-if="getTrendForItem(item).length > 1" class="trend-section">
                <div class="detail-label">录取分数趋势</div>
                <TrendChart :data="getTrendForItem(item)" value-label="最低分" color="#1677ff" :height="160" />
              </div>
            </div>
          </div>
        </div>

        <!-- 加载更多 / 收起按钮 -->
        <div v-if="filteredList.length > PAGE_SIZE" class="expand-more">
          <van-button v-if="hasMore" plain size="small" @click="loadMore">
            加载更多（已显示 {{ displayList.length }}/{{ filteredList.length }}）
          </van-button>
          <van-button plain size="small" @click="collapseList" style="margin-left: 8px;">
            收起至前{{ PAGE_SIZE }}条
          </van-button>
        </div>

        <!-- 空状态 -->
        <van-empty v-if="filteredList.length === 0" description="暂无符合条件的推荐，请调整筛选条件" />
      </van-list>

      <!-- 底部操作栏 -->
      <div class="bottom-bar">
        <div class="action-row">
          <van-button plain size="small" @click="selectAll">全选</van-button>
          <van-button plain size="small" @click="deselectAll">取消全选</van-button>
          <span class="selected-count">已选 {{ selectedItems.length }} 项</span>
        </div>
        <div class="action-row" style="margin-top: 8px;">
          <van-button plain type="primary" size="small" @click="goProfileForm" style="margin-right: 8px;">
            重新填写
          </van-button>
          <van-button type="primary" size="small" @click="openReportScopePopup">
            生成AI专家报告
          </van-button>
        </div>
      </div>
    </template>

    <van-popup
      v-model:show="showRegionFilterPopup"
      position="bottom"
      round
      :style="{ maxHeight: '78vh' }"
    >
      <div class="region-filter-popup">
        <div class="region-filter-header">
          <div>
            <div class="region-filter-title">地域筛选</div>
            <div class="region-filter-desc">只保留所选区域或省份的院校</div>
          </div>
          <van-button size="small" plain @click="clearRegionFilter">不限</van-button>
        </div>

        <div class="region-filter-block">
          <div class="region-filter-label">按区域</div>
          <div class="region-filter-tags">
            <van-tag
              v-for="region in regionFilterOptions"
              :key="region"
              :type="(region === '不限' ? activeRegionPreference.length === 0 : regionFilter.includes(region)) ? 'primary' : 'default'"
              size="medium"
              class="region-filter-tag"
              @click="toggleRegionFilter(region)"
            >
              {{ region }}
            </van-tag>
          </div>
        </div>

        <div class="region-filter-block">
          <div class="region-filter-label">按省份</div>
          <div class="region-filter-tags">
            <van-tag
              v-for="province in provinceFilterOptions"
              :key="province"
              :type="regionFilter.includes(province) ? 'primary' : 'default'"
              size="medium"
              class="region-filter-tag"
              @click="toggleRegionFilter(province)"
            >
              {{ province }}
            </van-tag>
          </div>
        </div>

        <div class="region-filter-actions">
          <van-button block plain @click="clearRegionFilter">清空</van-button>
          <van-button block type="primary" :loading="loading" @click="applyRegionFilter">
            应用筛选
          </van-button>
        </div>
      </div>
    </van-popup>

    <van-popup
      v-model:show="showReportScopePopup"
      position="bottom"
      round
      closeable
      :style="{ maxHeight: '82vh' }"
    >
      <div class="report-scope-popup">
        <div class="report-scope-header">
          <div class="report-scope-title">选择分析专业范围</div>
          <div class="report-scope-desc">进入 AI 专家报告后，可继续做专业对比或生成志愿表。</div>
        </div>

        <div class="report-scope-options">
          <button type="button" class="report-scope-option recommended" @click="goAiReportWithScope('balanced30')">
            <span class="scope-icon">
              <van-icon name="cluster-o" size="22" />
            </span>
            <span class="scope-copy">
              <strong>按冲稳保比例进入报告</strong>
              <small>{{ balancedScopeSummary }}，对比专家默认取前 {{ REPORT_ANALYSIS_LIMIT }} 个</small>
            </span>
            <van-icon name="arrow" size="18" />
          </button>

          <button type="button" class="report-scope-option" @click="goAiReportWithScope('all')">
            <span class="scope-icon">
              <van-icon name="apps-o" size="22" />
            </span>
            <span class="scope-copy">
              <strong>使用完整候选池生成志愿表</strong>
              <small>{{ allScopeSummary }}，对比专家默认取前 {{ REPORT_ANALYSIS_LIMIT }} 个</small>
            </span>
            <van-icon name="arrow" size="18" />
          </button>

          <button
            type="button"
            class="report-scope-option"
            :class="{ disabled: selectedItems.length === 0 }"
            :disabled="selectedItems.length === 0"
            @click="goAiReportWithScope('selected')"
          >
            <span class="scope-icon">
              <van-icon name="passed" size="22" />
            </span>
            <span class="scope-copy">
              <strong>使用已选专业</strong>
              <small>{{ selectedScopeSummary }}</small>
            </span>
            <van-icon name="arrow" size="18" />
          </button>
        </div>
      </div>
    </van-popup>

    <!-- 加载中 - 已由按钮的 :loading 状态替代，不再需要独立的全局loading覆盖 -->
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'RecommendPage' })

import { ref, reactive, computed, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { showDialog, showToast } from 'vant';
import { useUserStore } from '@/stores/user.store';
import { useProfileStore } from '@/stores/profile.store';
import type { ByCollegeResult, RecommendResult, RecommendationItem } from '@/types/recommend.type';
import type { AddVolunteerBlacklistPayload, VolunteerBlacklistItem } from '@/types/ai.type';
import { fetchCollegeList } from '@/services/college.service';
import { byCollegeRecommend } from '@/services/recommend.service';
import { addVolunteerBlacklist, getVolunteerBlacklist } from '@/services/user.service';
import { getAuthHeaders, getAuthToken } from '@/utils/authStorage';
import { clearRecommendCache, getRecommendCacheKey, readRecommendCache, writeRecommendCache } from '@/utils/recommendCache';
import { normalizeAdmissionCategory } from '@/utils/admissionTrack';
import TrendChart from '@/components/TrendChart.vue'

const router = useRouter();
const userStore = useUserStore();
const profileStore = useProfileStore();

function referenceYearLabel(item: Pick<RecommendationItem, 'latestYear' | 'referenceBasis'>): string {
  if (item.referenceBasis === 'group_fallback') return '专业组参考';
  const year = Number(item.latestYear);
  return Number.isFinite(year) && year >= 2023 && year <= 2025 ? `${year}年参考` : '历史参考';
}

// ---- 省份选科模式映射 ----
const provinceExamModes: Record<string, string> = {
  // 新高考3+3（综合）
  '北京': '综合', '天津': '综合', '上海': '综合', '浙江': '综合', '山东': '综合', '海南': '综合',
  // 新高考3+1+2（物理类/历史类）
  '广东': '物理类/历史类', '福建': '物理类/历史类', '湖南': '物理类/历史类', '湖北': '物理类/历史类',
  '江苏': '物理类/历史类', '辽宁': '物理类/历史类', '重庆': '物理类/历史类', '河北': '物理类/历史类',
  '安徽': '物理类/历史类', '江西': '物理类/历史类', '贵州': '物理类/历史类', '广西': '物理类/历史类',
  '甘肃': '物理类/历史类', '黑龙江': '物理类/历史类', '吉林': '物理类/历史类',
  // 传统文理（理科/文科）
  '山西': '物理类/历史类', '内蒙古': '物理类/历史类', '河南': '物理类/历史类', '四川': '物理类/历史类',
  '陕西': '物理类/历史类', '青海': '物理类/历史类', '宁夏': '物理类/历史类',
  '云南': '理科/文科', '西藏': '理科/文科', '新疆': '理科/文科'
};

// ---- 状态 ----
const form = reactive({
  province: '',
  admissionCategory: '普通类',
  subjectType: '',
  applicationLevel: '本科',
  batchCategory: 'regular',
  rawBatchName: '',
  gender: '' as '' | '男' | '女',
  score: '' as string | number,
  rank: '' as string | number,
});
const loading = ref(false);
const submitted = ref(false);
const result = ref<RecommendResult | null>(null);
type RiskTab = 'rush' | 'stable' | 'safe';
type CollegeSearchTarget = { name: string; aliases: string[] };
const activeTab = ref<RiskTab>('rush');
const expandedIdx = ref<number | null>(null);
const expandedMajors = ref<Record<number, boolean>>({});  // 记录每个卡片的专业列表是否展开
const sortStrategy = ref('employment');
const PAGE_SIZE = 10;
const RECOMMEND_BUCKET_LIMIT = 2000;
const COLLEGE_SEARCH_LIMIT = 5;
const REPORT_BALANCED_LIMIT = 30;
const REPORT_ALL_TOTAL_LIMIT = 500;
const REPORT_ANALYSIS_LIMIT = 5;
const REPORT_MAJOR_GROUP_LIMIT = 30;
const REPORT_TEXT_LIMIT = 220;
const REPORT_STORAGE_FALLBACKS = [
  { allItems: REPORT_ALL_TOTAL_LIMIT, selectedItems: REPORT_ALL_TOTAL_LIMIT, groupMajors: 24, text: 180 },
  { allItems: 260, selectedItems: 180, groupMajors: 18, text: 140 },
  { allItems: 180, selectedItems: 140, groupMajors: 14, text: 110 },
  { allItems: 120, selectedItems: 100, groupMajors: 10, text: 90 },
  { allItems: 80, selectedItems: 80, groupMajors: 8, text: 70 },
];
const REPORT_RISK_RATIO = { rush: 0.2, stable: 0.45, safe: 0.35 };
const displayCount = ref(PAGE_SIZE);
const selectedItems = ref<RecommendationItem[]>([]);
const majorSearchKeyword = ref('');
const majorSearchLoading = ref(false);
type ReportScope = 'balanced30' | 'all' | 'selected';
const showReportScopePopup = ref(false);
const volunteerBlacklist = ref<VolunteerBlacklistItem[]>([]);
const blacklistLoadingKeys = ref<Set<string>>(new Set());

const derivedRank = ref<number | null>(null);
const derivedRankYear = ref<number | null>(null);
const derivedRankLoading = ref(false);

const filter = reactive({ only985: 'all', only211: 'all' });
const boolOptions = [
  { text: '全部', value: 'all' },
  { text: '是', value: 'yes' },
  { text: '否', value: 'no' },
];
const regionFilter = ref<string[]>([]);
const showRegionFilterPopup = ref(false);
const regionFilterOptions = ['不限', '华东', '华北', '华南', '华中', '西南', '西北', '东北'];
const provinceFilterOptions = [
  '北京', '天津', '上海', '重庆',
  '河北', '山西', '辽宁', '吉林', '黑龙江',
  '江苏', '浙江', '安徽', '福建', '江西', '山东',
  '河南', '湖北', '湖南', '广东', '海南',
  '四川', '贵州', '云南', '陕西', '甘肃', '青海',
  '台湾', '内蒙古', '广西', '西藏', '宁夏', '新疆',
  '香港', '澳门',
];

// ---- 选科选择状态 ----
// 3+3 模式：用户选择的选考科目
const selectedSubjects33 = ref<string[]>([]);
// 3+1+2 模式：首选科目和再选科目
const firstSubject312 = ref('');
const secondSubjects312 = ref<string[]>([]);

// 科目列表
const allSubjects33 = ['物理', '化学', '生物', '历史', '地理', '政治', '技术'];
const firstSubjectOptions = ['物理', '历史'];
const secondSubjectOptions = ['化学', '生物', '地理', '政治'];

function parseSavedSubjects(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && !!item.trim());
  }
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string' && !!item.trim()) : [];
  } catch {
    return [];
  }
}

function inferFormExamMode(province = form.province, subjectType = form.subjectType) {
  if (subjectType === '综合') return '综合';
  if (subjectType === '物理类' || subjectType === '历史类') return '物理类/历史类';
  if (subjectType === '理科' || subjectType === '文科') return '理科/文科';
  return province ? provinceExamModes[province] || '' : '';
}

// ---- 选科模式判断 ----
// 是否为新高考3+3省份（综合模式）
const is33Mode = computed(() => {
  if (!form.province) return false;
  return inferFormExamMode() === '综合';
});

// 是否为新高考3+1+2省份
const is312Mode = computed(() => {
  if (!form.province) return false;
  return inferFormExamMode() === '物理类/历史类';
});

// 当前用户选择的选科列表（用于提交）
const currentSubjects = computed<string[]>(() => {
  if (is33Mode.value) {
    return selectedSubjects33.value;
  }
  if (is312Mode.value) {
    const subjects: string[] = [];
    if (firstSubject312.value) subjects.push(firstSubject312.value);
    subjects.push(...secondSubjects312.value);
    return subjects;
  }
  return [];
});

// 推荐页的 form 由后端档案回填，不能在省份回填时自动清空科类。

// ---- 监听科类变化，重新推导位次 ----
watch(() => form.subjectType, () => {
  derivedRank.value = null;
  derivedRankYear.value = null;
  if (form.score && form.province && form.subjectType) {
    onScoreInput();
  }
});

// ---- 监听Tab切换，重置显示数量 ----
watch(() => activeTab.value, () => {
  displayCount.value = PAGE_SIZE;
});

watch(() => majorSearchKeyword.value, () => {
  displayCount.value = PAGE_SIZE;
});

// ---- 计算属性 ----
const volunteerBlacklistKeys = computed(() => new Set(volunteerBlacklist.value.map(item => item.optionKey)));

const currentList = computed<RecommendationItem[]>(() => {
  if (!result.value) return [];
  return dedupeRecommendations(filterBlacklistedRecommendations(getRiskTabItems(activeTab.value)));
});

const majorSearchActive = computed(() => majorSearchKeyword.value.trim().length > 0);

const filteredList = computed<RecommendationItem[]>(() => {
  let list = majorSearchActive.value ? allRecommendationItems.value : currentList.value;
  if (filter.only985 === 'yes') list = list.filter((i) => i.is985);
  else if (filter.only985 === 'no') list = list.filter((i) => !i.is985);
  if (filter.only211 === 'yes') list = list.filter((i) => i.is211);
  else if (filter.only211 === 'no') list = list.filter((i) => !i.is211);
  if (profileStore.profile.requirePostgrad) {
    list = list.filter((i) => hasPostgradRate(i) || i.hasPostgradQualification);
  }
  if (majorSearchActive.value) {
    list = list.filter((i) => matchesMajorSearch(i, majorSearchKeyword.value));
  }
  return list;
});

const displayList = computed<RecommendationItem[]>(() => {
  return filteredList.value.slice(0, displayCount.value);
});

const hasMore = computed(() => displayCount.value < filteredList.value.length);
const riskCounts = computed(() => ({
  rush: dedupeRecommendations(filterBlacklistedRecommendations(result.value?.rush ?? [])).length,
  stable: dedupeRecommendations(filterBlacklistedRecommendations(result.value?.stable ?? [])).length,
  safe: dedupeRecommendations(filterBlacklistedRecommendations([
    ...(result.value?.safe ?? []),
    ...(result.value?.bottom ?? []),
  ])).length,
}));
const totalRecommendations = computed(() => riskCounts.value.rush + riskCounts.value.stable + riskCounts.value.safe);
const allRecommendationItems = computed<RecommendationItem[]>(() => {
  if (!result.value) return [];
  return dedupeRecommendations([
    ...filterBlacklistedRecommendations(result.value.rush || []),
    ...filterBlacklistedRecommendations(result.value.stable || []),
    ...filterBlacklistedRecommendations(result.value.safe || []),
    ...filterBlacklistedRecommendations(result.value.bottom || []),
  ]);
});
const balancedRecommendations = computed(() => pickBalancedRecommendations(REPORT_BALANCED_LIMIT));
const allReportRecommendations = computed(() => pickRiskBucketRecommendations(REPORT_ALL_TOTAL_LIMIT));
const balancedScopeSummary = computed(() => {
  const count = balancedRecommendations.value.length;
  return count > 0 ? `${formatRiskSummary(balancedRecommendations.value)}，共 ${count} 个` : '暂无可分析专业';
});
const allScopeSummary = computed(() => {
  const count = allReportRecommendations.value.length;
  return count > 0 ? `${formatRiskSummary(allReportRecommendations.value)}，共 ${count} 个` : '暂无可分析专业';
});
const selectedScopeSummary = computed(() => {
  const count = selectedItems.value.length;
  return count > 0 ? `${formatRiskSummary(selectedItems.value)}，共 ${count} 个` : '先在列表勾选专业';
});
const recommendRankForDisplay = computed(() => {
  return result.value?.meta?.userRank || Number(form.rank) || derivedRank.value || null;
});
const currentProfileSummary = computed(() => {
  const scorePart = form.score ? `${form.score}分` : '未填分数';
  const rankPart = recommendRankForDisplay.value ? `位次${recommendRankForDisplay.value}` : '未填位次';
  const genderPart = form.gender ? ` · ${form.gender}` : '';
  return `${form.province || '未填省份'} · ${form.admissionCategory || '普通类'} · ${form.subjectType || '未填科类'}${genderPart} · ${scorePart} · ${rankPart}`;
});
const activeRegionPreference = computed(() => {
  const selected = regionFilter.value.filter(item => item && item !== '不限');
  return selected;
});
const regionFilterTitle = computed(() => {
  const selected = activeRegionPreference.value;
  if (selected.length === 0) return '地域';
  return selected.length <= 2 ? selected.join('、') : `地域 ${selected.length}`;
});
const regionFilterSummary = computed(() => {
  const selected = activeRegionPreference.value;
  return selected.length > 0 ? `仅看：${selected.join('、')}` : '未限制地域';
});

function loadMore() {
  displayCount.value += PAGE_SIZE;
}

function collapseList() {
  displayCount.value = PAGE_SIZE;
  // 滚动回顶部区域
  window.scrollTo({ top: 300, behavior: 'smooth' });
}

// ---- 防抖函数 ----
function debounce(fn: Function, delay: number) {
  let timer: any;
  return (...args: any[]) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function handleUnauthorized() {
  userStore.logout();
  router.replace({
    name: 'login',
    query: { redirect: router.currentRoute.value.fullPath },
  });
}

function toggleRegionFilter(item: string) {
  if (item === '不限') {
    regionFilter.value = [];
    return;
  }

  const exists = regionFilter.value.includes(item);
  regionFilter.value = exists
    ? regionFilter.value.filter(value => value !== item)
    : [...regionFilter.value.filter(value => value !== '不限'), item];
}

async function applyRegionFilter() {
  showRegionFilterPopup.value = false;
  if (submitted.value) await onSubmit({ preferCache: true });
}

async function clearRegionFilter() {
  regionFilter.value = [];
  showRegionFilterPopup.value = false;
  if (submitted.value) await onSubmit({ preferCache: true });
}

async function toggleRequirePostgrad() {
  profileStore.updateProfile({
    requirePostgrad: !profileStore.profile.requirePostgrad,
  });
  displayCount.value = PAGE_SIZE;
  if (submitted.value) await onSubmit({ preferCache: true });
}

function buildRecommendRequestBody(score: number, rank: number): Record<string, unknown> {
  const body: Record<string, unknown> = {
    province: form.province,
    admissionCategory: form.admissionCategory || '普通类',
    subjectType: form.subjectType,
    applicationLevel: form.applicationLevel || '本科',
    batchCategory: form.batchCategory || 'regular',
    rawBatchName: form.rawBatchName || undefined,
    sortStrategy: sortStrategy.value,
    limit: RECOMMEND_BUCKET_LIMIT,
    // 性格推荐模式下启用霍兰德（需要有霍兰德测试结果）
    useHolland: sortStrategy.value === 'rank' && !!userStore.userInfo?.hollandCode,
  };

  if (score > 0) body.score = score;
  if (rank > 0) body.rank = rank;
  if (form.gender) body.gender = form.gender;
  if (currentSubjects.value.length > 0) body.userSubjects = currentSubjects.value;

  // 传递用户偏好参数（从 profileStore 读取）
  const ps = profileStore.profile;
  if (ps.heightCm) body.heightCm = ps.heightCm;
  if (ps.hasColorBlindness !== null) body.hasColorBlindness = ps.hasColorBlindness;
  if (ps.hasColorWeakness !== null) body.hasColorWeakness = ps.hasColorWeakness;
  if (ps.medicalRestrictionNotes) body.medicalRestrictionNotes = ps.medicalRestrictionNotes;
  if (ps.subjectScores && Object.keys(ps.subjectScores).length > 0) {
    body.subjectScores = ps.subjectScores;
  }
  const regionPreference = activeRegionPreference.value.length > 0
    ? activeRegionPreference.value
    : (ps.regionPreference || []).filter(item => item && item !== '不限');
  if (regionPreference.length > 0) {
    body.regionPreference = regionPreference;
    body.regionPreferenceMode = 'hard';
  }
  if (ps.collegePreference?.length > 0) body.collegePreference = ps.collegePreference;
  if (ps.tuitionPreference && ps.tuitionPreference !== '不限') body.tuitionPreference = ps.tuitionPreference;
  if (ps.targetMajors?.length > 0) body.targetMajors = ps.targetMajors;
  if (ps.priorityStrategy) body.priorityStrategy = ps.priorityStrategy;
  if (ps.requirePostgrad) body.requirePostgrad = true;

  return body;
}

function applyRecommendResult(data: RecommendResult) {
  result.value = dedupeRecommendResult(filterRecommendResultByBlacklist(data));
  submitted.value = true;
  activeTab.value = 'rush';
  expandedIdx.value = null;
  displayCount.value = PAGE_SIZE;
  selectedItems.value = selectedItems.value.filter(item => !isBlacklisted(item));
}

function mergeRecommendResult(base: RecommendResult | null, incoming: RecommendResult): RecommendResult {
  const cleanIncoming = filterRecommendResultByBlacklist(incoming);
  if (!base) return dedupeRecommendResult(cleanIncoming);
  return dedupeRecommendResult({
    ...base,
    rush: [...(base.rush || []), ...(cleanIncoming.rush || [])],
    stable: [...(base.stable || []), ...(cleanIncoming.stable || [])],
    safe: [...(base.safe || []), ...(cleanIncoming.safe || [])],
    bottom: [...(base.bottom || []), ...(cleanIncoming.bottom || [])],
    meta: {
      ...base.meta,
      preferenceApplied: Array.from(new Set([
        ...(base.meta?.preferenceApplied || []),
        ...(cleanIncoming.meta?.preferenceApplied || []),
        `专业/院校搜索(${majorSearchKeyword.value.trim()})`,
      ])),
    },
  });
}

function clearMajorSearch() {
  majorSearchKeyword.value = '';
  displayCount.value = PAGE_SIZE;
}

async function searchMajorCandidates() {
  const keyword = majorSearchKeyword.value.trim();
  if (!keyword) {
    showToast('请输入专业或院校名称');
    return;
  }

  const score = Number(form.score) || 0;
  const rank = Number(form.rank) || 0;
  if (!score && !rank) {
    showToast('分数和位次至少填一个');
    return;
  }

  if (is33Mode.value && selectedSubjects33.value.length === 0) {
    showToast('请选择选考科目');
    return;
  }
  if (is312Mode.value && (!firstSubject312.value || secondSubjects312.value.length < 2)) {
    showToast('请先补全选科');
    return;
  }

  majorSearchLoading.value = true;
  try {
    const token = getAuthToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const body: Record<string, unknown> = {
      ...buildRecommendRequestBody(score, rank),
      targetMajors: [keyword],
      limit: 800,
      scoreRange: 80,
    };

    const collegeRank = Number(body.rank) || derivedRank.value || result.value?.meta?.userRank || 0;
    const [majorOutcome, collegeOutcome] = await Promise.allSettled([
      fetchMajorSearchResult(body, headers),
      fetchCollegeSearchResult(keyword, body, collegeRank),
    ]);

    let mergedSearchResult: RecommendResult | null = null;
    for (const outcome of [majorOutcome, collegeOutcome]) {
      if (outcome.status === 'fulfilled' && outcome.value) {
        mergedSearchResult = mergeRecommendResult(mergedSearchResult, outcome.value);
      }
    }

    if (!mergedSearchResult) {
      const error = majorOutcome.status === 'rejected' ? majorOutcome.reason : collegeOutcome.status === 'rejected' ? collegeOutcome.reason : null;
      if (error) throw error;
      showToast('未找到符合当前筛选的专业或院校');
      return;
    }

    result.value = mergeRecommendResult(result.value, mergedSearchResult);
    submitted.value = true;
    displayCount.value = PAGE_SIZE;
    selectedItems.value = selectedItems.value.filter(item => !isBlacklisted(item));
    if (filteredList.value.length === 0) {
      showToast('未找到符合当前筛选的专业或院校');
    } else {
      showToast(`找到 ${filteredList.value.length} 条匹配候选`);
    }
  } catch (error: unknown) {
    console.error('Major or college search error:', error);
    const message = error instanceof Error ? error.message : '搜索失败，请重试';
    showToast(message);
  } finally {
    majorSearchLoading.value = false;
  }
}

async function fetchMajorSearchResult(body: Record<string, unknown>, headers: Record<string, string>): Promise<RecommendResult> {
  const response = await fetch('/api/recommend/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (response.status === 401) {
    handleUnauthorized();
    throw new Error('登录已过期，请重新登录');
  }

  const data = await response.json();
  if (data.code !== 0) {
    throw new Error(data.message || '搜索失败');
  }
  return data.data;
}

async function fetchCollegeSearchResult(
  keyword: string,
  baseBody: Record<string, unknown>,
  rank: number,
): Promise<RecommendResult | null> {
  if (!rank) return null;

  const targets = await resolveCollegeSearchTargets(keyword);
  if (targets.length === 0) return null;

  const settled = await Promise.allSettled(
    targets.map(target => byCollegeRecommend(buildByCollegeSearchBody(baseBody, target.name, rank))
      .then(result => byCollegeToRecommendResult(result, target.aliases))),
  );

  let merged: RecommendResult | null = null;
  for (const outcome of settled) {
    if (outcome.status === 'fulfilled') {
      merged = mergeRecommendResult(merged, outcome.value);
    } else {
      console.warn('College search branch failed:', outcome.reason);
    }
  }
  return merged;
}

async function resolveCollegeSearchTargets(keyword: string): Promise<CollegeSearchTarget[]> {
  const seen = new Set<string>();
  const targets: CollegeSearchTarget[] = [];
  const addTarget = (name: unknown, aliases: unknown[] = []) => {
    const collegeName = String(name || '').trim();
    if (!collegeName || seen.has(collegeName)) return;
    seen.add(collegeName);
    targets.push({
      name: collegeName,
      aliases: Array.from(new Set([keyword, collegeName, ...aliases].map(value => String(value || '').trim()).filter(Boolean))),
    });
  };

  addTarget(keyword);
  try {
    const result = await fetchCollegeList({ keyword, page: 1, pageSize: COLLEGE_SEARCH_LIMIT });
    const keywordNorm = normalizeMajorSearchValue(keyword);
    const items = [...(result.items || [])].sort((a: any, b: any) => collegeSearchRank(a, keywordNorm) - collegeSearchRank(b, keywordNorm));
    for (const college of items) {
      addTarget(college.name, [college.shortName, college.city, college.province]);
      if (targets.length >= COLLEGE_SEARCH_LIMIT) break;
    }
  } catch (error) {
    console.warn('Resolve college search targets failed:', error);
  }

  return targets.slice(0, COLLEGE_SEARCH_LIMIT);
}

function collegeSearchRank(college: any, keywordNorm: string): number {
  const fields = [college?.name, college?.shortName].map(normalizeMajorSearchValue).filter(Boolean);
  if (fields.some(field => field === keywordNorm)) return 0;
  if (fields.some(field => field.startsWith(keywordNorm))) return 1;
  if (fields.some(field => field.includes(keywordNorm))) return 2;
  return 3;
}

function buildByCollegeSearchBody(baseBody: Record<string, unknown>, collegeName: string, rank: number) {
  return {
    province: String(baseBody.province || form.province),
    admissionCategory: String(baseBody.admissionCategory || form.admissionCategory || '普通类'),
    subjectType: String(baseBody.subjectType || form.subjectType),
    applicationLevel: String(baseBody.applicationLevel || form.applicationLevel || '本科') as any,
    batchCategory: String(baseBody.batchCategory || form.batchCategory || 'regular') as any,
    gender: baseBody.gender as any,
    heightCm: baseBody.heightCm as any,
    hasColorBlindness: baseBody.hasColorBlindness as any,
    hasColorWeakness: baseBody.hasColorWeakness as any,
    medicalRestrictionNotes: baseBody.medicalRestrictionNotes as any,
    rank,
    collegeName,
  };
}

function byCollegeToRecommendResult(collegeResult: ByCollegeResult, aliases: string[]): RecommendResult {
  const withAliases = (items: RecommendationItem[] = []) => items.map(item => ({
    ...item,
    collegeSearchAliases: aliases,
  }) as RecommendationItem);
  return {
    rush: withAliases(collegeResult.rush || []),
    stable: withAliases(collegeResult.stable || []),
    safe: withAliases(collegeResult.safe || []),
    bottom: [],
    meta: {
      userRank: Number(form.rank) || derivedRank.value || result.value?.meta?.userRank || 0,
      province: form.province,
      admissionCategory: form.admissionCategory || '普通类',
      applicationLevel: form.applicationLevel,
      batchCategory: form.batchCategory,
      gender: form.gender || undefined,
      subjectType: form.subjectType,
      rushRange: result.value?.meta?.rushRange || [0, 0],
      stableRange: result.value?.meta?.stableRange || [0, 0],
      safeRange: result.value?.meta?.safeRange || [0, 0],
      totalRush: collegeResult.rush?.length || 0,
      totalStable: collegeResult.stable?.length || 0,
      totalSafe: collegeResult.safe?.length || 0,
      preferenceApplied: [`院校搜索(${collegeResult.college?.name || aliases[0] || majorSearchKeyword.value.trim()})`],
    },
  };
}

// ---- 分数输入 -> 自动推导位次 ----
const onScoreInput = debounce(async () => {
  derivedRank.value = null;
  derivedRankYear.value = null;

  const score = Number(form.score);
  if (!score || !form.province || !form.subjectType) {
    return;
  }

  derivedRankLoading.value = true;
  try {
    const res = await fetch(
      `/api/recommend/score-to-rank?province=${encodeURIComponent(form.province)}&subjectType=${encodeURIComponent(form.subjectType)}&score=${score}`,
      { headers: getAuthHeaders() },
    );
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = await res.json();
    if (data.code === 0 && data.data?.rank) {
      derivedRank.value = data.data.rank;
      derivedRankYear.value = data.data.year ?? null;
    }
  } catch (e) {
    // 静默失败
  } finally {
    derivedRankLoading.value = false;
  }
}, 500);

async function onSubmit(options: { preferCache?: boolean } = {}) {
  if (!form.province || !form.subjectType) {
    showToast('请选择省份和科类');
    return;
  }

  // 转换为数字（v-model 在 Vant 自定义组件上不会自动转数字）
  const score = Number(form.score) || 0;
  const rank = Number(form.rank) || 0;

  if (!score && !rank) {
    showToast('分数和位次至少填一个');
    return;
  }

  // 新高考省份校验选科
  if (is33Mode.value && selectedSubjects33.value.length === 0) {
    showToast('请选择选考科目');
    return;
  }
  if (is312Mode.value) {
    if (!firstSubject312.value) {
      showToast('请选择首选科目');
      return;
    }
    if (secondSubjects312.value.length < 2) {
      showToast('再选科目需选择2门');
      return;
    }
  }

  const body = buildRecommendRequestBody(score, rank);
  const cacheKey = getRecommendCacheKey(userStore.userInfo?.id, body);

  if (options.preferCache) {
    const cached = readRecommendCache(cacheKey);
    if (cached) {
      applyRecommendResult(cached);
      return;
    }
  }

  loading.value = true;
  try {
    const token = getAuthToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const response = await fetch('/api/recommend/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (response.status === 401) {
      handleUnauthorized();
      throw new Error('登录已过期，请重新登录');
    }

    const data = await response.json();

    if (data.code === 0) {
      applyRecommendResult(data.data);
      writeRecommendCache(cacheKey, data.data);
    } else {
      showToast(data.message || '请求失败');
    }
  } catch (err: unknown) {
    console.error('Recommend error:', err);
    const message = err instanceof Error ? err.message : '请求失败，请重试';
    showToast(message);
  } finally {
    loading.value = false;
  }
}

async function onSortStrategyChange() {
  if (submitted.value) await onSubmit({ preferCache: true });
}

// 趋势数据缓存
const trendCache = ref<Map<string, Array<{ year: number; value: number; label?: string; isReferenceScore?: boolean }>>>(new Map());

function getTrendForItem(item: RecommendationItem): Array<{ year: number; value: number; label?: string; isReferenceScore?: boolean }> {
  if (!item.collegeId || !item.majorId) return [];
  const key = `${item.collegeId}|${item.majorId}`;
  return trendCache.value.get(key) || [];
}

async function loadTrend(item: RecommendationItem) {
  if (!item.collegeId || !item.majorId) return;
  const key = `${item.collegeId}|${item.majorId}`;
  if (trendCache.value.has(key)) return;

  try {
    const token = getAuthToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(
      `/api/majors/${item.majorId}/admission?province=${encodeURIComponent(form.province)}&subjectType=${encodeURIComponent(form.subjectType)}`,
      { headers }
    );
    if (res.status === 401) {
      handleUnauthorized();
      return;
    }
    const data = await res.json();
    const scores = Array.isArray(data.data) ? data.data : (Array.isArray(data) ? data : []);

    const yearMap = new Map<number, { value: number; label?: string; isReferenceScore?: boolean }>();
    for (const s of scores) {
      if (s.minScore && s.collegeName === item.collegeName) {
        const year = Number(s.scoreYear || s.year);
        const label = s.yearLabel || `${year}年`;
        const existing = yearMap.get(year);
        if (!existing || s.minScore < existing.value) {
          yearMap.set(year, {
            value: s.minScore,
            label,
            isReferenceScore: Boolean(s.isReferenceScore),
          });
        }
      }
    }
    const trend = Array.from(yearMap.entries())
      .map(([year, item]) => ({ year, ...item }))
      .sort((a, b) => a.year - b.year);

    trendCache.value.set(key, trend);
  } catch {
    // 静默失败
  }
}

function toggleExpand(idx: number) {
  if (expandedIdx.value === idx) {
    expandedIdx.value = null;
  } else {
    expandedIdx.value = idx;
    const item = displayList.value[idx];
    if (item) loadTrend(item);
  }
}

function otherMajors(item: RecommendationItem): string[] {
  if (!item.majorGroupMajors) return [];
  return item.majorGroupMajors.filter(m => m !== item.majorName);
}

function otherMajorsTotal(item: RecommendationItem): number {
  const count = Number((item as RecommendationItem & { majorGroupMajorsCount?: number }).majorGroupMajorsCount);
  if (Number.isFinite(count) && count > 0) return count;
  return otherMajors(item).length;
}

function toggleExpandMajors(idx: number) {
  expandedMajors.value[idx] = !expandedMajors.value[idx];
}

function normalizeMajorSearchValue(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s,，、;；:：()（）【】\[\]{}<>《》\-_/\\]+/g, '')
    .trim();
}

function isSubsequenceMatch(text: string, keyword: string): boolean {
  if (!keyword) return true;
  let cursor = 0;
  for (const char of keyword) {
    cursor = text.indexOf(char, cursor);
    if (cursor < 0) return false;
    cursor += 1;
  }
  return true;
}

function majorSearchFields(item: RecommendationItem): string[] {
  return [
    item.collegeName,
    item.canonicalCollegeName,
    item.collegeCity,
    item.collegeLevel,
    item.collegeNature,
    item.is985 ? '985' : '',
    item.is211 ? '211' : '',
    item.isDoubleFirstClass ? '双一流' : '',
    item.majorName,
    item.majorCategory,
    item.majorDegree,
    item.majorGroup,
    item.majorGroupName,
    ...(Array.isArray((item as any).collegeSearchAliases) ? (item as any).collegeSearchAliases : []),
    ...(Array.isArray(item.majorGroupMajors) ? item.majorGroupMajors : []),
    ...(Array.isArray(item.majorNames) ? item.majorNames : []),
  ].map(value => String(value || '').trim()).filter(Boolean);
}

function matchesMajorSearch(item: RecommendationItem, keyword: string): boolean {
  const terms = String(keyword || '')
    .split(/[\s,，、;；]+/)
    .map(normalizeMajorSearchValue)
    .filter(Boolean);
  if (terms.length === 0) return true;
  const fields = majorSearchFields(item).map(normalizeMajorSearchValue).filter(Boolean);
  return terms.every(term => fields.some(field => field.includes(term) || isSubsequenceMatch(field, term)));
}

function majorSearchHit(item: RecommendationItem, keyword: string): string {
  const term = normalizeMajorSearchValue(keyword);
  if (!term) return '';
  return majorSearchFields(item).find(field => {
    const normalized = normalizeMajorSearchValue(field);
    return normalized.includes(term) || isSubsequenceMatch(normalized, term);
  }) || '';
}

function recommendationKey(item: RecommendationItem): string {
  return [
    item.collegeName || '',
    item.majorGroup || '',
    item.majorName || '',
    item.batchCategory || '',
    item.rawBatchName || '',
    item.genderRequirement || '',
  ].map(value => String(value || '').trim()).join('|');
}

function volunteerOptionKey(item: RecommendationItem | Record<string, any>): string {
  return [
    form.province,
    form.admissionCategory || '普通类',
    form.subjectType,
    form.applicationLevel || '',
    item.batchCategory || form.batchCategory || 'regular',
    form.gender || '',
    item.collegeName || '',
    item.majorGroup || item.majorName || '',
  ].map(value => String(value || '').trim()).join('|');
}

function isBlacklisted(item: RecommendationItem): boolean {
  return volunteerBlacklistKeys.value.has(volunteerOptionKey(item));
}

function filterBlacklistedRecommendations(items: RecommendationItem[]): RecommendationItem[] {
  if (volunteerBlacklistKeys.value.size === 0) return items;
  return items.filter(item => !isBlacklisted(item));
}

function filterRecommendResultByBlacklist(data: RecommendResult): RecommendResult {
  return {
    ...data,
    rush: filterBlacklistedRecommendations(data.rush || []),
    stable: filterBlacklistedRecommendations(data.stable || []),
    safe: filterBlacklistedRecommendations(data.safe || []),
    bottom: filterBlacklistedRecommendations(data.bottom || []),
  };
}

function dedupeRecommendResult(data: RecommendResult): RecommendResult {
  return {
    ...data,
    rush: dedupeRecommendations(data.rush || []),
    stable: dedupeRecommendations(data.stable || []),
    safe: dedupeRecommendations(data.safe || []),
    bottom: dedupeRecommendations(data.bottom || []),
  };
}

function getRiskTabItems(tab: RiskTab): RecommendationItem[] {
  if (!result.value) return [];
  if (tab === 'safe') {
    return [
      ...(result.value.safe || []),
      ...(result.value.bottom || []),
    ];
  }
  return result.value[tab] || [];
}

function buildBlacklistPayload(item: RecommendationItem): AddVolunteerBlacklistPayload {
  return {
    province: form.province,
    admissionCategory: form.admissionCategory || '普通类',
    subjectType: form.subjectType,
    applicationLevel: form.applicationLevel || '本科',
    batchCategory: item.batchCategory || form.batchCategory || 'regular',
    gender: form.gender || undefined,
    collegeName: item.collegeName,
    majorName: item.majorName,
    majorGroup: item.majorGroup,
    groupName: item.majorGroupName,
    majorGroupMajors: item.majorGroupMajors || [],
    reason: '用户在推荐页手动拉黑',
  };
}

function isBlacklistLoading(item: RecommendationItem): boolean {
  return blacklistLoadingKeys.value.has(volunteerOptionKey(item));
}

async function loadVolunteerBlacklist() {
  try {
    volunteerBlacklist.value = await getVolunteerBlacklist();
    if (result.value) {
      result.value = dedupeRecommendResult(filterRecommendResultByBlacklist(result.value));
      selectedItems.value = selectedItems.value.filter(item => !isBlacklisted(item));
    }
  } catch (error) {
    console.warn('加载志愿选项黑名单失败:', error);
  }
}

async function blacklistRecommendation(item: RecommendationItem) {
  const key = volunteerOptionKey(item);
  if (blacklistLoadingKeys.value.has(key)) return;

  try {
    await showDialog({
      title: '拉黑志愿选项',
      message: `确认拉黑 ${item.collegeName} ${item.majorGroup ? `专业组${item.majorGroup}` : item.majorName} 吗？拉黑后推荐页和 AI 补充都不会再选它。`,
      showCancelButton: true,
      confirmButtonText: '拉黑',
    });
  } catch {
    return;
  }

  blacklistLoadingKeys.value = new Set([...blacklistLoadingKeys.value, key]);
  try {
    const created = await addVolunteerBlacklist(buildBlacklistPayload(item));
    volunteerBlacklist.value = [
      created,
      ...volunteerBlacklist.value.filter(row => row.optionKey !== created.optionKey),
    ];
    result.value = result.value ? dedupeRecommendResult(filterRecommendResultByBlacklist(result.value)) : result.value;
    selectedItems.value = selectedItems.value.filter(selected => volunteerOptionKey(selected) !== key);
    clearRecommendCache();
    showToast('已加入志愿选项黑名单');
  } catch (error: any) {
    showToast(error?.message || '拉黑失败，请重试');
  } finally {
    const next = new Set(blacklistLoadingKeys.value);
    next.delete(key);
    blacklistLoadingKeys.value = next;
  }
}

function dedupeRecommendations(items: RecommendationItem[]): RecommendationItem[] {
  const seen = new Set<string>();
  const deduped: RecommendationItem[] = [];
  for (const item of items) {
    const key = recommendationKey(item);
    if (!key.trim() || seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }
  return deduped;
}

function formatRiskSummary(items: RecommendationItem[]): string {
  const counts = items.reduce<Record<string, number>>((acc, item) => {
    const risk = item.riskLevel === '垫底' ? '保' : (item.riskLevel || '未标注');
    acc[risk] = (acc[risk] || 0) + 1;
    return acc;
  }, {});
  return ['冲', '稳', '保']
    .filter(risk => counts[risk])
    .map(risk => `${risk}${counts[risk]}`)
    .join(' / ') || '风险层级未标注';
}

function isSelected(item: RecommendationItem): boolean {
  const key = recommendationKey(item);
  return selectedItems.value.some(i => recommendationKey(i) === key);
}

function toggleSelect(item: RecommendationItem) {
  const key = recommendationKey(item);
  const idx = selectedItems.value.findIndex(i => recommendationKey(i) === key);
  if (idx >= 0) {
    selectedItems.value.splice(idx, 1);
  } else {
    selectedItems.value.push(item);
  }
}

function selectAll() {
  selectedItems.value = dedupeRecommendations(filteredList.value);
}

function deselectAll() {
  selectedItems.value = [];
}

function goBack() {
  history.back();
}

function goProfileForm() {
  router.push('/profile/form');
}

function goCollegeDetail(item: RecommendationItem) {
  const id = Number(item.collegeId);
  if (Number.isFinite(id) && id > 0) {
    router.push({ name: 'college-detail', params: { id: String(id) } }).catch((error) => {
      console.error('打开院校详情失败:', error);
      showToast('打开院校详情失败，请稍后重试');
    });
    return;
  }

  const detailKeyword = item.canonicalCollegeName || item.collegeName;
  if (detailKeyword) {
    showToast('正在按院校名称查询详情');
    router.push({
      name: 'college-list',
      query: { keyword: detailKeyword },
    }).catch((error) => {
      console.error('打开院校查询失败:', error);
      showToast('打开院校查询失败，请稍后重试');
    });
    return;
  }

  showToast('院校详情编号缺失，请刷新后重试');
}

function goMajorDetail(item: RecommendationItem) {
  if (item.majorId) {
    router.push(`/majors/${item.majorId}`);
    return;
  }

  if (item.majorName) {
    router.push({
      name: 'major-list',
      query: { keyword: item.majorName },
    });
  }
}

function riskClass(level: string) {
  if (level === '冲') return 'risk-rush';
  if (level === '稳') return 'risk-stable';
  return 'risk-safe';
}

function riskTagType(level: string): 'warning' | 'success' | 'primary' {
  if (level === '冲') return 'warning';
  if (level === '稳') return 'success';
  return 'primary';
}

function getMatchClass(score: number): string {
  if (score >= 80) return 'match-high';
  if (score >= 50) return 'match-medium';
  return 'match-low';
}

function getProbabilityClass(probability: number): string {
  if (probability >= 80) return 'probability-high';
  if (probability >= 30) return 'probability-medium';
  return 'probability-low';
}

function displayAdmissionProbability(item: RecommendationItem): number | undefined {
  return item.admissionProbability ?? item.strictestAdmissionProbability;
}

function hasPostgradRate(item: RecommendationItem): boolean {
  const rate = Number(item.postgradRate);
  return Number.isFinite(rate) && rate > 0;
}

function getPostgradTagText(item: RecommendationItem): string {
  if (hasPostgradRate(item)) return `保研率 ${item.postgradRate}%`;
  if (item.hasPostgradQualification) return '可保研';
  return '';
}

// ---- 选科匹配 ----
const userSubjects = computed<string[]>(() => {
  // 优先使用表单中选择的科目
  if (currentSubjects.value.length > 0) {
    return currentSubjects.value;
  }
  // 回退到用户档案中的选科
  const profile = userStore.userInfo;
  const fromProfile = parseSavedSubjects(profile?.selectedSubjects);
  return fromProfile.length > 0 ? fromProfile : [...(profileStore.profile.selectedSubjects || [])];
});

function getSelectionTagType(req: string | null): 'success' | 'warning' | 'default' {
  if (!req || isUnlimitedSelectionRequirement(req)) return 'default';
  if (userSubjects.value.length === 0) return 'warning';
  return isSelectionMatch(req) ? 'success' : 'warning';
}

function normalizeSelectionText(value: string | null | undefined): string {
  return String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isUnlimitedSelectionRequirement(value: string | null | undefined): boolean {
  const text = normalizeSelectionText(value);
  return !text || /不限|不提|无要求|不限选考|科目不限/.test(text);
}

function normalizeSubjectName(value: string | null | undefined): string {
  const text = String(value || '').replace(/\s+/g, '').trim();
  if (!text) return '';
  if (text.includes('思想政治') || text.includes('政治')) return '政治';
  if (text.includes('物理')) return '物理';
  if (text.includes('化学')) return '化学';
  if (text.includes('生物')) return '生物';
  if (text.includes('历史')) return '历史';
  if (text.includes('地理')) return '地理';
  if (text.includes('技术')) return '技术';
  return text;
}

function extractSelectionSubjects(text: string): string[] {
  const matches = text.match(/思想政治|通用技术|信息技术|物理|化学|生物|政治|历史|地理|技术/g) || [];
  const subjects = matches
    .map(subject => normalizeSubjectName(subject))
    .filter(Boolean);
  return Array.from(new Set(subjects));
}

function matchesSelectionSegment(segment: string, userSet: Set<string>): boolean {
  if (!segment || isUnlimitedSelectionRequirement(segment)) return true;
  const subjects = extractSelectionSubjects(segment);
  if (subjects.length === 0) return false;
  const hasEitherIntent = /或|任选|任[一1]门|其中[一1]门|至少.*[一1]门|选考.*[一1]门/.test(segment);
  return hasEitherIntent
    ? subjects.some(subject => userSet.has(subject))
    : subjects.every(subject => userSet.has(subject));
}

function isSelectionMatch(req: string | null): boolean {
  const requirement = normalizeSelectionText(req);
  if (isUnlimitedSelectionRequirement(requirement)) return true;
  if (userSubjects.value.length === 0) return true;

  const userSet = new Set(userSubjects.value.map(subject => normalizeSubjectName(subject)).filter(Boolean));
  if (userSet.size === 0) return true;

  const compactRequirement = requirement.replace(/\s+/g, '');
  if (/首选|再选/.test(compactRequirement)) {
    const parts = compactRequirement.split(/再选(?:科目)?(?:要求)?[:：]?/);
    const primaryPart = parts[0] || '';
    const secondaryPart = parts.slice(1).join('再选');
    return (
      matchesSelectionSegment(primaryPart, userSet) &&
      matchesSelectionSegment(secondaryPart, userSet)
    );
  }

  return matchesSelectionSegment(compactRequirement, userSet);
}

function getMatchDescription(item: RecommendationItem, hollandCode: string): string {
  if (!hollandCode) return '';

  const score = item.matchScore ?? 0;
  const major = item.majorName || '';
  const category = item.majorCategory || '';

  // 霍兰德类型中文名
  const typeNames: Record<string, string> = {
    R: '现实型（动手操作）',
    I: '研究型（探索分析）',
    A: '艺术型（创意表达）',
    S: '社会型（助人服务）',
    E: '企业型（管理领导）',
    C: '常规型（数据规范）',
  };

  const typeName = typeNames[hollandCode] || hollandCode;

  // 霍兰德类型到专业关键词的映射（与后端一致）
  const hollandMajorMap: Record<string, string[]> = {
    R: ['机械', '电气', '计算机', '软件', '土木', '建筑', '工程', '自动化', '电子', '信息', '材料', '能源', '动力', '测控', '车辆', '航空', '航天', '船舶'],
    I: ['数学', '物理', '化学', '生物', '医学', '药学', '基础医学', '临床', '口腔', '心理学', '统计', '精算', '天文', '地理', '环境', '生态'],
    A: ['文学', '艺术', '设计', '音乐', '舞蹈', '戏剧', '影视', '动画', '美术', '摄影', '新闻', '传播', '广告', '编导', '播音', '主持', '表演'],
    S: ['教育', '法学', '社会', '心理', '公共管理', '政治', '马克思主义', '哲学', '历史', '人类学', '民族学', '社会工作', '思想政治'],
    E: ['经济', '管理', '工商', '金融', '会计', '审计', '贸易', '商务', '营销', '人力资源', '物流', '供应链', '电商', '旅游', '酒店'],
    C: ['会计', '财务', '审计', '档案', '图书馆', '信息管理', '数据', '统计', '税务', '保险', '行政', '文秘', '编辑', '出版'],
  };

  // 匹配的专业关键词
  const keywords = hollandMajorMap[hollandCode] || [];
  const searchText = `${major} ${category}`;
  const matchedKeywords = keywords.filter(kw => searchText.includes(kw));

  if (score >= 80) {
    if (matchedKeywords.length > 0) {
      return `${typeName}特质与本专业高度契合，${matchedKeywords[0]}方向与你的性格优势匹配度高，学习和从事相关工作会感到得心应手`;
    }
    return `${typeName}特质与本专业方向高度吻合，适合从事相关领域工作`;
  } else if (score >= 50) {
    if (matchedKeywords.length > 0) {
      return `${typeName}特质与本专业有一定契合度，${matchedKeywords[0]}方向较为适合，可考虑发展`;
    }
    return `${typeName}特质与本专业方向有一定契合，属于可选范围`;
  } else {
    return `${typeName}特质与本专业方向匹配度一般，建议结合其他因素综合考虑`;
  }
}

function getRiskTargets(totalLimit: number): Record<'rush' | 'stable' | 'safe', number> {
  const rush = Math.round(totalLimit * REPORT_RISK_RATIO.rush);
  const safe = Math.round(totalLimit * REPORT_RISK_RATIO.safe);
  return {
    rush,
    stable: Math.max(0, totalLimit - rush - safe),
    safe,
  };
}

function pickBalancedRecommendations(limit = REPORT_BALANCED_LIMIT): RecommendationItem[] {
  const rushItems = dedupeRecommendations(result.value?.rush ?? []);
  const stableItems = dedupeRecommendations(result.value?.stable ?? []);
  const safeItems = dedupeRecommendations([
    ...(result.value?.safe ?? []),
    ...(result.value?.bottom ?? []),
  ]);
  const total = rushItems.length + stableItems.length + safeItems.length;

  if (total === 0) return [];
  if (total <= limit) {
    return dedupeRecommendations([
      ...rushItems,
      ...stableItems,
      ...safeItems,
    ]);
  }

  return limitReportRecommendationsByRisk([
    ...rushItems,
    ...stableItems,
    ...safeItems,
  ], limit);
}

function limitReportRecommendationsByRisk(items: RecommendationItem[], totalLimit = REPORT_ALL_TOTAL_LIMIT): RecommendationItem[] {
  const deduped = dedupeRecommendations(items);
  const normalizeRisk = (value?: string) => value === '冲' ? '冲' : value === '保' || value === '垫底' ? '保' : '稳';
  const pools = {
    rush: deduped.filter(item => normalizeRisk(item.riskLevel) === '冲'),
    stable: deduped.filter(item => normalizeRisk(item.riskLevel) === '稳'),
    safe: deduped.filter(item => normalizeRisk(item.riskLevel) === '保'),
  };
  const targets = getRiskTargets(totalLimit);
  const selected = {
    rush: pools.rush.slice(0, targets.rush),
    stable: pools.stable.slice(0, targets.stable),
    safe: pools.safe.slice(0, targets.safe),
  };
  const selectedKeys = new Set(
    [...selected.rush, ...selected.stable, ...selected.safe].map(recommendationKey),
  );
  const fillOrder: Array<'stable' | 'safe' | 'rush'> = ['stable', 'safe', 'rush'];
  for (const risk of fillOrder) {
    for (const item of pools[risk]) {
      if (selectedKeys.size >= totalLimit) break;
      const key = recommendationKey(item);
      if (selectedKeys.has(key)) continue;
      selected[risk].push(item);
      selectedKeys.add(key);
    }
    if (selectedKeys.size >= totalLimit) break;
  }

  return dedupeRecommendations([
    ...selected.rush,
    ...selected.stable,
    ...selected.safe,
  ]).slice(0, totalLimit);
}

function pickRiskBucketRecommendations(totalLimit = REPORT_ALL_TOTAL_LIMIT): RecommendationItem[] {
  return limitReportRecommendationsByRisk(allRecommendationItems.value, totalLimit);
}

function getReportRecommendations(scope: ReportScope): RecommendationItem[] {
  if (scope === 'selected') return dedupeRecommendations(selectedItems.value).slice(0, REPORT_ALL_TOTAL_LIMIT);
  if (scope === 'all') return allReportRecommendations.value;
  return balancedRecommendations.value;
}

function getAnalysisRecommendations(scope: ReportScope, reportRecommendations: RecommendationItem[]): RecommendationItem[] {
  if (scope === 'selected') return dedupeRecommendations(selectedItems.value).slice(0, REPORT_ANALYSIS_LIMIT);
  return dedupeRecommendations(reportRecommendations).slice(0, REPORT_ANALYSIS_LIMIT);
}

type ReportPayloadMode = 'analysis' | 'candidatePool';
type ReportStorageFallback = typeof REPORT_STORAGE_FALLBACKS[number];

function trimReportText(value: unknown, limit = REPORT_TEXT_LIMIT): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text) return undefined;
  return text.length > limit ? `${text.slice(0, limit)}...` : text;
}

function compactMajorGroupMajors(value?: string[], limit = REPORT_MAJOR_GROUP_LIMIT): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const majors = value
    .filter((major): major is string => typeof major === 'string' && major.trim().length > 0)
    .map(major => major.trim())
    .slice(0, limit);
  return majors.length > 0 ? majors : undefined;
}

function dropEmptyReportFields(payload: Record<string, any>): Record<string, any> {
  for (const key of Object.keys(payload)) {
    const value = payload[key];
    if (value === undefined || value === null || value === '') {
      delete payload[key];
    }
  }
  return payload;
}

function recommendationTips(item: RecommendationItem): Array<{ label: string; text: string }> {
  const source = item as RecommendationItem & Record<string, any>;
  const rawTips = [
    { label: '体检风险', text: Array.isArray(source.physicalRestrictionWarnings) ? source.physicalRestrictionWarnings.join('；') : source.physicalRestrictionWarnings },
    { label: '建议', text: source.advisoryNote },
    { label: '身高', text: source.heightRequirement },
    { label: '色觉', text: source.colorVisionRequirement },
    { label: '体检', text: source.physicalExamTip },
    { label: '备注', text: source.admissionRemark },
  ];
  const seen = new Set<string>();
  return rawTips
    .map(tip => ({ label: tip.label, text: String(tip.text || '').trim() }))
    .filter(tip => tip.text)
    .filter(tip => {
      const key = `${tip.label}|${tip.text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);
}

function trimReportList(value: unknown, limit: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = value
    .map(item => trimReportText(item, limit))
    .filter((item): item is string => Boolean(item));
  return values.length > 0 ? values : undefined;
}

function toReportRecommendation(
  item: RecommendationItem,
  mode: ReportPayloadMode = 'candidatePool',
  options: { groupMajors?: number; text?: number } = {},
): Record<string, any> {
  const source = item as RecommendationItem & Record<string, any>;
  const textLimit = options.text ?? REPORT_TEXT_LIMIT;
  const groupMajorsLimit = options.groupMajors ?? REPORT_MAJOR_GROUP_LIMIT;
  const payload: Record<string, any> = {
    collegeId: item.collegeId,
    majorId: item.majorId,
    collegeName: item.collegeName,
    canonicalCollegeName: item.canonicalCollegeName,
    collegeCity: item.collegeCity,
    collegeLevel: item.collegeLevel,
    collegeNature: item.collegeNature,
    is985: item.is985,
    is211: item.is211,
    isDoubleFirstClass: item.isDoubleFirstClass,
    majorName: item.majorName,
    majorCategory: item.majorCategory,
    majorDegree: item.majorDegree,
    avgRank: item.avgRank,
    avgScore: item.avgScore,
    groupAvgRank: item.groupAvgRank,
    groupAvgScore: item.groupAvgScore,
    referenceBasis: item.referenceBasis,
    minRank: source.minRank,
    minScore: source.minScore,
    admissionProbability: item.admissionProbability,
    strictestAdmissionProbability: item.strictestAdmissionProbability,
    riskLevel: item.riskLevel,
    majorGroup: item.majorGroup,
    majorGroupName: item.majorGroupName,
    majorGroupMajors: compactMajorGroupMajors(item.majorGroupMajors, groupMajorsLimit),
    selectionRequirement: item.selectionRequirement,
    rawBatchName: item.rawBatchName,
    batchCategory: item.batchCategory,
    genderRequirement: item.genderRequirement,
    admissionRemark: trimReportText(item.admissionRemark, textLimit),
    advisoryNote: trimReportText(item.advisoryNote, textLimit),
    heightRequirement: trimReportText(item.heightRequirement, textLimit),
    colorVisionRequirement: trimReportText(item.colorVisionRequirement, textLimit),
    physicalExamTip: trimReportText(item.physicalExamTip, textLimit),
    physicalRestrictionWarnings: trimReportList(source.physicalRestrictionWarnings, textLimit),
    physicalRestrictionExcluded: source.physicalRestrictionExcluded,
    matchScore: item.matchScore,
    postgradRate: item.postgradRate,
    hasPostgradQualification: item.hasPostgradQualification,
  };

  if (mode === 'analysis') {
    payload.collegeDesc = trimReportText(item.collegeDesc, textLimit);
    payload.majorDesc = trimReportText(item.majorDesc, textLimit);
    payload.collegeReviewSummary = trimReportText(item.collegeReviewSummary, textLimit);
  }

  return dropEmptyReportFields(payload);
}

function buildStoredReportData(
  scope: ReportScope,
  comparisonData: RecommendationItem[],
  preferences: Record<string, any>,
  fallback: ReportStorageFallback,
): Record<string, any> {
  const selectedPayload = selectedItems.value.length > 0
    ? limitReportRecommendationsByRisk(selectedItems.value, fallback.selectedItems)
      .map(item => toReportRecommendation(item, 'candidatePool', fallback))
    : [];
  const allPayload = pickRiskBucketRecommendations(fallback.allItems)
    .map(item => toReportRecommendation(item, 'candidatePool', fallback));

  return {
    province: form.province,
    admissionCategory: form.admissionCategory || '普通类',
    subjectType: form.subjectType,
    applicationLevel: form.applicationLevel || '本科',
    batchCategory: form.batchCategory || 'regular',
    rawBatchName: form.rawBatchName || undefined,
    gender: form.gender || undefined,
    score: Number(form.score) || 0,
    subjectScores: profileStore.profile.subjectScores || {},
    rank: result.value?.meta?.userRank || recommendRankForDisplay.value || 0,
    recommendations: comparisonData.map(item => toReportRecommendation(item, 'analysis', fallback)),
    selectedItems: selectedPayload,
    allItems: allPayload,
    reportScope: scope,
    preferences,
  };
}

function storeAiReportData(scope: ReportScope, comparisonData: RecommendationItem[], preferences: Record<string, any>): boolean {
  let lastSize = 0;
  sessionStorage.removeItem('aiReportData');
  sessionStorage.removeItem('aiVolunteerReportCheckpoint');

  for (const fallback of REPORT_STORAGE_FALLBACKS) {
    const reportData = buildStoredReportData(scope, comparisonData, preferences, fallback);
    if (userStore.userInfo?.hollandCode) {
      reportData.hollandCode = userStore.userInfo.hollandCode;
    }
    const payload = JSON.stringify(reportData);
    lastSize = payload.length;
    try {
      sessionStorage.setItem('aiReportData', payload);
      return true;
    } catch (error) {
      console.warn('AI report data storage failed, retrying with smaller payload:', {
        allItems: fallback.allItems,
        selectedItems: fallback.selectedItems,
        size: payload.length,
        error,
      });
      sessionStorage.removeItem('aiReportData');
    }
  }

  const minimalFallback = { allItems: 40, selectedItems: 40, groupMajors: 6, text: 50 };
  const minimalData = buildStoredReportData(scope, comparisonData.slice(0, 3), preferences, minimalFallback);
  if (userStore.userInfo?.hollandCode) {
    minimalData.hollandCode = userStore.userInfo.hollandCode;
  }
  try {
    sessionStorage.setItem('aiReportData', JSON.stringify(minimalData));
    return true;
  } catch (error) {
    console.error('写入 AI 报告数据失败:', { error, lastSize });
    showToast('候选池仍然过大，请少选一些候选后再生成报告');
    return false;
  }
}

function openReportScopePopup() {
  if (allRecommendationItems.value.length === 0) {
    showToast('暂无可分析专业，请先生成推荐结果');
    return;
  }
  showReportScopePopup.value = true;
}

function goAiReportWithScope(scope: ReportScope) {
  const analysisData = getReportRecommendations(scope);
  if (analysisData.length === 0) {
    showToast(scope === 'selected' ? '请先勾选要分析的专业' : '暂无可分析专业');
    return;
  }
  const comparisonData = getAnalysisRecommendations(scope, analysisData);

  // 收集用户偏好
  const ps = profileStore.profile;
  const preferences: Record<string, any> = {};
  if (ps.regionPreference?.length) preferences.regionPreference = ps.regionPreference;
  if (ps.collegePreference?.length) preferences.collegePreference = ps.collegePreference;
  if (ps.tuitionPreference && ps.tuitionPreference !== '不限') preferences.tuitionPreference = ps.tuitionPreference;
  if (ps.targetMajors?.length) preferences.targetMajors = ps.targetMajors;
  if (ps.priorityStrategy) preferences.priorityStrategy = ps.priorityStrategy;
  if (ps.graduationPlan?.length) preferences.graduationPlan = ps.graduationPlan;
  if (ps.familyCondition && ps.familyCondition !== '不限') preferences.familyCondition = ps.familyCondition;

  if (!storeAiReportData(scope, comparisonData, preferences)) return;
  showReportScopePopup.value = false;

  router.push({
    name: 'ai-report',
    query: {
      source: 'recommend',
      ts: String(Date.now()),
    },
  }).catch((error) => {
    console.error('跳转 AI 报告失败:', error);
    showToast('打开 AI 报告失败，请稍后重试');
  });
}

// ---- 页面加载时自动发起推荐 ----
onMounted(async () => {
  await userStore.fetchProfile();
  await loadVolunteerBlacklist();

  const profile = userStore.userInfo;

  // 优先从后端用户档案读取，回退到本地 profileStore
  const ps = profileStore.profile;
  const province = profile?.province || ps.province || '';
  const admissionCategory = normalizeAdmissionCategory(profile?.admissionCategory || ps.admissionCategory, profile?.subjectType || ps.subjectType);
  const subjectType = profile?.subjectType || ps.subjectType || '';
  const applicationLevel = ps.applicationLevel || '本科';
  const gender = (profile?.gender || ps.gender || '') as '' | '男' | '女';
  const score = profile?.score ?? ps.score ?? null;
  const subjectScores = profile?.subjectScores || ps.subjectScores || {};
  const rank = profile?.rank ?? ps.rank ?? null;

  if (profile) {
    const syncedSubjects = parseSavedSubjects(profile.selectedSubjects);

    profileStore.updateProfile({
      province,
      admissionCategory,
      subjectType,
      score: score ?? null,
      subjectScores,
      rank: rank ?? null,
      gender,
      heightCm: profile.heightCm ?? ps.heightCm ?? null,
      hasColorBlindness: profile.hasColorBlindness ?? ps.hasColorBlindness ?? null,
      hasColorWeakness: profile.hasColorWeakness ?? ps.hasColorWeakness ?? null,
      medicalRestrictionNotes: profile.medicalRestrictionNotes || ps.medicalRestrictionNotes || '',
      selectedSubjects: syncedSubjects.length > 0 ? syncedSubjects : ps.selectedSubjects,
      firstSubject: profile.firstSubject || ps.firstSubject || '',
    });
  }

  // 如果没有必填项，跳转回个人信息页
  if (!province || !subjectType) {
    showToast('请先填写高考省份和科目');
    router.push('/profile/form');
    return;
  }

  // 填充表单数据
  form.province = province;
  form.admissionCategory = admissionCategory;
  form.subjectType = subjectType;
  form.applicationLevel = applicationLevel;
  form.batchCategory = ps.batchCategory || 'regular';
  form.rawBatchName = ps.rawBatchName || '';
  form.gender = gender;
  form.score = String(score || '');
  form.rank = String(rank || '');

  sortStrategy.value = 'employment';

  // 预填选科信息：优先后端，回退本地
  let subjects = parseSavedSubjects(profile?.selectedSubjects);
  // 本地 profileStore 作为补充
  if (subjects.length === 0 && ps.selectedSubjects?.length > 0) {
    subjects = [...ps.selectedSubjects];
  }

  if (subjects.length > 0) {
    const mode = inferFormExamMode(province, subjectType);
    if (mode === '综合') {
      const available = province === '浙江' ? allSubjects33 : allSubjects33.filter(s => s !== '技术');
      selectedSubjects33.value = subjects.filter(s => available.includes(s)).slice(0, 3);
    } else if (mode === '物理类/历史类') {
      const first = subjects.find(s => firstSubjectOptions.includes(s));
      if (first) firstSubject312.value = first;
      secondSubjects312.value = subjects.filter(s => secondSubjectOptions.includes(s)).slice(0, 2);
    }
  }
  const firstSub = profile?.firstSubject || ps.firstSubject || '';
  if (firstSub && !firstSubject312.value) {
    firstSubject312.value = firstSub;
  }

  // 自动提交推荐：参数未变化时优先使用 sessionStorage 缓存，避免重复加载。
  await onSubmit({ preferCache: true });
});
</script>

<style scoped>
.info-bar {
  display: flex;
  gap: 8px;
  padding: 12px 16px;
  background: #fff;
  flex-wrap: wrap;
}

/* 全局加载状态 */
.global-loading {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 60vh;
  padding: 40px 20px;
}

.loading-content {
  text-align: center;
}

.loading-text {
  font-size: 16px;
  font-weight: 600;
  color: #333;
  margin-top: 16px;
}

.loading-sub {
  font-size: 13px;
  color: #999;
  margin-top: 8px;
}

.preference-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 16px;
  background: #f0f7ff;
  flex-wrap: wrap;
}

.preference-label {
  font-size: 12px;
  color: #646566;
  flex-shrink: 0;
}

.form-section {
  margin-top: 12px;
}

.field-hint {
  font-size: 12px;
  color: #ff976a;
  padding: 4px 16px 8px;
  margin-top: -8px;
}

.filter-section {
  margin-top: 12px;
}

.holland-option {
  margin-top: 8px;
}

.holland-hint {
  font-size: 12px;
  color: #969799;
  margin-top: 8px;
}

.btn-row {
  padding: 16px;
}

.filter-bar {
  background: #fff;
}

.major-search-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 8px 12px 10px;
  background: #fff;
  border-top: 1px solid #f2f3f5;
}

.major-search-panel :deep(.van-search) {
  padding: 0;
  background: transparent;
}

.major-search-panel :deep(.van-button) {
  min-width: 64px;
}

.major-search-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 12px 8px;
  background: #fff;
  color: #646566;
  font-size: 12px;
}

.recommend-card {
  display: flex;
  background: #fff;
  margin: 8px 12px;
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06);
}

.card-checkbox {
  display: flex;
  align-items: center;
  padding: 0 8px 0 12px;
  flex-shrink: 0;
}

.risk-stripe {
  width: 4px;
  flex-shrink: 0;
}

.risk-rush {
  background: #ee0a24;
}

.risk-stable {
  background: #07c160;
}

.risk-safe {
  background: #1677ff;
}

.search-hit-row {
  margin-top: -2px;
  margin-bottom: 6px;
  color: #1989fa;
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.card-body {
  flex: 1;
  padding: 12px 14px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.card-actions {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
}

.blacklist-btn {
  min-width: 54px;
}

.college-name {
  font-size: 16px;
  font-weight: 600;
  color: #323233;
}

.clickable-name {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.clickable-name:active {
  opacity: 0.7;
}

.name-arrow {
  color: #1677ff;
  flex-shrink: 0;
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
  align-items: center;
}

.city-text {
  font-size: 12px;
  color: #969799;
  margin-left: 4px;
}

.major-row {
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.major-name {
  font-size: 14px;
  color: #323233;
  font-weight: 500;
}

.major-degree {
  font-size: 12px;
  color: #969799;
}

.data-row {
  display: flex;
  gap: 16px;
  margin-top: 10px;
}

.data-item {
  display: flex;
  flex-direction: column;
}

.data-label {
  font-size: 11px;
  color: #969799;
}

.data-value {
  font-size: 14px;
  font-weight: 600;
  color: #323233;
}

.data-value.rank {
  color: #ee0a24;
}

.data-value.probability {
  font-weight: 700;
}

.probability-high {
  color: #07c160;
}

.probability-medium {
  color: #ff976a;
}

.probability-low {
  color: #ee0a24;
}

.strictest-probability {
  color: #7a4b00;
  font-weight: 700;
}

.probability-guide {
  margin: -4px 14px 10px;
  padding: 10px 12px;
  display: grid;
  gap: 4px;
  color: #5f6b7a;
  font-size: 12px;
  line-height: 1.55;
  background: #f7fbff;
  border: 1px solid #dbeafe;
  border-radius: 8px;
}

.probability-guide strong {
  color: #172033;
  font-weight: 800;
}

.probability-pair-item {
  grid-column: span 1;
}

.probability-pair {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.probability-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  padding: 4px 6px;
  border-radius: 8px;
  background: #fff;
  border: 1px solid #e5edf7;
  font-variant-numeric: tabular-nums;
}

.probability-chip em {
  color: #667085;
  font-size: 11px;
  font-style: normal;
  font-weight: 700;
}

.probability-chip strong {
  font-size: 15px;
  font-weight: 900;
}

.data-value.score {
  color: #1677ff;
}

.data-value.match {
  font-weight: 700;
}

.match-high {
  color: #07c160;
}

.match-medium {
  color: #ff976a;
}

.match-low {
  color: #969799;
}

.expand-detail {
  margin-top: 4px;
}

.desc-section {
  margin-bottom: 8px;
}

.admission-tip-section {
  margin: 8px 0 10px;
}

.admission-tip-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 6px;
}

.admission-tip-item {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 10px;
  background: #fff8e8;
  border: 1px solid #ffe0a3;
  border-radius: 8px;
  color: #7a4a00;
  font-size: 12px;
  line-height: 1.5;
}

.admission-tip-item span:last-child {
  min-width: 0;
  word-break: break-word;
}

.desc-item {
  margin-bottom: 6px;
}

.desc-label {
  font-size: 11px;
  color: #969799;
  margin-right: 6px;
}

.desc-text {
  font-size: 12px;
  color: #646566;
  line-height: 1.5;
}

.detail-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.detail-item {
  display: flex;
  flex-direction: column;
}

.detail-label {
  font-size: 11px;
  color: #969799;
}

.expand-more {
  text-align: center;
  padding: 12px;
}

.bottom-bar {
  padding: 16px;
  background: #fff;
  margin-top: 12px;
}

.action-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.selected-count {
  margin-left: auto;
  font-size: 14px;
  color: #1677ff;
}

.legend-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 16px;
  background: #fffbe8;
  font-size: 12px;
  color: #646566;
}

.legend-title {
  font-weight: 500;
  color: #323233;
}

.legend-item {
  display: flex;
  align-items: center;
  gap: 4px;
}

.legend-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.legend-dot.match-high {
  background: #07c160;
}

.legend-dot.match-medium {
  background: #ff976a;
}

.legend-dot.match-low {
  background: #c8c9cc;
}

.selection-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}

.match-status {
  font-size: 12px;
  font-weight: 500;
}

.match-ok {
  color: #07c160;
}

.match-fail {
  color: #ee0a24;
}

.hint-cell {
  padding-top: 0 !important;
}

.input-hint {
  font-size: 12px;
  color: #969799;
  line-height: 1.5;
}

.subject-hint {
  font-size: 12px;
  color: #969799;
  margin-bottom: 8px;
}

.subject-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.subject-tag {
  cursor: pointer;
  user-select: none;
}

.subject-radio {
  margin-right: 16px;
}

.input-hint-inline {
  font-size: 12px;
  color: #969799;
  white-space: nowrap;
}

.derived-rank-hint {
  color: #1677ff;
  font-weight: 500;
  margin-top: 4px;
}

.derived-rank-preview {
  padding: 6px 16px 10px;
  font-size: 13px;
  color: #1677ff;
  background: #f0f7ff;
  border-radius: 0 0 8px 8px;
  line-height: 1.6;
}

.derived-rank-preview strong {
  color: #ee0a24;
  font-weight: 600;
}

.derived-rank-year {
  font-size: 11px;
  color: #969799;
}

.derived-rank-loading {
  color: #969799;
  font-size: 12px;
}

.group-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}

.group-name {
  font-size: 14px;
  font-weight: 500;
  color: #323233;
}

.group-info-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}

.group-majors-row {
  margin-top: 6px;
  line-height: 1.5;
}

.group-majors-label {
  font-size: 12px;
  color: #969799;
}

.group-majors-text {
  font-size: 12px;
  color: #646566;
  word-break: break-all;
}

.group-majors-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.more-majors {
  color: #1989fa;
  font-weight: bold;
  cursor: pointer;
}

.expand-majors-btn {
  align-self: flex-start;
  margin-top: 4px;
}

.detail-full {
  grid-column: 1 / -1;
}

.match-detail-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed #f0f0f0;
}

.match-arrow {
  font-size: 12px;
  color: #969799;
}

.match-types-text {
  font-size: 12px;
  color: #646566;
  margin-left: 4px;
}

.match-analysis {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 4px;
}

.match-analysis-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.match-analysis-label {
  font-size: 12px;
  color: #969799;
  flex-shrink: 0;
}

.match-analysis-types {
  font-size: 12px;
  color: #646566;
}

.match-analysis-desc {
  font-size: 12px;
  color: #646566;
  line-height: 1.5;
}

/* 院校评价摘要 */
.review-summary {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  background: #fffbe8;
  border-radius: 8px;
  margin-bottom: 12px;
  border-left: 3px solid #ffd700;
}

.review-icon {
  font-size: 16px;
  flex-shrink: 0;
}

.review-content {
  flex: 1;
  min-width: 0;
}

.review-label {
  font-size: 11px;
  color: #969799;
  margin-bottom: 4px;
}

.review-text {
  font-size: 12px;
  color: #646566;
  line-height: 1.6;
}

/* 趋势图 */
.trend-section {
  margin-top: 12px;
  padding-top: 8px;
  border-top: 1px dashed #f0f0f0;
}

.recommend-page {
  padding-bottom: calc(170px + env(safe-area-inset-bottom));
}

.recommend-brief,
.result-overview {
  margin: 14px 14px 12px;
  padding: 16px;
}

.brief-title-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 14px;
}

.brief-kicker {
  color: var(--primary-color);
  font-size: 12px;
  font-weight: 750;
}

.brief-title-row h1 {
  margin-top: 6px;
  color: var(--text-color);
  font-size: 18px;
  font-weight: 800;
  line-height: 1.35;
}

.recommend-page .info-bar {
  padding: 0;
  background: transparent;
}

.result-overview {
  display: grid;
  grid-template-columns: 1.1fr 1.9fr;
  gap: 12px;
  align-items: stretch;
}

.overview-main {
  padding: 14px;
  color: #fff;
  background: #172033;
  border-radius: 14px;
}

.overview-main span,
.overview-main small,
.overview-grid span {
  display: block;
  font-size: 12px;
}

.overview-main strong {
  display: block;
  margin: 6px 0;
  font-size: 32px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.overview-main small {
  color: rgba(255, 255, 255, 0.72);
}

.overview-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.overview-grid div {
  min-width: 0;
  padding: 12px 8px;
  text-align: center;
  background: #f6f8fc;
  border-radius: 12px;
}

.overview-grid span {
  color: var(--text-secondary);
}

.overview-grid strong {
  display: block;
  margin-top: 8px;
  color: var(--text-color);
  font-size: 22px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.recommend-page .filter-section {
  margin-top: 12px;
}

.recommend-page .filter-section :deep(.van-radio-group) {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px 12px;
}

.recommend-page .filter-bar {
  margin: 10px 14px 6px;
  overflow: hidden;
  background: var(--surface-color);
  border: 1px solid rgba(23, 32, 51, 0.06);
  border-radius: 14px;
  box-shadow: var(--shadow-sm);
}

.filter-controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: stretch;
}

.quick-filter-menu {
  min-width: 0;
}

.postgrad-filter-button,
.region-filter-button {
  display: inline-flex;
  min-width: 92px;
  min-height: 48px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 0 12px;
  color: var(--text-color);
  font: inherit;
  font-size: 14px;
  background: #fff;
  border: 0;
  border-left: 1px solid rgba(23, 32, 51, 0.08);
}

.postgrad-filter-button {
  color: #31506d;
  white-space: nowrap;
}

.postgrad-filter-button.active {
  color: #ffffff;
  background: #2f7d5b;
}

.region-filter-summary {
  padding: 0 12px 10px;
  color: var(--primary-color);
  font-size: 12px;
  font-weight: 650;
  line-height: 1.4;
}

.region-filter-popup {
  padding: 20px 16px calc(18px + env(safe-area-inset-bottom));
  background: #f7f9fc;
}

.region-filter-header {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 14px;
}

.region-filter-title {
  color: #172033;
  font-size: 18px;
  font-weight: 800;
  line-height: 1.3;
}

.region-filter-desc,
.region-filter-label {
  color: #646566;
  font-size: 12px;
  line-height: 1.45;
}

.region-filter-desc {
  margin-top: 5px;
}

.region-filter-block {
  margin-top: 14px;
}

.region-filter-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.region-filter-tag {
  min-height: 30px;
  padding: 0 10px;
  cursor: pointer;
}

.region-filter-actions {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 10px;
  margin-top: 18px;
}

.recommend-page .recommend-card {
  margin: 10px 14px;
  overflow: hidden;
  background: var(--surface-color);
  border: 1px solid rgba(23, 32, 51, 0.07);
  border-radius: 16px;
  box-shadow: var(--shadow-sm);
}

.recommend-page .card-checkbox {
  min-width: 48px;
  justify-content: center;
  padding: 0 8px 0 12px;
}

.recommend-page .risk-stripe {
  width: 5px;
}

.recommend-page .card-body {
  min-width: 0;
  padding: 14px;
}

.recommend-page .card-header {
  align-items: flex-start;
  gap: 10px;
}

.recommend-page .card-actions {
  flex-direction: column;
  align-items: flex-end;
}

.recommend-page .blacklist-btn {
  height: 26px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
}

.recommend-page .college-name {
  min-width: 0;
  color: var(--text-color);
  font-size: 17px;
  font-weight: 800;
  line-height: 1.35;
}

.recommend-page .tag-row {
  gap: 6px;
  margin-top: 8px;
}

.recommend-page .major-row {
  align-items: flex-start;
  margin-top: 10px;
}

.recommend-page .major-name {
  color: var(--text-color);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.45;
}

.recommend-page .data-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 12px;
}

.recommend-page .data-item {
  min-width: 0;
  padding: 10px;
  background: #f6f8fc;
  border-radius: 10px;
}

.recommend-page .data-label {
  color: var(--text-muted);
  font-size: 11px;
}

.recommend-page .data-value {
  margin-top: 4px;
  color: var(--text-color);
  font-size: 16px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.recommend-page .detail-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.recommend-page .detail-item {
  min-width: 0;
  padding: 10px;
  background: #f8fafc;
  border-radius: 10px;
}

.recommend-page .review-summary {
  padding: 12px;
  background: #fff8e8;
  border-left-color: var(--warning-color);
  border-radius: 12px;
}

.recommend-page .review-icon {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  color: var(--warning-color);
  background: #fff;
  border-radius: 50%;
}

.recommend-page .bottom-bar {
  position: fixed;
  right: 0;
  bottom: calc(58px + env(safe-area-inset-bottom));
  left: 0;
  z-index: 110;
  margin-top: 0;
  padding: 10px 14px;
  background: rgba(255, 255, 255, 0.96);
  border-top: 1px solid rgba(23, 32, 51, 0.08);
  box-shadow: 0 -10px 30px rgba(23, 32, 51, 0.08);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

.recommend-page .action-row {
  gap: 8px;
}

.recommend-page .action-row .van-button {
  min-height: 40px;
  border-radius: 10px;
}

.recommend-page .selected-count {
  color: var(--primary-color);
  font-size: 13px;
  font-weight: 750;
  white-space: nowrap;
}

.recommend-page .expand-more {
  display: flex;
  gap: 8px;
  justify-content: center;
  padding: 12px 14px 20px;
}

.recommend-page .expand-more .van-button {
  margin-left: 0 !important;
}

.report-scope-popup {
  padding: 20px 16px calc(20px + env(safe-area-inset-bottom));
  background: #f7f9fc;
}

.report-scope-header {
  padding-right: 28px;
  margin-bottom: 14px;
}

.report-scope-title {
  color: #172033;
  font-size: 18px;
  font-weight: 800;
  line-height: 1.3;
}

.report-scope-desc {
  margin-top: 6px;
  color: #646566;
  font-size: 13px;
  line-height: 1.5;
}

.report-scope-options {
  display: grid;
  gap: 10px;
}

.report-scope-option {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 18px;
  gap: 12px;
  align-items: center;
  width: 100%;
  min-height: 72px;
  padding: 12px;
  text-align: left;
  color: #172033;
  background: #fff;
  border: 1px solid rgba(23, 32, 51, 0.08);
  border-radius: 8px;
  box-shadow: 0 6px 18px rgba(23, 32, 51, 0.06);
}

.report-scope-option:active {
  transform: translateY(1px);
}

.report-scope-option.recommended {
  border-color: rgba(25, 137, 250, 0.28);
  background: linear-gradient(135deg, #ffffff 0%, #eef6ff 100%);
}

.report-scope-option.disabled {
  color: #969799;
  background: #f1f3f6;
  box-shadow: none;
  cursor: not-allowed;
}

.scope-icon {
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  color: #1677ff;
  background: #edf5ff;
  border-radius: 8px;
}

.report-scope-option:nth-child(2) .scope-icon {
  color: #07c160;
  background: #ecfbf4;
}

.report-scope-option:nth-child(3) .scope-icon {
  color: #d48806;
  background: #fff7e6;
}

.report-scope-option.disabled .scope-icon {
  color: #969799;
  background: #e7e9ee;
}

.scope-copy {
  min-width: 0;
}

.scope-copy strong,
.scope-copy small {
  display: block;
}

.scope-copy strong {
  overflow-wrap: anywhere;
  font-size: 15px;
  font-weight: 800;
  line-height: 1.35;
}

.scope-copy small {
  margin-top: 4px;
  color: #646566;
  font-size: 12px;
  line-height: 1.4;
}

@media (max-width: 370px) {
  .result-overview {
    grid-template-columns: 1fr;
  }

  .recommend-page .data-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .recommend-page .action-row {
    flex-wrap: wrap;
  }

  .recommend-page .selected-count {
    width: 100%;
    margin-left: 0;
  }
}
</style>
