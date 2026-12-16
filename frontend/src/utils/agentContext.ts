const AGENT_CODE_KEY = 'gaokao:agentCode';
const INVITE_CODE_KEY = 'gaokao:inviteCode';

function normalizeCode(value: unknown, minLength = 1): string {
  const text = String(value || '').trim();
  return new RegExp(`^[A-Za-z0-9_-]{${minLength},32}$`).test(text) ? text : '';
}

export function saveAgentCode(value: unknown): string {
  const code = normalizeCode(value);
  if (!code) return '';
  sessionStorage.setItem(AGENT_CODE_KEY, code);
  localStorage.setItem(AGENT_CODE_KEY, code);
  return code;
}

export function getAgentCode(): string {
  return normalizeCode(sessionStorage.getItem(AGENT_CODE_KEY)) || normalizeCode(localStorage.getItem(AGENT_CODE_KEY));
}

export function clearAgentCode() {
  sessionStorage.removeItem(AGENT_CODE_KEY);
  localStorage.removeItem(AGENT_CODE_KEY);
}

export function saveInviteCode(value: unknown): string {
  const code = normalizeCode(value, 4);
  if (!code) return '';
  sessionStorage.setItem(INVITE_CODE_KEY, code);
  localStorage.setItem(INVITE_CODE_KEY, code);
  return code;
}

export function getInviteCode(): string {
  return normalizeCode(sessionStorage.getItem(INVITE_CODE_KEY), 4) || normalizeCode(localStorage.getItem(INVITE_CODE_KEY), 4);
}
