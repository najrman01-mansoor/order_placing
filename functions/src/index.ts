/**
 * Firebase Cloud Functions for Shreeji Imaging and Diagnostics Centre Pvt. Ltd.
 *
 * Production triggers for automated server-side Google Sheets synchronization
 * (ORDER MASTER + LOT DETAILS) and WhatsApp Business API notifications.
 *
 * Deploy via Firebase CLI (requires Blaze plan & Secret Manager):
 *   firebase functions:secrets:set SHEETS_SPREADSHEET_ID
 *   firebase deploy --only functions
 */

import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { google } from 'googleapis';

initializeApp();
const db = getFirestore();

const ORDER_MASTER_TAB = 'ORDER MASTER';
const LOT_DETAILS_TAB = 'LOT DETAILS';

interface LotItem {
  lotNumber: number;
  quantity: number;
  unit: string;
  product: string;
  calibrationTime: string;
}

export const syncOrderToSheetsOnWrite = onDocumentWritten(
  {
    document: 'orders/{orderId}',
    database: 'ai-studio-f8642aba-8369-4d18-93ed-00fe2d8526cf',
    retry: true,
  },
  async (event) => {
    const afterSnap = event.data?.after;
    if (!afterSnap?.exists) return;

    const order = afterSnap.data();
    if (!order) return;

    // Avoid infinite trigger loops when updating only sync metadata
    if (order.sheetsSyncStatus === 'synced') return;

    const configSnap = await db.doc('settings/sheetsConfig').get();
    const spreadsheetId =
      (configSnap.data()?.spreadsheetId as string | undefined) ||
      process.env.SHEETS_SPREADSHEET_ID;

    if (!spreadsheetId) {
      return;
    }

    try {
      const auth = new google.auth.GoogleAuth({
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      });
      const sheets = google.sheets({ version: 'v4', auth });

      const masterResp = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `'${ORDER_MASTER_TAB}'!A:A`,
      });
      const masterRows = masterResp.data.values || [];
      const rowIndex = masterRows.findIndex((r, idx) => idx > 0 && r[0] === order.orderId);

      const masterValues = [
        [
          order.orderId,
          order.clientId,
          order.clientName,
          order.mobileNumber,
          order.orderDate,
          order.submissionDate,
          order.submissionTime,
          String(order.totalLots),
          order.status,
          new Date().toISOString(),
        ],
      ];

      if (rowIndex !== -1) {
        await sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `'${ORDER_MASTER_TAB}'!A${rowIndex + 1}:J${rowIndex + 1}`,
          valueInputOption: 'USER_ENTERED',
          requestBody: { values: masterValues },
        });
      } else {
        await sheets.spreadsheets.values.append({
          spreadsheetId,
          range: `'${ORDER_MASTER_TAB}'!A:J`,
          valueInputOption: 'USER_ENTERED',
          requestBody: { values: masterValues },
        });
      }

      const lotResp = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `'${LOT_DETAILS_TAB}'!A:I`,
      });
      const existingLots = lotResp.data.values || [];
      const lotMap = new Map<string, number>();
      existingLots.forEach((r, idx) => {
        if (idx > 0 && r[0] === order.orderId && r[3]) {
          lotMap.set(`${r[0]}::${r[3]}`, idx + 1);
        }
      });

      const lots = (order.lots || []) as LotItem[];
      for (const lot of lots) {
        const key = `${order.orderId}::${lot.lotNumber}`;
        const rowValues = [
          [
            order.orderId,
            order.clientName,
            order.orderDate,
            String(lot.lotNumber),
            lot.product,
            String(lot.quantity),
            lot.unit,
            lot.calibrationTime || 'Not Specified',
            order.status,
          ],
        ];
        const matchedRow = lotMap.get(key);
        if (matchedRow) {
          await sheets.spreadsheets.values.update({
            spreadsheetId,
            range: `'${LOT_DETAILS_TAB}'!A${matchedRow}:I${matchedRow}`,
            valueInputOption: 'USER_ENTERED',
            requestBody: { values: rowValues },
          });
        } else {
          await sheets.spreadsheets.values.append({
            spreadsheetId,
            range: `'${LOT_DETAILS_TAB}'!A:I`,
            valueInputOption: 'USER_ENTERED',
            requestBody: { values: rowValues },
          });
        }
      }

      await afterSnap.ref.update({
        sheetsSyncStatus: 'synced',
        sheetsSyncError: '',
        sheetsSyncedAt: new Date().toISOString(),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sheets Cloud Function failure';
      await afterSnap.ref.update({
        sheetsSyncStatus: 'failed',
        sheetsSyncError: msg.slice(0, 480),
      });
      throw error;
    }
  }
);
