import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { MigrationService } from './migration.service';
import { runDryRun } from '@stf/migration-pipeline';
import { existsSync } from 'fs';
import * as XLSX from 'xlsx';
import { Prisma } from '@prisma/client';

jest.mock('@stf/migration-pipeline', () => ({ runDryRun: jest.fn() }));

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
    auditLogs: [] as any[],
  };

  let idCounter = 0;
  let transactionTail: Promise<void> = Promise.resolve();
  const nextId = (prefix: string) => `${prefix}-${++idCounter}`;

  const base: any = {
    __store: store,
    migrationBatch: {
      create: jest.fn(async ({ data }: any) => {
        const batch = { id: nextId('batch'), sourceFingerprint: 'test-workbook-fingerprint', ...data, startedAt: new Date(), completedAt: null };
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
      findMany: jest.fn(async ({ where, skip = 0, take }: any = {}) => {
        const filtered = Array.from(store.items.values()).filter((i) => {
          if (where?.batchId && i.batchId !== where.batchId) return false;
          if (where?.recordType && i.recordType !== where.recordType) return false;
          if (where?.status && i.status !== where.status) return false;
          if (where?.resolution === null && i.resolution !== null) return false;
          if (typeof where?.resolution === 'string' && i.resolution !== where.resolution) return false;
          if (where?.resolution?.startsWith && !i.resolution?.startsWith(where.resolution.startsWith)) return false;
          return true;
        }).sort((a, b) => a.id.localeCompare(b.id));
        return take === undefined ? filtered : filtered.slice(skip, skip + take);
      }),
      count: jest.fn(async ({ where }: any = {}) => Array.from(store.items.values()).filter((i) => {
        if (where?.batchId && i.batchId !== where.batchId) return false;
        if (where?.recordType && i.recordType !== where.recordType) return false;
        if (where?.status && i.status !== where.status) return false;
        if (where?.resolution === null && i.resolution !== null) return false;
        if (typeof where?.resolution === 'string' && i.resolution !== where.resolution) return false;
        if (where?.resolution?.startsWith && !i.resolution?.startsWith(where.resolution.startsWith)) return false;
        return true;
      }).length),
      findUnique: jest.fn(async ({ where }: any) => store.items.get(where.id) ?? null),
      findFirst: jest.fn(async ({ where }: any) => {
        const all = Array.from(store.items.values()).filter((i) => i.batchId === where.batchId);
        if (where.id) return all.find((i) => i.id === where.id) ?? null;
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
      findUnique: jest.fn(async ({ where }: any) => {
        const person = where.id
          ? Array.from(store.people.values()).find((row) => row.id === where.id)
          : store.people.get(where.stfCode);
        if (!person) return null;
        const bacenta = store.bacentas.find((row) => row.id === person.bacentaId);
        const governor = store.governors.find((row) => row.id === bacenta?.governorId);
        const area = Array.from(store.areas.values()).find((row) => row.id === governor?.areaId);
        const service = Array.from(store.services.values()).find((row) => row.id === governor?.serviceId);
        return {
          ...person,
          bacenta: bacenta ? { ...bacenta, governor: governor ? { ...governor, area, service } : null } : person.bacenta ?? null,
        };
      }),
      create: jest.fn(async ({ data }: any) => {
        const person = { id: nextId('person'), ...data };
        store.people.set(person.stfCode, person);
        return person;
      }),
      findFirst: jest.fn(async () => Array.from(store.people.values())
        .filter((row) => row.stfCode.startsWith('STF-'))
        .sort((left, right) => right.stfCode.localeCompare(left.stfCode))[0] ?? null),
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
    migrationSourceRef: {
      findMany: jest.fn(async ({ where }: any) => store.sourceRefs.filter((ref) =>
        ref.sourceFingerprint === where.sourceFingerprint && ref.worksheet === where.worksheet && ref.rowNumber === where.rowNumber)),
      create: jest.fn(async ({ data }: any) => {
        const saved = { id: nextId('source-ref'), ...data };
        store.sourceRefs.push(saved);
        const person = Array.from(store.people.values()).find((row) => row.id === data.personId);
        if (person) person.sourceRef = { worksheet: data.worksheet, rowNumber: data.rowNumber, sourceFingerprint: data.sourceFingerprint };
        return saved;
      }),
    },
    personIdGenerationLog: { create: jest.fn(async ({ data }: any) => { store.idLogs.push(data); return data; }) },
    auditLog: { create: jest.fn(async ({ data }: any) => { store.auditLogs.push(data); return data; }) },
    $executeRaw: jest.fn().mockResolvedValue(0),
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(async (fn: any) => {
      const previousTransaction = transactionTail;
      let releaseTransaction!: () => void;
      transactionTail = new Promise<void>((resolve) => { releaseTransaction = resolve; });
      await previousTransaction;
      const snapshot = {
        batches: new Map(Array.from(store.batches, ([key, value]) => [key, { ...value }])),
        items: new Map(Array.from(store.items, ([key, value]) => [key, { ...value }])),
        people: new Map(Array.from(store.people, ([key, value]) => [key, { ...value }])),
        areas: new Map(store.areas), services: new Map(store.services), governors: [...store.governors],
        bacentas: [...store.bacentas], sourceRefs: [...store.sourceRefs], idLogs: [...store.idLogs], auditLogs: [...store.auditLogs],
      };
      try {
        return await fn(base);
      } catch (error) {
        Object.assign(store, snapshot);
        throw error;
      } finally {
        releaseTransaction();
      }
    }),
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
  if (!Object.prototype.hasOwnProperty.call(candidateOverrides, 'source')) {
    const legacyId = typeof candidate.stfCodeRaw === 'string' ? candidate.stfCodeRaw.match(/^STF-(\d{5})$/) : null;
    if (legacyId) candidate.source = { worksheet: 'Ps Marcel', rowNumber: Number(legacyId[1]) + 1 };
  }
  return {
    batchId: 'batch-1',
    recordType: 'PERSON',
    status: candidate.status,
    sourceRef: candidate.source ? { worksheet: candidate.source.worksheet, rowNumber: candidate.source.rowNumber, recordKey: candidate.recordKey } : {},
    candidateData: candidate,
    ...itemOverrides,
  };
}

function existingPersonFromCandidate(candidate: any, id = 'existing-person', sourceRef = candidate.source, sourceFingerprint = 'test-workbook-fingerprint') {
  return {
    id,
    stfCode: candidate.generatedStfCode ?? candidate.stfCodeRaw,
    fullName: candidate.fullNameNormalized,
    phone: candidate.phoneNormalized,
    isFirstTimer: candidate.isFirstTimerRaw === 'First Timer',
    sourceRef: sourceRef ? { worksheet: sourceRef.worksheet, rowNumber: sourceRef.rowNumber, sourceFingerprint } : null,
    bacenta: {
      name: candidate.bacentaGroupNormalized,
      governor: {
        displayName: candidate.governorDisplayName,
        area: { name: candidate.areaLabel },
        service: { name: candidate.serviceLabel },
      },
    },
  };
}

describe('MigrationService', () => {
  describe('browser workbook upload', () => {
    it('rejects an empty upload, unsafe extension, and non-XLSX content before creating a batch', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      await expect(service.startDryRunFromUpload(undefined, 'admin-1')).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.startDryRunFromUpload({ originalname: 'members.xls', buffer: Buffer.from('PK\u0003\u0004') }, 'admin-1')).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.startDryRunFromUpload({ originalname: 'members.xlsx', buffer: Buffer.from('not a workbook') }, 'admin-1')).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.migrationBatch.create).not.toHaveBeenCalled();
    });

    it('rejects uploads above the server-side limit before staging them', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      await expect(service.startDryRunFromUpload({ originalname: 'oversized.xlsx', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) }, 'admin-1')).rejects.toThrow('10 MiB upload limit');
      expect(prisma.migrationBatch.create).not.toHaveBeenCalled();
    });

    it('runs the existing dry-run, stores only the safe source basename, fingerprints the upload, and removes temporary bytes', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const payload = Buffer.from('PK\u0003\u0004synthetic workbook bytes');
      let temporaryPath = '';
      (runDryRun as jest.Mock).mockImplementationOnce((filePath: string) => {
        temporaryPath = filePath;
        expect(existsSync(filePath)).toBe(true);
        return { report: { sourceFile: filePath, generatedAt: new Date(), totalRecordsDiscovered: 0, countsByStatus: {}, dataConflicts: [], generatedIds: [], bacentaCandidatePairs: [] }, classifiedRecords: [] };
      });

      const result = await service.startDryRunFromUpload({ originalname: 'C:\\private\\members.xlsx', buffer: payload, size: payload.length }, 'admin-1');
      const savedBatch = await prisma.migrationBatch.findUnique({ where: { id: result.batchId } });

      expect(savedBatch.sourceFile).toBe('members.xlsx');
      expect(savedBatch.sourceFingerprint).toBe(require('crypto').createHash('sha256').update(payload).digest('hex'));
      expect(result.report.sourceFile).toBe('members.xlsx');
      expect(temporaryPath).not.toContain('private');
      expect(existsSync(temporaryPath)).toBe(false);
    });

    it('removes temporary bytes when workbook parsing fails without creating batch history', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      let temporaryPath = '';
      (runDryRun as jest.Mock).mockImplementationOnce((filePath: string) => { temporaryPath = filePath; throw new Error('bad workbook'); });

      await expect(service.startDryRunFromUpload({ originalname: 'broken.xlsx', buffer: Buffer.from('PK\u0003\u0004bad') }, 'admin-1')).rejects.toThrow('workbook could not be read');
      expect(existsSync(temporaryPath)).toBe(false);
      expect(prisma.migrationBatch.create).not.toHaveBeenCalled();
    });

    it('rolls back the batch and review rows when dry-run audit persistence fails', async () => {
      const prisma: any = makeFakePrisma();
      prisma.auditLog.create.mockRejectedValueOnce(new Error('audit storage unavailable'));
      (runDryRun as jest.Mock).mockReturnValueOnce({
        report: {
          sourceFile: 'temporary.xlsx', generatedAt: new Date(), totalRecordsDiscovered: 1,
          countsByStatus: {}, dataConflicts: [], generatedIds: [],
          bacentaCandidatePairs: [{ status: 'NEEDS_REVIEW', bacentaA: 'A', bacentaB: 'B' }],
        },
        classifiedRecords: [personCandidate()],
      });
      const service = new MigrationService(prisma);

      await expect(service.startDryRunFromUpload({
        originalname: 'members.xlsx', buffer: Buffer.from('PK\\u0003\\u0004synthetic workbook bytes'),
      }, 'admin-1')).rejects.toThrow('audit storage unavailable');

      expect(prisma.__store.batches.size).toBe(0);
      expect(prisma.__store.items.size).toBe(0);
      expect(prisma.__store.auditLogs).toHaveLength(0);
      expect(prisma.migrationReviewItem.createMany).toHaveBeenCalledTimes(2);
    });

    it('persists a large person review set in chunks within one extended transaction', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const classifiedRecords = Array.from({ length: 1_201 }, (_, index) => personCandidate({
        source: { worksheet: 'Synthetic', rowNumber: index + 1 },
        recordKey: `Synthetic:${index + 1}`,
      }));
      (runDryRun as jest.Mock).mockReturnValueOnce({
        report: { sourceFile: 'synthetic.xlsx', generatedAt: new Date(), totalRecordsDiscovered: classifiedRecords.length, countsByStatus: {}, dataConflicts: [], generatedIds: [], bacentaCandidatePairs: [] },
        classifiedRecords,
      });

      const result = await service.startDryRunFromUpload({ originalname: 'synthetic.xlsx', buffer: Buffer.from('PK\\u0003\\u0004synthetic') }, 'admin-1');

      expect(result.batchId).toBeDefined();
      expect(prisma.migrationReviewItem.createMany.mock.calls.map(([args]: any[]) => args.data.length)).toEqual([500, 500, 201, 0]);
      expect(prisma.__store.items.size).toBe(1_201);
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 60_000 });
    });

    it('rolls back earlier person chunks if a later chunk fails', async () => {
      const prisma: any = makeFakePrisma();
      const originalCreateMany = prisma.migrationReviewItem.createMany;
      const failure = new Error('second person chunk failed');
      prisma.migrationReviewItem.createMany = jest.fn(async (args: any) => {
        if (prisma.migrationReviewItem.createMany.mock.calls.length === 2) throw failure;
        return originalCreateMany(args);
      });
      const classifiedRecords = Array.from({ length: 501 }, (_, index) => personCandidate({
        source: { worksheet: 'Synthetic', rowNumber: index + 1 },
        recordKey: `Synthetic:${index + 1}`,
      }));
      (runDryRun as jest.Mock).mockReturnValueOnce({
        report: { sourceFile: 'synthetic.xlsx', generatedAt: new Date(), totalRecordsDiscovered: classifiedRecords.length, countsByStatus: {}, dataConflicts: [], generatedIds: [], bacentaCandidatePairs: [] },
        classifiedRecords,
      });
      const service = new MigrationService(prisma);

      await expect(service.startDryRunFromUpload({ originalname: 'synthetic.xlsx', buffer: Buffer.from('PK\\u0003\\u0004synthetic') }, 'admin-1')).rejects.toBe(failure);

      expect((failure as any).diagnosticOperation).toBe('person_review_items_create_many');
      expect(prisma.migrationReviewItem.createMany).toHaveBeenCalledTimes(2);
      expect(prisma.__store.batches.size).toBe(0);
      expect(prisma.__store.items.size).toBe(0);
      expect(prisma.__store.auditLogs).toHaveLength(0);
    });

    it.each([
      ['migration_batch_create', 'batch'],
      ['person_review_items_create_many', 'person'],
      ['bacenta_pair_review_items_create_many', 'bacenta'],
      ['migration_audit_log_create', 'audit'],
    ])('attaches %s to the corresponding failed transaction write', async (operation, failurePoint) => {
      const prisma: any = makeFakePrisma();
      const error = new Prisma.PrismaClientKnownRequestError('synthetic failure', { code: 'P2002', clientVersion: 'test' });
      if (failurePoint === 'batch') prisma.migrationBatch.create.mockRejectedValueOnce(error);
      if (failurePoint === 'person') prisma.migrationReviewItem.createMany.mockRejectedValueOnce(error);
      if (failurePoint === 'bacenta') prisma.migrationReviewItem.createMany.mockImplementationOnce(async ({ data }: any) => {
        for (const d of data) prisma.__store.items.set(`item-${prisma.__store.items.size}`, d);
        return { count: data.length };
      }).mockRejectedValueOnce(error);
      if (failurePoint === 'audit') prisma.auditLog.create.mockRejectedValueOnce(error);
      (runDryRun as jest.Mock).mockReturnValueOnce({
        report: { sourceFile: 'synthetic.xlsx', generatedAt: new Date(), totalRecordsDiscovered: 1, countsByStatus: {}, dataConflicts: [], generatedIds: [], bacentaCandidatePairs: [{ status: 'NEEDS_REVIEW', bacentaA: 'A', bacentaB: 'B' }] },
        classifiedRecords: [personCandidate()],
      });
      const service = new MigrationService(prisma);

      await expect(service.startDryRunFromUpload({ originalname: 'synthetic.xlsx', buffer: Buffer.from('PK\\u0003\\u0004synthetic') }, 'admin-1')).rejects.toBe(error);
      expect((error as any).diagnosticOperation).toBe(operation);
      expect(prisma.__store.batches.size).toBe(0);
      expect(prisma.__store.items.size).toBe(0);
      expect(prisma.__store.auditLogs).toHaveLength(0);
    });

    it('carries an uploaded dry-run batch through the existing explicit import service', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const candidate = personCandidate({ stfCodeRaw: 'STF-94001', status: 'MIGRATION_READY' });
      (runDryRun as jest.Mock).mockReturnValueOnce({
        report: { sourceFile: 'temporary-path', generatedAt: new Date(), totalRecordsDiscovered: 1, countsByStatus: { MIGRATION_READY: 1 }, dataConflicts: [], generatedIds: [], bacentaCandidatePairs: [] },
        classifiedRecords: [candidate],
      });

      const dryRun = await service.startDryRunFromUpload({ originalname: 'approved-source.xlsx', buffer: Buffer.from('PK\u0003\u0004synthetic workbook') }, 'admin-1');
      expect(prisma.__store.people.size).toBe(0);
      const imported = await service.approveAndImport(dryRun.batchId, 'admin-1');

      expect(imported).toMatchObject({ createdCount: 1, completed: true, batchStatus: 'IMPORTED' });
      expect((Array.from(prisma.__store.people.values())[0] as any).stfCode).toBe('STF-00001');
      expect((await service.getBatch(dryRun.batchId)).sourceFile).toBe('approved-source.xlsx');
    });

    it('parses a synthetic Excel upload and carries reviewed rows through import without real workbook data', async () => {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        ['STATE OF THE FLOCK YDE'], [], ['HOW TO USE IT'], [], ['FULL GOVERNOR / UNIT SCOPE'],
        ['Area', 'Governor / Unit', 'Service'], ['Synthetic Area', 'Synthetic Governor', 'Synthetic Service'],
      ]), 'START HERE');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
        ['SYNTHETIC GOVERNOR — TEST ROSTER'],
        ['Area', 'Synthetic Area', 'Service', 'Synthetic Service'],
        ['Person ID', 'Full Name', 'Bacenta Group', 'Phone', 'First Timer?'],
        ['STF-94011', 'Synthetic Person One', 'Synthetic Bacenta', null, null],
        ['STF-94012', 'Synthetic Person Two', 'Synthetic Bacenta', null, null],
      ]), 'Synthetic Governor');
      const bytes = Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const actualRunDryRun = jest.requireActual('@stf/migration-pipeline').runDryRun;
      (runDryRun as jest.Mock).mockImplementationOnce(actualRunDryRun);

      const dryRun = await service.startDryRunFromUpload({ originalname: 'synthetic.xlsx', buffer: bytes }, 'admin-1');
      const reviewItems = await prisma.migrationReviewItem.findMany({ where: { batchId: dryRun.batchId, recordType: 'PERSON' } });
      expect(reviewItems).toHaveLength(2);
      expect(prisma.__store.people.size).toBe(0);
      for (const item of reviewItems) {
        await service.resolveItem(dryRun.batchId, item.id, { resolution: 'APPROVE' }, 'admin-1');
      }
      const imported = await service.approveAndImport(dryRun.batchId, 'admin-1');

      expect(imported).toMatchObject({ createdCount: 2, completed: true, batchStatus: 'IMPORTED' });
      expect(Array.from(prisma.__store.people.keys())).toEqual(['STF-00001', 'STF-00002']);
    });
  });

  describe('listItems pagination', () => {
    it('returns an accurate empty page and total-pages value', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      await expect(service.listItems('batch-1')).resolves.toEqual({ items: [], total: 0, page: 1, pageSize: 100, totalPages: 0 });
    });

    it('returns deterministic page boundaries and all items across batches larger than 100', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const fixtures = Array.from({ length: 105 }, (_, index) => itemFixture({ recordKey: `row-${String(index + 1).padStart(3, '0')}` }, { batchId: 'large-batch' }));
      await prisma.migrationReviewItem.createMany({ data: fixtures });

      const first = await service.listItems('large-batch');
      const second = await service.listItems('large-batch', {}, '2', '100');
      expect(first).toMatchObject({ total: 105, page: 1, pageSize: 100, totalPages: 2 });
      expect(first.items).toHaveLength(100);
      expect(second).toMatchObject({ total: 105, page: 2, pageSize: 100, totalPages: 2 });
      expect(second.items).toHaveLength(5);
      expect(new Set([...first.items, ...second.items].map((row: any) => row.id)).size).toBe(105);
    });

    it('applies status, record type, and resolution filters before counting and paging', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ status: 'NEEDS_REVIEW' }, { batchId: 'filtered', resolution: null }),
        itemFixture({ status: 'NEEDS_REVIEW' }, { batchId: 'filtered', resolution: 'MERGE:row-1' }),
        itemFixture({ status: 'MIGRATION_READY' }, { batchId: 'filtered', resolution: 'APPROVE' }),
        { ...itemFixture({ status: 'NEEDS_REVIEW' }, { batchId: 'filtered', resolution: null }), recordType: 'BACENTA_PAIR' },
      ] });

      const unresolvedPeople = await service.listItems('filtered', { status: 'NEEDS_REVIEW', recordType: 'PERSON', resolution: 'unresolved' });
      const mergedPeople = await service.listItems('filtered', { status: 'NEEDS_REVIEW', recordType: 'PERSON', resolution: 'MERGE' });
      expect(unresolvedPeople).toMatchObject({ total: 1, totalPages: 1 });
      expect(mergedPeople).toMatchObject({ total: 1, totalPages: 1 });
      expect(mergedPeople.items[0].resolution).toBe('MERGE:row-1');
    });

    it('rejects invalid page parameters and caps oversized page sizes', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      await expect(service.listItems('batch-1', {}, '0')).rejects.toThrow(BadRequestException);
      await expect(service.listItems('batch-1', {}, '1', 'nope')).rejects.toThrow(BadRequestException);
      const result = await service.listItems('batch-1', {}, '1', '1000');
      expect(result.pageSize).toBe(500);
    });
  });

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

    it('rejects a merge target key for non-MERGE actions', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [itemFixture({}, { batchId: batch.id })] });
      const [item] = await prisma.migrationReviewItem.findMany({ where: { batchId: batch.id } });
      await expect(service.resolveItem(batch.id, item.id, { resolution: 'APPROVE', mergeIntoRecordKey: 'other-row' }, 'admin-1')).rejects.toThrow(BadRequestException);
      expect(item.resolution).toBeNull();
    });

    it('prevents rejecting or merging a canonical target while merge sources still refer to it', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ recordKey: 'source-row' }, { batchId: batch.id, resolution: 'MERGE:target-row' }),
        itemFixture({ recordKey: 'target-row' }, { batchId: batch.id }),
      ] });
      const rows = await prisma.migrationReviewItem.findMany({ where: { batchId: batch.id } });
      const target = rows.find((row: any) => row.sourceRef.recordKey === 'target-row');
      await expect(service.resolveItem(batch.id, target.id, { resolution: 'REJECT' }, 'admin-1')).rejects.toThrow(ConflictException);
      await expect(service.resolveItem(batch.id, target.id, { resolution: 'MERGE', mergeIntoRecordKey: 'another-row' }, 'admin-1')).rejects.toThrow(ConflictException);
      expect(target.resolution).toBeNull();
    });

    it('stores a merge link only from a duplicate source to a distinct canonical person item', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ recordKey: 'source-row', status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id }),
        itemFixture({ recordKey: 'canonical-row', status: 'MIGRATION_READY' }, { batchId: batch.id }),
      ] });
      const [source] = await prisma.migrationReviewItem.findMany({ where: { batchId: batch.id } });

      await expect(service.resolveItem(batch.id, source.id, { resolution: 'MERGE', mergeIntoRecordKey: 'source-row' }, 'admin-1')).rejects.toThrow(BadRequestException);
      const updated = await service.resolveItem(batch.id, source.id, { resolution: 'MERGE', mergeIntoRecordKey: 'canonical-row' }, 'admin-1');
      expect(updated.resolution).toBe('MERGE:canonical-row');
      expect((await prisma.migrationReviewItem.findMany({ where: { batchId: batch.id } }))[1].resolution).toBeNull();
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
    it('imports the canonical merge target at most once and never imports its merged source row', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ stfCodeRaw: 'STF-30011', recordKey: 'source-row', status: 'MIGRATION_READY' }, { batchId: batch.id, resolution: 'MERGE:target-row' }),
        itemFixture({ stfCodeRaw: 'STF-30012', recordKey: 'target-row', status: 'MIGRATION_READY' }, { batchId: batch.id }),
      ] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 1, eligibleCount: 1 });
      expect(Array.from(prisma.__store.people.keys())).toEqual(['STF-00001']);
      expect(prisma.__store.idLogs[0].originalIdValue).toBe('STF-30012');
    });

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

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ completed: false, unresolvedCount: 2, batchStatus: 'AWAITING_REVIEW' });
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
      expect(Array.from(fakePrisma.__store.people.keys())).toEqual(['STF-00001']);
      expect(fakePrisma.__store.idLogs[0].originalIdValue).toBe('STF-30001');
    });
  });

  describe('approveAndImport — shared-phone candidates', () => {
    it('does not import shared-phone DUPLICATE_CANDIDATE records without explicit resolution', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({ stfCodeRaw: 'STF-40001', phoneNormalized: '677128130', status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id })] });
      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ completed: false, unresolvedCount: 1, batchStatus: 'AWAITING_REVIEW' });
      expect(fakePrisma.__store.people.size).toBe(0);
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
      expect(result).toMatchObject({ completed: true, batchStatus: 'IMPORTED', unresolvedCount: 0, invalidCount: 0 });
      expect((await fakePrisma.migrationBatch.findUnique({ where: { id: batch.id } })).status).toBe('IMPORTED');
      expect(fakePrisma.__store.people.has('STF-00001')).toBe(true);
      expect(fakePrisma.__store.people.get('STF-00001').stfCode).not.toBe('STF-04146');
      expect(fakePrisma.__store.idLogs).toHaveLength(1);
      expect(fakePrisma.__store.idLogs[0]).toMatchObject({ originalIdValue: 'null' });
    });
  });

  describe('approveAndImport — idempotent re-run', () => {
    it('preserves a pre-existing STF ID collision and allocates a different ID for the new source row', async () => {
      const fakePrisma: any = makeFakePrisma();
      const service = new MigrationService(fakePrisma);
      const batch = await fakePrisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      const candidate = personCandidate({ stfCodeRaw: 'STF-50001' });
      const existing = { ...existingPersonFromCandidate(candidate), fullName: 'Existing STF Person', id: 'existing-person' };
      fakePrisma.__store.people.set('STF-50001', existing);

      await fakePrisma.migrationReviewItem.createMany({ data: [itemFixture({ ...candidate, status: 'MIGRATION_READY' }, { batchId: batch.id })] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 1, skippedExistingCount: 0, completed: true, batchStatus: 'IMPORTED', unresolvedCount: 0 });
      expect(fakePrisma.__store.people.get('STF-50001')).toMatchObject({ id: 'existing-person', fullName: 'Existing STF Person' });
      expect(fakePrisma.__store.people.has('STF-50002')).toBe(true);
      expect(fakePrisma.__store.idLogs[0]).toMatchObject({ originalIdValue: 'STF-50001' });
      expect(fakePrisma.__store.sourceRefs[0]).toMatchObject({
        personId: fakePrisma.__store.people.get('STF-50002').id,
        worksheet: candidate.source.worksheet,
        rowNumber: candidate.source.rowNumber,
        sourceFingerprint: batch.sourceFingerprint,
      });
    });

    it('recognizes a previously imported source row by fingerprint and row reference on retry', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      const candidate = personCandidate({ stfCodeRaw: 'STF-50011' });
      prisma.__store.people.set('STF-50011', existingPersonFromCandidate(candidate, 'same-person'));
      prisma.__store.sourceRefs.push({ personId: 'same-person', worksheet: candidate.source.worksheet, rowNumber: candidate.source.rowNumber, sourceFingerprint: batch.sourceFingerprint });
      await prisma.migrationReviewItem.createMany({ data: [itemFixture(candidate, { batchId: batch.id })] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 0, skippedExistingCount: 1, completed: true, unresolvedCount: 0 });
      expect(prisma.__store.people.size).toBe(1);
      expect(prisma.__store.people.get('STF-50011').id).toBe('same-person');
    });

    it('does not treat a different historical source row as a retry match', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      prisma.__store.people.set('STF-50012', {
        id: 'different-person', stfCode: 'STF-50012', fullName: 'Ama Example', phone: null,
        isFirstTimer: false,
        sourceRef: { worksheet: 'Governor B', rowNumber: 29, sourceFingerprint: 'test-workbook-fingerprint' },
        bacenta: { name: 'Camp Sonel', governor: { displayName: 'Ps Marcel', area: { name: 'Area 1' }, service: { name: 'JES' } } },
      });
      await prisma.migrationReviewItem.createMany({ data: [itemFixture({ stfCodeRaw: 'STF-50012' }, { batchId: batch.id })] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 1, skippedExistingCount: 0, invalidCount: 0, unresolvedCount: 0, completed: true, batchStatus: 'IMPORTED' });
      expect(prisma.__store.people.get('STF-50012').id).toBe('different-person');
      expect(prisma.__store.people.has('STF-50013')).toBe(true);
    });

    it('allocates around an STF collision even when the existing person has no migration source reference', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      prisma.__store.people.set('STF-50013', { id: 'unknown-person', stfCode: 'STF-50013' });
      await prisma.migrationReviewItem.createMany({ data: [itemFixture({ stfCodeRaw: 'STF-50013' }, { batchId: batch.id })] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 1, skippedExistingCount: 0, unresolvedCount: 0, completed: true });
      expect(prisma.__store.people.get('STF-50013').id).toBe('unknown-person');
      expect(prisma.__store.people.has('STF-50014')).toBe(true);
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
      expect(fakePrisma.__store.people.size).toBe(0);
      expect(fakePrisma.__store.areas.size).toBe(0);

      const failureLog = fakePrisma.auditLog.create.mock.calls.find((c: any) => c[0].data.action === 'MIGRATION_IMPORT_FAILED');
      expect(failureLog).toBeDefined();
      expect(failureLog[0].data.metadata).toEqual({ errorType: 'Error' });
      expect(JSON.stringify(failureLog[0].data.metadata)).not.toContain('Simulated database failure');
    });

    it('rolls back the imported status if the transaction fails after completion would otherwise be recorded', async () => {
      const prisma: any = makeFakePrisma();
      const originalAuditCreate = prisma.auditLog.create;
      prisma.auditLog.create = jest.fn(async ({ data }: any) => {
        if (data.action === 'MIGRATION_IMPORT_COMPLETED') throw new Error('Completion audit failed');
        return originalAuditCreate({ data });
      });
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [itemFixture({ status: 'MIGRATION_READY' }, { batchId: batch.id })] });

      await expect(service.approveAndImport(batch.id, 'admin-1')).rejects.toThrow('Completion audit failed');

      const finalBatch = await prisma.migrationBatch.findUnique({ where: { id: batch.id } });
      expect(finalBatch).toMatchObject({ status: 'AWAITING_REVIEW', completedAt: null });
      expect(prisma.__store.people.size).toBe(0);
      expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'MIGRATION_IMPORT_FAILED' }) }));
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
    it('serializes a rejection racing an import so only one consistent disposition wins', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [itemFixture({ status: 'MIGRATION_READY' }, { batchId: batch.id })] });
      const [item] = await prisma.migrationReviewItem.findMany({ where: { batchId: batch.id } });

      const reject = service.resolveItem(batch.id, item.id, { resolution: 'REJECT' }, 'admin-1');
      const importing = service.approveAndImport(batch.id, 'admin-2');
      const [, result] = await Promise.all([reject, importing]);

      expect(result).toMatchObject({ createdCount: 0, rejectedCount: 1, unresolvedCount: 0, completed: true, batchStatus: 'IMPORTED' });
      expect(prisma.__store.people.size).toBe(0);
      expect((await prisma.migrationReviewItem.findUnique({ where: { id: item.id } })).resolution).toBe('REJECT');
    });

    it('serializes simultaneous import requests and allows only one batch completion', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [itemFixture({ stfCodeRaw: 'STF-79991', status: 'MIGRATION_READY' }, { batchId: batch.id })] });

      const results = await Promise.allSettled([
        service.approveAndImport(batch.id, 'admin-1'),
        service.approveAndImport(batch.id, 'admin-2'),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
      expect((results.find((result) => result.status === 'rejected') as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
      expect(prisma.__store.people.size).toBe(1);
      expect((await prisma.migrationBatch.findUnique({ where: { id: batch.id } })).status).toBe('IMPORTED');
    });

    it('does not finalize a merge source when its canonical target is rejected or invalid', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ recordKey: 'source-row', source: { worksheet: 'Governor A', rowNumber: 20 }, status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id, resolution: 'MERGE:target-row' }),
        itemFixture({ recordKey: 'target-row', source: { worksheet: 'Governor A', rowNumber: 21 }, status: 'NEEDS_REVIEW' }, { batchId: batch.id, resolution: 'REJECT' }),
      ] });
      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ completed: false, unresolvedCount: 1, mergedCount: 0, rejectedCount: 1, batchStatus: 'AWAITING_REVIEW' });
      expect(result.invalidItems[0].reasons[0]).toContain('canonical merge target is rejected or merged');
      expect(result.pendingItems).toHaveLength(0);
    });

    it('keeps a batch with only unresolved items pending and reports their count', async () => {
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

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 0, eligibleCount: 0, completed: false, batchStatus: 'AWAITING_REVIEW', unresolvedCount: 3 });
      expect(fakePrisma.__store.people.size).toBe(0);
      expect((await fakePrisma.migrationBatch.findUnique({ where: { id: batch.id } })).status).toBe('AWAITING_REVIEW');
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
      expect(result).toMatchObject({ completed: false, batchStatus: 'AWAITING_REVIEW', unresolvedCount: 1 });
      expect(fakePrisma.__store.people.has('STF-00001')).toBe(true);
      expect(fakePrisma.__store.people.has('STF-80001')).toBe(false);
    });

    it('generates new STF IDs for eligible rows with missing or malformed legacy Excel IDs', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ stfCodeRaw: null, source: { worksheet: 'Governor A', rowNumber: 8 }, status: 'MIGRATION_READY' }, { batchId: batch.id }),
        itemFixture({ stfCodeRaw: 'STF-123', source: { worksheet: 'Governor A', rowNumber: 9 }, status: 'MIGRATION_READY' }, { batchId: batch.id }),
      ] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 2, eligibleCount: 2, invalidCount: 0, unresolvedCount: 0, completed: true, batchStatus: 'IMPORTED' });
      expect(Array.from(prisma.__store.people.keys())).toEqual(['STF-00001', 'STF-00002']);
      expect(prisma.__store.idLogs.map((entry: any) => entry.originalIdValue)).toEqual(['', 'STF-123']);
    });

    it('reports a missing source record and keeps the batch reviewable', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      const candidate = personCandidate({ source: undefined, status: 'MIGRATION_READY' });
      await prisma.migrationReviewItem.createMany({ data: [itemFixture(candidate, { batchId: batch.id })] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 0, invalidCount: 1, unresolvedCount: 1, completed: false, batchStatus: 'AWAITING_REVIEW' });
      expect(result.invalidItems[0].reasons).toContain('Source worksheet and positive row number are required.');
      expect(prisma.__store.people.size).toBe(0);
    });

    it('marks a batch complete when every person is imported or explicitly rejected/merged', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ stfCodeRaw: 'STF-91001', status: 'MIGRATION_READY' }, { batchId: batch.id }),
        itemFixture({ stfCodeRaw: 'STF-91002', status: 'NEEDS_REVIEW' }, { batchId: batch.id, resolution: 'REJECT' }),
        itemFixture({ stfCodeRaw: 'STF-91003', recordKey: 'source-row', status: 'DUPLICATE_CANDIDATE' }, { batchId: batch.id, resolution: 'MERGE:canonical-row' }),
        itemFixture({ stfCodeRaw: 'STF-91004', recordKey: 'canonical-row', status: 'MIGRATION_READY' }, { batchId: batch.id }),
      ] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 2, rejectedCount: 1, mergedCount: 1, skippedCount: 2, unresolvedCount: 0, completed: true, batchStatus: 'IMPORTED' });
      expect(prisma.__store.people.has('STF-91002')).toBe(false);
      expect(prisma.__store.people.has('STF-91003')).toBe(false);
      expect(prisma.__store.people.size).toBe(2);
      expect((await prisma.migrationBatch.findUnique({ where: { id: batch.id } })).status).toBe('IMPORTED');
    });

    it('allocates different STF IDs when legacy Excel IDs repeat on distinct source rows', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ stfCodeRaw: 'STF-92001', source: { worksheet: 'Governor A', rowNumber: 4 }, status: 'MIGRATION_READY' }, { batchId: batch.id }),
        itemFixture({ stfCodeRaw: 'STF-92001', source: { worksheet: 'Governor A', rowNumber: 5 }, status: 'MIGRATION_READY' }, { batchId: batch.id }),
      ] });

      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 2, invalidCount: 0, unresolvedCount: 0, completed: true });
      expect(Array.from(prisma.__store.people.keys())).toEqual(['STF-00001', 'STF-00002']);
      expect(prisma.__store.idLogs.map((entry: any) => entry.originalIdValue)).toEqual(['STF-92001', 'STF-92001']);
    });

    it('blocks duplicated workbook source rows before creating either person', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ stfCodeRaw: 'STF-92011', recordKey: 'duplicate-a', source: { worksheet: 'Governor A', rowNumber: 44 }, status: 'MIGRATION_READY' }, { batchId: batch.id }),
        itemFixture({ stfCodeRaw: 'STF-92012', recordKey: 'duplicate-b', source: { worksheet: 'Governor A', rowNumber: 44 }, status: 'MIGRATION_READY' }, { batchId: batch.id }),
      ] });
      const result = await service.approveAndImport(batch.id, 'admin-1');
      expect(result).toMatchObject({ createdCount: 0, invalidCount: 2, unresolvedCount: 2, completed: false });
      expect(result.invalidItems.every((item: any) => item.reasons.includes('This source row appears more than once in the batch.'))).toBe(true);
      expect(prisma.__store.people.size).toBe(0);
    });

    it('retries a partial batch without duplicating the person created by the first attempt', async () => {
      const prisma: any = makeFakePrisma();
      const service = new MigrationService(prisma);
      const batch = await prisma.migrationBatch.create({ data: { sourceFile: 'x', status: 'AWAITING_REVIEW' } });
      await prisma.migrationReviewItem.createMany({ data: [
        itemFixture({ stfCodeRaw: 'STF-93001', status: 'MIGRATION_READY' }, { batchId: batch.id }),
        itemFixture({ stfCodeRaw: 'STF-93002', status: 'NEEDS_REVIEW' }, { batchId: batch.id }),
      ] });

      const first = await service.approveAndImport(batch.id, 'admin-1');
      const firstImported = await prisma.person.findUnique({ where: { stfCode: 'STF-00001' } });
      expect(firstImported).toMatchObject({
        fullName: 'Test Person', phone: null, isFirstTimer: false,
        sourceRef: { worksheet: 'Ps Marcel', rowNumber: 93002 },
        bacenta: { name: 'Camp Sonel', governor: { displayName: 'Ps Marcel', area: { name: 'Area 1' }, service: { name: 'JES' } } },
      });
      const [, unresolved] = await prisma.migrationReviewItem.findMany({ where: { batchId: batch.id } });
      await service.resolveItem(batch.id, unresolved.id, { resolution: 'APPROVE' }, 'admin-1');
      const second = await service.approveAndImport(batch.id, 'admin-1');

      expect(first).toMatchObject({ createdCount: 1, unresolvedCount: 1, completed: false });
      expect(second.invalidItems).toEqual([]);
      expect(second).toMatchObject({ createdCount: 1, skippedExistingCount: 1, completed: true, batchStatus: 'IMPORTED', unresolvedCount: 0 });
      expect(prisma.__store.people.size).toBe(2);
      expect(prisma.__store.people.has('STF-00001')).toBe(true);
      expect(prisma.__store.people.has('STF-00002')).toBe(true);
    });
  });
});
