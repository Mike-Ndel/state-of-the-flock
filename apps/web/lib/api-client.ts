const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

interface RequestOptions extends RequestInit {
  accessToken?: string;
  skipRefresh?: boolean;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const SESSION_EXPIRED_EVENT = 'stf:session-expired';
const TOKENS_UPDATED_EVENT = 'stf:tokens-updated';
let refreshInFlight: Promise<string> | null = null;
let accessTokenInMemory: string | null = null;
let csrfTokenInMemory: string | null = null;

export function getAccessToken(): string | null {
  return accessTokenInMemory;
}

export function setAccessToken(token: string | null): void {
  accessTokenInMemory = token;
}

export function clearAuthTokens(): void {
  accessTokenInMemory = null;
  csrfTokenInMemory = null;
}

function emitSessionExpired() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

function emitTokensUpdated() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TOKENS_UPDATED_EVENT));
}

async function rawRequest(path: string, options: RequestOptions = {}, tokenOverride?: string) {
  const { accessToken, skipRefresh: _skipRefresh, headers, ...rest } = options;
  const token = tokenOverride ?? accessToken;
  const isMultipart = typeof FormData !== 'undefined' && rest.body instanceof FormData;
  return fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    credentials: 'include',
    headers: {
      ...(!isMultipart ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });
}

async function refreshAccessToken(): Promise<string> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    if (!csrfTokenInMemory) {
      const csrfResponse = await rawRequest('/auth/csrf', { method: 'GET', skipRefresh: true });
      if (!csrfResponse.ok) throw new ApiError(csrfResponse.status, 'Could not initialize a secure session.');
      const csrfResult = await csrfResponse.json() as { csrfToken?: string };
      if (!csrfResult.csrfToken) throw new ApiError(502, 'CSRF initialization returned an invalid response.');
      csrfTokenInMemory = csrfResult.csrfToken;
    }

    const response = await rawRequest('/auth/refresh', {
      method: 'POST',
      headers: { 'x-csrf-token': csrfTokenInMemory },
      skipRefresh: true,
    });
    if (!response.ok) {
      if (response.status === 401) {
        clearAuthTokens();
        emitSessionExpired();
      }
      throw new ApiError(response.status, response.status === 401 ? 'Session expired. Please sign in again.' : 'Token renewal failed.');
    }

    const result = (await response.json()) as { accessToken?: string };
    if (!result.accessToken) {
      throw new ApiError(502, 'Token renewal returned an invalid response.');
    }
    accessTokenInMemory = result.accessToken;
    emitTokensUpdated();
    return result.accessToken;
  })();

  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

async function requestResponse(path: string, options: RequestOptions = {}): Promise<Response> {
  const res = await rawRequest(path, options);

  if (res.status === 401 && options.accessToken && !options.skipRefresh && path !== '/auth/refresh') {
    // A concurrent request may still carry the old React state token after the
    // first request has already refreshed it. Reuse the stored newer token.
    const storedToken = getAccessToken();
    const currentToken = storedToken && storedToken !== options.accessToken
      ? storedToken
      : await refreshAccessToken();
    const retry = await rawRequest(path, options, currentToken);
    if (retry.status === 401) {
      clearAuthTokens();
      emitSessionExpired();
    }
    return retry;
  }

  return res;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return parseResponse<T>(await requestResponse(path, options));
}

async function requestText(path: string, options: RequestOptions = {}): Promise<string> {
  const res = await requestResponse(path, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(res.status, body.message ?? 'Request failed.');
  }
  return res.text();
}

function uploadMultipart<T>(path: string, body: FormData, accessToken: string, signal?: AbortSignal, onProgress?: (percent: number) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let xhr: XMLHttpRequest | null = null;
    let settled = false;
    const cleanup = () => signal?.removeEventListener('abort', abortRequest);
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const abortRequest = () => {
      xhr?.abort();
      fail(new DOMException('Upload cancelled.', 'AbortError'));
    };
    if (signal?.aborted) {
      fail(new DOMException('Upload cancelled.', 'AbortError'));
      return;
    }
    signal?.addEventListener('abort', abortRequest, { once: true });

    const send = (token: string, allowRefresh: boolean) => {
      xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE_URL}${path}`);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) onProgress?.(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      };
      xhr.onload = async () => {
        if (xhr?.status === 401 && allowRefresh) {
          try {
            const latestToken = getAccessToken();
            const refreshedToken = latestToken && latestToken !== token ? latestToken : await refreshAccessToken();
            if (!settled) send(refreshedToken, false);
          } catch (error) { fail(error); }
          return;
        }
        if (!xhr || settled) return;
        if (xhr.status < 200 || xhr.status >= 300) {
          let message = xhr.statusText || 'Request failed.';
          try { message = JSON.parse(xhr.responseText)?.message ?? message; } catch { /* retain HTTP status text */ }
          fail(new ApiError(xhr.status, Array.isArray(message) ? message.join(', ') : String(message)));
          return;
        }
        try {
          const result = JSON.parse(xhr.responseText) as T;
          settled = true;
          cleanup();
          resolve(result);
        } catch {
          fail(new ApiError(502, 'Upload returned an invalid response.'));
        }
      };
      xhr.onerror = () => fail(new ApiError(0, 'Network error while uploading the workbook.'));
      xhr.onabort = () => fail(new DOMException('Upload cancelled.', 'AbortError'));
      xhr.send(body);
    };

    send(accessToken, true);
  });
}

async function parseResponse<T>(res: Response): Promise<T> {

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(res.status, body.message ?? 'Request failed.');
  }

  return res.json();
}

export interface LoginResponse {
  accessToken: string;
  /** Present only for explicit non-browser/mobile clients. Browser auth uses an HttpOnly cookie. */
  refreshToken?: string;
  csrfToken?: string;
  mustChangePassword: boolean;
}

export interface UserProfile {
  userId: string;
  email: string | null;
  phone: string | null;
  roleName: 'SUPER_ADMIN' | 'OVERSEER' | 'GOVERNOR' | 'LEADER' | 'MINISTRY_LEADER';
  permissions?: string[];
  mustChangePassword: boolean;
  governor: { id: string; displayName: string; area: { name: string }; service: { name: string }; bacentas: { id: string; name: string }[] } | null;
  area: { id: string; name: string } | null;
  bacenta: { id: string; name: string; governor: { id: string; displayName: string } } | null;
}

export const authApi = {
  login: async (identifier: string, password: string) => {
    const result = await request<LoginResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) });
    setAccessToken(result.accessToken);
    csrfTokenInMemory = result.csrfToken ?? null;
    return result;
  },
  restoreSession: () => refreshAccessToken(),
  changePassword: (accessToken: string, currentPassword: string, newPassword: string) =>
    request<{ success: boolean }>('/auth/change-password', { method: 'POST', accessToken, body: JSON.stringify({ currentPassword, newPassword }) }),
  logout: async (legacyMobileRefreshToken?: string) => {
    let csrf = csrfTokenInMemory;
    if (!csrf) {
      const response = await rawRequest('/auth/csrf', { method: 'GET', skipRefresh: true });
      if (response.ok) {
        const result = await response.json() as { csrfToken?: string };
        csrf = result.csrfToken ?? null;
      }
    }
    const result = await request<{ success: boolean }>('/auth/logout', {
      method: 'POST',
      skipRefresh: true,
      headers: {
        ...(csrf ? { 'x-csrf-token': csrf } : {}),
        ...(legacyMobileRefreshToken ? { 'x-refresh-token': legacyMobileRefreshToken } : {}),
      },
    });
    clearAuthTokens();
    return result;
  },
  me: (accessToken: string) => request<UserProfile>('/auth/me', { accessToken }),
};

export const authSessionEvents = {
  expired: SESSION_EXPIRED_EVENT,
  tokensUpdated: TOKENS_UPDATED_EVENT,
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

export interface AdminDashboardSummary {
  reportingTimeZone: 'Africa/Douala';
  period: { weekStart: string; weekEnd: string };
  kpis: {
    totalMembers: number;
    totalMembersNote: string;
    attendancePresentRecords: number;
    attendanceMarkedRecords: number;
    firstTimersRegistered: number;
    firstTimersNote: string;
    explicitlyAbsentRecords: number;
    growthPercentage: null;
    growthUnavailableReason: string;
    pendingReports: number;
    sessionCounts: { OPEN: number; SUBMITTED: number; REVIEWED: number; LOCKED: number; CANCELLED: number };
    pendingReportsNote: string;
  };
  attendanceTrend: {
    granularity: 'weekly' | 'monthly';
    points: { periodStart: string; presentCount: number; absentCount: number }[];
    expectedSeriesAvailable: false;
    expectedSeriesUnavailableReason: string;
  };
  areaDistribution: { name: string; presentCount: number; sharePercent: number }[];
  serviceDistribution: { name: string; presentCount: number }[];
  monthlyRegistrations: { month: string; count: number }[];
  memberClassification: { available: false; reason: string };
  bacentaSubmissions: {
    id: string;
    sundayDate: string;
    status: 'OPEN' | 'SUBMITTED' | 'REVIEWED' | 'LOCKED' | 'CANCELLED';
    markedCount: number;
    bacentaName: string;
    governorName: string;
    areaName: string;
    serviceName: string;
  }[];
  submissionNote: string;
  recentActivity: { action: string; description: string; entityId: string; createdAt: string; actor: string }[];
  followUps: { needFollowUp: number; overdueVisits: number; upcomingCounselling: number; callRemindersToday: number };
}

export const dashboardApi = {
  getSummary: (accessToken: string) => request<DashboardSummary>('/dashboard/summary', { accessToken }),
  getAdminSummary: (accessToken: string, filters: { weekStart: string; trend: 'weekly' | 'monthly' }) => {
    const params = new URLSearchParams({ weekStart: filters.weekStart, trend: filters.trend });
    return request<AdminDashboardSummary>(`/dashboard/admin-summary?${params}`, { accessToken });
  },
};

export interface Person {
  id: string;
  stfCode: string;
  fullName: string;
  phone: string | null;
  isFirstTimer: boolean;
  bacentaId: string;
  createdAt?: string;
  bacenta?: {
    id: string;
    name: string;
    governor: {
      id: string;
      displayName: string;
      area?: { id: string; name: string };
      service?: { id: string; name: string };
    };
  };
  attendance?: { present: boolean; recordedAt: string; session: { sundayDate: string } }[];
  followUps?: {
    id: string;
    type: FollowUp['type'];
    status: FollowUp['status'];
    dueDate: string | null;
    completedAt: string | null;
    createdAt: string;
  }[];
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminPeopleDirectoryFilters {
  search?: string;
  isFirstTimer?: boolean;
  areaId?: string;
  governorId?: string;
  bacentaId?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: 'NEWEST' | 'OLDEST' | 'NAME_ASC' | 'NAME_DESC';
  page?: number;
  pageSize?: number;
}

export interface FirstTimerSummary {
  total: number;
  registeredInRange: number;
  withOutstandingFollowUps: number;
  withCompletedFollowUps: number;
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
  adminDirectory: (accessToken: string, filters: AdminPeopleDirectoryFilters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== '') params.set(key, String(value));
    });
    const qs = params.toString();
    return request<PaginatedResponse<Person>>(`/people/admin-directory${qs ? `?${qs}` : ''}`, { accessToken });
  },
  firstTimerSummary: (accessToken: string, filters: Pick<AdminPeopleDirectoryFilters, 'dateFrom' | 'dateTo' | 'areaId' | 'governorId' | 'bacentaId'>) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
    return request<FirstTimerSummary>(`/people/admin-directory/first-timers-summary?${params}`, { accessToken });
  },
  exportDirectory: (accessToken: string, filters: AdminPeopleDirectoryFilters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== '') params.set(key, String(value));
    });
    const qs = params.toString();
    return requestText(`/people/admin-directory/export${qs ? `?${qs}` : ''}`, { accessToken });
  },
  get: (accessToken: string, id: string) => request<Person>(`/people/${id}`, { accessToken }),
  create: (accessToken: string, dto: { fullName: string; phone?: string; isFirstTimer?: boolean; bacentaId: string }) =>
    request<Person>('/people', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  update: (accessToken: string, id: string, dto: {
    expected: { fullName: string; phone: string | null; isFirstTimer: boolean; bacentaId: string };
    fullName?: string; phone?: string | null; isFirstTimer?: boolean; bacentaId?: string;
  }) => request<Person>(`/people/${id}`, { method: 'PATCH', accessToken, body: JSON.stringify(dto) }),
};

export interface AttendanceSession {
  id: string;
  bacentaId: string;
  sundayDate: string;
  status: 'OPEN' | 'SUBMITTED' | 'REVIEWED' | 'LOCKED' | 'CANCELLED';
  submittedById?: string | null;
  submittedBy?: { id: string; email: string | null; phone: string | null } | null;
  submittedAt: string | null;
  reviewedById?: string | null;
  reviewedBy?: { id: string; email: string | null; phone: string | null } | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  cancelledById?: string | null;
  cancelledBy?: { id: string; email: string | null; phone: string | null } | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  bacenta?: {
    id: string;
    name: string;
    governor: {
      id: string;
      displayName: string;
      areaId: string;
      isActive?: boolean;
      area?: { id?: string; name: string; isActive?: boolean };
      service?: { id: string; name: string; isActive?: boolean };
    };
  };
  records?: { id: string; personId: string; present: boolean; person: Person }[];
  presentCount?: number;
  absentCount?: number;
  totalMarked?: number;
}

export interface AdminAttendanceDirectoryFilters {
  search?: string;
  status?: AttendanceSession['status'];
  areaId?: string;
  serviceId?: string;
  governorId?: string;
  bacentaId?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: 'NEWEST' | 'OLDEST';
  page?: number;
  pageSize?: number;
}

export interface AdminAttendanceSummary {
  totalSessions: number;
  openSessions: number;
  awaitingReview: number;
  reviewedSessions: number;
  cancelledSessions: number;
  presentCount: number;
  absentCount: number;
  totalMarked: number;
  attendanceRate: number;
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
  adminDirectory: (accessToken: string, filters: AdminAttendanceDirectoryFilters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== '') params.set(key, String(value));
    });
    const qs = params.toString();
    return request<PaginatedResponse<AttendanceSession>>(`/attendance-sessions/admin-directory${qs ? `?${qs}` : ''}`, { accessToken });
  },
  adminSummary: (accessToken: string, filters: Omit<AdminAttendanceDirectoryFilters, 'sort' | 'page' | 'pageSize'> = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== '') params.set(key, String(value));
    });
    const qs = params.toString();
    return request<AdminAttendanceSummary>(`/attendance-sessions/admin-directory/summary${qs ? `?${qs}` : ''}`, { accessToken });
  },
  get: (accessToken: string, id: string) => request<AttendanceSession>(`/attendance-sessions/${id}`, { accessToken }),
  recordMarks: (accessToken: string, sessionId: string, marks: { personId: string; present: boolean }[]) =>
    request<unknown>(`/attendance-sessions/${sessionId}/records`, { method: 'POST', accessToken, body: JSON.stringify({ marks }) }),
  submit: (accessToken: string, sessionId: string) =>
    request<AttendanceSession>(`/attendance-sessions/${sessionId}/submit`, { method: 'POST', accessToken }),
  cancel: (accessToken: string, sessionId: string, reason: string) =>
    request<AttendanceSession>(`/attendance-sessions/${sessionId}/cancel`, { method: 'POST', accessToken, body: JSON.stringify({ reason }) }),
  review: (accessToken: string, sessionId: string, decision: 'APPROVE' | 'RETURN', reviewNotes?: string) =>
    request<AttendanceSession>(`/attendance-sessions/${sessionId}/review`, { method: 'POST', accessToken, body: JSON.stringify({ decision, reviewNotes }) }),
};

export interface FollowUp {
  id: string;
  personId: string;
  type: 'HOME_VISIT' | 'PHONE_CALL' | 'WHATSAPP' | 'COUNSELING' | 'OTHER';
  note: string | null;
  completionNote: string | null;
  assignedToId: string | null;
  assignedTo: FollowUpRecordAssignee | null;
  dueDate: string | null;
  completedAt: string | null;
  status: 'OPEN' | 'DONE' | 'OVERDUE';
  person: Person;
}

export interface FollowUpAssignee {
  id: string;
  email: string | null;
  phone: string | null;
  role: string;
}

export interface FollowUpRecordAssignee extends Omit<FollowUpAssignee, 'role'> {
  role: { name: string };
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
  listAssignees: (accessToken: string, personId: string) =>
    request<FollowUpAssignee[]>(`/follow-ups/assignees?${new URLSearchParams({ personId })}`, { accessToken }),
  create: (accessToken: string, dto: { personId: string; type: FollowUp['type']; note?: string; dueDate?: string; assignedToId?: string }) =>
    request<FollowUp>('/follow-ups', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  update: (accessToken: string, id: string, dto: { type?: FollowUp['type']; note?: string | null; dueDate?: string | null; assignedToId?: string | null }) =>
    request<FollowUp>(`/follow-ups/${id}`, { method: 'PATCH', accessToken, body: JSON.stringify(dto) }),
  complete: (accessToken: string, id: string, completionNote?: string) =>
    request<FollowUp>(`/follow-ups/${id}/complete`, { method: 'POST', accessToken, body: JSON.stringify({ completionNote }) }),
};

export interface Governor {
  id: string;
  displayName: string;
  areaId: string;
  serviceId: string;
  isActive?: boolean;
  _count?: { bacentas: number; users: number };
  area?: { id: string; name: string; isActive?: boolean };
  service?: { id: string; name: string; isActive?: boolean };
}

export const governorsApi = {
  list: (accessToken: string) => request<Governor[]>('/governors', { accessToken }),
  get: (accessToken: string, id: string) => request<Governor>(`/governors/${id}`, { accessToken }),
  create: (accessToken: string, dto: { displayName: string; areaId: string; serviceId: string }) =>
    request<Governor>('/governors', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  update: (accessToken: string, id: string, dto: { displayName?: string; areaId?: string; serviceId?: string }) =>
    request<Governor>(`/governors/${id}`, { method: 'PATCH', accessToken, body: JSON.stringify(dto) }),
  deactivate: (accessToken: string, id: string) =>
    request<Governor>(`/governors/${id}/deactivate`, { method: 'POST', accessToken }),
};

export interface Bacenta {
  id: string;
  name: string;
  governorId: string;
  isActive?: boolean;
  _count?: { people: number; attendanceSessions: number };
  users?: { id: string }[];
  attendanceSessions?: {
    id: string;
    sundayDate: string;
    status: AttendanceSession['status'];
    _count?: { records: number };
  }[];
  people?: Person[];
  orgEventLinks?: { role: string; orgEvent: { id: string; eventType: string; description: string; occurredOn: string | null; createdAt: string } }[];
  governor?: {
    id: string;
    displayName: string;
    isActive?: boolean;
    area?: { id: string; name: string; isActive?: boolean };
    service?: { id: string; name: string; isActive?: boolean };
  };
}

export interface BacentaClosurePreview {
  id: string;
  name: string;
  isActive: boolean;
  attendanceSessions: { id: string; sundayDate: string; _count: { records: number } }[];
}

export const bacentasApi = {
  list: (accessToken: string) => request<Bacenta[]>('/bacentas', { accessToken }),
  adminDirectory: (accessToken: string) => request<Bacenta[]>('/bacentas/admin-directory', { accessToken }),
  get: (accessToken: string, id: string) => request<Bacenta>(`/bacentas/${id}`, { accessToken }),
  closurePreview: (accessToken: string, id: string) => request<BacentaClosurePreview>(`/bacentas/${id}/closure-preview`, { accessToken }),
  create: (accessToken: string, dto: { name: string; governorId: string }) =>
    request<Bacenta>('/bacentas', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  update: (accessToken: string, id: string, dto: { name?: string; governorId?: string; expectedName: string; expectedGovernorId: string }) =>
    request<Bacenta>(`/bacentas/${id}`, { method: 'PATCH', accessToken, body: JSON.stringify(dto) }),
  deactivate: (accessToken: string, id: string, dto?: {
    expectedOpenSessionIds?: string[];
    confirmOpenSessionCancellation?: boolean;
    cancellationReason?: string;
  }) => request<Bacenta>(`/bacentas/${id}/deactivate`, { method: 'POST', accessToken, body: JSON.stringify(dto ?? {}) }),
};

export interface Area {
  id: string;
  name: string;
  isActive?: boolean;
  _count?: { governors: number; users: number };
  governors?: {
    id: string;
    displayName: string;
    isActive: boolean;
    bacentas: (Bacenta & { _count?: { people: number; attendanceSessions: number } })[];
  }[];
  users?: { id: string; email: string | null; phone: string | null }[];
}

export const areasApi = {
  list: (accessToken: string) => request<Area[]>('/areas', { accessToken }),
  adminDirectory: (accessToken: string) => request<Area[]>('/areas/admin-directory', { accessToken }),
  create: (accessToken: string, dto: { name: string }) => request<Area>('/areas', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  update: (accessToken: string, id: string, dto: { name: string }) =>
    request<Area>(`/areas/${id}`, { method: 'PATCH', accessToken, body: JSON.stringify(dto) }),
  deactivate: (accessToken: string, id: string) =>
    request<Area>(`/areas/${id}/deactivate`, { method: 'POST', accessToken }),
  delete: (accessToken: string, id: string) =>
    request<Area>(`/areas/${id}`, { method: 'DELETE', accessToken }),
};

export interface ChurchService {
  id: string;
  name: string;
  isActive?: boolean;
  governors?: {
    id: string;
    displayName: string;
    isActive: boolean;
    area: { id: string; name: string };
    bacentas: (Bacenta & { _count?: { people: number; attendanceSessions: number } })[];
  }[];
}

export const servicesApi = {
  list: (accessToken: string) => request<ChurchService[]>('/services', { accessToken }),
  adminDirectory: (accessToken: string) => request<ChurchService[]>('/services/admin-directory', { accessToken }),
  create: (accessToken: string, dto: { name: string }) =>
    request<ChurchService>('/services', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  update: (accessToken: string, id: string, dto: { name: string }) =>
    request<ChurchService>(`/services/${id}`, { method: 'PATCH', accessToken, body: JSON.stringify(dto) }),
  deactivate: (accessToken: string, id: string) =>
    request<ChurchService>(`/services/${id}/deactivate`, { method: 'POST', accessToken }),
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

export interface AuditLogPage {
  items: AuditLogEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const auditApi = {
  list: (accessToken: string, filters: { action?: string; entityType?: string; userId?: string; dateFrom?: string; dateTo?: string; page?: number; pageSize?: number } = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') params.set(k, String(v)); });
    const qs = params.toString();
    return request<AuditLogPage>(`/audit-logs${qs ? `?${qs}` : ''}`, { accessToken });
  },
  filterOptions: (accessToken: string) => request<{ actions: string[]; entityTypes: string[] }>('/audit-logs/filter-options', { accessToken }),
};

export interface MigrationBatchSummary {
  id: string;
  sourceFile: string;
  status: string;
  startedAt: string;
  completedAt: string | null;
  countsByStatus?: Record<string, number>;
  eligibleForImportCount?: number;
  personCount?: number;
  finalDispositionCount?: number;
  rejectedCount?: number;
  mergedCount?: number;
  totalItems?: number;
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

export interface MigrationReviewPage {
  items: MigrationReviewItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface MigrationItemsQuery {
  status?: string;
  recordType?: string;
  resolution?: string;
  page?: number;
  pageSize?: number;
}

export interface MigrationImportResult {
  createdCount: number;
  skippedExistingCount: number;
  skippedCount: number;
  eligibleCount: number;
  rejectedCount: number;
  mergedCount: number;
  invalidCount: number;
  identityConflictCount: number;
  unresolvedCount: number;
  completed: boolean;
  batchStatus: string;
  invalidItems: Array<{ itemId: string; recordKey: string | null; reasons: string[] }>;
  pendingItems: Array<{ itemId: string; recordKey: string | null; reasons: string[] }>;
}

export const migrationApi = {
  listBatches: (accessToken: string) => request<MigrationBatchSummary[]>('/migration/batches', { accessToken }),
  uploadWorkbook: (accessToken: string, file: File, signal?: AbortSignal, onProgress?: (percent: number) => void) => {
    const form = new FormData();
    form.append('file', file, file.name);
    return uploadMultipart<{ batchId: string; report: unknown }>('/migration/batches/upload', form, accessToken, signal, onProgress);
  },
  startDryRun: (accessToken: string, sourceFilePath?: string) =>
    request<{ batchId: string; report: unknown }>('/migration/batches', { method: 'POST', accessToken, body: JSON.stringify({ sourceFilePath }) }),
  getBatch: (accessToken: string, batchId: string) => request<MigrationBatchSummary>(`/migration/batches/${batchId}`, { accessToken }),
  listItems: (accessToken: string, batchId: string, query: MigrationItemsQuery = {}) => {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') params.set(k, String(v)); });
    const qs = params.toString();
    return request<MigrationReviewPage>(`/migration/batches/${batchId}/items${qs ? `?${qs}` : ''}`, { accessToken });
  },
  resolveItem: (accessToken: string, batchId: string, itemId: string, dto: { resolution: 'APPROVE' | 'REJECT' | 'KEEP_SEPARATE' | 'MERGE'; mergeIntoRecordKey?: string; notes?: string }) =>
    request<MigrationReviewItem>(`/migration/batches/${batchId}/items/${itemId}/resolve`, { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  approveImport: (accessToken: string, batchId: string) =>
    request<MigrationImportResult>(`/migration/batches/${batchId}/approve-import`, { method: 'POST', accessToken }),
};

export interface ProvisionedUser {
  user: { id: string; email: string | null; phone: string | null; role: string };
  temporaryPassword: string;
}

/** Shape returned by SAFE_USER_SELECT in the backend users service. */
export interface UserRecord {
  id: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  createdById: string | null;
  role: { id: string; name: string };
  governor: { id: string; displayName: string; areaId: string } | null;
  area: { id: string; name: string } | null;
  bacenta: { id: string; name: string; governorId: string } | null;
}

export interface ListUsersFilters {
  search?: string;
  roleName?: string;
  isActive?: boolean;
}

export interface LeadershipDirectoryFilters {
  search?: string;
  roleName?: 'OVERSEER' | 'GOVERNOR' | 'LEADER';
  isActive?: boolean;
  areaId?: string;
  serviceId?: string;
  bacentaId?: string;
  sort?: 'NEWEST' | 'OLDEST';
  page?: number;
  pageSize?: number;
}

export interface LeadershipUserRecord {
  id: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  createdById: string | null;
  role: { id: string; name: 'OVERSEER' | 'GOVERNOR' | 'LEADER' };
  area: { id: string; name: string } | null;
  governor: {
    id: string;
    displayName: string;
    areaId: string;
    area: { id: string; name: string };
    service: { id: string; name: string };
  } | null;
  bacenta: {
    id: string;
    name: string;
    governorId: string;
    governor: {
      id: string;
      displayName: string;
      area: { id: string; name: string };
      service: { id: string; name: string };
    };
  } | null;
}

export const usersApi = {
  list: (accessToken: string, filters: ListUsersFilters = {}) => {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.roleName) params.set('roleName', filters.roleName);
    if (filters.isActive !== undefined) params.set('isActive', String(filters.isActive));
    const qs = params.toString();
    return request<UserRecord[]>(`/users${qs ? `?${qs}` : ''}`, { accessToken });
  },
  leadershipDirectory: (accessToken: string, filters: LeadershipDirectoryFilters = {}) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== '') params.set(key, String(value));
    });
    const qs = params.toString();
    return request<PaginatedResponse<LeadershipUserRecord>>(`/users/leadership-directory${qs ? `?${qs}` : ''}`, { accessToken });
  },
  get: (accessToken: string, id: string) => request<UserRecord>(`/users/${id}`, { accessToken }),
  create: (
    accessToken: string,
    dto: { email?: string; phone?: string; roleName: 'SUPER_ADMIN' | 'OVERSEER' | 'GOVERNOR' | 'LEADER'; governorId?: string; areaId?: string; bacentaId?: string },
  ) => request<ProvisionedUser>('/users', { method: 'POST', accessToken, body: JSON.stringify(dto) }),
  update: (accessToken: string, id: string, dto: { email?: string | null; phone?: string | null }) =>
    request<UserRecord>(`/users/${id}`, { method: 'PATCH', accessToken, body: JSON.stringify(dto) }),
  deactivate: (accessToken: string, id: string) => request<{ success: boolean }>(`/users/${id}/deactivate`, { method: 'POST', accessToken }),
};
