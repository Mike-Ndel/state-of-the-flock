const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

interface RequestOptions extends RequestInit {
  accessToken?: string;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { accessToken, headers, ...rest } = options;

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(res.status, body.message ?? 'Request failed.');
  }

  return res.json();
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  mustChangePassword: boolean;
}

export interface UserProfile {
  userId: string;
  email: string | null;
  phone: string | null;
  roleName: 'SUPER_ADMIN' | 'OVERSEER' | 'GOVERNOR' | 'LEADER' | 'MINISTRY_LEADER';
  mustChangePassword: boolean;
  governor: { id: string; displayName: string; area: { name: string }; service: { name: string }; bacentas: { id: string; name: string }[] } | null;
  area: { id: string; name: string } | null;
  bacenta: { id: string; name: string; governor: { id: string; displayName: string } } | null;
}

export const authApi = {
  login: (identifier: string, password: string) =>
    request<LoginResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) }),
  changePassword: (accessToken: string, currentPassword: string, newPassword: string) =>
    request<{ success: boolean }>('/auth/change-password', { method: 'POST', accessToken, body: JSON.stringify({ currentPassword, newPassword }) }),
  logout: (refreshToken: string) =>
    request<{ success: boolean }>('/auth/logout', { method: 'POST', headers: { 'x-refresh-token': refreshToken } }),
  me: (accessToken: string) => request<UserProfile>('/auth/me', { accessToken }),
};

export interface DashboardSummary {
  sundayDate: string;
  totalMembers: number;
  firstTimerCount: number;
  presentCount: number;
  absentCount: number;
  attendancePercent: number | null;
  submissionStatus: 'NOT_OPENED' | 'OPEN' | 'SUBMITTED' | 'REVIEWED' | 'MIXED';
  pendingFollowUps: number;
  bacentaSubmissionSummary?: { totalBacentas: number; submittedOrReviewedBacentas: number; pendingSubmissionsCount: number };
  openSessionIds: string[];
  submittedSessionIds: string[];
}

export const dashboardApi = {
  getSummary: (accessToken: string) => request<DashboardSummary>('/dashboard/summary', { accessToken }),
};

export interface Person {
  id: string;
  stfCode: string;
  fullName: string;
  phone: string | null;
  isFirstTimer: boolean;
  bacentaId: string;
  bacenta?: { id: string; name: string; governor: { id: string; displayName: string } };
}

export const peopleApi = {
  list: (accessToken: string, search?: string, bacentaId?: string, isFirstTimer?: boolean) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (bacentaId) params.set('bacentaId', bacentaId);
    if (isFirstTimer !== undefined) params.set('isFirstTimer', String(isFirstTimer));
    const qs = params.toString();
    return request<Person[]>(`/people${qs ? `?${qs}` : ''}`, { accessToken });
  },
  get: (accessToken: string, id: string) => request<Person>(`/people/${id}`, { accessToken }),
  create: (accessToken: string, dto: { fullName: string; phone?: string; isFirstTimer?: boolean; bacentaId: string }) =>
    request<Person>('/people', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
};

export interface AttendanceSession {
  id: string;
  bacentaId: string;
  sundayDate: string;
  status: 'OPEN' | 'SUBMITTED' | 'REVIEWED' | 'LOCKED';
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  bacenta?: { id: string; name: string; governor: { id: string; displayName: string; areaId: string; area?: { name: string } } };
  records?: { id: string; personId: string; present: boolean; person: Person }[];
  presentCount?: number;
  absentCount?: number;
  totalMarked?: number;
}

export const attendanceApi = {
  openSession: (accessToken: string, bacentaId: string, sundayDate: string) =>
    request<AttendanceSession>('/attendance-sessions', { method: 'POST', accessToken, body: JSON.stringify({ bacentaId, sundayDate }) }),
  list: (
    accessToken: string,
    filters: { status?: string; areaId?: string; governorId?: string; bacentaId?: string; dateFrom?: string; dateTo?: string } = {},
  ) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
    const qs = params.toString();
    return request<AttendanceSession[]>(`/attendance-sessions${qs ? `?${qs}` : ''}`, { accessToken });
  },
  get: (accessToken: string, id: string) => request<AttendanceSession>(`/attendance-sessions/${id}`, { accessToken }),
  recordMarks: (accessToken: string, sessionId: string, marks: { personId: string; present: boolean }[]) =>
    request<unknown>(`/attendance-sessions/${sessionId}/records`, { method: 'POST', accessToken, body: JSON.stringify({ marks }) }),
  submit: (accessToken: string, sessionId: string) =>
    request<AttendanceSession>(`/attendance-sessions/${sessionId}/submit`, { method: 'POST', accessToken }),
  review: (accessToken: string, sessionId: string, decision: 'APPROVE' | 'RETURN', reviewNotes?: string) =>
    request<AttendanceSession>(`/attendance-sessions/${sessionId}/review`, { method: 'POST', accessToken, body: JSON.stringify({ decision, reviewNotes }) }),
};

export interface FollowUp {
  id: string;
  personId: string;
  type: 'HOME_VISIT' | 'PHONE_CALL' | 'WHATSAPP' | 'COUNSELING' | 'OTHER';
  note: string | null;
  dueDate: string | null;
  status: 'OPEN' | 'DONE' | 'OVERDUE';
  person: Person;
}

export const followUpApi = {
  list: (accessToken: string, status?: string) => request<FollowUp[]>(`/follow-ups${status ? `?status=${status}` : ''}`, { accessToken }),
  listFiltered: (
    accessToken: string,
    filters: { status?: string; personId?: string; dueBefore?: string; dueAfter?: string; areaId?: string; governorId?: string; bacentaId?: string },
  ) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
    const qs = params.toString();
    return request<FollowUp[]>(`/follow-ups${qs ? `?${qs}` : ''}`, { accessToken });
  },
  create: (accessToken: string, dto: { personId: string; type: FollowUp['type']; note?: string; dueDate?: string }) =>
    request<FollowUp>('/follow-ups', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  complete: (accessToken: string, id: string, note?: string) =>
    request<FollowUp>(`/follow-ups/${id}/complete`, { method: 'POST', accessToken, body: JSON.stringify({ note }) }),
};

export interface Governor {
  id: string;
  displayName: string;
  areaId: string;
  serviceId: string;
  area?: { id: string; name: string };
  service?: { id: string; name: string };
}

export const governorsApi = {
  list: (accessToken: string) => request<Governor[]>('/governors', { accessToken }),
  get: (accessToken: string, id: string) => request<Governor>(`/governors/${id}`, { accessToken }),
  create: (accessToken: string, dto: { displayName: string; areaId: string; serviceId: string }) =>
    request<Governor>('/governors', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
};

export interface Bacenta {
  id: string;
  name: string;
  governorId: string;
  governor?: { id: string; displayName: string };
}

export const bacentasApi = {
  list: (accessToken: string) => request<Bacenta[]>('/bacentas', { accessToken }),
  get: (accessToken: string, id: string) => request<Bacenta>(`/bacentas/${id}`, { accessToken }),
  create: (accessToken: string, dto: { name: string; governorId: string }) =>
    request<Bacenta>('/bacentas', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
};

export interface Area {
  id: string;
  name: string;
}

export const areasApi = {
  list: (accessToken: string) => request<Area[]>('/areas', { accessToken }),
  create: (accessToken: string, dto: { name: string }) => request<Area>('/areas', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
};

export const servicesApi = {
  list: (accessToken: string) => request<{ id: string; name: string }[]>('/services', { accessToken }),
  create: (accessToken: string, dto: { name: string }) =>
    request<{ id: string; name: string }>('/services', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
};

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  user: { id: string; email: string | null; phone: string | null } | null;
}

export const auditApi = {
  list: (accessToken: string, filters: { action?: string; entityType?: string; userId?: string; dateFrom?: string; dateTo?: string } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
    const qs = params.toString();
    return request<AuditLogEntry[]>(`/audit-logs${qs ? `?${qs}` : ''}`, { accessToken });
  },
  filterOptions: (accessToken: string) => request<{ actions: string[]; entityTypes: string[] }>('/audit-logs/filter-options', { accessToken }),
};

export interface MigrationBatchSummary {
  id: string;
  sourceFile: string;
  status: string;
  startedAt: string;
  completedAt: string | null;
  countsByStatus: Record<string, number>;
  eligibleForImportCount: number;
  totalItems: number;
}

export interface MigrationReviewItem {
  id: string;
  batchId: string;
  recordType: 'PERSON' | 'BACENTA_PAIR';
  status: string;
  sourceRef: Record<string, unknown>;
  candidateData: Record<string, unknown>;
  conflictNotes: string | null;
  resolution: string | null;
  reviewedById: string | null;
  reviewedAt: string | null;
}

export const migrationApi = {
  listBatches: (accessToken: string) => request<MigrationBatchSummary[]>('/migration/batches', { accessToken }),
  startDryRun: (accessToken: string, sourceFilePath?: string) =>
    request<{ batchId: string; report: unknown }>('/migration/batches', { method: 'POST', accessToken, body: JSON.stringify({ sourceFilePath }) }),
  getBatch: (accessToken: string, batchId: string) => request<MigrationBatchSummary>(`/migration/batches/${batchId}`, { accessToken }),
  listItems: (accessToken: string, batchId: string, filters: { status?: string; recordType?: string; resolution?: string } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
    const qs = params.toString();
    return request<MigrationReviewItem[]>(`/migration/batches/${batchId}/items${qs ? `?${qs}` : ''}`, { accessToken });
  },
  resolveItem: (accessToken: string, batchId: string, itemId: string, dto: { resolution: 'APPROVE' | 'REJECT' | 'KEEP_SEPARATE' | 'MERGE'; mergeIntoRecordKey?: string; notes?: string }) =>
    request<MigrationReviewItem>(`/migration/batches/${batchId}/items/${itemId}/resolve`, { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  approveImport: (accessToken: string, batchId: string) =>
    request<{ createdCount: number; skippedExistingCount: number; eligibleCount: number }>(`/migration/batches/${batchId}/approve-import`, { method: 'POST', accessToken }),
};

export interface ProvisionedUser {
  user: { id: string; email: string | null; phone: string | null; role: string };
  temporaryPassword: string;
}

export const usersApi = {
  create: (
    accessToken: string,
    dto: { email?: string; phone?: string; roleName: 'SUPER_ADMIN' | 'OVERSEER' | 'GOVERNOR' | 'LEADER'; governorId?: string; areaId?: string; bacentaId?: string },
  ) => request<ProvisionedUser>('/users', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  deactivate: (accessToken: string, id: string) => request<{ success: boolean }>(`/users/${id}/deactivate`, { method: 'POST', accessToken }),
};
