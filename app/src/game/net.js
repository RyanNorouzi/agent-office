// The direct lines to your friends' offices (WebRTC), one for each friend: everything on them is encrypted between the two computers. link.js tells when to call and passes on the first notes.
// Two friends who cannot reach each other directly see each other through the office of whoever made the floor: it passes on where they walk and the picture of the big screen.
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }], RATE = [8, 6, 4.5, 3.5, 3];   // million bits a second for the picture, by how many people get it from here
class Line {
  constructor(net, id) { this.net = net; this.id = id; this.pc = null; this.up = false; this.sending = null; this.shown = undefined; }
  signal(m) { office.room.signal({ ...m, id: this.id }); }
  make(s) {
    this.end(); const pc = this.pc = new RTCPeerConnection({ iceServers: ICE }); pc.s = s; pc.ontrack = e => { if (this.pc !== pc) return; this.rx = e.track; this.net.onVideo(this.id, new MediaStream([e.track])); }; pc.onconnectionstatechange = () => { if (this.pc !== pc) return; if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.lost(); }; return pc;
  }
  chan(c) {
    if (c.label === 'ctl') { this.ctl = c; c.onopen = () => { this.up = true; this.heard = Date.now(); this.signal({ k: 'up' }); this.net.share(); }; c.onmessage = e => { this.heard = Date.now(); if (e.data === '!') return this.lost(); if (e.data !== '.') office.room.got(this.id, e.data); }; c.onclose = () => { if (this.ctl === c) this.lost(); }; }
    else if (c.label === 'pos') { this.pos = c; c.onmessage = e => { try { this.net.moved(this.id, JSON.parse(e.data)); } catch { } }; }
    else if (c.label === 'bin') { this.bin = c; c.binaryType = 'arraybuffer'; c.bufferedAmountLowThreshold = 1e6; c.onmessage = e => { if (e.data.byteLength < 5) return; this.heard = Date.now(); office.room.chunk(this.id, new DataView(e.data).getUint32(0), new Uint8Array(e.data, 4).slice()); }; }
  }
  // the picture of the big screen travels in this slot, in either direction, so nothing has to be agreed again when it changes
  slot(pc, t) { t.direction = 'sendrecv'; try { const all = RTCRtpReceiver.getCapabilities('video').codecs, want = all.filter(c => /H264/i.test(c.mimeType) && /packetization-mode=1/.test(c.sdpFmtpLine || '') && /profile-level-id=(42e0|640c|6400)/i.test(c.sdpFmtpLine || '')).slice(0, 2); t.setCodecPreferences([...want, ...all.filter(c => /VP8|rtx/i.test(c.mimeType)).slice(0, 2)]); } catch (e) { console.warn('codecs', e.message); } this.tx = t.sender; this.shown = undefined; this.net.share(); }
  async show(track, rate) {
    const tx = this.tx, k = track ? track.id + rate : ''; if (!tx || this.shown === k) return; this.shown = k; try { await tx.replaceTrack(track); if (track) { const p = tx.getParameters(); if (p.encodings?.[0]) { p.encodings[0].maxBitrate = rate * 1e6; p.encodings[0].maxFramerate = 30; p.degradationPreference = 'balanced'; await tx.setParameters(p); } } } catch (e) { console.warn('picture for a friend:', e.message); }
  }
  async ready(pc) { if (pc.iceGatheringState !== 'complete') await new Promise(ok => { const t = setTimeout(ok, 3500); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }); }); return slim(pc.localDescription.sdp); }
  // bare: a line to somebody on your friends list, for a few words only
  async call(s, bare) { try { const pc = this.make(s); this.chan(pc.createDataChannel('ctl')); if (!bare) { this.chan(pc.createDataChannel('pos', { ordered: false, maxRetransmits: 0 })); this.chan(pc.createDataChannel('bin')); this.slot(pc, pc.addTransceiver('video', { direction: 'sendrecv' })); } await pc.setLocalDescription(await pc.createOffer()); const sdp = await this.ready(pc); if (this.pc === pc) this.signal({ k: 'offer', s, sdp }); } catch (e) { console.error('call:', e.message); this.lost(); } }
  async offer({ s, sdp }) { try { const pc = this.make(s); pc.ondatachannel = e => { if (this.pc === pc) this.chan(e.channel); }; await pc.setRemoteDescription({ type: 'offer', sdp }); const t = pc.getTransceivers()[0]; if (t) this.slot(pc, t); await pc.setLocalDescription(await pc.createAnswer()); const a = await this.ready(pc); if (this.pc === pc) this.signal({ k: 'answer', s, sdp: a }); } catch (e) { console.error('answer:', e.message); this.lost(); } }
  async answer({ s, sdp }) { const pc = this.pc; if (!pc || pc.s !== s || pc.signalingState !== 'have-local-offer') return; try { await pc.setRemoteDescription({ type: 'answer', sdp }); } catch (e) { console.error('answer taken:', e.message); this.lost(); } }
  beat() { if (!this.up) return; if (Date.now() - this.heard > 15000) return this.lost(); try { this.ctl.send('.'); } catch { } }
  say(t) { if (this.ctl?.readyState === 'open') this.ctl.send(t); }
  lost() { const was = this.up; this.end(); if (was) { this.signal({ k: 'down' }); this.net.onVideo(this.id, null); this.net.share(); } }
  end() { const pc = this.pc; this.pc = this.ctl = this.pos = this.bin = this.tx = this.rx = null; this.up = false; this.sending = null; this.shown = undefined; if (pc) { pc.onconnectionstatechange = null; pc.close(); } }
  where(t) { if (this.pos?.readyState === 'open' && this.pos.bufferedAmount < 4000) this.pos.send(t); }
  async file({ file: id, size }) {
    const c = this.bin; if (!c || c.readyState !== 'open') return office.room.sent(id); this.sending = id; try { for (let at = 0; at < size && this.sending === id && c.readyState === 'open';) { const b = await office.room.read(id, at); if (!b?.length) break; if (c.bufferedAmount > 4e6) await new Promise(ok => { c.addEventListener('bufferedamountlow', ok, { once: true }); setTimeout(ok, 20000); }); const m = new Uint8Array(b.length + 4); new DataView(m.buffer).setUint32(0, id); m.set(b, 4); c.send(m); at += b.length; } } catch (e) { console.error('sending:', e.message); } if (this.sending === id) this.sending = null; office.room.sent(id);
  }
}
const okPos = p => Array.isArray(p) && p.length === 4 && p.every(Number.isFinite);
export class Net {
  constructor({ pos, video }) {
    this.onPos = pos; this.onVideo = video; this.lines = new Map(); this.track = null; this.from = null; this.people = new Map(); this.G = []; const R = office.room; R.signal({ k: 'down', force: true });   // the page has just been opened: nothing is connected yet
    R.onLine(m => { if (m.k === 'hangup') { const l = this.lines.get(m.id); this.lines.delete(m.id); if (l) { l.up = false; l.end(); this.onVideo(m.id, null); this.share(); } return; } const l = this.line(m.id); if (m.k === 'call') l.call(m.s, m.bare); else if (m.k === 'offer') l.offer(m); else if (m.k === 'answer') l.answer(m); else if (m.k === 'file') l.file(m); });
    R.onOut((id, t) => this.lines.get(id)?.say(t)); setInterval(() => { for (const l of this.lines.values()) l.beat(); }, 4000); addEventListener('beforeunload', () => { for (const l of this.lines.values()) try { l.ctl?.send('!'); } catch { } });   // closing the game: the others need not wait to find out
  }
  line(id) { let l = this.lines.get(id); if (!l) this.lines.set(id, l = new Line(this, id)); return l; }
  get up() { for (const l of this.lines.values()) if (l.up) return true; return false; }
  // who is on the floor you are on, and who of them can see each other directly (only the one who made the floor knows that). The same for other floors you made
  room(s) {
    const was = this.people, map = L => new Map((L || []).map(p => [p.id, p])); this.people = map(s.people); for (const id of was.keys()) if (!this.people.has(id)) this.lines.get(id)?.where('[0,0,0,0]');   // you have gone to another floor
    this.G = [...(s.on && s.role === 'host' ? [{ P: this.people }] : []), ...(s.relay || []).map(g => ({ P: map(g.people), from: g.from }))]; this.share();
  }
  passes(from, to) { const P = this.G.find(g => g.P.has(to))?.P, p = P?.get(to); return from !== to && !!P?.has(from) && !!p.sees && !p.sees.includes(from) && p; }
  // my position, to everybody on this floor
  where(p) { const t = JSON.stringify(p.map(v => Math.round(v * 1000) / 1000)); for (const l of this.lines.values()) if (this.people.has(l.id)) l.where(t); }
  moved(id, m) {
    if (okPos(m)) { this.onPos(id, m); for (const l of this.lines.values()) if (l.up && this.passes(id, l.id)?.old === false) l.where(JSON.stringify({ f: id, p: m })); } else if (m && this.people.get(id)?.host && okPos(m.p) && typeof m.f === 'string' && m.f !== id && this.people.has(m.f)) this.onPos(m.f, m.p);
  }
  // the picture on the big screen: mine goes to everybody on this floor. Somebody else's is passed on to those who cannot get it from them
  show(track) { this.track = track; if (track) track.contentHint = 'motion'; this.share(); }
  showing(id) { this.from = id; this.share(); }
  picture(l) { const here = this.people.has(l.id); if (here && this.track) return this.track; const from = here ? this.from : this.G.find(g => g.P.has(l.id))?.from; return (from && this.passes(from, l.id) && this.lines.get(from)?.rx) || null; }
  share() { const L = [...this.lines.values()].filter(l => l.tx), P = L.map(l => this.picture(l)), rate = RATE[Math.min(P.filter(Boolean).length, RATE.length) - 1]; L.forEach((l, i) => l.show(P[i], rate)); }
}
// the first notes have to be small: leave out what neither side needs
const slim = sdp => sdp.split('\r\n').filter(l => !/^a=(extmap|extmap-allow-mixed|msid-semantic|ssrc|ssrc-group|rtcp-fb:\d+ (transport-cc|goog-remb))/.test(l) && !/^a=candidate:.* tcp /i.test(l)).join('\r\n');
