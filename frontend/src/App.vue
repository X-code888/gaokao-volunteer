<template>
  <div class="app-shell" :class="{ 'app-shell--tabbar': showTabbar }">
    <router-view v-slot="{ Component }">
      <keep-alive :include="cachedPages">
        <component :is="Component" />
      </keep-alive>
    </router-view>

    <van-tabbar
      v-if="showTabbar"
      route
      fixed
      safe-area-inset-bottom
      class="app-tabbar"
    >
      <van-tabbar-item to="/" icon="wap-home-o" name="home">首页</van-tabbar-item>
      <van-tabbar-item to="/recommend" icon="orders-o" name="recommend">推荐</van-tabbar-item>
      <van-tabbar-item to="/colleges" icon="shop-o" name="college-list">院校</van-tabbar-item>
      <van-tabbar-item to="/majors" icon="description" name="major-list" @click="goMajorList">专业</van-tabbar-item>
      <van-tabbar-item to="/profile" icon="user-o" name="profile">我的</van-tabbar-item>
    </van-tabbar>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUserStore } from '@/stores/user.store'

// 需要缓存的页面组件名称
const cachedPages = ref([
  'AiReportPage',
  'HomePage',
  'ProfilePage',
])

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()
const tabbarRouteNames = new Set(['home', 'recommend', 'college-list', 'major-list', 'profile'])

const showTabbar = computed(() => {
  const routeName = typeof route.name === 'string' ? route.name : ''
  return userStore.isLoggedIn && tabbarRouteNames.has(routeName)
})

function goMajorList() {
  if (route.name !== 'major-list') {
    router.push({ name: 'major-list' })
  }
}
</script>
