import React, { useEffect, useState } from 'react';
import { View, Text, KeyboardAvoidingView, Platform, Alert, TouchableOpacity } from 'react-native';
import { Screen, Card, Title, Input, Button, T, Gap } from '../components/ui';
import { C, F, textGlow, glow } from '../theme';
import { getServer, setServer } from '../lib/api';
import { useSession } from '../lib/session';

export default function LoginScreen() {
  const { login } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [server, setSrv] = useState(getServer() || '');
  const [showServer, setShowServer] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSrv(getServer() || ''); }, []);

  const submit = async () => {
    if (!email || !password) return Alert.alert('Lengkapi data', 'Email dan password wajib diisi');
    setBusy(true);
    try {
      await setServer(server.trim());
      await login(email.trim(), password);
    } catch (e) { Alert.alert('Gagal masuk', e.message); }
    finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        <View style={{ alignItems: 'center', marginBottom: 28 }}>
          <View style={[{ width: 84, height: 84, borderRadius: 42, borderWidth: 2, borderColor: C.neon, alignItems: 'center', justifyContent: 'center', backgroundColor: '#001520' }, glow(C.neon, 8, 0.9)]}>
            <Text style={{ fontSize: 38 }}>🛡️</Text>
          </View>
          <Gap h={16} />
          <Title size={26}>SiagaEvent</Title>
          <Text style={{ fontFamily: F.tech, color: C.neon, letterSpacing: 5, fontSize: 12, marginTop: 4 }}>APLIKASI PERSONEL</Text>
        </View>
        <Card>
          <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="nama@siagaevent.id" />
          <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="••••••" />
          {showServer ? <Input label="Alamat server" value={server} onChangeText={setSrv} autoCapitalize="none" placeholder="http://192.168.1.10:3000" /> : null}
          <Button title="Masuk" variant="solid" onPress={submit} loading={busy} />
          <TouchableOpacity onPress={() => setShowServer((x) => !x)} style={{ marginTop: 14, alignItems: 'center' }}>
            <T muted style={{ fontSize: 12 }}>⚙ Server: {server || '-'}</T>
          </TouchableOpacity>
        </Card>
        <T muted style={{ textAlign: 'center', fontSize: 12 }}>Akun personel dibuat oleh admin SiagaEvent.{'\n'}Demo: security01@siagaevent.id / personel123</T>
        <Text style={[{ textAlign: 'center', color: C.neon, opacity: 0.25, marginTop: 30, fontFamily: F.display, fontSize: 10, letterSpacing: 4 }, textGlow()]}>— ON DUTY · STAY ALERT —</Text>
      </Screen>
    </KeyboardAvoidingView>
  );
}
