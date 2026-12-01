import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/** Use after JwtAuthGuard. Roles aren't in the JWT, so they're read fresh from the DB. */
@Injectable()
export class AdminGuard implements CanActivate {
  static readonly ROLES: UserRole[] = [UserRole.ADMIN, UserRole.MODERATOR];

  constructor(private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const userId = context.switchToHttp().getRequest().user?.sub;
    const user = userId
      ? await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true } })
      : null;
    if (!user || !AdminGuard.ROLES.includes(user.role)) {
      throw new ForbiddenException('Admins only');
    }
    return true;
  }
}
