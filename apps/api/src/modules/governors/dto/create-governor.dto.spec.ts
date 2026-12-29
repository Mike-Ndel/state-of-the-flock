import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateGovernorDto } from './create-governor.dto';

describe('CreateGovernorDto', () => {
  it('accepts a name up to 100 characters and required organization ids', async () => {
    const dto = plainToInstance(CreateGovernorDto, { displayName: 'G'.repeat(100), areaId: 'area-1', serviceId: 'service-1' });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('rejects missing, empty, overlong and incorrectly typed values', async () => {
    for (const payload of [
      { displayName: '', areaId: 'area-1', serviceId: 'service-1' },
      { displayName: 'G'.repeat(101), areaId: 'area-1', serviceId: 'service-1' },
      { displayName: 'Governor', areaId: 4, serviceId: 'service-1' },
      { displayName: 'Governor', areaId: 'area-1' },
    ]) {
      const errors = await validate(plainToInstance(CreateGovernorDto, payload));
      expect(errors.length).toBeGreaterThan(0);
    }
  });
});
