import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_N8N_WEBHOOK_URL =
  'https://finisher-pajamas-dipping.ngrok-free.dev/webhook/driver';

function isAllowedWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Server-side proxy for n8n webhook triggers (avoids browser CORS & ngrok interstitial issues)
  app.post('/api/n8n-webhook', async (req: Request, res: Response) => {
    const body = req.body as {
      webhookUrl?: string;
      payload?: Record<string, unknown>;
    };

    const targetUrl =
      typeof body?.webhookUrl === 'string' && body.webhookUrl.trim()
        ? body.webhookUrl.trim()
        : DEFAULT_N8N_WEBHOOK_URL;

    if (!isAllowedWebhookUrl(targetUrl)) {
      res.status(400).json({
        ok: false,
        error: 'Webhook URL must be a valid public HTTPS endpoint.',
      });
      return;
    }

    if (!body?.payload || typeof body.payload !== 'object') {
      res.status(400).json({
        ok: false,
        error: 'Missing JSON payload for webhook trigger.',
      });
      return;
    }

    try {
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
          'User-Agent': 'Shreeji-Order-Portal/1.0',
        },
        body: JSON.stringify(body.payload),
        signal: AbortSignal.timeout(10000),
      });

      const responseText = await upstream.text().catch(() => '');
      res.status(upstream.ok ? 200 : 502).json({
        ok: upstream.ok,
        status: upstream.status,
        responseText: responseText.slice(0, 500),
        triggeredAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to reach n8n webhook endpoint.';
      res.status(502).json({
        ok: false,
        status: 0,
        error: message,
        triggeredAt: new Date().toISOString(),
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Shreeji Order Portal running on port ${port}`);
  });
}

void startServer();
