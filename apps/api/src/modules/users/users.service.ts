import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';

function generateTemporaryPassword(): string {
  return crypto.randomBytes(9).toString('base64url');
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Provisions a new user account. This is the ONLY way an account is
   * created in the system — there is no public registration endpoint
   * anywhere in the API. Callers reach this method exclusively through
   * a route guarded by @RequirePermissions('user:create'), which only
   * SUPER_ADMIN holds per the seeded role/permission matrix.
   */
  async createUser(dto: CreateUserDto, createdById: string) {
    if (!dto.email && !dto.phone) {
      throw new BadRequestException('A user must have an email or a phone number.');
    }

    const role = await this.prisma.role.findUnique({ where: { name: dto.roleName } });
    if (!role) throw new BadRequestException(`Unknown role: ${dto.roleName}`);

    this.assertScopeMatchesRole(dto);

    if (dto.email) {
      const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
      if (existing) throw new ConflictException('A user with this email already exists.');
    }
    if (dto.phone) {
      const existing = await this.prisma.user.findUnique({ where: { phone: dto.phone } });
      if (existing) throw new ConflictException('A user with this phone number already exists.');
    }

    if (dto.governorId) await this.assertExists('governor', dto.governorId);
    if (dto.areaId) await this.assertExists('area', dto.areaId);
    if (dto.bacentaId) await this.assertExists('bacenta', dto.bacentaId);

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        phone: dto.phone,
        passwordHash,
        roleId: role.id,
        governorId: dto.governorId,
        areaId: dto.areaId,
        bacentaId: dto.bacentaId,
        mustChangePassword: true,
        createdById,
      },
      include: { role: true },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: createdById,
        action: 'USER_CREATED',
        entityType: 'User',
        entityId: user.id,
        metadata: { roleName: dto.roleName, email: dto.email, phone: dto.phone },
      },
    });

    return {
      user: { id: user.id, email: user.email, phone: user.phone, role: user.role.name },
      temporaryPassword,
    };
  }

  async deactivate(userId: string, deactivatedById: string) {
    const user = await this.prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.prisma.auditLog.create({
      data: { userId: deactivatedById, action: 'USER_DEACTIVATED', entityType: 'User', entityId: user.id, metadata: {} },
    });
    return { success: true };
  }

  private assertScopeMatchesRole(dto: CreateUserDto) {
    const scopesProvided = [dto.governorId, dto.areaId, dto.bacentaId].filter(Boolean).length;

    switch (dto.roleName) {
      case 'SUPER_ADMIN':
        if (scopesProvided > 0) throw new BadRequestException('SUPER_ADMIN accounts must not have an org scope.');
        break;
      case 'OVERSEER':
        if (!dto.areaId || scopesProvided !== 1) throw new BadRequestException('OVERSEER accounts require exactly one areaId and no other scope.');
        break;
      case 'GOVERNOR':
        if (!dto.governorId || scopesProvided !== 1) throw new BadRequestException('GOVERNOR accounts require exactly one governorId and no other scope.');
        break;
      case 'LEADER':
        if (!dto.bacentaId || scopesProvided !== 1) throw new BadRequestException('LEADER accounts require exactly one bacentaId and no other scope.');
        break;
    }
  }

  private async assertExists(model: 'governor' | 'area' | 'bacenta', id: string) {
    const record =
      model === 'governor'
        ? await this.prisma.governor.findUnique({ where: { id } })
        : model === 'area'
          ? await this.prisma.area.findUnique({ where: { id } })
          : await this.prisma.bacenta.findUnique({ where: { id } });
    if (!record) throw new NotFoundException(`${model} ${id} does not exist.`);
  }
}
