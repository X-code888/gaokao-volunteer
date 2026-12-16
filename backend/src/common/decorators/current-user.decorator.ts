import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AppTokenUse } from '../auth/app-jwt';

export interface JwtPayload {
  id: number;
  phone: string;
  role: string;
  tokenUse: AppTokenUse;
}

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): JwtPayload => {
  const request = ctx.switchToHttp().getRequest();
  return request.user;
});
