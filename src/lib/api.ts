import type {
  AuditLogEntry,
  AuthBootstrapStatus,
  AuthSession,
  EquipmentRecord,
  LookupItem,
  MaintenanceLogEntry,
  PortalSettings,
  PortalUser,
  UserRole,
  UserStatus,
} from '../types/portal.ts';

// Strict in-memory session store (never persisted in localStorage/sessionStorage)
let sessionToken: string | null = null;
let activeSpreadsheetId: string | null = null;

export function setApiCredentials(creds: {
  sessionToken?: string | null;
  spreadsheetId?: string | null;
}): void {
  if (creds.sessionToken !== undefined) sessionToken = creds.sessionToken;
  if (creds.spreadsheetId !== undefined) activeSpreadsheetId = creds.spreadsheetId;
}

export function clearApiCredentials(): void {
  sessionToken = null;
  activeSpreadsheetId = null;
}

export function getActiveSpreadsheetId(): string | null {
  return activeSpreadsheetId;
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  if (activeSpreadsheetId) {
    headers['X-Spreadsheet-Id'] = activeSpreadsheetId;
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const body = (await res.json()) as { error?: string; code?: string };
      if (body.error) message = body.error;
      if (body.code) code = body.code;
    } catch {
      // Ignore parse errors
    }
    const err = new Error(message) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = code;
    throw err;
  }

  return (await res.json()) as T;
}

export const api = {
  getAuthBootstrap(): Promise<AuthBootstrapStatus> {
    return apiFetch('/api/auth/bootstrap');
  },

  setupFirstRunAdmin(payload: {
    username?: string;
    name: string;
    email?: string;
    password: string;
  }): Promise<AuthSession> {
    return apiFetch('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  registerUser(payload: {
    username: string;
    name: string;
    email: string;
    password: string;
  }): Promise<{ message: string }> {
    return apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  loginWithPassword(payload: {
    email: string;
    password: string;
    spreadsheetId?: string | null;
  }): Promise<AuthSession> {
    return apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  forgotPassword(email: string): Promise<{ message: string }> {
    return apiFetch('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  createMasterSheet(title?: string): Promise<{
    spreadsheetId: string;
    spreadsheetTitle: string;
    spreadsheetUrl: string;
  }> {
    return apiFetch('/api/workspace/create-sheet', {
      method: 'POST',
      body: JSON.stringify({ title }),
    });
  },

  linkMasterSheet(spreadsheetIdOrUrl: string): Promise<{
    spreadsheetId: string;
    spreadsheetTitle: string;
    spreadsheetUrl: string;
  }> {
    return apiFetch('/api/workspace/link-sheet', {
      method: 'POST',
      body: JSON.stringify({ spreadsheetIdOrUrl }),
    });
  },

  getPortalBootstrap(sync = false): Promise<{
    needsSpreadsheet: boolean;
    needsServiceAccount: boolean;
    workspace?: {
      spreadsheetId: string | null;
      spreadsheetTitle: string | null;
      spreadsheetUrl: string | null;
    };
    equipment?: EquipmentRecord[];
    locations?: LookupItem[];
    departments?: LookupItem[];
    settings?: PortalSettings;
    users?: PortalUser[];
    auditLogs?: AuditLogEntry[];
    maintenanceLogs?: MaintenanceLogEntry[];
  }> {
    return apiFetch(sync ? '/api/portal/bootstrap?sync=1' : '/api/portal/bootstrap');
  },

  getNextRunningNo(): Promise<{ runningNo: string }> {
    return apiFetch('/api/equipment/next-running-no');
  },

  checkDuplicate(params: {
    runningNo: string;
    serviceTagNo: string;
    excludeId?: string;
  }): Promise<{ duplicateRunningNo: boolean; duplicateServiceTag: boolean }> {
    const qs = new URLSearchParams({
      runningNo: params.runningNo,
      serviceTagNo: params.serviceTagNo,
      ...(params.excludeId ? { excludeId: params.excludeId } : {}),
    });
    return apiFetch(`/api/equipment/check-duplicate?${qs.toString()}`);
  },

  createEquipment(
    payload: Omit<
      EquipmentRecord,
      'id' | 'rowIndex' | 'createdBy' | 'createdAt' | 'updatedBy' | 'updatedAt'
    >
  ): Promise<{ record: EquipmentRecord }> {
    return apiFetch('/api/equipment', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateEquipment(
    id: string,
    payload: Omit<
      EquipmentRecord,
      'id' | 'rowIndex' | 'createdBy' | 'createdAt' | 'updatedBy' | 'updatedAt'
    >
  ): Promise<{ record: EquipmentRecord }> {
    return apiFetch(`/api/equipment/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteEquipment(id: string): Promise<{ ok: boolean }> {
    return apiFetch(`/api/equipment/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  createUser(payload: {
    name: string;
    email: string;
    role: UserRole;
    status: UserStatus;
    password?: string;
  }): Promise<{ user: PortalUser }> {
    return apiFetch('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateUser(
    id: string,
    payload: {
      name?: string;
      role?: UserRole;
      status?: UserStatus;
      newPassword?: string;
    }
  ): Promise<{ user: PortalUser }> {
    return apiFetch(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getAuditLogs(): Promise<{ logs: AuditLogEntry[] }> {
    return apiFetch('/api/audit-logs');
  },

  getMaintenanceLogs(): Promise<{ logs: MaintenanceLogEntry[] }> {
    return apiFetch('/api/maintenance');
  },

  createMaintenanceLog(payload: {
    equipmentId: string;
    runningNo: string;
    serviceTagNo: string;
    maintenanceDate: string;
    category: string;
    description: string;
    performedBy: string;
    costRm: number;
  }): Promise<{ log: MaintenanceLogEntry }> {
    return apiFetch('/api/maintenance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateEquipmentWarranty(
    id: string,
    payload: { warrantyPeriod: string; warrantyExpiry: string }
  ): Promise<{ record: EquipmentRecord }> {
    return apiFetch(`/api/equipment/${encodeURIComponent(id)}/warranty`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  updateSettings(payload: Partial<PortalSettings>): Promise<{ settings: PortalSettings }> {
    return apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  addLocation(code: string, name: string): Promise<{ item: LookupItem }> {
    return apiFetch('/api/locations', {
      method: 'POST',
      body: JSON.stringify({ code, name }),
    });
  },

  toggleLocation(id: string, status: 'ACTIVE' | 'INACTIVE'): Promise<{ item: LookupItem }> {
    return apiFetch(`/api/locations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  },

  addDepartment(code: string, name: string): Promise<{ item: LookupItem }> {
    return apiFetch('/api/departments', {
      method: 'POST',
      body: JSON.stringify({ code, name }),
    });
  },

  toggleDepartment(id: string, status: 'ACTIVE' | 'INACTIVE'): Promise<{ item: LookupItem }> {
    return apiFetch(`/api/departments/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  },

  async downloadReport(payload: {
    format: 'xlsx' | 'csv';
    scope: 'all' | 'filtered' | 'department' | 'location' | 'type' | 'dateRange';
    filters?: Record<string, string>;
  }): Promise<string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
    if (activeSpreadsheetId) headers['X-Spreadsheet-Id'] = activeSpreadsheetId;

    const res = await fetch('/api/reports/export', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      let msg = 'Export failed.';
      try {
        const body = (await res.json()) as { error?: string };
        if (body.error) msg = body.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }

    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename =
      match?.[1] ||
      `IT_Equipment_Master_List_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.${
        payload.format
      }`;

    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return filename;
  },
};
