// Laporan kejadian: kategori, deskripsi, foto (kamera/galeri), lokasi otomatis
import React, { useState } from 'react';
import { View, Text, Image, ScrollView, TouchableOpacity, Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Screen, Card, Title, Label, Input, Button, Chip, Row, T, H, Badge, Empty } from '../components/ui';
import { C, F, INCIDENT_FALLBACK } from '../theme';
import { api, fileField, fmtDT, fileUrl } from '../lib/api';
import { currentPosition } from '../lib/tracking';
import { useSession } from '../lib/session';

const SEV = [['rendah', C.green], ['sedang', C.amber], ['tinggi', C.red]];
const ST = { baru: C.red, ditangani: C.amber, selesai: C.green };

export default function ReportScreen() {
  const { duty, refreshDuty } = useSession();
  const cats = duty.incident_categories || INCIDENT_FALLBACK;
  const [category, setCategory] = useState(null);
  const [severity, setSeverity] = useState('sedang');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState([]);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const addPhoto = async (camera) => {
    if (photos.length >= 5) return Alert.alert('Maksimal 5 foto');
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert('Izin ditolak');
    const fn = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
    const r = await fn({ mediaTypes: ['images'], quality: 0.6, allowsMultipleSelection: !camera, selectionLimit: 5 - photos.length });
    if (!r.canceled) setPhotos((p) => [...p, ...r.assets.map((a) => a.uri)].slice(0, 5));
  };

  const submit = async () => {
    if (!category) return Alert.alert('Pilih kategori kejadian');
    if (description.trim().length < 5) return Alert.alert('Tuliskan deskripsi kejadian');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('category', category); fd.append('severity', severity); fd.append('description', description.trim());
      try { const pos = await currentPosition(); fd.append('lat', String(pos.lat)); fd.append('lng', String(pos.lng)); } catch { /* tanpa lokasi */ }
      photos.forEach((uri, i) => fd.append('photos', fileField(uri, `laporan-${i + 1}.jpg`)));
      await api('/portal/reports', { form: fd, timeout: 60000 });
      Alert.alert('✔ Laporan terkirim', 'Client & admin menerima laporan Anda.');
      setCategory(null); setDescription(''); setPhotos([]); setSeverity('sedang');
      refreshDuty();
    } catch (e) { Alert.alert('Gagal mengirim', e.message); }
    finally { setBusy(false); }
  };

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refreshDuty(); setRefreshing(false); }}>
      <Title>Lapor Kejadian</Title>
      <T muted style={{ marginBottom: 14 }}>{duty.hire.event_name}</T>
      <Card>
        <Label>Kategori kejadian</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
          {cats.map((c) => (
            <TouchableOpacity key={c.code} onPress={() => setCategory(c.code)}
              style={{ width: '48%', borderWidth: 1, borderRadius: 8, padding: 10, borderColor: category === c.code ? C.neon : C.line,
                backgroundColor: category === c.code ? C.neon + '22' : 'transparent' }}>
              <Text style={{ fontSize: 20 }}>{c.icon}</Text>
              <Text style={{ color: category === c.code ? '#fff' : C.text, fontFamily: F.techMed, fontSize: 14 }}>{c.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Label>Tingkat keparahan</Label>
        <Row style={{ marginBottom: 14 }}>
          {SEV.map(([k, col]) => (
            <TouchableOpacity key={k} onPress={() => setSeverity(k)} style={{ flex: 1, borderWidth: 1, borderColor: col, borderRadius: 6, paddingVertical: 8,
              alignItems: 'center', backgroundColor: severity === k ? col + '33' : 'transparent' }}>
              <Text style={{ color: col, fontFamily: F.tech, textTransform: 'uppercase' }}>{k}</Text>
            </TouchableOpacity>
          ))}
        </Row>
        <Input label="Deskripsi kejadian" multiline value={description} onChangeText={setDescription} placeholder="Apa yang terjadi, di mana, siapa yang terlibat..." />
        <Label>Foto ({photos.length}/5)</Label>
        <ScrollView horizontal style={{ marginBottom: 10 }}>
          {photos.map((uri, i) => (
            <TouchableOpacity key={uri} onLongPress={() => setPhotos((p) => p.filter((_, j) => j !== i))}>
              <Image source={{ uri }} style={{ width: 80, height: 80, borderRadius: 6, marginRight: 8, borderWidth: 1, borderColor: C.neon }} />
            </TouchableOpacity>
          ))}
        </ScrollView>
        <Row style={{ marginBottom: 14 }}>
          <Button small title="Kamera" icon="📷" onPress={() => addPhoto(true)} style={{ flex: 1 }} />
          <Button small title="Galeri" icon="🖼️" onPress={() => addPhoto(false)} style={{ flex: 1 }} />
        </Row>
        <T muted style={{ fontSize: 11, marginBottom: 10 }}>Lokasi GPS dilampirkan otomatis. Tekan lama foto untuk menghapus.</T>
        <Button title="Kirim Laporan" variant="solid" onPress={submit} loading={busy} />
      </Card>

      <H style={{ marginTop: 10, marginBottom: 8 }}>Laporan Saya</H>
      {(duty.reports || []).length === 0 ? <Empty icon="📝" text="Belum ada laporan." /> : duty.reports.map((r) => {
        const c = cats.find((x) => x.code === r.category) || { icon: '📝', name: r.category };
        return (
          <Card key={r.id} color={ST[r.status]}>
            <Row style={{ justifyContent: 'space-between' }}><H style={{ fontSize: 16 }}>{c.icon} {c.name}</H><Badge text={r.status} color={ST[r.status]} /></Row>
            <T muted style={{ fontSize: 12 }}>{fmtDT(r.created_at)} · {r.severity}</T>
            <T style={{ marginTop: 4 }}>{r.description}</T>
            {r.photos && r.photos.length ? (
              <ScrollView horizontal style={{ marginTop: 8 }}>{r.photos.map((p) => <Image key={p} source={{ uri: fileUrl(p) }} style={{ width: 64, height: 64, borderRadius: 6, marginRight: 6 }} />)}</ScrollView>
            ) : null}
            {r.handler_note ? <T muted style={{ marginTop: 6 }}>💬 {r.handler_note}</T> : null}
          </Card>
        );
      })}
    </Screen>
  );
}
