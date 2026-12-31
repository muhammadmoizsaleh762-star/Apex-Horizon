import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  computeEffectiveStats,
  getCarById,
  type CameraMode,
  type CarCustomization,
  type CarUpgrades,
  type ControlBindings,
  type LobbyPlayerSummary,
  type MapId,
  type RacerTelemetry,
  type TimeOfDayId,
  type WeatherId,
} from '../shared/gameData';
import { findClosestTrackPoint, getSpawnTransform } from '../shared/trackData';
import { computeRacePosition } from '../shared/trackSpatialIndex';
import { buildCarMesh, type CarRig } from './carBuilder';
import { buildCrowdSystem, type CrowdSystem } from './crowdSystem';
import { detectMobileOrTablet } from './deviceDetect';
import { buildInteriorView, type InteriorViewRig } from './interiorView';
import { stepHandbrakeAndDrift, stepLongitudinalSpeed } from './physicsMath';
import { RobotDriver } from './robotDriver';
import {
  applyShowroomDrag,
  applyShowroomZoom,
  SHOWROOM_LIMITS,
} from './showroomCamera';
import { SoundEngine } from './soundEngine';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { buildTrackWorld, type BuiltTrack } from './trackBuilder';
import { createOutdoorEnvironmentMap, WeatherSystem } from './weatherSystem';

export interface HudTelemetrySnapshot {
  speedKmh: number;
  maxSpeedKmh: number;
  gear: number; // -1 = R, 1..6
  gearLabel: string;
  transmission: 'auto' | 'manual';
  redline: boolean;
  rpmNorm: number;
  nitrousPct: number;
  nitrousActive: boolean;
  catchUpActive: boolean;
  catchUpPct: number;
  handbraking: boolean;
  drifting: boolean;
  liveDriftPoints: number;
  driftCombo: number;
  totalDriftScore: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  wrongWay: boolean;
  elapsedMs: number;
  activeWeather: 'sunny' | 'rain' | 'autumn' | 'snow';
  minimapPoints: { x: number; z: number }[];
  minimapRacers: { id: string; x: number; z: number; isSelf: boolean; color: string }[];
  driftEvent: { id: number; text: string; color: string } | null;
}

export interface RacingEngineConfig {
  mode: 'showroom' | 'race';
  mapId: MapId;
  weather: WeatherId;
  timeOfDay: TimeOfDayId;
  laps: number;
  selfId: string;
  carId: string;
  customization: CarCustomization;
  upgrades: CarUpgrades;
  controls: ControlBindings;
  transmission: 'auto' | 'manual';
  steeringSensitivity: number;
  cameraMode: CameraMode;
  countdownActive: boolean;
  raceActive: boolean;
  players: LobbyPlayerSummary[];
}

interface RemoteCarEntry {
  rig: CarRig;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  speed: number;
  steer: number;
  drifting: boolean;
  nitrous: boolean;
  braking: boolean;
  color: string;
  carKey: string;
  wheelSpin: number;
}

interface SmokeParticle {
  mesh: THREE.Sprite;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  isSpark: boolean;
  active: boolean;
}

interface ShockRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  active: boolean;
}

const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _skidDummy = new THREE.Object3D();
const MAX_SKIDMARKS = 260;

function buildCarKey(carId: string, c: CarCustomization): string {
  return `${carId}|${c.paintColor}|${c.spoiler}|${c.rims}|${c.hood}|${c.underglow}|${c.caliper}`;
}

export class RacingEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private composerTarget: THREE.WebGLRenderTarget | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fillLight: THREE.DirectionalLight;
  private weatherSystem: WeatherSystem;
  private sound: SoundEngine;
  private isSoftwareGl: boolean;
  private isMobilePerf: boolean;
  private dynamicPixelRatio = 1;
  private emaFrameMs = 16.67;
  private perfWarmupFrames = 0;
  private lowPerfMode = false;
  private shadowFrame = 0;
  private finishPhotoDataUrl: string | null = null;
  private captureCanvas: HTMLCanvasElement | null = null;
  private envKey = '';
  private currentEnvTex: THREE.Texture | null = null;

  private builtTrack: BuiltTrack | null = null;
  private crowdSystem: CrowdSystem | null = null;
  private crowdExcitement = 0;
  private interiorView: InteriorViewRig;
  private robotDriver = new RobotDriver();
  private currentMapId: MapId | null = null;
  private playerRig: CarRig | null = null;
  private playerCarKey = '';
  private remoteCars = new Map<string, RemoteCarEntry>();

  private smokePool: SmokeParticle[] = [];
  private smokeCursor = 0;

  // Persistent rubber tire skidmark pool
  private skidMesh: THREE.InstancedMesh;
  private skidCursor = 0;
  private skidTimer = 0;

  // Nitro shockwave ring pool
  private shockRings: ShockRing[] = [];
  private shockCursor = 0;
  private wasNitrousActive = false;

  // 3D Speed-line streak tunnel around camera during Nitro / high speed
  private speedLines: THREE.LineSegments;
  private speedLinePositions: Float32Array;
  private speedLineSeeds: { angle: number; radius: number; z: number; len: number; speed: number }[] = [];

  private config: RacingEngineConfig;
  private onHudUpdate: (snap: HudTelemetrySnapshot) => void;
  private onTelemetryEmit: (data: RacerTelemetry & { finished: boolean }) => void;
  private onCameraCycle?: (next: CameraMode) => void;
  private onTransmissionChange?: (next: 'auto' | 'manual') => void;
  private onOpenChat?: () => void;
  private currentAutoGear = 1;
  private lastAppliedFov = 60;

  // Player physics state
  private px = 0;
  private py = 0;
  private pz = 0;
  private yaw = 0;
  private vx = 0;
  private vz = 0;
  private steerAngle = 0;
  private driftBlend = 0; // Smooth 0->1 progressive handbrake drift state
  private wheelSpin = 0;
  private bodyRoll = 0;
  private bodyPitch = 0;
  private camYaw = 0;
  private nitrousAmount = 100;
  private nitrousActive = false;
  private catchUpFactor = 0;
  private shiftKick = 0;
  private lastTotalProgress = 0;
  private lastInteriorPaint = '';
  private drifting = false;
  private liveDriftPoints = 0;
  private driftCombo = 1;
  private driftHoldTimer = 0;
  private driftDuration = 0;
  private driftExitBoostTimer = 0;
  private wasHandbrake = false;
  private totalDriftScore = 0;
  private manualGear = 1;
  private currentLap = 1;
  private maxCheckpoint = 0;
  private lastFraction = 0.99;
  private trackHintIdx = 0;
  private finishedEmitted = false;
  private raceElapsedLocal = 0;
  private wrongWay = false;
  private cameraShake = 0;
  private showroomAngle: number = SHOWROOM_LIMITS.defaultYaw;
  private showroomTargetAngle: number = SHOWROOM_LIMITS.defaultYaw;
  private showroomPitch: number = SHOWROOM_LIMITS.defaultPitch;
  private showroomTargetPitch: number = SHOWROOM_LIMITS.defaultPitch;
  private showroomDist: number = SHOWROOM_LIMITS.defaultDist;
  private showroomTargetDist: number = SHOWROOM_LIMITS.defaultDist;
  private showroomDragging = false;
  private showroomLastX = 0;
  private showroomLastY = 0;
  private showroomPointerId: number | null = null;
  private showroomIdleTimer = 0;
  private showroomActivePointers = new Map<number, { x: number; y: number }>();
  private showroomLastPinchDist: number | null = null;
  private smokeTimer = 0;
  private sparkTimer = 0;
  private hudEmitTimer = 0;
  private netEmitTimer = 0;
  private driftEventId = 0;
  private latestDriftEvent: { id: number; text: string; color: string } | null = null;
  private minimapOutline: { x: number; z: number }[] = [];

  // Input state
  private keys = new Set<string>();
  private chatOpen = false;
  private touchInput = { throttle: false, brake: false, left: false, right: false, drift: false, nitrous: false };

  private frameId = 0;
  private lastFrameTime = performance.now();
  private disposed = false;
  private remoteTelemetryMap = new Map<string, RacerTelemetry>();
  private opponentProgressBuf: number[] = [];
  private minimapDotPool: { id: string; x: number; z: number; isSelf: boolean; color: string }[] = [];
  private minimapRacersBuf: { id: string; x: number; z: number; isSelf: boolean; color: string }[] = [];
  private lastKnownPosition = 1;

  constructor(
    container: HTMLElement,
    initialConfig: RacingEngineConfig,
    sound: SoundEngine,
    callbacks: {
      onHudUpdate: (snap: HudTelemetrySnapshot) => void;
      onTelemetryEmit: (data: RacerTelemetry & { finished: boolean }) => void;
      onCameraCycle?: (next: CameraMode) => void;
      onTransmissionChange?: (next: 'auto' | 'manual') => void;
      onOpenChat?: () => void;
      onLoadProgress?: (pct: number, label: string) => void;
    },
  ) {
    const reportLoad = (pct: number, label: string) => {
      callbacks.onLoadProgress?.(pct, label);
    };
    reportLoad(10, 'Initializing 3D renderer...');
    this.container = container;
    this.config = initialConfig;
    this.sound = sound;
    this.onHudUpdate = callbacks.onHudUpdate;
    this.onTelemetryEmit = callbacks.onTelemetryEmit;
    this.onCameraCycle = callbacks.onCameraCycle;
    this.onTransmissionChange = callbacks.onTransmissionChange;
    this.onOpenChat = callbacks.onOpenChat;

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.isMobilePerf = detectMobileOrTablet();
    this.dynamicPixelRatio = this.isSoftwareGl || this.isMobilePerf ? 1 : Math.min(window.devicePixelRatio || 1, 1.35);

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isMobilePerf,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(this.dynamicPixelRatio);
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x28365c);
    scene.fog = new THREE.FogExp2(0xd88c5c, 0.00145);
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(
      60,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.2,
      680,
    );

    this.hemiLight = new THREE.HemisphereLight(0xf5a673, 0x26322b, 0.85);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffb162, 2.5);
    this.sunLight.position.set(55, 42, -55);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(
      this.isSoftwareGl || this.isMobilePerf ? 1024 : 2048,
      this.isSoftwareGl || this.isMobilePerf ? 1024 : 2048,
    );
    this.sunLight.shadow.camera.left = -95;
    this.sunLight.shadow.camera.right = 95;
    this.sunLight.shadow.camera.top = 95;
    this.sunLight.shadow.camera.bottom = -95;
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 360;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.06;
    this.sunLight.shadow.radius = 2.2;
    scene.add(this.sunLight, this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(0x94a3b8, 0.45);
    this.fillLight.position.set(-40, 25, 35);
    scene.add(this.fillLight);

    // Lightweight HDR Emissive Bloom pipeline (desktop non-software GPUs only; mobile uses native ACES pass)
    if (!this.isSoftwareGl && !this.isMobilePerf) {
      const cw = Math.max(1, container.clientWidth || window.innerWidth);
      const ch = Math.max(1, container.clientHeight || window.innerHeight);
      const pr = this.dynamicPixelRatio;
      this.composerTarget = new THREE.WebGLRenderTarget(Math.floor(cw * pr), Math.floor(ch * pr), {
        type: THREE.HalfFloatType,
        samples: 0,
      });
      this.composer = new EffectComposer(renderer, this.composerTarget);
      this.composer.setPixelRatio(pr);
      this.composer.setSize(cw, ch);
      this.composer.addPass(new RenderPass(scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(cw * 0.35)), Math.max(1, Math.floor(ch * 0.35))),
        0.3,
        0.42,
        1.18,
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    reportLoad(32, 'Generating surface textures & lighting...');
    this.textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    this.weatherSystem = new WeatherSystem(scene, this.sunLight, this.hemiLight, this.fillLight, this.isMobilePerf);
    this.updateEnvironmentIfNeeded();

    // Smoke & Nitro spark sprite pool
    for (let i = 0; i < 96; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.textures.smokeMap,
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      scene.add(sprite);
      this.smokePool.push({ mesh: sprite, life: 0, maxLife: 0.7, vx: 0, vy: 0, vz: 0, isSpark: false, active: false });
    }

    // Persistent asphalt tire skidmark InstancedMesh
    const skidGeo = new THREE.PlaneGeometry(0.32, 1.35);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      map: this.textures.skidMap,
      color: 0x09090b,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, MAX_SKIDMARKS);
    this.skidMesh.frustumCulled = false;
    _skidDummy.position.set(0, -500, 0);
    _skidDummy.updateMatrix();
    for (let i = 0; i < MAX_SKIDMARKS; i++) this.skidMesh.setMatrixAt(i, _skidDummy.matrix);
    this.skidMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.skidMesh);

    // Soft feathered cyan Nitro ignition energy pulse discs
    for (let i = 0; i < 4; i++) {
      const rGeo = new THREE.PlaneGeometry(2.2, 2.2);
      const rMat = new THREE.MeshBasicMaterial({
        map: this.textures.glowMap,
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(rGeo, rMat);
      ring.visible = false;
      scene.add(ring);
      this.shockRings.push({ mesh: ring, life: 0, maxLife: 0.44, active: false });
    }

    // 3D Camera-Space Radial Speed Lines pushed to frame perimeter during Nitro only
    const lineCount = 34;
    this.speedLinePositions = new Float32Array(lineCount * 6);
    for (let i = 0; i < lineCount; i++) {
      this.speedLineSeeds.push({
        angle: (i / lineCount) * Math.PI * 2 + Math.random() * 0.2,
        radius: 2.8 + Math.random() * 2.4,
        z: -2 - Math.random() * 14,
        len: 1.8 + Math.random() * 2.6,
        speed: 30 + Math.random() * 18,
      });
    }
    const slGeo = new THREE.BufferGeometry();
    slGeo.setAttribute('position', new THREE.BufferAttribute(this.speedLinePositions, 3));
    const slMat = new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.speedLines = new THREE.LineSegments(slGeo, slMat);
    this.speedLines.frustumCulled = false;
    this.camera.add(this.speedLines);
    this.interiorView = buildInteriorView(0xef4444);
    this.camera.add(this.interiorView.group);
    scene.add(this.camera);

    reportLoad(56, 'Building circuit terrain & atmosphere...');
    this.rebuildWorldIfNeeded();
    reportLoad(78, 'Assembling car & cockpit...');
    this.rebuildPlayerCarIfNeeded();
    this.placeAtSpawn();
    reportLoad(92, 'Compiling WebGL shaders...');
    if (!this.isSoftwareGl) {
      renderer.compile(scene, this.camera);
    }
    reportLoad(100, 'Ready to race');

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', this.handleShowroomPointerDown);
    dom.addEventListener('pointermove', this.handleShowroomPointerMove);
    dom.addEventListener('pointerup', this.handleShowroomPointerUp);
    dom.addEventListener('pointercancel', this.handleShowroomPointerUp);
    dom.addEventListener('wheel', this.handleShowroomWheel, { passive: false });
    dom.addEventListener('dblclick', this.handleShowroomDoubleClick);

    this.lastFrameTime = performance.now();
    this.tick();
  }

  public getLastFinishPhoto(): string | null {
    return this.finishPhotoDataUrl;
  }

  public captureFinishPhoto(): string | null {
    if (this.disposed) return null;
    try {
      const wasHood = this.config.cameraMode === 'hood';
      const savedPos = this.camera.position.clone();
      const savedQuat = this.camera.quaternion.clone();
      const savedFov = this.camera.fov;
      const savedRootVis = this.playerRig?.root.visible ?? true;
      const savedInteriorVis = this.interiorView.group.visible;

      // If player finished in cockpit view, pull back to a heroic rear-3/4 angle so their car is clearly visible in the photo
      if (wasHood && this.playerRig) {
        this.playerRig.root.visible = true;
        this.interiorView.group.visible = false;
        const fx = Math.sin(this.yaw);
        const fz = Math.cos(this.yaw);
        const rx = -fz;
        const rz = fx;
        this.camera.position.set(this.px - fx * 6.4 + rx * 2.1, this.py + 2.2, this.pz - fz * 6.4 + rz * 2.1);
        this.camera.lookAt(this.px + fx * 1.6, this.py + 1.0, this.pz + fz * 1.6);
        this.camera.fov = 52;
        this.camera.updateProjectionMatrix();
      }

      // Synchronous direct render guarantees a non-blank frame without preserveDrawingBuffer overhead
      this.renderer.render(this.scene, this.camera);

      const src = this.renderer.domElement;
      const maxW = 920;
      const scale = src.width > maxW ? maxW / src.width : 1;
      const w = Math.max(320, Math.round(src.width * scale));
      const h = Math.max(180, Math.round(src.height * scale));
      if (!this.captureCanvas) {
        this.captureCanvas = document.createElement('canvas');
      }
      this.captureCanvas.width = w;
      this.captureCanvas.height = h;
      const ctx = this.captureCanvas.getContext('2d');
      let dataUrl: string | null = null;
      if (ctx) {
        ctx.drawImage(src, 0, 0, w, h);
        dataUrl = this.captureCanvas.toDataURL('image/jpeg', 0.86);
      }

      if (wasHood && this.playerRig) {
        this.playerRig.root.visible = savedRootVis;
        this.interiorView.group.visible = savedInteriorVis;
        this.camera.position.copy(savedPos);
        this.camera.quaternion.copy(savedQuat);
        this.camera.fov = savedFov;
        this.camera.updateProjectionMatrix();
      }

      this.finishPhotoDataUrl = dataUrl;
      return dataUrl;
    } catch {
      return null;
    }
  }

  private handleShowroomPointerDown = (e: PointerEvent): void => {
    if (this.config.mode !== 'showroom') return;
    this.showroomActivePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.showroomIdleTimer = 0;
    if (this.showroomActivePointers.size === 1) {
      this.showroomDragging = true;
      this.showroomPointerId = e.pointerId;
      this.showroomLastX = e.clientX;
      this.showroomLastY = e.clientY;
      this.renderer.domElement.setPointerCapture?.(e.pointerId);
    } else if (this.showroomActivePointers.size === 2) {
      this.showroomDragging = false;
      const pts = Array.from(this.showroomActivePointers.values());
      this.showroomLastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  };

  private handleShowroomPointerMove = (e: PointerEvent): void => {
    if (this.config.mode !== 'showroom') return;
    if (this.showroomActivePointers.has(e.pointerId)) {
      this.showroomActivePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (this.showroomActivePointers.size === 2) {
      const pts = Array.from(this.showroomActivePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (this.showroomLastPinchDist !== null) {
        const next = applyShowroomZoom(
          { yaw: this.showroomTargetAngle, pitch: this.showroomTargetPitch, dist: this.showroomTargetDist },
          (this.showroomLastPinchDist - dist) * 4.2,
        );
        this.showroomTargetDist = next.dist;
      }
      this.showroomLastPinchDist = dist;
      this.showroomIdleTimer = 0;
      return;
    }
    if (!this.showroomDragging || e.pointerId !== this.showroomPointerId) return;
    const dx = e.clientX - this.showroomLastX;
    const dy = e.clientY - this.showroomLastY;
    this.showroomLastX = e.clientX;
    this.showroomLastY = e.clientY;
    const next = applyShowroomDrag(
      { yaw: this.showroomTargetAngle, pitch: this.showroomTargetPitch, dist: this.showroomTargetDist },
      dx,
      dy,
    );
    this.showroomTargetAngle = next.yaw;
    this.showroomTargetPitch = next.pitch;
    this.showroomIdleTimer = 0;
  };

  private handleShowroomPointerUp = (e: PointerEvent): void => {
    this.showroomActivePointers.delete(e.pointerId);
    if (this.showroomActivePointers.size < 2) {
      this.showroomLastPinchDist = null;
    }
    if (e.pointerId === this.showroomPointerId) {
      this.showroomDragging = false;
      this.showroomPointerId = null;
    }
  };

  private handleShowroomWheel = (e: WheelEvent): void => {
    if (this.config.mode !== 'showroom') return;
    e.preventDefault();
    const next = applyShowroomZoom(
      { yaw: this.showroomTargetAngle, pitch: this.showroomTargetPitch, dist: this.showroomTargetDist },
      e.deltaY,
    );
    this.showroomTargetDist = next.dist;
    this.showroomIdleTimer = 0;
  };

  private handleShowroomDoubleClick = (): void => {
    if (this.config.mode !== 'showroom') return;
    this.showroomTargetAngle = SHOWROOM_LIMITS.defaultYaw;
    this.showroomTargetPitch = SHOWROOM_LIMITS.defaultPitch;
    this.showroomTargetDist = SHOWROOM_LIMITS.defaultDist;
    this.showroomIdleTimer = 0;
  };

  private getAdaptiveFov(baseVerticalFov: number): number {
    if (this.camera.aspect >= 1) return baseVerticalFov;
    return Math.min(92, baseVerticalFov + (1 - this.camera.aspect) * 44);
  }

  private updateEnvironmentIfNeeded(): void {
    const key = `${this.config.mapId}|${this.config.timeOfDay}`;
    if (key === this.envKey) return;
    this.envKey = key;
    if (this.currentEnvTex) this.currentEnvTex.dispose();
    this.currentEnvTex = createOutdoorEnvironmentMap(this.renderer, this.config.timeOfDay, this.config.mapId);
    this.scene.environment = this.currentEnvTex;
  }

  public setChatOpen(open: boolean): void {
    this.chatOpen = open;
    if (open) this.keys.clear();
  }

  public setTouchInput(partial: Partial<typeof this.touchInput>): void {
    Object.assign(this.touchInput, partial);
  }

  public updateConfig(next: RacingEngineConfig): void {
    const prevMode = this.config.mode;
    const prevMap = this.config.mapId;
    const prevRaceActive = this.config.raceActive;
    const prevCountdown = this.config.countdownActive;
    this.config = next;

    this.updateEnvironmentIfNeeded();
    this.rebuildWorldIfNeeded();
    this.rebuildPlayerCarIfNeeded();
    this.syncRemoteCarsMeta();

    if (
      (next.mode === 'race' && prevMode !== 'race') ||
      (next.countdownActive && !prevCountdown) ||
      (next.mode === 'race' && prevMap !== next.mapId)
    ) {
      this.resetRaceState();
    }
    if (next.mode === 'showroom' && prevMode === 'race') {
      this.placeAtSpawn();
      this.sound.updateTelemetry({
        active: false, speedKmh: 0, maxSpeedKmh: 200, throttle: false, drifting: false, driftIntensity: 0, nitrous: false, raining: false,
      });
    }
    if (next.raceActive && !prevRaceActive) {
      this.raceElapsedLocal = 0;
    }
  }

  public updateRemoteTelemetry(racers: RacerTelemetry[]): void {
    for (const r of racers) {
      if (r.id === this.config.selfId) continue;
      this.remoteTelemetryMap.set(r.id, r);
      const entry = this.remoteCars.get(r.id);
      if (entry) {
        entry.targetX = r.x;
        entry.targetY = r.y;
        entry.targetZ = r.z;
        entry.targetYaw = r.yaw;
        entry.speed = r.speed;
        entry.steer = r.steer;
        entry.drifting = r.drifting;
        entry.nitrous = r.nitrous;
        entry.braking = r.braking;
      }
    }
  }

  public triggerCountdownLight(val: number): void {
    if (!this.builtTrack) return;
    this.builtTrack.gantryLights.forEach((mesh, idx) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (val === 0) {
        mat.emissive.setHex(0x10b981);
        mat.emissiveIntensity = 3.2;
      } else if (val > 0 && idx < 4 - val) {
        mat.emissive.setHex(0xef4444);
        mat.emissiveIntensity = 3.0;
      } else {
        mat.emissive.setHex(0xef4444);
        mat.emissiveIntensity = 0.2;
      }
    });
  }

  public respawnToTrack(): void {
    if (!this.builtTrack) return;
    const closest = findClosestTrackPoint(this.builtTrack.definition, this.px, this.pz, this.trackHintIdx);
    this.px = closest.point.x;
    this.py = closest.point.y;
    this.pz = closest.point.z;
    this.yaw = Math.atan2(closest.point.tx, closest.point.tz);
    this.camYaw = this.yaw;
    this.vx = 0;
    this.vz = 0;
    this.driftBlend = 0;
    this.liveDriftPoints = 0;
    this.driftCombo = 1;
    this.wrongWay = false;
  }

  public shiftGear(delta: 1 | -1): void {
    if (this.config.mode !== 'race' || this.finishedEmitted) return;
    if (this.config.transmission !== 'manual') {
      this.config.transmission = 'manual';
      this.manualGear = this.currentAutoGear;
      this.onTransmissionChange?.('manual');
    }
    const prev = this.manualGear;
    let next = prev + delta;
    if (next === 0) next = delta > 0 ? 1 : -1;
    next = Math.max(-1, Math.min(6, next));
    if (next !== prev) {
      this.manualGear = next;
      this.shiftKick = delta > 0 ? 1 : -1;
      this.sound.playShift(delta > 0);
    }
  }

  private resetRaceState(): void {
    this.placeAtSpawn();
    this.vx = 0;
    this.vz = 0;
    this.steerAngle = 0;
    this.driftBlend = 0;
    this.manualGear = 1;
    this.nitrousAmount = 100;
    this.nitrousActive = false;
    this.wasNitrousActive = false;
    this.catchUpFactor = 0;
    this.shiftKick = 0;
    this.lastTotalProgress = 0;
    this.drifting = false;
    this.liveDriftPoints = 0;
    this.driftCombo = 1;
    this.totalDriftScore = 0;
    this.currentLap = 1;
    this.maxCheckpoint = 0;
    this.lastFraction = 0.99;
    this.finishedEmitted = false;
    this.finishPhotoDataUrl = null;
    this.raceElapsedLocal = 0;
    this.wrongWay = false;
    this.latestDriftEvent = null;
    this.remoteTelemetryMap.clear();
    // Clear skidmarks on new race
    _skidDummy.position.set(0, -500, 0);
    _skidDummy.updateMatrix();
    for (let i = 0; i < MAX_SKIDMARKS; i++) this.skidMesh.setMatrixAt(i, _skidDummy.matrix);
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.syncRemoteCarsMeta();
  }

  private placeAtSpawn(): void {
    if (!this.builtTrack) return;
    const slotIdx = Math.max(0, this.config.players.findIndex((p) => p.id === this.config.selfId));
    const spawn = getSpawnTransform(this.builtTrack.definition, this.config.mode === 'showroom' ? 0 : slotIdx);
    this.px = spawn.x;
    this.py = spawn.y;
    this.pz = spawn.z;
    this.yaw = spawn.yaw;
    this.camYaw = spawn.yaw;
    this.trackHintIdx = this.builtTrack.definition.samples.length - 4;
    if (this.playerRig) {
      this.playerRig.root.position.set(this.px, this.py, this.pz);
      this.playerRig.root.rotation.set(0, this.yaw, 0);
      this.playerRig.root.visible = true;
    }
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    this.camera.position.set(this.px - fx * 7.8, this.py + 2.9, this.pz - fz * 7.8);
    this.camera.lookAt(this.px + fx * 8, this.py + 1.35, this.pz + fz * 8);
  }

  private rebuildWorldIfNeeded(): void {
    if (this.currentMapId === this.config.mapId && this.builtTrack) return;
    if (this.crowdSystem) {
      this.scene.remove(this.crowdSystem.group);
      this.crowdSystem.dispose();
      this.crowdSystem = null;
    }
    if (this.builtTrack) {
      this.scene.remove(this.builtTrack.group);
      this.builtTrack.dispose();
      this.builtTrack = null;
    }
    this.currentMapId = this.config.mapId;
    this.builtTrack = buildTrackWorld(
      this.config.mapId,
      this.textures,
      this.renderer.capabilities.getMaxAnisotropy(),
      true,
      this.isSoftwareGl,
      this.isMobilePerf,
    );
    this.scene.add(this.builtTrack.group);

    this.crowdSystem = buildCrowdSystem(this.builtTrack.definition, this.config.mapId);
    this.scene.add(this.crowdSystem.group);

    const samples = this.builtTrack.definition.samples;
    const outline: { x: number; z: number }[] = [];
    for (let i = 0; i < samples.length; i += 4) {
      outline.push({ x: samples[i].x, z: samples[i].z });
    }
    this.minimapOutline = outline;
  }

  private rebuildPlayerCarIfNeeded(): void {
    const key = buildCarKey(this.config.carId, this.config.customization);
    if (key === this.playerCarKey && this.playerRig) return;
    if (this.playerRig) {
      this.scene.remove(this.playerRig.root);
      this.playerRig.dispose();
      this.playerRig = null;
    }
    this.playerCarKey = key;
    this.playerRig = buildCarMesh(
      this.config.carId,
      this.config.customization,
      this.textures.contactShadowMap,
      this.textures.glowMap,
      true,
      {
        carFlakeNormalMap: this.textures.carFlakeNormalMap,
        carbonNormalMap: this.textures.carbonNormalMap,
        carbonRoughnessMap: this.textures.carbonRoughnessMap,
      },
    );
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.set(0, this.yaw, 0);
    this.scene.add(this.playerRig.root);
    const paintHex = this.config.customization.paintColor || getCarById(this.config.carId).defaultColor;
    if (paintHex !== this.lastInteriorPaint) {
      this.lastInteriorPaint = paintHex;
      this.interiorView.setPaintColor(paintHex);
    }
  }

  private syncRemoteCarsMeta(): void {
    if (!this.builtTrack) return;
    const activeIds = new Set<string>();
    if (this.config.mode === 'race') {
      this.config.players.forEach((p, idx) => {
        if (p.id === this.config.selfId) return;
        activeIds.add(p.id);
        const key = buildCarKey(p.carId, p.customization);
        const existing = this.remoteCars.get(p.id);
        if (existing && existing.carKey === key) return;
        if (existing) {
          this.scene.remove(existing.rig.root);
          existing.rig.dispose();
        }
        const rig = buildCarMesh(
          p.carId,
          p.customization,
          this.textures.contactShadowMap,
          this.textures.glowMap,
          false,
          {
            carFlakeNormalMap: this.textures.carFlakeNormalMap,
            carbonNormalMap: this.textures.carbonNormalMap,
            carbonRoughnessMap: this.textures.carbonRoughnessMap,
          },
        );
        const spawn = getSpawnTransform(this.builtTrack!.definition, idx);
        rig.root.position.set(spawn.x, spawn.y, spawn.z);
        rig.root.rotation.set(0, spawn.yaw, 0);
        this.scene.add(rig.root);
        this.remoteCars.set(p.id, {
          rig,
          targetX: spawn.x,
          targetY: spawn.y,
          targetZ: spawn.z,
          targetYaw: spawn.yaw,
          speed: 0,
          steer: 0,
          drifting: false,
          nitrous: false,
          braking: false,
          color: p.customization.paintColor || '#38bdf8',
          carKey: key,
          wheelSpin: 0,
        });
      });
    }

    for (const [id, entry] of Array.from(this.remoteCars.entries())) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        entry.rig.dispose();
        this.remoteCars.delete(id);
      }
    }
  }

  private spawnSmoke(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    size: number,
    isSpark = false,
    vx = (Math.random() - 0.5) * 1.6,
    vy = 1.0 + Math.random() * 1.1,
    vz = (Math.random() - 0.5) * 1.6,
  ): void {
    const p = this.smokePool[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % this.smokePool.length;
    p.active = true;
    p.isSpark = isSpark;
    p.life = 0;
    p.maxLife = isSpark ? 0.22 + Math.random() * 0.14 : 0.65 + Math.random() * 0.4;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.set(size, size, 1);
    p.mesh.material.map = isSpark ? this.textures.glowMap : this.textures.smokeMap;
    p.mesh.material.blending = isSpark ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.mesh.material.color.setHex(colorHex);
    p.mesh.material.opacity = isSpark ? 0.95 : 0.62;
    p.mesh.visible = true;
  }

  private emitShockRing(x: number, y: number, z: number, yaw: number): void {
    const r = this.shockRings[this.shockCursor];
    this.shockCursor = (this.shockCursor + 1) % this.shockRings.length;
    r.active = true;
    r.life = 0;
    r.mesh.position.set(x, y, z);
    r.mesh.rotation.set(0, yaw, 0);
    r.mesh.scale.set(0.6, 0.6, 1);
    (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85;
    r.mesh.visible = true;
  }

  private laySkidmark(x: number, y: number, z: number, yaw: number): void {
    _skidDummy.position.set(x, y + 0.065, z);
    _skidDummy.rotation.set(0, yaw, 0);
    _skidDummy.scale.set(1, 1, 1);
    _skidDummy.updateMatrix();
    this.skidMesh.setMatrixAt(this.skidCursor, _skidDummy.matrix);
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.skidCursor = (this.skidCursor + 1) % MAX_SKIDMARKS;
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.35)), Math.max(1, Math.floor(h * 0.35)));
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.chatOpen) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;

    this.sound.unlock();
    const ctrl = this.config.controls;
    if ([ctrl.accelerate, ctrl.brake, ctrl.left, ctrl.right, ctrl.drift, ctrl.nitrous, 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      if (this.config.mode === 'race') e.preventDefault();
    }

    if ((e.code === ctrl.camera || e.code === 'KeyV') && !e.repeat && this.config.mode === 'race') {
      const order: CameraMode[] = ['chase', 'far', 'bumper', 'hood'];
      const curIdx = order.indexOf(this.config.cameraMode);
      const next = order[(curIdx >= 0 ? curIdx + 1 : 1) % order.length];
      this.config.cameraMode = next;
      this.onCameraCycle?.(next);
    }
    if (e.code === ctrl.respawn && !e.repeat && this.config.mode === 'race') {
      this.respawnToTrack();
    }
    if (e.code === ctrl.shiftUp && !e.repeat && this.config.mode === 'race') {
      this.shiftGear(1);
    }
    if (e.code === ctrl.shiftDown && !e.repeat && this.config.mode === 'race') {
      this.shiftGear(-1);
    }
    if (e.code === ctrl.chat && !e.repeat && this.config.mode === 'race') {
      e.preventDefault();
      this.onOpenChat?.();
    }
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private bankDrift(canceled: boolean): void {
    if (this.liveDriftPoints < 35) {
      this.liveDriftPoints = 0;
      this.driftCombo = 1;
      return;
    }
    if (canceled) {
      this.latestDriftEvent = { id: ++this.driftEventId, text: 'DRIFT LOST', color: '#EF4444' };
    } else {
      const gained = Math.round(this.liveDriftPoints * this.driftCombo);
      this.totalDriftScore += gained;
      this.nitrousAmount = Math.min(100, this.nitrousAmount + Math.min(30, gained * 0.045));
      this.latestDriftEvent = { id: ++this.driftEventId, text: `+${gained.toLocaleString()} DRIFT`, color: '#F59E0B' };
      this.sound.playDriftBank();
    }
    this.liveDriftPoints = 0;
    this.driftCombo = 1;
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawFrameMs = Math.min(120, Math.max(1, now - this.lastFrameTime));
    const dt = Math.min(0.05, Math.max(0.004, rawFrameMs / 1000));
    this.lastFrameTime = now;

    // Adaptive EMA frame-time scaler: drop pixel ratio to 1.0 and bypass EffectComposer if sustained frame time exceeds 24ms
    if (!this.isSoftwareGl && !this.lowPerfMode) {
      this.emaFrameMs = this.emaFrameMs * 0.92 + rawFrameMs * 0.08;
      this.perfWarmupFrames++;
      if (this.perfWarmupFrames > 60 && this.emaFrameMs > 24) {
        this.lowPerfMode = true;
        if (this.dynamicPixelRatio > 1) {
          this.dynamicPixelRatio = 1;
          this.renderer.setPixelRatio(1);
          this.composer?.setPixelRatio(1);
          this.handleResize();
        }
      }
    }

    // Throttle shadow-map re-renders to cut shadow pass cost by 50–67%
    if (!this.isSoftwareGl) {
      const shadowEvery = this.lowPerfMode || this.isMobilePerf ? 3 : 2;
      this.shadowFrame++;
      if (this.shadowFrame % shadowEvery === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    const atm = this.weatherSystem.update(
      dt,
      this.config.weather,
      this.config.timeOfDay,
      this.config.mapId,
      this.px,
      this.py,
      this.pz,
      this.builtTrack,
      this.config.mode === 'race' && this.config.raceActive,
    );

    const headIntensity = 3.5 + atm.nightFactor * 52 + (atm.activeWeather === 'rain' ? 16 : 0);
    this.crowdExcitement = this.crowdSystem ? this.crowdSystem.update(now * 0.001, this.px, this.pz) : 0;

    if (this.config.mode === 'showroom') {
      if (!this.showroomDragging && this.showroomActivePointers.size === 0) {
        this.showroomIdleTimer += dt;
        // Gently resume showcase turntable after 4s of inactivity
        if (this.showroomIdleTimer > 4.0) {
          this.showroomTargetAngle += dt * 0.16;
        }
      }
      const damp = 1 - Math.exp(-9 * dt);
      this.showroomAngle = THREE.MathUtils.lerp(this.showroomAngle, this.showroomTargetAngle, damp);
      this.showroomPitch = THREE.MathUtils.lerp(this.showroomPitch, this.showroomTargetPitch, damp);
      this.showroomDist = THREE.MathUtils.lerp(this.showroomDist, this.showroomTargetDist, damp);

      const isPortrait = this.camera.aspect < 1;
      const dist = this.showroomDist * (isPortrait ? 1.18 : 1.0);
      const cx = this.px + Math.sin(this.showroomAngle) * dist;
      const cz = this.pz + Math.cos(this.showroomAngle) * dist;
      this.camera.position.lerp(_camTargetPos.set(cx, this.py + this.showroomPitch, cz), 1 - Math.exp(-9 * dt));
      this.camera.lookAt(this.px, this.py + (isPortrait ? 0.15 : 0.9), this.pz);
      const nextFov = THREE.MathUtils.damp(this.camera.fov, this.getAdaptiveFov(44), 5, dt);
      if (Math.abs(nextFov - this.camera.fov) > 0.01) {
        this.camera.fov = nextFov;
        this.camera.updateProjectionMatrix();
      }
      (this.speedLines.material as THREE.LineBasicMaterial).opacity = 0;
      this.interiorView.setTelemetry({
        steerAngle: 0,
        speedKmh: 0,
        gearLabel: '1',
        rpmNorm: 0,
        nitrousPct: 100,
        nitrousActive: false,
        catchUpPct: 0,
        handbraking: false,
        shiftKick: 0,
        visible: false,
      });

      if (this.playerRig) {
        this.playerRig.root.visible = true;
        this.playerRig.headlightBeams.forEach((b) => {
          b.intensity = headIntensity * 0.65;
          b.visible = atm.nightFactor > 0.12 || atm.activeWeather === 'rain';
        });
        this.playerRig.headlightMat.emissiveIntensity = 1.9 + atm.nightFactor * 2.5;
        this.playerRig.brakeLightsMat.emissiveIntensity = 1.4 + atm.nightFactor * 1.8;
        this.playerRig.tailGlowSprites.forEach((s) => (s.material.opacity = 0.28 + atm.nightFactor * 0.35));
        this.playerRig.nitrousFlames.forEach((f) => (f.visible = false));
        this.playerRig.nitrousInnerCores.forEach((f) => (f.visible = false));
        this.playerRig.nitrousHalos.forEach((h) => (h.visible = false));
        if (this.playerRig.nitrousLight) {
          this.playerRig.nitrousLight.intensity = 0;
          this.playerRig.nitrousLight.visible = false;
        }
        if (this.playerRig.underglowLight) {
          this.playerRig.underglowLight.visible = atm.nightFactor > 0.15;
        }
      }
      this.sound.updateTelemetry({
        active: false, speedKmh: 0, maxSpeedKmh: 220, throttle: false, drifting: false, driftIntensity: 0, nitrous: false, raining: atm.activeWeather === 'rain', crowdExcitement: this.crowdExcitement,
      });
    } else if (this.builtTrack) {
      this.stepRacePhysics(dt, atm.gripMultiplier, atm.activeWeather, headIntensity, atm.nightFactor);
    }

    // Step smoke & nitro spark sprite pool
    for (let i = 0; i < this.smokePool.length; i++) {
      const s = this.smokePool[i];
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const p = s.life / s.maxLife;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      if (s.isSpark) {
        const sc = 0.65 * (1 - p * 0.5);
        s.mesh.scale.set(sc, sc, 1);
        s.mesh.material.opacity = (1 - p) * 0.95;
      } else {
        const sc = 0.9 + p * 2.8;
        s.mesh.scale.set(sc, sc, 1);
        s.mesh.material.opacity = (1 - p) * 0.54;
      }
    }

    // Step Nitro shockwave rings
    for (let i = 0; i < this.shockRings.length; i++) {
      const r = this.shockRings[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const p = r.life / r.maxLife;
      const sc = 0.6 + p * 5.2;
      r.mesh.scale.set(sc, sc, 1);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.8;
    }

    // Smoothly interpolate remote multiplayer cars
    this.remoteCars.forEach((entry) => {
      const k = 1 - Math.exp(-11 * dt);
      entry.rig.root.position.x = THREE.MathUtils.lerp(entry.rig.root.position.x, entry.targetX, k);
      entry.rig.root.position.y = THREE.MathUtils.lerp(entry.rig.root.position.y, entry.targetY, k);
      entry.rig.root.position.z = THREE.MathUtils.lerp(entry.rig.root.position.z, entry.targetZ, k);
      let dYaw = entry.targetYaw - entry.rig.root.rotation.y;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      entry.rig.root.rotation.y += dYaw * k;

      entry.wheelSpin += entry.speed * dt * 2.4;
      entry.rig.wheels.forEach((w) => (w.rotation.x = entry.wheelSpin));
      entry.rig.frontWheelPivots.forEach((p) => (p.rotation.y = entry.steer * 0.55));
      entry.rig.brakeLightsMat.emissiveIntensity = entry.braking ? 3.8 : 1.3 + atm.nightFactor * 1.6;
      entry.rig.tailGlowSprites.forEach((s) => (s.material.opacity = entry.braking ? 0.78 : 0.25 + atm.nightFactor * 0.35));
      entry.rig.nitrousFlames.forEach((f) => {
        f.visible = entry.nitrous;
        if (entry.nitrous) f.scale.set(1, 1, 0.85 + Math.random() * 0.45);
      });
      entry.rig.nitrousInnerCores.forEach((f) => {
        f.visible = entry.nitrous;
        if (entry.nitrous) f.scale.set(1, 1, 0.9 + Math.random() * 0.4);
      });
      entry.rig.nitrousHalos.forEach((h) => {
        h.visible = entry.nitrous;
        if (entry.nitrous) h.scale.set(1.8 + Math.random() * 0.7, 1.8 + Math.random() * 0.7, 1);
      });
      entry.rig.rimUniforms.uSunDir.value.copy(atm.sunDir);
      entry.rig.rimUniforms.uRimColor.value.copy(atm.horizonColor).lerp(atm.sunColor, 0.48);
      entry.rig.rimUniforms.uRimStrength.value = 0.55 + atm.sunsetBand * 0.4 + atm.nightFactor * 0.25;
    });

    if (this.playerRig) {
      this.playerRig.rimUniforms.uSunDir.value.copy(atm.sunDir);
      this.playerRig.rimUniforms.uRimColor.value.copy(atm.horizonColor).lerp(atm.sunColor, 0.5);
      this.playerRig.rimUniforms.uRimStrength.value = 0.58 + atm.sunsetBand * 0.42 + atm.nightFactor * 0.24;
    }

    if (this.bloomPass) {
      const targetBloom = this.lowPerfMode
        ? Math.min(0.18, 0.14 + atm.nightFactor * 0.08)
        : 0.28 + atm.nightFactor * 0.2 + atm.sunsetBand * 0.04 + (this.nitrousActive ? 0.16 : 0);
      this.bloomPass.strength = THREE.MathUtils.lerp(this.bloomPass.strength, targetBloom, Math.min(1, dt * 6));
    }

    if (this.composer && !this.isSoftwareGl && !this.lowPerfMode) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private stepRacePhysics(
    dt: number,
    weatherGrip: number,
    activeWeather: 'sunny' | 'rain' | 'autumn' | 'snow',
    headIntensity: number,
    nightFactor: number,
  ): void {
    const track = this.builtTrack!.definition;
    const stats = computeEffectiveStats(this.config.carId, this.config.upgrades);
    const maxSpeedMs = stats.topSpeed / 3.6;
    const ctrl = this.config.controls;

    const canDrive = this.config.raceActive && !this.finishedEmitted;
    const curSpeedKmh = Math.hypot(this.vx, this.vz) * 3.6;
    const robot = this.robotDriver.computeInput(track, this.px, this.pz, this.yaw, curSpeedKmh, this.nitrousAmount);
    const throttle = canDrive && (this.keys.has(ctrl.accelerate) || this.keys.has('ArrowUp') || this.touchInput.throttle || robot.throttle);
    const braking = canDrive && (this.keys.has(ctrl.brake) || this.keys.has('ArrowDown') || this.touchInput.brake || robot.brake);
    const steerLeft = canDrive && (this.keys.has(ctrl.left) || this.keys.has('ArrowLeft') || this.touchInput.left || robot.left);
    const steerRight = canDrive && (this.keys.has(ctrl.right) || this.keys.has('ArrowRight') || this.touchInput.right || robot.right);
    // Space ALWAYS engages smooth handbrake drift in addition to user-rebound drift key!
    const handbrake = canDrive && (this.keys.has(ctrl.drift) || this.keys.has('Space') || this.touchInput.drift || robot.handbrake);
    const wantNitrous = canDrive && (this.keys.has(ctrl.nitrous) || this.keys.has('ShiftRight') || this.touchInput.nitrous || robot.nitrous);

    if (this.config.raceActive) this.raceElapsedLocal += dt * 1000;

    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = -fz;
    const rz = fx;

    let vForward = this.vx * fx + this.vz * fz;
    let vRight = this.vx * rx + this.vz * rz;

    const steerInput = (steerLeft ? 1 : 0) - (steerRight ? 1 : 0);
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, steerInput * this.config.steeringSensitivity, 10.5, dt);

    // Smooth progressive drift blend: fast engage on Space, silky release that sustains corner arcs
    const slipNow = Math.hypot(vForward, vRight) > 7 ? Math.abs(vRight) / Math.max(1, Math.hypot(vForward, vRight)) : 0;
    const sustainingPowerSlide = !handbrake && throttle && slipNow > 0.16 && Math.abs(this.steerAngle) > 0.12 && vForward > 9;
    const targetDriftBlend = handbrake && Math.abs(vForward) > 2.5 ? 1 : sustainingPowerSlide ? 0.72 : 0;
    this.driftBlend = THREE.MathUtils.damp(this.driftBlend, targetDriftBlend, handbrake ? 13 : 4.2, dt);

    // Nitrous logic — pulling the IRL handbrake locks the rear tires and cuts nitrous boost!
    this.nitrousActive = wantNitrous && this.nitrousAmount > 2 && throttle && !handbrake;
    if (this.nitrousActive && !this.wasNitrousActive) {
      this.emitShockRing(this.px - fx * 2.5, this.py + 0.6, this.pz - fz * 2.5, this.yaw);
      this.cameraShake = Math.max(this.cameraShake, 0.22);
    }
    this.wasNitrousActive = this.nitrousActive;

    // Dynamic catch-up boost when trailing behind the leader during an active race
    let leaderProgress = this.lastTotalProgress;
    this.remoteTelemetryMap.forEach((rt) => {
      if (rt.progress > leaderProgress) leaderProgress = rt.progress;
    });
    const leaderGap = leaderProgress - this.lastTotalProgress;
    const rawCatchUp = canDrive && !handbrake && leaderGap > 0.035
      ? THREE.MathUtils.clamp((leaderGap - 0.035) / 0.285, 0, 1)
      : 0;
    this.catchUpFactor = THREE.MathUtils.damp(this.catchUpFactor, rawCatchUp, rawCatchUp > this.catchUpFactor ? 2.5 : 4.5, dt);
    this.shiftKick = THREE.MathUtils.damp(this.shiftKick, 0, 12, dt);

    if (this.nitrousActive) {
      const drainRate = 27 / stats.nitrous;
      this.nitrousAmount = Math.max(0, this.nitrousAmount - drainRate * dt);
      this.cameraShake = THREE.MathUtils.lerp(this.cameraShake, 0.115, dt * 8);
    } else {
      const catchUpNitro = handbrake ? 0 : this.catchUpFactor * 6.5;
      this.nitrousAmount = Math.min(100, this.nitrousAmount + (3.4 + catchUpNitro) * dt);
      this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 9.5, dt);
    }

    const closest = findClosestTrackPoint(track, this.px, this.pz, this.trackHintIdx);
    this.trackHintIdx = closest.index;
    const halfRoad = track.width * 0.5;
    const onCurb = Math.abs(closest.distance) > halfRoad - 0.5 && Math.abs(closest.distance) <= halfRoad + 1.2;
    const offRoad = Math.abs(closest.distance) > halfRoad + 1.2;

    // 6-speed gearbox ratios
    const gearMaxFrac = [0.22, 0.36, 0.52, 0.69, 0.85, 1.0];
    const gearTorque = [1.34, 1.2, 1.08, 0.96, 0.88, 0.8];
    const catchUpSpeedMult = 1 + this.catchUpFactor * 0.22;
    const catchUpAccelMult = 1 + this.catchUpFactor * 0.34;
    const boostMult = (this.nitrousActive ? 1.28 + (stats.nitrous - 1) * 0.26 : 1.0) * catchUpSpeedMult;

    let activeGear = this.manualGear;
    let redline = false;
    let effMaxSpeed = maxSpeedMs * boostMult * (offRoad ? 0.68 : 1.0);
    let accelFactor = catchUpAccelMult;

    if (this.config.transmission === 'manual') {
      if (activeGear === -1) {
        effMaxSpeed = maxSpeedMs * 0.34;
        accelFactor = 0.72;
      } else {
        const gIdx = Math.max(0, Math.min(5, activeGear - 1));
        const gearCap = maxSpeedMs * gearMaxFrac[gIdx] * boostMult * (offRoad ? 0.72 : 1.0);
        effMaxSpeed = gearCap;
        accelFactor = gearTorque[gIdx] * catchUpAccelMult;
        if (vForward >= gearCap * 0.94 && activeGear < 6) redline = true;
      }
    } else {
      const fwdKmh = Math.max(0, vForward * 3.6);
      const ratioAuto = Math.max(0, Math.min(1.05, fwdKmh / Math.max(100, stats.topSpeed)));
      activeGear = vForward < -1 ? -1 : fwdKmh < 5 ? 1 : Math.min(6, Math.floor(ratioAuto * 5.4) + 1);
      this.currentAutoGear = activeGear;
      accelFactor = (activeGear > 0 ? gearTorque[Math.min(5, activeGear - 1)] : 1.0) * catchUpAccelMult;
    }

    // Longitudinal forces — braking/S cleanly overrides throttle & reverses in both auto and manual modes
    if (this.driftExitBoostTimer > 0) this.driftExitBoostTimer = Math.max(0, this.driftExitBoostTimer - dt);
    const hasDriftBoost = this.driftExitBoostTimer > 0 && throttle && !handbrake && !braking;
    vForward = stepLongitudinalSpeed({
      vForward,
      throttle,
      braking,
      handbrake,
      transmission: this.config.transmission,
      activeGear,
      statsAccel: stats.accel,
      statsBrakes: stats.brakes,
      accelFactor,
      effMaxSpeed,
      maxSpeedMs,
      nitrousActive: this.nitrousActive,
      hasDriftBoost,
      dt,
    });

    // Trigger snappy mini-turbo exit pulse when cleanly releasing handbrake or straightening out of a sustained drift!
    const exitedHandbrake = this.wasHandbrake && !handbrake;
    const exitedSustainedDrift = this.drifting && !handbrake && slipNow < 0.13 && Math.abs(this.steerAngle) < 0.2;
    if ((exitedHandbrake || exitedSustainedDrift) && this.driftDuration >= 0.55 && throttle && vForward > 10) {
      this.driftExitBoostTimer = Math.min(1.15, 0.52 + this.driftDuration * 0.24);
      this.cameraShake = Math.max(this.cameraShake, 0.14);
      this.emitShockRing(this.px - fx * 2.5, this.py + 0.55, this.pz - fz * 2.5, this.yaw);
      this.driftDuration = 0;
    }
    if (!handbrake && !this.drifting) this.driftDuration = 0;
    this.wasHandbrake = handbrake;

    const baseGrip = stats.grip * weatherGrip * (offRoad ? 0.72 : 1.0);
    const hbResult = stepHandbrakeAndDrift({
      vForward,
      vRight,
      yaw: this.yaw,
      steerAngle: this.steerAngle,
      driftBlend: this.driftBlend,
      throttle,
      handbrake,
      statsAccel: stats.accel,
      statsBrakes: stats.brakes,
      statsSteering: stats.steering,
      baseGrip,
      accelFactor,
      nitrousActive: this.nitrousActive,
      dt,
    });
    vForward = hbResult.vForward;
    vRight = hbResult.vRight;
    this.yaw = hbResult.yaw;

    if (this.config.transmission === 'manual' && activeGear > 0 && vForward > effMaxSpeed) {
      vForward = THREE.MathUtils.lerp(vForward, effMaxSpeed, dt * 6.5);
    }

    const drag = offRoad ? 1.85 : 0.4;
    vForward *= Math.exp(-drag * dt);
    const exitBoostCap = hasDriftBoost ? 1.12 : 1.0;
    vForward = THREE.MathUtils.clamp(
      vForward,
      -maxSpeedMs * 0.38,
      maxSpeedMs * boostMult * exitBoostCap * (offRoad ? 0.68 : 1.0),
    );
    const displayGear = vForward < -0.5 ? -1 : activeGear;

    const nfx = Math.sin(this.yaw);
    const nfz = Math.cos(this.yaw);
    const nrx = -nfz;
    const nrz = nfx;
    this.vx = nfx * vForward + nrx * vRight;
    this.vz = nfz * vForward + nrz * vRight;

    this.px += this.vx * dt;
    this.pz += this.vz * dt;

    // Soft guardrail deflection
    const postClosest = findClosestTrackPoint(track, this.px, this.pz, this.trackHintIdx);
    const wallLimit = halfRoad + 1.55;
    if (Math.abs(postClosest.distance) > wallLimit) {
      const sign = Math.sign(postClosest.distance);
      this.px = postClosest.point.x + postClosest.point.nx * sign * wallLimit;
      this.pz = postClosest.point.z + postClosest.point.nz * sign * wallLimit;
      const vn = this.vx * postClosest.point.nx + this.vz * postClosest.point.nz;
      if (vn * sign > 0) {
        const hitStrength = Math.abs(vn) / 25;
        this.vx -= postClosest.point.nx * vn * 1.3;
        this.vz -= postClosest.point.nz * vn * 1.3;
        this.vx *= 0.85;
        this.vz *= 0.85;
        if (hitStrength > 0.22) {
          this.sound.playCrash(hitStrength);
          this.cameraShake = Math.max(this.cameraShake, 0.25 * Math.min(1, hitStrength));
          if (this.liveDriftPoints > 80) this.bankDrift(true);
        }
      }
    }

    const targetY = postClosest.point.y + (onCurb ? Math.sin(performance.now() * 0.045) * 0.04 : 0);
    this.py = THREE.MathUtils.damp(this.py, targetY, 16, dt);

    const speedMs = Math.hypot(this.vx, this.vz);
    const speedKmh = speedMs * 3.6;
    const slipRatio = speedMs > 7 ? Math.abs(vRight) / speedMs : 0;
    const isDriftingNow = canDrive && speedKmh > 32 && (slipRatio > 0.16 || (handbrake && Math.abs(this.steerAngle) > 0.15));

    if (isDriftingNow) {
      this.drifting = true;
      this.driftHoldTimer = 0.85;
      this.driftDuration += dt;
      const pts = (slipRatio * 290 + (handbrake ? 55 : 0)) * (speedKmh / 105) * dt;
      this.liveDriftPoints += pts;
      this.driftCombo = Math.min(5, 1 + Math.floor(this.liveDriftPoints / 200));
      // Drifting cleanly refills your Nitro tank!
      this.nitrousAmount = Math.min(100, this.nitrousAmount + 9.5 * dt);
    } else {
      this.drifting = false;
      if (this.liveDriftPoints > 0) {
        this.driftHoldTimer -= dt;
        if (this.driftHoldTimer <= 0) this.bankDrift(false);
      }
    }

    // Tire smoke, water spray & persistent asphalt skidmarks during drifts AND straight-line handbrake lockups!
    const rearLocking = isDriftingNow || (handbrake && speedKmh > 16);
    this.smokeTimer -= dt;
    this.skidTimer -= dt;
    if ((rearLocking || (activeWeather === 'rain' && speedKmh > 75)) && this.smokeTimer <= 0) {
      this.smokeTimer = 0.045;
      const smokeCol = activeWeather === 'rain' ? 0xdbeafe : activeWeather === 'snow' ? 0xf8fafc : 0xede9e1;
      for (const side of [-0.92, 0.92]) {
        const wx = this.px - nfx * 1.48 + nrx * side;
        const wz = this.pz - nfz * 1.48 + nrz * side;
        this.spawnSmoke(wx, this.py + 0.28, wz, smokeCol, rearLocking ? 1.25 : 0.72, false);
      }
    }
    if (rearLocking && !offRoad && this.skidTimer <= 0) {
      this.skidTimer = 0.036;
      for (const side of [-0.92, 0.92]) {
        const wx = this.px - nfx * 1.45 + nrx * side;
        const wz = this.pz - nfz * 1.45 + nrz * side;
        this.laySkidmark(wx, this.py, wz, this.yaw);
      }
    }

    // Flying cyan/white Nitro afterburner sparks & plasma embers!
    this.sparkTimer -= dt;
    if (this.nitrousActive && this.sparkTimer <= 0) {
      this.sparkTimer = 0.025;
      for (const side of [-0.46, 0.46]) {
        const ex = this.px - nfx * 2.55 + nrx * side;
        const ez = this.pz - nfz * 2.55 + nrz * side;
        const col = Math.random() > 0.3 ? 0x38bdf8 : 0xf0f9ff;
        this.spawnSmoke(
          ex,
          this.py + 0.36 + (Math.random() - 0.5) * 0.14,
          ez,
          col,
          0.55 + Math.random() * 0.35,
          true,
          -nfx * 14 + (Math.random() - 0.5) * 3,
          (Math.random() - 0.5) * 1.4,
          -nfz * 14 + (Math.random() - 0.5) * 3,
        );
      }
    }

    // Checkpoint & Lap validation
    const frac = postClosest.fraction;
    const forwardDot = nfx * postClosest.point.tx + nfz * postClosest.point.tz;
    this.wrongWay = canDrive && speedKmh > 18 && forwardDot < -0.55;

    if (frac >= 0.15 && frac < 0.5 && this.maxCheckpoint === 0) this.maxCheckpoint = 1;
    if (frac >= 0.4 && frac < 0.8 && this.maxCheckpoint === 1) this.maxCheckpoint = 2;
    if (frac >= 0.7 && frac < 0.96 && this.maxCheckpoint === 2) this.maxCheckpoint = 3;

    if (this.lastFraction > 0.75 && frac < 0.25 && this.maxCheckpoint >= 2) {
      this.maxCheckpoint = 0;
      this.currentLap += 1;
      if (this.currentLap > this.config.laps && !this.finishedEmitted) {
        if (this.liveDriftPoints > 0) this.bankDrift(false);
        this.finishedEmitted = true;
        this.netEmitTimer = 0;
        // Snap the live finish-line photo at the exact moment of crossing!
        this.finishPhotoDataUrl = this.captureFinishPhoto();
        this.sound.playFinishFanfare();
        this.emitTelemetryNow(true, speedMs, this.config.laps + 0.01);
      } else {
        this.sound.playLapChime();
      }
    }
    this.lastFraction = frac;

    const totalProgress = this.finishedEmitted
      ? this.config.laps + 0.01
      : Math.max(0, (this.currentLap - 1) + (this.maxCheckpoint === 0 && frac > 0.78 ? 0 : frac));
    this.lastTotalProgress = totalProgress;

    // Update car 3D rig visuals & Nitro afterburners
    if (this.playerRig) {
      this.playerRig.root.position.set(this.px, this.py, this.pz);
      this.playerRig.root.rotation.set(0, this.yaw, 0);

      this.bodyRoll = THREE.MathUtils.damp(this.bodyRoll, vRight * 0.014, 9, dt);
      const targetPitch = this.nitrousActive ? -0.048 : handbrake && speedKmh > 8 ? 0.036 : braking ? 0.034 : throttle ? -0.024 : 0;
      this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, targetPitch, 8.5, dt);
      this.playerRig.bodyGroup.rotation.set(this.bodyPitch, 0, this.bodyRoll);

      this.wheelSpin += vForward * dt * 2.55;
      this.playerRig.wheels.forEach((w) => (w.rotation.x = this.wheelSpin));
      this.playerRig.frontWheelPivots.forEach((p) => (p.rotation.y = this.steerAngle * 0.5));

      const brakeLit = braking || handbrake;
      this.playerRig.brakeLightsMat.emissiveIntensity = brakeLit ? 4.8 : 1.2 + nightFactor * 1.9;
      this.playerRig.tailGlowSprites.forEach((s) => {
        s.material.opacity = brakeLit ? 0.92 : 0.25 + nightFactor * 0.42;
        s.scale.set(brakeLit ? 2.2 : 1.45, brakeLit ? 1.0 : 0.72, 1);
      });
      this.playerRig.headlightMat.emissiveIntensity = 1.8 + nightFactor * 2.8;
      this.playerRig.headlightBeams.forEach((b) => {
        b.intensity = headIntensity;
        b.visible = nightFactor > 0.12 || activeWeather === 'rain';
      });

      this.playerRig.nitrousFlames.forEach((f) => {
        f.visible = this.nitrousActive;
        if (this.nitrousActive) {
          f.scale.set(0.95 + Math.random() * 0.35, 0.95 + Math.random() * 0.35, 0.95 + Math.random() * 0.75);
          (f.material as THREE.MeshBasicMaterial).color.setHex(Math.random() > 0.28 ? 0x0ea5e9 : 0x38bdf8);
        }
      });
      this.playerRig.nitrousInnerCores.forEach((f) => {
        f.visible = this.nitrousActive;
        if (this.nitrousActive) {
          f.scale.set(0.9 + Math.random() * 0.25, 0.9 + Math.random() * 0.25, 0.9 + Math.random() * 0.65);
        }
      });
      this.playerRig.nitrousHalos.forEach((h) => {
        h.visible = this.nitrousActive;
        if (this.nitrousActive) {
          const hs = 2.4 + Math.random() * 1.1;
          h.scale.set(hs, hs, 1);
        }
      });
      if (this.playerRig.nitrousLight) {
        this.playerRig.nitrousLight.visible = this.nitrousActive;
        this.playerRig.nitrousLight.intensity = this.nitrousActive ? 18 + Math.random() * 10 : 0;
      }
      if (this.playerRig.underglowLight) {
        this.playerRig.underglowLight.visible = nightFactor > 0.15;
      }
    }

    // Velocity-aligned cinematic chase camera (shows off smooth sideways drifts!)
    const velYaw = speedMs > 8 ? Math.atan2(this.vx, this.vz) : this.yaw;
    let targetCamYaw = this.yaw;
    if ((isDriftingNow || slipRatio > 0.12) && speedMs > 8) {
      let diff = velYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      targetCamYaw = this.yaw + diff * 0.56;
    }
    let camDelta = targetCamYaw - this.camYaw;
    while (camDelta > Math.PI) camDelta -= Math.PI * 2;
    while (camDelta < -Math.PI) camDelta += Math.PI * 2;
    this.camYaw += camDelta * (1 - Math.exp(-7.2 * dt));

    const shakeX = (Math.random() - 0.5) * this.cameraShake;
    const shakeY = (Math.random() - 0.5) * this.cameraShake * 0.8;
    const mode = this.config.cameraMode;
    let baseFov = 58 + THREE.MathUtils.clamp(speedKmh / 24, 0, 11) + (this.nitrousActive ? 13 : 0);
    const showInterior = mode === 'hood';

    if (this.playerRig) {
      this.playerRig.root.visible = !showInterior;
    }

    if (mode === 'chase' || mode === 'far') {
      const dist = (mode === 'far' ? 10.8 : 6.75) + (this.nitrousActive ? 0.6 : 0);
      const height = mode === 'far' ? 4.05 : 2.38;
      _camTargetPos.set(
        this.px - Math.sin(this.camYaw) * dist + shakeX,
        this.py + height + shakeY,
        this.pz - Math.cos(this.camYaw) * dist,
      );
      this.camera.position.lerp(_camTargetPos, 1 - Math.exp(-12 * dt));
      _camLookAt.set(
        this.px + nfx * 8.0,
        this.py + 1.25,
        this.pz + nfz * 8.0,
      );
      this.camera.lookAt(_camLookAt);
    } else if (mode === 'bumper') {
      this.camera.position.set(this.px + nfx * 2.25 + shakeX * 0.4, this.py + 0.68 + shakeY * 0.4, this.pz + nfz * 2.25);
      _camLookAt.set(this.px + nfx * 28, this.py + 0.72, this.pz + nfz * 28);
      this.camera.lookAt(_camLookAt);
      baseFov += 8;
    } else {
      // Driver's eye interior cockpit view with stable wide FOV framing wheel, cluster, hood & road
      this.camera.position.set(this.px + nfx * 0.32 + shakeX * 0.25, this.py + 1.24 + shakeY * 0.25, this.pz + nfz * 0.32);
      _camLookAt.set(this.px + nfx * 28, this.py + 1.06, this.pz + nfz * 28);
      this.camera.lookAt(_camLookAt);
      baseFov = 72 + THREE.MathUtils.clamp(speedKmh / 65, 0, 4) + (this.nitrousActive ? 5 : 0);
      this.interiorView.group.rotation.set(this.bodyPitch * 0.28, 0, -this.bodyRoll * 0.55);
    }
    const nextFov = THREE.MathUtils.damp(this.camera.fov, this.getAdaptiveFov(baseFov), 7.5, dt);
    if (Math.abs(nextFov - this.lastAppliedFov) > 0.05) {
      this.camera.fov = nextFov;
      this.lastAppliedFov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    const gIdxNow = Math.max(0, Math.min(5, Math.abs(activeGear) - 1));
    const gCapNow = activeGear === -1 ? stats.topSpeed * 0.32 : stats.topSpeed * gearMaxFrac[gIdxNow];
    const gMinNow = activeGear <= 1 ? 0 : stats.topSpeed * gearMaxFrac[gIdxNow - 1] * 0.78;
    const rpmNormNow = THREE.MathUtils.clamp(
      0.18 + ((speedKmh - gMinNow) / Math.max(18, gCapNow - gMinNow)) * 0.82 + (this.nitrousActive ? 0.08 : 0),
      0.16,
      1,
    );
    const catchUpPct = this.catchUpFactor > 0.05 ? Math.round(this.catchUpFactor * 22) : 0;
    this.interiorView.setTelemetry({
      steerAngle: this.steerAngle,
      speedKmh,
      gearLabel: displayGear === -1 ? 'R' : String(displayGear),
      rpmNorm: rpmNormNow,
      nitrousPct: this.nitrousAmount,
      nitrousActive: this.nitrousActive,
      catchUpPct,
      handbraking: handbrake,
      shiftKick: this.shiftKick,
      visible: showInterior,
    });

    // Update 3D Camera-Space Radial Speed Lines strictly during Nitro boost
    const slOpacity = this.nitrousActive ? 0.28 : 0;
    const slMat = this.speedLines.material as THREE.LineBasicMaterial;
    slMat.opacity = THREE.MathUtils.lerp(slMat.opacity, slOpacity, Math.min(1, dt * 8));
    slMat.color.setHex(0x7dd3fc);
    if (slMat.opacity > 0.01) {
      const pos = this.speedLinePositions;
      const mult = this.nitrousActive ? 1.85 : 1.0;
      for (let i = 0; i < this.speedLineSeeds.length; i++) {
        const s = this.speedLineSeeds[i];
        s.z += s.speed * mult * dt;
        if (s.z > 0.5) s.z = -14 - Math.random() * 6;
        const x = Math.cos(s.angle) * s.radius;
        const y = Math.sin(s.angle) * s.radius * 0.68;
        const o = i * 6;
        pos[o] = x;
        pos[o + 1] = y;
        pos[o + 2] = s.z;
        pos[o + 3] = x * 1.04;
        pos[o + 4] = y * 1.04;
        pos[o + 5] = s.z - s.len * mult;
      }
      this.speedLines.geometry.attributes.position.needsUpdate = true;
    }

    const maxKmh = Math.round(stats.topSpeed * (this.nitrousActive ? 1.28 : 1));
    this.sound.updateTelemetry({
      active: this.config.raceActive,
      speedKmh,
      maxSpeedKmh: maxKmh,
      throttle,
      drifting: isDriftingNow,
      driftIntensity: Math.min(1, slipRatio * 2.2),
      nitrous: this.nitrousActive,
      raining: activeWeather === 'rain',
      crowdExcitement: this.crowdExcitement,
    });

    this.netEmitTimer += dt;
    if (this.config.raceActive) {
      if (!this.finishedEmitted && this.netEmitTimer >= 0.065) {
        this.netEmitTimer = 0;
        this.emitTelemetryNow(false, speedMs, totalProgress);
      } else if (this.finishedEmitted && this.netEmitTimer >= 0.4) {
        this.netEmitTimer = 0;
        this.emitTelemetryNow(true, speedMs, this.config.laps + 0.01);
      }
    }

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.075) {
      this.hudEmitTimer = 0;

      // Zero-allocation O(K) single-pass race rank counter (no per-frame sort or temp objects)
      this.opponentProgressBuf.length = 0;
      this.remoteTelemetryMap.forEach((rt) => {
        this.opponentProgressBuf.push(rt.progress);
      });
      this.lastKnownPosition = computeRacePosition(totalProgress, this.opponentProgressBuf);

      const gIdx = Math.max(0, Math.min(5, Math.abs(activeGear) - 1));
      const gCapKmh = activeGear === -1 ? stats.topSpeed * 0.32 : stats.topSpeed * gearMaxFrac[gIdx];
      const gMinKmh = activeGear <= 1 ? 0 : stats.topSpeed * gearMaxFrac[gIdx - 1] * 0.78;
      const rpmNorm = THREE.MathUtils.clamp(
        0.18 + ((speedKmh - gMinKmh) / Math.max(18, gCapKmh - gMinKmh)) * 0.82 + (this.nitrousActive ? 0.08 : 0),
        0.16,
        1,
      );

      // Reuse pooled minimap dot objects to avoid GC churn on every HUD emit
      this.minimapRacersBuf.length = 0;
      let selfDot = this.minimapDotPool[0];
      if (!selfDot) {
        selfDot = { id: this.config.selfId, x: this.px, z: this.pz, isSelf: true, color: '#F59E0B' };
        this.minimapDotPool[0] = selfDot;
      } else {
        selfDot.id = this.config.selfId;
        selfDot.x = this.px;
        selfDot.z = this.pz;
        selfDot.isSelf = true;
        selfDot.color = '#F59E0B';
      }
      this.minimapRacersBuf.push(selfDot);

      let slot = 1;
      this.remoteCars.forEach((entry, id) => {
        let dot = this.minimapDotPool[slot];
        if (!dot) {
          dot = { id, x: entry.rig.root.position.x, z: entry.rig.root.position.z, isSelf: false, color: entry.color };
          this.minimapDotPool[slot] = dot;
        } else {
          dot.id = id;
          dot.x = entry.rig.root.position.x;
          dot.z = entry.rig.root.position.z;
          dot.isSelf = false;
          dot.color = entry.color;
        }
        this.minimapRacersBuf.push(dot);
        slot++;
      });

      this.onHudUpdate({
        speedKmh: Math.round(speedKmh),
        maxSpeedKmh: stats.topSpeed,
        gear: activeGear,
        gearLabel: displayGear === -1 ? 'R' : String(displayGear),
        transmission: this.config.transmission,
        redline,
        rpmNorm,
        nitrousPct: Math.round(this.nitrousAmount),
        nitrousActive: this.nitrousActive,
        catchUpActive: this.catchUpFactor > 0.05,
        catchUpPct,
        handbraking: handbrake,
        drifting: isDriftingNow,
        liveDriftPoints: Math.round(this.liveDriftPoints),
        driftCombo: this.driftCombo,
        totalDriftScore: this.totalDriftScore,
        lap: Math.min(this.currentLap, this.config.laps),
        totalLaps: this.config.laps,
        position: this.lastKnownPosition,
        totalRacers: Math.max(this.config.players.length, this.minimapRacersBuf.length),
        wrongWay: this.wrongWay,
        elapsedMs: this.raceElapsedLocal,
        activeWeather,
        minimapPoints: this.minimapOutline,
        minimapRacers: this.minimapRacersBuf,
        driftEvent: this.latestDriftEvent,
      });
    }
  }

  private emitTelemetryNow(finished: boolean, speedMs: number, totalProgress: number): void {
    this.onTelemetryEmit({
      id: this.config.selfId,
      x: this.px,
      y: this.py,
      z: this.pz,
      yaw: this.yaw,
      vx: this.vx,
      vz: this.vz,
      speed: speedMs,
      steer: this.steerAngle,
      drifting: this.drifting,
      nitrous: this.nitrousActive,
      braking: this.keys.has(this.config.controls.brake),
      lap: Math.min(this.currentLap, this.config.laps),
      progress: totalProgress,
      driftScore: this.totalDriftScore,
      finished,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handleShowroomPointerDown);
    dom.removeEventListener('pointermove', this.handleShowroomPointerMove);
    dom.removeEventListener('pointerup', this.handleShowroomPointerUp);
    dom.removeEventListener('pointercancel', this.handleShowroomPointerUp);
    dom.removeEventListener('wheel', this.handleShowroomWheel);
    dom.removeEventListener('dblclick', this.handleShowroomDoubleClick);

    this.crowdSystem?.dispose();
    this.builtTrack?.dispose();
    this.playerRig?.dispose();
    this.remoteCars.forEach((e) => e.rig.dispose());
    this.smokePool.forEach((s) => {
      this.scene.remove(s.mesh);
      s.mesh.material.dispose();
    });
    this.shockRings.forEach((r) => {
      this.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    });
    this.scene.remove(this.skidMesh);
    this.skidMesh.geometry.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    this.camera.remove(this.interiorView.group);
    this.interiorView.dispose();
    this.camera.remove(this.speedLines);
    this.speedLines.geometry.dispose();
    (this.speedLines.material as THREE.Material).dispose();
    if (this.currentEnvTex) this.currentEnvTex.dispose();
    this.bloomPass?.dispose();
    this.composerTarget?.dispose();
    this.composer?.dispose();
    this.weatherSystem.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
