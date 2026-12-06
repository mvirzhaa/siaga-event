// Profil personel: spider chart, sertifikat otomatis (rating ≥ 4), keluar
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Image, Linking, Alert } from 'react-native';
import Svg, { Polygon, Line, Circle, Text as SvgText } from 'react-native-svg';
import { Screen, Card, Title, H, T, Badge, Row, Button, Empty, KV } from '../components/ui';
import { C, F, textGlow, glow } from '../theme';
import { api, rp, fmtDT, fileUrl, getServer } from '../lib/api';
import { useSession } from '../lib/session';

const AXES = [['fisik', 'Fisik'], ['komunikasi', 'Komunikasi'], ['disiplin', 'Disiplin'], ['kesigapan', 'Kesigapan'], ['teknis', 'Teknis'], ['kepemimpinan', 'Kepemimpinan']];

export function Radar({ scores, size = 260 }) {
  const c = size / 2, r = size / 2 - 42;
  const pt = (i, v) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / AXES.length;
    return [c + Math.cos(a) * r * v, c + Math.sin(a) * r * v];
  };
  const poly = AXES.map(([k], i) => pt(i, (scores[k] || 0) / 100).join(',')).join(' ');
  return (
    <Svg width={size} height={size}>
      {[0.2, 0.4, 0.6, 0.8, 1].map((lv) => (
        <Polygon key={lv} points={AXES.map((_, i) => pt(i, lv).join(',')).join(' ')} fill="none" stroke="rgba(0,229,255,0.18)" strokeWidth={1} strokeLinejoin="round" />
      ))}
      {AXES.map((_, i) => { const [x, y] = pt(i, 1); return <Line key={i} x1={c} y1={c} x2={x} y2={y} stroke="rgba(0,229,255,0.25)" />; })}
      <Polygon points={poly} fill="rgba(0,229,255,0.12)" stroke="rgba(0,229,255,0.35)" strokeWidth={8} strokeLinejoin="round" />
      <Polygon points={poly} fill="rgba(0,229,255,0.2)" stroke={C.neon} strokeWidth={2} strokeLinejoin="round" />
      {AXES.map(([k, label], i) => {
        const [x, y] = pt(i, (scores[k] || 0) / 100);
        const [lx, ly] = pt(i, 1.22);
        return (
          <React.Fragment key={k}>
            <Circle cx={x} cy={y} r={3.5} fill={C.neon} />
            <SvgText x={lx} y={ly} fill="#bdefff" fontSize="11" fontWeight="600" fontFamily="Rajdhani_700Bold" textAnchor="middle">{label}</SvgText>
            <SvgText x={lx} y={ly + 12} fill={C.neon} fontSize="10" fontFamily="Rajdhani_700Bold" textAnchor="middle">{scores[k] || 0}</SvgText>
          </React.Fragment>
        );
      })}
    </Svg>
  );
}

export default function ProfileScreen() {
  const { logout } = useSession();
  const [p, setP] = useState(null);
  const [certs, setCerts] = useState([]);
  const load = useCallback(async () => {
    const [prof, c] = await Promise.all([api('/portal/profile'), api('/portal/certificates')]);
    setP(prof); setCerts(c);
  }, []);
  useEffect(() => { load().catch((e) => Alert.alert('Gagal', e.message)); }, [load]);
  if (!p) return <Screen><T muted>Memuat...</T></Screen>;

  return (
    <Screen>
      <Row style={{ gap: 14 }}>
        <Image source={{ uri: fileUrl(p.photo) }} style={[{ width: 84, height: 84, borderRadius: 8, borderWidth: 1, borderColor: C.neon, backgroundColor: C.panel2 }]} />
        <View style={{ flex: 1 }}>
          <Badge text={`${p.category_icon} ${p.category_name}`} />
          <Text style={[{ fontFamily: F.display, color: '#fff', fontSize: 17, marginTop: 6 }, textGlow()]}>{p.full_name}</Text>
          <T muted style={{ fontSize: 12 }}>{p.email}</T>
        </View>
      </Row>
      <Row style={{ marginVertical: 14 }}>
        {[['✔', p.stats.accepted || 0, 'Tugas'], ['⭐', p.rating.avg ?? '-', `Rating (${p.rating.n})`], ['🏅', certs.length, 'Sertifikat']].map(([ic, v, l]) => (
          <View key={l} style={[{ flex: 1, alignItems: 'center', borderWidth: 1, borderColor: C.lineStrong, borderRadius: 8, paddingVertical: 10, backgroundColor: C.panel }, glow(C.neon, 5, 0.35)]}>
            <Text style={{ fontSize: 16 }}>{ic}</Text>
            <Text style={[{ fontFamily: F.display, color: '#fff', fontSize: 18 }, textGlow()]}>{v}</Text>
            <T muted style={{ fontSize: 11 }}>{l}</T>
          </View>
        ))}
      </Row>

      <Card><H style={{ textAlign: 'center' }}>Spider Chart Kemampuan</H><View style={{ alignItems: 'center' }}><Radar scores={p.scores} /></View></Card>

      <H style={{ marginBottom: 8 }}>🏅 Sertifikat Apresiasi</H>
      <T muted style={{ fontSize: 12, marginBottom: 8 }}>Terbit otomatis saat client memberi rating 4 atau 5 bintang.</T>
      {certs.length === 0 ? <Empty icon="🏅" text="Belum ada sertifikat." /> : certs.map((c) => (
        <Card key={c.certificate_no} color={C.amber}>
          <Text style={{ color: C.amber, fontSize: 16 }}>{'★'.repeat(c.rating)}{'☆'.repeat(5 - c.rating)}</Text>
          <H style={{ marginTop: 4 }}>{c.event_name}</H>
          <T muted style={{ fontSize: 12 }}>{c.client_org || c.client_name} · {fmtDT(c.start_at)}</T>
          {c.rating_comment ? <T style={{ fontStyle: 'italic', marginTop: 4 }}>“{c.rating_comment}”</T> : null}
          <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <T muted style={{ fontSize: 11 }}>{c.certificate_no}</T>
            <Button small title="Buka" color={C.amber} onPress={() => Linking.openURL(getServer() + c.url)} />
          </Row>
        </Card>
      ))}

      <Card>
        <KV k="Tarif harian" v={rp(p.daily_rate)} />
        <KV k="Pengalaman" v={`${p.experience_years} tahun`} />
        <KV k="Pendidikan" v={`${p.education_level} · ${p.education_institution}`} />
        <KV k="Postur" v={`${p.height_cm} cm / ${p.weight_kg} kg · Gol. ${p.blood_type}`} />
        <KV k="Kesehatan" v={p.health_status} />
        <KV k="Bahasa" v={(p.languages || []).map((l) => `${l.lang} (${l.level})`).join(', ')} />
        <KV k="Keahlian" v={(p.skills || []).join(', ')} />
      </Card>
      <Button title="Keluar" color={C.red} onPress={() => Alert.alert('Keluar', 'Live tracking akan dimatikan. Lanjutkan?', [{ text: 'Batal' }, { text: 'Keluar', style: 'destructive', onPress: logout }])} />
    </Screen>
  );
}
