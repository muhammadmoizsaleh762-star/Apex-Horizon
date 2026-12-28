import * as THREE from 'three';

export interface CockpitSeatRig {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Builds twin low-slung sculpted racing bucket seats, 4-point harness straps,
 * exposed carbon shell backs, center console tunnel with gated shifter,
 * and a brushed titanium half-cage roll bar sized cleanly inside a GT cabin.
 */
export function buildCockpitSeats(
  width: number,
  cabinOffsetZ: number,
  floorY: number,
  accentColorHex: number,
  cabinHeight = 0.52,
): CockpitSeatRig {
  const group = new THREE.Group();

  // Keep seat tops & roll bar strictly tucked under the roof canopy!
  const fitScale = THREE.MathUtils.clamp((cabinHeight - 0.04) / 0.56, 0.62, 0.92);

  const alcantaraMat = new THREE.MeshStandardMaterial({
    color: 0x1b2029,
    roughness: 0.9,
    metalness: 0.05,
  });

  const leatherBolsterMat = new THREE.MeshStandardMaterial({
    color: 0x11151b,
    roughness: 0.52,
    metalness: 0.1,
  });

  const carbonShellMat = new THREE.MeshPhysicalMaterial({
    color: 0x181c24,
    roughness: 0.32,
    metalness: 0.48,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
  });

  const harnessMat = new THREE.MeshStandardMaterial({
    color: accentColorHex,
    roughness: 0.7,
    metalness: 0.1,
  });

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xb0bcc9,
    roughness: 0.24,
    metalness: 0.92,
  });

  const seatOffsetsX = [-width * 0.175, width * 0.175];

  const cushionGeo = new THREE.BoxGeometry(0.42, 0.065, 0.44);
  const sideBolsterGeo = new THREE.BoxGeometry(0.072, 0.11, 0.46);
  const backGeo = new THREE.BoxGeometry(0.4, 0.42 * fitScale, 0.07);
  const backBolsterGeo = new THREE.BoxGeometry(0.08, 0.44 * fitScale, 0.14);
  const shellGeo = new THREE.BoxGeometry(0.44, 0.46 * fitScale, 0.045);
  const headrestGeo = new THREE.CapsuleGeometry(0.075 * fitScale, 0.12, 4, 10);
  headrestGeo.rotateZ(Math.PI / 2);
  const strapGeo = new THREE.BoxGeometry(0.045, 0.39 * fitScale, 0.018);
  const buckleGeo = new THREE.BoxGeometry(0.065, 0.05, 0.025);
  const slotGeo = new THREE.BoxGeometry(0.065, 0.04, 0.07);

  seatOffsetsX.forEach((sx) => {
    const seat = new THREE.Group();
    seat.position.set(sx, floorY + 0.01, cabinOffsetZ - 0.12);

    const cushion = new THREE.Mesh(cushionGeo, alcantaraMat);
    cushion.position.set(0, 0.035, 0.04);
    cushion.rotation.x = -0.1;
    seat.add(cushion);

    for (const side of [-1, 1]) {
      const tb = new THREE.Mesh(sideBolsterGeo, leatherBolsterMat);
      tb.position.set(side * 0.21, 0.075, 0.04);
      tb.rotation.z = side * -0.18;
      tb.rotation.x = -0.08;
      seat.add(tb);
    }

    const backPivot = new THREE.Group();
    backPivot.position.set(0, 0.06, -0.16);
    backPivot.rotation.x = -0.34; // realistic low-slung supercar recline

    const backPad = new THREE.Mesh(backGeo, alcantaraMat);
    backPad.position.set(0, 0.21 * fitScale, 0.02);
    backPivot.add(backPad);

    const carbonBack = new THREE.Mesh(shellGeo, carbonShellMat);
    carbonBack.position.set(0, 0.22 * fitScale, -0.032);
    backPivot.add(carbonBack);

    for (const side of [-1, 1]) {
      const bb = new THREE.Mesh(backBolsterGeo, leatherBolsterMat);
      bb.position.set(side * 0.2, 0.21 * fitScale, 0.055);
      bb.rotation.y = side * -0.26;
      backPivot.add(bb);

      const slot = new THREE.Mesh(slotGeo, metalMat);
      slot.position.set(side * 0.08, 0.37 * fitScale, 0.0);
      backPivot.add(slot);

      const strap = new THREE.Mesh(strapGeo, harnessMat);
      strap.position.set(side * 0.08, 0.22 * fitScale, 0.06);
      backPivot.add(strap);
    }

    const buckle = new THREE.Mesh(buckleGeo, metalMat);
    buckle.position.set(0, 0.055, 0.095);
    backPivot.add(buckle);

    const headrest = new THREE.Mesh(headrestGeo, leatherBolsterMat);
    headrest.position.set(0, 0.45 * fitScale, 0.01);
    headrest.scale.set(1.0, 0.88, 0.72);
    backPivot.add(headrest);

    seat.add(backPivot);
    group.add(seat);
  });

  // Center carbon tunnel console + aluminum gated shifter knob
  const tunnel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.82), carbonShellMat);
  tunnel.position.set(0, floorY + 0.08, cabinOffsetZ + 0.02);
  group.add(tunnel);

  const shifterStalk = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.11, 10), metalMat);
  shifterStalk.position.set(0, floorY + 0.2, cabinOffsetZ + 0.16);
  shifterStalk.rotation.x = 0.08;
  group.add(shifterStalk);

  const shifterKnob = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 10), harnessMat);
  shifterKnob.position.set(0, floorY + 0.26, cabinOffsetZ + 0.17);
  group.add(shifterKnob);

  // Low-profile titanium half-cage roll bar strictly tucked inside the glass canopy
  const hoopTopY = floorY + cabinHeight * 0.86;
  const hoopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-width * 0.28, floorY + 0.04, cabinOffsetZ - 0.5),
    new THREE.Vector3(-width * 0.25, hoopTopY - 0.04, cabinOffsetZ - 0.44),
    new THREE.Vector3(0, hoopTopY, cabinOffsetZ - 0.42),
    new THREE.Vector3(width * 0.25, hoopTopY - 0.04, cabinOffsetZ - 0.44),
    new THREE.Vector3(width * 0.28, floorY + 0.04, cabinOffsetZ - 0.5),
  ]);
  const hoopGeo = new THREE.TubeGeometry(hoopCurve, 22, 0.018, 8, false);
  const hoop = new THREE.Mesh(hoopGeo, metalMat);
  group.add(hoop);

  const crossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, width * 0.5, 10), metalMat);
  crossBar.rotation.z = Math.PI / 2;
  crossBar.position.set(0, floorY + cabinHeight * 0.52, cabinOffsetZ - 0.46);
  group.add(crossBar);

  return {
    group,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
