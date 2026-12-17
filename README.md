# METRIO GROUP – IT Equipment Master List

Internal IT Asset Management Portal for **Metrio Group**, built with React, TypeScript, Express, and **Google Sheets** as the live database.

---

## Key Features

- **Dashboard:** Real-time summary of total equipment, laptops vs. desktops, total asset spend (RM), and breakdowns by location and department.
- **Equipment Master List:** Searchable, sortable, and filterable inventory table (`Purchase Date`, `Loc.`, `Dept.`, `Name`, `PC / Notebook`, `Running No.`, `Computer Name`, `Service Tag No.`, `Model`, `CPU`, `RAM`, `SSD / HDD`, `PO`, `Invoice`, `Amount (RM)`, `Remarks`) with full-details modal and duplicate detection.
- **Add & Edit Equipment:** Auto-generated running numbers (`MG-IT-...`), hardware specification fields (`CPU`, `RAM`, `SSD / HDD`), and automatic warranty expiry calculation.
- **Warranty / Maintenance:** Manage warranty coverage periods and expiry statuses (`Active`, `Expiring Soon`, `Expired`) and record hardware repairs, upgrades, and servicing costs directly to Google Sheets.
- **Maintenance Logs (Admin):** Read-only inspection view by device or chronological repair timeline with Assigned Staff, Service Tag, Model, Warranty, Location, Spec, Last Repair Date, and Total Repair Spend.
- **Reports & Export:** Audit-ready **Excel (`.xlsx`)** and **CSV (`.csv`)** exports filtered by department, location, device type, purchase date range, or combined filters.
- **User Management & Role-Based Access (Admin):** First-run admin setup, staff registration with Admin approval workflow, password resets, and role separation (`ADMIN` vs. `IT SUPPORT`).
- **Branding & Settings (Admin):** Customize company name, title, running number prefix, export permissions, locations/departments lookup tables, and company logo (automatically reflected in the sidebar, login page, and browser favicon).

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Motion, Recharts, Three.js
- **Backend / API:** Node.js, Express (`server/app.ts`), stateless HMAC session tokens (`server/auth.ts`)
- **Database:** Google Sheets API v4 via Google Service Account (`server/sheets.ts`)
- **Exports:** ExcelJS (`.xlsx`) and RFC 4180 UTF-8 `.csv` (`server/export.ts`)
- **Hosting:** Vercel Serverless Functions (`api/index.ts`, `vercel.json`) or Node (`server.ts`)

---

## Google Sheets Database Tabs

When linked to a Google Spreadsheet, the backend automatically initializes and maintains these tabs:

| Tab Name | Purpose |
| --- | --- |
| `Equipment` | Master inventory records, hardware specs, and warranty metadata |
| `Maintenance Logs` | Hardware repair, servicing, and upgrade history per asset |
| `Users` | Portal accounts, hashed passwords, roles, and approval status |
| `Locations` | Active/inactive office & site codes |
| `Departments` | Active/inactive department codes |
| `Audit Logs` | Activity trail for equipment edits, warranty updates, and exports |
| `Settings` | Portal branding, running number prefix, and export permissions |

---

## Environment Variables

Copy `.env.example` to `.env` for local development, or configure these in **Vercel → Project Settings → Environment Variables**:

| Variable | Required | Description |
| --- | --- | --- |
| `GOOGLE_SPREADSHEET_ID` | Yes | Target Google Sheet ID (or full Google Sheets URL) |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Yes | Google Cloud Service Account `client_email` (share the Google Sheet with this email as **Editor**) |
| `GOOGLE_PRIVATE_KEY` | Yes | Service Account `private_key` from the JSON key file (`-----BEGIN PRIVATE KEY-----...`) |
| `SESSION_SECRET` | Recommended | Random 32+ character string for signing persistent session tokens across serverless cold starts |
| `ADMIN_BOOT_PASSWORD` | Optional | Initial Administrator bootstrap password override |

---

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. Create .env from .env.example and fill in your Google credentials
cp .env.example .env

# 3. Start development server (Express + Vite on port 3000)
npm run dev

# 4. Type-check and build
npm run lint
npm run build
```

---

## Deploying to Vercel

`vercel.json` and `/api/index.ts` are preconfigured for Vercel (`framework: "vite"`, `buildCommand: "npm run build"`, `outputDirectory: "dist"`, `/api/*` routed to `/api/index`).

1. **Prepare Google Cloud & Sheet:**
   - Enable **Google Sheets API** in your Google Cloud project.
   - Create a **Service Account** and download its **JSON key**.
   - Open your Google Sheet → **Share** → add the Service Account `client_email` as **Editor** (keep General access **Restricted**).
2. **Import to Vercel:**
   - Push this repository to GitHub and import it at [vercel.com/new](https://vercel.com/new).
3. **Configure Environment Variables:**
   - In **Settings → Environment Variables**, add `GOOGLE_SPREADSHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, and `SESSION_SECRET` (and optionally `ADMIN_BOOT_PASSWORD`).
4. **Deploy / Redeploy:**
   - Trigger a deployment (or **Deployments → `...` → Redeploy** after updating environment variables).
   - Verify `/api/health` returns `{"ok":true}` and sign in on your Vercel URL.
