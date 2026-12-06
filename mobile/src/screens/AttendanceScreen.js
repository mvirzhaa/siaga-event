// Presensi harian masuk & keluar — hanya dalam radius event (validasi juga di server)
import React, { useEffect, useState } from 'react';
import { View, Text, Alert, Image } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Screen, Card, Title, H, T, Badge, Row, Button, Empty, Divider } from '../components/ui';
import { C, F, glow, textGlow } from '../theme';
import { api, fileField, fmtTime, fmtDT } from '../lib/api';
import { currentPosition } from '../lib/tracking';
import { useSession } from '../lib/session';

function distanceM(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export default function AttendanceScreen({ navigation }) {
  const { duty, refreshDuty } = useSession();
  const h = duty.hire;
  const att = duty.attendance_today;
  const [pos, setPos] = useState(null);
  const [busy, setBusy] = useState(null);
  const [history, setHistory] = useState([]);
  const [scans, setScans] = useState([]);

  const locate = async () => {
    try { setPos(await currentPosition()); } catch (e) { Alert.alert('GPS', e.message); }
  };
  const loadLists = async () => {
    const [a, s] = await Promise.all([api('/portal/attendance'), api(`/portal/checkpoints/scans?event_id=${h.event_id}`)]);
    setHistory(a); setScans(s);
  };
  useEffect(() => { locate(); loadLists().catch(() => {}); }, []); // eslint-disable-line

  const dist = pos ? Math.round(distanceM(pos, { lat: h.lat, lng: h.lng })) : null;
  const inside = dist !== null && dist <= h.attendance_radius_m;

  const doAttendance = async (type) => {
    setBusy(type);
    try {
      const p = await currentPosition();
      setPos(p);
      // selfie opsional sebagai bukti kehadiran
      let photo = null;
      const camPerm = await ImagePicker.requestCameraPermissionsAsync();
      if (camPerm.granted) {
        const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.5, cameraType: ImagePicker.CameraType.front });
        if (!r.canceled) photo = r.assets[0].uri;
      }
      const fd = new FormData();
      fd.append('lat', String(p.lat)); fd.append('lng', String(p.lng)); fd.append('accuracy', String(p.accuracy || 0));
      if (photo) fd.append('photo', fileField(photo, `presensi-${type}.jpg`));
      await api(`/portal/attendance/${type === 'in' ? 'check-in' : 'check-out'}`, { form: fd, timeout: 45000 });
      Alert.alert('✔ Presensi berhasil', type === 'in' ? 'Selamat bertugas!' : 'Terima kasih, presensi keluar tercatat.');
      await refreshDuty(); loadLists();
    } catch (e) { Alert.alert('Presensi gagal', e.message); }
    finally { setBusy(null); }
  };

  return (
    <Screen>
      <Title>Presensi</Title>
      <T muted style={{ marginBottom: 14 }}>{h.event_name}</T>

      <Card color={inside ? C.green : C.amber}>
        <Row style={{ justifyContent: 'space-between' }}>
          <H>📡 Posisi Anda</H>
          <Button small title="Perbarui" onPress={locate} />
        </Row>
        <Text style={[{ fontFamily: F.display, fontSize: 28, color: inside ? C.green : C.amber, marginVertical: 8 }, textGlow(inside ? C.green : C.amber)]}>
          {dist === null ? '—' : `${dist} m`}
        </Text>
        <T muted>dari titik event · radius presensi {h.attendance_radius_m} m {pos && pos.accuracy ? `· akurasi ±${Math.round(pos.accuracy)} m` : ''}</T>
        <Badge style={{ marginTop: 8 }} text={dist === null ? 'Mencari GPS...' : inside ? '✔ DI DALAM RADIUS' : '✕ DI LUAR RADIUS'} color={inside ? C.green : C.red} />
      </Card>

      <Card>
        <H>Hari ini</H>
        <Row style={{ marginVertical: 12 }}>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <T muted>MASUK</T>
            <Text style={[{ fontFamily: F.display, fontSize: 24, color: '#fff' }, textGlow()]}>{fmtTime(att && att.check_in_at)}</Text>
          </View>
          <View style={{ width: 1, height: 44, backgroundColor: C.line }} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <T muted>KELUAR</T>
            <Text style={[{ fontFamily: F.display, fontSize: 24, color: '#fff' }, textGlow()]}>{fmtTime(att && att.check_out_at)}</Text>
          </View>
        </Row>
        {!att || !att.check_in_at ? (
          <Button title="Presensi Masuk" icon="🕘" variant="solid" color={C.green} onPress={() => doAttendance('in')} loading={busy === 'in'} disabled={!inside} />
        ) : !att.check_out_at ? (
          <Button title="Presensi Keluar" icon="🕘" variant="solid" color={C.amber} onPress={() => doAttendance('out')} loading={busy === 'out'} disabled={!inside} />
        ) : <Badge text="✔ Presensi hari ini lengkap" color={C.green} style={{ alignSelf: 'center' }} />}
        {!inside && dist !== null ? <T muted style={{ textAlign: 'center', marginTop: 8, fontSize: 12 }}>Mendekatlah ke lokasi event untuk presensi.</T> : null}
      </Card>

      <Row style={{ justifyContent: 'space-between', marginTop: 6, marginBottom: 8 }}>
        <H>▦ Scan QR Titik</H>
        <Button small title="Scan" icon="▦" variant="solid" onPress={() => navigation.navigate('ScanQR')} />
      </Row>
      <Card>
        {scans.length === 0 ? <T muted>Belum ada scan di event ini.</T> : scans.slice(0, 15).map((s, i) => (
          <View key={s.id}>
            <Row><T style={{ flex: 1 }}>{s.feature_name}</T><T muted style={{ fontSize: 12 }}>{fmtDT(s.scanned_at)}</T></Row>
            {i < Math.min(scans.length, 15) - 1 ? <Divider /> : null}
          </View>
        ))}
      </Card>

      <H style={{ marginTop: 6, marginBottom: 8 }}>Riwayat Presensi</H>
      {history.length === 0 ? <Empty icon="🗓️" text="Belum ada riwayat." /> : (
        <Card>
          {history.map((a, i) => (
            <View key={a.id}>
              <T style={{ fontWeight: '700' }}>{new Date(a.work_date).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })} · {a.event_name}</T>
              <T muted style={{ fontSize: 12 }}>Masuk {fmtTime(a.check_in_at)} · Keluar {fmtTime(a.check_out_at)}</T>
              {i < history.length - 1 ? <Divider /> : null}
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}
