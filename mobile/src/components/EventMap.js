// Peta event berbasis Leaflet + OpenStreetMap di dalam WebView (tanpa Google Maps API key).
// Menampilkan pin, zona, rute beranimasi (mengalir asal → tujuan), CCTV, perintah, radius presensi & posisi saya.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Location from 'expo-location';
import { LEAFLET_JS, LEAFLET_CSS } from '../vendor/leaflet-assets';
import { C } from '../theme';

const PIN_ICONS = { pos_keamanan: '🛡️', pos_tenant: '🏪', pos_medis: '⛑️', pintu_masuk: '🚪', pintu_keluar: '🏃', panggung: '🎤',
  parkir: '🅿️', titik_kumpul: '📢', kebersihan: '🧹', toilet: '🚻', lainnya: '📍' };
export const pinIcon = (cat) => PIN_ICONS[cat] || '📍';

const html = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>${LEAFLET_CSS}
html,body,#map{margin:0;height:100%;background:#01050a}
.leaflet-top{top:var(--top,0px)}.leaflet-bottom{bottom:var(--bottom,0px)}
.tiles-neon{filter:invert(1) hue-rotate(185deg) brightness(.82) contrast(1.15) saturate(.55)}
.leaflet-container{font-family:-apple-system,Roboto,sans-serif}
.leaflet-bar a,.leaflet-control-layers{background:#04101b!important;color:#00e5ff!important;border-color:rgba(0,229,255,.45)!important}
.leaflet-bar{border:1px solid rgba(0,229,255,.45)!important;border-radius:8px!important;box-shadow:0 0 8px rgba(0,229,255,.5)!important}
.leaflet-control-layers{border-radius:8px!important;box-shadow:0 0 8px rgba(0,229,255,.5)!important;color:#dff9ff!important}
.leaflet-control-layers-toggle{background-image:none!important;display:flex!important;align-items:center;justify-content:center;font-size:20px}
.leaflet-control-layers-toggle:after{content:'🗺️'}
.leaflet-control-attribution{background:rgba(0,6,12,.7)!important;color:#4d7a8d!important;font-size:9px}
.leaflet-control-attribution a{color:#6fb6c9!important}
.leaflet-popup-content-wrapper,.leaflet-popup-tip{background:#05121f;color:#dff9ff;border:1px solid #00e5ff;box-shadow:0 0 8px rgba(0,229,255,.6)}
.leaflet-tooltip{background:#05121f;color:#eaffff;border:1px solid #00e5ff}
.pin{width:32px;height:32px;border-radius:50%;border:2px solid var(--c);background:#020a12;display:grid;place-items:center;font-size:16px;box-shadow:0 0 6px var(--c),0 0 12px var(--c)}
.pin.mine{width:40px;height:40px;font-size:20px;border-color:#22f5a0;box-shadow:0 0 8px #22f5a0,0 0 18px #22f5a0;animation:pulse 1.6s infinite}
.cctv{width:30px;height:30px;border-radius:8px;border:2px solid #00e5ff;background:#000;display:grid;place-items:center;font-size:15px;box-shadow:0 0 8px #00e5ff}
.center{width:14px;height:14px;border-radius:50%;border:2px solid #00e5ff;background:#000;box-shadow:0 0 8px #00e5ff}
.me{width:18px;height:18px;border-radius:50%;background:#00e5ff;border:3px solid #fff;box-shadow:0 0 0 6px rgba(0,229,255,.25),0 0 14px #00e5ff}
.target{font-size:28px;filter:drop-shadow(0 0 6px #ff3b5c)}
.glow path{filter:drop-shadow(0 0 4px rgba(0,229,255,.6))}
path.flow{stroke-dasharray:10 18;animation:flow var(--spd,1.2s) linear infinite}
@keyframes flow{to{stroke-dashoffset:-28}}
@keyframes pulse{50%{transform:scale(1.12)}}
</style></head><body><div id="map"></div>
<script>${LEAFLET_JS}</script>
<script>
var send=function(o){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(o))};
var OSM='https://tile.openstreetmap.org/{z}/{x}/{y}.png', ATTR='&copy; OpenStreetMap';
var base={'OSM Neon':L.tileLayer(OSM,{maxZoom:21,maxNativeZoom:19,attribution:ATTR,className:'tiles-neon'}),
  'OpenStreetMap':L.tileLayer(OSM,{maxZoom:21,maxNativeZoom:19,attribution:ATTR}),
  'Satelit':L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:21,maxNativeZoom:19,attribution:'Esri'})};
var map=L.map('map',{zoomControl:true,maxZoom:21,attributionControl:true}).setView([-6.6,106.8],17);
base['OSM Neon'].addTo(map);
L.control.layers(base,null,{position:'topright'}).addTo(map);
var errs=0;Object.keys(base).forEach(function(k){base[k].on('tileerror',function(){if(++errs===6)send({type:'tileerror'})})});
var g=L.featureGroup().addTo(map), dg=L.featureGroup().addTo(map), me=null, radius=null, fitted='';
var ICON=${JSON.stringify(PIN_ICONS)};
function ll(c){return [c[1],c[0]]}
function route(coords,color,speed,weight,group){
  var lat=coords.map(ll);
  L.polyline(lat,{color:color,weight:weight+8,opacity:.15,lineCap:'round',lineJoin:'round',interactive:false}).addTo(group);
  L.polyline(lat,{color:color,weight:weight,opacity:.95,lineCap:'round',lineJoin:'round',className:'glow'}).addTo(group);
  var f=L.polyline(lat,{color:'#ffffff',weight:Math.max(2,weight-2),opacity:.9,lineCap:'round',lineJoin:'round',className:'flow',interactive:false}).addTo(group);
  setTimeout(function(){var p=f.getElement();if(p)p.style.setProperty('--spd',Math.max(.3,speed/600)+'s')},0);
  L.circleMarker(lat[lat.length-1],{radius:7,color:color,weight:3,fillColor:'#000',fillOpacity:1}).addTo(group);
}
window.__update=function(d){
  document.documentElement.style.setProperty('--top',Math.max(0,(d.padTop||10)+(d.padTop>40?28:0))+'px');
  document.documentElement.style.setProperty('--bottom',Math.max(0,(d.padBottom||10)-60)+'px');
  g.clearLayers();dg.clearLayers();
  if(radius){map.removeLayer(radius);radius=null}
  if(d.radius)radius=L.circle([d.event.lat,d.event.lng],{radius:d.radius,color:'#00e5ff',weight:1.5,dashArray:'6 8',fillOpacity:.04,interactive:false}).addTo(map);
  d.features.forEach(function(f){
    var l;
    if(f.kind==='zone'){l=L.polygon(f.geometry.coordinates[0].map(ll),{color:f.color,weight:2.5,fillColor:f.color,fillOpacity:(f.props&&f.props.opacity)||.18,lineJoin:'round',className:'glow'}).addTo(g)}
    else if(f.kind==='route'){route(f.geometry.coordinates,f.color,(f.props&&f.props.speed)||600,Math.max(3,((f.props&&f.props.weight)||6)-1),g);return}
    else if(f.kind==='cctv'){l=L.marker(ll(f.geometry.coordinates),{icon:L.divIcon({className:'',iconSize:[30,30],iconAnchor:[15,15],html:'<div class="cctv">📹</div>'})}).addTo(g)}
    else{var mine=f.id===d.highlightId;l=L.marker(ll(f.geometry.coordinates),{zIndexOffset:mine?1000:0,icon:L.divIcon({className:'',iconSize:mine?[40,40]:[32,32],iconAnchor:mine?[20,20]:[16,16],
      html:'<div class="pin'+(mine?' mine':'')+'" style="--c:'+f.color+'">'+(ICON[f.category]||'📍')+'</div>'})}).addTo(g)}
    l.bindTooltip(f.name+(f.id===d.highlightId?' (Pos Anda)':''));
    l.on('click',function(){send({type:'feature',id:f.id})});
  });
  L.marker([d.event.lat,d.event.lng],{icon:L.divIcon({className:'',iconSize:[14,14],html:'<div class="center"></div>'})}).bindTooltip('Titik pusat event').addTo(g);
  if(d.dispatch){
    route(d.dispatch.route_geometry.coordinates,d.dispatch.color||'#ff3b5c',250,6,dg);
    L.marker([d.dispatch.target_lat,d.dispatch.target_lng],{zIndexOffset:2000,icon:L.divIcon({className:'',iconSize:[30,30],iconAnchor:[15,28],html:'<div class="target">🎯</div>'})})
      .bindTooltip('Tujuan: '+d.dispatch.target_label,{permanent:true,direction:'top',offset:[0,-24]}).addTo(dg);
  }
  var key=d.event.lat+','+d.features.length+','+(d.dispatch?d.dispatch.id:'');
  if(key!==fitted){fitted=key;var b=L.latLngBounds([[d.event.lat,d.event.lng]]);
    if(g.getLayers().length)b.extend(g.getBounds());if(dg.getLayers().length)b.extend(dg.getBounds());
    map.fitBounds(b.pad(.12),{maxZoom:19,paddingTopLeft:[10,d.padTop||10],paddingBottomRight:[10,d.padBottom||10]});}
};
window.__me=function(lat,lng,acc){
  if(!me){me=L.marker([lat,lng],{zIndexOffset:3000,icon:L.divIcon({className:'',iconSize:[18,18],html:'<div class="me"></div>'})}).bindTooltip('Posisi saya').addTo(map)}
  else me.setLatLng([lat,lng]);
};
window.__center=function(){if(me)map.setView(me.getLatLng(),19)};
send({type:'ready'});
</script></body></html>`;

export default function EventMap({ event, features = [], dispatch, highlightId, radius, style, onFeaturePress, showsUserLocation = true,
  padTop = 150, padBottom = 230 }) {
  const ref = useRef(null);
  const [ready, setReady] = useState(false);
  const [tileError, setTileError] = useState(false);
  const payload = useMemo(() => JSON.stringify({ event: { lat: event.lat, lng: event.lng }, features, dispatch: dispatch || null,
    highlightId: highlightId || null, radius: radius || null, padTop, padBottom }), [event.lat, event.lng, features, dispatch, highlightId, radius, padTop, padBottom]);

  useEffect(() => { if (ready && ref.current) ref.current.injectJavaScript(`window.__update(${payload});true;`); }, [ready, payload]);

  // titik biru posisi saya
  useEffect(() => {
    if (!ready || !showsUserLocation) return undefined;
    let sub = null;
    (async () => {
      const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
      if (!perm || perm.status !== 'granted') return;
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 3 }, (p) => {
        if (ref.current) ref.current.injectJavaScript(`window.__me(${p.coords.latitude},${p.coords.longitude},${p.coords.accuracy || 0});true;`);
      });
    })();
    return () => { if (sub) sub.remove(); };
  }, [ready, showsUserLocation]);

  const onMessage = (e) => {
    let m; try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.type === 'ready') setReady(true);
    if (m.type === 'tileerror') setTileError(true);
    if (m.type === 'feature' && onFeaturePress) { const f = features.find((x) => x.id === m.id); if (f) onFeaturePress(f); }
  };

  return (
    <View style={[{ flex: 1, backgroundColor: C.bg }, style]}>
      <WebView ref={ref} source={{ html, baseUrl: 'https://siagaevent.local/' }} originWhitelist={['*']} onMessage={onMessage}
        javaScriptEnabled domStorageEnabled setSupportMultipleWindows={false} style={{ flex: 1, backgroundColor: C.bg }}
        androidLayerType="hardware" bounces={false} scrollEnabled={false} applicationNameForUserAgent="SiagaEvent/1.0" />
      {tileError ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 8, right: 8, top: Math.max(8, padTop - 8), padding: 6, borderRadius: 6, backgroundColor: 'rgba(60,0,12,0.85)', borderWidth: 1, borderColor: C.red }}>
          <Text style={{ color: '#ffc2cd', fontSize: 11, textAlign: 'center' }}>Peta dasar OpenStreetMap gagal dimuat — periksa koneksi internet</Text>
        </View>
      ) : null}
    </View>
  );
}
