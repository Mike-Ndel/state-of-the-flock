import { ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser, OrgScope } from '../types/authenticated-user.type';

/**
 * Every module that reads/writes Areas, Governors, Bacentas, People,
 * Attendance, or Follow-Ups MUST filter through one of these builders
 * (or assertInScope for single-record writes) rather than trusting a
 * client-supplied areaId/governorId/bacentaId query param.
 */

export function areaWhereForScope(scope: OrgScope) {
  switch (scope.type) {
    case 'ALL':
      return {};
    case 'AREA':
      return { id: scope.areaId };
    case 'GOVERNOR':
      throw new ForbiddenException('Governors do not have direct Area-level access.');
    case 'BACENTA':
      throw new ForbiddenException('Leaders do not have direct Area-level access.');
  }
}

export function governorWhereForScope(scope: OrgScope) {
  switch (scope.type) {
    case 'ALL':
      return {};
    case 'AREA':
      return { areaId: scope.areaId };
    case 'GOVERNOR':
      return { id: scope.governorId };
    case 'BACENTA':
      throw new ForbiddenException('Leaders do not have Governor-level access.');
  }
}

export function bacentaWhereForScope(scope: OrgScope) {
  switch (scope.type) {
    case 'ALL':
      return {};
    case 'AREA':
      return { governor: { areaId: scope.areaId } };
    case 'GOVERNOR':
      return { governorId: scope.governorId };
    case 'BACENTA':
      return { id: scope.bacentaId };
  }
}

export function personWhereForScope(scope: OrgScope) {
  switch (scope.type) {
    case 'ALL':
      return {};
    case 'AREA':
      return { bacenta: { governor: { areaId: scope.areaId } } };
    case 'GOVERNOR':
      return { bacenta: { governorId: scope.governorId } };
    case 'BACENTA':
      return { bacentaId: scope.bacentaId };
  }
}

export function attendanceSessionWhereForScope(scope: OrgScope) {
  switch (scope.type) {
    case 'ALL':
      return {};
    case 'AREA':
      return { bacenta: { governor: { areaId: scope.areaId } } };
    case 'GOVERNOR':
      return { bacenta: { governorId: scope.governorId } };
    case 'BACENTA':
      return { bacentaId: scope.bacentaId };
  }
}

export function followUpWhereForScope(scope: OrgScope) {
  switch (scope.type) {
    case 'ALL':
      return {};
    case 'AREA':
      return { person: { bacenta: { governor: { areaId: scope.areaId } } } };
    case 'GOVERNOR':
      return { person: { bacenta: { governorId: scope.governorId } } };
    case 'BACENTA':
      return { person: { bacentaId: scope.bacentaId } };
  }
}

/**
 * For single-record writes/updates: fetch-then-assert pattern. Given the
 * actual governorId/areaId/bacentaId chain a record belongs to, throws
 * ForbiddenException if the acting user's scope doesn't cover it.
 */
export function assertInScope(
  scope: OrgScope,
  record: { areaId?: string; governorId?: string; bacentaId?: string },
) {
  if (scope.type === 'ALL') return;

  if (scope.type === 'AREA') {
    if (record.areaId && record.areaId === scope.areaId) return;
    throw new ForbiddenException('Record is outside your assigned Area.');
  }

  if (scope.type === 'GOVERNOR') {
    if (record.governorId && record.governorId === scope.governorId) return;
    throw new ForbiddenException('Record is outside your assigned Governor unit.');
  }

  if (scope.type === 'BACENTA') {
    if (record.bacentaId && record.bacentaId === scope.bacentaId) return;
    throw new ForbiddenException('Record is outside your assigned Bacenta.');
  }

  throw new ForbiddenException('Unrecognized scope.');
}

export function isSuperAdmin(user: AuthenticatedUser) {
  return user.scope.type === 'ALL';
}
