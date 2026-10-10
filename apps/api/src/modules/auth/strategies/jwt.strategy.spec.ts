import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy.resolveScope (via validate)', () => {
  function buildStrategyWithUser(user: {
    isActive: boolean;
    roleName: string;
    governorId: string | null;
    areaId: string | null;
    bacentaId: string | null;
  }) {
    const fakePrisma: any = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          isActive: user.isActive,
          roleId: 'role-1',
          governorId: user.governorId,
          areaId: user.areaId,
          bacentaId: user.bacentaId,
          role: { name: user.roleName, permissions: [{ permission: { key: 'attendance:record' } }] },
        }),
      },
    };
    process.env.JWT_ACCESS_SECRET = 'test-secret';
    return new JwtStrategy(fakePrisma);
  }

  it('resolves SUPER_ADMIN to ALL scope regardless of FKs', async () => {
    const strategy = buildStrategyWithUser({ isActive: true, roleName: 'SUPER_ADMIN', governorId: null, areaId: null, bacentaId: null });
    const result = await strategy.validate({ sub: 'user-1' });
    expect(result.scope).toEqual({ type: 'ALL' });
  });

  it('resolves OVERSEER to AREA scope using areaId', async () => {
    const strategy = buildStrategyWithUser({ isActive: true, roleName: 'OVERSEER', governorId: null, areaId: 'area-42', bacentaId: null });
    const result = await strategy.validate({ sub: 'user-1' });
    expect(result.scope).toEqual({ type: 'AREA', areaId: 'area-42' });
  });

  it('resolves GOVERNOR to GOVERNOR scope using governorId', async () => {
    const strategy = buildStrategyWithUser({ isActive: true, roleName: 'GOVERNOR', governorId: 'gov-7', areaId: null, bacentaId: null });
    const result = await strategy.validate({ sub: 'user-1' });
    expect(result.scope).toEqual({ type: 'GOVERNOR', governorId: 'gov-7' });
  });

  it('resolves LEADER to BACENTA scope using bacentaId', async () => {
    const strategy = buildStrategyWithUser({ isActive: true, roleName: 'LEADER', governorId: null, areaId: null, bacentaId: 'bac-3' });
    const result = await strategy.validate({ sub: 'user-1' });
    expect(result.scope).toEqual({ type: 'BACENTA', bacentaId: 'bac-3' });
  });

  it('throws if an OVERSEER has no areaId assigned (misconfigured account)', async () => {
    const strategy = buildStrategyWithUser({ isActive: true, roleName: 'OVERSEER', governorId: null, areaId: null, bacentaId: null });
    await expect(strategy.validate({ sub: 'user-1' })).rejects.toThrow(UnauthorizedException);
  });

  it('throws for an inactive user even with a valid token', async () => {
    const strategy = buildStrategyWithUser({ isActive: false, roleName: 'GOVERNOR', governorId: 'gov-7', areaId: null, bacentaId: null });
    await expect(strategy.validate({ sub: 'user-1' })).rejects.toThrow(UnauthorizedException);
  });
});
