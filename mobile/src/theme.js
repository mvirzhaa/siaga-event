// Tema "Neon Grid" — dasar hitam, garis biru menyala, sudut membulat 4–8 px
import { Platform } from 'react-native';

export const C = {
  bg: '#02050a',
  bg2: '#050b14',
  panel: '#06101c',
  panel2: '#0a1828',
  line: 'rgba(0,229,255,0.18)',
  lineStrong: 'rgba(0,229,255,0.5)',
  neon: '#00e5ff',
  neon2: '#36f1ff',
  neonSoft: 'rgba(0,229,255,0.12)',
  text: '#dff9ff',
  muted: '#6f93a6',
  amber: '#ffb020',
  red: '#ff3b5c',
  green: '#22f5a0',
  blue: '#3b9dff',
};

export const R = { sm: 4, md: 6, lg: 8 }; // radius sudut 4–8 px

export const F = {
  display: 'Orbitron_700Bold',
  displayHeavy: 'Orbitron_800ExtraBold',
  tech: 'Rajdhani_700Bold',
  techMed: 'Rajdhani_600SemiBold',
};

/** Efek cahaya neon (feather 4–8 px). iOS memakai shadow, Android elevation + border. */
export const glow = (color = C.neon, radius = 6, opacity = 0.75) => Platform.select({
  ios: { shadowColor: color, shadowOpacity: opacity, shadowRadius: radius, shadowOffset: { width: 0, height: 0 } },
  android: { elevation: Math.round(radius / 2), shadowColor: color },
  default: { boxShadow: `0 0 ${radius}px ${color}` },
});

export const textGlow = (color = C.neon) => ({ textShadowColor: color, textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 } });

/** Gaya peta gelap untuk Google Maps (Android) */
export const darkMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#030a12' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#4d8fa3' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#01050a' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#0b3a4a' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#05121c' }] },
  { featureType: 'poi', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#041a1a' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#0a2230' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#00e5ff' }, { lightness: -60 }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#0d3346' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#00e5ff' }, { lightness: -40 }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#001826' }] },
];

export const INCIDENT_FALLBACK = [
  { code: 'keributan', name: 'Keributan / Perkelahian', icon: '🥊' },
  { code: 'medis', name: 'Kondisi Medis', icon: '🚑' },
  { code: 'lainnya', name: 'Lainnya', icon: '📝' },
];
