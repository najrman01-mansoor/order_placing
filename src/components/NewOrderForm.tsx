import React, { useState, useEffect, useRef } from 'react';
import { doc, serverTimestamp, writeBatch, updateDoc } from 'firebase/firestore';
import { Plus, CheckCircle2, AlertCircle, Calendar, Phone, ArrowLeft } from 'lucide-react';
import {
  ClientProfile,
  LotItem,
  OperationType,
  OrderRecord,
  PortalSettings,
  ProductItem,
  SheetsConfig,
  WebhookConfig,
} from '../types';
import { db, getAccessToken, handleFirestoreError } from '../lib/firebase';
import {
  buildWhatsappTemplatePayload,
  formatDateDDMMYYYY,
  generateId,
  generateOrderId,
  getCurrentSubmissionStrings,
  getLotOrdinalLabel,
  getTodayDateISO,
  getTomorrowDateISO,
  isValidMobileNumber,
  validateLots,
} from '../lib/utils';
import { syncOrderToGoogleSheets } from '../lib/sheetsSync';
import { triggerN8nWebhook } from '../lib/n8nWebhook';
import { LotEditorRow } from './LotEditorRow';
import { ConfirmDialog } from './ConfirmDialog';

interface NewOrderFormProps {
  client: ClientProfile;
  products: ProductItem[];
  portalSettings: PortalSettings;
  sheetsConfig: SheetsConfig | null;
  webhookConfig: WebhookConfig | null;
  onBack: () => void;
  onGoToHistory: () => void;
}

export const NewOrderForm: React.FC<NewOrderFormProps> = ({
  client,
  products,
  portalSettings,
  sheetsConfig,
  webhookConfig,
  onBack,
  onGoToHistory,
}) => {
  const defaultProduct = products.find((p) => p.active)?.name || '';
  const tomorrow = getTomorrowDateISO();
  const today = getTodayDateISO();

  const [orderDate, setOrderDate] = useState<string>(tomorrow);
  const [mobileNumber, setMobileNumber] = useState<string>(client.mobileNumber);
  const [additionalRemark, setAdditionalRemark] = useState<string>('');
  const [lots, setLots] = useState<LotItem[]>([
    {
      lotNumber: 1,
      quantity: 0,
      unit: 'mCi',
      product: defaultProduct,
      calibrationTime: '',
    },
  ]);

  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const [submittedReceipt, setSubmittedReceipt] = useState<{
    orderId: string;
    clientName: string;
    orderDate: string;
    totalLots: number;
    sheetsSynced: boolean;
  } | null>(null);

  useEffect(() => {
    setMobileNumber(client.mobileNumber);
  }, [client.mobileNumber]);

  useEffect(() => {
    if (defaultProduct && lots.length === 1 && !lots[0].product) {
      setLots((prev) => [{ ...prev[0], product: defaultProduct }, ...prev.slice(1)]);
    }
  }, [defaultProduct]);

  const canEditMobile = client.allowMobileEdit || portalSettings.allowMobileEditGlobal;
  const canChangeDate = portalSettings.allowDateChange;

  const handleLotChange = (index: number, updated: LotItem) => {
    setLots((prev) => prev.map((item, idx) => (idx === index ? updated : item)));
  };

  const handleAddLot = () => {
    if (lots.length >= 6) return;
    setLots((prev) => [
      ...prev,
      {
        lotNumber: prev.length + 1,
        quantity: 0,
        unit: 'mCi',
        product: defaultProduct,
        calibrationTime: '',
      },
    ]);
  };

  const handleRemoveLot = (index: number) => {
    if (lots.length <= 1) return;
    setLots((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((item, idx) => ({ ...item, lotNumber: idx + 1 }))
    );
  };

  const handlePreSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!orderDate || orderDate < today) {
      setFormError('Past dates are not permitted. Please select today or a future date.');
      return;
    }

    if (!isValidMobileNumber(mobileNumber)) {
      setFormError('Please enter a valid 10 to 15 digit mobile number.');
      return;
    }

    const lotErr = validateLots(lots);
    if (lotErr) {
      setFormError(lotErr);
      return;
    }

    setConfirmOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setFormError(null);

    const orderId = generateOrderId(orderDate);
    const { submissionDate, submissionTime } = getCurrentSubmissionStrings();
    const cleanedLots: LotItem[] = lots.map((l, idx) => ({
      lotNumber: idx + 1,
      quantity: Number(l.quantity),
      unit: l.unit,
      product: l.product.trim(),
      calibrationTime: l.calibrationTime.trim(),
    }));

    const orderPayload = {
      orderId,
      clientUid: client.uid,
      clientId: client.clientId,
      clientName: client.clientName,
      mobileNumber: mobileNumber.trim(),
      orderDate,
      submissionDate,
      submissionTime,
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      status: 'Submitted' as const,
      totalLots: cleanedLots.length,
      lots: cleanedLots,
      additionalRemark: additionalRemark.trim(),
      cancellationReason: '',
      rejectionReason: '',
      adminNotes: '',
      revisionCount: 0,
      sheetsSyncStatus: 'pending' as const,
      sheetsSyncError: '',
      sheetsSyncedAt: '',
    };

    const logId = generateId('LOG');
    const clientNotifId = generateId('NTF');
    const adminNotifId = generateId('NTF');

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'orders', orderId), orderPayload);
      batch.set(doc(db, 'auditLogs', logId), {
        logId,
        orderId,
        clientUid: client.uid,
        clientId: client.clientId,
        actorUid: client.uid,
        actorRole: 'client',
        action: 'ORDER_CREATED',
        summary: `Order submitted with ${cleanedLots.length} lot(s) for ${formatDateDDMMYYYY(orderDate)}.`,
        oldData: {},
        newData: {
          status: 'Submitted',
          totalLots: cleanedLots.length,
          lots: cleanedLots,
        },
        timestamp: serverTimestamp(),
      });

      const whatsappPayload = buildWhatsappTemplatePayload({
        recipientPhone: mobileNumber.trim(),
        templateName: 'shreeji_order_submitted',
        orderId,
        clientName: client.clientName,
        orderDate,
        status: 'Submitted',
        totalLots: cleanedLots.length,
      });

      batch.set(doc(db, 'notifications', clientNotifId), {
        notifId: clientNotifId,
        recipientUid: client.uid,
        orderId,
        title: `Order ${orderId} Submitted`,
        message: `Your order for ${formatDateDDMMYYYY(orderDate)} (${cleanedLots.length} lot${cleanedLots.length > 1 ? 's' : ''}) has been submitted.`,
        type: 'success',
        whatsappPayloadPreview: whatsappPayload,
        read: false,
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', adminNotifId), {
        notifId: adminNotifId,
        recipientUid: 'ADMIN',
        orderId,
        title: `New Order: ${client.clientName}`,
        message: `${orderId} submitted for ${formatDateDDMMYYYY(orderDate)} with ${cleanedLots.length} lot(s).`,
        type: 'info',
        whatsappPayloadPreview: whatsappPayload,
        read: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      submitLockRef.current = false;
      setSubmitting(false);
      setConfirmOpen(false);
      handleFirestoreError(error, OperationType.CREATE, `orders/${orderId}`);
      return;
    }

    // Attempt live Google Sheets sync if an active access token & configured spreadsheet exist
    let syncedToSheets = false;
    const token = getAccessToken();
    if (token && sheetsConfig?.spreadsheetId) {
      try {
        const syncedAt = await syncOrderToGoogleSheets(
          token,
          sheetsConfig.spreadsheetId,
          orderPayload as unknown as OrderRecord
        );
        await updateDoc(doc(db, 'orders', orderId), {
          sheetsSyncStatus: 'synced',
          sheetsSyncError: '',
          sheetsSyncedAt: syncedAt,
        });
        syncedToSheets = true;
      } catch (syncErr) {
        const msg = syncErr instanceof Error ? syncErr.message : 'Google Sheets sync failed';
        await updateDoc(doc(db, 'orders', orderId), {
          sheetsSyncStatus: 'failed',
          sheetsSyncError: msg.slice(0, 480),
        }).catch(() => {});
      }
    }

    // Trigger n8n webhook asynchronously
    void triggerN8nWebhook({
      event: 'ORDER_CREATED',
      order: orderPayload as unknown as OrderRecord,
      webhookConfig,
    });

    setConfirmOpen(false);
    setSubmitting(false);
    submitLockRef.current = false;
    setSubmittedReceipt({
      orderId,
      clientName: client.clientName,
      orderDate,
      totalLots: cleanedLots.length,
      sheetsSynced: syncedToSheets,
    });
  };

  if (submittedReceipt) {
    return (
      <div className="max-w-2xl mx-auto bg-white border border-neutral-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3 text-emerald-700">
          <CheckCircle2 className="w-8 h-8 shrink-0" />
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#222222]">
              ORDER SUBMITTED SUCCESSFULLY!
            </h2>
            <p className="text-sm text-neutral-600 mt-0.5">
              Your order has been recorded and queued for Shreeji production confirmation.
            </p>
          </div>
        </div>

        <div className="bg-[#F5F5F5] border border-neutral-200 rounded-lg p-5 space-y-3 text-sm">
          <div className="flex items-center justify-between gap-4">
            <span className="text-neutral-600">Order ID</span>
            <span className="font-mono font-bold text-[#222222] text-base">
              {submittedReceipt.orderId}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-neutral-600">Client</span>
            <span className="font-semibold text-[#222222]">{submittedReceipt.clientName}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-neutral-600">Order Date</span>
            <span className="font-mono font-semibold text-[#222222]">
              {formatDateDDMMYYYY(submittedReceipt.orderDate)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-neutral-600">Total Lots</span>
            <span className="font-mono font-semibold text-[#222222]">
              {submittedReceipt.totalLots}
            </span>
          </div>
        </div>

        <p className="text-sm text-neutral-700">
          Your order has been submitted successfully.
          {submittedReceipt.sheetsSynced
            ? ' Google Sheets Order Master and Lot Details have been updated.'
            : ' It will automatically synchronize with Shreeji Google Sheets.'}
        </p>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              setSubmittedReceipt(null);
              setOrderDate(getTomorrowDateISO());
              setAdditionalRemark('');
              setLots([
                {
                  lotNumber: 1,
                  quantity: 0,
                  unit: 'mCi',
                  product: defaultProduct,
                  calibrationTime: '',
                },
              ]);
            }}
            className="flex-1 py-3 px-5 bg-[#E31E24] text-white font-semibold rounded-lg hover:bg-[#C4161C] transition-colors min-h-[48px]"
          >
            Place Another Order
          </button>
          <button
            type="button"
            onClick={onGoToHistory}
            className="flex-1 py-3 px-5 border border-neutral-300 bg-white text-[#222222] font-semibold rounded-lg hover:bg-neutral-50 transition-colors min-h-[48px]"
          >
            View Order History
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-700 hover:text-[#E31E24] transition-colors min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Place Order</span>
        </button>
      </div>

      <form onSubmit={handlePreSubmit} className="space-y-5">
        {/* Common Order Details */}
        <div className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-4">
          <h2 className="text-lg font-bold text-[#222222]">New Radiopharmaceutical Order</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-semibold text-[#222222] mb-1.5">
                Order Date * <span className="font-normal text-neutral-500">(Defaults to Tomorrow)</span>
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={orderDate}
                  min={today}
                  disabled={!canChangeDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 border border-neutral-300 rounded-lg text-sm font-mono bg-white disabled:bg-neutral-100 disabled:text-neutral-600 focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
                />
              </div>
              <p className="text-xs text-neutral-500 mt-1 font-mono">
                Selected: {formatDateDDMMYYYY(orderDate)}
                {!canChangeDate && ' (Locked to tomorrow by administrator)'}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#222222] mb-1.5">
                Registered Mobile Number *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="tel"
                  value={mobileNumber}
                  disabled={!canEditMobile}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 border border-neutral-300 rounded-lg text-sm font-mono bg-white disabled:bg-neutral-100 disabled:text-neutral-700 focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
                />
              </div>
              <p className="text-xs text-neutral-500 mt-1">
                {canEditMobile
                  ? 'You may update contact number for this order.'
                  : 'Auto-filled from registered profile (editing restricted by admin).'}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#222222] mb-1.5">
              Additional Remark <span className="font-normal text-neutral-500">(Optional)</span>
            </label>
            <input
              type="text"
              maxLength={500}
              value={additionalRemark}
              onChange={(e) => setAdditionalRemark(e.target.value)}
              placeholder="e.g., Hospital / branch name if placing orders for multiple hospitals"
              className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
            />
          </div>
        </div>

        {products.filter((p) => p.active).length === 0 && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>
              No active products are currently configured in the Product Master. Please contact the
              Shreeji Administrator to add radiopharmaceutical products.
            </span>
          </div>
        )}

        {/* Lots 1..6 */}
        <div className="space-y-4">
          {lots.map((lot, idx) => (
            <LotEditorRow
              key={idx}
              lot={lot}
              index={idx}
              products={products}
              canRemove={lots.length > 1}
              onChange={handleLotChange}
              onRemove={handleRemoveLot}
            />
          ))}
        </div>

        {formError && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-[#B91C1C] flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {/* Add Lot Button + Submit Button */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 pt-1">
          {lots.length < 6 ? (
            <button
              type="button"
              onClick={handleAddLot}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 border-2 border-dashed border-[#E31E24] text-[#E31E24] bg-white font-bold text-sm rounded-lg hover:bg-red-50 transition-colors min-h-[48px]"
            >
              <Plus className="w-4 h-4" />
              <span>{getLotOrdinalLabel(lots.length + 1)}</span>
            </button>
          ) : (
            <p className="text-xs font-semibold text-neutral-600">
              Maximum 6 lots per order reached.
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || products.filter((p) => p.active).length === 0}
            className="inline-flex items-center justify-center px-8 py-3.5 bg-[#E31E24] text-white font-bold text-base rounded-lg hover:bg-[#C4161C] transition-colors min-h-[50px] disabled:opacity-50"
          >
            SUBMIT ORDER
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Order Submission"
        description="Please review your radiopharmaceutical order details below before final submission."
        confirmLabel="Confirm & Submit Order"
        cancelLabel="Edit Order"
        loading={submitting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmSubmit}
        details={
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-neutral-500 block">Client</span>
                <span className="font-semibold">{client.clientName}</span>
              </div>
              <div>
                <span className="text-neutral-500 block">Order Date</span>
                <span className="font-mono font-semibold">{formatDateDDMMYYYY(orderDate)}</span>
              </div>
              <div>
                <span className="text-neutral-500 block">Mobile</span>
                <span className="font-mono font-semibold">{mobileNumber}</span>
              </div>
              <div>
                <span className="text-neutral-500 block">Total Lots</span>
                <span className="font-mono font-semibold">{lots.length}</span>
              </div>
              {additionalRemark.trim() && (
                <div className="col-span-2">
                  <span className="text-neutral-500 block">Additional Remark</span>
                  <span className="font-semibold">{additionalRemark.trim()}</span>
                </div>
              )}
            </div>
            <div className="border-t border-neutral-200 pt-2.5 space-y-1.5">
              {lots.map((l) => (
                <div
                  key={l.lotNumber}
                  className="flex items-center justify-between text-xs font-mono"
                >
                  <span>
                    Lot {l.lotNumber}: {l.product}
                  </span>
                  <span className="font-semibold">
                    {l.quantity} {l.unit}
                    {l.calibrationTime ? ` @ ${l.calibrationTime}` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        }
      />
    </div>
  );
};
