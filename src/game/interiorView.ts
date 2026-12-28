import * as THREE from 'three';

export interface InteriorViewRig {
  group: THREE.Group;
  setPaintColor: (hex: string) => void;
  setTelemetry: (params: {
    steerAngle: number;
    speedKmh: number;
    gearLabel: string;
    rpmNorm: number;
    nitrousPct: number;
    nitrousActive: boolean;
    catchUpPct: number;
    handbraking: boolean;
    shiftKick: number;
    visible: boolean;
  }) => void;
  dispose: () => void;
}

function createAlcantaraTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  cCtx.fillStyle = '#181c24';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 20 + Math.floor(Math.random() * 20);
    cCtx.fillStyle = `rgb(${v},${v + 2},${v + 7})`;
    cCtx.fillRect(x, y, 2, 2);
    const bv = 90 + Math.floor(Math.random() * 85);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(5, 2);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(5, 2);
  bumpMap.colorSpace = THREE.NoColorSpace;

  return { map, bumpMap };
}

function createCarbonTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 128;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d')!;

  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const diag = ((x + y) / 4) % 2 === 0;
      cCtx.fillStyle = diag ? '#222834' : '#12161e';
      cCtx.fillRect(x, y, 4, 4);
      bCtx.fillStyle = diag ? '#d8d8d8' : '#585858';
      bCtx.fillRect(x, y, 4, 4);
    }
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 3);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(14, 3);
  bumpMap.colorSpace = THREE.NoColorSpace;

  return { map, bumpMap };
}

/**
 * Generates a curved sculpted dashboard wing sweeping across the full cockpit width.
 */
function buildCurvedDashGeometry(): THREE.BufferGeometry {
  const xSegs = 28;
  const zSegs = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= zSegs; iz++) {
    const tz = iz / zSegs; // 0 = near windshield base, 1 = rear lip facing driver
    for (let ix = 0; ix <= xSegs; ix++) {
      const tx = ix / xSegs;
      const sx = tx * 2 - 1; // -1..+1
      const x = sx * 0.96;

      // Wrap dashboard smoothly forward at edges like a real GT cockpit
      const wrapZ = -sx * sx * 0.14;
      const z = -1.04 + tz * 0.44 + wrapZ;

      // Sculpted lower-center cowl so the road & hood fender crests stay crisp and wide
      const binnacleBump = Math.exp(-Math.pow(sx / 0.26, 2)) * (0.048 * Math.sin(tz * Math.PI * 0.9));
      const sideSweep = Math.pow(Math.abs(sx), 2.0) * 0.044;
      const frontDrop = (1 - tz) * 0.022;
      const lipCurve = tz > 0.7 ? -Math.pow((tz - 0.7) / 0.3, 1.8) * 0.16 : 0;

      const y = -0.22 - frontDrop + binnacleBump + sideSweep + lipCurve;
      positions.push(x, y, z);
      uvs.push(tx * 2, tz);
    }
  }

  const stride = xSegs + 1;
  for (let iz = 0; iz < zSegs; iz++) {
    for (let ix = 0; ix < xSegs; ix++) {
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
 * Generates the visible front car hood & sculpted left/right fender crests ahead of the windshield.
 */
function buildVisibleHoodGeometry(): THREE.BufferGeometry {
  const xSegs = 24;
  const zSegs = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= zSegs; iz++) {
    const tz = iz / zSegs; // 0 = nose tip, 1 = windshield base
    const z = -2.18 + tz * 1.18;
    const widthScale = 0.78 + tz * 0.28;
    for (let ix = 0; ix <= xSegs; ix++) {
      const sx = (ix / xSegs) * 2 - 1;
      const absS = Math.abs(sx);
      const x = sx * 0.92 * widthScale;

      // Muscular raised Porsche/Ferrari fender haunches framing a low glossy center valley
      const fenderCrest = Math.pow(absS, 1.65) * 0.145 * (0.58 + 0.42 * tz);
      const centerRidge = Math.exp(-Math.pow(absS / 0.13, 2)) * 0.024;
      const hoodSlope = -Math.pow(1 - tz, 1.28) * 0.165;

      const y = -0.255 + hoodSlope + fenderCrest + centerRidge;
      positions.push(x, y, z);
      uvs.push(ix / xSegs, tz);
    }
  }

  const stride = xSegs + 1;
  for (let iz = 0; iz < zSegs; iz++) {
    for (let ix = 0; ix < xSegs; ix++) {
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
 * First-person realistic supercar / GT3 interior cockpit attached to the camera.
 * Features a visible painted sculpted hood with raised fender crests, curved stitched
 * Alcantara dashboard, carbon-fiber fascia, twin turbine air vents, domed OLED motorsport
 * tachometer cluster, fully visible unclipped flat-bottom steering wheel with rotary dials
 * & paddle shifters, slim swept A-pillars, side wing mirrors, center console & wipers.
 */
export function buildInteriorView(accentColorHex: number): InteriorViewRig {
  const group = new THREE.Group();
  group.visible = false;

  const alcantara = createAlcantaraTextures();
  const carbon = createCarbonTextures();

  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 1024;
  dashCanvas.height = 384;
  const ctx = dashCanvas.getContext('2d')!;
  const dashTex = new THREE.CanvasTexture(dashCanvas);
  dashTex.colorSpace = THREE.SRGBColorSpace;
  dashTex.anisotropy = 4;

  const alcantaraMat = new THREE.MeshStandardMaterial({
    map: alcantara.map,
    bumpMap: alcantara.bumpMap,
    bumpScale: 0.01,
    roughness: 0.86,
    metalness: 0.06,
    envMapIntensity: 0.9,
  });

  const carbonMat = new THREE.MeshPhysicalMaterial({
    map: carbon.map,
    bumpMap: carbon.bumpMap,
    bumpScale: 0.008,
    roughness: 0.24,
    metalness: 0.56,
    clearcoat: 0.95,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.5,
  });

  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x161b24,
    roughness: 0.46,
    metalness: 0.16,
    envMapIntensity: 1.15,
  });

  const stitchMat = new THREE.MeshStandardMaterial({
    color: accentColorHex,
    emissive: accentColorHex,
    emissiveIntensity: 0.35,
    roughness: 0.4,
    metalness: 0.22,
  });

  const brushedAlloyMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.9,
    envMapIntensity: 1.9,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1a202a,
    roughness: 0.34,
    metalness: 0.82,
  });

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: accentColorHex,
    metalness: 0.85,
    roughness: 0.09,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 2.3,
  });

  // 1. Visible Sculpted Car Hood & Raised Fender Crests (makes player feel inside the real car!)
  const hood = new THREE.Mesh(buildVisibleHoodGeometry(), paintMat);
  group.add(hood);

  // Subtle recessed carbon hood heat-extractor vents
  for (const side of [-1, 1]) {
    const hVent = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.014, 0.36), carbonMat);
    hVent.position.set(side * 0.34, -0.255, -1.52);
    hVent.rotation.x = 0.14;
    hVent.rotation.y = side * -0.09;
    group.add(hVent);
  }

  // Soft interior fill bounce light so carbon, leather, stitched trim & brushed alloy pop naturally
  const cockpitFill = new THREE.PointLight(0xe2e8f0, 0.85, 2.4, 2);
  cockpitFill.position.set(0, 0.22, -0.32);
  group.add(cockpitFill);

  // Twin low-profile windshield wiper arms along cowl
  for (const wx of [-0.32, 0.18]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.01, 0.016), darkMetalMat);
    wiper.position.set(wx, -0.215, -1.03);
    wiper.rotation.z = -0.04;
    group.add(wiper);
  }

  // 2. Sculpted Curved Stitched Alcantara Upper Dashboard Wing
  const dashUpper = new THREE.Mesh(buildCurvedDashGeometry(), alcantaraMat);
  group.add(dashUpper);

  // Solid curved dark lower dashboard apron closing the footwell cleanly
  const lowerDash = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.36, 0.38), leatherMat);
  lowerDash.position.set(0, -0.45, -0.82);
  group.add(lowerDash);

  // Flowing woven carbon-fiber mid-fascia trim running full width of cockpit
  const fasciaPts = [
    new THREE.Vector3(-0.94, -0.26, -0.78),
    new THREE.Vector3(-0.46, -0.255, -0.68),
    new THREE.Vector3(0, -0.25, -0.66),
    new THREE.Vector3(0.46, -0.255, -0.68),
    new THREE.Vector3(0.94, -0.26, -0.78),
  ];
  const fasciaCurve = new THREE.CatmullRomCurve3(fasciaPts);
  const fasciaTube = new THREE.Mesh(new THREE.TubeGeometry(fasciaCurve, 32, 0.036, 10, false), carbonMat);
  fasciaTube.scale.set(1, 0.72, 0.85);
  group.add(fasciaTube);

  // Subtle ambient LED light strip recessed under dashboard carbon fascia
  const ledStripMat = new THREE.MeshBasicMaterial({ color: accentColorHex });
  const ledStrip = new THREE.Mesh(new THREE.TubeGeometry(fasciaCurve, 32, 0.0032, 6, false), ledStripMat);
  ledStrip.position.set(0, -0.024, 0.014);
  group.add(ledStrip);

  // Crisp contrast French-stitch accent piping tracing the upper dashboard curve
  const stitchCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.92, -0.205, -0.78),
    new THREE.Vector3(-0.42, -0.222, -0.675),
    new THREE.Vector3(0, -0.172, -0.665),
    new THREE.Vector3(0.42, -0.222, -0.675),
    new THREE.Vector3(0.92, -0.205, -0.78),
  ]);
  const stitchLine = new THREE.Mesh(new THREE.TubeGeometry(stitchCurve, 36, 0.0045, 6, false), stitchMat);
  group.add(stitchLine);

  // 3. Curved Domed Driver's Instrument Binnacle + Unobstructed OLED Digital Cluster
  // Aligned so core RPM arc, speed, gear & nitro stay clearly visible through the upper steering wheel window
  const binnacleArch = new THREE.Mesh(
    new THREE.TorusGeometry(0.178, 0.02, 10, 28, Math.PI),
    alcantaraMat,
  );
  binnacleArch.scale.set(1.18, 0.44, 2.0);
  binnacleArch.position.set(0, -0.158, -0.735);
  binnacleArch.rotation.x = -0.06;
  group.add(binnacleArch);

  // Recessed matte dark cluster bezel backing
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.128, 0.024), darkMetalMat);
  bezel.position.set(0, -0.206, -0.768);
  bezel.rotation.x = -0.08;
  group.add(bezel);

  // OLED Curved-Feel Motorsport Display
  const screenMat = new THREE.MeshBasicMaterial({ map: dashTex });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.114), screenMat);
  screen.position.set(0, -0.206, -0.754);
  screen.rotation.x = -0.08;
  group.add(screen);

  // 4. Twin Circular Brushed-Aluminum Turbine Air Vents (left & right shoulders)
  for (const side of [-1, 1]) {
    const ventGroup = new THREE.Group();
    ventGroup.position.set(side * 0.49, -0.24, -0.70);
    ventGroup.rotation.y = side * -0.28;
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 10, 22), brushedAlloyMat);
    const innerDark = new THREE.Mesh(new THREE.CircleGeometry(0.033, 20), new THREE.MeshBasicMaterial({ color: 0x05070a }));
    innerDark.position.z = -0.002;
    const centerKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 10), brushedAlloyMat);
    centerKnob.rotation.x = Math.PI / 2;
    centerKnob.position.z = 0.003;
    const vaneA = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.003, 0.004), darkMetalMat);
    const vaneB = vaneA.clone();
    vaneB.rotation.z = Math.PI / 2;
    ventGroup.add(outerRing, innerDark, vaneA, vaneB, centerKnob);
    group.add(ventGroup);
  }

  // 5. Center Console Waterfall Stack + Angled Infotainment Display + Start/Stop + Sequential Shifter
  const consoleBase = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.56), carbonMat);
  consoleBase.position.set(0.45, -0.43, -0.5);
  consoleBase.rotation.x = 0.42;
  consoleBase.rotation.y = -0.26;
  group.add(consoleBase);

  // Sleek driver-angled infotainment glass tablet rising cleanly on the right dash wing
  const navCanvas = document.createElement('canvas');
  navCanvas.width = 256;
  navCanvas.height = 160;
  const nCtx = navCanvas.getContext('2d')!;
  nCtx.fillStyle = '#070b14';
  nCtx.fillRect(0, 0, 256, 160);
  nCtx.strokeStyle = 'rgba(56,189,248,0.4)';
  nCtx.lineWidth = 4;
  nCtx.strokeRect(4, 4, 248, 152);
  nCtx.fillStyle = '#94a3b8';
  nCtx.font = 'bold 14px sans-serif';
  nCtx.fillText('TRACK TELEMETRY', 18, 28);
  nCtx.strokeStyle = '#f59e0b';
  nCtx.lineWidth = 5;
  nCtx.beginPath();
  nCtx.moveTo(46, 120);
  nCtx.bezierCurveTo(32, 60, 120, 42, 160, 68);
  nCtx.bezierCurveTo(212, 96, 200, 128, 130, 124);
  nCtx.closePath();
  nCtx.stroke();
  nCtx.fillStyle = '#38bdf8';
  nCtx.beginPath();
  nCtx.arc(105, 58, 7, 0, Math.PI * 2);
  nCtx.fill();
  nCtx.fillStyle = '#e2e8f0';
  nCtx.font = 'bold 13px monospace';
  nCtx.fillText('TIRE 92C  OIL OK', 18, 144);
  const navTex = new THREE.CanvasTexture(navCanvas);
  navTex.colorSpace = THREE.SRGBColorSpace;

  const navGroup = new THREE.Group();
  navGroup.position.set(0.365, -0.258, -0.635);
  navGroup.rotation.y = -0.34;
  navGroup.rotation.x = -0.18;
  const navBezel = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.105, 0.014), darkMetalMat);
  const navScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.154, 0.094), new THREE.MeshBasicMaterial({ map: navTex }));
  navScreen.position.z = 0.008;
  navGroup.add(navBezel, navScreen);
  group.add(navGroup);

  // Red anodized ENGINE START button on console
  const startBtn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.015, 0.012, 16),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0xef4444, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.6 }),
  );
  startBtn.position.set(0.37, -0.318, -0.57);
  startBtn.rotation.x = -1.15;
  group.add(startBtn);

  // Brushed metallic sequential gear shifter stalk + knob
  const shifterPivot = new THREE.Group();
  shifterPivot.position.set(0.42, -0.36, -0.46);
  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.115, 10), brushedAlloyMat);
  stalk.position.y = 0.058;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 12), carbonMat);
  knob.scale.set(0.9, 1.15, 0.9);
  knob.position.y = 0.12;
  const knobCap = new THREE.Mesh(new THREE.CircleGeometry(0.011, 12), stitchMat);
  knobCap.rotation.x = -Math.PI / 2;
  knobCap.position.y = 0.144;
  shifterPivot.add(stalk, knob, knobCap);
  group.add(shifterPivot);

  // 6. Steering Column + FULLY VISIBLE Unclipped Flat-Bottom Motorsport Steering Wheel
  // At fov=72-74°, z=-0.56 keeps the entire wheel rim, flat bottom, paddles, hub & top shift LEDs inside viewport
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.26, 14), darkMetalMat);
  col.rotation.x = Math.PI / 2 - 0.18;
  col.position.set(0, -0.245, -0.66);
  group.add(col);

  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(0, -0.242, -0.56);
  wheelPivot.rotation.x = -0.18;

  // Sculpted D-shaped flat-bottom Alcantara steering rim
  const rimPts: THREE.Vector3[] = [];
  const rimSegs = 40;
  const rimR = 0.138;
  for (let i = 0; i <= rimSegs; i++) {
    const a = (i / rimSegs) * Math.PI * 2;
    let rx = Math.cos(a) * rimR;
    let ry = Math.sin(a) * rimR;
    // Athletic flat-bottom cut & subtle 10-and-2 thumb contour
    if (ry < -rimR * 0.76) ry = -rimR * 0.76;
    const gripBulge = Math.exp(-Math.pow(Math.abs(a - Math.PI * 0.2) / 0.28, 2)) + Math.exp(-Math.pow(Math.abs(a - Math.PI * 0.8) / 0.28, 2));
    rx *= 1 + gripBulge * 0.022;
    rimPts.push(new THREE.Vector3(rx, ry, 0));
  }
  const rimCurve = new THREE.CatmullRomCurve3(rimPts, true);
  const rim = new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 44, 0.0155, 10, true), leatherMat);
  wheelPivot.add(rim);

  // Iconic centered accent 12-o'clock motorsport marker band
  const marker = new THREE.Mesh(new THREE.TorusGeometry(0.0165, 0.0052, 8, 16), stitchMat);
  marker.rotation.y = Math.PI / 2;
  marker.position.set(0, rimR, 0);
  wheelPivot.add(marker);

  // Ferrari/GT3-style live 7-LED shift-light strip mounted across the steering wheel upper crown!
  const wheelLedMats: THREE.MeshBasicMaterial[] = [];
  const ledPod = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.009, 0.014), darkMetalMat);
  ledPod.position.set(0, rimR - 0.014, 0.012);
  wheelPivot.add(ledPod);
  for (let i = 0; i < 7; i++) {
    const lm = new THREE.MeshBasicMaterial({ color: 0x1e293b });
    wheelLedMats.push(lm);
    const lMesh = new THREE.Mesh(new THREE.CircleGeometry(0.0026, 8), lm);
    lMesh.position.set(-0.024 + i * 0.008, rimR - 0.014, 0.0195);
    wheelPivot.add(lMesh);
  }

  // Left & Right sculpted carbon/alloy twin spokes
  for (const side of [-1, 1]) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.014), carbonMat);
    spoke.position.set(side * 0.07, -0.01, -0.002);
    spoke.rotation.z = side * -0.14;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.0055, 0.016), brushedAlloyMat);
    trim.position.set(side * 0.07, -0.001, 0.002);
    trim.rotation.z = side * -0.14;
    wheelPivot.add(spoke, trim);
  }
  // Bottom forked aluminum spoke
  const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.09, 0.014), brushedAlloyMat);
  spokeB.position.set(0, -0.062, -0.002);
  wheelPivot.add(spokeB);

  // Sculpted Compact Carbon Airbag Hub + Center Emblem Ring (leaves generous window above for OLED cluster!)
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.028, 20), carbonMat);
  hub.rotation.x = Math.PI / 2;
  wheelPivot.add(hub);
  const hubRing = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.0024, 8, 24), brushedAlloyMat);
  hubRing.position.z = 0.015;
  const hubEmblem = new THREE.Mesh(new THREE.CircleGeometry(0.013, 16), stitchMat);
  hubEmblem.position.z = 0.0155;
  wheelPivot.add(hubRing, hubEmblem);

  // Ferrari-style rotary Manettino dial + glowing blue NOS button on wheel face
  const manettino = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.011, 0.013, 12),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.28, metalness: 0.55 }),
  );
  manettino.rotation.x = Math.PI / 2;
  manettino.position.set(0.056, -0.016, 0.011);
  const nosBtn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.009, 0.013, 12),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x38bdf8, emissiveIntensity: 0.65, roughness: 0.25 }),
  );
  nosBtn.rotation.x = Math.PI / 2;
  nosBtn.position.set(-0.056, -0.016, 0.011);
  wheelPivot.add(manettino, nosBtn);

  // Tall sculpted brushed-aluminum F1 paddle shifters behind wheel rim
  for (const side of [-1, 1]) {
    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.086, 0.006), brushedAlloyMat);
    paddle.position.set(side * 0.09, 0.03, -0.022);
    paddle.rotation.z = side * -0.15;
    wheelPivot.add(paddle);
  }
  group.add(wheelPivot);

  // 7. Slim Swept Outer A-Pillars + Sculpted Door Shoulders + Exterior Wing Mirrors!
  for (const side of [-1, 1]) {
    const pillarCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.89, -0.22, -0.78),
      new THREE.Vector3(side * 0.84, 0.12, -0.68),
      new THREE.Vector3(side * 0.76, 0.42, -0.56),
    ]);
    const aPillar = new THREE.Mesh(new THREE.TubeGeometry(pillarCurve, 12, 0.028, 8, false), alcantaraMat);
    group.add(aPillar);

    // Side door upper shoulder trim sweeping rearward
    const doorCard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.56), leatherMat);
    doorCard.position.set(side * 0.94, -0.32, -0.56);
    doorCard.rotation.y = side * -0.08;
    group.add(doorCard);

    // Real exterior painted wing mirror peeking cleanly outside each A-pillar!
    const mirrorHousing = new THREE.Mesh(new THREE.SphereGeometry(0.064, 12, 8), paintMat);
    mirrorHousing.scale.set(1.38, 0.6, 0.72);
    mirrorHousing.position.set(side * 0.96, -0.1, -0.84);
    const mirrorGlass = new THREE.Mesh(
      new THREE.CircleGeometry(0.041, 14),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.04, metalness: 0.96, envMapIntensity: 2.4 }),
    );
    mirrorGlass.scale.set(1.32, 0.66, 1);
    mirrorGlass.position.set(side * 0.96, -0.1, -0.79);
    mirrorGlass.rotation.y = side * -0.18;
    group.add(mirrorHousing, mirrorGlass);
  }

  // Sleek upper windshield headliner + subtle tinted sun-strip band visible right along top frame edge
  const roofHeader = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.048, 0.22), alcantaraMat);
  roofHeader.position.set(0, 0.418, -0.55);
  group.add(roofHeader);

  const sunStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 0.055),
    new THREE.MeshBasicMaterial({ color: 0x05080f, transparent: true, opacity: 0.34, depthWrite: false }),
  );
  sunStrip.position.set(0, 0.372, -0.58);
  group.add(sunStrip);

  // Beveled interior rear-view mirror mounted cleanly at top-center
  const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.058, 0.016), darkMetalMat);
  mirrorArm.position.set(0, 0.372, -0.56);
  const mirrorBody = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.048, 0.022), darkMetalMat);
  mirrorBody.position.set(0, 0.335, -0.55);
  const mirrorInner = new THREE.Mesh(
    new THREE.PlaneGeometry(0.19, 0.036),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.05, metalness: 0.96, envMapIntensity: 2.0 }),
  );
  mirrorInner.position.set(0, 0.335, -0.538);
  group.add(mirrorArm, mirrorBody, mirrorInner);

  let lastDrawMs = 0;

  // High-res OLED curved motorsport digital cluster renderer
  const drawCluster = (
    speedKmh: number,
    gearLabel: string,
    rpmNorm: number,
    nitrousPct: number,
    nitrousActive: boolean,
    catchUpPct: number,
    handbraking: boolean,
  ) => {
    const W = 1024;
    const H = 384;
    ctx.clearRect(0, 0, W, H);

    // Rich deep OLED carbon gradient backdrop
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.55, 60, W * 0.5, H * 0.5, 560);
    bg.addColorStop(0, '#0f1624');
    bg.addColorStop(1, '#05080f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle crisp frame border
    ctx.strokeStyle = nitrousActive ? '#38bdf8' : catchUpPct > 0 ? '#f59e0b' : 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 5;
    ctx.strokeRect(8, 8, W - 16, H - 16);

    // Horizontal motorsport shift-light LED array across top
    const ledCount = 18;
    const litLeds = Math.round(rpmNorm * ledCount);
    for (let i = 0; i < ledCount; i++) {
      const lx = 172 + i * 38;
      ctx.fillStyle =
        i < litLeds
          ? i >= 14
            ? '#ef4444'
            : i >= 10
              ? '#f59e0b'
              : '#22c55e'
          : 'rgba(255,255,255,0.09)';
      ctx.beginPath();
      ctx.arc(lx + 10, 38, 10, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sweeping Curved Analog-Style Tachometer Arc in center
    const cx = 512;
    const cy = 248;
    const radius = 152;
    const startA = Math.PI * 0.82;
    const endA = Math.PI * 2.18;
    const totalSpan = endA - startA;

    // Track groove
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startA, endA);
    ctx.stroke();

    // Active RPM progress arc with smooth green -> amber -> crimson gradient
    const activeEnd = startA + totalSpan * Math.min(1, Math.max(0.04, rpmNorm));
    const arcGrad = ctx.createLinearGradient(cx - radius, cy, cx + radius, cy);
    arcGrad.addColorStop(0, '#22c55e');
    arcGrad.addColorStop(0.55, nitrousActive ? '#38bdf8' : '#f59e0b');
    arcGrad.addColorStop(1, '#ef4444');
    ctx.strokeStyle = arcGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startA, activeEnd);
    ctx.stroke();

    // Crisp numeric RPM ticks around dial
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let t = 0; t <= 9; t++) {
      const a = startA + (t / 9) * totalSpan;
      const tx = cx + Math.cos(a) * (radius - 32);
      const ty = cy + Math.sin(a) * (radius - 32);
      ctx.fillStyle = t >= 8 ? '#ef4444' : 'rgba(226,232,240,0.75)';
      ctx.fillText(String(t), tx, ty);
    }

    // Center bold Gear numeral
    ctx.fillStyle = rpmNorm > 0.88 ? '#ef4444' : '#f59e0b';
    ctx.font = 'bold 132px monospace';
    ctx.fillText(gearLabel, cx, cy - 16);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(handbraking ? 'HANDBRAKE' : 'GEAR', cx, cy + 68);

    // Left panel: Digital Speed Readout
    ctx.textAlign = 'left';
    ctx.fillStyle = nitrousActive ? '#7dd3fc' : '#f8fafc';
    ctx.font = 'bold 112px monospace';
    ctx.fillText(String(Math.round(speedKmh)).padStart(3, ' '), 46, 198);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('KM/H', 54, 266);

    // Right panel: Nitrous Gauge + status
    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('NITROUS', 974, 146);

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(744, 174, 230, 34);
    ctx.fillStyle = nitrousActive ? '#7dd3fc' : '#06b6d4';
    ctx.fillRect(744, 174, Math.round((Math.max(0, Math.min(100, nitrousPct)) / 100) * 230), 34);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 56px monospace';
    ctx.fillText(`${Math.round(nitrousPct)}%`, 974, 262);

    ctx.fillStyle = handbraking ? '#ef4444' : '#22c55e';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(handbraking ? 'BRK LOCK' : 'RACE READY', 974, 322);

    dashTex.needsUpdate = true;
  };

  drawCluster(0, '1', 0.2, 100, false, 0, false);

  return {
    group,
    setPaintColor: (hex: string) => {
      paintMat.color.set(hex);
      stitchMat.color.set(hex);
      stitchMat.emissive.set(hex);
      ledStripMat.color.set(hex);
    },
    setTelemetry: (p) => {
      group.visible = p.visible;
      if (!p.visible) return;
      wheelPivot.rotation.z = p.steerAngle * 1.45;
      // Subtle mechanical throw on sequential gear shifter
      shifterPivot.rotation.x = THREE.MathUtils.lerp(shifterPivot.rotation.x, p.shiftKick * 0.34, 0.35);

      // Update steering-wheel crown shift LEDs every frame for instant visual feedback
      const lit = Math.round(p.rpmNorm * wheelLedMats.length);
      for (let i = 0; i < wheelLedMats.length; i++) {
        if (i < lit) {
          wheelLedMats[i].color.setHex(i >= 5 ? 0xef4444 : i >= 3 ? 0xf59e0b : 0x22c55e);
        } else {
          wheelLedMats[i].color.setHex(0x1e293b);
        }
      }

      const now = performance.now();
      if (now - lastDrawMs > 55) {
        lastDrawMs = now;
        drawCluster(
          p.speedKmh,
          p.gearLabel,
          p.rpmNorm,
          p.nitrousPct,
          p.nitrousActive,
          p.catchUpPct,
          p.handbraking,
        );
      }
    },
    dispose: () => {
      dashTex.dispose();
      navTex.dispose();
      alcantara.map.dispose();
      alcantara.bumpMap.dispose();
      carbon.map.dispose();
      carbon.bumpMap.dispose();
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
