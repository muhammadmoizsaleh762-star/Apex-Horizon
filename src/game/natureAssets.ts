import * as THREE from 'three';

function mergeSimpleGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  const hasPetalMask = parts.every((p) => Boolean(p.attributes.aPetalMask));
  const hasColor = parts.every((p) => Boolean(p.attributes.color));

  for (const p of parts) {
    totalVerts += p.attributes.position.count;
    totalIdx += p.index ? p.index.count : p.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const petal = hasPetalMask ? new Float32Array(totalVerts) : null;
  const color = hasColor ? new Float32Array(totalVerts * 3) : null;
  const indices = new Uint32Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;

  for (const p of parts) {
    const pPos = p.attributes.position;
    const pNorm = p.attributes.normal;
    const pUv = p.attributes.uv;
    const pPetal = p.attributes.aPetalMask;
    const pCol = p.attributes.color;
    const count = pPos.count;

    pos.set(pPos.array as Float32Array, vOffset * 3);
    norm.set(pNorm.array as Float32Array, vOffset * 3);
    uv.set(pUv.array as Float32Array, vOffset * 2);
    if (petal && pPetal) petal.set(pPetal.array as Float32Array, vOffset);
    if (color && pCol) color.set(pCol.array as Float32Array, vOffset * 3);

    if (p.index) {
      const idxArr = p.index.array;
      for (let k = 0; k < idxArr.length; k++) {
        indices[iOffset + k] = idxArr[k] + vOffset;
      }
      iOffset += idxArr.length;
    } else {
      for (let k = 0; k < count; k++) {
        indices[iOffset + k] = k + vOffset;
      }
      iOffset += count;
    }

    vOffset += count;
    p.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (petal) merged.setAttribute('aPetalMask', new THREE.BufferAttribute(petal, 1));
  if (color) merged.setAttribute('color', new THREE.BufferAttribute(color, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Single curved pine bough card whose base attaches at (0,0,0) and arches outward/downward
 * along +Z so radiating whorls form lush natural 3D alpine conifer silhouettes.
 */
function makeBranchCard(length: number, width: number, droop: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, length, 2, 3);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i); // [-len/2 .. +len/2]
    const t = (y + length * 0.5) / length; // 0 = trunk base, 1 = tip
    const z = t * length;
    const archY = Math.sin(t * Math.PI * 0.85) * length * 0.14 - t * t * droop;
    // Slight upward V-cup across width for natural needle volume
    const cupY = Math.abs(x / (width * 0.5)) * 0.18 * (1 - t * 0.5);
    pos.setXYZ(i, x, archY + cupY, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a merged multi-whorl alpha-cutout conifer branch crown (1 draw call for all trees!) */
export function buildAlphaPineGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = [
    { y: 1.9, count: 7, len: 3.4, width: 3.1, droop: 0.82, tilt: 0.26 },
    { y: 3.2, count: 7, len: 3.15, width: 2.9, droop: 0.74, tilt: 0.22 },
    { y: 4.5, count: 6, len: 2.85, width: 2.65, droop: 0.64, tilt: 0.18 },
    { y: 5.8, count: 6, len: 2.5, width: 2.35, droop: 0.54, tilt: 0.12 },
    { y: 7.05, count: 5, len: 2.1, width: 2.0, droop: 0.42, tilt: 0.06 },
    { y: 8.2, count: 5, len: 1.7, width: 1.65, droop: 0.3, tilt: 0.0 },
    { y: 9.25, count: 4, len: 1.25, width: 1.25, droop: 0.18, tilt: -0.08 },
  ];

  tiers.forEach((tier, tIdx) => {
    const phase = tIdx * 0.52;
    for (let i = 0; i < tier.count; i++) {
      const yaw = (i / tier.count) * Math.PI * 2 + phase + ((i % 2) * 0.14 - 0.07);
      const card = makeBranchCard(tier.len, tier.width, tier.droop);
      const pitch = tier.tilt + ((i % 3) - 1) * 0.05;
      const mat = new THREE.Matrix4()
        .makeTranslation(0, tier.y, 0)
        .multiply(new THREE.Matrix4().makeRotationY(yaw))
        .multiply(new THREE.Matrix4().makeRotationX(pitch));
      card.applyMatrix4(mat);
      parts.push(card);
    }
  });

  // Vertical crossed leader spire at the top of the pine
  for (let i = 0; i < 2; i++) {
    const spire = new THREE.PlaneGeometry(1.75, 2.7, 1, 2);
    spire.translate(0, 10.6, 0);
    spire.rotateY(i * (Math.PI * 0.5) + 0.3);
    parts.push(spire);
  }

  return mergeSimpleGeometries(parts);
}

/** Builds radiating alpha-cutout tropical fern/palm canopy fronds */
export function buildTropicalFrondGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = [
    { y: 5.5, count: 7, len: 4.3, width: 2.35, droop: 1.35, tilt: -0.18 },
    { y: 6.45, count: 6, len: 3.55, width: 2.05, droop: 0.92, tilt: -0.45 },
    { y: 7.25, count: 4, len: 2.6, width: 1.65, droop: 0.55, tilt: -0.78 },
  ];
  tiers.forEach((tier, tIdx) => {
    for (let i = 0; i < tier.count; i++) {
      const yaw = (i / tier.count) * Math.PI * 2 + tIdx * 0.52;
      const card = makeBranchCard(tier.len, tier.width, tier.droop);
      const mat = new THREE.Matrix4()
        .makeTranslation(0, tier.y, 0)
        .multiply(new THREE.Matrix4().makeRotationY(yaw))
        .multiply(new THREE.Matrix4().makeRotationX(tier.tilt));
      card.applyMatrix4(mat);
      parts.push(card);
    }
  });
  return mergeSimpleGeometries(parts);
}

/**
 * Multi-blade arched grass tuft geometry (7 tapered curved blades per tuft).
 * Encodes tip height in uv.y (0 = root, 1 = tip) for root AO & wind bend shader.
 */
export function buildGrassTuftGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bladeCount = 7;

  for (let b = 0; b < bladeCount; b++) {
    const yaw = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.35;
    const h = 0.48 + (b % 3) * 0.19;
    const w = 0.11;
    const bend = 0.22 + (b % 2) * 0.14;
    const rOff = 0.08 + (b % 3) * 0.06;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const segs = 3;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const hw = w * (1 - t * 0.92);
      const y = h * t;
      const z = bend * t * t;
      positions.push(-hw, y, z, hw, y, z);
      normals.push(0, 0.35, 0.94, 0, 0.35, 0.94);
      uvs.push(0, t, 1, t);
      if (s < segs) {
        const a = s * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }

    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    blade.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    blade.setIndex(indices);

    const mat = new THREE.Matrix4()
      .makeRotationY(yaw)
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, rOff))
      .multiply(new THREE.Matrix4().makeRotationX(0.14));
    blade.applyMatrix4(mat);
    blade.computeVertexNormals();
    parts.push(blade);
  }

  return mergeSimpleGeometries(parts);
}

/**
 * Cupped alpine wildflower cluster (3 stems + translucent multi-petal blooms).
 * `aPetalMask` = 1.0 on petals (lit with backlit subsurface scattering), 0.0 on stems/leaves.
 */
export function buildFlowerClusterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blooms = [
    { x: 0, z: 0, h: 0.62, r: 0.24, tiltX: 0.14, tiltZ: 0.08 },
    { x: 0.22, z: 0.14, h: 0.5, r: 0.19, tiltX: 0.28, tiltZ: -0.2 },
    { x: -0.2, z: 0.12, h: 0.46, r: 0.18, tiltX: -0.22, tiltZ: 0.22 },
  ];

  for (const bl of blooms) {
    // Slender green stem
    const stem = new THREE.CylinderGeometry(0.018, 0.028, bl.h, 5);
    stem.translate(bl.x, bl.h * 0.5, bl.z);
    const stemCount = stem.attributes.position.count;
    stem.setAttribute('aPetalMask', new THREE.BufferAttribute(new Float32Array(stemCount).fill(0), 1));
    const stemCols = new Float32Array(stemCount * 3);
    for (let i = 0; i < stemCount; i++) {
      stemCols[i * 3] = 0.22;
      stemCols[i * 3 + 1] = 0.46;
      stemCols[i * 3 + 2] = 0.18;
    }
    stem.setAttribute('color', new THREE.BufferAttribute(stemCols, 3));
    parts.push(stem);

    // 6 cupped radiating flower petals (instance color tints the petals!)
    const petalCount = 6;
    for (let p = 0; p < petalCount; p++) {
      const ang = (p / petalCount) * Math.PI * 2;
      const pGeo = new THREE.PlaneGeometry(bl.r * 0.72, bl.r, 1, 2);
      const pPos = pGeo.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < pPos.count; k++) {
        const px = pPos.getX(k);
        const py = pPos.getY(k);
        const t = (py + bl.r * 0.5) / bl.r;
        // Taper tip and cup slightly upward so sunlight backlights the bowl
        const taper = 0.45 + Math.sin(t * Math.PI) * 0.75;
        pPos.setXYZ(k, px * taper, t * t * bl.r * 0.42, t * bl.r);
      }
      pGeo.computeVertexNormals();
      const mat = new THREE.Matrix4()
        .makeTranslation(bl.x, bl.h, bl.z)
        .multiply(new THREE.Matrix4().makeRotationX(bl.tiltX))
        .multiply(new THREE.Matrix4().makeRotationZ(bl.tiltZ))
        .multiply(new THREE.Matrix4().makeRotationY(ang));
      pGeo.applyMatrix4(mat);
      const vc = pGeo.attributes.position.count;
      pGeo.setAttribute('aPetalMask', new THREE.BufferAttribute(new Float32Array(vc).fill(1), 1));
      const pCols = new Float32Array(vc * 3);
      pCols.fill(1);
      pGeo.setAttribute('color', new THREE.BufferAttribute(pCols, 3));
      parts.push(pGeo);
    }

    // Golden warm stamen center
    const center = new THREE.SphereGeometry(bl.r * 0.24, 6, 4);
    center.scale(1, 0.5, 1);
    center.translate(bl.x, bl.h + 0.025, bl.z);
    const cc = center.attributes.position.count;
    center.setAttribute('aPetalMask', new THREE.BufferAttribute(new Float32Array(cc).fill(0.45), 1));
    const cCols = new Float32Array(cc * 3);
    for (let i = 0; i < cc; i++) {
      cCols[i * 3] = 0.98;
      cCols[i * 3 + 1] = 0.76;
      cCols[i * 3 + 2] = 0.16;
    }
    center.setAttribute('color', new THREE.BufferAttribute(cCols, 3));
    parts.push(center);
  }

  return mergeSimpleGeometries(parts);
}
