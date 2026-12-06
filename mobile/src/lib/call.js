// Panggilan suara / video via internet (WebRTC). Butuh development build (expo prebuild / EAS),
// tidak berjalan di Expo Go — di Expo Go modul ini mengembalikan available=false.
import { api } from './api';

let WebRTC = null;
try { WebRTC = require('react-native-webrtc'); } catch { WebRTC = null; }

export const callAvailable = () => !!(WebRTC && WebRTC.RTCPeerConnection && WebRTC.mediaDevices);
export const RTCView = WebRTC ? WebRTC.RTCView : null;

let iceCache = null;
async function iceServers() {
  if (!iceCache) iceCache = (await api('/chat/ice')).iceServers;
  return iceCache;
}

/**
 * Satu sesi panggilan. role 'caller' atau 'callee'.
 * Signaling: socket 'call:signal' {call_id, data:{type:'offer'|'answer'|'candidate'}}
 */
export class CallSession {
  constructor({ socket, media, onRemoteStream, onState }) {
    this.socket = socket; this.media = media;
    this.onRemoteStream = onRemoteStream; this.onState = onState || (() => {});
    this.pc = null; this.local = null; this.callId = null; this.pending = [];
  }

  async getLocal() {
    this.local = await WebRTC.mediaDevices.getUserMedia({
      audio: true, video: this.media === 'video' ? { facingMode: 'user', width: 1280, height: 720, frameRate: 30 } : false,
    });
    return this.local;
  }

  async createPC() {
    const pc = new WebRTC.RTCPeerConnection({ iceServers: await iceServers() });
    pc.addEventListener('icecandidate', (e) => {
      if (e.candidate) this.socket.emit('call:signal', { call_id: this.callId, data: { type: 'candidate', candidate: e.candidate } });
    });
    pc.addEventListener('track', (e) => { if (e.streams && e.streams[0]) this.onRemoteStream(e.streams[0]); });
    pc.addEventListener('connectionstatechange', () => this.onState(pc.connectionState));
    this.local.getTracks().forEach((t) => pc.addTrack(t, this.local));
    this.pc = pc;
    for (const d of this.pending.splice(0)) await this.handleSignal(d);
    return pc;
  }

  /** Penelepon: kirim undangan lewat socket */
  invite(hireId) {
    return new Promise((resolve, reject) => {
      this.socket.emit('call:invite', { hire_id: hireId, media: this.media }, (r) => {
        if (r.error) return reject(new Error(r.error));
        this.callId = r.call_id;
        if (r.offline) return reject(new Error('Client sedang offline — tercatat sebagai panggilan tak terjawab'));
        resolve(r.call_id);
      });
    });
  }

  /** Penelepon: lawan sudah mengangkat → buat offer */
  async onAccepted() {
    await this.createPC();
    const offer = await this.pc.createOffer({});
    await this.pc.setLocalDescription(offer);
    this.socket.emit('call:signal', { call_id: this.callId, data: { type: 'offer', sdp: offer } });
  }

  /** Penerima: angkat panggilan */
  async accept(callId) {
    this.callId = callId;
    await this.getLocal();
    await this.createPC();
    this.socket.emit('call:accept', { call_id: callId });
  }

  async handleSignal(data) {
    if (!this.pc) { this.pending.push(data); return; }
    if (data.type === 'offer') {
      await this.pc.setRemoteDescription(new WebRTC.RTCSessionDescription(data.sdp));
      const ans = await this.pc.createAnswer();
      await this.pc.setLocalDescription(ans);
      this.socket.emit('call:signal', { call_id: this.callId, data: { type: 'answer', sdp: ans } });
    } else if (data.type === 'answer') {
      await this.pc.setRemoteDescription(new WebRTC.RTCSessionDescription(data.sdp));
    } else if (data.type === 'candidate') {
      try { await this.pc.addIceCandidate(new WebRTC.RTCIceCandidate(data.candidate)); } catch { /* abaikan */ }
    }
  }

  toggle(kind) {
    const tr = this.local && this.local.getTracks().find((t) => t.kind === kind);
    if (!tr) return false;
    tr.enabled = !tr.enabled;
    return tr.enabled;
  }

  switchCamera() {
    const v = this.local && this.local.getVideoTracks()[0];
    if (v && v._switchCamera) v._switchCamera();
  }

  end(sendEnd = true) {
    if (sendEnd && this.callId) this.socket.emit('call:end', { call_id: this.callId });
    try { this.pc && this.pc.close(); } catch { /* */ }
    try { this.local && this.local.getTracks().forEach((t) => t.stop()); } catch { /* */ }
    this.pc = null; this.local = null;
  }
}
