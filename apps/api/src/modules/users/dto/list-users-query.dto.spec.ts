import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ListUsersQueryDto } from './list-users-query.dto';

/**
 * Helper: transforms a plain object into a ListUsersQueryDto instance
 * (applying @Transform decorators) and runs class-validator validation.
 * Returns the array of ValidationError objects.
 */
function validateDto(plain: Record<string, unknown>) {
  const instance = plainToInstance(ListUsersQueryDto, plain);
  return validate(instance);
}

describe('ListUsersQueryDto', () => {
  // ── Valid inputs ────────────────────────────────────────────

  it('accepts an empty object (all fields optional)', async () => {
    const errors = await validateDto({});
    expect(errors).toHaveLength(0);
  });

  it.each(['SUPER_ADMIN', 'OVERSEER', 'GOVERNOR', 'LEADER'])(
    'accepts roleName=%s',
    async (roleName) => {
      const errors = await validateDto({ roleName });
      expect(errors).toHaveLength(0);
    },
  );

  it('accepts isActive=true', async () => {
    const errors = await validateDto({ isActive: 'true' });
    expect(errors).toHaveLength(0);
  });

  it('accepts isActive=false', async () => {
    const errors = await validateDto({ isActive: 'false' });
    expect(errors).toHaveLength(0);
  });

  it('accepts a search string', async () => {
    const errors = await validateDto({ search: 'Samuel' });
    expect(errors).toHaveLength(0);
  });

  it('accepts all three filters at once', async () => {
    const errors = await validateDto({ search: 'test', roleName: 'GOVERNOR', isActive: 'true' });
    expect(errors).toHaveLength(0);
  });

  // ── Invalid inputs ─────────────────────────────────────────

  it('rejects an invalid roleName', async () => {
    const errors = await validateDto({ roleName: 'MINISTRY_LEADER' });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('roleName');
  });

  it('rejects roleName with wrong casing', async () => {
    const errors = await validateDto({ roleName: 'governor' });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('roleName');
  });

  it('rejects isActive=yes (not a boolean string)', async () => {
    const errors = await validateDto({ isActive: 'yes' });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('isActive');
  });

  it('rejects isActive=1 (not a boolean string)', async () => {
    const errors = await validateDto({ isActive: '1' });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('isActive');
  });

  it('rejects isActive with an empty string', async () => {
    const errors = await validateDto({ isActive: '' });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('isActive');
  });

  // ── Edge cases ─────────────────────────────────────────────

  it('accepts a whitespace-only search (passes validation; service layer trims)', async () => {
    const errors = await validateDto({ search: '   ' });
    expect(errors).toHaveLength(0);
  });

  it('accepts an empty search string (passes validation as optional string)', async () => {
    const errors = await validateDto({ search: '' });
    expect(errors).toHaveLength(0);
  });
});
