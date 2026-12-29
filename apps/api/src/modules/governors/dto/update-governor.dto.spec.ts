import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateGovernorDto } from './update-governor.dto';

describe('UpdateGovernorDto', () => {
  it('accepts supported name and assignment updates', async () => {
    const dto = plainToInstance(UpdateGovernorDto, { displayName: 'Governor One', areaId: 'area-1', serviceId: 'service-1' });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('rejects empty, overlong and incorrectly typed values', async () => {
    for (const payload of [{ displayName: '' }, { displayName: 'G'.repeat(101) }, { areaId: 5 }]) {
      const errors = await validate(plainToInstance(UpdateGovernorDto, payload));
      expect(errors.length).toBeGreaterThan(0);
    }
  });
});
