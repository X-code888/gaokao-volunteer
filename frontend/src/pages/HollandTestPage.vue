<template>
  <div class="holland-page">
    <van-nav-bar
      title="霍兰德职业兴趣测试"
      left-arrow
      @click-left="onClickBack"
      class="holland-nav"
    />

    <!-- 加载状态 -->
    <div v-if="loading" class="holland-loading">
      <van-loading size="40px" vertical>
        加载题目中...
      </van-loading>
    </div>

    <!-- 未登录提示 -->
    <van-empty v-else-if="!userStore.isLoggedIn" description="请先登录后再进行测试">
      <van-button round type="primary" @click="$router.push('/login')">
        去登录
      </van-button>
    </van-empty>

    <!-- 测试内容 -->
    <template v-else-if="questions.length > 0">
      <div class="holland-hero">
        <div class="holland-hero-icon">
          <van-icon name="records-o" size="24" />
        </div>
        <div class="holland-hero-main">
          <div class="holland-hero-title">职业兴趣测评</div>
          <div class="holland-hero-desc">按真实偏好选择，系统会根据六类兴趣生成专业方向参考。</div>
        </div>
      </div>

      <!-- 进度区域 -->
      <div class="holland-progress-section">
        <div class="holland-progress-info">
          <span class="holland-progress-title">答题进度</span>
          <span class="holland-progress-count">{{ answeredCount }} / {{ questions.length }}</span>
        </div>
        <div class="holland-progress-track">
          <div class="holland-progress-fill" :style="{ width: progressPercent + '%' }">
            <span v-if="progressPercent > 15" class="holland-progress-text">{{ progressPercent }}%</span>
          </div>
        </div>
        <div class="holland-progress-hint">
          <span>第 {{ currentPage + 1 }} / {{ totalPages }} 组</span>
          <span v-if="progressPercent === 100" class="holland-progress-complete">全部完成，可提交</span>
          <span v-else class="holland-progress-pending">完成当前组即可进入下一组</span>
        </div>
      </div>

      <!-- 当前页题目列表 -->
      <div class="holland-question-list">
        <div
          v-for="(question, index) in currentPageQuestions"
          :key="question.id"
          class="holland-question-card"
          :class="{ 'holland-question-card--answered': answers.has(question.id) }"
        >
          <!-- 题号和题目 -->
          <div class="holland-question-header">
            <div class="holland-question-badge">
              <span class="holland-question-number">第 {{ currentPageStartIndex + index + 1 }} 题</span>
              <span class="holland-question-type">{{ typeLabels[question.type] || question.type }}</span>
            </div>
            <div v-if="answers.has(question.id)" class="holland-question-done">
              <van-icon name="passed" size="16" />
            </div>
          </div>
          <div class="holland-question-text">
            {{ question.text }}
          </div>

          <!-- 评分选择 (1-5) -->
          <div class="holland-score-bar">
            <div class="holland-score-caption">
              <span class="holland-score-label holland-score-label--left">不符合</span>
              <span class="holland-score-label holland-score-label--right">非常符合</span>
            </div>
            <div class="holland-score-buttons">
              <button
                v-for="score in 5"
                :key="score"
                type="button"
                class="holland-score-btn"
                :class="getScoreClass(question.id, score)"
                @click="setScore(question.id, score)"
                :aria-label="`第 ${currentPageStartIndex + index + 1} 题选择 ${score} 分`"
              >
                <span class="holland-score-num">{{ score }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 底部按钮 -->
      <div class="holland-bottom-bar">
        <van-button
          v-if="currentPage > 0"
          round
          plain
          type="default"
          class="holland-btn"
          @click="prevPage"
        >
          上一组
        </van-button>
        <van-button
          v-if="currentPage < totalPages - 1"
          round
          type="primary"
          class="holland-btn holland-btn--primary"
          :disabled="!isCurrentPageComplete"
          @click="nextPage"
        >
          下一组
        </van-button>
        <van-button
          v-if="currentPage === totalPages - 1"
          round
          type="primary"
          class="holland-btn holland-btn--primary holland-btn--submit"
          :loading="submitting"
          loading-text="提交中..."
          :disabled="!isAllComplete"
          @click="onSubmit"
        >
          提交测试
        </van-button>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { showToast, showDialog } from 'vant';
import { useUserStore } from '@/stores/user.store';
import { getHollandQuestions, submitHolland } from '@/services/test.service';
import type { HollandQuestion, HollandAnswer } from '@/types/test.type';

const router = useRouter();
const userStore = useUserStore();

const QUESTIONS_PER_PAGE = 5;

// ========== State ==========
const loading = ref(true);
const submitting = ref(false);
const questions = ref<HollandQuestion[]>([]);
const answers = ref<Map<number, number>>(new Map());
const currentPage = ref(0);

// ========== 类型标签 ==========
const typeLabels: Record<string, string> = {
  R: '现实型',
  I: '研究型',
  A: '艺术型',
  S: '社会型',
  E: '企业型',
  C: '常规型',
};

// ========== Computed ==========
const totalPages = computed(() => Math.ceil(questions.value.length / QUESTIONS_PER_PAGE));

const currentPageStartIndex = computed(() => currentPage.value * QUESTIONS_PER_PAGE);

const currentPageQuestions = computed(() =>
  questions.value.slice(
    currentPageStartIndex.value,
    currentPageStartIndex.value + QUESTIONS_PER_PAGE,
  ),
);

const answeredCount = computed(() => answers.value.size);

const progressPercent = computed(() =>
  questions.value.length > 0
    ? Math.round((answers.value.size / questions.value.length) * 100)
    : 0,
);

const isCurrentPageComplete = computed(() =>
  currentPageQuestions.value.every((q) => answers.value.has(q.id)),
);

const isAllComplete = computed(() =>
  questions.value.every((q) => answers.value.has(q.id)),
);

// ========== Methods ==========
function getScoreClass(questionId: number, score: number): string {
  const currentScore = answers.value.get(questionId);
  if (currentScore === score) {
    return 'bg-blue-500 text-white shadow-md';
  }
  return 'bg-gray-100 text-gray-600 hover:bg-gray-200';
}

function setScore(questionId: number, score: number) {
  const newAnswers = new Map(answers.value);
  newAnswers.set(questionId, score);
  answers.value = newAnswers;

  // 检测是否所有已答题目都选了同一个分数
  if (newAnswers.size >= 10) {
    const allScores = Array.from(newAnswers.values());
    const firstScore = allScores[0];
    const isAllSame = allScores.every(s => s === firstScore);
    if (isAllSame) {
      showDialog({
        title: '答题提示',
        message: '您已连续选择相同分数，这可能导致测试结果不准确，无法真实反映您的职业兴趣倾向。建议认真审题后作答。',
        confirmButtonText: '我知道了',
        showCancelButton: false,
      });
    }
  }
}

function prevPage() {
  if (currentPage.value > 0) {
    currentPage.value--;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function nextPage() {
  if (!isCurrentPageComplete.value) {
    showToast('请完成当前组所有题目');
    return;
  }
  if (currentPage.value < totalPages.value - 1) {
    currentPage.value++;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function onClickBack() {
  if (answers.value.size > 0) {
    showDialog({
      title: '提示',
      message: '退出后答题进度将丢失，确定退出吗？',
      showCancelButton: true,
    }).then(() => {
      router.back();
    }).catch(() => {
      // 用户取消
    });
  } else {
    router.back();
  }
}

async function onSubmit() {
  if (!isAllComplete.value) {
    showToast('请完成所有题目');
    return;
  }

  // 检测是否所有题目都选了同一个分数
  const allScores = Array.from(answers.value.values());
  const firstScore = allScores[0];
  const isAllSame = allScores.every(s => s === firstScore);

  if (isAllSame) {
    try {
      await showDialog({
        title: '答题质量提醒',
        message: '检测到您所有题目选择了相同分数，测试结果将无法准确反映您的职业兴趣特征，可能导致高考志愿规划出现偏差。建议重新认真作答。',
        confirmButtonText: '仍要提交',
        cancelButtonText: '重新作答',
        showCancelButton: true,
      });
      // 用户选择"仍要提交"，继续执行
    } catch {
      // 用户选择"重新作答"，返回
      return;
    }
  }

  submitting.value = true;
  try {
    const answerList: HollandAnswer[] = questions.value.map((q) => ({
      questionId: q.id,
      score: answers.value.get(q.id)!,
    }));

    const result = await submitHolland(answerList);

    // 将结果存储到 sessionStorage 以便结果页读取
    sessionStorage.setItem('hollandResult', JSON.stringify(result));
    userStore.setHollandCode(result.code || null);

    // 显示最终警告
    await showDialog({
      title: '测试完成',
      message: '霍兰德测试结果仅供参考，实际志愿填报还需结合分数、位次、专业要求等因素综合考虑。建议与家长、老师充分沟通后做出决定。',
      confirmButtonText: '查看结果',
    });

    router.replace('/test/result');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '提交失败';
    showToast(message);
  } finally {
    submitting.value = false;
  }
}

// ========== Lifecycle ==========
onMounted(async () => {
  try {
    questions.value = await getHollandQuestions();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '加载题目失败';
    showToast(message);
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.holland-page {
  min-height: 100vh;
  background:
    radial-gradient(circle at 12% 0%, rgba(37, 99, 235, 0.14), transparent 30%),
    linear-gradient(180deg, #f7fbff 0%, #eef4f7 100%);
  padding-bottom: 104px;
  color: #172033;
}

.holland-nav {
  position: sticky;
  top: 0;
  z-index: 100;
  --van-nav-bar-background: rgba(255, 255, 255, 0.96);
  --van-nav-bar-title-text-color: #172033;
  --van-nav-bar-icon-color: #2563eb;
}

:deep(.holland-nav .van-nav-bar__content) {
  min-height: 48px;
}

.holland-loading {
  display: flex;
  justify-content: center;
  align-items: center;
  padding-top: 80px;
}

.holland-hero {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 14px 16px 0;
  padding: 16px;
  border-radius: 18px;
  background: linear-gradient(135deg, #1f5eff 0%, #0f9f7a 100%);
  color: #fff;
  box-shadow: 0 16px 34px rgba(37, 99, 235, 0.22);
}

.holland-hero-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.18);
  flex: 0 0 48px;
}

.holland-hero-main {
  min-width: 0;
}

.holland-hero-title {
  font-size: 18px;
  font-weight: 800;
  letter-spacing: 0;
}

.holland-hero-desc {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: rgba(255, 255, 255, 0.86);
}

/* ---- 进度区域 ---- */
.holland-progress-section {
  margin: 12px 16px 0;
  padding: 16px;
  background: rgba(255, 255, 255, 0.96);
  border: 1px solid rgba(37, 99, 235, 0.08);
  border-radius: 18px;
  box-shadow: 0 10px 28px rgba(21, 32, 51, 0.07);
}

.holland-progress-info {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.holland-progress-title {
  font-size: 15px;
  font-weight: 800;
  color: #172033;
}

.holland-progress-count {
  font-size: 13px;
  color: #2563eb;
  font-weight: 700;
}

.holland-progress-track {
  width: 100%;
  height: 10px;
  background: #e8edf3;
  border-radius: 10px;
  overflow: hidden;
}

.holland-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #2563eb 0%, #0f9f7a 100%);
  border-radius: 10px;
  transition: width 0.4s cubic-bezier(0.4, 0, 0.2, 1);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding-right: 6px;
  min-width: 40px;
}

.holland-progress-text {
  font-size: 10px;
  color: #fff;
  font-weight: 700;
  white-space: nowrap;
}

.holland-progress-hint {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  font-size: 12px;
  color: #708090;
}

.holland-progress-complete {
  color: #0f9f7a;
  font-weight: 600;
}

.holland-progress-pending {
  color: #999;
}

/* ---- 题目列表 ---- */
.holland-question-list {
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* ---- 题目卡片 ---- */
.holland-question-card {
  background: rgba(255, 255, 255, 0.98);
  border: 1px solid rgba(21, 32, 51, 0.06);
  border-radius: 18px;
  padding: 18px 16px;
  box-shadow: 0 10px 24px rgba(21, 32, 51, 0.06);
  transition: border-color 0.2s, box-shadow 0.2s, transform 0.2s;
}

.holland-question-card--answered {
  border-color: rgba(15, 159, 122, 0.32);
  box-shadow: 0 12px 28px rgba(15, 159, 122, 0.09);
}

.holland-question-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.holland-question-badge {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.holland-question-number {
  display: inline-block;
  min-height: 28px;
  background: #eef5ff;
  color: #2563eb;
  font-size: 12px;
  font-weight: 700;
  padding: 6px 10px;
  border-radius: 999px;
}

.holland-question-type {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  font-size: 12px;
  color: #667085;
  background: #f6f8fb;
  padding: 5px 9px;
  border-radius: 999px;
}

.holland-question-done {
  color: #0f9f7a;
}

.holland-question-text {
  font-size: 16px;
  line-height: 1.65;
  color: #172033;
  font-weight: 700;
  margin-bottom: 18px;
  padding: 0 2px;
}

/* ---- 评分栏 ---- */
.holland-score-bar {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.holland-score-caption {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.holland-score-label {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
}

.holland-score-label--left {
  color: #d85c4a;
}

.holland-score-label--right {
  color: #0f9f7a;
}

.holland-score-buttons {
  display: grid;
  grid-template-columns: repeat(5, minmax(44px, 1fr));
  gap: 8px;
  width: 100%;
}

.holland-score-btn {
  width: 100%;
  min-width: 44px;
  height: 46px;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 14px;
  font-size: 15px;
  font-weight: 800;
  cursor: pointer;
  transition: all 0.2s ease;
  user-select: none;
  border: 2px solid transparent;
  appearance: none;
  outline: none;
}

/* 默认状态 */
.holland-score-btn.bg-gray-100 {
  background: #f6f8fb;
  color: #667085;
  border-color: #e1e8f0;
}

.holland-score-btn.bg-gray-100:hover,
.holland-score-btn.bg-gray-100:focus-visible {
  background: #e8f0fe;
  color: #2563eb;
  border-color: #9cc2ff;
}

.holland-score-btn.bg-gray-100:active {
  transform: scale(0.92);
}

/* 选中状态 */
.holland-score-btn.bg-blue-500 {
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  color: #fff;
  border-color: transparent;
  box-shadow: 0 8px 18px rgba(37, 99, 235, 0.24);
  transform: translateY(-1px);
}

.holland-score-btn.bg-blue-500:active {
  transform: scale(0.98);
}

.holland-score-num {
  line-height: 1;
}

/* ---- 底部按钮 ---- */
.holland-bottom-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-top: 1px solid rgba(0, 0, 0, 0.05);
  padding: 12px 16px;
  padding-bottom: max(12px, env(safe-area-inset-bottom));
  display: flex;
  gap: 12px;
  box-shadow: 0 -14px 32px rgba(21, 32, 51, 0.08);
}

.holland-btn {
  flex: 1;
  height: 48px;
  font-size: 15px;
  font-weight: 700;
}

.holland-btn--primary {
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  border: none;
}

.holland-btn--primary:disabled {
  opacity: 0.45;
}

.holland-btn--submit {
  background: linear-gradient(135deg, #0f9f7a 0%, #08745d 100%);
}

/* ---- 移动端适配 ---- */
@media screen and (max-width: 375px) {
  .holland-hero {
    margin: 12px 12px 0;
    padding: 14px;
  }

  .holland-question-list {
    padding: 10px 12px;
    gap: 10px;
  }

  .holland-question-card {
    padding: 14px 12px;
    border-radius: 12px;
  }

  .holland-question-text {
    font-size: 15px;
  }

  .holland-score-btn {
    height: 44px;
    font-size: 14px;
  }

  .holland-score-buttons {
    gap: 5px;
  }

  .holland-progress-section {
    margin: 10px 12px 0;
    padding: 12px;
  }
}

@media screen and (min-width: 414px) {
  .holland-question-card {
    padding: 20px 18px;
  }

  .holland-score-btn {
    height: 48px;
  }
}
</style>
