<template>
  <div class="page-container">
    <van-nav-bar
      title="霍兰德测试结果"
      left-arrow
      @click-left="$router.back()"
      class="result-nav"
    />

    <!-- 无结果 -->
    <van-empty v-if="!result" description="暂无测试结果">
      <van-button round type="primary" @click="$router.push('/test/holland')">
        开始测试
      </van-button>
    </van-empty>

    <template v-else>
      <!-- 雷达图区域 -->
      <div class="radar-section">
        <div class="result-code-card">
          <div class="result-code-label">
            <van-icon name="certificate" size="16" />
            你的兴趣代码
          </div>
          <div class="result-code">{{ result.threeCode }}</div>
          <div class="result-code-desc">前三项兴趣倾向越突出，越适合作为专业探索的优先方向。</div>
        </div>

        <!-- SVG 雷达图 -->
        <div class="radar-wrapper">
          <svg :width="svgSize" :height="svgSize" :viewBox="`0 0 ${svgSize} ${svgSize}`" class="radar-svg">
            <!-- 背景网格 -->
            <polygon
              v-for="level in 5"
              :key="'bg-' + level"
              :points="getPolygonPoints(level * 20)"
              fill="none"
              stroke="#d9e3ee"
              stroke-width="1"
            />
            <!-- 轴线 -->
            <line
              v-for="(_, i) in radarLabels"
              :key="'axis-' + i"
              :x1="center"
              :y1="center"
              :x2="getPoint(i, 100).x"
              :y2="getPoint(i, 100).y"
              stroke="#d9e3ee"
              stroke-width="1"
            />
            <!-- 数据区域 -->
            <polygon
              :points="dataPolygonPoints"
              fill="rgba(37, 99, 235, 0.16)"
              stroke="#2563eb"
              stroke-width="2"
            />
            <!-- 数据点 -->
            <circle
              v-for="(point, i) in dataPoints"
              :key="'point-' + i"
              :cx="point.x"
              :cy="point.y"
              r="4"
              fill="#0f9f7a"
            />
            <!-- 标签 -->
            <text
              v-for="(label, i) in radarLabels"
              :key="'label-' + i"
              :x="getLabelPosition(i).x"
              :y="getLabelPosition(i).y"
              :text-anchor="getLabelAnchor(i)"
              dominant-baseline="middle"
              class="radar-label"
              :fill="isHighest(i) ? '#2563eb' : '#667085'"
            >
              {{ label.name }}({{ getScore(i) }}/50)
            </text>
          </svg>
        </div>
      </div>

      <!-- 霍兰德代码说明 -->
      <div class="result-card">
        <div class="card-header">
          <div class="card-icon card-icon--indigo">
            <van-icon name="certificate" size="16" />
          </div>
          <div class="card-title">您的霍兰德代码: {{ result.threeCode }}</div>
        </div>
        <div class="card-desc">
          霍兰德职业兴趣理论将人格分为6种类型，您的代码代表您最突出的三种特质组合。
        </div>
        <div class="type-list">
          <div v-for="(type, i) in hollandTypeDetails" :key="type.key"
               class="type-item"
               :class="i === 0 ? 'type-item-active' : ''">
            <div class="type-header">
              <div class="type-name-row">
                <span class="type-key" :class="i === 0 ? 'type-key-active' : ''">{{ type.key }}</span>
                <span class="type-name" :class="i === 0 ? 'type-name-active' : ''">{{ type.name }}</span>
                <van-tag v-if="i === 0" type="primary">主导</van-tag>
              </div>
              <span class="type-score" :class="i === 0 ? 'type-score-active' : ''">{{ type.score }}/50 ({{ type.percent }}%)</span>
            </div>
            <div class="type-desc">{{ type.desc }}</div>
          </div>
        </div>
      </div>

      <!-- 主导类型解读 -->
      <div class="result-card">
        <div class="card-header">
          <div class="card-icon card-icon--blue">
            <van-icon name="description-o" size="16" />
          </div>
          <div class="card-title">主导类型解读</div>
        </div>
        <div class="card-text">{{ result.interpretation.primary }}</div>
      </div>

      <!-- 组合解读 -->
      <div class="result-card">
        <div class="card-header">
          <div class="card-icon card-icon--green">
            <van-icon name="cluster-o" size="16" />
          </div>
          <div class="card-title">组合解读</div>
        </div>
        <div class="card-text">{{ result.interpretation.combination }}</div>
      </div>

      <!-- 相关专业推荐 -->
      <div class="result-card mb-20">
        <div class="card-header">
          <div class="card-icon card-icon--orange">
            <van-icon name="bookmark-o" size="16" />
          </div>
          <div class="card-title">相关专业推荐</div>
        </div>
        <div v-if="result.relatedMajors.length > 0" class="major-tags">
          <span
            v-for="major in result.relatedMajors"
            :key="major"
            class="major-tag"
          >
            {{ major }}
          </span>
        </div>
        <div v-else class="major-empty">暂无专业推荐，可结合主导类型在院校推荐中继续筛选。</div>
      </div>

      <!-- 底部按钮 -->
      <div class="bottom-bar">
        <van-button round plain type="default" class="flex-1 result-action" @click="$router.push('/test/holland')">
          重新测试
        </van-button>
        <van-button round plain type="danger" class="flex-1 result-action" :loading="clearing" @click="clearCurrentResult">
          清空结果
        </van-button>
        <van-button round type="primary" class="flex-1 result-action result-action--primary" @click="$router.push('/')">
          返回首页
        </van-button>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { showConfirmDialog, showSuccessToast, showToast } from 'vant';
import { clearHollandResults, getHollandResults } from '@/services/test.service';
import { useUserStore } from '@/stores/user.store';
import type { HollandResultVo, HollandScores } from '@/types/test.type';

const userStore = useUserStore();

// ========== State ==========
const result = ref<HollandResultVo | null>(null);
const clearing = ref(false);

// ========== 雷达图配置 ==========
const svgSize = 340;
const center = svgSize / 2;
const maxRadius = 95;

const radarLabels = [
  { key: 'R', name: '现实型' },
  { key: 'I', name: '研究型' },
  { key: 'A', name: '艺术型' },
  { key: 'S', name: '社会型' },
  { key: 'E', name: '企业型' },
  { key: 'C', name: '常规型' },
];

/** 获取角度上的点坐标 (index: 0-5, percent: 0-100) */
function getPoint(index: number, percent: number) {
  const angle = (Math.PI * 2 * index) / 6 - Math.PI / 2;
  const r = (percent / 100) * maxRadius;
  return {
    x: center + r * Math.cos(angle),
    y: center + r * Math.sin(angle),
  };
}

/** 生成多边形点字符串 (level: 0-100) */
function getPolygonPoints(level: number): string {
  return radarLabels
    .map((_, i) => {
      const p = getPoint(i, level);
      return `${p.x},${p.y}`;
    })
    .join(' ');
}

/** 获取所有类型的分数 */
function getAllScores(): number[] {
  if (!result.value) return [];
  return radarLabels.map((label) => {
    const key = label.key as keyof HollandScores;
    return result.value!.scores[key] || 0;
  });
}

/** 获取分数对应的百分比（按相对比例，最低分≠0%） */
function getScorePercent(index: number): number {
  if (!result.value) return 0;
  const scores = getAllScores();
  if (scores.length === 0) return 0;
  const maxScore = Math.max(...scores);
  const minScore = Math.min(...scores);
  const score = scores[index] ?? 0;
  // 如果最高分和最低分相同（所有人分数一样），统一显示50%
  if (maxScore === minScore) return 50;
  // 否则按相对比例 20%-100% 映射（最低分显示20%，最高分100%）
  return 20 + ((score - minScore) / (maxScore - minScore)) * 80;
}

/** 获取分数值 */
function getScore(index: number): number {
  if (!result.value) return 0;
  const label = radarLabels[index];
  if (!label) return 0;
  const key = label.key as keyof HollandScores;
  return result.value.scores[key] ?? 0;
}

/** 判断是否为最高分类型 */
function isHighest(index: number): boolean {
  if (!result.value) return false;
  const label = radarLabels[index];
  return Boolean(label && label.key === result.value.code);
}

/** 数据多边形顶点 */
const dataPoints = computed(() =>
  radarLabels.map((_, i) => getPoint(i, getScorePercent(i))),
);

/** 数据多边形点字符串 */
const dataPolygonPoints = computed(() =>
  dataPoints.value.map((p) => `${p.x},${p.y}`).join(' '),
);

/** 标签位置（往外偏移，留出文字空间） */
function getLabelPosition(index: number) {
  const labelOffset = 118;
  const p = getPoint(index, labelOffset);
  const angle = (Math.PI * 2 * index) / 6 - Math.PI / 2;
  const yShift = Math.abs(Math.sin(angle)) > 0.9 ? (Math.sin(angle) > 0 ? 10 : -6) : 0;
  return { x: p.x, y: p.y + yShift };
}

/** 根据标签位置返回 text-anchor */
function getLabelAnchor(index: number): string {
  const angle = (Math.PI * 2 * index) / 6 - Math.PI / 2;
  const cos = Math.cos(angle);
  if (cos > 0.3) return 'start';   // 右侧
  if (cos < -0.3) return 'end';    // 左侧
  return 'middle';                  // 顶部/底部
}

// ========== 霍兰德类型详情 ==========
const hollandTypeDescriptions: Record<string, string> = {
  R: '喜欢动手操作、使用工具和机器，擅长体力活动和实际操作，适合工程技术类工作',
  I: '喜欢思考、分析和探索，善于观察和推理，适合科学研究和学术工作',
  A: '喜欢创造、表达和想象，富有创造力和审美能力，适合艺术设计类工作',
  S: '喜欢帮助、教导和服务他人，善于沟通和协作，适合教育社会类工作',
  E: '喜欢领导、说服和管理，具有组织能力和商业头脑，适合经营管理类工作',
  C: '喜欢组织、数据和细节，做事细致规范有条理，适合财务行政类工作',
};

/** 霍兰德类型详情（按分数降序排列） */
const hollandTypeDetails = computed(() => {
  if (!result.value) return [];
  const types = radarLabels.map((label, i) => ({
    key: label.key,
    name: label.name,
    score: getScore(i),
    percent: Math.round((getScore(i) / 50) * 100),
    desc: hollandTypeDescriptions[label.key] || '',
  }));
  return types.sort((a, b) => b.score - a.score);
});

async function clearCurrentResult() {
  if (clearing.value) return;
  try {
    await showConfirmDialog({
      title: '清空霍兰德结果',
      message: '只会清空当前登录账号的霍兰德测试结果，不影响其他账号。清空后可以重新测试。',
      confirmButtonText: '确认清空',
      cancelButtonText: '取消',
      confirmButtonColor: '#ee0a24',
    });
  } catch {
    return;
  }

  clearing.value = true;
  try {
    const res = await clearHollandResults();
    result.value = null;
    sessionStorage.removeItem('hollandResult');
    userStore.clearHollandCode();
    showSuccessToast(res.deleted > 0 ? '已清空当前账号的测试结果' : '当前账号暂无测试结果');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '清空失败';
    showToast(message);
  } finally {
    clearing.value = false;
  }
}

// ========== Lifecycle ==========
onMounted(async () => {
  // 优先从 sessionStorage 读取（刚提交的结果）
  const cached = sessionStorage.getItem('hollandResult');
  if (cached) {
    try {
      const cachedResult = JSON.parse(cached);
      result.value = cachedResult;
      userStore.setHollandCode(cachedResult?.code || null);
      sessionStorage.removeItem('hollandResult');
      return;
    } catch {
      // ignore
    }
  }

  // 否则从 API 获取历史结果
  if (!userStore.isLoggedIn) {
    showToast('请先登录');
    return;
  }

  try {
    const results = await getHollandResults();
    if (results.length > 0) {
      const latest = results[0];
      if (!latest) return;
      // 根据分数生成解读
      const scores = latest.scores as HollandScores;
      const types = Object.entries(scores).sort((a, b) => b[1] - a[1]);
      const topType = types[0];
      const top3 = types.slice(0, 3);

      const interpretationMap: Record<string, string> = {
        R: '您属于现实型(R)人格，喜欢动手操作和实际工作。适合从事工程技术、机械制造、建筑施工等需要动手能力和实际操作的岗位。',
        I: '您属于研究型(I)人格，喜欢思考和探索未知。适合从事科学研究、数据分析、软件开发等需要逻辑思维和分析能力的岗位。',
        A: '您属于艺术型(A)人格，富有创造力和想象力。适合从事设计、艺术创作、媒体制作等需要创意表达的岗位。',
        S: '您属于社会型(S)人格，喜欢与人交往和帮助他人。适合从事教育、咨询、社会工作等需要沟通和服务能力的岗位。',
        E: '您属于企业型(E)人格，喜欢领导和管理。适合从事管理、市场营销、创业等需要组织和领导能力的岗位。',
        C: '您属于常规型(C)人格，做事细致有条理。适合从事财务、行政、数据分析等需要规范和细节的岗位。',
      };

      const topTypeCode = topType?.[0] || latest.code || '';
      const primaryInterpretation = interpretationMap[topTypeCode] || '';
      const comboInterpretation = `您的前三型代码为${top3.map(t => t[0]).join('')}，这意味着您同时具备${top3.map(t => {
        const names: Record<string, string> = { R: '现实型', I: '研究型', A: '艺术型', S: '社会型', E: '企业型', C: '常规型' };
        return names[t[0]] || t[0];
      }).join('、')}的特质，适合综合性较强的职业方向。`;

      result.value = {
        scores,
        code: latest.code,
        threeCode: latest.threeCode,
        interpretation: { primary: primaryInterpretation, combination: comboInterpretation },
        relatedMajors: [],
      };
      userStore.setHollandCode(latest.code || null);
    } else {
      userStore.clearHollandCode();
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '获取结果失败';
    showToast(message);
  }
});
</script>

<style scoped>
.page-container {
  min-height: 100vh;
  background:
    radial-gradient(circle at 88% 0%, rgba(15, 159, 122, 0.12), transparent 28%),
    linear-gradient(180deg, #f8fbff 0%, #eef4f7 100%);
  padding-bottom: 92px;
  color: #172033;
}

.result-nav {
  position: sticky;
  top: 0;
  z-index: 20;
  --van-nav-bar-background: rgba(255, 255, 255, 0.96);
  --van-nav-bar-title-text-color: #172033;
  --van-nav-bar-icon-color: #2563eb;
}

:deep(.result-nav .van-nav-bar__content) {
  min-height: 48px;
}

.radar-section {
  background: rgba(255, 255, 255, 0.98);
  margin: 14px 16px 0;
  border: 1px solid rgba(37, 99, 235, 0.08);
  border-radius: 20px;
  padding: 16px 10px 12px;
  box-shadow: 0 14px 34px rgba(21, 32, 51, 0.08);
  overflow: hidden;
}

.result-code-card {
  margin: 0 6px 8px;
  padding: 16px;
  border-radius: 18px;
  color: #fff;
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  box-shadow: 0 14px 28px rgba(37, 99, 235, 0.2);
}

.result-code-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.86);
}

.result-code {
  margin-top: 6px;
  font-size: 42px;
  line-height: 1;
  font-weight: 900;
  letter-spacing: 0;
}

.result-code-desc {
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.5;
  color: rgba(255, 255, 255, 0.82);
}

.radar-wrapper {
  display: flex;
  justify-content: center;
  padding: 6px 0 2px;
  overflow: hidden;
}

.radar-svg {
  width: min(100%, 340px);
  height: auto;
  overflow: visible;
}

.radar-label {
  font-size: 10px;
  font-weight: 700;
}

.result-card {
  background: rgba(255, 255, 255, 0.98);
  margin: 12px 16px 0;
  border: 1px solid rgba(21, 32, 51, 0.06);
  border-radius: 18px;
  padding: 16px;
  box-shadow: 0 10px 26px rgba(21, 32, 51, 0.06);
}

.card-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.card-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 12px;
  flex: 0 0 34px;
}

.card-icon--indigo {
  color: #4338ca;
  background: #eef2ff;
}

.card-icon--blue {
  color: #2563eb;
  background: #eef5ff;
}

.card-icon--green {
  color: #0f9f7a;
  background: #e8faf4;
}

.card-icon--orange {
  color: #d97706;
  background: #fff7ed;
}

.card-title {
  font-size: 16px;
  font-weight: 800;
  color: #172033;
  line-height: 1.35;
}

.card-desc {
  font-size: 13px;
  color: #667085;
  line-height: 1.7;
  margin-bottom: 12px;
}

.card-text {
  font-size: 14px;
  color: #4d5a6a;
  line-height: 1.8;
}

.type-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.type-item {
  border: 1px solid #e1e8f0;
  border-radius: 14px;
  padding: 12px;
  background: #fbfdff;
}

.type-item-active {
  border-color: rgba(37, 99, 235, 0.32);
  background: linear-gradient(180deg, #eef5ff 0%, #f8fbff 100%);
}

.type-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}

.type-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.type-key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 10px;
  background: #eef2f7;
  font-size: 16px;
  font-weight: 700;
  color: #344054;
}

.type-key-active {
  color: #fff;
  background: #2563eb;
}

.type-name {
  font-size: 14px;
  font-weight: 700;
  color: #344054;
}

.type-name-active {
  color: #2563eb;
}

.type-score {
  font-size: 13px;
  font-weight: 700;
  color: #667085;
  white-space: nowrap;
}

.type-score-active {
  color: #2563eb;
}

.type-desc {
  font-size: 12px;
  color: #667085;
  line-height: 1.65;
}

.major-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.major-tag {
  display: inline-block;
  min-height: 34px;
  background: #eef5ff;
  color: #2563eb;
  border: 1px solid rgba(37, 99, 235, 0.12);
  font-size: 13px;
  padding: 7px 12px;
  border-radius: 999px;
}

.major-empty {
  padding: 14px;
  border-radius: 14px;
  background: #f8fafc;
  color: #667085;
  font-size: 13px;
  line-height: 1.6;
}

.bottom-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  background: rgba(255, 255, 255, 0.96);
  border-top: 1px solid rgba(21, 32, 51, 0.08);
  padding: 12px 16px;
  display: flex;
  gap: 12px;
  padding-bottom: max(12px, env(safe-area-inset-bottom));
  box-shadow: 0 -14px 32px rgba(21, 32, 51, 0.08);
}

.result-action {
  height: 48px;
  font-size: 15px;
  font-weight: 700;
}

.result-action--primary {
  background: linear-gradient(135deg, #2563eb 0%, #0f9f7a 100%);
  border: none;
}

@media (max-width: 375px) {
  .radar-section,
  .result-card {
    margin-left: 12px;
    margin-right: 12px;
  }

  .result-code {
    font-size: 38px;
  }

  .type-header {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
