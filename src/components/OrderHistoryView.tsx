import React, { useState, useMemo } from 'react';
import {
  Search,
  Calendar,
  X,
  History,
  FileText,
  RotateCcw,
  ArrowLeft,
} from 'lucide-react';
import { AuditLogEntry, OrderRecord, OrderStatus } from '../types';
import { formatDateDDMMYYYY, getTodayDateISO, getYesterdayDateISO, summarizeProducts } from '../lib/utils';
import { StatusBadge } from './StatusBadge';

interface OrderHistoryViewProps {
  orders: OrderRecord[];
  auditLogs: AuditLogEntry[];
  loading: boolean;
  onBack: () => void;
}

const ALL_STATUSES: OrderStatus[] = [
  'Submitted',
  'Under Review',
  'Confirmed',
  'Production Planned',
  'Dispatched',
  'Delivered',
  'Cancellation Requested',
  'Cancelled',
  'Rejected',
];

export const OrderHistoryView: React.FC<OrderHistoryViewProps> = ({
  orders,
  auditLogs,
  loading,
  onBack,
}) => {
  // Default history setting: display only the last 1 day of orders
  const [dateScope, setDateScope] = useState<'last1day' | 'all' | 'custom'>('last1day');
  const [customDate, setCustomDate] = useState<string>(getTodayDateISO());
  const [searchId, setSearchId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);

  const yesterdayISO = getYesterdayDateISO();

  const filteredOrders = useMemo(() => {
    const oneDayAgoMs = Date.now() - 24 * 60 * 60 * 1000;

    return orders.filter((order) => {
      // Search by Order ID or Order Date text
      if (searchId.trim()) {
        const q = searchId.trim().toLowerCase();
        const matchesId = order.orderId.toLowerCase().includes(q);
        const matchesDate =
          order.orderDate.includes(q) || formatDateDDMMYYYY(order.orderDate).includes(q);
        if (!matchesId && !matchesDate) return false;
      }

      if (statusFilter !== 'ALL' && order.status !== statusFilter) {
        return false;
      }

      if (dateScope === 'custom' && customDate) {
        return order.orderDate === customDate;
      }

      if (dateScope === 'last1day') {
        const submittedMs = order.submittedAt ? order.submittedAt.toMillis() : 0;
        return submittedMs >= oneDayAgoMs || order.orderDate >= yesterdayISO;
      }

      return true;
    });
  }, [orders, searchId, statusFilter, dateScope, customDate, yesterdayISO]);

  const orderLogs = useMemo(() => {
    if (!selectedOrder) return [];
    return auditLogs
      .filter((l) => l.orderId === selectedOrder.orderId)
      .sort((a, b) => {
        const ta = a.timestamp ? a.timestamp.toMillis() : 0;
        const tb = b.timestamp ? b.timestamp.toMillis() : 0;
        return tb - ta;
      });
  }, [auditLogs, selectedOrder]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-700 hover:text-[#E31E24] transition-colors min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Dashboard</span>
          </button>
          <span className="text-neutral-300">/</span>
          <h2 className="text-xl font-bold text-[#222222]">Order History</h2>
        </div>

        {/* Date Scope Segmented Filter */}
        <div className="flex items-center gap-1 p-1 bg-white border border-neutral-200 rounded-lg">
          <button
            type="button"
            onClick={() => setDateScope('last1day')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              dateScope === 'last1day'
                ? 'bg-[#E31E24] text-white'
                : 'text-neutral-600 hover:text-[#222222]'
            }`}
          >
            Last 1 Day
          </button>
          <button
            type="button"
            onClick={() => setDateScope('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              dateScope === 'all'
                ? 'bg-[#E31E24] text-white'
                : 'text-neutral-600 hover:text-[#222222]'
            }`}
          >
            All Orders
          </button>
          <button
            type="button"
            onClick={() => setDateScope('custom')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              dateScope === 'custom'
                ? 'bg-[#E31E24] text-white'
                : 'text-neutral-600 hover:text-[#222222]'
            }`}
          >
            By Date
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white border border-neutral-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchId}
            onChange={(e) => setSearchId(e.target.value)}
            placeholder="Search by Order ID or DD-MM-YYYY..."
            className="w-full pl-10 pr-4 py-2.5 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#E31E24] min-h-[44px]"
          />
        </div>

        <div className="relative">
          <Calendar className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="date"
            value={customDate}
            onChange={(e) => {
              setCustomDate(e.target.value);
              setDateScope('custom');
            }}
            className="w-full pl-10 pr-4 py-2.5 border border-neutral-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#E31E24] min-h-[44px]"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#E31E24] min-h-[44px]"
        >
          <option value="ALL">All Statuses</option>
          {ALL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Orders Table */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-neutral-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-neutral-600">
              {dateScope === 'last1day'
                ? 'No orders found in the last 1 day matching your filters.'
                : 'No orders match your current filters.'}
            </p>
            {dateScope === 'last1day' && orders.length > 0 && (
              <button
                type="button"
                onClick={() => setDateScope('all')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-neutral-300 text-xs font-semibold text-[#222222] hover:bg-neutral-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Show Older Orders
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 bg-[#F5F5F5] text-xs font-semibold text-neutral-600">
                  <th className="py-3 px-4">Order ID</th>
                  <th className="py-3 px-4">Order Date</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4 text-right">Total Lots</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-sm">
                {filteredOrders.map((order) => (
                  <tr
                    key={order.orderId}
                    onClick={() => setSelectedOrder(order)}
                    className="hover:bg-neutral-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4 font-mono font-bold text-[#E31E24] whitespace-nowrap">
                      {order.orderId}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums whitespace-nowrap">
                      {formatDateDDMMYYYY(order.orderDate)}
                    </td>
                    <td className="py-3.5 px-4 text-[#222222]">
                      {summarizeProducts(order.lots)}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right">
                      {order.totalLots}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={order.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Complete Order Detail Drawer/Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-neutral-200 rounded-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-neutral-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-mono text-lg font-bold text-[#222222]">
                    {selectedOrder.orderId}
                  </h3>
                  <StatusBadge status={selectedOrder.status} />
                </div>
                <p className="text-xs text-neutral-500 mt-1">
                  Submitted {selectedOrder.submissionDate} at {selectedOrder.submissionTime} · Order
                  Date {formatDateDDMMYYYY(selectedOrder.orderDate)} · Revisions:{' '}
                  {selectedOrder.revisionCount || 0}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-2 rounded-lg text-neutral-500 hover:bg-neutral-100"
                aria-label="Close details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Rejection / Cancellation / Additional Remark Banners */}
            {selectedOrder.additionalRemark && (
              <div className="p-3.5 rounded-lg bg-[#F5F5F5] border border-neutral-200 text-xs text-[#222222]">
                <strong>Additional Remark:</strong> {selectedOrder.additionalRemark}
              </div>
            )}
            {selectedOrder.rejectionReason && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-[#B91C1C]">
                <strong>Rejection Reason:</strong> {selectedOrder.rejectionReason}
              </div>
            )}
            {selectedOrder.cancellationReason && (
              <div className="p-3.5 rounded-lg bg-orange-50 border border-orange-200 text-xs text-orange-900">
                <strong>Cancellation Reason:</strong> {selectedOrder.cancellationReason}
              </div>
            )}
            {selectedOrder.adminNotes && (
              <div className="p-3.5 rounded-lg bg-neutral-100 border border-neutral-200 text-xs text-[#222222]">
                <strong>Administrator Notes:</strong> {selectedOrder.adminNotes}
              </div>
            )}

            {/* Lot-Wise Breakdown */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#222222]">
                <FileText className="w-4 h-4 text-[#E31E24]" />
                <span>Lot-Wise Schedule ({selectedOrder.totalLots} Lots)</span>
              </div>
              <div className="border border-neutral-200 rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F5F5F5] border-b border-neutral-200 text-neutral-600">
                      <th className="py-2.5 px-3">Lot #</th>
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-3 text-right">Quantity</th>
                      <th className="py-2.5 px-3">Unit</th>
                      <th className="py-2.5 px-3">Calibration Time (24h)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 font-mono">
                    {selectedOrder.lots.map((lot) => (
                      <tr key={lot.lotNumber}>
                        <td className="py-2.5 px-3 font-semibold">Lot {lot.lotNumber}</td>
                        <td className="py-2.5 px-3 font-sans font-medium text-[#222222]">
                          {lot.product}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{lot.quantity}</td>
                        <td className="py-2.5 px-3">{lot.unit}</td>
                        <td className="py-2.5 px-3 tabular-nums">
                          {lot.calibrationTime || 'Not Specified'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Revision & Cancellation Audit History */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#222222]">
                <History className="w-4 h-4 text-[#E31E24]" />
                <span>Update &amp; Cancellation Audit Trail</span>
              </div>
              {orderLogs.length === 0 ? (
                <p className="text-xs text-neutral-500">No audit entries recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {orderLogs.map((log) => (
                    <div
                      key={log.logId}
                      className="p-3 rounded-lg border border-neutral-200 bg-[#F5F5F5] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#222222]">{log.action}</span>
                        <span className="font-mono text-neutral-500">
                          {log.timestamp
                            ? log.timestamp.toDate().toLocaleString('en-GB', { hour12: false })
                            : 'Just now'}
                        </span>
                      </div>
                      <p className="text-neutral-700">{log.summary}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
