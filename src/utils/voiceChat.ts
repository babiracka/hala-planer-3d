import type Peer from 'peerjs';
import type { MediaConnection } from 'peerjs';
import { isPositionInsideHall } from './driftPhysics';
import { createAudioBus, getAudioContext, isAudioRunning, onAudioStateChange, resumeAudio, resumeOnGesture } from './audioContext';
import { isVoiceHidden } from '../chameleon/disguise';
import { localPlayerPose, POSE_STALE_MS, remotePlayerPosesRef } from './playerPresence';

/**
 * Proximity voice chat over PeerJS media calls.
 *
 * Topology: direct calls between players who are close to each other, on the same Peer as the data channel.
 * Of each pair, the player with the lower peer id places the call and hangs up when they part, so the two
 * never disagree or call each other at once. Somebody in the planner is heard by everybody like on a radio
 * and is therefore connected to everybody. Every call always carries an audio track from the first moment
 * (silence until the mic is on), so turning the mic on is a `replaceTrack` with no renegotiation
 * and listening works without a mic.
 *
 * Audio graph per remote player:
 *   stream → MediaStreamSource ─┬→ Panner (HRTF, direction only) → lowpass (hall walls) → gain (distance) → out
 *                               └→ Analyser (speaking indicator)
 * Distance attenuation is our own gain (not the panner's), so it can be read back and tested.
 */

// ---- tuning -------------------------------------------------------------------------------
/** Full volume up to this distance (m) */
const FULL_VOLUME_DIST = 3;
/** Silence from this distance (m) */
const SILENT_DIST = 30;
/** The inverse falloff fades to zero over the last stretch before SILENT_DIST */
const FADE_START_DIST = 20;
/** Connected from this distance on and until that one (m): well before anything can be heard, a call takes a second */
const LINK_DIST = 100;
const UNLINK_DIST = 150;
/** In a crowd no more calls than this are begun; each one costs the line and the processor */
const MAX_LINKS = 15;
/** A player who has just joined: wait this long for word of where they are before calling (ms) */
const POSITION_WAIT_MS = 3000;
/** Gain for players who aren't both standing in the world (planner view): heard like a radio */
const NON_SPATIAL_GAIN = 0.6;
/** One player in the hall, the other outside: muffled and a bit quieter */
const WALL_LOWPASS_HZ = 900;
const WALL_GAIN = 0.6;
const OPEN_LOWPASS_HZ = 20000;
const SPEAKING_RMS = 0.015;
const SPEAKING_HOLD_MS = 350;
const TICK_MS = 66;
/** A call to a peer that isn't (yet) in our roster is kept this long before being dropped */
const UNKNOWN_PEER_GRACE_MS = 5000;
/** How often the calls are checked against the roster and the distances (missed calls, dead calls) */
const RECONCILE_MS = 500;
/** The same player is not dialled more often than this */
const REDIAL_MS = 2000;
/** Our outgoing call still has no audio after this long: hang up and dial again */
const CALL_RETRY_MS = 8000;

// ---- distance model (pure, exported for reuse / tests) -------------------------------------
export function distanceGain(distance: number): number {
  if (!Number.isFinite(distance)) return 0;
  if (distance <= FULL_VOLUME_DIST) return 1;
  if (distance >= SILENT_DIST) return 0;
  const inverse = FULL_VOLUME_DIST / distance;
  const fade = distance <= FADE_START_DIST ? 1 : (SILENT_DIST - distance) / (SILENT_DIST - FADE_START_DIST);
  return inverse * fade;
}

export function micErrorMessage(err: unknown): string {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Brak zgody na mikrofon. Zezwól na dostęp w ustawieniach przeglądarki (ikona kłódki przy adresie).';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Nie znaleziono mikrofonu. Podłącz mikrofon i spróbuj ponownie.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Mikrofon jest zajęty przez inną aplikację.';
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'Ta przeglądarka nie daje dostępu do mikrofonu (wymagane HTTPS).';
  }
  return 'Nie udało się włączyć mikrofonu.';
}

// ---- state for the UI ----------------------------------------------------------------------
export type MicState = 'off' | 'requesting' | 'live' | 'error';

export interface VoiceUiState {
  /** AudioContext is running (false = browser still waits for a click/key to allow sound) */
  audioRunning: boolean;
  mic: MicState;
  micError: string | null;
  pushToTalk: boolean;
  /** Our mic track is actually being sent (mic live and, with PTT, the key held) */
  transmitting: boolean;
  /** Peer ids currently speaking; the local player is listed under its own peer id */
  speaking: ReadonlySet<string>;
  /** Remote peers with an established audio stream */
  connected: ReadonlySet<string>;
}

interface RemotePeer {
  peerId: string;
  call: MediaConnection;
  createdAt: number;
  stream: MediaStream | null;
  el: HTMLAudioElement | null;
  source: MediaStreamAudioSourceNode | null;
  panner: PannerNode | null;
  filter: BiquadFilterNode | null;
  gain: GainNode | null;
  analyser: AnalyserNode | null;
  speakingUntil: number;
  lastDistance: number | null;
  lastGain: number;
  spatial: boolean;
  muffled: boolean;
}

type PositionOverride = (peerId: string) => { x: number; z: number } | null;

const EMPTY_SET: ReadonlySet<string> = new Set();
const PTT_STORAGE_KEY = 'hala-voice-ptt';

function finite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

export class VoiceChat {
  private ctx: AudioContext | null = null;
  /** Voice's own volume, under the shared master gain */
  private bus: GainNode | null = null;
  private silentDest: MediaStreamAudioDestinationNode | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micRequestId = 0;
  private localSpeakingUntil = 0;
  private pttHeld = false;

  private getPeer: () => Peer | null = () => null;
  private localPeerId: string | null = null;
  private rosterIds = new Set<string>();
  /** When each player appeared in the roster, and when we last called them */
  private joinedAt = new Map<string, number>();
  private dialledAt = new Map<string, number>();
  private peers = new Map<string, RemotePeer>();
  private positionOverride: PositionOverride = () => null;

  private timer: number | null = null;
  private lastReconcile = 0;
  private scratch: Float32Array<ArrayBuffer> | null = null;
  private listeners = new Set<() => void>();
  private state: VoiceUiState = {
    audioRunning: false,
    mic: 'off',
    micError: null,
    pushToTalk: false,
    transmitting: false,
    speaking: EMPTY_SET,
    connected: EMPTY_SET,
  };

  constructor() {
    try {
      this.state = { ...this.state, pushToTalk: localStorage.getItem(PTT_STORAGE_KEY) === '1' };
    } catch {
      // ignore
    }
    resumeOnGesture();
    onAudioStateChange(() => this.patch({ audioRunning: isAudioRunning() }));
  }

  // ---- external store (useSyncExternalStore) ----
  public subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  public getState = (): VoiceUiState => this.state;

  private patch(next: Partial<VoiceUiState>): void {
    let changed = false;
    for (const key of Object.keys(next) as Array<keyof VoiceUiState>) {
      if (this.state[key] !== next[key]) changed = true;
    }
    if (!changed) return;
    this.state = { ...this.state, ...next };
    for (const fn of this.listeners) fn();
  }

  // ---- wiring ----
  public setPeerSource(getPeer: () => Peer | null): void {
    this.getPeer = getPeer;
  }

  /** Remote drivers: their car's position is newer than that of the player inside */
  public setPositionOverride(fn: PositionOverride): void {
    this.positionOverride = fn;
  }

  /** Voice volume (0..1+), independent of the master volume */
  public setVolume(volume: number): void {
    const ctx = this.ensureContext();
    if (ctx && this.bus) this.bus.gain.setTargetAtTime(Math.max(0, volume), ctx.currentTime, 0.02);
  }

  /**
   * Bring the mesh in line with the room. `localPeerId === null` = not in a room: everything
   * (calls, remote audio, mic) is torn down.
   */
  public syncRoom(localPeerId: string | null, remotePeerIds: string[]): void {
    if (!localPeerId) {
      this.teardownRoom();
      return;
    }
    if (this.localPeerId !== localPeerId) {
      // New room (or new identity): nothing from before belongs here
      this.closeAllPeers();
      this.localPeerId = localPeerId;
    }
    this.rosterIds = new Set(remotePeerIds.filter((id) => id !== localPeerId));
    for (const id of this.joinedAt.keys()) {
      if (this.rosterIds.has(id)) continue;
      this.joinedAt.delete(id);
      this.dialledAt.delete(id);
    }
    for (const id of this.rosterIds) if (!this.joinedAt.has(id)) this.joinedAt.set(id, performance.now());
    this.ensureContext();
    this.startTicker();
    this.reconcile();
  }

  /**
   * Mesh self-healing, run on roster changes and every RECONCILE_MS: drop calls to players who
   * left or are far away, dial players we should call but haven't, redial our calls that never got audio.
   */
  private reconcile(): void {
    const localId = this.localPeerId;
    if (!localId) return;
    const now = performance.now();
    this.lastReconcile = now;
    for (const [id, entry] of Array.from(this.peers)) {
      const age = now - entry.createdAt;
      if (!this.rosterIds.has(id)) {
        if (age > UNKNOWN_PEER_GRACE_MS) this.closePeer(id);
      } else if (localId < id && ((!entry.stream && age > CALL_RETRY_MS) || !this.wantsLink(id, true))) {
        this.closePeer(id);
      }
    }
    for (const id of this.rosterIds) {
      if (this.peers.has(id) || localId > id || now - (this.dialledAt.get(id) ?? -Infinity) < REDIAL_MS) continue;
      if (this.peers.size >= MAX_LINKS) break;
      if (!this.wantsLink(id, false)) continue;
      this.dialledAt.set(id, now);
      this.placeCall(id);
    }
  }

  private wantsLink(id: string, linked: boolean): boolean {
    const known = remotePlayerPosesRef.current.has(id);
    if (!known && performance.now() - (this.joinedAt.get(id) ?? 0) < POSITION_WAIT_MS) return linked;
    const at = this.locate(id);
    return !at || at.distance < (linked ? UNLINK_DIST : LINK_DIST);
  }

  /** Where a player is and how far from us; null when we are not both in the world (planner, gone silent) */
  private locate(id: string): { x: number; y: number; z: number; distance: number } | null {
    const me = localPlayerPose;
    const pose = remotePlayerPosesRef.current.get(id);
    if (isVoiceHidden(id) || !pose || pose.mode === 'plan' || !me.valid || me.mode === 'plan') return null;
    if (performance.now() - pose.lastUpdateMs >= POSE_STALE_MS) return null;
    const { x, z } = this.positionOverride(id) ?? pose;
    return { x, y: pose.y, z, distance: Math.hypot(x - me.x, pose.y - me.y, z - me.z) };
  }

  public handleIncomingCall(call: MediaConnection): void {
    // A call can beat our own roster update (React effect): we are in the room once the Peer is
    if (!this.localPeerId) {
      const peer = this.getPeer();
      if (peer && !peer.destroyed && peer.id) this.localPeerId = peer.id;
    }
    if (!this.localPeerId) {
      call.close();
      return;
    }
    this.ensureContext();
    this.startTicker();
    const existing = this.peers.get(call.peer);
    if (existing && existing.call !== call) this.closePeer(call.peer);
    const entry = this.trackCall(call);
    call.answer(this.outgoingStream());
    // The answer creates the sender: make sure it carries the current track (mic or silence)
    this.applyTrackTo(entry);
  }

  // ---- mic ----
  public async enableMic(): Promise<void> {
    if (this.state.mic === 'live' || this.state.mic === 'requesting') return;
    const ctx = this.ensureContext();
    this.resumeAudio();
    const requestId = ++this.micRequestId;
    this.patch({ mic: 'requesting', micError: null });
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('getUserMedia unavailable');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      if (requestId !== this.micRequestId) {
        // Turned off (or left the room) while the permission prompt was open
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.micStream = stream;
      const track = stream.getAudioTracks()[0];
      if (track) {
        track.addEventListener('ended', () => {
          if (this.micStream === stream) this.disableMic('Mikrofon został odłączony.');
        });
      }
      if (ctx) {
        this.micSource = ctx.createMediaStreamSource(stream);
        this.micAnalyser = ctx.createAnalyser();
        this.micAnalyser.fftSize = 512;
        this.micSource.connect(this.micAnalyser);
      }
      this.patch({ mic: 'live', micError: null });
      this.refreshTransmit();
      for (const entry of this.peers.values()) this.applyTrackTo(entry);
    } catch (err) {
      if (requestId !== this.micRequestId) return;
      this.patch({ mic: 'error', micError: micErrorMessage(err), transmitting: false });
    }
  }

  public disableMic(errorMessage: string | null = null): void {
    this.micRequestId++;
    const stream = this.micStream;
    this.micStream = null;
    try {
      this.micSource?.disconnect();
      this.micAnalyser?.disconnect();
    } catch {
      // ignore
    }
    this.micSource = null;
    this.micAnalyser = null;
    for (const entry of this.peers.values()) this.applyTrackTo(entry);
    stream?.getTracks().forEach((t) => t.stop());
    this.localSpeakingUntil = 0;
    this.patch({
      mic: errorMessage ? 'error' : 'off',
      micError: errorMessage,
      transmitting: false,
    });
    this.updateSpeaking(performance.now());
  }

  public setPushToTalk(on: boolean): void {
    try {
      localStorage.setItem(PTT_STORAGE_KEY, on ? '1' : '0');
    } catch {
      // ignore
    }
    this.patch({ pushToTalk: on });
    this.refreshTransmit();
  }

  public setPushToTalkHeld(held: boolean): void {
    if (this.pttHeld === held) return;
    this.pttHeld = held;
    this.refreshTransmit();
  }

  public resumeAudio(): void {
    this.ensureContext();
    resumeAudio();
  }

  /** Dev/test introspection: what each remote sounds like right now and what is allocated */
  public debug() {
    const ctx = this.ctx;
    return {
      localPeerId: this.localPeerId,
      audioState: ctx?.state ?? 'none',
      mic: this.state.mic,
      transmitting: this.state.transmitting,
      listener: { ...localPlayerPose },
      calls: this.peers.size,
      micTracksLive: this.micStream ? this.micStream.getTracks().filter((t) => t.readyState === 'live').length : 0,
      tickerRunning: this.timer !== null,
      peers: Array.from(this.peers.values()).map((p) => ({
        peerId: p.peerId,
        callOpen: p.call.open,
        hasStream: Boolean(p.stream),
        hasNodes: Boolean(p.panner),
        spatial: p.spatial,
        muffled: p.muffled,
        distance: p.lastDistance,
        gain: p.gain ? p.gain.gain.value : null,
        targetGain: p.lastGain,
        pannerPos: p.panner ? [p.panner.positionX.value, p.panner.positionY.value, p.panner.positionZ.value] : null,
        outgoingTrack: this.senderOf(p)?.track?.label ?? null,
      })),
    };
  }

  // ---- internals: context and outgoing track ----
  private ensureContext(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
    const ctx = getAudioContext();
    if (!ctx) return null;
    this.ctx = ctx;
    this.bus = createAudioBus(1);
    // Nothing connected to it: its track is continuous silence, sent until the mic is on
    this.silentDest = ctx.createMediaStreamDestination();
    this.patch({ audioRunning: ctx.state === 'running' });
    return ctx;
  }

  private currentTrack(): MediaStreamTrack | null {
    const mic = this.micStream?.getAudioTracks()[0];
    if (mic && mic.readyState === 'live') return mic;
    return this.silentDest?.stream.getAudioTracks()[0] ?? null;
  }

  private outgoingStream(): MediaStream {
    const track = this.currentTrack();
    return new MediaStream(track ? [track] : []);
  }

  private senderOf(entry: RemotePeer): RTCRtpSender | null {
    const pc = entry.call.peerConnection as RTCPeerConnection | undefined;
    if (!pc) return null;
    return pc.getSenders().find((s) => s.track?.kind === 'audio' || s.track === null) ?? null;
  }

  private applyTrackTo(entry: RemotePeer): void {
    const sender = this.senderOf(entry);
    const track = this.currentTrack();
    if (!sender || !track || sender.track === track) return;
    sender.replaceTrack(track).catch(() => undefined);
  }

  private refreshTransmit(): void {
    const track = this.micStream?.getAudioTracks()[0];
    const send = Boolean(track) && (!this.state.pushToTalk || this.pttHeld);
    if (track) track.enabled = send;
    this.patch({ transmitting: send && this.state.mic === 'live' });
  }

  // ---- internals: calls ----
  private placeCall(peerId: string): void {
    const peer = this.getPeer();
    if (!peer || peer.destroyed || peer.disconnected) return;
    let call: MediaConnection | undefined;
    try {
      call = peer.call(peerId, this.outgoingStream());
    } catch {
      return;
    }
    if (call) this.trackCall(call);
  }

  private trackCall(call: MediaConnection): RemotePeer {
    const entry: RemotePeer = {
      peerId: call.peer,
      call,
      createdAt: performance.now(),
      stream: null,
      el: null,
      source: null,
      panner: null,
      filter: null,
      gain: null,
      analyser: null,
      speakingUntil: 0,
      lastDistance: null,
      lastGain: 0,
      spatial: false,
      muffled: false,
    };
    this.peers.set(call.peer, entry);
    call.on('stream', (stream) => {
      if (this.peers.get(call.peer) !== entry || entry.stream) return;
      this.attachAudio(entry, stream);
      this.applyTrackTo(entry);
    });
    const drop = () => {
      if (this.peers.get(call.peer) === entry) this.closePeer(call.peer);
    };
    call.on('close', drop);
    call.on('error', drop);
    return entry;
  }

  private attachAudio(entry: RemotePeer, stream: MediaStream): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    entry.stream = stream;
    // Chrome only feeds a remote WebRTC stream into Web Audio while a media element plays it
    const el = new Audio();
    el.muted = true;
    el.srcObject = stream;
    el.play().catch(() => undefined);
    entry.el = el;

    const source = ctx.createMediaStreamSource(stream);
    const panner = new PannerNode(ctx, {
      panningModel: 'HRTF',
      distanceModel: 'linear',
      rolloffFactor: 0, // distance is our own gain below; the panner only gives direction
      refDistance: 1,
      maxDistance: 10000,
    });
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = OPEN_LOWPASS_HZ;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(panner).connect(filter).connect(gain).connect(this.bus ?? ctx.destination);
    source.connect(analyser);
    Object.assign(entry, { source, panner, filter, gain, analyser });
    this.updateSpatial(entry, true);
    this.patch({ connected: new Set([...this.state.connected, entry.peerId]) });
  }

  private closePeer(peerId: string): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    this.peers.delete(peerId);
    try {
      entry.call.close();
    } catch {
      // ignore
    }
    for (const node of [entry.source, entry.panner, entry.filter, entry.gain, entry.analyser]) {
      try {
        node?.disconnect();
      } catch {
        // ignore
      }
    }
    if (entry.el) {
      entry.el.pause();
      entry.el.srcObject = null;
    }
    // Remote tracks end with the peer connection; stop them anyway so nothing lingers
    entry.stream?.getTracks().forEach((t) => t.stop());
    if (this.state.connected.has(peerId)) {
      const next = new Set(this.state.connected);
      next.delete(peerId);
      this.patch({ connected: next });
    }
  }

  private closeAllPeers(): void {
    for (const id of Array.from(this.peers.keys())) this.closePeer(id);
  }

  private teardownRoom(): void {
    this.closeAllPeers();
    this.rosterIds.clear();
    this.joinedAt.clear();
    this.dialledAt.clear();
    this.localPeerId = null;
    if (this.state.mic !== 'off') this.disableMic();
    this.stopTicker();
    this.patch({ speaking: EMPTY_SET, connected: EMPTY_SET });
    // The AudioContext is shared (audioContext.ts): never suspend or close it here
  }

  // ---- internals: spatial update + speaking detection ----
  private startTicker(): void {
    if (this.timer !== null || typeof window === 'undefined') return;
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  private stopTicker(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'suspended' && this.localPeerId) this.patch({ audioRunning: false });
    if (performance.now() - this.lastReconcile > RECONCILE_MS) this.reconcile();
    this.updateListener(ctx);
    for (const entry of this.peers.values()) this.updateSpatial(entry, false);
    this.updateSpeaking(performance.now());
  }

  private updateListener(ctx: AudioContext): void {
    const p = localPlayerPose;
    const l = ctx.listener;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setTargetAtTime(p.x, t, 0.04);
      l.positionY.setTargetAtTime(p.y, t, 0.04);
      l.positionZ.setTargetAtTime(p.z, t, 0.04);
      l.forwardX.setTargetAtTime(p.fx, t, 0.04);
      l.forwardY.setTargetAtTime(p.fy, t, 0.04);
      l.forwardZ.setTargetAtTime(p.fz, t, 0.04);
      l.upX.setTargetAtTime(p.ux, t, 0.04);
      l.upY.setTargetAtTime(p.uy, t, 0.04);
      l.upZ.setTargetAtTime(p.uz, t, 0.04);
    } else {
      // Firefox: no AudioParams on the listener
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(p.fx, p.fy, p.fz, p.ux, p.uy, p.uz);
    }
  }

  private updateSpatial(entry: RemotePeer, immediate: boolean): void {
    const ctx = this.ctx;
    const { panner, filter, gain } = entry;
    if (!ctx || !panner || !filter || !gain) return;
    const me = localPlayerPose;
    const at = this.locate(entry.peerId);

    let x: number;
    let y: number;
    let z: number;
    let target: number;
    let muffled = false;
    if (at) {
      ({ x, y, z } = at);
      entry.lastDistance = at.distance;
      target = distanceGain(at.distance);
      muffled = isPositionInsideHall(x, z) !== isPositionInsideHall(me.x, me.z);
      if (muffled) target *= WALL_GAIN;
    } else {
      // Not both in the world: centred in front of the listener, fixed volume
      x = me.x + me.fx;
      y = me.y + me.fy;
      z = me.z + me.fz;
      entry.lastDistance = null;
      target = NON_SPATIAL_GAIN;
    }
    entry.spatial = at !== null;
    entry.muffled = muffled;
    entry.lastGain = target;

    const t = ctx.currentTime;
    const tc = immediate ? 0.001 : 0.08;
    panner.positionX.setTargetAtTime(x, t, tc);
    panner.positionY.setTargetAtTime(y, t, tc);
    panner.positionZ.setTargetAtTime(z, t, tc);
    gain.gain.setTargetAtTime(target, t, tc);
    filter.frequency.setTargetAtTime(muffled ? WALL_LOWPASS_HZ : OPEN_LOWPASS_HZ, t, 0.15);
  }

  private rms(analyser: AnalyserNode): number {
    const n = analyser.fftSize;
    if (!this.scratch || this.scratch.length !== n) this.scratch = new Float32Array(n);
    analyser.getFloatTimeDomainData(this.scratch);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += this.scratch[i] * this.scratch[i];
    return Math.sqrt(sum / n);
  }

  private updateSpeaking(now: number): void {
    const speaking = new Set<string>();
    if (this.ctx?.state === 'running') {
      for (const entry of this.peers.values()) {
        if (!entry.analyser) continue;
        if (this.rms(entry.analyser) > SPEAKING_RMS) entry.speakingUntil = now + SPEAKING_HOLD_MS;
        if (entry.speakingUntil > now) speaking.add(entry.peerId);
      }
      if (this.micAnalyser && this.state.transmitting) {
        if (this.rms(this.micAnalyser) > SPEAKING_RMS) this.localSpeakingUntil = now + SPEAKING_HOLD_MS;
        if (this.localSpeakingUntil > now && this.localPeerId) speaking.add(this.localPeerId);
      }
    }
    if (!setsEqual(speaking, this.state.speaking)) {
      this.patch({ speaking: speaking.size ? speaking : EMPTY_SET });
    }
  }
}

/** One voice chat per page */
export const voiceChat = new VoiceChat();

if (import.meta.env.DEV && typeof window !== 'undefined') {
  const w = window as unknown as { __voiceDebug: () => unknown; __voice: unknown };
  w.__voiceDebug = () => voiceChat.debug();
  w.__voice = { chat: voiceChat, listener: localPlayerPose, remote: remotePlayerPosesRef };
}
