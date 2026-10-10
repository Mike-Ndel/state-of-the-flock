import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { runDryRun, ClassifiedPersonRecord } from '@stf/migration-pipeline';
import { PrismaService } from '../prisma/prisma.service';
import { StartDryRunDto } from './dto/start-dry-run.dto';
import { ResolveReviewItemDto } from './dto/resolve-review-item.dto';
import { isImportEligible } from './eligibility';

const DEFAULT_SOURCE_FILE = process.env.MIGRATION_SOURCE_FILE_PATH ?? '';

@Injectable()
export class MigrationService {
  constructor(private readonly prisma: PrismaService) {}

  async startDryRun(dto: StartDryRunDto, actorId: string) {
    const filePath = dto.sourceFilePath ?? DEFAULT_SOURCE_FILE;
    if (!filePath) {
      throw new BadRequestException('No source file path provided and no MIGRATION_SOURCE_FILE_PATH configured.');
    }

    const { report, classifiedRecords } = runDryRun(filePath);

    const batch = await this.prisma.migrationBatch.create({ data: { sourceFile: filePath, status: 'AWAITING_REVIEW' } });

    await this.prisma.migrationReviewItem.createMany({
      data: classifiedRecords.map((r: ClassifiedPersonRecord) => ({
        batchId: batch.id,
        recordType: 'PERSON',
        status: r.status,
        sourceRef: { worksheet: r.source.worksheet, rowNumber: r.source.rowNumber, recordKey: r.recordKey },
        candidateData: r as unknown as object,
      })),
    });

    await this.prisma.migrationReviewItem.createMany({
      data: report.bacentaCandidatePairs.map((p) => ({
        batchId: batch.id,
        recordType: 'BACENTA_PAIR',
        status: p.status === 'CONFIRMED' ? 'CONFIRMED' : 'NEEDS_REVIEW',
        sourceRef: { bacentaA: p.bacentaA, bacentaB: p.bacentaB },
        candidateData: p as unknown as object,
      })),
    });

    await this.prisma.auditLog.create({
      data: { userId: actorId, action: 'MIGRATION_DRY_RUN_STARTED', entityType: 'MigrationBatch', entityId: batch.id, metadata: { sourceFile: filePath, totalRecords: report.totalRecordsDiscovered } },
    });

    return { batchId: batch.id, report };
  }

  async listBatches() {
    return this.prisma.migrationBatch.findMany({ orderBy: { startedAt: 'desc' } });
  }

  async getBatch(batchId: string) {
    const batch = await this.prisma.migrationBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new NotFoundException(`Migration batch ${batchId} does not exist.`);

    const items = await this.prisma.migrationReviewItem.findMany({ where: { batchId } });
    const countsByStatus: Record<string, number> = {};
    let eligibleCount = 0;
    for (const item of items) {
      if (item.recordType !== 'PERSON') continue;
      countsByStatus[item.status] = (countsByStatus[item.status] ?? 0) + 1;
      if (isImportEligible({ status: item.status as any, resolution: item.resolution })) eligibleCount++;
    }

    return { ...batch, countsByStatus, eligibleForImportCount: eligibleCount, totalItems: items.length };
  }

  async listItems(batchId: string, filters: { status?: string; recordType?: string; resolution?: string } = {}, take = 100) {
    const where: any = { batchId };
    if (filters.status) where.status = filters.status;
    if (filters.recordType) where.recordType = filters.recordType;
    if (filters.resolution === 'unresolved') where.resolution = null;
    else if (filters.resolution) where.resolution = filters.resolution;

    return this.prisma.migrationReviewItem.findMany({ where, take: Math.min(take, 500), orderBy: { id: 'asc' } });
  }

  async resolveItem(batchId: string, itemId: string, dto: ResolveReviewItemDto, actorId: string) {
    const item = await this.prisma.migrationReviewItem.findUnique({ where: { id: itemId } });
    if (!item || item.batchId !== batchId) {
      throw new NotFoundException(`Review item ${itemId} not found in batch ${batchId}.`);
    }

    if (dto.resolution === 'MERGE' && !dto.mergeIntoRecordKey) {
      throw new BadRequestException('mergeIntoRecordKey is required when resolution is MERGE.');
    }

    if (dto.resolution === 'MERGE') {
      const targetExists = await this.prisma.migrationReviewItem.findFirst({
        where: { batchId, sourceRef: { path: ['recordKey'], equals: dto.mergeIntoRecordKey } },
      });
      if (!targetExists) {
        throw new BadRequestException(`mergeIntoRecordKey "${dto.mergeIntoRecordKey}" does not match any item in this batch.`);
      }
    }

    const updated = await this.prisma.migrationReviewItem.update({
      where: { id: itemId },
      data: {
        resolution: dto.mergeIntoRecordKey ? `MERGE:${dto.mergeIntoRecordKey}` : dto.resolution,
        conflictNotes: dto.notes ?? null,
        reviewedById: actorId,
        reviewedAt: new Date(),
      },
    });

    await this.prisma.auditLog.create({
      data: { userId: actorId, action: 'MIGRATION_ITEM_RESOLVED', entityType: 'MigrationReviewItem', entityId: itemId, metadata: { resolution: dto.resolution, mergeIntoRecordKey: dto.mergeIntoRecordKey, notes: dto.notes } },
    });

    return updated;
  }

  /**
   * Steps 9-11: import only eligible records, transactionally, idempotently.
   * The entire import is one Prisma $transaction: if anything throws,
   * nothing written in this call persists.
   */
  async approveAndImport(batchId: string, actorId: string) {
    const batch = await this.prisma.migrationBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new NotFoundException(`Migration batch ${batchId} does not exist.`);
    if (batch.status === 'IMPORTED') throw new ConflictException('This batch has already been imported.');

    const items = await this.prisma.migrationReviewItem.findMany({ where: { batchId, recordType: 'PERSON' } });
    const eligibleItems = items.filter((i: any) => isImportEligible({ status: i.status, resolution: i.resolution }));

    if (eligibleItems.length === 0) {
      throw new BadRequestException('No records in this batch are currently eligible for import.');
    }

    try {
      const result = await this.prisma.$transaction(async (tx: any) => {
        let createdCount = 0;
        let skippedExistingCount = 0;

        for (const item of eligibleItems) {
          const data = item.candidateData as any;

          const stfCode: string | null = data.generatedStfCode ?? data.stfCodeRaw;
          if (!stfCode) continue;

          const existingPerson = await tx.person.findUnique({ where: { stfCode } });
          if (existingPerson) {
            skippedExistingCount++;
            continue;
          }

          const area = await tx.area.upsert({ where: { name: data.areaLabel }, update: {}, create: { name: data.areaLabel, createdBy: actorId } });
          const service = await tx.service.upsert({ where: { name: data.serviceLabel }, update: {}, create: { name: data.serviceLabel } });
          const governor = await tx.governor.findFirst({ where: { displayName: data.governorDisplayName, areaId: area.id } });
          const resolvedGovernor = governor ?? (await tx.governor.create({ data: { displayName: data.governorDisplayName, areaId: area.id, serviceId: service.id } }));

          const bacentaName = data.bacentaGroupNormalized;
          let bacenta = await tx.bacenta.findFirst({ where: { name: bacentaName, governorId: resolvedGovernor.id } });
          if (!bacenta) bacenta = await tx.bacenta.create({ data: { name: bacentaName, governorId: resolvedGovernor.id } });

          const person = await tx.person.create({
            data: { stfCode, fullName: data.fullNameNormalized, phone: data.phoneNormalized, isFirstTimer: data.isFirstTimerRaw === 'First Timer', bacentaId: bacenta.id, status: item.status },
          });

          await tx.migrationSourceRef.create({ data: { personId: person.id, worksheet: data.source.worksheet, rowNumber: data.source.rowNumber } });

          if (data.generatedStfCode) {
            await tx.personIdGenerationLog.create({
              data: { personId: person.id, sourceWorksheet: data.source.worksheet, sourceBacentaGroup: data.bacentaGroupNormalized ?? '', sourceRowReference: String(data.source.rowNumber), originalIdValue: data.stfCodeRaw ?? '', generatedBy: actorId },
            });
          }

          createdCount++;
        }

        await tx.migrationBatch.update({ where: { id: batchId }, data: { status: 'IMPORTED', completedAt: new Date() } });

        return { createdCount, skippedExistingCount, eligibleCount: eligibleItems.length };
      });

      await this.prisma.auditLog.create({
        data: { userId: actorId, action: 'MIGRATION_IMPORT_COMPLETED', entityType: 'MigrationBatch', entityId: batchId, metadata: result },
      });

      return result;
    } catch (err) {
      await this.prisma.auditLog.create({
        data: { userId: actorId, action: 'MIGRATION_IMPORT_FAILED', entityType: 'MigrationBatch', entityId: batchId, metadata: { error: err instanceof Error ? err.message : String(err) } },
      });
      throw err;
    }
  }
}
