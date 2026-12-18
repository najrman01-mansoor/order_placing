import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  ClipboardPlus,
  Edit3,
  History,
  LogOut,
  Shield,
  UserCircle2,
  XCircle,
  ArrowLeft,
  Building2,
} from 'lucide-react';
import {
  AuditLogEntry,
  ClientProfile,
  NotificationRecord,
  OperationType,
  OrderRecord,
  PortalSettings,
  ProductItem,
  SheetsConfig,
  WebhookConfig,
} from './types';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  logout,
  subscribeAccessToken,
  subscribeAuth,
} from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BrandMark } from './components/BrandMark';
import { AuthGate } from './components/AuthGate';
import { NewOrderForm } from './components/NewOrderForm';
import { UpdateOrderView } from './components/UpdateOrderView';
import { CancelOrderView } from './components/CancelOrderView';
import { OrderHistoryView } from './components/OrderHistoryView';
import { ProfileView } from './components/ProfileView';
import { AdminDashboard } from './components/AdminDashboard';
import { NotificationsPanel } from './components/NotificationsPanel';
import { StatusBadge } from './components/StatusBadge';
import { formatDateDDMMYYYY, summarizeProducts } from './lib/utils';

type PortalView =
  | 'dashboard'
  | 'place-order-menu'
  | 'new-order'
  | 'update-order'
  | 'cancel-order'
  | 'history'
  | 'profile'
  | 'admin';

const DEFAULT_PORTAL_SETTINGS: PortalSettings = {
  settingId: 'portal',
  allowDateChange: true,
  allowMobileEditGlobal: false,
};

function isAdminRouteActive(): boolean {
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  return (
    path === '/admin' ||
    path.startsWith('/admin/') ||
    hash === '#/admin' ||
    params.get('admin') === 'true' ||
    params.get('admin') === '1'
  );
}

function ShreejiPortalApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const [isAdmin, setIsAdmin] = useState(false);
  const [clientProfile, setClientProfile] = useState<ClientProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);

  const [view, setView] = useState<PortalView>('dashboard');
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => isAdminRouteActive());
  const [notifOpen, setNotifOpen] = useState(false);

  // Client-scoped data
  const [clientOrders, setClientOrders] = useState<OrderRecord[]>([]);
  const [clientOrdersLoading, setClientOrdersLoading] = useState(true);
  const [clientLogs, setClientLogs] = useState<AuditLogEntry[]>([]);
  const [clientNotifications, setClientNotifications] = useState<NotificationRecord[]>([]);

  // Shared catalog & portal settings
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [portalSettings, setPortalSettings] = useState<PortalSettings>(DEFAULT_PORTAL_SETTINGS);
  const [webhookConfig, setWebhookConfig] = useState<WebhookConfig | null>(null);

  // Admin-scoped data
  const [allOrders, setAllOrders] = useState<OrderRecord[]>([]);
  const [allClients, setAllClients] = useState<ClientProfile[]>([]);
  const [allLogs, setAllLogs] = useState<AuditLogEntry[]>([]);
  const [adminNotifications, setAdminNotifications] = useState<NotificationRecord[]>([]);
  const [sheetsConfig, setSheetsConfig] = useState<SheetsConfig | null>(null);

  useEffect(() => {
    const syncRoute = () => setIsAdminRoute(isAdminRouteActive());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  useEffect(() => {
    const unsubAuth = subscribeAuth((u) => {
      setUser(u);
      setAuthReady(true);
    });
    const unsubToken = subscribeAccessToken(setAccessToken);
    return () => {
      unsubAuth();
      unsubToken();
    };
  }, []);

  // Load role (admin check) + client profile
  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified) {
      setIsAdmin(false);
      setClientProfile(null);
      setProfileLoading(false);
      return;
    }

    let cancelled = false;
    setProfileLoading(true);

    const resolveRole = async () => {
      let adminFlag = user.email === BOOTSTRAPPED_ADMIN_EMAIL;
      if (!adminFlag) {
        try {
          const admSnap = await getDoc(doc(db, 'admins', user.uid));
          adminFlag = admSnap.exists();
        } catch {
          adminFlag = false;
        }
      }
      if (!cancelled) {
        setIsAdmin(adminFlag);
      }
    };
    void resolveRole();

    const unsubClient = onSnapshot(
      doc(db, 'clients', user.uid),
      (snap) => {
        if (snap.exists()) {
          setClientProfile(snap.data() as ClientProfile);
        } else {
          setClientProfile(null);
        }
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        handleFirestoreError(err, OperationType.GET, `clients/${user.uid}`);
      }
    );

    return () => {
      cancelled = true;
      unsubClient();
    };
  }, [authReady, user]);

  // Subscribe to shared products & portal settings
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;

    const unsubProducts = onSnapshot(
      query(collection(db, 'products'), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ProductItem);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setProducts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'products')
    );

    const unsubPortalSettings = onSnapshot(
      doc(db, 'settings', 'portal'),
      (snap) => {
        if (snap.exists()) {
          setPortalSettings(snap.data() as PortalSettings);
        } else {
          setPortalSettings(DEFAULT_PORTAL_SETTINGS);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'settings/portal')
    );

    const unsubWebhookSettings = onSnapshot(
      doc(db, 'settings', 'webhookConfig'),
      (snap) => {
        if (snap.exists()) {
          setWebhookConfig(snap.data() as WebhookConfig);
        } else {
          setWebhookConfig(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'settings/webhookConfig')
    );

    return () => {
      unsubProducts();
      unsubPortalSettings();
      unsubWebhookSettings();
    };
  }, [authReady, user]);

  // Subscribe to client-owned orders, logs, and notifications
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setClientOrders([]);
      setClientLogs([]);
      setClientNotifications([]);
      return;
    }

    setClientOrdersLoading(true);

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), where('clientUid', '==', user.uid), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as OrderRecord);
        list.sort((a, b) => (b.submittedAt?.toMillis() || 0) - (a.submittedAt?.toMillis() || 0));
        setClientOrders(list);
        setClientOrdersLoading(false);
      },
      (err) => {
        setClientOrdersLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'orders');
      }
    );

    const unsubLogs = onSnapshot(
      query(collection(db, 'auditLogs'), where('clientUid', '==', user.uid), limit(150)),
      (snap) => {
        setClientLogs(snap.docs.map((d) => d.data() as AuditLogEntry));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
    );

    const unsubNotifs = onSnapshot(
      query(collection(db, 'notifications'), where('recipientUid', '==', user.uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as NotificationRecord);
        list.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setClientNotifications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    return () => {
      unsubOrders();
      unsubLogs();
      unsubNotifs();
    };
  }, [authReady, user]);

  // Subscribe to admin-wide collections when isAdmin
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !isAdmin) {
      setAllOrders([]);
      setAllClients([]);
      setAllLogs([]);
      setAdminNotifications([]);
      setSheetsConfig(null);
      return;
    }

    const unsubAllOrders = onSnapshot(
      query(collection(db, 'orders'), limit(250)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as OrderRecord);
        list.sort((a, b) => (b.submittedAt?.toMillis() || 0) - (a.submittedAt?.toMillis() || 0));
        setAllOrders(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders(admin)')
    );

    const unsubClients = onSnapshot(
      query(collection(db, 'clients'), limit(200)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ClientProfile);
        list.sort((a, b) => a.clientName.localeCompare(b.clientName));
        setAllClients(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'clients(admin)')
    );

    const unsubAllLogs = onSnapshot(
      query(collection(db, 'auditLogs'), limit(300)),
      (snap) => {
        setAllLogs(snap.docs.map((d) => d.data() as AuditLogEntry));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs(admin)')
    );

    const unsubAdminNotifs = onSnapshot(
      query(collection(db, 'notifications'), where('recipientUid', '==', 'ADMIN'), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as NotificationRecord);
        list.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setAdminNotifications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications(admin)')
    );

    const unsubSheets = onSnapshot(
      doc(db, 'settings', 'sheetsConfig'),
      (snap) => {
        if (snap.exists()) {
          setSheetsConfig(snap.data() as SheetsConfig);
        } else {
          setSheetsConfig(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'settings/sheetsConfig')
    );

    return () => {
      unsubAllOrders();
      unsubClients();
      unsubAllLogs();
      unsubAdminNotifs();
      unsubSheets();
    };
  }, [authReady, user, isAdmin]);

  const handleCompleteProfile = async (data: { clientName: string; mobileNumber: string }) => {
    if (!user) return;
    const generatedClientId = `SHJ-CL-${Math.floor(1000 + Math.random() * 9000)}`;
    const payload = {
      uid: user.uid,
      clientId: generatedClientId,
      clientName: data.clientName,
      mobileNumber: data.mobileNumber,
      email: user.email || '',
      status: 'active',
      allowMobileEdit: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'clients', user.uid), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `clients/${user.uid}`);
    }
  };

  const activeNotifications = useMemo(() => {
    if (isAdmin && isAdminRoute) {
      return adminNotifications;
    }
    return clientNotifications;
  }, [isAdmin, isAdminRoute, adminNotifications, clientNotifications]);

  const unreadCount = useMemo(
    () => activeNotifications.filter((n) => !n.read).length,
    [activeNotifications]
  );

  // Auth loading
  if (!authReady || (user && user.emailVerified && profileLoading)) {
    return (
      <div className="min-h-screen bg-[#F5F5F5] flex items-center justify-center p-6">
        <div className="bg-white border border-neutral-200 rounded-xl px-8 py-6 text-center space-y-3">
          <BrandMark />
          <p className="text-sm text-neutral-600">Loading Shreeji Order Portal...</p>
        </div>
      </div>
    );
  }

  // Signed-out gate
  if (!user) {
    return <AuthGate mode="login" user={null} />;
  }

  // Unverified email gate
  if (!user.emailVerified) {
    return <AuthGate mode="verify-email" user={user} />;
  }

  // Admin Link Access Gate
  if (isAdminRoute && !isAdmin) {
    return (
      <div className="min-h-screen bg-[#F5F5F5] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-neutral-200 rounded-xl p-6 sm:p-8 space-y-4 text-center">
          <Shield className="w-10 h-10 text-[#E31E24] mx-auto" />
          <h1 className="text-xl font-bold text-[#222222]">Administrator Access Required</h1>
          <p className="text-sm text-neutral-600">
            This link is restricted to authorized Shreeji Administrators.
          </p>
          <button
            type="button"
            onClick={() => {
              window.history.pushState({}, '', '/');
              setIsAdminRoute(false);
            }}
            className="w-full py-3 px-4 bg-[#E31E24] text-white text-sm font-semibold rounded-lg hover:bg-[#C4161C]"
          >
            Go to Client Portal
          </button>
        </div>
      </div>
    );
  }

  // First-time user without client profile (only when not on admin link)
  if (!clientProfile && !isAdminRoute) {
    return (
      <AuthGate
        mode="complete-profile"
        user={user}
        onCompleteProfile={handleCompleteProfile}
      />
    );
  }

  // Deactivated client gate (unless on admin link as admin)
  if (clientProfile && clientProfile.status === 'deactivated' && !(isAdminRoute && isAdmin)) {
    return (
      <AuthGate
        mode="deactivated"
        user={user}
        deactivatedClientName={clientProfile.clientName}
      />
    );
  }

  const currentView: PortalView = isAdminRoute && isAdmin ? 'admin' : view;

  return (
    <div className="min-h-screen bg-[#F5F5F5] flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="bg-white border-b border-neutral-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => setView(clientProfile ? 'dashboard' : 'admin')}
            className="text-left focus:outline-none"
          >
            <BrandMark compact />
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-neutral-600">
            {currentView !== 'admin' && clientProfile && (
              <>
                <button
                  type="button"
                  onClick={() => setView('dashboard')}
                  className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#E31E24] ${
                    currentView === 'dashboard' ? 'text-[#E31E24] font-semibold' : ''
                  }`}
                >
                  Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => setView('place-order-menu')}
                  className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#E31E24] ${
                    ['place-order-menu', 'new-order', 'update-order', 'cancel-order'].includes(
                      currentView
                    )
                      ? 'text-[#E31E24] font-semibold'
                      : ''
                  }`}
                >
                  Place Order
                </button>
                <button
                  type="button"
                  onClick={() => setView('history')}
                  className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#E31E24] ${
                    currentView === 'history' ? 'text-[#E31E24] font-semibold' : ''
                  }`}
                >
                  Order History
                </button>
                <button
                  type="button"
                  onClick={() => setView('profile')}
                  className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#E31E24] ${
                    currentView === 'profile' ? 'text-[#E31E24] font-semibold' : ''
                  }`}
                >
                  Profile
                </button>
              </>
            )}
            {currentView === 'admin' && (
              <button
                type="button"
                onClick={() => {
                  window.history.pushState({}, '', '/');
                  setIsAdminRoute(false);
                  setView('dashboard');
                }}
                className="whitespace-nowrap shrink-0 text-neutral-600 hover:text-[#E31E24] transition-colors"
              >
                Switch to Client Portal
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              className="relative p-2 rounded-lg border border-neutral-200 text-neutral-700 hover:bg-neutral-50 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="ml-1 font-mono text-xs font-bold text-[#E31E24]">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => logout()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E31E24] text-white text-xs font-semibold hover:bg-[#C4161C] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Mobile Quick Nav Row */}
        {currentView !== 'admin' && clientProfile && (
          <div className="md:hidden border-t border-neutral-100 px-3 py-2 flex items-center gap-2 overflow-x-auto text-xs font-semibold">
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                currentView === 'dashboard'
                  ? 'bg-[#E31E24] text-white'
                  : 'text-neutral-700 bg-neutral-100'
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => setView('place-order-menu')}
              className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                ['place-order-menu', 'new-order', 'update-order', 'cancel-order'].includes(
                  currentView
                )
                  ? 'bg-[#E31E24] text-white'
                  : 'text-neutral-700 bg-neutral-100'
              }`}
            >
              Place Order
            </button>
            <button
              type="button"
              onClick={() => setView('history')}
              className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                currentView === 'history'
                  ? 'bg-[#E31E24] text-white'
                  : 'text-neutral-700 bg-neutral-100'
              }`}
            >
              History
            </button>
            <button
              type="button"
              onClick={() => setView('profile')}
              className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                currentView === 'profile'
                  ? 'bg-[#E31E24] text-white'
                  : 'text-neutral-700 bg-neutral-100'
              }`}
            >
              Profile
            </button>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* MAIN DASHBOARD (3 Main Options) */}
        {currentView === 'dashboard' && clientProfile && (
          <div className="space-y-8">
            <div className="bg-white border border-neutral-200 rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#E31E24] uppercase tracking-wide">
                  Shreeji Client Ordering Portal
                </p>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-[#222222] mt-1">
                  {clientProfile.clientName}
                </h1>
                <p className="text-sm text-neutral-600 mt-1 font-mono">
                  Client ID: {clientProfile.clientId} · Mobile: {clientProfile.mobileNumber}
                </p>
              </div>
            </div>

            {/* 3 Primary Dashboard Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <button
                type="button"
                onClick={() => setView('place-order-menu')}
                className="text-left bg-[#E31E24] text-white rounded-xl p-6 sm:p-7 space-y-4 hover:bg-[#C4161C] transition-colors min-h-[180px] flex flex-col justify-between"
              >
                <ClipboardPlus className="w-9 h-9" />
                <div>
                  <h2 className="text-xl font-extrabold">PLACE ORDER</h2>
                  <p className="text-sm text-red-100 mt-1">
                    Submit a new multi-lot order, update quantities, or request cancellation.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setView('history')}
                className="text-left bg-white border border-neutral-200 rounded-xl p-6 sm:p-7 space-y-4 hover:border-[#E31E24] transition-colors min-h-[180px] flex flex-col justify-between"
              >
                <History className="w-9 h-9 text-[#E31E24]" />
                <div>
                  <h2 className="text-xl font-extrabold text-[#222222]">ORDER HISTORY</h2>
                  <p className="text-sm text-neutral-600 mt-1">
                    View recent orders, search by Order ID or date, and check confirmation status.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setView('profile')}
                className="text-left bg-white border border-neutral-200 rounded-xl p-6 sm:p-7 space-y-4 hover:border-[#E31E24] transition-colors min-h-[180px] flex flex-col justify-between"
              >
                <UserCircle2 className="w-9 h-9 text-[#E31E24]" />
                <div>
                  <h2 className="text-xl font-extrabold text-[#222222]">PROFILE</h2>
                  <p className="text-sm text-neutral-600 mt-1">
                    View registered hospital details, Client ID, and password reset options.
                  </p>
                </div>
              </button>
            </div>

            {/* Recent Orders Snapshot */}
            {clientOrders.length > 0 && (
              <div className="bg-white border border-neutral-200 rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-[#222222]">Recent Orders</h3>
                  <button
                    type="button"
                    onClick={() => setView('history')}
                    className="text-xs font-semibold text-[#E31E24] hover:underline"
                  >
                    View Full History
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-neutral-200 text-xs text-neutral-500">
                        <th className="py-2 pr-4">Order ID</th>
                        <th className="py-2 pr-4">Order Date</th>
                        <th className="py-2 pr-4">Product</th>
                        <th className="py-2 pr-4 text-right">Lots</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {clientOrders.slice(0, 5).map((o) => (
                        <tr key={o.orderId}>
                          <td className="py-3 pr-4 font-mono font-bold text-[#222222]">
                            {o.orderId}
                          </td>
                          <td className="py-3 pr-4 font-mono">
                            {formatDateDDMMYYYY(o.orderDate)}
                          </td>
                          <td className="py-3 pr-4">{summarizeProducts(o.lots)}</td>
                          <td className="py-3 pr-4 font-mono text-right">{o.totalLots}</td>
                          <td className="py-3">
                            <StatusBadge status={o.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* PLACE ORDER SUB-MENU */}
        {currentView === 'place-order-menu' && clientProfile && (
          <div className="max-w-4xl mx-auto space-y-6">
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-700 hover:text-[#E31E24] transition-colors min-h-[40px]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Dashboard</span>
            </button>

            <div>
              <h1 className="text-2xl font-extrabold text-[#222222]">Place Order</h1>
              <p className="text-sm text-neutral-600 mt-1">
                Choose an order action for {clientProfile.clientName}.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <button
                type="button"
                onClick={() => setView('new-order')}
                className="text-left bg-[#E31E24] text-white rounded-xl p-6 space-y-4 hover:bg-[#C4161C] transition-colors min-h-[170px] flex flex-col justify-between"
              >
                <ClipboardPlus className="w-8 h-8" />
                <div>
                  <h2 className="text-lg font-extrabold">1. New Order</h2>
                  <p className="text-xs text-red-100 mt-1">
                    Place a fresh daily order with up to 6 radiopharmaceutical lots.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setView('update-order')}
                className="text-left bg-white border border-neutral-200 rounded-xl p-6 space-y-4 hover:border-[#E31E24] transition-colors min-h-[170px] flex flex-col justify-between"
              >
                <Edit3 className="w-8 h-8 text-[#E31E24]" />
                <div>
                  <h2 className="text-lg font-extrabold text-[#222222]">2. Update Order</h2>
                  <p className="text-xs text-neutral-600 mt-1">
                    Modify lot quantities, products, or calibration times on unlocked orders.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setView('cancel-order')}
                className="text-left bg-white border border-neutral-200 rounded-xl p-6 space-y-4 hover:border-[#B91C1C] transition-colors min-h-[170px] flex flex-col justify-between"
              >
                <XCircle className="w-8 h-8 text-[#B91C1C]" />
                <div>
                  <h2 className="text-lg font-extrabold text-[#222222]">3. Cancel Order</h2>
                  <p className="text-xs text-neutral-600 mt-1">
                    Submit a cancellation request with reason for administrator approval.
                  </p>
                </div>
              </button>
            </div>
          </div>
        )}

        {currentView === 'new-order' && clientProfile && (
          <NewOrderForm
            client={clientProfile}
            products={products}
            portalSettings={portalSettings}
            sheetsConfig={sheetsConfig}
            webhookConfig={webhookConfig}
            onBack={() => setView('place-order-menu')}
            onGoToHistory={() => setView('history')}
          />
        )}

        {currentView === 'update-order' && clientProfile && (
          <UpdateOrderView
            client={clientProfile}
            orders={clientOrders}
            products={products}
            portalSettings={portalSettings}
            sheetsConfig={sheetsConfig}
            webhookConfig={webhookConfig}
            onBack={() => setView('place-order-menu')}
          />
        )}

        {currentView === 'cancel-order' && clientProfile && (
          <CancelOrderView
            client={clientProfile}
            orders={clientOrders}
            sheetsConfig={sheetsConfig}
            webhookConfig={webhookConfig}
            onBack={() => setView('place-order-menu')}
          />
        )}

        {currentView === 'history' && clientProfile && (
          <OrderHistoryView
            orders={clientOrders}
            auditLogs={clientLogs}
            loading={clientOrdersLoading}
            onBack={() => setView('dashboard')}
          />
        )}

        {currentView === 'profile' && clientProfile && (
          <ProfileView client={clientProfile} onBack={() => setView('dashboard')} />
        )}

        {currentView === 'admin' && isAdmin && (
          <div className="space-y-4">
            {!clientProfile && (
              <div className="bg-white border border-neutral-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-neutral-700">
                  <Building2 className="w-4 h-4 text-[#E31E24]" />
                  <span>
                    Want to test placing orders from the Client Portal view as well? Create your
                    hospital profile in one click.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleCompleteProfile({
                      clientName: 'Shreeji Test Hospital Centre',
                      mobileNumber: '9876543210',
                    })
                  }
                  className="px-3.5 py-2 rounded-lg bg-[#E31E24] text-white text-xs font-semibold hover:bg-[#C4161C]"
                >
                  Create Test Client Profile
                </button>
              </div>
            )}
            <AdminDashboard
              adminUid={user.uid}
              orders={allOrders}
              clients={allClients}
              products={products}
              auditLogs={allLogs}
              portalSettings={portalSettings}
              sheetsConfig={sheetsConfig}
              webhookConfig={webhookConfig}
              accessToken={accessToken}
            />
          </div>
        )}
      </main>

      <footer className="bg-white border-t border-neutral-200 py-4 px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-neutral-500">
          <span>Shreeji Imaging and Diagnostics Centre Pvt. Ltd.</span>
          <span>Radiopharmaceutical Client Order Portal</span>
        </div>
      </footer>

      <NotificationsPanel
        notifications={activeNotifications}
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ShreejiPortalApp />
    </ErrorBoundary>
  );
}
