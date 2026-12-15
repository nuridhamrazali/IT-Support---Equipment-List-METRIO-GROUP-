export type UserRole = 'ADMIN' | 'IT SUPPORT';
export type UserStatus = 'ACTIVE' | 'PENDING' | 'INACTIVE';
export type EquipmentType = 'PC' | 'Notebook';

export interface EquipmentRecord {
  id: string;
  rowIndex?: number;
  requestDate: string; // ISO YYYY-MM-DD internally, formatted DD/MM/YYYY in display & Sheets & Excel
  loc: string;
  dept: string;
  name: string;
  historicalUser: string;
  pcNotebook: EquipmentType;
  runningNo: string;
  computerName: string;
  serviceTagNo: string;
  model: string;
  cpu?: string;
  ram?: string;
  storage?: string;
  po: string;
  invoice: string;
  amountRm: number;
  remarks: string;
  warrantyPeriod?: string;
  warrantyExpiry?: string; // ISO YYYY-MM-DD
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

export const MAINTENANCE_CATEGORIES = [
  'Replace Screen',
  'Replace Keyboard',
  'Upgrade RAM',
  'Replace HDD to SSD',
  'Battery Replacement',
  'Charger / Power Adapter',
  'Motherboard / Hardware Repair',
  'OS Reinstall / Thermal Cleaning',
  'Other Maintenance',
] as const;

export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];

export interface MaintenanceLogEntry {
  id: string;
  equipmentId: string;
  runningNo: string;
  serviceTagNo: string;
  maintenanceDate: string; // ISO YYYY-MM-DD
  category: string;
  description: string;
  performedBy: string;
  costRm: number;
  createdBy: string;
  createdAt: string;
}

export interface PortalUser {
  id: string;
  rowIndex?: number;
  username?: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  lastLogin: string;
  createdAt: string;
  updatedAt: string;
}

export interface LookupItem {
  id: string;
  rowIndex?: number;
  code: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userEmail: string;
  userName: string;
  action: string;
  equipmentRef: string;
  previousValues: string;
  updatedValues: string;
}

export interface PortalSettings {
  companyName: string;
  appTitle: string;
  appSubtitle: string;
  logoDataUrl: string;
  itSupportCanExport: boolean;
  runningNoPrefix: string;
}

export interface AuthSession {
  token: string;
  user: PortalUser;
  hasGoogleSheetsAccess: boolean;
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  spreadsheetUrl: string | null;
  authMode: 'password';
}

export interface AuthBootstrapStatus {
  needsFirstRunAdmin: boolean;
  hasServiceAccount: boolean;
  hasLinkedSpreadsheet: boolean;
  spreadsheetId: string | null;
  companyName: string;
  appTitle: string;
  appSubtitle: string;
  logoDataUrl: string;
}

export const EQUIPMENT_COLUMN_HEADERS = [
  'Purchase Date',
  'Loc.',
  'Dept.',
  'Name',
  'Historical User',
  'PC / Notebook',
  'Running No.',
  'Computer Name',
  'Service Tag No.',
  'Model',
  'CPU',
  'RAM',
  'SSD / HDD',
  'PO',
  'Invoice',
  'Amount (RM)',
  'Remarks',
] as const;
