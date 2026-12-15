import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { PortalUser, UserRole } from '../src/types/portal.ts';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;

  const seedParts = [
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() || '',
    process.env.GOOGLE_PRIVATE_KEY?.trim() || '',
    process.env.GOOGLE_SPREADSHEET_ID?.trim() || '',
    process.env.ADMIN_BOOT_PASSWORD?.trim() || '',
  ].filter(Boolean);

  if (seedParts.length > 0) {
    return crypto
      .createHmac('sha256', 'metrio-it-portal-session-fallback-v1')
      .update(seedParts.join('|'))
      .digest('hex');
  }

  return EPHEMERAL_SESSION_SECRET;
}

export interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  authMode: 'password';
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  sessionUser?: SessionPayload;
  spreadsheetId?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12 hours
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, providedSig] = token.split('.');
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// In-memory bootstrap store for first-run Admin prior to linking a Google Sheet
export interface BootstrapAdminRecord {
  user: PortalUser;
  passwordHash: string;
}

let bootstrapAdmin: BootstrapAdminRecord | null = null;

export function getBootstrapAdmin(): BootstrapAdminRecord | null {
  return bootstrapAdmin;
}

export function setBootstrapAdmin(record: BootstrapAdminRecord | null): void {
  bootstrapAdmin = record;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.sessionUser = session;
  const sheetIdHeader = req.headers['x-spreadsheet-id'];
  if (typeof sheetIdHeader === 'string' && sheetIdHeader.trim()) {
    req.spreadsheetId = sheetIdHeader.trim();
  }
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.sessionUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.sessionUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'Administrator privileges are required for this action.' });
    return;
  }
  next();
}
