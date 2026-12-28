import * as THREE from 'three';
import {
  getCarById,
  type CaliperColor,
  type CarCustomization,
  type CarSpec,
  type UnderglowColor,
} from '../shared/gameData';
import { buildCockpitSeats } from './cockpitSeat';

export interface CarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontWheelPivots: THREE.Group[];
  wheels: THREE.Group[];
  brakeLightsMat: THREE.MeshStandardMaterial;
  tailGlowSprites: THREE.Sprite[];
  headlightMat: THREE.MeshStandardMaterial;
  headlightBeams: THREE.SpotLight[];
  nitrousFlames: THREE.Mesh[];
  nitrousInnerCores: THREE.Mesh[];
  nitrousHalos: THREE.Sprite[];
  nitrousLight: THREE.PointLight | null;
  underglowLight: THREE.PointLight | null;
  underglowStrip: THREE.Mesh | null;
  paintMat: THREE.MeshPhysicalMaterial;
  rimUniforms: {
    uRimColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uRimStrength: { value: number };
  };
  dispose: () => void;
}

const UNDERGLOW_HEX: Record<UnderglowColor, number> = {
  none: 0x000000,
  amber: 0xf59e0b,
  cyan: 0x06b6d4,
  crimson: 0xef4444,
  emerald: 0x10b981,
};

const CALIPER_HEX: Record<CaliperColor, number> = {
  red: 0xef4444,
  gold: 0xeab308,
  cyan: 0x06b6d4,
  titanium: 0x94a3b8,
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a continuous parametric lofted supercar/GT body shell with:
 * - Sculpted hourglass waist & muscular front/rear flared fenders
 * - Integrated curved wheel-arch cutouts around front & rear axles
 * - Sunken center hood valley framed by raised fender crests
 * - Raised rear haunches / flying buttress deck
 * - Smooth tumblehome sides so mirror reflections flow unbroken nose-to-tail
 */
function buildSculptedBodyGeometry(
  spec: CarSpec,
  groundClear: number,
  frontZ: number,
  rearZ: number,
): THREE.BufferGeometry {
  const d = spec.dimensions;
  const hw = d.width * 0.5;
  const hl = d.length * 0.5;
  const h = d.bodyHeight;
  const isMid = spec.silhouette === 'exotic' || spec.silhouette === 'hyper';
  const isHyper = spec.silhouette === 'hyper';
  const isRally = spec.silhouette === 'rally';

  const zSteps = 32;
  // Cross-section angles around full loop (right under -> right side -> crown -> left side -> left under)
  const ringPts = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const t = iz / zSteps; // 0 = rear tail (-hl), 1 = front nose (+hl)
    const z = -hl + t * d.length;

    // Longitudinal rounded nose & tail taper
    const tailTaper = smoothstep(0.0, 0.14, t);
    const noseTaper = smoothstep(1.0, 0.84, t);
    const endCurve = Math.pow(Math.min(tailTaper, noseTaper), 0.55);

    // Muscular hourglass waist + wide flared fenders over both axles
    const rearFlare = Math.exp(-Math.pow((z - rearZ) / 0.72, 2)) * (isHyper ? 0.13 : isMid ? 0.11 : 0.085);
    const frontFlare = Math.exp(-Math.pow((z - frontZ) / 0.68, 2)) * (isHyper ? 0.095 : 0.075);
    const doorPinch = -Math.exp(-Math.pow((t - 0.5) / 0.2, 2)) * (isHyper ? 0.08 : 0.055);
    const baseHalfW = hw * (0.86 + 0.09 * endCurve) + (rearFlare + frontFlare + doorPinch) * endCurve;

    // Beltline & fender-crest vertical profile along car length
    const noseDrop = Math.pow(Math.max(0, (t - 0.56) / 0.44), 1.65) * (isHyper ? 0.44 : isMid ? 0.36 : 0.26);
    const tailRise = Math.pow(Math.max(0, (0.38 - t) / 0.38), 1.4) * (isHyper ? 0.11 : 0.09);
    const tailEndDrop = (1 - smoothstep(0.0, 0.09, t)) * 0.12;
    const archPeakF = Math.exp(-Math.pow((z - frontZ) / 0.62, 2)) * (isRally ? 0.11 : 0.14);
    const archPeakR = Math.exp(-Math.pow((z - rearZ) / 0.68, 2)) * (isRally ? 0.1 : 0.15);

    const shoulderY = groundClear + h * (1.02 - noseDrop + tailRise - tailEndDrop) + (archPeakF + archPeakR) * 0.55;
    const centerCrownY =
      groundClear +
      h * (0.98 - noseDrop * 1.18 + tailRise * 0.35 - tailEndDrop * 0.9) -
      (isMid ? 0.025 : 0.0);

    // Semicircular wheel-arch cutout lifts lower edge cleanly around both wheels
    const archRadius = d.wheelRadius * 1.11;
    let archLift = 0;
    for (const wz of [frontZ, rearZ]) {
      const dz = Math.abs(z - wz);
      if (dz < archRadius) {
        const yArch = d.wheelRadius + Math.sqrt(Math.max(0, archRadius * archRadius - dz * dz)) * 0.98;
        archLift = Math.max(archLift, yArch - (groundClear + 0.04));
      }
    }

    const rockerBase = groundClear + 0.04 + (1 - smoothstep(0.0, 0.08, t)) * 0.14 + (1 - smoothstep(1.0, 0.9, t)) * 0.06;

    // Cross-section curve sampled CCW around the car (looking from front toward rear)
    for (let ir = 0; ir <= ringPts; ir++) {
      const u = ir / ringPts; // 0..1 around perimeter
      let x = 0;
      let y = 0;

      if (u <= 0.12) {
        // Underbody right half (flat diffuser floor)
        const k = u / 0.12;
        x = baseHalfW * 0.84 * k;
        y = rockerBase;
      } else if (u <= 0.34) {
        // Sculpted lower rocker -> flared rounded side door / fender curve
        const k = (u - 0.12) / 0.22;
        const flareBulge = Math.sin(k * Math.PI) * 0.075 * endCurve;
        const archTuck = (1 - smoothstep(0.0, 0.45, k)) * archLift * 0.65;
        const sideSqueeze = Math.exp(-Math.pow((t - 0.48) / 0.18, 2)) * Math.sin(k * Math.PI) * 0.055;
        x = baseHalfW * (0.86 + 0.16 * Math.pow(Math.sin(k * Math.PI * 0.5), 0.72)) + flareBulge - sideSqueeze;
        const yStart = rockerBase + archLift;
        y = yStart + (shoulderY - yStart) * Math.pow(k, 0.85) - archTuck * 0.25;
      } else if (u <= 0.66) {
        // Smooth flowing top deck: right fender crest -> sculpted center hood/deck valley -> left fender crest
        const k = (u - 0.34) / 0.32; // 0 = right shoulder, 0.5 = center, 1 = left shoulder
        const sNorm = 1 - k * 2; // +1 right -> 0 center -> -1 left
        const absS = Math.abs(sNorm);
        // Sculpted twin muscular fender ridges curving down gracefully toward center
        const ridge = Math.pow(Math.sin(absS * Math.PI * 0.85), 1.35) * (0.045 + (archPeakF + archPeakR) * 0.25);
        const hoodScoopCurve = smoothstep(0.58, 0.92, t) * (1 - absS * absS) * (isHyper ? -0.05 : -0.025);
        const tumble = 0.89 + 0.09 * Math.pow(absS, 0.9);
        x = sNorm * baseHalfW * tumble;
        const crownBlend = Math.pow(1 - absS, 1.45);
        y = shoulderY * (1 - crownBlend) + centerCrownY * crownBlend + ridge + hoodScoopCurve;
      } else if (u <= 0.88) {
        // Left fender/door curve mirrored cleanly
        const k = 1 - (u - 0.66) / 0.22;
        const flareBulge = Math.sin(k * Math.PI) * 0.075 * endCurve;
        const archTuck = (1 - smoothstep(0.0, 0.45, k)) * archLift * 0.65;
        const sideSqueeze = Math.exp(-Math.pow((t - 0.48) / 0.18, 2)) * Math.sin(k * Math.PI) * 0.055;
        x = -(baseHalfW * (0.86 + 0.16 * Math.pow(Math.sin(k * Math.PI * 0.5), 0.72)) + flareBulge - sideSqueeze);
        const yStart = rockerBase + archLift;
        y = yStart + (shoulderY - yStart) * Math.pow(k, 0.85) - archTuck * 0.25;
      } else {
        // Underbody left half back to center
        const k = 1 - (u - 0.88) / 0.12;
        x = -baseHalfW * 0.84 * k;
        y = rockerBase;
      }

      // Gently curve nose tip & rear bumper inward in plan view
      const zCurve = Math.pow(Math.abs(x) / Math.max(0.1, hw), 2) * (t > 0.7 ? -0.18 * smoothstep(0.7, 1.0, t) : t < 0.22 ? 0.14 * (1 - smoothstep(0.0, 0.22, t)) : 0);

      positions.push(x, y, z + zCurve);
      uvs.push(u * 2, t * 2.5);
    }
  }

  const stride = ringPts + 1;
  for (let iz = 0; iz < zSteps; iz++) {
    for (let ir = 0; ir < ringPts; ir++) {
      const a = iz * stride + ir;
      const b = a + 1;
      const c = a + stride;
      const dIdx = c + 1;
      indices.push(a, b, c, b, dIdx, c);
    }
  }

  // Cap rear and front ends smoothly around center vertex
  const addCap = (iz: number, flip: boolean) => {
    const startIdx = iz * stride;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let ir = 0; ir < ringPts; ir++) {
      cx += positions[(startIdx + ir) * 3];
      cy += positions[(startIdx + ir) * 3 + 1];
      cz += positions[(startIdx + ir) * 3 + 2];
    }
    cx /= ringPts;
    cy /= ringPts;
    cz /= ringPts;
    const centerIndex = positions.length / 3;
    positions.push(cx, cy, cz + (flip ? -0.05 : 0.05));
    uvs.push(0.5, 0.5);
    for (let ir = 0; ir < ringPts; ir++) {
      const a = startIdx + ir;
      const b = startIdx + ir + 1;
      if (flip) indices.push(centerIndex, b, a);
      else indices.push(centerIndex, a, b);
    }
  };
  addCap(0, true);
  addCap(zSteps, false);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a sleek, inward-tapered (tumblehome) teardrop fastback glasshouse canopy
 * that curves cleanly down into the body waist and rear engine deck.
 */
function buildTeardropCanopyGeometry(
  cabWidth: number,
  cabLength: number,
  cabHeight: number,
  cabBase: number,
  cabOffsetZ: number,
): THREE.BufferGeometry {
  const zSteps = 22;
  const xSteps = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const t = iz / zSteps; // 0 = rear fastback edge, 1 = front windshield base
    const zLocal = (t - 0.5) * cabLength * 1.18;
    const z = cabOffsetZ + zLocal;

    // Teardrop dome silhouette: fast sloped windshield forward, sensual sweeping fastback rear
    const frontRamp = smoothstep(1.0, 0.62, t);
    const rearSlope = Math.pow(smoothstep(0.0, 0.54, t), 0.78);
    const hFactor = Math.min(frontRamp, rearSlope);

    // Taper width organically toward windshield nose & rear tail (classic GT teardrop!)
    const wProfile = 0.68 + 0.32 * Math.pow(Math.sin(t * Math.PI), 0.58);
    const halfWBase = cabWidth * 0.5 * wProfile;
    // Strong tumblehome narrows the roof smoothly compared to the beltline
    const roofHeight = cabHeight * hFactor;

    for (let ix = 0; ix <= xSteps; ix++) {
      const s = (ix / xSteps) * 2 - 1; // -1..+1
      const absS = Math.abs(s);
      // Curved bubble glass arc: steep curved side glass + crowned roof
      const arcY = Math.pow(Math.max(0, 1 - Math.pow(absS, 2.35)), 0.55);
      const tumbleX = s * halfWBase * (1 - arcY * 0.24);
      const y = cabBase - 0.04 + roofHeight * arcY;
      // Gently wrap windshield forward at center
      const zWrap = (1 - absS * absS) * (t > 0.5 ? 0.14 : -0.1) * Math.sin(t * Math.PI);

      positions.push(tumbleX, y, z + zWrap);
      uvs.push(ix / xSteps, t);
    }
  }

  const stride = xSteps + 1;
  for (let iz = 0; iz < zSteps; iz++) {
    for (let ix = 0; ix < xSteps; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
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

/**
 * Flush curved glossy/carbon roof cap wrapping over the center crest of the canopy.
 */
function buildRoofCapGeometry(
  cabWidth: number,
  cabLength: number,
  cabHeight: number,
  cabBase: number,
  cabOffsetZ: number,
): THREE.BufferGeometry {
  const zSteps = 14;
  const xSteps = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= zSteps; iz++) {
    const t = 0.26 + (iz / zSteps) * 0.42; // spans center roof crown only
    const zLocal = (t - 0.5) * cabLength * 1.18;
    const z = cabOffsetZ + zLocal;
    const frontRamp = smoothstep(1.0, 0.62, t);
    const rearSlope = Math.pow(smoothstep(0.0, 0.54, t), 0.78);
    const hFactor = Math.min(frontRamp, rearSlope);
    const wProfile = 0.68 + 0.32 * Math.pow(Math.sin(t * Math.PI), 0.58);
    const halfW = cabWidth * 0.5 * wProfile * 0.78;
    const roofHeight = cabHeight * hFactor;

    for (let ix = 0; ix <= xSteps; ix++) {
      const s = (ix / xSteps) * 2 - 1;
      const absS = Math.abs(s);
      const y = cabBase - 0.02 + roofHeight * (0.97 - absS * absS * 0.06) + 0.015;
      const zWrap = (1 - absS * absS) * (t > 0.5 ? 0.1 : -0.06);
      positions.push(s * halfW, y, z + zWrap);
      uvs.push(ix / xSteps, iz / zSteps);
    }
  }

  const stride = xSteps + 1;
  for (let iz = 0; iz < zSteps; iz++) {
    for (let ix = 0; ix < xSteps; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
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

function buildWheel(
  radius: number,
  width: number,
  rimStyle: CarCustomization['rims'],
  caliperHex: number,
  isLeft: boolean,
): { wheelSpin: THREE.Group; hubAssembly: THREE.Group } {
  const hubAssembly = new THREE.Group();
  const wheelSpin = new THREE.Group();
  const s = isLeft ? 1 : -1;

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x101216,
    roughness: 0.84,
    metalness: 0.05,
  });
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 28, 1, true);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheelSpin.add(tire);

  const sideGeo = new THREE.TorusGeometry(radius * 0.79, radius * 0.145, 8, 28);
  sideGeo.rotateY(Math.PI / 2);
  const outerSide = new THREE.Mesh(sideGeo, tireMat);
  outerSide.position.x = s * (width * 0.44);
  const innerSide = outerSide.clone();
  innerSide.position.x = -s * (width * 0.44);
  wheelSpin.add(outerSide, innerSide);

  const rimColor = rimStyle === 'forged' ? 0xf2cb6c : rimStyle === 'turbine' ? 0xeef4fb : 0xe4e9f0;
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    roughness: 0.16,
    metalness: 0.88,
    envMapIntensity: 2.3,
  });

  const lipGeo = new THREE.TorusGeometry(radius * 0.68, radius * 0.046, 10, 28);
  lipGeo.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeo, rimMat);
  lip.position.x = s * (width * 0.49);
  wheelSpin.add(lip);

  const barrelGeo = new THREE.CylinderGeometry(radius * 0.65, radius * 0.65, width * 0.88, 24, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  wheelSpin.add(new THREE.Mesh(barrelGeo, new THREE.MeshStandardMaterial({ color: 0x1e242e, roughness: 0.4, metalness: 0.75, side: THREE.DoubleSide })));

  // Drilled steel brake rotor
  const rotorMat = new THREE.MeshStandardMaterial({ color: 0x9aa6b4, roughness: 0.22, metalness: 0.92 });
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.53, radius * 0.53, 0.045, 22);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = s * (width * 0.34);
  wheelSpin.add(rotor);

  // Gleaming concave alloy spokes
  const spokeCount = rimStyle === 'mesh' ? 10 : rimStyle === 'turbine' ? 8 : rimStyle === 'forged' ? 6 : 5;
  const spokeX = s * (width * 0.465);
  for (let i = 0; i < spokeCount; i++) {
    const angle = (i / spokeCount) * Math.PI * 2;
    const spokeThick = rimStyle === 'mesh' ? radius * 0.048 : radius * 0.072;
    const spokeGeo = new THREE.BoxGeometry(0.032, radius * 0.66, spokeThick);
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.position.set(spokeX, Math.cos(angle) * radius * 0.31, Math.sin(angle) * radius * 0.31);
    spoke.rotation.x = angle + (rimStyle === 'turbine' ? 0.34 : 0.1);
    wheelSpin.add(spoke);
  }

  const capGeo = new THREE.CylinderGeometry(radius * 0.13, radius * 0.14, 0.055, 14);
  capGeo.rotateZ(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, new THREE.MeshStandardMaterial({ color: caliperHex, roughness: 0.18, metalness: 0.78 }));
  cap.position.x = s * (width * 0.49);
  wheelSpin.add(cap);

  // Fixed Brembo-style painted caliper
  const caliper = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.19, radius * 0.42, radius * 0.24),
    new THREE.MeshStandardMaterial({ color: caliperHex, roughness: 0.2, metalness: 0.62 }),
  );
  caliper.position.set(s * (width * 0.36), radius * 0.08, -radius * 0.34);
  hubAssembly.add(caliper);

  hubAssembly.add(wheelSpin);
  return { wheelSpin, hubAssembly };
}

export function buildCarMesh(
  carId: string,
  customization: CarCustomization,
  contactShadowMap: THREE.CanvasTexture | null,
  glowMap: THREE.CanvasTexture | null,
  enableHeadlightSpots: boolean,
  detailMaps?: {
    carFlakeNormalMap?: THREE.CanvasTexture;
    carbonNormalMap?: THREE.CanvasTexture;
    carbonRoughnessMap?: THREE.CanvasTexture;
  },
): CarRig {
  const spec = getCarById(carId);
  const d = spec.dimensions;
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const hw = d.width * 0.5;
  const hl = d.length * 0.5;
  const groundClear = d.wheelRadius * (spec.silhouette === 'rally' ? 0.46 : 0.32);
  const rY = d.bodyHeight;
  const frontZ = hl - 0.88;
  const rearZ = -hl + 0.88;

  const rimUniforms = {
    uRimColor: { value: new THREE.Color(0xffcfa0) },
    uSunDir: { value: new THREE.Vector3(0.45, 0.25, -0.82).normalize() },
    uRimStrength: { value: 0.82 },
  };

  // Liquid-mirror metallic showroom clearcoat paint + subtle micro-flake normal + Fresnel rim light!
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(customization.paintColor || spec.defaultColor),
    metalness: 0.88,
    roughness: 0.085,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    reflectivity: 1.0,
    envMapIntensity: 2.55,
    normalMap: detailMaps?.carFlakeNormalMap ?? null,
    normalScale: new THREE.Vector2(0.055, 0.055),
  });
  paintMat.customProgramCacheKey = () => 'car-paint-fresnel-rim-v2';
  paintMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = rimUniforms.uRimColor;
    shader.uniforms.uSunDir = rimUniforms.uSunDir;
    shader.uniforms.uRimStrength = rimUniforms.uRimStrength;
    shader.fragmentShader =
      `uniform vec3 uRimColor;\nuniform vec3 uSunDir;\nuniform float uRimStrength;\n` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 _fViewDir = normalize(vViewPosition);
        vec3 _fSunView = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float _fresnel = pow(1.0 - max(dot(normalize(normal), _fViewDir), 0.0), 2.8);
        float _rimBack = 0.52 + 0.48 * clamp(dot(_fViewDir, -_fSunView), 0.0, 1.0);
        outgoingLight += uRimColor * (_fresnel * uRimStrength * _rimBack);
        #include <opaque_fragment>
        `,
      );
  };

  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x181d26,
    roughness: detailMaps?.carbonRoughnessMap ? 0.78 : 0.28,
    metalness: 0.55,
    clearcoat: 0.92,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.9,
    normalMap: detailMaps?.carbonNormalMap ?? null,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: detailMaps?.carbonRoughnessMap ?? null,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x0a0d12,
    roughness: 0.65,
    metalness: 0.22,
  });

  // High-gloss curved smoked glasshouse with mirror clearcoat reflection!
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x08111e,
    metalness: 0.36,
    roughness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.01,
    reflectivity: 1.0,
    envMapIntensity: 2.85,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xf2f6fa,
    metalness: 0.96,
    roughness: 0.08,
    envMapIntensity: 2.4,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff5e0,
    emissiveIntensity: 2.8,
    roughness: 0.04,
    metalness: 0.2,
  });

  // Ruby taillight lens with translucent subsurface scattering glow
  const brakeLightsMat = new THREE.MeshStandardMaterial({
    color: 0xa6161c,
    emissive: 0xff1624,
    emissiveIntensity: 2.4,
    roughness: 0.1,
    metalness: 0.22,
  });
  brakeLightsMat.customProgramCacheKey = () => 'taillight-sss-v2';
  brakeLightsMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = rimUniforms.uSunDir;
    shader.fragmentShader =
      `uniform vec3 uSunDir;\n` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 _tView = normalize(vViewPosition);
        vec3 _tSunView = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float _tSss = pow(clamp(dot(_tView, -_tSunView), 0.0, 1.0), 2.4);
        float _tRim = pow(1.0 - max(dot(normalize(normal), _tView), 0.0), 2.2);
        outgoingLight += vec3(1.0, 0.08, 0.12) * (_tSss * 0.65 + _tRim * 0.45);
        #include <opaque_fragment>
        `,
      );
  };

  // 1. Seamless Parametric Lofted Curved Sports Car Hull!
  const bodyGeo = buildSculptedBodyGeometry(spec, groundClear, frontZ, rearZ);
  const mainBody = new THREE.Mesh(bodyGeo, paintMat);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  bodyGroup.add(mainBody);

  // Dark inner wheel-well arch liners tucked inside cutouts
  const wellGeo = new THREE.CylinderGeometry(d.wheelRadius * 1.09, d.wheelRadius * 1.09, d.wheelWidth * 1.48, 16);
  wellGeo.rotateZ(Math.PI / 2);
  for (const side of [-1, 1]) {
    for (const wz of [frontZ, rearZ]) {
      const well = new THREE.Mesh(wellGeo, darkTrimMat);
      well.position.set(side * (hw - 0.28), d.wheelRadius + 0.02, wz);
      bodyGroup.add(well);
    }
  }

  // 2. Interior Cabin Floor + Twin Sculpted Bucket Seats (`cockpitSeat.ts`)
  const cabBase = groundClear + rY * 0.94;
  const cabinOffsetZ = spec.silhouette === 'exotic' || spec.silhouette === 'hyper' ? 0.12 : -0.14;
  const cabWidth = d.width * 0.72;

  const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.62, 0.06, d.cabinLength * 0.96), darkTrimMat);
  cabinFloor.position.set(0, cabBase - 0.08, cabinOffsetZ - 0.04);
  bodyGroup.add(cabinFloor);

  const seatAccent = new THREE.Color(customization.paintColor || spec.defaultColor).getHex();
  const seatRig = buildCockpitSeats(d.width * 0.95, cabinOffsetZ, cabBase - 0.06, seatAccent, d.cabinHeight);
  bodyGroup.add(seatRig.group);

  // Teardrop Tumblehome Glasshouse Canopy + Flush Curved Roof Cap
  const cabGeo = buildTeardropCanopyGeometry(cabWidth, d.cabinLength * 1.12, d.cabinHeight * 1.08, cabBase, cabinOffsetZ);
  const cabin = new THREE.Mesh(cabGeo, glassMat);
  cabin.renderOrder = 2;
  bodyGroup.add(cabin);

  const roofGeo = buildRoofCapGeometry(cabWidth, d.cabinLength * 1.12, d.cabinHeight * 1.08, cabBase, cabinOffsetZ);
  const roofShell = new THREE.Mesh(roofGeo, spec.silhouette === 'hyper' || spec.silhouette === 'track' ? carbonMat : paintMat);
  roofShell.castShadow = true;
  roofShell.renderOrder = 3;
  bodyGroup.add(roofShell);

  // 3. Lower Aero Kit: Swept Carbon Front Splitter, Side Skirts, Side Intakes & Venturi Diffuser
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.96, 0.045, 0.48), carbonMat);
  splitter.position.set(0, groundClear + 0.015, hl - 0.18);
  splitter.castShadow = true;
  bodyGroup.add(splitter);

  for (const side of [-1, 1]) {
    // Front splitter curved endplate fin
    const sPlate = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.14, 0.34), carbonMat);
    sPlate.position.set(side * (hw * 0.96), groundClear + 0.075, hl - 0.22);
    bodyGroup.add(sPlate);

    // Low carbon aero side skirt blade
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, d.length * 0.46), carbonMat);
    skirt.position.set(side * (hw - 0.03), groundClear + 0.045, 0);
    bodyGroup.add(skirt);

    // Sculpted dark side air intake behind door waist
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.06, rY * 0.36, 0.56), darkTrimMat);
    intake.position.set(side * (hw - 0.06), groundClear + rY * 0.54, -0.36);
    intake.rotation.y = side * 0.12;
    bodyGroup.add(intake);

    // Sleek teardrop aero wing mirror on slim stalk
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.042), darkTrimMat);
    stalk.position.set(side * (hw - 0.17), cabBase + 0.07, cabinOffsetZ + d.cabinLength * 0.25);
    const mirror = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), paintMat);
    mirror.scale.set(1.22, 0.5, 0.72);
    mirror.position.set(side * (hw - 0.04), cabBase + 0.1, cabinOffsetZ + d.cabinLength * 0.25);
    bodyGroup.add(stalk, mirror);
  }

  // Aggressive wide rear diffuser with vertical venturi strakes
  const rearFascia = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.82, rY * 0.42, 0.16), darkTrimMat);
  rearFascia.position.set(0, groundClear + rY * 0.62, -hl + 0.01);
  bodyGroup.add(rearFascia);

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.84, 0.16, 0.22), carbonMat);
  diffuser.position.set(0, groundClear + 0.19, -hl - 0.02);
  bodyGroup.add(diffuser);
  for (const fx of [-0.62, -0.22, 0, 0.22, 0.62]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.18, 0.22), carbonMat);
    fin.position.set(fx, groundClear + 0.19, -hl - 0.04);
    bodyGroup.add(fin);
  }

  // Low aggressive front air intake mouth with carbon aero blade
  const grille = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.58, rY * 0.24, 0.14), darkTrimMat);
  grille.position.set(0, groundClear + rY * 0.24, hl - 0.03);
  bodyGroup.add(grille);
  const gBlade = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.56, 0.024, 0.1), carbonMat);
  gBlade.position.set(0, groundClear + rY * 0.24, hl + 0.02);
  bodyGroup.add(gBlade);

  // 4. Hood Customization
  const hoodZ = hl * 0.48;
  const hoodY = groundClear + rY * (0.94 - d.noseSlope * 0.48);
  if (customization.hood === 'vented') {
    for (const side of [-1, 1]) {
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.032, 0.54), darkTrimMat);
      v.position.set(side * 0.34, hoodY, hoodZ);
      v.rotation.x = 0.12;
      bodyGroup.add(v);
    }
  } else if (customization.hood === 'scoop') {
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.11, 0.74), carbonMat);
    scoop.position.set(0, hoodY + 0.04, hoodZ - 0.06);
    scoop.rotation.x = 0.1;
    bodyGroup.add(scoop);
  }

  // 5. Rear Spoiler Customization
  const deckY = groundClear + rY * 1.06;
  const deckZ = -hl + 0.24;
  if (customization.spoiler === 'lip') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.84, 0.11, 0.18), carbonMat);
    lip.position.set(0, deckY + 0.05, deckZ - 0.08);
    lip.rotation.x = 0.42;
    bodyGroup.add(lip);
  } else if (customization.spoiler === 'gt_wing') {
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(d.width * 1.04, 0.046, 0.34), carbonMat);
    wingBlade.position.set(0, deckY + 0.46, deckZ - 0.08);
    wingBlade.rotation.x = 0.15;
    wingBlade.castShadow = true;
    bodyGroup.add(wingBlade);
    for (const side of [-1, 1]) {
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.22, 0.4), paintMat);
      ep.position.set(side * d.width * 0.52, deckY + 0.46, deckZ - 0.08);
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.46, 0.13), darkTrimMat);
      st.position.set(side * 0.42, deckY + 0.23, deckZ - 0.06);
      bodyGroup.add(ep, st);
    }
  } else if (customization.spoiler === 'swan_neck') {
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(d.width * 1.08, 0.046, 0.42), carbonMat);
    wingBlade.position.set(0, deckY + 0.56, deckZ - 0.12);
    wingBlade.rotation.x = 0.18;
    wingBlade.castShadow = true;
    bodyGroup.add(wingBlade);
    for (const side of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.6, 0.13), chromeMat);
      st.position.set(side * 0.38, deckY + 0.31, deckZ + 0.04);
      st.rotation.x = -0.22;
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.26, 0.48), carbonMat);
      ep.position.set(side * d.width * 0.54, deckY + 0.54, deckZ - 0.12);
      bodyGroup.add(st, ep);
    }
  }

  // 6. Sleek Angled Multi-Projector LED Headlights + Razor DRL Blades
  const housingGeo = new THREE.BoxGeometry(0.46, 0.095, 0.14);
  const projGeo = new THREE.SphereGeometry(0.042, 10, 8);
  const drlGeo = new THREE.BoxGeometry(0.44, 0.018, 0.055);
  for (const side of [-1, 1]) {
    const hGroup = new THREE.Group();
    hGroup.position.set(side * (hw - 0.42), groundClear + rY * 0.6, hl - 0.1);
    hGroup.rotation.y = side * 0.34;
    hGroup.rotation.x = 0.22;
    hGroup.add(new THREE.Mesh(housingGeo, darkTrimMat));
    for (const px of [-0.11, 0.09]) {
      const proj = new THREE.Mesh(projGeo, headlightMat);
      proj.position.set(px, -0.005, 0.062);
      hGroup.add(proj);
    }
    const drl = new THREE.Mesh(drlGeo, headlightMat);
    drl.position.set(0, 0.036, 0.065);
    hGroup.add(drl);
    bodyGroup.add(hGroup);
  }

  // Sculpted Italian GT Quad Taillight Rings + Sleek Full-Width Rear LED Signature Bar
  const tailGlowSprites: THREE.Sprite[] = [];
  const rearBar = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.72, 0.026, 0.05), brakeLightsMat);
  rearBar.position.set(0, groundClear + rY * 0.74, -hl - 0.055);
  bodyGroup.add(rearBar);

  const ringGeo = new THREE.TorusGeometry(0.088, 0.022, 10, 20);
  const innerCoreGeo = new THREE.CircleGeometry(0.06, 14);
  for (const side of [-1, 1]) {
    for (const offset of [0.24, 0.49]) {
      const tx = side * (hw - offset);
      const ty = groundClear + rY * 0.68;
      const ring = new THREE.Mesh(ringGeo, brakeLightsMat);
      ring.position.set(tx, ty, -hl - 0.065);
      bodyGroup.add(ring);

      const core = new THREE.Mesh(innerCoreGeo, darkTrimMat);
      core.rotation.y = Math.PI;
      core.position.set(tx, ty, -hl - 0.058);
      bodyGroup.add(core);
    }
    if (glowMap) {
      const sm = new THREE.SpriteMaterial({
        map: glowMap,
        color: 0xff2b2b,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(sm);
      sp.position.set(side * (hw * 0.62), groundClear + rY * 0.68, -hl - 0.16);
      sp.scale.set(1.5, 0.72, 1);
      bodyGroup.add(sp);
      tailGlowSprites.push(sp);
    }
  }

  // Headlight SpotLight beam
  const headlightBeams: THREE.SpotLight[] = [];
  if (enableHeadlightSpots) {
    const beam = new THREE.SpotLight(0xfff1db, 0, 72, Math.PI / 4.8, 0.58, 1.35);
    beam.position.set(0, groundClear + rY * 0.6, hl + 0.16);
    const target = new THREE.Object3D();
    target.position.set(0, -0.32, hl + 30);
    bodyGroup.add(target);
    beam.target = target;
    bodyGroup.add(beam);
    headlightBeams.push(beam);
  }

  // 7. Quad Rolled-Lip Titanium Exhausts + Nitro Afterburners
  const exhaustOffsets = [-0.46, -0.32, 0.32, 0.46];
  const nitrousFlames: THREE.Mesh[] = [];
  const nitrousInnerCores: THREE.Mesh[] = [];
  const nitrousHalos: THREE.Sprite[] = [];
  const pipeOuterGeo = new THREE.CylinderGeometry(0.05, 0.052, 0.14, 16);
  pipeOuterGeo.rotateX(Math.PI / 2);
  const pipeLipGeo = new THREE.TorusGeometry(0.046, 0.008, 8, 16);
  const pipeBoreGeo = new THREE.CircleGeometry(0.041, 16);
  pipeBoreGeo.rotateY(Math.PI);

  exhaustOffsets.forEach((ex, i) => {
    const py = groundClear + 0.19;
    const pipe = new THREE.Mesh(pipeOuterGeo, chromeMat);
    pipe.position.set(ex, py, -hl - 0.06);
    bodyGroup.add(pipe);

    const lip = new THREE.Mesh(pipeLipGeo, chromeMat);
    lip.position.set(ex, py, -hl - 0.132);
    bodyGroup.add(lip);

    const bore = new THREE.Mesh(pipeBoreGeo, darkTrimMat);
    bore.position.set(ex, py, -hl - 0.136);
    bodyGroup.add(bore);

    if (i === 0 || i === 3) {
      const outerGeo = new THREE.ConeGeometry(0.15, 2.35, 14, 1, true);
      outerGeo.rotateX(-Math.PI / 2);
      outerGeo.translate(0, 0, -1.175);
      const outerFlame = new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({
          color: 0x0ea5e9,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      outerFlame.position.set(ex, py, -hl - 0.14);
      outerFlame.visible = false;
      bodyGroup.add(outerFlame);
      nitrousFlames.push(outerFlame);

      const innerGeo = new THREE.ConeGeometry(0.068, 1.4, 12);
      innerGeo.rotateX(-Math.PI / 2);
      innerGeo.translate(0, 0, -0.7);
      const innerFlame = new THREE.Mesh(
        innerGeo,
        new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      innerFlame.position.set(ex, py, -hl - 0.14);
      innerFlame.visible = false;
      bodyGroup.add(innerFlame);
      nitrousInnerCores.push(innerFlame);

      if (glowMap) {
        const hs = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glowMap,
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.88,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        hs.position.set(ex, py, -hl - 0.28);
        hs.scale.set(1.9, 1.9, 1);
        hs.visible = false;
        bodyGroup.add(hs);
        nitrousHalos.push(hs);
      }
    }
  });

  let nitrousLight: THREE.PointLight | null = null;
  if (enableHeadlightSpots) {
    nitrousLight = new THREE.PointLight(0x38bdf8, 0, 18, 1.4);
    nitrousLight.position.set(0, groundClear + 0.48, -hl - 1.1);
    bodyGroup.add(nitrousLight);
  }

  // 8. Optional Underglow
  let underglowLight: THREE.PointLight | null = null;
  let underglowStrip: THREE.Mesh | null = null;
  if (customization.underglow !== 'none') {
    const glowHex = UNDERGLOW_HEX[customization.underglow];
    underglowStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(d.width * 0.95, d.length * 0.78),
      new THREE.MeshBasicMaterial({
        color: glowHex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    underglowStrip.rotation.x = -Math.PI / 2;
    underglowStrip.position.y = 0.04;
    root.add(underglowStrip);

    if (enableHeadlightSpots) {
      underglowLight = new THREE.PointLight(glowHex, 3.2, 7.5, 1.6);
      underglowLight.position.set(0, 0.35, 0);
      root.add(underglowLight);
    }
  }

  // 9. Four Rotating Concave Alloy Wheels flush with flared fenders
  const caliperHex = CALIPER_HEX[customization.caliper] ?? CALIPER_HEX.red;
  const trackHalfX = hw - 0.015;
  const frontWheelPivots: THREE.Group[] = [];
  const wheels: THREE.Group[] = [];

  for (const w of [
    { x: trackHalfX, z: frontZ, front: true, left: true },
    { x: -trackHalfX, z: frontZ, front: true, left: false },
    { x: trackHalfX, z: rearZ, front: false, left: true },
    { x: -trackHalfX, z: rearZ, front: false, left: false },
  ]) {
    const { wheelSpin, hubAssembly } = buildWheel(d.wheelRadius, d.wheelWidth, customization.rims, caliperHex, w.left);
    const pivot = new THREE.Group();
    pivot.position.set(w.x, d.wheelRadius, w.z);
    pivot.add(hubAssembly);
    root.add(pivot);
    wheels.push(wheelSpin);
    if (w.front) frontWheelPivots.push(pivot);
  }

  // 10. Ground Contact Shadow Plane
  if (contactShadowMap) {
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(d.width * 1.54, d.length * 1.36),
      new THREE.MeshBasicMaterial({
        map: contactShadowMap,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.03;
    root.add(shadowPlane);
  }

  return {
    root,
    bodyGroup,
    frontWheelPivots,
    wheels,
    brakeLightsMat,
    tailGlowSprites,
    headlightMat,
    headlightBeams,
    nitrousFlames,
    nitrousInnerCores,
    nitrousHalos,
    nitrousLight,
    underglowLight,
    underglowStrip,
    paintMat,
    rimUniforms,
    dispose: () => {
      seatRig.dispose();
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        } else if (obj instanceof THREE.Sprite) {
          obj.material.dispose();
        }
      });
    },
  };
}
