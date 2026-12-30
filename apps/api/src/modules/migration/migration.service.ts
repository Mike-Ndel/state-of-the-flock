import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { readFileSync } from 'fs';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { runDryRun, ClassifiedPersonRecord } from '@stf/migration-pipeline';
import { PrismaService } from '../prisma/prisma.service';
import { StartDryRunDto } from './dto/start-dry-run.dto';
import { ResolveReviewItemDto } from './dto/resolve-review-item.dto';
import { isImportEligible } from './eligibility';
import { generateNextStfCode } from '../people/person-id';

const DEFAULT_SOURCE_FILE = process.env.MIGRATION_SOURCE_FILE_PATH ?? '';
export const MAX_MIGRATION_WORKBOOK_BYTES = 10 * 1024 * 1024;
const MIGRATION_DRY_RUN_TRANSACTION_TIMEOUT_MS = 60_000;
const PERSON_REVIEW_ITEM_CHUNK_SIZE = 500;

async function withDiagnosticOperation<T>(operation: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (error && typeof error === 'object') {
      Object.defineProperty(error, 'diagnosticOperation', { value: operation, configurable: true });
    }
    throw error;
  }
}

function safeWorkbookName(originalName: string): string {
  const name = basename(originalName.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!name || !name.toLowerCase().endsWith('.xlsx')) {
    throw new BadRequestException('Select a valid .xlsx workbook.');
  }
  return name.slice(-180);
}

function matchesImportedSourceIdentity(existingPerson: any, candidate: any, sourceFingerprint: string | null): boolean {
  if (!existingPerson) return false;
  const sourceRef = existingPerson.sourceRef;
  const bacenta = existingPerson.bacenta;
  const governor = bacenta?.governor;
  return Boolean(sourceFingerprint)
    && sourceRef?.sourceFingerprint === sourceFingerprint
    && sourceRef?.worksheet === candidate.source.worksheet
    && sourceRef?.rowNumber === candidate.source.rowNumber
    && existingPerson.fullName === candidate.fullNameNormalized
    && (existingPerson.phone ?? null) === (candidate.phoneNormalized ?? null)
    && existingPerson.isFirstTimer === (candidate.isFirstTimerRaw === 'First Timer')
    && bacenta?.name === candidate.bacentaGroupNormalized
    && governor?.displayName === candidate.governorDisplayName
    && governor?.area?.name === candidate.areaLabel
    && governor?.service?.name === candidate.serviceLabel;
}

function validateImportCandidate(item: any): string[] {
  const data = item.candidateData as any;
  const reasons: string[] = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['Candidate data is missing or invalid.'];

  if (!data.source || typeof data.source.worksheet !== 'string' || !data.source.worksheet.trim() || !Number.isInteger(data.source.rowNumber) || data.source.rowNumber < 1) {
    reasons.push('Source worksheet and positive row number are required.');
  } else {
    const sourceRef = item.sourceRef as any;
    if (sourceRef?.worksheet !== data.source.worksheet || sourceRef?.rowNumber !== data.source.rowNumber || sourceRef?.recordKey !== data.recordKey) {
      reasons.push('Review item source reference does not match the candidate source row.');
    }
  }

  for (const [fieldName, label] of [
    ['fullNameNormalized', 'Full name'],
    ['areaLabel', 'Area'],
    ['serviceLabel', 'Service'],
    ['governorDisplayName', 'Governor'],
    ['bacentaGroupNormalized', 'Bacenta'],
  ]) {
    if (typeof data[fieldName] !== 'string' || !data[fieldName].trim()) reasons.push(`${label} is required.`);
  }
  return reasons;
}

async function lockMigrationBatch(tx: any, batchId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM migration_batches WHERE id = ${batchId} FOR UPDATE`;
}

async function lockMigrationSourceFingerprint(tx: any, sourceFingerprint: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${sourceFingerprint}), hashtext('stf-migration-source-ref'))`;
}

@Injectable()
export class MigrationService {
  constructor(private readonly prisma: PrismaService) {}

  async startDryRun(dto: StartDryRunDto, actorId: string) {
    const filePath = dto.sourceFilePath ?? DEFAULT_SOURCE_FILE;
    if (!filePath) {
      throw new BadRequestException('No source file path provided and no MIGRATION_SOURCE_FILE_PATH configured.');
    }

    const parsed = runDryRun(filePath);
    const sourceFingerprint = createHash('sha256').update(readFileSync(filePath)).digest('hex');
    return this.persistDryRun(parsed, filePath, sourceFingerprint, actorId);
  }

  async startDryRunFromUpload(file: { originalname: string; buffer: Buffer; size?: number } | undefined, actorId: string) {
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
      throw new BadRequestException('Choose a non-empty .xlsx workbook to upload.');
    }
    if (file.buffer.length > MAX_MIGRATION_WORKBOOK_BYTES) {
      throw new BadRequestException('Workbook exceeds the 10 MiB upload limit.');
    }
    const sourceFile = safeWorkbookName(file.originalname);
    // XLSX is a ZIP container. Reject obvious non-workbooks before writing any temporary file.
    if (file.buffer.length < 4 || file.buffer[0] !== 0x50 || file.buffer[1] !== 0x4b) {
      throw new BadRequestException('The selected file is not a valid .xlsx workbook.');
    }

    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'stf-migration-'));
    const temporaryPath = join(temporaryDirectory, 'source.xlsx');
    try {
      await writeFile(temporaryPath, file.buffer, { flag: 'wx', mode: 0o600 });
      // Parse before creating a batch so malformed workbooks do not leave empty history rows.
      let parsed: ReturnType<typeof runDryRun>;
      try {
        parsed = runDryRun(temporaryPath);
      } catch {
        throw new BadRequestException('The workbook could not be read. Check its Excel structure and try again.');
      }
      const sourceFingerprint = createHash('sha256').update(file.buffer).digest('hex');
      return await this.persistDryRun(parsed, sourceFile, sourceFingerprint, actorId);
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  }

  private async persistDryRun(
    parsed: ReturnType<typeof runDryRun>,
    sourceFile: string,
    sourceFingerprint: string,
    actorId: string,
  ) {
    const { report: pipelineReport, classifiedRecords } = parsed;
    const report = { ...pipelineReport, sourceFile };
    return this.prisma.$transaction(async (tx: any) => {
      const batch: any = await withDiagnosticOperation('migration_batch_create', () =>
        tx.migrationBatch.create({ data: { sourceFile, sourceFingerprint, status: 'AWAITING_REVIEW' } }));

      for (let offset = 0; offset < classifiedRecords.length; offset += PERSON_REVIEW_ITEM_CHUNK_SIZE) {
        const chunk = classifiedRecords.slice(offset, offset + PERSON_REVIEW_ITEM_CHUNK_SIZE);
        await withDiagnosticOperation('person_review_items_create_many', () => tx.migrationReviewItem.createMany({
          data: chunk.map((r: ClassifiedPersonRecord) => ({
            batchId: batch.id,
            recordType: 'PERSON',
            status: r.status,
            sourceRef: { worksheet: r.source.worksheet, rowNumber: r.source.rowNumber, recordKey: r.recordKey },
            candidateData: r as unknown as object,
          })),
        }));
      }

      await withDiagnosticOperation('bacenta_pair_review_items_create_many', () => tx.migrationReviewItem.createMany({
        data: report.bacentaCandidatePairs.map((p) => ({
          batchId: batch.id,
          recordType: 'BACENTA_PAIR',
          status: p.status === 'CONFIRMED' ? 'CONFIRMED' : 'NEEDS_REVIEW',
          sourceRef: { bacentaA: p.bacentaA, bacentaB: p.bacentaB },
          candidateData: p as unknown as object,
        })),
      }));

      await withDiagnosticOperation('migration_audit_log_create', () => tx.auditLog.create({
        data: { userId: actorId, action: 'MIGRATION_DRY_RUN_STARTED', entityType: 'MigrationBatch', entityId: batch.id, metadata: { sourceFile, totalRecords: report.totalRecordsDiscovered } },
      }));

      return { batchId: batch.id, report };
    }, { timeout: MIGRATION_DRY_RUN_TRANSACTION_TIMEOUT_MS });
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
    let personCount = 0;
    let finalDispositionCount = 0;
    let rejectedCount = 0;
    let mergedCount = 0;
    for (const item of items) {
      if (item.recordType !== 'PERSON') continue;
      personCount++;
      countsByStatus[item.status] = (countsByStatus[item.status] ?? 0) + 1;
      if (isImportEligible({ status: item.status as any, resolution: item.resolution })) {
        eligibleCount++;
        finalDispositionCount++;
      } else if (item.resolution === 'REJECT') {
        rejectedCount++;
        finalDispositionCount++;
      } else if (typeof item.resolution === 'string' && /^MERGE:.+/.test(item.resolution)) {
        mergedCount++;
        finalDispositionCount++;
      }
    }

    return { ...batch, countsByStatus, eligibleForImportCount: eligibleCount, personCount, finalDispositionCount, rejectedCount, mergedCount, totalItems: items.length };
  }

  async listItems(
    batchId: string,
    filters: { status?: string; recordType?: string; resolution?: string } = {},
    pageValue?: string,
    pageSizeValue?: string,
  ) {
    const page = pageValue === undefined ? 1 : Number(pageValue);
    const requestedPageSize = pageSizeValue === undefined ? 100 : Number(pageSizeValue);
    if (!Number.isInteger(page) || page < 1) throw new BadRequestException('page must be a positive integer.');
    if (!Number.isInteger(requestedPageSize) || requestedPageSize < 1) throw new BadRequestException('pageSize must be a positive integer.');
    const pageSize = Math.min(requestedPageSize, 500);
    const where: any = { batchId };
    if (filters.status) where.status = filters.status;
    if (filters.recordType) where.recordType = filters.recordType;
    if (filters.resolution === 'unresolved') where.resolution = null;
    else if (filters.resolution === 'MERGE') where.resolution = { startsWith: 'MERGE:' };
    else if (filters.resolution) where.resolution = filters.resolution;

    const [items, total] = await Promise.all([
      this.prisma.migrationReviewItem.findMany({ where, skip: (page - 1) * pageSize, take: pageSize, orderBy: { id: 'asc' } }),
      this.prisma.migrationReviewItem.count({ where }),
    ]);
    return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  async resolveItem(batchId: string, itemId: string, dto: ResolveReviewItemDto, actorId: string) {
    return this.prisma.$transaction(async (tx: any) => {
      await lockMigrationBatch(tx, batchId);
      const batch = await tx.migrationBatch.findUnique({ where: { id: batchId } });
      if (!batch) throw new NotFoundException(`Migration batch ${batchId} does not exist.`);
      if (batch.status === 'IMPORTED') throw new ConflictException('An imported batch can no longer be changed.');

      const item = await tx.migrationReviewItem.findFirst({ where: { id: itemId, batchId } });
      if (!item) throw new NotFoundException(`Review item ${itemId} not found in batch ${batchId}.`);

      if (dto.resolution === 'MERGE' && !dto.mergeIntoRecordKey?.trim()) {
        throw new BadRequestException('mergeIntoRecordKey is required when resolution is MERGE.');
      }
      if (dto.resolution !== 'MERGE' && dto.mergeIntoRecordKey !== undefined) {
        throw new BadRequestException('mergeIntoRecordKey is only valid when resolution is MERGE.');
      }

      const items = await tx.migrationReviewItem.findMany({ where: { batchId, recordType: 'PERSON' } });
      const recordKey = (item.sourceRef as any)?.recordKey;
      const incomingMergeSources = recordKey
        ? items.filter((row: any) => row.id !== item.id && row.resolution === `MERGE:${recordKey}`)
        : [];
      if (incomingMergeSources.length && (dto.resolution === 'REJECT' || dto.resolution === 'MERGE')) {
        throw new ConflictException('This record is the canonical target of merged sources. Re-resolve those sources before rejecting or merging it.');
      }

      if (dto.resolution === 'MERGE') {
        if (item.recordType !== 'PERSON') throw new BadRequestException('Only person records can be merged.');
        const targets = items.filter((row: any) => (row.sourceRef as any)?.recordKey === dto.mergeIntoRecordKey);
        const target = targets.length === 1 ? targets[0] : null;
        if (!target || target.recordType !== 'PERSON' || target.id === item.id) {
          throw new BadRequestException(`mergeIntoRecordKey "${dto.mergeIntoRecordKey}" must identify exactly one other person item in this batch.`);
        }
        if (target.resolution === 'REJECT' || target.resolution?.startsWith('MERGE:')) {
          throw new BadRequestException('The merge target is already rejected or merged and cannot be the canonical record.');
        }
        const targetKey = (target.sourceRef as any)?.recordKey;
        if (targetKey && items.some((row: any) => row.id !== target.id && row.resolution === `MERGE:${targetKey}`)) {
          throw new ConflictException('This record is already a canonical target. Re-resolve its merged sources before merging it.');
        }
      }

      const updated = await tx.migrationReviewItem.update({
        where: { id: itemId },
        data: {
          resolution: dto.resolution === 'MERGE' ? `MERGE:${dto.mergeIntoRecordKey!.trim()}` : dto.resolution,
          conflictNotes: dto.notes ?? null,
          reviewedById: actorId,
          reviewedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: { userId: actorId, action: 'MIGRATION_ITEM_RESOLVED', entityType: 'MigrationReviewItem', entityId: itemId, metadata: { resolution: dto.resolution, mergeIntoRecordKey: dto.mergeIntoRecordKey, notes: dto.notes } },
      });

      return updated;
    });
  }

  /**
   * Steps 9-11: import only eligible records, transactionally, idempotently.
   * The entire import is one Prisma $transaction: if anything throws,
   * nothing written in this call persists.
   */
  async approveAndImport(batchId: string, actorId: string) {
    try {
      const result = await this.prisma.$transaction(async (tx: any) => {
        await lockMigrationBatch(tx, batchId);
        const batch = await tx.migrationBatch.findUnique({ where: { id: batchId } });
        if (!batch) throw new NotFoundException(`Migration batch ${batchId} does not exist.`);
        if (batch.status === 'IMPORTED') throw new ConflictException('This batch has already been imported.');
        if (!batch.sourceFingerprint) {
          throw new ConflictException('This batch has no verified workbook fingerprint. Start a new dry-run before importing.');
        }

        // Read every review decision after locking the batch. resolveItem uses
        // the same lock, so import and review are serialized per batch.
        await lockMigrationSourceFingerprint(tx, batch.sourceFingerprint);
        const items = await tx.migrationReviewItem.findMany({ where: { batchId, recordType: 'PERSON' } });
        const eligibleItems = items.filter((item: any) => isImportEligible({ status: item.status, resolution: item.resolution }));
        const sourceRowCounts = new Map<string, number>();
        for (const item of items) {
          if (item.recordType !== 'PERSON') continue;
          const data = item.candidateData as any;
          if (data?.source && typeof data.source.worksheet === 'string' && Number.isInteger(data.source.rowNumber)) {
            const sourceKey = JSON.stringify([data.source.worksheet, data.source.rowNumber]);
            sourceRowCounts.set(sourceKey, (sourceRowCounts.get(sourceKey) ?? 0) + 1);
          }
        }

        const invalidById = new Map<string, { item: any; reasons: string[] }>();
        const pendingMergeById = new Map<string, { item: any; reason: string }>();
        const addInvalid = (item: any, reason: string) => {
          const existing = invalidById.get(item.id);
          if (existing) {
            if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
          } else {
            invalidById.set(item.id, { item, reasons: [reason] });
          }
          pendingMergeById.delete(item.id);
        };
        const validatedItems: Array<{ item: any; data: any }> = [];
        for (const item of eligibleItems) {
          const data = item.candidateData as any;
          const reasons = validateImportCandidate(item);
          const sourceKey = data?.source ? JSON.stringify([data.source.worksheet, data.source.rowNumber]) : '';
          if (sourceKey && (sourceRowCounts.get(sourceKey) ?? 0) > 1) reasons.push('This source row appears more than once in the batch.');
          if (reasons.length) reasons.forEach((reason) => addInvalid(item, reason));
          else validatedItems.push({ item, data });
        }

        let createdCount = 0;
        let skippedExistingCount = 0;
        const completedItemIds = new Set<string>();

        for (const { item, data } of validatedItems) {
          const existingSourceRefs = await tx.migrationSourceRef.findMany({
            where: {
              personId: { not: null },
              sourceFingerprint: batch.sourceFingerprint,
              worksheet: data.source.worksheet,
              rowNumber: data.source.rowNumber,
            },
          });
          if (existingSourceRefs.length > 1) {
            addInvalid(item, 'This workbook source row is linked to multiple existing records; identity is ambiguous.');
            continue;
          }
          if (existingSourceRefs.length === 1) {
            const existingPerson = existingSourceRefs[0].personId
              ? await tx.person.findUnique({
                where: { id: existingSourceRefs[0].personId },
                include: { sourceRef: true, bacenta: { include: { governor: { include: { area: true, service: true } } } } },
              })
              : null;
            if (matchesImportedSourceIdentity(existingPerson, data, batch.sourceFingerprint)) {
              skippedExistingCount++;
              completedItemIds.add(item.id);
            } else {
              addInvalid(item, `Workbook source row ${data.source.worksheet}:${data.source.rowNumber} already links to a person with different stored details. Identity was not inferred from name or phone.`);
            }
            continue;
          }

          const area = await tx.area.upsert({ where: { name: data.areaLabel }, update: {}, create: { name: data.areaLabel, createdBy: actorId } });
          const service = await tx.service.upsert({ where: { name: data.serviceLabel }, update: {}, create: { name: data.serviceLabel } });
          const governor = await tx.governor.findFirst({ where: { displayName: data.governorDisplayName, areaId: area.id } });
          const resolvedGovernor = governor ?? (await tx.governor.create({ data: { displayName: data.governorDisplayName, areaId: area.id, serviceId: service.id } }));

          const bacentaName = data.bacentaGroupNormalized;
          let bacenta = await tx.bacenta.findFirst({ where: { name: bacentaName, governorId: resolvedGovernor.id } });
          if (!bacenta) bacenta = await tx.bacenta.create({ data: { name: bacentaName, governorId: resolvedGovernor.id } });

          const legacyExcelId = typeof data.stfCodeRaw === 'string' ? data.stfCodeRaw : null;
          const stfCode = await generateNextStfCode(tx, legacyExcelId);
          const person = await tx.person.create({
            data: { stfCode, fullName: data.fullNameNormalized, phone: data.phoneNormalized, isFirstTimer: data.isFirstTimerRaw === 'First Timer', bacentaId: bacenta.id, status: item.status },
          });

          await tx.migrationSourceRef.create({ data: { personId: person.id, worksheet: data.source.worksheet, rowNumber: data.source.rowNumber, sourceFingerprint: batch.sourceFingerprint } });

          await tx.personIdGenerationLog.create({
            data: { personId: person.id, sourceWorksheet: data.source.worksheet, sourceBacentaGroup: data.bacentaGroupNormalized ?? '', sourceRowReference: String(data.source.rowNumber), originalIdValue: data.stfCodeRaw ?? '', generatedBy: actorId },
          });

          createdCount++;
          completedItemIds.add(item.id);
        }

        const merges = items.filter((item: any) => typeof item.resolution === 'string' && item.resolution.startsWith('MERGE:'));
        const finalMergeIds = new Set<string>();
        const keyedItems = new Map<string, any[]>();
        for (const item of items) {
          const key = (item.sourceRef as any)?.recordKey;
          if (typeof key === 'string' && key) keyedItems.set(key, [...(keyedItems.get(key) ?? []), item]);
        }
        for (const sourceItem of merges) {
          if (sourceItem.recordType !== 'PERSON') {
            addInvalid(sourceItem, 'Only a person item can be finalized as a merged source.');
            continue;
          }
          const sourceProblems = validateImportCandidate(sourceItem);
          const sourceData = sourceItem.candidateData as any;
          const sourceKey = sourceData?.source ? JSON.stringify([sourceData.source.worksheet, sourceData.source.rowNumber]) : '';
          if (sourceKey && (sourceRowCounts.get(sourceKey) ?? 0) > 1) {
            sourceProblems.push('This source row appears more than once in the batch.');
          }
          if (sourceProblems.length) {
            sourceProblems.forEach((reason) => addInvalid(sourceItem, reason));
            continue;
          }

          const targetKey = sourceItem.resolution.slice('MERGE:'.length);
          const targets = keyedItems.get(targetKey) ?? [];
          if (!targetKey || targets.length !== 1 || targets[0].recordType !== 'PERSON' || targets[0].id === sourceItem.id) {
            addInvalid(sourceItem, 'The canonical merge target is missing or ambiguous in this batch. Re-resolve this source record.');
            continue;
          }

          const target = targets[0];
          if (target.resolution === 'REJECT' || target.resolution?.startsWith('MERGE:')) {
            addInvalid(sourceItem, 'The canonical merge target is rejected or merged elsewhere. Re-resolve this source record.');
            continue;
          }

          const targetProblems = validateImportCandidate(target);
          if (targetProblems.length) {
            targetProblems.forEach((reason) => addInvalid(target, `Canonical merge target: ${reason}`));
            addInvalid(sourceItem, 'The canonical merge target is invalid and cannot receive merged records. Re-resolve this source record.');
            continue;
          }

          if (completedItemIds.has(target.id)) {
            finalMergeIds.add(sourceItem.id);
            pendingMergeById.delete(sourceItem.id);
          } else {
            pendingMergeById.set(sourceItem.id, { item: sourceItem, reason: 'The canonical merge target has not been imported or verified as already present; this source is not finalized yet.' });
          }
        }

        const appendConflictNote = async (item: any, diagnostic: string) => {
          const priorNotes = item.conflictNotes?.trim();
          if (priorNotes?.includes(diagnostic)) return;
          const conflictNotes = [priorNotes, diagnostic].filter(Boolean).join('\n');
          await tx.migrationReviewItem.update({ where: { id: item.id }, data: { conflictNotes } });
        };

        for (const { item, reasons } of invalidById.values()) {
          const diagnostic = `Import blocked: ${reasons.join(' ')}`;
          await appendConflictNote(item, diagnostic);
        }
        for (const { item, reason } of pendingMergeById.values()) {
          await appendConflictNote(item, `Merge pending: ${reason}`);
        }

        const rejectedCount = items.filter((item: any) => item.resolution === 'REJECT').length;
        const mergedCount = finalMergeIds.size;
        const unresolvedCount = items.length - rejectedCount - mergedCount - completedItemIds.size;
        const completed = items.length > 0 && unresolvedCount === 0;

        if (completed) {
          await tx.migrationBatch.update({ where: { id: batchId }, data: { status: 'IMPORTED', completedAt: new Date() } });
        }

        const skippedCount = skippedExistingCount + rejectedCount + mergedCount;
        const summary = {
          createdCount,
          skippedExistingCount,
          skippedCount,
          eligibleCount: eligibleItems.length,
          rejectedCount,
          mergedCount,
          invalidCount: invalidById.size,
          identityConflictCount: Array.from(invalidById.values()).filter(({ reasons }) => reasons.some((reason) => reason.startsWith('STF code already') || reason.startsWith('Workbook source row'))).length,
          unresolvedCount,
          completed,
          batchStatus: completed ? 'IMPORTED' : batch.status,
          invalidItems: Array.from(invalidById.values()).map(({ item, reasons }) => ({
            itemId: item.id,
            recordKey: (item.sourceRef as any)?.recordKey ?? null,
            reasons,
          })),
          pendingItems: Array.from(pendingMergeById.values()).map(({ item, reason }) => ({
            itemId: item.id,
            recordKey: (item.sourceRef as any)?.recordKey ?? null,
            reasons: [reason],
          })),
        };

        await tx.auditLog.create({
          data: { userId: actorId, action: completed ? 'MIGRATION_IMPORT_COMPLETED' : 'MIGRATION_IMPORT_PARTIAL', entityType: 'MigrationBatch', entityId: batchId, metadata: summary },
        });

        return summary;
      });

      return result;
    } catch (err) {
      const errorCode = typeof err === 'object' && err !== null && 'code' in err
        && typeof (err as { code?: unknown }).code === 'string'
        ? (err as { code: string }).code
        : undefined;
      await this.prisma.auditLog.create({
        data: {
          userId: actorId,
          action: 'MIGRATION_IMPORT_FAILED',
          entityType: 'MigrationBatch',
          entityId: batchId,
          metadata: {
            errorType: err instanceof Error ? err.name : 'UnknownError',
            ...(errorCode ? { errorCode } : {}),
          },
        },
      });
      throw err;
    }
  }
}
