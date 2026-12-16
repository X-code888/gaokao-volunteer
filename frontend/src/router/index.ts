import { createRouter, createWebHistory } from 'vue-router'
import { getAuthToken, getStoredUserInfo, migrateLegacyAuthSession } from '@/utils/authStorage'
import { saveAgentCode, saveInviteCode } from '@/utils/agentContext'
import type { UserInfo } from '@/types/user.type'

function normalizeTrailingPath(path: string) {
  return path.length > 1 ? path.replace(/\/+$/, '') || '/' : path
}

function pathRequiredRole(path: string) {
  const pathname = path.split(/[?#]/)[0] || '/'
  const normalizedPath = normalizeTrailingPath(pathname)
  if (/^\/admin(?:\/|$)/.test(normalizedPath)) return 'admin'
  if (/^\/agent(?:\/|$)/.test(normalizedPath)) return 'agent'
  return ''
}

function getTokenUse(token: string) {
  try {
    const payload = token.split('.')[1]
    if (!payload) return ''
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const data = JSON.parse(atob(padded))
    return typeof data?.tokenUse === 'string' ? data.tokenUse : ''
  } catch {
    return ''
  }
}

function canOpenPath(path: string, userInfo: Pick<UserInfo, 'role'> | null, tokenUse = '') {
  const requiredRole = pathRequiredRole(path)
  return !requiredRole || (userInfo?.role === requiredRole && tokenUse === requiredRole)
}

function isAgentPath(path: string) {
  return pathRequiredRole(path) === 'agent'
}

function normalizeRedirectValue(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/'
  const hashIndex = value.indexOf('#')
  const pathWithSearch = hashIndex >= 0 ? value.slice(0, hashIndex) : value
  const hash = hashIndex >= 0 ? value.slice(hashIndex + 1) : ''
  const queryIndex = pathWithSearch.indexOf('?')
  const path = queryIndex >= 0 ? pathWithSearch.slice(0, queryIndex) : pathWithSearch
  const search = queryIndex >= 0 ? pathWithSearch.slice(queryIndex + 1) : ''
  const normalizedPath = normalizeTrailingPath(path || '/')
  return `${normalizedPath}${search ? `?${search}` : ''}${hash ? `#${hash}` : ''}`
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('@/pages/HomePage.vue')
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('@/pages/LoginPage.vue')
    },
    {
      path: '/promo',
      redirect: { name: 'home' }
    },
    {
      path: '/a/:agentCode',
      name: 'agent-public-a',
      component: () => import('@/pages/AgentPublicPage.vue'),
      meta: { public: true }
    },
    {
      path: '/:agentCode(\\d+)',
      name: 'agent-public',
      component: () => import('@/pages/AgentPublicPage.vue'),
      meta: { public: true }
    },
    {
      path: '/billing',
      name: 'billing',
      component: () => import('@/pages/BillingPage.vue')
    },
    {
      path: '/terms',
      name: 'terms',
      component: () => import('@/pages/TermsPage.vue'),
      meta: { public: true }
    },
    {
      path: '/admin',
      name: 'admin-dashboard',
      component: () => import('@/pages/AdminDashboardPage.vue')
    },
    {
      path: '/agent',
      name: 'agent-dashboard',
      component: () => import('@/pages/AgentDashboardPage.vue')
    },
    {
      path: '/profile',
      name: 'profile',
      component: () => import('@/pages/ProfilePage.vue')
    },
    {
      path: '/profile/form',
      name: 'ProfileForm',
      component: () => import('@/pages/ProfileFormPage.vue'),
      meta: { title: '个人信息' }
    },
    {
      path: '/test/holland',
      name: 'holland-test',
      component: () => import('@/pages/HollandTestPage.vue')
    },
    {
      path: '/test/result',
      name: 'test-result',
      component: () => import('@/pages/TestResultPage.vue')
    },
    {
      path: '/recommend',
      name: 'recommend',
      component: () => import('@/pages/RecommendPage.vue')
    },
    {
      path: '/ai/report',
      name: 'ai-report',
      component: () => import('@/pages/AiReportPage.vue'
      )
    },
    {
      path: '/ai/chat',
      name: 'ai-chat',
      component: () => import('@/pages/AiChatPage.vue')
    },
    {
      path: '/colleges',
      name: 'college-list',
      component: () => import('@/pages/CollegeListPage.vue')
    },
    {
      path: '/search',
      redirect: (to) => {
        const keyword = typeof to.query.keyword === 'string'
          ? to.query.keyword
          : typeof to.query.q === 'string'
            ? to.query.q
            : ''

        return {
          name: 'college-list',
          query: keyword ? { keyword } : {}
        }
      }
    },
    {
      path: '/college/:id',
      name: 'college-detail',
      component: () => import('@/pages/CollegeDetailPage.vue')
    },
    {
      path: '/majors',
      name: 'major-list',
      component: () => import('@/pages/MajorListPage.vue')
    },
    {
      path: '/majors/:id',
      name: 'major-detail',
      component: () => import('@/pages/MajorDetailPage.vue')
    },
    {
      path: '/volunteer-tables',
      name: 'volunteer-tables',
      component: () => import('@/pages/VolunteerTableHistoryPage.vue')
    },
    {
      path: '/volunteer-table/:id',
      name: 'volunteer-table-detail',
      component: () => import('@/pages/AiReportPage.vue')
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: { name: 'home' }
    }
  ]
})

router.beforeEach((to) => {
  const normalizedPath = normalizeTrailingPath(to.path)
  if (normalizedPath !== to.path) {
    return {
      path: normalizedPath,
      query: to.query,
      hash: to.hash,
      replace: true,
    }
  }

  migrateLegacyAuthSession()
  const agentCode = typeof to.query.agentCode === 'string'
    ? to.query.agentCode
    : typeof to.query.agent === 'string'
      ? to.query.agent
      : typeof to.params.agentCode === 'string'
        ? to.params.agentCode
        : ''
  if (agentCode) saveAgentCode(agentCode)
  if (typeof to.query.inviteCode === 'string') saveInviteCode(to.query.inviteCode)

  const token = getAuthToken()
  const userInfo = getStoredUserInfo<UserInfo>()
  const tokenUse = getTokenUse(token)
  const isLoginPage = to.name === 'login'
  const isPublicPage = Boolean(to.meta?.public)

  if (!token && !isLoginPage && !isPublicPage) {
    return {
      name: 'login',
      query: { redirect: to.fullPath }
    }
  }

  if (token && isLoginPage) {
    const redirect = normalizeRedirectValue(to.query.redirect)
    if (pathRequiredRole(redirect) && !canOpenPath(redirect, userInfo, tokenUse)) return true
    if (!canOpenPath(redirect, userInfo, tokenUse)) return { name: 'home' }
    return redirect === '/login' ? { name: 'home' } : redirect
  }

  if (token && !isPublicPage && !canOpenPath(to.path, userInfo, tokenUse)) {
    if (isAgentPath(to.path)) {
      return {
        name: 'login',
        query: { redirect: to.fullPath }
      }
    }
    if (pathRequiredRole(to.path) === 'admin' && userInfo?.role === 'admin') {
      return {
        name: 'login',
        query: { redirect: to.fullPath }
      }
    }
    return { name: 'home' }
  }
})

export default router
