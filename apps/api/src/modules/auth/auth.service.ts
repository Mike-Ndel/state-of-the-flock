import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login(identifier: string, password: string, userAgent?: string, ipAddress?: string) {
    const user = await this.prisma.user.findFirst({
      where: { isActive: true, OR: [{ email: identifier }, { phone: identifier }] },
    });

    if (!user) throw new UnauthorizedException('Invalid credentials.');

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) throw new UnauthorizedException('Invalid credentials.');

    const accessToken = this.jwt.sign({ sub: user.id }, { expiresIn: ACCESS_TOKEN_TTL });
    const refreshToken = crypto.randomBytes(48).toString('hex');

    await this.prisma.session.create({
      data: {
        userId: user.id,
        refreshToken,
        userAgent,
        ipAddress,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'LOGIN',
        entityType: 'User',
        entityId: user.id,
        metadata: { userAgent, ipAddress },
      },
    });

    return { accessToken, refreshToken, mustChangePassword: user.mustChangePassword };
  }

  async refresh(refreshToken: string) {
    const session = await this.prisma.session.findUnique({ where: { refreshToken } });
    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token is invalid or expired.');
    }
    const accessToken = this.jwt.sign({ sub: session.userId }, { expiresIn: ACCESS_TOKEN_TTL });
    return { accessToken };
  }

  async logout(refreshToken: string) {
    await this.prisma.session.updateMany({
      where: { refreshToken, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllSessions(userId: string) {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) throw new ForbiddenException('Current password is incorrect.');

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: false } });
    await this.revokeAllSessions(userId);

    await this.prisma.auditLog.create({
      data: { userId, action: 'PASSWORD_CHANGED', entityType: 'User', entityId: userId, metadata: {} },
    });
  }

  /**
   * Returns the profile the frontend needs to render the right shell and
   * dashboard context: role, and the resolved scope entity (Governor's
   * own unit incl. Bacentas / Overseer's Area / Leader's Bacenta).
   */
  async getProfile(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
        governor: { include: { area: true, service: true, bacentas: true } },
        area: true,
        bacenta: { include: { governor: true } },
      },
    });

    return {
      userId: user.id,
      email: user.email,
      phone: user.phone,
      roleName: user.role.name,
      permissions: user.role.permissions.map((rolePermission: { permission: { key: string } }) => rolePermission.permission.key),
      mustChangePassword: user.mustChangePassword,
      governor: user.governor,
      area: user.area,
      bacenta: user.bacenta,
    };
  }
}
