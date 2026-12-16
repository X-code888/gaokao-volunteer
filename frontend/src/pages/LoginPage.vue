<template>
  <div class="page-container login-page">
    <van-nav-bar title="登录/注册" left-arrow @click-left="$router.back()" />

    <section class="login-hero">
      <div class="brand-mark">
        <van-icon name="records-o" />
      </div>
      <div>
        <div class="brand-title">{{ pageTitle }}</div>
        <div class="brand-subtitle">{{ pageSubtitle }}</div>
      </div>
    </section>

    <section v-if="showAgentContext" class="agent-context surface-card">
      <van-icon name="manager-o" />
      <div>
        <div class="agent-context-title">已进入代理专属通道</div>
        <div class="agent-context-note">
          <span v-if="agentPage?.displayName">{{ agentPage.displayName }}</span>
          <span v-if="agentPriceText">当前代理价：{{ agentPriceText }}</span>
        </div>
      </div>
    </section>

    <section v-if="inviteCode" class="agent-context invite-context surface-card">
      <van-icon name="friends-o" />
      <div>
        <div class="agent-context-title">已识别邀请码 {{ inviteCode }}</div>
        <div class="agent-context-note">注册后会绑定邀请关系，符合规则的订单会为邀请人产生返现记录。</div>
      </div>
    </section>

    <section class="login-panel surface-card">
      <div v-if="pageMode !== 'user'" class="login-mode-bar">
        <van-tag v-if="pageMode === 'admin'" type="primary" plain>管理员登录</van-tag>
        <van-tag v-else-if="pageMode === 'agent'" type="success" plain>代理登录</van-tag>
      </div>
      <van-tabs v-model:active="activeTab" animated swipeable shrink>
        <van-tab title="登录">
          <van-form @submit="onLogin" class="auth-form">
            <van-cell-group inset>
              <van-field
                v-model="loginForm.phone"
                :type="pageMode === 'user' ? 'tel' : 'text'"
                :label="pageMode === 'user' ? '手机号' : '账号'"
                :placeholder="pageMode === 'user' ? '请输入手机号' : '请输入账号'"
                :maxlength="pageMode === 'user' ? 11 : 80"
                clearable
                :autocomplete="pageMode === 'user' ? 'tel' : 'username'"
                :rules="loginAccountRules"
              />
              <van-field
                v-model="loginForm.password"
                type="password"
                label="密码"
                placeholder="请输入密码"
                autocomplete="current-password"
                :rules="passwordRules"
              />
            </van-cell-group>
            <div class="form-actions">
              <van-button block type="primary" native-type="submit" :loading="userStore.loading" loading-text="登录中...">
                登录并继续
              </van-button>
              <button class="text-link forgot-link" type="button" @click="activeTab = 2">忘记密码</button>
            </div>
          </van-form>
        </van-tab>

        <van-tab title="注册">
          <van-form @submit="onRegister" class="auth-form">
            <van-cell-group inset>
              <van-field
                v-model="registerForm.phone"
                type="tel"
                label="手机号"
                placeholder="请输入手机号"
                maxlength="11"
                clearable
                autocomplete="tel"
                :rules="phoneRules"
              />
              <van-field
                v-model="registerForm.smsCode"
                type="digit"
                label="验证码"
                placeholder="请输入验证码"
                maxlength="8"
                clearable
                :rules="smsCodeRules"
              >
                <template #button>
                  <van-button
                    class="code-button"
                    size="small"
                    type="primary"
                    plain
                    native-type="button"
                    :loading="smsSending.register"
                    :disabled="countdowns.register > 0"
                    @click="sendCode('register')"
                  >
                    {{ countdowns.register > 0 ? `${countdowns.register}s` : '发送验证码' }}
                  </van-button>
                </template>
              </van-field>
              <van-field
                v-model="registerForm.password"
                type="password"
                label="密码"
                placeholder="请输入密码 (6-20位)"
                autocomplete="new-password"
                :rules="passwordRules"
              />
              <van-field
                v-model="registerForm.confirmPassword"
                type="password"
                label="确认密码"
                placeholder="请再次输入密码"
                autocomplete="new-password"
                :rules="confirmPasswordRules"
              />
              <van-field v-model="registerForm.nickname" label="昵称" placeholder="请输入昵称 (选填)" maxlength="50" clearable />
            </van-cell-group>

            <div class="terms-box">
              <van-checkbox v-model="termsAccepted" shape="square" icon-size="18px">
                <span>我已阅读并同意</span>
                <router-link class="terms-link" to="/terms" @click.stop>平台协议、隐私政策和 AI 免责声明</router-link>
              </van-checkbox>
              <p>通过创建账户，表示您已阅读并同意遵守平台条款；AI 生成结果仅供参考，最终以官方招生政策和院校信息为准。</p>
            </div>

            <div class="form-actions">
              <van-button block type="primary" native-type="submit" :loading="userStore.loading" loading-text="注册中...">
                创建账号
              </van-button>
            </div>
          </van-form>
        </van-tab>

        <van-tab title="忘记密码">
          <van-form @submit="onResetPassword" class="auth-form">
            <van-cell-group inset>
              <van-field v-model="resetForm.phone" type="tel" label="手机号" placeholder="请输入注册手机号" maxlength="11" clearable autocomplete="tel" :rules="phoneRules" />
              <van-field v-model="resetForm.smsCode" type="digit" label="验证码" placeholder="请输入验证码" maxlength="8" clearable :rules="smsCodeRules">
                <template #button>
                  <van-button class="code-button" size="small" type="primary" plain native-type="button" :loading="smsSending.reset_password" :disabled="countdowns.reset_password > 0" @click="sendCode('reset_password')">
                    {{ countdowns.reset_password > 0 ? `${countdowns.reset_password}s` : '发送验证码' }}
                  </van-button>
                </template>
              </van-field>
              <van-field v-model="resetForm.password" type="password" label="新密码" placeholder="请输入新密码 (6-20位)" autocomplete="new-password" :rules="passwordRules" />
              <van-field v-model="resetForm.confirmPassword" type="password" label="确认密码" placeholder="请再次输入新密码" autocomplete="new-password" :rules="resetConfirmPasswordRules" />
            </van-cell-group>
            <div class="form-actions">
              <van-button block type="primary" native-type="submit" :loading="userStore.loading" loading-text="重置中...">重置密码并登录</van-button>
            </div>
          </van-form>
        </van-tab>
      </van-tabs>
    </section>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'LoginPage' })

import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showToast } from 'vant'
import { useUserStore } from '@/stores/user.store'
import type { SmsScene } from '@/types/user.type'
import { getAgentCode, getInviteCode, saveAgentCode, saveInviteCode } from '@/utils/agentContext'
import { getAgentPublicPage } from '@/services/payment.service'
import type { AgentPublicPage } from '@/types/payment.type'

const router = useRouter()
const route = useRoute()
const userStore = useUserStore()

const activeTab = ref(0)
const routeAgentCode = typeof route.query.agentCode === 'string' ? saveAgentCode(route.query.agentCode) : ''
const routeInviteCode = typeof route.query.inviteCode === 'string' ? saveInviteCode(route.query.inviteCode) : ''
const termsAccepted = ref(false)
const agentPage = ref<AgentPublicPage | null>(null)
const agentCode = computed(() => routeAgentCode || getAgentCode())
const inviteCode = computed(() => routeInviteCode || getInviteCode())
const agentPriceText = computed(() => agentPage.value ? money(agentPage.value.publicPriceCents) : '')
const pageMode = computed(() => getRedirectRequiredRole() || 'user')
const showAgentContext = computed(() => pageMode.value === 'user' && Boolean(agentCode.value))
const pageTitle = computed(() => {
  if (pageMode.value === 'admin') return '管理员登录'
  if (pageMode.value === 'agent') return '代理登录'
  return '涨学分高考志愿推荐系统'
})
const pageSubtitle = computed(() => {
  if (pageMode.value === 'admin') return '请输入管理员账号和密码进入后台'
  if (pageMode.value === 'agent') return '请输入代理账号和密码进入代理后台'
  return '登录后可保存成绩档案、查看权益并使用 AI 专家服务'
})

const loginForm = reactive({ phone: '', password: '' })
const registerForm = reactive({ phone: '', smsCode: '', password: '', confirmPassword: '', nickname: '' })
const resetForm = reactive({ phone: '', smsCode: '', password: '', confirmPassword: '' })

const smsSending = reactive<Record<SmsScene, boolean>>({ register: false, reset_password: false })
const countdowns = reactive<Record<SmsScene, number>>({ register: 0, reset_password: 0 })
const countdownTimers: Partial<Record<SmsScene, number>> = {}

const phoneRules = [
  { required: true, message: '请输入手机号' },
  { pattern: /^1[3-9]\d{9}$/, message: '手机号格式不正确' },
]
const loginAccountPattern = /^1[3-9]\d{9}$|^[A-Za-z0-9_.@+-]{3,80}$/
const loginAccountRules = computed(() => pageMode.value === 'user'
  ? phoneRules
  : [
      { required: true, message: '请输入账号' },
      { pattern: loginAccountPattern, message: '请输入正确的账号' },
    ])
const passwordRules = [
  { required: true, message: '请输入密码' },
  { validator: (val: string) => val.length >= 6 && val.length <= 20, message: '密码长度为6-20位' },
]
const smsCodeRules = [
  { required: true, message: '请输入验证码' },
  { pattern: /^\d{4,8}$/, message: '验证码格式不正确' },
]
const confirmPasswordRules = [
  { required: true, message: '请再次输入密码' },
  { validator: (val: string) => val === registerForm.password, message: '两次密码不一致' },
]
const resetConfirmPasswordRules = [
  { required: true, message: '请再次输入密码' },
  { validator: (val: string) => val === resetForm.password, message: '两次密码不一致' },
]

function money(cents: number) {
  return `¥${(Number(cents || 0) / 100).toFixed(2)}`
}

function normalizeTrailingPath(path: string) {
  return path.length > 1 ? path.replace(/\/+$/, '') || '/' : path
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

function pathRequiredRole(path: string) {
  const pathname = path.split(/[?#]/)[0] || '/'
  const normalizedPath = normalizeTrailingPath(pathname)
  if (/^\/admin(?:\/|$)/.test(normalizedPath)) return 'admin'
  if (/^\/agent(?:\/|$)/.test(normalizedPath)) return 'agent'
  return ''
}

function getRedirectPath(role?: string) {
  const redirect = normalizeRedirectValue(route.query.redirect)
  if (redirect === '/login') return '/'
  const requiredRole = pathRequiredRole(redirect)
  if (requiredRole && role !== requiredRole) return '/'
  return redirect
}

function getRedirectRequiredRole() {
  return pathRequiredRole(normalizeRedirectValue(route.query.redirect))
}

function isValidPhone(phone: string) {
  return /^1[3-9]\d{9}$/.test(phone)
}

function getScenePhone(scene: SmsScene) {
  return scene === 'register' ? registerForm.phone : resetForm.phone
}

function startCountdown(scene: SmsScene) {
  if (countdownTimers[scene]) window.clearInterval(countdownTimers[scene])
  countdowns[scene] = 60
  countdownTimers[scene] = window.setInterval(() => {
    countdowns[scene] -= 1
    if (countdowns[scene] <= 0 && countdownTimers[scene]) {
      window.clearInterval(countdownTimers[scene])
      countdownTimers[scene] = undefined
    }
  }, 1000)
}

async function sendCode(scene: SmsScene) {
  const phone = getScenePhone(scene)
  if (!isValidPhone(phone)) {
    showToast('请输入正确的手机号')
    return
  }
  smsSending[scene] = true
  try {
    await userStore.sendSmsCode(phone, scene)
    startCountdown(scene)
    showToast(scene === 'reset_password' ? '如果账号存在，验证码会发送到手机' : '验证码已发送')
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '验证码发送失败'
    showToast(message)
  } finally {
    smsSending[scene] = false
  }
}

async function loadAgentPage() {
  const code = agentCode.value
  if (!code) return
  try {
    agentPage.value = await getAgentPublicPage(code)
  } catch {
    agentPage.value = null
  }
}

async function onLogin() {
  try {
    const requiredRole = getRedirectRequiredRole()
    const result = requiredRole === 'admin'
      ? await userStore.doAdminLogin(loginForm.phone, loginForm.password)
      : requiredRole === 'agent'
        ? await userStore.doAgentLogin(loginForm.phone, loginForm.password)
      : await userStore.doLogin(loginForm.phone, loginForm.password, agentCode.value || undefined)
    showToast('登录成功')
    router.replace(getRedirectPath(result.user.role))
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '登录失败'
    showToast(message)
  }
}

async function onRegister() {
  if (!termsAccepted.value) {
    showToast('请先阅读并同意平台协议、隐私政策和 AI 免责声明')
    return
  }
  try {
    const result = await userStore.register(registerForm.phone, registerForm.password, registerForm.smsCode, registerForm.nickname || undefined, {
      termsAccepted: true,
      termsVersion: '2026-06-17',
      agentCode: agentCode.value || undefined,
      inviteCode: inviteCode.value || undefined,
    })
    showToast('注册成功')
    router.replace(getRedirectPath(result.user.role))
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '注册失败'
    showToast(message)
  }
}

async function onResetPassword() {
  try {
    const result = await userStore.resetPassword(resetForm.phone, resetForm.smsCode, resetForm.password)
    showToast('密码已重置')
    router.replace(getRedirectPath(result.user.role))
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '密码重置失败'
    showToast(message)
  }
}

onMounted(loadAgentPage)
onBeforeUnmount(() => {
  Object.values(countdownTimers).forEach((timer) => {
    if (timer) window.clearInterval(timer)
  })
})
</script>

<style scoped>
.login-page {
  padding-bottom: max(28px, env(safe-area-inset-bottom));
}

.login-hero {
  display: flex;
  gap: 14px;
  align-items: center;
  padding: 28px 20px 20px;
}

.brand-mark {
  display: grid;
  width: 58px;
  height: 58px;
  flex: 0 0 auto;
  place-items: center;
  color: #fff;
  background: linear-gradient(150deg, #172033, #2454d6);
  border-radius: 16px;
  box-shadow: var(--shadow-md);
}

.brand-mark .van-icon {
  font-size: 28px;
}

.brand-title {
  color: var(--text-color);
  font-size: 24px;
  font-weight: 800;
  line-height: 1.25;
}

.brand-subtitle {
  margin-top: 8px;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 1.5;
}

.login-panel {
  margin: 0 14px;
  padding: 10px 0 18px;
  overflow: hidden;
}

.login-mode-bar {
  display: flex;
  justify-content: center;
  padding: 6px 14px 0;
}

.login-mode-bar :deep(.van-tag) {
  padding: 6px 10px;
  border-radius: 999px;
  font-weight: 600;
}

.login-panel :deep(.van-tabs__wrap) {
  padding: 0 14px;
}

.auth-form {
  padding-top: 12px;
}

.auth-form :deep(.van-cell-group--inset) {
  margin-right: 0;
  margin-left: 0;
  border-right: 0;
  border-left: 0;
  border-radius: 0;
  box-shadow: none;
}

.auth-form :deep(.van-field__label) {
  width: 72px;
  font-weight: 650;
}

.form-actions {
  padding: 18px 16px 0;
}

.form-actions .van-button {
  min-height: 48px;
}

.forgot-link {
  display: block;
  margin: 14px auto 0;
  color: var(--primary-color);
  font-size: 14px;
}

.agent-context {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  margin: 0 14px 12px;
  padding: 14px;
  color: #17406f;
  background: #eef5ff;
}

.invite-context {
  color: #0d6b57;
  background: #ecfdf5;
}

.agent-context .van-icon {
  margin-top: 2px;
  font-size: 22px;
}

.agent-context-title {
  font-size: 15px;
  font-weight: 800;
}

.agent-context-note {
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.agent-context-note span {
  display: block;
  margin-top: 4px;
  color: #17406f;
  font-weight: 800;
}

.terms-box {
  padding: 14px 16px 0;
  font-size: 13px;
  line-height: 1.6;
}

.terms-box p {
  margin: 8px 0 0;
  color: var(--text-secondary);
}

.terms-link {
  margin-left: 4px;
  color: #1677ff;
  font-weight: 700;
}

.text-link {
  border: 0;
  background: transparent;
}
</style>
