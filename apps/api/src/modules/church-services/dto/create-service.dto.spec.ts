import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateServiceDto } from './create-service.dto';

describe('CreateServiceDto', () => {
  it('accepts a Service name up to 100 characters', async () => {
    const dto = plainToInstance(CreateServiceDto, { name: 'S'.repeat(100) });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('rejects a missing, empty or overlong Service name', async () => {
    for (const name of ['', 'S'.repeat(101)]) {
      const errors = await validate(plainToInstance(CreateServiceDto, { name }));
      expect(errors.some((error) => error.property === 'name')).toBe(true);
    }
    const errors = await validate(plainToInstance(CreateServiceDto, {}));
    expect(errors.some((error) => error.property === 'name')).toBe(true);
  });
});
