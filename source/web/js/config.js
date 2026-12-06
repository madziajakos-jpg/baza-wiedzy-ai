const API_URL = 'https://baza-wiedzy-ai.madziajakos.workers.dev';
const INVITATION_KEY = 'baza.invitation.v1';
export const isNative = window.Capacitor?.isNativePlatform?.() === true || location.protocol === 'capacitor:';
export const isPreview = new URLSearchParams(location.search).get('podglad') === '1';

export const api = () => API_URL;
export function invitation() {
  try { return localStorage.getItem(INVITATION_KEY) || ''; } catch { return ''; }
}
export function clearInvitation() {
  try { localStorage.removeItem(INVITATION_KEY); } catch {}
}
export function readInvitation() {
  const token = new URLSearchParams(location.hash.slice(1)).get('zaproszenie');
  if (!token) return;
  saveInvitation(token);
  history.replaceState(null, '', location.pathname + location.search + '#szukaj');
}


export function saveInvitation(value) {
  let token = value.trim();
  if (token.startsWith('https://')) {
    try { token = new URLSearchParams(new URL(token).hash.slice(1)).get('zaproszenie') || ''; }
    catch { return false; }
  }
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  try {
    localStorage.setItem(INVITATION_KEY, token);
    return true;
  } catch { return false; }
}
