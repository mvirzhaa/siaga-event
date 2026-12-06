// Komponen UI bergaya neon (garis menyala, sudut 4–8 px)
import React from 'react';
import { View, Text, TouchableOpacity, TextInput, ActivityIndicator, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, Pattern, Path, Rect } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C, R, F, glow, textGlow } from '../theme';

/** Latar grid neon */
export function GridBg() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient colors={['#04203a', C.bg, C.bg]} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <Pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <Path d="M40 0H0V40" fill="none" stroke="rgba(0,229,255,0.07)" strokeWidth="1" />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#grid)" />
      </Svg>
    </View>
  );
}

export function Screen({ children, scroll = true, refreshing, onRefresh, edges = ['top'], contentStyle }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={edges}>
      <GridBg />
      {scroll ? (
        <ScrollView contentContainerStyle={[{ padding: 16, paddingBottom: 40 }, contentStyle]} keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.neon} colors={[C.neon]} progressBackgroundColor={C.panel} /> : undefined}>
          {children}
        </ScrollView>
      ) : children}
    </SafeAreaView>
  );
}

export function Card({ children, style, color = C.neon, onPress }) {
  const Wrap = onPress ? TouchableOpacity : View;
  return (
    <Wrap onPress={onPress} activeOpacity={0.85} style={[s.card, { borderColor: color + '88' }, glow(color, 6, 0.35), style]}>
      <LinearGradient colors={['rgba(10,30,48,0.92)', 'rgba(3,10,18,0.95)']} style={[StyleSheet.absoluteFill, { borderRadius: R.lg }]} />
      <View style={[s.cardTopLine, { backgroundColor: color }]} />
      {children}
    </Wrap>
  );
}

export function Title({ children, style, size = 20 }) {
  return <Text style={[{ fontFamily: F.display, fontSize: size, color: '#fff', letterSpacing: 1.5, textTransform: 'uppercase' }, textGlow(), style]}>{children}</Text>;
}
export function H({ children, style, ...rest }) {
  return <Text {...rest} style={[{ fontFamily: F.tech, fontSize: 19, color: '#eaffff', letterSpacing: 0.5 }, style]}>{children}</Text>;
}
export function T({ children, style, muted, numberOfLines }) {
  return <Text numberOfLines={numberOfLines} style={[{ color: muted ? C.muted : C.text, fontSize: 14, lineHeight: 20 }, style]}>{children}</Text>;
}
export function Label({ children, style }) {
  return <Text style={[{ fontFamily: F.tech, fontSize: 13, color: C.neon, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 6 }, style]}>{children}</Text>;
}

export function Button({ title, onPress, variant = 'outline', color = C.neon, disabled, loading, style, icon, small }) {
  const filled = variant === 'solid';
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled || loading} activeOpacity={0.8}
      style={[s.btn, small && s.btnSm, { borderColor: color, backgroundColor: filled ? color : color + '14', opacity: disabled ? 0.45 : 1 }, glow(color, filled ? 8 : 5, filled ? 0.8 : 0.45), style]}>
      {loading ? <ActivityIndicator color={filled ? '#001018' : color} /> : (
        <Text style={{ fontFamily: F.tech, fontSize: small ? 13 : 16, letterSpacing: 1.5, textTransform: 'uppercase', color: filled ? '#001018' : color }}>
          {icon ? icon + '  ' : ''}{title}
        </Text>
      )}
    </TouchableOpacity>
  );
}

export function Input({ label, style, multiline, ...props }) {
  return (
    <View style={{ marginBottom: 14 }}>
      {label ? <Label>{label}</Label> : null}
      <TextInput placeholderTextColor="#3f6a7d" multiline={multiline} {...props}
        style={[s.input, multiline && { minHeight: 90, textAlignVertical: 'top' }, style]} />
    </View>
  );
}

export function Badge({ text, color = C.neon, style }) {
  return (
    <View style={[{ borderWidth: 1, borderColor: color, backgroundColor: color + '18', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2, alignSelf: 'flex-start' }, style]}>
      <Text style={{ fontFamily: F.tech, color, fontSize: 12, letterSpacing: 0.5 }}>{text}</Text>
    </View>
  );
}

export function Chip({ text, active, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} style={[s.chip, active && { backgroundColor: C.neon + '26', borderColor: C.neon }, active && glow(C.neon, 6, 0.6)]}>
      <Text style={{ color: active ? '#fff' : '#a9cfdc', fontFamily: F.tech, fontSize: 14 }}>{text}</Text>
    </TouchableOpacity>
  );
}

export const Row = ({ children, style }) => <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8 }, style]}>{children}</View>;
export const Gap = ({ h = 12 }) => <View style={{ height: h }} />;
export const Divider = () => <View style={{ height: 1, backgroundColor: C.line, marginVertical: 10 }} />;

export function Empty({ icon = '📭', text }) {
  return (
    <View style={{ alignItems: 'center', padding: 36 }}>
      <Text style={[{ fontSize: 42 }, textGlow()]}>{icon}</Text>
      <T muted style={{ textAlign: 'center', marginTop: 8 }}>{text}</T>
    </View>
  );
}

export function Loading() {
  return <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><GridBg /><ActivityIndicator size="large" color={C.neon} /></View>;
}

export function KV({ k, v }) {
  return (
    <View style={{ flexDirection: 'row', paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <T muted style={{ width: 120 }}>{k}</T><T style={{ flex: 1, fontWeight: '600' }}>{v}</T>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: R.lg, padding: 14, marginBottom: 12, overflow: 'visible', backgroundColor: C.panel },
  cardTopLine: { position: 'absolute', top: -1, left: R.lg, right: R.lg, height: 1, borderRadius: R.sm, opacity: 0.9 },
  btn: { borderWidth: 1, borderRadius: R.md, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnSm: { paddingVertical: 7, paddingHorizontal: 11 },
  input: { borderWidth: 1, borderColor: 'rgba(0,229,255,0.35)', borderRadius: R.md, backgroundColor: 'rgba(0,12,22,0.9)', color: C.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  chip: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, marginRight: 8 },
});
