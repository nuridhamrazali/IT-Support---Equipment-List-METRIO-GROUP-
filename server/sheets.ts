import crypto from 'crypto';
import {
  EQUIPMENT_COLUMN_HEADERS,
  type AuditLogEntry,
  type EquipmentRecord,
  type EquipmentType,
  type LookupItem,
  type MaintenanceLogEntry,
  type PortalSettings,
  type PortalUser,
  type UserRole,
  type UserStatus,
} from '../src/types/portal.ts';
import { splitModelAndSpecs } from '../src/lib/specParser.ts';

export const SHEET_TABS = {
  EQUIPMENT: 'Equipment',
  MAINTENANCE_LOGS: 'Maintenance Logs',
  USERS: 'Users',
  LOCATIONS: 'Locations',
  DEPARTMENTS: 'Departments',
  AUDIT_LOGS: 'Audit Logs',
  SETTINGS: 'Settings',
} as const;

const EQUIPMENT_FULL_HEADERS = [
  ...EQUIPMENT_COLUMN_HEADERS,
  'ID',
  'Created By',
  'Created At',
  'Updated By',
  'Updated At',
  'Warranty Period',
  'Warranty Expiry',
  'CPU',
  'RAM',
  'SSD / HDD',
];

const MAINTENANCE_HEADERS = [
  'ID',
  'Equipment ID',
  'Running No.',
  'Service Tag No.',
  'Maintenance Date',
  'Category',
  'Description',
  'Performed By',
  'Cost (RM)',
  'Created By',
  'Created At',
];

const USERS_HEADERS = [
  'ID',
  'Name',
  'Email',
  'Role',
  'Status',
  'Password Hash',
  'Last Login',
  'Created At',
  'Updated At',
  'Username',
];

const LOOKUP_HEADERS = ['ID', 'Code', 'Name', 'Status', 'Created At'];

const AUDIT_HEADERS = [
  'ID',
  'Timestamp',
  'User Email',
  'User Name',
  'Action',
  'Equipment Ref',
  'Previous Values',
  'Updated Values',
];

const SETTINGS_HEADERS = ['Key', 'Value', 'Updated By', 'Updated At'];

const DEFAULT_SETTINGS: PortalSettings = {
  companyName: 'METRIO GROUP',
  appTitle: 'IT EQUIPMENT MASTER LIST',
  appSubtitle: 'Internal IT Asset Management Portal',
  logoDataUrl: '',
  itSupportCanExport: true,
  runningNoPrefix: 'MG-IT-',
};

function cleanEnvValue(value?: string | null): string {
  const trimmed = (value || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function extractSpreadsheetId(input?: string | null): string {
  const cleaned = cleanEnvValue(input);
  if (!cleaned) return '';
  const match = cleaned.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  return cleaned;
}

// In-memory state for active Spreadsheet ID & Service Account token cache
let linkedSpreadsheetId: string | null = extractSpreadsheetId(process.env.GOOGLE_SPREADSHEET_ID) || null;
let linkedSpreadsheetTitle: string | null = null;
let serviceAccountCache: { token: string; exp: number } | null = null;

// Mutex lock for sequential Running No. generation & writes
let mutationQueue: Promise<unknown> = Promise.resolve();
export function withSheetMutationLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = mutationQueue.then(fn, fn);
  mutationQueue = next.catch(() => {});
  return next;
}

export function getLinkedSpreadsheetId(): string | null {
  const active = linkedSpreadsheetId || extractSpreadsheetId(process.env.GOOGLE_SPREADSHEET_ID);
  return active || null;
}

export function setLinkedSpreadsheet(id: string | null, title?: string | null): void {
  const extracted = id ? extractSpreadsheetId(id) : '';
  linkedSpreadsheetId = extracted || null;
  if (title !== undefined) {
    linkedSpreadsheetTitle = title;
  }
}

export function getLinkedSpreadsheetMeta(): {
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  spreadsheetUrl: string | null;
} {
  const id = getLinkedSpreadsheetId();
  return {
    spreadsheetId: id,
    spreadsheetTitle: linkedSpreadsheetTitle,
    spreadsheetUrl: id ? `https://docs.google.com/spreadsheets/d/${id}` : null,
  };
}

export function hasServiceAccountConfig(): boolean {
  return Boolean(
    cleanEnvValue(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL) &&
      cleanEnvValue(process.env.GOOGLE_PRIVATE_KEY)
  );
}

function normalizePrivateKey(rawInput: string): string {
  let candidate = rawInput.trim();

  // Handle if user pasted an entire Service Account JSON object
  if (candidate.startsWith('{')) {
    try {
      const parsed = JSON.parse(candidate) as { private_key?: string };
      if (typeof parsed.private_key === 'string' && parsed.private_key.trim()) {
        candidate = parsed.private_key.trim();
      }
    } catch {
      // Fall through to regex extraction
    }
  }

  // Handle if user pasted a JSON property snippet like: "private_key": "-----BEGIN..."
  const propMatch = candidate.match(/"?private_key"?\s*:\s*"([\s\S]+?)"(?:\s*,)?$/i);
  if (propMatch && propMatch[1]) {
    candidate = propMatch[1];
  }

  // Strip surrounding quotes and trailing commas
  candidate = cleanEnvValue(candidate.replace(/,\s*$/, ''));
  candidate = candidate.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').replace(/\\r/g, '');

  const pemMatch = candidate.match(
    /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/
  );

  let normalizedPem: string;
  if (pemMatch) {
    const label = pemMatch[1].trim();
    const cleanBody = pemMatch[2]
      .replace(/\\[rn]/g, '')
      .replace(/[^A-Za-z0-9+/=]/g, '');
    const wrappedLines = cleanBody.match(/.{1,64}/g) || [];
    normalizedPem = `-----BEGIN ${label}-----\n${wrappedLines.join('\n')}\n-----END ${label}-----\n`;
  } else {
    // Fallback if raw base64 body was pasted without BEGIN/END headers
    const cleanBody = candidate.replace(/\\[rn]/g, '').replace(/[^A-Za-z0-9+/=]/g, '');
    const wrappedLines = cleanBody.match(/.{1,64}/g) || [];
    normalizedPem = `-----BEGIN PRIVATE KEY-----\n${wrappedLines.join('\n')}\n-----END PRIVATE KEY-----\n`;
  }

  try {
    crypto.createPrivateKey(normalizedPem);
  } catch {
    throw new Error(
      'GOOGLE_PRIVATE_KEY format is invalid. Paste the full "private_key" value (starting with -----BEGIN PRIVATE KEY-----) from your Google Service Account JSON file.'
    );
  }

  return normalizedPem;
}

async function getServiceAccountAccessToken(): Promise<string> {
  if (serviceAccountCache && serviceAccountCache.exp > Date.now() + 60_000) {
    return serviceAccountCache.token;
  }
  const clientEmail = cleanEnvValue(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL);
  const rawKey = cleanEnvValue(process.env.GOOGLE_PRIVATE_KEY);
  if (!clientEmail || !rawKey) {
    throw new Error('Google Service Account credentials are not configured.');
  }
  const privateKey = normalizePrivateKey(rawKey);

  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  ).toString('base64url');

  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = signer.sign(privateKey).toString('base64url');
  const assertion = `${unsigned}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Service account authentication failed: ${errText}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  serviceAccountCache = {
    token: data.access_token,
    exp: Date.now() + (data.expires_in || 3600) * 1000,
  };
  return data.access_token;
}

export async function resolveGoogleToken(): Promise<string> {
  if (hasServiceAccountConfig()) {
    return getServiceAccountAccessToken();
  }
  throw new Error('GOOGLE_SERVICE_ACCOUNT_REQUIRED');
}

async function googleFetch(
  url: string,
  token: string,
  init: RequestInit = {}
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  return res;
}

async function parseGoogleJson<T>(res: Response, context: string): Promise<T> {
  if (!res.ok) {
    const body = await res.text();
    let message = `${context} failed (${res.status})`;
    try {
      const parsed = JSON.parse(body) as { error?: { message?: string } };
      if (parsed.error?.message) {
        message = parsed.error.message;
      }
    } catch {
      if (body) message = `${context}: ${body.slice(0, 200)}`;
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

// Date formatting helpers: ISO YYYY-MM-DD <-> Display DD/MM/YYYY
export function toIsoDate(value: string): string {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  // Handle Google Sheets / Excel serial date numbers (e.g. 45321 from UNFORMATTED_VALUE)
  if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
    const serial = Number.parseFloat(trimmed);
    if (serial >= 20000 && serial <= 80000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000;
      return new Date(utcMs).toISOString().slice(0, 10);
    }
  }

  const dmy = trimmed.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }

  const ymdSlash = trimmed.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);
  if (ymdSlash) {
    const [, yyyy, mm, dd] = ymdSlash;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return trimmed;
}

export function toSheetDisplayDate(isoOrDmy: string): string {
  const iso = toIsoDate(isoOrDmy);
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoOrDmy;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function parseAmount(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value ?? '')
    .replace(/RM/gi, '')
    .replace(/,/g, '')
    .trim();
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

// Cache spreadsheet IDs whose 6-tab schema has already been verified this server run
const ensuredSpreadsheetIds = new Set<string>();

interface SpreadsheetMetadata {
  spreadsheetId: string;
  properties: { title: string };
  sheets: Array<{
    properties: {
      sheetId: number;
      title: string;
      gridProperties?: {
        frozenRowCount?: number;
        rowCount?: number;
        columnCount?: number;
      };
    };
  }>;
}

function columnIndexToLetter(index: number): string {
  let n = index + 1;
  let col = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  token: string
): Promise<SpreadsheetMetadata> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title,gridProperties)`,
    token
  );
  return parseGoogleJson<SpreadsheetMetadata>(res, 'Read spreadsheet metadata');
}

async function ensureSheetColumnCapacity(
  spreadsheetId: string,
  sheetId: number,
  currentColumnCount: number,
  requiredColumnCount: number,
  token: string
): Promise<number> {
  if (requiredColumnCount <= currentColumnCount) {
    return currentColumnCount;
  }
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            appendDimension: {
              sheetId,
              dimension: 'COLUMNS',
              length: requiredColumnCount - currentColumnCount,
            },
          },
        ],
      }),
    }
  );
  await parseGoogleJson(res, 'Expand sheet columns');
  return requiredColumnCount;
}

async function getRangeValues(
  spreadsheetId: string,
  range: string,
  token: string
): Promise<string[][]> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE`,
    token
  );
  const data = await parseGoogleJson<{ values?: unknown[][] }>(res, `Read ${range}`);
  return (data.values || []).map((row) => row.map((cell) => String(cell ?? '')));
}

async function updateRangeValues(
  spreadsheetId: string,
  range: string,
  values: unknown[][],
  token: string
): Promise<void> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'PUT',
      body: JSON.stringify({ values }),
    }
  );
  await parseGoogleJson(res, `Update ${range}`);
}

async function batchUpdateValues(
  spreadsheetId: string,
  data: Array<{ range: string; values: unknown[][] }>,
  token: string
): Promise<void> {
  if (data.length === 0) return;
  for (let i = 0; i < data.length; i += 400) {
    const chunk = data.slice(i, i + 400);
    const res = await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: chunk,
        }),
      }
    );
    await parseGoogleJson(res, 'Batch update sheet values');
  }
}

async function appendRangeValues(
  spreadsheetId: string,
  range: string,
  values: unknown[][],
  token: string
): Promise<void> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ values }),
    }
  );
  await parseGoogleJson(res, `Append ${range}`);
}

async function styleHeaderRow(
  spreadsheetId: string,
  sheetId: number,
  columnCount: number,
  token: string
): Promise<void> {
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            updateSheetProperties: {
              properties: {
                sheetId,
                gridProperties: { frozenRowCount: 1 },
              },
              fields: 'gridProperties.frozenRowCount',
            },
          },
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: 0,
                endRowIndex: 1,
                startColumnIndex: 0,
                endColumnIndex: columnCount,
              },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.047, green: 0.263, blue: 0.098 }, // #0C4319
                  textFormat: {
                    foregroundColor: { red: 1, green: 1, blue: 1 },
                    bold: true,
                    fontSize: 10,
                  },
                  horizontalAlignment: 'LEFT',
                  verticalAlignment: 'MIDDLE',
                },
              },
              fields:
                'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)',
            },
          },
        ],
      }),
    }
  );
}

async function styleHeaderCells(
  spreadsheetId: string,
  sheetId: number,
  rowIndexZeroBased: number,
  startColumnIndex: number,
  endColumnIndex: number,
  token: string
): Promise<void> {
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: rowIndexZeroBased,
                endRowIndex: rowIndexZeroBased + 1,
                startColumnIndex,
                endColumnIndex,
              },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.047, green: 0.263, blue: 0.098 }, // #0C4319
                  textFormat: {
                    foregroundColor: { red: 1, green: 1, blue: 1 },
                    bold: true,
                    fontSize: 10,
                  },
                  horizontalAlignment: 'LEFT',
                  verticalAlignment: 'MIDDLE',
                },
              },
              fields:
                'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)',
            },
          },
        ],
      }),
    }
  );
}

export async function ensureMasterSheetSchema(
  spreadsheetId: string,
  token: string,
  actorEmail = 'system@metriogroup.com'
): Promise<SpreadsheetMetadata> {
  let meta = await fetchSpreadsheetMetadata(spreadsheetId, token);
  const existingTitles = new Set(meta.sheets.map((s) => s.properties.title));

  const requiredTabs: Array<{ title: string; headers: string[] }> = [
    { title: SHEET_TABS.EQUIPMENT, headers: EQUIPMENT_FULL_HEADERS },
    { title: SHEET_TABS.MAINTENANCE_LOGS, headers: MAINTENANCE_HEADERS },
    { title: SHEET_TABS.USERS, headers: USERS_HEADERS },
    { title: SHEET_TABS.LOCATIONS, headers: LOOKUP_HEADERS },
    { title: SHEET_TABS.DEPARTMENTS, headers: LOOKUP_HEADERS },
    { title: SHEET_TABS.AUDIT_LOGS, headers: AUDIT_HEADERS },
    { title: SHEET_TABS.SETTINGS, headers: SETTINGS_HEADERS },
  ];

  const addSheetRequests = requiredTabs
    .filter((tab) => !existingTitles.has(tab.title))
    .map((tab) => ({
      addSheet: {
        properties: {
          title: tab.title,
          gridProperties: { frozenRowCount: 1 },
        },
      },
    }));

  if (addSheetRequests.length > 0) {
    const res = await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ requests: addSheetRequests }),
      }
    );
    await parseGoogleJson(res, 'Create required tabs');
    meta = await fetchSpreadsheetMetadata(spreadsheetId, token);
  }

  const sheetInfoMap = new Map(meta.sheets.map((s) => [s.properties.title, s.properties]));

  for (const tab of requiredTabs) {
    if (tab.title === SHEET_TABS.EQUIPMENT) {
      const sheetProps = sheetInfoMap.get(tab.title);
      const sheetId = sheetProps?.sheetId;
      let currentCols = sheetProps?.gridProperties?.columnCount ?? 26;

      const allEquipmentRows = await getRangeValues(
        spreadsheetId,
        `'${SHEET_TABS.EQUIPMENT}'!A1:AZ5000`,
        token
      );
      const hasAnyContent = allEquipmentRows.some((row) =>
        row.some((cell) => String(cell ?? '').trim() !== '')
      );

      if (!hasAnyContent) {
        if (sheetId !== undefined) {
          currentCols = await ensureSheetColumnCapacity(
            spreadsheetId,
            sheetId,
            currentCols,
            tab.headers.length,
            token
          );
        }
        await updateRangeValues(spreadsheetId, `'${tab.title}'!A1`, [tab.headers], token);
        if (sheetId !== undefined) {
          await styleHeaderRow(spreadsheetId, sheetId, tab.headers.length, token);
        }
        continue;
      }

      const layout = detectEquipmentHeaderLayout(allEquipmentRows);
      if (layout.headerRowIdx < 0) {
        continue;
      }

      const requiredAppendColumns: Array<{ key: EquipmentFieldKey; header: string }> = [
        { key: 'id', header: 'ID' },
        { key: 'createdBy', header: 'Created By' },
        { key: 'createdAt', header: 'Created At' },
        { key: 'updatedBy', header: 'Updated By' },
        { key: 'updatedAt', header: 'Updated At' },
        { key: 'warrantyPeriod', header: 'Warranty Period' },
        { key: 'warrantyExpiry', header: 'Warranty Expiry' },
        { key: 'cpu', header: 'CPU' },
        { key: 'ram', header: 'RAM' },
        { key: 'storage', header: 'SSD / HDD' },
      ];

      const missingColumns = requiredAppendColumns.filter((col) => layout.idxMap[col.key] < 0);

      if (missingColumns.length > 0) {
        const headerRow = allEquipmentRows[layout.headerRowIdx] || [];
        let lastHeaderCol = -1;
        headerRow.forEach((cell, idx) => {
          if (String(cell ?? '').trim() !== '') {
            lastHeaderCol = idx;
          }
        });
        const startCol = Math.max(lastHeaderCol + 1, 0);
        const requiredTotalCols = startCol + missingColumns.length;

        if (sheetId !== undefined) {
          currentCols = await ensureSheetColumnCapacity(
            spreadsheetId,
            sheetId,
            currentCols,
            requiredTotalCols,
            token
          );
        }

        const headerRowNumber = layout.headerRowIdx + 1;
        const startLetter = columnIndexToLetter(startCol);
        const endLetter = columnIndexToLetter(requiredTotalCols - 1);
        await updateRangeValues(
          spreadsheetId,
          `'${SHEET_TABS.EQUIPMENT}'!${startLetter}${headerRowNumber}:${endLetter}${headerRowNumber}`,
          [missingColumns.map((c) => c.header)],
          token
        );

        if (sheetId !== undefined) {
          await styleHeaderCells(
            spreadsheetId,
            sheetId,
            layout.headerRowIdx,
            startCol,
            requiredTotalCols,
            token
          );
        }

        missingColumns.forEach((col, offset) => {
          layout.idxMap[col.key] = startCol + offset;
        });
      }

      if (layout.idxMap.requestDate >= 0) {
        const headerRow = allEquipmentRows[layout.headerRowIdx] || [];
        const currentDateHeader = String(headerRow[layout.idxMap.requestDate] ?? '').trim();
        if (/^(request date|req\.?\s*date)$/i.test(currentDateHeader)) {
          const dateCol = columnIndexToLetter(layout.idxMap.requestDate);
          const headerRowNum = layout.headerRowIdx + 1;
          await updateRangeValues(
            spreadsheetId,
            `'${SHEET_TABS.EQUIPMENT}'!${dateCol}${headerRowNum}`,
            [['Purchase Date']],
            token
          );
        }
      }

      // Populate separated Model / CPU / RAM / SSD / HDD directly in Google Sheets for legacy rows
      if (
        layout.idxMap.model >= 0 &&
        layout.idxMap.cpu >= 0 &&
        layout.idxMap.ram >= 0 &&
        layout.idxMap.storage >= 0
      ) {
        const cellUpdates: Array<{ range: string; values: unknown[][] }> = [];
        const modelCol = columnIndexToLetter(layout.idxMap.model);
        const cpuCol = columnIndexToLetter(layout.idxMap.cpu);
        const ramCol = columnIndexToLetter(layout.idxMap.ram);
        const storageCol = columnIndexToLetter(layout.idxMap.storage);

        for (let r = layout.headerRowIdx + 1; r < allEquipmentRows.length; r++) {
          const row = allEquipmentRows[r] || [];
          const rawModel = String(row[layout.idxMap.model] ?? '').trim();
          const rawCpu = String(row[layout.idxMap.cpu] ?? '').trim();
          const rawRam = String(row[layout.idxMap.ram] ?? '').trim();
          const rawStorage = String(row[layout.idxMap.storage] ?? '').trim();

          if (!rawModel || rawCpu || rawRam || rawStorage) continue;

          const separated = splitModelAndSpecs(rawModel, '', '', '');
          if (!separated.cpu && !separated.ram && !separated.storage) continue;

          const sheetRowNum = r + 1;
          if (separated.model && separated.model !== rawModel) {
            cellUpdates.push({
              range: `'${SHEET_TABS.EQUIPMENT}'!${modelCol}${sheetRowNum}`,
              values: [[separated.model]],
            });
          }
          if (separated.cpu) {
            cellUpdates.push({
              range: `'${SHEET_TABS.EQUIPMENT}'!${cpuCol}${sheetRowNum}`,
              values: [[separated.cpu]],
            });
          }
          if (separated.ram) {
            cellUpdates.push({
              range: `'${SHEET_TABS.EQUIPMENT}'!${ramCol}${sheetRowNum}`,
              values: [[separated.ram]],
            });
          }
          if (separated.storage) {
            cellUpdates.push({
              range: `'${SHEET_TABS.EQUIPMENT}'!${storageCol}${sheetRowNum}`,
              values: [[separated.storage]],
            });
          }
        }

        if (cellUpdates.length > 0) {
          await batchUpdateValues(spreadsheetId, cellUpdates, token);
        }
      }
    } else {
      const existing = await getRangeValues(spreadsheetId, `'${tab.title}'!A1:Z1`, token);
      if (existing.length === 0 || existing[0].length === 0 || !existing[0][0]) {
        await updateRangeValues(spreadsheetId, `'${tab.title}'!A1`, [tab.headers], token);
        const sheetId = sheetInfoMap.get(tab.title)?.sheetId;
        if (sheetId !== undefined) {
          await styleHeaderRow(spreadsheetId, sheetId, tab.headers.length, token);
        }
      }
    }
  }

  // Seed default reference Locations, Departments, and Settings only if empty
  const existingLocations = await getRangeValues(
    spreadsheetId,
    `'${SHEET_TABS.LOCATIONS}'!A2:E50`,
    token
  );
  if (existingLocations.length === 0) {
    const now = new Date().toISOString();
    await appendRangeValues(
      spreadsheetId,
      `'${SHEET_TABS.LOCATIONS}'!A:E`,
      [
        [crypto.randomUUID(), 'HQ', 'Headquarters', 'ACTIVE', now],
        [crypto.randomUUID(), 'KL', 'Kuala Lumpur Office', 'ACTIVE', now],
        [crypto.randomUUID(), 'PNG', 'Penang Branch', 'ACTIVE', now],
        [crypto.randomUUID(), 'JB', 'Johor Bahru Branch', 'ACTIVE', now],
      ],
      token
    );
  }

  const existingDepts = await getRangeValues(
    spreadsheetId,
    `'${SHEET_TABS.DEPARTMENTS}'!A2:E50`,
    token
  );
  if (existingDepts.length === 0) {
    const now = new Date().toISOString();
    await appendRangeValues(
      spreadsheetId,
      `'${SHEET_TABS.DEPARTMENTS}'!A:E`,
      [
        [crypto.randomUUID(), 'IT', 'Information Technology', 'ACTIVE', now],
        [crypto.randomUUID(), 'FIN', 'Finance & Accounts', 'ACTIVE', now],
        [crypto.randomUUID(), 'HR', 'Human Resources', 'ACTIVE', now],
        [crypto.randomUUID(), 'OPS', 'Operations', 'ACTIVE', now],
        [crypto.randomUUID(), 'ENG', 'Engineering & Projects', 'ACTIVE', now],
        [crypto.randomUUID(), 'MGT', 'Executive Management', 'ACTIVE', now],
      ],
      token
    );
  }

  const existingSettings = await getRangeValues(
    spreadsheetId,
    `'${SHEET_TABS.SETTINGS}'!A2:D50`,
    token
  );
  if (existingSettings.length === 0) {
    const now = new Date().toISOString();
    await appendRangeValues(
      spreadsheetId,
      `'${SHEET_TABS.SETTINGS}'!A:D`,
      [
        ['companyName', DEFAULT_SETTINGS.companyName, actorEmail, now],
        ['appTitle', DEFAULT_SETTINGS.appTitle, actorEmail, now],
        ['appSubtitle', DEFAULT_SETTINGS.appSubtitle, actorEmail, now],
        ['logoDataUrl', DEFAULT_SETTINGS.logoDataUrl, actorEmail, now],
        ['itSupportCanExport', String(DEFAULT_SETTINGS.itSupportCanExport), actorEmail, now],
        ['runningNoPrefix', DEFAULT_SETTINGS.runningNoPrefix, actorEmail, now],
      ],
      token
    );
  }

  setLinkedSpreadsheet(spreadsheetId, meta.properties.title);
  await syncLegacyEquipmentTabIfEmpty(spreadsheetId, token, actorEmail, meta);
  ensuredSpreadsheetIds.add(spreadsheetId);
  return meta;
}

export async function ensureMasterSheetSchemaOnce(
  spreadsheetId: string,
  token: string,
  actorEmail = 'system@metriogroup.com'
): Promise<void> {
  if (ensuredSpreadsheetIds.has(spreadsheetId)) {
    return;
  }
  await ensureMasterSheetSchema(spreadsheetId, token, actorEmail);
}

export async function createMasterSpreadsheet(
  token: string,
  actorEmail: string,
  title = 'METRIO GROUP – IT Equipment Master List'
): Promise<SpreadsheetMetadata> {
  const res = await googleFetch('https://sheets.googleapis.com/v4/spreadsheets', token, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: [
        { properties: { title: SHEET_TABS.EQUIPMENT, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: SHEET_TABS.MAINTENANCE_LOGS, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: SHEET_TABS.USERS, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: SHEET_TABS.LOCATIONS, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: SHEET_TABS.DEPARTMENTS, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: SHEET_TABS.AUDIT_LOGS, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: SHEET_TABS.SETTINGS, gridProperties: { frozenRowCount: 1 } } },
      ],
    }),
  });
  const created = await parseGoogleJson<SpreadsheetMetadata>(res, 'Create Google Spreadsheet');
  return ensureMasterSheetSchema(created.spreadsheetId, token, actorEmail);
}

// ---------- EQUIPMENT CRUD & SMART SHEET PARSING ----------

type EquipmentFieldKey =
  | 'requestDate'
  | 'loc'
  | 'dept'
  | 'name'
  | 'historicalUser'
  | 'pcNotebook'
  | 'runningNo'
  | 'computerName'
  | 'serviceTagNo'
  | 'model'
  | 'po'
  | 'invoice'
  | 'amountRm'
  | 'remarks'
  | 'id'
  | 'createdBy'
  | 'createdAt'
  | 'updatedBy'
  | 'updatedAt'
  | 'warrantyPeriod'
  | 'warrantyExpiry'
  | 'cpu'
  | 'ram'
  | 'storage';

function normalizeHeaderLabel(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function matchEquipmentHeader(label: string): EquipmentFieldKey | null {
  if (!label) return null;
  if (label === 'id') return 'id';
  if (label === 'created by') return 'createdBy';
  if (label === 'created at') return 'createdAt';
  if (label === 'updated by') return 'updatedBy';
  if (label === 'updated at') return 'updatedAt';
  if (/^(warranty period|warranty|warranty term)$/.test(label)) return 'warrantyPeriod';
  if (/^(warranty expiry|warranty end|warranty end date|warranty date)$/.test(label)) {
    return 'warrantyExpiry';
  }
  if (/^(request date|req date|date|purchase date)$/.test(label)) return 'requestDate';
  if (/^(loc|location|office|branch|site|outlet)$/.test(label)) return 'loc';
  if (/^(dept|department|division|team|unit)$/.test(label)) return 'dept';
  if (/^(historical user|previous user|old user|former user|history|ex user)$/.test(label)) {
    return 'historicalUser';
  }
  if (/^(name|user|staff|staff name|employee|employee name|assigned to|current user|pic|owner|holder)$/.test(label)) {
    return 'name';
  }
  if (/^(pc notebook|pc \/ notebook|type|device type|equipment type|asset type|category|form factor)$/.test(label)) {
    return 'pcNotebook';
  }
  if (/^(running no|running number|asset no|asset id|asset tag|tag no|ref no|no asset|item no)$/.test(label)) {
    return 'runningNo';
  }
  if (/^(computer name|hostname|host name|pc name|device name|workstation)$/.test(label)) {
    return 'computerName';
  }
  if (/^(service tag no|service tag|serial|serial no|serial number|s n|sn|service tag serial)$/.test(label)) {
    return 'serviceTagNo';
  }
  if (/^(model|model name|brand model|device model|brand|model no)$/.test(label)) return 'model';
  if (/^(cpu|processor|cpu model|cpu type|type of cpu)$/.test(label)) return 'cpu';
  if (/^(ram|memory|ram spec|memory size)$/.test(label)) return 'ram';
  if (/^(ssd hdd|ssd|hdd|storage|disk|hard disk|drive|ssd \/ hdd)$/.test(label)) return 'storage';
  if (/^(po|po no|po number|purchase order)$/.test(label)) return 'po';
  if (/^(invoice|invoice no|invoice number|inv|inv no)$/.test(label)) return 'invoice';
  if (/^(amount rm|amount|price|price rm|cost|cost rm|unit price|total|rm|amount myr)$/.test(label)) {
    return 'amountRm';
  }
  if (/^(remarks|remark|note|notes|status|comment|comments|condition)$/.test(label)) return 'remarks';
  return null;
}

function inferEquipmentType(rawType: string, model: string): EquipmentType {
  const typeNorm = rawType.trim().toLowerCase();
  if (/notebook|laptop|macbook|ultrabook|\bnb\b/.test(typeNorm)) return 'Notebook';
  if (/desktop|\bpc\b|workstation|tower|aio|all in one/.test(typeNorm)) return 'PC';
  if (/notebook|laptop|macbook|thinkpad|probook|elitebook|latitude|inspiron|vivobook|zenbook|ideapad|yoga/.test(model.toLowerCase())) {
    return 'Notebook';
  }
  return 'PC';
}

interface EquipmentHeaderLayout {
  headerRowIdx: number;
  idxMap: Record<EquipmentFieldKey, number>;
  maxColIdx: number;
}

function detectEquipmentHeaderLayout(allRows: string[][]): EquipmentHeaderLayout {
  const emptyIdxMap: Record<EquipmentFieldKey, number> = {
    requestDate: -1,
    loc: -1,
    dept: -1,
    name: -1,
    historicalUser: -1,
    pcNotebook: -1,
    runningNo: -1,
    computerName: -1,
    serviceTagNo: -1,
    model: -1,
    po: -1,
    invoice: -1,
    amountRm: -1,
    remarks: -1,
    id: -1,
    createdBy: -1,
    createdAt: -1,
    updatedBy: -1,
    updatedAt: -1,
    warrantyPeriod: -1,
    warrantyExpiry: -1,
    cpu: -1,
    ram: -1,
    storage: -1,
  };

  if (allRows.length === 0) {
    return { headerRowIdx: -1, idxMap: emptyIdxMap, maxColIdx: 23 };
  }

  let headerRowIdx = -1;
  let bestScore = 0;
  let bestMap: Partial<Record<EquipmentFieldKey, number>> = {};

  const scanLimit = Math.min(15, allRows.length);
  for (let r = 0; r < scanLimit; r++) {
    const row = allRows[r] || [];
    const candidateMap: Partial<Record<EquipmentFieldKey, number>> = {};
    let score = 0;
    row.forEach((cell, colIdx) => {
      const key = matchEquipmentHeader(normalizeHeaderLabel(cell));
      if (key && candidateMap[key] === undefined) {
        candidateMap[key] = colIdx;
        score += 1;
      }
    });
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = r;
      bestMap = candidateMap;
    }
  }

  if (bestScore < 2 || headerRowIdx < 0) {
    return { headerRowIdx: -1, idxMap: emptyIdxMap, maxColIdx: 23 };
  }

  const idxMap: Record<EquipmentFieldKey, number> = {
    requestDate: bestMap.requestDate ?? -1,
    loc: bestMap.loc ?? -1,
    dept: bestMap.dept ?? -1,
    name: bestMap.name ?? -1,
    historicalUser: bestMap.historicalUser ?? -1,
    pcNotebook: bestMap.pcNotebook ?? -1,
    runningNo: bestMap.runningNo ?? -1,
    computerName: bestMap.computerName ?? -1,
    serviceTagNo: bestMap.serviceTagNo ?? -1,
    model: bestMap.model ?? -1,
    po: bestMap.po ?? -1,
    invoice: bestMap.invoice ?? -1,
    amountRm: bestMap.amountRm ?? -1,
    remarks: bestMap.remarks ?? -1,
    id: bestMap.id ?? -1,
    createdBy: bestMap.createdBy ?? -1,
    createdAt: bestMap.createdAt ?? -1,
    updatedBy: bestMap.updatedBy ?? -1,
    updatedAt: bestMap.updatedAt ?? -1,
    warrantyPeriod: bestMap.warrantyPeriod ?? -1,
    warrantyExpiry: bestMap.warrantyExpiry ?? -1,
    cpu: bestMap.cpu ?? -1,
    ram: bestMap.ram ?? -1,
    storage: bestMap.storage ?? -1,
  };

  const headerRowLen = (allRows[headerRowIdx] || []).length;
  const maxMappedCol = Math.max(0, ...Object.values(idxMap));
  const maxColIdx = Math.max(maxMappedCol, headerRowLen - 1);

  return { headerRowIdx, idxMap, maxColIdx };
}

function buildEquipmentRowForLayout(
  layout: EquipmentHeaderLayout,
  record: EquipmentRecord,
  existingRow: string[] = []
): unknown[] {
  const row: unknown[] = [...existingRow];
  while (row.length <= layout.maxColIdx) {
    row.push('');
  }

  const fieldValues: Record<EquipmentFieldKey, unknown> = {
    requestDate: toSheetDisplayDate(record.requestDate),
    loc: record.loc,
    dept: record.dept,
    name: record.name,
    historicalUser: record.historicalUser,
    pcNotebook: record.pcNotebook,
    runningNo: record.runningNo,
    computerName: record.computerName,
    serviceTagNo: record.serviceTagNo,
    model: record.model,
    po: record.po,
    invoice: record.invoice,
    amountRm: record.amountRm,
    remarks: record.remarks,
    id: record.id,
    createdBy: record.createdBy || '',
    createdAt: record.createdAt || '',
    updatedBy: record.updatedBy || '',
    updatedAt: record.updatedAt || '',
    warrantyPeriod: record.warrantyPeriod || '',
    warrantyExpiry: record.warrantyExpiry ? toSheetDisplayDate(record.warrantyExpiry) : '',
    cpu: record.cpu || '',
    ram: record.ram || '',
    storage: record.storage || '',
  };

  (Object.keys(fieldValues) as EquipmentFieldKey[]).forEach((key) => {
    const colIdx = layout.idxMap[key];
    if (colIdx >= 0) {
      row[colIdx] = fieldValues[key];
    }
  });

  return row;
}

function parseEquipmentSheetWithLayout(allRows: string[][]): {
  layout: EquipmentHeaderLayout;
  records: EquipmentRecord[];
} {
  const layout = detectEquipmentHeaderLayout(allRows);
  if (layout.headerRowIdx < 0) {
    return { layout, records: [] };
  }

  const { headerRowIdx, idxMap } = layout;
  const getCell = (row: string[], index: number): string =>
    index >= 0 && index < row.length ? String(row[index] ?? '').trim() : '';

  const records: EquipmentRecord[] = [];
  for (let r = headerRowIdx + 1; r < allRows.length; r++) {
    const row = allRows[r] || [];
    if (row.every((c) => !String(c ?? '').trim())) continue;

    const firstCellLower = String(row[0] ?? '').trim().toLowerCase();
    if (firstCellLower === 'total' || firstCellLower === 'grand total') continue;

    const loc = getCell(row, idxMap.loc);
    const dept = getCell(row, idxMap.dept);
    const name = getCell(row, idxMap.name);
    const runningNo = getCell(row, idxMap.runningNo);
    const computerName = getCell(row, idxMap.computerName);
    const serviceTagNo = getCell(row, idxMap.serviceTagNo);
    const rawModel = getCell(row, idxMap.model);
    const rawCpu = getCell(row, idxMap.cpu);
    const rawRam = getCell(row, idxMap.ram);
    const rawStorage = getCell(row, idxMap.storage);

    // Skip rows that have none of the core equipment identifiers/fields
    if (!loc && !dept && !name && !runningNo && !computerName && !serviceTagNo && !rawModel) {
      continue;
    }

    const separated = splitModelAndSpecs(rawModel, rawCpu, rawRam, rawStorage);
    const rawType = getCell(row, idxMap.pcNotebook);
    const pcNotebook = inferEquipmentType(rawType, separated.model || rawModel);

    records.push({
      id: getCell(row, idxMap.id) || `row-${r + 1}`,
      rowIndex: r + 1,
      requestDate: toIsoDate(getCell(row, idxMap.requestDate)),
      loc,
      dept,
      name,
      historicalUser: getCell(row, idxMap.historicalUser),
      pcNotebook,
      runningNo,
      computerName,
      serviceTagNo,
      model: separated.model,
      cpu: separated.cpu,
      ram: separated.ram,
      storage: separated.storage,
      po: getCell(row, idxMap.po),
      invoice: getCell(row, idxMap.invoice),
      amountRm: idxMap.amountRm >= 0 ? parseAmount(row[idxMap.amountRm]) : 0,
      remarks: getCell(row, idxMap.remarks),
      warrantyPeriod: getCell(row, idxMap.warrantyPeriod),
      warrantyExpiry: toIsoDate(getCell(row, idxMap.warrantyExpiry)),
      createdBy: getCell(row, idxMap.createdBy),
      createdAt: getCell(row, idxMap.createdAt),
      updatedBy: getCell(row, idxMap.updatedBy),
      updatedAt: getCell(row, idxMap.updatedAt),
    });
  }

  return { layout, records };
}

function parseEquipmentSheetValues(allRows: string[][]): EquipmentRecord[] {
  return parseEquipmentSheetWithLayout(allRows).records;
}

export async function syncLegacyEquipmentTabIfEmpty(
  spreadsheetId: string,
  token: string,
  actorEmail = 'system@metriogroup.com',
  existingMeta?: SpreadsheetMetadata
): Promise<number> {
  const currentRows = await getRangeValues(
    spreadsheetId,
    `'${SHEET_TABS.EQUIPMENT}'!A1:Z5000`,
    token
  );
  const currentRecords = parseEquipmentSheetValues(currentRows);
  if (currentRecords.length > 0) {
    return 0;
  }

  const meta = existingMeta || (await fetchSpreadsheetMetadata(spreadsheetId, token));
  const systemTabs = new Set<string>(Object.values(SHEET_TABS));
  const candidates = meta.sheets
    .map((s) => s.properties.title)
    .filter((title) => !systemTabs.has(title));

  // Prioritize common sheet names first
  candidates.sort((a, b) => {
    const score = (name: string) =>
      /equipment|master|asset|inventory|laptop|pc|sheet1/i.test(name) ? 0 : 1;
    return score(a) - score(b);
  });

  for (const tabTitle of candidates) {
    const tabRows = await getRangeValues(spreadsheetId, `'${tabTitle}'!A1:Z5000`, token);
    const parsed = parseEquipmentSheetValues(tabRows);
    if (parsed.length === 0) continue;

    const now = new Date().toISOString();
    const rowsToInsert = parsed.map((rec) => [
      toSheetDisplayDate(rec.requestDate),
      rec.loc,
      rec.dept,
      rec.name,
      rec.historicalUser,
      rec.pcNotebook,
      rec.runningNo,
      rec.computerName,
      rec.serviceTagNo,
      rec.model,
      rec.po,
      rec.invoice,
      rec.amountRm,
      rec.remarks,
      crypto.randomUUID(),
      rec.createdBy || actorEmail,
      rec.createdAt || now,
      actorEmail,
      now,
      rec.warrantyPeriod || '',
      rec.warrantyExpiry ? toSheetDisplayDate(rec.warrantyExpiry) : '',
      rec.cpu || '',
      rec.ram || '',
      rec.storage || '',
    ]);

    for (let i = 0; i < rowsToInsert.length; i += 250) {
      await appendRangeValues(
        spreadsheetId,
        `'${SHEET_TABS.EQUIPMENT}'!A:X`,
        rowsToInsert.slice(i, i + 250),
        token
      );
    }

    // Also register any missing Location / Department codes found in imported rows
    const [existingLocs, existingDepts] = await Promise.all([
      listLookups(spreadsheetId, token, SHEET_TABS.LOCATIONS),
      listLookups(spreadsheetId, token, SHEET_TABS.DEPARTMENTS),
    ]);
    const locSet = new Set(existingLocs.map((l) => l.code.toLowerCase()));
    const deptSet = new Set(existingDepts.map((d) => d.code.toLowerCase()));

    const newLocRows: unknown[][] = [];
    const newDeptRows: unknown[][] = [];
    for (const rec of parsed) {
      if (rec.loc && !locSet.has(rec.loc.toLowerCase())) {
        locSet.add(rec.loc.toLowerCase());
        newLocRows.push([crypto.randomUUID(), rec.loc, rec.loc, 'ACTIVE', now]);
      }
      if (rec.dept && !deptSet.has(rec.dept.toLowerCase())) {
        deptSet.add(rec.dept.toLowerCase());
        newDeptRows.push([crypto.randomUUID(), rec.dept, rec.dept, 'ACTIVE', now]);
      }
    }

    if (newLocRows.length > 0) {
      await appendRangeValues(spreadsheetId, `'${SHEET_TABS.LOCATIONS}'!A:E`, newLocRows, token);
    }
    if (newDeptRows.length > 0) {
      await appendRangeValues(spreadsheetId, `'${SHEET_TABS.DEPARTMENTS}'!A:E`, newDeptRows, token);
    }

    await appendAuditLog(spreadsheetId, token, {
      userEmail: actorEmail,
      userName: actorEmail,
      action: 'IMPORT_FROM_EXISTING_TAB',
      equipmentRef: tabTitle,
      previousValues: '',
      updatedValues: `Imported ${parsed.length} equipment records from tab "${tabTitle}" into "${SHEET_TABS.EQUIPMENT}"`,
    });

    return parsed.length;
  }

  return 0;
}

async function listEquipmentWithLayout(
  spreadsheetId: string,
  token: string
): Promise<{
  layout: EquipmentHeaderLayout;
  rawRows: string[][];
  records: EquipmentRecord[];
}> {
  const rows = await getRangeValues(
    spreadsheetId,
    `'${SHEET_TABS.EQUIPMENT}'!A1:AZ5000`,
    token
  );
  const { layout, records } = parseEquipmentSheetWithLayout(rows);
  return { layout, rawRows: rows, records };
}

export async function listEquipment(
  spreadsheetId: string,
  token: string
): Promise<EquipmentRecord[]> {
  const { records } = await listEquipmentWithLayout(spreadsheetId, token);
  return records;
}

export async function getNextRunningNo(
  spreadsheetId: string,
  token: string
): Promise<string> {
  const [settings, equipment] = await Promise.all([
    getSettings(spreadsheetId, token),
    listEquipment(spreadsheetId, token),
  ]);
  const prefix = settings.runningNoPrefix || 'MG-IT-';
  let maxNum = 0;

  for (const item of equipment) {
    const val = item.runningNo.trim();
    if (!val) continue;
    const match = val.match(/(\d+)$/);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }

  const nextNum = String(maxNum + 1).padStart(4, '0');
  return `${prefix}${nextNum}`;
}

export async function checkDuplicateEquipment(
  spreadsheetId: string,
  token: string,
  runningNo: string,
  serviceTagNo: string,
  excludeId?: string
): Promise<{ duplicateRunningNo: boolean; duplicateServiceTag: boolean }> {
  const list = await listEquipment(spreadsheetId, token);
  const normRun = runningNo.trim().toLowerCase();
  const normTag = serviceTagNo.trim().toLowerCase();

  let duplicateRunningNo = false;
  let duplicateServiceTag = false;

  for (const item of list) {
    if (excludeId && item.id === excludeId) continue;
    if (normRun && item.runningNo.trim().toLowerCase() === normRun) {
      duplicateRunningNo = true;
    }
    if (normTag && item.serviceTagNo.trim().toLowerCase() === normTag) {
      duplicateServiceTag = true;
    }
  }

  return { duplicateRunningNo, duplicateServiceTag };
}

export async function createEquipmentRecord(
  spreadsheetId: string,
  token: string,
  input: Omit<EquipmentRecord, 'id' | 'rowIndex' | 'createdBy' | 'createdAt' | 'updatedBy' | 'updatedAt'>,
  actor: { email: string; name: string }
): Promise<EquipmentRecord> {
  return withSheetMutationLock(async () => {
    const requestedRun = (input.runningNo || '').trim();
    const runningNo = requestedRun || (await getNextRunningNo(spreadsheetId, token));

    const dup = await checkDuplicateEquipment(
      spreadsheetId,
      token,
      runningNo,
      input.serviceTagNo
    );
    if (dup.duplicateRunningNo) {
      throw new Error(`Duplicate Running No. "${runningNo}" already exists.`);
    }
    if (dup.duplicateServiceTag) {
      throw new Error(`Duplicate Service Tag No. "${input.serviceTagNo}" already exists.`);
    }

    const now = new Date().toISOString();
    const separatedInput = splitModelAndSpecs(
      input.model,
      input.cpu || '',
      input.ram || '',
      input.storage || ''
    );
    const record: EquipmentRecord = {
      ...input,
      id: crypto.randomUUID(),
      requestDate: toIsoDate(input.requestDate),
      model: separatedInput.model,
      cpu: separatedInput.cpu,
      ram: separatedInput.ram,
      storage: separatedInput.storage,
      warrantyPeriod: (input.warrantyPeriod || '').trim(),
      warrantyExpiry: toIsoDate(input.warrantyExpiry || ''),
      runningNo,
      amountRm: parseAmount(input.amountRm),
      createdBy: actor.email,
      createdAt: now,
      updatedBy: actor.email,
      updatedAt: now,
    };

    const { layout } = await listEquipmentWithLayout(spreadsheetId, token);
    const row =
      layout.headerRowIdx >= 0
        ? buildEquipmentRowForLayout(layout, record)
        : [
            toSheetDisplayDate(record.requestDate),
            record.loc,
            record.dept,
            record.name,
            record.historicalUser,
            record.pcNotebook,
            record.runningNo,
            record.computerName,
            record.serviceTagNo,
            record.model,
            record.po,
            record.invoice,
            record.amountRm,
            record.remarks,
            record.id,
            record.createdBy,
            record.createdAt,
            record.updatedBy,
            record.updatedAt,
            record.warrantyPeriod || '',
            record.warrantyExpiry ? toSheetDisplayDate(record.warrantyExpiry) : '',
            record.cpu || '',
            record.ram || '',
            record.storage || '',
          ];

    const endColLetter = columnIndexToLetter(Math.max(row.length - 1, 23));
    await appendRangeValues(spreadsheetId, `'${SHEET_TABS.EQUIPMENT}'!A:${endColLetter}`, [row], token);
    await appendAuditLog(spreadsheetId, token, {
      userEmail: actor.email,
      userName: actor.name,
      action: 'CREATE_EQUIPMENT',
      equipmentRef: `${record.runningNo} (${record.computerName || record.serviceTagNo})`,
      previousValues: '',
      updatedValues: JSON.stringify({
        requestDate: toSheetDisplayDate(record.requestDate),
        loc: record.loc,
        dept: record.dept,
        name: record.name,
        pcNotebook: record.pcNotebook,
        runningNo: record.runningNo,
        computerName: record.computerName,
        serviceTagNo: record.serviceTagNo,
        model: record.model,
        cpu: record.cpu || '',
        ram: record.ram || '',
        storage: record.storage || '',
        amountRm: record.amountRm,
        warrantyPeriod: record.warrantyPeriod || '',
        warrantyExpiry: record.warrantyExpiry ? toSheetDisplayDate(record.warrantyExpiry) : '',
      }),
    });

    return record;
  });
}

export async function updateEquipmentRecord(
  spreadsheetId: string,
  token: string,
  id: string,
  input: Omit<EquipmentRecord, 'id' | 'rowIndex' | 'createdBy' | 'createdAt' | 'updatedBy' | 'updatedAt'>,
  actor: { email: string; name: string }
): Promise<EquipmentRecord> {
  return withSheetMutationLock(async () => {
    const existingList = await listEquipment(spreadsheetId, token);
    const existing = existingList.find((r) => r.id === id);
    if (!existing || !existing.rowIndex) {
      throw new Error('Equipment record not found.');
    }

    const dup = await checkDuplicateEquipment(
      spreadsheetId,
      token,
      input.runningNo,
      input.serviceTagNo,
      id
    );
    if (dup.duplicateRunningNo) {
      throw new Error(`Duplicate Running No. "${input.runningNo}" already exists.`);
    }
    if (dup.duplicateServiceTag) {
      throw new Error(`Duplicate Service Tag No. "${input.serviceTagNo}" already exists.`);
    }

    const now = new Date().toISOString();
    const separatedInput = splitModelAndSpecs(
      input.model,
      (input.cpu ?? existing.cpu ?? '').trim(),
      (input.ram ?? existing.ram ?? '').trim(),
      (input.storage ?? existing.storage ?? '').trim()
    );
    const updated: EquipmentRecord = {
      ...input,
      id: existing.id,
      rowIndex: existing.rowIndex,
      requestDate: toIsoDate(input.requestDate),
      model: separatedInput.model,
      cpu: separatedInput.cpu,
      ram: separatedInput.ram,
      storage: separatedInput.storage,
      warrantyPeriod: (input.warrantyPeriod ?? existing.warrantyPeriod ?? '').trim(),
      warrantyExpiry: toIsoDate(input.warrantyExpiry ?? existing.warrantyExpiry ?? ''),
      amountRm: parseAmount(input.amountRm),
      createdBy: existing.createdBy || actor.email,
      createdAt: existing.createdAt || now,
      updatedBy: actor.email,
      updatedAt: now,
    };

    const { layout, rawRows } = await listEquipmentWithLayout(spreadsheetId, token);
    const existingRawRow = rawRows[existing.rowIndex - 1] || [];
    const row =
      layout.headerRowIdx >= 0
        ? buildEquipmentRowForLayout(layout, updated, existingRawRow)
        : [
            toSheetDisplayDate(updated.requestDate),
            updated.loc,
            updated.dept,
            updated.name,
            updated.historicalUser,
            updated.pcNotebook,
            updated.runningNo,
            updated.computerName,
            updated.serviceTagNo,
            updated.model,
            updated.po,
            updated.invoice,
            updated.amountRm,
            updated.remarks,
            updated.id,
            updated.createdBy,
            updated.createdAt,
            updated.updatedBy,
            updated.updatedAt,
            updated.warrantyPeriod || '',
            updated.warrantyExpiry ? toSheetDisplayDate(updated.warrantyExpiry) : '',
            updated.cpu || '',
            updated.ram || '',
            updated.storage || '',
          ];

    const endColLetter = columnIndexToLetter(Math.max(row.length - 1, 23));
    await updateRangeValues(
      spreadsheetId,
      `'${SHEET_TABS.EQUIPMENT}'!A${existing.rowIndex}:${endColLetter}${existing.rowIndex}`,
      [row],
      token
    );

    const prevDiff: Record<string, unknown> = {};
    const nextDiff: Record<string, unknown> = {};
    const fieldsToCompare: Array<keyof EquipmentRecord> = [
      'requestDate',
      'loc',
      'dept',
      'name',
      'historicalUser',
      'pcNotebook',
      'runningNo',
      'computerName',
      'serviceTagNo',
      'model',
      'cpu',
      'ram',
      'storage',
      'po',
      'invoice',
      'amountRm',
      'remarks',
      'warrantyPeriod',
      'warrantyExpiry',
    ];
    for (const key of fieldsToCompare) {
      if (existing[key] !== updated[key]) {
        prevDiff[key] = existing[key];
        nextDiff[key] = updated[key];
      }
    }

    await appendAuditLog(spreadsheetId, token, {
      userEmail: actor.email,
      userName: actor.name,
      action: 'UPDATE_EQUIPMENT',
      equipmentRef: `${updated.runningNo} (${updated.computerName || updated.serviceTagNo})`,
      previousValues: JSON.stringify(prevDiff),
      updatedValues: JSON.stringify(nextDiff),
    });

    return updated;
  });
}

export async function updateEquipmentWarranty(
  spreadsheetId: string,
  token: string,
  id: string,
  warrantyPeriod: string,
  warrantyExpiry: string,
  actor: { email: string; name: string }
): Promise<EquipmentRecord> {
  return withSheetMutationLock(async () => {
    const existingList = await listEquipment(spreadsheetId, token);
    const existing = existingList.find((r) => r.id === id);
    if (!existing || !existing.rowIndex) {
      throw new Error('Equipment record not found.');
    }

    const now = new Date().toISOString();
    const updated: EquipmentRecord = {
      ...existing,
      warrantyPeriod: warrantyPeriod.trim(),
      warrantyExpiry: toIsoDate(warrantyExpiry),
      updatedBy: actor.email,
      updatedAt: now,
    };

    const { layout, rawRows } = await listEquipmentWithLayout(spreadsheetId, token);
    const existingRawRow = rawRows[existing.rowIndex - 1] || [];
    const row =
      layout.headerRowIdx >= 0
        ? buildEquipmentRowForLayout(layout, updated, existingRawRow)
        : [
            toSheetDisplayDate(updated.requestDate),
            updated.loc,
            updated.dept,
            updated.name,
            updated.historicalUser,
            updated.pcNotebook,
            updated.runningNo,
            updated.computerName,
            updated.serviceTagNo,
            updated.model,
            updated.po,
            updated.invoice,
            updated.amountRm,
            updated.remarks,
            updated.id,
            updated.createdBy || actor.email,
            updated.createdAt || now,
            updated.updatedBy,
            updated.updatedAt,
            updated.warrantyPeriod || '',
            updated.warrantyExpiry ? toSheetDisplayDate(updated.warrantyExpiry) : '',
            updated.cpu || '',
            updated.ram || '',
            updated.storage || '',
          ];

    const endColLetter = columnIndexToLetter(Math.max(row.length - 1, 23));
    await updateRangeValues(
      spreadsheetId,
      `'${SHEET_TABS.EQUIPMENT}'!A${existing.rowIndex}:${endColLetter}${existing.rowIndex}`,
      [row],
      token
    );

    await appendAuditLog(spreadsheetId, token, {
      userEmail: actor.email,
      userName: actor.name,
      action: 'UPDATE_WARRANTY',
      equipmentRef: `${updated.runningNo} (${updated.computerName || updated.serviceTagNo})`,
      previousValues: JSON.stringify({
        warrantyPeriod: existing.warrantyPeriod || '',
        warrantyExpiry: existing.warrantyExpiry || '',
      }),
      updatedValues: JSON.stringify({
        warrantyPeriod: updated.warrantyPeriod || '',
        warrantyExpiry: updated.warrantyExpiry ? toSheetDisplayDate(updated.warrantyExpiry) : '',
      }),
    });

    return updated;
  });
}

export async function deleteEquipmentRecord(
  spreadsheetId: string,
  token: string,
  id: string,
  actor: { email: string; name: string }
): Promise<void> {
  return withSheetMutationLock(async () => {
    const existingList = await listEquipment(spreadsheetId, token);
    const existing = existingList.find((r) => r.id === id);
    if (!existing || !existing.rowIndex) {
      throw new Error('Equipment record not found.');
    }

    const meta = await fetchSpreadsheetMetadata(spreadsheetId, token);
    const sheet = meta.sheets.find((s) => s.properties.title === SHEET_TABS.EQUIPMENT);
    if (!sheet) {
      throw new Error('Equipment sheet tab not found.');
    }

    const res = await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              deleteDimension: {
                range: {
                  sheetId: sheet.properties.sheetId,
                  dimension: 'ROWS',
                  startIndex: existing.rowIndex - 1,
                  endIndex: existing.rowIndex,
                },
              },
            },
          ],
        }),
      }
    );
    await parseGoogleJson(res, 'Delete equipment row');

    await appendAuditLog(spreadsheetId, token, {
      userEmail: actor.email,
      userName: actor.name,
      action: 'DELETE_EQUIPMENT',
      equipmentRef: `${existing.runningNo} (${existing.computerName || existing.serviceTagNo})`,
      previousValues: JSON.stringify({
        name: existing.name,
        loc: existing.loc,
        dept: existing.dept,
        model: existing.model,
        serviceTagNo: existing.serviceTagNo,
        amountRm: existing.amountRm,
      }),
      updatedValues: 'DELETED',
    });
  });
}

// ---------- USERS CRUD ----------

export interface StoredUser extends PortalUser {
  passwordHash: string;
}

export async function listUsers(
  spreadsheetId: string,
  token: string
): Promise<StoredUser[]> {
  const rows = await getRangeValues(spreadsheetId, `'${SHEET_TABS.USERS}'!A2:J1000`, token);
  const users: StoredUser[] = [];
  rows.forEach((row, idx) => {
    if (!row[2]?.trim()) return;
    const role: UserRole = row[3]?.trim().toUpperCase() === 'ADMIN' ? 'ADMIN' : 'IT SUPPORT';
    const rawStatus = row[4]?.trim().toUpperCase();
    const status: UserStatus =
      rawStatus === 'PENDING' ? 'PENDING' : rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const email = row[2].trim().toLowerCase();
    const username = (row[9] || '').trim().toLowerCase() || email.split('@')[0];
    users.push({
      id: row[0]?.trim() || crypto.randomUUID(),
      rowIndex: idx + 2,
      username,
      name: row[1]?.trim() || '',
      email,
      role,
      status,
      passwordHash: row[5]?.trim() || '',
      lastLogin: row[6]?.trim() || '',
      createdAt: row[7]?.trim() || '',
      updatedAt: row[8]?.trim() || '',
    });
  });
  return users;
}

export async function upsertSheetUser(
  spreadsheetId: string,
  token: string,
  userData: {
    id?: string;
    username?: string;
    name: string;
    email: string;
    role: UserRole;
    status: UserStatus;
    passwordHash?: string;
    lastLogin?: string;
  },
  actor?: { email: string; name: string },
  auditAction?: string
): Promise<PortalUser> {
  return withSheetMutationLock(async () => {
    const users = await listUsers(spreadsheetId, token);
    const normalizedEmail = userData.email.trim().toLowerCase();
    const normalizedUsername =
      (userData.username || '').trim().toLowerCase() || normalizedEmail.split('@')[0];
    const existing = users.find(
      (u) => (userData.id && u.id === userData.id) || u.email === normalizedEmail
    );
    const now = new Date().toISOString();

    if (existing && existing.rowIndex) {
      const nextHash =
        userData.passwordHash !== undefined ? userData.passwordHash : existing.passwordHash;
      const nextLastLogin =
        userData.lastLogin !== undefined ? userData.lastLogin : existing.lastLogin;
      const nextUsername = userData.username ? normalizedUsername : existing.username || normalizedUsername;
      const row = [
        existing.id,
        userData.name.trim(),
        normalizedEmail,
        userData.role,
        userData.status,
        nextHash,
        nextLastLogin,
        existing.createdAt || now,
        now,
        nextUsername,
      ];
      await updateRangeValues(
        spreadsheetId,
        `'${SHEET_TABS.USERS}'!A${existing.rowIndex}:J${existing.rowIndex}`,
        [row],
        token
      );
      if (actor && auditAction) {
        await appendAuditLog(spreadsheetId, token, {
          userEmail: actor.email,
          userName: actor.name,
          action: auditAction,
          equipmentRef: normalizedEmail,
          previousValues: JSON.stringify({
            name: existing.name,
            role: existing.role,
            status: existing.status,
          }),
          updatedValues: JSON.stringify({
            name: userData.name.trim(),
            role: userData.role,
            status: userData.status,
            passwordReset: userData.passwordHash !== undefined,
          }),
        });
      }
      return {
        id: existing.id,
        rowIndex: existing.rowIndex,
        username: nextUsername,
        name: userData.name.trim(),
        email: normalizedEmail,
        role: userData.role,
        status: userData.status,
        lastLogin: nextLastLogin,
        createdAt: existing.createdAt || now,
        updatedAt: now,
      };
    }

    const newUser: PortalUser = {
      id: userData.id || crypto.randomUUID(),
      username: normalizedUsername,
      name: userData.name.trim(),
      email: normalizedEmail,
      role: userData.role,
      status: userData.status,
      lastLogin: userData.lastLogin || '',
      createdAt: now,
      updatedAt: now,
    };
    const row = [
      newUser.id,
      newUser.name,
      newUser.email,
      newUser.role,
      newUser.status,
      userData.passwordHash || '',
      newUser.lastLogin,
      newUser.createdAt,
      newUser.updatedAt,
      newUser.username || '',
    ];
    await appendRangeValues(spreadsheetId, `'${SHEET_TABS.USERS}'!A:J`, [row], token);
    if (actor && auditAction) {
      await appendAuditLog(spreadsheetId, token, {
        userEmail: actor.email,
        userName: actor.name,
        action: auditAction,
        equipmentRef: newUser.email,
        previousValues: '',
        updatedValues: JSON.stringify({
          username: newUser.username,
          name: newUser.name,
          role: newUser.role,
          status: newUser.status,
        }),
      });
    }
    return newUser;
  });
}

// ---------- LOCATIONS & DEPARTMENTS ----------

export async function listLookups(
  spreadsheetId: string,
  token: string,
  tabName: typeof SHEET_TABS.LOCATIONS | typeof SHEET_TABS.DEPARTMENTS
): Promise<LookupItem[]> {
  const rows = await getRangeValues(spreadsheetId, `'${tabName}'!A2:E500`, token);
  const items: LookupItem[] = [];
  rows.forEach((row, idx) => {
    if (!row[1]?.trim() && !row[2]?.trim()) return;
    items.push({
      id: row[0]?.trim() || crypto.randomUUID(),
      rowIndex: idx + 2,
      code: row[1]?.trim() || '',
      name: row[2]?.trim() || '',
      status: row[3]?.trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      createdAt: row[4]?.trim() || '',
    });
  });
  return items;
}

export async function addLookupItem(
  spreadsheetId: string,
  token: string,
  tabName: typeof SHEET_TABS.LOCATIONS | typeof SHEET_TABS.DEPARTMENTS,
  code: string,
  name: string,
  actor: { email: string; name: string }
): Promise<LookupItem> {
  return withSheetMutationLock(async () => {
    const existing = await listLookups(spreadsheetId, token, tabName);
    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim();
    if (existing.some((i) => i.code.toUpperCase() === cleanCode)) {
      throw new Error(`Code "${cleanCode}" already exists in ${tabName}.`);
    }
    const now = new Date().toISOString();
    const item: LookupItem = {
      id: crypto.randomUUID(),
      code: cleanCode,
      name: cleanName,
      status: 'ACTIVE',
      createdAt: now,
    };
    await appendRangeValues(
      spreadsheetId,
      `'${tabName}'!A:E`,
      [[item.id, item.code, item.name, item.status, item.createdAt]],
      token
    );
    await appendAuditLog(spreadsheetId, token, {
      userEmail: actor.email,
      userName: actor.name,
      action: `ADD_${tabName === SHEET_TABS.LOCATIONS ? 'LOCATION' : 'DEPARTMENT'}`,
      equipmentRef: `${item.code} - ${item.name}`,
      previousValues: '',
      updatedValues: JSON.stringify({ code: item.code, name: item.name }),
    });
    return item;
  });
}

export async function toggleLookupItemStatus(
  spreadsheetId: string,
  token: string,
  tabName: typeof SHEET_TABS.LOCATIONS | typeof SHEET_TABS.DEPARTMENTS,
  id: string,
  status: 'ACTIVE' | 'INACTIVE',
  actor: { email: string; name: string }
): Promise<LookupItem> {
  return withSheetMutationLock(async () => {
    const existing = await listLookups(spreadsheetId, token, tabName);
    const target = existing.find((i) => i.id === id);
    if (!target || !target.rowIndex) {
      throw new Error('Item not found.');
    }
    await updateRangeValues(
      spreadsheetId,
      `'${tabName}'!D${target.rowIndex}`,
      [[status]],
      token
    );
    await appendAuditLog(spreadsheetId, token, {
      userEmail: actor.email,
      userName: actor.name,
      action: `UPDATE_${tabName === SHEET_TABS.LOCATIONS ? 'LOCATION' : 'DEPARTMENT'}`,
      equipmentRef: `${target.code} - ${target.name}`,
      previousValues: JSON.stringify({ status: target.status }),
      updatedValues: JSON.stringify({ status }),
    });
    return { ...target, status };
  });
}

// ---------- MAINTENANCE LOGS ----------

export async function listMaintenanceLogs(
  spreadsheetId: string,
  token: string
): Promise<MaintenanceLogEntry[]> {
  const rows = await getRangeValues(
    spreadsheetId,
    `'${SHEET_TABS.MAINTENANCE_LOGS}'!A2:K5000`,
    token
  );
  const logs: MaintenanceLogEntry[] = [];
  rows.forEach((row) => {
    if (row.every((c) => !c.trim())) return;
    logs.push({
      id: row[0]?.trim() || crypto.randomUUID(),
      equipmentId: row[1]?.trim() || '',
      runningNo: row[2]?.trim() || '',
      serviceTagNo: row[3]?.trim() || '',
      maintenanceDate: toIsoDate(row[4] || ''),
      category: row[5]?.trim() || 'Other Maintenance',
      description: row[6]?.trim() || '',
      performedBy: row[7]?.trim() || '',
      costRm: parseAmount(row[8]),
      createdBy: row[9]?.trim() || '',
      createdAt: row[10]?.trim() || '',
    });
  });
  return logs.sort((a, b) =>
    `${b.maintenanceDate}|${b.createdAt}`.localeCompare(`${a.maintenanceDate}|${a.createdAt}`)
  );
}

export async function createMaintenanceLog(
  spreadsheetId: string,
  token: string,
  input: Omit<MaintenanceLogEntry, 'id' | 'createdBy' | 'createdAt'>,
  actor: { email: string; name: string }
): Promise<MaintenanceLogEntry> {
  return withSheetMutationLock(async () => {
    const now = new Date().toISOString();
    const entry: MaintenanceLogEntry = {
      id: crypto.randomUUID(),
      equipmentId: input.equipmentId.trim(),
      runningNo: input.runningNo.trim(),
      serviceTagNo: input.serviceTagNo.trim(),
      maintenanceDate: toIsoDate(input.maintenanceDate) || now.slice(0, 10),
      category: input.category.trim() || 'Other Maintenance',
      description: input.description.trim(),
      performedBy: input.performedBy.trim() || actor.name,
      costRm: parseAmount(input.costRm),
      createdBy: actor.email,
      createdAt: now,
    };

    const row = [
      entry.id,
      entry.equipmentId,
      entry.runningNo,
      entry.serviceTagNo,
      toSheetDisplayDate(entry.maintenanceDate),
      entry.category,
      entry.description,
      entry.performedBy,
      entry.costRm,
      entry.createdBy,
      entry.createdAt,
    ];

    await appendRangeValues(
      spreadsheetId,
      `'${SHEET_TABS.MAINTENANCE_LOGS}'!A:K`,
      [row],
      token
    );

    await appendAuditLog(spreadsheetId, token, {
      userEmail: actor.email,
      userName: actor.name,
      action: 'MAINTENANCE_LOGGED',
      equipmentRef: `${entry.runningNo || entry.equipmentId} (${entry.serviceTagNo})`,
      previousValues: '',
      updatedValues: JSON.stringify({
        date: toSheetDisplayDate(entry.maintenanceDate),
        category: entry.category,
        description: entry.description,
        performedBy: entry.performedBy,
        costRm: entry.costRm,
      }),
    });

    return entry;
  });
}

// ---------- AUDIT LOGS ----------

export async function appendAuditLog(
  spreadsheetId: string,
  token: string,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>
): Promise<void> {
  const row = [
    crypto.randomUUID(),
    new Date().toISOString(),
    entry.userEmail,
    entry.userName,
    entry.action,
    entry.equipmentRef,
    entry.previousValues,
    entry.updatedValues,
  ];
  await appendRangeValues(spreadsheetId, `'${SHEET_TABS.AUDIT_LOGS}'!A:H`, [row], token);
}

export async function listAuditLogs(
  spreadsheetId: string,
  token: string
): Promise<AuditLogEntry[]> {
  const rows = await getRangeValues(
    spreadsheetId,
    `'${SHEET_TABS.AUDIT_LOGS}'!A2:H3000`,
    token
  );
  const logs: AuditLogEntry[] = [];
  rows.forEach((row) => {
    if (!row[1]?.trim()) return;
    logs.push({
      id: row[0]?.trim() || crypto.randomUUID(),
      timestamp: row[1]?.trim() || '',
      userEmail: row[2]?.trim() || '',
      userName: row[3]?.trim() || '',
      action: row[4]?.trim() || '',
      equipmentRef: row[5]?.trim() || '',
      previousValues: row[6] || '',
      updatedValues: row[7] || '',
    });
  });
  return logs.reverse();
}

// ---------- SETTINGS ----------

export async function getSettings(
  spreadsheetId: string,
  token: string
): Promise<PortalSettings> {
  const rows = await getRangeValues(
    spreadsheetId,
    `'${SHEET_TABS.SETTINGS}'!A2:D100`,
    token
  );
  const map = new Map<string, string>();
  rows.forEach((row) => {
    if (row[0]?.trim()) {
      map.set(row[0].trim(), row[1] ?? '');
    }
  });
  return {
    companyName: map.get('companyName') || DEFAULT_SETTINGS.companyName,
    appTitle: map.get('appTitle') || DEFAULT_SETTINGS.appTitle,
    appSubtitle: map.get('appSubtitle') || DEFAULT_SETTINGS.appSubtitle,
    logoDataUrl: map.get('logoDataUrl') ?? DEFAULT_SETTINGS.logoDataUrl,
    itSupportCanExport:
      map.has('itSupportCanExport')
        ? map.get('itSupportCanExport') === 'true'
        : DEFAULT_SETTINGS.itSupportCanExport,
    runningNoPrefix: map.get('runningNoPrefix') || DEFAULT_SETTINGS.runningNoPrefix,
  };
}

export async function updateSettings(
  spreadsheetId: string,
  token: string,
  nextSettings: Partial<PortalSettings>,
  actor: { email: string; name: string }
): Promise<PortalSettings> {
  return withSheetMutationLock(async () => {
    const current = await getSettings(spreadsheetId, token);
    const merged: PortalSettings = {
      ...current,
      ...nextSettings,
    };
    const now = new Date().toISOString();
    const rows = [
      ['Key', 'Value', 'Updated By', 'Updated At'],
      ['companyName', merged.companyName, actor.email, now],
      ['appTitle', merged.appTitle, actor.email, now],
      ['appSubtitle', merged.appSubtitle, actor.email, now],
      ['logoDataUrl', merged.logoDataUrl, actor.email, now],
      ['itSupportCanExport', String(merged.itSupportCanExport), actor.email, now],
      ['runningNoPrefix', merged.runningNoPrefix, actor.email, now],
    ];
    await updateRangeValues(spreadsheetId, `'${SHEET_TABS.SETTINGS}'!A1:D7`, rows, token);
    await appendAuditLog(spreadsheetId, token, {
      userEmail: actor.email,
      userName: actor.name,
      action: 'UPDATE_SETTINGS',
      equipmentRef: 'Portal Settings',
      previousValues: JSON.stringify({
        companyName: current.companyName,
        appTitle: current.appTitle,
        itSupportCanExport: current.itSupportCanExport,
        runningNoPrefix: current.runningNoPrefix,
      }),
      updatedValues: JSON.stringify({
        companyName: merged.companyName,
        appTitle: merged.appTitle,
        itSupportCanExport: merged.itSupportCanExport,
        runningNoPrefix: merged.runningNoPrefix,
        logoUpdated: nextSettings.logoDataUrl !== undefined,
      }),
    });
    return merged;
  });
}
