-- Nullable columns preserve all existing follow-up rows and allow unassigned legacy records.
ALTER TABLE "follow_ups"
  ADD COLUMN "assignedToId" TEXT,
  ADD COLUMN "completionNote" TEXT;

CREATE INDEX "follow_ups_assignedToId_idx" ON "follow_ups"("assignedToId");

ALTER TABLE "follow_ups"
  ADD CONSTRAINT "follow_ups_assignedToId_fkey"
  FOREIGN KEY ("assignedToId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
