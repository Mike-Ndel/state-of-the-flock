import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAreaDto } from './dto/create-area.dto';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { areaWhereForScope } from '../../common/scope/scope.util';

@Injectable()
export class AreasService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateAreaDto, actorId: string) {
    const existing = await this.prisma.area.findUnique({ where: { name: dto.name } });
    if (existing) throw new ConflictException(`An Area named "${dto.name}" already exists.`);

    const area = await this.prisma.area.create({ data: { name: dto.name, createdBy: actorId } });

    await this.prisma.auditLog.create({
      data: { userId: actorId, action: 'AREA_CREATED', entityType: 'Area', entityId: area.id, metadata: { name: area.name } },
    });

    return area;
  }

  async findAllForUser(user: AuthenticatedUser) {
    const where = areaWhereForScope(user.scope);
    return this.prisma.area.findMany({ where, orderBy: { name: 'asc' } });
  }
}
