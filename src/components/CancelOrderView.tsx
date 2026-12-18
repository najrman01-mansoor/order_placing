import React, { useState } from 'react';
import { doc, serverTimestamp, writeBatch, updateDoc } from 'firebase/firestore';
import { ArrowLeft, AlertCircle, CheckCircle2, Lock, Ban } from 'lucide-react';
import { ClientProfile, OperationType, OrderRecord, SheetsConfig, WebhookConfig } from '../types';
import { db, getAccessToken, handleFirestoreError } from '../lib/firebase';
import {
  buildWhatsappTemplatePayload,
  formatDateDDMMYYYY,
  generateId,
  isOrderEditableByClient,
} from '../lib/utils';
import { syncOrderToGoogleSheets } from '../lib/sheetsSync';
import { triggerN8nWebhook } from '../lib/n8nWebhook';
import { StatusBadge } from './StatusBadge';
import { ConfirmDialog } from './ConfirmDialog';

interface CancelOrderViewProps {
  client: ClientProfile;
  orders: OrderRecord[];
  sheetsConfig: SheetsConfig | null;
  webhookConfig: WebhookConfig | null;
  onBack: () => void;
}

export const CancelOrderView: React.FC<CancelOrderViewProps> = ({
  client,
  orders,
  sheetsConfig,
  webhookConfig,
  onBack,
}) => {
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const selectedOrder = orders.find((o) => o.orderId === selectedOrderId) || null;

  const handlePreCancel = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedOrder) {
      setError('Please select an order to cancel.');
      return;
    }
    if (!isOrderEditableByClient(selectedOrder.status)) {
      setError(
        `Order ${selectedOrder.orderId} is in "${selectedOrder.status}" status and cannot be cancelled via the portal.`
      );
      return;
    }
    if (reason.trim().length < 3) {
      setError('Please enter a valid cancellation reason (at least 3 characters).');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmCancel = async () => {
    if (!selectedOrder) return;
    setSubmitting(true);
    setError(null);

    const trimmedReason = reason.trim();
    const logId = generateId('LOG');
    const adminNotifId = generateId('NTF');
    const clientNotifId = generateId('NTF');

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', selectedOrder.orderId), {
        status: 'Cancellation Requested',
        cancellationReason: trimmedReason,
        updatedAt: serverTimestamp(),
        sheetsSyncStatus: 'pending',
      });

      batch.set(doc(db, 'auditLogs', logId), {
        logId,
        orderId: selectedOrder.orderId,
        clientUid: client.uid,
        clientId: client.clientId,
        actorUid: client.uid,
        actorRole: 'client',
        action: 'CANCELLATION_REQUESTED',
        summary: `Client requested cancellation: "${trimmedReason}"`,
        oldData: { status: selectedOrder.status },
        newData: { status: 'Cancellation Requested', cancellationReason: trimmedReason },
        timestamp: serverTimestamp(),
      });

      const waPayload = buildWhatsappTemplatePayload({
        recipientPhone: selectedOrder.mobileNumber,
        templateName: 'shreeji_cancellation_requested',
        orderId: selectedOrder.orderId,
        clientName: client.clientName,
        orderDate: selectedOrder.orderDate,
        status: 'Cancellation Requested',
        totalLots: selectedOrder.totalLots,
        note: trimmedReason,
      });

      batch.set(doc(db, 'notifications', adminNotifId), {
        notifId: adminNotifId,
        recipientUid: 'ADMIN',
        orderId: selectedOrder.orderId,
        title: `Cancellation Request: ${selectedOrder.orderId}`,
        message: `${client.clientName} requested cancellation. Reason: ${trimmedReason}`,
        type: 'warning',
        whatsappPayloadPreview: waPayload,
        read: false,
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', clientNotifId), {
        notifId: clientNotifId,
        recipientUid: client.uid,
        orderId: selectedOrder.orderId,
        title: `Cancellation Requested: ${selectedOrder.orderId}`,
        message: `Your cancellation request has been sent to Shreeji Administrator for approval.`,
        type: 'info',
        whatsappPayloadPreview: waPayload,
        read: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (err) {
      setSubmitting(false);
      setConfirmOpen(false);
      handleFirestoreError(err, OperationType.UPDATE, `orders/${selectedOrder.orderId}`);
      return;
    }

    const token = getAccessToken();
    if (token && sheetsConfig?.spreadsheetId) {
      try {
        const syncedAt = await syncOrderToGoogleSheets(token, sheetsConfig.spreadsheetId, {
          ...selectedOrder,
          status: 'Cancellation Requested',
          cancellationReason: trimmedReason,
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
      event: 'CANCELLATION_REQUESTED',
      order: {
        ...selectedOrder,
        status: 'Cancellation Requested',
        cancellationReason: trimmedReason,
      },
      webhookConfig,
      extraNote: trimmedReason,
    });

    setConfirmOpen(false);
    setSubmitting(false);
    setReason('');
    setSuccessMsg(
      `Cancellation request saved for Order ${selectedOrder.orderId}. Status changed to "Cancellation Requested" and the administrator has been notified. Orders are preserved in history.`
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
          <h2 className="text-lg font-bold text-[#222222]">Cancel Existing Order</h2>
          <p className="text-sm text-neutral-600 mt-1">
            Select an eligible order and provide a cancellation reason. Cancellation requests require
            Shreeji Administrator approval; orders are never permanently deleted.
          </p>
        </div>

        {orders.length === 0 ? (
          <p className="text-sm text-neutral-500 py-4">No orders found.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {orders.map((order) => {
              const eligible = isOrderEditableByClient(order.status);
              const isSelected = order.orderId === selectedOrderId;
              return (
                <button
                  key={order.orderId}
                  type="button"
                  onClick={() => {
                    setSelectedOrderId(order.orderId);
                    setError(null);
                    setSuccessMsg(null);
                  }}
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
                  {!eligible && (
                    <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-neutral-500">
                      <Lock className="w-3.5 h-3.5" />
                      <span>Cannot cancel in {order.status} status</span>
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
          <span>
            Order <strong className="font-mono">{selectedOrder.orderId}</strong> is currently in{' '}
            <strong>{selectedOrder.status}</strong> status and cannot be cancelled here.
          </span>
        </div>
      )}

      {selectedOrder && isOrderEditableByClient(selectedOrder.status) && (
        <form
          onSubmit={handlePreCancel}
          className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-5"
        >
          <div className="border-b border-neutral-100 pb-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono font-bold text-base text-[#222222]">
                {selectedOrder.orderId}
              </h3>
              <StatusBadge status={selectedOrder.status} />
            </div>
            <p className="text-xs text-neutral-600">
              Order Date: {formatDateDDMMYYYY(selectedOrder.orderDate)} · Mobile:{' '}
              {selectedOrder.mobileNumber} · {selectedOrder.totalLots} Lot(s)
            </p>
            <div className="bg-[#F5F5F5] rounded-lg p-3 space-y-1 text-xs font-mono">
              {selectedOrder.lots.map((l) => (
                <div key={l.lotNumber} className="flex justify-between">
                  <span>
                    Lot {l.lotNumber}: {l.product}
                  </span>
                  <span>
                    {l.quantity} {l.unit}
                    {l.calibrationTime ? ` @ ${l.calibrationTime}` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-[#222222] mb-1.5">
              Cancellation Reason *
            </label>
            <textarea
              required
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this order needs to be cancelled (e.g., patient scan rescheduled, cyclotron delay)..."
              className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24]"
            />
          </div>

          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-[#B91C1C] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#B91C1C] text-white font-bold text-sm rounded-lg hover:bg-[#991B1B] transition-colors min-h-[48px]"
            >
              <Ban className="w-4 h-4" />
              <span>REQUEST ORDER CANCELLATION</span>
            </button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Cancellation Request"
        description={`Are you sure you want to request cancellation for Order ${selectedOrder?.orderId || ''}? Its status will change to "Cancellation Requested" for administrator review.`}
        confirmLabel="Confirm Cancellation Request"
        cancelLabel="Keep Order"
        variant="danger"
        loading={submitting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmCancel}
        details={
          <div className="text-xs space-y-1">
            <div>
              <span className="text-neutral-500">Order ID:</span>{' '}
              <span className="font-mono font-semibold">{selectedOrder?.orderId}</span>
            </div>
            <div>
              <span className="text-neutral-500">Reason:</span>{' '}
              <span className="font-semibold">{reason}</span>
            </div>
          </div>
        }
      />
    </div>
  );
};
