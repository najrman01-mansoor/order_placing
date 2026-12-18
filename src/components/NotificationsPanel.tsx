import React, { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { Bell, Check, MessageSquare, Code2, X } from 'lucide-react';
import { NotificationRecord, OperationType } from '../types';
import { db, handleFirestoreError } from '../lib/firebase';

interface NotificationsPanelProps {
  notifications: NotificationRecord[];
  open: boolean;
  onClose: () => void;
}

export const NotificationsPanel: React.FC<NotificationsPanelProps> = ({
  notifications,
  open,
  onClose,
}) => {
  const [expandedPayloadId, setExpandedPayloadId] = useState<string | null>(null);

  if (!open) return null;

  const markAsRead = async (notif: NotificationRecord) => {
    if (notif.read) return;
    try {
      await updateDoc(doc(db, 'notifications', notif.notifId), { read: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notif.notifId}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md bg-white h-full border-l border-neutral-200 flex flex-col">
        <div className="p-5 border-b border-neutral-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#E31E24]" />
            <h3 className="font-bold text-base text-[#222222]">Order Notifications</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100"
            aria-label="Close notifications"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {notifications.length === 0 ? (
            <div className="py-12 text-center text-sm text-neutral-500">
              No notifications yet. Order confirmations and status updates will appear here.
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.notifId}
                className={`p-4 rounded-xl border space-y-2 transition-colors ${
                  n.read ? 'bg-white border-neutral-200' : 'bg-red-50/40 border-red-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-sm font-bold text-[#222222]">{n.title}</h4>
                  {!n.read && (
                    <button
                      type="button"
                      onClick={() => markAsRead(n)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#E31E24] hover:underline shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Mark Read
                    </button>
                  )}
                </div>
                <p className="text-xs text-neutral-700 leading-relaxed">{n.message}</p>
                <div className="flex items-center justify-between pt-1 text-[11px] text-neutral-500">
                  <span className="font-mono">
                    {n.createdAt
                      ? n.createdAt.toDate().toLocaleString('en-GB', { hour12: false })
                      : 'Just now'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedPayloadId(expandedPayloadId === n.notifId ? null : n.notifId)
                    }
                    className="inline-flex items-center gap-1 text-neutral-600 hover:text-[#222222] font-medium"
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>WhatsApp API Payload</span>
                  </button>
                </div>

                {expandedPayloadId === n.notifId && (
                  <div className="mt-2 p-2.5 rounded-lg bg-[#222222] text-neutral-100 text-[11px] font-mono overflow-x-auto">
                    <div className="flex items-center gap-1.5 text-neutral-400 mb-1">
                      <Code2 className="w-3 h-3" />
                      <span>WhatsApp Business Template Ready</span>
                    </div>
                    <pre>{JSON.stringify(n.whatsappPayloadPreview, null, 2)}</pre>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
