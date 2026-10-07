export type JwtAccessPayload = {
  sub: string;
  role: "SUPER_ADMIN" | "GOVERNOR" | "OVERSEER" | "LEADER";
  organizationId: string;
  governorId: string | null;
  areaId: string | null;
  bacentaId: string | null;
};
