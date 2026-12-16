import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppRole, ROLES_KEY } from '../decorators/roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<AppRole[]>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (!requiredRoles?.length) return true;
    const request = context.switchToHttp().getRequest();
    const role = String(request.user?.role || 'user') as AppRole;
    const tokenUse = String(request.user?.tokenUse || 'user');
    if (!requiredRoles.includes(role)) throw new ForbiddenException('Permission denied');
    if (role === 'admin' && tokenUse !== 'admin') throw new ForbiddenException('Admin endpoints require an admin session');
    if (role === 'agent' && tokenUse !== 'agent') throw new ForbiddenException('Agent endpoints require an agent session');
    return true;
  }
}
