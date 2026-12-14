import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  getBootstrapAdmin,
  hashPassword,
  requireAdmin,
  requireAuth,
  setBootstrapAdmin,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { generateEquipmentCsv, generateEquipmentXlsx } from './server/export.ts';
import { matchesCpuFilter } from './src/lib/specParser.ts';
import {
  addLookupItem,
  appendAuditLog,
  checkDuplicateEquipment,
  createEquipmentRecord,
  createMaintenanceLog,
  createMasterSpreadsheet,
  deleteEquipmentRecord,
  ensureMasterSheetSchema,
  ensureMasterSheetSchemaOnce,
  extractSpreadsheetId,
  getLinkedSpreadsheetId,
  getLinkedSpreadsheetMeta,
  getNextRunningNo,
  getSettings,
  hasServiceAccountConfig,
  listAuditLogs,
  listEquipment,
  listLookups,
  listMaintenanceLogs,
  listUsers,
  parseAmount,
  resolveGoogleToken,
  setLinkedSpreadsheet,
  SHEET_TABS,
  syncLegacyEquipmentTabIfEmpty,
  toggleLookupItemStatus,
  toIsoDate,
  updateEquipmentRecord,
  updateEquipmentWarranty,
  updateSettings,
  upsertSheetUser,
} from './server/sheets.ts';
import type { EquipmentRecord, PortalUser, UserRole, UserStatus } from './src/types/portal.ts';

const PORT = 3000;

function sanitizeUser(user: PortalUser & { passwordHash?: string }): PortalUser {
  return {
    id: user.id,
    rowIndex: user.rowIndex,
    username: user.username,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    lastLogin: user.lastLogin,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function validateLogoDataUrl(dataUrl: string): string {
  const trimmed = dataUrl.trim();
  if (!trimmed) return '';
  if (trimmed.length > 48000) {
    throw new Error(
      'Logo image exceeds Google Sheets cell storage limit. Please upload a smaller image (under 32KB).'
    );
  }
  const match = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|svg\+xml));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new Error('Only PNG, JPG, JPEG, and SVG logos are supported.');
  }
  if (match[1].toLowerCase() === 'image/svg+xml') {
    const decoded = Buffer.from(match[2], 'base64').toString('utf8');
    if (/<script|on\w+\s*=|javascript:/i.test(decoded)) {
      throw new Error('SVG contains disallowed scripting attributes.');
    }
  }
  return trimmed;
}

function getRequestSpreadsheetId(req: AuthenticatedRequest): string | null {
  const fromHeader = req.spreadsheetId ? extractSpreadsheetId(req.spreadsheetId) : '';
  return fromHeader || getLinkedSpreadsheetId();
}

function sendSheetsError(res: express.Response, err: unknown) {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  if (message === 'GOOGLE_SERVICE_ACCOUNT_REQUIRED') {
    res.status(428).json({
      error:
        'Google Service Account credentials are not configured in server environment secrets.',
      code: 'GOOGLE_SERVICE_ACCOUNT_REQUIRED',
    });
    return;
  }
  res.status(400).json({ error: message });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // ---------- AUTHENTICATION & BOOTSTRAP ROUTES ----------

  app.get('/api/auth/bootstrap', async (_req, res) => {
    const hasSA = hasServiceAccountConfig();
    const sheetId = getLinkedSpreadsheetId();
    let needsFirstRunAdmin = getBootstrapAdmin() === null;
    let companyName = 'METRIO GROUP';
    let appTitle = 'IT EQUIPMENT MASTER LIST';
    let appSubtitle = 'Internal IT Asset Management Portal';
    let logoDataUrl = '';

    if (hasSA && sheetId) {
      try {
        const token = await resolveGoogleToken();
        await ensureMasterSheetSchemaOnce(sheetId, token);
        const [users, settings] = await Promise.all([
          listUsers(sheetId, token),
          getSettings(sheetId, token),
        ]);
        const hasSheetAdmin = users.some(
          (u) => u.role === 'ADMIN' && u.status === 'ACTIVE' && Boolean(u.passwordHash)
        );
        needsFirstRunAdmin = !hasSheetAdmin && getBootstrapAdmin() === null;
        companyName = settings.companyName;
        appTitle = settings.appTitle;
        appSubtitle = settings.appSubtitle;
        logoDataUrl = settings.logoDataUrl;
      } catch (err) {
        console.warn('[auth/bootstrap] Google Sheets sync skipped:', err instanceof Error ? err.message : err);
      }
    }

    res.json({
      needsFirstRunAdmin,
      hasServiceAccount: hasSA,
      hasLinkedSpreadsheet: Boolean(sheetId),
      spreadsheetId: sheetId,
      companyName,
      appTitle,
      appSubtitle,
      logoDataUrl,
    });
  });

  app.post('/api/auth/setup-admin', async (req, res) => {
    try {
      if (getBootstrapAdmin() !== null) {
        res.status(409).json({ error: 'Initial administrator account has already been claimed.' });
        return;
      }

      const usernameRaw = String(req.body?.username || '').trim().toLowerCase();
      const name = String(req.body?.name || '').trim();
      const rawEmail = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        res.status(400).json({ error: 'Corporate email format is invalid.' });
        return;
      }

      const username = usernameRaw || (rawEmail ? rawEmail.split('@')[0] : '');
      const email = rawEmail || `${username}@metriogroup.local`;

      if (!username || !/^[a-z0-9._-]{3,40}$/i.test(username)) {
        res.status(400).json({
          error: 'Valid Admin Username is required (3–40 letters, numbers, dots, or underscores).',
        });
        return;
      }
      if (!name) {
        res.status(400).json({ error: 'Administrator Full Name is required.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters.' });
        return;
      }

      const passwordHash = hashPassword(password);
      const now = new Date().toISOString();
      const adminUser: PortalUser = {
        id: crypto.randomUUID(),
        username,
        name,
        email,
        role: 'ADMIN',
        status: 'ACTIVE',
        lastLogin: now,
        createdAt: now,
        updatedAt: now,
      };

      const sheetId = getLinkedSpreadsheetId();
      if (hasServiceAccountConfig() && sheetId) {
        const token = await resolveGoogleToken();
        await ensureMasterSheetSchemaOnce(sheetId, token, adminUser.email);
        const existingUsers = await listUsers(sheetId, token);
        if (existingUsers.some((u) => u.role === 'ADMIN' && u.status === 'ACTIVE' && u.passwordHash)) {
          res.status(409).json({ error: 'An administrator account already exists.' });
          return;
        }
        const saved = await upsertSheetUser(
          sheetId,
          token,
          {
            id: adminUser.id,
            username: adminUser.username,
            name: adminUser.name,
            email: adminUser.email,
            role: 'ADMIN',
            status: 'ACTIVE',
            passwordHash,
            lastLogin: now,
          },
          { email: adminUser.email, name: adminUser.name },
          'FIRST_RUN_ADMIN_SETUP'
        );
        const sessionToken = signSessionToken({
          userId: saved.id,
          email: saved.email,
          name: saved.name,
          role: saved.role,
          authMode: 'password',
        });
        const meta = getLinkedSpreadsheetMeta();
        res.json({
          token: sessionToken,
          user: sanitizeUser(saved),
          hasGoogleSheetsAccess: true,
          ...meta,
          authMode: 'password',
        });
        return;
      }

      setBootstrapAdmin({ user: adminUser, passwordHash });
      const sessionToken = signSessionToken({
        userId: adminUser.id,
        email: adminUser.email,
        name: adminUser.name,
        role: 'ADMIN',
        authMode: 'password',
      });
      const meta = getLinkedSpreadsheetMeta();
      res.json({
        token: sessionToken,
        user: adminUser,
        hasGoogleSheetsAccess: hasServiceAccountConfig(),
        ...meta,
        authMode: 'password',
      });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    try {
      const sheetId = getLinkedSpreadsheetId();
      if (!hasServiceAccountConfig() || !sheetId) {
        res.status(400).json({
          error:
            'Google Sheets database is not linked yet. Please ask your IT Administrator to complete portal setup first.',
        });
        return;
      }

      const username = String(req.body?.username || '').trim().toLowerCase();
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');

      if (!username || !/^[a-z0-9._-]{3,40}$/i.test(username)) {
        res.status(400).json({
          error: 'Valid Username is required (3–40 letters, numbers, dots, or underscores).',
        });
        return;
      }
      if (!name) {
        res.status(400).json({ error: 'Full Name is required.' });
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'A valid corporate email address is required.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters.' });
        return;
      }

      const token = await resolveGoogleToken();
      await ensureMasterSheetSchemaOnce(sheetId, token, email);
      const users = await listUsers(sheetId, token);

      const hasAdmin =
        getBootstrapAdmin() !== null ||
        users.some((u) => u.role === 'ADMIN' && u.status === 'ACTIVE' && Boolean(u.passwordHash));
      if (!hasAdmin) {
        res.status(400).json({
          error:
            'No Administrator account exists yet. Please complete Initialize Admin first.',
        });
        return;
      }

      if (users.some((u) => u.email === email)) {
        res.status(409).json({
          error: 'An account with this corporate email already exists or is awaiting approval.',
        });
        return;
      }
      if (users.some((u) => u.username && u.username === username)) {
        res.status(409).json({
          error: 'That username is already taken. Please choose a different username.',
        });
        return;
      }

      await upsertSheetUser(
        sheetId,
        token,
        {
          username,
          name,
          email,
          role: 'IT SUPPORT',
          status: 'PENDING',
          passwordHash: hashPassword(password),
        },
        { email, name },
        'USER_SIGNUP_REQUESTED'
      );

      res.status(201).json({
        message:
          'Access request submitted! Your account is now pending Administrator approval before you can sign in.',
      });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const identifier = String(req.body?.email || req.body?.username || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const rawExplicitSheetId = String(req.body?.spreadsheetId || '').trim();
      const explicitSheetId = rawExplicitSheetId ? extractSpreadsheetId(rawExplicitSheetId) : '';

      if (!identifier || !password) {
        res.status(400).json({ error: 'Username or email and password are required.' });
        return;
      }

      const sheetId = explicitSheetId || getLinkedSpreadsheetId();
      const envAdminPass = process.env.ADMIN_BOOT_PASSWORD?.trim();
      let hasActiveSheetAdmin = false;

      // Check Service Account against Google Sheet Users tab first
      if (sheetId && hasServiceAccountConfig()) {
        const token = await resolveGoogleToken();
        await ensureMasterSheetSchemaOnce(sheetId, token);
        const users = await listUsers(sheetId, token);
        hasActiveSheetAdmin = users.some(
          (u) => u.role === 'ADMIN' && u.status === 'ACTIVE' && Boolean(u.passwordHash)
        );
        const found = users.find(
          (u) => u.email === identifier || (u.username && u.username === identifier)
        );

        if (found) {
          if (found.status === 'PENDING') {
            res.status(403).json({
              error:
                'Your account is pending Administrator approval. Please wait for an Admin to activate your access.',
            });
            return;
          }
          if (found.status !== 'ACTIVE') {
            res.status(403).json({
              error: 'Your account has been deactivated. Contact a Metrio Group Administrator.',
            });
            return;
          }
          const envMatch =
            envAdminPass &&
            found.role === 'ADMIN' &&
            password.length === envAdminPass.length &&
            crypto.timingSafeEqual(Buffer.from(password), Buffer.from(envAdminPass));
          const hashMatch = found.passwordHash ? verifyPassword(password, found.passwordHash) : false;

          if (!envMatch && !hashMatch) {
            res.status(401).json({ error: 'Invalid credentials.' });
            return;
          }

          const updated = await upsertSheetUser(sheetId, token, {
            id: found.id,
            username: found.username,
            name: found.name,
            email: found.email,
            role: found.role,
            status: found.status,
            lastLogin: new Date().toISOString(),
          });

          const sessionToken = signSessionToken({
            userId: updated.id,
            email: updated.email,
            name: updated.name,
            role: updated.role,
            authMode: 'password',
          });
          const meta = getLinkedSpreadsheetMeta();
          res.json({
            token: sessionToken,
            user: sanitizeUser(updated),
            hasGoogleSheetsAccess: true,
            ...meta,
            authMode: 'password',
          });
          return;
        }
      }

      // Check in-memory bootstrap admin (prior to sheet connection)
      const bootstrap = getBootstrapAdmin();
      if (
        bootstrap &&
        (bootstrap.user.email === identifier ||
          (bootstrap.user.username && bootstrap.user.username === identifier))
      ) {
        const envMatch =
          envAdminPass &&
          password.length === envAdminPass.length &&
          crypto.timingSafeEqual(Buffer.from(password), Buffer.from(envAdminPass));
        const hashMatch = verifyPassword(password, bootstrap.passwordHash);
        if (!envMatch && !hashMatch) {
          res.status(401).json({ error: 'Invalid credentials.' });
          return;
        }
        bootstrap.user.lastLogin = new Date().toISOString();
        const sessionToken = signSessionToken({
          userId: bootstrap.user.id,
          email: bootstrap.user.email,
          name: bootstrap.user.name,
          role: 'ADMIN',
          authMode: 'password',
        });
        const meta = getLinkedSpreadsheetMeta();
        res.json({
          token: sessionToken,
          user: bootstrap.user,
          hasGoogleSheetsAccess: hasServiceAccountConfig(),
          ...meta,
          authMode: 'password',
        });
        return;
      }

      // Environment ADMIN_BOOT_PASSWORD fallback only when no active sheet Admin exists yet
      if (
        !hasActiveSheetAdmin &&
        envAdminPass &&
        password.length === envAdminPass.length &&
        crypto.timingSafeEqual(Buffer.from(password), Buffer.from(envAdminPass))
      ) {
        const now = new Date().toISOString();
        const fallbackEmail = identifier.includes('@') ? identifier : `${identifier}@metriogroup.local`;
        const adminUser: PortalUser = {
          id: crypto.randomUUID(),
          username: identifier.split('@')[0],
          name: identifier.split('@')[0] || 'Metrio Administrator',
          email: fallbackEmail,
          role: 'ADMIN',
          status: 'ACTIVE',
          lastLogin: now,
          createdAt: now,
          updatedAt: now,
        };
        const sessionToken = signSessionToken({
          userId: adminUser.id,
          email: adminUser.email,
          name: adminUser.name,
          role: 'ADMIN',
          authMode: 'password',
        });
        const meta = getLinkedSpreadsheetMeta();
        res.json({
          token: sessionToken,
          user: adminUser,
          hasGoogleSheetsAccess: hasServiceAccountConfig(),
          ...meta,
          authMode: 'password',
        });
        return;
      }

      if (!sheetId && !bootstrap) {
        res.status(401).json({
          error:
            'No authorized directory is connected yet. Please complete First-Run Administrator Setup.',
        });
        return;
      }

      res.status(401).json({ error: 'Invalid email or password.' });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid corporate email address.' });
      return;
    }

    const sheetId = getLinkedSpreadsheetId();
    if (hasServiceAccountConfig() && sheetId) {
      try {
        const token = await resolveGoogleToken();
        const users = await listUsers(sheetId, token);
        const match = users.find((u) => u.email === email);
        if (match) {
          await appendAuditLog(sheetId, token, {
            userEmail: email,
            userName: match.name,
            action: 'PASSWORD_RESET_REQUESTED',
            equipmentRef: email,
            previousValues: '',
            updatedValues: 'User submitted forgot-password recovery request',
          });
        }
      } catch {
        // Non-blocking audit attempt
      }
    }

    res.json({
      message:
        'If your email belongs to an authorized Metrio Group account, your password reset request has been logged. Please contact your Metrio Group IT Administrator to issue a new temporary password in User Management.',
    });
  });

  // ---------- WORKSPACE / GOOGLE SHEETS CONNECTION ----------

  app.get('/api/workspace/status', requireAuth, (_req: AuthenticatedRequest, res) => {
    const meta = getLinkedSpreadsheetMeta();
    const hasSA = hasServiceAccountConfig();
    res.json({
      ...meta,
      hasServiceAccount: hasSA,
      hasGoogleSheetsAccess: hasSA,
    });
  });

  app.post('/api/workspace/create-sheet', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const token = await resolveGoogleToken();
      const actor = req.sessionUser!;
      const title = String(req.body?.title || 'METRIO GROUP – IT Equipment Master List').trim();

      const created = await createMasterSpreadsheet(token, actor.email, title);
      const sheetId = created.spreadsheetId;

      // Persist bootstrap admin + current actor in Users tab
      const bootstrap = getBootstrapAdmin();
      if (bootstrap) {
        await upsertSheetUser(sheetId, token, {
          id: bootstrap.user.id,
          username: bootstrap.user.username,
          name: bootstrap.user.name,
          email: bootstrap.user.email,
          role: 'ADMIN',
          status: 'ACTIVE',
          passwordHash: bootstrap.passwordHash,
          lastLogin: bootstrap.user.lastLogin,
        });
      }

      const existingUsers = await listUsers(sheetId, token);
      if (!existingUsers.some((u) => u.email === actor.email)) {
        await upsertSheetUser(sheetId, token, {
          id: actor.userId,
          name: actor.name,
          email: actor.email,
          role: 'ADMIN',
          status: 'ACTIVE',
          lastLogin: new Date().toISOString(),
        });
      }

      await appendAuditLog(sheetId, token, {
        userEmail: actor.email,
        userName: actor.name,
        action: 'CREATE_MASTER_SHEET',
        equipmentRef: created.properties.title,
        previousValues: '',
        updatedValues: JSON.stringify({ spreadsheetId: sheetId }),
      });

      const meta = getLinkedSpreadsheetMeta();
      res.json(meta);
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.post('/api/workspace/link-sheet', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const token = await resolveGoogleToken();
      const actor = req.sessionUser!;
      const rawInput = String(req.body?.spreadsheetIdOrUrl || '').trim();
      if (!rawInput) {
        res.status(400).json({ error: 'Please enter a valid Google Spreadsheet ID or URL.' });
        return;
      }

      const sheetId = extractSpreadsheetId(rawInput);
      const meta = await ensureMasterSheetSchema(sheetId, token, actor.email);

      const bootstrap = getBootstrapAdmin();
      const existingUsers = await listUsers(sheetId, token);
      if (bootstrap && !existingUsers.some((u) => u.email === bootstrap.user.email)) {
        await upsertSheetUser(sheetId, token, {
          id: bootstrap.user.id,
          username: bootstrap.user.username,
          name: bootstrap.user.name,
          email: bootstrap.user.email,
          role: 'ADMIN',
          status: 'ACTIVE',
          passwordHash: bootstrap.passwordHash,
          lastLogin: bootstrap.user.lastLogin,
        });
      }

      const refreshedUsers = await listUsers(sheetId, token);
      if (!refreshedUsers.some((u) => u.email === actor.email)) {
        await upsertSheetUser(sheetId, token, {
          id: actor.userId,
          name: actor.name,
          email: actor.email,
          role: 'ADMIN',
          status: 'ACTIVE',
          lastLogin: new Date().toISOString(),
        });
      }

      await appendAuditLog(sheetId, token, {
        userEmail: actor.email,
        userName: actor.name,
        action: 'LINK_MASTER_SHEET',
        equipmentRef: meta.properties.title,
        previousValues: '',
        updatedValues: JSON.stringify({ spreadsheetId: sheetId }),
      });

      res.json(getLinkedSpreadsheetMeta());
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  // ---------- PORTAL DATA AGGREGATE ----------

  app.get('/api/portal/bootstrap', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const hasSA = hasServiceAccountConfig();
      const sheetId = getRequestSpreadsheetId(req);

      if (!hasSA || !sheetId) {
        res.json({
          needsSpreadsheet: !sheetId,
          needsServiceAccount: !hasSA,
        });
        return;
      }

      const token = await resolveGoogleToken();
      if (req.query.sync === '1') {
        await ensureMasterSheetSchema(sheetId, token, req.sessionUser!.email);
      } else {
        await ensureMasterSheetSchemaOnce(sheetId, token, req.sessionUser!.email);
      }

      const bootstrapAdmin = getBootstrapAdmin();
      if (bootstrapAdmin) {
        const existingUsers = await listUsers(sheetId, token);
        if (existingUsers.length === 0) {
          await upsertSheetUser(sheetId, token, {
            id: bootstrapAdmin.user.id,
            username: bootstrapAdmin.user.username,
            name: bootstrapAdmin.user.name,
            email: bootstrapAdmin.user.email,
            role: 'ADMIN',
            status: 'ACTIVE',
            passwordHash: bootstrapAdmin.passwordHash,
            lastLogin: bootstrapAdmin.user.lastLogin,
          });
        }
      }

      const isAdmin = req.sessionUser!.role === 'ADMIN';

      let [equipment, locations, departments, settings, users, auditLogs, maintenanceLogs] =
        await Promise.all([
          listEquipment(sheetId, token),
          listLookups(sheetId, token, SHEET_TABS.LOCATIONS),
          listLookups(sheetId, token, SHEET_TABS.DEPARTMENTS),
          getSettings(sheetId, token),
          isAdmin ? listUsers(sheetId, token) : Promise.resolve([]),
          isAdmin ? listAuditLogs(sheetId, token) : Promise.resolve([]),
          listMaintenanceLogs(sheetId, token),
        ]);

      if (equipment.length === 0) {
        const importedCount = await syncLegacyEquipmentTabIfEmpty(
          sheetId,
          token,
          req.sessionUser!.email
        );
        if (importedCount > 0) {
          [equipment, locations, departments] = await Promise.all([
            listEquipment(sheetId, token),
            listLookups(sheetId, token, SHEET_TABS.LOCATIONS),
            listLookups(sheetId, token, SHEET_TABS.DEPARTMENTS),
          ]);
        }
      }

      res.json({
        needsSpreadsheet: false,
        needsServiceAccount: false,
        workspace: getLinkedSpreadsheetMeta(),
        equipment,
        locations,
        departments,
        settings,
        users: users.map(sanitizeUser),
        auditLogs,
        maintenanceLogs,
      });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  // ---------- EQUIPMENT MASTER LIST ROUTES ----------

  app.get('/api/equipment', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const records = await listEquipment(sheetId, token);
      res.json({ records });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.get('/api/equipment/next-running-no', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const runningNo = await getNextRunningNo(sheetId, token);
      res.json({ runningNo });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.get('/api/equipment/check-duplicate', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const runningNo = String(req.query.runningNo || '');
      const serviceTagNo = String(req.query.serviceTagNo || '');
      const excludeId = req.query.excludeId ? String(req.query.excludeId) : undefined;
      const result = await checkDuplicateEquipment(
        sheetId,
        token,
        runningNo,
        serviceTagNo,
        excludeId
      );
      res.json(result);
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.post('/api/equipment', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const body = req.body || {};

      const payload = {
        requestDate: toIsoDate(String(body.requestDate || '')),
        loc: String(body.loc || '').trim(),
        dept: String(body.dept || '').trim(),
        name: String(body.name || '').trim(),
        historicalUser: String(body.historicalUser || '').trim(),
        pcNotebook: (String(body.pcNotebook || 'PC').trim() === 'Notebook' ? 'Notebook' : 'PC') as
          | 'PC'
          | 'Notebook',
        runningNo: String(body.runningNo || '').trim(),
        computerName: String(body.computerName || '').trim(),
        serviceTagNo: String(body.serviceTagNo || '').trim(),
        model: String(body.model || '').trim(),
        cpu: String(body.cpu || '').trim(),
        ram: String(body.ram || '').trim(),
        storage: String(body.storage || '').trim(),
        po: String(body.po || '').trim(),
        invoice: String(body.invoice || '').trim(),
        amountRm: parseAmount(body.amountRm),
        remarks: String(body.remarks || '').trim(),
        warrantyPeriod: String(body.warrantyPeriod || '').trim(),
        warrantyExpiry: toIsoDate(String(body.warrantyExpiry || '')),
      };

      if (!payload.requestDate || !payload.loc || !payload.dept || !payload.name || !payload.serviceTagNo || !payload.model) {
        res.status(400).json({
          error: 'Request Date, Location, Department, Name, Service Tag No., and Model are required.',
        });
        return;
      }

      const record = await createEquipmentRecord(sheetId, token, payload, {
        email: req.sessionUser!.email,
        name: req.sessionUser!.name,
      });

      res.status(201).json({ record });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.put('/api/equipment/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const body = req.body || {};

      const payload = {
        requestDate: toIsoDate(String(body.requestDate || '')),
        loc: String(body.loc || '').trim(),
        dept: String(body.dept || '').trim(),
        name: String(body.name || '').trim(),
        historicalUser: String(body.historicalUser || '').trim(),
        pcNotebook: (String(body.pcNotebook || 'PC').trim() === 'Notebook' ? 'Notebook' : 'PC') as
          | 'PC'
          | 'Notebook',
        runningNo: String(body.runningNo || '').trim(),
        computerName: String(body.computerName || '').trim(),
        serviceTagNo: String(body.serviceTagNo || '').trim(),
        model: String(body.model || '').trim(),
        cpu: String(body.cpu || '').trim(),
        ram: String(body.ram || '').trim(),
        storage: String(body.storage || '').trim(),
        po: String(body.po || '').trim(),
        invoice: String(body.invoice || '').trim(),
        amountRm: parseAmount(body.amountRm),
        remarks: String(body.remarks || '').trim(),
        warrantyPeriod: String(body.warrantyPeriod || '').trim(),
        warrantyExpiry: toIsoDate(String(body.warrantyExpiry || '')),
      };

      if (!payload.requestDate || !payload.loc || !payload.dept || !payload.name || !payload.runningNo || !payload.serviceTagNo || !payload.model) {
        res.status(400).json({
          error: 'Request Date, Location, Department, Name, Running No., Service Tag No., and Model are required.',
        });
        return;
      }

      const record = await updateEquipmentRecord(sheetId, token, String(req.params.id), payload, {
        email: req.sessionUser!.email,
        name: req.sessionUser!.name,
      });

      res.json({ record });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.patch('/api/equipment/:id/warranty', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const warrantyPeriod = String(req.body?.warrantyPeriod || '').trim();
      const warrantyExpiry = toIsoDate(String(req.body?.warrantyExpiry || ''));

      const record = await updateEquipmentWarranty(
        sheetId,
        token,
        String(req.params.id),
        warrantyPeriod,
        warrantyExpiry,
        {
          email: req.sessionUser!.email,
          name: req.sessionUser!.name,
        }
      );
      res.json({ record });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.delete('/api/equipment/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      await deleteEquipmentRecord(sheetId, token, String(req.params.id), {
        email: req.sessionUser!.email,
        name: req.sessionUser!.name,
      });
      res.json({ ok: true });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  // ---------- DEVICE MAINTENANCE LOGS ----------

  app.get('/api/maintenance', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const logs = await listMaintenanceLogs(sheetId, token);
      res.json({ logs });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.post('/api/maintenance', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const body = req.body || {};
      const equipmentId = String(body.equipmentId || '').trim();
      const runningNo = String(body.runningNo || '').trim();
      const serviceTagNo = String(body.serviceTagNo || '').trim();
      const maintenanceDate = toIsoDate(String(body.maintenanceDate || '')) || new Date().toISOString().slice(0, 10);
      const category = String(body.category || '').trim();
      const description = String(body.description || '').trim();
      const performedBy = String(body.performedBy || req.sessionUser!.name).trim();
      const costRm = parseAmount(body.costRm);

      if ((!equipmentId && !serviceTagNo) || !category || !description) {
        res.status(400).json({
          error: 'Device reference, maintenance type, and repair/upgrade details are required.',
        });
        return;
      }

      const token = await resolveGoogleToken();
      const log = await createMaintenanceLog(
        sheetId,
        token,
        {
          equipmentId,
          runningNo,
          serviceTagNo,
          maintenanceDate,
          category,
          description,
          performedBy,
          costRm,
        },
        {
          email: req.sessionUser!.email,
          name: req.sessionUser!.name,
        }
      );

      res.status(201).json({ log });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  // ---------- REPORTS & EXPORT ----------

  app.post('/api/reports/export', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const settings = await getSettings(sheetId, token);

      if (req.sessionUser!.role !== 'ADMIN' && !settings.itSupportCanExport) {
        res.status(403).json({
          error: 'Export permission is currently restricted to Administrators in Settings.',
        });
        return;
      }

      const format = req.body?.format === 'csv' ? 'csv' : 'xlsx';
      const scope = String(req.body?.scope || 'all');
      const filters = req.body?.filters || {};

      let records: EquipmentRecord[] = await listEquipment(sheetId, token);

      if (scope === 'department' && filters.dept) {
        records = records.filter((r) => r.dept === filters.dept);
      } else if (scope === 'location' && filters.loc) {
        records = records.filter((r) => r.loc === filters.loc);
      } else if (scope === 'type' && filters.pcNotebook) {
        records = records.filter((r) => r.pcNotebook === filters.pcNotebook);
      } else if (scope === 'dateRange') {
        const from = filters.dateFrom ? toIsoDate(String(filters.dateFrom)) : '';
        const to = filters.dateTo ? toIsoDate(String(filters.dateTo)) : '';
        records = records.filter((r) => {
          if (from && r.requestDate < from) return false;
          if (to && r.requestDate > to) return false;
          return true;
        });
      } else if (scope === 'filtered') {
        const q = String(filters.search || '').trim().toLowerCase();
        const loc = String(filters.loc || '');
        const dept = String(filters.dept || '');
        const pcNotebook = String(filters.pcNotebook || '');
        const cpuFilter = String(filters.cpu || '').trim().toLowerCase();
        const ramFilter = String(filters.ram || '').trim().toLowerCase();
        const storageFilter = String(filters.storage || '').trim().toLowerCase();
        const from = filters.dateFrom ? toIsoDate(String(filters.dateFrom)) : '';
        const to = filters.dateTo ? toIsoDate(String(filters.dateTo)) : '';

        records = records.filter((r) => {
          if (loc && r.loc !== loc) return false;
          if (dept && r.dept !== dept) return false;
          if (pcNotebook && r.pcNotebook !== pcNotebook) return false;
          if (cpuFilter && !matchesCpuFilter(r.cpu, cpuFilter)) return false;
          if (ramFilter && !(r.ram || '').toLowerCase().includes(ramFilter)) return false;
          if (storageFilter && !(r.storage || '').toLowerCase().includes(storageFilter)) return false;
          if (from && r.requestDate < from) return false;
          if (to && r.requestDate > to) return false;
          if (q) {
            const tokens = q.split(/\s+/).filter(Boolean);
            const typeAliases =
              r.pcNotebook === 'PC' ? 'pc computer desktop' : 'notebook laptop';
            const hay = [
              typeAliases,
              r.name,
              r.historicalUser,
              r.computerName,
              r.serviceTagNo,
              r.runningNo,
              r.model,
              r.cpu || '',
              r.ram || '',
              r.storage || '',
              r.loc,
              r.dept,
              r.po,
              r.invoice,
              r.remarks,
            ]
              .join(' ')
              .toLowerCase();
            if (!tokens.every((tok) => hay.includes(tok))) return false;
          }
          return true;
        });
      }

      const now = new Date();
      const yyyymmdd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
        now.getDate()
      ).padStart(2, '0')}`;
      const filename = `IT_Equipment_Master_List_${yyyymmdd}.${format}`;

      await appendAuditLog(sheetId, token, {
        userEmail: req.sessionUser!.email,
        userName: req.sessionUser!.name,
        action: 'EXPORT_REPORT',
        equipmentRef: filename,
        previousValues: '',
        updatedValues: JSON.stringify({
          format,
          scope,
          recordCount: records.length,
        }),
      });

      if (format === 'csv') {
        const csv = generateEquipmentCsv(records);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(csv);
        return;
      }

      const xlsxBuffer = await generateEquipmentXlsx(records, settings.companyName);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(xlsxBuffer);
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  // ---------- USER MANAGEMENT (ADMIN ONLY) ----------

  app.get('/api/users', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const users = await listUsers(sheetId, token);
      res.json({ users: users.map(sanitizeUser) });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.post('/api/users', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const role: UserRole = req.body?.role === 'ADMIN' ? 'ADMIN' : 'IT SUPPORT';
      const rawStatus = String(req.body?.status || '').toUpperCase();
      const status: UserStatus =
        rawStatus === 'PENDING' ? 'PENDING' : rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const password = String(req.body?.password || '');

      if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Valid name and email are required.' });
        return;
      }
      if (password && password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters if provided.' });
        return;
      }

      const existing = await listUsers(sheetId, token);
      if (existing.some((u) => u.email === email)) {
        res.status(409).json({ error: `A user with email "${email}" already exists.` });
        return;
      }

      const user = await upsertSheetUser(
        sheetId,
        token,
        {
          name,
          email,
          role,
          status,
          passwordHash: password ? hashPassword(password) : '',
        },
        { email: req.sessionUser!.email, name: req.sessionUser!.name },
        'CREATE_USER'
      );

      res.status(201).json({ user: sanitizeUser(user) });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.put('/api/users/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const targetId = String(req.params.id);
      const users = await listUsers(sheetId, token);
      const existing = users.find((u) => u.id === targetId);
      if (!existing) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const nextName = String(req.body?.name ?? existing.name).trim();
      const nextRole: UserRole =
        req.body?.role === 'ADMIN' || req.body?.role === 'IT SUPPORT'
          ? req.body.role
          : existing.role;
      const reqStatus = req.body?.status;
      const nextStatus: UserStatus =
        reqStatus === 'ACTIVE' || reqStatus === 'PENDING' || reqStatus === 'INACTIVE'
          ? reqStatus
          : existing.status;
      const newPassword = req.body?.newPassword ? String(req.body.newPassword) : undefined;

      if (existing.email === req.sessionUser!.email && nextStatus !== 'ACTIVE') {
        res.status(400).json({ error: 'You cannot deactivate your own Administrator account.' });
        return;
      }
      if (newPassword !== undefined && newPassword.length < 8) {
        res.status(400).json({ error: 'Reset password must be at least 8 characters.' });
        return;
      }

      const auditAction =
        newPassword !== undefined
          ? 'RESET_USER_PASSWORD'
          : existing.status === 'PENDING' && nextStatus === 'ACTIVE'
          ? 'APPROVE_USER'
          : existing.status === 'PENDING' && nextStatus === 'INACTIVE'
          ? 'REJECT_USER'
          : existing.status !== nextStatus && nextStatus === 'INACTIVE'
          ? 'DEACTIVATE_USER'
          : 'UPDATE_USER';

      const updated = await upsertSheetUser(
        sheetId,
        token,
        {
          id: existing.id,
          username: existing.username,
          name: nextName,
          email: existing.email,
          role: nextRole,
          status: nextStatus,
          passwordHash: newPassword !== undefined ? hashPassword(newPassword) : undefined,
        },
        { email: req.sessionUser!.email, name: req.sessionUser!.name },
        auditAction
      );

      res.json({ user: sanitizeUser(updated) });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  // ---------- AUDIT LOGS (ADMIN ONLY, READ-ONLY) ----------

  app.get('/api/audit-logs', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const logs = await listAuditLogs(sheetId, token);
      res.json({ logs });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  // ---------- SETTINGS, LOCATIONS & DEPARTMENTS ----------

  app.get('/api/settings', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const [settings, locations, departments] = await Promise.all([
        getSettings(sheetId, token),
        listLookups(sheetId, token, SHEET_TABS.LOCATIONS),
        listLookups(sheetId, token, SHEET_TABS.DEPARTMENTS),
      ]);
      res.json({ settings, locations, departments });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.put('/api/settings', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const body = req.body || {};

      const patch: Record<string, unknown> = {};
      if (body.companyName !== undefined) patch.companyName = String(body.companyName).trim() || 'METRIO GROUP';
      if (body.appTitle !== undefined) patch.appTitle = String(body.appTitle).trim() || 'IT EQUIPMENT MASTER LIST';
      if (body.appSubtitle !== undefined) patch.appSubtitle = String(body.appSubtitle).trim();
      if (body.itSupportCanExport !== undefined) patch.itSupportCanExport = Boolean(body.itSupportCanExport);
      if (body.runningNoPrefix !== undefined) patch.runningNoPrefix = String(body.runningNoPrefix).trim() || 'MG-IT-';
      if (body.logoDataUrl !== undefined) {
        patch.logoDataUrl = validateLogoDataUrl(String(body.logoDataUrl));
      }

      const settings = await updateSettings(sheetId, token, patch, {
        email: req.sessionUser!.email,
        name: req.sessionUser!.name,
      });
      res.json({ settings });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.post('/api/locations', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const code = String(req.body?.code || '').trim();
      const name = String(req.body?.name || '').trim();
      if (!code || !name) {
        res.status(400).json({ error: 'Location code and name are required.' });
        return;
      }
      const item = await addLookupItem(sheetId, token, SHEET_TABS.LOCATIONS, code, name, {
        email: req.sessionUser!.email,
        name: req.sessionUser!.name,
      });
      res.status(201).json({ item });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.put('/api/locations/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const status = req.body?.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const item = await toggleLookupItemStatus(
        sheetId,
        token,
        SHEET_TABS.LOCATIONS,
        String(req.params.id),
        status,
        { email: req.sessionUser!.email, name: req.sessionUser!.name }
      );
      res.json({ item });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.post('/api/departments', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const code = String(req.body?.code || '').trim();
      const name = String(req.body?.name || '').trim();
      if (!code || !name) {
        res.status(400).json({ error: 'Department code and name are required.' });
        return;
      }
      const item = await addLookupItem(sheetId, token, SHEET_TABS.DEPARTMENTS, code, name, {
        email: req.sessionUser!.email,
        name: req.sessionUser!.name,
      });
      res.status(201).json({ item });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  app.put('/api/departments/:id', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const sheetId = getRequestSpreadsheetId(req);
      if (!sheetId) {
        res.status(400).json({ error: 'Google Spreadsheet is not linked yet.' });
        return;
      }
      const token = await resolveGoogleToken();
      const status = req.body?.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const item = await toggleLookupItemStatus(
        sheetId,
        token,
        SHEET_TABS.DEPARTMENTS,
        String(req.params.id),
        status,
        { email: req.sessionUser!.email, name: req.sessionUser!.name }
      );
      res.json({ item });
    } catch (err) {
      sendSheetsError(res, err);
    }
  });

  // ---------- VITE / STATIC SERVING ----------

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`METRIO GROUP IT Equipment Master List running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
