import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateFollowUpDto } from './update-follow-up.dto';

describe('UpdateFollowUpDto', () => {
  it('accepts existing editable fields and nullable clears', async () => {
    const dto = plainToInstance(UpdateFollowUpDto, { type: 'HOME_VISIT', note: null, dueDate: null, assignedToId: null });
    await expect(validate(dto, { whitelist: true, forbidNonWhitelisted: true })).resolves.toHaveLength(0);
  });

  it('rejects unknown or protected workflow fields', async () => {
    const dto = plainToInstance(UpdateFollowUpDto, { status: 'DONE', completedAt: '2026-12-10T00:00:00.000Z', personId: 'another-person' });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining(['status', 'completedAt', 'personId']));
  });

  it('rejects invalid category, date, and assignee types', async () => {
    const dto = plainToInstance(UpdateFollowUpDto, { type: 'INVALID', dueDate: 'tomorrow', assignedToId: 12 });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining(['type', 'dueDate', 'assignedToId']));
  });
});
