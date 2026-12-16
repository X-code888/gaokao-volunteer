<template>
  <div class="report-page">
    <!-- 顶部渐变背景区域 -->
    <div class="hero-section">
      <div class="hero-bg"></div>
      <van-nav-bar
        title="AI 专家报告"
        left-arrow
        @click-left="$router.back()"
        class="hero-nav"
      />
      <div class="hero-content">
        <div class="hero-icon">
          <van-icon name="bar-chart-o" size="28" color="#fff" />
        </div>
        <div class="hero-title">AI 智能分析报告</div>
        <div class="hero-subtitle">基于大数据与AI算法的个性化升学建议</div>
      </div>
    </div>

    <!-- 考生信息卡片 -->
    <div class="info-card" v-if="form.province || form.rank">
      <div class="info-card-header">
        <div class="info-icon">
          <van-icon name="user-o" size="16" color="#4f6ef7" />
        </div>
        <span class="info-label">考生信息</span>
      </div>
      <div class="info-card-body">
        <div class="info-left">
          <div class="info-tag">
            <van-icon name="location-o" size="13" />
            <span>{{ form.province || '--' }}</span>
          </div>
          <div class="info-tag">
            <van-icon name="label-o" size="13" />
            <span>{{ form.admissionCategory || '普通类' }}</span>
          </div>
          <div class="info-tag">
            <van-icon name="label-o" size="13" />
            <span>{{ form.subjectType || '--' }}</span>
          </div>
          <div class="info-tag">
            <van-icon name="bookmark-o" size="13" />
            <span>{{ form.applicationLevel || '本科' }}</span>
          </div>
          <div class="info-tag" v-if="form.gender">
            <van-icon name="contact-o" size="13" />
            <span>{{ form.gender }}</span>
          </div>
          <div class="info-tag" v-if="form.score">
            <van-icon name="medal-o" size="13" />
            <span>{{ form.score }} 分</span>
          </div>
        </div>
        <div class="info-right">
          <div class="rank-number">{{ form.rank || '--' }}</div>
          <div class="rank-label">全省位次</div>
        </div>
      </div>
      <div v-if="recommendations.length > 0" class="info-badge">
        <van-icon name="passed" size="14" color="#1989fa" />
        <span>{{ candidateMergeText }}</span>
      </div>
    </div>

    <div v-if="loading" class="generation-status">
      <van-loading size="22px" color="#2563eb" />
      <div class="generation-status-main">
        <div class="generation-status-title">{{ loadingText || 'AI 正在生成报告' }}</div>
        <div class="generation-status-desc">生成期间请保持当前页面打开，完成后会自动展示结果。</div>
      </div>
    </div>
    <div v-if="generationError" class="generation-recovery surface-card">
      <div class="generation-recovery-main">
        <div class="generation-recovery-title">生成中断</div>
        <div class="generation-recovery-desc">
          {{ generationError }}
          <span v-if="canResumeVolunteerReport">已保留当前志愿表和质量检查结果，可直接继续生成报告。</span>
        </div>
      </div>
      <van-button
        v-if="canResumeVolunteerReport"
        size="small"
        type="primary"
        round
        icon="replay"
        :loading="loading"
        loading-text="继续中..."
        @click="resumeVolunteerReport"
      >
        继续生成报告
      </van-button>
    </div>
    <div v-else-if="resumeCheckpointAvailable" class="generation-recovery surface-card">
      <div class="generation-recovery-main">
        <div class="generation-recovery-title">检测到未完成生成</div>
        <div class="generation-recovery-desc">上次已生成志愿表并完成质量检查，可以从这里继续生成报告，不需要重新跑主规划专家。</div>
      </div>
      <van-button
        size="small"
        type="primary"
        round
        icon="replay"
        :loading="loading"
        loading-text="继续中..."
        @click="resumeVolunteerReport"
      >
        继续生成报告
      </van-button>
    </div>
    <div v-if="agentEvents.length && (loading || hasGenerated || generationError)" class="agent-timeline surface-card">
      <div class="agent-timeline-title">专家生成进程</div>
      <div v-for="event in agentEvents" :key="event.id" class="agent-event" :class="`agent-event-${event.type}`">
        <div class="agent-dot"></div>
        <div class="agent-body">
          <div class="agent-message">{{ event.message }}</div>
          <details v-if="event.raw" class="agent-raw">
            <summary>查看原始输出</summary>
            <pre>{{ event.raw }}</pre>
          </details>
        </div>
      </div>
    </div>

    <!-- 报告模式选择 (表单模式 - 无推荐数据时) -->
    <div v-if="!loading && !hasGenerated && !hasDataFromRecommend" class="mode-section">
      <div class="section-header">
        <van-icon name="apps-o" size="18" color="#4f6ef7" />
        <span>报告类型</span>
      </div>
      <div class="mode-cards">
        <div class="mode-card" :class="{ active: reportMode === 'selection-analysis' }" @click="reportMode = 'selection-analysis'">
          <van-icon name="chart-trending-o" size="24" color="#4f6ef7" />
          <div class="mode-title">选校分析</div>
          <div class="mode-desc">分析勾选的院校专业，对比排名</div>
        </div>
        <div class="mode-card" :class="{ active: reportMode === 'volunteer-table' }" @click="reportMode = 'volunteer-table'">
          <van-icon name="orders-o" size="24" color="#07c160" />
          <div class="mode-title">志愿表生成</div>
          <div class="mode-desc">一键生成完整志愿填报方案</div>
        </div>
      </div>
    </div>

    <!-- 未填写信息时显示表单 -->
    <div v-if="!loading && !hasGenerated && !hasDataFromRecommend" class="form-section">
      <div class="section-header">
        <van-icon name="edit" size="18" color="#4f6ef7" />
        <span>填写基本信息</span>
      </div>
      <div class="form-card">
        <van-form @submit="onSubmit">
          <van-field
            v-model="form.province"
            label="省份"
            placeholder="请选择省份"
            is-link
            readonly
            @click="showProvincePicker = true"
            :rules="[{ required: true, message: '请选择省份' }]"
            class="modern-field"
          />
          <van-field
            v-model="form.subjectType"
            label="科类"
            placeholder="请选择科类"
            is-link
            readonly
            @click="showSubjectPicker = true"
            :rules="[{ required: true, message: '请选择科类' }]"
            class="modern-field"
          />
          <van-cell title="报考层次" class="modern-field">
            <template #value>
              <van-radio-group v-model="form.applicationLevel" direction="horizontal">
                <van-radio v-for="item in applicationLevelOptions" :key="item" :name="item">
                  {{ item }}
                </van-radio>
              </van-radio-group>
            </template>
          </van-cell>
          <van-field
            v-model="form.rank"
            label="位次"
            type="digit"
            placeholder="请输入全省位次"
            :rules="[{ required: true, message: '请输入位次' }]"
            class="modern-field"
          />
          <van-field
            v-model="form.score"
            label="分数"
            type="digit"
            placeholder="请输入高考分数（选填）"
            class="modern-field"
          />
          <div class="form-actions">
            <van-button
              round
              block
              type="primary"
              native-type="submit"
              :loading="loading"
              :loading-text="loadingText || 'AI 分析中...'"
              class="action-btn"
            >
              <van-icon name="play-circle-o" class="mr-1" />
              生成专家报告
            </van-button>
          </div>
        </van-form>
      </div>
    </div>

    <!-- 入口选择（从推荐页跳转、未生成时显示） -->
    <div v-if="!loading && !hasGenerated && hasDataFromRecommend" class="entry-section">
      <!-- 入口A: 专业对比分析（最多5个） -->
      <div class="entry-card secondary-entry" @click="toggleAnalysisMode">
        <div class="entry-icon-small">
          <van-icon name="chart-trending-o" size="24" color="#4f6ef7" />
        </div>
        <div class="entry-left">
          <div class="entry-title-small">专业对比分析</div>
          <div class="entry-desc-small">勾选最多5个院校专业，AI逐校对比并给出取舍排序</div>
        </div>
        <van-icon name="arrow" size="18" color="#999" />
      </div>

      <!-- 选校分析模式：显示勾选列表 -->
      <div v-if="analysisMode" class="analysis-selection">
        <div class="probability-guide report-probability-guide">
          <span><strong>综合上岸率</strong>：按近几年最低录取位次综合估算，代表常规录取机会。</span>
          <span><strong>最严年概率</strong>：按历年最难录取的一年估算，代表风险底线。</span>
        </div>
        <div class="selection-header">
          <van-button plain size="small" @click="selectAllForAnalysis">全选</van-button>
          <van-button plain size="small" @click="deselectAllForAnalysis">取消全选</van-button>
          <span class="selection-count">已选 {{ analysisSelections.length }} / 5 项</span>
        </div>
        <van-checkbox-group v-model="analysisSelections">
          <div v-for="(item, idx) in recommendations" :key="idx" class="analysis-item">
            <van-checkbox :name="idx" :disabled="analysisSelections.length >= 5 && !analysisSelections.includes(idx)" />
            <div class="analysis-item-body">
              <div class="analysis-item-content">
                <span class="analysis-college">{{ item.collegeName }}</span>
                <span class="analysis-major">{{ item.majorName }}</span>
              </div>
              <div class="analysis-item-meta">
              <van-tag :type="item.riskLevel === '冲' ? 'warning' : item.riskLevel === '稳' ? 'success' : 'primary'">
                {{ item.riskLevel }}
              </van-tag>
              <span class="analysis-rank">位次{{ item.avgRank?.toLocaleString() }}</span>
              <div v-if="item.admissionProbability !== undefined || item.strictestAdmissionProbability !== undefined" class="probability-pair analysis-probability-pair">
                <span v-if="item.admissionProbability !== undefined" class="probability-chip comprehensive">
                  <em>综合</em>
                  <strong>{{ item.admissionProbability }}%</strong>
                </span>
                <span v-if="item.strictestAdmissionProbability !== undefined" class="probability-chip strictest">
                  <em>最严</em>
                  <strong>{{ item.strictestAdmissionProbability }}%</strong>
                </span>
              </div>
              </div>
            </div>
          </div>
        </van-checkbox-group>
        <div v-if="analysisSelections.length > 5" class="selection-warning">
          <van-icon name="warning-o" color="#ee0a24" />
          <span>深度分析最多支持5个专业，请取消勾选多余项</span>
        </div>
        <div class="selection-actions">
          <van-button type="primary" block round @click="generateAnalysis" :disabled="analysisSelections.length === 0 || analysisSelections.length > 5" :loading="loading && currentMode === 'analysis'">
            生成分析报告（{{ analysisSelections.length }}个）
          </van-button>
        </div>
      </div>

      <!-- 入口B: 一键生成志愿表 -->
      <div class="entry-card primary-entry" @click="onVolunteerTableClick">
        <div class="entry-icon">
          <van-icon name="orders-o" size="32" color="#fff" />
        </div>
        <div class="entry-title">一键生成志愿表</div>
        <div class="entry-desc">
          {{ form.province }}{{ batchDisplayName }}共{{ getRequiredVolunteers(form.province) }}个志愿，AI自动生成冲稳保方案
        </div>
        <div class="entry-action">
          <van-button type="primary" round size="small" :loading="loading && currentMode === 'volunteer-table'" loading-text="生成中...">
            立即生成
          </van-button>
        </div>
      </div>
    </div>

    <!-- 一键生成确认弹窗 -->
    <van-dialog
      v-model:show="showGenerateConfirm"
      class="generate-confirm-dialog"
      :show-cancel-button="true"
      confirm-text="确认生成志愿表"
      cancel-text="取消"
      @confirm="onGenerateConfirm"
      @cancel="showGenerateConfirm = false"
    >
      <div class="generate-confirm-content">
        <div class="confirm-hero">
          <div class="confirm-hero-icon">
            <van-icon name="orders-o" size="24" />
          </div>
          <div>
            <div class="confirm-title">生成志愿表前确认</div>
            <div class="confirm-subtitle">
              AI 将按当前候选池生成 {{ form.province }}{{ batchDisplayName }}志愿方案
            </div>
          </div>
        </div>

        <div class="confirm-source-card">
          <span>策略来源</span>
          <strong>{{ strategySourceLabel }}</strong>
        </div>

        <div class="confirm-field">
          <div class="confirm-label">选择优先策略</div>
          <div class="confirm-strategy-grid">
            <button
              type="button"
              class="confirm-strategy-option"
              :class="{ active: confirmStrategy === 'college-first' }"
              :aria-pressed="confirmStrategy === 'college-first'"
              @click="confirmStrategy = 'college-first'"
            >
              <van-icon name="shop-o" size="20" />
              <span>院校优先</span>
              <em>先看院校层级，再排专业</em>
            </button>
            <button
              type="button"
              class="confirm-strategy-option"
              :class="{ active: confirmStrategy === 'major-first' }"
              :aria-pressed="confirmStrategy === 'major-first'"
              @click="confirmStrategy = 'major-first'"
            >
              <van-icon name="bookmark-o" size="20" />
              <span>专业优先</span>
              <em>先看目标专业，再排院校</em>
            </button>
          </div>
        </div>

        <div class="confirm-field">
          <div class="confirm-label-row">
            <span class="confirm-label">其他要求</span>
            <span class="confirm-hint">可选，仅本次生效</span>
          </div>
          <van-field
            v-model="confirmAdditionalRequirements"
            type="textarea"
            placeholder="例如：尽量留在一线城市，偏好理工科方向，避免高学费方案。"
            rows="3"
            autosize
            maxlength="500"
            show-word-limit
            class="confirm-requirements-field"
          />
        </div>

        <div class="confirm-force-row">
          <div>
            <div class="confirm-label">强行补满志愿表</div>
            <div class="confirm-hint">补位不足时放宽院校/专业/保研/地域偏好；官方硬限制、黑名单、学费和合作许可仍保留</div>
          </div>
          <van-switch v-model="confirmForceFill" size="22px" />
        </div>
      </div>
    </van-dialog>

    <!-- 志愿数不足提示弹窗 -->
    <van-dialog
      v-model:show="showFillDialog"
      title="勾选数据不足"
      :show-cancel-button="true"
      confirm-text="自动填充剩余"
      cancel-text="返回继续勾选"
      @confirm="onFillDialogConfirm"
      @cancel="onFillDialogCancel"
    >
      <div class="fill-dialog-content">
        <p>生成{{ form.province }}志愿表需要 <strong>{{ fillDialogInfo.required }}</strong> 个志愿</p>
        <p>当前只勾选了 <strong>{{ fillDialogInfo.selected }}</strong> 个</p>
        <div class="fill-dialog-options">
          <div class="fill-option">
            <van-icon name="arrow-left" size="18" color="#4f6ef7" />
            <span>返回推荐页继续勾选</span>
          </div>
          <div class="fill-option" @click="onFillDialogConfirm">
            <van-icon name="magic-stick" size="18" color="#07c160" />
            <span>AI自动按性格矫正+位次排名填充剩余</span>
          </div>
        </div>
      </div>
    </van-dialog>

    <!-- 报告内容 -->
    <div v-if="hasGenerated" class="report-section">
      <!-- 章节目录 -->
      <div class="toc-card" v-if="displaySections.length > 0">
        <div class="toc-header">
          <van-icon name="orders-o" size="18" color="#4f6ef7" />
          <span>报告目录</span>
        </div>
        <div class="toc-list">
          <div
            v-for="(section, index) in displaySections"
            :key="index"
            class="toc-item"
            :class="{ 'toc-active': activeSection === index }"
            @click="scrollToSection(index)"
          >
            <span class="toc-index">{{ index + 1 }}</span>
            <span class="toc-title">{{ (section.title || '').replace(/^[一二三四五六七八九十]+、/, '') }}</span>
          </div>
        </div>
      </div>
      <div v-else-if="volunteerTable" class="partial-report-card surface-card">
        <div class="partial-report-title">志愿表已生成</div>
        <div class="partial-report-desc">报告正文还未完成，当前志愿表和质量检查结果已保留，可以继续生成报告或先查看表格。</div>
        <van-button size="small" type="primary" round icon="replay" :loading="loading" @click="resumeVolunteerReport">
          继续生成报告
        </van-button>
      </div>

      <!-- 报告详情 -->
      <div
        v-for="(section, index) in displaySections"
        :key="index"
        :id="'section-' + index"
        class="section-card"
      >
        <div class="section-card-header">
          <div class="section-badge">{{ index + 1 }}</div>
          <h3 class="section-title">{{ section.title || '未命名章节' }}</h3>
        </div>
        <div class="section-content" v-html="formatContent(section.content)"></div>
      </div>

      <!-- 志愿表展示 -->
      <div v-if="hasGenerated && volunteerTable" class="volunteer-section">
        <div class="section-card">
          <div class="section-card-header">
            <div class="section-badge">表</div>
            <h3 class="section-title">{{ volunteerTable.province }}志愿填报方案</h3>
          </div>
          <div class="volunteer-summary">
            <div class="summary-item">
              <span class="summary-label">志愿模式</span>
              <span class="summary-value">{{ volunteerTable.policy.mode }}</span>
            </div>
            <div class="summary-item">
              <span class="summary-label">志愿总数</span>
              <span class="summary-value highlight">{{ volunteerTable.policy.volunteers }}</span>
            </div>
            <div class="summary-item">
              <span class="summary-label">每组专业数</span>
              <span class="summary-value">{{ volunteerTable.policy.majorsPerVolunteer }}</span>
            </div>
          </div>
          <div class="quality-card" :class="`quality-${qualityReadiness || 'unknown'}`">
            <div class="quality-main">
              <div class="quality-title">
                <van-icon
                  :name="qualityReadiness === 'ready' ? 'passed' : qualityReadiness === 'needs-recheck' ? 'replay' : 'warning-o'"
                  size="16"
                />
                <span>{{ qualityStatusText }}</span>
              </div>
              <div class="quality-desc">{{ qualityStatusDesc }}</div>
            </div>
            <van-button
              size="small"
              plain
              type="primary"
              icon="shield-o"
              :loading="recheckingTable"
              loading-text="风控中..."
              @click="recheckCurrentVolunteerTable"
            >
              重新风控
            </van-button>
          </div>
          <div class="probability-guide volunteer-probability-guide">
            <span><strong>综合上岸率</strong>：按近几年最低录取位次综合估算，用于判断常规录取机会。</span>
            <span><strong>最严年概率</strong>：按历年最难录取的一年估算，用于识别保底是否足够稳。</span>
          </div>
          <div v-if="qualityBlockingIssues.length || qualityWarningIssues.length" class="quality-issues">
            <div
              v-for="issue in qualityBlockingIssues.slice(0, 3)"
              :key="`blocking-${issue.code}-${issue.entryOrder || ''}-${issue.message}`"
              class="quality-issue blocking"
            >
              {{ issue.message }}
            </div>
            <div
              v-for="issue in qualityWarningIssues.slice(0, 3)"
              :key="`warning-${issue.code}-${issue.entryOrder || ''}-${issue.message}`"
              class="quality-issue warning"
            >
              {{ issue.message }}
            </div>
          </div>
          <div v-if="volunteerCompletionMissing > 0" class="supplement-card volunteer-supplement-card">
            <div class="supplement-title">合格候选不足，还缺 {{ volunteerCompletionMissing }} 个志愿</div>
            <div class="supplement-desc">
              已选择 {{ volunteerTable.completion?.inputOptions || recommendations.length }} 个专业，
              合并为 {{ volunteerTable.completion?.uniqueCandidates || volunteerTable.entries.length }} 个志愿候选。
            </div>
            <div v-if="volunteerTable.completion?.missingByType" class="supplement-gap-row">
              <span v-if="volunteerTable.completion.missingByType.rush">冲缺 {{ volunteerTable.completion.missingByType.rush }}</span>
              <span v-if="volunteerTable.completion.missingByType.stable">稳缺 {{ volunteerTable.completion.missingByType.stable }}</span>
              <span v-if="volunteerTable.completion.missingByType.safe">保缺 {{ volunteerTable.completion.missingByType.safe }}</span>
            </div>
            <div v-if="volunteerTable.completion?.blockedReasons?.length" class="supplement-reasons">
              <div v-for="reason in volunteerTable.completion.blockedReasons.slice(0, 3)" :key="reason">{{ reason }}</div>
            </div>
            <van-button
              type="primary"
              size="small"
              round
              :loading="supplementLoading"
              loading-text="补充中..."
              @click="supplementVolunteerTable"
            >
              一键补充 20 个未选志愿选项继续分析
            </van-button>
          </div>
          <div class="volunteer-table-wrapper">
            <div v-for="(entry, entryIdx) in volunteerTable.entries" :key="entry.order" class="volunteer-card" :class="{ 'volunteer-card-duplicate': duplicateIndexes.includes(entryIdx) }">
              <!-- 删除按钮 -->
              <div class="volunteer-delete-btn" @click.stop="removeVolunteer(entryIdx)" title="删除该志愿">
                <van-icon name="cross" size="14" />
              </div>
              <!-- 重复标记 -->
              <div v-if="duplicateIndexes.includes(entryIdx)" class="volunteer-duplicate-badge" @click.stop="replaceVolunteer(entryIdx)">
                <van-icon name="replay" size="12" />
                <span>{{ replacingIndex === entryIdx ? '替换中...' : '重复，点此替换' }}</span>
              </div>
              <button
                type="button"
                class="volunteer-reference-btn"
                :class="{ active: isVolunteerEntryReferenced(entry) }"
                @click.stop="referenceVolunteerEntry(entry)"
              >
                <van-icon name="chat-o" size="12" />
                <span>{{ isVolunteerEntryReferenced(entry) ? '已引用' : '引用' }}</span>
              </button>
              <div class="volunteer-card-main" @click="toggleVolunteerExpand(entry.order)">
                <div class="volunteer-card-left">
                  <span class="volunteer-order">{{ entry.order }}</span>
                  <span class="volunteer-type-tag" :class="{
                    'volunteer-type-rush': entry.type === '冲',
                    'volunteer-type-stable': entry.type === '稳',
                    'volunteer-type-safe': entry.type === '保'
                  }">{{ entry.type }}</span>
                </div>
                <div class="volunteer-card-center">
                  <div class="volunteer-college">
                    <strong>{{ entry.collegeName }}</strong>
                    <van-tag v-if="entry.is985" type="warning">985</van-tag>
                    <van-tag v-if="entry.is211" type="warning">211</van-tag>
                    <van-tag v-if="entry.isDoubleFirstClass" type="primary">双一流</van-tag>
                    <van-tag v-if="entry.collegeNature">{{ entry.collegeNature }}</van-tag>
                    <span v-if="entry.collegeCity" class="volunteer-city">{{ entry.collegeCity }}</span>
                  </div>
                  <div class="volunteer-major">
                    <span class="major-name">{{ entry.majors.join('、') }}</span>
                    <span v-if="entry.majorGroup" class="group-code">专业组{{ entry.majorGroup }}</span>
                  </div>
                  <div class="volunteer-meta">
                    <span v-if="entry.avgScore">参考{{ entry.avgScore }}分</span>
                    <span v-if="entry.avgRank">位次{{ entry.avgRank }}</span>
                    <span v-if="entry.admissionProbability !== undefined || entry.strictestAdmissionProbability !== undefined" class="volunteer-probability-pair">
                      <span v-if="entry.admissionProbability !== undefined" class="mini-prob comprehensive">综合{{ entry.admissionProbability }}%</span>
                      <span v-if="entry.strictestAdmissionProbability !== undefined" class="mini-prob strictest">最严{{ entry.strictestAdmissionProbability }}%</span>
                    </span>
                    <span v-if="entryAverageSalary(entry)" class="salary">薪资{{ entryAverageSalary(entry) }}元</span>
                  </div>
                </div>
                <van-icon :name="expandedVolunteer === entry.order ? 'arrow-up' : 'arrow-down'" size="16" color="#999" />
              </div>
              <!-- 展开详情 -->
              <div v-if="expandedVolunteer === entry.order" class="volunteer-card-detail" @click.stop>
                <div class="detail-tags" v-if="entryMajorCategory(entry) || entryMajorDegree(entry) || entryEmploymentRate(entry)">
                  <van-tag v-if="entryMajorCategory(entry)" plain>{{ entryMajorCategory(entry) }}</van-tag>
                  <van-tag v-if="entryMajorDegree(entry)" plain>{{ entryMajorDegree(entry) }}</van-tag>
                  <van-tag v-if="entryEmploymentRate(entry)" plain>就业率{{ entryEmploymentRate(entry) }}%</van-tag>
                </div>
                <div v-if="getEntryAllMajors(entry).length" class="group-majors">
                  <span class="group-label">同组全部专业：</span>
                  <div class="group-major-reference-list">
                    <button
                      v-for="major in getEntryAllMajors(entry)"
                      :key="`${entry.order}-${major}`"
                      type="button"
                      class="group-major-reference"
                      :class="{ active: isVolunteerMajorReferenced(entry, major), 'highlight-major': isHighlightMajor(entry, major) }"
                      @click.stop="referenceVolunteerMajor(entry, major)"
                    >
                      <span>{{ major }}<van-tag v-if="isHighlightMajor(entry, major)" type="primary" style="margin-left:4px;">AI提到</van-tag></span>
                      <em>{{ isVolunteerMajorReferenced(entry, major) ? '已引用' : '引用' }}</em>
                    </button>
                  </div>
                </div>
                <div v-if="entry.collegeDesc" class="desc-text">院校简介：{{ entry.collegeDesc }}</div>
                <div v-if="entryMajorDesc(entry)" class="desc-text">专业简介：{{ entryMajorDesc(entry) }}</div>
                <div class="detail-links">
                  <span v-if="entry.collegeName" class="detail-link" @click.stop="goCollegeDetail(entry.collegeName)">查看院校详情 →</span>
                  <span class="detail-link danger" @click.stop="blacklistVolunteerEntry(entry, entryIdx)">拉黑该志愿选项</span>
                </div>
              </div>
            </div>
          </div>
          <!-- Strategy summary -->
          <div v-if="volunteerTable.summary" class="volunteer-strategy">
            <div class="strategy-title">填报策略</div>
            <div class="strategy-content">{{ volunteerTable.summary }}</div>
          </div>
          <!-- Warnings -->
          <div v-if="volunteerTable.warnings?.length" class="volunteer-warnings">
            <div v-for="(warn, idx) in volunteerTable.warnings" :key="idx" class="warning-item">
              <van-icon name="warning-o" size="14" color="#ff976a" />
              <span>{{ warn }}</span>
            </div>
          </div>
          <!-- 志愿表编辑操作栏 -->
          <div class="volunteer-action-bar">
            <div class="volunteer-action-info">
              <span>共 <strong>{{ volunteerTable.entries.length }}</strong> 个志愿</span>
              <span v-if="duplicateIndexes.length > 0" class="duplicate-count">
                <van-icon name="warning-o" size="12" color="#ee0a24" />
                {{ duplicateIndexes.length }} 个重复
              </span>
            </div>
            <div class="volunteer-action-buttons">
              <van-button
                size="small"
                plain
                icon="plus"
                @click="openSelectPopup(volunteerTable.entries.length)"
                class="volunteer-add-btn"
              >
                添加
              </van-button>
              <van-button
                size="small"
                plain
                type="primary"
                icon="shield-o"
                :loading="recheckingTable"
                loading-text="风控中..."
                @click="recheckCurrentVolunteerTable"
              >
                重新风控
              </van-button>
              <van-button
                size="small"
                plain
                type="primary"
                :loading="savingTable"
                :disabled="savingTable"
                loading-text="保存中..."
                @click="saveVolunteerTable"
                class="volunteer-save-btn"
              >
                <van-icon name="bookmark-o" size="14" />
                {{ isEditingSavedTable ? '更新志愿表' : '保存志愿表' }}
              </van-button>
              <van-button
                size="small"
                plain
                type="primary"
                icon="description"
                @click="exportVolunteerReportPdf"
              >
                导出PDF
              </van-button>
              <van-button
                size="small"
                plain
                type="primary"
                icon="orders-o"
                @click="exportVolunteerTableExcel"
              >
                导出Excel
              </van-button>
            </div>
          </div>
        </div>
      </div>

      <!-- AI专家对话入口 -->
      <div class="action-buttons">
        <van-button
          round
          block
          type="primary"
          @click="openReportChat"
          class="action-btn primary expert-chat-trigger"
        >
          <van-icon name="chat-o" class="mr-1" />
          AI专家对话
        </van-button>
      </div>
    </div>

    <!-- 排序策略选择弹窗 -->
    <van-popup v-model:show="showSortStrategyPopup" position="bottom" round closeable>
      <div class="sort-strategy-popup">
        <div class="sort-strategy-title">选择排序策略</div>
        <div class="sort-strategy-desc">
          您已选择 <strong>{{ recommendations.length }}</strong> 个专业，志愿表需要约 <strong>{{ sortPopupInfo.required }}</strong> 个候选。
          请选择排序策略来补充候选：
        </div>

        <div class="sort-strategy-section">
          <div class="sort-section-label">第一层排序</div>
          <div class="sort-option-group">
            <div
              class="sort-option"
              :class="{ active: selectedSortStrategy === 'college-first' }"
              @click="selectedSortStrategy = 'college-first'"
            >
              <van-icon name="home-o" size="20" />
              <span>院校优先</span>
            </div>
            <div
              class="sort-option"
              :class="{ active: selectedSortStrategy === 'major-first' }"
              @click="selectedSortStrategy = 'major-first'"
            >
              <van-icon name="bookmark-o" size="20" />
              <span>专业优先</span>
            </div>
          </div>
        </div>

        <div class="sort-strategy-section">
          <div class="sort-section-label">第二层排序（细化排序）</div>
          <div class="sort-option-group">
            <div
              class="sort-option"
              :class="{ active: selectedSubSortStrategy === 'personality' }"
              @click="selectedSubSortStrategy = 'personality'"
            >
              <van-icon name="smile-o" size="20" />
              <span>性格匹配</span>
            </div>
            <div
              class="sort-option"
              :class="{ active: selectedSubSortStrategy === 'employment' }"
              @click="selectedSubSortStrategy = 'employment'"
            >
              <van-icon name="gold-coin-o" size="20" />
              <span>就业前景</span>
            </div>
            <div
              class="sort-option"
              :class="{ active: selectedSubSortStrategy === 'comprehensive' }"
              @click="selectedSubSortStrategy = 'comprehensive'"
            >
              <van-icon name="bar-chart-o" size="20" />
              <span>综合评估</span>
            </div>
          </div>
        </div>

        <div class="sort-strategy-actions">
          <van-button type="primary" block round @click="confirmSortStrategy">
            确认生成
          </van-button>
        </div>
      </div>
    </van-popup>

    <!-- 手动选择专业弹窗 -->
    <van-popup v-model:show="showSelectPopup" position="bottom" round closeable :style="{ height: '80vh' }">
      <div class="select-popup">
        <div class="select-popup-header">
          <div class="select-popup-title">选择推荐专业</div>
          <div class="select-popup-desc">
            已套用前面智能推荐筛选，并排除当前表中已选专业/专业组；可连续添加，下一项将加入第 <strong>{{ selectTargetIndex !== null ? selectTargetIndex + 1 : '' }}</strong> 位
          </div>
        </div>
        <div class="select-popup-filter">
          <van-button
            v-for="t in ['全部', '冲', '稳', '保']" :key="t"
            size="small"
            :type="selectFilter === t ? 'primary' : 'default'"
            @click="selectFilter = t"
          >{{ t }}</van-button>
        </div>
        <div class="select-popup-search">
          <van-search
            v-model="selectMajorSearchKeyword"
            shape="round"
            clearable
            placeholder="搜索专业或院校名称"
            @search="searchSelectCandidates"
            @clear="selectMajorSearchKeyword = ''"
          />
          <van-button
            size="small"
            type="primary"
            :loading="selectCandidatesLoading"
            @click="searchSelectCandidates"
          >
            搜索
          </van-button>
        </div>
        <div class="select-popup-list">
          <div v-if="selectCandidatesLoading" class="select-loading">
            <van-loading size="24px" vertical>正在搜索专业...</van-loading>
          </div>
          <template v-else>
            <div
              v-for="(item, idx) in filteredSelectCandidates"
              :key="idx"
              class="select-candidate-card"
              @click="confirmSelectCandidate(item)"
            >
              <div class="select-candidate-main">
                <div class="select-candidate-college">
                  <strong>{{ item.collegeName }}</strong>
                  <van-tag v-if="item.is985" type="warning">985</van-tag>
                  <van-tag v-if="item.is211" type="warning">211</van-tag>
                  <span v-if="item.collegeCity" class="select-candidate-city">{{ item.collegeCity }}</span>
                </div>
                <div class="select-candidate-major">{{ item.majorName }}</div>
                <div v-if="selectMajorSearchKeyword.trim()" class="select-candidate-search-hit">
                  匹配：{{ majorSearchHit(item, selectMajorSearchKeyword) || item.majorName }}
                </div>
                <div class="select-candidate-meta">
                  <span v-if="item.avgScore">{{ item.avgScore }}分</span>
                  <span v-if="item.avgRank">位次{{ item.avgRank }}</span>
                  <van-tag :type="item.riskLevel === '冲' ? 'danger' : item.riskLevel === '稳' ? 'primary' : 'success'">{{ item.riskLevel }}</van-tag>
                </div>
              </div>
              <van-icon name="plus" size="20" color="#1989fa" />
            </div>
            <div v-if="filteredSelectCandidates.length === 0" class="select-empty">
              <van-empty description="暂无可用的推荐专业" />
            </div>
          </template>
        </div>
        <div class="select-popup-actions">
          <van-button block round type="primary" @click="showSelectPopup = false">完成</van-button>
        </div>
      </div>
    </van-popup>

    <!-- 报告页AI专家对话框 -->
    <van-popup
      v-model:show="showReportChat"
      position="bottom"
      round
      closeable
      class="report-chat-popup"
      :style="{ height: '78vh' }"
    >
      <div class="report-chat-dialog">
        <div class="report-chat-header">
          <div class="report-chat-heading">
            <div class="report-chat-title">AI专家对话</div>
            <div class="report-chat-context">
              <span>{{ form.province || '省份未填' }}</span>
              <span>{{ form.subjectType || '科类未填' }}</span>
              <span>位次 {{ form.rank || '--' }}</span>
            </div>
          </div>
          <div v-if="volunteerCompletionMissing > 0" class="supplement-card">
            <div class="supplement-title">合格候选不足，还缺 {{ volunteerCompletionMissing }} 个志愿</div>
            <div class="supplement-desc">
              已分析 {{ volunteerTable.completion?.inputOptions || recommendations.length }} 个专业，
              合并为 {{ volunteerTable.completion?.uniqueCandidates || volunteerTable.entries.length }} 个志愿候选。
            </div>
            <div v-if="volunteerTable.completion?.blockedReasons?.length" class="supplement-reasons">
              <div v-for="reason in volunteerTable.completion.blockedReasons.slice(0, 3)" :key="reason">{{ reason }}</div>
            </div>
            <van-button
              type="primary"
              size="small"
              round
              :loading="supplementLoading"
              loading-text="补充中..."
              @click="supplementVolunteerTable"
            >
              一键补充 20 个未选志愿选项继续分析
            </van-button>
          </div>
          <van-button
            size="small"
            plain
            type="primary"
            icon="replay"
            @click="regenerateFromChat"
          >
            重新生成
          </van-button>
        </div>

        <div class="report-chat-body" ref="reportChatListRef">
          <div v-if="visibleReportChatMessages.length === 0" class="report-chat-welcome">
            <div class="report-chat-welcome-title">当前志愿表、考生信息和引用项已在上下文中</div>
            <div class="report-chat-welcome-desc">可以直接问取舍排序、风险、就业和替代方案。</div>
            <div class="report-chat-suggestions">
              <button
                v-for="item in reportChatSuggestions"
                :key="item"
                type="button"
                class="report-chat-suggestion"
                @click="sendReportChatMessage(item)"
              >
                {{ item }}
              </button>
            </div>
          </div>

          <div
            v-for="(msg, index) in visibleReportChatMessages"
            :key="index"
            class="report-chat-message"
            :class="msg.role === 'user' ? 'is-user' : 'is-ai'"
          >
            <div class="report-chat-avatar">{{ msg.role === 'user' ? '我' : 'AI' }}</div>
            <div class="report-chat-bubble" v-html="formatContent(msg.content)"></div>
          </div>

          <div v-if="reportChatLoading && !hasStreamingReportChatContent" class="report-chat-message is-ai">
            <div class="report-chat-avatar">AI</div>
            <div class="report-chat-bubble report-chat-typing">
              <span></span>
              <span></span>
              <span></span>
            </div>
          </div>
        </div>

        <div class="report-chat-input-area">
          <input
            v-model="reportChatInput"
            class="report-chat-input"
            placeholder="输入你的追问..."
            :disabled="reportChatLoading"
            @keyup.enter="sendReportChatMessage()"
          />
          <button
            type="button"
            class="report-chat-send"
            :class="{ active: reportChatInput.trim() }"
            :disabled="reportChatLoading || !reportChatInput.trim()"
            @click="sendReportChatMessage()"
            aria-label="发送"
          >
            <van-icon name="guide-o" size="20" />
          </button>
        </div>
      </div>
    </van-popup>

    <!-- 省份选择器 -->
    <van-popup v-model:show="showProvincePicker" position="bottom" round>
      <van-picker
        :columns="provinceColumns"
        @confirm="onProvinceConfirm"
        @cancel="showProvincePicker = false"
      />
    </van-popup>

    <!-- 科类选择器 -->
    <van-popup v-model:show="showSubjectPicker" position="bottom" round>
      <van-picker
        :columns="subjectColumns"
        @confirm="onSubjectConfirm"
        @cancel="showSubjectPicker = false"
      />
    </van-popup>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'AiReportPage' })

import { ref, reactive, onMounted, onBeforeUnmount, computed, nextTick, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { showDialog, showFailToast, showSuccessToast, showToast } from 'vant'
import {
  expertChat,
  expertChatStream,
  generateExpertReportStream,
  getVolunteerTable,
  recheckVolunteerTable,
  saveVolunteerTable as createVolunteerTable,
  supplementVolunteerTableStream,
  updateVolunteerTable,
} from '@/services/ai.service'
import { fetchCollegeList } from '@/services/college.service'
import { byCollegeRecommend, generateRecommend } from '@/services/recommend.service'
import { addVolunteerBlacklist } from '@/services/user.service'
import { clearRecommendCache } from '@/utils/recommendCache'
import type {
  ChatMessage,
  ExpertReportParams,
  MajorDetail,
  QualityGateResult,
  RecommendationParam,
  ReportSection,
  SaveVolunteerTablePayload,
  VolunteerTableResult,
  VolunteerTableSupplementParams,
} from '@/types/ai.type'
import { useProfileStore } from '@/stores/profile.store'
import { useUserStore } from '@/stores/user.store'

type ExportYearDataRow = Record<string, unknown>

type ExportMajorDetail = MajorDetail & {
  majorCode?: string;
  avgRank?: number;
  avgScore?: number;
  minRank?: number;
  minScore?: number;
  admissionProbability?: number;
  strictestAdmissionProbability?: number;
  latestYear?: number | null;
  referenceYear?: number | null;
  planYear?: number | null;
  yearData?: ExportYearDataRow[];
  postgradRate?: number;
  selectionRequirement?: string;
  rawBatchName?: string;
  admissionRemark?: string;
  advisoryNote?: string;
  heightRequirement?: string;
  colorVisionRequirement?: string;
  physicalExamTip?: string;
  probabilitySource?: string;
}

interface RecommendationItem {
  collegeName: string;
  canonicalCollegeName?: string;
  majorName: string;
  riskLevel: string;
  avgRank: number;
  avgScore: number;
  minRank?: number;
  minScore?: number;
  matchScore?: number;
  majorGroup?: string;
  majorGroupName?: string;
  majorGroupMajors?: string[];
  majorDetails?: ExportMajorDetail[];
  rawBatchName?: string | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  admissionProbability?: number;
  strictestAdmissionProbability?: number;
  yearData?: Array<{ year: number; minRank: number; minScore?: number }>;
  latestYear?: number | null;
  is985?: boolean;
  is211?: boolean;
  isDoubleFirstClass?: boolean;
  collegeCity?: string;
  collegeLevel?: string;
  collegeNature?: string;
  majorCategory?: string;
  majorDegree?: string;
  collegeDesc?: string;
  majorDesc?: string;
  averageSalary?: number;
  employmentRate?: number;
  postgradRate?: number;
}

type CollegeSearchTarget = { name: string; aliases: string[] }

const router = useRouter()
const route = useRoute()
const profileStore = useProfileStore()
const userStore = useUserStore()
const REPORT_AUTO_FOLLOW_THRESHOLD = 260
const SCORE_PROFILE_ACCESS_REQUIRED = 'SCORE_PROFILE_ACCESS_REQUIRED'
const COLLEGE_SEARCH_LIMIT = 5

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

智能推荐可以免费使用；AI 专家报告和咨询需要购买当前成绩档案授权。
请前往 /billing 购买授权。`
}

const escapeHtml = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

const formatInlineMarkdown = (value: string): string => escapeHtml(value)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*])\*(?!\s)([^*]+?)\*(?!\*)/g, '$1<em>$2</em>')

const isMarkdownTableSeparator = (line: string): boolean => {
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|')
  return cells.length > 1 && cells.every(cell => /^:?-{3,}:?$/.test(cell.trim()))
}

const isMarkdownTableLine = (line: string): boolean => {
  const trimmed = line.trim()
  return trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.split('|').length >= 4
}

const parseMarkdownTableRow = (line: string): string[] => line
  .trim()
  .replace(/^\|/, '')
  .replace(/\|$/, '')
  .split('|')
  .map(cell => cell.trim())

const renderMarkdownTable = (lines: string[]): string | null => {
  if (lines.length < 2 || !isMarkdownTableSeparator(lines[1] || '')) return null
  const header = parseMarkdownTableRow(lines[0] || '')
  const rows = lines.slice(2).map(parseMarkdownTableRow)
  const colCount = header.length

  const thead = `<thead><tr>${header.map(cell => `<th>${formatInlineMarkdown(cell)}</th>`).join('')}</tr></thead>`
  const tbody = `<tbody>${rows.map(row => {
    const cells = Array.from({ length: colCount }, (_, index) => row[index] || '')
    return `<tr>${cells.map(cell => `<td>${formatInlineMarkdown(cell)}</td>`).join('')}</tr>`
  }).join('')}</tbody>`
  return `<div class="markdown-table-wrap"><table class="markdown-table">${thead}${tbody}</table></div>`
}

// Markdown渲染：处理AI报告中的格式标记和表格
const formatContent = (content: string): string => {
  if (!content) return ''
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const html: string[] = []

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] || ''
    const trimmed = line.trim()

    if (!trimmed || /^---+$/.test(trimmed)) {
      html.push('<div class="content-spacer"></div>')
      continue
    }

    if (isMarkdownTableLine(line)) {
      const tableLines: string[] = []
      while (index < lines.length && isMarkdownTableLine(lines[index] || '')) {
        tableLines.push(lines[index] || '')
        index += 1
      }
      index -= 1

      const tableHtml = renderMarkdownTable(tableLines)
      if (tableHtml) {
        html.push(tableHtml)
      } else {
        html.push(...tableLines.map(row => `<div class="content-line">${formatInlineMarkdown(row)}</div>`))
      }
      continue
    }

    const headingMatch = trimmed.match(/^#{2,6}\s+(.+)$/)
    if (headingMatch) {
      html.push(`<div class="content-subheading">${formatInlineMarkdown(headingMatch[1] || '')}</div>`)
      continue
    }

    if (/^[-*]\s+/.test(trimmed)) {
      html.push(`<div class="content-line content-bullet">${formatInlineMarkdown(trimmed.replace(/^[-*]\s+/, ''))}</div>`)
      continue
    }

    html.push(`<div class="content-line">${formatInlineMarkdown(trimmed)}</div>`)
  }

  return html.join('')
}

const form = reactive({
  province: '',
  admissionCategory: '普通类',
  subjectType: '',
  applicationLevel: '本科',
  batchCategory: 'regular',
  gender: '' as '' | '男' | '女',
  rank: '',
  score: '',
  subjectScores: {} as Record<string, number>,
})

const MAX_ANALYSIS_ITEMS = 5
const recommendations = ref<RecommendationItem[]>([])
const applicationLevelOptions = ['本科', '专科'] as const
const batchDisplayName = computed(() => form.applicationLevel === '专科' ? '专科批' : '本科批')
const loading = ref(false)
const loadingText = ref('')
const generationError = ref('')
const supplementLoading = ref(false)
const hasGenerated = ref(false)
const reportSections = ref<ReportSection[]>([])
const lastReportMarkdown = ref('')
const showGenerateConfirm = ref(false)
const confirmStrategy = ref<'college-first' | 'major-first'>('college-first')
const confirmAdditionalRequirements = ref('')
const confirmForceFill = ref(false)
const currentForceFill = ref(false)
const followReportStream = ref(true)
const expandedVolunteer = ref<number | null>(null)
const referencedVolunteerOrder = ref<number | null>(null)
const referencedVolunteerMajor = ref<{ entryOrder: number; majorName: string } | null>(null)
const agentEvents = ref<Array<{ id: number; type: string; agent: string; message: string; raw?: string }>>([])
let agentEventSeq = 0

const toggleVolunteerExpand = (order: number) => {
  expandedVolunteer.value = expandedVolunteer.value === order ? null : order
}

function isVolunteerEntryReferenced(entry: any): boolean {
  return referencedVolunteerOrder.value === entry.order && !referencedVolunteerMajor.value
}

function isVolunteerMajorReferenced(entry: any, majorName: string): boolean {
  return referencedVolunteerMajor.value?.entryOrder === entry.order &&
    referencedVolunteerMajor.value?.majorName === majorName
}

function referenceVolunteerEntry(entry: any) {
  if (!entry?.order) return
  if (isVolunteerEntryReferenced(entry)) {
    referencedVolunteerOrder.value = null
    referencedVolunteerMajor.value = null
    showToast('已取消引用')
    return
  }
  referencedVolunteerOrder.value = entry.order
  referencedVolunteerMajor.value = null
  showToast(`已引用第${entry.order}志愿`)
}

function referenceVolunteerMajor(entry: any, majorName: string) {
  if (!entry?.order || !majorName) return
  if (isVolunteerMajorReferenced(entry, majorName)) {
    referencedVolunteerMajor.value = null
    referencedVolunteerOrder.value = null
    showToast('已取消引用专业')
    return
  }
  referencedVolunteerOrder.value = null
  referencedVolunteerMajor.value = { entryOrder: entry.order, majorName }
  showToast(`已引用${majorName}`)
}

const goCollegeDetail = async (name: string) => {
  const collegeName = name.trim()
  if (!collegeName) return

  try {
    const result = await fetchCollegeList({
      keyword: collegeName,
      page: 1,
      pageSize: 10,
    })
    const college = result.items.find((item) => item.name === collegeName)
      ?? result.items.find((item) => item.shortName === collegeName)
      ?? result.items[0]

    if (college?.id) {
      router.push({ name: 'college-detail', params: { id: college.id } })
      return
    }
  } catch (err) {
    console.error('打开院校详情失败:', err)
  }

  router.push({ name: 'college-list', query: { keyword: collegeName } })
}
const activeSection = ref(0)
const reportMode = ref<'selection-analysis' | 'volunteer-table'>('selection-analysis')
const volunteerTable = ref<any>(null)
const volunteerCompletionMissing = computed(() => Number(volunteerTable.value?.completion?.missing || 0))
const qualityGate = computed<QualityGateResult | undefined>(() => volunteerTable.value?.qualityGate)
const qualityReadiness = computed(() => {
  if (volunteerTable.value?.manualEdited) return 'needs-recheck'
  return qualityGate.value?.readiness || ''
})
const qualityStatusText = computed(() => {
  switch (qualityReadiness.value) {
    case 'ready': return '质量门禁已通过'
    case 'needs-review': return '建议复核后使用'
    case 'insufficient': return '候选不足'
    case 'failed': return '检查失败'
    case 'needs-recheck': return '人工修改后待复核'
    default: return '等待质量检查'
  }
})
const qualityStatusDesc = computed(() => {
  if (qualityReadiness.value === 'needs-recheck') return '你已手动调整志愿表，建议点击重新风控后再保存或追问。'
  return qualityGate.value?.confidenceSummary || '系统会用确定性规则检查重复、保底、概率和专业组风险。'
})
const qualityBlockingIssues = computed(() => qualityGate.value?.blockingIssues || [])
const qualityWarningIssues = computed(() => qualityGate.value?.warningIssues || [])
const candidateMergeText = computed(() => {
  const inputOptions = volunteerTable.value?.completion?.inputOptions
  const uniqueCandidates = volunteerTable.value?.completion?.uniqueCandidates
  if (inputOptions && uniqueCandidates) {
    return `已选择 ${inputOptions} 个专业 / 合并为 ${uniqueCandidates} 个专业组候选`
  }
  if (currentMode.value === 'analysis' && reportContextRecommendations.value.length > 0) {
    return `已选择 ${reportContextRecommendations.value.length} 个院校专业进行对比分析`
  }
  return `已选择 ${recommendations.value.length} 个院校专业进行分析`
})
const displaySections = computed(() => reportSections.value.filter(section => !shouldHideReportSection(section)))
const reportContextRecommendations = ref<RecommendationItem[]>([])
const reportPreferences = ref<ExpertReportParams['preferences']>({})
// 确认弹窗 - 策略来源判断
const strategySourceLabel = computed(() => {
  const ps = profileStore.profile
  if (reportPreferences.value?.priorityStrategy) {
    return `本次报告偏好「${reportPreferences.value.priorityStrategy === 'college-first' ? '院校优先' : '专业优先'}」`
  }
  if (ps.priorityStrategy) {
    return `个人档案偏好「${ps.priorityStrategy === 'college-first' ? '院校优先' : '专业优先'}」`
  }
  return '默认「院校优先」'
})

const currentMode = ref<'volunteer-table' | 'analysis' | ''>('')
const analysisMode = ref(false)
const analysisSelections = ref<number[]>([])
const MAX_CHAT_RECOMMENDATIONS = 5
const MAX_CHAT_TABLE_ENTRIES = 30
const MAX_CHAT_TEXT_CHARS = 180
const MAX_CHAT_GROUP_MAJORS = 20
const RECOMMEND_BUCKET_LIMIT = 2000

function isNearPageBottom(threshold = REPORT_AUTO_FOLLOW_THRESHOLD): boolean {
  const scrollTop = window.scrollY || document.documentElement.scrollTop || 0
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0
  const scrollHeight = document.documentElement.scrollHeight || document.body.scrollHeight || 0
  return scrollHeight - (scrollTop + viewportHeight) <= threshold
}

function updateReportStreamFollowState() {
  if (!loading.value) return
  followReportStream.value = isNearPageBottom()
}

function maybeFollowReportStream() {
  if (!followReportStream.value) return
  nextTick(() => {
    if (!followReportStream.value) return
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' })
  })
}

// 已保存志愿表编辑模式
const volunteerTableId = ref<number | null>(null)
const isEditingSavedTable = computed(() => volunteerTableId.value !== null)

// 手动选择专业弹窗
const showSelectPopup = ref(false)
const selectTargetIndex = ref<number | null>(null)
const selectCandidates = ref<RecommendationItem[]>([])
const selectCandidatesLoading = ref(false)
const selectFilter = ref<string>('全部')
const selectMajorSearchKeyword = ref('')

function normalizeVolunteerMajorName(value: unknown): string {
  return String(value || '').trim()
}

function selectCandidateAlreadyInTable(item: RecommendationItem): boolean {
  const entries = volunteerTable.value?.entries || []
  const candidateCollege = normalizeVolunteerMajorName(item.collegeName)
  const candidateGroup = normalizeVolunteerMajorName(item.majorGroup)
  const candidateMajor = normalizeVolunteerMajorName(item.majorName)
  const candidateGroupMajors = Array.isArray(item.majorGroupMajors)
    ? item.majorGroupMajors.map(normalizeVolunteerMajorName).filter(Boolean)
    : []

  return entries.some((entry: any) => {
    const entryCollege = normalizeVolunteerMajorName(entry?.collegeName)
    if (!candidateCollege || candidateCollege !== entryCollege) return false

    const entryGroup = normalizeVolunteerMajorName(entry?.majorGroup)
    if (candidateGroup && entryGroup) return candidateGroup === entryGroup

    const entryMajors = Array.from(new Set([
      ...(Array.isArray(entry?.majors) ? entry.majors : []),
      ...(Array.isArray(entry?.allGroupMajors) ? entry.allGroupMajors : []),
      entry?.majorName,
    ].map(normalizeVolunteerMajorName).filter(Boolean)))

    if (candidateMajor && entryMajors.includes(candidateMajor)) return true
    if (candidateGroupMajors.length && entryMajors.some(major => candidateGroupMajors.includes(major))) return true
    return false
  })
}

const filteredSelectCandidates = computed(() => {
  const byFilter = selectFilter.value === '全部'
    ? selectCandidates.value
    : selectCandidates.value.filter(c => c.riskLevel === selectFilter.value)
  const available = byFilter.filter(item => !selectCandidateAlreadyInTable(item))
  const keyword = selectMajorSearchKeyword.value.trim()
  return keyword ? available.filter(item => matchesMajorSearch(item, keyword)) : available
})

function normalizeMajorSearchValue(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s,，、;；:：()（）【】\[\]{}<>《》\-_/\\]+/g, '')
    .trim()
}

function isSubsequenceMatch(text: string, keyword: string): boolean {
  if (!keyword) return true
  let cursor = 0
  for (const char of keyword) {
    cursor = text.indexOf(char, cursor)
    if (cursor < 0) return false
    cursor += 1
  }
  return true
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
    ...(Array.isArray((item as any).majorNames) ? (item as any).majorNames : []),
  ].map(value => String(value || '').trim()).filter(Boolean)
}

function matchesMajorSearch(item: RecommendationItem, keyword: string): boolean {
  const terms = String(keyword || '')
    .split(/[\s,，、;；]+/)
    .map(normalizeMajorSearchValue)
    .filter(Boolean)
  if (terms.length === 0) return true
  const fields = majorSearchFields(item).map(normalizeMajorSearchValue).filter(Boolean)
  return terms.every(term => fields.some(field => field.includes(term) || isSubsequenceMatch(field, term)))
}

function majorSearchHit(item: RecommendationItem, keyword: string): string {
  const term = normalizeMajorSearchValue(keyword)
  if (!term) return ''
  return majorSearchFields(item).find(field => {
    const normalized = normalizeMajorSearchValue(field)
    return normalized.includes(term) || isSubsequenceMatch(normalized, term)
  }) || ''
}

function flattenRecommendResult(result: any): RecommendationItem[] {
  return [
    ...(result?.rush || []).map((item: any) => ({ ...item, riskLevel: '冲' })),
    ...(result?.stable || []).map((item: any) => ({ ...item, riskLevel: '稳' })),
    ...(result?.safe || []).map((item: any) => ({ ...item, riskLevel: '保' })),
    ...(result?.bottom || []).map((item: any) => ({ ...item, riskLevel: item.riskLevel || '垫底' })),
  ]
}

async function resolveCollegeSearchTargets(keyword: string): Promise<CollegeSearchTarget[]> {
  const seen = new Set<string>()
  const targets: CollegeSearchTarget[] = []
  const addTarget = (name: unknown, aliases: unknown[] = []) => {
    const collegeName = String(name || '').trim()
    if (!collegeName || seen.has(collegeName)) return
    seen.add(collegeName)
    targets.push({
      name: collegeName,
      aliases: Array.from(new Set([keyword, collegeName, ...aliases].map(value => String(value || '').trim()).filter(Boolean))),
    })
  }

  addTarget(keyword)
  try {
    const result = await fetchCollegeList({ keyword, page: 1, pageSize: COLLEGE_SEARCH_LIMIT })
    const keywordNorm = normalizeMajorSearchValue(keyword)
    const items = [...(result.items || [])].sort((a: any, b: any) => collegeSearchRank(a, keywordNorm) - collegeSearchRank(b, keywordNorm))
    for (const college of items) {
      addTarget(college.name, [college.shortName, college.city, college.province])
      if (targets.length >= COLLEGE_SEARCH_LIMIT) break
    }
  } catch (error) {
    console.warn('Resolve college search targets failed:', error)
  }

  return targets.slice(0, COLLEGE_SEARCH_LIMIT)
}

function collegeSearchRank(college: any, keywordNorm: string): number {
  const fields = [college?.name, college?.shortName].map(normalizeMajorSearchValue).filter(Boolean)
  if (fields.some(field => field === keywordNorm)) return 0
  if (fields.some(field => field.startsWith(keywordNorm))) return 1
  if (fields.some(field => field.includes(keywordNorm))) return 2
  return 3
}

async function searchCollegeCandidates(keyword: string): Promise<RecommendationItem[]> {
  const rank = Number(form.rank)
  if (!rank) return []

  const targets = await resolveCollegeSearchTargets(keyword)
  if (targets.length === 0) return []

  const settled = await Promise.allSettled(
    targets.map(target => byCollegeRecommend({
      ...buildRecommendRequest(100),
      rank,
      collegeName: target.name,
    } as any).then(result => flattenRecommendResult(result).map(item => ({
      ...item,
      collegeSearchAliases: target.aliases,
    })))),
  )

  const pools: RecommendationItem[][] = []
  for (const outcome of settled) {
    if (outcome.status === 'fulfilled') {
      pools.push(outcome.value)
    } else {
      console.warn('College candidate search branch failed:', outcome.reason)
    }
  }

  return mergeRecommendationPools(...pools)
}

function buildRecommendRequest(limit = RECOMMEND_BUCKET_LIMIT, targetMajorsOverride?: string[]) {
  const preferences = buildReportPreferences() || {}
  const subSortStrategy = currentSubSortStrategy.value || selectedSubSortStrategy.value || 'comprehensive'
  const recommendSortStrategy: 'rank' | 'employment' | 'comprehensive' =
    subSortStrategy === 'personality' ? 'rank' : subSortStrategy
  return {
    province: form.province,
    admissionCategory: form.admissionCategory || '普通类',
    subjectType: form.subjectType,
    applicationLevel: (form.applicationLevel || '本科') as '本科' | '专科',
    batchCategory: form.batchCategory as any,
    gender: form.gender || undefined,
    heightCm: profileStore.profile.heightCm ?? null,
    hasColorBlindness: profileStore.profile.hasColorBlindness ?? null,
    hasColorWeakness: profileStore.profile.hasColorWeakness ?? null,
    medicalRestrictionNotes: profileStore.profile.medicalRestrictionNotes || null,
    subjectScores: currentSubjectScores(),
    score: form.score ? Number(form.score) : undefined,
    limit,
    rank: Number(form.rank),
    useHolland: true,
    sortStrategy: recommendSortStrategy,
    regionPreference: preferences.regionPreference,
    regionPreferenceMode: (preferences as any).regionPreferenceMode,
    collegePreference: preferences.collegePreference,
    tuitionPreference: preferences.tuitionPreference,
    targetMajors: targetMajorsOverride?.length ? targetMajorsOverride : preferences.targetMajors,
    priorityStrategy: preferences.priorityStrategy,
    requirePostgrad: (preferences as any).requirePostgrad,
  }
}

/** 打开手动选择弹窗 */
async function openSelectPopup(targetIndex: number) {
  selectTargetIndex.value = targetIndex
  selectFilter.value = '全部'
  selectMajorSearchKeyword.value = ''
  showSelectPopup.value = true

  selectCandidates.value = mergeRecommendationPools(
    reportContextRecommendations.value,
    recommendations.value,
    allItems.value,
    selectedItems.value,
  )

  if (filteredSelectCandidates.value.length > 0) {
    selectCandidatesLoading.value = false
    return
  }

  selectCandidatesLoading.value = true
  try {
    const result = await generateRecommend(buildRecommendRequest())
    selectCandidates.value = mergeRecommendationPools(
      flattenRecommendResult(result),
      selectCandidates.value,
    )
  } catch (err) {
    showToast('加载推荐专业失败')
  } finally {
    selectCandidatesLoading.value = false
  }
}

async function searchSelectCandidates() {
  const keyword = selectMajorSearchKeyword.value.trim()
  if (!keyword) {
    showToast('请输入专业或院校名称')
    return
  }

  selectCandidatesLoading.value = true
  try {
    const [majorResult, collegeCandidates] = await Promise.all([
      generateRecommend(buildRecommendRequest(500, [keyword])).catch((error) => {
        console.warn('Major candidate search failed:', error)
        return null
      }),
      searchCollegeCandidates(keyword),
    ])
    selectCandidates.value = mergeRecommendationPools(
      majorResult ? flattenRecommendResult(majorResult) : [],
      collegeCandidates,
      selectCandidates.value,
    )
    if (filteredSelectCandidates.value.length === 0) {
      showToast('未找到可添加的匹配专业或院校')
    }
  } catch (err) {
    showToast('搜索失败，请重试')
  } finally {
    selectCandidatesLoading.value = false
  }
}

/** 确认选择候选 */
function confirmSelectCandidate(item: RecommendationItem) {
  if (selectTargetIndex.value === null || !volunteerTable.value?.entries) return

  const entries = volunteerTable.value.entries
  const existingKeys = new Set(
    entries.map(volunteerEntryKey)
  )
  const key = recommendationKey(item)
  if (existingKeys.has(key)) {
    showToast('该专业已存在，请选择其他专业')
    return
  }

  const newEntry = {
    order: selectTargetIndex.value + 1,
    type: item.riskLevel,
    collegeName: item.collegeName,
    majors: [item.majorName],
    majorGroup: (item as any).majorGroup || '',
    rawBatchName: (item as any).rawBatchName || null,
    batchCategory: (item as any).batchCategory || form.batchCategory || 'regular',
    genderRequirement: (item as any).genderRequirement || null,
    avgRank: item.avgRank,
    avgScore: item.avgScore,
    admissionProbability: (item as any).admissionProbability,
    strictestAdmissionProbability: (item as any).strictestAdmissionProbability,
    yearData: (item as any).yearData,
    latestYear: (item as any).latestYear,
    is985: (item as any).is985,
    is211: (item as any).is211,
    isDoubleFirstClass: (item as any).isDoubleFirstClass,
    collegeCity: (item as any).collegeCity,
    collegeNature: (item as any).collegeNature,
    majorCategory: (item as any).majorCategory,
    majorDegree: (item as any).majorDegree,
    collegeDesc: (item as any).collegeDesc,
    majorDesc: (item as any).majorDesc,
    majorDetails: normalizeMajorDetails((item as any).majorDetails, 30),
    allGroupMajors: (item as any).majorGroupMajors || [],
    admissionRemark: (item as any).admissionRemark || null,
    advisoryNote: (item as any).advisoryNote || null,
    heightRequirement: (item as any).heightRequirement || null,
    colorVisionRequirement: (item as any).colorVisionRequirement || null,
    physicalExamTip: (item as any).physicalExamTip || null,
    averageSalary: (item as any).averageSalary,
    employmentRate: (item as any).employmentRate,
    source: 'manual-add',
    decision: 'warning',
    riskWarnings: ['人工添加志愿项需要重新风控复核。'],
    selectedByUser: true,
    selectionBasis: {
      source: 'manual-add',
      reason: '用户在报告页添加专业弹窗中手动加入当前志愿表。',
    },
  }

  const insertedIndex = Math.min(Math.max(selectTargetIndex.value, 0), entries.length)
  if (insertedIndex >= entries.length) {
    // 添加到末尾
    entries.push(newEntry)
  } else {
    // 插入到指定位置
    entries.splice(insertedIndex, 0, newEntry)
  }

  markVolunteerTableManualEdited()
  selectTargetIndex.value = Math.min(insertedIndex + 1, volunteerTable.value.entries.length)
  showToast('已添加，可继续选择')
}

// 志愿表相关
const selectedItems = ref<RecommendationItem[]>([])
const allItems = ref<RecommendationItem[]>([])
const showFillDialog = ref(false)
const fillDialogInfo = ref({ required: 0, selected: 0 })

// 排序策略弹窗
const showSortStrategyPopup = ref(false)
const selectedSortStrategy = ref<'college-first' | 'major-first'>('college-first')
const selectedSubSortStrategy = ref<'personality' | 'employment' | 'comprehensive'>('comprehensive')
const currentSortStrategy = ref<'college-first' | 'major-first' | undefined>(undefined)
const currentSubSortStrategy = ref<'personality' | 'employment' | 'comprehensive' | undefined>(undefined)
const sortPopupInfo = ref({ required: 0, selected: 0 })

// 报告页AI专家对话
const showReportChat = ref(false)
const reportChatMessages = ref<ChatMessage[]>([])
const reportChatInput = ref('')
const reportChatLoading = ref(false)
const reportChatSessionId = ref('')
const reportChatListRef = ref<HTMLElement | null>(null)
const visibleReportChatMessages = computed(() => reportChatMessages.value.filter((msg) => {
  if (msg.role !== 'assistant') return true
  return Boolean(msg.content.trim())
}))
const hasStreamingReportChatContent = computed(() => {
  const lastMessage = reportChatMessages.value[reportChatMessages.value.length - 1]
  return lastMessage?.role === 'assistant' && Boolean(lastMessage.content.trim())
})
const resumeVolunteerSnapshot = ref<VolunteerTableResult | null>(null)
const canResumeVolunteerReport = computed(() =>
  reportMode.value === 'volunteer-table' &&
  Boolean(resumeVolunteerSnapshot.value?.entries?.length || volunteerTable.value?.entries?.length),
)
const resumeCheckpointAvailable = computed(() =>
  !loading.value &&
  !hasGenerated.value &&
  !generationError.value &&
  reportMode.value === 'volunteer-table' &&
  Boolean(resumeVolunteerSnapshot.value?.entries?.length),
)

const reportChatSuggestions = computed(() => {
  if (reportMode.value === 'volunteer-table') {
    return ['这张志愿表风险大不大？', '哪些志愿需要优化或复核？', '保底够不够稳？', '按张雪峰风格直接给结论']
  }
  return ['这几个专业怎么排序？', '哪个最值得报？', '哪个就业风险最大？', '有没有更好的替代方案？']
})

// 各省本科批志愿数（2025年已验证）
const provinceVolunteerCount: Record<string, number> = {
  '北京': 30, '天津': 50, '上海': 24, '浙江': 80, '山东': 96, '海南': 24,
  '广东': 45, '福建': 40, '湖南': 45, '湖北': 45, '江苏': 40, '安徽': 45,
  '江西': 45, '贵州': 96, '甘肃': 45, '黑龙江': 40, '吉林': 40, '广西': 40,
  '山西': 45, '河南': 48, '四川': 45, '云南': 45, '陕西': 45, '内蒙古': 45,
  '宁夏': 45, '青海': 45,
  '辽宁': 112, '重庆': 96, '河北': 96,
  '西藏': 10, '新疆': 9,
}

function getRequiredVolunteers(province: string): number {
  return provinceVolunteerCount[province] || 45
}

const savingTable = ref(false)
const recheckingTable = ref(false)
const replacingIndex = ref<number | null>(null)

function volunteerEntryKey(entry: any): string {
  const college = String(entry?.collegeName || '').trim()
  if (!college) return ''
  const batchCategory = String(entry?.batchCategory || form.batchCategory || 'regular').trim()
  const gender = String(form.gender || '').trim()
  const group = String(entry?.majorGroup || '').trim()
  if (group) return `${batchCategory}|${gender}|${college}|${group}`
  const major = Array.isArray(entry?.majors) ? String(entry.majors[0] || '').trim() : String(entry?.majorName || '').trim()
  return `${batchCategory}|${gender}|${college}|${major}`
}

function resetReportChatSession() {
  reportChatMessages.value = []
  reportChatInput.value = ''
  reportChatSessionId.value = ''
}

function recalculateVolunteerTableState() {
  if (!volunteerTable.value?.entries) return
  const entries = volunteerTable.value.entries
  entries.forEach((entry: any, index: number) => { entry.order = index + 1 })
  const counts = {
    rush: entries.filter((entry: any) => entry.type === '冲').length,
    stable: entries.filter((entry: any) => entry.type === '稳').length,
    safe: entries.filter((entry: any) => entry.type === '保').length,
  }
  const required = Number(
    volunteerTable.value.policy?.volunteers ||
    volunteerTable.value.completion?.required ||
    getRequiredVolunteers(volunteerTable.value.province || form.province)
  )
  const targets = {
    rush: Number(volunteerTable.value.allocation?.rush || counts.rush),
    stable: Number(volunteerTable.value.allocation?.stable || counts.stable),
    safe: Number(volunteerTable.value.allocation?.safe || counts.safe),
  }
  volunteerTable.value.allocation = {
    rush: targets.rush,
    stable: targets.stable,
    safe: targets.safe,
    total: Number(volunteerTable.value.allocation?.total || required),
  }
  volunteerTable.value.completion = {
    ...(volunteerTable.value.completion || {}),
    required,
    actual: entries.length,
    missing: Math.max(0, required - entries.length),
    missingByType: {
      rush: Math.max(0, targets.rush - counts.rush),
      stable: Math.max(0, targets.stable - counts.stable),
      safe: Math.max(0, targets.safe - counts.safe),
    },
  }
}

function getRequestErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error.trim()) return error
  return fallback
}

function toFiniteNumber(value: unknown): number | undefined {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : undefined
}

function toOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined
  return toFiniteNumber(value)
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

function normalizeGender(value: unknown): '' | '男' | '女' {
  return value === '男' || value === '女' ? value : ''
}

function currentSubjectScores(): Record<string, number> | undefined {
  return normalizeSubjectScores(form.subjectScores) || normalizeSubjectScores(profileStore.profile.subjectScores)
}

function compactString(value: unknown, maxLength = 300): string | undefined {
  const text = String(value ?? '').trim()
  if (!text) return undefined
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
}

function uniqueStrings(values: unknown, maxItems = 30): string[] {
  if (!Array.isArray(values)) return []
  const result: string[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const text = String(value ?? '').trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    result.push(text)
    if (result.length >= maxItems) break
  }
  return result
}

function normalizeYearDataForExport(values: unknown, maxItems = 8): ExportYearDataRow[] | undefined {
  if (!Array.isArray(values)) return undefined
  const rows: ExportYearDataRow[] = []
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value !== 'object' || Array.isArray(value)) {
      rows.push({ value: String(value) })
    } else {
      const item = value as Record<string, unknown>
      const row: ExportYearDataRow = {}
      for (const key of [
        'year',
        'minScore',
        'minRank',
        'avgScore',
        'avgRank',
        'score',
        'rank',
        'planCount',
        'admissionProbability',
        'strictestAdmissionProbability',
        'probability',
      ]) {
        const numeric = toOptionalNumber(item[key])
        if (numeric !== undefined) row[key] = numeric
      }
      for (const key of ['remark', 'note', 'source']) {
        const text = compactString(item[key], 120)
        if (text) row[key] = text
      }
      if (Object.keys(row).length === 0) row.value = stringifyExportValue(item)
      rows.push(row)
    }
    if (rows.length >= maxItems) break
  }
  return rows.length ? rows : undefined
}

function assignDefined(target: Record<string, unknown>, source: Record<string, unknown>) {
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value) && value.length === 0) continue
    if (target[key] === undefined || target[key] === null || target[key] === '') {
      target[key] = value
    }
  }
}

function normalizeMajorDetails(values: unknown, maxItems = 30): ExportMajorDetail[] | undefined {
  if (!Array.isArray(values)) return undefined
  const result: ExportMajorDetail[] = []
  for (const value of values) {
    const item = value && typeof value === 'object' ? value as Record<string, unknown> : null
    const majorName = compactString(item?.majorName, 80)
    if (!item || !majorName) continue
    const normalized: ExportMajorDetail = {
      majorName,
      majorId: toOptionalNumber(item.majorId),
      majorCode: compactString(item.majorCode || item.code, 40),
      majorDesc: compactString(item.majorDesc, 300),
      majorCategory: compactString(item.majorCategory, 80),
      majorDegree: compactString(item.majorDegree, 80),
      averageSalary: toOptionalNumber(item.averageSalary),
      employmentRate: toOptionalNumber(item.employmentRate),
      postgradRate: toOptionalNumber(item.postgradRate),
      avgRank: toOptionalNumber(item.avgRank),
      avgScore: toOptionalNumber(item.avgScore),
      minRank: toOptionalNumber(item.minRank),
      minScore: toOptionalNumber(item.minScore),
      admissionProbability: toOptionalNumber(item.admissionProbability),
      strictestAdmissionProbability: toOptionalNumber(item.strictestAdmissionProbability),
      latestYear: toOptionalNumber(item.latestYear),
      referenceYear: toOptionalNumber(item.referenceYear),
      planYear: toOptionalNumber(item.planYear),
      yearData: normalizeYearDataForExport(item.yearData),
      selectionRequirement: compactString(item.selectionRequirement || item.subjectRequirement, 120),
      rawBatchName: compactString(item.rawBatchName, 120),
      admissionRemark: compactString(item.admissionRemark, 500),
      advisoryNote: compactString(item.advisoryNote, 240),
      heightRequirement: compactString(item.heightRequirement, 240),
      colorVisionRequirement: compactString(item.colorVisionRequirement, 240),
      physicalExamTip: compactString(item.physicalExamTip, 240),
      probabilitySource: compactString(item.probabilitySource, 60),
    }
    const existing = result.find(detail => detail.majorName === majorName)
    if (existing) {
      assignDefined(existing as unknown as Record<string, unknown>, normalized as unknown as Record<string, unknown>)
      continue
    }
    result.push(normalized)
    if (result.length >= maxItems) break
  }
  return result.length ? result : undefined
}

function primaryEntryMajor(entry: any): string {
  return Array.isArray(entry?.majors) ? String(entry.majors[0] || '').trim() : String(entry?.majorName || '').trim()
}

function normalizeExportMajorLabel(value: unknown): string {
  return String(value || '').replace(/[\s()（）【】\[\]]+/g, '').trim()
}

function isFakeMajorNameForExport(entry: any, majorName: string): boolean {
  const name = String(majorName || '').trim()
  if (!name) return true
  const normalized = normalizeExportMajorLabel(name)
  const groupLabels = [
    entry?.groupName,
    entry?.majorGroupName,
    entry?.majorGroup ? `专业组${entry.majorGroup}` : '',
    entry?.majorGroup,
  ].map(normalizeExportMajorLabel).filter(Boolean)
  if (groupLabels.includes(normalized)) return true
  if (/^(专业组名称|专业组|第\d{1,3}组|第[一二三四五六七八九十]+组)/.test(normalized)) return true
  if (/^(选科|科目|不限|物理|历史|化学|生物|政治|地理)[+、/，,]*(不限|物理|历史|化学|生物|政治|地理)*$/.test(normalized)) return true
  return false
}

function exportMajorNames(entry: any, maxItems = 100): string[] {
  return uniqueStrings([...(entry?.majors || []), ...(entry?.allGroupMajors || [])], maxItems * 2)
    .filter(majorName => !isFakeMajorNameForExport(entry, majorName))
    .slice(0, maxItems)
}

function recommendationMajorDetail(entry: any, majorName: string): ExportMajorDetail | undefined {
  const collegeName = String(entry?.collegeName || '').trim()
  if (!collegeName || !majorName) return undefined
  const pools = [
    reportContextRecommendations.value,
    recommendations.value,
    allItems.value,
    selectedItems.value,
  ]
  for (const pool of pools) {
    const matched = (pool || []).find((item: any) => {
      if (String(item?.collegeName || '').trim() !== collegeName) return false
      const itemMajor = String(item?.majorName || '').trim()
      if (itemMajor === majorName) return true
      return Array.isArray(item?.majorGroupMajors) && item.majorGroupMajors.includes(majorName)
    }) as any
    if (!matched) continue
    const details = normalizeMajorDetails(matched.majorDetails, 30) || []
    const detail = details.find(item => item.majorName === majorName)
      || (String(matched.majorName || '').trim() === majorName ? details[0] : undefined)
    if (detail) return detail
    if (String(matched.majorName || '').trim() === majorName) {
      return {
        majorName,
        majorDesc: compactString(matched.majorDesc, 300),
        majorCategory: compactString(matched.majorCategory, 80),
        majorDegree: compactString(matched.majorDegree, 80),
        averageSalary: toOptionalNumber(matched.averageSalary),
        employmentRate: toOptionalNumber(matched.employmentRate),
        postgradRate: toOptionalNumber(matched.postgradRate),
        avgRank: toOptionalNumber(matched.avgRank),
        avgScore: toOptionalNumber(matched.avgScore),
        minRank: toOptionalNumber(matched.minRank),
        minScore: toOptionalNumber(matched.minScore),
        admissionProbability: toOptionalNumber(matched.admissionProbability),
        strictestAdmissionProbability: toOptionalNumber(matched.strictestAdmissionProbability),
        latestYear: toOptionalNumber(matched.latestYear),
        referenceYear: toOptionalNumber(matched.referenceYear),
        planYear: toOptionalNumber(matched.planYear),
        yearData: normalizeYearDataForExport(matched.yearData),
        selectionRequirement: compactString(matched.selectionRequirement, 120),
        rawBatchName: compactString(matched.rawBatchName, 120),
        admissionRemark: compactString(matched.admissionRemark, 500),
        advisoryNote: compactString(matched.advisoryNote, 240),
        heightRequirement: compactString(matched.heightRequirement, 240),
        colorVisionRequirement: compactString(matched.colorVisionRequirement, 240),
        physicalExamTip: compactString(matched.physicalExamTip, 240),
        probabilitySource: '专业参考',
      }
    }
  }
  return undefined
}

function entryMajorDetail(entry: any, majorName = primaryEntryMajor(entry)): ExportMajorDetail | undefined {
  const details = normalizeMajorDetails(entry?.majorDetails, 30) || []
  const primaryMajor = primaryEntryMajor(entry)
  return details.find(detail => detail.majorName === majorName)
    || recommendationMajorDetail(entry, majorName)
    || (majorName === primaryMajor ? details.find(detail => detail.majorName === primaryMajor) || details[0] : undefined)
}

function entryMajorDetails(entry: any): ExportMajorDetail[] | undefined {
  const existing = normalizeMajorDetails(entry?.majorDetails, 30) || []
  const names = exportMajorNames(entry, 30)
  const inferred = names
    .map(name => existing.find(detail => detail.majorName === name) || recommendationMajorDetail(entry, name))
    .filter((detail): detail is ExportMajorDetail => Boolean(detail?.majorName))
  return normalizeMajorDetails([...existing, ...inferred], 30)
}

function entryMajorDesc(entry: any, majorName?: string): string | undefined {
  return compactString(entryMajorDetail(entry, majorName)?.majorDesc || entry?.majorDesc, 300)
}

function entryMajorCategory(entry: any, majorName?: string): string | undefined {
  return compactString(entryMajorDetail(entry, majorName)?.majorCategory || entry?.majorCategory, 80)
}

function entryMajorDegree(entry: any, majorName?: string): string | undefined {
  return compactString(entryMajorDetail(entry, majorName)?.majorDegree || entry?.majorDegree, 80)
}

function entryAverageSalary(entry: any, majorName?: string): number | undefined {
  return toFiniteNumber(entryMajorDetail(entry, majorName)?.averageSalary ?? entry?.averageSalary)
}

function entryEmploymentRate(entry: any, majorName?: string): number | undefined {
  return toFiniteNumber(entryMajorDetail(entry, majorName)?.employmentRate ?? entry?.employmentRate)
}

function compactVolunteerTableForSave(table: any): VolunteerTableResult {
  const entries = Array.isArray(table?.entries) ? table.entries : []
  const normalizedEntries = entries.map((entry: any, index: number) => ({
    order: toFiniteNumber(entry?.order) ?? index + 1,
    type: ['冲', '稳', '保'].includes(entry?.type) ? entry.type : '稳',
    collegeName: String(entry?.collegeName ?? ''),
    majorGroup: compactString(entry?.majorGroup, 80),
    groupName: compactString(entry?.groupName, 120),
    rawBatchName: compactString(entry?.rawBatchName, 100),
    batchCategory: compactString(entry?.batchCategory || form.batchCategory || 'regular', 20),
    genderRequirement: compactString(entry?.genderRequirement, 20),
    admissionRemark: compactString(entry?.admissionRemark, 500),
    advisoryNote: compactString(entry?.advisoryNote, 240),
    heightRequirement: compactString(entry?.heightRequirement, 240),
    colorVisionRequirement: compactString(entry?.colorVisionRequirement, 240),
    physicalExamTip: compactString(entry?.physicalExamTip, 240),
    majors: uniqueStrings(entry?.majors, 12).filter(majorName => !isFakeMajorNameForExport(entry, majorName)).slice(0, 6),
    allGroupMajors: exportMajorNames(entry, 30),
    majorDetails: entryMajorDetails(entry),
    adjustment: typeof entry?.adjustment === 'boolean' ? entry.adjustment : null,
    avgRank: toFiniteNumber(entry?.avgRank) ?? 0,
    avgScore: toFiniteNumber(entry?.avgScore) ?? 0,
    minRank: toOptionalNumber(entry?.minRank),
    minScore: toOptionalNumber(entry?.minScore),
    yearData: normalizeYearDataForExport(entry?.yearData),
    latestYear: toOptionalNumber(entry?.latestYear),
    referenceYear: toOptionalNumber(entry?.referenceYear),
    planYear: toOptionalNumber(entry?.planYear),
    admissionProbability: toOptionalNumber(entry?.admissionProbability),
    strictestAdmissionProbability: toOptionalNumber(entry?.strictestAdmissionProbability),
    collegeCity: compactString(entry?.collegeCity, 40),
    collegeLevel: compactString(entry?.collegeLevel, 40),
    collegeNature: compactString(entry?.collegeNature, 40),
    is985: Boolean(entry?.is985),
    is211: Boolean(entry?.is211),
    isDoubleFirstClass: Boolean(entry?.isDoubleFirstClass),
    majorCategory: compactString(entry?.majorCategory, 60),
    majorDegree: compactString(entry?.majorDegree, 60),
    averageSalary: toFiniteNumber(entry?.averageSalary),
    employmentRate: toFiniteNumber(entry?.employmentRate),
    postgradRate: toFiniteNumber(entry?.postgradRate),
    collegeDesc: compactString(entry?.collegeDesc, 300),
    majorDesc: entryMajorDesc(entry),
    source: compactString(entry?.source, 80),
    selectionBasis: entry?.selectionBasis,
    decision: compactString(entry?.decision, 40),
    riskWarnings: uniqueStrings(entry?.riskWarnings, 12),
    selectedByUser: typeof entry?.selectedByUser === 'boolean' ? entry.selectedByUser : undefined,
    refillSource: compactString(entry?.refillSource, 80),
    refillReason: compactString(entry?.refillReason, 300),
    relaxationUsed: compactString(entry?.relaxationUsed, 220),
    refillWarning: compactString(entry?.refillWarning, 300),
  }))

  const policy = table?.policy || {}
  const allocation = table?.allocation || {}
  const completion = table?.completion

  return {
    province: String(table?.province || form.province || ''),
    admissionCategory: String(table?.admissionCategory || form.admissionCategory || '普通类'),
    applicationLevel: String(table?.applicationLevel || form.applicationLevel || '本科'),
    batchCategory: String(table?.batchCategory || form.batchCategory || 'regular'),
    gender: String(table?.gender || form.gender || '') || null,
    subjectType: String(table?.subjectType || form.subjectType || ''),
    userRank: toFiniteNumber(table?.userRank) ?? Number(form.rank),
    userScore: toFiniteNumber(table?.userScore ?? form.score),
    subjectScores: normalizeSubjectScores(table?.subjectScores || currentSubjectScores()),
    policy: {
      mode: String(policy.mode || ''),
      examMode: String(policy.examMode || ''),
      volunteers: toFiniteNumber(policy.volunteers) ?? normalizedEntries.length,
      majorsPerVolunteer: toFiniteNumber(policy.majorsPerVolunteer) ?? 1,
      adjustment: Boolean(policy.adjustment),
    },
    allocation: {
      rush: toFiniteNumber(allocation.rush) ?? normalizedEntries.filter((entry: { type: string }) => entry.type === '冲').length,
      stable: toFiniteNumber(allocation.stable) ?? normalizedEntries.filter((entry: { type: string }) => entry.type === '稳').length,
      safe: toFiniteNumber(allocation.safe) ?? normalizedEntries.filter((entry: { type: string }) => entry.type === '保').length,
      total: toFiniteNumber(allocation.total) ?? normalizedEntries.length,
    },
    entries: normalizedEntries,
    warnings: uniqueStrings(table?.warnings, 20),
    summary: compactString(table?.summary, 1200) || '',
    manualEdited: Boolean(table?.manualEdited),
    saveStatus: table?.manualEdited ? 'manual-review' : (table?.saveStatus || 'ready'),
    fixedIssues: Array.isArray(table?.fixedIssues) ? table.fixedIssues.slice(0, 50) : undefined,
    bucketFallbacks: Array.isArray(table?.bucketFallbacks) ? table.bucketFallbacks.slice(0, 50) : undefined,
    qualityGate: table?.qualityGate,
    completion: completion ? {
      required: toFiniteNumber(completion.required) ?? normalizedEntries.length,
      actual: toFiniteNumber(completion.actual) ?? normalizedEntries.length,
      missing: toFiniteNumber(completion.missing) ?? 0,
      missingByType: {
        rush: toFiniteNumber(completion.missingByType?.rush) ?? 0,
        stable: toFiniteNumber(completion.missingByType?.stable) ?? 0,
        safe: toFiniteNumber(completion.missingByType?.safe) ?? 0,
      },
      inputOptions: toFiniteNumber(completion.inputOptions),
      uniqueCandidates: toFiniteNumber(completion.uniqueCandidates),
      rejectedCount: toFiniteNumber(completion.rejectedCount),
      blockedReasons: uniqueStrings(completion.blockedReasons, 30),
      analyzedOptionKeys: uniqueStrings(completion.analyzedOptionKeys, 300),
      rejectedOptionKeys: uniqueStrings(completion.rejectedOptionKeys, 300),
    } : undefined,
  }
}


type ExportSnapshot = {
  generatedAt: string
  province: string
  subjectType: string
  rank: string
  score: string
  reportSections: ReportSection[]
  volunteerTable: VolunteerTableResult | null
}

function formatExportDate(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function buildExportSnapshot(): ExportSnapshot {
  const table = volunteerTable.value?.entries?.length
    ? compactVolunteerTableForSave(volunteerTable.value)
    : null
  return {
    generatedAt: formatExportDate(),
    province: form.province || table?.province || '未提供',
    subjectType: form.subjectType || table?.subjectType || '未提供',
    rank: form.rank || String(table?.userRank || '未提供'),
    score: form.score || String(table?.userScore || '未提供'),
    reportSections: displaySections.value.map(section => ({ ...section })),
    volunteerTable: table,
  }
}

function stringifyExportValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return ''
  if (Array.isArray(value)) return value.filter(Boolean).join('、')
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}:${stringifyExportValue(item)}`)
      .filter(item => !item.endsWith(':'))
      .join('；')
  }
  return String(value)
}

function exportFileName(prefix: string, suffix: string, snapshot: ExportSnapshot): string {
  const safeProvince = String(snapshot.province || '志愿表').replace(/[\\/:*?"<>|\s]+/g, '')
  const count = snapshot.volunteerTable?.entries?.length || 0
  return `${prefix}_${safeProvince}_${count}条_${new Date().toISOString().slice(0, 10)}.${suffix}`
}

function downloadTextFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function formatExportNumber(value: unknown): string {
  const number = toOptionalNumber(value)
  return number === undefined ? '' : String(number)
}

function formatExportPercent(value: unknown): string {
  const number = toOptionalNumber(value)
  return number === undefined ? '' : `${number}%`
}

function firstExportNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    const number = toOptionalNumber(value)
    if (number !== undefined) return number
  }
  return undefined
}

function findRecommendationSourceForMajor(entry: any, majorName: string): { item: any; exactMajor: boolean } | undefined {
  const collegeName = String(entry?.collegeName || '').trim()
  const entryGroup = String(entry?.majorGroup || '').trim()
  if (!collegeName || !majorName) return undefined
  const pools = [
    reportContextRecommendations.value,
    recommendations.value,
    allItems.value,
    selectedItems.value,
  ]
  const flattened = pools.flatMap(pool => pool || [])
  const sameCollegeAndGroup = (item: any) => {
    if (String(item?.collegeName || '').trim() !== collegeName) return false
    const itemGroup = String(item?.majorGroup || '').trim()
    return !entryGroup || !itemGroup || itemGroup === entryGroup
  }
  const exact = flattened.find((item: any) => sameCollegeAndGroup(item) && String(item?.majorName || '').trim() === majorName)
  if (exact) return { item: exact, exactMajor: true }
  const group = flattened.find((item: any) => sameCollegeAndGroup(item) && Array.isArray(item?.majorGroupMajors) && item.majorGroupMajors.includes(majorName))
  return group ? { item: group, exactMajor: false } : undefined
}

function formatYearDataForExport(value: unknown): string {
  const rows = normalizeYearDataForExport(value, 8)
  if (!rows?.length) return ''
  return rows.map(row => {
    if ('value' in row) return stringifyExportValue(row.value)
    return [
      row.year ? `${row.year}年` : '',
      row.minScore !== undefined ? `最低分${row.minScore}` : '',
      row.minRank !== undefined ? `最低位次${row.minRank}` : '',
      row.avgScore !== undefined ? `均分${row.avgScore}` : '',
      row.avgRank !== undefined ? `均位次${row.avgRank}` : '',
      row.score !== undefined ? `分${row.score}` : '',
      row.rank !== undefined ? `位次${row.rank}` : '',
      row.admissionProbability !== undefined ? `综合${row.admissionProbability}%` : '',
      row.strictestAdmissionProbability !== undefined ? `最严${row.strictestAdmissionProbability}%` : '',
      row.probability !== undefined ? `概率${row.probability}%` : '',
      row.planCount !== undefined ? `计划${row.planCount}` : '',
      row.remark || row.note || row.source || '',
    ].filter(Boolean).join('/')
  }).filter(Boolean).join('；')
}

function exportAdmissionRemark(entry: any, detail?: ExportMajorDetail): string {
  return [
    detail?.admissionRemark || entry?.admissionRemark,
    detail?.advisoryNote || entry?.advisoryNote,
  ].filter(Boolean).join('；')
}

function exportPhysicalTip(entry: any, detail?: ExportMajorDetail): string {
  return [
    detail?.heightRequirement || entry?.heightRequirement,
    detail?.colorVisionRequirement || entry?.colorVisionRequirement,
    detail?.physicalExamTip || entry?.physicalExamTip,
    entry?.genderRequirement ? `性别要求：${entry.genderRequirement}` : '',
  ].filter(Boolean).join('；')
}

function renderSnapshotGroupMajorDetailsHtml(snapshot: ExportSnapshot): string {
  const table = snapshot.volunteerTable
  if (!table?.entries?.length) return '<p>当前快照没有专业组专业明细。</p>'
  const rows: string[] = []
  for (const entry of table.entries as any[]) {
    const names = exportMajorNames(entry, 100)
    names.forEach((majorName, index) => {
      const detail = entryMajorDetail(entry, majorName)
      const source = findRecommendationSourceForMajor(entry, majorName)
      const item = source?.item || {}
      const probabilitySource = detail?.admissionProbability !== undefined || detail?.strictestAdmissionProbability !== undefined
        ? (detail.probabilitySource || '专业明细参考')
        : source?.exactMajor
          ? '专业推荐参考'
          : '志愿/专业组参考'
      const admissionProbability = firstExportNumber(detail?.admissionProbability, source?.exactMajor ? item.admissionProbability : undefined, entry.admissionProbability)
      const strictestAdmissionProbability = firstExportNumber(detail?.strictestAdmissionProbability, source?.exactMajor ? item.strictestAdmissionProbability : undefined, entry.strictestAdmissionProbability)
      const avgScore = firstExportNumber(detail?.avgScore, source?.exactMajor ? item.avgScore : undefined, entry.avgScore)
      const avgRank = firstExportNumber(detail?.avgRank, source?.exactMajor ? item.avgRank : undefined, entry.avgRank)
      const minScore = firstExportNumber(detail?.minScore, source?.exactMajor ? item.minScore : undefined, (entry as any).minScore)
      const minRank = firstExportNumber(detail?.minRank, source?.exactMajor ? item.minRank : undefined, (entry as any).minRank)
      const latestYear = firstExportNumber(detail?.latestYear, detail?.referenceYear, source?.exactMajor ? item.latestYear : undefined, (entry as any).latestYear, (entry as any).referenceYear)
      const yearData = detail?.yearData || (source?.exactMajor ? item.yearData : undefined) || (entry as any).yearData
      const selectedMajors = Array.isArray(entry.majors) ? entry.majors : []
      const labels = [
        entry.is985 ? '985' : '',
        entry.is211 ? '211' : '',
        entry.isDoubleFirstClass ? '双一流' : '',
      ].filter(Boolean).join('、')
      rows.push(`
        <tr>
          <td>${entry.order}</td>
          <td>${escapeHtml(String(entry.type || ''))}</td>
          <td>${escapeHtml(String(entry.collegeName || ''))}</td>
          <td>${escapeHtml(String(entry.collegeCity || ''))}</td>
          <td>${escapeHtml(labels)}</td>
          <td>${escapeHtml(String(entry.collegeLevel || ''))}</td>
          <td>${escapeHtml(String(entry.collegeNature || ''))}</td>
          <td>${escapeHtml(String(entry.rawBatchName || entry.batchCategory || ''))}</td>
          <td>${escapeHtml(String(entry.majorGroup || ''))}</td>
          <td>${escapeHtml(String(entry.groupName || ''))}</td>
          <td>${index + 1}</td>
          <td>${escapeHtml(majorName)}</td>
          <td>${escapeHtml(selectedMajors.includes(majorName) ? '填报专业' : '专业组内专业')}</td>
          <td>${escapeHtml(probabilitySource)}</td>
          <td>${escapeHtml(formatExportPercent(admissionProbability))}</td>
          <td>${escapeHtml(formatExportPercent(strictestAdmissionProbability))}</td>
          <td>${escapeHtml(formatExportNumber(avgScore))}</td>
          <td>${escapeHtml(formatExportNumber(avgRank))}</td>
          <td>${escapeHtml(formatExportNumber(minScore))}</td>
          <td>${escapeHtml(formatExportNumber(minRank))}</td>
          <td>${escapeHtml(formatExportNumber(latestYear))}</td>
          <td>${escapeHtml(formatYearDataForExport(yearData))}</td>
          <td>${escapeHtml(String(detail?.majorCategory || entry.majorCategory || ''))}</td>
          <td>${escapeHtml(String(detail?.majorDegree || entry.majorDegree || ''))}</td>
          <td>${escapeHtml(formatExportNumber(detail?.averageSalary ?? entry.averageSalary))}</td>
          <td>${escapeHtml(formatExportPercent(detail?.employmentRate ?? entry.employmentRate))}</td>
          <td>${escapeHtml(formatExportPercent(detail?.postgradRate ?? entry.postgradRate))}</td>
          <td>${escapeHtml(String(detail?.selectionRequirement || (item as any).selectionRequirement || ''))}</td>
          <td>${escapeHtml(exportPhysicalTip(entry, detail))}</td>
          <td>${escapeHtml(exportAdmissionRemark(entry, detail))}</td>
          <td>${escapeHtml(String(detail?.majorDesc || entry.majorDesc || ''))}</td>
          <td>${escapeHtml((entry.riskWarnings || []).join('；'))}</td>
          <td>${escapeHtml(String(entry.decision || ''))}</td>
          <td>${escapeHtml(String(entry.source || ''))}</td>
        </tr>
      `)
    })
  }
  if (!rows.length) return '<p>当前快照没有可导出的专业组专业明细。</p>'
  return `
    <table>
      <thead>
        <tr><th>志愿序号</th><th>类型</th><th>院校</th><th>城市</th><th>院校标签</th><th>院校层次</th><th>院校性质</th><th>批次</th><th>专业组</th><th>专业组名称</th><th>专业序号</th><th>专业名称</th><th>专业来源</th><th>概率口径</th><th>综合录取概率</th><th>最严年概率</th><th>参考分</th><th>参考位次</th><th>最低分</th><th>最低位次</th><th>参考年份</th><th>逐年数据</th><th>专业类别</th><th>授予学位</th><th>平均薪资</th><th>就业率</th><th>保研率</th><th>选科要求</th><th>限制/体检提示</th><th>招生备注/建议</th><th>专业介绍</th><th>风险提示</th><th>decision</th><th>source</th></tr>
      </thead>
      <tbody>${rows.join('')}</tbody>
    </table>
  `
}

function renderSnapshotVolunteerTableHtml(snapshot: ExportSnapshot): string {
  const table = snapshot.volunteerTable
  if (!table?.entries?.length) return '<p>当前快照没有志愿表。</p>'
  const rows = table.entries.map(entry => `
    <tr>
      <td>${entry.order}</td>
      <td>${escapeHtml(entry.type)}</td>
      <td>${escapeHtml(entry.collegeName || '')}</td>
      <td>${escapeHtml(entry.majorGroup || '')}</td>
      <td>${escapeHtml(entry.groupName || '')}</td>
      <td>${escapeHtml((entry.majors || []).join('、'))}</td>
      <td>${escapeHtml(exportMajorNames(entry, 100).join('、'))}</td>
      <td>${escapeHtml(String(entry.avgScore || ''))}</td>
      <td>${escapeHtml(String(entry.avgRank || ''))}</td>
      <td>${escapeHtml(entry.admissionProbability !== undefined ? `${entry.admissionProbability}%` : '')}</td>
      <td>${escapeHtml(entry.strictestAdmissionProbability !== undefined ? `${entry.strictestAdmissionProbability}%` : '')}</td>
      <td>${escapeHtml(entry.decision || '')}</td>
      <td>${escapeHtml(entry.source || '')}</td>
      <td>${escapeHtml(stringifyExportValue(entry.selectionBasis))}</td>
      <td>${escapeHtml((entry.riskWarnings || []).join('；'))}</td>
      <td>${escapeHtml(entry.refillReason || '')}</td>
      <td>${escapeHtml(entry.relaxationUsed || '')}</td>
      <td>${escapeHtml(entry.refillWarning || '')}</td>
    </tr>
  `).join('')
  return `
    <table>
      <thead>
        <tr><th>序号</th><th>类型</th><th>院校</th><th>专业组</th><th>专业组名称</th><th>填报专业</th><th>同组专业</th><th>参考分</th><th>参考位次</th><th>综合上岸率</th><th>最严年概率</th><th>decision</th><th>source</th><th>selectionBasis</th><th>riskWarnings</th><th>refillReason</th><th>relaxationUsed</th><th>refillWarning</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `
}

function exportVolunteerReportPdf() {
  const snapshot = buildExportSnapshot()
  if (!snapshot.reportSections.length && !snapshot.volunteerTable?.entries?.length) {
    showToast('暂无可导出的报告或志愿表')
    return
  }
  const riskItems = [
    ...(snapshot.volunteerTable?.warnings || []),
    ...(snapshot.volunteerTable?.qualityGate?.blockingIssues || []).map(issue => issue.message),
    ...(snapshot.volunteerTable?.qualityGate?.warningIssues || []).map(issue => issue.message),
  ].filter(Boolean)
  const reportHtml = snapshot.reportSections.map(section => `
    <section>
      <h2>${escapeHtml(section.title || '报告内容')}</h2>
      <pre>${escapeHtml(section.content || '')}</pre>
    </section>
  `).join('')
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>AI专家报告导出</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,"Microsoft YaHei",sans-serif;color:#111827;line-height:1.65;padding:24px;}
  h1{font-size:24px;margin:0 0 8px;} h2{font-size:18px;margin:24px 0 10px;} .meta{color:#4b5563;margin-bottom:18px;}
  .summary{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0 18px;} .summary div{border:1px solid #d1d5db;padding:8px;border-radius:6px;background:#f9fafb;}
  table{width:100%;border-collapse:collapse;font-size:11px;table-layout:auto;} th,td{border:1px solid #d1d5db;padding:6px;vertical-align:top;word-break:break-word;} th{background:#f3f4f6;}
  pre{white-space:pre-wrap;font-family:inherit;margin:0;} ul{padding-left:18px;} @media print{body{padding:0;} table{font-size:10px;} h2{page-break-after:avoid;}}
</style></head><body>
<h1>AI专家报告与志愿表最终快照</h1>
<div class="meta">导出时间：${escapeHtml(snapshot.generatedAt)}；省份：${escapeHtml(snapshot.province)}；科类：${escapeHtml(snapshot.subjectType)}；位次：${escapeHtml(snapshot.rank)}；分数：${escapeHtml(snapshot.score)}</div>
<div class="summary"><div>志愿数：${snapshot.volunteerTable?.entries?.length || 0}</div><div>计划数：${snapshot.volunteerTable?.policy?.volunteers || '-'}</div><div>冲稳保：冲${snapshot.volunteerTable?.allocation?.rush ?? 0} / 稳${snapshot.volunteerTable?.allocation?.stable ?? 0} / 保${snapshot.volunteerTable?.allocation?.safe ?? 0}</div><div>质量门禁：${escapeHtml(snapshot.volunteerTable?.qualityGate?.readiness || '未提供')}</div></div>
<h2>报告正文</h2>${reportHtml || '<p>当前快照没有报告正文。</p>'}
<h2>志愿表</h2>${renderSnapshotVolunteerTableHtml(snapshot)}
<h2>专业组专业明细</h2>${renderSnapshotGroupMajorDetailsHtml(snapshot)}
<h2>风险提示</h2>${riskItems.length ? `<ul>${riskItems.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p>当前快照没有额外风险提示。</p>'}
</body></html>`
  const printWindow = window.open('', '_blank')
  if (!printWindow) {
    showToast('浏览器阻止了导出窗口，请允许弹窗后重试')
    return
  }
  printWindow.document.open()
  printWindow.document.write(html)
  printWindow.document.close()
  printWindow.focus()
  setTimeout(() => printWindow.print(), 300)
}

function exportVolunteerTableExcel() {
  const snapshot = buildExportSnapshot()
  if (!snapshot.volunteerTable?.entries?.length) {
    showToast('暂无可导出的志愿表')
    return
  }
  const html = `<!doctype html><html><head><meta charset="utf-8">
    <style>table{border-collapse:collapse;font-size:12px;margin:10px 0 18px;}caption{font-weight:700;padding:8px;}th,td{border:1px solid #999;padding:5px;vertical-align:top;word-break:break-word;}th{background:#f3f4f6;}</style>
  </head><body>
    <h2>${escapeHtml(snapshot.province)}志愿表最终快照（${snapshot.volunteerTable.entries.length}条）</h2>
    ${renderSnapshotVolunteerTableHtml(snapshot)}
    <h2>专业组专业明细</h2>
    ${renderSnapshotGroupMajorDetailsHtml(snapshot)}
  </body></html>`
  downloadTextFile(exportFileName('志愿表', 'xls', snapshot), `\ufeff${html}`, 'application/vnd.ms-excel;charset=utf-8')
  showSuccessToast('Excel已导出')
}

const VOLUNTEER_REPORT_CHECKPOINT_KEY = 'aiVolunteerReportCheckpoint'
const VOLUNTEER_CANDIDATE_LIMIT = 500

function recommendationIdentity(item: RecommendationItem): string {
  return [
    item.batchCategory || form.batchCategory || 'regular',
    form.gender || '',
    item.collegeName,
    item.majorGroup || item.majorName || '',
  ].map(value => String(value || '').trim()).join('|')
}

function mergeRecommendationPools(...pools: RecommendationItem[][]): RecommendationItem[] {
  const merged: RecommendationItem[] = []
  const seen = new Set<string>()
  for (const pool of pools) {
    for (const item of pool || []) {
      if (!item?.collegeName) continue
      const key = recommendationIdentity(item)
      if (!key || seen.has(key)) continue
      seen.add(key)
      merged.push(item)
      if (merged.length >= VOLUNTEER_CANDIDATE_LIMIT) return merged
    }
  }
  return merged
}

function buildVolunteerCandidatePool(explicitRecommendations?: RecommendationItem[]): RecommendationItem[] {
  return mergeRecommendationPools(
    explicitRecommendations || [],
    selectedItems.value,
    recommendations.value,
    allItems.value,
  )
}

function cleanRecommendationForRequest(r: RecommendationItem): RecommendationParam {
  return {
    collegeName: r.collegeName,
    majorName: r.majorName,
    riskLevel: r.riskLevel,
    minRank: r.minRank,
    minScore: r.minScore,
    avgRank: r.avgRank,
    avgScore: r.avgScore,
    admissionProbability: r.admissionProbability,
    strictestAdmissionProbability: r.strictestAdmissionProbability,
    yearData: (r as any).yearData,
    latestYear: (r as any).latestYear,
    majorGroup: r.majorGroup,
    majorGroupMajors: r.majorGroupMajors,
    majorGroupName: r.majorGroupName,
    rawBatchName: r.rawBatchName,
    batchCategory: r.batchCategory || form.batchCategory || 'regular',
    genderRequirement: r.genderRequirement,
    admissionRemark: r.admissionRemark,
    advisoryNote: r.advisoryNote,
    heightRequirement: r.heightRequirement,
    colorVisionRequirement: r.colorVisionRequirement,
    physicalExamTip: r.physicalExamTip,
    majorDetails: normalizeMajorDetails((r as any).majorDetails, 30),
  }
}

type ReportGenerationOptions = {
  resumeTable?: VolunteerTableResult;
  recommendations?: RecommendationItem[];
}

function buildExpertReportRequest(options: ReportGenerationOptions = {}): ExpertReportParams | null {
  const rankNum = Number(form.rank)
  if (!rankNum || rankNum <= 0) return null
  const requestRecommendations = reportMode.value === 'volunteer-table'
    ? buildVolunteerCandidatePool(options.recommendations)
    : (options.recommendations || recommendations.value)
  const params: ExpertReportParams = {
    province: form.province,
    admissionCategory: form.admissionCategory || '普通类',
    subjectType: form.subjectType,
    applicationLevel: (form.applicationLevel || '本科') as '本科' | '专科',
    batchCategory: form.batchCategory as any,
    gender: form.gender || undefined,
    heightCm: profileStore.profile.heightCm ?? null,
    hasColorBlindness: profileStore.profile.hasColorBlindness ?? null,
    hasColorWeakness: profileStore.profile.hasColorWeakness ?? null,
    medicalRestrictionNotes: profileStore.profile.medicalRestrictionNotes || null,
    rank: rankNum,
    score: form.score ? Number(form.score) : undefined,
    subjectScores: currentSubjectScores(),
    recommendations: requestRecommendations.map(cleanRecommendationForRequest),
    reportMode: reportMode.value,
  }
  const preferences = buildReportPreferences()
  if (preferences) params.preferences = preferences
  if (currentSortStrategy.value) params.sortStrategy = currentSortStrategy.value
  if (currentSubSortStrategy.value) params.subSortStrategy = currentSubSortStrategy.value
  if (reportMode.value === 'volunteer-table') params.forceFill = currentForceFill.value
  if (options.resumeTable) params.resumeVolunteerTable = options.resumeTable
  return params
}

function saveVolunteerReportCheckpoint(table?: any) {
  if (reportMode.value !== 'volunteer-table') return
  const source = table || volunteerTable.value
  if (!source?.entries?.length) return
  const snapshot = compactVolunteerTableForSave(source)
  resumeVolunteerSnapshot.value = snapshot
  try {
    sessionStorage.setItem(VOLUNTEER_REPORT_CHECKPOINT_KEY, JSON.stringify({
      savedAt: Date.now(),
      form: { ...form },
      recommendations: recommendations.value.map(cleanRecommendationForRequest),
      preferences: reportPreferences.value,
      sortStrategy: currentSortStrategy.value,
      subSortStrategy: currentSubSortStrategy.value,
      volunteerTable: snapshot,
    }))
  } catch (error) {
    console.warn('保存志愿表生成检查点失败:', error)
  }
}

function clearVolunteerReportCheckpoint() {
  resumeVolunteerSnapshot.value = null
  try {
    sessionStorage.removeItem(VOLUNTEER_REPORT_CHECKPOINT_KEY)
  } catch {}
}

function loadVolunteerReportCheckpoint() {
  try {
    const raw = sessionStorage.getItem(VOLUNTEER_REPORT_CHECKPOINT_KEY)
    if (!raw) return
    const data = JSON.parse(raw)
    if (data?.volunteerTable?.entries?.length) {
      resumeVolunteerSnapshot.value = data.volunteerTable
    }
  } catch (error) {
    console.warn('读取志愿表生成检查点失败:', error)
  }
}

function markVolunteerTableManualEdited() {
  if (!volunteerTable.value) return
  recalculateVolunteerTableState()
  volunteerTable.value.manualEdited = true
  const oldGate = volunteerTable.value.qualityGate
  volunteerTable.value.qualityGate = {
    readiness: 'needs-recheck',
    blockingIssues: [],
    warningIssues: [
      {
        code: 'manual-edited',
        severity: 'warning',
        message: '这张表经过人工修改，建议重新风控后再保存或追问。',
      },
    ],
    approvedEntryKeys: oldGate?.approvedEntryKeys || [],
    rejectedEntryKeys: oldGate?.rejectedEntryKeys || [],
    confidenceSummary: '这张表经过人工修改，旧质量结论已失效。',
    checkedAt: new Date().toISOString(),
  }
  volunteerTable.value.fixedIssues = []
  volunteerTable.value.bucketFallbacks = []
  volunteerTable.value.saveStatus = 'manual-review'
  saveVolunteerReportCheckpoint(volunteerTable.value)
  resetReportChatSession()
}

function resumeVolunteerReport() {
  const snapshotSource = volunteerTable.value?.entries?.length
    ? volunteerTable.value
    : resumeVolunteerSnapshot.value
  if (!snapshotSource?.entries?.length) {
    showToast('没有可继续的志愿表，请重新生成')
    return
  }
  const snapshot = compactVolunteerTableForSave(snapshotSource)
  volunteerTable.value = snapshot
  resumeVolunteerSnapshot.value = snapshot
  hasGenerated.value = true
  currentMode.value = 'volunteer-table'
  reportMode.value = 'volunteer-table'
  reportSections.value = []
  generationError.value = ''
  generateReport({ resumeTable: snapshot })
}

/** 检测重复志愿：同院校 + 同专业组的第一个专业 */
const duplicateIndexes = computed(() => {
  if (!volunteerTable.value?.entries?.length) return []
  const seen = new Map<string, number[]>()
  volunteerTable.value.entries.forEach((entry: any, idx: number) => {
    const key = volunteerEntryKey(entry)
    if (!key) return
    const arr = seen.get(key) || []
    arr.push(idx)
    seen.set(key, arr)
  })
  const dupes: number[] = []
  for (const indices of seen.values()) {
    if (indices.length > 1) {
      // 第一个不算重复，后续的才算
      indices.slice(1).forEach(i => dupes.push(i))
    }
  }
  return dupes
})

/** 删除单条志愿 */
function removeVolunteer(index: number) {
  if (!volunteerTable.value?.entries) return
  const entries = volunteerTable.value.entries
  const removed = entries[index]
  entries.splice(index, 1)
  if (removed?.order === referencedVolunteerOrder.value || removed?.order === referencedVolunteerMajor.value?.entryOrder) {
    referencedVolunteerOrder.value = null
    referencedVolunteerMajor.value = null
  }
  markVolunteerTableManualEdited()
}

async function blacklistVolunteerEntry(entry: any, index: number) {
  if (!entry?.collegeName) return
  const majorName = Array.isArray(entry.majors) ? entry.majors[0] : entry.majorName
  try {
    await showDialog({
      title: '拉黑志愿选项',
      message: `确认拉黑 ${entry.collegeName} ${entry.majorGroup ? `专业组${entry.majorGroup}` : majorName || ''} 吗？拉黑后推荐页和 AI 补充都不会再选它。`,
      showCancelButton: true,
      confirmButtonText: '拉黑',
    })
  } catch {
    return
  }

  try {
    await addVolunteerBlacklist({
      province: form.province,
      admissionCategory: form.admissionCategory || '普通类',
      subjectType: form.subjectType,
      applicationLevel: form.applicationLevel || '本科',
      batchCategory: entry.batchCategory || form.batchCategory || 'regular',
      gender: form.gender || undefined,
      collegeName: entry.collegeName,
      majorName,
      majorGroup: entry.majorGroup,
      groupName: entry.groupName,
      majorGroupMajors: entry.allGroupMajors || entry.majors || [],
      reason: '用户在志愿表中手动拉黑',
    })
    clearRecommendCache()
    removeVolunteer(index)
    showToast('已拉黑并从当前志愿表移除')
  } catch (error: any) {
    showToast(error?.message || '拉黑失败，请重试')
  }
}

function recommendationKey(item: any): string {
  const college = String(item?.collegeName || '').trim()
  if (!college) return ''
  const batchCategory = String(item?.batchCategory || form.batchCategory || 'regular').trim()
  const gender = String(form.gender || '').trim()
  const group = String(item?.majorGroup || '').trim()
  if (group) return `${batchCategory}|${gender}|${college}|${group}`
  const major = String(item?.majorName || item?.majors?.[0] || '').trim()
  return `${batchCategory}|${gender}|${college}|${major}`
}

function getReplacementBucketOrder(type: '冲' | '稳' | '保'): Array<'冲' | '稳' | '保' | '垫底'> {
  if (type === '冲') return ['冲', '稳', '保', '垫底']
  if (type === '稳') return ['稳', '保', '垫底']
  return ['保', '垫底']
}

function canUseReplacementCandidate(targetType: '冲' | '稳' | '保', item: any): boolean {
  if (!item?.collegeName || !item?.majorName) return false
  if (targetType === '保') {
    const probability = toFiniteNumber(item.admissionProbability)
    const strictest = toFiniteNumber(item.strictestAdmissionProbability)
    if (probability !== undefined && probability < 80) return false
    if (strictest !== undefined && strictest < 50) return false
  }
  return true
}

function buildVolunteerEntryFromCandidate(order: number, type: '冲' | '稳' | '保', item: any) {
  const groupMajors = Array.isArray(item.majorGroupMajors) ? item.majorGroupMajors.filter(Boolean) : []
  return {
    order,
    type,
    collegeName: item.collegeName,
    majors: item.majorGroup && groupMajors.length ? groupMajors.slice(0, 6) : [item.majorName],
    majorGroup: item.majorGroup || '',
    groupName: item.majorGroupName || '',
    rawBatchName: item.rawBatchName || null,
    batchCategory: item.batchCategory || form.batchCategory || 'regular',
    genderRequirement: item.genderRequirement || null,
    admissionRemark: item.admissionRemark || null,
    advisoryNote: item.advisoryNote || null,
    heightRequirement: item.heightRequirement || null,
    colorVisionRequirement: item.colorVisionRequirement || null,
    physicalExamTip: item.physicalExamTip || null,
    allGroupMajors: groupMajors,
    adjustment: volunteerTable.value?.policy?.adjustment ? true : null,
    avgRank: item.avgRank,
    avgScore: item.avgScore,
    admissionProbability: item.admissionProbability,
    strictestAdmissionProbability: item.strictestAdmissionProbability,
    is985: item.is985,
    is211: item.is211,
    isDoubleFirstClass: item.isDoubleFirstClass,
    collegeCity: item.collegeCity,
    collegeLevel: item.collegeLevel,
    collegeNature: item.collegeNature,
    majorCategory: item.majorCategory,
    majorDegree: item.majorDegree,
    averageSalary: item.averageSalary,
    employmentRate: item.employmentRate,
    postgradRate: item.postgradRate,
    collegeDesc: item.collegeDesc,
    majorDesc: item.majorDesc,
    majorDetails: normalizeMajorDetails((item as any).majorDetails, 30),
  }
}

/** 替换重复志愿 */
async function replaceVolunteer(index: number) {
  if (!volunteerTable.value?.entries) return
  const entry = volunteerTable.value.entries[index]
  if (!entry) return

  const type = entry.type as '冲' | '稳' | '保'
  replacingIndex.value = index

  try {
    // 调用推荐 API 获取新候选
    const result = await generateRecommend(buildRecommendRequest())

    const buckets: Record<string, any[]> = {
      '冲': result.rush || [],
      '稳': result.stable || [],
      '保': result.safe || [],
      '垫底': result.bottom || [],
    }
    const existingKeys = new Set(
      volunteerTable.value.entries
        .filter((_: any, entryIndex: number) => entryIndex !== index)
        .map(volunteerEntryKey)
    )

    let newCandidate: any = null
    for (const bucket of getReplacementBucketOrder(type)) {
      newCandidate = (buckets[bucket] || []).find((candidate: any) => {
        const key = recommendationKey(candidate)
        return key && !existingKeys.has(key) && canUseReplacementCandidate(type, candidate)
      })
      if (newCandidate) break
    }

    if (!newCandidate) {
      showToast('未找到不重复的候选，请手动调整')
      return
    }

    volunteerTable.value.entries[index] = buildVolunteerEntryFromCandidate(entry.order || index + 1, type, newCandidate)

    markVolunteerTableManualEdited()
    showToast('替换成功')
  } catch (err: any) {
    showToast(err.message || '替换失败，请重试')
  } finally {
    replacingIndex.value = null
  }
}

/** 保存志愿表 */
async function saveVolunteerTable() {
  if (!volunteerTable.value?.entries?.length) {
    showToast('志愿表为空，无法保存')
    return
  }

  if (volunteerTable.value.manualEdited || qualityReadiness.value === 'needs-recheck') {
    try {
      await showDialog({
        title: '建议先重新风控',
        message: '这张表经过人工修改，旧质量结论已失效。你可以继续保存，但系统会标记为建议复核。',
        showCancelButton: true,
        confirmButtonText: '继续保存',
        cancelButtonText: '先不保存',
      })
    } catch {
      return
    }
  }

  savingTable.value = true
  try {
    const wasEditing = isEditingSavedTable.value
    const savedTableId = volunteerTableId.value
    const payload: SaveVolunteerTablePayload = {
      province: form.province,
      admissionCategory: form.admissionCategory || '普通类',
      subjectType: form.subjectType,
      applicationLevel: form.applicationLevel || '本科',
      batchCategory: form.batchCategory,
      gender: form.gender || undefined,
      rank: Number(form.rank),
      score: form.score ? Number(form.score) : undefined,
      subjectScores: currentSubjectScores(),
      volunteerTable: compactVolunteerTableForSave(volunteerTable.value),
      reportMarkdown: lastReportMarkdown.value || undefined,
      reportSections: displaySections.value?.length ? displaySections.value.map(s => ({ ...s })) : undefined,
      reportSnapshotSavedAt: new Date().toISOString(),
    }

    if (wasEditing) {
      if (savedTableId === null) throw new Error('志愿表 ID 缺失，无法更新')
      await updateVolunteerTable(savedTableId, payload)
    } else {
      const result = await createVolunteerTable(payload)
      volunteerTableId.value = result.id
    }

    showSuccessToast(wasEditing ? '志愿表更新成功' : '志愿表保存成功')
    clearVolunteerReportCheckpoint()
  } catch (err: unknown) {
    showFailToast(getRequestErrorMessage(err, '保存失败，请重试'))
  } finally {
    savingTable.value = false
  }
}

async function recheckCurrentVolunteerTable() {
  if (!volunteerTable.value?.entries?.length) {
    showToast('志愿表为空，无法风控')
    return
  }
  recheckingTable.value = true
  try {
    const payload: SaveVolunteerTablePayload = {
      province: form.province,
      admissionCategory: form.admissionCategory || '普通类',
      subjectType: form.subjectType,
      applicationLevel: form.applicationLevel || '本科',
      batchCategory: form.batchCategory,
      gender: form.gender || undefined,
      rank: Number(form.rank),
      score: form.score ? Number(form.score) : undefined,
      subjectScores: currentSubjectScores(),
      volunteerTable: {
        ...compactVolunteerTableForSave(volunteerTable.value),
        manualEdited: false,
      },
    }
    const result = await recheckVolunteerTable(payload)
    volunteerTable.value = result.volunteerTable
    saveVolunteerReportCheckpoint(volunteerTable.value)
    showSuccessToast(result.qualityGate.readiness === 'ready' ? '质量门禁已通过' : '重新风控完成')
  } catch (error: unknown) {
    showFailToast(getRequestErrorMessage(error, '重新风控失败，请重试'))
  } finally {
    recheckingTable.value = false
  }
}

const showProvincePicker = ref(false)
const showSubjectPicker = ref(false)

const hasDataFromRecommend = computed(() => recommendations.value.length > 0)

const provinceColumns = [
  '北京', '天津', '上海', '重庆',
  '河北', '山西', '辽宁', '吉林', '黑龙江',
  '江苏', '浙江', '安徽', '福建', '江西', '山东',
  '河南', '湖北', '湖南', '广东', '海南',
  '四川', '贵州', '云南', '陕西', '甘肃',
  '青海', '内蒙古', '广西', '西藏', '宁夏', '新疆'
].map((name) => ({ text: name, value: name }))

const subjectColumns = ['物理类', '历史类', '理科', '文科', '综合']
  .map((name) => ({ text: name, value: name }))

const onProvinceConfirm = ({ selectedValues }: any) => {
  form.province = String(selectedValues[0] || '')
  showProvincePicker.value = false
}

const onSubjectConfirm = ({ selectedValues }: any) => {
  form.subjectType = String(selectedValues[0] || '')
  showSubjectPicker.value = false
}

const onSubmit = async () => {
  if (!form.province || !form.subjectType || !form.rank) {
    showToast('请填写完整信息')
    return
  }

  await generateReport()
}

function toggleAnalysisMode() {
  analysisMode.value = !analysisMode.value
}

function selectAllForAnalysis() {
  analysisSelections.value = recommendations.value.slice(0, MAX_ANALYSIS_ITEMS).map((_, idx) => idx)
}

function deselectAllForAnalysis() {
  analysisSelections.value = []
}

// 获取条目的全量专业列表（合并 majors + allGroupMajors，去重，上限 100）
function getEntryAllMajors(entry: any): string[] {
  return exportMajorNames(entry, 100)
}

// 判断专业是否为 AI 重点标注
function isHighlightMajor(entry: any, majorName: string): boolean {
  if (!entry?.highlightMajors?.length) return false
  return entry.highlightMajors.some((h: string) => h === majorName || majorName.includes(h) || h.includes(majorName))
}

function normalizeConfirmStrategy(value?: string): 'college-first' | 'major-first' {
  return value === 'major-first' || value === '专业优先' ? 'major-first' : 'college-first'
}

function onVolunteerTableClick() {
  if (!form.subjectType) {
    showToast('科类信息缺失，请返回个人信息页补充')
    return
  }
  // 初始化确认弹窗
  const ps = profileStore.profile
  confirmStrategy.value = normalizeConfirmStrategy(reportPreferences.value?.priorityStrategy || ps.priorityStrategy)
  confirmAdditionalRequirements.value = ''
  confirmForceFill.value = false
  showGenerateConfirm.value = true
}

function onGenerateConfirm() {
  showGenerateConfirm.value = false
  currentMode.value = 'volunteer-table'
  reportMode.value = 'volunteer-table'
  currentSortStrategy.value = confirmStrategy.value
  currentForceFill.value = confirmForceFill.value
  // 将 additionalRequirements 写入 reportPreferences（仅本次）
  if (!reportPreferences.value) reportPreferences.value = {}
  reportPreferences.value.additionalRequirements = confirmAdditionalRequirements.value || undefined
  currentSubSortStrategy.value = selectedSubSortStrategy.value
  generateReport()
}

function confirmSortStrategy() {
  showSortStrategyPopup.value = false
  currentMode.value = 'volunteer-table'
  reportMode.value = 'volunteer-table'
  currentSortStrategy.value = selectedSortStrategy.value
  currentSubSortStrategy.value = selectedSubSortStrategy.value
  generateReport()
}

function onFillDialogConfirm() {
  // 用户选择自动填充：合并 selectedItems + allItems 中的剩余项
  showFillDialog.value = false
  const required = getRequiredVolunteers(form.province)
  const selectedNames = new Set(selectedItems.value.map(i => `${i.collegeName}|${i.majorName}`))

  // 从 allItems 中筛选出未选中的，按位次接近度排序
  const remaining = allItems.value
    .filter(i => !selectedNames.has(`${i.collegeName}|${i.majorName}`))
    .sort((a, b) => {
      // 优先选匹配度高的（如果有），否则按位次接近度
      if (a.matchScore !== undefined && b.matchScore !== undefined) {
        return (b.matchScore || 0) - (a.matchScore || 0)
      }
      const rankDiffA = Math.abs((a.avgRank || 0) - Number(form.rank))
      const rankDiffB = Math.abs((b.avgRank || 0) - Number(form.rank))
      return rankDiffA - rankDiffB
    })

  // 合并：先用勾选的，再补剩余的
  const merged = [...selectedItems.value]
  for (const item of remaining) {
    if (merged.length >= required) break
    merged.push(item)
  }

  // 临时用合并后的数据生成
  recommendations.value = merged

  // 合并后仍不足候选数，弹排序策略
  const candidateRequired = Math.ceil(required * 1.5)
  if (merged.length < candidateRequired) {
    sortPopupInfo.value = { required: candidateRequired, selected: merged.length }
    showSortStrategyPopup.value = true
    return
  }

  currentMode.value = 'volunteer-table'
  reportMode.value = 'volunteer-table'
  currentSortStrategy.value = undefined
  currentSubSortStrategy.value = undefined
  generateReport()
}

function onFillDialogCancel() {
  showFillDialog.value = false
  // 跳转回推荐页继续勾选
  router.back()
}

async function generateAnalysis() {
  if (analysisSelections.value.length === 0) {
    showToast('请至少选择一个院校专业')
    return
  }
  if (!form.subjectType) {
    showToast('科类信息缺失，请返回个人信息页补充')
    return
  }
  currentMode.value = 'analysis'
  reportMode.value = 'selection-analysis'
  // Override recommendations with selected items
  const selectedItems = analysisSelections.value
    .map(idx => recommendations.value[idx])
    .filter((item): item is RecommendationItem => Boolean(item))
  await generateReport({ recommendations: selectedItems })
}

/**
 * 从文本中解析报告章节
 */
function parseSectionsFromText(text: string): ReportSection[] {
  const normalizedText = text.replace(/\r\n/g, '\n').trim()
  if (!normalizedText) return []

  const lines = normalizedText.split('\n')
  const headingIndexes = lines
    .map((line, index) => isTopLevelReportHeadingLine(line) ? index : -1)
    .filter(index => index >= 0)

  if (headingIndexes.length > 0) {
    const sections: ReportSection[] = []
    const firstHeadingIndex = headingIndexes[0] ?? 0
    const preface = lines.slice(0, firstHeadingIndex).join('\n').trim()

    headingIndexes.forEach((startIndex, arrayIndex) => {
      const endIndex = headingIndexes[arrayIndex + 1] ?? lines.length
      const title = extractMarkdownHeading(lines[startIndex] || '') || '未命名章节'
      const sectionContent = lines.slice(startIndex + 1, endIndex).join('\n').trim()
      const content = arrayIndex === 0 && preface
        ? `${preface}\n\n${sectionContent}`.trim()
        : sectionContent
      sections.push({ title, content })
    })

    return sections
  }

  const sections: ReportSection[] = []
  const regex = /^##\s+(.+?)\n([\s\S]*?)(?=^##\s|$)/gm
  let match
  while ((match = regex.exec(normalizedText)) !== null) {
    const title = match[1]?.trim()
    const content = match[2]?.trim()
    if (title) sections.push({ title, content: content || '' })
  }
  if (sections.length === 0 && normalizedText.length > 0) {
    sections.push({ title: '报告内容', content: normalizedText })
  }
  return sections
}

function extractMarkdownHeading(line: string): string | null {
  const match = line.trim().match(/^#{1,6}\s+(.+)$/)
  return match?.[1]?.replace(/\*\*/g, '').trim() || null
}

function isTopLevelReportHeadingLine(line: string): boolean {
  const title = extractMarkdownHeading(line)
  if (!title) return false
  return /^[一二三四五六七八九十]+[、.．]/.test(title) ||
    /^第[一二三四五六七八九十]+[章节]/.test(title) ||
    /^(逐校深度分析|选项对比排名|风险提示|个性化建议|志愿填报方案|填报策略|总结建议|报告内容)/.test(title)
}

function buildReportPreferences(): ExpertReportParams['preferences'] {
  const ps = profileStore.profile
  const preferences: Record<string, any> = { ...(reportPreferences.value || {}) }
  if (!preferences.regionPreference && ps.regionPreference?.length) preferences.regionPreference = ps.regionPreference
  if (!preferences.collegePreference && ps.collegePreference?.length) preferences.collegePreference = ps.collegePreference
  if (!preferences.tuitionPreference && ps.tuitionPreference && ps.tuitionPreference !== '不限') preferences.tuitionPreference = ps.tuitionPreference
  if (!preferences.targetMajors && ps.targetMajors?.length) preferences.targetMajors = ps.targetMajors
  if (!preferences.priorityStrategy && ps.priorityStrategy) preferences.priorityStrategy = ps.priorityStrategy
  if (!preferences.graduationPlan && ps.graduationPlan?.length) preferences.graduationPlan = ps.graduationPlan
  if (!preferences.familyCondition && ps.familyCondition && ps.familyCondition !== '不限') preferences.familyCondition = ps.familyCondition
  return Object.keys(preferences).length > 0 ? preferences : undefined
}

const generateReport = async (options: ReportGenerationOptions = {}) => {
  const resumeTable = options.resumeTable
  const requestRecommendations = reportMode.value === 'volunteer-table'
    ? buildVolunteerCandidatePool(options.recommendations)
    : (options.recommendations || recommendations.value)

  if (!form.subjectType) {
    showToast('科类信息缺失，请返回个人信息页补充')
    return
  }

  const rankNum = Number(form.rank)
  if (!rankNum || rankNum <= 0) {
    showToast('请输入有效的位次')
    return
  }

  loading.value = true
  loadingText.value = resumeTable ? '正在恢复志愿表并继续生成报告...' : '正在准备数据...'
  generationError.value = ''
  if (!resumeTable) agentEvents.value = []
  reportContextRecommendations.value = requestRecommendations.map(item => ({ ...item }))
  reportChatMessages.value = []
  reportChatSessionId.value = ''
  activeSection.value = 0
  reportMode.value = resumeTable ? 'volunteer-table' : reportMode.value
  followReportStream.value = true

  // Streaming report generation
  let fullContent = ''

  const requestParams = buildExpertReportRequest({
    resumeTable,
    recommendations: requestRecommendations,
  })
  if (!requestParams) {
    showToast('请求参数不完整，请检查位次')
    loading.value = false
    loadingText.value = ''
    return
  }

  generateExpertReportStream(
    requestParams,
    // onProgress
    (message) => {
      loadingText.value = message
    },
    // onChunk - accumulate content in real-time
    (chunk) => {
      fullContent += chunk
      // Parse sections from accumulated content
      const parsed = parseSectionsFromText(fullContent)
      lastReportMarkdown.value = fullContent || ''
      reportSections.value = parsed
      maybeFollowReportStream()
    },
    // onDone
    (data) => {
      volunteerTable.value = data.volunteerTable || null
      if (volunteerTable.value && data.qualityGate && !volunteerTable.value.qualityGate) {
        volunteerTable.value.qualityGate = data.qualityGate
      }
      if (volunteerTable.value?.entries?.length) {
        saveVolunteerReportCheckpoint(volunteerTable.value)
      }
      if (data.content) {
        fullContent = data.content
      }
      // Final parse with complete content
      if (fullContent) {
        const finalSections = parseSectionsFromText(fullContent)
        if (finalSections.length > 0) {
          reportSections.value = finalSections
        } else if (data.sections?.length) {
          reportSections.value = data.sections
        }
      } else if (data.sections?.length) {
        reportSections.value = data.sections
      }
      hasGenerated.value = true
      loading.value = false
      loadingText.value = ''
      generationError.value = ''
      if (fullContent) clearVolunteerReportCheckpoint()
    },
    // onError
    (error) => {
      generationError.value = typeof error === 'string' ? error : (error as any)?.apiMessage || (error as any)?.message || '当前服务人数过多，请稍后再试'
      if (volunteerTable.value?.entries?.length || resumeVolunteerSnapshot.value?.entries?.length) {
        hasGenerated.value = true
        reportMode.value = 'volunteer-table'
        currentMode.value = 'volunteer-table'
        if (!volunteerTable.value && resumeVolunteerSnapshot.value) {
          volunteerTable.value = resumeVolunteerSnapshot.value
        }
      }
      showToast(generationError.value)
      loading.value = false
      loadingText.value = ''
    },
    handleAgentEvent,
  )
}

function handleAgentEvent(event: any) {
  if (!event?.type || !event?.message) return
  if (event.type === 'table_ready' && event.volunteerTable) {
    volunteerTable.value = event.volunteerTable
    if (event.qualityGate && !volunteerTable.value.qualityGate) {
      volunteerTable.value.qualityGate = event.qualityGate
    }
    hasGenerated.value = true
    reportMode.value = 'volunteer-table'
    currentMode.value = 'volunteer-table'
    saveVolunteerReportCheckpoint(volunteerTable.value)
  }
  const raw = event.payload?.raw ? String(event.payload.raw) : ''
  agentEvents.value.push({
    id: ++agentEventSeq,
    type: event.type,
    agent: event.agent || '',
    message: event.message,
    raw,
  })
  if (agentEvents.value.length > 80) {
    agentEvents.value = agentEvents.value.slice(-80)
  }
}

function volunteerOptionKey(item: any): string {
  return [
    form.province,
    form.admissionCategory || '普通类',
    form.subjectType,
    form.applicationLevel || '',
    item.batchCategory || form.batchCategory || 'regular',
    form.gender || '',
    item.collegeName,
    item.majorGroup || item.majorName || item.majors?.[0] || '',
  ].map(value => String(value || '').trim()).join('|')
}

function shouldHideReportSection(section: ReportSection): boolean {
  if (section.title === '报告说明' && reportSections.value.length > 1) return true
  if (!volunteerTable.value) return false
  return section.title.includes('志愿填报方案') ||
    section.content.includes('| 序号') ||
    section.content.includes('| 志愿序号')
}

function supplementVolunteerTable() {
  if (!volunteerTable.value || supplementLoading.value) return
  const rankNum = Number(form.rank)
  if (!rankNum || rankNum <= 0) {
    showToast('请输入有效的位次')
    return
  }

  supplementLoading.value = true
  loading.value = true
  loadingText.value = '正在补充未选志愿选项...'
  generationError.value = ''

  const analyzedRecommendations = buildVolunteerCandidatePool().map((item) => ({
    collegeName: item.collegeName,
    majorName: item.majorName,
    riskLevel: item.riskLevel,
    avgRank: item.avgRank,
    avgScore: item.avgScore,
    yearData: (item as any).yearData,
    latestYear: (item as any).latestYear,
    majorGroup: item.majorGroup,
    majorGroupName: item.majorGroupName,
    majorGroupMajors: item.majorGroupMajors,
    rawBatchName: item.rawBatchName,
    batchCategory: item.batchCategory || form.batchCategory || 'regular',
    genderRequirement: item.genderRequirement,
    admissionRemark: item.admissionRemark,
    advisoryNote: item.advisoryNote,
    heightRequirement: item.heightRequirement,
    colorVisionRequirement: item.colorVisionRequirement,
    physicalExamTip: item.physicalExamTip,
  }))

  const params: VolunteerTableSupplementParams = {
    province: form.province,
    admissionCategory: form.admissionCategory || '普通类',
    subjectType: form.subjectType,
    applicationLevel: (form.applicationLevel || '本科') as '本科' | '专科',
    batchCategory: form.batchCategory as any,
    gender: form.gender || undefined,
    heightCm: profileStore.profile.heightCm ?? null,
    hasColorBlindness: profileStore.profile.hasColorBlindness ?? null,
    hasColorWeakness: profileStore.profile.hasColorWeakness ?? null,
    medicalRestrictionNotes: profileStore.profile.medicalRestrictionNotes || null,
    rank: rankNum,
    score: form.score ? Number(form.score) : undefined,
    subjectScores: currentSubjectScores(),
    reportMode: 'volunteer-table',
    recommendations: analyzedRecommendations,
    analyzedRecommendations,
    currentVolunteerTable: volunteerTable.value,
    rejectedOptionKeys: volunteerTable.value?.completion?.rejectedOptionKeys || [],
    forceFill: currentForceFill.value || Boolean((volunteerTable.value as any)?.forceFill),
    excludeOptionKeys: [
      ...(volunteerTable.value?.completion?.analyzedOptionKeys || []),
      ...((volunteerTable.value?.entries || []).map(volunteerOptionKey)),
    ],
    preferences: buildReportPreferences(),
  }

  supplementVolunteerTableStream(
    params,
    (message) => {
      loadingText.value = message
    },
    (data) => {
      if (data.volunteerTable) {
        volunteerTable.value = data.volunteerTable
        if (data.qualityGate && !volunteerTable.value.qualityGate) {
          volunteerTable.value.qualityGate = data.qualityGate
        }
        resetReportChatSession()
        showSuccessToast(`已补充分析 ${data.supplementCount || 0} 个未选志愿选项`)
      }
      supplementLoading.value = false
      loading.value = false
      loadingText.value = ''
      generationError.value = ''
    },
    (error) => {
      generationError.value = typeof error === 'string' ? error : (error as any)?.apiMessage || (error as any)?.message || '当前服务人数过多，请稍后再试'
      showToast(generationError.value)
      supplementLoading.value = false
      loading.value = false
      loadingText.value = ''
    },
    handleAgentEvent,
  )
}

const scrollToSection = (index: number) => {
  activeSection.value = index
  const element = document.getElementById('section-' + index)
  if (element) {
    element.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

const resetForm = () => {
  hasGenerated.value = false
  reportSections.value = []
  volunteerTable.value = null
  clearVolunteerReportCheckpoint()
  currentMode.value = ''
  analysisMode.value = false
  analysisSelections.value = []
  reportContextRecommendations.value = []
  reportChatMessages.value = []
  reportChatInput.value = ''
  reportChatSessionId.value = ''
  showReportChat.value = false
  generationError.value = ''
  agentEvents.value = []
}

function resetNewReportState() {
  resetForm()
  volunteerTableId.value = null
  reportMode.value = 'selection-analysis'
  activeSection.value = 0
  expandedVolunteer.value = null
  referencedVolunteerOrder.value = null
  referencedVolunteerMajor.value = null
  showFillDialog.value = false
  showSortStrategyPopup.value = false
  currentSortStrategy.value = undefined
  currentSubSortStrategy.value = undefined
}

function applyStoredReportData(data: any) {
  form.province = data.province || ''
  form.admissionCategory = data.admissionCategory || data.volunteerTable?.admissionCategory || profileStore.profile.admissionCategory || '普通类'
  form.subjectType = data.subjectType || ''
  form.applicationLevel = data.applicationLevel || profileStore.profile.applicationLevel || '本科'
  form.batchCategory = data.batchCategory || data.volunteerTable?.batchCategory || 'regular'
  form.gender = normalizeGender(data.gender || data.volunteerTable?.gender || profileStore.profile.gender)
  form.rank = data.rank ? String(data.rank) : ''
  form.score = data.score ? String(data.score) : ''
  form.subjectScores = normalizeSubjectScores(data.subjectScores) || {}
  recommendations.value = data.recommendations || []
  selectedItems.value = data.selectedItems || []
  allItems.value = data.allItems || data.recommendations || []
  reportPreferences.value = data.preferences || {}
  analysisSelections.value = recommendations.value.slice(0, MAX_ANALYSIS_ITEMS).map((_, idx) => idx)
}

function applyProfileFallback(hasStoredData: boolean) {
  // Fallback: if subjectType or province is empty, load from profile store
  if (!form.subjectType && profileStore.profile.subjectType) {
    form.subjectType = profileStore.profile.subjectType
  }
  if (!form.province && profileStore.profile.province) {
    form.province = profileStore.profile.province
  }
  if (!form.admissionCategory) {
    form.admissionCategory = profileStore.profile.admissionCategory || '普通类'
  }
  if (!hasStoredData && profileStore.profile.applicationLevel) {
    form.applicationLevel = profileStore.profile.applicationLevel
  }
  if (!hasStoredData) {
    form.batchCategory = form.batchCategory || 'regular'
    form.gender = normalizeGender(profileStore.profile.gender || form.gender)
  }
  if (!form.rank && profileStore.profile.rank) {
    form.rank = String(profileStore.profile.rank)
  }
  if (!form.score && profileStore.profile.score) {
    form.score = String(profileStore.profile.score)
  }
  if (!normalizeSubjectScores(form.subjectScores)) {
    form.subjectScores = normalizeSubjectScores(profileStore.profile.subjectScores) || {}
  }
}

async function loadPageState() {
  const routeId = route.params.id
  if (routeId) {
    await loadSavedVolunteerTable(Number(routeId))
    return
  }

  const fromRecommend = route.name === 'ai-report' && route.query.source === 'recommend'
  const storedData = sessionStorage.getItem('aiReportData')
  let hasStoredData = false

  if (fromRecommend) {
    resetNewReportState()
    clearVolunteerReportCheckpoint()
  }

  if (storedData) {
    try {
      const data = JSON.parse(storedData)
      resetNewReportState()
      applyStoredReportData(data)
      hasStoredData = true
      // Clear one-shot navigation data so later visits cannot replay old selections.
      sessionStorage.removeItem('aiReportData')
    } catch (e) {
      console.error('解析存储数据失败:', e)
      sessionStorage.removeItem('aiReportData')
    }
  }

  applyProfileFallback(hasStoredData)
  if (!fromRecommend) {
    loadVolunteerReportCheckpoint()
  }
}

function scrollReportChatToBottom() {
  nextTick(() => {
    if (reportChatListRef.value) {
      reportChatListRef.value.scrollTop = reportChatListRef.value.scrollHeight
    }
  })
}

function toPositiveNumber(value: unknown): number | undefined {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

function pruneEmptyFields<T extends Record<string, unknown>>(payload: T): T {
  return Object.fromEntries(Object.entries(payload).filter(([, value]) => {
    if (value === undefined || value === null || value === '') return false
    if (Array.isArray(value) && value.length === 0) return false
    return true
  })) as T
}

function compactStringList(values: unknown, maxItems = 30): string[] | undefined {
  const list = uniqueStrings(values, maxItems)
  return list.length ? list : undefined
}

function chatPayloadValue(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return undefined
  if (Array.isArray(value) && value.length === 0) return undefined
  return value
}

function sanitizeChatRecommendationPayload(item: any): RecommendationParam | null {
  const collegeName = compactString(item?.collegeName, 120)
  const majorName = compactString(item?.majorName, 120)
  if (!collegeName || !majorName) return null

  const payload = pruneEmptyFields({
    collegeName,
    majorName,
    riskLevel: compactString(item.riskLevel, 20),
    avgRank: toPositiveNumber(item.avgRank),
    avgScore: toPositiveNumber(item.avgScore),
    minRank: toPositiveNumber(item.minRank),
    minScore: toPositiveNumber(item.minScore),
    admissionProbability: toPositiveNumber(item.admissionProbability),
    strictestAdmissionProbability: toPositiveNumber(item.strictestAdmissionProbability),
    majorGroup: compactString(item.majorGroup, 80),
    majorGroupName: compactString(item.majorGroupName, 120),
    majorGroupMajors: compactStringList(item.majorGroupMajors, MAX_CHAT_GROUP_MAJORS),
    majorDetails: normalizeMajorDetails(item.majorDetails, MAX_CHAT_GROUP_MAJORS),
    rawBatchName: compactString(item.rawBatchName, 100),
    batchCategory: compactString(item.batchCategory || form.batchCategory || 'regular', 20),
    genderRequirement: compactString(item.genderRequirement, 20),
    admissionRemark: compactString(item.admissionRemark, 500),
    advisoryNote: compactString(item.advisoryNote, 240),
    heightRequirement: compactString(item.heightRequirement, 240),
    colorVisionRequirement: compactString(item.colorVisionRequirement, 240),
    physicalExamTip: compactString(item.physicalExamTip, 240),
    genderFitEvidence: item.genderFitEvidence && typeof item.genderFitEvidence === 'object' && !Array.isArray(item.genderFitEvidence)
      ? item.genderFitEvidence
      : undefined,
    majorDesc: compactString(item.majorDesc, 300),
    majorCategory: compactString(item.majorCategory, 80),
    majorDegree: compactString(item.majorDegree, 80),
    averageSalary: toPositiveNumber(item.averageSalary),
    employmentRate: toPositiveNumber(item.employmentRate),
    postgradRate: toPositiveNumber(item.postgradRate),
    collegeDesc: compactString(item.collegeDesc, 300),
    collegeCity: compactString(item.collegeCity, 40),
    collegeLevel: compactString(item.collegeLevel, 40),
    collegeNature: compactString(item.collegeNature, 40),
    is985: typeof item.is985 === 'boolean' ? item.is985 : undefined,
    is211: typeof item.is211 === 'boolean' ? item.is211 : undefined,
    isDoubleFirstClass: typeof item.isDoubleFirstClass === 'boolean' ? item.isDoubleFirstClass : undefined,
    selectionBasis: chatPayloadValue(item.selectionBasis),
    decision: compactString(item.decision, 500),
    riskWarnings: compactStringList(item.riskWarnings, 12),
    source: compactString(item.source, 80),
    refillSource: compactString(item.refillSource, 80),
    refillReason: compactString(item.refillReason, 300),
    relaxationUsed: compactString(item.relaxationUsed, 500),
    refillWarning: compactString(item.refillWarning, 500),
    selectedByUser: typeof item.selectedByUser === 'boolean' ? item.selectedByUser : undefined,
  })

  return payload as RecommendationParam
}

function buildUserContextPayload() {
  const ps = profileStore.profile
  return {
    province: form.province || ps.province || '',
    admissionCategory: form.admissionCategory || ps.admissionCategory || '普通类',
    subjectType: form.subjectType || ps.subjectType || '',
    applicationLevel: form.applicationLevel || ps.applicationLevel || '本科',
    batchCategory: form.batchCategory || 'regular',
    gender: form.gender || ps.gender || undefined,
    rank: toPositiveNumber(form.rank) ?? toPositiveNumber(ps.rank),
    score: toPositiveNumber(form.score) ?? toPositiveNumber(ps.score),
    subjectScores: currentSubjectScores(),
    heightCm: ps.heightCm ?? null,
    hasColorBlindness: ps.hasColorBlindness ?? null,
    hasColorWeakness: ps.hasColorWeakness ?? null,
    medicalRestrictionNotes: ps.medicalRestrictionNotes || null,
    familyCondition: ps.familyCondition && ps.familyCondition !== '不限' ? ps.familyCondition : undefined,
    targetMajors: ps.targetMajors?.length ? ps.targetMajors : undefined,
    regionPreference: ps.regionPreference?.length ? ps.regionPreference : undefined,
    reportMode: reportMode.value,
    volunteerTableSummary: volunteerTable.value?.summary || undefined,
  }
}

function buildUserContextText(): string {
  const context = buildUserContextPayload()
  const lines = [
    '## 当前考生信息',
    `- 省份：${context.province || '未填写'}`,
    `- 报考类别：${context.admissionCategory || '普通类'}`,
    `- 科类：${context.subjectType || '未填写'}`,
    `- 报考层次：${context.applicationLevel || '本科'}`,
    `- 批次类型：${context.batchCategory || 'regular'}`,
    `- 性别：${context.gender || '未填写'}`,
    `- 身高：${context.heightCm ? `${context.heightCm}cm` : '未填写，默认满足身高要求'}`,
    `- 色觉：${context.hasColorBlindness ? '色盲' : context.hasColorWeakness ? '色弱' : '未填写，默认满足色觉要求'}`,
    `- 其他体检备注：${context.medicalRestrictionNotes || '未填写，默认满足常规体检要求'}`,
    `- 位次：${context.rank ?? '未填写'}`,
    `- 分数：${context.score ?? '未填写'}`,
  ]
  if (context.subjectScores && Object.keys(context.subjectScores).length) {
    lines.push(`- 各科成绩：${Object.entries(context.subjectScores).map(([subject, score]) => `${subject}${score}分`).join('、')}`)
  }
  if (context.familyCondition) lines.push(`- 家庭条件：${context.familyCondition}`)
  if (context.targetMajors?.length) lines.push(`- 目标专业：${context.targetMajors.join('、')}`)
  if (context.regionPreference?.length) lines.push(`- 地域偏好：${context.regionPreference.join('、')}`)
  return lines.join('\n')
}

function clipChatText(value: unknown, maxLength: number): string {
  const text = String(value || '').trim()
  if (!text) return ''
  return text.length > maxLength ? `${text.slice(0, maxLength)}\n...` : text
}

function clipChatLine(value: unknown, maxLength: number): string {
  return clipChatText(value, maxLength).replace(/\s+/g, ' ').trim()
}

function summarizeChatList(items: string[] | undefined, maxItems: number): string {
  const list = (items || []).filter(Boolean)
  if (list.length <= maxItems) return list.join('、')
  return `${list.slice(0, maxItems).join('、')}等${list.length}个`
}

function formatChatMetadataValue(value: unknown, maxLength = MAX_CHAT_TEXT_CHARS): string {
  if (value === undefined || value === null || value === '') return ''
  if (Array.isArray(value)) return clipChatLine(value.filter(Boolean).join('、'), maxLength)
  if (typeof value === 'object') {
    const text = Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}:${Array.isArray(item) ? item.filter(Boolean).join('、') : String(item ?? '')}`)
      .filter(item => !item.endsWith(':'))
      .join('；')
    return clipChatLine(text, maxLength)
  }
  return clipChatLine(value, maxLength)
}

function buildEntryMetadataLines(entry: any): string[] {
  return [
    entry?.decision ? `- 入表决策：${entry.decision}` : '',
    entry?.source ? `- 入表来源：${entry.source}` : '',
    typeof entry?.selectedByUser === 'boolean' ? `- 是否用户手选：${entry.selectedByUser ? '是' : '否'}` : '',
    entry?.selectionBasis ? `- 入表依据：${formatChatMetadataValue(entry.selectionBasis, 260)}` : '',
    Array.isArray(entry?.riskWarnings) && entry.riskWarnings.length ? `- 风险提示：${entry.riskWarnings.join('；')}` : '',
    entry?.refillReason ? `- 补位原因：${entry.refillReason}` : '',
    entry?.relaxationUsed ? `- 补位放宽项：${entry.relaxationUsed}` : '',
    entry?.refillWarning ? `- 补位复核提示：${entry.refillWarning}` : '',
    entry?.refillSource ? `- 补位来源：${entry.refillSource}` : '',
  ].filter(Boolean)
}

function buildEntryMetadataPieces(entry: any): string[] {
  return [
    entry?.decision ? `decision=${entry.decision}` : '',
    entry?.source ? `source=${entry.source}` : '',
    entry?.selectionBasis ? `selectionBasis=${formatChatMetadataValue(entry.selectionBasis, 180)}` : '',
    Array.isArray(entry?.riskWarnings) && entry.riskWarnings.length ? `riskWarnings=${entry.riskWarnings.slice(0, 4).join('、')}` : '',
    entry?.refillReason ? `refillReason=${entry.refillReason}` : '',
    entry?.relaxationUsed ? `relaxationUsed=${entry.relaxationUsed}` : '',
    entry?.refillWarning ? `refillWarning=${entry.refillWarning}` : '',
    entry?.refillSource ? `refillSource=${entry.refillSource}` : '',
  ].filter(Boolean)
}

function entryMetadataPayload(entry: any): Record<string, unknown> {
  return {
    source: entry?.source,
    selectionBasis: entry?.selectionBasis,
    decision: entry?.decision,
    riskWarnings: Array.isArray(entry?.riskWarnings) ? entry.riskWarnings : undefined,
    selectedByUser: typeof entry?.selectedByUser === 'boolean' ? entry.selectedByUser : undefined,
    refillSource: entry?.refillSource,
    refillReason: entry?.refillReason,
    relaxationUsed: entry?.relaxationUsed,
    refillWarning: entry?.refillWarning,
  }
}

function formatRecommendationContext(item: RecommendationItem, index: number): string {
  const labels = [
    item.is985 ? '985' : '',
    item.is211 ? '211' : '',
    item.isDoubleFirstClass ? '双一流' : '',
    item.collegeLevel || '',
    item.collegeNature || '',
  ].filter(Boolean).join('、') || '无特殊标签'

  const lines = [
    `### 选项 ${index + 1}：${item.collegeName} — ${item.majorName}`,
    `- 风险层级：${item.riskLevel || '未标注'}`,
    item.avgScore ? `- 参考分数：${item.avgScore}` : '',
    item.avgRank ? `- 参考位次：${item.avgRank}` : '',
    item.minScore ? `- 最低分数：${item.minScore}` : '',
    item.minRank ? `- 最低位次：${item.minRank}` : '',
    item.admissionProbability !== undefined ? `- 综合上岸率：${item.admissionProbability}%` : '',
    item.strictestAdmissionProbability !== undefined ? `- 最严年概率：${item.strictestAdmissionProbability}%` : '',
    item.matchScore !== undefined ? `- 匹配度：${item.matchScore}` : '',
    item.collegeCity ? `- 城市：${item.collegeCity}` : '',
    `- 院校标签：${labels}`,
    item.majorGroup ? `- 专业组：${item.majorGroup}${item.majorGroupName ? `（${item.majorGroupName}）` : ''}` : '',
    item.majorGroupMajors?.length ? `- 同组全部专业：${summarizeChatList(item.majorGroupMajors, MAX_CHAT_GROUP_MAJORS)}` : '',
    item.advisoryNote ? `- 建议提示：${clipChatLine(item.advisoryNote, MAX_CHAT_TEXT_CHARS)}` : '',
    item.heightRequirement ? `- 身高/体格：${clipChatLine(item.heightRequirement, MAX_CHAT_TEXT_CHARS)}` : '',
    item.colorVisionRequirement ? `- 色觉要求：${clipChatLine(item.colorVisionRequirement, MAX_CHAT_TEXT_CHARS)}` : '',
    item.physicalExamTip ? `- 体检提示：${clipChatLine(item.physicalExamTip, MAX_CHAT_TEXT_CHARS)}` : '',
    item.admissionRemark ? `- 原始备注：${clipChatLine(item.admissionRemark, MAX_CHAT_TEXT_CHARS)}` : '',
    item.majorCategory ? `- 专业类：${item.majorCategory}` : '',
    item.majorDegree ? `- 学位类型：${item.majorDegree}` : '',
    item.employmentRate ? `- 就业率：${item.employmentRate}%` : '',
    item.averageSalary ? `- 平均薪资：${item.averageSalary}元/月` : '',
    item.postgradRate ? `- 保研率：${item.postgradRate}%` : '',
    item.collegeDesc ? `- 院校简介：${clipChatLine(item.collegeDesc, MAX_CHAT_TEXT_CHARS)}` : '',
    item.majorDesc ? `- 专业简介：${clipChatLine(item.majorDesc, MAX_CHAT_TEXT_CHARS)}` : '',
    ...buildEntryMetadataLines(item),
  ].filter(line => line !== '')

  return lines.join('\n')
}

function getChatRecommendationSource(): RecommendationItem[] {
  if (reportMode.value === 'volunteer-table' && volunteerTable.value?.entries?.length) {
    return volunteerTable.value.entries
      .slice(0, MAX_CHAT_RECOMMENDATIONS)
      .map((entry: any) => ({
        collegeName: entry.collegeName,
        collegeCity: entry.collegeCity,
        collegeLevel: entry.collegeLevel,
        collegeNature: entry.collegeNature,
        is985: Boolean(entry.is985),
        is211: Boolean(entry.is211),
        isDoubleFirstClass: Boolean(entry.isDoubleFirstClass),
        majorName: Array.isArray(entry.majors) ? (entry.majors[0] || entry.groupName || entry.majorGroup || '') : '',
        majorCategory: entryMajorCategory(entry),
        majorDegree: entryMajorDegree(entry),
        avgRank: entry.avgRank || 0,
        avgScore: entry.avgScore || 0,
        admissionProbability: entry.admissionProbability,
        strictestAdmissionProbability: entry.strictestAdmissionProbability,
        yearCount: 0,
        latestYear: 0,
        riskLevel: entry.type || '稳',
        majorGroup: entry.majorGroup,
        majorGroupName: entry.groupName,
        majorGroupMajors: entry.allGroupMajors || entry.majors || [],
        majorDetails: entryMajorDetails(entry),
        rawBatchName: entry.rawBatchName,
        batchCategory: entry.batchCategory || form.batchCategory || 'regular',
        genderRequirement: entry.genderRequirement,
        admissionRemark: entry.admissionRemark,
        advisoryNote: entry.advisoryNote,
        heightRequirement: entry.heightRequirement,
        colorVisionRequirement: entry.colorVisionRequirement,
        physicalExamTip: entry.physicalExamTip,
        postgradRate: entry.postgradRate,
        collegeDesc: entry.collegeDesc,
        majorDesc: entryMajorDesc(entry),
        averageSalary: entryAverageSalary(entry),
        employmentRate: entryEmploymentRate(entry),
        ...entryMetadataPayload(entry),
      }))
      .filter((item: any) => item.collegeName && item.majorName)
  }
  return reportContextRecommendations.value.length > 0
    ? reportContextRecommendations.value
    : recommendations.value
}

function buildVolunteerTableContext(): string {
  if (!volunteerTable.value) return ''
  const entries = (volunteerTable.value.entries || []) as any[]
  const entryLines = entries.slice(0, MAX_CHAT_TABLE_ENTRIES).map((entry) => {
    const pieces = [
      `${entry.order}. [${entry.type}] ${entry.collegeName}`,
      entry.majorGroup ? `专业组${entry.majorGroup}` : '',
      entry.groupName || '',
      `专业：${summarizeChatList(entry.majors, 8) || '未填'}`,
      entry.avgScore ? `参考分${entry.avgScore}` : '',
      entry.avgRank ? `参考位次${entry.avgRank}` : '',
      entry.admissionProbability ? `综合上岸率${entry.admissionProbability}%` : '',
      entry.strictestAdmissionProbability ? `最严年${entry.strictestAdmissionProbability}%` : '',
      entry.advisoryNote ? `建议提示${entry.advisoryNote}` : '',
      entry.heightRequirement ? `身高${entry.heightRequirement}` : '',
      entry.colorVisionRequirement ? `色觉${entry.colorVisionRequirement}` : '',
      entry.physicalExamTip ? `体检${entry.physicalExamTip}` : '',
      ...buildEntryMetadataPieces(entry),
    ].filter(Boolean)
    return pieces.join('；')
  })

  return [
    '## 当前志愿表摘要',
    volunteerTable.value.manualEdited ? '- 人工修改状态：已人工修改，旧质量结论不可直接沿用；回答时需按当前表重新看风险。' : '',
    volunteerTable.value.qualityGate ? `- 质量门禁：${volunteerTable.value.qualityGate.readiness}；${volunteerTable.value.qualityGate.confidenceSummary || ''}` : '',
    volunteerTable.value.qualityGate?.blockingIssues?.length ? `- 阻断级问题：${volunteerTable.value.qualityGate.blockingIssues.map((issue: any) => issue.message).slice(0, 6).join('；')}` : '',
    volunteerTable.value.qualityGate?.warningIssues?.length ? `- 提示级风险：${volunteerTable.value.qualityGate.warningIssues.map((issue: any) => issue.message).slice(0, 6).join('；')}` : '',
    volunteerTable.value.policy?.mode ? `- 志愿模式：${volunteerTable.value.policy.mode}` : '',
    volunteerTable.value.policy?.volunteers ? `- 计划志愿数：${volunteerTable.value.policy.volunteers}` : '',
    volunteerTable.value.allocation ? `- 分配：冲${volunteerTable.value.allocation.rush ?? 0}、稳${volunteerTable.value.allocation.stable ?? 0}、保${volunteerTable.value.allocation.safe ?? 0}` : '',
    volunteerTable.value.summary ? `- 填报策略：${volunteerTable.value.summary}` : '',
    volunteerTable.value.warnings?.length ? `- 风险提示：${volunteerTable.value.warnings.join('；')}` : '',
    '',
    '### 志愿列表摘要',
    ...entryLines,
    entries.length > MAX_CHAT_TABLE_ENTRIES ? `- 其余${entries.length - MAX_CHAT_TABLE_ENTRIES}条志愿已省略。` : '',
  ].filter(line => line !== '').join('\n')
}

function findVolunteerEntryByOrder(order?: number | null): any | null {
  if (!order || !volunteerTable.value?.entries?.length) return null
  return volunteerTable.value.entries.find((entry: any) => entry.order === order) || null
}

function getReferencedVolunteerEntry(): any | null {
  return findVolunteerEntryByOrder(referencedVolunteerOrder.value)
}

function getReferencedMajorEntry(): any | null {
  return findVolunteerEntryByOrder(referencedVolunteerMajor.value?.entryOrder)
}

function buildReferencedVolunteerContext(): string {
  if (referencedVolunteerMajor.value) {
    return buildReferencedMajorContext()
  }

  const entry = getReferencedVolunteerEntry()
  if (!entry) return ''

  const labels = [
    entry.is985 ? '985' : '',
    entry.is211 ? '211' : '',
    entry.isDoubleFirstClass ? '双一流' : '',
    entry.collegeNature || '',
    entry.collegeLevel || '',
  ].filter(Boolean).join('、') || '无特殊标签'

  return [
    '## 当前重点引用的志愿详情',
    `- 志愿序号：第${entry.order}志愿`,
    `- 风险层级：${entry.type || '未标注'}`,
    `- 院校：${entry.collegeName || '未填'}`,
    `- 院校标签：${labels}`,
    entry.collegeCity ? `- 城市：${entry.collegeCity}` : '',
    entry.majorGroup ? `- 专业组：${entry.majorGroup}${entry.groupName ? `（${entry.groupName}）` : ''}` : '',
    `- 填报专业：${summarizeChatList(entry.majors, 8) || '未填'}`,
    entry.allGroupMajors?.length ? `- 同组全部专业：${summarizeChatList(entry.allGroupMajors, MAX_CHAT_GROUP_MAJORS)}` : '',
    entry.advisoryNote ? `- 建议提示：${clipChatLine(entry.advisoryNote, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.heightRequirement ? `- 身高/体格：${clipChatLine(entry.heightRequirement, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.colorVisionRequirement ? `- 色觉要求：${clipChatLine(entry.colorVisionRequirement, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.physicalExamTip ? `- 体检提示：${clipChatLine(entry.physicalExamTip, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.admissionRemark ? `- 原始备注：${clipChatLine(entry.admissionRemark, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.adjustment === true ? '- 是否服从调剂：建议服从调剂' : '',
    entry.adjustment === false ? '- 是否服从调剂：可不服从调剂' : '',
    entry.avgScore ? `- 参考分数：${entry.avgScore}` : '',
    entry.avgRank ? `- 参考位次：${entry.avgRank}` : '',
    entry.admissionProbability ? `- 综合上岸率：${entry.admissionProbability}%` : '',
    entry.strictestAdmissionProbability ? `- 最严年概率：${entry.strictestAdmissionProbability}%` : '',
    entryMajorCategory(entry) ? `- 专业类：${entryMajorCategory(entry)}` : '',
    entryMajorDegree(entry) ? `- 学位类型：${entryMajorDegree(entry)}` : '',
    entryEmploymentRate(entry) ? `- 就业率：${entryEmploymentRate(entry)}%` : '',
    entryAverageSalary(entry) ? `- 平均薪资：${entryAverageSalary(entry)}元/月` : '',
    entry.postgradRate ? `- 保研率：${entry.postgradRate}%` : '',
    entry.collegeDesc ? `- 院校简介：${clipChatLine(entry.collegeDesc, MAX_CHAT_TEXT_CHARS)}` : '',
    entryMajorDesc(entry) ? `- 专业简介：${clipChatLine(entryMajorDesc(entry), MAX_CHAT_TEXT_CHARS)}` : '',
    ...buildEntryMetadataLines(entry),
  ].filter(Boolean).join('\n')
}

function buildReferencedMajorContext(): string {
  const entry = getReferencedMajorEntry()
  const majorName = referencedVolunteerMajor.value?.majorName
  if (!entry || !majorName) return ''

  const isFilledMajor = (entry.majors || []).includes(majorName)
  return [
    '## 当前重点引用的专业组专业',
    `- 所属志愿：第${entry.order}志愿`,
    `- 风险层级：${entry.type || '未标注'}`,
    `- 院校：${entry.collegeName || '未填'}`,
    entry.majorGroup ? `- 专业组：${entry.majorGroup}${entry.groupName ? `（${entry.groupName}）` : ''}` : '',
    `- 引用专业：${majorName}`,
    `- 专业来源：${isFilledMajor ? '已填报专业' : '专业组内专业'}`,
    entry.allGroupMajors?.length ? `- 同组全部专业：${summarizeChatList(entry.allGroupMajors, MAX_CHAT_GROUP_MAJORS)}` : '',
    entry.advisoryNote ? `- 建议提示：${clipChatLine(entry.advisoryNote, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.heightRequirement ? `- 身高/体格：${clipChatLine(entry.heightRequirement, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.colorVisionRequirement ? `- 色觉要求：${clipChatLine(entry.colorVisionRequirement, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.physicalExamTip ? `- 体检提示：${clipChatLine(entry.physicalExamTip, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.admissionRemark ? `- 原始备注：${clipChatLine(entry.admissionRemark, MAX_CHAT_TEXT_CHARS)}` : '',
    entry.adjustment === true ? '- 是否服从调剂：建议服从调剂' : '',
    entry.adjustment === false ? '- 是否服从调剂：可不服从调剂' : '',
    entry.avgScore ? `- 参考分数：${entry.avgScore}` : '',
    entry.avgRank ? `- 参考位次：${entry.avgRank}` : '',
    entry.admissionProbability ? `- 综合上岸率：${entry.admissionProbability}%` : '',
    entry.strictestAdmissionProbability ? `- 最严年概率：${entry.strictestAdmissionProbability}%` : '',
    entryMajorCategory(entry, majorName) ? `- 专业类：${entryMajorCategory(entry, majorName)}` : '',
    entryMajorDegree(entry, majorName) ? `- 学位类型：${entryMajorDegree(entry, majorName)}` : '',
    entryEmploymentRate(entry, majorName) ? `- 就业率：${entryEmploymentRate(entry, majorName)}%` : '',
    entryAverageSalary(entry, majorName) ? `- 平均薪资：${entryAverageSalary(entry, majorName)}元/月` : '',
    entry.postgradRate ? `- 保研率：${entry.postgradRate}%` : '',
    entry.collegeDesc ? `- 院校简介：${clipChatLine(entry.collegeDesc, MAX_CHAT_TEXT_CHARS)}` : '',
    entryMajorDesc(entry, majorName) ? `- 专业简介：${clipChatLine(entryMajorDesc(entry, majorName), MAX_CHAT_TEXT_CHARS)}` : '',
    ...buildEntryMetadataLines(entry),
  ].filter(Boolean).join('\n')
}

function recommendationFromVolunteerEntry(entry: any, majorOverride?: string): RecommendationParam | null {
  if (!entry?.collegeName) return null
  const majorName = majorOverride || entry.majors?.[0] || entry.groupName || entry.majorGroup || ''
  if (!majorName) return null
  return {
    collegeName: entry.collegeName,
    majorName,
    riskLevel: entry.type,
    avgRank: toPositiveNumber(entry.avgRank),
    avgScore: toPositiveNumber(entry.avgScore),
    majorGroup: entry.majorGroup,
    majorGroupName: entry.groupName,
    majorGroupMajors: (entry.allGroupMajors || entry.majors || []).filter(Boolean).slice(0, MAX_CHAT_GROUP_MAJORS),
    rawBatchName: entry.rawBatchName,
    batchCategory: entry.batchCategory || form.batchCategory || 'regular',
    genderRequirement: entry.genderRequirement,
    admissionRemark: entry.admissionRemark,
    advisoryNote: entry.advisoryNote,
    heightRequirement: entry.heightRequirement,
    colorVisionRequirement: entry.colorVisionRequirement,
    physicalExamTip: entry.physicalExamTip,
    majorDetails: entryMajorDetails(entry)?.slice(0, MAX_CHAT_GROUP_MAJORS),
    majorDesc: entryMajorDesc(entry, majorName),
    majorCategory: entryMajorCategory(entry, majorName),
    majorDegree: entryMajorDegree(entry, majorName),
    averageSalary: entryAverageSalary(entry, majorName),
    employmentRate: entryEmploymentRate(entry, majorName),
    ...entryMetadataPayload(entry),
  }
}

function buildReportContextForChat(): string {
  const selectedRecommendations = reportMode.value === 'volunteer-table'
    ? []
    : getChatRecommendationSource().slice(0, MAX_CHAT_RECOMMENDATIONS)
  const recommendationContext = selectedRecommendations.length > 0
    ? [
        `## 当前重点参考的院校专业（最多${MAX_CHAT_RECOMMENDATIONS}个）`,
        ...selectedRecommendations.map(formatRecommendationContext),
      ].join('\n\n')
    : ''

  return [
    buildUserContextText(),
    `## 当前报告模式\n- ${reportMode.value === 'volunteer-table' ? '一键生成志愿表' : '专业对比分析'}`,
    buildReferencedVolunteerContext(),
    recommendationContext,
    buildVolunteerTableContext(),
  ].filter(Boolean).join('\n\n')
}

function buildChatRecommendationPayload(): RecommendationParam[] | undefined {
  const referencedEntry = getReferencedVolunteerEntry()
  const referencedMajorEntry = getReferencedMajorEntry()
  const referenced = referencedVolunteerMajor.value && referencedMajorEntry
    ? recommendationFromVolunteerEntry(referencedMajorEntry, referencedVolunteerMajor.value.majorName)
    : referencedEntry ? recommendationFromVolunteerEntry(referencedEntry) : null
  const source = referenced ? [referenced] : getChatRecommendationSource().slice(0, MAX_CHAT_RECOMMENDATIONS)

  const payload = source
    .map(sanitizeChatRecommendationPayload)
    .filter((item): item is RecommendationParam => Boolean(item))

  return payload.length ? payload : undefined
}

function openReportChat() {
  showReportChat.value = true
  scrollReportChatToBottom()
}

function regenerateFromChat() {
  showReportChat.value = false
  resetForm()
}

async function sendReportChatMessage(text?: string) {
  const message = text || reportChatInput.value.trim()
  if (!message || reportChatLoading.value) return

  reportChatMessages.value.push({ role: 'user', content: message })
  const assistantIndex = reportChatMessages.value.length
  reportChatMessages.value.push({
    role: 'assistant' as const,
    content: '',
    suggestions: [] as string[],
  })
  const getAssistantMessage = () => reportChatMessages.value[assistantIndex]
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
  reportChatInput.value = ''
  scrollReportChatToBottom()

  reportChatLoading.value = true
  let streamFinished = false
  let streamHadContent = false
  let fallbackStarted = false
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined
  const requestPayload = {
    message,
    sessionId: reportChatSessionId.value || undefined,
    context: buildUserContextPayload(),
    reportContent: buildReportContextForChat(),
    recommendations: buildChatRecommendationPayload(),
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
    reportChatLoading.value = false
    scrollReportChatToBottom()
  }
  const runFallbackChat = async (sourceError?: unknown) => {
    if (fallbackStarted) return
    fallbackStarted = true
    clearFallbackTimer()
    try {
      const result = await expertChat(requestPayload)
      streamFinished = true
      if (!reportChatSessionId.value && result.sessionId) {
        reportChatSessionId.value = result.sessionId
      }
      setAssistantMessage(result.reply || getAssistantMessage()?.content || '', result.suggestions || [])
      reportChatLoading.value = false
      scrollReportChatToBottom()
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
      scrollReportChatToBottom()
    },
    (result) => {
      streamFinished = true
      clearFallbackTimer()
      if (!reportChatSessionId.value && result.sessionId) {
        reportChatSessionId.value = result.sessionId
      }
      if (!assistantHasContent() && !result.reply) {
        void runFallbackChat()
        return
      }
      setAssistantMessage(result.reply || getAssistantMessage()?.content || '', result.suggestions || [])
      reportChatLoading.value = false
      scrollReportChatToBottom()
    },
    (error) => {
      streamFinished = true
      clearFallbackTimer()
      if (!isScoreProfileAccessError(error) && !streamHadContent && !assistantHasContent()) {
        void runFallbackChat(error)
        return
      }
      if (streamHadContent && assistantHasContent()) {
        reportChatLoading.value = false
        scrollReportChatToBottom()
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
      scrollReportChatToBottom()
    },
  )

  fallbackTimer = setTimeout(() => {
    if (!streamFinished && reportChatLoading.value && !streamHadContent) {
      streamController.abort()
      void runFallbackChat()
    }
  }, 20000)
}

// 加载已保存的志愿表
async function loadSavedVolunteerTable(id: number) {
  try {
    const data = await getVolunteerTable(id)
    form.province = data.province || ''
    form.admissionCategory = data.admissionCategory || data.volunteerTable?.admissionCategory || profileStore.profile.admissionCategory || '普通类'
    form.subjectType = data.subjectType || ''
    form.applicationLevel = data.applicationLevel || profileStore.profile.applicationLevel || '本科'
    form.batchCategory = data.batchCategory || data.volunteerTable?.batchCategory || 'regular'
    form.gender = normalizeGender(data.gender || data.volunteerTable?.gender || profileStore.profile.gender)
    form.rank = data.rank ? String(data.rank) : ''
    form.score = data.score ? String(data.score) : ''
    form.subjectScores = normalizeSubjectScores(data.subjectScores || data.volunteerTable?.subjectScores) || {}
    volunteerTable.value = data.volunteerTable
    volunteerTableId.value = id
    hasGenerated.value = true
    currentMode.value = 'volunteer-table'
    reportMode.value = 'volunteer-table'
    // 恢复 AI 报告快照
    if (data.reportSections?.length) {
      reportSections.value = data.reportSections
      lastReportMarkdown.value = data.reportMarkdown || ''
      hasGenerated.value = true
    }
    // 检测志愿表是否被人工修改过
    if (data.reportSnapshotSavedAt && data.volunteerTable?.manualEdited) {
      showToast({ message: '当前 AI 报告可能不是基于最新志愿表生成，仅供参考。', duration: 4000 })
    }
  } catch (err: unknown) {
    showFailToast(getRequestErrorMessage(err, '加载志愿表失败'))
  }
}

onMounted(() => {
  window.addEventListener('scroll', updateReportStreamFollowState, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', updateReportStreamFollowState)
})

// KeepAlive triggers both mount and activation. Consume the one-shot candidate pool only once.
watch(
  () => route.fullPath,
  async (path, _old, onCleanup) => {
    if (route.name !== 'ai-report' && route.name !== 'volunteer-table-detail') return
    let stale = false
    onCleanup(() => { stale = true })
    await userStore.fetchProfile()
    if (!stale && route.fullPath === path) await loadPageState()
  },
  { immediate: true },
)
</script>

<style scoped>
.report-page {
  min-height: 100vh;
  background: #f0f2f5;
  padding-bottom: 80px;
}

/* ============ 顶部渐变英雄区 ============ */
.hero-section {
  position: relative;
  overflow: hidden;
}
.hero-bg {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 200px;
  background: linear-gradient(135deg, #4f6ef7 0%, #6c5ce7 50%, #a29bfe 100%);
  border-radius: 0 0 24px 24px;
}
.hero-nav {
  position: relative;
  z-index: 2;
  background: transparent !important;
  --van-nav-bar-title-text-color: #fff;
  --van-nav-bar-icon-color: #fff;
  --van-nav-bar-arrow-size: 18px;
}
:deep(.hero-nav) {
  background: transparent !important;
}
:deep(.hero-nav .van-nav-bar__title) {
  color: #fff !important;
  font-weight: 600;
}
:deep(.hero-nav .van-icon-arrow-left) {
  color: #fff !important;
}
.hero-content {
  position: relative;
  z-index: 2;
  text-align: center;
  padding: 12px 20px 28px;
}
.hero-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(8px);
  margin-bottom: 12px;
}
.hero-title {
  font-size: 20px;
  font-weight: 700;
  color: #fff;
  letter-spacing: 0.5px;
}
.hero-subtitle {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.8);
  margin-top: 6px;
  letter-spacing: 0.3px;
}

/* ============ 考生信息卡片 ============ */
.info-card {
  margin: -12px 16px 0;
  position: relative;
  z-index: 3;
  background: #fff;
  border-radius: 16px;
  padding: 16px;
  box-shadow: 0 4px 20px rgba(79, 110, 247, 0.12);
}
.info-card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.info-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: #eef1fe;
  display: flex;
  align-items: center;
  justify-content: center;
}
.info-label {
  font-size: 13px;
  font-weight: 600;
  color: #333;
}
.info-card-body {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.info-left {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
}
.info-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  color: #555;
  background: #f5f7fa;
  padding: 4px 10px;
  border-radius: 20px;
  width: fit-content;
}
.info-right {
  text-align: right;
  padding-left: 16px;
}
.rank-number {
  font-size: 28px;
  font-weight: 800;
  background: linear-gradient(135deg, #4f6ef7, #6c5ce7);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  line-height: 1.2;
}
.rank-label {
  font-size: 11px;
  color: #999;
  margin-top: 2px;
}
.info-badge {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  padding: 8px 12px;
  background: #f0f5ff;
  border-radius: 10px;
  font-size: 12px;
  color: #4f6ef7;
}

/* ============ 生成志愿表确认弹窗 ============ */
:global(.generate-confirm-dialog) {
  width: min(92vw, 430px);
  overflow: hidden;
  border-radius: 22px;
  background: #fbfcff;
}

:global(.generate-confirm-dialog .van-dialog__content) {
  padding: 0;
}

:global(.generate-confirm-dialog .van-dialog__footer) {
  display: grid;
  grid-template-columns: 0.78fr 1fr;
  gap: 10px;
  padding: 14px 18px 18px;
  background: #fbfcff;
  border-top: 0;
}

:global(.generate-confirm-dialog .van-dialog__footer::after) {
  display: none;
}

:global(.generate-confirm-dialog .van-dialog__cancel),
:global(.generate-confirm-dialog .van-dialog__confirm) {
  height: 44px;
  border-radius: 999px;
  font-size: 15px;
  font-weight: 750;
}

:global(.generate-confirm-dialog .van-dialog__cancel) {
  color: #475569;
  background: #eef2f7;
}

:global(.generate-confirm-dialog .van-dialog__confirm) {
  color: #fff;
  background: linear-gradient(135deg, #2454d6 0%, #4f6ef7 100%);
  box-shadow: 0 10px 22px rgba(36, 84, 214, 0.22);
}

.generate-confirm-content {
  padding: 20px 18px 2px;
}

.confirm-hero {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
  padding-bottom: 16px;
}

.confirm-hero-icon {
  display: grid;
  width: 48px;
  height: 48px;
  place-items: center;
  color: #fff;
  background: linear-gradient(135deg, #172033 0%, #2454d6 100%);
  border-radius: 16px;
  box-shadow: 0 10px 22px rgba(23, 32, 51, 0.18);
}

.confirm-title {
  color: #172033;
  font-size: 18px;
  font-weight: 850;
  line-height: 1.3;
}

.confirm-subtitle {
  margin-top: 4px;
  color: #64748b;
  font-size: 13px;
  line-height: 1.5;
}

.confirm-source-card {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
  padding: 11px 12px;
  background: #eef3ff;
  border: 1px solid rgba(36, 84, 214, 0.12);
  border-radius: 14px;
}

.confirm-source-card span {
  color: #64748b;
  font-size: 12px;
  font-weight: 700;
}

.confirm-source-card strong {
  color: #1d3f9f;
  font-size: 13px;
  font-weight: 800;
  text-align: right;
}

.confirm-field + .confirm-field {
  margin-top: 16px;
}

.confirm-force-row {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  margin-top: 14px;
  padding: 11px 12px;
  background: #fff8ed;
  border: 1px solid rgba(245, 158, 11, 0.22);
  border-radius: 12px;
}

.confirm-force-row .confirm-hint {
  margin-top: 3px;
  white-space: normal;
}

.confirm-label,
.confirm-label-row {
  color: #172033;
  font-size: 14px;
  font-weight: 800;
  line-height: 1.4;
}

.confirm-label-row {
  display: flex;
  gap: 8px;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 8px;
}

.confirm-hint {
  color: #94a3b8;
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.confirm-strategy-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 8px;
}

.confirm-strategy-option {
  display: grid;
  min-width: 0;
  min-height: 96px;
  padding: 12px;
  text-align: left;
  background: #fff;
  border: 1px solid #dce4ef;
  border-radius: 16px;
  cursor: pointer;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease;
}

.confirm-strategy-option:active {
  transform: scale(0.98);
}

.confirm-strategy-option.active {
  background: #f5f8ff;
  border-color: #2454d6;
  box-shadow: 0 0 0 3px rgba(36, 84, 214, 0.1);
}

.confirm-strategy-option .van-icon {
  color: #2454d6;
}

.confirm-strategy-option span {
  margin-top: 8px;
  color: #172033;
  font-size: 14px;
  font-weight: 850;
  line-height: 1.35;
}

.confirm-strategy-option em {
  margin-top: 3px;
  color: #64748b;
  font-size: 12px;
  font-style: normal;
  line-height: 1.45;
}

.confirm-requirements-field {
  overflow: hidden;
  padding: 0;
  background: #fff;
  border: 1px solid #dce4ef;
  border-radius: 16px;
}

:deep(.confirm-requirements-field .van-field__control) {
  min-height: 88px;
  padding: 13px 14px 2px;
  color: #172033;
  font-size: 14px;
  line-height: 1.6;
}

:deep(.confirm-requirements-field .van-field__control::placeholder) {
  color: #a0aec0;
}

:deep(.confirm-requirements-field .van-field__word-limit) {
  margin: 0;
  padding: 0 14px 10px;
  color: #94a3b8;
  font-size: 12px;
}

/* ============ 表单区域 ============ */
.form-section {
  padding: 0 16px;
  margin-top: 20px;
}
.section-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  font-size: 15px;
  font-weight: 600;
  color: #333;
}
.form-card {
  background: #fff;
  border-radius: 16px;
  padding: 4px 0;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.06);
  overflow: hidden;
}
:deep(.modern-field .van-field__label) {
  font-weight: 500;
  color: #333;
}
:deep(.modern-field .van-field__control) {
  font-size: 14px;
}
.form-actions {
  padding: 16px 16px 20px;
}
.action-btn {
  height: 48px !important;
  font-size: 15px !important;
  font-weight: 600 !important;
  letter-spacing: 0.5px;
  background: linear-gradient(135deg, #4f6ef7 0%, #6c5ce7 100%) !important;
  border: none !important;
  box-shadow: 0 4px 14px rgba(79, 110, 247, 0.35) !important;
}
:deep(.action-btn.van-button--primary) {
  background: linear-gradient(135deg, #4f6ef7 0%, #6c5ce7 100%) !important;
  border: none !important;
}

/* ============ 报告目录 ============ */
.report-section {
  padding: 0 16px;
  margin-top: 16px;
}
.toc-card {
  background: #fff;
  border-radius: 16px;
  padding: 16px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.06);
  margin-bottom: 12px;
}
.toc-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  color: #333;
  margin-bottom: 12px;
}
.toc-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.toc-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 20px;
  background: #f5f7fa;
  font-size: 12px;
  color: #666;
  cursor: pointer;
  transition: all 0.25s ease;
  border: 1.5px solid transparent;
}
.toc-item:hover {
  border-color: #4f6ef7;
  color: #4f6ef7;
}
.toc-active {
  background: #eef1fe;
  color: #4f6ef7;
  border-color: #4f6ef7;
  font-weight: 600;
}
.toc-index {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ddd;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.toc-active .toc-index {
  background: #4f6ef7;
}
.toc-title {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100px;
}

/* ============ 报告章节卡片 ============ */
.section-card {
  background: #fff;
  border-radius: 16px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.06);
  margin-bottom: 12px;
  overflow: hidden;
  scroll-margin-top: 10px;
}
.section-card-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px 16px 12px;
  border-bottom: 2px solid #f0f0f0;
  margin: 0 16px;
  padding-left: 0;
  padding-right: 0;
}
.section-badge {
  width: 28px;
  height: 28px;
  border-radius: 10px;
  background: linear-gradient(135deg, #4f6ef7, #6c5ce7);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.section-title {
  font-size: 15px;
  font-weight: 600;
  color: #222;
}
.section-content {
  padding: 16px;
  font-size: 14px;
  color: #555;
  line-height: 1.8;
  white-space: normal;
}

:deep(.content-line) {
  margin: 0 0 8px;
  overflow-wrap: anywhere;
}

:deep(.content-bullet) {
  position: relative;
  padding-left: 14px;
}

:deep(.content-bullet)::before {
  position: absolute;
  left: 0;
  content: "•";
  color: #2563eb;
  font-weight: 800;
}

:deep(.content-subheading) {
  margin: 14px 0 8px;
  color: #172033;
  font-size: 15px;
  line-height: 1.5;
  font-weight: 800;
}

:deep(.content-spacer) {
  height: 8px;
}

:deep(.markdown-table-wrap) {
  width: 100%;
  margin: 12px 0;
  overflow-x: auto;
  border: 1px solid #e4ebf3;
  border-radius: 14px;
  background: #fff;
}

:deep(.markdown-table) {
  width: 100%;
  min-width: 680px;
  border-collapse: collapse;
  font-size: 12px;
  line-height: 1.55;
}

:deep(.markdown-table th),
:deep(.markdown-table td) {
  padding: 10px 12px;
  border-bottom: 1px solid #edf2f7;
  text-align: left;
  vertical-align: top;
  white-space: normal;
}

:deep(.markdown-table th) {
  color: #172033;
  font-weight: 800;
  background: #f5f8fc;
}

:deep(.markdown-table tr:last-child td) {
  border-bottom: 0;
}

/* ============ 底部操作按钮 ============ */
.action-buttons {
  display: flex;
  gap: 12px;
  margin: 20px 0 24px;
}
.action-btn.secondary {
  flex: 1;
  box-shadow: none !important;
  background: #fff !important;
  color: #4f6ef7 !important;
  border: 1.5px solid #4f6ef7 !important;
}
:deep(.action-btn.secondary.van-button--primary.van-button--plain) {
  color: #4f6ef7 !important;
  border: 1.5px solid #4f6ef7 !important;
  background: #fff !important;
}
.action-btn.primary {
  flex: 1.5;
}

.expert-chat-trigger {
  flex: 1;
}

/* ============ 报告页AI专家对话框 ============ */
.report-chat-popup {
  overflow: hidden;
}

.report-chat-dialog {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: linear-gradient(180deg, #f8fafc 0%, #eef3f8 100%);
  color: #172033;
}

.report-chat-header {
  display: flex;
  flex: 0 0 auto;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 46px 14px 16px;
  background: rgba(255, 255, 255, 0.96);
  border-bottom: 1px solid rgba(21, 32, 51, 0.08);
}

.report-chat-heading {
  min-width: 0;
}

.report-chat-title {
  font-size: 18px;
  font-weight: 800;
  line-height: 1.25;
}

.report-chat-context {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.report-chat-context span {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 4px 8px;
  border-radius: 999px;
  background: #eef5ff;
  color: #2563eb;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
}

.report-chat-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px;
}

.report-chat-welcome {
  padding: 16px;
  border: 1px solid rgba(37, 99, 235, 0.08);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 12px 28px rgba(21, 32, 51, 0.06);
}

.report-chat-welcome-title {
  font-size: 15px;
  font-weight: 800;
  color: #172033;
}

.report-chat-welcome-desc {
  margin-top: 6px;
  color: #667085;
  font-size: 13px;
  line-height: 1.55;
}

.report-chat-suggestions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.report-chat-suggestion {
  display: inline-flex;
  align-items: center;
  min-height: 38px;
  padding: 8px 11px;
  border: 1px solid rgba(37, 99, 235, 0.14);
  border-radius: 12px;
  background: #eef5ff;
  color: #2563eb;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.35;
  text-align: left;
}

.report-chat-message {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-bottom: 14px;
}

.report-chat-message.is-user {
  flex-direction: row-reverse;
}

.report-chat-avatar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 12px;
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  color: #fff;
  font-size: 12px;
  font-weight: 800;
}

.report-chat-message.is-user .report-chat-avatar {
  background: #172033;
}

.report-chat-bubble {
  max-width: min(82%, 620px);
  padding: 11px 13px;
  border: 1px solid rgba(21, 32, 51, 0.06);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.98);
  color: #243044;
  font-size: 14px;
  line-height: 1.7;
  overflow-wrap: anywhere;
  box-shadow: 0 10px 24px rgba(21, 32, 51, 0.06);
}

.report-chat-message.is-user .report-chat-bubble {
  border-color: transparent;
  background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
  color: #fff;
}

.report-chat-typing {
  display: inline-flex;
  gap: 4px;
}

.report-chat-typing span {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #7b8aa0;
  animation: reportChatTyping 1.4s infinite ease-in-out;
}

.report-chat-typing span:nth-child(1) {
  animation-delay: -0.32s;
}

.report-chat-typing span:nth-child(2) {
  animation-delay: -0.16s;
}

@keyframes reportChatTyping {
  0%, 80%, 100% {
    transform: scale(0.6);
    opacity: 0.6;
  }
  40% {
    transform: scale(1);
    opacity: 1;
  }
}

.report-chat-input-area {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  padding-bottom: max(10px, env(safe-area-inset-bottom));
  background: rgba(255, 255, 255, 0.96);
  border-top: 1px solid rgba(21, 32, 51, 0.08);
}

.report-chat-input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid #d8e1ec;
  border-radius: 14px;
  outline: none;
  background: #f8fafc;
  color: #172033;
  font-size: 14px;
}

.report-chat-input:focus {
  border-color: rgba(37, 99, 235, 0.45);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
}

.report-chat-send {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 14px;
  background: #d8e1ec;
  color: #fff;
}

.report-chat-send.active {
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
}

/* ============ 安全区域适配 ============ */
.report-page {
  padding-bottom: calc(80px + constant(safe-area-inset-bottom));
  padding-bottom: calc(80px + env(safe-area-inset-bottom));
}

/* ============ 滚动条美化 ============ */
.college-list::-webkit-scrollbar {
  width: 4px;
}
.college-list::-webkit-scrollbar-thumb {
  background: #ddd;
  border-radius: 4px;
}
.college-list::-webkit-scrollbar-track {
  background: transparent;
}

/* ============ 模式选择 ============ */
.mode-section {
  padding: 0 16px;
  margin-top: 16px;
}
.mode-cards {
  display: flex;
  gap: 12px;
  margin-top: 8px;
}
.mode-card {
  flex: 1;
  padding: 16px 12px;
  background: #fff;
  border-radius: 12px;
  text-align: center;
  cursor: pointer;
  border: 2px solid transparent;
  box-shadow: 0 2px 8px rgba(0,0,0,0.06);
  transition: all 0.2s;
}
.mode-card.active {
  border-color: #4f6ef7;
  background: #f0f5ff;
}
.mode-title {
  font-size: 14px;
  font-weight: 600;
  margin-top: 8px;
  color: #333;
}
.mode-desc {
  font-size: 11px;
  color: #999;
  margin-top: 4px;
}

/* ============ 志愿表 ============ */
.volunteer-section {
  margin-top: 16px;
}
.volunteer-summary {
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid #f0f0f0;
}
.summary-item {
  flex: 1;
  text-align: center;
}
.summary-label {
  display: block;
  font-size: 11px;
  color: #999;
}
.summary-value {
  font-size: 16px;
  font-weight: 600;
  color: #333;
}
.summary-value.highlight {
  color: #4f6ef7;
}
.quality-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 12px 16px 0;
  padding: 12px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #f8fafc;
}
.quality-main {
  flex: 1;
  min-width: 0;
}
.quality-title {
  display: flex;
  align-items: center;
  gap: 6px;
  color: #172033;
  font-size: 13px;
  font-weight: 700;
}
.quality-title span,
.quality-desc,
.quality-issue {
  overflow-wrap: anywhere;
}
.quality-desc {
  margin-top: 4px;
  color: #667085;
  font-size: 12px;
  line-height: 1.45;
}
.quality-card :deep(.van-button) {
  flex-shrink: 0;
  height: 32px;
  border-radius: 8px;
  font-weight: 700;
}
.quality-ready {
  border-color: rgba(22, 163, 74, 0.28);
  background: #f0fdf4;
}
.quality-ready .quality-title {
  color: #15803d;
}
.quality-needs-review,
.quality-needs-recheck {
  border-color: rgba(217, 119, 6, 0.28);
  background: #fffbeb;
}
.quality-needs-review .quality-title,
.quality-needs-recheck .quality-title {
  color: #b45309;
}
.quality-insufficient,
.quality-failed {
  border-color: rgba(220, 38, 38, 0.26);
  background: #fff1f2;
}
.quality-insufficient .quality-title,
.quality-failed .quality-title {
  color: #be123c;
}
.quality-issues {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 8px 16px 0;
}
.quality-issue {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.45;
}
.quality-issue.blocking {
  color: #991b1b;
  background: #fef2f2;
  border: 1px solid #fecaca;
}
.quality-issue.warning {
  color: #92400e;
  background: #fffbeb;
  border: 1px solid #fde68a;
}
.volunteer-table-wrapper {
  padding: 8px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.volunteer-card {
  background: #fff;
  border-radius: 12px;
  padding: 12px 14px;
  box-shadow: 0 1px 4px rgba(0,0,0,0.06);
  cursor: pointer;
  transition: box-shadow 0.2s;
  position: relative;
}
.volunteer-card:active {
  box-shadow: 0 2px 8px rgba(0,0,0,0.1);
}
.volunteer-card-duplicate {
  border: 1.5px solid #ee0a24;
  background: #fff8f8;
}
.volunteer-delete-btn {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #f2f3f5;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 2;
  transition: all 0.2s;
  color: #999;
}
.volunteer-delete-btn:hover {
  background: #ee0a24;
  color: #fff;
}
.volunteer-duplicate-badge {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  margin-bottom: 6px;
  background: #fff0f0;
  border: 1px solid #ffccc7;
  border-radius: 6px;
  font-size: 11px;
  color: #ee0a24;
  cursor: pointer;
  transition: all 0.2s;
}
.volunteer-duplicate-badge:hover {
  background: #ffe0e0;
  border-color: #ee0a24;
}
.volunteer-action-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: #fafafa;
  border-top: 1px solid #f0f0f0;
}
.volunteer-action-info {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: #999;
}
.volunteer-action-info strong {
  color: #4f6ef7;
  font-weight: 700;
}
.duplicate-count {
  display: flex;
  align-items: center;
  gap: 3px;
  color: #ee0a24;
  font-weight: 500;
}
.volunteer-action-buttons {
  display: flex;
  gap: 8px;
}
.volunteer-save-btn {
  border-radius: 16px !important;
  font-size: 12px !important;
  height: 32px !important;
  padding: 0 14px !important;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.volunteer-card-main {
  display: flex;
  align-items: center;
  gap: 10px;
}
.volunteer-card-left {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.volunteer-order {
  width: 24px;
  height: 24px;
  border-radius: 8px;
  background: linear-gradient(135deg, #eef1fe, #dde4fd);
  color: #4f6ef7;
  font-size: 12px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.volunteer-card-center {
  flex: 1;
  min-width: 0;
}
.volunteer-college {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.volunteer-college strong {
  font-size: 14px;
  color: #222;
}
.volunteer-city {
  font-size: 12px;
  color: #999;
}
.volunteer-major {
  margin-top: 4px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.major-name {
  font-size: 13px;
  color: #333;
}
.group-code {
  font-size: 11px;
  color: #1890ff;
  background: #e6f7ff;
  padding: 1px 6px;
  border-radius: 8px;
}
.volunteer-meta {
  margin-top: 4px;
  display: flex;
  gap: 10px;
  font-size: 11px;
  color: #999;
}
.admission-prob { color: #fa8c16; font-weight: 600; }
.salary { color: #52c41a; font-weight: 600; }
.probability-guide {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  color: #5f6b7a;
  font-size: 12px;
  line-height: 1.55;
  background: #f7fbff;
  border: 1px solid #dbeafe;
  border-radius: 10px;
}
.probability-guide strong {
  color: #172033;
  font-weight: 800;
}
.report-probability-guide {
  margin-bottom: 10px;
}
.volunteer-probability-guide {
  margin: 12px 16px;
}
.probability-pair,
.volunteer-probability-pair {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.analysis-probability-pair {
  width: auto;
  margin-top: 0;
}
.probability-chip,
.mini-prob {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 999px;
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
.probability-chip strong,
.mini-prob {
  color: #d97706;
  font-size: 12px;
  font-weight: 800;
}
.probability-chip.strictest,
.mini-prob.strictest {
  color: #92400e;
  background: #fff8e8;
  border-color: #ffe0a3;
}
.volunteer-card-detail {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed #f0f0f0;
  font-size: 12px;
  color: #666;
  line-height: 1.6;
}
.detail-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}
.group-majors {
  margin-bottom: 8px;
}
.group-label {
  color: #999;
  font-size: 12px;
}
.group-text {
  color: #666;
  font-size: 12px;
}
.desc-text {
  margin-bottom: 6px;
  color: #888;
  font-size: 12px;
  line-height: 1.5;
}
.detail-links {
  margin-top: 8px;
}
.detail-link {
  color: #1890ff;
  font-size: 12px;
  cursor: pointer;
}
.volunteer-type-tag {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.volunteer-type-rush { background: #fff7e6; color: #fa8c16; }
.volunteer-type-stable { background: #f6ffed; color: #52c41a; }
.volunteer-type-safe { background: #e6f7ff; color: #1890ff; }
.volunteer-adjustment-yes { color: #52c41a; }
.volunteer-adjustment-no { color: #999; }
.volunteer-prob-high { color: #52c41a; font-weight: 600; }
.volunteer-prob-medium { color: #fa8c16; font-weight: 600; }
.volunteer-prob-low { color: #f5222d; font-weight: 600; }
.volunteer-warnings {
  padding: 12px 16px;
  background: #fffbe8;
}
.warning-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #646566;
  margin-bottom: 4px;
}
.volunteer-strategy {
  padding: 12px 16px;
  background: #f0f7ff;
  border-top: 1px solid #e8e8e8;
}
.strategy-title {
  font-size: 13px;
  font-weight: 600;
  color: #333;
  margin-bottom: 8px;
}
.strategy-content {
  font-size: 12px;
  color: #666;
  line-height: 1.8;
  white-space: pre-wrap;
}

/* ============ 上岸概率 ============ */
.college-item-prob {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 12px;
}
.prob-label {
  color: #999;
}
.prob-value {
  font-weight: 600;
}
.prob-value.match-high {
  color: #07c160;
}
.prob-value.match-medium {
  color: #ff976a;
}
.prob-value.match-low {
  color: #ee0a24;
}

/* ============ 入口选择区域 ============ */
.entry-section {
  padding: 16px;
}
.entry-card {
  background: #fff;
  border-radius: 16px;
  padding: 20px;
  margin-bottom: 12px;
  box-shadow: 0 2px 12px rgba(0,0,0,0.06);
}
.primary-entry {
  background: linear-gradient(135deg, #4f6ef7 0%, #6c5ce7 100%);
  color: #fff;
  text-align: center;
  cursor: pointer;
}
.entry-icon {
  width: 56px;
  height: 56px;
  border-radius: 16px;
  background: rgba(255,255,255,0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto 12px;
}
.entry-title {
  font-size: 18px;
  font-weight: 600;
}
.entry-desc {
  font-size: 13px;
  opacity: 0.8;
  margin-top: 6px;
}
.entry-action {
  margin-top: 16px;
}
.secondary-entry {
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
}
.entry-icon-small {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: #eef1fe;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.entry-left {
  flex: 1;
}
.entry-title-small {
  font-size: 15px;
  font-weight: 600;
  color: #333;
}
.entry-desc-small {
  font-size: 12px;
  color: #999;
  margin-top: 2px;
}
.analysis-selection {
  background: #fff;
  border-radius: 16px;
  padding: 16px;
  margin-bottom: 12px;
  box-shadow: 0 2px 12px rgba(0,0,0,0.06);
}
.selection-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.selection-count {
  margin-left: auto;
  font-size: 13px;
  color: #4f6ef7;
  font-weight: 500;
}
.analysis-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid #f5f5f5;
}
.analysis-item:last-child {
  border-bottom: none;
}
.analysis-item-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.analysis-item-content {
  min-width: 0;
}
.analysis-item-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  min-width: 0;
}
.analysis-college {
  display: block;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.35;
  color: #333;
  overflow-wrap: break-word;
  word-break: normal;
}
.analysis-major {
  display: block;
  font-size: 12px;
  line-height: 1.4;
  color: #999;
  margin-top: 3px;
  overflow-wrap: break-word;
  word-break: normal;
}
.analysis-rank {
  font-size: 11px;
  color: #bbb;
  white-space: nowrap;
}
.selection-actions {
  margin-top: 16px;
}
.fill-dialog-content {
  padding: 16px;
}
.fill-dialog-content p {
  margin: 8px 0;
  font-size: 14px;
  color: #333;
}
.fill-dialog-content strong {
  color: #4f6ef7;
}
.fill-dialog-options {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.fill-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 13px;
  color: #333;
  cursor: pointer;
}
.fill-option:first-child {
  background: #f5f7fa;
}
.fill-option:last-child {
  background: #f0f5ff;
}

/* ============ 排序策略弹窗 ============ */
.sort-strategy-popup {
  padding: 20px 16px;
}
.sort-strategy-title {
  font-size: 18px;
  font-weight: 700;
  color: #333;
  text-align: center;
  margin-bottom: 12px;
}
.sort-strategy-desc {
  font-size: 13px;
  color: #666;
  line-height: 1.6;
  margin-bottom: 20px;
  text-align: center;
}
.sort-strategy-desc strong {
  color: #4f6ef7;
  font-weight: 700;
}
.sort-strategy-section {
  margin-bottom: 20px;
}
.sort-section-label {
  font-size: 14px;
  font-weight: 600;
  color: #333;
  margin-bottom: 10px;
}
.sort-option-group {
  display: flex;
  gap: 10px;
}
.sort-option {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 14px 8px;
  border-radius: 12px;
  background: #f5f7fa;
  border: 2px solid transparent;
  cursor: pointer;
  transition: all 0.2s;
  font-size: 13px;
  color: #666;
}
.sort-option.active {
  border-color: #4f6ef7;
  background: #eef1fe;
  color: #4f6ef7;
  font-weight: 600;
}
.sort-strategy-actions {
  margin-top: 24px;
}

/* ============ 选择数量警告 ============ */
.selection-warning {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding: 8px 12px;
  background: #fff2f0;
  border-radius: 8px;
  font-size: 12px;
  color: #ee0a24;
}

/* ============ 手动选择专业弹窗 ============ */
.select-popup {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 20px 16px;
  overflow: hidden;
}
.select-popup-header {
  flex: 0 0 auto;
  margin-bottom: 16px;
}
.select-popup-title {
  font-size: 18px;
  font-weight: 700;
  color: #222;
  margin-bottom: 6px;
}
.select-popup-desc {
  font-size: 13px;
  color: #666;
}
.select-popup-desc strong {
  color: #4f6ef7;
}
.select-popup-filter {
  flex: 0 0 auto;
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
}
.select-popup-search {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}
.select-popup-search :deep(.van-search) {
  padding: 0;
  background: transparent;
}
.select-popup-search :deep(.van-button) {
  min-width: 64px;
}
.select-popup-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding-right: 2px;
  padding-bottom: 8px;
}
.select-candidate-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px;
  margin-bottom: 8px;
  background: #f8f9fb;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s;
}
.select-candidate-card:active {
  background: #eef1fe;
  transform: scale(0.98);
}
.select-candidate-main {
  flex: 1;
}
.select-candidate-college {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}
.select-candidate-college strong {
  font-size: 14px;
  color: #222;
}
.select-candidate-city {
  font-size: 12px;
  color: #999;
}
.select-candidate-major {
  font-size: 13px;
  color: #4f6ef7;
  margin-bottom: 4px;
}
.select-candidate-search-hit {
  color: #1989fa;
  font-size: 12px;
  line-height: 1.4;
  margin-bottom: 4px;
  overflow-wrap: anywhere;
}
.select-candidate-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #999;
}
.select-empty {
  padding: 40px 0;
}
.select-popup-actions {
  flex: 0 0 auto;
  padding-top: 10px;
  background: #fff;
}
.volunteer-add-btn {
  margin-right: 8px;
}
.select-loading {
  display: flex;
  justify-content: center;
  padding: 42px 0;
}

/* ============ 2026 mobile-first refresh ============ */
.report-page {
  overflow-x: hidden;
  color: #172033;
  background:
    radial-gradient(circle at 8% 0%, rgba(37, 99, 235, 0.14), transparent 30%),
    radial-gradient(circle at 92% 6%, rgba(15, 159, 122, 0.1), transparent 28%),
    linear-gradient(180deg, #f8fbff 0%, #eef4f7 100%);
  padding-bottom: calc(104px + env(safe-area-inset-bottom));
}

.hero-section {
  min-height: 174px;
}

.hero-bg {
  height: 176px;
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  border-radius: 0 0 28px 28px;
  box-shadow: 0 16px 36px rgba(37, 99, 235, 0.22);
}

:deep(.hero-nav .van-nav-bar__content) {
  min-height: 48px;
}

.hero-content {
  padding: 14px 20px 30px;
  text-align: left;
}

.hero-icon {
  width: 52px;
  height: 52px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.18);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18);
}

.hero-title {
  font-size: 22px;
  line-height: 1.25;
  font-weight: 800;
  letter-spacing: 0;
}

.hero-subtitle {
  max-width: 310px;
  font-size: 13px;
  line-height: 1.55;
  letter-spacing: 0;
  color: rgba(255, 255, 255, 0.82);
}

.info-card,
.form-card,
.toc-card,
.section-card,
.entry-card,
.analysis-selection {
  border: 1px solid rgba(21, 32, 51, 0.06);
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 12px 30px rgba(21, 32, 51, 0.07);
}

.info-card {
  margin: -6px 16px 0;
  padding: 16px;
}

.info-card-header,
.toc-header,
.section-header {
  color: #172033;
}

.info-icon {
  width: 34px;
  height: 34px;
  border-radius: 12px;
  background: #eef5ff;
}

.info-label,
.section-header,
.toc-header {
  font-weight: 800;
}

.info-card-body {
  align-items: stretch;
  gap: 12px;
}

.info-left {
  flex-direction: row;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 8px;
  min-width: 0;
}

.info-tag {
  min-height: 32px;
  width: auto;
  max-width: 100%;
  padding: 6px 10px;
  border-radius: 999px;
  background: #f5f8fc;
  color: #4d5a6a;
  font-weight: 600;
  line-height: 1.2;
}

.info-right {
  display: flex;
  min-width: 92px;
  padding: 10px 12px;
  flex-direction: column;
  align-items: flex-end;
  justify-content: center;
  border-radius: 16px;
  background: linear-gradient(180deg, #eef5ff 0%, #f8fbff 100%);
}

.rank-number {
  max-width: 130px;
  overflow-wrap: anywhere;
  font-size: 24px;
  color: #2563eb;
  background: none;
  -webkit-text-fill-color: currentColor;
}

.rank-label {
  color: #667085;
}

.info-badge,
.generation-status {
  border: 1px solid rgba(37, 99, 235, 0.1);
  border-radius: 14px;
  background: #eef5ff;
  color: #2563eb;
}

.generation-status {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 14px 16px 0;
  padding: 14px;
  box-shadow: 0 10px 26px rgba(37, 99, 235, 0.08);
}

.generation-status-main {
  min-width: 0;
}

.generation-status-title {
  font-size: 14px;
  font-weight: 800;
  color: #172033;
}

.generation-status-desc {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.45;
  color: #667085;
}

.generation-recovery,
.partial-report-card {
  margin: 12px 16px 0;
  padding: 14px;
  border: 1px solid rgba(245, 158, 11, 0.2);
  border-radius: 14px;
  background: #fff7ed;
}

.generation-recovery {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.generation-recovery-main {
  min-width: 0;
}

.generation-recovery-title,
.partial-report-title {
  font-size: 14px;
  font-weight: 800;
  color: #9a3412;
}

.generation-recovery-desc,
.partial-report-desc {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: #7c2d12;
}

.partial-report-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.agent-timeline {
  margin: 12px 16px 0;
  padding: 14px;
}

.agent-timeline-title {
  color: #172033;
  font-size: 14px;
  font-weight: 800;
}

.agent-event {
  position: relative;
  display: flex;
  gap: 10px;
  margin-top: 12px;
  padding-left: 2px;
}

.agent-dot {
  width: 10px;
  height: 10px;
  margin-top: 5px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: #94a3b8;
  box-shadow: 0 0 0 4px #eef5ff;
}

.agent-event-agent_result .agent-dot {
  background: #0f9f7a;
}

.agent-event-agent_retry .agent-dot {
  background: #d97706;
}

.agent-event-agent_timeout .agent-dot {
  background: #dc2626;
}

.agent-event-supplement_needed .agent-dot {
  background: #2563eb;
}

.agent-body {
  min-width: 0;
  flex: 1;
}

.agent-message {
  color: #334155;
  font-size: 13px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.agent-raw {
  margin-top: 6px;
  color: #64748b;
  font-size: 12px;
}

.agent-raw summary {
  cursor: pointer;
  font-weight: 700;
}

.agent-raw pre {
  max-height: 180px;
  margin: 6px 0 0;
  padding: 10px;
  overflow: auto;
  border-radius: 12px;
  background: #0f172a;
  color: #e2e8f0;
  font-size: 11px;
  line-height: 1.55;
  white-space: pre-wrap;
}

.mode-section,
.form-section,
.report-section,
.entry-section {
  padding-left: 16px;
  padding-right: 16px;
}

.mode-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.mode-card {
  min-height: 128px;
  padding: 16px 10px;
  border-radius: 18px;
  border: 1px solid rgba(21, 32, 51, 0.07);
  box-shadow: 0 8px 22px rgba(21, 32, 51, 0.06);
}

.mode-card.active {
  border-color: rgba(37, 99, 235, 0.42);
  background: linear-gradient(180deg, #eef5ff 0%, #ffffff 100%);
}

.mode-title {
  color: #172033;
  font-weight: 800;
}

.mode-desc {
  color: #667085;
  line-height: 1.45;
}

.form-card {
  overflow: hidden;
}

:deep(.modern-field.van-cell) {
  min-height: 52px;
  align-items: center;
  padding: 14px 16px;
}

:deep(.modern-field .van-field__label),
:deep(.modern-field.van-cell .van-cell__title) {
  color: #344054;
  font-weight: 700;
}

:deep(.modern-field .van-field__control) {
  color: #172033;
}

.form-actions {
  padding: 16px;
}

.action-btn {
  min-height: 48px !important;
  border-radius: 16px !important;
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%) !important;
  box-shadow: 0 12px 24px rgba(37, 99, 235, 0.22) !important;
  letter-spacing: 0;
}

.entry-section {
  padding-top: 16px;
}

.entry-card {
  margin-bottom: 12px;
  padding: 16px;
}

.secondary-entry {
  min-height: 76px;
}

.primary-entry {
  text-align: left;
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  box-shadow: 0 16px 34px rgba(37, 99, 235, 0.18);
}

.entry-icon,
.entry-icon-small {
  border-radius: 16px;
}

.entry-icon {
  width: 52px;
  height: 52px;
  margin: 0 0 14px;
}

.entry-icon-small {
  width: 46px;
  height: 46px;
  background: #eef5ff;
}

.entry-title,
.entry-title-small {
  font-weight: 800;
  letter-spacing: 0;
}

.entry-desc,
.entry-desc-small {
  line-height: 1.55;
}

.entry-action :deep(.van-button) {
  min-height: 42px;
  padding: 0 18px;
  border-radius: 14px;
}

.analysis-selection {
  padding: 14px;
}

.selection-header {
  flex-wrap: wrap;
  gap: 8px;
}

.selection-header :deep(.van-button) {
  min-height: 36px;
  border-radius: 12px;
}

.selection-count {
  margin-left: 0;
  padding: 7px 10px;
  border-radius: 999px;
  background: #eef5ff;
  color: #2563eb;
  font-weight: 800;
}

.analysis-item {
  min-height: 58px;
  padding: 12px 0;
  align-items: flex-start;
  gap: 10px;
}

.analysis-item-body {
  gap: 8px;
}

.analysis-item-meta {
  gap: 6px 8px;
}

.analysis-college,
.analysis-major {
  display: block;
  margin-left: 0;
  overflow-wrap: break-word;
  word-break: normal;
}

.analysis-college {
  color: #172033;
  font-weight: 800;
}

.analysis-major {
  margin-top: 4px;
  color: #667085;
}

.analysis-rank {
  color: #667085;
}

.selection-actions :deep(.van-button),
.sort-strategy-actions :deep(.van-button) {
  min-height: 48px;
  border-radius: 16px;
  font-weight: 800;
}

.toc-card {
  position: sticky;
  top: 8px;
  z-index: 5;
  padding: 14px;
}

.toc-list {
  flex-wrap: nowrap;
  gap: 8px;
  margin: 0 -14px;
  padding: 0 14px 2px;
  overflow-x: auto;
  scrollbar-width: none;
}

.toc-list::-webkit-scrollbar {
  display: none;
}

.toc-item {
  min-height: 40px;
  flex: 0 0 auto;
  border-radius: 999px;
  background: #f5f8fc;
  color: #4d5a6a;
}

.toc-active {
  color: #2563eb;
  border-color: rgba(37, 99, 235, 0.3);
  background: #eef5ff;
}

.toc-index {
  background: #cbd5e1;
}

.toc-active .toc-index {
  background: #2563eb;
}

.section-card {
  margin-bottom: 14px;
}

.section-card-header {
  align-items: flex-start;
  margin: 0;
  padding: 16px;
  border-bottom: 1px solid #eef2f7;
}

.section-badge {
  width: 32px;
  height: 32px;
  border-radius: 12px;
  background: linear-gradient(135deg, #2563eb, #0f9f7a);
}

.section-title {
  margin: 4px 0 0;
  color: #172033;
  font-size: 16px;
  line-height: 1.4;
  font-weight: 800;
}

.section-content {
  padding: 16px;
  color: #4d5a6a;
  font-size: 14px;
  line-height: 1.85;
  white-space: normal;
  overflow-wrap: anywhere;
}

.volunteer-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid #eef2f7;
}

.summary-item {
  padding: 10px 6px;
  border-radius: 14px;
  background: #f8fafc;
}

.summary-label {
  color: #667085;
}

.summary-value {
  display: block;
  margin-top: 4px;
  color: #172033;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.summary-value.highlight {
  color: #2563eb;
}

.volunteer-table-wrapper {
  padding: 12px;
  gap: 10px;
}

.volunteer-card {
  border: 1px solid #e8eef5;
  border-radius: 16px;
  padding: 14px;
  box-shadow: none;
}

.volunteer-card:active {
  transform: scale(0.995);
  box-shadow: 0 8px 20px rgba(21, 32, 51, 0.06);
}

.volunteer-delete-btn {
  top: 8px;
  right: 8px;
  width: 34px;
  height: 34px;
  border-radius: 12px;
  background: #f5f8fc;
}

.volunteer-reference-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 30px;
  margin: 0 38px 8px 0;
  padding: 0 9px;
  border: 1px solid #d7e4f3;
  border-radius: 999px;
  background: #fff;
  color: #2563eb;
  font-size: 12px;
  font-weight: 700;
}

.volunteer-reference-btn.active {
  border-color: rgba(15, 159, 122, 0.35);
  background: #eafaf4;
  color: #0f9f7a;
}

.volunteer-card-main {
  align-items: flex-start;
  gap: 12px;
  padding-right: 28px;
}

.volunteer-order {
  width: 34px;
  height: 34px;
  border-radius: 12px;
  background: #eef5ff;
  color: #2563eb;
  font-weight: 800;
}

.volunteer-type-tag {
  padding: 4px 8px;
  border-radius: 999px;
}

.volunteer-college strong {
  font-size: 15px;
  line-height: 1.35;
  color: #172033;
}

.volunteer-major {
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.major-name {
  color: #344054;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.group-code {
  color: #2563eb;
  background: #eef5ff;
  border-radius: 999px;
}

.volunteer-meta {
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
  color: #667085;
}

.volunteer-meta span {
  padding: 3px 7px;
  border-radius: 999px;
  background: #f5f8fc;
}

.admission-prob {
  color: #d97706;
}

.volunteer-meta .volunteer-probability-pair {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0;
  background: transparent;
}

.volunteer-meta .mini-prob {
  padding: 3px 7px;
  border-radius: 999px;
  background: #fff;
  border: 1px solid #e5edf7;
  color: #d97706;
  font-weight: 800;
}

.volunteer-meta .mini-prob.strictest {
  color: #92400e;
  background: #fff8e8;
  border-color: #ffe0a3;
}

.salary {
  color: #0f9f7a;
}

.volunteer-card-detail {
  margin-top: 12px;
  padding: 12px;
  border: 0;
  border-radius: 14px;
  background: #f8fafc;
  color: #4d5a6a;
}

.desc-text,
.group-text {
  color: #4d5a6a;
  overflow-wrap: anywhere;
}

.group-major-reference-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.group-major-reference.highlight-major {
  border-color: #4f6ef7;
  background: #eef2ff;
}
.group-major-reference.highlight-major span {
  color: #4f6ef7;
  font-weight: 600;
}
.group-major-reference {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  max-width: 100%;
  padding: 0 8px;
  border: 1px solid #d7e4f3;
  border-radius: 999px;
  background: #fff;
  color: #344054;
  font-size: 12px;
}

.group-major-reference span {
  overflow-wrap: anywhere;
}

.group-major-reference em {
  flex: 0 0 auto;
  color: #2563eb;
  font-style: normal;
  font-weight: 700;
}

.group-major-reference.active {
  border-color: rgba(15, 159, 122, 0.35);
  background: #eafaf4;
}

.group-major-reference.active em {
  color: #0f9f7a;
}

.detail-link {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  color: #2563eb;
  font-weight: 700;
}

.detail-link.danger {
  color: #dc2626;
}

.volunteer-strategy,
.volunteer-warnings {
  margin: 0 12px 12px;
  border-radius: 16px;
}

.volunteer-strategy {
  background: #eef5ff;
}

.supplement-card {
  padding: 12px;
  border: 1px solid rgba(37, 99, 235, 0.12);
  border-radius: 16px;
  background: #eef5ff;
}

.volunteer-supplement-card {
  margin: 12px;
}

.supplement-title {
  color: #172033;
  font-size: 14px;
  font-weight: 800;
}

.supplement-desc {
  margin-top: 5px;
  color: #4d5a6a;
  font-size: 12px;
  line-height: 1.55;
}

.supplement-gap-row,
.supplement-reasons {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.supplement-gap-row span {
  padding: 3px 7px;
  color: #b45309;
  background: #fff7ed;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}

.supplement-reasons div {
  width: 100%;
  padding: 7px 9px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.72);
  color: #667085;
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.supplement-card :deep(.van-button) {
  margin-top: 10px;
  min-height: 36px;
  font-weight: 800;
}

.strategy-title {
  color: #172033;
  font-weight: 800;
}

.strategy-content {
  color: #4d5a6a;
}

.volunteer-action-bar {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
  padding: 12px;
  background: #f8fafc;
}

.volunteer-action-info {
  flex-wrap: wrap;
  color: #667085;
}

.volunteer-action-info strong {
  color: #2563eb;
}

.volunteer-action-buttons {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.volunteer-action-buttons.single-action {
  grid-template-columns: 1fr;
}

.volunteer-action-buttons :deep(.van-button),
.volunteer-save-btn,
.volunteer-add-btn {
  width: 100%;
  min-height: 44px !important;
  height: 44px !important;
  margin-right: 0;
  border-radius: 14px !important;
  font-size: 13px !important;
  font-weight: 800 !important;
}

.action-buttons {
  position: sticky;
  bottom: 10px;
  z-index: 4;
  gap: 10px;
  margin: 18px 0 6px;
  padding-bottom: env(safe-area-inset-bottom);
}

.action-btn.secondary {
  color: #2563eb !important;
  border-color: rgba(37, 99, 235, 0.34) !important;
}

.fill-dialog-content,
.sort-strategy-popup,
.select-popup {
  color: #172033;
}

.fill-option {
  min-height: 44px;
  border-radius: 14px;
}

.sort-option-group {
  gap: 10px;
}

.sort-option {
  min-height: 86px;
  border-radius: 16px;
  background: #f8fafc;
}

.sort-option.active {
  color: #2563eb;
  border-color: rgba(37, 99, 235, 0.36);
  background: #eef5ff;
}

.select-popup {
  padding-bottom: max(20px, env(safe-area-inset-bottom));
}

.select-popup-filter {
  overflow-x: auto;
  padding-bottom: 2px;
}

.select-popup-filter :deep(.van-button) {
  min-width: 58px;
  min-height: 38px;
  border-radius: 12px;
}

.select-candidate-card {
  align-items: flex-start;
  min-height: 86px;
  padding: 14px;
  border: 1px solid #e8eef5;
  border-radius: 16px;
  background: #f8fafc;
}

.select-candidate-main {
  min-width: 0;
}

.select-candidate-college,
.select-candidate-meta {
  flex-wrap: wrap;
}

.select-candidate-college strong,
.select-candidate-major {
  overflow-wrap: anywhere;
}

@media (max-width: 380px) {
  .mode-section,
  .form-section,
  .report-section,
  .entry-section,
  .info-card,
  .generation-status,
  .agent-timeline {
    margin-left: 12px;
    margin-right: 12px;
    padding-left: 12px;
    padding-right: 12px;
  }

  .mode-section,
  .form-section,
  .report-section,
  .entry-section {
    padding-left: 12px;
    padding-right: 12px;
  }

  .mode-cards {
    grid-template-columns: 1fr;
  }

  .info-card-body {
    flex-direction: column;
  }

  .info-right {
    align-items: flex-start;
    min-width: 0;
  }

  .volunteer-summary {
    grid-template-columns: 1fr;
  }
}

@media (min-width: 768px) {
  .mode-section,
  .form-section,
  .report-section,
  .entry-section,
  .info-card,
  .generation-status,
  .agent-timeline {
    max-width: 760px;
    margin-left: auto;
    margin-right: auto;
  }

  .hero-content {
    max-width: 760px;
    margin: 0 auto;
  }
}

@media (max-width: 480px) {
  :global(.generate-confirm-dialog) {
    width: calc(100vw - 20px);
    border-radius: 18px;
  }

  .generate-confirm-content {
    padding: 16px 14px 2px;
  }

  .confirm-hero {
    grid-template-columns: 42px minmax(0, 1fr);
    gap: 10px;
    padding-bottom: 14px;
  }

  .confirm-hero-icon {
    width: 42px;
    height: 42px;
    border-radius: 14px;
  }

  .confirm-title {
    font-size: 16px;
  }

  .confirm-subtitle {
    font-size: 12px;
  }

  .confirm-source-card {
    align-items: flex-start;
    flex-direction: column;
  }

  .confirm-source-card strong {
    text-align: left;
  }

  .confirm-strategy-grid {
    grid-template-columns: 1fr;
  }

  :global(.generate-confirm-dialog .van-dialog__footer) {
    grid-template-columns: 1fr;
    padding: 12px 14px 14px;
  }

  :global(.generate-confirm-dialog .van-dialog__cancel),
  :global(.generate-confirm-dialog .van-dialog__confirm) {
    height: 42px;
  }
}
</style>
