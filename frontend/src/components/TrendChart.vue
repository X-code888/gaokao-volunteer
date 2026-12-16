<template>
  <div ref="chartRef" class="trend-chart" :style="{ height: height + 'px' }"></div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch, nextTick } from 'vue'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
  CanvasRenderer,
])

interface TrendDataPoint {
  year: number
  value: number
  label?: string
  isReferenceScore?: boolean
}

const props = withDefaults(
  defineProps<{
    data: TrendDataPoint[]
    title?: string
    valueLabel?: string
    color?: string
    height?: number
    invertY?: boolean
  }>(),
  {
    color: '#1677ff',
    height: 200,
    invertY: false,
  }
)

const chartRef = ref<HTMLElement>()
let chart: echarts.ECharts | null = null

function initChart() {
  if (!chartRef.value) return
  chart = echarts.init(chartRef.value)
  updateChart()
}

function updateChart() {
  if (!chart || !props.data?.length) return

  const years = props.data.map((d) => d.label || `${d.year}年`)
  const values = props.data.map((d) => d.value)

  // 根据数据范围自动调整Y轴
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const padding = range * 0.1  // 上下留10%空间
  const yMin = Math.max(0, Math.floor((min - padding) / 10) * 10)  // 向下取整到10的倍数
  const yMax = Math.ceil((max + padding) / 10) * 10  // 向上取整到10的倍数

  chart.setOption({
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown) => {
        const p = Array.isArray(params) ? params[0] : null
        if (!p) return ''
        const item = props.data[p.dataIndex ?? 0]
        const suffix = item?.isReferenceScore ? '（参考）' : ''
        return `${p.name}<br/>${props.valueLabel || '数值'}${suffix}: <b>${p.value}</b>`
      },
    },
    grid: {
      left: 50,
      right: 20,
      top: 20,
      bottom: 30,
    },
    xAxis: {
      type: 'category',
      data: years,
      axisLabel: { fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      name: props.valueLabel || '',
      min: yMin,
      max: yMax,
      inverse: props.invertY,
      nameTextStyle: { fontSize: 11 },
      axisLabel: { fontSize: 11 },
    },
    series: [
      {
        type: 'line',
        data: values,
        smooth: true,
        symbol: 'circle',
        symbolSize: 6,
        areaStyle: {
          opacity: 0.15,
          color: props.color,
        },
        lineStyle: {
          width: 2,
          color: props.color,
        },
        itemStyle: {
          color: props.color,
        },
      },
    ],
  })
}

onMounted(() => {
  nextTick(() => initChart())
})

watch(
  () => props.data,
  () => updateChart(),
  { deep: true }
)

onUnmounted(() => {
  chart?.dispose()
  chart = null
})
</script>

<style scoped>
.trend-chart {
  width: 100%;
}
</style>
