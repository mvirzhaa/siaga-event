// Halaman utama saat ON DUTY: peta event, live tracking, panic, scan QR, perintah aktif
import React, { useEffect, useState } from 'react';
import { View, Text, Switch, StyleSheet, Alert, TouchableOpacity, Vibration } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import EventMap, { pinIcon } from '../components/EventMap';
import PanicButton from '../components/PanicButton';
import { Card, Button, Badge, Row, T, H } from '../components/ui';
import { C, F, glow, textGlow } from '../theme';
import { api, fmtDist, fmtTime } from '../lib/api';
import { startTracking, stopTracking, isTracking } from '../lib/tracking';
import { useSession } from '../lib/session';

const NEXT = { dikirim: [['diterima', '✔ Terima'], ['menuju', '🏃 Menuju']], diterima: [['menuju', '🏃 Menuju']], menuju: [['tiba', '📍 Sudah Tiba']] };

export default function DutyMapScreen({ navigation }) {
  const { duty, refreshDuty } = useSession();
  const [tracking, setTracking] = useState(false);
  const [mode, setMode] = useState(null);
  const [selected, setSelected] = useState(null);
  const h = duty.hire;
  const active = (duty.dispatches || []).find((d) => !['tiba', 'dibatalkan'].includes(d.status));

  useEffect(() => { isTracking().then((on) => setTracking(on || h.tracking_on)); }, []); // eslint-disable-line

  const toggleTracking = async (on) => {
    try {
      if (on) {
        const m = await startTracking();
        setMode(m);
        if (m === 'foreground') Alert.alert('Tracking aktif (aplikasi terbuka)', 'Izinkan lokasi "Selalu" agar tracking tetap berjalan saat layar mati.');
      } else await stopTracking();
      await api('/portal/tracking', { body: { on } });
      setTracking(on);
      Vibration.vibrate(80);
    } catch (e) { Alert.alert('Live tracking', e.message); }
  };

  const setDispatch = async (status) => {
    try { await api(`/portal/dispatches/${active.id}/status`, { body: { status } }); await refreshDuty(); }
    catch (e) { Alert.alert('Gagal', e.message); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <EventMap event={h} features={duty.features} dispatch={active} highlightId={h.post_feature_id} radius={h.attendance_radius_m}
        onFeaturePress={setSelected} />

      {/* header */}
      <SafeAreaView edges={['top']} style={s.top} pointerEvents="box-none">
        <View style={[s.head, glow(C.neon, 6, 0.5)]}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Badge text="● ON DUTY" color={C.green} />
            <Row>
              <Text style={{ color: C.muted, fontSize: 12 }}>{fmtTime(h.start_at)} – {fmtTime(h.end_at)}</Text>
              <TouchableOpacity onPress={() => navigation.navigate('Profile')}><Text style={{ fontSize: 18 }}>🪪</Text></TouchableOpacity>
            </Row>
          </Row>
          <Text numberOfLines={1} style={[s.evName, textGlow()]}>{h.event_name}</Text>
          <T muted numberOfLines={1} style={{ fontSize: 12 }}>🛡️ Pos: {h.post_name || 'belum ditempatkan'} · {h.client_org || h.client_name}</T>
          <Row style={{ marginTop: 8, justifyContent: 'space-between' }}>
            <Row>
              <Switch value={tracking} onValueChange={toggleTracking} trackColor={{ true: C.green + '88', false: '#203040' }} thumbColor={tracking ? C.green : '#6f93a6'} />
              <View>
                <Text style={{ color: tracking ? C.green : C.muted, fontFamily: F.tech, fontSize: 14 }}>LIVE TRACKING {tracking ? 'AKTIF' : 'MATI'}</Text>
                <Text style={{ color: C.muted, fontSize: 10 }}>{tracking ? `kirim tiap bergerak 5 m${mode === 'foreground' ? ' (app terbuka)' : ''}` : 'nyalakan saat bertugas'}</Text>
              </View>
            </Row>
            <Button small title="Scan QR" icon="▦" onPress={() => navigation.navigate('ScanQR')} />
          </Row>
        </View>
      </SafeAreaView>

      {/* panic */}
      <View style={s.panic}><PanicButton active={duty.active_panics && duty.active_panics.length > 0} onSent={refreshDuty} /></View>

      {/* kartu bawah: perintah aktif / titik dipilih */}
      <View style={s.bottom} pointerEvents="box-none">
        {active ? (
          <Card color={active.priority === 'darurat' ? C.red : active.priority === 'tinggi' ? C.amber : C.neon} style={{ marginBottom: 0 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <H style={{ color: active.priority === 'darurat' ? C.red : '#fff' }}>{active.priority === 'darurat' ? '🚨 PERINTAH DARURAT' : '🧭 PERINTAH'}</H>
              <Badge text={active.status.toUpperCase()} color={C.amber} />
            </Row>
            <T>Menuju <Text style={{ fontWeight: '700', color: '#fff' }}>{active.target_label}</Text> · {fmtDist(active.distance_m)} · ±{Math.max(1, Math.round(active.duration_s / 60))} mnt</T>
            {active.instruction ? <T muted style={{ marginTop: 4 }}>📝 {active.instruction}</T> : null}
            <Row style={{ marginTop: 10 }}>
              {(NEXT[active.status] || []).map(([st, label]) => (
                <Button key={st} small title={label} variant={st === 'tiba' ? 'solid' : 'outline'} color={st === 'tiba' ? C.green : C.neon} onPress={() => setDispatch(st)} style={{ flex: 1 }} />
              ))}
            </Row>
          </Card>
        ) : selected ? (
          <Card style={{ marginBottom: 0 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <H>{selected.kind === 'pin' ? pinIcon(selected.category) : selected.kind === 'cctv' ? '📹' : selected.kind === 'zone' ? '⬠' : '〰️'} {selected.name}</H>
              <TouchableOpacity onPress={() => setSelected(null)}><Text style={{ color: C.muted, fontSize: 18 }}>✕</Text></TouchableOpacity>
            </Row>
            {selected.id === h.post_feature_id ? <Badge text="POS ANDA" color={C.green} /> : null}
            {selected.description ? <T muted style={{ marginTop: 4 }}>{selected.description}</T> : null}
          </Card>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12 },
  head: { backgroundColor: 'rgba(2,8,14,0.94)', borderWidth: 1, borderColor: C.lineStrong, borderRadius: 8, padding: 12, marginTop: 6 },
  evName: { fontFamily: F.display, color: '#fff', fontSize: 15, letterSpacing: 1, marginTop: 6 },
  panic: { position: 'absolute', right: 14, bottom: 170 },
  bottom: { position: 'absolute', left: 12, right: 12, bottom: 12 },
});
