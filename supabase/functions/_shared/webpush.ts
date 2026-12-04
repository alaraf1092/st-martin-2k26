import webpush from 'npm:web-push@3.6.7';

export interface Sub { endpoint: string; p256dh: string; auth: string }
export interface PushResult { ok: boolean; status: number; gone: boolean; detail: string }

let configured = false;
export function configurePush(publicKey: string, privateKey: string, subject: string) {
  if (configured) return;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
}

/** Encrypted Web Push (RFC 8291) via the browser vendor's push service. */
export async function sendPush(sub: Sub, payload: Record<string, unknown>): Promise<PushResult> {
  try {
    const r = await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 24, urgency: 'normal' });
    return { ok: true, status: r.statusCode, gone: false, detail: 'sent' };
  } catch (e) {
    // deno-lint-ignore no-explicit-any
    const err = e as any;
    const status = Number(err?.statusCode ?? 0);
    return { ok: false, status, gone: status === 404 || status === 410, detail: String(err?.body ?? err?.message ?? e).slice(0, 300) };
  }
}
