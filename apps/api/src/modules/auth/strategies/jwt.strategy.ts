import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser, OrgScope } from '../../../common/types/authenticated-user.type';
import { getJwtAccessSecret } from '../../../config/auth-config';

interface JwtPayload {
  sub: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: getJwtAccessSecret(),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is inactive or does not exist.');
    }

    const scope = this.resolveScope(user.role.name, user);

    return {
      userId: user.id,
      roleId: user.roleId,
      roleName: user.role.name as AuthenticatedUser['roleName'],
      permissions: user.role.permissions.map((rp: { permission: { key: string } }) => rp.permission.key),
      mustChangePassword: user.mustChangePassword,
      scope,
    };
  }

  /**
   * Scope is resolved from role-specific FKs (governorId / areaId /
   * bacentaId), not assumed to always be governorId — the Milestone 1
   * fix that made Overseer/Leader scoping actually enforceable.
   */
  private resolveScope(
    roleName: string,
    user: { governorId: string | null; areaId: string | null; bacentaId: string | null },
  ): OrgScope {
    switch (roleName) {
      case 'SUPER_ADMIN':
        return { type: 'ALL' };
      case 'OVERSEER':
        if (!user.areaId) {
          throw new UnauthorizedException('Overseer account is missing an assigned Area.');
        }
        return { type: 'AREA', areaId: user.areaId };
      case 'GOVERNOR':
        if (!user.governorId) {
          throw new UnauthorizedException('Governor account is missing an assigned Governor unit.');
        }
        return { type: 'GOVERNOR', governorId: user.governorId };
      case 'LEADER':
        if (!user.bacentaId) {
          throw new UnauthorizedException('Leader account is missing an assigned Bacenta.');
        }
        return { type: 'BACENTA', bacentaId: user.bacentaId };
      default:
        throw new UnauthorizedException(`Unsupported role: ${roleName}`);
    }
  }
}
