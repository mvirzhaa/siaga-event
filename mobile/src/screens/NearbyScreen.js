// Event terdekat (saat tidak on duty) + apply dengan menawarkan biaya harian
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Image, Alert } from 'react-native';
import { Screen, Card, Title, H, T, Badge, Row, Button, Chip, Empty, Input, KV } from '../components/ui';
import EventMap from '../components/EventMap';
import { C, F, textGlow } from '../theme';
import { api, rp, fmtDT, fileUrl } from '../lib/api';
import { currentPosition } from '../lib/tracking';

const RADII = [5, 15, 50, 150];

export default function NearbyScreen({ navigation }) {
  const [radius, setRadius] = useState(15);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const p = await currentPosition();
      setData(await api(`/portal/events/nearby?lat=${p.lat}&lng=${p.lng}&radius_km=${radius}`));
    } catch (e) { setError(e.message); }
  }, [radius]);
  useEffect(() => { load(); }, [load]);

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}>
      <Title>Event Terdekat</Title>
      <T muted style={{ marginTop: 4 }}>Lamar event di sekitar Anda dengan menawarkan tarif harian.</T>
      <Row style={{ marginVertical: 14 }}>{RADII.map((r) => <Chip key={r} text={`${r} km`} active={radius === r} onPress={() => setRadius(r)} />)}</Row>
      {error ? <Card color={C.red}><T>{error}</T></Card> : null}
      {!data ? <T muted>Mencari lokasi...</T> : data.events.length === 0 ? <Empty icon="🛰️" text={`Tidak ada event dalam radius ${radius} km.`} /> : data.events.map((e) => (
        <Card key={e.id} onPress={() => navigation.navigate('NearbyDetail', { id: e.id, distance: e.distance_km, myRate: data.my_daily_rate, status: e.my_status, busy: e.busy })}>
          {e.cover_photo ? <Image source={{ uri: fileUrl(e.cover_photo) }} style={{ height: 100, borderRadius: 6, marginBottom: 8 }} /> : null}
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={[{ fontFamily: F.display, color: C.neon, fontSize: 15 }, textGlow()]}>{e.distance_km.toFixed(1)} km</Text>
            {e.my_status ? <Badge text={e.my_status === 'accepted' ? 'SUDAH DITERIMA' : 'DALAM NEGOSIASI'} color={C.green} />
              : e.busy ? <Badge text="BENTROK JADWAL" color={C.red} /> : <Badge text="BUKA LAMARAN" color={C.amber} />}
          </Row>
          <H style={{ marginTop: 4 }}>{e.name}</H>
          <T muted style={{ fontSize: 12 }}>{e.type_icon} {e.type_name} · Event {e.size_label} · {e.client_org || e.client_name}</T>
          <T style={{ marginTop: 4 }}>🕒 {fmtDT(e.start_at)} – {fmtDT(e.end_at)}</T>
          <T numberOfLines={1}>📍 {e.address}</T>
          {e.recruitment_note ? <T muted style={{ marginTop: 4 }}>📝 {e.recruitment_note}</T> : null}
        </Card>
      ))}
    </Screen>
  );
}

export function NearbyDetailScreen({ route, navigation }) {
  const { id, distance, myRate, status, busy } = route.params;
  const [ev, setEv] = useState(null);
  const [rate, setRate] = useState(String(myRate || ''));
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  useEffect(() => { api(`/portal/events/${id}/public`).then(setEv).catch((e) => Alert.alert('Gagal', e.message)); }, [id]);
  if (!ev) return <Screen><T muted>Memuat...</T></Screen>;

  const apply = async () => {
    setSending(true);
    try {
      await api(`/portal/events/${id}/apply`, { body: { rate: Number(rate), note } });
      Alert.alert('✔ Lamaran terkirim', 'Client akan menerima, menolak, atau menawar balik tarif Anda.');
      navigation.goBack();
    } catch (e) { Alert.alert('Gagal', e.message); }
    finally { setSending(false); }
  };

  return (
    <Screen edges={[]}>
      <View style={{ height: 220, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: C.lineStrong, marginBottom: 12 }}>
        <EventMap event={ev} features={ev.features} showsUserLocation padTop={10} padBottom={10} />
      </View>
      <Title size={18}>{ev.name}</Title>
      <T muted style={{ marginBottom: 10 }}>{ev.type_icon} {ev.type_name} · {distance ? distance.toFixed(1) + ' km dari Anda' : ''}</T>
      <Card>
        <KV k="Penyelenggara" v={ev.client_org || ev.client_name} />
        <KV k="Ukuran" v={ev.size_label} />
        <KV k="Mulai" v={fmtDT(ev.start_at)} />
        <KV k="Selesai" v={fmtDT(ev.end_at)} />
        <KV k="Alamat" v={ev.address} />
        {ev.description ? <T style={{ marginTop: 8 }}>{ev.description}</T> : null}
        {ev.recruitment_note ? <T muted style={{ marginTop: 6 }}>📝 {ev.recruitment_note}</T> : null}
      </Card>
      {status ? <Badge text="Anda sudah melamar / ditawari di event ini" color={C.green} /> : busy ? <Badge text="Jadwal bentrok dengan tugas lain" color={C.red} /> : (
        <Card color={C.amber}>
          <H>Ajukan Lamaran</H>
          <T muted style={{ marginBottom: 10 }}>Tarif profil Anda: {rp(myRate)}/hari</T>
          <Input label="Tarif harian yang ditawarkan (Rp)" keyboardType="number-pad" value={rate} onChangeText={setRate} />
          <Input label="Catatan untuk client" multiline value={note} onChangeText={setNote} placeholder="Pengalaman relevan, kesiapan, dll." />
          <Button title="Kirim Lamaran" variant="solid" onPress={apply} loading={sending} />
        </Card>
      )}
    </Screen>
  );
}
