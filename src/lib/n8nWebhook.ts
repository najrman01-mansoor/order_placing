import { OrderRecord, WebhookConfig } from '../types';
import { formatDateDDMMYYYY } from './utils';

export const DEFAULT_N8N_WEBHOOK_URL =
  'https://finisher-pajamas-dipping.ngrok-free.dev/webhook/driver';

export type WebhookEventName =
  | 'ORDER_CREATED'
  | 'ORDER_UPDATED'
  | 'CANCELLATION_REQUESTED'
  | 'ORDER_CONFIRMED'
  | 'ORDER_REJECTED'
  | 'PRODUCTION_PLANNED'
  | 'ORDER_DISPATCHED'
  | 'ORDER_DELIVERED'
  | 'CANCELLATION_APPROVED'
  | 'CANCELLATION_REJECTED'
  | 'TEST_TRIGGER';

export interface WebhookTriggerResult {
  ok: boolean;
  status: number;
  triggeredAt: string;
  responseText?: string;
  error?: string;
}

export function buildN8nOrderPayload(
  event: WebhookEventName,
  order: Partial<OrderRecord> & { orderId: string },
  extraNote?: string
): Record<string, unknown> {
  return {
    event,
    source: 'SHREEJI_CLIENT_ORDER_PORTAL',
    triggeredAt: new Date().toISOString(),
    orderId: order.orderId,
    clientId: order.clientId || '',
    clientName: order.clientName || '',
    mobileNumber: order.mobileNumber || '',
    orderDate: order.orderDate || '',
    orderDateFormatted: order.orderDate ? formatDateDDMMYYYY(order.orderDate) : '',
    submissionDate: order.submissionDate || '',
    submissionTime: order.submissionTime || '',
    status: order.status || '',
    totalLots: order.totalLots ?? (order.lots?.length || 0),
    additionalRemark: order.additionalRemark || '',
    cancellationReason: order.cancellationReason || '',
    rejectionReason: order.rejectionReason || '',
    adminNotes: order.adminNotes || '',
    note: extraNote || '',
    lots: (order.lots || []).map((l) => ({
      lotNumber: l.lotNumber,
      product: l.product,
      quantity: l.quantity,
      unit: l.unit,
      calibrationTime: l.calibrationTime || '',
    })),
  };
}

export async function triggerN8nWebhook(params: {
  event: WebhookEventName;
  order: Partial<OrderRecord> & { orderId: string };
  webhookConfig?: WebhookConfig | null;
  extraNote?: string;
}): Promise<WebhookTriggerResult> {
  const { event, order, webhookConfig, extraNote } = params;

  if (webhookConfig && webhookConfig.enabled === false && event !== 'TEST_TRIGGER') {
    return {
      ok: true,
      status: 204,
      triggeredAt: new Date().toISOString(),
      responseText: 'Webhook disabled by admin configuration',
    };
  }

  const webhookUrl =
    webhookConfig?.webhookUrl?.trim() || DEFAULT_N8N_WEBHOOK_URL;
  const payload = buildN8nOrderPayload(event, order, extraNote);

  try {
    const proxyRes = await fetch('/api/n8n-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhookUrl, payload }),
    });

    const data = (await proxyRes.json().catch(() => ({}))) as WebhookTriggerResult;
    if (proxyRes.status !== 404) {
      return {
        ok: Boolean(data.ok),
        status: data.status ?? proxyRes.status,
        triggeredAt: data.triggeredAt || new Date().toISOString(),
        responseText: data.responseText,
        error: data.error,
      };
    }
  } catch {
    // Fallback to direct client fetch if Express proxy route is unavailable (e.g., static hosting)
  }

  try {
    const directRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'true',
      },
      body: JSON.stringify(payload),
    });
    const text = await directRes.text().catch(() => '');
    return {
      ok: directRes.ok,
      status: directRes.status,
      triggeredAt: new Date().toISOString(),
      responseText: text.slice(0, 500),
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 0,
      triggeredAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'Failed to trigger n8n webhook.',
    };
  }
}
