import { randomUUID } from 'crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { AttendanceService } from './attendance.service';
import { BacentasService } from '../bacentas/bacentas.service';

const integrationEnabled = process.env.STF_ATTENDANCE_INTEGRATION === '1';
const describePostgres = integrationEnabled ? describe : describe.skip;

describePostgres('AttendanceService PostgreSQL integration', () => {
  let prisma: PrismaService;
  let service: AttendanceService;
  let bacentasService: BacentasService;
  let actorId: string;
  let bacentaId: string;
  let governorId: string;
  let areaId: string;
  let personIds: [string, string];
  let sequence = 0;
  let suffix: string;

  const recorder = (): AuthenticatedUser => ({
    userId: actorId,
    roleId: 'integration-role',
    roleName: 'GOVERNOR',
    permissions: ['attendance:record', 'attendance:submit'],
    scope: { type: 'GOVERNOR', governorId },
  });
  const reviewer = (): AuthenticatedUser => ({
    userId: actorId,
    roleId: 'integration-role',
    roleName: 'OVERSEER',
    permissions: ['attendance:review'],
    scope: { type: 'AREA', areaId },
  });
  const superAdmin = (): AuthenticatedUser => ({
    userId: actorId,
    roleId: 'integration-role',
    roleName: 'SUPER_ADMIN',
    permissions: ['attendance:record', 'attendance:submit', 'attendance:cancel', 'bacenta:manage'],
    scope: { type: 'ALL' },
  });

  beforeAll(async () => {
    const databaseUrl = process.env.STF_ATTENDANCE_INTEGRATION_DATABASE_URL;
    const expectedDatabase = process.env.STF_ATTENDANCE_INTEGRATION_DB_NAME;
    const expectedUser = process.env.STF_ATTENDANCE_INTEGRATION_DB_USER;
    const expectedPort = process.env.STF_ATTENDANCE_INTEGRATION_PORT;
    if (!databaseUrl || !expectedDatabase || !expectedUser || !expectedPort) {
      throw new Error('Attendance PostgreSQL integration requires explicit isolated database variables.');
    }

    const target = new URL(databaseUrl);
    if (
      target.hostname !== '127.0.0.1' ||
      target.port !== expectedPort ||
      target.pathname.slice(1) !== expectedDatabase ||
      target.username !== expectedUser ||
      !expectedDatabase.startsWith('stf_attendance_it_')
    ) {
      throw new Error('Refusing attendance integration because the configured target is not the isolated local test database.');
    }

    // Do not load dotenv here. DATABASE_URL is explicitly supplied by the test runner.
    process.env.DATABASE_URL = databaseUrl;
    prisma = new PrismaService();
    await prisma.$connect();
    const [identity] = await prisma.$queryRaw<Array<{ db_name: string; db_user: string }>>`
      SELECT current_database() AS db_name, current_user AS db_user
    `;
    if (identity?.db_name !== expectedDatabase || identity?.db_user !== expectedUser) {
      await prisma.$disconnect();
      throw new Error('Connected PostgreSQL identity does not match the isolated attendance test target.');
    }

    service = new AttendanceService(prisma);
    bacentasService = new BacentasService(prisma);
    suffix = randomUUID().replace(/-/g, '');

    const role = await prisma.role.create({ data: { name: `ATT_IT_${suffix}` } });
    const actor = await prisma.user.create({
      data: {
        email: `attendance-it-${suffix}@example.test`,
        passwordHash: 'integration-test-only-not-a-login-credential',
        roleId: role.id,
        createdById: 'attendance-postgres-integration',
      },
    });
    actorId = actor.id;

    const area = await prisma.area.create({ data: { name: `Attendance IT Area ${suffix}`, createdBy: actorId } });
    areaId = area.id;
    const churchService = await prisma.service.create({ data: { name: `Attendance IT Service ${suffix}` } });
    const governor = await prisma.governor.create({
      data: { displayName: `Attendance IT Governor ${suffix}`, areaId, serviceId: churchService.id },
    });
    governorId = governor.id;
    const bacenta = await prisma.bacenta.create({ data: { name: `Attendance IT Bacenta ${suffix}`, governorId } });
    bacentaId = bacenta.id;

    const [firstPerson, secondPerson] = await Promise.all([
      prisma.person.create({ data: { stfCode: `STF-${suffix.slice(0, 5)}1`, fullName: 'Attendance Integration One', bacentaId } }),
      prisma.person.create({ data: { stfCode: `STF-${suffix.slice(0, 5)}2`, fullName: 'Attendance Integration Two', bacentaId } }),
    ]);
    personIds = [firstPerson.id, secondPerson.id];
  }, 30000);

  afterAll(async () => {
    if (prisma) await prisma.$disconnect();
  });

  async function openSession() {
    sequence++;
    const sundayDate = new Date(Date.UTC(2035, 0, sequence));
    return service.openSession({ bacentaId, sundayDate: sundayDate.toISOString() }, recorder());
  }

  async function createClosableBacenta(isActive = true) {
    return prisma.bacenta.create({
      data: { name: `Attendance Cancellation Bacenta ${suffix}-${++sequence}`, governorId, isActive },
    });
  }

  async function openSessionFor(bacentaIdToUse: string) {
    const sundayDate = new Date(Date.UTC(2036, 0, ++sequence));
    return service.openSession({ bacentaId: bacentaIdToUse, sundayDate: sundayDate.toISOString() }, superAdmin());
  }

  async function markEntireRoster(sessionId: string) {
    return service.recordAttendance(sessionId, {
      marks: [
        { personId: personIds[0], present: true },
        { personId: personIds[1], present: false },
      ],
    }, recorder());
  }

  async function waitForLockWaiters(expectedCount: number, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const [result] = await prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT count(*)::bigint AS count
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock'
          AND query ILIKE '%attendance_sessions%FOR UPDATE%'
      `;
      if (Number(result.count) >= expectedCount) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for ${expectedCount} attendance transaction(s) to block on the session row lock.`);
  }

  async function holdSessionLock(sessionId: string) {
    let signalLocked!: () => void;
    let release!: () => void;
    const locked = new Promise<void>((resolve) => { signalLocked = resolve; });
    const releaseGate = new Promise<void>((resolve) => { release = resolve; });
    const transaction = prisma.$transaction(async (tx: any) => {
      await tx.$queryRaw`SELECT id FROM attendance_sessions WHERE id = ${sessionId} FOR UPDATE`;
      signalLocked();
      await releaseGate;
    }, { timeout: 15000 });
    await locked;
    return { release, transaction };
  }

  it('serializes recording before a concurrent submission and includes the mark in the submitted state', async () => {
    const session = await openSession();
    const gate = await holdSessionLock(session.id);
    try {
      const recording = markEntireRoster(session.id);
      await waitForLockWaiters(1);
      const submission = service.submitSession(session.id, recorder());
      await waitForLockWaiters(2);
      gate.release();

      const [recordResult, submitResult] = await Promise.all([recording, submission]);
      expect(recordResult).toHaveLength(2);
      expect(submitResult.status).toBe('SUBMITTED');
      expect(await prisma.attendanceRecord.count({ where: { sessionId: session.id } })).toBe(2);
      expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('SUBMITTED');
    } finally {
      gate.release();
      await gate.transaction;
    }
  }, 20000);

  it('allows only one of two simultaneous submissions to transition the session', async () => {
    const session = await openSession();
    await markEntireRoster(session.id);
    const gate = await holdSessionLock(session.id);
    try {
      const first = service.submitSession(session.id, recorder());
      await waitForLockWaiters(1);
      const second = service.submitSession(session.id, recorder());
      await waitForLockWaiters(2);
      gate.release();

      const outcomes = await Promise.allSettled([first, second]);
      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      const rejected = outcomes.find((outcome) => outcome.status === 'rejected') as PromiseRejectedResult;
      expect(rejected.reason).toBeInstanceOf(ConflictException);
      expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('SUBMITTED');
      expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_SUBMITTED' } })).toBe(1);
    } finally {
      gate.release();
      await gate.transaction;
    }
  }, 20000);

  it('rejects an incomplete roster without changing the session or creating a submission audit', async () => {
    const session = await openSession();
    await service.recordAttendance(session.id, {
      marks: [{ personId: personIds[0], present: true }],
    }, recorder());

    await expect(service.submitSession(session.id, recorder())).rejects.toBeInstanceOf(BadRequestException);
    expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('OPEN');
    expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_SUBMITTED' } })).toBe(0);
  });

  it('rejects recording after submission without changing the database', async () => {
    const session = await openSession();
    await markEntireRoster(session.id);
    await service.submitSession(session.id, recorder());

    await expect(service.recordAttendance(
      session.id,
      { marks: [{ personId: personIds[0], present: true }] },
      recorder(),
    )).rejects.toThrow(ConflictException);

    expect(await prisma.attendanceRecord.count({ where: { sessionId: session.id } })).toBe(2);
    expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('SUBMITTED');
  });

  it('serializes approval ahead of a racing recording and rejects the stale write', async () => {
    const session = await openSession();
    await markEntireRoster(session.id);
    await service.submitSession(session.id, recorder());
    const gate = await holdSessionLock(session.id);
    try {
      const review = service.reviewSession(session.id, { decision: 'APPROVE' }, reviewer());
      await waitForLockWaiters(1);
      const recording = service.recordAttendance(session.id, { marks: [{ personId: personIds[0], present: true }] }, recorder());
      await waitForLockWaiters(2);
      gate.release();

      expect((await review).status).toBe('REVIEWED');
      await expect(recording).rejects.toThrow(ConflictException);
      expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('REVIEWED');
      expect(await prisma.attendanceRecord.count({ where: { sessionId: session.id } })).toBe(2);
    } finally {
      gate.release();
      await gate.transaction;
    }
  }, 20000);

  it('rolls back earlier marks when a later mark fails in the transaction', async () => {
    const session = await openSession();
    const functionName = `att_it_fail_${suffix}`;
    const triggerName = `att_it_fail_${suffix}`;
    await prisma.$executeRawUnsafe(`
      CREATE FUNCTION "${functionName}"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW."personId" = '${personIds[1]}' THEN
          RAISE EXCEPTION 'intentional attendance integration rollback';
        END IF;
        RETURN NEW;
      END
      $$
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER "${triggerName}" BEFORE INSERT OR UPDATE ON attendance_records
      FOR EACH ROW EXECUTE FUNCTION "${functionName}"()
    `);

    try {
      await expect(service.recordAttendance(session.id, {
        marks: [
          { personId: personIds[0], present: true },
          { personId: personIds[1], present: false },
        ],
      }, recorder())).rejects.toThrow('intentional attendance integration rollback');

      expect(await prisma.attendanceRecord.count({ where: { sessionId: session.id } })).toBe(0);
      expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('OPEN');
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON attendance_records`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${functionName}"()`);
    }
  });

  it('completes normal record, submit, approve and return workflows with consistent persisted states', async () => {
    const session = await openSession();
    const marks = await service.recordAttendance(session.id, {
      marks: [
        { personId: personIds[0], present: true },
        { personId: personIds[1], present: false },
      ],
    }, recorder());
    expect(marks).toHaveLength(2);

    expect((await service.submitSession(session.id, recorder())).status).toBe('SUBMITTED');
    expect((await service.reviewSession(session.id, { decision: 'APPROVE' }, reviewer())).status).toBe('REVIEWED');
    expect((await prisma.attendanceRecord.findMany({ where: { sessionId: session.id }, orderBy: { personId: 'asc' } }))
      .map((record) => ({ personId: record.personId, present: record.present })))
      .toEqual([
        { personId: personIds[0], present: true },
        { personId: personIds[1], present: false },
      ].sort((a, b) => a.personId.localeCompare(b.personId)));

    const returnedSession = await openSession();
    await markEntireRoster(returnedSession.id);
    await service.submitSession(returnedSession.id, recorder());
    expect((await service.reviewSession(returnedSession.id, { decision: 'RETURN', reviewNotes: 'Please verify the roster.' }, reviewer())).status).toBe('OPEN');
    expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: returnedSession.id } })).reviewNotes).toBe('Please verify the roster.');
  });

  it('cancels one OPEN session, preserves marks and writes cancellation metadata and audit', async () => {
    const session = await openSession();
    await markEntireRoster(session.id);

    const cancelled = await service.cancelSession(session.id, { reason: '  Bacenta closed  ' }, superAdmin());

    expect(cancelled).toMatchObject({
      status: 'CANCELLED',
      cancelledById: actorId,
      cancellationReason: 'Bacenta closed',
      cancelledAt: expect.any(Date),
    });
    expect(await prisma.attendanceRecord.count({ where: { sessionId: session.id } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_CANCELLED' } })).toBe(1);
    await expect(service.recordAttendance(session.id, { marks: [{ personId: personIds[0], present: false }] }, recorder()))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(service.submitSession(session.id, recorder())).rejects.toBeInstanceOf(ConflictException);
    await expect(service.openSession({ bacentaId, sundayDate: session.sundayDate.toISOString() }, recorder()))
      .rejects.toThrow('cancelled and cannot be reopened');
    expect(await prisma.attendanceRecord.count({ where: { sessionId: session.id } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_CANCELLED' } })).toBe(1);
  });

  it('serializes cancellation against submission so only one state transition and one matching audit wins', async () => {
    const session = await openSession();
    await markEntireRoster(session.id);

    const outcomes = await Promise.allSettled([
      service.cancelSession(session.id, { reason: 'Session no longer needed' }, superAdmin()),
      service.submitSession(session.id, recorder()),
    ]);

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const stored = await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(['CANCELLED', 'SUBMITTED']).toContain(stored.status);
    expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_CANCELLED' } })).toBe(stored.status === 'CANCELLED' ? 1 : 0);
    expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_SUBMITTED' } })).toBe(stored.status === 'SUBMITTED' ? 1 : 0);
    expect(await prisma.attendanceRecord.count({ where: { sessionId: session.id } })).toBe(2);
  });

  it('previews all open sessions, then cancels them atomically with Bacenta closure while preserving their records', async () => {
    const bacenta = await createClosableBacenta();
    const person = await prisma.person.create({
      data: { stfCode: `STF-${suffix.slice(0, 5)}3`, fullName: 'Attendance Cancellation Person', bacentaId: bacenta.id },
    });
    const firstSession = await openSessionFor(bacenta.id);
    const secondSession = await openSessionFor(bacenta.id);
    await service.recordAttendance(firstSession.id, { marks: [{ personId: person.id, present: true }] }, superAdmin());
    await prisma.person.update({ where: { id: person.id }, data: { bacentaId } });

    const preview = await bacentasService.closurePreview(bacenta.id);
    expect(preview.attendanceSessions.map((session) => session.id).sort()).toEqual([firstSession.id, secondSession.id].sort());
    expect(preview.attendanceSessions.find((session) => session.id === firstSession.id)?._count.records).toBe(1);

    await bacentasService.deactivate(bacenta.id, actorId, {
      expectedOpenSessionIds: preview.attendanceSessions.map((session) => session.id),
      confirmOpenSessionCancellation: true,
      cancellationReason: 'Bacenta permanently closed',
    });

    expect((await prisma.bacenta.findUniqueOrThrow({ where: { id: bacenta.id } })).isActive).toBe(false);
    for (const session of [firstSession, secondSession]) {
      expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('CANCELLED');
      expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_CANCELLED' } })).toBe(1);
    }
    expect(await prisma.attendanceRecord.count({ where: { sessionId: firstSession.id } })).toBe(1);
    expect(await prisma.attendanceRecord.count({ where: { sessionId: secondSession.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: bacenta.id, action: 'BACENTA_DEACTIVATED' } })).toBe(1);
  });

  it('rejects a stale closure preview without cancelling sessions or closing the Bacenta', async () => {
    const bacenta = await createClosableBacenta();
    const preview = await bacentasService.closurePreview(bacenta.id);
    expect(preview.attendanceSessions).toHaveLength(0);
    const session = await openSessionFor(bacenta.id);

    await expect(bacentasService.deactivate(bacenta.id, actorId, {
      expectedOpenSessionIds: preview.attendanceSessions.map((row) => row.id),
      confirmOpenSessionCancellation: true,
      cancellationReason: 'Bacenta closed',
    })).rejects.toThrow('changed after the closure preview');

    expect((await prisma.bacenta.findUniqueOrThrow({ where: { id: bacenta.id } })).isActive).toBe(true);
    expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('OPEN');
    expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_CANCELLED' } })).toBe(0);
  });

  it('cancels an OPEN session left on an already-inactive Bacenta without repeating closure events', async () => {
    const bacenta = await createClosableBacenta(false);
    const session = await prisma.attendanceSession.create({
      data: { bacentaId: bacenta.id, sundayDate: new Date(Date.UTC(2037, 0, ++sequence)), status: 'OPEN' },
    });
    const preview = await bacentasService.closurePreview(bacenta.id);

    await bacentasService.deactivate(bacenta.id, actorId, {
      expectedOpenSessionIds: preview.attendanceSessions.map((row) => row.id),
      confirmOpenSessionCancellation: true,
      cancellationReason: 'Resolve legacy open session',
    });

    expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('CANCELLED');
    expect((await prisma.bacenta.findUniqueOrThrow({ where: { id: bacenta.id } })).isActive).toBe(false);
    expect(await prisma.auditLog.count({ where: { entityId: bacenta.id, action: 'BACENTA_DEACTIVATED' } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_CANCELLED' } })).toBe(1);
  });

  it('rolls back cancellation, Bacenta closure, organization event and audits when closure audit fails', async () => {
    const bacenta = await createClosableBacenta();
    const session = await openSessionFor(bacenta.id);
    const functionName = `att_cancel_fail_${suffix}`;
    const triggerName = `att_cancel_fail_${suffix}`;
    await prisma.$executeRawUnsafe(`
      CREATE FUNCTION "${functionName}"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW."action" = 'BACENTA_DEACTIVATED' THEN
          RAISE EXCEPTION 'intentional Bacenta closure audit failure';
        END IF;
        RETURN NEW;
      END
      $$
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER "${triggerName}" BEFORE INSERT ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION "${functionName}"()
    `);

    try {
      await expect(bacentasService.deactivate(bacenta.id, actorId, {
        expectedOpenSessionIds: [session.id],
        confirmOpenSessionCancellation: true,
        cancellationReason: 'Bacenta closed',
      })).rejects.toThrow('intentional Bacenta closure audit failure');

      expect((await prisma.bacenta.findUniqueOrThrow({ where: { id: bacenta.id } })).isActive).toBe(true);
      expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('OPEN');
      expect((await prisma.attendanceSession.findUniqueOrThrow({ where: { id: session.id } })).cancelledAt).toBeNull();
      expect(await prisma.auditLog.count({ where: { entityId: session.id, action: 'ATTENDANCE_CANCELLED' } })).toBe(0);
      expect(await prisma.orgEvent.count({ where: { description: `Bacenta "${bacenta.name}" was closed.` } })).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON audit_logs`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${functionName}"()`);
    }
  });

  it('serializes a concurrent session open against Bacenta closure without leaving an OPEN session on a closed Bacenta', async () => {
    const bacenta = await createClosableBacenta();
    const preview = await bacentasService.closurePreview(bacenta.id);
    const outcomes = await Promise.allSettled([
      openSessionFor(bacenta.id),
      bacentasService.deactivate(bacenta.id, actorId, {
        expectedOpenSessionIds: preview.attendanceSessions.map((row) => row.id),
        confirmOpenSessionCancellation: true,
        cancellationReason: 'Closed during test race',
      }),
    ]);
    const finalBacenta = await prisma.bacenta.findUniqueOrThrow({ where: { id: bacenta.id } });
    const finalOpenSessions = await prisma.attendanceSession.findMany({ where: { bacentaId: bacenta.id, status: 'OPEN' } });
    expect(!(finalBacenta.isActive === false && finalOpenSessions.length > 0)).toBe(true);
    expect(outcomes.some((outcome) => outcome.status === 'fulfilled')).toBe(true);
    if (!finalBacenta.isActive) expect(finalOpenSessions).toHaveLength(0);
  });
});
