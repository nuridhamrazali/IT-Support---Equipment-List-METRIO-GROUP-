export function formatDateDmy(isoOrDate: string): string {
  const trimmed = (isoOrDate || '').trim();
  if (!trimmed) return '—';
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return `${iso[3]}/${iso[2]}/${iso[1]}`;
  }
  const dmy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    return `${dmy[1].padStart(2, '0')}/${dmy[2].padStart(2, '0')}/${dmy[3]}`;
  }
  return trimmed;
}

export function formatDateTimeReadable(iso: string): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export function formatRm(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `RM ${num.toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export type WarrantyHealthStatus = 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'NOT_SET';

export function computeWarrantyExpiryIso(startDateIso: string, periodLabel: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test((startDateIso || '').trim())) return '';
  const norm = (periodLabel || '').trim().toLowerCase();
  if (!norm || norm === 'no warranty' || norm === 'none' || norm === 'custom') return '';

  const yearMatch = norm.match(/(\d+)\s*(?:year|yr|y)\b/);
  const monthMatch = norm.match(/(\d+)\s*(?:month|mth|mo|m)\b/);

  const base = new Date(`${startDateIso}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return '';

  if (yearMatch) {
    base.setUTCFullYear(base.getUTCFullYear() + Number.parseInt(yearMatch[1], 10));
    return base.toISOString().slice(0, 10);
  }
  if (monthMatch) {
    base.setUTCMonth(base.getUTCMonth() + Number.parseInt(monthMatch[1], 10));
    return base.toISOString().slice(0, 10);
  }
  return '';
}

export function getWarrantyStatus(record: {
  warrantyPeriod?: string;
  warrantyExpiry?: string;
  requestDate?: string;
}): {
  status: WarrantyHealthStatus;
  expiryIso: string;
  daysRemaining: number | null;
  periodLabel: string;
} {
  const periodLabel = (record.warrantyPeriod || '').trim();
  let expiryIso = (record.warrantyExpiry || '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryIso) && periodLabel && record.requestDate) {
    expiryIso = computeWarrantyExpiryIso(record.requestDate, periodLabel);
  }

  if (periodLabel.toLowerCase() === 'no warranty') {
    return { status: 'NOT_SET', expiryIso: '', daysRemaining: null, periodLabel: 'No Warranty' };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryIso)) {
    return {
      status: 'NOT_SET',
      expiryIso: '',
      daysRemaining: null,
      periodLabel: periodLabel || 'Not Set',
    };
  }

  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const expiryParts = expiryIso.split('-').map((n) => Number.parseInt(n, 10));
  const expiryUtc = Date.UTC(expiryParts[0], expiryParts[1] - 1, expiryParts[2]);
  const daysRemaining = Math.round((expiryUtc - todayUtc) / 86_400_000);

  if (daysRemaining < 0) {
    return { status: 'EXPIRED', expiryIso, daysRemaining, periodLabel };
  }
  if (daysRemaining <= 60) {
    return { status: 'EXPIRING_SOON', expiryIso, daysRemaining, periodLabel };
  }
  return { status: 'ACTIVE', expiryIso, daysRemaining, periodLabel };
}

export function isSafeLogoDataUrl(url: string): boolean {
  if (!url) return false;
  return /^data:image\/(?:png|jpeg|jpg|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(url.trim());
}

/**
 * Optimizes an uploaded PNG/JPG/JPEG/SVG logo to fit safely inside a single Google Sheets cell (<40KB)
 * while strictly preserving its original aspect ratio.
 */
export async function processLogoFile(file: File): Promise<string> {
  const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Please upload a PNG, JPG, JPEG, or SVG logo file.');
  }

  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    if (/<script|on\w+\s*=|javascript:/i.test(text)) {
      throw new Error('SVG file contains unsupported scripting elements.');
    }
    const base64 = btoa(unescape(encodeURIComponent(text)));
    const dataUrl = `data:image/svg+xml;base64,${base64}`;
    if (dataUrl.length > 44000) {
      throw new Error('SVG file is too large for Google Sheets storage. Please keep SVG under 30KB.');
    }
    return dataUrl;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 220;
        let width = img.naturalWidth || maxDim;
        let height = img.naturalHeight || maxDim;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas compression unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        let output = canvas.toDataURL(mime, 0.86);
        if (output.length > 44000) {
          output = canvas.toDataURL('image/jpeg', 0.72);
        }
        if (output.length > 44000) {
          reject(new Error('Logo file could not be compressed under 32KB. Please use a simpler logo.'));
          return;
        }
        resolve(output);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
