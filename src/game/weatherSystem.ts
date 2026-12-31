import * as THREE from 'three';
import type { MapId, TimeOfDayId, WeatherId } from '../shared/gameData';
import type { BuiltTrack } from './trackBuilder';

interface WeatherParticleState {
  points: THREE.Points;
  positions: Float32Array;
  velocities: Float32Array;
  count: number;
  spread: number;
  height: number;
}

const WEATHER_ORDER: ('sunny' | 'rain' | 'autumn' | 'snow')[] = ['sunny', 'rain', 'autumn', 'snow'];

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMidSky;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uStarIntensity;
  uniform float uCloudStrength;
  uniform float uSunsetFactor;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = dir.y;
    vec3 sDir = normalize(uSunDir);
    float sunDot = max(dot(dir, sDir), 0.0);

    // Crisp Strada Passo Sera Rayleigh gradient: golden horizon -> rose dusk -> deep twilight indigo!
    float t1 = smoothstep(0.0, 0.19, max(h, 0.0));
    float t2 = smoothstep(0.11, 0.44, max(h, 0.0));
    vec3 col = mix(uHorizon, uMidSky, t1);
    col = mix(col, uZenith, t2);

    if (h < 0.0) {
      col = mix(uHorizon, uGround, pow(clamp(-h * 2.8, 0.0, 1.0), 0.65));
    }

    // Warm Mie sunset scatter band kept gentle so the track ahead stays clear
    float horizonBand = exp(-abs(h) * 6.5);
    col += uSunColor * horizonBand * (0.12 + pow(sunDot, 2.0) * 0.34) * (0.35 + uSunsetFactor * 0.65);

    // Soft twilight glow aura around solar azimuth
    float wideGlow = pow(sunDot, 6.0) * smoothstep(-0.12, 0.16, h) * (0.08 + uSunsetFactor * 0.22);
    col += uSunColor * wideGlow;

    // Crisp, non-blinding solar disc & subtle corona
    float sunHalo = pow(sunDot, 48.0) * 0.38;
    float sunDisc = smoothstep(0.9986, 0.99945, sunDot) * 1.35;
    col += mix(uSunColor, vec3(1.0, 0.95, 0.86), 0.35) * (sunHalo + sunDisc) * smoothstep(-0.06, 0.03, h);

    // Multi-layer sunlit alpine clouds (cool twilight slate undersides + molten rose-gold rims!)
    if (h > 0.02) {
      vec2 cloudUv = dir.xz / (h + 0.26) * 1.15 + vec2(uTime * 0.008, uTime * 0.003);
      float cBase = fbm(cloudUv);
      float cDetail = fbm(cloudUv * 2.5 + vec2(4.2, -1.7));
      float c = cBase * 0.68 + cDetail * 0.32;
      float cloudMask = smoothstep(0.46, 0.76, c) * smoothstep(0.02, 0.14, h) * (1.0 - smoothstep(0.68, 0.96, h) * 0.45) * uCloudStrength;
      float rimLight = smoothstep(0.42, 0.62, c) * (1.0 - smoothstep(0.62, 0.84, c));
      vec3 cloudShadow = mix(uZenith * 0.85, vec3(0.2, 0.22, 0.38), 0.55);
      vec3 cloudLit = mix(vec3(0.95, 0.68, 0.54), uSunColor * 1.4, 0.4 + pow(sunDot, 2.0) * 0.6);
      vec3 cloudCol = mix(cloudShadow, cloudLit, clamp(0.22 + rimLight * 0.88 + pow(sunDot, 2.2) * 0.55, 0.0, 1.0));
      col = mix(col, cloudCol, cloudMask * 0.72);
    }

    // Crisp twinkling night/dusk stars overhead
    if (uStarIntensity > 0.01 && h > 0.09) {
      vec2 starUv = floor(dir.xz / (h + 0.12) * 210.0);
      float st = hash(starUv);
      if (st > 0.9942) {
        float twinkle = 0.55 + 0.45 * sin(uTime * 2.6 + st * 420.0);
        col += vec3(0.92, 0.95, 1.0) * uStarIntensity * twinkle * smoothstep(0.09, 0.38, h);
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const VOL_FOG_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const VOL_MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uFogColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uDensity;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  float h21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float vn(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
      mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * vn(p);
      p = p * 2.07 + vec2(1.7, -2.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    float radial = smoothstep(1.0, 0.25, length(centered));
    vec2 drift = vWorldPos.xz * 0.0085 + vec2(uTime * 0.014, uTime * 0.006);
    float n = fbm3(drift);
    float wisp = smoothstep(0.32, 0.78, n);
    vec3 viewDir = normalize(vWorldPos - cameraPosition);
    float forwardScatter = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 4.0);
    float distFade = smoothstep(18.0, 88.0, length(vWorldPos - cameraPosition));
    vec3 col = mix(uFogColor, uSunColor * 0.92, clamp(0.14 + forwardScatter * 0.35, 0.0, 1.0));
    float alpha = radial * wisp * distFade * uDensity;
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const GOD_RAY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunColor;
  uniform float uStrength;
  varying vec2 vUv;
  void main() {
    float taper = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.65) * smoothstep(0.0, 0.14, vUv.y);
    float across = sin(vUv.x * 3.14159265);
    across = pow(max(across, 0.0), 2.2);
    float streak = 0.65 + 0.35 * sin(vUv.x * 26.0 + uTime * 0.22);
    float alpha = taper * across * streak * uStrength;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uSunColor, alpha);
  }
`;

export function createOutdoorEnvironmentMap(
  renderer: THREE.WebGLRenderer,
  timeSetting: TimeOfDayId,
  mapId: MapId,
): THREE.Texture {
  const envScene = new THREE.Scene();
  const isNight = timeSetting === 'night';
  const isDay = timeSetting === 'day';
  const zenith = isNight ? 0x0b1530 : isDay ? 0x266ac2 : 0x1e2c5c;
  const mid = isNight ? 0x1b2c4e : isDay ? 0x6ea8df : 0x8b5263;
  const horizon = isNight ? 0x243450 : isDay ? 0xc2def4 : 0xf29356;
  const sunCol = isNight ? 0x7ea2dc : isDay ? 0xfff7e6 : 0xffae64;
  const groundCol = mapId === 'desert' ? 0x5c3c24 : isNight ? 0x0e131b : 0x26322b;

  const envMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    uniforms: {
      uZenith: { value: new THREE.Color(zenith) },
      uMidSky: { value: new THREE.Color(mid) },
      uHorizon: { value: new THREE.Color(horizon) },
      uGround: { value: new THREE.Color(groundCol) },
      uSunDir: { value: new THREE.Vector3(0.65, isNight ? -0.3 : isDay ? 0.65 : 0.14, -0.62).normalize() },
      uSunColor: { value: new THREE.Color(sunCol) },
      uStarIntensity: { value: isNight ? 0.9 : 0.0 },
      uCloudStrength: { value: 0.72 },
      uSunsetFactor: { value: isNight || isDay ? 0.1 : 1.0 },
      uTime: { value: 1.0 },
    },
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), envMat);
  envScene.add(sphere);

  // Subtle crisp overhead sky/studio light ribbons so curved metallic clearcoat paint gleams!
  const stripMat = new THREE.MeshBasicMaterial({
    color: isNight ? 0xa5c8ff : isDay ? 0xffffff : 0xffe4c4,
  });
  const stripGeo = new THREE.PlaneGeometry(18, 2.2);
  const stripA = new THREE.Mesh(stripGeo, stripMat);
  stripA.position.set(0, 14, -6);
  stripA.rotation.x = Math.PI * 0.42;
  const stripB = new THREE.Mesh(stripGeo, stripMat);
  stripB.position.set(0, 14, 7);
  stripB.rotation.x = Math.PI * 0.58;
  envScene.add(stripA, stripB);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.025);
  sphere.geometry.dispose();
  envMat.dispose();
  stripGeo.dispose();
  stripMat.dispose();
  pmrem.dispose();
  return rt.texture;
}

export class WeatherSystem {
  private scene: THREE.Scene;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fillLight: THREE.DirectionalLight;
  private skyDome: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private mistGroup: THREE.Group;
  private mistMat: THREE.ShaderMaterial;
  private godRayGroup: THREE.Group;
  private godRayMat: THREE.ShaderMaterial;
  private rain: WeatherParticleState;
  private snow: WeatherParticleState;
  private leaves: WeatherParticleState;
  private currentTimePhase = 0.495;
  private currentWeatherIdx = 0;
  private dynamicTimer = 0;
  private _sky = new THREE.Color();
  private _zenith = new THREE.Color();
  private _midSky = new THREE.Color();
  private _horizon = new THREE.Color();
  private _ground = new THREE.Color();
  private _fog = new THREE.Color();
  private _sun = new THREE.Color();
  private _sunDir = new THREE.Vector3();
  private _hSky = new THREE.Color();
  private _hGnd = new THREE.Color();
  private _roadTint = new THREE.Color();
  private _gndTint = new THREE.Color();
  private _tmp = new THREE.Color();
  private lastTrackRef: BuiltTrack | null = null;
  private lastFoliageHex = -1;
  private foliageConverged = false;

  constructor(
    scene: THREE.Scene,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    fillLight: THREE.DirectionalLight,
    isMobile = false,
  ) {
    this.scene = scene;
    this.sunLight = sunLight;
    this.hemiLight = hemiLight;
    this.fillLight = fillLight;

    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color(0x1b2d60) },
        uMidSky: { value: new THREE.Color(0x7c506b) },
        uHorizon: { value: new THREE.Color(0xf09356) },
        uGround: { value: new THREE.Color(0x1b222c) },
        uSunDir: { value: new THREE.Vector3(0.65, 0.14, -0.68).normalize() },
        uSunColor: { value: new THREE.Color(0xffb162) },
        uStarIntensity: { value: 0.0 },
        uCloudStrength: { value: 0.85 },
        uSunsetFactor: { value: 1.0 },
        uTime: { value: 0 },
      },
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(560, 28, 18), this.skyMat);
    this.skyDome.renderOrder = -10;
    this.skyDome.frustumCulled = false;
    scene.add(this.skyDome);

    // Height-layered volumetric drifting valley mist sheets (2 layers for lower overdraw)
    this.mistGroup = new THREE.Group();
    this.mistMat = new THREE.ShaderMaterial({
      vertexShader: VOL_FOG_VERT,
      fragmentShader: VOL_MIST_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: new THREE.Color(0xd8a88e) },
        uSunColor: { value: new THREE.Color(0xffb162) },
        uSunDir: { value: new THREE.Vector3(0.45, 0.16, -0.82).normalize() },
        uDensity: { value: 0.24 },
      },
    });
    for (let i = 0; i < 2; i++) {
      const mGeo = new THREE.PlaneGeometry(720, 720);
      mGeo.rotateX(-Math.PI / 2);
      const sheet = new THREE.Mesh(mGeo, this.mistMat);
      sheet.position.y = 0.2 + i * 4.5;
      sheet.rotation.y = i * 0.85;
      sheet.renderOrder = 1;
      this.mistGroup.add(sheet);
    }
    scene.add(this.mistGroup);

    // Crepuscular volumetric sun-shaft beams fanning from the solar horizon
    this.godRayGroup = new THREE.Group();
    this.godRayMat = new THREE.ShaderMaterial({
      vertexShader: VOL_FOG_VERT,
      fragmentShader: GOD_RAY_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uSunColor: { value: new THREE.Color(0xffbe76) },
        uStrength: { value: 0.085 },
      },
    });
    for (let i = 0; i < 5; i++) {
      const spread = (i - 2) * 0.16;
      const gGeo = new THREE.PlaneGeometry(58 + (i % 2) * 18, 280);
      const ray = new THREE.Mesh(gGeo, this.godRayMat);
      ray.position.set(spread * 240, 26 + (i % 2) * 8, -240);
      ray.rotation.set(0.32, spread * 0.4, spread * 0.65);
      ray.renderOrder = 2;
      this.godRayGroup.add(ray);
    }
    scene.add(this.godRayGroup);

    this.rain = this.createParticles(isMobile ? 850 : 1500, 95, 42, 0xc7e2f8, 0.28, 0.72, false);
    this.snow = this.createParticles(isMobile ? 500 : 900, 95, 36, 0xf8fafc, 0.44, 0.85, false);
    this.leaves = this.createParticles(isMobile ? 300 : 480, 88, 30, 0xffffff, 0.68, 0.92, true);

    scene.add(this.rain.points, this.snow.points, this.leaves.points);
    this.rain.points.visible = false;
    this.snow.points.visible = false;
    this.leaves.points.visible = false;
  }

  private createParticles(
    count: number,
    spread: number,
    height: number,
    colorHex: number,
    size: number,
    opacity: number,
    vertexColors: boolean,
  ): WeatherParticleState {
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const colors = vertexColors ? new Float32Array(count * 3) : null;
    const autumnPalette = [0xea580c, 0xf59e0b, 0xdc2626, 0xca8a04];

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * spread;
      positions[i * 3 + 1] = Math.random() * height;
      positions[i * 3 + 2] = (Math.random() - 0.5) * spread;

      if (vertexColors && colors) {
        const c = new THREE.Color(autumnPalette[i % autumnPalette.length]);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }

      velocities[i * 3] = (Math.random() - 0.5) * 3;
      velocities[i * 3 + 1] = -1;
      velocities[i * 3 + 2] = (Math.random() - 0.5) * 3;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      color: colorHex,
      size,
      transparent: true,
      opacity,
      depthWrite: false,
      vertexColors,
    });

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    return { points, positions, velocities, count, spread, height };
  }

  public update(
    dt: number,
    weatherSetting: WeatherId,
    timeSetting: TimeOfDayId,
    mapId: MapId,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    track: BuiltTrack | null,
    isRacing: boolean,
  ): {
    gripMultiplier: number;
    activeWeather: 'sunny' | 'rain' | 'autumn' | 'snow';
    nightFactor: number;
    sunsetBand: number;
    sunDir: THREE.Vector3;
    sunColor: THREE.Color;
    horizonColor: THREE.Color;
  } {
    if (timeSetting === 'day') {
      this.currentTimePhase = 0.24;
    } else if (timeSetting === 'sunset') {
      this.currentTimePhase = 0.49;
    } else if (timeSetting === 'night') {
      this.currentTimePhase = 0.79;
    } else {
      this.currentTimePhase = (this.currentTimePhase + dt * 0.01) % 1;
    }

    let activeWeather: 'sunny' | 'rain' | 'autumn' | 'snow';
    if (weatherSetting === 'dynamic') {
      this.dynamicTimer += dt;
      if (isRacing && this.dynamicTimer > 28) {
        this.dynamicTimer = 0;
        this.currentWeatherIdx = (this.currentWeatherIdx + 1) % WEATHER_ORDER.length;
      }
      activeWeather = WEATHER_ORDER[this.currentWeatherIdx];
    } else {
      activeWeather = weatherSetting;
    }

    const sunAngle = this.currentTimePhase * Math.PI * 2;
    const elev = Math.sin(sunAngle);
    const daylight = THREE.MathUtils.clamp((elev + 0.14) / 0.82, 0, 1);
    const sunsetBand = Math.exp(-Math.pow((elev - 0.06) / 0.21, 2));
    const nightFactor = 1 - daylight;

    // Dramatic Strada Passo Sera golden-hour / twilight color curve
    this._zenith.setHex(0x060c1f).lerp(this._tmp.setHex(mapId === 'desert' ? 0x1e5aa8 : 0x1956a2), daylight);
    this._zenith.lerp(this._tmp.setHex(0x102252), sunsetBand * 0.88);

    this._midSky.setHex(0x13203f).lerp(this._tmp.setHex(mapId === 'desert' ? 0x7cb0df : 0x6ba6de), daylight);
    this._midSky.lerp(this._tmp.setHex(0x5b3f6c), sunsetBand * 0.9);

    this._horizon.setHex(0x1a2844).lerp(this._tmp.setHex(mapId === 'desert' ? 0xe0c4a0 : 0xb8daf2), daylight);
    this._horizon.lerp(this._tmp.setHex(0xf29a58), sunsetBand * 0.92);

    this._ground.setHex(0x0b0f18).lerp(this._tmp.setHex(mapId === 'desert' ? 0x6e4728 : 0x212c2a), daylight);

    this._sun.setHex(0x88a4d6).lerp(this._tmp.setHex(0xfff5e0), daylight);
    this._sun.lerp(this._tmp.setHex(0xffa458), sunsetBand * 0.92);

    this._hSky.setHex(0x283a60).lerp(this._tmp.setHex(0xb4d6ff), daylight);
    this._hSky.lerp(this._tmp.setHex(0xb8c6e8), sunsetBand * 0.58);
    this._hGnd.setHex(0x1b2029).lerp(this._tmp.setHex(mapId === 'desert' ? 0x7e5432 : 0x3b4448), daylight);

    let fogDensity = 0.00125;
    let roadRoughness = 0.52;
    let roadMetalness = 0.2;
    let gripMultiplier = 1.0;
    let cloudStrength = 0.94;
    this._roadTint.setHex(0xffffff);
    this._gndTint.setHex(0xffffff);

    if (activeWeather === 'rain') {
      this._zenith.lerp(this._tmp.setHex(0x1c2534), 0.72);
      this._midSky.lerp(this._tmp.setHex(0x374354), 0.72);
      this._horizon.lerp(this._tmp.setHex(0x5a687c), 0.68);
      this._sun.lerp(this._tmp.setHex(0xa8bbd0), 0.5);
      fogDensity = 0.0029;
      roadRoughness = 0.2;
      roadMetalness = 0.48;
      this._roadTint.setHex(0x788290);
      cloudStrength = 1.0;
      gripMultiplier = 0.82;
    } else if (activeWeather === 'autumn') {
      this._midSky.lerp(this._tmp.setHex(0xb8765c), daylight * 0.4);
      this._horizon.lerp(this._tmp.setHex(0xe8a468), daylight * 0.45);
      this._sun.lerp(this._tmp.setHex(0xfbbf24), 0.4);
      this._gndTint.setHex(0xe2ab74);
      fogDensity = 0.0018;
      gripMultiplier = 0.94;
    } else if (activeWeather === 'snow') {
      this._zenith.lerp(this._tmp.setHex(0x6c829c), daylight * 0.68);
      this._midSky.lerp(this._tmp.setHex(0xa8bacd), daylight * 0.72);
      this._horizon.lerp(this._tmp.setHex(0xdce6f0), daylight * 0.82);
      this._hSky.lerp(this._tmp.setHex(0xe2e8f0), daylight * 0.55);
      this._gndTint.setHex(0xeaf1f8);
      this._roadTint.setHex(0xa4b2c4);
      roadRoughness = 0.32;
      roadMetalness = 0.25;
      fogDensity = 0.0031;
      cloudStrength = 0.95;
      gripMultiplier = 0.72;
    }

    // Subtle aerial perspective fog matches horizon tint cleanly
    this._sky.copy(this._horizon);
    this._fog.copy(this._horizon).lerp(this._midSky, 0.18);

    // Keep golden sun positioned cleanly along the forward-right mountain pass horizon!
    this._sunDir.set(0.45, Math.max(-0.12, elev * 0.6 + 0.14), -0.82).normalize();

    this.skyDome.position.set(anchorX, anchorY, anchorZ);
    const u = this.skyMat.uniforms;
    const lerpRate = Math.min(1, dt * 4);
    u.uZenith.value.lerp(this._zenith, lerpRate);
    u.uMidSky.value.lerp(this._midSky, lerpRate);
    u.uHorizon.value.lerp(this._horizon, lerpRate);
    u.uGround.value.lerp(this._ground, lerpRate);
    u.uSunColor.value.lerp(this._sun, lerpRate);
    u.uSunDir.value.copy(this._sunDir);
    const targetStars = sunsetBand > 0.22 || daylight > 0.22 ? 0 : Math.max(0, (nightFactor - 0.78) / 0.22) * (activeWeather === 'rain' ? 0.12 : 1.0);
    u.uStarIntensity.value = targetStars === 0 ? 0 : THREE.MathUtils.lerp(u.uStarIntensity.value, targetStars, dt * 2.5);
    u.uCloudStrength.value = THREE.MathUtils.lerp(u.uCloudStrength.value, cloudStrength, dt * 2);
    u.uSunsetFactor.value = THREE.MathUtils.lerp(u.uSunsetFactor.value, sunsetBand, dt * 3);
    u.uTime.value = performance.now() * 0.001;

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.lerp(this._sky, lerpRate);
    } else {
      this.scene.background = this._sky.clone();
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.lerp(this._fog, lerpRate);
      this.scene.fog.density = THREE.MathUtils.lerp(this.scene.fog.density, fogDensity, Math.min(1, dt * 3));
    }

    // Update volumetric fog mist sheets & crepuscular sun-shafts
    const tNow = performance.now() * 0.001;
    this.mistGroup.position.set(anchorX, anchorY - 1.2, anchorZ);
    this.mistMat.uniforms.uTime.value = tNow;
    this.mistMat.uniforms.uFogColor.value.copy(u.uHorizon.value);
    this.mistMat.uniforms.uSunColor.value.copy(u.uSunColor.value);
    this.mistMat.uniforms.uSunDir.value.copy(this._sunDir);
    const mistTarget =
      activeWeather === 'rain' ? 0.34 : activeWeather === 'snow' ? 0.32 : sunsetBand > 0.2 ? 0.24 : 0.14;
    this.mistMat.uniforms.uDensity.value = THREE.MathUtils.lerp(
      this.mistMat.uniforms.uDensity.value,
      mistTarget,
      Math.min(1, dt * 2),
    );

    const rayTarget =
      nightFactor > 0.85 || activeWeather === 'rain'
        ? 0.0
        : (0.02 + sunsetBand * 0.04) * (activeWeather === 'autumn' ? 1.12 : 1.0);
    this.godRayMat.uniforms.uStrength.value = THREE.MathUtils.lerp(
      this.godRayMat.uniforms.uStrength.value,
      rayTarget,
      Math.min(1, dt * 2.5),
    );
    const raysVisible = this.godRayMat.uniforms.uStrength.value > 0.005;
    this.godRayGroup.visible = raysVisible;
    if (raysVisible) {
      const sunAz = Math.atan2(this._sunDir.x, this._sunDir.z);
      this.godRayGroup.position.set(anchorX, anchorY, anchorZ);
      this.godRayGroup.rotation.y = sunAz + Math.PI;
      this.godRayMat.uniforms.uTime.value = tNow;
      this.godRayMat.uniforms.uSunColor.value.copy(u.uSunColor.value);
    }

    // Orbit directional sun around track anchor so cliff shadows stretch dramatically at golden hour
    const sunRadius = 145;
    this.sunLight.position.set(
      anchorX + this._sunDir.x * sunRadius,
      anchorY + Math.max(26, this._sunDir.y * sunRadius + 14),
      anchorZ + this._sunDir.z * sunRadius,
    );
    this.sunLight.target.position.set(anchorX, anchorY, anchorZ);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.color.copy(this._sun);
    this.sunLight.intensity = 0.85 + daylight * 1.85 + sunsetBand * 0.92;

    this.hemiLight.color.copy(this._hSky);
    this.hemiLight.groundColor.copy(this._hGnd);
    this.hemiLight.intensity = 0.72 + daylight * 0.56 + sunsetBand * 0.34;

    this.fillLight.intensity = 0.44 + nightFactor * 0.46 + sunsetBand * 0.22;
    this.fillLight.color.setHex(nightFactor > 0.55 ? 0x60a5fa : sunsetBand > 0.35 ? 0xffc694 : 0xdbeafe);

    // Track surface, water shimmer, lamp halos, road studs & villa windows
    const duskGlow = Math.max(nightFactor, sunsetBand * 0.86);
    if (track) {
      track.roadMaterial.roughness = THREE.MathUtils.lerp(track.roadMaterial.roughness, roadRoughness, Math.min(1, dt * 2.5));
      track.roadMaterial.metalness = THREE.MathUtils.lerp(track.roadMaterial.metalness, roadMetalness, Math.min(1, dt * 2.5));
      track.roadMaterial.color.lerp(this._roadTint, Math.min(1, dt * 2.5));
      track.groundMat.color.lerp(this._gndTint, Math.min(1, dt * 2.5));

      const lampGlow = 0.45 + duskGlow * 3.4 + (activeWeather === 'rain' ? 0.8 : 0);
      track.lampBulbMat.emissiveIntensity = lampGlow;
      if (track.lampPoolMat) {
        track.lampPoolMat.opacity = Math.min(0.5, duskGlow * 0.38 + (activeWeather === 'rain' ? 0.12 : 0));
      }
      if (track.lampGlowMat) {
        track.lampGlowMat.opacity = Math.min(0.95, 0.2 + duskGlow * 0.72 + (activeWeather === 'rain' ? 0.14 : 0));
      }
      if (track.studMat) {
        track.studMat.emissiveIntensity = 0.35 + duskGlow * 2.6;
      }
      if (track.buildingMat) {
        track.buildingMat.emissiveIntensity = 0.28 + duskGlow * 1.55;
      }
      if (track.villaEmissiveMat) {
        track.villaEmissiveMat.emissiveIntensity = 0.25 + duskGlow * 1.65;
      }
      if (track.waterUniforms) {
        track.waterUniforms.uTime.value = tNow;
        track.waterUniforms.uSunDir.value.copy(this._sunDir);
        track.waterUniforms.uSunColor.value.copy(u.uSunColor.value);
        track.waterUniforms.uSkyHorizon.value.copy(u.uHorizon.value);
        track.waterUniforms.uSkyZenith.value.copy(u.uZenith.value);
      }
      if (track.foliageSssUniforms) {
        track.foliageSssUniforms.uTime.value = tNow;
        track.foliageSssUniforms.uSunDir.value.copy(this._sunDir);
        track.foliageSssUniforms.uSunColor.value.copy(u.uSunColor.value);
      }
      if (track.grassUniforms) {
        track.grassUniforms.uTime.value = tNow;
        track.grassUniforms.uSunDir.value.copy(this._sunDir);
        track.grassUniforms.uSunColor.value.copy(u.uSunColor.value);
      }
      if (track.flowerUniforms) {
        track.flowerUniforms.uTime.value = tNow;
        track.flowerUniforms.uSunDir.value.copy(this._sunDir);
        track.flowerUniforms.uSunColor.value.copy(u.uSunColor.value);
      }
      if (track.lakeMistUniforms) {
        track.lakeMistUniforms.uTime.value = tNow;
        track.lakeMistUniforms.uSunDir.value.copy(this._sunDir);
        track.lakeMistUniforms.uSunColor.value.copy(u.uSunColor.value);
        track.lakeMistUniforms.uMistColor.value.copy(u.uHorizon.value);
        const lakeMistTarget =
          activeWeather === 'rain' ? 0.34 : activeWeather === 'snow' ? 0.3 : 0.14 + sunsetBand * 0.28;
        track.lakeMistUniforms.uDensity.value = THREE.MathUtils.lerp(
          track.lakeMistUniforms.uDensity.value,
          lakeMistTarget,
          Math.min(1, dt * 2),
        );
      }
      const targetFoliageHex =
        activeWeather === 'autumn' && mapId === 'jungle'
          ? 0xe59d52
          : activeWeather === 'snow'
            ? 0xe2edf5
            : 0xffffff;
      if (track !== this.lastTrackRef || targetFoliageHex !== this.lastFoliageHex) {
        this.lastTrackRef = track;
        this.lastFoliageHex = targetFoliageHex;
        this.foliageConverged = false;
      }
      if (!this.foliageConverged) {
        const tgt = this._tmp.setHex(targetFoliageHex);
        const alpha = Math.min(1, dt * 2);
        let maxDiff = 0;
        const meshes = track.foliageMeshes;
        for (let i = 0; i < meshes.length; i++) {
          const col = (meshes[i].material as THREE.MeshStandardMaterial).color;
          col.lerp(tgt, alpha);
          const diff = Math.abs(col.r - tgt.r) + Math.abs(col.g - tgt.g) + Math.abs(col.b - tgt.b);
          if (diff > maxDiff) maxDiff = diff;
        }
        if (maxDiff < 0.006) {
          this.foliageConverged = true;
        }
      }
    }

    this.rain.points.visible = activeWeather === 'rain';
    this.snow.points.visible = activeWeather === 'snow';
    this.leaves.points.visible = activeWeather === 'autumn';

    if (activeWeather === 'rain') {
      this.stepParticles(this.rain, dt, anchorX, anchorY, anchorZ, 54, -4.8);
    } else if (activeWeather === 'snow') {
      this.stepParticles(this.snow, dt, anchorX, anchorY, anchorZ, 6.5, 2.2);
    } else if (activeWeather === 'autumn') {
      this.stepParticles(this.leaves, dt, anchorX, anchorY, anchorZ, 5.2, 4.4);
    }

    return {
      gripMultiplier,
      activeWeather,
      nightFactor: duskGlow,
      sunsetBand,
      sunDir: this._sunDir,
      sunColor: u.uSunColor.value,
      horizonColor: u.uHorizon.value,
    };
  }

  private stepParticles(
    sys: WeatherParticleState,
    dt: number,
    ax: number,
    ay: number,
    az: number,
    fallSpeed: number,
    windX: number,
  ): void {
    const pos = sys.positions;
    const half = sys.spread * 0.5;
    const t = performance.now() * 0.0015;
    for (let i = 0; i < sys.count; i++) {
      const idx = i * 3;
      const sway = fallSpeed < 12 ? Math.sin(t + i * 0.7) * 3.2 : 0;
      pos[idx] += (windX + sway) * dt;
      pos[idx + 1] -= fallSpeed * dt;
      pos[idx + 2] += (fallSpeed < 12 ? Math.cos(t * 0.8 + i) * 2.2 : -6) * dt;

      if (pos[idx + 1] < ay - 2) {
        pos[idx + 1] = ay + sys.height;
        pos[idx] = ax + (Math.random() - 0.5) * sys.spread;
        pos[idx + 2] = az + (Math.random() - 0.5) * sys.spread;
      }
      if (pos[idx] - ax > half) pos[idx] -= sys.spread;
      if (pos[idx] - ax < -half) pos[idx] += sys.spread;
      if (pos[idx + 2] - az > half) pos[idx + 2] -= sys.spread;
      if (pos[idx + 2] - az < -half) pos[idx + 2] += sys.spread;
    }
    sys.points.geometry.attributes.position.needsUpdate = true;
  }

  public dispose(): void {
    this.scene.remove(this.skyDome);
    this.skyDome.geometry.dispose();
    this.skyMat.dispose();
    this.scene.remove(this.mistGroup);
    this.mistGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.mistMat.dispose();
    this.scene.remove(this.godRayGroup);
    this.godRayGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.godRayMat.dispose();
    [this.rain, this.snow, this.leaves].forEach((sys) => {
      this.scene.remove(sys.points);
      sys.points.geometry.dispose();
      (sys.points.material as THREE.Material).dispose();
    });
  }
}
