// Tugas khusus, perintah, titik penting, rute & tim selama bertugas
import React, { useState } from 'react';
import { View, Text, Image, Alert } from 'react-native';
import { Screen, Card, Title, H, T, Badge, Row, Button, Empty, Divider } from '../components/ui';
import { C } from '../theme';
import { api, fmtDT, fmtDist, fileUrl } from '../lib/api';
import { pinIcon } from '../components/EventMap';
import { useSession } from '../lib/session';

const TASK_TYPES = { kawal_vip: ['🕶️', 'Pengawalan VIP / Tamu'], jaga_objek: ['📦', 'Penjagaan Objek'], jaga_area: ['🚧', 'Penjagaan Area'],
  patroli: ['🚶', 'Patroli Rute'], medis: ['⛑️', 'Siaga Medis'], lainnya: ['📌', 'Tugas Khusus'] };
const TS = { aktif: C.amber, dikonfirmasi: C.neon, selesai: C.green, dibatalkan: C.red };

export default function TasksScreen() {
  const { duty, refreshDuty } = useSession();
  const [refreshing, setRefreshing] = useState(false);
  const tasks = duty.tasks || [];
  const pins = duty.features.filter((f) => f.kind === 'pin');
  const routes = duty.features.filter((f) => f.kind === 'route');
  const byId = (id) => duty.features.find((f) => f.id === id);

  const setTask = async (t, status) => {
    try { await api(`/portal/tasks/${t.id}/status`, { body: { status } }); await refreshDuty(); }
    catch (e) { Alert.alert('Gagal', e.message); }
  };

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refreshDuty(); setRefreshing(false); }}>
      <Title>Tugas Saya</Title>
      <T muted style={{ marginBottom: 14 }}>{duty.hire.event_name}</T>

      <H style={{ marginBottom: 8 }}>🎯 Tugas Khusus</H>
      {tasks.length === 0 ? <Empty icon="🎯" text="Belum ada tugas khusus dari client." /> : tasks.map((t) => {
        const [icon, label] = TASK_TYPES[t.task_type] || TASK_TYPES.lainnya;
        const open = ['aktif', 'dikonfirmasi'].includes(t.status);
        return (
          <Card key={t.id} color={TS[t.status]}>
            <Row style={{ justifyContent: 'space-between' }}><Badge text={`${icon} ${label}`} /><Badge text={t.status.toUpperCase()} color={TS[t.status]} /></Row>
            <H style={{ marginTop: 8 }}>{t.title}</H>
            {t.subject_photo ? <Image source={{ uri: fileUrl(t.subject_photo) }} style={{ width: '100%', height: 160, borderRadius: 6, marginVertical: 8 }} /> : null}
            {t.subject_name ? <T>🎯 Yang diamankan: <Text style={{ color: '#fff', fontWeight: '700' }}>{t.subject_name}</Text></T> : null}
            {t.feature_name ? <T muted>📍 {t.feature_name}</T> : null}
            {t.start_at ? <T muted>🕒 {fmtDT(t.start_at)}{t.end_at ? ' – ' + fmtDT(t.end_at) : ''}</T> : null}
            {t.description ? <T style={{ marginTop: 6 }}>{t.description}</T> : null}
            {open ? (
              <Row style={{ marginTop: 10 }}>
                {t.status === 'aktif' ? <Button small title="Konfirmasi" onPress={() => setTask(t, 'dikonfirmasi')} style={{ flex: 1 }} /> : null}
                <Button small title="Selesai" variant="solid" color={C.green} onPress={() => setTask(t, 'selesai')} style={{ flex: 1 }} />
              </Row>
            ) : null}
          </Card>
        );
      })}

      <H style={{ marginTop: 8, marginBottom: 8 }}>🧭 Riwayat Perintah</H>
      {(duty.dispatches || []).length === 0 ? <T muted>Belum ada perintah.</T> : duty.dispatches.slice(0, 8).map((d) => (
        <Card key={d.id} color={d.priority === 'darurat' ? C.red : C.neon}>
          <Row style={{ justifyContent: 'space-between' }}><T style={{ fontWeight: '700', flex: 1 }}>→ {d.target_label}</T><Badge text={d.status} color={C.amber} /></Row>
          <T muted style={{ fontSize: 12 }}>{fmtDT(d.created_at)} · {fmtDist(d.distance_m)} · {d.priority}</T>
          {d.instruction ? <T style={{ marginTop: 4 }}>📝 {d.instruction}</T> : null}
        </Card>
      ))}

      <H style={{ marginTop: 8, marginBottom: 8 }}>📍 Titik Penting</H>
      <Card>
        {pins.map((p, i) => (
          <View key={p.id}>
            <Row style={{ paddingVertical: 4 }}>
              <Text style={{ fontSize: 18 }}>{pinIcon(p.category)}</Text>
              <T style={{ flex: 1 }}>{p.name}</T>
              {p.id === duty.hire.post_feature_id ? <Badge text="POS SAYA" color={C.green} /> : null}
            </Row>
            {p.description ? <T muted style={{ fontSize: 12, marginLeft: 30 }}>{p.description}</T> : null}
            {i < pins.length - 1 ? <Divider /> : null}
          </View>
        ))}
      </Card>

      {routes.length ? <H style={{ marginTop: 8, marginBottom: 8 }}>〰️ Rute</H> : null}
      {routes.map((r) => (
        <Card key={r.id} color={r.color}>
          <T style={{ fontWeight: '700' }}>{r.name}</T>
          <T muted style={{ fontSize: 12 }}>{(byId(r.props.from_id) || {}).name || 'Asal'} ➜ {(byId(r.props.to_id) || {}).name || 'Tujuan'}{r.props.distance_m ? ' · ' + fmtDist(r.props.distance_m) : ''}</T>
        </Card>
      ))}

      <H style={{ marginTop: 8, marginBottom: 8 }}>👥 Tim ({duty.team.length})</H>
      <Card>
        {duty.team.map((m, i) => (
          <Row key={i} style={{ paddingVertical: 5 }}>
            <Text>{m.icon}</Text><T style={{ flex: 1 }}>{m.full_name}</T><T muted style={{ fontSize: 12 }}>{m.post_name || '-'}</T>
          </Row>
        ))}
      </Card>
    </Screen>
  );
}
