import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch, updateDoc } from 'firebase/firestore';
import { ArrowLeft, Plus, AlertCircle, Lock, CheckCircle2, Edit3 } from 'lucide-react';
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
  getLotOrdinalLabel,
  isOrderEditableByClient,
  isValidMobileNumber,
  validateLots,
} from '../lib/utils';
import { syncOrderToGoogleSheets } from '../lib/sheetsSync';
import { triggerN8nWebhook } from '../lib/n8nWebhook';
import { LotEditorRow } from './LotEditorRow';
import { StatusBadge } from './StatusBadge';
import { ConfirmDialog } from './ConfirmDialog';

interface UpdateOrderViewProps {
  client: ClientProfile;
  orders: OrderRecord[];
  products: ProductItem[];
  portalSettings: PortalSettings;
  sheetsConfig: SheetsConfig | null;
  webhookConfig: WebhookConfig | null;
  onBack: () => void;
}

export const UpdateOrderView: React.FC<UpdateOrderViewProps> = ({
  client,
  orders,
  products,
  portalSettings,
  sheetsConfig,
  webhookConfig,
  onBack,
}) => {
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [lots, setLots] = useState<LotItem[]>([]);
  const [mobileNumber, setMobileNumber] = useState<string>('');
  const [additionalRemark, setAdditionalRemark] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const selectedOrder = orders.find((o) => o.orderId === selectedOrderId) || null;
  const canEditMobile = client.allowMobileEdit || portalSettings.allowMobileEditGlobal;
  const defaultProduct = products.find((p) => p.active)?.name || '';

  const handleSelectOrder = (order: OrderRecord) => {
    setSelectedOrderId(order.orderId);
    setLots(order.lots.map((l) => ({ ...l })));
    setMobileNumber(order.mobileNumber);
    setAdditionalRemark(order.additionalRemark || '');
    setError(null);
    setSuccessMsg(null);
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

  const handlePreSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedOrder) return;
    if (!isOrderEditableByClient(selectedOrder.status)) {
      setError(`This order is currently "${selectedOrder.status}" and can no longer be edited.`);
      return;
    }
    if (!isValidMobileNumber(mobileNumber)) {
      setError('Please enter a valid 10 to 15 digit mobile number.');
      return;
    }
    const lotErr = validateLots(lots);
    if (lotErr) {
      setError(lotErr);
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmUpdate = async () => {
    if (!selectedOrder) return;
    setSaving(true);
    setError(null);

    const cleanedLots: LotItem[] = lots.map((l, idx) => ({
      lotNumber: idx + 1,
      quantity: Number(l.quantity),
      unit: l.unit,
      product: l.product.trim(),
      calibrationTime: l.calibrationTime.trim(),
    }));

    const logId = generateId('LOG');
    const adminNotifId = generateId('NTF');
    const newRevision = (selectedOrder.revisionCount || 0) + 1;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', selectedOrder.orderId), {
        lots: cleanedLots,
        totalLots: cleanedLots.length,
        mobileNumber: mobileNumber.trim(),
        additionalRemark: additionalRemark.trim(),
        updatedAt: serverTimestamp(),
        revisionCount: newRevision,
        sheetsSyncStatus: 'pending',
      });

      batch.set(doc(db, 'auditLogs', logId), {
        logId,
        orderId: selectedOrder.orderId,
        clientUid: client.uid,
        clientId: client.clientId,
        actorUid: client.uid,
        actorRole: 'client',
        action: 'ORDER_UPDATED',
        summary: `Revision #${newRevision}: updated lots (${selectedOrder.totalLots} -> ${cleanedLots.length} lots).`,
        oldData: {
          totalLots: selectedOrder.totalLots,
          mobileNumber: selectedOrder.mobileNumber,
          lots: selectedOrder.lots,
        },
        newData: {
          totalLots: cleanedLots.length,
          mobileNumber: mobileNumber.trim(),
          lots: cleanedLots,
        },
        timestamp: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', adminNotifId), {
        notifId: adminNotifId,
        recipientUid: 'ADMIN',
        orderId: selectedOrder.orderId,
        title: `Order Updated: ${selectedOrder.orderId}`,
        message: `${client.clientName} submitted revision #${newRevision} (${cleanedLots.length} lots).`,
        type: 'warning',
        whatsappPayloadPreview: buildWhatsappTemplatePayload({
          recipientPhone: mobileNumber.trim(),
          templateName: 'shreeji_order_updated',
          orderId: selectedOrder.orderId,
          clientName: client.clientName,
          orderDate: selectedOrder.orderDate,
          status: selectedOrder.status,
          totalLots: cleanedLots.length,
        }),
        read: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (err) {
      setSaving(false);
      setConfirmOpen(false);
      handleFirestoreError(err, OperationType.UPDATE, `orders/${selectedOrder.orderId}`);
      return;
    }

    const token = getAccessToken();
    if (token && sheetsConfig?.spreadsheetId) {
      try {
        const syncedAt = await syncOrderToGoogleSheets(token, sheetsConfig.spreadsheetId, {
          ...selectedOrder,
          lots: cleanedLots,
          totalLots: cleanedLots.length,
          mobileNumber: mobileNumber.trim(),
        });
        await updateDoc(doc(db, 'orders', selectedOrder.orderId), {
          sheetsSyncStatus: 'synced',
          sheetsSyncError: '',
          sheetsSyncedAt: syncedAt,
        });
      } catch (syncErr) {
        const msg = syncErr instanceof Error ? syncErr.message : 'Sheets sync error';
        await updateDoc(doc(db, 'orders', selectedOrder.orderId), {
          sheetsSyncStatus: 'failed',
          sheetsSyncError: msg.slice(0, 480),
        }).catch(() => {});
      }
    }

    void triggerN8nWebhook({
      event: 'ORDER_UPDATED',
      order: {
        ...selectedOrder,
        lots: cleanedLots,
        totalLots: cleanedLots.length,
        mobileNumber: mobileNumber.trim(),
        additionalRemark: additionalRemark.trim(),
      },
      webhookConfig,
    });

    setConfirmOpen(false);
    setSaving(false);
    setSuccessMsg(
      `Order ${selectedOrder.orderId} updated (Revision #${newRevision}). All previous values are preserved in the audit log.`
    );
  };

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

      <div className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-[#222222]">Update Existing Order</h2>
          <p className="text-sm text-neutral-600 mt-1">
            Select an order below to modify lot quantities, products, units, calibration times, or
            add/remove lots (up to 6 lots). Locked production or dispatched orders cannot be edited.
          </p>
        </div>

        {orders.length === 0 ? (
          <p className="text-sm text-neutral-500 py-4">
            You have no orders available to update yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {orders.map((order) => {
              const editable = isOrderEditableByClient(order.status);
              const isSelected = order.orderId === selectedOrderId;
              return (
                <button
                  key={order.orderId}
                  type="button"
                  onClick={() => handleSelectOrder(order)}
                  className={`text-left p-4 rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-[#E31E24] bg-red-50/40'
                      : 'border-neutral-200 bg-white hover:border-neutral-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-sm text-[#222222]">
                      {order.orderId}
                    </span>
                    <StatusBadge status={order.status} />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-neutral-600">
                    <span>Order Date: {formatDateDDMMYYYY(order.orderDate)}</span>
                    <span className="font-mono">{order.totalLots} Lot(s)</span>
                  </div>
                  {!editable && (
                    <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-neutral-500">
                      <Lock className="w-3.5 h-3.5" />
                      <span>Editing locked in {order.status} status</span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2.5">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      {selectedOrder && !isOrderEditableByClient(selectedOrder.status) && (
        <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex items-start gap-3">
          <Lock className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Order Editing Restricted</p>
            <p className="mt-1">
              Order <span className="font-mono font-semibold">{selectedOrder.orderId}</span> is
              currently in <strong>{selectedOrder.status}</strong> status. Once production planning
              or dispatch starts, modifications are locked by Shreeji rules. Please contact support
              directly for urgent changes.
            </p>
          </div>
        </div>
      )}

      {selectedOrder && isOrderEditableByClient(selectedOrder.status) && (
        <form onSubmit={handlePreSave} className="space-y-4">
          <div className="bg-white border border-neutral-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-[#E31E24]" />
                <span className="font-mono font-bold text-[#222222]">
                  Editing {selectedOrder.orderId}
                </span>
              </div>
              <p className="text-xs text-neutral-600">
                Order Date: {formatDateDDMMYYYY(selectedOrder.orderDate)} · Current Revisions:{' '}
                {selectedOrder.revisionCount || 0}
              </p>
            </div>
            <div className="w-full sm:w-64">
              <label className="block text-xs font-semibold text-[#222222] mb-1">
                Contact Mobile Number
              </label>
              <input
                type="tel"
                value={mobileNumber}
                disabled={!canEditMobile}
                onChange={(e) => setMobileNumber(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm font-mono disabled:bg-neutral-100"
              />
            </div>
          </div>

          <div className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5">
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

          {lots.map((lot, idx) => (
            <LotEditorRow
              key={idx}
              lot={lot}
              index={idx}
              products={products}
              canRemove={lots.length > 1}
              onChange={(index, updated) =>
                setLots((prev) => prev.map((item, i) => (i === index ? updated : item)))
              }
              onRemove={handleRemoveLot}
            />
          ))}

          {error && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-[#B91C1C] flex items-start gap-2">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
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
              <span className="text-xs font-semibold text-neutral-600">
                Maximum 6 lots per order reached.
              </span>
            )}

            <button
              type="submit"
              disabled={saving}
              className="px-7 py-3.5 bg-[#E31E24] text-white font-bold text-sm rounded-lg hover:bg-[#C4161C] transition-colors min-h-[48px]"
            >
              SAVE ORDER CHANGES
            </button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Order Revision"
        description={`Save updated lot schedule for Order ${selectedOrder?.orderId || ''}? Previous lot details will be preserved in the revision history and synced to Google Sheets.`}
        confirmLabel="Save Revision"
        cancelLabel="Cancel"
        loading={saving}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmUpdate}
        details={
          <div className="space-y-1.5 text-xs font-mono">
            {lots.map((l) => (
              <div key={l.lotNumber} className="flex justify-between">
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
        }
      />
    </div>
  );
};
