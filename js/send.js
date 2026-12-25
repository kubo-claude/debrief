// Sending through the driver's own sender service, in two steps so that nothing can go out twice:
//   1. prepare – uploads the file. The service only keeps it in memory. No answer here = certainly nothing was sent.
//   2. go      – the service sends it. Only from this moment on the result can be uncertain.
// run.send = { state, attempt, name, text, hash, at, note, final }
//   waiting   file is being handed over, nothing sent yet
//   sending   "go" was issued
//   sent      WhatsApp accepted it          shared    shared by hand
//   noanswer  sender did not answer, nothing was sent
//   failed    certainly not sent            uncertain it may have been sent
import { uid } from './model.js';

export const PREPARE_MS = 4000;
const CALL_MS = 4000;
const POLL_MS = 1000;
const LOST_MS = 8000;

export const isActive = (send) => send?.state === 'waiting' || send?.state === 'sending';

export async function sha256(text) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Address of the service: https only; http is allowed just for development on localhost. */
export function serviceUrl(value, host = globalThis.location?.hostname) {
  let u;
  try { u = new URL(String(value || '').trim()); } catch { return ''; }
  const local = host === 'localhost' && u.protocol === 'http:' && u.hostname === '127.0.0.1';
  if ((u.protocol !== 'https:' && !local) || u.username || u.password) return '';
  return u.origin + u.pathname.replace(/\/+$/, '');
}

export async function call(service, path, { method = 'GET', headers = {}, body, ms = CALL_MS } = {}) {
  const res = await fetch(`${service.url}/v1/${path}`, {
    method, body, headers: { ...headers, 'X-Debrief-Key': service.key },
    cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(ms),
  });
  let data = null;
  try { data = await res.json(); } catch { /* handled below */ }
  if (!data || typeof data !== 'object') throw new Error('bad answer');
  return { ok: res.ok, status: res.status, data };
}

const json = (data) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

const REASONS = {
  key: 'The sender refused the key. Check it in Settings.',
  account: 'The sender does not know this device account.',
  limit: 'The daily limit of the sender is used up.',
  off: 'Sending is switched off in the sender.',
  refused: 'WhatsApp did not take the file.',
  unreachable: 'The sender could not reach WhatsApp.',
};
const reason = (data) => REASONS[data?.error] || `The sender refused the file${data?.error ? ` (${String(data.error).slice(0, 80)})` : ''}.`;

/** change(run, send) stores the new state and redraws; it returns a promise that resolves once it is saved. */
export function createSender({ getService, change }) {
  const own = (run, attempt, state) => run.send?.attempt === attempt && run.send.state === state;

  function cancelRemote(service, send) {
    if (!service || !send?.hash) return;
    call(service, 'send/cancel', json({ hash: send.hash, attempt: send.attempt })).catch(() => {});
  }

  async function take(run, attempt, data) {
    if (run.send?.attempt !== attempt) return true;
    const at = data.at || new Date().toISOString();
    if (data.state === 'sent') await change(run, { ...run.send, state: 'sent', at, note: '', final: true });
    else if (data.state === 'uncertain') await change(run, { ...run.send, state: 'uncertain', at, note: '', final: true });
    else if (data.state === 'failed') await change(run, { ...run.send, state: 'failed', note: reason(data), final: true });
    else if (['unknown', 'canceled'].includes(data.state)) await change(run, { ...run.send, state: 'failed', note: 'The sender dropped it before sending.', final: true });
    else return false; // waiting, sending
    return true;
  }

  /** Asks for the result until it is known, or until the sender stays silent for too long. */
  async function follow(run, attempt, service) {
    let lastAnswer = Date.now();
    while (run.send?.attempt === attempt && run.send.state === 'sending') {
      try {
        const r = await call(service, `send/status?hash=${run.send.hash}`);
        if (r.ok) {
          lastAnswer = Date.now();
          if (await take(run, attempt, r.data)) return;
          // "go" got lost on the way: the service accepts it once, so repeating is safe
          if (r.data.state === 'waiting') await call(service, 'send/go', json({ hash: run.send.hash, attempt })).catch(() => {});
        }
      } catch { /* no answer */ }
      if (Date.now() - lastAnswer > LOST_MS) {
        if (own(run, attempt, 'sending')) await change(run, { ...run.send, state: 'uncertain', final: false });
        return;
      }
      await pause(POLL_MS);
    }
  }

  return {
    async send(run, file) {
      if (isActive(run.send)) return;
      const service = getService();
      const attempt = uid();
      const hash = await sha256(file.text);
      if (isActive(run.send)) return;
      const saved = change(run, { state: 'waiting', attempt, hash, name: file.name, text: file.text, at: new Date().toISOString(), note: '' });
      let r;
      try {
        await saved;
        r = await call(service, 'send/prepare', {
          method: 'POST', body: new TextEncoder().encode(file.text), ms: PREPARE_MS,
          headers: { 'Content-Type': 'application/json', 'X-Debrief-Name': encodeURIComponent(file.name), 'X-Debrief-Attempt': attempt },
        });
      } catch {
        if (own(run, attempt, 'waiting')) await change(run, { ...run.send, state: 'noanswer' });
        cancelRemote(service, { hash, attempt });
        return;
      }
      if (!own(run, attempt, 'waiting')) { cancelRemote(service, { hash, attempt }); return; } // shared by hand meanwhile
      if (!r.ok) { await change(run, { ...run.send, state: 'failed', note: reason(r.data), final: true }); return; }
      if (r.data.state !== 'waiting' && await take(run, attempt, r.data)) return; // this very file was sent before
      await change(run, { ...run.send, state: 'sending' }); // stored first: after a crash we must ask, not send again
      if (!own(run, attempt, 'sending')) { cancelRemote(service, { hash, attempt }); return; }
      if (r.data.state === 'waiting') {
        const go = await call(service, 'send/go', json({ hash, attempt })).catch(() => null);
        if (go && go.status >= 400 && go.status < 500 && own(run, attempt, 'sending')) { await change(run, { ...run.send, state: 'failed', note: reason(go.data), final: true }); return; }
      }
      await follow(run, attempt, service);
    },

    /** Called synchronously before sharing by hand. Returns false when the file may already be on its way. */
    stop(run) {
      if (run.send?.state === 'waiting') {
        cancelRemote(getService(), run.send);
        change(run, { ...run.send, state: 'noanswer' });
      } else if (run.send?.state === 'sending' || run.send?.state === 'uncertain') return false;
      return true;
    },

    /** Shared by hand although the result was open: make sure a late "go" is refused. */
    giveUp(run) { cancelRemote(getService(), run.send); },

    /** After opening the app: find out how an interrupted send ended. Never sends anything new. */
    async resume(run) {
      const s = run.send;
      if (s?.state === 'waiting') { await change(run, { ...s, state: 'noanswer' }); return; }
      if (s?.state !== 'sending' && !(s?.state === 'uncertain' && !s.final)) return;
      const service = getService();
      try {
        if (!service) throw new Error('no service');
        let r = await call(service, `send/status?hash=${s.hash}`);
        if (!r.ok) throw new Error('refused');
        if (r.data.state === 'waiting') r = await call(service, 'send/cancel', json({ hash: s.hash, attempt: s.attempt }));
        if (await take(run, s.attempt, r.data)) return;
        if (r.data.state === 'sending') { await change(run, { ...s, state: 'sending' }); await follow(run, s.attempt, service); }
      } catch {
        if (run.send === s && s.state === 'sending') await change(run, { ...s, state: 'uncertain', final: false });
      }
    },
  };
}
