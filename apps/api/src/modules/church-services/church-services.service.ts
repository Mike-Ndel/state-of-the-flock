import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateServiceDto } from './dto/create-service.dto';

@Injectable()
export class ChurchServicesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateServiceDto, actorId: string) {
    const existing = await this.prisma.service.findUnique({ where: { name: dto.name } });
    if (existing) throw new ConflictException(`A Service named "${dto.name}" already exists.`);

    const service = await this.prisma.service.create({ data: { name: dto.name } });

    await this.prisma.auditLog.create({
      data: { userId: actorId, action: 'SERVICE_CREATED', entityType: 'Service', entityId: service.id, metadata: { name: service.name } },
    });

    return service;
  }

  async findAll() {
    return this.prisma.service.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  }
}
