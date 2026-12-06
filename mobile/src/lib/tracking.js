// Live tracking: kirim GPS ke server setiap personel bergerak ≥ 5 meter.
// Berjalan juga di latar belakang (foreground service Android / background location iOS).
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const TRACKING_TASK = 'siagaevent-live-tracking';
export const DISTANCE_INTERVAL_M = 5;

async function send(loc) {
  const token = await SecureStore.getItemAsync('se_token');
  const server = await AsyncStorage.getItem('se_server');
  if (!token || !server) return;
  const c = loc.coords;
  await fetch(server + '/api/portal/location', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ lat: c.latitude, lng: c.longitude, accuracy: c.accuracy, speed: c.speed, heading: c.heading }),
  }).catch(() => {});
}

// Task latar belakang (harus didefinisikan di level modul — diimpor dari index.js)
TaskManager.defineTask(TRACKING_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const { locations } = data;
  if (locations && locations.length) await send(locations[locations.length - 1]);
});

let foregroundSub = null;

/** Nyalakan tracking. Mengembalikan mode: 'background' | 'foreground' */
export async function startTracking() {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') throw new Error('Izin lokasi ditolak');
  let bg = { status: 'denied' };
  try { bg = await Location.requestBackgroundPermissionsAsync(); } catch { /* Expo Go tidak mendukung */ }

  if (bg.status === 'granted') {
    const running = await Location.hasStartedLocationUpdatesAsync(TRACKING_TASK).catch(() => false);
    if (!running) {
      await Location.startLocationUpdatesAsync(TRACKING_TASK, {
        accuracy: Location.Accuracy.BestForNavigation,
        distanceInterval: DISTANCE_INTERVAL_M,   // kirim tiap bergerak 5 m
        timeInterval: 3000,
        deferredUpdatesDistance: 0,
        pausesUpdatesAutomatically: false,
        activityType: Location.ActivityType.OtherNavigation,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'SiagaEvent — Live tracking aktif',
          notificationBody: 'Lokasi Anda dikirim ke pusat kendali selama bertugas.',
          notificationColor: '#00e5ff',
          killServiceOnDestroy: false,
        },
      });
    }
    return 'background';
  }
  // fallback: hanya saat aplikasi terbuka
  foregroundSub = await Location.watchPositionAsync(
    { accuracy: Location.Accuracy.BestForNavigation, distanceInterval: DISTANCE_INTERVAL_M, timeInterval: 3000 },
    (loc) => send(loc));
  return 'foreground';
}

export async function stopTracking() {
  if (foregroundSub) { foregroundSub.remove(); foregroundSub = null; }
  const running = await Location.hasStartedLocationUpdatesAsync(TRACKING_TASK).catch(() => false);
  if (running) await Location.stopLocationUpdatesAsync(TRACKING_TASK);
}

export async function isTracking() {
  if (foregroundSub) return true;
  return Location.hasStartedLocationUpdatesAsync(TRACKING_TASK).catch(() => false);
}

/** Posisi saat ini (untuk presensi, laporan, panic, scan QR) */
export async function currentPosition() {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') throw new Error('Izin lokasi diperlukan');
  const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
}
