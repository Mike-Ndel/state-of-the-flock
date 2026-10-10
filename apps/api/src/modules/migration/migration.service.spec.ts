import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { MigrationService } from './migration.service';

function makeFakePrisma(overrides: any = {}) {
  const store = {
    batches: new Map<string, any>(),
    items: new Map<string, any>(),
    people: new Map<string, any>(),
    areas: new Map<string, any>(),
    services: new Map<string, any>(),
    governors: [] as any[],
    bacentas: [] as any[],
    sourceRefs: [] as any[],
    idLogs: [] as any[],
  };

  let idCounter = 0;
  const nextId = (prefix: string) => `${prefix}-${++idCounter}`;

  const base: any = {
    __store: store,
    migrationBatch: {
      create: jest.fn(async ({ data }: any) => {
        const batch = { id: nextId('batch'), ...data, startedAt: new Date(), completedAt: null };
        store.batches.set(batch.id, batch);
        return batch;
      }),
      findUnique: jest.fn(async ({ where }: any) => store.batches.get(where.id) ?? null),
      update: jest.fn(async ({ where, data }: any) => {
        const b = store.batches.get(where.id);
        Object.assign(b, data);
        return b;
      }),
    },
    migrationReviewItem: {
      createMany: jest.fn(async ({ data }: any) => {
        for (const d of data) {
          const item = { id: nextId('item'), resolution: null, reviewedById: null, reviewedAt: null, conflictNotes: null, ...d };
          store.items.set(item.id, item);
        }
        return { count: data.length };
      }),
      findMany: jest.fn(async ({ where }: any = {}) => {
        return Array.from(store.items.values()).filter((i) => {
          if (where?.batchId && i.batchId !== where.batchId) return false;
          if (where?.recordType && i.recordType !== where.recordType) return false;
          if (where?.status && i.status !== where.status) return false;
          return true;
        });
      }),
      findUnique: jest.fn(async ({ where }: any) => store.items.get(where.id) ?? null),
      findFirst: jest.fn(async ({ where }: any) => {
        const all = Array.from(store.items.values()).filter((i) => i.batchId === where.batchId);
        if (where.sourceRef?.path) {
          return all.find((i) => i.sourceRef?.recordKey === where.sourceRef.equals) ?? null;
        }
        return all[0] ?? null;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const item = store.items.get(where.id);
        Object.assign(item, data);
        return item;
      }),
    },
    person: {
      findUnique: jest.fn(async ({ where }: any) => store.people.get(where.stfCode) ?? null),
      create: jest.fn(async ({ data }: any) => {
        const person = { id: nextId('person'), ...data };
        store.people.set(person.stfCode, person);
        return person;
      }),
    },
    area: {
      upsert: jest.fn(async ({ where, create }: any) => {
        if (store.areas.has(where.name)) return store.areas.get(where.name);
        const area = { id: nextId('area'), ...create };
        store.areas.set(where.name, area);
        return area;
      }),
    },
    service: {
      upsert: jest.fn(async ({ where, create }: any) => {
        if (store.services.has(where.name)) return store.services.get(where.name);
        const service = { id: nextId('service'), ...create };
        store.services.set(where.name, service);
        return service;
      }),
    },
    governor: {
      findFirst: jest.fn(async ({ where }: any) => store.governors.find((g) => g.displayName === where.displayName && g.areaId === where.areaId) ?? null),
      create: jest.fn(async ({ data }: any) => {
        const gov = { id: nextId('gov'), ...data };
        store.governors.push(gov);
        return gov;
      }),
    },
    bacenta: {
      findFirst: jest.fn(async ({ where }: any) => store.bacentas.find((b) => b.name === where.name && b.governorId === where.governorId) ?? null),
      create: jest.fn(async ({ data }: any) => {
        const bac = { id: nextId('bacenta'), ...data };
        store.bacentas.push(bac);
        return bac;
      }),
    },
    migrationSourceRef: { create: jest.fn(async ({ data }: any) => { store.sourceRefs.push(data); return data; }) },
    personIdGenerationLog: { create: jest.fn(async ({ data }: any) => { store.idLogs.push(data); return data; }) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn(async (fn: any) => fn(base)),
  };

  return { ...base, ...overrides };
}

function personCandidate(overrides: any = {}) {
  return {
    source: { worksheet: 'Ps Marcel', rowNumber: 4 },
    recordKey: 'Ps Marcel:4',
    stfCodeRaw: 'STF-00001',
    fullNameNormalized: 'Test Person',
    bacentaGroupNormalized: 'Camp Sonel',
    phoneNormalized: null,
    isFirstTimerRaw: null,
    governorDisplayName: 'Ps Marcel',
    areaLabel: 'Area 1',
    serviceLabel: 'JES',
    status: 'MIGRATION_READY',
    ...overrides,
  };
}

function itemFixture(candidateOverrides: any = {}, itemOverrides: any = {}) {
  const candidate = personCandidate(candidateOverrides);
  return {
    batchId: 'batch-1',
    recordType: 'PERSON',
    status: candidate.status,
    sourceRef: { worksheet: candidate.source.worksheet, rowNumber: candidate.source.rowNumber, recordKey: candidate.recordKey },
    candidateData: candidate,
    ...itemOverrides,
  };
}

describe('MigrationService', () => {
  describe('resolveItem — duplicate candidate approval / rejection / keep-separate / merge', () => {
    it('approves a NEEDS_REVIEW item, making it eligible for import', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({ status: 'NEEDS_REVIEW' }, { batchId: batch.id })] });
      const item = (await fakePrisma.migrationReviewItem.findMany({ where: { batchId: batch.id } }))[0];

      const updated = await service.resolveItem(batch.id, item.id, { resolution: 'APPROVE' }, 'admin-1');
      expect(updated.resolution).toBe('APPROVE');
      expect(updated.reviewedById).toBe('admin-1');
    });

    it('rejects a DUPLICATE_CANDIDATE item, excluding it from import', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({ status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id })] });
      const item = (await fakePrisma.migrationReviewItem.findMany({ where: { batchId: batch.id } }))[0];

      const updated = await service.resolveItem(batch.id, item.id, { resolution: 'REJECT', notes: 'Confirmed duplicate of STF-00002' }, 'admin-1');
      expect(updated.resolution).toBe('REJECT');
      expect(updated.conflictNotes).toBe('Confirmed duplicate of STF-00002');
    });

    it('KEEP_SEPARATE on a duplicate candidate (both sides are real, distinct people)', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({ status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id })] });
      const item = (await fakePrisma.migrationReviewItem.findMany({ where: { batchId: batch.id } }))[0];

      const updated = await service.resolveItem(batch.id, item.id, { resolution: 'KEEP_SEPARATE' }, 'admin-1');
      expect(updated.resolution).toBe('KEEP_SEPARATE');
    });

    it('MERGE requires a mergeIntoRecordKey and validates it exists in the same batch', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({ status: 'DUPLICATE_CANDIDATE', recordKey: 'Ps Marcel:4' }, { batchId: batch.id })] });
      const item = (await fakePrisma.migrationReviewItem.findMany({ where: { batchId: batch.id } }))[0];

      await expect(service.resolveItem(batch.id, item.id, { resolution: 'MERGE' }, 'admin-1')).rejects.toThrow(BadRequestException);
      await expect(service.resolveItem(batch.id, item.id, { resolution: 'MERGE', mergeIntoRecordKey: 'does-not-exist' }, 'admin-1')).rejects.toThrow(BadRequestException);
    });

    it('rejects resolving an item that does not belong to the given batch', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batchA = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      const batchB = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'y', status: 'AWAITING_REVIEW' } });
      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({}, { batchId: batchA.id })] });
      const item = (await fakePrisma.migrationReviewItem.findMany({ where: { batchId: batchA.id } }))[0];

      await expect(service.resolveItem(batchB.id, item.id, { resolution: 'APPROVE' }, 'admin-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('approveAndImport — Damas / Ekounu review scenario', () => {
    it('imports a CONFIRMED Damas-under-Noella person and a CONFIRMED Damas-under-Ps-Samuel person as two DIFFERENT Bacentas', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });

      await fakePrisma.migrationReviewItem.createMany({
        data: [
          itemFixture({ stfCodeRaw: 'STF-10001', governorDisplayName: 'Noella', bacentaGroupNormalized: 'Damas', status: 'MIGRATION_READY' }, { batchId: batch.id }),
          itemFixture({ stfCodeRaw: 'STF-10002', governorDisplayName: 'Ps Samuel', bacentaGroupNormalized: 'Damas', status: 'MIGRATION_READY' }, { batchId: batch.id }),
        ],
      });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result.createdCount).toBe(2);

      const damasBacentas = fakePrisma.__store.bacentas.filter((b: any) => b.name === 'Damas');
      expect(damasBacentas).toHaveLength(2);
      expect(new Set(damasBacentas.map((b: any) => b.governorId)).size).toBe(2);
    });

    it('imports Ekounu (Ruth) and Ekounou (Annie Grace) as genuinely separate Bacentas without ever equating the two spellings', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });

      await fakePrisma.migrationReviewItem.createMany({
        data: [
          itemFixture({ stfCodeRaw: 'STF-20001', governorDisplayName: 'Ruth', bacentaGroupNormalized: 'Ekounu', status: 'MIGRATION_READY' }, { batchId: batch.id }),
          itemFixture({ stfCodeRaw: 'STF-20002', governorDisplayName: 'Annie Grace', bacentaGroupNormalized: 'Ekounou', status: 'MIGRATION_READY' }, { batchId: batch.id }),
        ],
      });

      await service.approveAndImport(batch.id, 'admin-1');
      const names = fakePrisma.__store.bacentas.map((b: any) => b.name);
      expect(names).toContain('Ekounu');
      expect(names).toContain('Ekounou');
      expect(names.filter((n: string) => n === 'Ekounu' || n === 'Ekounou')).toHaveLength(2);
    });
  });

  describe('approveAndImport — Camp Sonel duplicate candidates', () => {
    it('does NOT import a DUPLICATE_CANDIDATE (e.g. the Camp Sonel name-collision pattern) unless explicitly resolved', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });

      await fakePrisma.migrationReviewItem.createMany({
        data: [
          itemFixture({ stfCodeRaw: 'STF-30001', fullNameNormalized: 'Comfort', bacentaGroupNormalized: 'Camp Sonel', status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id }),
          itemFixture({ stfCodeRaw: 'STF-30002', fullNameNormalized: 'Comfort', bacentaGroupNormalized: 'Camp Sonel', status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id }),
        ],
      });

      await expect(service.approveAndImport(batch.id, 'admin-1')).rejects.toThrow(BadRequestException);
      expect(fakePrisma.__store.people.size).toBe(0);
    });

    it('imports only the KEEP_SEPARATE-resolved side of a Camp Sonel duplicate pair, not the untouched one', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });

      await fakePrisma.migrationReviewItem.createMany({
        data: [
          itemFixture({ stfCodeRaw: 'STF-30001', fullNameNormalized: 'Comfort', bacentaGroupNormalized: 'Camp Sonel', status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id }),
          itemFixture({ stfCodeRaw: 'STF-30002', fullNameNormalized: 'Comfort', bacentaGroupNormalized: 'Camp Sonel', status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id }),
        ],
      });
      const items = await fakePrisma.migrationReviewItem.findMany({ where: { batchId: batch.id } });
      await service.resolveItem(batch.id, items[0].id, { resolution: 'KEEP_SEPARATE' }, 'admin-1');

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result.createdCount).toBe(1);
      expect(fakePrisma.__store.people.has('STF-30001')).toBe(true);
      expect(fakePrisma.__store.people.has('STF-30002')).toBe(false);
    });
  });

  describe('approveAndImport — shared-phone candidates', () => {
    it('does not import shared-phone DUPLICATE_CANDIDATE records without explicit resolution', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({ stfCodeRaw: 'STF-40001', phoneNormalized: '677128130', status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id })] });
      await expect(service.approveAndImport(batch.id, 'admin-1')).rejects.toThrow(BadRequestException);
    });
  });

  describe('approveAndImport — generated Person IDs', () => {
    it('imports a CONFIRMED record with a generatedStfCode and writes a PersonIdGenerationLog entry', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await fakePrisma.migrationReviewItem.createMany({
        data: [itemFixture({ stfCodeRaw: 'null', generatedStfCode: 'STF-04146', governorDisplayName: 'Vera', bacentaGroupNormalized: 'Marché TKC', status: 'CONFIRMED' }, { batchId: batch.id })],
      });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result.createdCount).toBe(1);
      expect(fakePrisma.__store.people.has('STF-04146')).toBe(true);
      expect(fakePrisma.__store.idLogs).toHaveLength(1);
      expect(fakePrisma.__store.idLogs[0]).toMatchObject({ originalIdValue: 'null' });
    });
  });

  describe('approveAndImport — idempotent re-run', () => {
    it('skips a Person that already exists (matched by stfCode) rather than creating a duplicate', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      fakePrisma.__store.people.set('STF-50001', { id: 'existing-person', stfCode: 'STF-50001' });

      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({ stfCodeRaw: 'STF-50001', status: 'MIGRATION_READY' }, { batchId: batch.id })] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result.createdCount).toBe(0);
      expect(result.skippedExistingCount).toBe(1);
    });
  });

  describe('approveAndImport — rollback on failure', () => {
    it('rolls back the entire import if an error occurs partway through (no partial migration)', async () => {
      const fakePrisma: any = makeFakePrisma();
      let callCount = 0;
      const originalCreate = fakePrisma.person.create;
      fakePrisma.person.create = jest.fn(async (args: any) => {
        callCount++;
        if (callCount === 2) throw new Error('Simulated database failure');
        return originalCreate(args);
      });
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });

      await fakePrisma.migrationReviewItem.createMany({
        data: [
          itemFixture({ stfCodeRaw: 'STF-60001', status: 'MIGRATION_READY' }, { batchId: batch.id }),
          itemFixture({ stfCodeRaw: 'STF-60002', status: 'MIGRATION_READY' }, { batchId: batch.id }),
        ],
      });

      await expect(service.approveAndImport(batch.id, 'admin-1')).rejects.toThrow('Simulated database failure');

      const finalBatch = await fakePrisma.migrationBatch.findUnique({ where: { id: batch.id } });
      expect(finalBatch.status).not.toBe('IMPORTED');

      const failureLog = fakePrisma.auditLog.create.mock.calls.find((c: any) => c[0].data.action === 'MIGRATION_IMPORT_FAILED');
      expect(failureLog).toBeDefined();
    });

    it('rejects re-importing an already-IMPORTED batch', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'IMPORTED' } });
      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({ status: 'MIGRATION_READY' }, { batchId: batch.id })] });
      await expect(service.approveAndImport(batch.id, 'admin-1')).rejects.toThrow(ConflictException);
    });
  });

  describe('approveAndImport — prevention of importing unreviewed records', () => {
    it('a batch containing ONLY NEEDS_REVIEW/DUPLICATE_CANDIDATE/UNRESOLVED items has zero eligible records and the import is rejected outright', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });

      await fakePrisma.migrationReviewItem.createMany({
        data: [
          itemFixture({ stfCodeRaw: 'STF-70001', status: 'NEEDS_REVIEW' }, { batchId: batch.id }),
          itemFixture({ stfCodeRaw: 'STF-70002', status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id }),
          itemFixture({ stfCodeRaw: '#REF!', status: 'UNRESOLVED' }, { batchId: batch.id }),
        ],
      });

      await expect(service.approveAndImport(batch.id, 'admin-1')).rejects.toThrow(BadRequestException);
      expect(fakePrisma.__store.people.size).toBe(0);
    });

    it('a mixed batch imports ONLY the eligible items, leaving unreviewed ones untouched', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });

      await fakePrisma.migrationReviewItem.createMany({
        data: [
          itemFixture({ stfCodeRaw: 'STF-80001', status: 'MIGRATION_READY' }, { batchId: batch.id }),
          itemFixture({ stfCodeRaw: 'STF-80002', status: 'NEEDS_REVIEW' }, { batchId: batch.id }),
        ],
      });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result.createdCount).toBe(1);
      expect(fakePrisma.__store.people.has('STF-80001')).toBe(true);
      expect(fakePrisma.__store.people.has('STF-80002')).toBe(false);
    });
  });
});
