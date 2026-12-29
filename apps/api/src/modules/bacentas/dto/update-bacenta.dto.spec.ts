import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateBacentaDto } from './update-bacenta.dto';

describe('UpdateBacentaDto', () => {
  it('requires the loaded name and Governor snapshot for a guarded update', async () => {
    const dto = plainToInstance(UpdateBacentaDto, {
      name: 'Updated Bacenta', governorId: 'gov-2', expectedName: 'Current Bacenta', expectedGovernorId: 'gov-1',
    });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('rejects an incomplete expected snapshot and invalid name', async () => {
    const errors = await validate(plainToInstance(UpdateBacentaDto, { name: '', governorId: 'gov-2' }));
    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining(['name', 'expectedName', 'expectedGovernorId']));
  });
});
