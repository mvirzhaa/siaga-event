// Klien REST ke server SiagaEvent (memakai Bearer token)
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

const KEY_TOKEN = 'se_token';
const KEY_SERVER = 'se_server';

let token = null;
let server = null;

export async function loadSession() {
  token = await SecureStore.getItemAsync(KEY_TOKEN);
  server = (await AsyncStorage.getItem(KEY_SERVER)) || Constants.expoConfig?.extra?.defaultServerUrl || 'http://localhost:3000';
  return { token, server };
}

export const getServer = () => server;
export const getToken = () => token;
export const fileUrl = (p) => (!p ? null : /^https?:/.test(p) ? p : server + p);

export async function setServer(url) {
  server = url.replace(/\/+$/, '');
  await AsyncStorage.setItem(KEY_SERVER, server);
}
export async function setToken(t) {
  token = t;
  if (t) await SecureStore.setItemAsync(KEY_TOKEN, t); else await SecureStore.deleteItemAsync(KEY_TOKEN);
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

/**
 * api('/portal/duty')
 * api('/portal/reports', { form: FormData })
 * api('/portal/panic', { body: {...} })
 */
export async function api(path, { method, body, form, timeout = 20000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  try {
    const res = await fetch(server + '/api' + path, {
      method: method || (payload ? 'POST' : 'GET'), headers, body: payload, signal: ctrl.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* bukan JSON */ }
    if (res.status === 401) { onUnauthorized(); throw new Error((data && data.error) || 'Sesi berakhir, silakan login ulang'); }
    if (!res.ok) throw new Error((data && data.error) || `Gagal (${res.status})`);
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Server tidak merespons. Periksa koneksi / alamat server.');
    if (e.message === 'Network request failed') throw new Error('Tidak dapat terhubung ke server ' + server);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

/** Ubah uri file lokal menjadi bagian FormData */
export const fileField = (uri, name = 'foto.jpg', type = 'image/jpeg') => ({ uri, name, type });

export const rp = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');
export const fmtDT = (d) => (d ? new Date(d).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '—');
export const fmtDist = (m) => (m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m || 0) + ' m');
export const ago = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return 'baru saja';
  if (s < 3600) return Math.floor(s / 60) + ' mnt lalu';
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
  return Math.floor(s / 86400) + ' hari lalu';
};
