import { ConflictException, Injectable } from "@nestjs/common";
import { Role } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../prisma/prisma.service";
import { ProvisionUserDto } from "./dto/provision-user.dto";
import { toPublicUser } from "./user.mapper";

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async provision(dto: ProvisionUserDto, organizationId: string) {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [{ email }, ...(dto.phone ? [{ phone: dto.phone }] : [])],
      },
    });
    if (existing) {
      throw new ConflictException("A user with this email or phone already exists");
    }
    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email,
        phone: dto.phone,
        passwordHash,
        role: dto.role,
        organizationId,
        governorId: dto.role === Role.SUPER_ADMIN ? null : (dto.governorId ?? null),
        areaId: dto.role === Role.OVERSEER || dto.role === Role.LEADER ? (dto.areaId ?? null) : null,
        bacentaId: dto.role === Role.LEADER ? (dto.bacentaId ?? null) : null,
        active: true,
      },
    });
    return toPublicUser(user);
  }
}
