import ExcelJS from 'exceljs';
import {
  EQUIPMENT_COLUMN_HEADERS,
  type EquipmentRecord,
} from '../src/types/portal.ts';
import { toSheetDisplayDate } from './sheets.ts';

function parseDateForExcel(isoDate: string): Date | string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return toSheetDisplayDate(isoDate);
  const year = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10) - 1;
  const day = Number.parseInt(m[3], 10);
  return new Date(Date.UTC(year, month, day));
}

const EXPORT_HEADERS = [
  ...EQUIPMENT_COLUMN_HEADERS,
  'CPU',
  'RAM',
  'SSD / HDD',
  'Warranty Period',
  'Warranty Expiry',
] as const;

export async function generateEquipmentXlsx(
  records: EquipmentRecord[],
  companyName = 'METRIO GROUP'
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = companyName;
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Equipment Master List', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = EXPORT_HEADERS.map((header) => ({
    header,
    key: header,
    width: Math.max(header.length + 5, 14),
  }));

  // Style Header Row
  const headerRow = sheet.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0C4319' },
    };
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'left',
    };
    cell.border = {
      bottom: { style: 'medium', color: { argb: 'FF9E8356' } },
      top: { style: 'thin', color: { argb: 'FF082F12' } },
      left: { style: 'thin', color: { argb: 'FF145324' } },
      right: { style: 'thin', color: { argb: 'FF145324' } },
    };
  });

  // Track max character length per column for auto-width
  const colLengths = EXPORT_HEADERS.map((h) => h.length);

  records.forEach((rec, idx) => {
    const rowValues: unknown[] = [
      parseDateForExcel(rec.requestDate),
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
      rec.cpu || '',
      rec.ram || '',
      rec.storage || '',
      rec.warrantyPeriod || '',
      rec.warrantyExpiry ? toSheetDisplayDate(rec.warrantyExpiry) : '',
    ];

    const row = sheet.addRow(rowValues);
    row.height = 22;

    const isEven = idx % 2 === 1;

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (isEven) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF7F8F5' },
        };
      }
      cell.font = {
        name: 'Calibri',
        size: 10,
        color: { argb: 'FF082F12' },
      };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8E0' } },
        right: { style: 'thin', color: { argb: 'FFEAF0E8' } },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };

      if (colNumber === 1) {
        cell.numFmt = 'dd/mm/yyyy';
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNumber === 13) {
        cell.numFmt = '"RM "#,##0.00';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }

      const displayLen =
        colNumber === 1
          ? 12
          : colNumber === 13
          ? `RM ${rec.amountRm.toFixed(2)}`.length + 2
          : String(rowValues[colNumber - 1] ?? '').length;
      if (displayLen > colLengths[colNumber - 1]) {
        colLengths[colNumber - 1] = displayLen;
      }
    });
  });

  // Apply automatic column widths
  colLengths.forEach((len, idx) => {
    const col = sheet.getColumn(idx + 1);
    col.width = Math.min(48, Math.max(12, len + 4));
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function csvEscape(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateEquipmentCsv(records: EquipmentRecord[]): string {
  const headerLine = EXPORT_HEADERS.map(csvEscape).join(',');
  const lines = records.map((rec) =>
    [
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
      rec.amountRm.toFixed(2),
      rec.remarks,
      rec.cpu || '',
      rec.ram || '',
      rec.storage || '',
      rec.warrantyPeriod || '',
      rec.warrantyExpiry ? toSheetDisplayDate(rec.warrantyExpiry) : '',
    ]
      .map(csvEscape)
      .join(',')
  );
  return `\uFEFF${[headerLine, ...lines].join('\r\n')}`;
}
