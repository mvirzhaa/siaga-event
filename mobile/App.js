import React, { useEffect, useRef } from 'react';
import { Text, View } from 'react-native';
import { NavigationContainer, DarkTheme, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts, Orbitron_700Bold, Orbitron_800ExtraBold } from '@expo-google-fonts/orbitron';
import { Rajdhani_600SemiBold, Rajdhani_700Bold } from '@expo-google-fonts/rajdhani';

import { SessionProvider, useSession } from './src/lib/session';
import { Loading } from './src/components/ui';
import { C, F } from './src/theme';
import LoginScreen from './src/screens/LoginScreen';
import DutyMapScreen from './src/screens/DutyMapScreen';
import ReportScreen from './src/screens/ReportScreen';
import TasksScreen from './src/screens/TasksScreen';
import AttendanceScreen from './src/screens/AttendanceScreen';
import ScanQRScreen from './src/screens/ScanQRScreen';
import OffersScreen, { OfferDetailScreen } from './src/screens/OffersScreen';
import NearbyScreen, { NearbyDetailScreen } from './src/screens/NearbyScreen';
import ChatListScreen, { ChatRoomScreen } from './src/screens/ChatScreens';
import CallScreen from './src/screens/CallScreen';
import ProfileScreen from './src/screens/ProfileScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const navRef = createNavigationContainerRef();

const navTheme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: C.bg, card: '#02080e', text: '#fff', border: C.lineStrong, primary: C.neon } };

const tabIcon = (icon) => ({ focused }) => (
  <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.55, textShadowColor: C.neon, textShadowRadius: focused ? 10 : 0 }}>{icon}</Text>
);
const tabOptions = {
  headerShown: false,
  tabBarActiveTintColor: C.neon,
  tabBarInactiveTintColor: C.muted,
  tabBarLabelStyle: { fontFamily: F.tech, fontSize: 12, letterSpacing: 0.5 },
  tabBarStyle: { backgroundColor: '#02080e', borderTopColor: C.neon, borderTopWidth: 1, height: 64, paddingBottom: 8, paddingTop: 6,
    shadowColor: C.neon, shadowOpacity: 0.6, shadowRadius: 8, elevation: 12 },
};

/** Mode ON DUTY: halaman khusus event yang sedang dijalani */
function DutyTabs() {
  return (
    <Tab.Navigator screenOptions={tabOptions}>
      <Tab.Screen name="Peta" component={DutyMapScreen} options={{ tabBarIcon: tabIcon('🗺️') }} />
      <Tab.Screen name="Lapor" component={ReportScreen} options={{ tabBarIcon: tabIcon('📝') }} />
      <Tab.Screen name="Tugas" component={TasksScreen} options={{ tabBarIcon: tabIcon('🎯') }} />
      <Tab.Screen name="Presensi" component={AttendanceScreen} options={{ tabBarIcon: tabIcon('🕘') }} />
      <Tab.Screen name="Chat" component={ChatListScreen} options={{ tabBarIcon: tabIcon('💬') }} />
    </Tab.Navigator>
  );
}

/** Mode tidak bertugas: tawaran, event terdekat, chat, profil */
function HomeTabs() {
  return (
    <Tab.Navigator screenOptions={tabOptions}>
      <Tab.Screen name="Tawaran" component={OffersScreen} options={{ tabBarIcon: tabIcon('📨') }} />
      <Tab.Screen name="Terdekat" component={NearbyScreen} options={{ tabBarIcon: tabIcon('🛰️') }} />
      <Tab.Screen name="Chat" component={ChatListScreen} options={{ tabBarIcon: tabIcon('💬') }} />
      <Tab.Screen name="Profil" component={ProfileScreen} options={{ tabBarIcon: tabIcon('🪪') }} />
    </Tab.Navigator>
  );
}

const stackHeader = {
  headerStyle: { backgroundColor: '#02080e' },
  headerTintColor: C.neon,
  headerTitleStyle: { fontFamily: F.display, fontSize: 14, color: '#fff' },
  contentStyle: { backgroundColor: C.bg },
};

function Root() {
  const { ready, user, duty, incomingCall } = useSession();
  const lastCall = useRef(null);

  // panggilan masuk → buka layar panggilan dari mana pun
  useEffect(() => {
    if (incomingCall && incomingCall.call_id !== lastCall.current && navRef.isReady()) {
      lastCall.current = incomingCall.call_id;
      navRef.navigate('Call', { incoming: incomingCall, hireId: incomingCall.hire_id, media: incomingCall.media, name: incomingCall.from.name });
    }
  }, [incomingCall]);

  if (!ready) return <Loading />;
  const onDuty = duty && duty.on_duty;
  return (
    <NavigationContainer theme={navTheme} ref={navRef}>
      <Stack.Navigator screenOptions={stackHeader}>
        {!user ? (
          <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
        ) : (
          <>
            {onDuty
              ? <Stack.Screen name="Duty" component={DutyTabs} options={{ headerShown: false }} />
              : <Stack.Screen name="Home" component={HomeTabs} options={{ headerShown: false }} />}
            <Stack.Screen name="ScanQR" component={ScanQRScreen} options={{ headerShown: false, presentation: 'fullScreenModal' }} />
            <Stack.Screen name="OfferDetail" component={OfferDetailScreen} options={{ title: 'Detail Tawaran' }} />
            <Stack.Screen name="NearbyDetail" component={NearbyDetailScreen} options={{ title: 'Detail Event' }} />
            <Stack.Screen name="ChatRoom" component={ChatRoomScreen} options={{ title: 'Chat' }} />
            <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profil' }} />
            <Stack.Screen name="Call" component={CallScreen} options={{ headerShown: false, presentation: 'fullScreenModal', gestureEnabled: false }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({ Orbitron_700Bold, Orbitron_800ExtraBold, Rajdhani_600SemiBold, Rajdhani_700Bold });
  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SessionProvider>
        <Root />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
