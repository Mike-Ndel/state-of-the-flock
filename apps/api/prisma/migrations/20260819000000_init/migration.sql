-- Milestone 1 initial migration
-- Hand-authored to match apps/api/prisma/schema.prisma exactly, because the
-- Prisma engine binaries (binaries.prisma.sh) are not reachable from this
-- sandbox's network allowlist. This file is applied directly via psql here
-- for verification, and is also drop-in valid for `prisma migrate deploy`
-- once run in an environment with normal network access.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── Enums ─────────────────────────────────────────────────

CREATE TYPE "OrgEventType" AS ENUM ('SPLIT', 'MERGE', 'RENAME', 'GOVERNOR_CHANGE', 'CLOSED');
CREATE TYPE "MigrationStatus" AS ENUM ('MIGRATION_READY', 'CONFIRMED', 'NEEDS_REVIEW', 'DUPLICATE_CANDIDATE', 'DATA_CONFLICT', 'UNRESOLVED');
CREATE TYPE "SessionStatus" AS ENUM ('OPEN', 'SUBMITTED', 'REVIEWED', 'LOCKED');
CREATE TYPE "FollowUpType" AS ENUM ('HOME_VISIT', 'PHONE_CALL', 'WHATSAPP', 'COUNSELING', 'OTHER');
CREATE TYPE "FollowUpStatus" AS ENUM ('OPEN', 'DONE', 'OVERDUE');

-- ── Organizational structure ─────────────────────────────

CREATE TABLE "areas" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" TEXT NOT NULL UNIQUE,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdBy" TEXT NOT NULL
);

CREATE TABLE "services" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" TEXT NOT NULL UNIQUE,
  "isActive" BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE "governors" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "areaId" TEXT NOT NULL REFERENCES "areas"("id"),
  "serviceId" TEXT NOT NULL REFERENCES "services"("id"),
  "displayName" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "bacentas" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "governorId" TEXT NOT NULL REFERENCES "governors"("id"),
  "name" TEXT NOT NULL,
  "predecessorBacentaId" TEXT REFERENCES "bacentas"("id"),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "bacentas_name_governorId_idx" ON "bacentas"("name", "governorId");

CREATE TABLE "org_events" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "eventType" "OrgEventType" NOT NULL,
  "governorId" TEXT REFERENCES "governors"("id"),
  "description" TEXT NOT NULL,
  "occurredOn" TIMESTAMP(3),
  "sourceNote" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "bacenta_org_events" (
  "bacentaId" TEXT NOT NULL REFERENCES "bacentas"("id"),
  "orgEventId" TEXT NOT NULL REFERENCES "org_events"("id"),
  "role" TEXT NOT NULL,
  PRIMARY KEY ("bacentaId", "orgEventId", "role")
);

CREATE TABLE "ministries" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" TEXT NOT NULL UNIQUE,
  "isActive" BOOLEAN NOT NULL DEFAULT true
);

-- ── People ────────────────────────────────────────────────

CREATE TABLE "people" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "stfCode" TEXT NOT NULL UNIQUE,
  "fullName" TEXT NOT NULL,
  "phone" TEXT,
  "isFirstTimer" BOOLEAN NOT NULL DEFAULT false,
  "bacentaId" TEXT NOT NULL REFERENCES "bacentas"("id"),
  "status" "MigrationStatus" NOT NULL DEFAULT 'MIGRATION_READY',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "people_bacentaId_idx" ON "people"("bacentaId");

CREATE TABLE "person_id_generation_log" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "personId" TEXT NOT NULL UNIQUE REFERENCES "people"("id"),
  "generatedDuringMigration" BOOLEAN NOT NULL DEFAULT true,
  "sourceWorksheet" TEXT NOT NULL,
  "sourceBacentaGroup" TEXT NOT NULL,
  "sourceRowReference" TEXT NOT NULL,
  "originalIdValue" TEXT NOT NULL,
  "generatedOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "generatedBy" TEXT NOT NULL
);

-- ── Attendance ────────────────────────────────────────────

CREATE TABLE "attendance_sessions" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "bacentaId" TEXT NOT NULL REFERENCES "bacentas"("id"),
  "sundayDate" TIMESTAMP(3) NOT NULL,
  "status" "SessionStatus" NOT NULL DEFAULT 'OPEN',
  "submittedById" TEXT,
  "submittedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewNotes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("bacentaId", "sundayDate")
);

CREATE TABLE "attendance_records" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "sessionId" TEXT NOT NULL REFERENCES "attendance_sessions"("id"),
  "personId" TEXT NOT NULL REFERENCES "people"("id"),
  "bacentaId" TEXT NOT NULL,
  "present" BOOLEAN NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("sessionId", "personId")
);
CREATE INDEX "attendance_records_bacentaId_idx" ON "attendance_records"("bacentaId");

-- ── Follow-up ────────────────────────────────────────────

CREATE TABLE "follow_ups" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "personId" TEXT NOT NULL REFERENCES "people"("id"),
  "type" "FollowUpType" NOT NULL,
  "note" TEXT,
  "dueDate" TIMESTAMP(3),
  "status" "FollowUpStatus" NOT NULL DEFAULT 'OPEN',
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3)
);
CREATE INDEX "follow_ups_personId_idx" ON "follow_ups"("personId");

-- ── Users, Roles, Permissions ─────────────────────────────

CREATE TABLE "roles" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "name" TEXT NOT NULL UNIQUE
);

CREATE TABLE "permissions" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "key" TEXT NOT NULL UNIQUE
);

CREATE TABLE "role_permissions" (
  "roleId" TEXT NOT NULL REFERENCES "roles"("id"),
  "permissionId" TEXT NOT NULL REFERENCES "permissions"("id"),
  PRIMARY KEY ("roleId", "permissionId")
);

CREATE TABLE "users" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "email" TEXT UNIQUE,
  "phone" TEXT UNIQUE,
  "passwordHash" TEXT NOT NULL,
  "roleId" TEXT NOT NULL REFERENCES "roles"("id"),
  "governorId" TEXT REFERENCES "governors"("id"),
  "areaId" TEXT REFERENCES "areas"("id"),
  "bacentaId" TEXT REFERENCES "bacentas"("id"),
  "personId" TEXT UNIQUE REFERENCES "people"("id"),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "sessions" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "userId" TEXT NOT NULL REFERENCES "users"("id"),
  "refreshToken" TEXT NOT NULL UNIQUE,
  "userAgent" TEXT,
  "ipAddress" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "audit_logs" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "userId" TEXT REFERENCES "users"("id"),
  "action" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "metadata" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ── Migration pipeline ────────────────────────────────────

CREATE TABLE "migration_batches" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "sourceFile" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "status" TEXT NOT NULL
);

CREATE TABLE "migration_review_items" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "batchId" TEXT NOT NULL REFERENCES "migration_batches"("id"),
  "recordType" TEXT NOT NULL,
  "status" "MigrationStatus" NOT NULL,
  "sourceRef" JSONB NOT NULL,
  "candidateData" JSONB NOT NULL,
  "conflictNotes" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "resolution" TEXT
);

CREATE TABLE "migration_source_refs" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "personId" TEXT UNIQUE REFERENCES "people"("id"),
  "bacentaId" TEXT UNIQUE REFERENCES "bacentas"("id"),
  "worksheet" TEXT NOT NULL,
  "rowNumber" INTEGER NOT NULL
);
