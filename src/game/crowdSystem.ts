import * as THREE from 'three';
import type { MapId } from '../shared/gameData';
import type { TrackDefinition } from '../shared/trackData';

export interface CrowdSystem {
  group: THREE.Group;
  update: (timeSec: number, playerX: number, playerZ: number) => number; // returns crowd excitement 0..1
  dispose: () => void;
}

interface SpectatorEntry {
  x: number;
  y: number;
  z: number;
  yaw: number;
  phase: number;
  amp: number;
  scale: number;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function seeded(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Builds Italian/alpine covered spectator grandstands along the start/finish straight
 * and key scenic hairpin decks, filled with instanced animated cheering fans & flags.
 */
export function buildCrowdSystem(track: TrackDefinition, mapId: MapId): CrowdSystem {
  const group = new THREE.Group();
  const rand = seeded(mapId.length * 419 + 77);
  const halfW = track.width * 0.5;
  const samples = track.samples;
  const n = samples.length;

  const spectators: SpectatorEntry[] = [];
  const flagMeshes: { mesh: THREE.Mesh; phase: number; baseY: number }[] = [];
  const hotZones: { x: number; z: number }[] = [];

  // Shared materials for grandstands
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.9, metalness: 0.05 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x5c402a, roughness: 0.88, metalness: 0.04 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x263140, roughness: 0.52, metalness: 0.55 });
  const bannerMat = new THREE.MeshStandardMaterial({
    color: mapId === 'alpine' ? 0xc2410c : mapId === 'jungle' ? 0x059669 : 0xd97706,
    roughness: 0.65,
    metalness: 0.1,
  });

  // Grandstand clusters cleanly offset from start/finish gantry pillars so posts never clip roofs
  const standIndices: { idx: number; side: 1 | -1; len: number; rows: number }[] = [
    { idx: (n - 8) % n, side: -1, len: 30, rows: 3 },
    { idx: 8, side: 1, len: 28, rows: 3 },
    { idx: Math.floor(n * 0.25), side: 1, len: 20, rows: 2 },
    { idx: Math.floor(n * 0.62), side: -1, len: 22, rows: 2 },
  ];

  const flagColors = [0xef4444, 0xf8fafc, 0x10b981, 0xf59e0b, 0x38bdf8];

  standIndices.forEach((st, stIdx) => {
    const p = samples[st.idx];
    const yaw = Math.atan2(p.tx, p.tz);
    const standDist = halfW + 6.4;
    const sx = p.x + p.nx * standDist * st.side;
    const sz = p.z + p.nz * standDist * st.side;
    hotZones.push({ x: sx, z: sz });

    const stand = new THREE.Group();
    stand.position.set(sx, p.y - 0.15, sz);
    // Face inward toward track centerline
    stand.rotation.y = yaw + (st.side === 1 ? -Math.PI / 2 : Math.PI / 2);

    const depth = st.rows * 1.45 + 1.4;
    // Solid stone foundation so stands never float on sloped hillsides
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(st.len + 1.2, 4.0, depth + 0.8), concreteMat);
    plinth.position.set(0, -1.9, -depth * 0.35);
    stand.add(plinth);

    // Tiered seating bleachers
    for (let r = 0; r < st.rows; r++) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(st.len, 0.72, 1.35), r === 0 ? concreteMat : timberMat);
      bench.position.set(0, 0.36 + r * 0.76, -r * 1.35);
      bench.receiveShadow = true;
      bench.castShadow = true;
      stand.add(bench);

      // Populate dense cheering fans along each row
      const count = Math.floor(st.len / 1.45);
      for (let c = 0; c < count; c++) {
        if (rand() < 0.16) continue; // natural gaps
        const localX = -st.len * 0.5 + 0.9 + c * 1.45 + (rand() - 0.5) * 0.35;
        const localY = 0.86 + r * 0.78;
        const localZ = -r * 1.35 + (rand() - 0.5) * 0.18;

        const cy = Math.cos(stand.rotation.y);
        const sy = Math.sin(stand.rotation.y);
        const wx = sx + localX * cy + localZ * sy;
        const wz = sz - localX * sy + localZ * cy;

        spectators.push({
          x: wx,
          y: p.y - 0.15 + localY,
          z: wz,
          yaw: stand.rotation.y + (rand() - 0.5) * 0.35,
          phase: rand() * Math.PI * 2,
          amp: 0.25 + rand() * 0.35,
          scale: 0.88 + rand() * 0.22,
        });
      }
    }

    // Trackside sponsor parapet banner
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(st.len, 0.95, 0.28), bannerMat);
    parapet.position.set(0, 0.95, 0.95);
    stand.add(parapet);

    // Overhead canopy roof + colored front fascia trim + slender steel columns
    const roofH = st.rows * 0.76 + 3.2;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(st.len + 1.0, 0.35, depth + 1.6), roofMat);
    roof.position.set(0, roofH, -depth * 0.35);
    roof.rotation.x = 0.1;
    roof.castShadow = true;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(st.len + 1.08, 0.24, 0.16), bannerMat);
    fascia.position.set(0, roofH - 0.16, 1.42);
    stand.add(roof, fascia);

    const poleCount = Math.max(3, Math.floor(st.len / 8));
    for (let k = 0; k < poleCount; k++) {
      const px = -st.len * 0.46 + (k / (poleCount - 1)) * st.len * 0.92;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, roofH, 7), roofMat);
      post.position.set(px, roofH * 0.5, -st.rows * 1.25 - 0.2);
      stand.add(post);
    }

    // Waving colorful flags on roof corners
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.0, 6), concreteMat);
      pole.position.set(side * (st.len * 0.48), roofH + 1.5, 0.4);
      stand.add(pole);

      const fMat = new THREE.MeshStandardMaterial({
        color: flagColors[(stIdx + (side > 0 ? 1 : 0)) % flagColors.length],
        roughness: 0.72,
        side: THREE.DoubleSide,
      });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.95, 4, 1), fMat);
      flag.position.set(side * (st.len * 0.48) + 0.75, roofH + 2.5, 0.4);
      stand.add(flag);
      flagMeshes.push({ mesh: flag, phase: rand() * Math.PI * 2, baseY: roofH + 2.5 });
    }

    group.add(stand);
  });

  // Extra roadside cheering fan clusters near tight corners
  for (let i = 10; i < n; i += 24) {
    const p = samples[i];
    if (Math.abs(p.curvature) < 0.008) continue;
    const outerSide = p.curvature > 0 ? -1 : 1;
    const dist = halfW + 4.2;
    const yawToRoad = Math.atan2(-p.nx * outerSide, -p.nz * outerSide);
    for (let j = 0; j < 6; j++) {
      const along = (j - 2.5) * 1.5;
      spectators.push({
        x: p.x + p.nx * dist * outerSide + p.tx * along,
        y: p.y - 0.1,
        z: p.z + p.nz * dist * outerSide + p.tz * along,
        yaw: yawToRoad + (rand() - 0.5) * 0.4,
        phase: rand() * Math.PI * 2,
        amp: 0.35 + rand() * 0.3,
        scale: 0.88 + rand() * 0.22,
      });
    }
  }

  // Instanced cheering spectators (Torso + Head + Left Arm + Right Arm = 4 instanced draw calls!)
  const total = spectators.length;
  const torsoGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.68, 7);
  torsoGeo.translate(0, 0.72, 0);
  const headGeo = new THREE.SphereGeometry(0.155, 8, 7);
  headGeo.translate(0, 1.24, 0);
  const armGeo = new THREE.BoxGeometry(0.085, 0.42, 0.085);
  armGeo.translate(0, 0.21, 0);
  const legGeo = new THREE.CylinderGeometry(0.12, 0.15, 0.42, 6);
  legGeo.translate(0, 0.21, 0);

  const jacketMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.04 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.02 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x262f3e, roughness: 0.88, metalness: 0.02 });

  const torsos = new THREE.InstancedMesh(torsoGeo, jacketMat, total);
  const heads = new THREE.InstancedMesh(headGeo, skinMat, total);
  const legs = new THREE.InstancedMesh(legGeo, pantsMat, total);
  const armsL = new THREE.InstancedMesh(armGeo, jacketMat, total);
  const armsR = new THREE.InstancedMesh(armGeo, jacketMat, total);
  [torsos, heads, legs, armsL, armsR].forEach((m) => (m.frustumCulled = false));

  const outfitPalette = [
    0xdc2626, 0x2563eb, 0xf59e0b, 0x10b981, 0xe5e7eb, 0x7c3aed, 0xea580c, 0x0ea5e9, 0xec4899,
  ];
  const skinPalette = [0xf2cbb0, 0xe3b18d, 0xc88d67, 0x9b6849, 0xf7dcc4];

  spectators.forEach((sp, i) => {
    _color.setHex(outfitPalette[Math.floor(rand() * outfitPalette.length)]);
    torsos.setColorAt(i, _color);
    armsL.setColorAt(i, _color);
    armsR.setColorAt(i, _color);
    _color.setHex(skinPalette[Math.floor(rand() * skinPalette.length)]);
    heads.setColorAt(i, _color);

    _dummy.position.set(sp.x, sp.y, sp.z);
    _dummy.rotation.set(0, sp.yaw, 0);
    _dummy.scale.setScalar(sp.scale);
    _dummy.updateMatrix();
    torsos.setMatrixAt(i, _dummy.matrix);
    heads.setMatrixAt(i, _dummy.matrix);
    legs.setMatrixAt(i, _dummy.matrix);
  });

  if (torsos.instanceColor) torsos.instanceColor.needsUpdate = true;
  if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
  if (armsL.instanceColor) armsL.instanceColor.needsUpdate = true;
  if (armsR.instanceColor) armsR.instanceColor.needsUpdate = true;
  torsos.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  legs.instanceMatrix.needsUpdate = true;

  const sinYaws = new Float32Array(total);
  const cosYaws = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    sinYaws[i] = Math.sin(spectators[i].yaw);
    cosYaws[i] = Math.cos(spectators[i].yaw);
  }
  let lastUpdateSec = -1;

  group.add(legs, torsos, heads, armsL, armsR);

  return {
    group,
    update: (timeSec: number, playerX: number, playerZ: number): number => {
      // Squared distance check (avoids Math.hypot every frame)
      let minDistSq = Infinity;
      for (let h = 0; h < hotZones.length; h++) {
        const dx = playerX - hotZones[h].x;
        const dz = playerZ - hotZones[h].z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDistSq) minDistSq = dSq;
      }
      const excitement = minDistSq >= 52 * 52 ? 0 : THREE.MathUtils.clamp(1 - Math.sqrt(minDistSq) / 52, 0, 1);

      // Adaptive culling & throttling: skip GPU buffer uploads completely when far away
      const initialized = lastUpdateSec >= 0;
      if (initialized && minDistSq > 115 * 115) {
        return excitement;
      }
      const minInterval = minDistSq < 55 * 55 ? 0.032 : 0.075; // ~30 Hz close, ~13 Hz mid
      if (initialized && timeSec - lastUpdateSec < minInterval) {
        return excitement;
      }
      lastUpdateSec = timeSec;

      const cheerSpeed = 4.2 + excitement * 7.5;
      const bounceAmp = 0.04 + excitement * 0.16;

      for (let i = 0; i < total; i++) {
        const sp = spectators[i];
        const wave = Math.sin(timeSec * cheerSpeed + sp.phase);
        const hop = wave > 0 ? wave * bounceAmp : 0;

        _dummy.position.set(sp.x, sp.y + hop, sp.z);
        _dummy.rotation.set(0, sp.yaw, 0);
        _dummy.scale.setScalar(sp.scale);
        _dummy.updateMatrix();
        torsos.setMatrixAt(i, _dummy.matrix);
        heads.setMatrixAt(i, _dummy.matrix);

        // Raised cheering arms using precomputed sin/cos (zero trig per frame!)
        const sy = sinYaws[i];
        const cy = cosYaws[i];
        const armAngle = 0.35 + Math.abs(0.65 + excitement * 0.45 + wave * sp.amp) * 0.45;

        _dummy.position.set(sp.x + cy * 0.25, sp.y + 0.96 + hop, sp.z - sy * 0.25);
        _dummy.rotation.set(0, sp.yaw, -armAngle);
        _dummy.scale.setScalar(sp.scale);
        _dummy.updateMatrix();
        armsL.setMatrixAt(i, _dummy.matrix);

        _dummy.position.set(sp.x - cy * 0.25, sp.y + 0.96 + hop, sp.z + sy * 0.25);
        _dummy.rotation.set(0, sp.yaw, armAngle);
        _dummy.scale.setScalar(sp.scale);
        _dummy.updateMatrix();
        armsR.setMatrixAt(i, _dummy.matrix);
      }
      torsos.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      armsL.instanceMatrix.needsUpdate = true;
      armsR.instanceMatrix.needsUpdate = true;

      // Flutter flags
      for (let f = 0; f < flagMeshes.length; f++) {
        const fm = flagMeshes[f];
        fm.mesh.rotation.y = Math.sin(timeSec * 3.8 + fm.phase) * 0.26;
      }

      return excitement;
    },
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
