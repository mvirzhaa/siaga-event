// Pengganti react-native-webview KHUSUS pratinjau web (screenshot): <iframe srcdoc> + jembatan postMessage.
import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

let seq = 0;
export const WebView = forwardRef(function WebView({ source, onMessage, style }, ref) {
  const frame = useRef(null);
  const id = useRef('wv' + (++seq)).current;
  useImperativeHandle(ref, () => ({
    injectJavaScript: (code) => { try { frame.current.contentWindow.eval(code); } catch (e) { /* belum siap */ } },
  }));
  useEffect(() => {
    const h = (e) => { if (e.data && e.data.__rnwv === id && onMessage) onMessage({ nativeEvent: { data: e.data.d } }); };
    window.addEventListener('message', h);
    return () => window.removeEventListener('message', h);
  }, [id, onMessage]);
  const bridge = `<script>window.ReactNativeWebView={postMessage:function(d){parent.postMessage({__rnwv:${JSON.stringify(id)},d:d},'*')}}</script>`;
  const html = (source.html || '').replace('<head>', '<head>' + bridge);
  return <iframe ref={frame} srcDoc={html} title="map" style={{ border: 0, width: '100%', height: '100%', flex: 1, background: '#01050a', ...(Array.isArray(style) ? Object.assign({}, ...style) : style) }} />;
});
export default WebView;
