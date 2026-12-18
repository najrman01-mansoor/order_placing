import { LotItem, OrderRecord, OrderStatus } from '../types';

export const LOCKED_CLIENT_STATUSES: OrderStatus[] = [
  'Production Planned',
  'Dispatched',
  'Delivered',
  'Cancelled',
  'Rejected',
];

export const EDITABLE_CLIENT_STATUSES: OrderStatus[] = [
  'Submitted',
  'Under Review',
  'Confirmed',
];

export function isOrderEditableByClient(status: OrderStatus): boolean {
  return EDITABLE_CLIENT_STATUSES.includes(status);
}

export function getTodayDateISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTomorrowDateISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getYesterdayDateISO(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateDDMMYYYY(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
}

export function getCurrentSubmissionStrings(): {
  submissionDate: string;
  submissionTime: string;
  isoTimestamp: string;
} {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return {
    submissionDate: `${dd}-${mm}-${yyyy}`,
    submissionTime: `${hh}:${min}:${ss}`,
    isoTimestamp: `${dd}-${mm}-${yyyy} ${hh}:${min}:${ss}`,
  };
}

export function generateOrderId(orderDateISO: string): string {
  const compactDate = orderDateISO.replace(/-/g, '');
  const randomDigits = Math.floor(1000 + Math.random() * 9000);
  const suffix = Date.now().toString(36).slice(-3).toUpperCase();
  return `SHJ-${compactDate}-${randomDigits}${suffix}`;
}

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${Date.now()}-${rand}`;
}

export function isValidMobileNumber(mobile: string): boolean {
  const cleaned = mobile.trim();
  if (!/^[0-9+\-\s]{10,16}$/.test(cleaned)) return false;
  const digitsOnly = cleaned.replace(/\D/g, '');
  return digitsOnly.length >= 10 && digitsOnly.length <= 15;
}

export function isValid24HourTime(value: string): boolean {
  if (value.trim() === '') return true;
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.trim());
}

export function formatAutoTimeInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

export function normalizeTimeOnBlur(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (digits.length === 0) return '';
  if (digits.length === 3) {
    // e.g. "930" -> "09:30" when first digit > 2
    if (Number(digits[0]) > 2) {
      return `0${digits[0]}:${digits.slice(1)}`;
    }
    return `${digits.slice(0, 2)}:0${digits.slice(2)}`;
  }
  if (digits.length === 4) {
    return `${digits.slice(0, 2)}:${digits.slice(2)}`;
  }
  return value.trim();
}

export function validateLots(lots: LotItem[]): string | null {
  if (lots.length < 1 || lots.length > 6) {
    return 'Each order must contain between 1 and 6 lots.';
  }
  for (let i = 0; i < lots.length; i++) {
    const lot = lots[i];
    if (!Number.isFinite(lot.quantity) || lot.quantity <= 0) {
      return `Lot ${i + 1}: Please enter a valid positive numeric quantity.`;
    }
    if (lot.quantity > 100000) {
      return `Lot ${i + 1}: Quantity cannot exceed 100,000.`;
    }
    if (!lot.product || lot.product.trim().length < 2) {
      return `Lot ${i + 1}: Please select a radiopharmaceutical product.`;
    }
    if (lot.unit !== 'mCi' && lot.unit !== 'Dose') {
      return `Lot ${i + 1}: Unit must be mCi or Dose.`;
    }
    if (!isValid24HourTime(lot.calibrationTime)) {
      return `Lot ${i + 1}: Calibration Time must be in 24-hour HH:MM format (e.g., 14:30) or left blank.`;
    }
  }
  return null;
}

export function getLotOrdinalLabel(nextLotNumber: number): string {
  switch (nextLotNumber) {
    case 2:
      return '+ ADD SECOND LOT';
    case 3:
      return '+ ADD THIRD LOT';
    case 4:
      return '+ ADD FOURTH LOT';
    case 5:
      return '+ ADD FIFTH LOT';
    case 6:
      return '+ ADD SIXTH LOT';
    default:
      return '+ ADD LOT';
  }
}

export function summarizeProducts(lots: LotItem[]): string {
  const unique = Array.from(new Set(lots.map((l) => l.product).filter(Boolean)));
  if (unique.length === 0) return '—';
  if (unique.length === 1) return unique[0];
  return `${unique[0]} + ${unique.length - 1} more`;
}

export function buildWhatsappTemplatePayload(params: {
  recipientPhone: string;
  templateName: string;
  orderId: string;
  clientName: string;
  orderDate: string;
  status: string;
  totalLots: number;
  note?: string;
}): Record<string, unknown> {
  return {
    messaging_product: 'whatsapp',
    to: params.recipientPhone.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: params.templateName,
      language: { code: 'en' },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: params.clientName },
            { type: 'text', text: params.orderId },
            { type: 'text', text: formatDateDDMMYYYY(params.orderDate) },
            { type: 'text', text: String(params.totalLots) },
            { type: 'text', text: params.status },
            ...(params.note ? [{ type: 'text', text: params.note }] : []),
          ],
        },
      ],
    },
  };
}

export function exportOrdersMasterCSV(orders: OrderRecord[]): void {
  const headers = [
    'Order ID',
    'Client ID',
    'Client Name',
    'Mobile Number',
    'Order Date',
    'Submission Date',
    'Submission Time',
    'Total Lots',
    'Order Status',
    'Last Updated',
  ];
  const rows = orders.map((o) => [
    o.orderId,
    o.clientId,
    o.clientName,
    o.mobileNumber,
    formatDateDDMMYYYY(o.orderDate),
    o.submissionDate,
    o.submissionTime,
    String(o.totalLots),
    o.status,
    o.updatedAt ? o.updatedAt.toDate().toISOString() : o.submissionDate,
  ]);
  downloadCsv(`shreeji_order_master_${getTodayDateISO()}.csv`, headers, rows);
}

export function exportLotDetailsCSV(orders: OrderRecord[]): void {
  const headers = [
    'Order ID',
    'Client Name',
    'Order Date',
    'Lot Number',
    'Product',
    'Quantity',
    'Unit',
    'Calibration Time',
    'Status',
  ];
  const rows: string[][] = [];
  for (const o of orders) {
    for (const lot of o.lots) {
      rows.push([
        o.orderId,
        o.clientName,
        formatDateDDMMYYYY(o.orderDate),
        String(lot.lotNumber),
        lot.product,
        String(lot.quantity),
        lot.unit,
        lot.calibrationTime || 'N/A',
        o.status,
      ]);
    }
  }
  downloadCsv(`shreeji_lot_details_${getTodayDateISO()}.csv`, headers, rows);
}

function downloadCsv(filename: string, headers: string[], rows: string[][]): void {
  const escape = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
