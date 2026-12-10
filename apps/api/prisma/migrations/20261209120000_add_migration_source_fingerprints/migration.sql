-- Nullable for backward compatibility: existing rows cannot be reliably
-- assigned a workbook identity from worksheet and row number alone.
ALTER TABLE "migration_batches"
ADD COLUMN "sourceFingerprint" TEXT;

ALTER TABLE "migration_source_refs"
ADD COLUMN "sourceFingerprint" TEXT;
