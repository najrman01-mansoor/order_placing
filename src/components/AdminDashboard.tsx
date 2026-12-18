import React, { useState, useMemo } from 'react';
import {
  doc,
  setDoc,
  updateDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  Search,
  Download,
  CheckCircle2,
  XCircle,
  Lock,
  Truck,
  PackageCheck,
  RefreshCw,
  FileSpreadsheet,
  Users,
  FlaskConical,
  ClipboardList,
  Plus,
  ExternalLink,
  AlertCircle,
  X,
  ShieldAlert,
  Webhook,
  Send,
  Copy,
  Check,
} from 'lucide-react';
import {
  AuditAction,
  AuditLogEntry,
  ClientProfile,
  LotUnit,
  OperationType,
  OrderRecord,
  OrderStatus,
  PortalSettings,
  ProductItem,
  SheetsConfig,
  WebhookConfig,
} from '../types';
import {
  db,
  getAccessToken,
  handleFirestoreError,
  signInWithGooglePopup,
} from '../lib/firebase';
import {
  buildWhatsappTemplatePayload,
  exportLotDetailsCSV,
  exportOrdersMasterCSV,
  formatDateDDMMYYYY,
  generateId,
  summarizeProducts,
} from '../lib/utils';
import {
  createShreejiSpreadsheet,
  syncOrderToGoogleSheets,
  verifyAndInitSpreadsheetTabs,
} from '../lib/sheetsSync';
import {
  DEFAULT_N8N_WEBHOOK_URL,
  triggerN8nWebhook,
  WebhookTriggerResult,
} from '../lib/n8nWebhook';
import { StatusBadge } from './StatusBadge';
import { ConfirmDialog } from './ConfirmDialog';

interface AdminDashboardProps {
  adminUid: string;
  orders: OrderRecord[];
  clients: ClientProfile[];
  products: ProductItem[];
  auditLogs: AuditLogEntry[];
  portalSettings: PortalSettings;
  sheetsConfig: SheetsConfig | null;
  webhookConfig: WebhookConfig | null;
  accessToken: string | null;
}

const STANDARD_PRODUCTS: Array<{
  productId: string;
  name: string;
  code: string;
  isotope: string;
  defaultUnit: LotUnit;
}> = [
  { productId: 'PROD-FDG', name: 'F-18 FDG', code: 'FDG-18', isotope: 'Fluorine-18', defaultUnit: 'mCi' },
  { productId: 'PROD-PSMA', name: 'F-18 PSMA-1007', code: 'PSMA-18', isotope: 'Fluorine-18', defaultUnit: 'mCi' },
  { productId: 'PROD-DOPA', name: 'F-18 DOPA', code: 'DOPA-18', isotope: 'Fluorine-18', defaultUnit: 'mCi' },
  { productId: 'PROD-NAF', name: 'F-18 NaF', code: 'NAF-18', isotope: 'Fluorine-18', defaultUnit: 'mCi' },
  { productId: 'PROD-DOTATATE', name: 'Ga-68 DOTATATE', code: 'DOTA-68', isotope: 'Gallium-68', defaultUnit: 'Dose' },
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  adminUid,
  orders,
  clients,
  products,
  auditLogs,
  portalSettings,
  sheetsConfig,
  webhookConfig,
  accessToken,
}) => {
  const [activeTab, setActiveTab] = useState<'orders' | 'clients' | 'products' | 'sheets' | 'webhook'>('orders');

  // Orders filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterProduct, setFilterProduct] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [inspectOrder, setInspectOrder] = useState<OrderRecord | null>(null);

  // Action modal state
  const [actionOrder, setActionOrder] = useState<OrderRecord | null>(null);
  const [actionTargetStatus, setActionTargetStatus] = useState<OrderStatus | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionNotes, setActionNotes] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  // Client edit state
  const [editingClient, setEditingClient] = useState<ClientProfile | null>(null);
  const [editClientName, setEditClientName] = useState('');
  const [editClientMobile, setEditClientMobile] = useState('');

  // Product creation state
  const [newProdName, setNewProdName] = useState('');
  const [newProdCode, setNewProdCode] = useState('');
  const [newProdIsotope, setNewProdIsotope] = useState('Fluorine-18');
  const [newProdUnit, setNewProdUnit] = useState<LotUnit>('mCi');

  // Sheets sync state
  const [spreadsheetIdInput, setSpreadsheetIdInput] = useState(sheetsConfig?.spreadsheetId || '');
  const [sheetsBusy, setSheetsBusy] = useState(false);
  const [sheetsNotice, setSheetsNotice] = useState<string | null>(null);
  const [sheetsError, setSheetsError] = useState<string | null>(null);
  const [sheetsConfirm, setSheetsConfirm] = useState<
    | { type: 'create' }
    | { type: 'link'; id: string }
    | { type: 'syncBatch'; targetOrders: OrderRecord[] }
    | null
  >(null);

  // n8n Webhook state
  const [webhookUrlInput, setWebhookUrlInput] = useState(
    webhookConfig?.webhookUrl || DEFAULT_N8N_WEBHOOK_URL
  );
  const [webhookEnabled, setWebhookEnabled] = useState(
    webhookConfig?.enabled !== false
  );
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookResult, setWebhookResult] = useState<WebhookTriggerResult | null>(null);
  const [webhookSavedMsg, setWebhookSavedMsg] = useState<string | null>(null);
  const [copiedAdminLink, setCopiedAdminLink] = useState(false);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (
          !o.orderId.toLowerCase().includes(q) &&
          !o.clientName.toLowerCase().includes(q) &&
          !o.clientId.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      if (filterDate && o.orderDate !== filterDate) return false;
      if (filterStatus !== 'ALL' && o.status !== filterStatus) return false;
      if (
        filterProduct !== 'ALL' &&
        !o.lots.some((l) => l.product === filterProduct)
      ) {
        return false;
      }
      return true;
    });
  }, [orders, searchQuery, filterDate, filterProduct, filterStatus]);

  const pendingOrFailedOrders = useMemo(
    () => orders.filter((o) => o.sheetsSyncStatus !== 'synced'),
    [orders]
  );

  const startStatusAction = (order: OrderRecord, target: OrderStatus) => {
    setActionOrder(order);
    setActionTargetStatus(target);
    setActionReason('');
    setActionNotes(order.adminNotes || '');
  };

  const executeStatusAction = async () => {
    if (!actionOrder || !actionTargetStatus) return;
    if (actionTargetStatus === 'Rejected' && actionReason.trim().length < 3) {
      return;
    }

    setActionLoading(true);
    let auditAction: AuditAction = 'ORDER_CONFIRMED';
    let notifType: 'info' | 'success' | 'warning' | 'error' = 'info';

    if (actionTargetStatus === 'Confirmed') {
      auditAction =
        actionOrder.status === 'Cancellation Requested'
          ? 'CANCELLATION_REJECTED'
          : 'ORDER_CONFIRMED';
      notifType = 'success';
    } else if (actionTargetStatus === 'Rejected') {
      auditAction = 'ORDER_REJECTED';
      notifType = 'error';
    } else if (actionTargetStatus === 'Production Planned') {
      auditAction = 'PRODUCTION_PLANNED';
    } else if (actionTargetStatus === 'Dispatched') {
      auditAction = 'ORDER_DISPATCHED';
      notifType = 'success';
    } else if (actionTargetStatus === 'Delivered') {
      auditAction = 'ORDER_DELIVERED';
      notifType = 'success';
    } else if (actionTargetStatus === 'Cancelled') {
      auditAction = 'CANCELLATION_APPROVED';
      notifType = 'warning';
    }

    const logId = generateId('LOG');
    const notifId = generateId('NTF');
    const summaryText =
      actionTargetStatus === 'Rejected'
        ? `Order rejected by admin: ${actionReason.trim()}`
        : actionOrder.status === 'Cancellation Requested' && actionTargetStatus === 'Confirmed'
        ? `Cancellation request rejected by admin; order remains Confirmed. ${actionNotes.trim()}`
        : `Status updated from ${actionOrder.status} to ${actionTargetStatus}. ${actionNotes.trim()}`;

    const rejectionReasonVal =
      actionTargetStatus === 'Rejected' ? actionReason.trim() : actionOrder.rejectionReason;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', actionOrder.orderId), {
        status: actionTargetStatus,
        rejectionReason: rejectionReasonVal,
        adminNotes: actionNotes.trim(),
        updatedAt: serverTimestamp(),
        sheetsSyncStatus: 'pending',
      });

      batch.set(doc(db, 'auditLogs', logId), {
        logId,
        orderId: actionOrder.orderId,
        clientUid: actionOrder.clientUid,
        clientId: actionOrder.clientId,
        actorUid: adminUid,
        actorRole: 'admin',
        action: auditAction,
        summary: summaryText.slice(0, 290),
        oldData: { status: actionOrder.status },
        newData: {
          status: actionTargetStatus,
          rejectionReason: rejectionReasonVal,
          adminNotes: actionNotes.trim(),
        },
        timestamp: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        notifId,
        recipientUid: actionOrder.clientUid,
        orderId: actionOrder.orderId,
        title: `Order ${actionOrder.orderId}: ${actionTargetStatus}`,
        message: summaryText.slice(0, 380),
        type: notifType,
        whatsappPayloadPreview: buildWhatsappTemplatePayload({
          recipientPhone: actionOrder.mobileNumber,
          templateName: `shreeji_status_${actionTargetStatus.toLowerCase().replace(/\s+/g, '_')}`,
          orderId: actionOrder.orderId,
          clientName: actionOrder.clientName,
          orderDate: actionOrder.orderDate,
          status: actionTargetStatus,
          totalLots: actionOrder.totalLots,
          note: rejectionReasonVal || actionNotes.trim(),
        }),
        read: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (err) {
      setActionLoading(false);
      handleFirestoreError(err, OperationType.UPDATE, `orders/${actionOrder.orderId}`);
      return;
    }

    // Immediate Google Sheets sync if token & sheet configured
    const token = getAccessToken();
    if (token && sheetsConfig?.spreadsheetId) {
      try {
        const syncedAt = await syncOrderToGoogleSheets(token, sheetsConfig.spreadsheetId, {
          ...actionOrder,
          status: actionTargetStatus,
          rejectionReason: rejectionReasonVal,
          adminNotes: actionNotes.trim(),
        });
        await updateDoc(doc(db, 'orders', actionOrder.orderId), {
          sheetsSyncStatus: 'synced',
          sheetsSyncError: '',
          sheetsSyncedAt: syncedAt,
        });
      } catch (syncErr) {
        const msg = syncErr instanceof Error ? syncErr.message : 'Sheets sync error';
        await updateDoc(doc(db, 'orders', actionOrder.orderId), {
          sheetsSyncStatus: 'failed',
          sheetsSyncError: msg.slice(0, 480),
        }).catch(() => {});
      }
    }

    void triggerN8nWebhook({
      event: auditAction,
      order: {
        ...actionOrder,
        status: actionTargetStatus,
        rejectionReason: rejectionReasonVal,
        adminNotes: actionNotes.trim(),
      },
      webhookConfig,
      extraNote: summaryText,
    });

    setActionLoading(false);
    setActionOrder(null);
    setActionTargetStatus(null);
    if (inspectOrder?.orderId === actionOrder.orderId) {
      setInspectOrder(null);
    }
  };

  const handleSaveWebhookConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setWebhookSavedMsg(null);
    const cleanedUrl = webhookUrlInput.trim() || DEFAULT_N8N_WEBHOOK_URL;
    try {
      await setDoc(
        doc(db, 'settings', 'webhookConfig'),
        {
          settingId: 'webhookConfig',
          webhookUrl: cleanedUrl,
          enabled: webhookEnabled,
        },
        { merge: true }
      );
      setWebhookUrlInput(cleanedUrl);
      setWebhookSavedMsg('n8n webhook settings saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/webhookConfig');
    }
  };

  const handleTestWebhook = async (sampleOrder?: OrderRecord) => {
    setWebhookBusy(true);
    setWebhookResult(null);
    const targetConfig: WebhookConfig = {
      settingId: 'webhookConfig',
      webhookUrl: webhookUrlInput.trim() || DEFAULT_N8N_WEBHOOK_URL,
      enabled: true,
    };
    const res = await triggerN8nWebhook({
      event: sampleOrder ? 'ORDER_DISPATCHED' : 'TEST_TRIGGER',
      order: sampleOrder || {
        orderId: 'SHJ-TEST-0001',
        clientId: 'SHJ-CL-TEST',
        clientName: 'Shreeji Test Diagnostic Centre',
        mobileNumber: '9876543210',
        orderDate: new Date().toISOString().slice(0, 10),
        status: 'Submitted',
        totalLots: 1,
        additionalRemark: 'Test webhook trigger from Shreeji Admin Console',
        lots: [
          {
            lotNumber: 1,
            product: 'F-18 FDG',
            quantity: 100,
            unit: 'mCi',
            calibrationTime: '12:20',
          },
        ],
      },
      webhookConfig: targetConfig,
    });
    setWebhookResult(res);
    setWebhookBusy(false);

    await setDoc(
      doc(db, 'settings', 'webhookConfig'),
      {
        settingId: 'webhookConfig',
        webhookUrl: targetConfig.webhookUrl,
        enabled: webhookEnabled,
        lastTriggeredAt: res.triggeredAt,
        lastStatus: res.ok ? `HTTP ${res.status}` : `Failed (${res.status})`,
        lastError: res.error || '',
      },
      { merge: true }
    ).catch(() => {});
  };

  const handleToggleClientStatus = async (c: ClientProfile) => {
    const nextStatus = c.status === 'active' ? 'deactivated' : 'active';
    try {
      await updateDoc(doc(db, 'clients', c.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `clients/${c.uid}`);
    }
  };

  const handleToggleClientMobileEdit = async (c: ClientProfile) => {
    try {
      await updateDoc(doc(db, 'clients', c.uid), {
        allowMobileEdit: !c.allowMobileEdit,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `clients/${c.uid}`);
    }
  };

  const handleSaveClientEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient) return;
    try {
      await updateDoc(doc(db, 'clients', editingClient.uid), {
        clientName: editClientName.trim(),
        mobileNumber: editClientMobile.trim(),
        updatedAt: serverTimestamp(),
      });
      setEditingClient(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `clients/${editingClient.uid}`);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProdName.trim() || !newProdCode.trim()) return;
    const productId = generateId('PROD');
    try {
      await setDoc(doc(db, 'products', productId), {
        productId,
        name: newProdName.trim(),
        code: newProdCode.trim(),
        isotope: newProdIsotope.trim() || 'Fluorine-18',
        defaultUnit: newProdUnit,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewProdName('');
      setNewProdCode('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `products/${productId}`);
    }
  };

  const handleSeedStandardProducts = async () => {
    try {
      const batch = writeBatch(db);
      for (const p of STANDARD_PRODUCTS) {
        if (!products.some((existing) => existing.productId === p.productId)) {
          batch.set(doc(db, 'products', p.productId), {
            ...p,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'products');
    }
  };

  const handleToggleProductActive = async (prod: ProductItem) => {
    try {
      await updateDoc(doc(db, 'products', prod.productId), {
        active: !prod.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${prod.productId}`);
    }
  };

  const handleUpdatePortalSetting = async (patch: Partial<PortalSettings>) => {
    try {
      await setDoc(
        doc(db, 'settings', 'portal'),
        {
          settingId: 'portal',
          allowDateChange: portalSettings.allowDateChange,
          allowMobileEditGlobal: portalSettings.allowMobileEditGlobal,
          ...patch,
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/portal');
    }
  };

  const handleExecuteSheetsConfirm = async () => {
    if (!sheetsConfirm) return;
    const token = getAccessToken();
    if (!token) {
      setSheetsError('Google Sheets session token missing. Please click "Connect Google Sheets" first.');
      setSheetsConfirm(null);
      return;
    }

    setSheetsBusy(true);
    setSheetsError(null);
    setSheetsNotice(null);

    try {
      if (sheetsConfirm.type === 'create') {
        const info = await createShreejiSpreadsheet(token);
        await setDoc(doc(db, 'settings', 'sheetsConfig'), {
          settingId: 'sheetsConfig',
          spreadsheetId: info.spreadsheetId,
          spreadsheetUrl: info.spreadsheetUrl,
          spreadsheetTitle: info.spreadsheetTitle,
          lastSyncedAt: new Date().toISOString(),
        });
        setSpreadsheetIdInput(info.spreadsheetId);
        setSheetsNotice(
          `Created spreadsheet "${info.spreadsheetTitle}" with ORDER MASTER and LOT DETAILS tabs.`
        );
      } else if (sheetsConfirm.type === 'link') {
        const info = await verifyAndInitSpreadsheetTabs(token, sheetsConfirm.id);
        await setDoc(doc(db, 'settings', 'sheetsConfig'), {
          settingId: 'sheetsConfig',
          spreadsheetId: info.spreadsheetId,
          spreadsheetUrl: info.spreadsheetUrl,
          spreadsheetTitle: info.spreadsheetTitle,
          lastSyncedAt: new Date().toISOString(),
        });
        setSheetsNotice(
          `Verified spreadsheet "${info.spreadsheetTitle}" with ORDER MASTER and LOT DETAILS tabs.`
        );
      } else if (sheetsConfirm.type === 'syncBatch') {
        if (!sheetsConfig?.spreadsheetId) {
          throw new Error('Please create or link a Google Spreadsheet first.');
        }
        let syncedCount = 0;
        let failedCount = 0;
        for (const ord of sheetsConfirm.targetOrders) {
          try {
            const syncedAt = await syncOrderToGoogleSheets(
              token,
              sheetsConfig.spreadsheetId,
              ord
            );
            await updateDoc(doc(db, 'orders', ord.orderId), {
              sheetsSyncStatus: 'synced',
              sheetsSyncError: '',
              sheetsSyncedAt: syncedAt,
            });
            syncedCount++;
          } catch (err) {
            failedCount++;
            const msg = err instanceof Error ? err.message : 'Sync failed';
            await updateDoc(doc(db, 'orders', ord.orderId), {
              sheetsSyncStatus: 'failed',
              sheetsSyncError: msg.slice(0, 480),
            });
          }
        }
        setSheetsNotice(
          `Synchronization complete: ${syncedCount} order(s) synced${failedCount > 0 ? `, ${failedCount} failed` : ''}.`
        );
      }
    } catch (err: unknown) {
      setSheetsError(err instanceof Error ? err.message : 'Google Sheets operation failed.');
    } finally {
      setSheetsBusy(false);
      setSheetsConfirm(null);
    }
  };

  const inspectLogs = useMemo(() => {
    if (!inspectOrder) return [];
    return auditLogs
      .filter((l) => l.orderId === inspectOrder.orderId)
      .sort((a, b) => (b.timestamp?.toMillis() || 0) - (a.timestamp?.toMillis() || 0));
  }, [auditLogs, inspectOrder]);

  return (
    <div className="space-y-6">
      {/* Admin Header Summary & Tabs */}
      <div className="bg-white border border-neutral-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-[#222222]">
            Shreeji Administrator Console
          </h1>
          <p className="text-xs text-neutral-600 mt-0.5">
            {orders.length} Total Orders · {orders.filter((o) => o.status === 'Submitted').length}{' '}
            Awaiting Confirmation ·{' '}
            {orders.filter((o) => o.status === 'Cancellation Requested').length} Cancellation
            Requests
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-[#F5F5F5] rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'orders' ? 'bg-[#E31E24] text-white' : 'text-neutral-700 hover:text-[#222222]'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>Orders</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('clients')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'clients' ? 'bg-[#E31E24] text-white' : 'text-neutral-700 hover:text-[#222222]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Clients</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('products')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'products' ? 'bg-[#E31E24] text-white' : 'text-neutral-700 hover:text-[#222222]'
            }`}
          >
            <FlaskConical className="w-4 h-4" />
            <span>Products &amp; Rules</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sheets')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'sheets' ? 'bg-[#E31E24] text-white' : 'text-neutral-700 hover:text-[#222222]'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Google Sheets Sync</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('webhook')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'webhook' ? 'bg-[#E31E24] text-white' : 'text-neutral-700 hover:text-[#222222]'
            }`}
          >
            <Webhook className="w-4 h-4" />
            <span>n8n Webhook</span>
          </button>
        </div>
      </div>

      {/* TAB 1: ORDERS */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search client name or Order ID..."
                  className="w-full pl-9 pr-3 py-2 border border-neutral-300 rounded-lg text-sm min-h-[42px]"
                />
              </div>
              <input
                type="date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm font-mono min-h-[42px]"
              />
              <select
                value={filterProduct}
                onChange={(e) => setFilterProduct(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm bg-white min-h-[42px]"
              >
                <option value="ALL">All Products</option>
                {products.map((p) => (
                  <option key={p.productId} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm bg-white min-h-[42px]"
              >
                <option value="ALL">All Statuses</option>
                {[
                  'Submitted',
                  'Under Review',
                  'Confirmed',
                  'Production Planned',
                  'Dispatched',
                  'Delivered',
                  'Cancellation Requested',
                  'Cancelled',
                  'Rejected',
                ].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-xs text-neutral-600">
                Showing <strong className="font-mono">{filteredOrders.length}</strong> orders
                {filterDate && (
                  <button
                    type="button"
                    onClick={() => setFilterDate('')}
                    className="ml-2 text-[#E31E24] font-semibold hover:underline"
                  >
                    Clear Date
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => exportOrdersMasterCSV(filteredOrders)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-neutral-300 rounded-lg text-xs font-semibold text-[#222222] hover:bg-neutral-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Order Master CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportLotDetailsCSV(filteredOrders)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-neutral-300 rounded-lg text-xs font-semibold text-[#222222] hover:bg-neutral-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Lot Details CSV</span>
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white border border-neutral-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F5F5F5] border-b border-neutral-200 text-xs font-semibold text-neutral-600">
                  <th className="py-3 px-4">Order ID</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Order Date</th>
                  <th className="py-3 px-4">Products</th>
                  <th className="py-3 px-4 text-right">Lots</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Sheets Sync</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-sm">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-neutral-500">
                      No orders match the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order) => (
                    <tr key={order.orderId} className="hover:bg-neutral-50">
                      <td className="py-3 px-4 font-mono font-bold text-[#E31E24] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setInspectOrder(order)}
                          className="hover:underline"
                        >
                          {order.orderId}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#222222]">{order.clientName}</div>
                        <div className="text-xs font-mono text-neutral-500">
                          {order.clientId} · {order.mobileNumber}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        {formatDateDDMMYYYY(order.orderDate)}
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-700">
                        {summarizeProducts(order.lots)}
                      </td>
                      <td className="py-3 px-4 font-mono text-right">{order.totalLots}</td>
                      <td className="py-3 px-4">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="py-3 px-4 text-xs font-mono">
                        {order.sheetsSyncStatus === 'synced' && (
                          <span className="text-emerald-700 font-semibold">Synced</span>
                        )}
                        {order.sheetsSyncStatus === 'pending' && (
                          <span className="text-amber-700 font-semibold">Pending</span>
                        )}
                        {order.sheetsSyncStatus === 'failed' && (
                          <span className="text-[#B91C1C] font-semibold">Failed</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setInspectOrder(order)}
                          className="px-3 py-1.5 rounded-md border border-neutral-300 text-xs font-semibold text-[#222222] hover:bg-neutral-100"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CLIENTS */}
      {activeTab === 'clients' && (
        <div className="bg-white border border-neutral-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F5F5F5] border-b border-neutral-200 text-xs font-semibold text-neutral-600">
                <th className="py-3 px-4">Client ID</th>
                <th className="py-3 px-4">Hospital / Client Name</th>
                <th className="py-3 px-4">Mobile Number</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Mobile Edit</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 text-sm">
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-neutral-500">
                    No registered clients yet.
                  </td>
                </tr>
              ) : (
                clients.map((c) => (
                  <tr key={c.uid} className="hover:bg-neutral-50">
                    <td className="py-3 px-4 font-mono font-bold text-[#222222]">{c.clientId}</td>
                    <td className="py-3 px-4 font-semibold text-[#222222]">{c.clientName}</td>
                    <td className="py-3 px-4 font-mono">{c.mobileNumber}</td>
                    <td className="py-3 px-4 text-xs text-neutral-600">{c.email}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => handleToggleClientMobileEdit(c)}
                        className={`px-2.5 py-1 rounded text-xs font-semibold border ${
                          c.allowMobileEdit
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-neutral-100 border-neutral-200 text-neutral-600'
                        }`}
                      >
                        {c.allowMobileEdit ? 'Allowed' : 'Locked'}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold border ${
                          c.status === 'active'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-red-50 border-red-200 text-[#B91C1C]'
                        }`}
                      >
                        {c.status === 'active' ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingClient(c);
                          setEditClientName(c.clientName);
                          setEditClientMobile(c.mobileNumber);
                        }}
                        className="px-2.5 py-1.5 rounded border border-neutral-300 text-xs font-semibold hover:bg-neutral-100"
                      >
                        Edit Identity
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleClientStatus(c)}
                        className={`px-2.5 py-1.5 rounded text-xs font-semibold text-white ${
                          c.status === 'active'
                            ? 'bg-[#B91C1C] hover:bg-red-800'
                            : 'bg-emerald-700 hover:bg-emerald-800'
                        }`}
                      >
                        {c.status === 'active' ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: PRODUCTS & PORTAL RULES */}
      {activeTab === 'products' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#222222]">
                  Radiopharmaceutical Product Master
                </h2>
                <p className="text-xs text-neutral-600">
                  Active products populate the client order dropdown automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSeedStandardProducts}
                className="px-3.5 py-2 border border-neutral-300 rounded-lg text-xs font-semibold text-[#222222] hover:bg-neutral-50"
              >
                Seed Standard Shreeji Isotopes
              </button>
            </div>

            <form
              onSubmit={handleAddProduct}
              className="grid grid-cols-1 sm:grid-cols-5 gap-3 p-4 rounded-lg bg-[#F5F5F5] border border-neutral-200"
            >
              <input
                type="text"
                required
                placeholder="Product Name (e.g. F-18 FDG)"
                value={newProdName}
                onChange={(e) => setNewProdName(e.target.value)}
                className="sm:col-span-2 px-3 py-2 border border-neutral-300 rounded-lg text-sm bg-white"
              />
              <input
                type="text"
                required
                placeholder="Code (FDG-18)"
                value={newProdCode}
                onChange={(e) => setNewProdCode(e.target.value)}
                className="px-3 py-2 border border-neutral-300 rounded-lg text-sm font-mono bg-white"
              />
              <select
                value={newProdUnit}
                onChange={(e) => setNewProdUnit(e.target.value as LotUnit)}
                className="px-3 py-2 border border-neutral-300 rounded-lg text-sm bg-white"
              >
                <option value="mCi">mCi</option>
                <option value="Dose">Dose</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#E31E24] text-white text-xs font-semibold rounded-lg hover:bg-[#C4161C]"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>
              <input
                type="text"
                placeholder="Isotope (e.g. Fluorine-18)"
                value={newProdIsotope}
                onChange={(e) => setNewProdIsotope(e.target.value)}
                className="sm:col-span-5 px-3 py-2 border border-neutral-300 rounded-lg text-xs bg-white"
              />
            </form>

            <div className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg overflow-hidden">
              {products.length === 0 ? (
                <div className="p-6 text-center text-sm text-neutral-500">
                  No products yet. Click "Seed Standard Shreeji Isotopes" or add one above.
                </div>
              ) : (
                products.map((p) => (
                  <div
                    key={p.productId}
                    className="p-3.5 flex items-center justify-between gap-4 bg-white"
                  >
                    <div>
                      <p className="font-semibold text-sm text-[#222222]">{p.name}</p>
                      <p className="text-xs text-neutral-500 font-mono">
                        {p.code} · {p.isotope} · Default: {p.defaultUnit}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleProductActive(p)}
                      className={`px-3 py-1.5 rounded text-xs font-semibold border ${
                        p.active
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-neutral-100 border-neutral-200 text-neutral-600'
                      }`}
                    >
                      {p.active ? 'Active' : 'Disabled'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-4 bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-5 h-fit">
            <div>
              <h2 className="text-lg font-bold text-[#222222]">Portal Ordering Rules</h2>
              <p className="text-xs text-neutral-600 mt-1">
                Control global permissions for all client order forms.
              </p>
            </div>

            <div className="space-y-4">
              <div className="p-4 rounded-lg border border-neutral-200 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#222222]">Allow Order Date Change</p>
                  <p className="text-xs text-neutral-500">
                    If off, clients can only order for Tomorrow.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleUpdatePortalSetting({ allowDateChange: !portalSettings.allowDateChange })
                  }
                  className={`px-3 py-1.5 rounded text-xs font-semibold ${
                    portalSettings.allowDateChange
                      ? 'bg-[#E31E24] text-white'
                      : 'bg-neutral-200 text-neutral-700'
                  }`}
                >
                  {portalSettings.allowDateChange ? 'Enabled' : 'Locked'}
                </button>
              </div>

              <div className="p-4 rounded-lg border border-neutral-200 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#222222]">Global Mobile Editing</p>
                  <p className="text-xs text-neutral-500">
                    Allow all clients to edit registered mobile on orders.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleUpdatePortalSetting({
                      allowMobileEditGlobal: !portalSettings.allowMobileEditGlobal,
                    })
                  }
                  className={`px-3 py-1.5 rounded text-xs font-semibold ${
                    portalSettings.allowMobileEditGlobal
                      ? 'bg-[#E31E24] text-white'
                      : 'bg-neutral-200 text-neutral-700'
                  }`}
                >
                  {portalSettings.allowMobileEditGlobal ? 'Enabled' : 'Locked'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: GOOGLE SHEETS SYNC */}
      {activeTab === 'sheets' && (
        <div className="space-y-6">
          <div className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-[#222222]">
                  Google Sheets Integration (ORDER MASTER &amp; LOT DETAILS)
                </h2>
                <p className="text-xs text-neutral-600 mt-1">
                  Firebase Firestore is the primary source of truth. Every order creates 1 row in{' '}
                  <strong>ORDER MASTER</strong> and N rows in <strong>LOT DETAILS</strong>{' '}
                  without duplicates.
                </p>
              </div>
              {!accessToken ? (
                <button
                  type="button"
                  onClick={() => signInWithGooglePopup()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#E31E24] text-white text-xs font-semibold rounded-lg hover:bg-[#C4161C]"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Connect Google Sheets</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Google Sheets Connected</span>
                </span>
              )}
            </div>

            {sheetsNotice && (
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                {sheetsNotice}
              </div>
            )}
            {sheetsError && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-[#B91C1C]">
                {sheetsError}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-[#F5F5F5] border border-neutral-200 space-y-3">
                <h3 className="text-sm font-bold text-[#222222]">
                  1. Create or Link Target Spreadsheet
                </h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!accessToken || sheetsBusy}
                    onClick={() => setSheetsConfirm({ type: 'create' })}
                    className="px-4 py-2.5 bg-[#E31E24] text-white text-xs font-semibold rounded-lg hover:bg-[#C4161C] disabled:opacity-50"
                  >
                    Create New SHREEJI Spreadsheet
                  </button>
                  {sheetsConfig?.spreadsheetUrl && (
                    <a
                      href={sheetsConfig.spreadsheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-neutral-300 text-xs font-semibold text-[#222222] rounded-lg hover:bg-neutral-50"
                    >
                      <span>Open Spreadsheet</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={spreadsheetIdInput}
                    onChange={(e) => setSpreadsheetIdInput(e.target.value)}
                    placeholder="Or paste existing Google Spreadsheet ID..."
                    className="flex-1 px-3 py-2 border border-neutral-300 rounded-lg text-xs font-mono bg-white"
                  />
                  <button
                    type="button"
                    disabled={!accessToken || !spreadsheetIdInput.trim() || sheetsBusy}
                    onClick={() =>
                      setSheetsConfirm({ type: 'link', id: spreadsheetIdInput.trim() })
                    }
                    className="px-4 py-2 border border-neutral-300 bg-white text-xs font-semibold rounded-lg hover:bg-neutral-100 disabled:opacity-50"
                  >
                    Verify &amp; Link
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-lg bg-[#F5F5F5] border border-neutral-200 space-y-3">
                <h3 className="text-sm font-bold text-[#222222]">
                  2. Synchronization Queue Status
                </h3>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-white border border-neutral-200 rounded-lg p-3">
                    <div className="font-mono text-lg font-bold text-emerald-700">
                      {orders.filter((o) => o.sheetsSyncStatus === 'synced').length}
                    </div>
                    <div className="text-[11px] text-neutral-500">Synced</div>
                  </div>
                  <div className="bg-white border border-neutral-200 rounded-lg p-3">
                    <div className="font-mono text-lg font-bold text-amber-700">
                      {orders.filter((o) => o.sheetsSyncStatus === 'pending').length}
                    </div>
                    <div className="text-[11px] text-neutral-500">Pending</div>
                  </div>
                  <div className="bg-white border border-neutral-200 rounded-lg p-3">
                    <div className="font-mono text-lg font-bold text-[#B91C1C]">
                      {orders.filter((o) => o.sheetsSyncStatus === 'failed').length}
                    </div>
                    <div className="text-[11px] text-neutral-500">Failed</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={
                      !accessToken ||
                      !sheetsConfig?.spreadsheetId ||
                      pendingOrFailedOrders.length === 0 ||
                      sheetsBusy
                    }
                    onClick={() =>
                      setSheetsConfirm({
                        type: 'syncBatch',
                        targetOrders: pendingOrFailedOrders,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#222222] text-white text-xs font-semibold rounded-lg hover:bg-neutral-800 disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Sync Pending &amp; Failed ({pendingOrFailedOrders.length})</span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      !accessToken ||
                      !sheetsConfig?.spreadsheetId ||
                      orders.length === 0 ||
                      sheetsBusy
                    }
                    onClick={() =>
                      setSheetsConfirm({ type: 'syncBatch', targetOrders: orders })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-neutral-300 bg-white text-xs font-semibold text-[#222222] rounded-lg hover:bg-neutral-100 disabled:opacity-50"
                  >
                    <span>Re-sync All ({orders.length})</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: n8n WEBHOOK & ADMIN LINK */}
      {activeTab === 'webhook' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="text-lg font-bold text-[#222222]">
                n8n Webhook Trigger Integration
              </h2>
              <p className="text-xs text-neutral-600 mt-1">
                Automatically sends structured order, lot, mobile, and remark payloads to your n8n
                workflow whenever an order is submitted, updated, cancelled, or status-changed.
              </p>
            </div>

            <form onSubmit={handleSaveWebhookConfig} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#222222] mb-1.5">
                  n8n Webhook Endpoint URL
                </label>
                <input
                  type="url"
                  required
                  value={webhookUrlInput}
                  onChange={(e) => setWebhookUrlInput(e.target.value)}
                  placeholder={DEFAULT_N8N_WEBHOOK_URL}
                  className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-lg text-xs font-mono bg-white min-h-[44px]"
                />
              </div>

              <div className="p-4 rounded-lg bg-[#F5F5F5] border border-neutral-200 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-[#222222]">
                    Automatic Order Event Trigger
                  </p>
                  <p className="text-xs text-neutral-500">
                    Trigger webhook automatically on New Order, Update, Cancel, and Status updates.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWebhookEnabled((v) => !v)}
                  className={`px-3.5 py-1.5 rounded text-xs font-semibold ${
                    webhookEnabled
                      ? 'bg-emerald-700 text-white'
                      : 'bg-neutral-300 text-neutral-800'
                  }`}
                >
                  {webhookEnabled ? 'Enabled' : 'Paused'}
                </button>
              </div>

              {webhookSavedMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  {webhookSavedMsg}
                </div>
              )}

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-[#E31E24] text-white text-xs font-semibold rounded-lg hover:bg-[#C4161C] min-h-[42px]"
                >
                  Save Webhook Settings
                </button>
                <button
                  type="button"
                  disabled={webhookBusy}
                  onClick={() => handleTestWebhook()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#222222] text-white text-xs font-semibold rounded-lg hover:bg-neutral-800 disabled:opacity-50 min-h-[42px]"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{webhookBusy ? 'Triggering...' : 'Test Webhook Trigger'}</span>
                </button>
              </div>
            </form>

            {webhookResult && (
              <div
                className={`p-4 rounded-lg border text-xs space-y-1.5 ${
                  webhookResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-[#B91C1C]'
                }`}
              >
                <div className="font-bold">
                  {webhookResult.ok
                    ? `Webhook Triggered Successfully (HTTP ${webhookResult.status})`
                    : `Webhook Trigger Failed${webhookResult.status ? ` (HTTP ${webhookResult.status})` : ''}`}
                </div>
                {webhookResult.error && <p>{webhookResult.error}</p>}
                {webhookResult.responseText && (
                  <pre className="font-mono text-[11px] bg-white/70 p-2 rounded overflow-x-auto">
                    {webhookResult.responseText}
                  </pre>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-4 h-fit">
            <div>
              <h3 className="text-base font-bold text-[#222222]">Direct Admin Access Link</h3>
              <p className="text-xs text-neutral-600 mt-1">
                The Admin Console tab is hidden from the client portal. Bookmark or share this
                direct link with authorized Shreeji administrators only.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[#F5F5F5] border border-neutral-200 font-mono text-xs break-all text-[#222222]">
              {`${window.location.origin}/admin`}
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(`${window.location.origin}/admin`);
                setCopiedAdminLink(true);
                setTimeout(() => setCopiedAdminLink(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 border border-neutral-300 rounded-lg text-xs font-semibold text-[#222222] hover:bg-neutral-50"
            >
              {copiedAdminLink ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedAdminLink ? 'Copied Admin Link' : 'Copy Admin Link'}</span>
            </button>

            {webhookConfig?.lastTriggeredAt && (
              <div className="pt-3 border-t border-neutral-100 text-xs text-neutral-600 space-y-1">
                <div>
                  Last Triggered: <span className="font-mono">{webhookConfig.lastTriggeredAt}</span>
                </div>
                <div>
                  Last Status: <span className="font-mono font-semibold">{webhookConfig.lastStatus}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inspect & Manage Order Modal */}
      {inspectOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-neutral-200 rounded-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-neutral-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-mono text-lg font-bold text-[#222222]">
                    {inspectOrder.orderId}
                  </h3>
                  <StatusBadge status={inspectOrder.status} />
                </div>
                <p className="text-xs text-neutral-600 mt-1">
                  {inspectOrder.clientName} ({inspectOrder.clientId}) · Mobile:{' '}
                  {inspectOrder.mobileNumber} · Order Date:{' '}
                  {formatDateDDMMYYYY(inspectOrder.orderDate)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectOrder(null)}
                className="p-2 rounded-lg text-neutral-500 hover:bg-neutral-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {inspectOrder.additionalRemark && (
              <div className="p-3.5 rounded-lg bg-[#F5F5F5] border border-neutral-200 text-xs text-[#222222]">
                <strong>Additional Remark:</strong> {inspectOrder.additionalRemark}
              </div>
            )}

            {inspectOrder.cancellationReason && (
              <div className="p-3.5 rounded-lg bg-orange-50 border border-orange-200 text-xs text-orange-900">
                <strong>Client Cancellation Reason:</strong> {inspectOrder.cancellationReason}
              </div>
            )}

            <div className="border border-neutral-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F5F5F5] border-b border-neutral-200 text-neutral-600">
                    <th className="py-2 px-3">Lot #</th>
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-3 text-right">Qty</th>
                    <th className="py-2 px-3">Unit</th>
                    <th className="py-2 px-3">Calibration (24h)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 font-mono">
                  {inspectOrder.lots.map((l) => (
                    <tr key={l.lotNumber}>
                      <td className="py-2 px-3 font-semibold">Lot {l.lotNumber}</td>
                      <td className="py-2 px-3 font-sans font-medium">{l.product}</td>
                      <td className="py-2 px-3 text-right">{l.quantity}</td>
                      <td className="py-2 px-3">{l.unit}</td>
                      <td className="py-2 px-3">{l.calibrationTime || 'Not Specified'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Workflow Action Buttons */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-neutral-600 uppercase">
                Administrator Actions
              </h4>
              <div className="flex flex-wrap gap-2">
                {inspectOrder.status === 'Cancellation Requested' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => startStatusAction(inspectOrder, 'Cancelled')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#B91C1C] text-white text-xs font-semibold hover:bg-red-800"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Approve Cancellation
                    </button>
                    <button
                      type="button"
                      onClick={() => startStatusAction(inspectOrder, 'Confirmed')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-xs font-semibold text-[#222222] hover:bg-neutral-50"
                    >
                      <ShieldAlert className="w-4 h-4" />
                      Reject Cancellation (Keep Confirmed)
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => startStatusAction(inspectOrder, 'Confirmed')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Confirm Order
                    </button>
                    <button
                      type="button"
                      onClick={() => startStatusAction(inspectOrder, 'Production Planned')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 text-white text-xs font-semibold hover:bg-indigo-800"
                    >
                      <Lock className="w-4 h-4" />
                      Lock Production Planned
                    </button>
                    <button
                      type="button"
                      onClick={() => startStatusAction(inspectOrder, 'Dispatched')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-700 text-white text-xs font-semibold hover:bg-violet-800"
                    >
                      <Truck className="w-4 h-4" />
                      Mark Dispatched
                    </button>
                    <button
                      type="button"
                      onClick={() => startStatusAction(inspectOrder, 'Delivered')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-neutral-800 text-white text-xs font-semibold hover:bg-neutral-900"
                    >
                      <PackageCheck className="w-4 h-4" />
                      Mark Delivered
                    </button>
                    <button
                      type="button"
                      onClick={() => startStatusAction(inspectOrder, 'Rejected')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 bg-red-50 text-[#B91C1C] text-xs font-semibold hover:bg-red-100"
                    >
                      <XCircle className="w-4 h-4" />
                      Reject Order
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={webhookBusy}
                  onClick={() => handleTestWebhook(inspectOrder)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-300 bg-white text-[#222222] text-xs font-semibold hover:bg-neutral-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{webhookBusy ? 'Triggering...' : 'Trigger n8n Webhook'}</span>
                </button>
              </div>
              {webhookResult && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    webhookResult.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-[#B91C1C]'
                  }`}
                >
                  <span className="font-bold">
                    {webhookResult.ok
                      ? `n8n Webhook Triggered (HTTP ${webhookResult.status})`
                      : `n8n Webhook Failed${webhookResult.status ? ` (HTTP ${webhookResult.status})` : ''}`}
                  </span>
                  {webhookResult.error && <span className="ml-2">{webhookResult.error}</span>}
                </div>
              )}
            </div>

            {inspectLogs.length > 0 && (
              <div className="space-y-2 border-t border-neutral-100 pt-3">
                <h4 className="text-xs font-bold text-neutral-600 uppercase">Audit Trail</h4>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {inspectLogs.map((l) => (
                    <div key={l.logId} className="text-xs p-2.5 bg-[#F5F5F5] rounded border border-neutral-200">
                      <span className="font-semibold">{l.action}</span> · {l.summary}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Status Action Confirmation Modal */}
      {actionOrder && actionTargetStatus && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white border border-neutral-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#222222]">
              Update Status to {actionTargetStatus}
            </h3>
            <p className="text-xs text-neutral-600">
              Order <span className="font-mono font-bold">{actionOrder.orderId}</span> (
              {actionOrder.clientName})
            </p>

            {actionTargetStatus === 'Rejected' && (
              <div>
                <label className="block text-xs font-semibold text-[#222222] mb-1">
                  Rejection Reason *
                </label>
                <textarea
                  required
                  rows={3}
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Enter clear reason for order rejection..."
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#222222] mb-1">
                Administrator Notes (Optional)
              </label>
              <input
                type="text"
                value={actionNotes}
                onChange={(e) => setActionNotes(e.target.value)}
                placeholder="e.g., Batch #412 scheduled for 06:30 dispatch"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm"
              />
            </div>

            {actionTargetStatus === 'Rejected' && actionReason.trim().length < 3 && (
              <p className="text-xs text-[#B91C1C] flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" />
                Rejection reason is required.
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setActionOrder(null);
                  setActionTargetStatus(null);
                }}
                className="px-4 py-2 border border-neutral-300 rounded-lg text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  actionLoading ||
                  (actionTargetStatus === 'Rejected' && actionReason.trim().length < 3)
                }
                onClick={executeStatusAction}
                className="px-4 py-2 bg-[#E31E24] text-white rounded-lg text-xs font-semibold disabled:opacity-50"
              >
                {actionLoading ? 'Updating...' : 'Confirm & Update'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Client Identity Edit Modal */}
      {editingClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <form
            onSubmit={handleSaveClientEdit}
            className="bg-white border border-neutral-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-[#222222]">
              Update Registered Client Identity
            </h3>
            <div>
              <label className="block text-xs font-semibold text-[#222222] mb-1">
                Hospital / Client Name
              </label>
              <input
                type="text"
                required
                value={editClientName}
                onChange={(e) => setEditClientName(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#222222] mb-1">
                Registered Mobile Number
              </label>
              <input
                type="tel"
                required
                value={editClientMobile}
                onChange={(e) => setEditClientMobile(e.target.value)}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingClient(null)}
                className="px-4 py-2 border border-neutral-300 rounded-lg text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#E31E24] text-white rounded-lg text-xs font-semibold"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Google Sheets Explicit User Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(sheetsConfirm)}
        title={
          sheetsConfirm?.type === 'create'
            ? 'Create Google Spreadsheet?'
            : sheetsConfirm?.type === 'link'
            ? 'Initialize & Link Google Spreadsheet?'
            : 'Synchronize Orders to Google Sheets?'
        }
        description={
          sheetsConfirm?.type === 'create'
            ? 'This will create a new Google Sheet in your Google account with two tabs: ORDER MASTER (10 columns) and LOT DETAILS (9 columns).'
            : sheetsConfirm?.type === 'link'
            ? `This will inspect spreadsheet "${sheetsConfirm.id}", create ORDER MASTER and LOT DETAILS tabs if missing, and write column headers.`
            : `This will write or update ${sheetsConfirm?.targetOrders.length || 0} order(s) across ORDER MASTER and LOT DETAILS in Google Sheets without creating duplicates.`
        }
        confirmLabel="Proceed with Google Sheets"
        cancelLabel="Cancel"
        loading={sheetsBusy}
        onCancel={() => setSheetsConfirm(null)}
        onConfirm={handleExecuteSheetsConfirm}
      />
    </div>
  );
};
