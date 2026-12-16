<template>
  <div class="page-container agent-redirect-page">
    <van-nav-bar title="代理通道" />
    <section class="surface-card redirect-card">
      <van-loading type="spinner" />
      <div>
        <div class="redirect-title">正在进入登录页</div>
        <div class="redirect-note">请先登录或注册，再继续完善高考档案。</div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'AgentPublicPage' })

import { onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { saveAgentCode } from '@/utils/agentContext'

const route = useRoute()
const router = useRouter()

onMounted(() => {
  const code = saveAgentCode(route.params.agentCode)
  router.replace({ name: 'login', query: { agentCode: code || undefined, redirect: '/billing' } })
})
</script>

<style scoped>
.agent-redirect-page {
  display: grid;
  align-content: start;
}

.redirect-card {
  display: flex;
  gap: 14px;
  align-items: center;
  margin: 14px;
  padding: 18px;
}

.redirect-title {
  font-size: 17px;
  font-weight: 800;
}

.redirect-note {
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.5;
}
</style>
