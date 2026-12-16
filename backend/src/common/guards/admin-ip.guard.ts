import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

function normalizeIp(value: unknown): string {
  const text = String(value || '').trim();
  if (!text) return '';
  if (text.startsWith('::ffff:')) return text.slice(7);
  if (text === '::1') return '127.0.0.1';
  return text;
}

function getClientIps(request: any): string[] {
  const values: string[] = [];
  const forwarded = request?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string') values.push(...forwarded.split(','));
  if (Array.isArray(forwarded)) values.push(...forwarded);
  const realIp = request?.headers?.['x-real-ip'];
  if (typeof realIp === 'string') values.push(realIp);
  values.push(request?.ip, request?.socket?.remoteAddress);
  return values.map(normalizeIp).filter(Boolean);
}

function getAllowedIps(): string[] {
  return String(process.env.ADMIN_ALLOWED_IPS || '')
    .split(',')
    .map((item) => normalizeIp(item))
    .filter(Boolean);
}

function getRequestPath(request: any): string {
  const raw = String(request?.path || request?.originalUrl || request?.url || '').split('?')[0];
  const normalized = raw.length > 1 ? raw.replace(/\/+$/, '') : raw;
  return normalized || '/';
}

@Injectable()
export class AdminIpGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    if (getRequestPath(request) === '/api/admin/agent-login') return true;

    const allowedIps = getAllowedIps();
    if (!allowedIps.length) throw new ForbiddenException('Admin IP allowlist is not configured');

    const clientIps = getClientIps(request);
    if (clientIps.some((ip) => allowedIps.includes(ip))) return true;

    throw new ForbiddenException('Admin access is not allowed from this IP');
  }
}
