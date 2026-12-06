// Layar panggilan suara / video (WebRTC) — keluar maupun masuk
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Vibration, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GridBg } from '../components/ui';
import { C, F, glow, textGlow } from '../theme';
import { CallSession, RTCView, callAvailable } from '../lib/call';
import { useSession } from '../lib/session';

export default function CallScreen({ route, navigation }) {
  const { hireId, media, name, outgoing, incoming } = route.params; // incoming = data call:incoming
  const { socket, subscribe, setIncomingCall } = useSession();
  const sess = useRef(null);
  const [state, setState] = useState(outgoing ? 'Memanggil...' : 'Panggilan masuk');
  const [remote, setRemote] = useState(null);
  const [local, setLocal] = useState(null);
  const [answered, setAnswered] = useState(!!outgoing);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [secs, setSecs] = useState(0);
  const timer = useRef(null);
  const answeredRef = useRef(!!outgoing);

  const close = (send = true) => {
    clearInterval(timer.current);
    Vibration.cancel();
    if (incoming && !answeredRef.current) {
      if (send) socket().emit('call:reject', { call_id: incoming.call_id });
      if (sess.current) sess.current.end(false);
    } else if (sess.current) sess.current.end(send);
    setIncomingCall(null);
    if (navigation.canGoBack()) navigation.goBack();
  };

  useEffect(() => {
    if (!callAvailable()) { Alert.alert('Tidak tersedia', 'Panggilan memerlukan build aplikasi (bukan Expo Go).'); close(!!incoming); return undefined; }
    const s = new CallSession({
      socket: socket(), media,
      onRemoteStream: (st) => setRemote(st),
      onState: (st) => {
        if (st === 'connected') { setState('Terhubung'); if (!timer.current) timer.current = setInterval(() => setSecs((x) => x + 1), 1000); }
        if (st === 'failed') { Alert.alert('Panggilan gagal', 'Koneksi terputus. Periksa jaringan / TURN server.'); close(); }
      },
    });
    sess.current = s;
    if (outgoing) {
      (async () => {
        try { setLocal(await s.getLocal()); await s.invite(hireId); }
        catch (e) { Alert.alert('Panggilan', e.message); close(false); }
      })();
    }
    const unsub = subscribe(async (type, d) => {
      if (!d || (s.callId && d.call_id !== s.callId)) return;
      if (type === 'call:accepted') { setState('Menyambungkan...'); await s.onAccepted(); }
      if (type === 'call:signal') await s.handleSignal(d.data);
      if (type === 'call:ended') { setState({ rejected: 'Ditolak', missed: 'Tidak dijawab' }[d.status] || 'Selesai'); setTimeout(() => close(false), 900); }
    });
    return () => { unsub(); clearInterval(timer.current); if (sess.current) sess.current.end(false); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = async () => {
    Vibration.cancel();
    answeredRef.current = true;
    setAnswered(true); setState('Menyambungkan...');
    try { await sess.current.accept(incoming.call_id); setLocal(sess.current.local); setIncomingCall(null); }
    catch (e) { Alert.alert('Gagal mengangkat', e.message); close(); }
  };

  const mm = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const showVideo = media === 'video' && remote && RTCView;
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <GridBg />
      {showVideo ? <RTCView streamURL={remote.toURL()} style={StyleSheet.absoluteFill} objectFit="cover" /> : null}
      {media === 'video' && local && RTCView ? <RTCView streamURL={local.toURL()} style={[s.local, glow(C.neon, 6, 0.8)]} objectFit="cover" mirror zOrder={1} /> : null}
      <SafeAreaView style={{ flex: 1, justifyContent: 'space-between', alignItems: 'center', padding: 24 }}>
        {!showVideo ? (
          <View style={{ alignItems: 'center', marginTop: 60 }}>
            <View style={[s.avatar, glow(C.neon, 8, 1)]}><Text style={{ fontSize: 46 }}>{media === 'video' ? '📹' : '📞'}</Text></View>
            <Text style={[s.name, textGlow()]}>{name || (incoming && incoming.from.name)}</Text>
            <Text style={{ color: C.muted, marginTop: 6 }}>{answered && secs ? `${media === 'video' ? 'Video' : 'Suara'} · ${mm}` : state}</Text>
            {incoming ? <Text style={{ color: C.muted, fontSize: 12, marginTop: 4 }}>{incoming.event_name}</Text> : null}
          </View>
        ) : <Text style={[s.timer, textGlow()]}>{mm}</Text>}
        <View style={{ flexDirection: 'row', gap: 18, marginBottom: 20 }}>
          {!answered ? (
            <>
              <CBtn icon="✕" color={C.red} onPress={() => close(true)} />
              <CBtn icon="✆" color={C.green} onPress={answer} />
            </>
          ) : (
            <>
              <CBtn icon={mic ? '🎙️' : '🔇'} color={C.neon} onPress={() => setMic(sess.current.toggle('audio'))} />
              {media === 'video' ? <CBtn icon={cam ? '📷' : '🚫'} color={C.neon} onPress={() => setCam(sess.current.toggle('video'))} /> : null}
              {media === 'video' ? <CBtn icon="🔄" color={C.neon} onPress={() => sess.current.switchCamera()} /> : null}
              <CBtn icon="✆" color={C.red} onPress={() => close(true)} />
            </>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}

function CBtn({ icon, color, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} style={[s.cbtn, { borderColor: color, backgroundColor: color + '30' }, glow(color, 8, 0.9)]}>
      <Text style={{ fontSize: 24, color: '#fff' }}>{icon}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  local: { position: 'absolute', top: 60, right: 16, width: 110, height: 160, borderRadius: 8, borderWidth: 1, borderColor: C.neon, zIndex: 2 },
  avatar: { width: 130, height: 130, borderRadius: 65, borderWidth: 2, borderColor: C.neon, alignItems: 'center', justifyContent: 'center', backgroundColor: '#001520' },
  name: { fontFamily: F.display, color: '#fff', fontSize: 20, marginTop: 20, letterSpacing: 1, textAlign: 'center' },
  timer: { fontFamily: F.display, color: '#fff', fontSize: 16, marginTop: 10 },
  cbtn: { width: 66, height: 66, borderRadius: 33, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
