import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MigrationPage from '../app/(admin)/admin/migration/page';
import { ApiError, migrationApi } from '../lib/api-client';

jest.mock('@/lib/auth-context', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('@/lib/api-client', () => ({
  ApiError: class ApiError extends Error { constructor(public status: number, message: string) { super(message); } },
  migrationApi: {
    listBatches: jest.fn(), startDryRun: jest.fn(), uploadWorkbook: jest.fn(), getBatch: jest.fn(), listItems: jest.fn(),
    resolveItem: jest.fn(), approveImport: jest.fn(),
  },
}));

const api = migrationApi as jest.Mocked<typeof migrationApi>;
const item = {
  id: 'item-1', batchId: 'batch-1', recordType: 'PERSON' as const, status: 'NEEDS_REVIEW',
  sourceRef: { worksheet: 'Governor A', rowNumber: 8, recordKey: 'Governor A:8' },
  candidateData: { source: { worksheet: 'Governor A', rowNumber: 8 }, fullNameNormalized: 'Ama Example', stfCodeRaw: 'STF-00008', issues: [{ code: 'MISSING_FULL_NAME', detail: 'Name is required.' }], statusReasons: ['Manual review required'] },
  conflictNotes: null, resolution: null, reviewedById: null, reviewedAt: null,
};
const batch = {
  id: 'batch-1', sourceFile: 'C:\\migration\\records.xlsx', status: 'AWAITING_REVIEW',
  startedAt: '2026-12-01T10:00:00.000Z', completedAt: null,
  countsByStatus: { NEEDS_REVIEW: 1 }, eligibleForImportCount: 0, totalItems: 1,
  personCount: 1, finalDispositionCount: 0, rejectedCount: 0, mergedCount: 0,
};

function pageResponse(rows = [item], total = rows.length, page = 1, pageSize = 100, totalPages = Math.ceil(total / pageSize)) {
  return { items: rows, total, page, pageSize, totalPages };
}

function pageItems(start: number, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    ...item,
    id: `item-${start + index}`,
    sourceRef: { ...item.sourceRef, recordKey: `Governor A:${start + index}` },
    candidateData: { ...item.candidateData, fullNameNormalized: `Person ${start + index}` },
  }));
}

function mockLargeBatchPages(total = 105) {
  api.listItems.mockImplementation(async (_token, _batchId, query = {}) => {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 100;
    const start = (page - 1) * pageSize + 1;
    return pageResponse(pageItems(start, Math.max(0, Math.min(pageSize, total - start + 1))), total, page, pageSize, Math.ceil(total / pageSize));
  });
}

function setup() {
  api.listBatches.mockResolvedValue([batch]);
  api.getBatch.mockResolvedValue(batch);
  api.listItems.mockResolvedValue(pageResponse());
}

describe('Super Admin migration page', () => {
  beforeEach(() => { jest.resetAllMocks(); window.confirm = jest.fn(() => true); });

  it('lists and loads existing batch details and review items', async () => {
    setup();
    render(<MigrationPage />);
    expect(await screen.findByText('Batch details')).toBeInTheDocument();
    expect(screen.getAllByText('Ama Example').length).toBeGreaterThan(0);
    expect(screen.getByText('Validation errors')).toBeInTheDocument();
    expect(api.getBatch).toHaveBeenCalledWith('token', 'batch-1');
    expect(api.listItems).toHaveBeenCalledWith('token', 'batch-1', { page: 1, pageSize: 100 });
    expect(api.listItems).toHaveBeenCalledTimes(1);
  });

  it('shows an empty state when there are no batches', async () => {
    api.listBatches.mockResolvedValue([]);
    render(<MigrationPage />);
    expect(await screen.findByText('No migration batches yet')).toBeInTheDocument();
  });

  it('shows an empty filtered result with accurate zero counts and disabled navigation', async () => {
    api.listBatches.mockResolvedValue([batch]);
    api.getBatch.mockResolvedValue(batch);
    api.listItems.mockResolvedValue(pageResponse([], 0, 1, 100, 0));
    render(<MigrationPage />);
    expect(await screen.findByText('No review items match these filters.')).toBeInTheDocument();
    expect(screen.getByText('0 matching records')).toBeInTheDocument();
    expect(screen.getByText(/Page 0 of 0/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it('shows API and permission failures', async () => {
    api.listBatches.mockRejectedValue(new ApiError(403, 'Forbidden'));
    render(<MigrationPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('does not have permission');
  });

  it('shows item loading errors and clears stale page rows', async () => {
    setup();
    api.listItems.mockResolvedValueOnce(pageResponse(pageItems(1, 100), 105, 1, 100, 2));
    api.listItems.mockRejectedValueOnce(new ApiError(500, 'Page request failed'));
    render(<MigrationPage />);
    await screen.findAllByText('Person 1');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Page request failed');
    expect(screen.queryByText('Person 1')).not.toBeInTheDocument();
  }, 20000);

  it('navigates across server pages, shows the total count, and disables controls at both boundaries', async () => {
    setup();
    api.listItems.mockResolvedValueOnce(pageResponse(pageItems(1, 100), 105, 1, 100, 2));
    api.listItems.mockResolvedValueOnce(pageResponse(pageItems(101, 5), 105, 2, 100, 2));
    api.listItems.mockResolvedValueOnce(pageResponse(pageItems(1, 100), 105, 1, 100, 2));
    render(<MigrationPage />);

    await screen.findAllByText('Person 1');
    expect(screen.getByText('Showing 1–100 of 105 matching records')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await screen.findAllByText('Person 105');
    expect(screen.getByText('Page 2 of 2 · 105 matching records')).toBeInTheDocument();
    expect(screen.getByText('Showing 101–105 of 105 matching records')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    await screen.findAllByText('Person 1');
    expect(api.listItems).toHaveBeenNthCalledWith(2, 'token', 'batch-1', { page: 2, pageSize: 100 });
    expect(api.listItems).toHaveBeenNthCalledWith(3, 'token', 'batch-1', { page: 1, pageSize: 100 });
  }, 20000);

  it('resets to page one when filters change and retains the other filters', async () => {
    setup();
    mockLargeBatchPages();
    render(<MigrationPage />);
    await screen.findAllByText('Person 1');
    fireEvent.change(screen.getByLabelText('Filter by resolution'), { target: { value: 'unresolved' } });
    await waitFor(() => expect(api.listItems).toHaveBeenLastCalledWith('token', 'batch-1', { resolution: 'unresolved', page: 1, pageSize: 100 }));
    await screen.findByText(/Showing 1.*100 of 105 matching records/);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(api.listItems).toHaveBeenLastCalledWith('token', 'batch-1', { resolution: 'unresolved', page: 2, pageSize: 100 }));
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'NEEDS_REVIEW' } });
    await waitFor(() => expect(api.listItems).toHaveBeenLastCalledWith('token', 'batch-1', { status: 'NEEDS_REVIEW', resolution: 'unresolved', page: 1, pageSize: 100 }));
  }, 20000);

  it('resets pagination when the batch changes and preserves the resolution filter', async () => {
    const secondBatch = { ...batch, id: 'batch-2', sourceFile: 'C:\\migration\\second.xlsx' };
    api.listBatches.mockResolvedValue([batch, secondBatch]);
    api.getBatch.mockImplementation(async (_token, id) => id === 'batch-2' ? { ...batch, ...secondBatch } : batch);
    mockLargeBatchPages();
    render(<MigrationPage />);
    await screen.findAllByText('Person 1');
    fireEvent.change(screen.getByLabelText('Filter by resolution'), { target: { value: 'unresolved' } });
    await waitFor(() => expect(api.listItems).toHaveBeenLastCalledWith('token', 'batch-1', { resolution: 'unresolved', page: 1, pageSize: 100 }));
    await screen.findByText(/Showing 1.*100 of 105 matching records/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /Next page/ }));
    await waitFor(() => expect(api.listItems).toHaveBeenLastCalledWith('token', 'batch-1', { resolution: 'unresolved', page: 2, pageSize: 100 }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /second.xlsx/ }));
    await waitFor(() => expect(api.listItems).toHaveBeenLastCalledWith('token', 'batch-2', { resolution: 'unresolved', page: 1, pageSize: 100 }));
  }, 20000);

  it('resets to page one when page size changes and requests the new size from the server', async () => {
    setup();
    mockLargeBatchPages();
    render(<MigrationPage />);
    await screen.findAllByText('Person 1');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await screen.findByText('Page 2 of 2 · 105 matching records');
    fireEvent.change(screen.getByLabelText('Items per page'), { target: { value: '25' } });
    await waitFor(() => expect(api.listItems).toHaveBeenLastCalledWith('token', 'batch-1', { page: 1, pageSize: 25 }));
  }, 20000);

  it('recovers to the last valid page when the result set shrinks between requests', async () => {
    api.listBatches.mockResolvedValue([batch]);
    api.getBatch.mockResolvedValue(batch);
    api.listItems
      .mockResolvedValueOnce(pageResponse(pageItems(1, 100), 105, 1, 100, 2))
      .mockResolvedValueOnce(pageResponse([], 1, 2, 100, 1))
      .mockResolvedValueOnce(pageResponse([item], 1, 1, 100, 1));
    render(<MigrationPage />);
    await screen.findAllByText('Person 1');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await screen.findByText('Page 1 of 1 · 1 matching records');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(api.listItems).toHaveBeenLastCalledWith('token', 'batch-1', { page: 1, pageSize: 100 });
  }, 20000);

  it('uploads a selected workbook, displays its report, and selects the returned batch', async () => {
    setup();
    api.uploadWorkbook.mockResolvedValue({ batchId: 'batch-1', report: { sourceFile: 'records.xlsx', generatedAt: '2026-12-01T10:00:00Z', totalRecordsDiscovered: 1, countsByStatus: { NEEDS_REVIEW: 1 }, dataConflicts: [], generatedIds: [] } });
    render(<MigrationPage />);
    await screen.findAllByText('Ama Example');
    fireEvent.change(screen.getByLabelText(/Excel workbook/), { target: { files: [new File(['synthetic'], 'records.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload and validate' }));
    expect(await screen.findByText(/Dry-run completed/)).toBeInTheDocument();
    expect(screen.getByText('Latest dry-run report')).toBeInTheDocument();
    expect(api.uploadWorkbook).toHaveBeenCalledWith('token', expect.objectContaining({ name: 'records.xlsx' }), expect.any(AbortSignal), expect.any(Function));
  });

  it('rejects unsupported and oversized workbooks in the browser before upload', async () => {
    setup();
    render(<MigrationPage />);
    const input = screen.getByLabelText(/Excel workbook/);
    fireEvent.change(input, { target: { files: [new File(['synthetic'], 'records.xls')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('.xlsx extension');
    expect(api.uploadWorkbook).not.toHaveBeenCalled();
  });

  it('rejects an oversized workbook before upload', async () => {
    setup();
    render(<MigrationPage />);
    fireEvent.change(screen.getByLabelText(/Excel workbook/), { target: { files: [new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.xlsx')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('10 MiB upload limit');
    expect(api.uploadWorkbook).not.toHaveBeenCalled();
  });

  it('resolves a review item with notes and refreshes batch state', async () => {
    setup(); api.resolveItem.mockResolvedValue({ ...item, resolution: 'APPROVE' });
    render(<MigrationPage />);
    await screen.findAllByText('Ama Example');
    fireEvent.change(screen.getByLabelText('Review notes'), { target: { value: 'Verified against source.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve record' }));
    await waitFor(() => expect(api.resolveItem).toHaveBeenCalledWith('token', 'batch-1', 'item-1', { resolution: 'APPROVE', notes: 'Verified against source.' }));
  });

  it('represents MERGE with an explicit canonical target record', async () => {
    const target = {
      ...item,
      id: 'item-2',
      sourceRef: { worksheet: 'Governor A', rowNumber: 9, recordKey: 'Governor A:9' },
      candidateData: { ...item.candidateData, fullNameNormalized: 'Ama Canonical' },
    };
    api.listBatches.mockResolvedValue([batch]);
    api.getBatch.mockResolvedValue(batch);
    api.listItems.mockResolvedValue(pageResponse([item, target], 2));
    api.resolveItem.mockResolvedValue({ ...item, resolution: 'MERGE:Governor A:9' });
    render(<MigrationPage />);
    await screen.findAllByText('Ama Example');
    fireEvent.change(screen.getByLabelText('Canonical merge target'), { target: { value: 'Governor A:9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Merge into selected record' }));
    await waitFor(() => expect(api.resolveItem).toHaveBeenCalledWith(
      'token',
      'batch-1',
      'item-1',
      { resolution: 'MERGE', mergeIntoRecordKey: 'Governor A:9' },
    ));
  });

  it('requires explicit confirmation before import and reports success', async () => {
    setup(); api.getBatch.mockResolvedValue({ ...batch, eligibleForImportCount: 1 });
    api.approveImport.mockResolvedValue({ createdCount: 1, skippedExistingCount: 0, skippedCount: 0, eligibleCount: 1, rejectedCount: 0, mergedCount: 0, invalidCount: 0, identityConflictCount: 0, unresolvedCount: 0, completed: true, batchStatus: 'IMPORTED', invalidItems: [], pendingItems: [] });
    render(<MigrationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve import' }));
    await waitFor(() => expect(window.confirm).toHaveBeenCalled());
    expect(await screen.findByRole('status')).toHaveTextContent('Import complete: 1 created');
    expect(screen.getByRole('status')).toHaveTextContent('Batch status: IMPORTED');
  });

  it('reports partial import counts and actionable invalid-record reasons without claiming completion', async () => {
    setup(); api.getBatch.mockResolvedValue({ ...batch, eligibleForImportCount: 3 });
    api.approveImport.mockResolvedValue({
      createdCount: 1, skippedExistingCount: 1, skippedCount: 3, eligibleCount: 3,
      rejectedCount: 1, mergedCount: 1, invalidCount: 1, identityConflictCount: 0, unresolvedCount: 2,
      completed: false, batchStatus: 'AWAITING_REVIEW',
      invalidItems: [{ itemId: 'item-1', recordKey: 'Governor A:8', reasons: ['A valid STF-##### code is required.'] }],
      pendingItems: [],
    });
    render(<MigrationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve import' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Import incomplete: 1 created, 1 already existed, 1 rejected, 1 merged, 1 invalid (included in 2 unresolved)');
    expect(status).toHaveTextContent('Batch remains AWAITING_REVIEW');
    expect(status).not.toHaveTextContent('Import complete');
    expect(await screen.findByRole('region', { name: 'Import issues' })).toHaveTextContent('Governor A:8');
    expect(screen.getByRole('region', { name: 'Import issues' })).toHaveTextContent('A valid STF-##### code is required.');
  });

  it('reloads the batch after an import request returns an ambiguous error', async () => {
    setup(); api.getBatch.mockResolvedValue({ ...batch, eligibleForImportCount: 1 });
    api.approveImport.mockRejectedValue(new Error('Database transaction failed.'));
    render(<MigrationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve import' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Import outcome unclear');
    expect(screen.getByRole('status')).toHaveTextContent('latest batch status is AWAITING_REVIEW');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reports the reloaded status when an import may have committed before the response was lost', async () => {
    setup();
    api.getBatch.mockResolvedValueOnce({ ...batch, eligibleForImportCount: 1 }).mockResolvedValueOnce({ ...batch, status: 'IMPORTED' });
    api.approveImport.mockRejectedValue(new Error('The connection closed before a response arrived.'));
    render(<MigrationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve import' }));
    expect(await screen.findByRole('status')).toHaveTextContent('latest batch status is IMPORTED');
    expect(screen.getByRole('status')).toHaveTextContent('Review the batch before retrying');
    expect(screen.getByRole('status')).not.toHaveTextContent('Import complete');
  });

  it('reports a definite client error without labeling it as an ambiguous network outcome', async () => {
    setup(); api.getBatch.mockResolvedValue({ ...batch, eligibleForImportCount: 1 });
    api.approveImport.mockRejectedValue(new ApiError(409, 'This batch has already been imported.'));
    render(<MigrationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve import' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Import was rejected by the server');
    expect(screen.getByRole('alert')).toHaveTextContent('This batch has already been imported.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('allows finalizing a fully rejected batch when no person is eligible', async () => {
    const finalizedBatch = { ...batch, eligibleForImportCount: 0, personCount: 2, finalDispositionCount: 2, rejectedCount: 2 };
    setup(); api.getBatch.mockResolvedValue(finalizedBatch);
    api.approveImport.mockResolvedValue({ createdCount: 0, skippedExistingCount: 0, skippedCount: 2, eligibleCount: 0, rejectedCount: 2, mergedCount: 0, invalidCount: 0, identityConflictCount: 0, unresolvedCount: 0, completed: true, batchStatus: 'IMPORTED', invalidItems: [], pendingItems: [] });
    render(<MigrationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Finalize batch' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('No person records are currently eligible'));
    expect(await screen.findByRole('status')).toHaveTextContent('Import complete: 0 created');
    expect(screen.getByRole('status')).toHaveTextContent('2 rejected');
    expect(api.approveImport).toHaveBeenCalledWith('token', 'batch-1');
  });

  it('does not submit import when confirmation is declined', async () => {
    setup(); api.getBatch.mockResolvedValue({ ...batch, eligibleForImportCount: 1 }); window.confirm = jest.fn(() => false);
    render(<MigrationPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve import' }));
    await waitFor(() => expect(window.confirm).toHaveBeenCalled());
    expect(api.approveImport).not.toHaveBeenCalled();
  });
});
