import { User } from "@prisma/client";

export function toPublicUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    organizationId: user.organizationId,
    governorId: user.governorId,
    areaId: user.areaId,
    bacentaId: user.bacentaId,
    active: user.active,
  };
}
