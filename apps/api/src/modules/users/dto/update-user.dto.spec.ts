import { validate } from 'class-validator';
import { UpdateUserDto } from './update-user.dto';

describe('UpdateUserDto', () => {
  it('accepts contact-only updates and rejects malformed email addresses', async () => {
    const valid = Object.assign(new UpdateUserDto(), { email: 'person@example.test', phone: '+237600000000' });
    expect(await validate(valid)).toHaveLength(0);

    const invalid = Object.assign(new UpdateUserDto(), { email: 'not-an-email' });
    expect((await validate(invalid)).map((error) => error.property)).toContain('email');
  });

  it('rejects role and scope fields instead of accepting privilege reassignment', async () => {
    const dto = Object.assign(new UpdateUserDto(), { email: 'person@example.test', roleName: 'SUPER_ADMIN', areaId: 'area-1' });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining(['roleName', 'areaId']));
  });
});
