import { SUPA_URL, SUPA_KEY, BUCKET } from './config.js?v=202612171450';

const H = { apikey: SUPA_KEY, Authorization: 'Bearer ' + SUPA_KEY };

export class ApiError extends Error { constructor(code, msg) { super(msg || code); this.code = code; } }

export async function rpc(name, args = {}) {
  let r;
  try {
    r = await fetch(`${SUPA_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  } catch (e) { throw new ApiError('offline'); }
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) {
    const m = (j && (j.message || j.hint)) || t || 'error';
    const code = (m.match(/^[a-z_]+$/) ? m : null) || (/not_logged_in|account_disabled|not_admin|not_owner|bad_login|email_taken|bad_email|short_password|bad_name|not_allowed|cannot_change_self|too_many_uploads/.exec(m) || [])[0] || 'server';
    throw new ApiError(code, m);
  }
  return j;
}

export async function upload(path, blob, type) {
  let r;
  try {
    r = await fetch(`${SUPA_URL}/storage/v1/object/${BUCKET}/${path}`, { method: 'POST', headers: { ...H, 'Content-Type': type || blob.type || 'application/octet-stream', 'x-upsert': 'false' }, body: blob });
  } catch { throw new ApiError('offline'); }
  if (!r.ok) throw new ApiError('upload_failed', await r.text());
  return path;
}

export const fileUrl = (path) => `${SUPA_URL}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;

export async function download(path) {
  let r;
  try { r = await fetch(fileUrl(path)); } catch { throw new ApiError('offline'); }
  if (!r.ok) throw new ApiError('not_found');
  return r.blob();
}
