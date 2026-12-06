// State global: user, status on-duty, socket realtime
import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { Alert, Vibration, AppState } from 'react-native';
import { io } from 'socket.io-client';
import { api, loadSession, setToken, getServer, getToken, setUnauthorizedHandler } from './api';
import { stopTracking } from './tracking';

const Ctx = createContext(null);
export const useSession = () => useContext(Ctx);

export function SessionProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState(null);
  const [duty, setDuty] = useState(null);         // respons /portal/duty
  const [incomingCall, setIncomingCall] = useState(null);
  const [unreadChat, setUnreadChat] = useState(0);
  const socketRef = useRef(null);
  const listeners = useRef(new Set());

  const refreshDuty = useCallback(async () => {
    try { const d = await api('/portal/duty'); setDuty(d); return d; } catch (e) { return null; }
  }, []);

  const connectSocket = useCallback(() => {
    if (socketRef.current) socketRef.current.disconnect();
    const srv = new URL(getServer());
    const basePath = srv.pathname.replace(/\/+$/, '');
    const s = io(srv.origin, { path: `${basePath}/socket.io`, auth: { token: getToken() }, transports: ['websocket'], reconnection: true });
    socketRef.current = s;
    s.on('notification', (n) => { emit('notification', n); });
    s.on('dispatch:new', (d) => {
      Vibration.vibrate(d.priority === 'darurat' ? [0, 600, 200, 600, 200, 600] : [0, 400, 150, 400]);
      Alert.alert(d.priority === 'darurat' ? '🚨 PERINTAH DARURAT' : '🧭 Perintah menuju titik',
        `Segera menuju "${d.target_label}".${d.instruction ? '\n\n' + d.instruction : ''}`);
      refreshDuty(); emit('dispatch', d);
    });
    s.on('dispatch:changed', () => { refreshDuty(); emit('dispatch'); });
    s.on('task:changed', () => { Vibration.vibrate(300); refreshDuty(); emit('task'); });
    s.on('panic:handled', (a) => { Vibration.vibrate([0, 200, 100, 200]); Alert.alert('✔ Sinyal darurat ditanggapi', a.handled_note || 'Bantuan sedang menuju lokasi Anda.'); refreshDuty(); });
    s.on('chat:message', (m) => { emit('chat', m); });
    s.on('call:incoming', (c) => { Vibration.vibrate([0, 800, 400, 800, 400, 800], true); setIncomingCall(c); });
    s.on('call:ended', (c) => { Vibration.cancel(); emit('call:ended', c); setIncomingCall((x) => (x && x.call_id === c.call_id ? null : x)); });
    ['call:accepted', 'call:signal'].forEach((ev) => s.on(ev, (d) => emit(ev, d)));
  }, [refreshDuty]);

  const emit = (type, data) => listeners.current.forEach((fn) => fn(type, data));
  const subscribe = useCallback((fn) => { listeners.current.add(fn); return () => listeners.current.delete(fn); }, []);

  const logout = useCallback(async () => {
    await stopTracking().catch(() => {});
    await setToken(null);
    socketRef.current && socketRef.current.disconnect();
    socketRef.current = null;
    setUser(null); setDuty(null);
  }, []);

  const afterLogin = useCallback(async () => {
    const me = await api('/auth/me');
    if (me.role !== 'personnel') { await setToken(null); throw new Error('Aplikasi ini khusus personel. Client & admin silakan memakai website.'); }
    setUser(me);
    await refreshDuty();
    connectSocket();
  }, [connectSocket, refreshDuty]);

  const login = useCallback(async (email, password) => {
    const r = await api('/auth/login', { body: { email, password } });
    await setToken(r.token);
    await afterLogin();
  }, [afterLogin]);

  useEffect(() => {
    setUnauthorizedHandler(() => { logout(); });
    (async () => {
      try {
        const { token } = await loadSession();
        if (token) { try { await afterLogin(); } catch { await setToken(null).catch(() => {}); } }
      } catch (e) {
        console.warn('Gagal memuat sesi', e);
      } finally {
        setReady(true);   // jangan sampai tertahan di layar loading
      }
    })();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active' && getToken()) refreshDuty(); });
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const value = { ready, user, duty, refreshDuty, login, logout, socket: () => socketRef.current, subscribe,
    incomingCall, setIncomingCall, unreadChat, setUnreadChat };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
