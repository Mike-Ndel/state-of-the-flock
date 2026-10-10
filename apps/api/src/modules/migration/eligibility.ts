import { MigrationStatus } from '@stf/migration-pipeline';
import { ResolutionAction } from './dto/resolve-review-item.dto';

/**
 * The single source of truth for "is this record allowed to be imported."
 * Extracted as a pure function so it can be tested exhaustively without a
 * database, and so the service and the frontend's "eligible count" preview
 * can never drift apart from what actually gets imported.
 */
export function isImportEligible(item: { status: MigrationStatus; resolution: string | null }): boolean {
  if (item.resolution === 'REJECT' || item.resolution === 'MERGE') {
    return false;
  }
  if (item.resolution === 'APPROVE' || item.resolution === 'KEEP_SEPARATE') {
    return true;
  }
  return item.status === 'MIGRATION_READY' || item.status === 'CONFIRMED';
}

export function isKnownResolutionAction(value: string): value is ResolutionAction {
  return ['APPROVE', 'REJECT', 'KEEP_SEPARATE', 'MERGE'].includes(value);
}
