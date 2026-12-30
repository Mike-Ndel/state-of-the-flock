import { BadRequestException, ConflictException } from '@nestjs/common';

export function normalizedCancellationReason(reason: string | undefined): string {
  const normalized = reason?.trim() ?? '';
  if (!normalized) throw new BadRequestException('A cancellation reason is required.');
  if (normalized.length > 1000) throw new BadRequestException('Cancellation reason cannot exceed 1000 characters.');
  return normalized;
}

export async function cancelLockedOpenAttendanceSession(
  tx: any,
  session: { id: string; bacentaId: string; sundayDate: Date; status: string },
  actorId: string,
  reason: string,
  cancelledAt = new Date(),
) {
  if (session.status !== 'OPEN') {
    throw new ConflictException(`Attendance session is ${session.status}; only an OPEN session can be cancelled.`);
  }

  const changed = await tx.attendanceSession.updateMany({
    where: { id: session.id, status: 'OPEN' },
    data: {
      status: 'CANCELLED',
      cancelledById: actorId,
      cancelledAt,
      cancellationReason: reason,
    },
  });
  if (changed.count !== 1) {
    throw new ConflictException('Attendance session changed before it could be cancelled. Refresh and try again.');
  }

  await tx.auditLog.create({
    data: {
      userId: actorId,
      action: 'ATTENDANCE_CANCELLED',
      entityType: 'AttendanceSession',
      entityId: session.id,
      metadata: { bacentaId: session.bacentaId, sundayDate: session.sundayDate, reason },
    },
  });

  return tx.attendanceSession.findUniqueOrThrow({ where: { id: session.id } });
}
