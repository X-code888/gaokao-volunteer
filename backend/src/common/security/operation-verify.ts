import { timingSafeEqual, createHash } from 'crypto';
import { BadRequestException, ForbiddenException } from '@nestjs/common';

export function verifyOperationPassword(input?: string): void {
  if (!input) throw new BadRequestException('请输入管理员操作密码');
  const expected = process.env.ADMIN_OPERATION_SECRET || '';
  if (expected.length < 12) throw new Error('ADMIN_OPERATION_SECRET must be configured');
  const left = createHash('sha256').update(String(input)).digest();
  const right = createHash('sha256').update(expected).digest();
  if (!timingSafeEqual(left, right)) throw new ForbiddenException('操作密码验证失败');
}
