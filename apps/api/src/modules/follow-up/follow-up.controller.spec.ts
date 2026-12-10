import 'reflect-metadata';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { FollowUpController } from './follow-up.controller';

describe('FollowUpController permissions', () => {
  it('guards creation, listing, assignee discovery, update and completion with the follow-up management permission', () => {
    for (const method of ['create', 'findAll', 'listAssignees', 'update', 'complete']) {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, (FollowUpController.prototype as any)[method]))
        .toEqual(['followup:manage:own_unit']);
    }
  });
});
