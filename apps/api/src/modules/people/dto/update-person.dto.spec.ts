import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdatePersonDto } from './update-person.dto';

const validPayload = {
  expected: { fullName: 'Current Name', phone: null, isFirstTimer: false, bacentaId: 'bac-1' },
  fullName: 'Corrected Name',
  phone: null,
  isFirstTimer: true,
  bacentaId: 'bac-2',
};

describe('UpdatePersonDto', () => {
  it('accepts supported nullable phone and editable fields', async () => {
    const dto = plainToInstance(UpdatePersonDto, validPayload);
    await expect(validate(dto, { whitelist: true, forbidNonWhitelisted: true })).resolves.toHaveLength(0);
  });

  it('rejects empty required names and incorrectly typed values', async () => {
    const dto = plainToInstance(UpdatePersonDto, { ...validPayload, fullName: '', isFirstTimer: 'yes' });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.some((error) => error.property === 'fullName')).toBe(true);
    expect(errors.some((error) => error.property === 'isFirstTimer')).toBe(true);
  });

  it('rejects system-managed fields and unknown payload fields', async () => {
    const dto = plainToInstance(UpdatePersonDto, { ...validPayload, stfCode: 'STF-99999', status: 'MIGRATION_READY' });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining(['stfCode', 'status']));
  });

  it('requires the expected editable-state snapshot', async () => {
    const dto = plainToInstance(UpdatePersonDto, { fullName: 'Corrected Name' });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.some((error) => error.property === 'expected')).toBe(true);
  });
});
