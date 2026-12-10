import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { PeopleService } from './people.service';

const integrationEnabled = process.env.STF_PEOPLE_INTEGRATION === '1';
const describePostgres = integrationEnabled ? describe : describe.skip;

describePostgres('PeopleService PostgreSQL integration', () => {
  let prisma: PrismaService;
  let service: PeopleService;
  let actorId: string;
  let roleId: string;
  let areaId: string;
  let serviceId: string;
  let governorIds: string[];
  let bacentaIds: string[];
  let personIds: string[] = [];
  let suffix: string;

  const admin = (): AuthenticatedUser => ({
    userId: actorId,
    roleId,
    roleName: 'SUPER_ADMIN',
    permissions: ['person:manage'],
    scope: { type: 'ALL' },
  });

  const governorActor = (): AuthenticatedUser => ({
    userId: actorId,
    roleId,
    roleName: 'GOVERNOR',
    permissions: ['person:manage'],
    scope: { type: 'GOVERNOR', governorId: governorIds[0] },
  });

  beforeAll(async () => {
    const databaseUrl = process.env.STF_PEOPLE_INTEGRATION_DATABASE_URL;
    const expectedDatabase = process.env.STF_PEOPLE_INTEGRATION_DB_NAME;
    const expectedUser = process.env.STF_PEOPLE_INTEGRATION_DB_USER;
    const expectedPort = process.env.STF_PEOPLE_INTEGRATION_PORT;
    if (!databaseUrl || !expectedDatabase || !expectedUser || !expectedPort) {
      throw new Error('People PostgreSQL integration requires explicit isolated database variables.');
    }

    const target = new URL(databaseUrl);
    if (target.hostname !== '127.0.0.1' || target.port !== expectedPort || target.pathname.slice(1) !== expectedDatabase || target.username !== expectedUser || !expectedDatabase.startsWith('stf_people_it_')) {
      throw new Error('Refusing people integration because the target is not the verified isolated local PostgreSQL test database.');
    }

    // Do not load dotenv or application configuration. Use only the explicit test URL.
    process.env.DATABASE_URL = databaseUrl;
    prisma = new PrismaService();
    await prisma.$connect();
    const [identity] = await prisma.$queryRaw<Array<{ db_name: string; db_user: string }>>`
      SELECT current_database() AS db_name, current_user AS db_user
    `;
    if (identity?.db_name !== expectedDatabase || identity?.db_user !== expectedUser) {
      await prisma.$disconnect();
      throw new Error('Connected PostgreSQL identity does not match the isolated people test target.');
    }

    service = new PeopleService(prisma);
    suffix = randomUUID().replace(/-/g, '');
    const role = await prisma.role.create({ data: { name: `PEOPLE_IT_${suffix}` } });
    roleId = role.id;
    const actor = await prisma.user.create({
      data: {
        email: `people-it-${suffix}@example.test`,
        passwordHash: 'integration-test-only-not-a-login-credential',
        roleId,
        createdById: 'people-postgres-integration',
      },
    });
    actorId = actor.id;
    const area = await prisma.area.create({ data: { name: `People IT Area ${suffix}`, createdBy: actorId } });
    areaId = area.id;
    const churchService = await prisma.service.create({ data: { name: `People IT Service ${suffix}` } });
    serviceId = churchService.id;
    const governors = await Promise.all([
      prisma.governor.create({ data: { displayName: `People IT Governor A ${suffix}`, areaId, serviceId } }),
      prisma.governor.create({ data: { displayName: `People IT Governor B ${suffix}`, areaId, serviceId } }),
    ]);
    governorIds = governors.map((governor) => governor.id);
    const bacentas = await Promise.all([
      prisma.bacenta.create({ data: { name: `People IT Bacenta A1 ${suffix}`, governorId: governorIds[0] } }),
      prisma.bacenta.create({ data: { name: `People IT Bacenta A2 ${suffix}`, governorId: governorIds[0] } }),
      prisma.bacenta.create({ data: { name: `People IT Bacenta B ${suffix}`, governorId: governorIds[1] } }),
    ]);
    bacentaIds = bacentas.map((bacenta) => bacenta.id);
  }, 30000);

  afterAll(async () => {
    if (!prisma) return;
    // Remove only the uniquely named fixtures created by this suite.
    if (personIds.length) {
      await prisma.auditLog.deleteMany({ where: { entityId: { in: personIds } } });
      await prisma.person.deleteMany({ where: { id: { in: personIds } } });
    }
    if (bacentaIds?.length) await prisma.bacenta.deleteMany({ where: { id: { in: bacentaIds } } });
    if (governorIds?.length) await prisma.governor.deleteMany({ where: { id: { in: governorIds } } });
    if (areaId) await prisma.area.deleteMany({ where: { id: areaId } });
    if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    if (actorId) {
      await prisma.auditLog.deleteMany({ where: { userId: actorId } });
      await prisma.user.deleteMany({ where: { id: actorId } });
    }
    if (roleId) await prisma.role.deleteMany({ where: { id: roleId } });
    await prisma.$disconnect();
  });

  async function createPerson() {
    const number = personIds.length + 1;
    const person = await prisma.person.create({
      data: {
        stfCode: `STF-${String(70000 + number).padStart(5, '0')}`,
        fullName: `People Integration ${suffix} ${number}`,
        phone: null,
        isFirstTimer: false,
        bacentaId: bacentaIds[0],
      },
    });
    personIds.push(person.id);
    return person;
  }

  function snapshot(person: { fullName: string; phone: string | null; isFirstTimer: boolean; bacentaId: string }) {
    return { fullName: person.fullName, phone: person.phone, isFirstTimer: person.isFirstTimer, bacentaId: person.bacentaId };
  }

  it('persists an update and exactly one matching audit event when the original state matches', async () => {
    const person = await createPerson();
    const result = await service.update(person.id, { expected: snapshot(person), fullName: 'Updated Integration Name' }, admin());

    expect(result.fullName).toBe('Updated Integration Name');
    expect(await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).toMatchObject({ fullName: 'Updated Integration Name', stfCode: person.stfCode });
    expect(await prisma.auditLog.count({ where: { entityId: person.id, action: 'PERSON_UPDATED', userId: actorId } })).toBe(1);
    expect(await prisma.auditLog.findFirst({ where: { entityId: person.id, action: 'PERSON_UPDATED' } })).toMatchObject({
      metadata: { changedFields: ['fullName'] },
    });
  });

  it('allows only one of two concurrent updates with the same snapshot and returns conflict to the stale writer', async () => {
    const person = await createPerson();
    const original = snapshot(person);
    const outcomes = await Promise.allSettled([
      service.update(person.id, { expected: original, fullName: 'Concurrent Winner Alpha' }, admin()),
      service.update(person.id, { expected: original, fullName: 'Concurrent Winner Beta' }, admin()),
    ]);
    const succeeded = outcomes.filter((outcome) => outcome.status === 'fulfilled') as PromiseFulfilledResult<any>[];
    const rejected = outcomes.filter((outcome) => outcome.status === 'rejected') as PromiseRejectedResult[];

    expect(succeeded).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);
    expect(rejected[0].reason.getStatus()).toBe(409);
    const stored = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    expect(['Concurrent Winner Alpha', 'Concurrent Winner Beta']).toContain(stored.fullName);
    expect(stored.fullName).toBe(succeeded[0].value.fullName);
    expect(await prisma.auditLog.count({ where: { entityId: person.id, action: 'PERSON_UPDATED' } })).toBe(1);
  }, 20000);

  it('allocates distinct STF codes for simultaneous registrations without losing either person', async () => {
    let latestReads = 0;
    let release!: () => void;
    const bothReadSameMaximum = new Promise<void>((resolve) => { release = resolve; });
    prisma.$use(async (params, next) => {
      const result = await next(params);
      if (params.model === 'Person' && params.action === 'findFirst' && params.args?.where?.stfCode?.startsWith === 'STF-') {
        latestReads++;
        if (latestReads === 2) release();
        await bothReadSameMaximum;
      }
      return result;
    });

    const [first, second] = await Promise.all([
      service.create({ fullName: `Concurrent Registration A ${suffix}`, bacentaId: bacentaIds[0] }, actorId, admin()),
      service.create({ fullName: `Concurrent Registration B ${suffix}`, bacentaId: bacentaIds[0] }, actorId, admin()),
    ]);
    personIds.push(first.id, second.id);
    expect(latestReads).toBeGreaterThanOrEqual(2);
    expect(first.stfCode).toMatch(/^STF-\d{5}$/);
    expect(second.stfCode).toMatch(/^STF-\d{5}$/);
    expect(first.stfCode).not.toBe(second.stfCode);
    expect(await prisma.person.count({ where: { id: { in: [first.id, second.id] } } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { entityId: { in: [first.id, second.id] }, action: 'PERSON_CREATED' } })).toBe(2);
  }, 30000);

  it('rolls back a person update when its audit insert fails', async () => {
    const person = await createPerson();
    const invalidActor: AuthenticatedUser = { ...admin(), userId: `missing-user-${suffix}` };
    await expect(service.update(person.id, { expected: snapshot(person), fullName: 'Must Roll Back' }, invalidActor)).rejects.toThrow();

    expect(await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).toMatchObject({ fullName: person.fullName });
    expect(await prisma.auditLog.count({ where: { entityId: person.id, action: 'PERSON_UPDATED' } })).toBe(0);
  });

  it('allows in-scope Bacenta reassignment and rejects an out-of-scope target without an audit event', async () => {
    const person = await createPerson();
    const moved = await service.update(person.id, { expected: snapshot(person), bacentaId: bacentaIds[1] }, governorActor());
    expect(moved.bacentaId).toBe(bacentaIds[1]);
    expect(await prisma.auditLog.count({ where: { entityId: person.id, action: 'PERSON_UPDATED' } })).toBe(1);

    const latestSnapshot = snapshot(moved);
    await expect(service.update(person.id, { expected: latestSnapshot, bacentaId: bacentaIds[2] }, governorActor())).rejects.toThrow(ForbiddenException);
    expect(await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).toMatchObject({ bacentaId: bacentaIds[1] });
    expect(await prisma.auditLog.count({ where: { entityId: person.id, action: 'PERSON_UPDATED' } })).toBe(1);
  });
});
