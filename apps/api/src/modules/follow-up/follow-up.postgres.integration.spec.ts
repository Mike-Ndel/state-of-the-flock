import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { PeopleService } from '../people/people.service';
import { FollowUpService } from './follow-up.service';

const integrationEnabled = process.env.STF_FOLLOW_UP_INTEGRATION === '1';
const describePostgres = integrationEnabled ? describe : describe.skip;

describePostgres('FollowUpService PostgreSQL integration', () => {
  let prisma: PrismaService;
  let service: FollowUpService;
  let peopleService: PeopleService;
  let suffix: string;
  let roleId: string;
  let permissionId: string;
  let createdPermission = false;
  let actorId: string;
  let peerAssigneeId: string;
  let outsideAssigneeId: string;
  let areaId: string;
  let serviceId: string;
  let governorIds: string[] = [];
  let bacentaIds: string[] = [];
  let personIds: string[] = [];
  let followUpIds: string[] = [];

  const actor = (): AuthenticatedUser => ({
    userId: actorId,
    roleId,
    roleName: 'GOVERNOR',
    permissions: ['followup:manage:own_unit'],
    scope: { type: 'GOVERNOR', governorId: governorIds[0] },
  });

  beforeAll(async () => {
    const databaseUrl = process.env.STF_FOLLOW_UP_INTEGRATION_DATABASE_URL;
    const expectedDatabase = process.env.STF_FOLLOW_UP_INTEGRATION_DB_NAME;
    const expectedUser = process.env.STF_FOLLOW_UP_INTEGRATION_DB_USER;
    const expectedPort = process.env.STF_FOLLOW_UP_INTEGRATION_PORT;
    if (!databaseUrl || !expectedDatabase || !expectedUser || !expectedPort) {
      throw new Error('Follow-up PostgreSQL integration requires explicit isolated database variables.');
    }
    const target = new URL(databaseUrl);
    if (target.hostname !== '127.0.0.1' || target.port !== expectedPort || target.pathname.slice(1) !== expectedDatabase || target.username !== expectedUser || expectedDatabase !== 'stf_followup_it_20261210') {
      throw new Error('Refusing follow-up integration because the target is not the dedicated isolated local test database.');
    }

    // Never load dotenv. DATABASE_URL is set only from the explicit test URL.
    process.env.DATABASE_URL = databaseUrl;
    prisma = new PrismaService();
    await prisma.$connect();
    const [identity] = await prisma.$queryRaw<Array<{ db_name: string; db_user: string }>>`
      SELECT current_database() AS db_name, current_user AS db_user
    `;
    if (identity?.db_name !== expectedDatabase || identity?.db_user !== expectedUser) {
      await prisma.$disconnect();
      throw new Error('Connected PostgreSQL identity does not match the dedicated follow-up test target.');
    }

    service = new FollowUpService(prisma);
    peopleService = new PeopleService(prisma);
    suffix = randomUUID().replace(/-/g, '');
    const role = await prisma.role.create({ data: { name: 'GOVERNOR' } });
    roleId = role.id;
    let permission = await prisma.permission.findUnique({ where: { key: 'followup:manage:own_unit' } });
    if (!permission) {
      permission = await prisma.permission.create({ data: { key: 'followup:manage:own_unit' } });
      createdPermission = true;
    }
    permissionId = permission.id;
    await prisma.rolePermission.create({ data: { roleId, permissionId } });

    const actorUser = await prisma.user.create({ data: { email: `follow-up-it-actor-${suffix}@example.test`, passwordHash: 'integration-test-only-not-a-login-credential', roleId, createdById: 'follow-up-postgres-integration' } });
    actorId = actorUser.id;
    const peer = await prisma.user.create({ data: { email: `follow-up-it-peer-${suffix}@example.test`, passwordHash: 'integration-test-only-not-a-login-credential', roleId, createdById: 'follow-up-postgres-integration' } });
    peerAssigneeId = peer.id;
    const outside = await prisma.user.create({ data: { email: `follow-up-it-outside-${suffix}@example.test`, passwordHash: 'integration-test-only-not-a-login-credential', roleId, createdById: 'follow-up-postgres-integration' } });
    outsideAssigneeId = outside.id;

    const area = await prisma.area.create({ data: { name: `Follow-Up IT Area ${suffix}`, createdBy: actorId } });
    areaId = area.id;
    const churchService = await prisma.service.create({ data: { name: `Follow-Up IT Service ${suffix}` } });
    serviceId = churchService.id;
    const governors = await Promise.all([
      prisma.governor.create({ data: { displayName: `Follow-Up IT Governor A ${suffix}`, areaId, serviceId } }),
      prisma.governor.create({ data: { displayName: `Follow-Up IT Governor B ${suffix}`, areaId, serviceId } }),
    ]);
    governorIds = governors.map((value) => value.id);
    await prisma.user.update({ where: { id: actorId }, data: { governorId: governorIds[0] } });
    await prisma.user.update({ where: { id: peerAssigneeId }, data: { governorId: governorIds[0] } });
    await prisma.user.update({ where: { id: outsideAssigneeId }, data: { governorId: governorIds[1] } });
    const bacentas = await Promise.all([
      prisma.bacenta.create({ data: { name: `Follow-Up IT Bacenta A ${suffix}`, governorId: governorIds[0] } }),
      prisma.bacenta.create({ data: { name: `Follow-Up IT Bacenta B ${suffix}`, governorId: governorIds[1] } }),
    ]);
    bacentaIds = bacentas.map((value) => value.id);
  }, 30000);

  afterAll(async () => {
    if (!prisma) return;
    try {
      if (followUpIds.length) await prisma.followUp.deleteMany({ where: { id: { in: followUpIds } } });
      const subjectIds = [...followUpIds, ...personIds];
      if (subjectIds.length) await prisma.auditLog.deleteMany({ where: { entityId: { in: subjectIds } } });
      if (personIds.length) await prisma.person.deleteMany({ where: { id: { in: personIds } } });
      const userIds = [actorId, peerAssigneeId, outsideAssigneeId].filter(Boolean);
      if (userIds.length) {
        await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
      if (roleId) await prisma.rolePermission.deleteMany({ where: { roleId } });
      if (roleId) await prisma.role.deleteMany({ where: { id: roleId } });
      if (createdPermission && permissionId) await prisma.permission.deleteMany({ where: { id: permissionId } });
      if (bacentaIds.length) await prisma.bacenta.deleteMany({ where: { id: { in: bacentaIds } } });
      if (governorIds.length) await prisma.governor.deleteMany({ where: { id: { in: governorIds } } });
      if (areaId) await prisma.area.deleteMany({ where: { id: areaId } });
      if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  async function createFollowUp() {
    const index = personIds.length + 1;
    const person = await prisma.person.create({
      data: { stfCode: `STF-${String(80000 + index).padStart(5, '0')}`, fullName: `Follow-Up Integration ${suffix} ${index}`, bacentaId: bacentaIds[0] },
    });
    personIds.push(person.id);
    const followUp = await service.create({ personId: person.id, type: 'PHONE_CALL', note: `Original note ${index}` }, actor());
    followUpIds.push(followUp.id);
    return { person, followUp };
  }

  async function waitForPersonLockWaiters(expectedCount: number, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const [result] = await prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT count(*)::bigint AS count
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock'
          AND query ILIKE '%FROM "people"%FOR UPDATE%'
      `;
      if (Number(result.count) >= expectedCount) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for ${expectedCount} transaction(s) to block on the person row lock.`);
  }

  async function holdPersonLock(id: string) {
    let signalLocked!: () => void;
    let release!: () => void;
    const locked = new Promise<void>((resolve) => { signalLocked = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const transaction = prisma.$transaction(async (tx: any) => {
      await tx.$queryRaw`SELECT "id" FROM "people" WHERE "id" = ${id} FOR UPDATE`;
      signalLocked();
      await gate;
    }, { timeout: 20000 });
    await locked;
    return { release, transaction };
  }

  it('creates an assigned follow-up and lists eligible scoped assignees', async () => {
    const { person, followUp } = await createFollowUp();
    expect(followUp.assignedToId).toBe(actorId);
    const choices = await service.listAssignees(person.id, actor());
    expect(choices.map((choice) => choice.id)).toEqual(expect.arrayContaining([actorId, peerAssigneeId]));
    expect(choices.map((choice) => choice.id)).not.toContain(outsideAssigneeId);
    expect(await prisma.auditLog.count({ where: { entityId: followUp.id, action: 'FOLLOW_UP_CREATED' } })).toBe(1);
  });

  it('keeps nullable assignment and completion fields compatible with pre-existing follow-up rows', async () => {
    const { person } = await createFollowUp();
    const legacyStyle = await prisma.followUp.create({
      data: { personId: person.id, type: 'OTHER', note: 'Legacy unassigned follow-up', createdById: actorId },
    });
    followUpIds.push(legacyStyle.id);
    expect(legacyStyle).toMatchObject({ assignedToId: null, completionNote: null, completedAt: null });
  });

  it('persists updates and matching audit events transactionally', async () => {
    const { person, followUp } = await createFollowUp();
    const updated = await service.update(followUp.id, {
      note: 'Updated context',
      assignedToId: peerAssigneeId,
      dueDate: new Date(Date.now() + 86400000).toISOString(),
    }, actor());
    expect(updated).toMatchObject({ note: 'Updated context', assignedToId: peerAssigneeId, status: 'OPEN' });
    expect(await prisma.auditLog.count({ where: { entityId: followUp.id, action: 'FOLLOW_UP_UPDATED' } })).toBe(1);

    const oldActor: AuthenticatedUser = { ...actor(), userId: `missing-${suffix}` };
    await expect(service.update(followUp.id, { note: 'Must roll back' }, oldActor)).rejects.toThrow();
    expect(await prisma.followUp.findUniqueOrThrow({ where: { id: followUp.id } })).toMatchObject({ note: 'Updated context', assignedToId: peerAssigneeId });
    expect(await prisma.auditLog.count({ where: { entityId: followUp.id, action: 'FOLLOW_UP_UPDATED' } })).toBe(1);

    const outsideActor: AuthenticatedUser = { ...actor(), userId: outsideAssigneeId, scope: { type: 'GOVERNOR', governorId: governorIds[1] } };
    await expect(service.update(followUp.id, { assignedToId: outsideAssigneeId }, outsideActor)).rejects.toThrow();
    expect(await prisma.followUp.findUniqueOrThrow({ where: { id: followUp.id } })).toMatchObject({ assignedToId: peerAssigneeId });
  });

  it('stores completion state and outcome separately and refuses later edits', async () => {
    const { followUp } = await createFollowUp();
    const completed = await service.complete(followUp.id, { completionNote: 'Visited; member is doing well.' }, actor());
    expect(completed).toMatchObject({ status: 'DONE', note: followUp.note, completionNote: 'Visited; member is doing well.' });
    expect(completed.completedAt).toBeInstanceOf(Date);
    expect(await prisma.auditLog.count({ where: { entityId: followUp.id, action: 'FOLLOW_UP_COMPLETED' } })).toBe(1);
    await expect(service.update(followUp.id, { note: 'late edit' }, actor())).rejects.toThrow(ConflictException);
    await expect(service.complete(followUp.id, {}, actor())).rejects.toThrow(ConflictException);
  });

  it('serializes a concurrent edit and completion against a real row lock', async () => {
    const { person, followUp } = await createFollowUp();
    const gate = await holdPersonLock(person.id);
    try {
      const updating = service.update(followUp.id, { note: 'Updated before completion' }, actor());
      await waitForPersonLockWaiters(1);
      const completing = service.complete(followUp.id, { completionNote: 'Outcome after update' }, actor());
      await waitForPersonLockWaiters(2);
      gate.release();

      const [updateResult, completionResult] = await Promise.all([updating, completing]);
      expect(updateResult.note).toBe('Updated before completion');
      expect(completionResult.status).toBe('DONE');
      expect(await prisma.followUp.findUniqueOrThrow({ where: { id: followUp.id } })).toMatchObject({ status: 'DONE', note: 'Updated before completion', completionNote: 'Outcome after update' });
      expect(await prisma.auditLog.count({ where: { entityId: followUp.id, action: 'FOLLOW_UP_UPDATED' } })).toBe(1);
      expect(await prisma.auditLog.count({ where: { entityId: followUp.id, action: 'FOLLOW_UP_COMPLETED' } })).toBe(1);
    } finally {
      gate.release();
      await gate.transaction;
    }
  }, 30000);

  it('does not allow a concurrent stale edit to follow completion', async () => {
    const { person, followUp } = await createFollowUp();
    const gate = await holdPersonLock(person.id);
    try {
      const completing = service.complete(followUp.id, { completionNote: 'Completed first' }, actor());
      await waitForPersonLockWaiters(1);
      const updating = service.update(followUp.id, { note: 'Must not overwrite after completion' }, actor());
      await waitForPersonLockWaiters(2);
      gate.release();

      const [completeResult, updateResult] = await Promise.allSettled([completing, updating]);
      expect(completeResult.status).toBe('fulfilled');
      expect(updateResult.status).toBe('rejected');
      expect((updateResult as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
      expect(await prisma.followUp.findUniqueOrThrow({ where: { id: followUp.id } })).toMatchObject({ status: 'DONE', note: followUp.note, completionNote: 'Completed first' });
      expect(await prisma.auditLog.count({ where: { entityId: followUp.id, action: 'FOLLOW_UP_UPDATED' } })).toBe(0);
      expect(await prisma.auditLog.count({ where: { entityId: followUp.id, action: 'FOLLOW_UP_COMPLETED' } })).toBe(1);
    } finally {
      gate.release();
      await gate.transaction;
    }
  }, 30000);

  it.each(['update', 'complete'] as const)('rechecks current organizational scope when reassignment races with follow-up %s', async (operation) => {
    const { person, followUp } = await createFollowUp();
    const gate = await holdPersonLock(person.id);
    try {
      const moving = peopleService.update(person.id, {
        expected: { fullName: person.fullName, phone: person.phone, isFirstTimer: person.isFirstTimer, bacentaId: person.bacentaId },
        bacentaId: bacentaIds[1],
      }, { ...actor(), roleName: 'SUPER_ADMIN', scope: { type: 'ALL' } });
      await waitForPersonLockWaiters(1);

      const followUpWrite = operation === 'update'
        ? service.update(followUp.id, { note: 'Must not cross organizational boundary' }, actor())
        : service.complete(followUp.id, { completionNote: 'Must not cross organizational boundary' }, actor());
      await waitForPersonLockWaiters(2);
      gate.release();

      const moveResult = await moving;
      expect(moveResult.bacentaId).toBe(bacentaIds[1]);
      await expect(followUpWrite).rejects.toBeInstanceOf(ForbiddenException);
      expect(await prisma.followUp.findUniqueOrThrow({ where: { id: followUp.id } })).toMatchObject({ status: 'OPEN', note: followUp.note, completionNote: null });
      expect(await prisma.auditLog.count({ where: { entityId: followUp.id, action: operation === 'update' ? 'FOLLOW_UP_UPDATED' : 'FOLLOW_UP_COMPLETED' } })).toBe(0);
    } finally {
      gate.release();
      await gate.transaction;
    }
  }, 30000);

  it('rechecks current organizational scope when reassignment races with follow-up creation', async () => {
    const { person } = await createFollowUp();
    const gate = await holdPersonLock(person.id);
    const beforeCount = await prisma.followUp.count({ where: { personId: person.id } });
    try {
      const moving = peopleService.update(person.id, {
        expected: { fullName: person.fullName, phone: person.phone, isFirstTimer: person.isFirstTimer, bacentaId: person.bacentaId },
        bacentaId: bacentaIds[1],
      }, { ...actor(), roleName: 'SUPER_ADMIN', scope: { type: 'ALL' } });
      await waitForPersonLockWaiters(1);
      const creating = service.create({ personId: person.id, type: 'PHONE_CALL', note: 'Must not cross organizational boundary' }, actor());
      await waitForPersonLockWaiters(2);
      gate.release();

      await moving;
      await expect(creating).rejects.toBeInstanceOf(ForbiddenException);
      expect(await prisma.followUp.count({ where: { personId: person.id } })).toBe(beforeCount);
      expect(await prisma.auditLog.count({ where: { entityType: 'FollowUp', action: 'FOLLOW_UP_CREATED', metadata: { path: ['personId'], equals: person.id } } })).toBe(1);
    } finally {
      gate.release();
      await gate.transaction;
    }
  }, 30000);
});
