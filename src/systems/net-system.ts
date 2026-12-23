import { createSystem, Euler, Object3D, Quaternion, Vector3, VisibilityState } from '@iwsdk/core';
import { crewControls } from '../net/crew-controls.js';
import { LobbyUi } from '../net/lobby-ui.js';
import { normaliseRoomCode } from '../net/lobby-protocol.js';
import { NetSession, type SessionState } from '../net/net-session.js';
import {
  createAvatarPose,
  decodePose,
  encodePose,
  type AvatarPose,
  type PoseHeader,
  type PoseSample,
  POSE_PACKET_BYTES,
  seqNewer,
} from '../net/pose-codec.js';
import { copyAvatar, copyPose, PoseBuffer } from '../net/pose-buffer.js';
import { Voice } from '../net/voice.js';
import { createAvatarHand, crewCoat, CREW_COLORS } from '../scene-assets/avatar.scene-asset.js';
import { Crewman } from '../scene-assets/crewman.js';
import type { PosedHand } from '../scene-assets/hand.scene-asset.js';
import { hipPoint, SEATS, seatToHull } from '../sim/cabin.js';
import { seatAs } from '../sim/convoy-seat.js';
import { createSeatedBody, solveSeatedBody } from '../sim/seated-body.js';
import { copyCurls, createFingerCurls, type FingerCurls, setCurls } from '../sim/hand-pose.js';
import { settings } from '../settings.js';
import { mapGeneration, staleEvent } from '../sim/map-switch.js';
import { crewPresence } from '../net/crew-presence.js';
import { handCurls, handUse } from './grip-system.js';
import { controlHoldKinds, HoldKind, LOCAL_HOLD_KINDS, LockedHand } from './hand-lock.js';
import { perf } from './perf-hud-system.js';
import { seating } from './seating.js';
import { describeBrowser, readGpu } from '../perf/platform-report.js';
import { softwareRendererNote, vrStartMessage, vrSupportNote } from '../vr-messages.js';
import { onVrStart, prepareVr, startVr, vrStartState } from '../vr-start.js';
import { frameDelta } from '../sim/frame-clock.js';
import { clearPeerId, crewIdentity, currentCrew, setPeerId } from './crew-identity.js';

/**
 * Two players in one place. Sends this player's head and hands 45 times a
 * second over the unreliable channel, and draws the crewmate from a jitter
 * buffer a little in the past so they move smoothly. Poses are in scene
 * space, which is the tank's hull space: the tank stays still at the origin
 * and the world will move round it (plan decision 4), so the cabin and the
 * crewmate never judder against each other. The crewmate's legs sit in
 * their seat (SeatSystem says which); the rest of them follows their pose.
 *
 * The start screen creates or joins a room (through `crewControls`);
 * `?room=ABCD` in the URL joins on load. With no room the game is solo and
 * nothing here runs.
 *
 * Voice goes on the same connection (see src/net/voice.ts): the
 * crewmate's voice is placed at their mouth and heard from this player's
 * head. The game menu (Y on the left controller) mutes this player, and can
 * also turn the crewmate's voice off.
 */

const SEND_HZ = 45;
/**
 * How far a scripted hand's grip is pitched back from level, rad: with the
 * controller's handle tilted forward like this, the glove's cuff lies
 * level (see the grip space in hand.scene-asset.ts).
 */
const SCRIPTED_GRIP_PITCH = 0.9;
const STATS_LOG_MS = 5000;
/** Finger curls sent for a scripted hand: closed while it holds something, else relaxed. */
const SCRIPTED_HOLDING = createFingerCurls(1, 1, 1);
const SCRIPTED_RELAXED = createFingerCurls(0.35, 0.35, 0.3);
/** Where this player's coat colour is kept in the browser. */
const COLOR_KEY = 'track-barrel.colour';
/** The window event that opens the game menu (from the flat page's panel). */
export const OPEN_MENU_EVENT = 'track-barrel:open-menu';

/** The coat colour picked before, or a random one (kept for next time). */
function loadCrewColor(): number {
  try {
    const saved = Number(localStorage.getItem(COLOR_KEY) ?? Number.NaN);
    if (Number.isInteger(saved) && saved >= 0 && saved < CREW_COLORS.length) {
      return saved;
    }
    const picked = Math.floor(Math.random() * CREW_COLORS.length);
    localStorage.setItem(COLOR_KEY, String(picked));
    return picked;
  } catch {
    return Math.floor(Math.random() * CREW_COLORS.length);
  }
}

/** This player's coat colour, for their own hands (OwnHandsSystem). */
export const crewLook = { color: 0 };

/**
 * How far behind the newest packet to draw the crewmate: long enough that the
 * next packet has usually arrived (one and a half packet intervals, which
 * grow if the sender's frame rate drops below 45 fps) plus three times the
 * arrival jitter, kept between 30 and 200 ms. The one-way network delay is
 * added on top of this.
 */
export function bufferDelayMs(packetIntervalMs: number, arrivalJitterMs: number): number {
  return Math.min(200, Math.max(30, 1.5 * packetIntervalMs + 3 * arrivalJitterMs + 5));
}

/** Pose flag bits: hand tracked (0, 1). Bits 2 to 7 are free for your game (netLink.extraFlags). */
export const FLAG_LEFT_TRACKED = 1;
export const FLAG_RIGHT_TRACKED = 2;

/**
 * What a hand holds, as a HoldKind, for grip locking and for the crewmate to
 * see: from the name a system put in `handUse` (this player's own hands).
 * Add a case for each handle your game adds to HoldKind.
 */
export function holdKindOf(use: string | null): number {
  switch (use) {
    case 'block':
      return HoldKind.Block;
    case 'shell':
      return HoldKind.Shell;
    case 'breech-lever':
      return HoldKind.BreechLever;
    case 'map-case':
      return HoldKind.MapCase;
    // The mechanism kit's controls say their own (MechanismSystem).
    default:
      return (use && controlHoldKinds.get(use)) || HoldKind.None;
  }
}

/** What the crewmate is told a hand holds: its HoldKind, unless the control is only on this page. */
function sentHoldKind(use: string | null): number {
  const kind = holdKindOf(use);
  return LOCAL_HOLD_KINDS.has(kind) ? HoldKind.None : kind;
}

/**
 * What other systems (shared objects, loose objects, the practice crewmate) need from the
 * network, without reaching into NetSystem: connection state, the crewmate's
 * pose as drawn this frame and the local time it describes, extra pose flags
 * and hand positions to send, a way to send packets, and handlers for packet
 * types other than poses.
 */
export const netLink = {
  connected: false,
  isHost: true,
  /** The crewmate's pose as drawn this frame (valid when haveRemote). */
  remote: createAvatarPose(),
  haveRemote: false,
  /** Local time the drawn crewmate pose describes, ms. */
  remoteAtMs: Number.NaN,
  /** Extra flag bits OR-ed into this player's pose packets, one entry per system. */
  extraFlags: {} as Record<string, number>,
  /**
   * Hand poses to send instead of the tracked ones (tests without a headset),
   * as functions of the send time so the pose matches its timestamp, or null.
   */
  handOverride: {
    left: null as ((nowMs: number) => PoseSample) | null,
    right: null as ((nowMs: number) => PoseSample) | null,
  },
  /** A scripted hand is squeezing (holding a block), so it is sent as a fist. */
  scriptedSqueeze: { left: false, right: false },
  /** A head pose to send instead of the camera's (the practice crewmate), or null. */
  headOverride: null as ((nowMs: number) => PoseSample) | null,
  /**
   * The AI crewmate's pose on this page (docs/ai-crewmate.md), or null: it
   * fills `out`'s head, hand positions, flags, holds and feet and says which
   * hands squeeze, and NetSystem draws it as it draws a crewmate who joined.
   * Set by CrewBotSystem; false while it has nothing to show.
   */
  aiPose: null as ((out: AvatarPose, squeeze: { left: boolean; right: boolean }) => boolean) | null,
  /** Where this player's feet are, m above the hull floor (their seat's floor: SeatSystem sets it). */
  feet: 0,
  /** Feet to send instead (the practice crewmate), or null. */
  feetOverride: null as ((nowMs: number) => number) | null,
  send: (_buffer: ArrayBuffer, _length: number): void => undefined,
  /** The clock offset to the crewmate is known (packet times can be placed). */
  clockSynced: false,
  /** Convert the crewmate's clock to ours. */
  toLocal: (peerMs: number): number => peerMs,
  handlers: new Map<number, (view: DataView) => void>(),
  /** Send a game event on the reliable, ordered channel (an object with a string `t`). */
  sendEvent: (_event: { t: string }): void => undefined,
  /** Handlers for reliable events, by their `t`. */
  events: new Map<string, (event: Record<string, unknown>) => void>(),
  /** Name of the microphone voice is using, '' before it opens. */
  micLabel: '',
  /** RMS levels, 0 to 1, of this player's microphone and the crewmate's voice as heard: the tank sounds duck while either speaks (F1.12). */
  micLevel: (): number => 0,
  crewLevel: (): number => 0,
};

export function lobbyBaseUrl(): string {
  if (settings.lobby) {
    return settings.lobby;
  }
  const configured = import.meta.env.VITE_LOBBY_URL as string | undefined;
  if (configured) {
    return configured;
  }
  // Development: the Vite server proxies /parties to the local lobby.
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
}

interface NetDebug {
  session: NetSession;
  room: string;
  sent: number;
  received: number;
  renderDelayMs: number;
  /** Local time the drawn crewmate pose describes, ms. */
  remoteAtMs: number;
  packetIntervalMs: number;
  arrivalJitterMs: number;
  /** Frames drawn by extrapolating because the next packet was late. */
  lateFrames: number;
  /**
   * Override the local pose that gets sent (tests without a headset): a fixed
   * pose, or a function of the send time so a moving test pose is stamped
   * exactly. null restores tracking.
   */
  setTestPose(pose: AvatarPose | ((nowMs: number) => AvatarPose) | null): void;
  /** The crewmate's pose as currently drawn, or null before any packets. */
  remotePose(): AvatarPose | null;
  /** The middle of the crewmate's drawn fists (on what they hold, with grip locking), scene space. */
  crewHands(): { left: number[]; right: number[] };
  /**
   * The crewmate's body as drawn (F1.1b): the seat's hip point, the torso's
   * foot, its stretch and the shoulders' turn (rad), and the neck's length
   * (from the torso's top into the skull), m.
   */
  crewBody(): { hip: number[]; pivot: number[]; stretch: number; twist: number; neck: number };
  /** This player's coat colour, and the crewmate's as last told. */
  color: number;
  remoteColor: number;
  /** The crew's name (docs/crew-names.md): this player's id, the crewmate's as told, and the crew they make. */
  crew(): { me: string; peer: string; key: string; name: string; who: string; mate: string };
  join(room: string): void;
  leave(): void;
  voice: Voice;
}

export class NetSystem extends createSystem({}) {
  private session!: NetSession;
  private ui: LobbyUi | null = null;
  private room = '';
  private local = createAvatarPose();
  private testPose: AvatarPose | ((nowMs: number) => AvatarPose) | null = null;
  private remote = createAvatarPose();
  private haveRemote = false;
  private buffer = new PoseBuffer();
  private header: PoseHeader = { seq: 0, timeMs: 0 };
  private incoming = createAvatarPose();
  private lastSeq = -1;
  private sendBuffer = new ArrayBuffer(POSE_PACKET_BYTES);
  private seq = 0;
  private sendAccumulator = 0;
  private sent = 0;
  private received = 0;
  /** Total delay between the crewmate moving and us drawing it, ms. */
  private delayMs = Number.NaN;
  /** Smoothed one-way delay (send to arrival), time between pose packets, and RFC 3550-style arrival jitter, ms. */
  private transit = Number.NaN;
  private packetInterval = 1000 / SEND_HZ;
  private arrivalJitter = 0;
  private lastArrival = Number.NaN;
  /** Spike S10: when the connection opened, the crewmate's last presence report, and ours. */
  private connectedAt = 0;
  private crewAway = false;
  private sentAway: boolean | null = null;
  private lastTransit = Number.NaN;
  /** The crewmate, drawn as the low-poly crewman (F6.3c). */
  private crewman!: Crewman;
  private crewEye = new Vector3();
  private crewTurn = new Quaternion();
  private cuffAt = new Vector3();
  private cuffOpens = new Vector3();
  /** The crewmate's torso and neck as last drawn (F1.1b). */
  private body = createSeatedBody();
  private headAt: [number, number, number] = [0, 0, 0];
  private headQuat: [number, number, number, number] = [0, 0, 0, 1];
  private leftHand!: PosedHand;
  private rightHand!: PosedHand;
  /** Grip locking for the crewmate's hands, and their curls as drawn. */
  private crewLocks = { left: new LockedHand('left', false), right: new LockedHand('right', false) };
  private crewCurls = { left: createFingerCurls(), right: createFingerCurls() };
  private tmpPos = new Vector3();
  private tmpQuat = new Quaternion();
  private tmpScale = new Vector3();
  private tmpEuler = new Euler(0, 0, 0, 'YXZ');
  private hip: [number, number, number] = [0, 0, 0];
  private scriptedGrip = new Quaternion();
  private readonly gripPitch = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), SCRIPTED_GRIP_PITCH);
  private readonly yAxis = new Vector3(0, 1, 0);
  private debug!: NetDebug;
  private voice!: Voice;
  private listenerPos = new Vector3();
  private listenerQuat = new Quaternion();
  private forward = new Vector3();
  private up = new Vector3();
  private mouth = new Vector3();
  private statsTimer = 0;
  private color = loadCrewColor();
  /** The crewmate's coat colour, as last told. */
  private remoteColor = 1;

  init(): void {
    crewLook.color = this.color;
    // The practice crewmate has nothing to say, and shouldn't open the microphone.
    this.voice = new Voice(settings.bot ? 'off' : settings.voice, settings.voiceLoop, (track) => {
      netLink.micLabel = track?.label ?? '';
      this.session.setMicTrack(track);
    });
    this.session = new NetSession(
      {
        onState: (state, detail) => {
          this.ui?.update(state, this.room, detail);
          crewControls.state = state;
          crewControls.detail = detail ?? '';
          crewControls.crewmate = state === 'connected' ? (this.session.peer?.name ?? '') : '';
          if (state !== 'connected') clearPeerId();
          crewControls.changed();
          console.info(`[Net] ${state}${detail ? `: ${detail}` : ''}`);
          clearInterval(this.statsTimer);
          if (state === 'connected') {
            this.session.sendEvent({ t: 'look', color: this.color, id: crewIdentity.me });
            // Which route the connection took, and how long it took to set up.
            setTimeout(() => {
              void this.session
                .updateReport()
                .then(() =>
                  console.info(
                    `[Net] connected via ${this.session.report.candidates} (${this.session.report.protocol}) in ${this.session.connectMs.toFixed(0)} ms`,
                  ),
                );
            }, 1000);
            this.statsTimer = window.setInterval(() => void this.logStats(), STATS_LOG_MS);
          }
          this.crewAway = false;
          this.sentAway = null;
          this.connectedAt = performance.now();
          if (state !== 'connected') {
            this.voice.stopRemote();
            this.haveRemote = false;
            this.buffer.clear();
            this.lastSeq = -1;
            this.lastArrival = this.lastTransit = this.transit = Number.NaN;
          }
          // At once, not at the next frame: a drop that mends between two frames still goes on the record.
          this.updatePresence(state, performance.now());
        },
        onPacket: (view) => this.onPacket(view),
        onEvent: (event) => {
          const e = event as Record<string, unknown>;
          if (typeof e?.t === 'string') {
            // An event about an older map than this page's is dropped (F5.13, src/sim/map-switch.ts).
            if (staleEvent(e, mapGeneration.value)) {
              console.info(`[Net] dropped ${e.t} from an older map`);
              return;
            }
            netLink.events.get(e.t)?.(e);
          }
        },
        onRemoteAudio: (stream) => this.voice.playRemote(stream),
      },
      { lagMs: settings.netLag, jitterMs: settings.netJitter, loss: settings.netLoss },
    );

    this.createRemoteAvatar();
    netLink.remote = this.remote;
    netLink.send = (buffer, length) => this.session.sendUnreliable(buffer, length);
    // Every event carries this page's map generation, so the other page can drop one from an older map (F5.13).
    netLink.sendEvent = (event) => this.session.sendEvent({ ...event, g: mapGeneration.value });
    netLink.toLocal = (peerMs) => this.session.clock.toLocal(peerMs);
    netLink.micLevel = () => this.voice.micLevel();
    netLink.crewLevel = () => this.voice.remoteLevel();

    const self = this;
    this.debug = {
      session: this.session,
      get room() {
        return self.room;
      },
      get sent() {
        return self.sent;
      },
      get received() {
        return self.received;
      },
      get renderDelayMs() {
        return self.delayMs;
      },
      get remoteAtMs() {
        return netLink.remoteAtMs;
      },
      get packetIntervalMs() {
        return self.packetInterval;
      },
      get arrivalJitterMs() {
        return self.arrivalJitter;
      },
      get lateFrames() {
        return self.buffer.late;
      },
      setTestPose: (pose) => {
        this.testPose = pose;
      },
      remotePose: () => (this.haveRemote ? this.remote : null),
      crewHands: () => ({
        left: this.leftHand.fistCentre(new Vector3()).toArray(),
        right: this.rightHand.fistCentre(new Vector3()).toArray(),
      }),
      crewBody: () => ({
        hip: [...this.hip],
        pivot: [...this.body.pivot],
        stretch: this.body.stretch,
        twist: this.body.twist,
        neck: Math.hypot(
          this.body.neckTo[0] - this.body.neckFrom[0],
          this.body.neckTo[1] - this.body.neckFrom[1],
          this.body.neckTo[2] - this.body.neckFrom[2],
        ),
      }),
      get color() {
        return self.color;
      },
      get remoteColor() {
        return self.remoteColor;
      },
      crew: () => ({ me: crewIdentity.me, peer: crewIdentity.peer, ...currentCrew() }),
      join: (room) => this.join(room),
      leave: () => this.leave(),
      voice: this.voice,
    } as NetDebug;
    (window as unknown as { __net: NetDebug }).__net = this.debug;

    this.ui = new LobbyUi({
      onAllowMic: () => {
        this.voice.resume();
        void this.voice.askPermission().then(() => this.showMic());
      },
      onEnterVr: () => {
        this.voice.resume();
        startVr(this.world);
      },
      onMenu: () => window.dispatchEvent(new Event(OPEN_MENU_EVENT)),
    });
    crewControls.color = this.color;
    crewControls.join = (room) => {
      const url = new URL(location.href);
      url.searchParams.set('room', room);
      history.replaceState(null, '', url);
      this.join(room);
    };
    crewControls.leave = () => {
      this.leave();
      const url = new URL(location.href);
      url.searchParams.delete('room');
      history.replaceState(null, '', url);
    };
    crewControls.toggleMute = () => this.toggleMute();
    crewControls.setCrewMuted = (muted) => {
      this.voice.setRemoteMuted(muted);
      crewControls.crewMuted = muted;
      console.info(`[Voice] crewmate ${muted ? 'muted' : 'unmuted'}`);
      crewControls.changed();
    };
    crewControls.setColor = (index) => this.setColor(index);
    void this.voice.checkPermission().then(() => this.showMic());
    // Whether to offer Enter VR. A desktop browser can see no headset when the
    // page opened before Link was running, so look again when it reports a
    // device change or the window comes back into focus.
    const kind = describeBrowser(navigator.userAgent).kind;
    // A PC browser on a software renderer gets a note too. The GPU's name is
    // read once, and again when the context comes back (perhaps on another card).
    const canvas = this.world.renderer.domElement;
    let softwareNote = softwareRendererNote(kind, readGpu(this.world.renderer.getContext()));
    const notes = (note: string) => [note, softwareNote].filter(Boolean).join(' ');
    let lastSupported = false;
    const checkVr = () => {
      const xr = navigator.xr;
      if (xr == null) {
        const { button, note } = vrSupportNote(kind, false, false);
        this.ui?.showEnterVr(button, note);
        return;
      }
      void xr
        .isSessionSupported('immersive-vr')
        .catch(() => false)
        .then((supported) => {
          lastSupported = supported;
          const { button, note } = vrSupportNote(kind, true, supported);
          this.ui?.showEnterVr(button, notes(note));
          if (supported) {
            prepareVr(this.world);
          }
        });
    };
    checkVr();
    const onContextRestored = () => {
      softwareNote = softwareRendererNote(kind, readGpu(this.world.renderer.getContext()));
      const { button, note } = vrSupportNote(kind, navigator.xr != null, lastSupported);
      this.ui?.showEnterVr(button, notes(note));
    };
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    navigator.xr?.addEventListener('devicechange', checkVr);
    window.addEventListener('focus', checkVr);
    // How a press of Enter VR is going, ticking each second while it starts.
    let vrTick: ReturnType<typeof setInterval> | undefined;
    const showVrStart = () => {
      const state = vrStartState();
      this.ui?.setVrStart(vrStartMessage(state, performance.now(), kind), state.phase === 'starting');
      if (state.phase === 'starting' && vrTick === undefined) {
        vrTick = setInterval(showVrStart, 1000);
      } else if (state.phase !== 'starting' && vrTick !== undefined) {
        clearInterval(vrTick);
        vrTick = undefined;
      }
    };
    // Browsers only start audio after a user gesture: any click, or entering VR.
    const resume = () => this.voice.resume();
    window.addEventListener('pointerdown', resume);
    this.cleanupFuncs.push(
      () => window.removeEventListener('pointerdown', resume),
      () => navigator.xr?.removeEventListener('devicechange', checkVr),
      () => window.removeEventListener('focus', checkVr),
      () => canvas.removeEventListener('webglcontextrestored', onContextRestored),
      onVrStart(showVrStart),
      () => clearInterval(vrTick),
      () => clearInterval(this.statsTimer),
      () => this.session.close(),
      () => this.voice.dispose(),
      () => this.ui?.dispose(),
      this.world.visibilityState.subscribe((v) => {
        this.ui?.show(v === VisibilityState.NonImmersive);
        if (v !== VisibilityState.NonImmersive) {
          this.voice.resume();
        }
        this.sendPresence();
      }),
      () => document.removeEventListener('visibilitychange', onPageVisibility),
      () => netLink.events.delete('presence'),
      () => netLink.events.delete('look'),
    );
    // The crewmate's coat colour, and their id for the crew's name (docs/crew-names.md).
    netLink.events.set('look', (event) => {
      setPeerId(event.id, this.session.peer?.name ?? '');
      const index = Number(event.color);
      if (Number.isInteger(index) && index >= 0 && index < CREW_COLORS.length && index !== this.remoteColor) {
        this.recolorRemote(index);
      }
    });
    // Spike S10: tell the crewmate when this player stops seeing the game
    // (headset off, Meta button, tab hidden). These events still fire while
    // the page's frames are paused.
    const onPageVisibility = () => this.sendPresence();
    document.addEventListener('visibilitychange', onPageVisibility);
    netLink.events.set('presence', (event) => {
      this.crewAway = event.away === true;
    });
    // The lobby only knows four-letter codes; anything else in the link is ignored.
    const code = settings.room ? normaliseRoomCode(settings.room) : null;
    if (code) {
      crewControls.join(code);
    }
  }

  /** Hidden page, headset off or asleep, or a system menu over the game. */
  private isAway(): boolean {
    const v = this.world.visibilityState.peek();
    return document.visibilityState === 'hidden' || v === VisibilityState.Hidden || v === VisibilityState.VisibleBlurred;
  }

  private sendPresence(): void {
    if (this.session?.state !== 'connected') {
      return;
    }
    const away = this.isAway();
    if (away !== this.sentAway) {
      this.sentAway = away;
      this.session.sendEvent({ t: 'presence', away });
    }
  }

  private join(room: string): void {
    this.room = room;
    crewControls.room = room;
    const name = settings.name || (settings.bot ? 'Practice crewmate' : `Crew ${Math.floor(Math.random() * 900 + 100)}`);
    this.session.join(lobbyBaseUrl(), room, name, this.color);
    this.voice.resume();
    void this.voice.startMic().then(() => this.showMic());
  }

  private toggleMute(): void {
    this.voice.setMuted(!this.voice.muted);
    this.showMic();
    console.info(`[Voice] ${this.voice.muted ? 'muted' : 'unmuted'}`);
  }

  private showMic(): void {
    const v = this.voice;
    this.ui?.setMic({ muted: v.muted, error: v.micError, on: v.micTrack !== null, permitted: v.permitted || !v.enabled });
    crewControls.micOn = v.micTrack !== null;
    crewControls.micMuted = v.muted;
    crewControls.micError = v.micError;
    crewControls.changed();
  }

  /** This player's coat colour, kept in the browser and shown to the crewmate. */
  private setColor(index: number): void {
    this.color = index;
    crewLook.color = index;
    crewControls.color = index;
    crewControls.changed();
    try {
      localStorage.setItem(COLOR_KEY, String(index));
    } catch {
      // Private browsing: the colour lasts for this visit only.
    }
    if (this.session.state === 'connected') {
      this.session.sendEvent({ t: 'look', color: index, id: crewIdentity.me });
    }
  }

  /** Dress the crewmate in coat colour `index`. */
  private recolorRemote(index: number): void {
    this.remoteColor = index;
    this.crewman.setColor(crewCoat(index));
    this.leftHand.setCoat(crewCoat(index));
    this.rightHand.setCoat(crewCoat(index));
  }

  private async logStats(): Promise<void> {
    await this.session.updateReport();
    const s = this.session.clock.stats;
    const r = this.session.report;
    console.info(
      `[Net] rtt ${s.srtt.toFixed(1)} ms (jitter ${s.jitter.toFixed(1)}), avatar delay ${this.delayMs.toFixed(0)} ms, ` +
        `pose packets ${r.received} lost ${r.lost}, voice buffer ${r.audioJitterBufferMs.toFixed(0)} ms lost ${r.audioLost} ` +
        `concealed ${(r.audioConcealed * 100).toFixed(1)}%, route ${r.candidates}`,
    );
  }

  private leave(): void {
    this.session.close();
    this.room = '';
    crewControls.room = '';
    crewControls.changed();
  }

  private createRemoteAvatar(): void {
    // Until the crewmate says which coat colour they picked.
    const index = this.remoteColor;
    this.crewman = new Crewman(crewCoat(index), index);
    this.leftHand = createAvatarHand(index, 'left');
    this.rightHand = createAvatarHand(index, 'right');
    for (const object of [this.crewman.head, this.crewman.body, this.leftHand.mesh, this.rightHand.mesh]) {
      object.visible = false;
      this.world.createTransformEntity(object);
    }
  }

  private onPacket(view: DataView): void {
    if (!decodePose(view, this.header, this.incoming)) {
      netLink.handlers.get(view.getUint8(0))?.(view);
      return;
    }
    this.accept(this.header.seq, this.header.timeMs, this.incoming);
  }

  private accept(seq: number, peerTimeMs: number, pose: AvatarPose): void {
    const report = this.session.report;
    if (this.lastSeq >= 0) {
      if (!seqNewer(seq, this.lastSeq)) {
        return; // late duplicate or reordered packet: the buffer already has newer
      }
      report.lost += ((seq - this.lastSeq) & 0xffff) - 1;
    }
    this.lastSeq = seq;
    report.received++;
    this.received++;
    if (this.session.clock.stats.samples === 0) {
      return; // no clock offset yet, so the timestamp can't be placed
    }
    const now = performance.now();
    const sentLocal = this.session.clock.toLocal(peerTimeMs);
    const transit = now - sentLocal;
    this.transit = Number.isNaN(this.transit) ? transit : this.transit + (transit - this.transit) / 16;
    if (!Number.isNaN(this.lastArrival)) {
      this.packetInterval += (Math.min(now - this.lastArrival, 500) - this.packetInterval) / 16;
      this.arrivalJitter += (Math.abs(transit - this.lastTransit) - this.arrivalJitter) / 16;
    }
    this.lastArrival = now;
    this.lastTransit = transit;
    this.buffer.push(sentLocal, pose);
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const session = this.session;
    netLink.connected = session.state === 'connected';
    netLink.isHost = session.isHost || !netLink.connected;
    netLink.haveRemote = false;
    netLink.clockSynced = netLink.connected && session.clock.stats.samples > 0;
    // The AI crewmate sits in the other seat while this player is alone with it on (docs/ai-crewmate.md).
    seating.ai =
      !netLink.connected &&
      (settings.aicrew || seating.aiOn) &&
      !settings.bot &&
      !seating.aiOff &&
      !seating.atHq &&
      netLink.aiPose !== null;
    seating.crewHere = netLink.connected || seating.ai;
    this.updatePresence(session.state, performance.now());
    if (session.state !== 'connected') {
      if (seating.ai && this.drawAi(delta)) return;
      if (this.crewman.head.visible) {
        this.setRemoteVisible(false, 0);
      }
      return;
    }
    const stats = session.clock.stats;
    perf.rttMs = stats.srtt;

    // Send this player's pose at 45 Hz.
    this.sendAccumulator += delta;
    if (this.sendAccumulator >= 1 / SEND_HZ) {
      this.sendAccumulator = Math.min(this.sendAccumulator - 1 / SEND_HZ, 1 / SEND_HZ);
      const now = performance.now();
      const test = this.testPose;
      const pose = test === null ? this.readLocalPose() : this.local;
      if (test !== null) {
        copyAvatar(withFingers(typeof test === 'function' ? test(now) : test), this.local);
      }
      for (const key in netLink.extraFlags) {
        pose.flags |= netLink.extraFlags[key];
      }
      if (netLink.headOverride) {
        copyPose(netLink.headOverride(now), pose.head);
      }
      if (netLink.handOverride.left || netLink.handOverride.right) {
        // Scripted hands (the practice crewmate, tests) give only a position:
        // hold them as a player would, facing the way the head does.
        this.tmpQuat.set(pose.head.qx, pose.head.qy, pose.head.qz, pose.head.qw);
        this.tmpEuler.setFromQuaternion(this.tmpQuat, 'YXZ');
        this.scriptedGrip.setFromAxisAngle(this.yAxis, this.tmpEuler.y).multiply(this.gripPitch);
      }
      if (netLink.handOverride.left) {
        copyPose(netLink.handOverride.left(now), pose.left);
        this.holdScripted(pose.left);
        const holding = netLink.scriptedSqueeze.left;
        copyCurls(holding ? SCRIPTED_HOLDING : SCRIPTED_RELAXED, pose.leftFingers);
      }
      if (netLink.handOverride.right) {
        copyPose(netLink.handOverride.right(now), pose.right);
        this.holdScripted(pose.right);
        const holding = netLink.scriptedSqueeze.right;
        copyCurls(holding ? SCRIPTED_HOLDING : SCRIPTED_RELAXED, pose.rightFingers);
      }
      // A test pose's hands hold nothing.
      pose.holds = test === null ? sentHoldKind(handUse.left) | (sentHoldKind(handUse.right) << 4) : 0;
      if (test === null || netLink.feetOverride) {
        pose.feet = netLink.feetOverride ? netLink.feetOverride(now) : netLink.feet;
      }
      const length = encodePose(this.sendBuffer, this.seq, now, pose);
      this.seq = (this.seq + 1) & 0xffff;
      session.sendUnreliable(this.sendBuffer, length);
      this.sent++;
    }

    // Draw the crewmate a little in the past.
    this.delayMs = Math.max(0, this.transit) + bufferDelayMs(this.packetInterval, this.arrivalJitter);
    if (this.buffer.count > 0 && this.buffer.sample(performance.now() - this.delayMs, this.remote)) {
      this.haveRemote = true;
      netLink.haveRemote = true;
      netLink.remoteAtMs = performance.now() - this.delayMs;
      this.applyRemote(delta);
      this.placeVoice();
    }
  }

  /** The AI crewmate: its pose as it is now (no network, no delay), drawn as a crewmate's. False if it has none to show. */
  private drawAi(dt: number): boolean {
    const r = this.remote;
    const squeeze = this.aiSqueeze;
    if (!netLink.aiPose?.(r, squeeze)) return false;
    // A scarf of another colour from this player's.
    const color = (crewControls.color + Math.floor(CREW_COLORS.length / 2)) % CREW_COLORS.length;
    if (this.remoteColor !== color) this.recolorRemote(color);
    // Its hands are scripted: held as a player would, facing the way the head does.
    this.tmpQuat.set(r.head.qx, r.head.qy, r.head.qz, r.head.qw);
    this.tmpEuler.setFromQuaternion(this.tmpQuat, 'YXZ');
    this.scriptedGrip.setFromAxisAngle(this.yAxis, this.tmpEuler.y).multiply(this.gripPitch);
    this.holdScripted(r.left);
    this.holdScripted(r.right);
    copyCurls(squeeze.left ? SCRIPTED_HOLDING : SCRIPTED_RELAXED, r.leftFingers);
    copyCurls(squeeze.right ? SCRIPTED_HOLDING : SCRIPTED_RELAXED, r.rightFingers);
    this.haveRemote = true;
    netLink.haveRemote = true;
    netLink.remoteAtMs = performance.now();
    this.applyRemote(dt);
    return true;
  }
  private readonly aiSqueeze = { left: false, right: false };

  /** Whether the crewmate is here, from the session's state and how long ago anything arrived from them. */
  private updatePresence(state: SessionState, now: number): void {
    crewPresence.update(
      state,
      // The session reports its first state while it is still being made.
      this.session ? this.session.reconnecting : false,
      this.crewAway,
      Number.isNaN(this.lastArrival) ? now - this.connectedAt : now - this.lastArrival,
    );
  }

  /** Hear the crewmate's voice from their mouth, relative to this player's head. */
  private placeVoice(): void {
    const immersive = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    const head = immersive ? this.player.head : this.camera;
    head.updateWorldMatrix(true, false);
    head.matrixWorld.decompose(this.listenerPos, this.listenerQuat, this.tmpScale);
    this.forward.set(0, 0, -1).applyQuaternion(this.listenerQuat);
    this.up.set(0, 1, 0).applyQuaternion(this.listenerQuat);
    this.voice.setListener(this.listenerPos, this.forward, this.up);
    const h = this.remote.head;
    this.tmpQuat.set(h.qx, h.qy, h.qz, h.qw);
    this.mouth.set(0, -0.08, -0.06).applyQuaternion(this.tmpQuat);
    this.mouth.x += h.px;
    this.mouth.y += h.py;
    this.mouth.z += h.pz;
    this.voice.setSource(this.mouth);
  }

  private holdScripted(hand: PoseSample): void {
    hand.qx = this.scriptedGrip.x;
    hand.qy = this.scriptedGrip.y;
    hand.qz = this.scriptedGrip.z;
    hand.qw = this.scriptedGrip.w;
  }

  private readLocalPose(): AvatarPose {
    const player = this.player;
    const immersive = this.world.visibilityState.peek() !== VisibilityState.NonImmersive;
    readWorldPose(immersive ? player.head : this.camera, this.local.head, this.tmpPos, this.tmpQuat, this.tmpScale);
    const xr = this.input.xr;
    let flags = 0;
    if (immersive && seating.outsideShown) {
      // Standing outside the tank at HQ (docs/game-menu.md): the crewmate sees this player sitting still in their seat, hands down.
      this.sitStill(this.local.head);
      this.local.flags = 0;
      copyCurls(handCurls.left, this.local.leftFingers);
      copyCurls(handCurls.right, this.local.rightFingers);
      return this.local;
    }
    if (immersive && xr.getPrimaryInputSource('left')) {
      readWorldPose(player.gripSpaces.left, this.local.left, this.tmpPos, this.tmpQuat, this.tmpScale);
      flags |= FLAG_LEFT_TRACKED;
    }
    if (immersive && xr.getPrimaryInputSource('right')) {
      readWorldPose(player.gripSpaces.right, this.local.right, this.tmpPos, this.tmpQuat, this.tmpScale);
      flags |= FLAG_RIGHT_TRACKED;
    }
    this.local.flags = flags;
    copyCurls(handCurls.left, this.local.leftFingers);
    copyCurls(handCurls.right, this.local.rightFingers);
    return this.local;
  }

  /** `head` at this player's seat's eye point, facing the seat's way. */
  private sitStill(head: PoseSample): void {
    const seat = seatAs(seating.mine, seating.convoyShown);
    const eye = seatToHull(seat, seating.turretYaw, seat.eye, this.stillEye);
    head.px = eye[0];
    head.py = eye[1] + seat.sitUp;
    head.pz = eye[2];
    this.stillEuler.set(0, seat.frame === 'turret' ? seating.turretYaw : 0, 0);
    this.tmpQuat.setFromEuler(this.stillEuler);
    head.qx = this.tmpQuat.x;
    head.qy = this.tmpQuat.y;
    head.qz = this.tmpQuat.z;
    head.qw = this.tmpQuat.w;
  }
  private readonly stillEye: [number, number, number] = [0, 0, 0];
  private readonly stillEuler = new Euler(0, 0, 0, 'YXZ');

  private applyRemote(dt: number): void {
    const r = this.remote;
    setFromPose(this.crewman.head, r.head);
    // The body sits in the crewmate's seat, facing its way: the driver's raised in the convoy position (docs/convoy-seat.md).
    const seat = seatAs(seating.crew, seating.crewConvoy);
    const seatYaw = seat.frame === 'turret' ? seating.turretYaw : 0;
    seatToHull(seat, seating.turretYaw, hipPoint(seat, this.hip), this.hip);
    // The spine leans from the hips towards the head, and the neck joins them (F1.1b).
    const h = this.headAt;
    h[0] = r.head.px;
    h[1] = r.head.py;
    h[2] = r.head.pz;
    const q = this.headQuat;
    q[0] = r.head.qx;
    q[1] = r.head.qy;
    q[2] = r.head.qz;
    q[3] = r.head.qw;
    solveSeatedBody(h, q, this.hip, seatYaw, this.crewman.body.visible ? dt : 0, this.body);
    this.crewEye.set(h[0], h[1], h[2]);
    this.crewTurn.set(q[0], q[1], q[2], q[3]);
    this.crewman.pose(this.hip, CREW_HIP_HEIGHT, seatYaw, this.crewEye, this.crewTurn, this.body);
    setFromPose(this.leftHand.mesh, r.left);
    setFromPose(this.rightHand.mesh, r.right);
    // Their fingers are posed, and hands locked to what they hold, in lockCrewHands.
    this.setRemoteVisible(true, r.flags);
  }

  /**
   * Draw the crewmate's hands on whatever they hold (grip locking). Run late
   * in the frame (OwnHandsSystem calls it), once the controls have moved.
   */
  lockCrewHands(dt: number): void {
    if (!netLink.haveRemote) {
      return;
    }
    const r = this.remote;
    for (const side of ['left', 'right'] as const) {
      const hand = side === 'left' ? this.leftHand : this.rightHand;
      if (!hand.mesh.visible) {
        continue;
      }
      const kind = (r.holds >> (side === 'left' ? 0 : 4)) & 15;
      const p = side === 'left' ? r.left : r.right;
      this.tmpPos.set(p.px, p.py, p.pz);
      this.tmpQuat.set(p.qx, p.qy, p.qz, p.qw);
      const curls = copyCurls(side === 'left' ? r.leftFingers : r.rightFingers, this.crewCurls[side]);
      this.crewLocks[side].update(dt, kind, this.tmpPos, this.tmpQuat, hand.mesh.position, hand.mesh.quaternion, curls);
      hand.pose(curls);
    }
    // The arms reach into the gauntlets where they were drawn (F6.3b), or rest on the thighs.
    if (this.crewman.body.visible) {
      this.reachInto(this.leftHand);
      this.reachInto(this.rightHand);
    }
  }

  private reachInto(hand: PosedHand): void {
    if (hand.mesh.visible) {
      hand.cuff(this.cuffAt, this.cuffOpens);
      this.crewman.reach(hand.side, this.cuffAt, this.cuffOpens);
    } else {
      this.crewman.reach(hand.side, null, null);
    }
  }

  private setRemoteVisible(visible: boolean, flags: number): void {
    this.crewman.setVisible(visible);
    this.leftHand.mesh.visible = visible && (flags & FLAG_LEFT_TRACKED) !== 0;
    this.rightHand.mesh.visible = visible && (flags & FLAG_RIGHT_TRACKED) !== 0;
  }
}

/** A test pose from a script may leave out the fingers: draw those hands as fists. */
function withFingers(pose: AvatarPose): AvatarPose {
  const p = pose as Partial<Pick<AvatarPose, 'leftFingers' | 'rightFingers' | 'holds'>> & AvatarPose;
  p.leftFingers ??= setCurls({} as FingerCurls, 1, 1, 1);
  p.rightFingers ??= setCurls({} as FingerCurls, 1, 1, 1);
  p.holds ??= 0;
  p.feet ??= 0;
  return p;
}

function readWorldPose(object: Object3D, out: PoseSample, pos: Vector3, quat: Quaternion, scale: Vector3): void {
  object.updateWorldMatrix(true, false);
  object.matrixWorld.decompose(pos, quat, scale);
  out.px = pos.x;
  out.py = pos.y;
  out.pz = pos.z;
  out.qx = quat.x;
  out.qy = quat.y;
  out.qz = quat.z;
  out.qw = quat.w;
}

/** The crewman's hips over the floor: the driver's seat's, in either seat, as the legs were drawn before (F1.1b). */
const CREW_HIP_HEIGHT = hipPoint(SEATS.driver, [0, 0, 0])[1] - SEATS.driver.floorY;

function setFromPose(object: Object3D, p: PoseSample): void {
  object.position.set(p.px, p.py, p.pz);
  object.quaternion.set(p.qx, p.qy, p.qz, p.qw);
}
