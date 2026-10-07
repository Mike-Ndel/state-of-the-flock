export const ROLES = ["SUPER_ADMIN", "GOVERNOR", "OVERSEER", "LEADER"] as const;

export type Role = (typeof ROLES)[number];

export type PublicUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  organizationId: string;
  governorId: string | null;
  areaId: string | null;
  bacentaId: string | null;
  active: boolean;
};
