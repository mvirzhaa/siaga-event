// Tawaran kerja dari client + tawar-menawar tarif harian, tugas diterima, riwayat & sertifikat
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Image, Alert, Linking } from 'react-native';
import { Screen, Card, Title, H, T, Badge, Row, Button, Chip, Empty, Input, KV, Divider } from '../components/ui';
import { C, F, textGlow } from '../theme';
import { api, rp, fmtDT, ago, fileUrl, getServer } from '../lib/api';
import { useSession } from '../lib/session';

const STATUS = { pending: ['Negosiasi', C.amber], accepted: ['Diterima', C.green], rejected: ['Tidak deal', C.red], cancelled: ['Dibatalkan', C.muted] };

export function OfferCard({ h, onPress }) {
  const [label, color] = STATUS[h.status];
  return (
    <Card color={color} onPress={onPress}>
      {h.cover_photo ? <Image source={{ uri: fileUrl(h.cover_photo) }} style={{ height: 110, borderRadius: 6, marginBottom: 10 }} /> : null}
      <Row style={{ justifyContent: 'space-between' }}>
        <Badge text={label} color={color} />
        {h.status === 'pending' ? <Badge text={h.turn === 'personnel' ? 'GILIRAN ANDA' : 'MENUNGGU CLIENT'} color={h.turn === 'personnel' ? C.amber : C.neon} /> : null}
      </Row>
      <H style={{ marginTop: 6 }}>{h.event_name}</H>
      <T muted style={{ fontSize: 12 }}>{h.type_icon} {h.type_name} · {h.client_org || h.client_name}</T>
      <T style={{ marginTop: 4 }}>🕒 {fmtDT(h.start_at)} – {fmtDT(h.end_at)}</T>
      <T numberOfLines={1}>📍 {h.address}</T>
      <Text style={[{ fontFamily: F.display, color: '#fff', fontSize: 16, marginTop: 6 }, textGlow(color)]}>
        {rp(h.status === 'accepted' ? h.agreed_rate : h.offered_rate)}<Text style={{ fontSize: 11, color: C.muted }}> /hari</Text>
      </Text>
      {h.rating ? <Text style={{ color: C.amber, marginTop: 4 }}>{'★'.repeat(h.rating)}{'☆'.repeat(5 - h.rating)}</Text> : null}
    </Card>
  );
}

export default function OffersScreen({ navigation }) {
  const { subscribe } = useSession();
  const [tab, setTab] = useState('pending');
  const [hires, setHires] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => { setHires(await api('/portal/hires')); }, []);
  useEffect(() => { load().catch(() => {}); return subscribe((type) => { if (type === 'notification') load().catch(() => {}); }); }, [load, subscribe]);
  useEffect(() => navigation.addListener('focus', () => load().catch(() => {})), [navigation, load]);

  const now = Date.now();
  const sets = {
    pending: hires.filter((h) => h.status === 'pending' && h.event_status === 'aktif'),
    accepted: hires.filter((h) => h.status === 'accepted' && h.event_status === 'aktif' && new Date(h.end_at) > now),
  };
  sets.history = hires.filter((h) => !sets.pending.includes(h) && !sets.accepted.includes(h));

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load().catch(() => {}); setRefreshing(false); }}>
      <Title>Tawaran Kerja</Title>
      <Row style={{ marginVertical: 14 }}>
        <Chip text={`Negosiasi (${sets.pending.length})`} active={tab === 'pending'} onPress={() => setTab('pending')} />
        <Chip text={`Diterima (${sets.accepted.length})`} active={tab === 'accepted'} onPress={() => setTab('accepted')} />
        <Chip text="Riwayat" active={tab === 'history'} onPress={() => setTab('history')} />
      </Row>
      {sets[tab].length === 0 ? <Empty icon={tab === 'pending' ? '📭' : '🗂️'} text={tab === 'pending' ? 'Belum ada tawaran. Cari event terdekat di tab "Terdekat" untuk melamar.' : 'Tidak ada data.'} />
        : sets[tab].map((h) => <OfferCard key={h.id} h={h} onPress={() => navigation.navigate('OfferDetail', { id: h.id })} />)}
    </Screen>
  );
}

export function OfferDetailScreen({ route, navigation }) {
  const { refreshDuty } = useSession();
  const [h, setH] = useState(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(null);
  const load = useCallback(async () => {
    const d = await api('/portal/hires/' + route.params.id);
    setH(d); setAmount(String(d.offered_rate || ''));
  }, [route.params.id]);
  useEffect(() => { load().catch((e) => Alert.alert('Gagal', e.message)); }, [load]);
  if (!h) return <Screen><T muted>Memuat...</T></Screen>;

  const respond = async (action) => {
    if (action === 'counter' && Number(amount) === Number(h.offered_rate)) return Alert.alert('Ubah nominal', 'Masukkan tarif berbeda untuk menawar, atau tekan Setuju.');
    setBusy(action);
    try {
      await api(`/portal/hires/${h.id}/respond`, { body: { action, amount: action === 'counter' ? Number(amount) : undefined, note } });
      Alert.alert({ accept: '🤝 Deal!', counter: 'Tawaran terkirim', reject: 'Ditolak' }[action],
        { accept: 'Anda masuk tim event ini.', counter: 'Menunggu jawaban client.', reject: 'Tawaran ditolak.' }[action]);
      setNote(''); await load(); refreshDuty();
    } catch (e) { Alert.alert('Gagal', e.message); }
    finally { setBusy(null); }
  };
  const myTurn = h.status === 'pending' && h.turn === 'personnel';
  const act = { offer: 'menawarkan', counter: 'menawar', accept: 'menyetujui', reject: 'menolak' };

  return (
    <Screen edges={[]}>
      {h.cover_photo ? <Image source={{ uri: fileUrl(h.cover_photo) }} style={{ height: 170, borderRadius: 8, marginBottom: 12 }} /> : null}
      <Title size={18}>{h.event_name}</Title>
      <T muted style={{ marginBottom: 12 }}>{h.type_icon} {h.type_name} · Event {h.size_label}</T>
      {h.message ? <Card color={C.neon}><T muted>💬 Pesan client</T><T>{h.message}</T></Card> : null}
      <Card>
        <KV k="Penyelenggara" v={h.client_org || h.client_name} />
        {h.client_phone ? <KV k="Kontak" v={h.client_phone} /> : null}
        <KV k="Mulai" v={fmtDT(h.start_at)} />
        <KV k="Selesai" v={fmtDT(h.end_at)} />
        <KV k="Alamat" v={h.address} />
        <KV k="Tim" v={`${h.team_size} personel terkonfirmasi`} />
        {h.post_name ? <KV k="Pos Anda" v={h.post_name} /> : null}
        <Button small title="Buka di Maps" icon="🗺️" style={{ marginTop: 10 }} onPress={() => Linking.openURL(`https://www.google.com/maps?q=${h.lat},${h.lng}`)} />
      </Card>

      <Card color={h.status === 'accepted' ? C.green : C.amber}>
        <H>💰 Tarif & Negosiasi</H>
        <Text style={[{ fontFamily: F.display, color: '#fff', fontSize: 22, marginVertical: 6 }, textGlow()]}>
          {rp(h.status === 'accepted' ? h.agreed_rate : h.offered_rate)}<Text style={{ fontSize: 12, color: C.muted }}> /hari</Text>
        </Text>
        {(h.offers || []).map((o) => (
          <T key={o.id} muted style={{ fontSize: 12, borderLeftWidth: 1, borderLeftColor: C.lineStrong, paddingLeft: 8, marginBottom: 2 }}>
            {o.by_role === 'client' ? 'Client' : 'Anda'} {act[o.action]}{o.amount ? ' ' + rp(o.amount) : ''}{o.note ? ` — “${o.note}”` : ''} · {ago(o.created_at)}
          </T>
        ))}
        {h.status === 'pending' ? (
          <>
            <Divider />
            {myTurn ? <Input label="Tawar balik (Rp/hari)" keyboardType="number-pad" value={amount} onChangeText={setAmount} /> : <Badge text="Menunggu jawaban client" />}
            <Input label="Catatan" value={note} onChangeText={setNote} placeholder="mis. siap hadir 1 jam sebelum acara" />
            {myTurn ? (
              <>
                <Button title={`Setuju ${rp(h.offered_rate)}`} variant="solid" color={C.green} loading={busy === 'accept'} onPress={() => respond('accept')} />
                <Row style={{ marginTop: 8 }}>
                  <Button title="Tawar" loading={busy === 'counter'} onPress={() => respond('counter')} style={{ flex: 1 }} />
                  <Button title="Tolak" color={C.red} loading={busy === 'reject'} onPress={() => respond('reject')} style={{ flex: 1 }} />
                </Row>
              </>
            ) : <Button title="Batalkan / Tolak" color={C.red} loading={busy === 'reject'} onPress={() => respond('reject')} style={{ marginTop: 6 }} />}
          </>
        ) : null}
      </Card>

      {['pending', 'accepted'].includes(h.status) ? (
        <Button title="Chat Client" icon="💬" onPress={() => navigation.navigate('ChatRoom', { hireId: h.id, title: h.client_org || h.client_name, subtitle: h.event_name })} />
      ) : null}
      {h.certificate_no ? (
        <Button title="Lihat Sertifikat" icon="🏅" color={C.green} style={{ marginTop: 10 }}
          onPress={() => Linking.openURL(`${getServer()}/sertifikat/${encodeURIComponent(h.certificate_no)}`)} />
      ) : null}
    </Screen>
  );
}
