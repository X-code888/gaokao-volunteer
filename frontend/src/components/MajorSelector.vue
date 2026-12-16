<template>
  <div class="major-selector">
    <!-- 触发入口 -->
    <van-cell
      title="选择目标专业"
      is-link
      :value="selectedMajors.length > 0 ? `已选 ${selectedMajors.length} 个` : ''"
      placeholder="点击选择专业（可多选）"
      @click="showPopup = true"
    />

    <!-- 已选专业标签 -->
    <div v-if="selectedMajors.length > 0" class="selected-tags">
      <van-tag
        v-for="major in selectedMajors"
        :key="major"
        type="primary"
        size="medium"
        closable
        class="selected-tag"
        @close="removeMajor(major)"
      >
        {{ major }}
      </van-tag>
    </div>

    <!-- 统一选择弹窗 -->
    <van-popup v-model:show="showPopup" position="bottom" round :style="{ maxHeight: '85vh' }">
      <div class="popup-container">
        <!-- 弹窗标题 -->
        <div class="popup-header">
          <span class="popup-title">选择目标专业</span>
          <span class="popup-close" @click="showPopup = false">完成</span>
        </div>

        <!-- 热门专业快捷选择（搜索时隐藏，选了专业也显示） -->
        <div v-if="!searchText" class="hot-majors-section">
          <div class="hot-majors-label">🚀 国家战略级</div>
          <div class="hot-majors-tags">
            <van-tag
              v-for="major in tier1Majors"
              :key="major"
              :type="isMajorSelected(major) ? 'danger' : 'default'"
              size="medium"
              class="hot-tag"
              @click="toggleMajor(major)"
            >
              {{ major }}
            </van-tag>
          </div>
          <div class="hot-majors-label" style="margin-top: 8px;">🔥 传统强势热门</div>
          <div class="hot-majors-tags">
            <van-tag
              v-for="major in tier2Majors"
              :key="major"
              :type="isMajorSelected(major) ? 'warning' : 'default'"
              size="medium"
              class="hot-tag"
              @click="toggleMajor(major)"
            >
              {{ major }}
            </van-tag>
          </div>
          <div class="hot-majors-label" style="margin-top: 8px;">🎯 真正稳就业</div>
          <div class="hot-majors-tags">
            <van-tag
              v-for="major in tier3Majors"
              :key="major"
              :type="isMajorSelected(major) ? 'success' : 'default'"
              size="medium"
              class="hot-tag"
              @click="toggleMajor(major)"
            >
              {{ major }}
            </van-tag>
          </div>
          <div class="hot-majors-label" style="margin-top: 8px;">📚 师范方向</div>
          <div class="hot-majors-tags">
            <van-tag
              v-for="major in tier4Majors"
              :key="major"
              :type="isMajorSelected(major) ? 'primary' : 'default'"
              size="medium"
              class="hot-tag"
              @click="toggleMajor(major)"
            >
              {{ major }}
            </van-tag>
          </div>
        </div>

        <!-- 搜索框 -->
        <van-search
          v-model="searchText"
          placeholder="搜索专业名称"
          shape="round"
          :show-action="false"
        />

        <!-- 搜索结果列表 -->
        <div v-if="searchText.trim()" class="search-results">
          <div v-if="searchResults.length === 0" class="empty-hint">未找到匹配的专业</div>
          <van-cell-group v-else>
            <van-cell
              v-for="major in searchResults"
              :key="major"
              :title="major"
              clickable
              @click="toggleMajor(major)"
            >
              <template #right-icon>
                <van-checkbox :model-value="selectedMajors.includes(major)" shape="square" />
              </template>
            </van-cell>
          </van-cell-group>
        </div>

        <!-- 树形结构浏览 -->
        <div v-else class="tree-browser">
          <!-- 快速门类导航 -->
          <div class="door-tabs">
            <div
              v-for="(door, idx) in majorTree"
              :key="door.door"
              class="door-tab"
              :class="{ active: expandedDoorIdx === idx }"
              @click="toggleDoor(idx)"
            >
              {{ simplifyDoorName(door.door) }}
            </div>
          </div>

          <!-- 当前门类下的专业类和专业 -->
          <div class="door-content">
            <template v-if="currentDoor">
              <van-collapse v-model="expandedCategories" accordion>
                <van-collapse-item
                  v-for="cat in currentDoor.categories"
                  :key="cat.category"
                  :name="cat.category"
                  :title="cat.category"
                  :value="getCategorySelectedCount(cat) > 0 ? `${getCategorySelectedCount(cat)}个` : ''"
                >
                  <div class="major-tags">
                    <van-tag
                      v-for="major in getDedupedMajors(cat.majors)"
                      :key="major"
                      :type="isMajorSelected(major) ? 'primary' : 'default'"
                      size="medium"
                      class="selectable-tag"
                      @click="toggleMajor(major)"
                    >
                      {{ major }}
                    </van-tag>
                  </div>
                </van-collapse-item>
              </van-collapse>
            </template>
            <div v-else class="empty-hint">请从上方选择一个门类</div>
          </div>
        </div>
      </div>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';

// 树形数据类型
interface CategoryNode {
  category: string;
  majors: string[];
}

interface DoorNode {
  door: string;
  categories: CategoryNode[];
}

const props = defineProps<{
  modelValue: string[];
  majorTree: DoorNode[];
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: string[]): void;
}>();

// 双向绑定
const selectedMajors = computed({
  get: () => props.modelValue,
  set: (val) => emit('update:modelValue', val),
});

// 弹窗状态
const showPopup = ref(false);
const searchText = ref('');
const expandedDoorIdx = ref<number>(0);
const expandedCategories = ref<string>('');

// 第一梯队：国家战略级热门专业
const tier1Majors = [
  '集成电路设计与集成系统', '微电子科学与工程', '网络空间安全',
  '人工智能', '新能源科学与工程', '机器人工程', '车辆工程',
];
// 第二梯队：传统强势热门专业
const tier2Majors = [
  '计算机科学与技术', '软件工程', '数据科学与大数据技术',
  '电子信息工程', '电气工程及其自动化', '临床医学', '口腔医学',
];
// 第三梯队：真正的稳就业专业
const tier3Majors = [
  '能源与动力工程', '护理学', '审计学', '水利水电工程',
  '给排水科学与工程', '交通运输', '法学',
];
// 第四梯队：师范方向（紧缺学科，括号版本用于显示，匹配时自动处理）
const tier4Majors = [
  '数学与应用数学（师范）', '物理学（师范）', '计算机科学与技术（师范）',
  '地理科学（师范）', '生物科学（师范）', '化学（师范）',
  '科学教育（师范）', '思想政治教育（师范）',
];

// 当前展开的门类
const currentDoor = computed(() => {
  return props.majorTree[expandedDoorIdx.value] || null;
});

// 搜索结果（不去重：搜索时显示所有变体，包括括号版本）
const searchResults = computed(() => {
  const keyword = searchText.value.trim().toLowerCase();
  if (!keyword) return [];

  const results: string[] = [];
  for (const door of props.majorTree) {
    for (const cat of door.categories) {
      for (const major of cat.majors) {
        if (major.toLowerCase().includes(keyword)) {
          results.push(major);
          if (results.length >= 100) return results;
        }
      }
    }
  }
  return results;
});

// 获取某个专业类已选数量（支持模糊匹配）
function getCategorySelectedCount(cat: CategoryNode): number {
  const selected = new Set(selectedMajors.value);
  return cat.majors.filter(m => {
    const clean = m.replace(/[\(（].*$/, '').trim();
    return selected.has(m) || selected.has(clean);
  }).length;
}

// 判断去重后的专业名是否已选（精确匹配 or 任意括号版本已选）
function isMajorSelected(cleanName: string): boolean {
  if (selectedMajors.value.includes(cleanName)) return true;
  return selectedMajors.value.some(m => m.replace(/[\(（].*$/, '').trim() === cleanName);
}

// 去重：去掉括号后缀，只保留干净的大方向名
// "云计算技术应用（华为班）" → "云计算技术应用"
// "云计算技术" → "云计算技术"（本身没括号，保留）
function getDedupedMajors(majors: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const major of majors) {
    const clean = major.replace(/[\(（].*$/, '').trim();
    if (!seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

// 简化门类名称：去掉"大类"和"与"，显示更简洁
// "电子与信息大类" → "电子信息"
// "公共管理与服务大类" → "公共管理服务"
// "工学" → "工学"（本身短，不变）
function simplifyDoorName(name: string): string {
  return name.replace(/大类/g, '').replace(/与/g, '');
}

// 切换门类
function toggleDoor(idx: number) {
  expandedDoorIdx.value = idx;
  expandedCategories.value = ''; // 切换门类时收起专业类
}

// 切换专业选择
function toggleMajor(major: string) {
  const arr = [...selectedMajors.value];
  const idx = arr.indexOf(major);
  if (idx >= 0) {
    arr.splice(idx, 1);
  } else {
    arr.push(major);
  }
  selectedMajors.value = arr;
}

// 移除已选专业
function removeMajor(major: string) {
  selectedMajors.value = selectedMajors.value.filter(m => m !== major);
}
</script>

<style scoped>
.major-selector {
  padding: 0;
}

.selected-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 16px 12px;
}

.selected-tag {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.popup-container {
  display: flex;
  flex-direction: column;
  height: 70vh;
}

.popup-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid #f0f0f0;
}

.popup-title {
  font-size: 16px;
  font-weight: 600;
  color: #323233;
}

.popup-close {
  font-size: 14px;
  color: #1677ff;
  cursor: pointer;
}

.tree-browser {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.door-tabs {
  width: 88px;
  flex-shrink: 0;
  overflow-y: auto;
  background: #f7f8fa;
  border-right: 1px solid #f0f0f0;
}

.door-tab {
  padding: 10px 6px;
  font-size: 11px;
  color: #646566;
  text-align: center;
  cursor: pointer;
  border-bottom: 1px solid #f0f0f0;
  transition: all 0.2s;
  word-break: break-all;
  line-height: 1.3;
}

.door-tab.active {
  background: #fff;
  color: #1677ff;
  font-weight: 600;
  border-right-color: #fff;
}

.door-content {
  flex: 1;
  overflow-y: auto;
  padding-bottom: 20px;
}

.search-results {
  flex: 1;
  overflow-y: auto;
}

.major-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 4px 0;
}

.selectable-tag {
  cursor: pointer;
  user-select: none;
  transition: all 0.15s ease;
}

.selectable-tag:active {
  opacity: 0.7;
  transform: scale(0.96);
}

.empty-hint {
  text-align: center;
  padding: 40px 16px;
  color: #969799;
  font-size: 14px;
}

/* 热门专业区域 */
.hot-majors-section {
  padding: 12px 16px;
  border-bottom: 1px solid #f0f0f0;
  flex-shrink: 0;
}

.hot-majors-label {
  font-size: 13px;
  font-weight: 600;
  color: #323233;
  margin-bottom: 8px;
}

.hot-majors-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.hot-tag {
  cursor: pointer;
  transition: all 0.15s ease;
}

.hot-tag:active {
  opacity: 0.7;
  transform: scale(0.96);
}
</style>
