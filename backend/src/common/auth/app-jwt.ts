import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

export type AppTokenUse = 'user' | 'agent' | 'admin';

export interface AppJwtPayload {
  sub: number;
  phone: string;
  role: string;
  tokenUse: AppTokenUse;
  aud: AppTokenUse;
  iat: number;
  exp: number;
  jti: string;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET || '';
  if (secret.length < 32) throw new Error('JWT_SECRET must be configured with at least 32 characters');
  return secret;
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function fromBase64url(value: string): Buffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized + '='.repeat((4 - (normalized.length % 4)) % 4), 'base64');
}

export function signAppJwt(input: { sub: number; phone: string; role: string; tokenUse: AppTokenUse; expiresInSeconds: number }): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: AppJwtPayload = {
    sub: input.sub,
    phone: input.phone,
    role: input.role || 'user',
    tokenUse: input.tokenUse,
    aud: input.tokenUse,
    iat: now,
    exp: now + input.expiresInSeconds,
    jti: randomBytes(12).toString('hex'),
  };
  const signingInput = `${base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${base64url(JSON.stringify(payload))}`;
  const signature = createHmac('sha256', getJwtSecret()).update(signingInput).digest();
  return `${signingInput}.${base64url(signature)}`;
}

export function verifyAppJwt(token: string): AppJwtPayload {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('bad token format');
  const header = JSON.parse(fromBase64url(parts[0]).toString('utf8'));
  if (header?.alg !== 'HS256' || header?.typ !== 'JWT') throw new Error('bad token header');
  const expected = createHmac('sha256', getJwtSecret()).update(`${parts[0]}.${parts[1]}`).digest();
  const actual = fromBase64url(parts[2]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new Error('bad token signature');
  const payload = JSON.parse(fromBase64url(parts[1]).toString('utf8')) as AppJwtPayload;
  if (!Number.isInteger(payload.sub) || payload.sub <= 0) throw new Error('bad token subject');
  if (!payload.phone || typeof payload.phone !== 'string') throw new Error('bad token phone');
  if (!['user', 'agent', 'admin'].includes(payload.tokenUse)) throw new Error('bad token use');
  if (!Number.isInteger(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) throw new Error('token expired');
  return payload;
}
