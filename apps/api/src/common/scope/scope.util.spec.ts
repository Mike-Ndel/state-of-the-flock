import { ForbiddenException } from '@nestjs/common';
import {
  bacentaWhereForScope,
  personWhereForScope,
  governorWhereForScope,
  assertInScope,
} from './scope.util';
import { OrgScope } from '../types/authenticated-user.type';

describe('scope.util', () => {
  describe('bacentaWhereForScope', () => {
    it('SUPER_ADMIN (ALL) gets no filter — sees everything', () => {
      expect(bacentaWhereForScope({ type: 'ALL' })).toEqual({});
    });

    it('GOVERNOR is filtered to only their own governorId', () => {
      const scope: OrgScope = { type: 'GOVERNOR', governorId: 'gov-A' };
      expect(bacentaWhereForScope(scope)).toEqual({ governorId: 'gov-A' });
      expect(bacentaWhereForScope(scope)).not.toEqual({ governorId: 'gov-B' });
    });

    it('LEADER is filtered to only their own bacentaId', () => {
      const scope: OrgScope = { type: 'BACENTA', bacentaId: 'bac-A' };
      expect(bacentaWhereForScope(scope)).toEqual({ id: 'bac-A' });
    });

    it('OVERSEER is filtered through governor.areaId', () => {
      const scope: OrgScope = { type: 'AREA', areaId: 'area-1' };
      expect(bacentaWhereForScope(scope)).toEqual({ governor: { areaId: 'area-1' } });
    });
  });

  describe('personWhereForScope', () => {
    it('GOVERNOR scope only reaches people through their own bacentas', () => {
      const scope: OrgScope = { type: 'GOVERNOR', governorId: 'gov-A' };
      expect(personWhereForScope(scope)).toEqual({ bacenta: { governorId: 'gov-A' } });
    });

    it('LEADER scope only reaches people in their exact bacenta', () => {
      const scope: OrgScope = { type: 'BACENTA', bacentaId: 'bac-A' };
      expect(personWhereForScope(scope)).toEqual({ bacentaId: 'bac-A' });
    });
  });

  describe('governorWhereForScope', () => {
    it('LEADER has no Governor-level access at all', () => {
      const scope: OrgScope = { type: 'BACENTA', bacentaId: 'bac-A' };
      expect(() => governorWhereForScope(scope)).toThrow(ForbiddenException);
    });
  });

  describe('assertInScope — the URL/ID-tampering defense', () => {
    it('SUPER_ADMIN can act on any record', () => {
      expect(() => assertInScope({ type: 'ALL' }, { governorId: 'anything' })).not.toThrow();
    });

    it('GOVERNOR acting on their own governorId succeeds', () => {
      const scope: OrgScope = { type: 'GOVERNOR', governorId: 'gov-A' };
      expect(() => assertInScope(scope, { governorId: 'gov-A' })).not.toThrow();
    });

    it('GOVERNOR A attempting to act on Governor B record is rejected (core security requirement)', () => {
      const scope: OrgScope = { type: 'GOVERNOR', governorId: 'gov-A' };
      expect(() => assertInScope(scope, { governorId: 'gov-B' })).toThrow(ForbiddenException);
    });

    it('LEADER A attempting to act on Leader B bacenta is rejected', () => {
      const scope: OrgScope = { type: 'BACENTA', bacentaId: 'bac-A' };
      expect(() => assertInScope(scope, { bacentaId: 'bac-B' })).toThrow(ForbiddenException);
    });

    it('OVERSEER attempting to act on a record from a different Area is rejected', () => {
      const scope: OrgScope = { type: 'AREA', areaId: 'area-1' };
      expect(() => assertInScope(scope, { areaId: 'area-2' })).toThrow(ForbiddenException);
    });

    it('OVERSEER acting on their own Area succeeds', () => {
      const scope: OrgScope = { type: 'AREA', areaId: 'area-1' };
      expect(() => assertInScope(scope, { areaId: 'area-1' })).not.toThrow();
    });

    it('a record with no matching key at all is rejected, not silently allowed', () => {
      const scope: OrgScope = { type: 'GOVERNOR', governorId: 'gov-A' };
      expect(() => assertInScope(scope, {})).toThrow(ForbiddenException);
    });
  });
});
