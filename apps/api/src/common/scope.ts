import { ForbiddenException } from "@nestjs/common";
import { JwtAccessPayload } from "../auth/jwt-payload";

export type RequestedScope = {
  governorId?: string | null;
  areaId?: string | null;
  bacentaId?: string | null;
};

export function assertUserScope(user: JwtAccessPayload, requested: RequestedScope) {
  if (user.role === "SUPER_ADMIN") {
    return;
  }

  if (requested.governorId && user.role === "GOVERNOR" && requested.governorId !== user.governorId) {
    throw new ForbiddenException("Outside governor scope");
  }
  if (requested.areaId && user.role === "OVERSEER" && requested.areaId !== user.areaId) {
    throw new ForbiddenException("Outside area scope");
  }
  if (requested.bacentaId && user.role === "LEADER" && requested.bacentaId !== user.bacentaId) {
    throw new ForbiddenException("Outside bacenta scope");
  }

  if (user.role === "GOVERNOR" && user.governorId && requested.governorId === undefined) {
    return;
  }
  if (user.role === "OVERSEER" && requested.governorId && user.governorId && requested.governorId !== user.governorId) {
    throw new ForbiddenException("Outside governor scope");
  }
  if (user.role === "LEADER") {
    if (requested.areaId && user.areaId && requested.areaId !== user.areaId) {
      throw new ForbiddenException("Outside area scope");
    }
    if (requested.governorId && user.governorId && requested.governorId !== user.governorId) {
      throw new ForbiddenException("Outside governor scope");
    }
  }
}
