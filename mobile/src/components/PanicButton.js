// Tombol panic: tahan 2 detik untuk mengirim sinyal darurat (mencegah tertekan tak sengaja)
import React, { useRef, useState } from 'react';
import { Pressable, Text, View, Animated, Vibration, Alert, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import { C, F, glow } from '../theme';
import { api } from '../lib/api';
import { currentPosition } from '../lib/tracking';

const HOLD_MS = 2000;

export default function PanicButton({ onSent, active }) {
  const progress = useRef(new Animated.Value(0)).current;
  const timer = useRef(null);
  const [sending, setSending] = useState(false);

  const start = () => {
    if (sending) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    Animated.timing(progress, { toValue: 1, duration: HOLD_MS, useNativeDriver: false }).start();
    timer.current = setTimeout(send, HOLD_MS);
  };
  const cancel = () => {
    clearTimeout(timer.current);
    Animated.timing(progress, { toValue: 0, duration: 200, useNativeDriver: false }).start();
  };
  const send = async () => {
    setSending(true);
    Vibration.vibrate([0, 500, 150, 500]);
    try {
      let pos = {};
      try { pos = await currentPosition(); } catch { /* tetap kirim tanpa GPS */ }
      await api('/portal/panic', { body: { lat: pos.lat, lng: pos.lng, note: 'Panic button dari aplikasi mobile' } });
      Alert.alert('🚨 Sinyal darurat terkirim', 'Client & admin sudah menerima lokasi Anda. Tetap di tempat aman bila memungkinkan.');
      onSent && onSent();
    } catch (e) { Alert.alert('Gagal mengirim', e.message); }
    finally { setSending(false); progress.setValue(0); }
  };

  const ring = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <Pressable onPressIn={start} onPressOut={cancel} style={[s.btn, glow(C.red, 8, 0.9), active && { borderColor: '#fff' }]}>
      <Animated.View style={[s.fill, { height: ring }]} />
      <Text style={{ fontSize: 26 }}>🚨</Text>
      <Text style={s.lbl}>{sending ? 'MENGIRIM' : active ? 'AKTIF' : 'PANIC'}</Text>
      <View style={s.hint}><Text style={s.hintT}>tahan 2 dtk</Text></View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  btn: { width: 84, height: 84, borderRadius: 42, borderWidth: 2, borderColor: C.red, backgroundColor: 'rgba(60,0,12,0.92)', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  fill: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(255,59,92,0.55)' },
  lbl: { fontFamily: F.display, color: '#fff', fontSize: 10, letterSpacing: 1.5 },
  hint: { position: 'absolute', bottom: 6 },
  hintT: { color: '#ffc2cd', fontSize: 8 },
});
