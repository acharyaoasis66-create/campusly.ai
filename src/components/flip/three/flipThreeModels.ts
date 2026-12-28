import * as THREE from 'three';
import {
  createStadiumScoreboardTexture,
  createVolumetricBeamMesh,
  makeAdBoardTexture,
  makeBuildingFacadeTextures,
  makeCharacterFaceTexture,
  makeConcreteJerseyMaps,
  makeCricketOutfieldMaps,
  makeCricketPitchMaps,
  makeHazardChevronMaps,
  makeJerseyFabricMaps,
  makePbrBrushedMetalMaps,
  makePbrCarbonMaps,
  makePbrCarPaintRoughnessMap,
  makePbrRockMaps,
  makePbrTechPanelMaps,
  makeStadiumCrowdTexture,
  makeWillowWoodTexture,
  makeWoodenCrateMaps,
} from './flipThreeCore';

/**
 * Chamfered architectural/mechanical block created via beveled ExtrudeGeometry
 * so mechanical parts, towers, and props catch realistic specular rim highlights.
 */
export function createBeveledBoxGeometry(
  width: number,
  height: number,
  depth: number,
  bevel = 0.06,
): THREE.BufferGeometry {
  const b = Math.min(bevel, width * 0.22, height * 0.22, depth * 0.22);
  const hw = Math.max(0.01, width * 0.5 - b);
  const hh = Math.max(0.01, height * 0.5 - b);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, depth - b * 2),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: b >= 0.04 ? 4 : 3,
    steps: 1,
  });
  geo.center();
  return geo;
}

function buildDetailedWheel(
  radius: number,
  width: number,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  caliperMat: THREE.Material,
  knobby = false,
): THREE.Group {
  const wGroup = new THREE.Group();

  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 32);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wGroup.add(tire);

  // Off-road knobby tread lugs
  if (knobby) {
    const lugGeo = new THREE.BoxGeometry(width * 0.92, 0.06, 0.11);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, tireMat);
      lug.position.set(0, Math.cos(a) * radius, Math.sin(a) * radius);
      lug.rotation.x = -a;
      wGroup.add(lug);
    }
  }

  // Machined alloy wheel barrel + 5 spokes + brake rotor/caliper
  const rimGeo = new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width * 0.72, 24);
  rimGeo.rotateZ(Math.PI / 2);
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.34 });
  wGroup.add(new THREE.Mesh(rimGeo, barrelMat));

  const spokeGeo = new THREE.BoxGeometry(width + 0.015, radius * 1.12, 0.055);
  for (let s = 0; s < 3; s++) {
    const sp = new THREE.Mesh(spokeGeo, rimMat);
    sp.rotation.x = (s * Math.PI) / 3;
    wGroup.add(sp);
  }

  const hubGeo = new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.03, 18);
  hubGeo.rotateZ(Math.PI / 2);
  wGroup.add(new THREE.Mesh(hubGeo, rimMat));

  // Disc brake caliper detail
  const cal = new THREE.Mesh(new THREE.BoxGeometry(width * 0.4, 0.14, 0.16), caliperMat);
  cal.position.set(0, radius * 0.3, -radius * 0.25);
  wGroup.add(cal);

  return wGroup;
}

/**
 * High-detail AAA Supercar (clearcoat metallic paint, spoked rims + brake calipers,
 * side mirrors, intake grille, cockpit glass, GT wing + endplates, taillights, beams).
 */
export function createSportsCarModel(opts: {
  bodyColor?: number;
  accentColor?: number;
  withHeadlightBeams?: boolean;
} = {}) {
  const bodyColor = opts.bodyColor ?? 0xdc2626;
  const accentColor = opts.accentColor ?? 0x38bdf8;
  const group = new THREE.Group();

  const paintRough = makePbrCarPaintRoughnessMap();
  const carbon = makePbrCarbonMaps(4, 3);
  const brushed = makePbrBrushedMetalMaps('#e2e8f0', 4);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: bodyColor,
    metalness: 0.68,
    roughness: 0.85,
    roughnessMap: paintRough,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    map: carbon.map,
    normalMap: carbon.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: carbon.roughnessMap,
    metalness: 0.38,
    roughness: 0.9,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a111a,
    metalness: 0.18,
    roughness: 0.04,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.86,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    map: brushed.map,
    normalMap: brushed.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: brushed.roughnessMap,
    metalness: 0.92,
    roughness: 0.55,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141619,
    metalness: 0.04,
    roughness: 0.92,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    metalness: 0.45,
    roughness: 0.28,
  });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfefce8 });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xff1e3c,
    emissive: 0xff1e3c,
    emissiveIntensity: 1.65,
    roughness: 0.18,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: accentColor,
    transparent: true,
    opacity: 0.88,
  });

  // 1. Primary wedge silhouette via side-profile ExtrudeGeometry
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-1.9, 0.22);
  sideShape.lineTo(1.88, 0.22);
  sideShape.lineTo(1.96, 0.46);
  sideShape.lineTo(1.22, 0.72);
  sideShape.lineTo(0.42, 1.12);
  sideShape.lineTo(-0.82, 1.12);
  sideShape.lineTo(-1.66, 0.79);
  sideShape.lineTo(-1.95, 0.56);
  sideShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(sideShape, {
    depth: 1.56,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.07,
    bevelSegments: 4,
  });
  bodyGeo.center();
  bodyGeo.rotateY(Math.PI / 2);
  const hull = new THREE.Mesh(bodyGeo, paintMat);
  hull.position.y = 0.63;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  // 2. Carbon front splitter, side skirts & rear diffuser
  const skirt = new THREE.Mesh(createBeveledBoxGeometry(1.86, 0.14, 4.14, 0.03), carbonMat);
  skirt.position.set(0, 0.22, 0);
  skirt.castShadow = true;
  group.add(skirt);

  // Front air intake grille + hood vent
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.22, 0.08), carbonMat);
  grille.position.set(0, 0.38, -2.0);
  group.add(grille);

  const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.04, 0.46), carbonMat);
  hoodVent.position.set(0, 0.77, -1.25);
  hoodVent.rotation.x = 0.18;
  group.add(hoodVent);

  // 3. Tinted canopy cabin + interior bucket seats
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.85 });
  [-0.32, 0.32].forEach((sx) => {
    const seat = new THREE.Mesh(createBeveledBoxGeometry(0.38, 0.42, 0.32, 0.04), seatMat);
    seat.position.set(sx, 0.82, 0.16);
    group.add(seat);
  });
  const canopy = new THREE.Mesh(createBeveledBoxGeometry(1.32, 0.38, 1.7, 0.09), glassMat);
  canopy.position.set(0, 0.98, 0.08);
  group.add(canopy);

  // Aerodynamic wing mirrors
  [-0.95, 0.95].forEach((mx) => {
    const mir = new THREE.Mesh(createBeveledBoxGeometry(0.22, 0.1, 0.16, 0.03), carbonMat);
    mir.position.set(mx, 0.84, -0.58);
    group.add(mir);
  });

  // 4. Rear GT Wing Spoiler + Endplates + Pylons
  const wing = new THREE.Mesh(createBeveledBoxGeometry(1.8, 0.06, 0.38, 0.02), carbonMat);
  wing.position.set(0, 1.2, 1.74);
  wing.rotation.x = 0.14;
  wing.castShadow = true;
  group.add(wing);

  [-0.9, 0.9].forEach((ex) => {
    const ep = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.44), paintMat);
    ep.position.set(ex, 1.18, 1.74);
    group.add(ep);
  });
  [-0.48, 0.48].forEach((px) => {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.22), carbonMat);
    pylon.position.set(px, 1.0, 1.7);
    group.add(pylon);
  });

  // 5. Four spoked wheels with brake calipers
  const wheels: THREE.Group[] = [];
  const wheelCoords: [number, number][] = [
    [-0.9, -1.2],
    [0.9, -1.2],
    [-0.92, 1.18],
    [0.92, 1.18],
  ];
  wheelCoords.forEach(([wx, wz]) => {
    const wGroup = buildDetailedWheel(0.37, 0.3, tireMat, rimMat, caliperMat, false);
    wGroup.position.set(wx, 0.37, wz);
    group.add(wGroup);
    wheels.push(wGroup);
  });

  // 6. LED Projector Headlights + Wraparound Taillight Bar + Twin Exhausts
  [-0.58, 0.58].forEach((lx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.08), headMat);
    hl.position.set(lx, 0.5, -1.99);
    group.add(hl);
  });
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.09, 0.07), tailMat);
  tailBar.position.set(0, 0.65, 2.01);
  group.add(tailBar);

  const exhaustCones: THREE.Mesh[] = [];
  [-0.36, 0.36].forEach((ex) => {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.16, 12), rimMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(ex, 0.28, 2.04);
    group.add(pipe);

    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.48, 8), flameMat);
    cone.rotation.x = Math.PI / 2;
    cone.position.set(ex, 0.28, 2.28);
    cone.visible = false;
    group.add(cone);
    exhaustCones.push(cone);
  });

  const beams: THREE.Mesh[] = [];
  if (opts.withHeadlightBeams !== false) {
    [-0.58, 0.58].forEach((bx) => {
      const beam = createVolumetricBeamMesh(0xfffbeb, 0.1, 1.45, 11, 0.22);
      beam.position.set(bx, 0.5, -2.01);
      beam.rotation.x = Math.PI / 2 + 0.08;
      group.add(beam);
      beams.push(beam);
    });
  }

  return { group, wheels, exhaustCones, beams };
}

/**
 * Tubular-cage Baja Dune Buggy with knobby desert tires, coilover suspension,
 * roof LED light bar, rear turbo engine bay, spare wheel, and helmeted driver!
 */
export function createDuneBuggyModel(opts: {
  panelColor?: number;
  cageColor?: number;
} = {}) {
  const panelColor = opts.panelColor ?? 0xea580c;
  const cageColor = opts.cageColor ?? 0x1e293b;
  const group = new THREE.Group();

  const buggyFlake = makePbrCarPaintRoughnessMap();
  const brushedAlu = makePbrBrushedMetalMaps('#cbd5e1', 4);
  const panelMat = new THREE.MeshPhysicalMaterial({
    color: panelColor,
    metalness: 0.42,
    roughness: 0.88,
    roughnessMap: buggyFlake,
    clearcoat: 0.8,
  });
  const tubeMat = new THREE.MeshStandardMaterial({
    color: cageColor,
    metalness: 0.82,
    roughness: 0.28,
  });
  const aluMat = new THREE.MeshStandardMaterial({
    map: brushedAlu.map,
    normalMap: brushedAlu.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: brushedAlu.roughnessMap,
    metalness: 0.9,
    roughness: 0.65,
  });
  const shockMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    metalness: 0.52,
    roughness: 0.24,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1c1917,
    metalness: 0.05,
    roughness: 0.94,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfde047,
    emissiveIntensity: 1.55,
    roughness: 0.15,
  });

  // Aluminum bash skid plate & chassis tub
  const skid = new THREE.Mesh(createBeveledBoxGeometry(1.18, 0.16, 2.95, 0.04), aluMat);
  skid.position.set(0, 0.42, 0.04);
  skid.rotation.x = 0.05;
  group.add(skid);

  // Sculpted desert nose hood + side body panels
  const hood = new THREE.Mesh(createBeveledBoxGeometry(1.02, 0.24, 1.35, 0.06), panelMat);
  hood.position.set(0, 0.72, -0.78);
  hood.rotation.x = 0.22;
  hood.castShadow = true;
  group.add(hood);

  [-0.58, 0.58].forEach((sx) => {
    const sidePanel = new THREE.Mesh(createBeveledBoxGeometry(0.12, 0.36, 1.45, 0.04), panelMat);
    sidePanel.position.set(sx, 0.74, 0.15);
    sidePanel.castShadow = true;
    group.add(sidePanel);
  });

  // Tubular steel roll-cage (left & right main hoops + crossbars)
  [-0.52, 0.52].forEach((cx) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cx, 0.56, -1.2),
      new THREE.Vector3(cx * 0.95, 1.18, -0.52),
      new THREE.Vector3(cx * 0.9, 1.56, -0.05),
      new THREE.Vector3(cx * 0.92, 1.52, 0.68),
      new THREE.Vector3(cx, 0.78, 1.42),
    ]);
    const tubeGeo = new THREE.TubeGeometry(curve, 26, 0.045, 12, false);
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    tube.castShadow = true;
    tube.receiveShadow = true;
    group.add(tube);
  });

  // Cross roof & front bumper bars
  const roofBar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.06, 8), tubeMat);
  roofBar.rotation.z = Math.PI / 2;
  roofBar.position.set(0, 1.54, 0.32);
  group.add(roofBar);

  const frontBumper = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.18, 8), tubeMat);
  frontBumper.rotation.z = Math.PI / 2;
  frontBumper.position.set(0, 0.58, -1.48);
  group.add(frontBumper);

  // Roof LED off-road light bar
  const lightBar = new THREE.Mesh(createBeveledBoxGeometry(0.88, 0.1, 0.12, 0.02), tubeMat);
  lightBar.position.set(0, 1.62, -0.04);
  const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.06, 0.04), ledMat);
  ledStrip.position.set(0, 1.62, -0.1);
  group.add(lightBar, ledStrip);

  // Driver helmet + bucket seat inside open cage
  const seat = new THREE.Mesh(createBeveledBoxGeometry(0.56, 0.54, 0.35, 0.05), tubeMat);
  seat.position.set(0, 0.88, 0.25);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), panelMat);
  helmet.position.set(0, 1.25, 0.12);
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.14), new THREE.MeshBasicMaterial({ color: 0x111827 }));
  goggles.position.set(0, 1.25, -0.04);
  group.add(seat, helmet, goggles);

  // Exposed rear engine block + upturned exhaust + angled spare tire
  const engine = new THREE.Mesh(createBeveledBoxGeometry(0.68, 0.42, 0.65, 0.05), aluMat);
  engine.position.set(0, 0.72, 1.12);
  group.add(engine);

  const spare = buildDetailedWheel(0.38, 0.26, tireMat, aluMat, shockMat, true);
  spare.rotation.z = Math.PI / 2;
  spare.rotation.x = 0.55;
  spare.position.set(0, 1.05, 1.48);
  group.add(spare);

  // Long-travel suspension A-arms + bright yellow coilover springs + 4 knobby tires
  const wheels: THREE.Group[] = [];
  const wheelCoords: [number, number][] = [
    [-0.98, -1.16],
    [0.98, -1.16],
    [-1.02, 1.12],
    [1.02, 1.12],
  ];
  wheelCoords.forEach(([wx, wz]) => {
    const sign = Math.sign(wx);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.06, 0.12), tubeMat);
    arm.position.set(sign * 0.62, 0.44, wz);
    arm.rotation.z = -sign * 0.12;
    group.add(arm);

    const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.58, 8), shockMat);
    shock.position.set(sign * 0.62, 0.74, wz);
    shock.rotation.z = sign * 0.46;
    group.add(shock);

    const w = buildDetailedWheel(0.46, 0.36, tireMat, aluMat, panelMat, true);
    w.position.set(wx, 0.46, wz);
    group.add(w);
    wheels.push(w);
  });

  const beams: THREE.Mesh[] = [];
  [-0.3, 0.3].forEach((bx) => {
    const beam = createVolumetricBeamMesh(0xfef9c3, 0.12, 1.6, 11, 0.18);
    beam.position.set(bx, 1.6, -0.15);
    beam.rotation.x = Math.PI / 2 + 0.14;
    group.add(beam);
    beams.push(beam);
  });

  return { group, wheels, exhaustCones: [] as THREE.Mesh[], beams };
}

/**
 * Sculpted anatomical athletic runner (Subway Surfers-grade silhouette, fabric weave jacket,
 * hood + drawstrings, expressive painted face, hair under curved two-tone cap, articulated limbs,
 * strapped backpack, joggers, and multi-part cushioned sneakers).
 */
export function createCyberRunnerModel(opts: {
  suitColor?: number;
  accentColor?: number;
  skinTone?: string;
  maxAnisotropy?: number;
} = {}) {
  const suitColor = opts.suitColor ?? 0x1d4ed8;
  const accentColor = opts.accentColor ?? 0xf97316;
  const maxAniso = opts.maxAnisotropy ?? 4;
  const group = new THREE.Group();

  const suitHex = `#${suitColor.toString(16).padStart(6, '0')}`;
  const accentHex = `#${accentColor.toString(16).padStart(6, '0')}`;
  const fabric = makeJerseyFabricMaps(suitHex, accentHex, '26', maxAniso);

  const jacketMat = new THREE.MeshStandardMaterial({
    map: fabric.map,
    normalMap: fabric.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: fabric.roughnessMap,
    roughness: 0.78,
    metalness: 0.04,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.56,
    metalness: 0.08,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.86,
    metalness: 0.03,
  });
  const cuffMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.82,
  });
  const skinColorHex = opts.skinTone ?? '#d49a6a';
  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColorHex,
    roughness: 0.58,
    metalness: 0.02,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: makeCharacterFaceTexture(skinColorHex, '#27170d', '#1d4ed8', maxAniso),
    roughness: 0.56,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x1c1411,
    roughness: 0.82,
  });
  const packMat = new THREE.MeshStandardMaterial({
    color: 0x263244,
    roughness: 0.78,
    metalness: 0.08,
  });
  const buckleMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.25,
    metalness: 0.85,
  });
  const shoeUpperMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.44,
    metalness: 0.06,
  });
  const shoeBodyMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.52,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.75,
  });

  // Sculpted waist/pelvis anchor
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.16, 6, 12), pantsMat);
  pelvis.rotation.z = Math.PI / 2;
  pelvis.position.set(0, 0.68, 0);
  pelvis.castShadow = true;
  group.add(pelvis);

  const torso = new THREE.Group();
  torso.position.y = 0.94;
  group.add(torso);

  // Tapered athletic torso silhouette (broad shoulders -> trim waist)
  const torsoProfile = [
    new THREE.Vector2(0.0, -0.32),
    new THREE.Vector2(0.19, -0.3),
    new THREE.Vector2(0.21, -0.1),
    new THREE.Vector2(0.26, 0.18),
    new THREE.Vector2(0.24, 0.31),
    new THREE.Vector2(0.09, 0.34),
  ];
  const chestGeo = new THREE.LatheGeometry(torsoProfile, 18);
  chestGeo.scale(1.06, 1.0, 0.7);
  chestGeo.rotateY(Math.PI); // put squad number cleanly on back (+Z facing chase camera)
  const chest = new THREE.Mesh(chestGeo, jacketMat);
  chest.castShadow = true;
  chest.receiveShadow = true;
  torso.add(chest);

  // Collar / hoodie roll + front zip line + hanging hood on back
  const hoodCollar = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.055, 8, 18), trimMat);
  hoodCollar.rotation.x = Math.PI / 2;
  hoodCollar.position.set(0, 0.31, 0.01);
  torso.add(hoodCollar);

  const backHood = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.65), jacketMat);
  backHood.scale.set(1.05, 0.65, 0.9);
  backHood.position.set(0, 0.27, 0.13);
  backHood.rotation.x = 0.45;
  torso.add(backHood);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 0.14, 12), skinMat);
  neck.position.set(0, 0.37, 0);
  torso.add(neck);

  // Detailed Backpack + padded shoulder straps + metal zip tag
  const pack = new THREE.Mesh(createBeveledBoxGeometry(0.36, 0.45, 0.19, 0.07), packMat);
  pack.position.set(0, 0.02, 0.22);
  pack.castShadow = true;
  torso.add(pack);
  const packPocket = new THREE.Mesh(createBeveledBoxGeometry(0.28, 0.2, 0.08, 0.03), cuffMat);
  packPocket.position.set(0, -0.07, 0.31);
  torso.add(packPocket);
  const packBadge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.035, 0.02), trimMat);
  packBadge.position.set(0, 0.14, 0.32);
  torso.add(packBadge);
  [-0.14, 0.14].forEach((sx) => {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.46, 0.29), cuffMat);
    strap.position.set(sx, 0.08, 0.04);
    torso.add(strap);
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.03), buckleMat);
    clip.position.set(sx, -0.05, -0.14);
    torso.add(clip);
  });

  // Sculpted Head + Ears + Hair + Expressive Face + Two-Tone Baseball Cap
  const head = new THREE.Group();
  head.position.set(0, 0.56, 0);
  torso.add(head);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.195, 22, 18), skinMat);
  cranium.scale.set(0.95, 1.06, 1.0);
  cranium.castShadow = true;
  head.add(cranium);

  // Curved face decal shell mapped cleanly to front (-Z)
  const facePlane = new THREE.Mesh(
    new THREE.SphereGeometry(0.199, 20, 14, Math.PI * 1.15, Math.PI * 0.7, Math.PI * 0.22, Math.PI * 0.56),
    faceMat,
  );
  facePlane.scale.set(0.95, 1.06, 1.0);
  head.add(facePlane);

  // Nose & Ears
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.065, 8), skinMat);
  nose.rotation.x = -Math.PI * 0.44;
  nose.position.set(0, -0.01, -0.2);
  head.add(nose);
  [-0.185, 0.185].forEach((ex) => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), skinMat);
    ear.scale.set(0.55, 1.0, 0.8);
    ear.position.set(ex, 0.0, 0.01);
    head.add(ear);
  });

  // Textured Hair peeking under the cap sides/back
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.198, 16, 10, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.32), hairMat);
  hairBack.scale.set(0.98, 1.0, 1.04);
  hairBack.position.set(0, -0.01, 0.04);
  head.add(hairBack);

  // Two-tone curved baseball cap (bill faces -Z forward)
  const capDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.208, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
    trimMat,
  );
  capDome.scale.set(0.97, 0.96, 1.04);
  capDome.position.set(0, 0.025, 0.0);
  capDome.castShadow = true;
  head.add(capDome);
  const capBand = new THREE.Mesh(new THREE.TorusGeometry(0.201, 0.015, 6, 20), shoeBodyMat);
  capBand.rotation.x = Math.PI / 2;
  capBand.position.set(0, 0.032, 0.0);
  head.add(capBand);
  const capButton = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), shoeBodyMat);
  capButton.position.set(0, 0.225, 0.0);
  head.add(capButton);
  const brimShape = new THREE.Shape();
  brimShape.moveTo(-0.14, 0);
  brimShape.quadraticCurveTo(0, -0.18, 0.14, 0);
  brimShape.lineTo(0.12, 0.03);
  brimShape.lineTo(-0.12, 0.03);
  brimShape.closePath();
  const capBrimGeo = new THREE.ExtrudeGeometry(brimShape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
  capBrimGeo.rotateX(Math.PI / 2 + 0.08);
  const capBrim = new THREE.Mesh(capBrimGeo, cuffMat);
  capBrim.position.set(0, 0.048, -0.16);
  head.add(capBrim);

  // Articulated Sculpted Arms (deltoid shoulder -> upper arm -> sleeve cuff -> forearm -> hand)
  const buildArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.31, 0.22, 0);
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), jacketMat);
    shoulder.castShadow = true;
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.2, 6, 10), jacketMat);
    upper.position.y = -0.15;
    upper.castShadow = true;
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.27, 0);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.064, 0.055, 10), trimMat);
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.16, 6, 10), skinMat);
    forearm.position.y = -0.11;
    const wristBand = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.012, 6, 12), trimMat);
    wristBand.rotation.x = Math.PI / 2;
    wristBand.position.y = -0.18;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), skinMat);
    hand.scale.set(0.85, 1.15, 0.72);
    hand.position.y = -0.24;
    elbow.add(cuff, forearm, wristBand, hand);
    arm.add(shoulder, upper, elbow);
    return arm;
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  torso.add(leftArm, rightArm);

  // Articulated Sculpted Legs + Cushioned Multi-Part Sneakers
  const buildLeg = (x: number) => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.64, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.096, 0.2, 6, 12), pantsMat);
    thigh.position.y = -0.15;
    thigh.castShadow = true;
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 8), cuffMat);
    knee.position.set(0, -0.29, -0.02);
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.19, 6, 12), pantsMat);
    calf.position.y = -0.4;
    calf.castShadow = true;
    const ankleCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.068, 0.05, 10), trimMat);
    ankleCuff.position.y = -0.5;

    // Detailed running sneaker (toe forward toward -Z)
    const shoe = new THREE.Group();
    shoe.position.set(0, -0.56, -0.045);
    const upper = new THREE.Mesh(createBeveledBoxGeometry(0.19, 0.09, 0.34, 0.035), shoeUpperMat);
    upper.castShadow = true;
    const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 8), shoeBodyMat);
    toeCap.scale.set(0.95, 0.48, 1.0);
    toeCap.position.set(0, -0.005, -0.13);
    const midsole = new THREE.Mesh(createBeveledBoxGeometry(0.205, 0.048, 0.36, 0.018), shoeBodyMat);
    midsole.position.set(0, -0.048, 0);
    const tread = new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.02, 0.35), soleMat);
    tread.position.set(0, -0.074, 0);
    const heelTab = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.04), shoeBodyMat);
    heelTab.position.set(0, 0.02, 0.155);
    shoe.add(upper, toeCap, midsole, tread, heelTab);

    leg.add(thigh, knee, calf, ankleCuff, shoe);
    return leg;
  };

  const leftLeg = buildLeg(-0.145);
  const rightLeg = buildLeg(0.145);
  group.add(leftLeg, rightLeg);

  return { group, torso, head, leftArm, rightArm, leftLeg, rightLeg };
}

/**
 * Detailed Urban Commuter Metro Car (brushed steel carbody, recessed cab glass,
 * roof HVAC + pantograph, steel bogies, realistic headlights).
 */
export function createMetroTrainModel(opts: {
  bodyColor?: number;
  stripeColor?: number;
  length?: number;
  withBeams?: boolean;
} = {}) {
  const len = opts.length ?? 11.5;
  const group = new THREE.Group();

  const railBrushed = makePbrBrushedMetalMaps('#cbd5e1', 4);
  const shellMat = new THREE.MeshPhysicalMaterial({
    map: railBrushed.map,
    normalMap: railBrushed.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: railBrushed.roughnessMap,
    color: opts.bodyColor ?? 0xffffff,
    metalness: 0.84,
    roughness: 0.72,
    clearcoat: 0.55,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    metalness: 0.35,
    roughness: 0.82,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: opts.stripeColor ?? 0xea580c,
    metalness: 0.2,
    roughness: 0.38,
  });
  const glowWinMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfde68a,
    emissiveIntensity: 1.35,
    roughness: 0.15,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 1.6,
    roughness: 0.1,
  });

  const car = new THREE.Mesh(createBeveledBoxGeometry(2.2, 2.38, len, 0.16), shellMat);
  car.position.y = 1.44;
  car.castShadow = true;
  car.receiveShadow = true;
  group.add(car);

  const bogie = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.44, len * 0.94), darkMat);
  bogie.position.y = 0.26;
  group.add(bogie);

  // Steel bogie wheel hubs
  const wGeo = new THREE.CylinderGeometry(0.28, 0.28, 2.02, 12);
  wGeo.rotateZ(Math.PI / 2);
  [-len * 0.36, -len * 0.24, len * 0.24, len * 0.36].forEach((wz) => {
    const wh = new THREE.Mesh(wGeo, shellMat);
    wh.position.set(0, 0.28, wz);
    group.add(wh);
  });

  const band = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.28, len * 0.97), stripeMat);
  band.position.y = 1.02;
  group.add(band);

  // Cab windshield & warm passenger windows
  const windshield = new THREE.Mesh(createBeveledBoxGeometry(1.78, 0.78, 0.1, 0.04), darkMat);
  windshield.position.set(0, 1.88, len * 0.5);
  group.add(windshield);

  for (let wi = 0; wi < 4; wi++) {
    const wz = -len * 0.34 + wi * (len * 0.22);
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.23, 0.52, len * 0.14), glowWinMat);
    win.position.set(0, 1.66, wz);
    group.add(win);
  }

  [-len * 0.26, len * 0.2].forEach((rz) => {
    const ac = new THREE.Mesh(createBeveledBoxGeometry(1.36, 0.24, 1.9, 0.06), darkMat);
    ac.position.set(0, 2.68, rz);
    group.add(ac);
  });

  [-0.68, 0.68].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 12), headMat);
    hl.rotation.x = Math.PI / 2;
    hl.position.set(hx, 0.92, len * 0.5 + 0.03);
    group.add(hl);

    if (opts.withBeams !== false) {
      const beam = createVolumetricBeamMesh(0xfef9c3, 0.14, 1.4, 9.5, 0.18);
      beam.position.set(hx, 0.92, len * 0.5 + 0.08);
      beam.rotation.x = -Math.PI / 2 + 0.08;
      group.add(beam);
    }
  });

  return group;
}

export function createStarfighterModel(hullColor = 0x475569, glowColor = 0x38bdf8) {
  const group = new THREE.Group();
  const hullHex = `#${hullColor.toString(16).padStart(6, '0')}`;
  const glowHex = `#${glowColor.toString(16).padStart(6, '0')}`;
  const tech = makePbrTechPanelMaps(hullHex, glowHex, 4);
  const brushed = makePbrBrushedMetalMaps('#cbd5e1', 4);
  const hullMat = new THREE.MeshPhysicalMaterial({
    map: tech.map,
    normalMap: tech.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: tech.roughnessMap,
    emissiveMap: tech.emissiveMap,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 1.35,
    metalness: 0.72,
    roughness: 0.8,
    clearcoat: 0.75,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    metalness: 0.16,
    roughness: 0.04,
    clearcoat: 1,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: brushed.map,
    normalMap: brushed.normalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughnessMap: brushed.roughnessMap,
    metalness: 0.92,
    roughness: 0.65,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: glowColor,
    emissive: glowColor,
    emissiveIntensity: 1.7,
    roughness: 0.15,
  });

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 1.38);
  wingShape.lineTo(1.5, -0.88);
  wingShape.lineTo(0.42, -0.68);
  wingShape.lineTo(0, -1.08);
  wingShape.lineTo(-0.42, -0.68);
  wingShape.lineTo(-1.5, -0.88);
  wingShape.closePath();

  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 4,
  });
  wingGeo.rotateX(-Math.PI / 2);
  wingGeo.center();
  const wings = new THREE.Mesh(wingGeo, hullMat);
  wings.castShadow = true;
  wings.receiveShadow = true;
  group.add(wings);

  const fuselage = new THREE.Mesh(createBeveledBoxGeometry(0.48, 0.34, 2.25, 0.09), metalMat);
  fuselage.position.set(0, 0.12, -0.05);
  group.add(fuselage);

  const canopy = new THREE.Mesh(createBeveledBoxGeometry(0.32, 0.24, 0.85, 0.07), glassMat);
  canopy.position.set(0, 0.32, -0.15);
  group.add(canopy);

  [-0.36, 0.36].forEach((nx) => {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.45, 10), metalMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(nx, 0.08, 0.94);
    group.add(nozzle);

    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.48, 8), glowMat);
    flame.rotation.x = Math.PI / 2;
    flame.position.set(nx, 0.08, 1.34);
    group.add(flame);
  });

  return group;
}

export function createDroneModel(accentColor = 0xf59e0b) {
  const group = new THREE.Group();
  const droneCarbon = makePbrCarbonMaps(4, 2);
  const bodyMat = new THREE.MeshPhysicalMaterial({
    map: droneCarbon.map,
    normalMap: droneCarbon.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: droneCarbon.roughnessMap,
    metalness: 0.65,
    roughness: 0.8,
    clearcoat: 0.65,
  });
  const neonMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 1.55,
    roughness: 0.15,
  });

  const core = new THREE.Mesh(createBeveledBoxGeometry(0.68, 0.22, 0.92, 0.06), bodyMat);
  core.castShadow = true;
  core.receiveShadow = true;
  group.add(core);

  const camPod = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 16), neonMat);
  camPod.position.set(0, -0.1, -0.35);
  group.add(camPod);

  const rotors: THREE.Mesh[] = [];
  const offsets: [number, number][] = [
    [-0.75, -0.65],
    [0.75, -0.65],
    [-0.75, 0.65],
    [0.75, 0.65],
  ];
  offsets.forEach(([ox, oz]) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.08), bodyMat);
    arm.position.set(ox * 0.5, 0.04, oz * 0.5);
    arm.rotation.y = Math.atan2(oz, ox);
    group.add(arm);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.032, 8, 20), neonMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(ox, 0.14, oz);
    group.add(ring);
    rotors.push(ring);
  });

  const beam = createVolumetricBeamMesh(accentColor, 0.12, 1.3, 6, 0.18);
  beam.position.set(0, -0.14, -0.2);
  beam.rotation.x = 0.28;
  group.add(beam);

  return { group, rotors };
}

export function createMotoModel(paintColor = 0xdc2626) {
  const group = new THREE.Group();
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: paintColor,
    metalness: 0.58,
    roughness: 0.18,
    clearcoat: 1,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.9 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.18 });
  const calMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35 });

  const fWheel = buildDetailedWheel(0.42, 0.22, tireMat, chromeMat, calMat, false);
  fWheel.position.set(0, 0.42, -0.95);
  const rWheel = buildDetailedWheel(0.44, 0.26, tireMat, chromeMat, calMat, false);
  rWheel.position.set(0, 0.44, 0.92);
  group.add(fWheel, rWheel);

  const frame = new THREE.Mesh(createBeveledBoxGeometry(0.4, 0.54, 1.62, 0.08), paintMat);
  frame.position.set(0, 0.86, 0.04);
  frame.castShadow = true;
  group.add(frame);

  const cowl = new THREE.Mesh(createBeveledBoxGeometry(0.46, 0.46, 0.72, 0.09), paintMat);
  cowl.position.set(0, 1.12, -0.62);
  cowl.rotation.x = 0.35;
  group.add(cowl);

  const windshield = new THREE.Mesh(
    createBeveledBoxGeometry(0.36, 0.28, 0.06, 0.02),
    new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.05, clearcoat: 1 }),
  );
  windshield.position.set(0, 1.38, -0.78);
  windshield.rotation.x = -0.6;
  group.add(windshield);

  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.82, 10), chromeMat);
  exhaust.rotation.x = Math.PI / 2 - 0.16;
  exhaust.position.set(0.24, 0.56, 0.88);
  group.add(exhaust);

  return { group, fWheel, rWheel };
}

export function createBowlingPinModel() {
  const group = new THREE.Group();
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.11, 0.0),
    new THREE.Vector2(0.18, 0.24),
    new THREE.Vector2(0.16, 0.48),
    new THREE.Vector2(0.075, 0.72),
    new THREE.Vector2(0.095, 0.92),
    new THREE.Vector2(0.06, 1.06),
    new THREE.Vector2(0.0, 1.08),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.14,
    metalness: 0.05,
    clearcoat: 1.0,
  });
  const pin = new THREE.Mesh(geo, mat);
  pin.castShadow = true;
  group.add(pin);

  const bandMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3 });
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.015, 6, 18), bandMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.74;
  group.add(band);

  return group;
}

export function createKnifeModel() {
  const group = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.95,
    roughness: 0.15,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x78350f,
    metalness: 0.15,
    roughness: 0.8,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    metalness: 0.85,
    roughness: 0.25,
  });

  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, 0.9);
  bladeShape.lineTo(0.11, 0.2);
  bladeShape.lineTo(0.07, 0);
  bladeShape.lineTo(-0.07, 0);
  bladeShape.lineTo(-0.11, 0.2);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.015,
  });
  bladeGeo.center();
  const blade = new THREE.Mesh(bladeGeo, steelMat);
  blade.position.y = 0.45;
  blade.castShadow = true;
  group.add(blade);

  const guard = new THREE.Mesh(createBeveledBoxGeometry(0.32, 0.07, 0.1, 0.02), brassMat);
  group.add(guard);

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.38, 10), gripMat);
  handle.position.y = -0.22;
  group.add(handle);

  return group;
}

/**
 * Molded Composite Whitewater Kayak + PFD-wearing Paddler Athlete & Paddle!
 */
export function createKayakModel(hullColor = 0xea580c) {
  const group = new THREE.Group();
  const flakeRough = makePbrCarPaintRoughnessMap();
  const hullMat = new THREE.MeshPhysicalMaterial({
    color: hullColor,
    metalness: 0.18,
    roughness: 0.78,
    roughnessMap: flakeRough,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.82 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.65 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.6 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a077, roughness: 0.7 });
  const bladeMat = new THREE.MeshPhysicalMaterial({ color: 0xef4444, roughness: 0.28, clearcoat: 0.6 });

  const pts = [
    new THREE.Vector2(0.01, -1.7),
    new THREE.Vector2(0.28, -1.02),
    new THREE.Vector2(0.45, 0.0),
    new THREE.Vector2(0.28, 1.02),
    new THREE.Vector2(0.01, 1.7),
  ];
  const hullGeo = new THREE.LatheGeometry(pts, 32);
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.scale(1.0, 0.48, 1.0);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.position.y = 0.22;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  // Cockpit coaming & spray skirt
  const cockpit = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.055, 8, 18), skirtMat);
  cockpit.rotation.x = Math.PI / 2;
  cockpit.position.set(0, 0.36, 0.06);
  group.add(cockpit);

  // Seated paddler torso + PFD life vest + helmet
  const torso = new THREE.Mesh(createBeveledBoxGeometry(0.4, 0.46, 0.26, 0.06), jacketMat);
  torso.position.set(0, 0.62, 0.08);
  torso.castShadow = true;
  const vest = new THREE.Mesh(createBeveledBoxGeometry(0.44, 0.34, 0.3, 0.05), vestMat);
  vest.position.set(0, 0.64, 0.08);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), skinMat);
  head.position.set(0, 0.99, 0.06);
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.178, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6),
    hullMat,
  );
  helmet.position.set(0, 1.01, 0.06);
  group.add(torso, vest, head, helmet);

  // Articulated double-bladed whitewater paddle + arms
  const paddle = new THREE.Group();
  paddle.position.set(0, 0.66, -0.14);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 2.35, 8), skirtMat);
  shaft.rotation.z = Math.PI / 2;
  const b1 = new THREE.Mesh(createBeveledBoxGeometry(0.42, 0.2, 0.04, 0.01), bladeMat);
  b1.position.x = -1.18;
  b1.rotation.x = 0.35;
  const b2 = new THREE.Mesh(createBeveledBoxGeometry(0.42, 0.2, 0.04, 0.01), bladeMat);
  b2.position.x = 1.18;
  b2.rotation.x = -0.35;

  [-0.36, 0.36].forEach((ax) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.32), jacketMat);
    arm.position.set(ax, 0, 0.14);
    paddle.add(arm);
  });

  paddle.add(shaft, b1, b2);
  group.add(paddle);

  return { group, paddle };
}

// ============================================================================
// REALISTIC NATURAL & ARCHITECTURAL ENVIRONMENT PROPS (ZERO BLOCKY AI-SLOP)
// ============================================================================

/**
 * Curved coastal Palm Tree (Vice City / Miami highway aesthetic).
 */
export function createPalmTreeModel(height = 7.5, lean = 0.85): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4f3a, roughness: 0.92 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x2d6a36,
    roughness: 0.68,
    side: THREE.DoubleSide,
  });

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lean * 0.3, height * 0.35, 0),
    new THREE.Vector3(lean * 0.85, height * 0.72, 0.15),
    new THREE.Vector3(lean, height, 0.2),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 10, 0.19, 7, false);
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.castShadow = true;
  g.add(trunk);

  const crown = new THREE.Group();
  crown.position.set(lean, height, 0.2);
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    const frondCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(ang) * 1.1, 0.55, Math.sin(ang) * 1.1),
      new THREE.Vector3(Math.cos(ang) * 2.25, -0.35, Math.sin(ang) * 2.25),
    ]);
    const fGeo = new THREE.TubeGeometry(frondCurve, 6, 0.14, 4, false);
    fGeo.scale(1, 0.3, 1);
    const frond = new THREE.Mesh(fGeo, leafMat);
    frond.castShadow = true;
    crown.add(frond);
  }
  g.add(crown);
  return g;
}

/**
 * Multi-tiered alpine Pine / Fir Tree for river canyons & winter rallies.
 */
export function createPineTreeModel(height = 6.2, snowy = false): THREE.Group {
  const g = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a3423, roughness: 0.94 });
  const needleMat = new THREE.MeshStandardMaterial({
    color: snowy ? 0x1e4d3b : 0x1b4332,
    roughness: 0.88,
    flatShading: true,
  });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, height * 0.38, 7), barkMat);
  trunk.position.y = height * 0.19;
  trunk.castShadow = true;
  g.add(trunk);

  const tiers = [
    { r: 1.55, h: 2.3, y: height * 0.4 },
    { r: 1.25, h: 2.0, y: height * 0.6 },
    { r: 0.9, h: 1.7, y: height * 0.78 },
    { r: 0.55, h: 1.3, y: height * 0.93 },
  ];
  tiers.forEach((t) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 8), needleMat);
    cone.position.y = t.y;
    cone.castShadow = true;
    g.add(cone);
    if (snowy) {
      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(t.r * 0.72, t.h * 0.48, 8),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65, flatShading: true }),
      );
      cap.position.y = t.y + t.h * 0.28;
      g.add(cap);
    }
  });
  return g;
}

/**
 * Organically displaced craggy granite boulder / red sandstone mesa outcrop.
 */
export function createSculptedRockMesh(
  radius: number,
  tone: 'sandstone' | 'granite' = 'sandstone',
  seed = 1,
  maxAnisotropy = 4,
): THREE.Mesh {
  const geo = new THREE.DodecahedronGeometry(radius, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n =
      1 +
      0.22 * Math.sin(vx * 3.1 + seed) +
      0.18 * Math.cos(vy * 2.7 - seed * 1.4) +
      0.16 * Math.sin(vz * 3.5 + seed * 0.7);
    pos.setXYZ(i, vx * n, vy * (n * 0.85), vz * n);
  }
  geo.computeVertexNormals();
  const pbr = makePbrRockMaps(tone, maxAnisotropy);
  const mat = new THREE.MeshStandardMaterial({
    map: pbr.map,
    normalMap: pbr.normalMap,
    roughnessMap: pbr.roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Desert Saguaro Cactus for Baja / Sahara desert runs.
 */
export function createSaguaroCactusModel(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x3b6e35, roughness: 0.82 });
  const main = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 2.2, 6, 10), mat);
  main.position.y = 1.3;
  main.castShadow = true;
  g.add(main);

  const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.85, 4, 8), mat);
  armL.position.set(-0.42, 1.45, 0);
  armL.rotation.z = 0.25;
  const joinL = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.45, 8), mat);
  joinL.rotation.z = Math.PI / 2;
  joinL.position.set(-0.22, 1.05, 0);

  const armR = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.65, 4, 8), mat);
  armR.position.set(0.4, 1.75, 0);
  armR.rotation.z = -0.22;
  const joinR = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.42, 8), mat);
  joinR.rotation.z = Math.PI / 2;
  joinR.position.set(0.2, 1.42, 0);

  g.add(armL, joinL, armR, joinR);
  g.scale.setScalar(scale);
  return g;
}

/**
 * Realistic multi-tier city skyscraper with PBR lit window facade + rooftop equipment.
 */
export function createCityBuildingChunk(
  width: number,
  height: number,
  depth: number,
  tint: 'glass' | 'brick' | 'concrete' = 'glass',
  maxAnisotropy = 4,
): THREE.Group {
  const g = new THREE.Group();
  const tex = makeBuildingFacadeTextures(tint, maxAnisotropy);
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map,
    emissiveMap: tex.emissiveMap,
    emissive: new THREE.Color(0xfff1cc),
    emissiveIntensity: 0.72,
    roughness: tint === 'glass' ? 0.25 : 0.75,
    metalness: tint === 'glass' ? 0.55 : 0.12,
  });

  const mainTower = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
  mainTower.position.y = height * 0.5;
  mainTower.castShadow = true;
  mainTower.receiveShadow = true;
  g.add(mainTower);

  // Architectural crown setback / penthouse
  const crown = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.72, height * 0.16, depth * 0.72),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.4 }),
  );
  crown.position.y = height + height * 0.08;
  g.add(crown);

  return g;
}

/**
 * Realistic curved steel streetlamp with warm luminaire cone.
 */
export function createStreetLampModel(side: -1 | 1, height = 6.2, lightColor = 0xfde68a): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.85, roughness: 0.3 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, height, 8), steelMat);
  pole.position.y = height * 0.5;
  g.add(pole);

  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 1.85, 8), steelMat);
  arm.rotation.z = Math.PI / 2 - side * 0.12;
  arm.position.set(-side * 0.85, height - 0.1, 0);
  g.add(arm);

  const bulb = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.12, 0.24),
    new THREE.MeshBasicMaterial({ color: lightColor }),
  );
  bulb.position.set(-side * 1.65, height - 0.2, 0);
  g.add(bulb);

  const beam = createVolumetricBeamMesh(lightColor, 0.14, 2.1, height - 0.3, 0.14);
  beam.position.set(-side * 1.65, height - 0.25, 0);
  g.add(beam);

  return g;
}

// ============================================================================
// BESPOKE MULTI-PART HERO RIGS & DYNAMIC WORLD PROPS (NO GENERIC PRIMITIVES)
// ============================================================================

/**
 * Sky Hopper articulated jet-boot cloud jumper bot:
 * sculpted ceramic torso, clearcoat panoramic visor, cyan reactor emblem,
 * swept jetpack fins, spring-coil legs, ankle nozzles & thruster flames.
 */
export function createSkyHopperBotModel() {
  const group = new THREE.Group();

  const botTech = makePbrTechPanelMaps('#f1f5f9', '#38bdf8', 4);
  const botCarbon = makePbrCarbonMaps(4, 2);
  const shellMat = new THREE.MeshPhysicalMaterial({
    map: botTech.map,
    normalMap: botTech.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughnessMap: botTech.roughnessMap,
    emissiveMap: botTech.emissiveMap,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 1.25,
    metalness: 0.22,
    roughness: 0.72,
    clearcoat: 1.0,
    clearcoatRoughness: 0.07,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: 0xff5c35,
    metalness: 0.46,
    roughness: 0.24,
    clearcoat: 0.9,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    map: botCarbon.map,
    normalMap: botCarbon.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: botCarbon.roughnessMap,
    metalness: 0.85,
    roughness: 0.75,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    metalness: 0.25,
    roughness: 0.05,
    clearcoat: 1.0,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.55,
    roughness: 0.18,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.85,
  });

  // Sculpted egg/capsule torso via high-poly LatheGeometry
  const torsoPts = [
    new THREE.Vector2(0.0, -0.34),
    new THREE.Vector2(0.28, -0.32),
    new THREE.Vector2(0.42, -0.06),
    new THREE.Vector2(0.40, 0.24),
    new THREE.Vector2(0.28, 0.44),
    new THREE.Vector2(0.0, 0.48),
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 36), shellMat);
  torso.position.y = 0.26;
  torso.castShadow = true;
  torso.receiveShadow = true;
  group.add(torso);

  // Orange helmet crest fin & side ear pods
  const crest = new THREE.Mesh(createBeveledBoxGeometry(0.11, 0.26, 0.34, 0.03), accentMat);
  crest.position.set(0, 0.72, -0.02);
  crest.rotation.x = -0.25;
  group.add(crest);

  [-0.41, 0.41].forEach((ex) => {
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.12, 12), accentMat);
    ear.rotation.z = Math.PI / 2;
    ear.position.set(ex, 0.42, 0);
    group.add(ear);
  });

  // Panoramic curved visor & glowing optical eye bar
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 18, 12, -Math.PI * 0.36, Math.PI * 0.72, Math.PI * 0.28, Math.PI * 0.36),
    visorMat,
  );
  visor.position.set(0, 0.34, 0.11);
  group.add(visor);

  const eyeBar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.08), glowMat);
  eyeBar.position.set(0, 0.40, 0.40);
  group.add(eyeBar);

  // Chest core emblem
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 8, 18), metalMat);
  coreRing.position.set(0, 0.16, 0.38);
  group.add(coreRing);
  const coreDisc = new THREE.Mesh(new THREE.CircleGeometry(0.085, 16), glowMat);
  coreDisc.position.set(0, 0.16, 0.39);
  group.add(coreDisc);

  // Backpack jetpack with swept winglet fins
  const pack = new THREE.Mesh(createBeveledBoxGeometry(0.56, 0.46, 0.26, 0.05), metalMat);
  pack.position.set(0, 0.28, -0.34);
  pack.castShadow = true;
  group.add(pack);

  [-0.36, 0.36].forEach((fx) => {
    const fin = new THREE.Mesh(createBeveledBoxGeometry(0.28, 0.24, 0.06, 0.02), accentMat);
    fin.position.set(fx, 0.34, -0.38);
    fin.rotation.z = fx > 0 ? -0.45 : 0.45;
    fin.rotation.y = fx > 0 ? 0.25 : -0.25;
    group.add(fin);
  });

  // Twin articulated spring-boot legs with ankle thruster nozzles & flames
  const buildLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.21, -0.02, 0);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.3, 10), metalMat);
    strut.position.y = -0.15;
    leg.add(strut);
    // Spring coil ring
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 14), accentMat);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = -0.18;
    leg.add(coil);
    // Boot nozzle
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.18, 12), shellMat);
    boot.position.y = -0.34;
    leg.add(boot);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.075, 0.09, 12), metalMat);
    nozzle.position.y = -0.44;
    leg.add(nozzle);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.42, 10), flameMat);
    flame.rotation.x = Math.PI;
    flame.position.y = -0.66;
    leg.add(flame);
    return { leg, flame };
  };

  const left = buildLeg(-1);
  const right = buildLeg(1);
  group.add(left.leg, right.leg);

  // Stubby expressive stabilizer arms
  [-0.45, 0.45].forEach((ax) => {
    const arm = new THREE.Mesh(createBeveledBoxGeometry(0.16, 0.28, 0.16, 0.05), shellMat);
    arm.position.set(ax, 0.16, 0.02);
    arm.rotation.z = ax > 0 ? 0.38 : -0.38;
    group.add(arm);
  });

  return { group, leftLeg: left.leg, rightLeg: right.leg, flameLeft: left.flame, flameRight: right.flame };
}

/**
 * Gravity Flipper gyro-exopod runner:
 * dual counter-rotating machined gimbal rings, glowing polarity plasma core,
 * swept titanium skates, and forward-facing thruster fins.
 */
export function createGravityRunnerModel() {
  const group = new THREE.Group();

  const gBrushed = makePbrBrushedMetalMaps('#e2e8f0', 4);
  const gCarbon = makePbrCarbonMaps(4, 2);
  const hullMat = new THREE.MeshPhysicalMaterial({
    map: gBrushed.map,
    normalMap: gBrushed.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: gBrushed.roughnessMap,
    metalness: 0.82,
    roughness: 0.62,
    clearcoat: 1.0,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    map: gCarbon.map,
    normalMap: gCarbon.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: gCarbon.roughnessMap,
    metalness: 0.85,
    roughness: 0.72,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.7,
    roughness: 0.14,
  });
  const ringAccentMat = new THREE.MeshStandardMaterial({
    color: 0xf472b6,
    emissive: 0xec4899,
    emissiveIntensity: 1.35,
    metalness: 0.65,
    roughness: 0.2,
  });

  // Glowing central plasma sphere core
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 3), coreMat);
  group.add(core);

  // Outer machined gimbal gyro ring
  const outerRing = new THREE.Group();
  const oTorus = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 16, 48), hullMat);
  oTorus.castShadow = true;
  outerRing.add(oTorus);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const lug = new THREE.Mesh(createBeveledBoxGeometry(0.14, 0.14, 0.14, 0.03), darkMetalMat);
    lug.position.set(Math.cos(a) * 0.46, Math.sin(a) * 0.46, 0);
    lug.castShadow = true;
    outerRing.add(lug);
  }
  group.add(outerRing);

  // Inner counter-rotating accent ring
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.032, 14, 42), ringAccentMat);
  innerRing.rotation.x = Math.PI / 3;
  group.add(innerRing);

  // Forward arrow fairing & rear plasma thruster shroud
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.42, 4), hullMat);
  nose.rotation.z = -Math.PI / 2;
  nose.position.set(0.48, 0, 0);
  group.add(nose);

  const shroud = new THREE.Mesh(createBeveledBoxGeometry(0.28, 0.34, 0.5, 0.04), darkMetalMat);
  shroud.position.set(-0.46, 0, 0);
  group.add(shroud);

  // Top & bottom magnetic rail skates so gravity polarity reads clearly
  [-0.5, 0.5].forEach((sy) => {
    const skate = new THREE.Mesh(createBeveledBoxGeometry(0.76, 0.09, 0.24, 0.025), darkMetalMat);
    skate.position.set(0, sy, 0);
    group.add(skate);
    const magStrip = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 0.14), coreMat);
    magStrip.position.set(0, sy + Math.sign(sy) * 0.04, 0);
    group.add(magStrip);
  });

  // Trailing exhaust cone
  const exhaust = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.72, 10),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 }),
  );
  exhaust.rotation.z = Math.PI / 2;
  exhaust.position.set(-0.88, 0, 0);
  group.add(exhaust);

  return { group, outerRing, innerRing, coreMat, ringAccentMat, exhaust };
}

/**
 * Orbit Hop deep-space crew capsule (Apollo-inspired LatheGeometry hull,
 * gold Kapton thermal foil collar, beveled heatshield, viewport & RCS flame).
 */
export function createOrbitalCapsuleModel() {
  const group = new THREE.Group();

  const capTech = makePbrTechPanelMaps('#e2e8f0', '#38bdf8', 4);
  const whiteHull = new THREE.MeshPhysicalMaterial({
    map: capTech.map,
    normalMap: capTech.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: capTech.roughnessMap,
    emissiveMap: capTech.emissiveMap,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 1.1,
    metalness: 0.4,
    roughness: 0.75,
    clearcoat: 0.85,
  });
  const foilMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.94,
    roughness: 0.22,
  });
  const shieldMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.45,
    roughness: 0.72,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 1.4,
    roughness: 0.08,
    metalness: 0.4,
  });

  const pts = [
    new THREE.Vector2(0.0, -0.34),
    new THREE.Vector2(0.36, -0.3),
    new THREE.Vector2(0.38, -0.18),
    new THREE.Vector2(0.24, 0.22),
    new THREE.Vector2(0.12, 0.38),
    new THREE.Vector2(0.0, 0.4),
  ];
  const cone = new THREE.Mesh(new THREE.LatheGeometry(pts, 36), whiteHull);
  cone.rotation.z = -Math.PI / 2;
  cone.castShadow = true;
  cone.receiveShadow = true;
  group.add(cone);

  const heatshield = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.34, 0.12, 32), shieldMat);
  heatshield.rotation.z = Math.PI / 2;
  heatshield.position.x = -0.32;
  heatshield.castShadow = true;
  group.add(heatshield);

  const foilBand = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.36, 0.16, 32), foilMat);
  foilBand.rotation.z = Math.PI / 2;
  foilBand.position.x = -0.14;
  group.add(foilBand);

  const dockRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.024, 8, 16), foilMat);
  dockRing.rotation.y = Math.PI / 2;
  dockRing.position.x = 0.39;
  group.add(dockRing);

  const win = new THREE.Mesh(new THREE.CircleGeometry(0.085, 14), glassMat);
  win.position.set(0.06, 0.1, 0.26);
  win.rotation.x = -0.35;
  group.add(win);

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.17, 0.65, 10),
    new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.85 }),
  );
  flame.rotation.z = Math.PI / 2;
  flame.position.x = -0.68;
  group.add(flame);

  return { group, flame };
}

/**
 * Heavy Cavern Jetpack Mech: chamfered armored chassis, amber floodlight visor,
 * protective roll-cage bars, dual turbine thrusters & animated flame cones.
 */
export function createCavernMechModel() {
  const group = new THREE.Group();

  const mechTech = makePbrTechPanelMaps('#d97706', '#fef08a', 4);
  const mechCarbon = makePbrCarbonMaps(4, 2);
  const armorMat = new THREE.MeshPhysicalMaterial({
    map: mechTech.map,
    normalMap: mechTech.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: mechTech.roughnessMap,
    emissiveMap: mechTech.emissiveMap,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 1.25,
    metalness: 0.45,
    roughness: 0.82,
    clearcoat: 0.65,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    map: mechCarbon.map,
    normalMap: mechCarbon.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: mechCarbon.roughnessMap,
    metalness: 0.82,
    roughness: 0.78,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfde047,
    emissiveIntensity: 1.65,
    roughness: 0.1,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xfb923c,
    transparent: true,
    opacity: 0.88,
  });

  const body = new THREE.Mesh(createBeveledBoxGeometry(0.68, 0.62, 0.56, 0.08), armorMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Recessed cockpit glass + dual halogen lamps
  const visor = new THREE.Mesh(
    createBeveledBoxGeometry(0.24, 0.24, 0.38, 0.04),
    new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.06, metalness: 0.3, clearcoat: 1 }),
  );
  visor.position.set(0.28, 0.08, 0);
  group.add(visor);

  [-0.14, 0.14].forEach((lz) => {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 10), lampMat);
    lamp.rotation.z = Math.PI / 2;
    lamp.position.set(0.36, -0.14, lz);
    group.add(lamp);
  });

  // Top roll-cage handle
  const cage = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.032, 8, 16, Math.PI), frameMat);
  cage.position.set(0, 0.28, 0);
  group.add(cage);

  // Twin side jetpack turbines + animated flames
  const buildJet = (side: -1 | 1) => {
    const pod = new THREE.Group();
    pod.position.set(-0.24, -0.02, side * 0.36);
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.52, 12), frameMat);
    pod.add(housing);
    const intake = new THREE.Mesh(
      new THREE.TorusGeometry(0.13, 0.024, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.0 }),
    );
    intake.rotation.x = Math.PI / 2;
    intake.position.y = 0.26;
    pod.add(intake);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.62, 10), flameMat);
    flame.rotation.x = Math.PI;
    flame.position.y = -0.56;
    pod.add(flame);
    return { pod, flame };
  };

  const jL = buildJet(-1);
  const jR = buildJet(1);
  group.add(jL.pod, jR.pod);

  return { group, flameLeft: jL.flame, flameRight: jR.flame };
}

/**
 * Spiral Drop chrome-ceramic striker sphere with machined equatorial titanium band
 * and recessed glowing plasma groove.
 */
export function createHelixStrikerModel(accentColor = 0xfbbf24) {
  const group = new THREE.Group();
  const sCarbon = makePbrCarbonMaps(4, 3);
  const sBrushed = makePbrBrushedMetalMaps('#e2e8f0', 4);
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 36, 28),
    new THREE.MeshPhysicalMaterial({
      map: sCarbon.map,
      normalMap: sCarbon.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: sCarbon.roughnessMap,
      metalness: 0.76,
      roughness: 0.65,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    }),
  );
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.405, 0.045, 16, 48),
    new THREE.MeshStandardMaterial({
      map: sBrushed.map,
      normalMap: sBrushed.normalMap,
      roughnessMap: sBrushed.roughnessMap,
      metalness: 0.94,
      roughness: 0.5,
    }),
  );
  band.rotation.x = Math.PI / 2;
  group.add(band);

  const plasma = new THREE.Mesh(
    new THREE.TorusGeometry(0.415, 0.022, 14, 48),
    new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 1.65,
      roughness: 0.16,
    }),
  );
  plasma.rotation.z = Math.PI / 2;
  group.add(plasma);

  const capTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.16, 0.06, 12),
    new THREE.MeshStandardMaterial({ color: accentColor, metalness: 0.8, roughness: 0.2 }),
  );
  capTop.position.y = 0.39;
  group.add(capTop);

  return group;
}

/**
 * Soft multi-puff cloud cluster with sunlit crown & subtle cool belly shading.
 */
export function createVolumetricCloudPuff(scale = 1, tintHex = 0xf8fafc, shadowHex = 0xbae6fd): THREE.Group {
  const g = new THREE.Group();
  const topMat = new THREE.MeshStandardMaterial({ color: tintHex, roughness: 0.92, metalness: 0.0 });
  const lowMat = new THREE.MeshStandardMaterial({ color: shadowHex, roughness: 0.95, metalness: 0.0 });
  const puffs: [number, number, number, number, boolean][] = [
    [0, 0.1, 0, 0.95, true],
    [-0.78, -0.08, 0.08, 0.68, true],
    [0.82, -0.04, -0.06, 0.72, true],
    [-0.36, -0.32, 0.12, 0.64, false],
    [0.42, -0.30, -0.1, 0.60, false],
  ];
  for (const [px, py, pz, r, isTop] of puffs) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), isTop ? topMat : lowMat);
    m.position.set(px, py, pz);
    m.scale.set(1.18, 0.74, 0.88);
    g.add(m);
  }
  g.scale.setScalar(scale);
  return g;
}

/**
 * Floating sky island for Sky Hopper parallax depth: craggy inverted stone spire,
 * emerald turf plateau, and miniature pine tree.
 */
export function createFloatingSkyIsland(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const rock = new THREE.Mesh(
    new THREE.ConeGeometry(1.7, 2.9, 7),
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92, flatShading: true }),
  );
  rock.rotation.x = Math.PI;
  rock.position.y = -1.45;
  g.add(rock);

  const turf = new THREE.Mesh(
    new THREE.CylinderGeometry(1.85, 1.65, 0.42, 7),
    new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.86, flatShading: true }),
  );
  turf.position.y = 0.15;
  g.add(turf);

  const tree = createPineTreeModel(2.1, false);
  tree.position.set(-0.35, 0.3, 0.15);
  g.add(tree);

  const rockAccent = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.45, 0),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.88, flatShading: true }),
  );
  rockAccent.position.set(0.65, 0.45, -0.2);
  g.add(rockAccent);

  g.scale.setScalar(scale);
  return g;
}

/**
 * Sculpted hot-air balloon (LatheGeometry ribbed envelope, suspension cables,
 * woven basket & warm burner glow) for daylight sky parallax.
 */
export function createHotAirBalloonModel(primaryHex = 0xf43f5e, stripeHex = 0xfde68a): THREE.Group {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0.0, 1.65),
    new THREE.Vector2(0.68, 1.45),
    new THREE.Vector2(1.08, 0.85),
    new THREE.Vector2(1.02, 0.15),
    new THREE.Vector2(0.62, -0.45),
    new THREE.Vector2(0.28, -0.78),
  ];
  const env = new THREE.Mesh(
    new THREE.LatheGeometry(pts, 18),
    new THREE.MeshStandardMaterial({ color: primaryHex, roughness: 0.62, metalness: 0.08 }),
  );
  g.add(env);

  const stripe = new THREE.Mesh(
    new THREE.TorusGeometry(1.05, 0.1, 8, 22),
    new THREE.MeshStandardMaterial({ color: stripeHex, roughness: 0.55 }),
  );
  stripe.rotation.x = Math.PI / 2;
  stripe.position.y = 0.5;
  g.add(stripe);

  const basket = new THREE.Mesh(
    createBeveledBoxGeometry(0.44, 0.36, 0.44, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.88 }),
  );
  basket.position.y = -1.3;
  g.add(basket);

  const burner = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xfef08a }),
  );
  burner.position.y = -0.95;
  g.add(burner);

  const cableMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.5 });
  [-0.18, 0.18].forEach((cx) => {
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.52, 4), cableMat);
    cable.position.set(cx, -0.98, 0);
    g.add(cable);
  });

  return g;
}

/**
 * Gravity Flipper machined laser-gate hazard: beveled emitter caps, hazard trim,
 * twin glowing plasma beams & central warning node.
 */
export function createLaserBarrierModel(height: number, colorHex = 0xf43f5e): THREE.Group {
  const g = new THREE.Group();
  const colHex = `#${colorHex.toString(16).padStart(6, '0')}`;
  const tech = makePbrTechPanelMaps('#1e293b', colHex, 4);
  const metalMat = new THREE.MeshStandardMaterial({
    map: tech.map,
    normalMap: tech.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: tech.roughnessMap,
    emissiveMap: tech.emissiveMap,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 1.35,
    metalness: 0.84,
    roughness: 0.78,
  });
  const warnMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45, metalness: 0.25 });
  const beamMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 1.65,
    roughness: 0.15,
  });

  // Inner glowing plasma column
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, Math.max(0.4, height - 0.5), 10), beamMat);
  g.add(core);

  // Outer structural framing ribs
  [-0.24, 0.24].forEach((rz) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, Math.max(0.4, height - 0.4), 0.06), metalMat);
    rail.position.z = rz;
    g.add(rail);
  });

  // Top & bottom beveled emitter housings with amber warning collars
  [-height * 0.5 + 0.16, height * 0.5 - 0.16].forEach((ey) => {
    const cap = new THREE.Mesh(createBeveledBoxGeometry(0.76, 0.34, 0.88, 0.05), metalMat);
    cap.position.y = ey;
    g.add(cap);
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.92), warnMat);
    collar.position.y = ey - Math.sign(ey) * 0.15;
    g.add(collar);
  });

  return g;
}

/**
 * Faceted subterranean glowing crystal pylon on a dark basalt rock collar.
 */
export function createCrystalPylonModel(height: number, colorHex = 0x22d3ee): THREE.Group {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.92, flatShading: true });
  const crysMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.85,
    roughness: 0.14,
    metalness: 0.18,
    clearcoat: 1.0,
    flatShading: true,
  });

  const main = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, height, 6), crysMat);
  g.add(main);
  const shard = new THREE.Mesh(new THREE.ConeGeometry(0.24, height * 0.58, 5), crysMat);
  shard.position.set(0.26, -height * 0.15, 0.18);
  shard.rotation.z = -0.28;
  g.add(shard);
  const collar = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), baseMat);
  collar.scale.set(1.2, 0.42, 1.0);
  collar.position.y = -height * 0.44;
  g.add(collar);
  return g;
}

/**
 * Machined obsidian pyramid spike hazard with chrome base collar & glowing crimson ring.
 */
export function createSpikeHazardModel(height: number, colorHex = 0xf43f5e): THREE.Group {
  const g = new THREE.Group();
  const spike = new THREE.Mesh(
    new THREE.ConeGeometry(0.56, height, 4),
    new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.85,
      roughness: 0.2,
      clearcoat: 1.0,
    }),
  );
  spike.rotation.y = Math.PI / 4;
  g.add(spike);

  const glowEdge = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.045, 6, 4),
    new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 1.45,
      roughness: 0.2,
    }),
  );
  glowEdge.rotation.x = Math.PI / 2;
  glowEdge.rotation.z = Math.PI / 4;
  glowEdge.position.y = -height * 0.46;
  g.add(glowEdge);

  const plinth = new THREE.Mesh(
    createBeveledBoxGeometry(0.95, 0.14, 0.95, 0.03),
    new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.8, roughness: 0.28 }),
  );
  plinth.position.y = -height * 0.5;
  g.add(plinth);
  return g;
}

/**
 * Realistic steel A-frame railway/construction sawhorse barricade with chevron warning boards,
 * bolted steel brackets, weighted rubber feet, and dual amber hazard beacons.
 */
export function createRailBarricadeModel(
  width = 2.2,
  stripeA = '#dc2626',
  stripeB = '#f8fafc',
  maxAnisotropy = 4,
): THREE.Group {
  const g = new THREE.Group();
  const chevron = makeHazardChevronMaps(stripeA, stripeB, maxAnisotropy);
  const boardMat = new THREE.MeshStandardMaterial({
    map: chevron.map,
    normalMap: chevron.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: chevron.roughnessMap,
    roughness: 0.45,
    metalness: 0.22,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.86,
    roughness: 0.28,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.9,
    metalness: 0.04,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.5,
    roughness: 0.16,
  });

  // Upper & lower riveted reflective chevron boards
  const topBoard = new THREE.Mesh(createBeveledBoxGeometry(width, 0.34, 0.08, 0.015), boardMat);
  topBoard.position.y = 0.88;
  topBoard.castShadow = true;
  topBoard.receiveShadow = true;
  const botBoard = new THREE.Mesh(createBeveledBoxGeometry(width * 0.96, 0.22, 0.07, 0.015), boardMat);
  botBoard.position.y = 0.42;
  botBoard.castShadow = true;
  g.add(topBoard, botBoard);

  // Steel A-frame legs & rubber base feet
  const legGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.12, 8);
  const footGeo = createBeveledBoxGeometry(0.18, 0.08, 0.62, 0.02);
  [-width * 0.38, width * 0.38].forEach((lx) => {
    const frontLeg = new THREE.Mesh(legGeo, steelMat);
    frontLeg.position.set(lx, 0.54, 0.12);
    frontLeg.rotation.x = -0.18;
    frontLeg.castShadow = true;
    const backLeg = new THREE.Mesh(legGeo, steelMat);
    backLeg.position.set(lx, 0.54, -0.12);
    backLeg.rotation.x = 0.18;
    backLeg.castShadow = true;
    const foot = new THREE.Mesh(footGeo, rubberMat);
    foot.position.set(lx, 0.04, 0);
    foot.castShadow = true;
    // Blinking hazard beacon lamp housing
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.09, 10), rubberMat);
    base.position.set(lx, 1.09, 0);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.11, 12), beaconMat);
    lens.position.set(lx, 1.18, 0);
    g.add(frontLeg, backLeg, foot, base, lens);
  });

  // Ground pivot at bottom-center (y = 0)
  return g;
}

/**
 * Weathered poured-concrete Jersey highway divider with reflective delineator fins.
 */
export function createConcreteRoadBarrierModel(width = 2.35, maxAnisotropy = 4): THREE.Group {
  const g = new THREE.Group();
  const conc = makeConcreteJerseyMaps(maxAnisotropy);
  const concMat = new THREE.MeshStandardMaterial({
    map: conc.map,
    normalMap: conc.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: conc.roughnessMap,
    roughness: 0.88,
    metalness: 0.04,
  });

  // Authentic stepped Jersey cross-section profile
  const shape = new THREE.Shape();
  shape.moveTo(-0.38, 0);
  shape.lineTo(0.38, 0);
  shape.lineTo(0.38, 0.14);
  shape.lineTo(0.18, 0.36);
  shape.lineTo(0.12, 0.94);
  shape.lineTo(-0.12, 0.94);
  shape.lineTo(-0.18, 0.36);
  shape.lineTo(-0.38, 0.14);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(Math.PI / 2);

  const body = new THREE.Mesh(geo, concMat);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Reflective hazard strip + top vertical delineator markers
  const reflMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xd97706,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(width * 0.88, 0.11, 0.28), reflMat);
  stripe.position.set(0, 0.72, 0);
  g.add(stripe);

  const chevron = makeHazardChevronMaps('#f97316', '#f8fafc', maxAnisotropy);
  const finMat = new THREE.MeshStandardMaterial({ map: chevron.map, roughness: 0.42 });
  [-width * 0.34, width * 0.34].forEach((fx) => {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.36, 0.04), finMat);
    fin.position.set(fx, 1.12, 0);
    g.add(fin);
  });

  return g;
}

/**
 * Real timber cargo crate with plank grain, framing, and forged iron corner brackets.
 */
export function createWoodenCrateModel(size = 0.92, maxAnisotropy = 4): THREE.Group {
  const g = new THREE.Group();
  const crateMaps = makeWoodenCrateMaps(maxAnisotropy);
  const woodMat = new THREE.MeshStandardMaterial({
    map: crateMaps.map,
    normalMap: crateMaps.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: crateMaps.roughnessMap,
    roughness: 0.82,
    metalness: 0.05,
  });
  const body = new THREE.Mesh(createBeveledBoxGeometry(size, size, size, 0.03), woodMat);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const ironMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.82, roughness: 0.34 });
  const h = size * 0.5;
  const bandGeo = new THREE.BoxGeometry(size + 0.025, 0.06, size + 0.025);
  [-h + 0.04, h - 0.04].forEach((by) => {
    const band = new THREE.Mesh(bandGeo, ironMat);
    band.position.y = by;
    g.add(band);
  });
  return g;
}

/**
 * Overhead steel commuter-rail catenary gantry arch spanning 3 tracks with signal heads.
 */
export function createCatenaryGantryModel(span = 11.4, height = 6.2): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.82,
    roughness: 0.32,
  });
  const greenSig = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 1.5,
  });
  const redSig = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.2,
  });

  [-span * 0.5, span * 0.5].forEach((px) => {
    const mast = new THREE.Mesh(createBeveledBoxGeometry(0.32, height, 0.32, 0.03), steelMat);
    mast.position.set(px, height * 0.5, 0);
    mast.castShadow = true;
    const base = new THREE.Mesh(createBeveledBoxGeometry(0.64, 0.45, 0.64, 0.05), steelMat);
    base.position.set(px, 0.22, 0);
    g.add(mast, base);
  });

  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.4, 0.22, 0.28), steelMat);
  topBeam.position.set(0, height - 0.15, 0);
  const botBeam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.4, 0.16, 0.24), steelMat);
  botBeam.position.set(0, height - 0.78, 0);
  g.add(topBeam, botBeam);

  // Diagonal truss bracing
  const steps = 8;
  for (let i = 0; i < steps; i++) {
    const tx = -span * 0.48 + (i / (steps - 1)) * span * 0.96;
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.08), steelMat);
    strut.position.set(tx, height - 0.46, 0);
    strut.rotation.z = i % 2 === 0 ? 0.52 : -0.52;
    g.add(strut);
  }

  // Track signal boxes above lanes
  [-2.75, 0, 2.75].forEach((lx, idx) => {
    const housing = new THREE.Mesh(createBeveledBoxGeometry(0.36, 0.72, 0.22, 0.03), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 }));
    housing.position.set(lx, height - 1.15, 0.12);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.09, 12), idx === 1 ? greenSig : redSig);
    lens.position.set(lx, height - 1.05, 0.24);
    g.add(housing, lens);
  });

  return g;
}

/**
 * Real Cricket 26 style articulated cricketer (batter with helmet+grille, cane leg pads,
 * padded gloves & English willow bat; bowler with ball; wicketkeeper or fielder).
 */
export function createCricketPlayerModel(opts: {
  role: 'batter' | 'bowler' | 'wicketkeeper' | 'fielder';
  jerseyColor?: number;
  accentColor?: number;
  trouserColor?: number;
  squadNumber?: string;
  skinTone?: string;
  maxAnisotropy?: number;
}) {
  const maxAniso = opts.maxAnisotropy ?? 4;
  const jerseyColor = opts.jerseyColor ?? (opts.role === 'batter' ? 0x1d4ed8 : 0xeab308);
  const accentColor = opts.accentColor ?? (opts.role === 'batter' ? 0xf97316 : 0x0f172a);
  const trouserColor = opts.trouserColor ?? (opts.role === 'batter' ? 0x1e3a8a : 0x111827);
  const skinTone = opts.skinTone ?? '#c68a5c';

  const group = new THREE.Group();
  const jHex = `#${jerseyColor.toString(16).padStart(6, '0')}`;
  const aHex = `#${accentColor.toString(16).padStart(6, '0')}`;
  const jerseyMaps = makeJerseyFabricMaps(jHex, aHex, opts.squadNumber || '18', maxAniso);

  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyMaps.map,
    normalMap: jerseyMaps.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.72,
    metalness: 0.05,
  });
  const trouserMat = new THREE.MeshStandardMaterial({ color: trouserColor, roughness: 0.8 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skinTone, roughness: 0.56 });
  const faceMat = new THREE.MeshStandardMaterial({
    map: makeCharacterFaceTexture(skinTone, '#1c120d', '#1e293b', maxAniso),
    roughness: 0.55,
  });
  const gearWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.36, metalness: 0.08 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.4 });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: opts.role === 'batter' ? 0x172554 : accentColor,
    roughness: 0.24,
    metalness: 0.3,
    clearcoat: 0.85,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.92, roughness: 0.18 });
  const spikeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.44 });

  // Torso
  const torso = new THREE.Group();
  torso.position.y = 0.98;
  group.add(torso);

  const chestProfile = [
    new THREE.Vector2(0.0, -0.32),
    new THREE.Vector2(0.18, -0.3),
    new THREE.Vector2(0.24, 0.12),
    new THREE.Vector2(0.26, 0.28),
    new THREE.Vector2(0.09, 0.34),
  ];
  const chestGeo = new THREE.LatheGeometry(chestProfile, 16);
  chestGeo.scale(1.06, 1.0, 0.72);
  const chest = new THREE.Mesh(chestGeo, jerseyMat);
  chest.castShadow = true;
  torso.add(chest);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.032, 8, 16), accentMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.33, 0);
  torso.add(collar);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.14, 10), skinMat);
  neck.position.set(0, 0.39, 0);
  torso.add(neck);

  // Head + Pro Helmet (batter/keeper) or Athletic Cap
  const head = new THREE.Group();
  head.position.set(0, 0.56, 0);
  torso.add(head);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 14), skinMat);
  cranium.scale.set(0.95, 1.06, 1.0);
  cranium.castShadow = true;
  head.add(cranium);

  const faceDecal = new THREE.Mesh(
    new THREE.SphereGeometry(0.184, 16, 12, Math.PI * 1.15, Math.PI * 0.7, Math.PI * 0.22, Math.PI * 0.55),
    faceMat,
  );
  faceDecal.scale.set(0.95, 1.06, 1.0);
  head.add(faceDecal);

  if (opts.role === 'batter' || opts.role === 'wicketkeeper') {
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.205, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), helmetMat);
    shell.position.set(0, 0.02, 0.015);
    shell.castShadow = true;
    const peak = new THREE.Mesh(createBeveledBoxGeometry(0.26, 0.03, 0.16, 0.01), helmetMat);
    peak.position.set(0, 0.06, -0.18);
    peak.rotation.x = 0.18;
    // Steel face grille bars
    const grilleBar1 = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.008, 6, 14, Math.PI * 0.85), steelMat);
    grilleBar1.rotation.z = Math.PI * 0.075;
    grilleBar1.rotation.x = Math.PI / 2 - 0.15;
    grilleBar1.position.set(0, -0.02, -0.06);
    const grilleBar2 = grilleBar1.clone();
    grilleBar2.position.y = -0.065;
    const cheekL = new THREE.Mesh(createBeveledBoxGeometry(0.05, 0.12, 0.14, 0.01), helmetMat);
    cheekL.position.set(-0.18, -0.05, -0.02);
    const cheekR = cheekL.clone();
    cheekR.position.x = 0.18;
    head.add(shell, peak, grilleBar1, grilleBar2, cheekL, cheekR);
  } else {
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.185, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), new THREE.MeshStandardMaterial({ color: 0x1c1411, roughness: 0.85 }));
    hair.position.set(0, 0.02, 0.01);
    head.add(hair);
  }

  // Arms
  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.3, 0.24, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.18, 6, 10), jerseyMat);
    sleeve.position.y = -0.14;
    sleeve.castShadow = true;
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.18, 6, 10), skinMat);
    forearm.position.y = -0.34;
    const hand = new THREE.Mesh(
      new THREE.SphereGeometry(opts.role === 'batter' || opts.role === 'wicketkeeper' ? 0.078 : 0.058, 10, 8),
      opts.role === 'batter' || opts.role === 'wicketkeeper' ? gearWhiteMat : skinMat,
    );
    hand.position.y = -0.49;
    arm.add(sleeve, forearm, hand);
    return arm;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm, rightArm);

  // Legs (with full 3-panel cane batting pads for batters & keepers!)
  const makeLeg = (x: number) => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.66, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.22, 6, 10), trouserMat);
    thigh.position.y = -0.16;
    thigh.castShadow = true;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.22, 6, 10), trouserMat);
    shin.position.y = -0.42;
    const shoe = new THREE.Mesh(createBeveledBoxGeometry(0.18, 0.1, 0.32, 0.03), spikeMat);
    shoe.position.set(0, -0.58, -0.05);
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.03, 0.33), accentMat);
    accent.position.set(0, -0.62, -0.05);
    leg.add(thigh, shin, shoe, accent);

    if (opts.role === 'batter' || opts.role === 'wicketkeeper') {
      const pad = new THREE.Mesh(createBeveledBoxGeometry(0.19, 0.48, 0.11, 0.03), gearWhiteMat);
      pad.position.set(0, -0.34, -0.09);
      pad.castShadow = true;
      const kneeRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.2, 8).rotateZ(Math.PI / 2), gearWhiteMat);
      kneeRoll.position.set(0, -0.25, -0.13);
      const topFlap = new THREE.Mesh(createBeveledBoxGeometry(0.18, 0.13, 0.08, 0.02), accentMat);
      topFlap.position.set(0, -0.09, -0.09);
      leg.add(pad, kneeRoll, topFlap);
    }
    return leg;
  };
  const leftLeg = makeLeg(-0.145);
  const rightLeg = makeLeg(0.145);
  group.add(leftLeg, rightLeg);

  // English Willow Cricket Bat attached to pivot in batter's hands
  let batPivot: THREE.Group | null = null;
  if (opts.role === 'batter') {
    batPivot = new THREE.Group();
    batPivot.position.set(0.24, -0.12, -0.22);
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.88 });
    const gripStripe = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.72 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.34, 10), handleMat);
    handle.position.y = -0.05;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.1, 10), gripStripe);
    grip.position.y = 0.05;
    const willowTex = makeWillowWoodTexture(maxAniso);
    const bladeMat = new THREE.MeshStandardMaterial({
      map: willowTex,
      roughness: 0.42,
      metalness: 0.04,
    });
    const blade = new THREE.Mesh(createBeveledBoxGeometry(0.14, 0.62, 0.068, 0.015), bladeMat);
    blade.position.set(0, -0.5, 0);
    blade.castShadow = true;
    const spine = new THREE.Mesh(createBeveledBoxGeometry(0.06, 0.56, 0.035, 0.012), bladeMat);
    spine.position.set(0, -0.49, 0.036);
    batPivot.add(handle, grip, blade, spine);
    torso.add(batPivot);
  }

  return { group, torso, head, leftArm, rightArm, leftLeg, rightLeg, batPivot };
}

/**
 * Full 360° floodlit International Cricket Stadium with 3-tier crowd stands,
 * cantilevered steel roof, 4 floodlight masts, LED boundary cushions, sightscreen,
 * live Jumbotron scoreboard, 3D stumps/bails, and infield ring fielders.
 */
export function createCricketStadiumModel(maxAnisotropy = 4) {
  const group = new THREE.Group();

  // Lush mowed circular outfield extending cleanly past boundary rope
  const outfieldMaps = makeCricketOutfieldMaps(maxAnisotropy);
  const outfield = new THREE.Mesh(
    new THREE.CircleGeometry(52, 64).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: outfieldMaps.map,
      normalMap: outfieldMaps.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughnessMap: outfieldMaps.roughnessMap,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  outfield.receiveShadow = true;
  group.add(outfield);

  // Authentic 22-yard sun-baked clay pitch strip with popping & bowling creases
  const pitchMaps = makeCricketPitchMaps(maxAnisotropy);
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 22).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: pitchMaps.map,
      normalMap: pitchMaps.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: pitchMaps.roughnessMap,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  pitch.position.set(0, 0.015, -1);
  pitch.receiveShadow = true;
  group.add(pitch);

  // LED Boundary Sponsor Cushions encircling the oval
  const adTex = makeAdBoardTexture('CAMPUSLY · SUPER OVER · 6!', '#0f172a', '#38bdf8', maxAnisotropy);
  const adWall = new THREE.Mesh(
    new THREE.CylinderGeometry(45, 45, 1.35, 64, 1, true),
    new THREE.MeshStandardMaterial({
      map: adTex,
      emissiveMap: adTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.35,
      side: THREE.BackSide,
      roughness: 0.4,
    }),
  );
  adWall.position.y = 0.68;
  group.add(adWall);

  // Boundary rope ring
  const rope = new THREE.Mesh(
    new THREE.TorusGeometry(43.8, 0.14, 8, 72).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 }),
  );
  rope.position.y = 0.1;
  group.add(rope);

  // 2-tier Concrete Stadium Bowl with packed colorful crowd texture
  const crowdTex = makeStadiumCrowdTexture(maxAnisotropy);
  const bowlMat = new THREE.MeshStandardMaterial({
    map: crowdTex,
    side: THREE.BackSide,
    roughness: 0.85,
  });
  const lowerTier = new THREE.Mesh(
    new THREE.CylinderGeometry(52, 46, 9.5, 56, 1, true),
    bowlMat,
  );
  lowerTier.position.y = 5.4;
  group.add(lowerTier);

  const upperTier = new THREE.Mesh(
    new THREE.CylinderGeometry(59, 51, 10.5, 56, 1, true),
    bowlMat,
  );
  upperTier.position.y = 16.5;
  group.add(upperTier);

  // White concrete fascia ribbon dividing tiers
  const fasciaMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 });
  const fascia = new THREE.Mesh(
    new THREE.TorusGeometry(51.5, 0.55, 8, 64).rotateX(Math.PI / 2),
    fasciaMat,
  );
  fascia.position.y = 10.6;
  group.add(fascia);

  // Cantilevered Steel Roof Canopy Ring
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.72,
    roughness: 0.34,
    side: THREE.DoubleSide,
  });
  const roof = new THREE.Mesh(
    new THREE.RingGeometry(46, 61, 56).rotateX(Math.PI / 2),
    roofMat,
  );
  roof.position.y = 22.8;
  group.add(roof);

  // 4 Towering Floodlight Masts with glowing LED banks & volumetric cones
  const mastSteel = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.8, roughness: 0.32 });
  const lampPanelMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
  [
    [-38, -36],
    [38, -36],
    [-40, 26],
    [40, 26],
  ].forEach(([tx, tz]) => {
    const tower = new THREE.Group();
    tower.position.set(tx, 0, tz);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.85, 34, 8), mastSteel);
    pole.position.y = 17;
    const head = new THREE.Mesh(createBeveledBoxGeometry(5.8, 3.2, 0.85, 0.08), mastSteel);
    head.position.y = 34.5;
    head.lookAt(-tx, 0, -tz);
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(5.1, 2.45), lampPanelMat);
    lamp.position.z = 0.45;
    head.add(lamp);
    const beam = createVolumetricBeamMesh(0xfff7d6, 2.4, 15, 38, 0.085);
    beam.position.set(0, 0, 0.45);
    beam.rotation.x = -Math.PI * 0.5;
    head.add(beam);
    tower.add(pole, head);
    group.add(tower);
  });

  // White Sightscreen behind bowler's end (-Z)
  const sightscreen = new THREE.Mesh(
    createBeveledBoxGeometry(11.5, 5.2, 0.5, 0.06),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.72 }),
  );
  sightscreen.position.set(0, 2.6, -42.5);
  group.add(sightscreen);

  // Live Jumbotron Scoreboard towering above the sightscreen
  const scoreboard = createStadiumScoreboardTexture();
  const boardFrame = new THREE.Mesh(
    createBeveledBoxGeometry(14.5, 7.6, 0.8, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.35 }),
  );
  boardFrame.position.set(0, 15.2, -46.5);
  const boardScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(13.6, 6.7),
    new THREE.MeshBasicMaterial({ map: scoreboard.texture }),
  );
  boardScreen.position.set(0, 15.2, -46.02);
  group.add(boardFrame, boardScreen);

  // Turned Wooden Ash Stumps & Bails (striker's end returns refs so they fly apart when bowled!)
  const stumpMat = new THREE.MeshStandardMaterial({ color: 0xf5deb3, roughness: 0.34, metalness: 0.06 });
  const ledStripMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xef4444, emissiveIntensity: 0.55 });
  const buildStumpSet = (zPos: number) => {
    const stumps: THREE.Mesh[] = [];
    const bails: THREE.Mesh[] = [];
    [-0.17, 0, 0.17].forEach((sx) => {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.92, 10), stumpMat);
      st.position.set(sx, 0.46, zPos);
      st.castShadow = true;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 10), ledStripMat);
      band.position.y = 0.25;
      st.add(band);
      group.add(st);
      stumps.push(st);
    });
    [-0.085, 0.085].forEach((bx) => {
      const bail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 8).rotateZ(Math.PI / 2), stumpMat);
      bail.position.set(bx, 0.94, zPos);
      group.add(bail);
      bails.push(bail);
    });
    return { stumps, bails };
  };

  const strikerStumps = buildStumpSet(8.2);
  const bowlerStumps = buildStumpSet(-10.2);

  // Fielding team positioned around the 30-yard circle & deep boundary + Umpire
  const fielderCoords: [number, number, string][] = [
    [-11, -2, '4'],
    [12, 2, '7'],
    [-16, 12, '12'],
    [17, -11, '22'],
    [-25, -20, '99'],
    [24, -22, '33'],
    [-2, -29, '10'],
    [28, 8, '14'],
    [-28, 6, '66'],
  ];
  fielderCoords.forEach(([fx, fz, num]) => {
    const f = createCricketPlayerModel({
      role: 'fielder',
      jerseyColor: 0xeab308,
      accentColor: 0x0f172a,
      squadNumber: num,
      maxAnisotropy,
    }).group;
    f.position.set(fx, 0, fz);
    f.rotation.y = Math.atan2(fx, fz - 7.6);
    group.add(f);
  });

  // Umpire behind bowler's stumps
  const umpire = createCricketPlayerModel({
    role: 'fielder',
    jerseyColor: 0xf8fafc,
    accentColor: 0xef4444,
    trouserColor: 0x0f172a,
    squadNumber: '',
    maxAnisotropy,
  }).group;
  umpire.position.set(0.3, 0, -11.9);
  umpire.rotation.y = Math.atan2(0.3, -11.9 - 8.2);
  group.add(umpire);

  return {
    group,
    scoreboard,
    strikerStumps,
    bowlerStumps,
  };
}

/**
 * Aerodynamic Japanese Shinkansen / Maglev Bullet Train nosecar player model.
 * Pivoted at bottom-center (y = 0) facing forward down -Z.
 */
export function createShinkansenBulletModel(accentColor = 0x22d3ee) {
  const group = new THREE.Group();

  const pearlBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9,
    roughness: 0.14,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.62, metalness: 0.65 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.85,
    roughness: 0.22,
    metalness: 0.4,
  });
  const cobaltMat = new THREE.MeshPhysicalMaterial({
    color: 0x0284c7,
    roughness: 0.18,
    metalness: 0.35,
    clearcoat: 0.9,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x071324,
    roughness: 0.06,
    metalness: 0.9,
    clearcoat: 1.0,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.22 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });

  // Lower maglev skirt / bogie housing
  const skirt = new THREE.Mesh(createBeveledBoxGeometry(1.78, 0.38, 4.1, 0.08), chassisMat);
  skirt.position.set(0, 0.24, 0.1);
  skirt.castShadow = true;
  group.add(skirt);

  // Main streamlined carbody hull
  const body = new THREE.Mesh(createBeveledBoxGeometry(1.9, 1.02, 3.2, 0.28), pearlBodyMat);
  body.position.set(0, 0.82, 0.6);
  body.castShadow = true;
  group.add(body);

  // Sculpted duck-bill Shinkansen aerodynamic nose cone pointing -Z
  const noseProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.12),
    new THREE.Vector2(0.62, 0.65),
    new THREE.Vector2(0.84, 1.35),
    new THREE.Vector2(0.95, 2.05),
  ];
  const noseGeo = new THREE.LatheGeometry(noseProfile, 24);
  noseGeo.rotateX(Math.PI * 0.5);
  noseGeo.scale(1.0, 0.56, 1.0);
  const nose = new THREE.Mesh(noseGeo, pearlBodyMat);
  nose.position.set(0, 0.72, -2.95);
  nose.castShadow = true;
  group.add(nose);

  // Side cobalt stripe + glowing cyan maglev induction rib
  [-0.96, 0.96].forEach((sx) => {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 3.9), cobaltMat);
    stripe.position.set(sx, 0.7, 0.2);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 3.7), accentMat);
    glow.position.set(sx, 0.44, 0.2);
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 2.2), glassMat);
    sideWin.position.set(sx, 1.02, 0.75);
    group.add(stripe, glow, sideWin);
  });

  // Panoramic wrap-around cockpit canopy
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 12), glassMat);
  cockpit.scale.set(1.12, 0.52, 1.35);
  cockpit.position.set(0, 1.16, -1.05);
  group.add(cockpit);

  // Rooftop high-voltage pantograph frame & rear spoiler fin
  const pantoBase = new THREE.Mesh(createBeveledBoxGeometry(0.76, 0.14, 0.65, 0.03), steelMat);
  pantoBase.position.set(0, 1.38, 1.05);
  const pantoArm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.62, 8).rotateX(0.45), steelMat);
  pantoArm.position.set(0, 1.66, 0.92);
  const pantoShoe = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.05, 0.12), accentMat);
  pantoShoe.position.set(0, 1.92, 0.76);
  group.add(pantoBase, pantoArm, pantoShoe);

  // Dual bright LED nose headlights + glowing volumetric beams
  const beamGeo = createVolumetricBeamMesh(0x7dd3fc, 0.12, 0.95, 5.5, 0.14);
  [-0.5, 0.5].forEach((hx) => {
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.08), lampMat);
    lens.position.set(hx, 0.72, -1.92);
    const beam = beamGeo.clone();
    beam.position.set(hx, 0.68, -1.95);
    beam.rotation.x = Math.PI * 0.5;
    group.add(lens, beam);
  });

  // Glowing cyan tailbar visible to chase camera (+Z)
  const tailBar = new THREE.Mesh(
    createBeveledBoxGeometry(1.52, 0.16, 0.12, 0.03),
    new THREE.MeshBasicMaterial({ color: 0xf43f5e }),
  );
  tailBar.position.set(0, 0.84, 2.2);
  group.add(tailBar);

  // Rear stabilizer fin & twin thruster glow pods
  const thrusters: THREE.Mesh[] = [];
  [-0.45, 0.45].forEach((tx) => {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.22, 12).rotateX(Math.PI / 2), chassisMat);
    nozzle.position.set(tx, 0.46, 2.22);
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.05, 0.75, 10).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: accentColor, transparent: true, opacity: 0.75 }),
    );
    core.position.set(tx, 0.46, 2.62);
    group.add(nozzle, core);
    thrusters.push(core);
  });

  return { group, thrusters };
}

/**
 * Formula 1 / Grand Prix overhead start/finish gantry with illuminated timing banner & red start lights.
 */
export function createGpStartGantryModel(span = 16.5, height = 6.8, maxAnisotropy = 4): THREE.Group {
  const g = new THREE.Group();
  const trussMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.82, roughness: 0.34 });
  const bannerTex = makeAdBoardTexture('GRAND PRIX · APEX LAP', '#0f172a', '#ef4444', maxAnisotropy);
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    emissiveMap: bannerTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.38,
    roughness: 0.35,
  });

  [-span * 0.5, span * 0.5].forEach((px) => {
    const leg = new THREE.Mesh(createBeveledBoxGeometry(0.55, height, 0.55, 0.04), trussMat);
    leg.position.set(px, height * 0.5, 0);
    leg.castShadow = true;
    const base = new THREE.Mesh(createBeveledBoxGeometry(1.1, 0.65, 1.1, 0.06), new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.82 }));
    base.position.set(px, 0.32, 0);
    g.add(leg, base);
  });

  const beam = new THREE.Mesh(createBeveledBoxGeometry(span + 0.8, 1.65, 0.9, 0.06), trussMat);
  beam.position.set(0, height - 0.8, 0);
  beam.castShadow = true;
  const frontSign = new THREE.Mesh(new THREE.PlaneGeometry(span - 1.2, 1.28), bannerMat);
  frontSign.position.set(0, height - 0.8, 0.48);
  g.add(beam, frontSign);

  // 5 iconic red FIA start gantry lights
  const redLightMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  for (let i = 0; i < 5; i++) {
    const box = new THREE.Mesh(createBeveledBoxGeometry(0.45, 0.85, 0.25, 0.03), new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.5 }));
    box.position.set((i - 2) * 1.15, height - 2.05, 0.32);
    const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.14, 12), redLightMat);
    bulb.position.set(0, -0.15, 0.14);
    box.add(bulb);
    g.add(box);
  }
  return g;
}

/**
 * Covered spectator grandstand with packed crowd texture & cantilevered roof (bottom-center pivot y = 0).
 */
export function createGrandstandModel(width = 16, maxAnisotropy = 4): THREE.Group {
  const g = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.86 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.42 });
  const crowdTex = makeStadiumCrowdTexture(maxAnisotropy);
  crowdTex.repeat.set(1.5, 1);

  const deck = new THREE.Mesh(createBeveledBoxGeometry(width, 2.2, 4.4, 0.08), concreteMat);
  deck.position.set(0, 1.1, 0);
  const crowdFace = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.8, 5.2),
    new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.88 }),
  );
  crowdFace.position.set(0, 3.6, 0.8);
  crowdFace.rotation.x = -0.35;
  const backWall = new THREE.Mesh(createBeveledBoxGeometry(width, 6.2, 0.5, 0.05), concreteMat);
  backWall.position.set(0, 3.1, -2.0);
  const canopy = new THREE.Mesh(createBeveledBoxGeometry(width + 0.8, 0.38, 6.2, 0.06), roofMat);
  canopy.position.set(0, 6.4, 0.5);
  canopy.rotation.x = 0.08;
  g.add(deck, crowdFace, backWall, canopy);
  return g;
}

/**
 * Drag strip Christmas Tree starting light gantry.
 */
export function createDragChristmasTreeModel(): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.3 });
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.4, 0.18), steelMat);
  pole.position.y = 1.7;
  const base = new THREE.Mesh(createBeveledBoxGeometry(0.65, 0.25, 0.65, 0.04), steelMat);
  base.position.y = 0.12;
  const head = new THREE.Mesh(createBeveledBoxGeometry(0.46, 2.2, 0.3, 0.04), steelMat);
  head.position.y = 2.5;
  const colors = [0x38bdf8, 0xfacc15, 0xfacc15, 0x22c55e, 0xef4444];
  colors.forEach((col, i) => {
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 10),
      new THREE.MeshBasicMaterial({ color: col }),
    );
    bulb.position.set(0, 3.2 - i * 0.38, 0.16);
    g.add(bulb);
  });
  g.add(pole, base, head);
  return g;
}

/**
 * Natural carved sandstone canyon rock arch framing Drone Canyon flights.
 */
export function createCanyonArchModel(span = 14, height = 7.5, maxAnisotropy = 4): THREE.Group {
  const g = new THREE.Group();
  const rockPbr = makePbrRockMaps('sandstone', maxAnisotropy);
  const mat = new THREE.MeshStandardMaterial({
    map: rockPbr.map,
    normalMap: rockPbr.normalMap,
    roughnessMap: rockPbr.roughnessMap,
    roughness: 0.94,
    flatShading: true,
  });
  const archGeo = new THREE.TorusGeometry(span * 0.5, 1.35, 7, 16, Math.PI);
  const pos = archGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const n = 1 + Math.sin(px * 0.7 + py * 0.5) * 0.12;
    pos.setXYZ(i, px * n, py * (height / (span * 0.5)) * n, pz * (1.2 + Math.cos(px * 0.4) * 0.15));
  }
  archGeo.computeVertexNormals();
  const arch = new THREE.Mesh(archGeo, mat);
  arch.position.y = -0.35;
  arch.castShadow = true;
  g.add(arch);
  return g;
}

/**
 * Rustic timber suspension footbridge spanning Whitewater Kayak canyon rapids.
 */
export function createWoodBridgeArchModel(span = 18, height = 5.6): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.88 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xd6c3a5, roughness: 0.9 });
  [-span * 0.5, span * 0.5].forEach((px) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, height + 1.8, 8), woodMat);
    post.position.set(px, (height + 1.8) * 0.5, 0);
    g.add(post);
  });
  const deck = new THREE.Mesh(createBeveledBoxGeometry(span, 0.32, 1.65, 0.04), woodMat);
  deck.position.y = height;
  const railL = new THREE.Mesh(new THREE.BoxGeometry(span, 0.12, 0.12), ropeMat);
  railL.position.set(0, height + 0.9, 0.72);
  const railR = railL.clone();
  railR.position.z = -0.72;
  g.add(deck, railL, railR);
  return g;
}

/**
 * Glowing distant Earth globe rising above Lunar Lander horizon.
 */
export function createEarthGlobeModel(radius = 8.5): THREE.Group {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const ocean = ctx.createLinearGradient(0, 0, 0, 256);
  ocean.addColorStop(0, '#bae6fd');
  ocean.addColorStop(0.14, '#0284c7');
  ocean.addColorStop(0.5, '#0369a1');
  ocean.addColorStop(0.86, '#0c4a6e');
  ocean.addColorStop(1, '#e0f2fe');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, 512, 256);
  // Stylized green/ochre continents
  ctx.fillStyle = '#22c55e';
  [
    [130, 105, 55, 36],
    [260, 118, 62, 48],
    [370, 96, 58, 32],
    [155, 168, 28, 34],
  ].forEach(([cx, cy, rx, ry]) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0.25, 0, Math.PI * 2);
    ctx.fill();
  });
  // Soft cloud wisps
  ctx.fillStyle = 'rgba(255,255,255,0.48)';
  for (let i = 0; i < 24; i++) {
    ctx.beginPath();
    ctx.ellipse(Math.random() * 512, 28 + Math.random() * 200, 20 + Math.random() * 44, 6 + Math.random() * 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 24),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, emissive: 0x0c4a6e, emissiveIntensity: 0.35 }),
  );
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.07, 28, 20),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.16, side: THREE.BackSide }),
  );
  g.add(globe, atmo);
  return g;
}

/**
 * Apollo/Artemis style solar array wing for Lunar Lander outpost depth.
 */
export function createSolarArrayModel(scale = 1): THREE.Group {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.28 });
  const cellMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e3a8a,
    metalness: 0.75,
    roughness: 0.18,
    clearcoat: 0.9,
  });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 2.1, 8), metal);
  mast.position.y = 1.05;
  const panel = new THREE.Mesh(createBeveledBoxGeometry(3.2, 1.15, 0.08, 0.02), cellMat);
  panel.position.set(0, 1.85, 0);
  panel.rotation.x = -0.55;
  g.add(mast, panel);
  g.scale.setScalar(scale);
  return g;
}

/**
 * Glowing Japanese paper lantern (chochin) for Blade Target Dojo backdrop.
 */
export function createPaperLanternModel(colorHex = 0xf43f5e): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 14, 12),
    new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.95,
      roughness: 0.65,
    }),
  );
  body.scale.set(0.88, 1.25, 0.88);
  const capMat = new THREE.MeshStandardMaterial({ color: 0x1c1411, roughness: 0.7 });
  const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.1, 12), capMat);
  topCap.position.y = 0.5;
  const botCap = topCap.clone();
  botCap.position.y = -0.5;
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6), capMat);
  cord.position.y = 0.95;
  g.add(body, topCap, botCap, cord);
  return g;
}



