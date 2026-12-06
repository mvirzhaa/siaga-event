// Konfigurasi Metro. Alias di bawah HANYA berlaku untuk platform "web" (pratinjau/screenshot);
// build Android/iOS memakai modul native asli.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
const WEB_ALIAS = {
  'react-native-webview': path.resolve(__dirname, 'web-preview/webview.js'),
  'react-native-webrtc': path.resolve(__dirname, 'web-preview/empty.js'),
  'expo-secure-store': path.resolve(__dirname, 'web-preview/secure-store.js'),
};
const original = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && WEB_ALIAS[moduleName]) return { type: 'sourceFile', filePath: WEB_ALIAS[moduleName] };
  return original ? original(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};
module.exports = config;
