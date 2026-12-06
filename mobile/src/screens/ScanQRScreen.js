// Scan QR titik (checkpoint) — mencatat waktu, ID & nama personel di titik tersebut
import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, Vibration } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, H, T, Title, Badge, Row, Screen } from '../components/ui';
import { C, F, glow } from '../theme';
import { api, fmtDT } from '../lib/api';
import { currentPosition } from '../lib/tracking';
import { useSession } from '../lib/session';

export default function ScanQRScreen({ navigation }) {
  const { user } = useSession();
  const [perm, requestPerm] = useCameraPermissions();
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const busy = useRef(false);

  if (!perm) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  if (!perm.granted) {
    return (
      <Screen>
        <Title>Izin Kamera</Title>
        <T muted style={{ marginVertical: 12 }}>Kamera diperlukan untuk memindai QR titik.</T>
        <Button title="Izinkan kamera" variant="solid" onPress={requestPerm} />
      </Screen>
    );
  }

  const onScan = async ({ data }) => {
    if (busy.current || result) return;
    busy.current = true;
    Vibration.vibrate(60);
    try {
      let pos = {};
      try { pos = await currentPosition(); } catch { /* GPS opsional */ }
      const r = await api('/portal/checkpoints/scan', { body: { code: data, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy } });
      Vibration.vibrate([0, 80, 60, 80]);
      setResult(r); setError(null);
    } catch (e) {
      setError(e.message);
      setTimeout(() => { busy.current = false; setError(null); }, 2500);
    }
  };

  if (result) {
    return (
      <Screen>
        <View style={{ alignItems: 'center', marginVertical: 20 }}>
          <View style={[s.ok, glow(C.green, 8, 0.9)]}><Text style={{ fontSize: 44 }}>✔</Text></View>
          <Title style={{ marginTop: 16 }}>Scan tercatat</Title>
        </View>
        <Card color={C.green}>
          <H>{result.feature_name}</H>
          <T muted>Titik #{result.feature_id}</T>
          <View style={{ marginTop: 10, gap: 4 }}>
            <T>🕒 Waktu: <Text style={{ color: '#fff', fontWeight: '700' }}>{fmtDT(result.scanned_at)}</Text></T>
            <T>🪪 ID personel: <Text style={{ color: '#fff', fontWeight: '700' }}>#{result.personnel_id}</Text></T>
            <T>👤 Nama: <Text style={{ color: '#fff', fontWeight: '700' }}>{result.personnel_name || user.name}</Text></T>
            {result.distance_m != null ? <T>📍 Jarak ke titik: {result.distance_m} m</T> : null}
          </View>
        </Card>
        <Row>
          <Button title="Scan lagi" onPress={() => { setResult(null); busy.current = false; }} style={{ flex: 1 }} />
          <Button title="Selesai" variant="solid" onPress={() => navigation.goBack()} style={{ flex: 1 }} />
        </Row>
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScan} />
      <SafeAreaView style={{ flex: 1, alignItems: 'center', justifyContent: 'space-between', padding: 20 }}>
        <View style={s.tag}><Text style={{ color: C.neon, fontFamily: F.tech, letterSpacing: 2 }}>ARAHKAN KE QR TITIK</Text></View>
        <View style={[s.frame, glow(C.neon, 8, 1)]}>
          {['tl', 'tr', 'bl', 'br'].map((k) => <View key={k} style={[s.corner, s[k]]} />)}
        </View>
        <View style={{ width: '100%' }}>
          {error ? <Badge text={'⚠ ' + error} color={C.red} style={{ alignSelf: 'center', marginBottom: 12 }} /> : null}
          <Button title="Tutup" onPress={() => navigation.goBack()} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  tag: { backgroundColor: 'rgba(0,0,0,0.7)', borderWidth: 1, borderColor: C.neon, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 6 },
  frame: { width: 250, height: 250, borderRadius: 8 },
  corner: { position: 'absolute', width: 44, height: 44, borderColor: C.neon },
  tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 8 },
  tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 8 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 8 },
  br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 8 },
  ok: { width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: C.green, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(34,245,160,0.1)' },
});
