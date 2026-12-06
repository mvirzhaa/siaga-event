// Daftar percakapan & ruang chat dengan client (teks, foto, lokasi) + tombol telepon/video internet
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Image, FlatList, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, Alert, Linking } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Screen, Card, Title, H, T, Badge, Row, Empty, GridBg } from '../components/ui';
import { C, F, glow } from '../theme';
import { api, ago, fileField, fileUrl, fmtTime } from '../lib/api';
import { currentPosition } from '../lib/tracking';
import { callAvailable } from '../lib/call';
import { useSession } from '../lib/session';

export default function ChatListScreen({ navigation }) {
  const { subscribe } = useSession();
  const [threads, setThreads] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => setThreads(await api('/chat/threads')), []);
  useEffect(() => { load().catch(() => {}); return subscribe((t) => { if (t === 'chat') load().catch(() => {}); }); }, [load, subscribe]);
  useEffect(() => navigation.addListener('focus', () => load().catch(() => {})), [navigation, load]);

  return (
    <Screen refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load().catch(() => {}); setRefreshing(false); }}>
      <Title>Chat Client</Title>
      <T muted style={{ marginTop: 4, marginBottom: 14 }}>Chat, telepon & video call via internet.</T>
      {threads.length === 0 ? <Empty icon="💬" text="Belum ada percakapan. Chat tersedia untuk tawaran & tugas aktif." /> : threads.map((t) => (
        <Card key={t.hire_id} onPress={() => navigation.navigate('ChatRoom', { hireId: t.hire_id, title: t.client_org || t.client_name, subtitle: t.event_name })}>
          <Row style={{ justifyContent: 'space-between' }}>
            <H style={{ fontSize: 16, flex: 1 }} numberOfLines={1}>{t.client_org || t.client_name}</H>
            {t.unread ? <Badge text={`${t.unread} baru`} color={C.red} /> : null}
          </Row>
          <T muted style={{ fontSize: 12 }}>{t.event_name}{t.status === 'pending' ? ' · negosiasi' : ''}</T>
          <T numberOfLines={1} style={{ marginTop: 4 }}>
            {t.last_message ? `${t.last_message.sender_role === 'personnel' ? 'Anda: ' : ''}${t.last_message.body || '[foto]'} · ${ago(t.last_message.created_at)}` : 'Belum ada pesan'}
          </T>
        </Card>
      ))}
    </Screen>
  );
}

export function ChatRoomScreen({ route, navigation }) {
  const { hireId, title, subtitle } = route.params;
  const { user, subscribe } = useSession();
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const listRef = useRef(null);

  const load = useCallback(async () => {
    const r = await api(`/chat/${hireId}/messages`);
    setMsgs(r.messages);
    api(`/chat/${hireId}/read`, { method: 'POST' }).catch(() => {});
  }, [hireId]);
  useEffect(() => {
    load().catch((e) => Alert.alert('Gagal', e.message));
    return subscribe((type, m) => {
      if (type === 'chat' && String(m.hire_id) === String(hireId)) {
        setMsgs((x) => (x.some((y) => String(y.id) === String(m.id)) ? x : [...x, m]));
        if (m.sender_user_id !== user.id) api(`/chat/${hireId}/read`, { method: 'POST' }).catch(() => {});
      }
    });
  }, [hireId, load, subscribe, user.id]);
  useEffect(() => { setTimeout(() => listRef.current && listRef.current.scrollToEnd({ animated: true }), 100); }, [msgs.length]);

  const send = async (payload) => {
    try { await api(`/chat/${hireId}/messages`, payload); } catch (e) { Alert.alert('Gagal mengirim', e.message); }
  };
  const sendText = () => { const b = text.trim(); if (!b) return; setText(''); send({ body: { body: b } }); };
  const sendPhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
    if (r.canceled) return;
    const fd = new FormData(); fd.append('image', fileField(r.assets[0].uri, 'chat.jpg'));
    send({ form: fd, timeout: 45000 });
  };
  const sendLocation = async () => {
    try { const p = await currentPosition(); send({ body: { lat: p.lat, lng: p.lng, body: 'Lokasi saya saat ini' } }); }
    catch (e) { Alert.alert('GPS', e.message); }
  };
  const call = (media) => {
    if (!callAvailable()) return Alert.alert('Panggilan belum tersedia', 'Fitur telepon/video memerlukan build aplikasi (expo prebuild / EAS), bukan Expo Go.');
    navigation.navigate('Call', { hireId, media, name: title, outgoing: true });
  };

  const renderItem = ({ item: m }) => {
    const mine = m.sender_role === 'personnel';
    if (m.kind === 'call') return <Text style={{ alignSelf: 'center', color: C.muted, fontSize: 12, marginVertical: 6 }}>{m.body} · {fmtTime(m.created_at)}</Text>;
    return (
      <View style={[{ maxWidth: '80%', marginVertical: 4, padding: 10, borderRadius: 8, borderWidth: 1 },
        mine ? [{ alignSelf: 'flex-end', backgroundColor: 'rgba(0,229,255,0.15)', borderColor: C.neon }, glow(C.neon, 5, 0.4)]
          : { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.04)', borderColor: C.lineStrong }]}>
        {m.kind === 'image' ? <Image source={{ uri: fileUrl(m.attachment) }} style={{ width: 200, height: 200, borderRadius: 6, marginBottom: 4 }} /> : null}
        {m.kind === 'location' && m.meta ? (
          <TouchableOpacity onPress={() => Linking.openURL(`https://www.google.com/maps?q=${m.meta.lat},${m.meta.lng}`)}>
            <Text style={{ color: C.neon }}>📍 {m.body} (buka peta)</Text>
          </TouchableOpacity>
        ) : m.body ? <Text style={{ color: '#fff', fontSize: 15 }}>{m.body}</Text> : null}
        <Text style={{ color: C.muted, fontSize: 10, alignSelf: 'flex-end', marginTop: 2 }}>{fmtTime(m.created_at)}{mine && m.read_at ? ' ✓✓' : ''}</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['bottom']}>
      <GridBg />
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: C.lineStrong, backgroundColor: 'rgba(2,8,14,0.95)' }}>
        <View style={{ flex: 1 }}><H numberOfLines={1}>{title}</H><T muted style={{ fontSize: 12 }} numberOfLines={1}>{subtitle}</T></View>
        <TouchableOpacity onPress={() => call('audio')} style={{ padding: 8 }}><Text style={{ fontSize: 22 }}>📞</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => call('video')} style={{ padding: 8 }}><Text style={{ fontSize: 22 }}>📹</Text></TouchableOpacity>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <FlatList ref={listRef} data={msgs} keyExtractor={(m) => String(m.id)} renderItem={renderItem} contentContainerStyle={{ padding: 12 }}
          ListEmptyComponent={<Empty icon="💬" text="Belum ada pesan. Sapa client 👋" />} />
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 8, gap: 6, borderTopWidth: 1, borderTopColor: C.lineStrong }}>
          <TouchableOpacity onPress={sendPhoto} style={{ padding: 6 }}><Text style={{ fontSize: 20 }}>🖼️</Text></TouchableOpacity>
          <TouchableOpacity onPress={sendLocation} style={{ padding: 6 }}><Text style={{ fontSize: 20 }}>📍</Text></TouchableOpacity>
          <TextInput value={text} onChangeText={setText} placeholder="Tulis pesan..." placeholderTextColor="#3f6a7d" onSubmitEditing={sendText}
            style={{ flex: 1, minWidth: 0, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 8, color: "#fff", paddingHorizontal: 12, paddingVertical: 9 }} />
          <TouchableOpacity onPress={sendText} style={[{ backgroundColor: C.neon, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10 }, glow(C.neon, 6, 0.8)]}>
            <Text style={{ fontFamily: F.tech, color: '#001018' }}>KIRIM</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
