export interface SendResult { ok: boolean; status: number; detail: string; retryable: boolean }

/** Send one message to the configured Telegram chat. The token never leaves the server. */
export async function sendTelegram(token: string, chatId: string, html: string, base = 'https://api.telegram.org'): Promise<SendResult> {
  const res = await fetch(`${base}/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: html.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.ok) return { ok: true, status: res.status, detail: `message_id=${body.result?.message_id}`, retryable: false };
  // 429 (rate limited) and 5xx are worth retrying; 400/403 mean configuration problems.
  return { ok: false, status: res.status, detail: String(body.description ?? res.statusText).slice(0, 300), retryable: res.status === 429 || res.status >= 500 };
}
