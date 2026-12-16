import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { verifyAppJwt } from '../auth/app-jwt';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = String(request.headers?.authorization || '');
    if (!authHeader.startsWith('Bearer ')) throw new UnauthorizedException('Authentication token is required');

    let payload;
    try {
      payload = verifyAppJwt(authHeader.slice(7).trim());
    } catch {
      throw new UnauthorizedException('Authentication token is invalid or expired');
    }

    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: number; phone: string; role: string | null }>>(
      'SELECT id, phone, COALESCE(role, "user") AS role FROM users WHERE id = ? LIMIT 1',
      payload.sub,
    );
    const user = rows[0];
    if (!user || user.phone !== payload.phone) throw new UnauthorizedException('Account does not exist or token is invalid');

    request.user = { id: Number(user.id), phone: user.phone, role: user.role || 'user', tokenUse: payload.tokenUse };
    return true;
  }
}
