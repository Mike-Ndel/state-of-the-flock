/**
 * The decoded, trusted identity attached to every authenticated request.
 *
 * `scope` is the single source of truth for org-level data filtering.
 * Every service method that lists/reads people, bacentas, attendance, etc.
 * MUST build its Prisma `where` clause from this object — never from a
 * client-supplied query param claiming "my area" or "my governor".
 */
export interface AuthenticatedUser {
  userId: string;
  roleId: string;
  roleName: 'SUPER_ADMIN' | 'OVERSEER' | 'GOVERNOR' | 'LEADER' | 'MINISTRY_LEADER';
  permissions: string[];
  mustChangePassword?: boolean;
  scope: OrgScope;
}

export type OrgScope =
  | { type: 'ALL' } // Super Admin
  | { type: 'AREA'; areaId: string } // Overseer
  | { type: 'GOVERNOR'; governorId: string } // Governor
  | { type: 'BACENTA'; bacentaId: string }; // Leader
