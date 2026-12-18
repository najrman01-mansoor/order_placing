import { OrderRecord } from '../types';
import { formatDateDDMMYYYY } from './utils';

export const ORDER_MASTER_TAB = 'ORDER MASTER';
export const LOT_DETAILS_TAB = 'LOT DETAILS';

export const ORDER_MASTER_HEADERS = [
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

export const LOT_DETAILS_HEADERS = [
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

export interface SpreadsheetInfo {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
}

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  attempts = 3
): Promise<Response> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, options);
      if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
        const delayMs = 400 * Math.pow(2, i);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      const delayMs = 400 * Math.pow(2, i);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Network failure communicating with Google Sheets API.');
}

async function parseJsonOrThrow(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errObj = data.error as { message?: string; status?: string } | undefined;
    const msg = errObj?.message || `Google Sheets API error (${res.status})`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function createShreejiSpreadsheet(
  accessToken: string,
  title = 'SHREEJI Radiopharmaceutical Orders'
): Promise<SpreadsheetInfo> {
  const res = await fetchWithRetry('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title },
      sheets: [
        { properties: { title: ORDER_MASTER_TAB, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: LOT_DETAILS_TAB, gridProperties: { frozenRowCount: 1 } } },
      ],
    }),
  });

  const created = await parseJsonOrThrow(res);
  const spreadsheetId = String(created.spreadsheetId || '');
  const spreadsheetUrl = String(
    created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`
  );

  await writeSheetHeaders(accessToken, spreadsheetId);
  return { spreadsheetId, spreadsheetUrl, spreadsheetTitle: title };
}

export async function verifyAndInitSpreadsheetTabs(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetInfo> {
  const cleanId = spreadsheetId.trim();
  const res = await fetchWithRetry(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const meta = await parseJsonOrThrow(res);
  const sheets = (meta.sheets as Array<{ properties?: { title?: string } }>) || [];
  const existingTitles = new Set(sheets.map((s) => s.properties?.title).filter(Boolean));

  const requests: Array<Record<string, unknown>> = [];
  if (!existingTitles.has(ORDER_MASTER_TAB)) {
    requests.push({
      addSheet: {
        properties: { title: ORDER_MASTER_TAB, gridProperties: { frozenRowCount: 1 } },
      },
    });
  }
  if (!existingTitles.has(LOT_DETAILS_TAB)) {
    requests.push({
      addSheet: {
        properties: { title: LOT_DETAILS_TAB, gridProperties: { frozenRowCount: 1 } },
      },
    });
  }

  if (requests.length > 0) {
    const batchRes = await fetchWithRetry(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests }),
      }
    );
    await parseJsonOrThrow(batchRes);
  }

  await writeSheetHeaders(accessToken, cleanId);

  const props = meta.properties as { title?: string } | undefined;
  return {
    spreadsheetId: String(meta.spreadsheetId || cleanId),
    spreadsheetUrl: String(
      meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${cleanId}/edit`
    ),
    spreadsheetTitle: props?.title || 'SHREEJI Orders',
  };
}

async function writeSheetHeaders(accessToken: string, spreadsheetId: string): Promise<void> {
  const res = await fetchWithRetry(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          {
            range: `'${ORDER_MASTER_TAB}'!A1:J1`,
            values: [ORDER_MASTER_HEADERS],
          },
          {
            range: `'${LOT_DETAILS_TAB}'!A1:I1`,
            values: [LOT_DETAILS_HEADERS],
          },
        ],
      }),
    }
  );
  await parseJsonOrThrow(res);
}

function buildOrderMasterRow(order: OrderRecord): string[] {
  const lastUpdated = order.updatedAt
    ? order.updatedAt.toDate().toLocaleString('en-GB', { hour12: false })
    : `${order.submissionDate} ${order.submissionTime}`;
  return [
    order.orderId,
    order.clientId,
    order.clientName,
    order.mobileNumber,
    formatDateDDMMYYYY(order.orderDate),
    order.submissionDate,
    order.submissionTime,
    String(order.totalLots),
    order.status,
    lastUpdated,
  ];
}

function buildLotDetailRow(
  order: OrderRecord,
  lotNumber: number,
  product: string,
  quantity: number,
  unit: string,
  calibrationTime: string,
  overrideStatus?: string
): string[] {
  return [
    order.orderId,
    order.clientName,
    formatDateDDMMYYYY(order.orderDate),
    String(lotNumber),
    product,
    String(quantity),
    unit,
    calibrationTime || 'Not Specified',
    overrideStatus || order.status,
  ];
}

export async function syncOrderToGoogleSheets(
  accessToken: string,
  spreadsheetId: string,
  order: OrderRecord
): Promise<string> {
  const cleanId = spreadsheetId.trim();

  // 1. Read existing keys from ORDER MASTER & LOT DETAILS in a single batchGet
  const ranges = [
    encodeURIComponent(`'${ORDER_MASTER_TAB}'!A:A`),
    encodeURIComponent(`'${LOT_DETAILS_TAB}'!A:I`),
  ];
  const getRes = await fetchWithRetry(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values:batchGet?ranges=${ranges[0]}&ranges=${ranges[1]}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const existingData = await parseJsonOrThrow(getRes);
  const valueRanges = (existingData.valueRanges as Array<{ values?: string[][] }>) || [];
  const masterRows = valueRanges[0]?.values || [];
  const lotRows = valueRanges[1]?.values || [];

  const updateData: Array<{ range: string; values: string[][] }> = [];
  const appendMasterRows: string[][] = [];
  const appendLotRows: string[][] = [];

  // 2. Match ORDER MASTER by Order ID (Column A)
  let masterRowIndex = -1;
  for (let i = 1; i < masterRows.length; i++) {
    if (masterRows[i]?.[0] === order.orderId) {
      masterRowIndex = i + 1; // 1-based sheet row
      break;
    }
  }
  const masterRowValues = buildOrderMasterRow(order);
  if (masterRowIndex !== -1) {
    updateData.push({
      range: `'${ORDER_MASTER_TAB}'!A${masterRowIndex}:J${masterRowIndex}`,
      values: [masterRowValues],
    });
  } else {
    appendMasterRows.push(masterRowValues);
  }

  // 3. Match LOT DETAILS by composite key (Order ID [col A] + Lot Number [col D])
  const existingLotMap = new Map<string, { rowNumber: number; row: string[] }>();
  for (let i = 1; i < lotRows.length; i++) {
    const r = lotRows[i] || [];
    if (r[0] === order.orderId && r[3]) {
      existingLotMap.set(`${r[0]}::${r[3]}`, { rowNumber: i + 1, row: r });
    }
  }

  const activeLotNumbers = new Set<string>();
  for (const lot of order.lots) {
    const key = `${order.orderId}::${lot.lotNumber}`;
    activeLotNumbers.add(String(lot.lotNumber));
    const lotRowValues = buildLotDetailRow(
      order,
      lot.lotNumber,
      lot.product,
      lot.quantity,
      lot.unit,
      lot.calibrationTime
    );
    const matched = existingLotMap.get(key);
    if (matched) {
      updateData.push({
        range: `'${LOT_DETAILS_TAB}'!A${matched.rowNumber}:I${matched.rowNumber}`,
        values: [lotRowValues],
      });
    } else {
      appendLotRows.push(lotRowValues);
    }
  }

  // Mark any removed lots from earlier revisions without deleting rows
  for (const [key, entry] of existingLotMap.entries()) {
    const lotNum = key.split('::')[1];
    if (!activeLotNumbers.has(lotNum)) {
      const removedRow = [...entry.row];
      while (removedRow.length < 9) removedRow.push('');
      removedRow[8] = 'Removed in Revision';
      updateData.push({
        range: `'${LOT_DETAILS_TAB}'!A${entry.rowNumber}:I${entry.rowNumber}`,
        values: [removedRow.slice(0, 9)],
      });
    }
  }

  // 4. Execute batch update for existing rows
  if (updateData.length > 0) {
    const updRes = await fetchWithRetry(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: updateData,
        }),
      }
    );
    await parseJsonOrThrow(updRes);
  }

  // 5. Append new ORDER MASTER rows if needed
  if (appendMasterRows.length > 0) {
    const appRes = await fetchWithRetry(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(`'${ORDER_MASTER_TAB}'!A:J`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: appendMasterRows }),
      }
    );
    await parseJsonOrThrow(appRes);
  }

  // 6. Append new LOT DETAILS rows if needed
  if (appendLotRows.length > 0) {
    const appLotRes = await fetchWithRetry(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(`'${LOT_DETAILS_TAB}'!A:I`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: appendLotRows }),
      }
    );
    await parseJsonOrThrow(appLotRes);
  }

  return new Date().toISOString();
}
