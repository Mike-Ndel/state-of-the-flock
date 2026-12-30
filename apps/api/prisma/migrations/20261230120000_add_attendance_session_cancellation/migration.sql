ALTER TYPE "SessionStatus" ADD VALUE 'CANCELLED';

ALTER TABLE "attendance_sessions"
  ADD COLUMN "cancelledById" TEXT,
  ADD COLUMN "cancelledAt" TIMESTAMP(3),
  ADD COLUMN "cancellationReason" TEXT;

INSERT INTO "permissions" ("key")
VALUES ('attendance:cancel')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" AS r
CROSS JOIN "permissions" AS p
WHERE r."name" = 'SUPER_ADMIN'
  AND p."key" = 'attendance:cancel'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
