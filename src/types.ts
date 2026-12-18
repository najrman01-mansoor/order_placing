import { Timestamp } from 'firebase/firestore';

export type OrderStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Confirmed'
  | 'Production Planned'
  | 'Dispatched'
  | 'Delivered'
  | 'Cancellation Requested'
  | 'Cancelled'
  | 'Rejected';

export type LotUnit = 'mCi' | 'Dose';

export type SheetsSyncStatus = 'pending' | 'synced' | 'failed';

export interface LotItem {
  lotNumber: number;
  quantity: number;
  unit: LotUnit;
  product: string;
  calibrationTime: string; // Optional 24-hour HH:MM or ''
}

export interface ClientProfile {
  uid: string;
  clientId: string;
  clientName: string;
  mobileNumber: string;
  email: string;
  status: 'active' | 'deactivated';
  allowMobileEdit: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProductItem {
  productId: string;
  name: string;
  code: string;
  isotope: string;
  defaultUnit: LotUnit;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OrderRecord {
  orderId: string;
  clientUid: string;
  clientId: string;
  clientName: string;
  mobileNumber: string;
  orderDate: string; // YYYY-MM-DD
  submissionDate: string; // DD-MM-YYYY
  submissionTime: string; // HH:MM:SS (24h)
  submittedAt?: Timestamp;
  updatedAt?: Timestamp;
  status: OrderStatus;
  totalLots: number;
  lots: LotItem[];
  additionalRemark?: string;
  cancellationReason: string;
  rejectionReason: string;
  adminNotes: string;
  revisionCount: number;
  sheetsSyncStatus: SheetsSyncStatus;
  sheetsSyncError: string;
  sheetsSyncedAt: string;
}

export interface WebhookConfig {
  settingId: 'webhookConfig';
  webhookUrl: string;
  enabled: boolean;
  lastTriggeredAt?: string;
  lastStatus?: string;
  lastError?: string;
}

export type AuditAction =
  | 'ORDER_CREATED'
  | 'ORDER_UPDATED'
  | 'CANCELLATION_REQUESTED'
  | 'ORDER_CONFIRMED'
  | 'ORDER_REJECTED'
  | 'PRODUCTION_PLANNED'
  | 'ORDER_DISPATCHED'
  | 'ORDER_DELIVERED'
  | 'CANCELLATION_APPROVED'
  | 'CANCELLATION_REJECTED';

export interface AuditLogEntry {
  logId: string;
  orderId: string;
  clientUid: string;
  clientId: string;
  actorUid: string;
  actorRole: 'client' | 'admin';
  action: AuditAction;
  summary: string;
  oldData: Record<string, unknown>;
  newData: Record<string, unknown>;
  timestamp?: Timestamp;
}

export interface NotificationRecord {
  notifId: string;
  recipientUid: string;
  orderId: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  whatsappPayloadPreview: Record<string, unknown>;
  read: boolean;
  createdAt?: Timestamp;
}

export interface PortalSettings {
  settingId: 'portal';
  allowDateChange: boolean;
  allowMobileEditGlobal: boolean;
}

export interface SheetsConfig {
  settingId: 'sheetsConfig';
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  lastSyncedAt: string;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}
