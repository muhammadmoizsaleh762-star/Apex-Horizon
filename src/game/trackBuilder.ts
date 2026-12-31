import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { MapId } from '../shared/gameData';
import { findClosestTrackPoint, getTrackDefinition, type TrackDefinition } from '../shared/trackData';
import {
  buildAlphaPineGeometry,
  buildFlowerClusterGeometry,
  buildGrassTuftGeometry,
  buildTropicalFrondGeometry,
} from './natureAssets';
import { getWaterLevel, sampleTerrainNormal, sampleTerrainPoint } from './terrainMath';
import {
  createBiomeTextures,
  createGroundTextures,
  createPineBranchTexture,
  createTropicalFrondTexture,
  createWaterNormalMap,
  type ProceduralTextureSet,
} from './textures';

export interface WaterUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSkyHorizon: { value: THREE.Color };
  uSkyZenith: { value: THREE.Color };
  uHasPlanar: { value: number };
  uNormalMap: { value: THREE.Texture | null };
}

export interface FoliageSssUniforms {
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uTime: { value: number };
}

export interface LakeMistUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uMistColor: { value: THREE.Color };
  uDensity: { value: number };
}

export interface BuiltTrack {
  group: THREE.Group;
  definition: TrackDefinition;
  roadMaterial: THREE.MeshStandardMaterial;
  curbMaterial: THREE.MeshStandardMaterial;
  lampBulbMat: THREE.MeshStandardMaterial;
  lampPoolMat: THREE.MeshBasicMaterial | null;
  lampGlowMat: THREE.PointsMaterial | null;
  studMat: THREE.MeshStandardMaterial | null;
  buildingMat: THREE.MeshStandardMaterial | null;
  villaEmissiveMat: THREE.MeshStandardMaterial | null;
  gantryLights: THREE.Mesh[];
  groundMat: THREE.MeshStandardMaterial;
  foliageMeshes: THREE.InstancedMesh[];
  foliageSssUniforms: FoliageSssUniforms | null;
  grassUniforms: FoliageSssUniforms | null;
  flowerUniforms: FoliageSssUniforms | null;
  lakeMistUniforms: LakeMistUniforms | null;
  lakeMistGroup: THREE.Group | null;
  waterMesh: THREE.Mesh | null;
  waterReflector: Reflector | null;
  waterUniforms: WaterUniforms | null;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

const WATER_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyZenith;
  uniform float uHasPlanar;
  uniform sampler2D uNormalMap;
  varying vec3 vWorldPos;

  // Fast analytic wave-interference water caustics
  float causticLayer(vec2 p, float t) {
    float a = sin(p.x * 1.7 + sin(p.y * 1.3 + t) * 1.6 + t * 0.9);
    float b = cos(p.y * 1.9 - cos(p.x * 1.5 - t * 0.8) * 1.5 + t * 0.7);
    float c = sin((p.x + p.y) * 1.4 - t * 1.15);
    float ridge = 1.0 - abs(a * 0.45 + b * 0.45 + c * 0.25);
    return pow(clamp(ridge, 0.0, 1.0), 4.0);
  }

  // Dual-layer animated tangent-space normal sampling for realistic moving ripples
  vec3 sampleAnimatedWaterNormal(vec2 p, float t) {
    vec2 uv1 = p * 0.032 + vec2(t * 0.024, t * 0.015);
    vec2 uv2 = p * 0.068 * mat2(0.8, -0.6, 0.6, 0.8) + vec2(-t * 0.031, t * 0.022);
    vec2 uv3 = p * 0.145 + vec2(t * 0.018, -t * 0.041);
    vec3 n1 = texture2D(uNormalMap, uv1).xyz * 2.0 - 1.0;
    vec3 n2 = texture2D(uNormalMap, uv2).xyz * 2.0 - 1.0;
    vec3 n3 = texture2D(uNormalMap, uv3).xyz * 2.0 - 1.0;
    vec2 grad = (n1.xy * 0.48 + n2.xy * 0.36 + n3.xy * 0.22) * 0.26;
    return normalize(vec3(grad.x, 1.0, grad.y));
  }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 n = sampleAnimatedWaterNormal(p, uTime);

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndv = max(dot(viewDir, n), 0.0);
    float fresnel = clamp(0.08 + pow(1.0 - ndv, 3.2) * 0.9, 0.0, 1.0);

    vec3 refl = reflect(-viewDir, n);
    vec3 skyCol = mix(uSkyHorizon, uSkyZenith, clamp(refl.y * 1.45, 0.0, 1.0));
    vec3 deepCol = vec3(0.02, 0.09, 0.14);

    // Animated refracted water caustics shimmering across lakebed/shallows
    float c1 = causticLayer(p * 0.13 + vec2(uTime * 0.09, -uTime * 0.05), uTime * 1.0);
    float c2 = causticLayer(p * 0.21 - vec2(uTime * 0.07, uTime * 0.1), uTime * 1.35);
    float caustics = clamp((c1 + c2) * 0.85, 0.0, 1.25);
    float nearBoost = smoothstep(340.0, 35.0, length(cameraPosition - vWorldPos));
    vec3 causticTint = mix(vec3(0.24, 0.72, 0.82), uSunColor, 0.42);
    deepCol += causticTint * caustics * (0.24 + nearBoost * 0.3);

    // Blend subtle sky reflection while letting the planar Reflector mirror mountains underneath
    vec3 col = mix(deepCol, skyCol * 0.96, fresnel * (uHasPlanar > 0.5 ? 0.34 : 0.98));

    // Crisp sun specular glitter path dancing along animated wave normals
    vec3 sDir = normalize(uSunDir);
    vec3 halfVec = normalize(sDir + viewDir);
    float specTight = pow(max(dot(n, halfVec), 0.0), 260.0) * 2.4;
    float specMid = pow(max(dot(n, halfVec), 0.0), 42.0) * 0.42;
    col += uSunColor * (specTight + specMid);

    float dist = length(cameraPosition - vWorldPos);
    float fogAmt = smoothstep(180.0, 560.0, dist);
    col = mix(col, uSkyHorizon, fogAmt * 0.72);

    // Grazing angles become MORE transparent so the real planar mirror mountains & sky shine clearly!
    float alpha = uHasPlanar > 0.5 ? mix(0.62, 0.20, fresnel) : 0.94;
    gl_FragColor = vec4(col, alpha);
  }
`;

const LAKE_MIST_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const LAKE_MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uMistColor;
  uniform float uDensity;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  float mh(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float mvn(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mh(i), mh(i + vec2(1.0, 0.0)), u.x),
      mix(mh(i + vec2(0.0, 1.0)), mh(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float mfbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * mvn(p);
      p = p * 2.06 + vec2(2.3, -1.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 c = vUv * 2.0 - 1.0;
    float edge = smoothstep(1.0, 0.22, length(c));
    vec2 q = vWorldPos.xz * 0.012 + vec2(uTime * 0.022, -uTime * 0.009);
    float n1 = mfbm(q);
    float n2 = mfbm(q * 1.9 - vec2(uTime * 0.015, uTime * 0.012));
    float wisp = smoothstep(0.28, 0.82, n1 * 0.65 + n2 * 0.35);

    vec3 viewDir = normalize(vWorldPos - cameraPosition);
    float forwardScatter = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 3.0);
    float distFade = smoothstep(14.0, 58.0, length(vWorldPos - cameraPosition));
    vec3 col = mix(uMistColor, uSunColor * 1.18, clamp(0.22 + forwardScatter * 0.62, 0.0, 0.92));

    float alpha = edge * wisp * distFade * uDensity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildRibbonGeometry(
  track: TrackDefinition,
  halfWidthInner: number,
  halfWidthOuter: number,
  yOffset: number,
  uvScaleLength: number,
  side: 'center' | 'left' | 'right',
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const p = samples[i % n];
    const s = i === n ? track.totalLength : p.s;
    const o1 = side === 'center' ? -halfWidthOuter : side === 'right' ? halfWidthInner : -halfWidthOuter;
    const o2 = side === 'center' ? halfWidthOuter : side === 'right' ? halfWidthOuter : -halfWidthInner;

    positions.push(p.x + p.nx * o1, p.y + yOffset, p.z + p.nz * o1);
    positions.push(p.x + p.nx * o2, p.y + yOffset, p.z + p.nz * o2);

    const v = s / uvScaleLength;
    uvs.push(0, v);
    uvs.push(1, v);

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // (b - a) x (c - a) = N x T = +Y upward normal so asphalt, curbs & apron are visible!
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildBarrierWallGeometry(
  track: TrackDefinition,
  offset: number,
  yBottom: number,
  yTop: number,
  side: 1 | -1,
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const p = samples[i % n];
    const s = i === n ? track.totalLength : p.s;
    const x = p.x + p.nx * offset * side;
    const z = p.z + p.nz * offset * side;
    positions.push(x, p.y + yBottom, z);
    positions.push(x, p.y + yTop, z);
    uvs.push(s / 12, 0);
    uvs.push(s / 12, 1);

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildTrackWorld(
  mapId: MapId,
  textures: ProceduralTextureSet,
  maxAnisotropy: number,
  enablePlanarReflection = true,
  isSoftwareGl = false,
  isMobilePerf = false,
): BuiltTrack {
  const track = getTrackDefinition(mapId);
  const group = new THREE.Group();
  const halfW = track.width * 0.5;
  const rand = seededRand(mapId.charCodeAt(0) * 997 + mapId.length * 131);

  // 1. Crisp Weathered Mountain Pass Asphalt (normal + roughness + AO maps!)
  const roadGeo = buildRibbonGeometry(track, 0, halfW, 0.04, 12, 'center');
  const roadMaterial = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    normalMap: textures.asphaltNormalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.asphaltRoughness,
    aoMap: textures.asphaltAoMap,
    aoMapIntensity: 0.72,
    roughness: 0.56,
    metalness: 0.18,
    envMapIntensity: 1.55,
    color: 0xe6eaf2,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMaterial);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // 2. Solid Stone/Gravel Shoulder Skirt
  const apronGeo = buildRibbonGeometry(track, 0, halfW + 5.8, -0.14, 18, 'center');
  const apronMat = new THREE.MeshStandardMaterial({
    color: mapId === 'desert' ? 0x8a5b38 : mapId === 'alpine' ? 0x5c646c : mapId === 'city' ? 0x2c3340 : 0x354730,
    normalMap: textures.stoneNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    aoMap: textures.stoneAoMap,
    aoMapIntensity: 0.65,
    roughness: 0.92,
    metalness: 0.04,
  });
  const apronMesh = new THREE.Mesh(apronGeo, apronMat);
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  // 3. Stone Mountain Shoulders (Alpine/Desert) or Crisp Apex Curbs (City/Jungle)
  const isPassMap = mapId === 'alpine' || mapId === 'desert';
  const curbMaterial = new THREE.MeshStandardMaterial({
    map: isPassMap ? textures.stoneShoulderMap : textures.curbMap,
    normalMap: isPassMap ? textures.stoneNormalMap : null,
    normalScale: new THREE.Vector2(0.8, 0.8),
    aoMap: isPassMap ? textures.stoneAoMap : null,
    aoMapIntensity: 0.75,
    roughness: isPassMap ? 0.86 : 0.7,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const leftCurb = new THREE.Mesh(
    buildRibbonGeometry(track, halfW - 0.12, halfW + 1.2, 0.09, 6.0, 'left'),
    curbMaterial,
  );
  const rightCurb = new THREE.Mesh(
    buildRibbonGeometry(track, halfW - 0.12, halfW + 1.2, 0.09, 6.0, 'right'),
    curbMaterial,
  );
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  group.add(leftCurb, rightCurb);

  // 4. Start / Finish Line Checkered Strip
  const startPt = track.samples[0];
  const startYaw = Math.atan2(startPt.tx, startPt.tz);
  const finishGeo = new THREE.PlaneGeometry(track.width - 0.6, 4.4);
  const finishMat = new THREE.MeshStandardMaterial({
    map: textures.finishMap,
    roughness: 0.56,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const finishStrip = new THREE.Mesh(finishGeo, finishMat);
  finishStrip.rotation.x = -Math.PI / 2;
  finishStrip.rotation.z = -startYaw;
  finishStrip.position.set(startPt.x, startPt.y + 0.08, startPt.z);
  finishStrip.receiveShadow = true;
  group.add(finishStrip);

  // 5. Tall Sleek Start / Finish Gantry Arch (raised so it frames the twilight sky cleanly!)
  const gantry = new THREE.Group();
  gantry.position.set(startPt.x, startPt.y, startPt.z);
  gantry.rotation.y = startYaw;
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x1a202a,
    roughness: 0.34,
    metalness: 0.84,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: mapId === 'jungle' ? 0x10b981 : mapId === 'city' ? 0x06b6d4 : 0xf59e0b,
    emissive: mapId === 'jungle' ? 0x059669 : mapId === 'city' ? 0x0891b2 : 0xd97706,
    emissiveIntensity: 0.78,
    roughness: 0.24,
    metalness: 0.5,
  });

  const archH = 10.6;
  const pillarGeo = new THREE.BoxGeometry(0.95, archH, 1.15);
  const pL = new THREE.Mesh(pillarGeo, pillarMat);
  pL.position.set(halfW + 1.65, archH * 0.5, 0);
  pL.castShadow = true;
  const pR = pL.clone();
  pR.position.x = -(halfW + 1.65);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(track.width + 5.0, 1.15, 1.35), pillarMat);
  beam.position.set(0, archH - 0.3, 0);
  beam.castShadow = true;
  const bannerStripe = new THREE.Mesh(new THREE.BoxGeometry(track.width + 3.0, 0.26, 1.44), accentMat);
  bannerStripe.position.set(0, archH + 0.14, 0);
  gantry.add(pL, pR, beam, bannerStripe);

  const gantryLights: THREE.Mesh[] = [];
  for (let i = -1; i <= 1; i++) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.38), pillarMat);
    housing.position.set(i * 2.2, archH - 1.0, -0.78);
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0xef4444,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.3, 16), bulbMat);
    bulb.rotation.y = Math.PI;
    bulb.position.set(i * 2.2, archH - 1.0, -0.99);
    gantry.add(housing, bulb);
    gantryLights.push(bulb);
  }
  group.add(gantry);

  // 6. Seamless Continuous Guardrail Ribbons + Steel Posts
  const barrierMat = new THREE.MeshStandardMaterial({
    color: isPassMap ? 0xc6c9ce : 0xd2d8e0,
    roughness: 0.38,
    metalness: 0.72,
    side: THREE.DoubleSide,
  });
  const leftBarrier = new THREE.Mesh(buildBarrierWallGeometry(track, halfW + 1.85, 0.56, 0.96, -1), barrierMat);
  const rightBarrier = new THREE.Mesh(buildBarrierWallGeometry(track, halfW + 1.85, 0.56, 0.96, 1), barrierMat);
  leftBarrier.receiveShadow = true;
  rightBarrier.receiveShadow = true;
  group.add(leftBarrier, rightBarrier);

  const postStep = 4;
  const postCount = Math.floor(track.samples.length / postStep) * 2;
  const postGeo = new THREE.BoxGeometry(0.18, 1.12, 0.18);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x525d6b, roughness: 0.48, metalness: 0.72 });
  const postsMesh = new THREE.InstancedMesh(postGeo, postMat, postCount);

  // Refined Streetlamps + Subtle Amber Light Pools + Glow Halos
  const lampStep = 16;
  const lampCount = Math.floor(track.samples.length / lampStep);
  const lampPoleGeo = new THREE.CylinderGeometry(0.09, 0.13, 8.0, 8);
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x262f3b, roughness: 0.42, metalness: 0.8 });
  const lampPoles = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, lampCount);
  const lampArms = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.12, 0.12), lampPoleMat, lampCount);

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d4,
    emissive: 0xffaa4c,
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  const lampBulbs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.75, 0.16, 0.34), lampBulbMat, lampCount);

  const glowPositions = new Float32Array(lampCount * 3);
  const poolGeo = new THREE.PlaneGeometry(16, 20);
  poolGeo.rotateX(-Math.PI / 2);
  const lampPoolMat = new THREE.MeshBasicMaterial({
    map: textures.smokeMap,
    color: 0xffb35c,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const lampPools = new THREE.InstancedMesh(poolGeo, lampPoolMat, lampCount);

  // Reflective amber cat's-eye road studs
  const studStep = 3;
  const studPairs = Math.floor(track.samples.length / studStep);
  const studMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.25,
    roughness: 0.18,
  });
  const studsMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.055, 0.3), studMat, studPairs * 2);

  // Stone viaduct retaining piers along elevated road stretches
  const pierGeo = new THREE.BoxGeometry(track.width * 0.96, 14, 2.4);
  const pierMat = new THREE.MeshStandardMaterial({
    color: mapId === 'desert' ? 0x8b6748 : 0x5c6470,
    roughness: 0.92,
    metalness: 0.04,
  });
  const pierSamples: typeof track.samples = [];
  for (let i = 0; i < track.samples.length; i += 8) {
    if (track.samples[i].y > 1.2) pierSamples.push(track.samples[i]);
  }
  if (pierSamples.length > 0) {
    const piersMesh = new THREE.InstancedMesh(pierGeo, pierMat, pierSamples.length);
    pierSamples.forEach((p, idx) => {
      _dummy.position.set(p.x, p.y - 7.3, p.z);
      _dummy.rotation.set(0, Math.atan2(p.tx, p.tz), 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      piersMesh.setMatrixAt(idx, _dummy.matrix);
    });
    piersMesh.instanceMatrix.needsUpdate = true;
    piersMesh.computeBoundingSphere();
    group.add(piersMesh);
  }

  let sIdx = 0;
  for (let i = 0; i < track.samples.length; i += studStep) {
    const p = track.samples[i];
    const yaw = Math.atan2(p.tx, p.tz);
    for (const side of [-1, 1]) {
      if (sIdx < studPairs * 2) {
        _dummy.position.set(p.x + p.nx * (halfW - 0.85) * side, p.y + 0.06, p.z + p.nz * (halfW - 0.85) * side);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        studsMesh.setMatrixAt(sIdx, _dummy.matrix);
      }
      sIdx++;
    }
  }
  studsMesh.instanceMatrix.needsUpdate = true;
  studsMesh.computeBoundingSphere();
  group.add(studsMesh);

  const chevronPositions: { x: number; y: number; z: number; yaw: number }[] = [];
  let pIdx = 0;
  for (let i = 0; i < track.samples.length; i += postStep) {
    const p = track.samples[i];
    const yaw = Math.atan2(p.tx, p.tz);
    for (const side of [-1, 1]) {
      const dist = halfW + 1.96;
      _dummy.position.set(p.x + p.nx * dist * side, p.y + 0.55, p.z + p.nz * dist * side);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      if (pIdx < postCount) postsMesh.setMatrixAt(pIdx, _dummy.matrix);
      pIdx++;
    }
    if (Math.abs(p.curvature) > 0.011 && i % 6 === 0) {
      const outerSide = p.curvature > 0 ? -1 : 1;
      const dist = halfW + 2.6;
      chevronPositions.push({
        x: p.x + p.nx * dist * outerSide,
        y: p.y + 1.15,
        z: p.z + p.nz * dist * outerSide,
        yaw: yaw + Math.PI * 0.5 * outerSide,
      });
    }
  }
  postsMesh.instanceMatrix.needsUpdate = true;
  postsMesh.computeBoundingSphere();
  group.add(postsMesh);

  let lIdx = 0;
  for (let i = 0; i < track.samples.length; i += lampStep) {
    const p = track.samples[i];
    const side = (lIdx % 2 === 0 ? 1 : -1);
    const yaw = Math.atan2(p.tx, p.tz);
    const dist = halfW + 2.55;
    if (lIdx < lampCount) {
      _dummy.position.set(p.x + p.nx * dist * side, p.y + 4.0, p.z + p.nz * dist * side);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      lampPoles.setMatrixAt(lIdx, _dummy.matrix);

      _dummy.position.set(p.x + p.nx * (dist - 0.65) * side, p.y + 7.95, p.z + p.nz * (dist - 0.65) * side);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.updateMatrix();
      lampArms.setMatrixAt(lIdx, _dummy.matrix);

      const bx = p.x + p.nx * (dist - 1.15) * side;
      const by = p.y + 7.82;
      const bz = p.z + p.nz * (dist - 1.15) * side;
      _dummy.position.set(bx, by, bz);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.updateMatrix();
      lampBulbs.setMatrixAt(lIdx, _dummy.matrix);

      glowPositions[lIdx * 3] = bx;
      glowPositions[lIdx * 3 + 1] = by - 0.1;
      glowPositions[lIdx * 3 + 2] = bz;

      _dummy.position.set(p.x + p.nx * (halfW * 0.42) * side, p.y + 0.09, p.z + p.nz * (halfW * 0.42) * side);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.updateMatrix();
      lampPools.setMatrixAt(lIdx, _dummy.matrix);
    }
    lIdx++;
  }
  lampPoles.instanceMatrix.needsUpdate = true;
  lampPoles.computeBoundingSphere();
  lampArms.instanceMatrix.needsUpdate = true;
  lampArms.computeBoundingSphere();
  lampBulbs.instanceMatrix.needsUpdate = true;
  lampBulbs.computeBoundingSphere();
  lampPools.instanceMatrix.needsUpdate = true;
  lampPools.computeBoundingSphere();
  group.add(lampPoles, lampArms, lampBulbs, lampPools);

  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPositions, 3));
  const lampGlowMat = new THREE.PointsMaterial({
    map: textures.glowMap,
    color: 0xffb35c,
    size: 7.5,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  group.add(new THREE.Points(glowGeo, lampGlowMat));

  if (chevronPositions.length > 0) {
    const chevMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.58,
      roughness: 0.3,
    });
    const chevrons = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.9, 1.35), chevMat, chevronPositions.length);
    chevronPositions.forEach((c, idx) => {
      _dummy.position.set(c.x, c.y, c.z);
      _dummy.rotation.set(0, c.yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      chevrons.setMatrixAt(idx, _dummy.matrix);
    });
    chevrons.instanceMatrix.needsUpdate = true;
    chevrons.computeBoundingSphere();
    group.add(chevrons);
  }

  // 7. DISPLACED RIDGED-MULTIFRACTAL MOUNTAINS (real peaks, cliffs & submerged lake bed!)
  const terrainSize = 1180;
  const terrainZOffset = -105;
  const segs = isSoftwareGl ? 96 : isMobilePerf ? 88 : 116;
  const stride = segs + 1;
  const gridHeights = new Float32Array(stride * stride);
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i) + terrainZOffset;
    posAttr.setZ(i, vz);
    const sample = sampleTerrainPoint(mapId, track, vx, vz);
    posAttr.setY(i, sample.height);
    gridHeights[i] = sample.height;
  }
  terrainGeo.computeVertexNormals();
  terrainGeo.setAttribute('uv1', terrainGeo.attributes.uv);

  // Exact triangle-surface lookup on the rendered terrain mesh so props never float on ridges
  const sampleRenderedHeight = (wx: number, wz: number): number => {
    const fx = ((wx + terrainSize * 0.5) / terrainSize) * segs;
    const fz = ((wz - terrainZOffset + terrainSize * 0.5) / terrainSize) * segs;
    const ix = Math.max(0, Math.min(segs - 1, Math.floor(fx)));
    const iz = Math.max(0, Math.min(segs - 1, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - ix));
    const tz = Math.max(0, Math.min(1, fz - iz));
    const h00 = gridHeights[iz * stride + ix];
    const h10 = gridHeights[iz * stride + (ix + 1)];
    const h01 = gridHeights[(iz + 1) * stride + ix];
    const h11 = gridHeights[(iz + 1) * stride + (ix + 1)];
    // Match PlaneGeometry diagonal split: (0,0)-(0,1)-(1,0) and (1,0)-(0,1)-(1,1)
    if (tx + tz <= 1) {
      return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    }
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  };

  // Slope & altitude vertex shading for fallback readability (city/desert + macro ambient contrast)
  const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
  const vColors = new Float32Array(posAttr.count * 3);
  const cLow = new THREE.Color(
    mapId === 'desert' ? 0xb47647 : mapId === 'city' ? 0x2a3340 : mapId === 'jungle' ? 0x2e4e28 : 0x3b5936,
  );
  const cRock = new THREE.Color(
    mapId === 'desert' ? 0x875130 : mapId === 'city' ? 0x414a5c : 0x626a74,
  );
  const cHigh = new THREE.Color(
    mapId === 'desert' ? 0xd8a26e : mapId === 'city' ? 0x525c6b : mapId === 'jungle' ? 0x476a38 : 0xeef4fa,
  );
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const slope = 1 - Math.max(0, normAttr.getY(i));
    _color.copy(cLow);
    if (slope > 0.14) _color.lerp(cRock, Math.min(1, (slope - 0.14) * 3.8));
    if (mapId === 'alpine' && y > 24) {
      _color.lerp(cHigh, Math.min(1, (y - 24) / 26));
    } else if (mapId === 'desert' && y > 20) {
      _color.lerp(cHigh, Math.min(1, (y - 20) / 28));
    }
    vColors[i * 3] = _color.r;
    vColors[i * 3 + 1] = _color.g;
    vColors[i * 3 + 2] = _color.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(vColors, 3));

  // Tri-biome procedural textures: stratified granite ROCK, velvety MOSS, crystalline SNOW!
  const groundBundle = createGroundTextures(mapId, maxAnisotropy);
  const biomeBundle = createBiomeTextures(maxAnisotropy);
  const waterNormalTex = createWaterNormalMap(maxAnisotropy);
  const pineBranchTex = createPineBranchTexture(maxAnisotropy);
  const tropicalFrondTex = createTropicalFrondTexture(maxAnisotropy);

  const groundMat = new THREE.MeshStandardMaterial({
    map: groundBundle.map,
    normalMap: groundBundle.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: groundBundle.roughnessMap,
    aoMap: groundBundle.aoMap,
    aoMapIntensity: 0.78,
    vertexColors: mapId !== 'alpine',
    roughness: 0.92,
    metalness: 0.03,
    color: 0xffffff,
  });

  if (mapId === 'alpine') {
    groundMat.customProgramCacheKey = () => 'alpine-tri-biome-splat-v2';
    groundMat.onBeforeCompile = (shader) => {
      shader.uniforms.uRockMap = { value: biomeBundle.rockMap };
      shader.uniforms.uRockNorm = { value: biomeBundle.rockNormalMap };
      shader.uniforms.uMossMap = { value: biomeBundle.mossMap };
      shader.uniforms.uMossNorm = { value: biomeBundle.mossNormalMap };
      shader.uniforms.uSnowMap = { value: biomeBundle.snowMap };
      shader.uniforms.uSnowNorm = { value: biomeBundle.snowNormalMap };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vTerrainWorldPos;
          varying vec3 vTerrainWorldNorm;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vTerrainWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uRockMap;
          uniform sampler2D uRockNorm;
          uniform sampler2D uMossMap;
          uniform sampler2D uMossNorm;
          uniform sampler2D uSnowMap;
          uniform sampler2D uSnowNorm;
          varying vec3 vTerrainWorldPos;
          varying vec3 vTerrainWorldNorm;`,
        )
        .replace(
          '#include <map_fragment>',
          `
          vec2 _tUv = vTerrainWorldPos.xz * 0.055;
          // Triplanar rock projection prevents vertical cliff stretching!
          vec3 _tw = abs(normalize(vTerrainWorldNorm));
          _tw = pow(_tw, vec3(3.0));
          _tw /= (_tw.x + _tw.y + _tw.z + 0.0001);
          vec3 _rockX = texture2D(uRockMap, vTerrainWorldPos.zy * 0.048).rgb;
          vec3 _rockY = texture2D(uRockMap, vTerrainWorldPos.xz * 0.048).rgb;
          vec3 _rockZ = texture2D(uRockMap, vTerrainWorldPos.xy * 0.048).rgb;
          vec3 _rockCol = _rockX * _tw.x + _rockY * _tw.y + _rockZ * _tw.z;

          vec3 _mossCol = texture2D(uMossMap, _tUv * 1.15).rgb;
          vec3 _snowCol = texture2D(uSnowMap, _tUv * 0.85).rgb;

          // Natural organic breakup mask for shoreline, cliff edges & snowline
          float _noiseBreak = sin(vTerrainWorldPos.x * 0.045) * cos(vTerrainWorldPos.z * 0.042) * 5.0
                            + sin((vTerrainWorldPos.x + vTerrainWorldPos.z) * 0.11) * 2.2;
          float _slope = 1.0 - clamp(vTerrainWorldNorm.y, 0.0, 1.0);
          float _rockMask = smoothstep(0.11, 0.31, _slope);
          float _snowElev = smoothstep(18.0 + _noiseBreak, 34.0 + _noiseBreak, vTerrainWorldPos.y);
          float _snowSlope = 1.0 - smoothstep(0.28, 0.56, _slope);
          float _snowMask = _snowElev * _snowSlope;

          // Subtle submerged pebble bank darkening near lake shoreline
          float _wetBand = 1.0 - smoothstep(-2.4, -0.2, vTerrainWorldPos.y);
          vec3 _biomeCol = mix(_mossCol, _rockCol, _rockMask);
          _biomeCol = mix(_biomeCol, _snowCol * 1.04, _snowMask);
          _biomeCol = mix(_biomeCol, _rockCol * 0.58, _wetBand * 0.72);
          diffuseColor.rgb = _biomeCol;
          `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          // Blend tri-biome procedural normal detail (stratified granite, moss micro-relief, snow ripples)
          vec2 _nUv = vTerrainWorldPos.xz * 0.055;
          vec3 _rnX = texture2D(uRockNorm, vTerrainWorldPos.zy * 0.048).xyz * 2.0 - 1.0;
          vec3 _rnY = texture2D(uRockNorm, vTerrainWorldPos.xz * 0.048).xyz * 2.0 - 1.0;
          vec3 _rnZ = texture2D(uRockNorm, vTerrainWorldPos.xy * 0.048).xyz * 2.0 - 1.0;
          vec3 _rn = normalize(_rnX * _tw.x + _rnY * _tw.y + _rnZ * _tw.z);
          vec3 _mn = texture2D(uMossNorm, _nUv * 1.15).xyz * 2.0 - 1.0;
          vec3 _sn = texture2D(uSnowNorm, _nUv * 0.85).xyz * 2.0 - 1.0;
          vec3 _blendN = mix(_mn * 0.65, _rn * 1.15, _rockMask);
          _blendN = mix(_blendN, _sn * 0.55, _snowMask);
          vec3 _worldPerturb = vec3(_blendN.x, _blendN.y * 0.35, _blendN.z);
          vec3 _viewPerturb = normalize(mat3(viewMatrix) * _worldPerturb);
          normal = normalize(normal + _viewPerturb * 0.34);
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          float _rSlope = 1.0 - clamp(vTerrainWorldNorm.y, 0.0, 1.0);
          float _rSnow = smoothstep(20.0, 36.0, vTerrainWorldPos.y) * (1.0 - smoothstep(0.28, 0.56, _rSlope));
          float _rWet = 1.0 - smoothstep(-2.4, -0.4, vTerrainWorldPos.y);
          roughnessFactor = mix(0.88, 0.62, _rSnow);
          roughnessFactor = mix(roughnessFactor, 0.24, _rWet * 0.78);
          `,
        );
    };
  }

  const terrain = new THREE.Mesh(terrainGeo, groundMat);
  terrain.castShadow = false;
  terrain.receiveShadow = true;
  group.add(terrain);

  // Planar Reflection Mirror Lake + Animated Normal-Mapped Water + Volumetric Golden-Hour Lake Mist
  let waterMesh: THREE.Mesh | null = null;
  let waterReflector: Reflector | null = null;
  let waterUniforms: WaterUniforms | null = null;
  let lakeMistUniforms: LakeMistUniforms | null = null;
  let lakeMistGroup: THREE.Group | null = null;

  if (mapId === 'alpine' || mapId === 'city') {
    const waterY = getWaterLevel(mapId);
    const waterW = mapId === 'alpine' ? 380 : 1220;
    const waterD = mapId === 'alpine' ? 280 : 1220;
    const waterCx = mapId === 'alpine' ? 72 : 0;
    const waterCz = mapId === 'alpine' ? -86 : -105;

    if (enablePlanarReflection) {
      const reflGeo = new THREE.PlaneGeometry(waterW, waterD);
      waterReflector = new Reflector(reflGeo, {
        clipBias: 0.004,
        textureWidth: isSoftwareGl || isMobilePerf ? 256 : 384,
        textureHeight: isSoftwareGl || isMobilePerf ? 256 : 384,
        color: 0xaabed0,
      });
      waterReflector.rotation.x = -Math.PI / 2;
      waterReflector.position.set(waterCx, waterY - 0.08, waterCz);
      // Throttle reflection re-renders by camera-movement delta, distance to lake, and frame cadence (frame 0 always live)
      const origBeforeRender = waterReflector.onBeforeRender;
      let reflFrame = 0;
      let lastCamX = NaN;
      let lastCamY = NaN;
      let lastCamZ = NaN;
      let lastCamQx = NaN;
      let lastCamQy = NaN;
      const updateEvery = isSoftwareGl ? 5 : isMobilePerf ? 6 : 4;
      const maxLakeDistSq = 340 * 340;
      waterReflector.onBeforeRender = function (renderer, scene, camera, geometry, material, groupArg) {
        const cx = camera.position.x;
        const cy = camera.position.y;
        const cz = camera.position.z;
        const qx = camera.quaternion.x;
        const qy = camera.quaternion.y;
        const isFirst = reflFrame === 0;
        reflFrame++;
        if (!isFirst) {
          if (mapId === 'alpine') {
            const ldx = cx - waterCx;
            const ldz = cz - waterCz;
            if (ldx * ldx + ldz * ldz > maxLakeDistSq) return;
          }
          const mdx = cx - lastCamX;
          const mdy = cy - lastCamY;
          const mdz = cz - lastCamZ;
          const moveDistSq = mdx * mdx + mdy * mdy + mdz * mdz;
          const rotDelta = Math.abs(qx - lastCamQx) + Math.abs(qy - lastCamQy);
          if (moveDistSq < 0.04 && rotDelta < 0.002) return;
          if ((reflFrame - 1) % updateEvery !== 0) return;
        }
        lastCamX = cx;
        lastCamY = cy;
        lastCamZ = cz;
        lastCamQx = qx;
        lastCamQy = qy;
        origBeforeRender.call(this, renderer, scene, camera, geometry, material, groupArg);
      };
      group.add(waterReflector);
    }

    waterUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.16, -0.82).normalize() },
      uSunColor: { value: new THREE.Color(0xffb162) },
      uSkyHorizon: { value: new THREE.Color(0xf69a5c) },
      uSkyZenith: { value: new THREE.Color(0x1f356b) },
      uHasPlanar: { value: enablePlanarReflection ? 1.0 : 0.0 },
      uNormalMap: { value: waterNormalTex },
    };
    const waterGeo = new THREE.PlaneGeometry(waterW, waterD);
    waterGeo.rotateX(-Math.PI / 2);
    waterMesh = new THREE.Mesh(
      waterGeo,
      new THREE.ShaderMaterial({
        vertexShader: WATER_VERT,
        fragmentShader: WATER_FRAG,
        uniforms: waterUniforms,
        transparent: true,
        depthWrite: !enablePlanarReflection,
      }),
    );
    waterMesh.position.set(waterCx, waterY, waterCz);
    waterMesh.renderOrder = 1;
    group.add(waterMesh);

    // Volumetric mist sheets hugging strictly over the alpine lake at golden hour
    if (mapId === 'alpine') {
      lakeMistGroup = new THREE.Group();
      lakeMistUniforms = {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.45, 0.16, -0.82).normalize() },
        uSunColor: { value: new THREE.Color(0xffb162) },
        uMistColor: { value: new THREE.Color(0xf2bfa0) },
        uDensity: { value: 0.34 },
      };
      const mistMat = new THREE.ShaderMaterial({
        vertexShader: LAKE_MIST_VERT,
        fragmentShader: LAKE_MIST_FRAG,
        uniforms: lakeMistUniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mistLayers = [
        { x: 56, y: waterY + 1.4, z: -86, w: 270, d: 170, ry: 0.1 },
        { x: 90, y: waterY + 4.4, z: -100, w: 300, d: 195, ry: -0.22 },
      ];
      mistLayers.forEach((ml) => {
        const mg = new THREE.PlaneGeometry(ml.w, ml.d);
        mg.rotateX(-Math.PI / 2);
        const sheet = new THREE.Mesh(mg, mistMat);
        sheet.position.set(ml.x, ml.y, ml.z);
        sheet.rotation.y = ml.ry;
        sheet.renderOrder = 2;
        lakeMistGroup!.add(sheet);
      });
      group.add(lakeMistGroup);
    }
  }

  // 8. ALPHA-CUT FOLIAGE (needles on every branch!), INSTANCED GRASS & SSS WILDFLOWERS
  const foliageMeshes: THREE.InstancedMesh[] = [];
  let foliageSssUniforms: FoliageSssUniforms | null = null;
  let grassUniforms: FoliageSssUniforms | null = null;
  let flowerUniforms: FoliageSssUniforms | null = null;
  let buildingMat: THREE.MeshStandardMaterial | null = null;
  let villaEmissiveMat: THREE.MeshStandardMaterial | null = null;

  const waterY = getWaterLevel(mapId);

  const pickSafeSpots = (
    count: number,
    minOffset: number,
    maxOffset: number,
    spread = 320,
    keepDry = true,
    opts?: { maxHeight?: number; minNormalY?: number; startClearance?: number; sink?: number },
  ) => {
    const spots: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];
    const maxHeight = opts?.maxHeight ?? Infinity;
    const minNormalY = opts?.minNormalY ?? 0.0;
    const startClearance = opts?.startClearance ?? 28;
    const sink = opts?.sink ?? 0.35;
    let guard = 0;
    while (spots.length < count && guard < count * 18) {
      guard++;
      const x = (rand() - 0.5) * spread * 2;
      const z = (rand() - 0.5) * spread * 2 + terrainZOffset;
      const tSample = sampleTerrainPoint(mapId, track, x, z);
      if (tSample.distFromEdge < minOffset || tSample.distFromEdge > maxOffset) continue;
      if (keepDry && mapId === 'alpine' && (tSample.lakeMask > 0.18 || tSample.height < waterY + 0.55)) continue;
      // Keep start/finish straight clear for grandstands, gantry & unobstructed lake vista framing
      if (Math.hypot(x - startPt.x, z - startPt.z) < startClearance) continue;
      const renderedY = sampleRenderedHeight(x, z);
      if (renderedY > maxHeight) continue;
      if (minNormalY > 0) {
        const n = sampleTerrainNormal(mapId, track, x, z);
        if (n.ny < minNormalY) continue;
      }
      spots.push({ x, y: renderedY - sink, z, scale: 0.78 + rand() * 0.75, yaw: rand() * Math.PI * 2 });
    }
    return spots;
  };

  if (mapId === 'jungle' || mapId === 'alpine') {
    // Grounded alpine conifer & jungle frond groves with real alpha-cut needles & fronds!
    const spots = pickSafeSpots(210, 8.0, 145, 330, true, {
      maxHeight: mapId === 'alpine' ? 22 : Infinity,
      minNormalY: mapId === 'alpine' ? 0.78 : 0.65,
      startClearance: 32,
      sink: 0.45,
    });
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.36, mapId === 'alpine' ? 9.8 : 7.0, 7);
    trunkGeo.translate(0, mapId === 'alpine' ? 4.9 : 3.5, 0);
    const trunks = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: mapId === 'jungle' ? 0x523722 : 0x4b3828, roughness: 0.94 }),
      spots.length,
    );
    trunks.castShadow = !isSoftwareGl;
    trunks.receiveShadow = true;

    const canopyGeo = mapId === 'alpine' ? buildAlphaPineGeometry() : buildTropicalFrondGeometry();
    foliageSssUniforms = {
      uSunDir: { value: new THREE.Vector3(0.45, 0.18, -0.82).normalize() },
      uSunColor: { value: new THREE.Color(0xffb162) },
      uTime: { value: 0 },
    };
    const fSss = foliageSssUniforms;
    const canopyMat = new THREE.MeshStandardMaterial({
      map: mapId === 'alpine' ? pineBranchTex : tropicalFrondTex,
      alphaTest: 0.44,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.0,
      color: 0xffffff,
    });
    canopyMat.customProgramCacheKey = () => 'alpha-foliage-sss-wind-v2';
    canopyMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSunDir = fSss.uSunDir;
      shader.uniforms.uSunColor = fSss.uSunColor;
      shader.uniforms.uTime = fSss.uTime;
      shader.vertexShader =
        `uniform float uTime;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float _swayH = smoothstep(2.0, 10.5, transformed.y);
          float _phase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.11;
          transformed.x += sin(uTime * 1.45 + _phase + transformed.y * 0.35) * 0.16 * _swayH;
          transformed.z += cos(uTime * 1.15 + _phase) * 0.11 * _swayH;`,
        );
      shader.fragmentShader =
        `uniform vec3 uSunDir;\nuniform vec3 uSunColor;\n` +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec3 _sssView = normalize(vViewPosition);
          vec3 _sssSunView = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          float _sssBack = pow(clamp(dot(_sssView, -_sssSunView), 0.0, 1.0), 2.4);
          outgoingLight += diffuseColor.rgb * uSunColor * (_sssBack * 0.68);
          #include <opaque_fragment>
          `,
        );
    };

    const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, spots.length);
    canopyMesh.castShadow = !isSoftwareGl && !isMobilePerf;
    canopyMesh.receiveShadow = true;

    spots.forEach((sp, i) => {
      const sy = sp.scale * (0.9 + rand() * 0.48);
      _dummy.position.set(sp.x, sp.y - 0.1, sp.z);
      _dummy.rotation.set((rand() - 0.5) * 0.06, sp.yaw, (rand() - 0.5) * 0.06);
      _dummy.scale.set(sp.scale, sy, sp.scale);
      _dummy.updateMatrix();
      trunks.setMatrixAt(i, _dummy.matrix);
      canopyMesh.setMatrixAt(i, _dummy.matrix);

      if (mapId === 'jungle') {
        _color.setHSL(0.28 + (rand() - 0.5) * 0.07, 0.52, 0.72 + rand() * 0.25);
      } else {
        _color.setHSL(0.33 + (rand() - 0.5) * 0.08, 0.24, 0.76 + rand() * 0.24);
      }
      canopyMesh.setColorAt(i, _color);
    });

    trunks.instanceMatrix.needsUpdate = true;
    trunks.computeBoundingSphere();
    canopyMesh.instanceMatrix.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
    canopyMesh.computeBoundingSphere();
    group.add(trunks, canopyMesh);
    foliageMeshes.push(canopyMesh);

    // Sculpted overhanging roadside granite cliff boulders (cast crisp soft shadows!)
    const rockSpots = pickSafeSpots(68, 7.5, 115, 295, true, {
      maxHeight: mapId === 'alpine' ? 21 : Infinity,
      minNormalY: mapId === 'alpine' ? 0.78 : 0.65,
      startClearance: 32,
      sink: 0.55,
    });
    const rockGeo = new THREE.DodecahedronGeometry(2.1, 1);
    const rockMat = new THREE.MeshStandardMaterial({
      map: biomeBundle.rockMap,
      normalMap: biomeBundle.rockNormalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.92,
      metalness: 0.04,
      color: 0xffffff,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockSpots.length);
    rocks.castShadow = !isSoftwareGl;
    rocks.receiveShadow = true;
    rockSpots.forEach((sp, i) => {
      _dummy.position.set(sp.x, sp.y, sp.z);
      _dummy.rotation.set(rand(), rand(), rand());
      _dummy.scale.set(sp.scale * 1.55, sp.scale * 0.85, sp.scale * 1.25);
      _dummy.updateMatrix();
      rocks.setMatrixAt(i, _dummy.matrix);
    });
    rocks.instanceMatrix.needsUpdate = true;
    rocks.computeBoundingSphere();
    group.add(rocks);

    // Dramatic tall foreground cliff outcrop stack right beside the alpine curve to block the sun cleanly
    if (mapId === 'alpine') {
      const buttressPositions = [
        { x: 54, z: 31, sx: 14, sy: 18, sz: 11 },
        { x: 68, z: 36, sx: 18, sy: 28, sz: 14 },
        { x: 84, z: 32, sx: 16, sy: 22, sz: 12 },
        { x: 100, z: 35, sx: 15, sy: 16, sz: 11 },
        { x: -16, z: 26, sx: 11, sy: 12, sz: 8 },
      ];
      buttressPositions.forEach((b, idx) => {
        const bg = new THREE.DodecahedronGeometry(1.0, 2);
        const bp = bg.attributes.position as THREE.BufferAttribute;
        for (let k = 0; k < bp.count; k++) {
          const vx = bp.getX(k);
          const vy = bp.getY(k);
          const vz = bp.getZ(k);
          const jag = 0.82 + Math.abs(Math.sin(vx * 3.1 + idx) * Math.cos(vy * 2.4 + vz * 2.7)) * 0.34;
          bp.setXYZ(k, vx * jag, vy < -0.35 ? -0.35 : vy * jag, vz * jag);
        }
        bg.computeVertexNormals();
        const bm = new THREE.Mesh(bg, rockMat);
        const gY = sampleRenderedHeight(b.x, b.z);
        bm.position.set(b.x, gY + b.sy * 0.08, b.z);
        bm.scale.set(b.sx, b.sy, b.sz);
        bm.rotation.set(0.08, idx * 0.9, -0.05);
        bm.castShadow = !isSoftwareGl;
        bm.receiveShadow = true;
        group.add(bm);
      });
    }

    // 9. INSTANCING: Thousands of curved grass tufts swaying in the mountain breeze!
    const grassCount = mapId === 'alpine' ? (isMobilePerf ? 1100 : 2200) : isMobilePerf ? 900 : 1800;
    const grassSpots: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];
    let gGuard = 0;
    while (grassSpots.length < grassCount && gGuard < grassCount * 6) {
      gGuard++;
      // Bias extra density along track verges & around the scenic start/lake meadow
      const nearHero = rand() < 0.58;
      const x = nearHero ? -45 + rand() * 190 : (rand() - 0.5) * 460;
      const z = nearHero ? -75 + rand() * 115 : (rand() - 0.5) * 440 - 105;
      const ts = sampleTerrainPoint(mapId, track, x, z);
      if (ts.distFromEdge < 0.4 || ts.distFromEdge > (nearHero ? 55 : 130)) continue;
      const renderedY = sampleRenderedHeight(x, z);
      if (mapId === 'alpine' && (ts.lakeMask > 0.36 || renderedY < waterY + 0.18 || renderedY > 23)) continue;
      grassSpots.push({ x, y: renderedY - 0.06, z, scale: 0.75 + rand() * 1.05, yaw: rand() * Math.PI * 2 });
    }
    if (grassSpots.length > 0) {
      const grassGeo = buildGrassTuftGeometry();
      grassUniforms = {
        uSunDir: { value: new THREE.Vector3(0.45, 0.18, -0.82).normalize() },
        uSunColor: { value: new THREE.Color(0xffb162) },
        uTime: { value: 0 },
      };
      const gU = grassUniforms;
      const grassMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0.0,
        side: THREE.DoubleSide,
      });
      grassMat.customProgramCacheKey = () => 'instanced-grass-wind-v1';
      grassMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = gU.uTime;
        shader.uniforms.uSunDir = gU.uSunDir;
        shader.uniforms.uSunColor = gU.uSunColor;
        shader.vertexShader =
          `uniform float uTime;\nvarying float vBladeH;\n` +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vBladeH = uv.y;
            float _gPhase = instanceMatrix[3].x * 0.24 + instanceMatrix[3].z * 0.21;
            float _gust = sin(uTime * 2.1 + _gPhase) * 0.16 + sin(uTime * 3.7 + _gPhase * 1.9) * 0.06;
            transformed.x += _gust * uv.y * uv.y;
            transformed.z += _gust * 0.5 * uv.y * uv.y;`,
          );
        shader.fragmentShader =
          `uniform vec3 uSunDir;\nuniform vec3 uSunColor;\nvarying float vBladeH;\n` +
          shader.fragmentShader
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
              // Soft root ambient occlusion grounding every blade in the moss
              diffuseColor.rgb *= mix(0.42, 1.12, vBladeH);`,
            )
            .replace(
              '#include <opaque_fragment>',
              `
              vec3 _gView = normalize(vViewPosition);
              vec3 _gSun = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
              float _gSss = pow(clamp(dot(_gView, -_gSun), 0.0, 1.0), 2.6) * vBladeH;
              outgoingLight += diffuseColor.rgb * uSunColor * (_gSss * 0.55);
              #include <opaque_fragment>`,
            );
      };

      const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
      grassMesh.receiveShadow = true;
      grassSpots.forEach((sp, i) => {
        _dummy.position.set(sp.x, sp.y, sp.z);
        _dummy.rotation.set(0, sp.yaw, 0);
        _dummy.scale.set(sp.scale, sp.scale * (0.78 + rand() * 0.58), sp.scale);
        _dummy.updateMatrix();
        grassMesh.setMatrixAt(i, _dummy.matrix);
        const goldenMix = rand() > 0.78;
        if (goldenMix) {
          _color.setHSL(0.14 + rand() * 0.04, 0.45, 0.4 + rand() * 0.14);
        } else {
          _color.setHSL(0.24 + (rand() - 0.5) * 0.07, 0.46 + rand() * 0.14, 0.28 + rand() * 0.18);
        }
        grassMesh.setColorAt(i, _color);
      });
      grassMesh.instanceMatrix.needsUpdate = true;
      if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
      grassMesh.computeBoundingSphere();
      group.add(grassMesh);
    }

    // 10. SUBSURFACE SCATTERING WILDFLOWERS: glowing backlit alpine petals along sunny banks!
    const flowerCount = mapId === 'alpine' ? 1250 : 720;
    const flowerSpots: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];
    let fGuard = 0;
    while (flowerSpots.length < flowerCount && fGuard < flowerCount * 7) {
      fGuard++;
      const nearHero = rand() < 0.68;
      const x = nearHero ? -38 + rand() * 165 : (rand() - 0.5) * 380;
      const z = nearHero ? -62 + rand() * 96 : (rand() - 0.5) * 360 - 105;
      const ts = sampleTerrainPoint(mapId, track, x, z);
      if (ts.distFromEdge < 0.6 || ts.distFromEdge > (nearHero ? 42 : 95)) continue;
      const renderedY = sampleRenderedHeight(x, z);
      if (mapId === 'alpine' && (ts.lakeMask > 0.3 || renderedY < waterY + 0.28 || renderedY > 18)) continue;
      flowerSpots.push({ x, y: renderedY - 0.04, z, scale: 0.9 + rand() * 0.95, yaw: rand() * Math.PI * 2 });
    }
    if (flowerSpots.length > 0) {
      const flowerGeo = buildFlowerClusterGeometry();
      flowerUniforms = {
        uSunDir: { value: new THREE.Vector3(0.45, 0.18, -0.82).normalize() },
        uSunColor: { value: new THREE.Color(0xffb162) },
        uTime: { value: 0 },
      };
      const flU = flowerUniforms;
      const flowerMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: 0xffffff,
        roughness: 0.62,
        metalness: 0.0,
        side: THREE.DoubleSide,
      });
      flowerMat.customProgramCacheKey = () => 'flower-sss-backlit-v1';
      flowerMat.onBeforeCompile = (shader) => {
        shader.uniforms.uSunDir = flU.uSunDir;
        shader.uniforms.uSunColor = flU.uSunColor;
        shader.uniforms.uTime = flU.uTime;
        shader.vertexShader =
          `attribute float aPetalMask;\nuniform float uTime;\nvarying float vPetal;\n` +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vPetal = aPetalMask;
            float _fPhase = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.27;
            float _fBend = smoothstep(0.05, 0.65, transformed.y);
            transformed.x += sin(uTime * 2.25 + _fPhase) * 0.09 * _fBend;`,
          );
        shader.fragmentShader =
          `uniform vec3 uSunDir;\nuniform vec3 uSunColor;\nvarying float vPetal;\n` +
          shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `
            if (vPetal > 0.2) {
              vec3 _flView = normalize(vViewPosition);
              vec3 _flSun = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
              float _flBack = pow(clamp(dot(_flView, -_flSun), 0.0, 1.0), 1.9);
              float _flWrap = clamp(dot(-normalize(normal), _flSun) * 0.5 + 0.65, 0.0, 1.0);
              // Luminous warm subsurface transmission shining directly through thin flower petals!
              vec3 _sssGlow = diffuseColor.rgb * uSunColor * (_flBack * 1.45 + _flWrap * 0.42) * vPetal;
              outgoingLight += _sssGlow;
            }
            #include <opaque_fragment>`,
          );
      };

      const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerSpots.length);
      const alpinePalette = [0xffc83d, 0xff6b81, 0xa78bfa, 0xfff7e6, 0xff8c42];
      const junglePalette = [0xff5f6d, 0xffb347, 0xf472b6, 0xfef08a];
      const pal = mapId === 'alpine' ? alpinePalette : junglePalette;
      flowerSpots.forEach((sp, i) => {
        _dummy.position.set(sp.x, sp.y, sp.z);
        _dummy.rotation.set(0, sp.yaw, 0);
        _dummy.scale.set(sp.scale, sp.scale, sp.scale);
        _dummy.updateMatrix();
        flowerMesh.setMatrixAt(i, _dummy.matrix);
        _color.setHex(pal[i % pal.length]);
        flowerMesh.setColorAt(i, _color);
      });
      flowerMesh.instanceMatrix.needsUpdate = true;
      if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
      flowerMesh.computeBoundingSphere();
      group.add(flowerMesh);
    }

    // Warm-lit terracotta lakeside villas grounded cleanly on dry shorelines
    if (mapId === 'alpine') {
      const villaSpots = pickSafeSpots(22, 18, 105, 275, true, {
        maxHeight: 16,
        minNormalY: 0.84,
        startClearance: 48,
        sink: 0.35,
      });
      const wallGeo = new THREE.BoxGeometry(9.2, 6.2, 11.4);
      wallGeo.translate(0, 3.1, 0);
      villaEmissiveMat = new THREE.MeshStandardMaterial({
        map: textures.villaWallMap,
        emissiveMap: textures.villaEmissiveMap,
        emissive: 0xffb866,
        emissiveIntensity: 1.35,
        roughness: 0.85,
      });
      const baseGeo = new THREE.BoxGeometry(10.6, 5.0, 12.8);
      baseGeo.translate(0, -2.5, 0);
      const roofGeo = new THREE.ConeGeometry(8.2, 3.6, 4);
      roofGeo.rotateY(Math.PI / 4);
      roofGeo.translate(0, 7.9, 0);

      const bases = new THREE.InstancedMesh(baseGeo, new THREE.MeshStandardMaterial({ color: 0x5b5a55, roughness: 0.94 }), villaSpots.length);
      const walls = new THREE.InstancedMesh(wallGeo, villaEmissiveMat, villaSpots.length);
      const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ color: 0xa24a32, roughness: 0.82 }), villaSpots.length);
      walls.castShadow = !isSoftwareGl;
      roofs.castShadow = !isSoftwareGl;
      villaSpots.forEach((sp, i) => {
        _dummy.position.set(sp.x, sp.y, sp.z);
        _dummy.rotation.set(0, sp.yaw, 0);
        _dummy.scale.set(0.85 + rand() * 0.45, 0.85 + rand() * 0.35, 0.85 + rand() * 0.45);
        _dummy.updateMatrix();
        bases.setMatrixAt(i, _dummy.matrix);
        walls.setMatrixAt(i, _dummy.matrix);
        roofs.setMatrixAt(i, _dummy.matrix);
      });
      bases.instanceMatrix.needsUpdate = true;
      bases.computeBoundingSphere();
      walls.instanceMatrix.needsUpdate = true;
      walls.computeBoundingSphere();
      roofs.instanceMatrix.needsUpdate = true;
      roofs.computeBoundingSphere();
      group.add(bases, walls, roofs);
    }
  } else if (mapId === 'city') {
    const spots = pickSafeSpots(110, 13, 150, 330, false);
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    bGeo.translate(0, 0.5, 0);
    buildingMat = new THREE.MeshStandardMaterial({
      map: textures.buildingMap,
      emissiveMap: textures.buildingEmissiveMap,
      emissive: 0xffffff,
      emissiveIntensity: 0.48,
      roughness: 0.28,
      metalness: 0.72,
    });
    const buildings = new THREE.InstancedMesh(bGeo, buildingMat, spots.length);
    spots.forEach((sp, i) => {
      const w = 12 + rand() * 14;
      const d = 12 + rand() * 14;
      const h = 24 + rand() * 72;
      _dummy.position.set(sp.x, sp.y - 0.5, sp.z);
      _dummy.rotation.set(0, Math.floor(rand() * 4) * (Math.PI / 2), 0);
      _dummy.scale.set(w, h, d);
      _dummy.updateMatrix();
      buildings.setMatrixAt(i, _dummy.matrix);
      _color.setHSL(0.58 + (rand() - 0.5) * 0.08, 0.14, 0.72 + rand() * 0.2);
      buildings.setColorAt(i, _color);
    });
    buildings.instanceMatrix.needsUpdate = true;
    if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
    buildings.computeBoundingSphere();
    group.add(buildings);
  } else if (mapId === 'desert') {
    const mesaSpots = pickSafeSpots(54, 18, 160, 340, false);
    const mesaGeo = new THREE.CylinderGeometry(7, 13.5, 26, 8);
    mesaGeo.translate(0, 13, 0);
    const mesas = new THREE.InstancedMesh(mesaGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94 }), mesaSpots.length);
    mesaSpots.forEach((sp, i) => {
      _dummy.position.set(sp.x, sp.y - 2, sp.z);
      _dummy.rotation.set(0, sp.yaw, 0);
      _dummy.scale.set(sp.scale * 1.15, 0.65 + rand() * 1.45, sp.scale);
      _dummy.updateMatrix();
      mesas.setMatrixAt(i, _dummy.matrix);
      _color.setHSL(0.055 + (rand() - 0.5) * 0.025, 0.52, 0.42 + rand() * 0.12);
      mesas.setColorAt(i, _color);
    });
    mesas.instanceMatrix.needsUpdate = true;
    if (mesas.instanceColor) mesas.instanceColor.needsUpdate = true;
    mesas.computeBoundingSphere();
    group.add(mesas);

    const cactusSpots = pickSafeSpots(95, 6, 75, 290, false);
    const cGeo = new THREE.CylinderGeometry(0.32, 0.36, 4.4, 7);
    cGeo.translate(0, 2.2, 0);
    const cacti = new THREE.InstancedMesh(cGeo, new THREE.MeshStandardMaterial({ color: 0x3f6237, roughness: 0.88 }), cactusSpots.length);
    cactusSpots.forEach((sp, i) => {
      _dummy.position.set(sp.x, sp.y, sp.z);
      _dummy.rotation.set(0, sp.yaw, 0);
      _dummy.scale.set(sp.scale, sp.scale * (0.85 + rand() * 0.55), sp.scale);
      _dummy.updateMatrix();
      cacti.setMatrixAt(i, _dummy.matrix);
    });
    cacti.instanceMatrix.needsUpdate = true;
    cacti.computeBoundingSphere();
    group.add(cacti);
  }

  return {
    group,
    definition: track,
    roadMaterial,
    curbMaterial,
    lampBulbMat,
    lampPoolMat,
    lampGlowMat,
    studMat,
    buildingMat,
    villaEmissiveMat,
    gantryLights,
    groundMat,
    foliageMeshes,
    foliageSssUniforms,
    grassUniforms,
    flowerUniforms,
    lakeMistUniforms,
    lakeMistGroup,
    waterMesh,
    waterReflector,
    waterUniforms,
    dispose: () => {
      groundBundle.dispose();
      biomeBundle.dispose();
      waterNormalTex.dispose();
      pineBranchTex.dispose();
      tropicalFrondTex.dispose();
      if (waterReflector) {
        waterReflector.getRenderTarget?.().dispose();
      }
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
