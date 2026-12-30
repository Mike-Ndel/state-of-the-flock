import { createHash, randomInt, randomUUID } from 'crypto';
import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MigrationService } from './migration.service';

const integrationEnabled = process.env.STF_MIGRATION_INTEGRATION === '1';
const describePostgres = integrationEnabled ? describe : describe.skip;

describePostgres('MigrationService PostgreSQL integration', () => {
  let prisma: PrismaService;
  let service: MigrationService;
  let actorId: string;
  let suffix: string;
  let batchSequence = 0;
  let recordSequence = 0;
  let codeBase: number;

  beforeAll(async () => {
    const databaseUrl = process.env.STF_MIGRATION_INTEGRATION_DATABASE_URL;
    const expectedDatabase = process.env.STF_MIGRATION_INTEGRATION_DB_NAME;
    const expectedUser = process.env.STF_MIGRATION_INTEGRATION_DB_USER;
    if (!databaseUrl || !expectedDatabase || !expectedUser) {
      throw new Error('PostgreSQL integration requires explicit test database connection variables.');
    }

    const target = new URL(databaseUrl);
    if (target.hostname !== '127.0.0.1' || target.pathname.slice(1) !== expectedDatabase || !expectedDatabase.startsWith('stf_migration_it_')) {
      throw new Error('Refusing PostgreSQL integration because the configured target is not the isolated local migration test database.');
    }

    // Prisma Client reads the explicit test URL from process.env. No dotenv
    // loader is invoked from this test.
    process.env.DATABASE_URL = databaseUrl;
    prisma = new PrismaService();
    await prisma.$connect();
    const [identity] = await prisma.$queryRaw<Array<{ db_name: string; db_user: string }>>`
      SELECT current_database() AS db_name, current_user AS db_user
    `;
    if (identity?.db_name !== expectedDatabase || identity?.db_user !== expectedUser) {
      await prisma.$disconnect();
      throw new Error('Connected PostgreSQL identity does not match the explicitly approved test target.');
    }

    service = new MigrationService(prisma);
    suffix = randomUUID().replace(/-/g, '');
    codeBase = randomInt(10000, 90000);
    const role = await prisma.role.create({ data: { name: `STF_IT_${suffix}` } });
    const actor = await prisma.user.create({
      data: {
        email: `migration-it-${suffix}@example.test`,
        passwordHash: 'integration-test-only-not-a-login-credential',
        roleId: role.id,
        createdById: 'migration-postgres-integration',
      },
    });
    actorId = actor.id;

    // This test-only trigger fails after person/source rows have been written,
    // proving PostgreSQL rolls those earlier writes back with the transaction.
    await prisma.$executeRaw`
      CREATE OR REPLACE FUNCTION stf_migration_it_fail_id_log() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW."originalIdValue" = 'STF_IT_FORCE_ROLLBACK' THEN
          RAISE EXCEPTION 'intentional migration integration rollback';
        END IF;
        RETURN NEW;
      END
      $$
    `;
    const [triggerState] = await prisma.$queryRaw<Array<{ present: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'stf_migration_it_fail_id_log_trigger'
      ) AS present
    `;
    if (!triggerState.present) {
      await prisma.$executeRaw`
        CREATE TRIGGER stf_migration_it_fail_id_log_trigger
        BEFORE INSERT ON "person_id_generation_log"
        FOR EACH ROW EXECUTE FUNCTION stf_migration_it_fail_id_log()
      `;
    }
  }, 30000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
  });

  async function createBatch(records: Array<{
    status?: 'MIGRATION_READY' | 'NEEDS_REVIEW' | 'DUPLICATE_CANDIDATE';
    resolution?: string | null;
    recordKey?: string;
    generatedStfCode?: string;
    stfCodeRaw?: string;
  }>) {
    const sequence = ++batchSequence;
    const batch = await prisma.migrationBatch.create({
      data: {
        sourceFile: 'synthetic-integration-fixture.xlsx',
        sourceFingerprint: createHash('sha256').update(`${suffix}-${sequence}`).digest('hex'),
        status: 'AWAITING_REVIEW',
      },
    });
    const items = [] as Array<{ id: string; sourceRef: any; candidateData: any }>;
    for (const input of records) {
      const number = ++recordSequence;
      const worksheet = `Integration ${suffix}`;
      const rowNumber = number;
      const recordKey = input.recordKey ?? `${worksheet}:${rowNumber}`;
      const stfCode = input.generatedStfCode ?? `STF-${String((codeBase + number) % 100000).padStart(5, '0')}`;
      const candidateData = {
        source: { worksheet, rowNumber },
        recordKey,
        generatedStfCode: stfCode,
        stfCodeRaw: input.stfCodeRaw ?? stfCode,
        fullNameNormalized: `Integration Person ${number}`,
        bacentaGroupNormalized: `Integration Bacenta ${suffix}-${number}`,
        phoneNormalized: null,
        isFirstTimerRaw: null,
        governorDisplayName: `Integration Governor ${suffix}`,
        areaLabel: `Integration Area ${suffix}-${number}`,
        serviceLabel: `Integration Service ${suffix}`,
      };
      const item = await prisma.migrationReviewItem.create({
        data: {
          batchId: batch.id,
          recordType: 'PERSON',
          status: input.status ?? 'MIGRATION_READY',
          sourceRef: { worksheet, rowNumber, recordKey },
          candidateData,
          resolution: input.resolution ?? null,
        },
      });
      items.push({ id: item.id, sourceRef: item.sourceRef, candidateData });
    }
    return { batch, items };
  }

  function sourceReferenceWhere(batch: any, item: any) {
    return {
      sourceFingerprint: batch.sourceFingerprint,
      worksheet: item.candidateData.source.worksheet,
      rowNumber: item.candidateData.source.rowNumber,
    };
  }

  it('serializes two simultaneous imports so only one completes and one person is created', async () => {
    const { batch, items } = await createBatch([{}]);
    const outcomes = await Promise.allSettled([
      service.approveAndImport(batch.id, actorId),
      service.approveAndImport(batch.id, actorId),
    ]);
    const succeeded = outcomes.filter((outcome) => outcome.status === 'fulfilled') as PromiseFulfilledResult<any>[];
    const failed = outcomes.filter((outcome) => outcome.status === 'rejected') as PromiseRejectedResult[];

    expect(succeeded).toHaveLength(1);
    expect(succeeded[0].value).toMatchObject({ completed: true, batchStatus: 'IMPORTED', createdCount: 1 });
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toBeInstanceOf(ConflictException);
    const importedSource = await prisma.migrationSourceRef.findFirst({ where: sourceReferenceWhere(batch, items[0]), include: { person: true } });
    expect(importedSource?.person?.stfCode).toMatch(/^STF-\d{5}$/);
    expect(importedSource?.person?.stfCode).not.toBe(items[0].candidateData.stfCodeRaw);
    expect((await prisma.migrationBatch.findUniqueOrThrow({ where: { id: batch.id } })).status).toBe('IMPORTED');
  });

  it('linearizes a review rejection racing an import without importing a rejected row', async () => {
    const { batch, items } = await createBatch([{}]);
    const outcomes = await Promise.allSettled([
      service.resolveItem(batch.id, items[0].id, { resolution: 'REJECT' }, actorId),
      service.approveAndImport(batch.id, actorId),
    ]);
    const [review, importing] = outcomes;
    expect(importing.status).toBe('fulfilled');
    if (review.status === 'fulfilled') {
      expect((importing as PromiseFulfilledResult<any>).value).toMatchObject({ createdCount: 0, rejectedCount: 1, completed: true });
      expect(await prisma.migrationSourceRef.count({ where: sourceReferenceWhere(batch, items[0]) })).toBe(0);
      expect((await prisma.migrationReviewItem.findUniqueOrThrow({ where: { id: items[0].id } })).resolution).toBe('REJECT');
    } else {
      expect(review.reason).toBeInstanceOf(ConflictException);
      expect((importing as PromiseFulfilledResult<any>).value).toMatchObject({ createdCount: 1, completed: true });
      expect((await prisma.migrationReviewItem.findUniqueOrThrow({ where: { id: items[0].id } })).resolution).toBeNull();
      expect(await prisma.migrationSourceRef.count({ where: sourceReferenceWhere(batch, items[0]) })).toBe(1);
    }
    expect((await prisma.migrationBatch.findUniqueOrThrow({ where: { id: batch.id } })).status).toBe('IMPORTED');
  });

  it('does not allow a merge target to be rejected while import is finalizing its merge source', async () => {
    const targetKey = `merge-target-${suffix}`;
    const { batch, items } = await createBatch([
      { status: 'DUPLICATE_CANDIDATE', recordKey: `merge-source-${suffix}`, resolution: `MERGE:${targetKey}` },
      { status: 'MIGRATION_READY', recordKey: targetKey },
    ]);
    const outcomes = await Promise.allSettled([
      service.resolveItem(batch.id, items[1].id, { resolution: 'REJECT' }, actorId),
      service.approveAndImport(batch.id, actorId),
    ]);
    const [review, importing] = outcomes;
    expect(review.status).toBe('rejected');
    expect((review as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
    expect(importing.status).toBe('fulfilled');
    expect((importing as PromiseFulfilledResult<any>).value).toMatchObject({ completed: true, mergedCount: 1, createdCount: 1 });
    expect((await prisma.migrationReviewItem.findUniqueOrThrow({ where: { id: items[1].id } })).resolution).toBeNull();
    expect(await prisma.migrationSourceRef.count({ where: sourceReferenceWhere(batch, items[1]) })).toBe(1);
    expect(await prisma.migrationSourceRef.count({ where: sourceReferenceWhere(batch, items[0]) })).toBe(0);
  });

  it('rolls back person, source reference, organization rows, and batch completion after a database error', async () => {
    const { batch, items } = await createBatch([{ stfCodeRaw: 'STF_IT_FORCE_ROLLBACK' }]);
    const candidate = items[0].candidateData;
    const personCountBefore = await prisma.person.count();
    await expect(service.approveAndImport(batch.id, actorId)).rejects.toThrow('intentional migration integration rollback');

    expect(await prisma.person.count()).toBe(personCountBefore);
    expect(await prisma.migrationSourceRef.count({ where: sourceReferenceWhere(batch, items[0]) })).toBe(0);
    expect(await prisma.area.count({ where: { name: candidate.areaLabel } })).toBe(0);
    expect(await prisma.migrationSourceRef.count({ where: { worksheet: candidate.source.worksheet, rowNumber: candidate.source.rowNumber } })).toBe(0);
    expect(await prisma.migrationBatch.findUniqueOrThrow({ where: { id: batch.id } })).toMatchObject({ status: 'AWAITING_REVIEW', completedAt: null });
    expect(await prisma.auditLog.count({ where: { entityId: batch.id, action: 'MIGRATION_IMPORT_FAILED' } })).toBe(1);
  });

  it('retries a partial import idempotently and prevents another import after completion', async () => {
    const { batch, items } = await createBatch([{}, { status: 'NEEDS_REVIEW' }]);
    const first = await service.approveAndImport(batch.id, actorId);
    expect(first).toMatchObject({ createdCount: 1, unresolvedCount: 1, completed: false });
    await service.resolveItem(batch.id, items[1].id, { resolution: 'APPROVE' }, actorId);

    const retry = await service.approveAndImport(batch.id, actorId);
    expect(retry).toMatchObject({ createdCount: 1, skippedExistingCount: 1, unresolvedCount: 0, completed: true, batchStatus: 'IMPORTED' });
    expect(await prisma.migrationSourceRef.count({ where: { sourceFingerprint: batch.sourceFingerprint } })).toBe(2);
    expect(await prisma.person.count({ where: { sourceRef: { sourceFingerprint: batch.sourceFingerprint } } })).toBe(2);
    await expect(service.approveAndImport(batch.id, actorId)).rejects.toThrow(ConflictException);
    expect(await prisma.migrationSourceRef.count({ where: { sourceFingerprint: batch.sourceFingerprint } })).toBe(2);
    expect(await prisma.person.count({ where: { sourceRef: { sourceFingerprint: batch.sourceFingerprint } } })).toBe(2);
  });

  it('handles legacy Excel ID collisions by generating a new STF ID, preserving the original ID, linking MigrationSourceRef, and keeping existing people unchanged', async () => {
    const collidingCode = 'STF-90001';
    const existingArea = await prisma.area.create({ data: { name: `Existing Area ${suffix}`, createdBy: actorId } });
    const existingService = await prisma.service.create({ data: { name: `Existing Service ${suffix}` } });
    const existingGovernor = await prisma.governor.create({
      data: { displayName: `Existing Governor ${suffix}`, areaId: existingArea.id, serviceId: existingService.id },
    });
    const existingBacenta = await prisma.bacenta.create({
      data: { name: `Existing Bacenta ${suffix}`, governorId: existingGovernor.id },
    });
    const existingPerson = await prisma.person.create({
      data: {
        stfCode: collidingCode,
        fullName: 'Existing Preseeded Person',
        phone: '5550199',
        isFirstTimer: true,
        bacentaId: existingBacenta.id,
        status: 'CONFIRMED',
      },
    });

    const { batch, items } = await createBatch([
      { generatedStfCode: collidingCode, stfCodeRaw: collidingCode, status: 'MIGRATION_READY' },
    ]);

    const result = await service.approveAndImport(batch.id, actorId);
    expect(result).toMatchObject({
      createdCount: 1,
      skippedExistingCount: 0,
      invalidCount: 0,
      unresolvedCount: 0,
      completed: true,
      batchStatus: 'IMPORTED',
    });

    const existingAfter = await prisma.person.findUniqueOrThrow({
      where: { id: existingPerson.id },
      include: { sourceRef: true, idGenLog: true },
    });
    expect(existingAfter).toMatchObject({
      id: existingPerson.id,
      stfCode: collidingCode,
      fullName: 'Existing Preseeded Person',
      phone: '5550199',
      isFirstTimer: true,
      bacentaId: existingBacenta.id,
      status: 'CONFIRMED',
      sourceRef: null,
      idGenLog: null,
    });

    const importedSource = await prisma.migrationSourceRef.findFirst({
      where: sourceReferenceWhere(batch, items[0]),
      include: { person: { include: { idGenLog: true } } },
    });
    expect(importedSource).not.toBeNull();
    expect(importedSource?.personId).not.toBe(existingPerson.id);
    expect(importedSource?.person?.stfCode).toBe('STF-90002');
    expect(importedSource?.person?.fullName).toBe(items[0].candidateData.fullNameNormalized);
    expect(importedSource?.person?.idGenLog).toMatchObject({
      originalIdValue: collidingCode,
      sourceWorksheet: items[0].candidateData.source.worksheet,
      sourceRowReference: String(items[0].candidateData.source.rowNumber),
      generatedDuringMigration: true,
    });
  });

  it('blocks duplicate source rows in a batch and conflicting re-imports of an already-linked source row without altering existing people', async () => {
    const duplicateBatch = await createBatch([
      { recordKey: `dup-a-${suffix}` },
      { recordKey: `dup-b-${suffix}` },
    ]);
    await prisma.migrationReviewItem.update({
      where: { id: duplicateBatch.items[1].id },
      data: {
        sourceRef: {
          worksheet: duplicateBatch.items[0].candidateData.source.worksheet,
          rowNumber: duplicateBatch.items[0].candidateData.source.rowNumber,
          recordKey: `dup-b-${suffix}`,
        },
        candidateData: {
          ...duplicateBatch.items[1].candidateData,
          source: duplicateBatch.items[0].candidateData.source,
          recordKey: `dup-b-${suffix}`,
        },
      },
    });

    const dupResult = await service.approveAndImport(duplicateBatch.batch.id, actorId);
    expect(dupResult).toMatchObject({
      createdCount: 0,
      invalidCount: 2,
      unresolvedCount: 2,
      completed: false,
      batchStatus: 'AWAITING_REVIEW',
    });
    expect(dupResult.invalidItems.every((entry: any) =>
      entry.reasons.includes('This source row appears more than once in the batch.'))).toBe(true);
    expect(await prisma.migrationSourceRef.count({ where: { sourceFingerprint: duplicateBatch.batch.sourceFingerprint } })).toBe(0);

    const firstBatch = await createBatch([{ status: 'MIGRATION_READY' }]);
    const firstImport = await service.approveAndImport(firstBatch.batch.id, actorId);
    expect(firstImport).toMatchObject({ createdCount: 1, completed: true, batchStatus: 'IMPORTED' });

    const originalSourceRef = await prisma.migrationSourceRef.findFirstOrThrow({
      where: sourceReferenceWhere(firstBatch.batch, firstBatch.items[0]),
      include: { person: true },
    });

    const conflictingBatch = await prisma.migrationBatch.create({
      data: {
        sourceFile: 'synthetic-integration-fixture.xlsx',
        sourceFingerprint: firstBatch.batch.sourceFingerprint,
        status: 'AWAITING_REVIEW',
      },
    });
    await prisma.migrationReviewItem.create({
      data: {
        batchId: conflictingBatch.id,
        recordType: 'PERSON',
        status: 'MIGRATION_READY',
        sourceRef: firstBatch.items[0].sourceRef,
        candidateData: {
          ...firstBatch.items[0].candidateData,
          fullNameNormalized: 'Conflicting Different Person',
          stfCodeRaw: originalSourceRef.person?.stfCode,
        },
      },
    });

    const conflictResult = await service.approveAndImport(conflictingBatch.id, actorId);
    expect(conflictResult).toMatchObject({
      createdCount: 0,
      invalidCount: 1,
      identityConflictCount: 1,
      completed: false,
      batchStatus: 'AWAITING_REVIEW',
    });
    expect(await prisma.migrationSourceRef.count({ where: sourceReferenceWhere(firstBatch.batch, firstBatch.items[0]) })).toBe(1);
    const untouchedPerson = await prisma.person.findUniqueOrThrow({ where: { id: originalSourceRef.personId! } });
    expect(untouchedPerson.fullName).toBe(firstBatch.items[0].candidateData.fullNameNormalized);
  });
});
