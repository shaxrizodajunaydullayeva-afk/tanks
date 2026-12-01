(() => {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const sceneRoot = $("#scene");
  if (!window.THREE || !window.CANNON) {
    sceneRoot.innerHTML = '<div style="padding:40px;color:#fff;font:16px sans-serif">3D dvigatel yuklanmadi. Internet aloqasini tekshirib, sahifani qayta yuklang.</div>';
    return;
  }

  const THREE = window.THREE;
  const CANNON = window.CANNON;
  const tankSpecs = [
    { name: "BO‘RON TANKI", type: "Ko‘p maqsadli tank", color: 0x455b2e, speed: 44, unlocked: true },
    { name: "CHO‘L QOPLONI", type: "Tezkor tank", color: 0x81683c, speed: 50, unlocked: true },
    { name: "TUNGI QALQON", type: "Og‘ir tank", color: 0x293832, speed: 38, unlocked: true },
    { name: "ZIRHLI DEVOR", type: "Maxsus tank", color: 0x39464b, speed: 42, unlocked: false }
  ];
  const districts = [
    { name: "ASPEN VODIYSI", x: 0, z: 0 },
    { name: "QARAG‘AY O‘RMONI", x: -380, z: -30 },
    { name: "QUYOSHLI SAHRO", x: 390, z: 30 },
    { name: "SHIMOLIY TIZMA", x: 0, z: -410 }
  ];
  const state = {
    driving: false, paused: false, selectedCar: 0, x: 0, z: 0, heading: 0, speed: 0,
    distance: 0, racesWon: 0, bestRace: 0, challenge: null, targetIndex: 0,
    sensitivity: 1, cameraMode: "chase", lastToast: 0
  };
  let savedCar = 0;
  try {
    const saved = JSON.parse(localStorage.getItem("ultimate-drive-save") || "{}");
    if (Number.isInteger(saved.selectedCar) && tankSpecs[saved.selectedCar]) savedCar = saved.selectedCar;
    state.distance = Number.isFinite(saved.distance) ? saved.distance : 0;
    state.racesWon = Number.isFinite(saved.racesWon) ? saved.racesWon : 0;
    state.bestRace = Number.isFinite(saved.bestRace) ? saved.bestRace : 0;
  } catch (error) {
    console.warn("Saqlangan jangchi profilini yuklab bo‘lmadi.", error);
  }
  function driverLevel() { return Math.min(99, 4 + Math.floor(state.distance / 12000)); }
  tankSpecs.forEach((tank, index) => { tank.unlocked = index < 3 || driverLevel() >= 10; });
  if (tankSpecs[savedCar].unlocked) state.selectedCar = savedCar;
  const levelLabel = document.querySelector(".profile-chip small");
  if (levelLabel) levelLabel.textContent = `${driverLevel()}-DARAJA`;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x75837a);
  scene.fog = new THREE.Fog(0x75837a, 380, 1350);
  const camera = new THREE.PerspectiveCamera(54, innerWidth / innerHeight, 0.1, 1500);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.65));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.7;
  sceneRoot.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xc9d9e3, 0x35402f, 0.62));
  const sun = new THREE.DirectionalLight(0xffe6bd, 1.05);
  sun.position.set(-120, 230, 160);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -210;
  sun.shadow.camera.right = 210;
  sun.shadow.camera.top = 210;
  sun.shadow.camera.bottom = -210;
  sun.shadow.bias = -0.0004;
  scene.add(sun);

  const mat = (color, roughness = 0.88, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const mats = {
    grass: mat(0x56684c), road: mat(0x343936), roadEdge: mat(0x777a6d), line: mat(0xd9d3bb),
    sidewalk: mat(0x777b73), concrete: mat(0x8a8c80), leaf1: mat(0x405744), leaf2: mat(0x53664c),
    trunk: mat(0x584b3a), sand: mat(0xb69c66), mountain: mat(0x646e69), water: mat(0x526d70, .31)
  };
  const staticColliders = [];
  const trees = [];
  const world = new THREE.Group();
  scene.add(world);
  let checkpointMarker = null;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const cylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 8);

  function addBox(parent, x, y, z, sx, sy, sz, material, castShadow = true) {
    const mesh = new THREE.Mesh(boxGeo, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function addRoad(x, z, width, length, rotation = 0) {
    const road = new THREE.Mesh(planeGeo, mats.road);
    road.rotation.x = -Math.PI / 2;
    road.rotation.z = rotation;
    road.position.set(x, .025, z);
    road.scale.set(width, length, 1);
    road.receiveShadow = true;
    world.add(road);
    return road;
  }
  function makeWorld() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), mats.grass);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -.13;
    ground.receiveShadow = true;
    world.add(ground);
    const desert = new THREE.Mesh(new THREE.PlaneGeometry(610, 700), mats.sand);
    desert.rotation.x = -Math.PI / 2;
    desert.position.set(465, -.105, 5);
    world.add(desert);
    const lake = new THREE.Mesh(new THREE.PlaneGeometry(250, 170), mats.water);
    lake.rotation.x = -Math.PI / 2;
    lake.position.set(-338, -.075, 225);
    world.add(lake);

    for (let n = -220; n <= 220; n += 55) {
      addRoad(n, 0, 15, 470);
      addRoad(0, n, 470, 15);
      for (let d = -210; d <= 210; d += 30) {
        addBox(world, n - 7.6, .07, d, .25, .02, 2.5, mats.line, false);
        addBox(world, d, .07, n + 7.6, 2.5, .02, .25, mats.line, false);
      }
    }
    // Main avenues connect the city to the desert highway and forest road.
    addRoad(310, 0, 15, 430);
    addRoad(-310, 0, 14, 420);
    addRoad(0, -315, 14, 500);
    addRoad(0, 280, 14, 440);
    addRoad(340, 0, 22, 690);
    addRoad(-360, 0, 13, 420, -.13);
    for (let i = -290; i < 300; i += 28) addBox(world, 340, .07, i, 2.3, .025, .24, mats.line, false);

    const buildingMaterials = [0x555c59, 0x75796f, 0x474f50, 0x88877b, 0x515957, 0x9a927f, 0x4a5354].map(c => mat(c, .72));
    for (let gx = -220; gx < 220; gx += 55) {
      for (let gz = -220; gz < 220; gz += 55) {
        const seed = Math.abs(Math.floor(gx * 17 + gz * 23));
        if (seed % 7 === 0) {
          addBox(world, gx + 27, .02, gz + 27, 38, .08, 38, mats.sidewalk, false);
          continue;
        }
        for (let k = 0; k < 2 + seed % 2; k++) {
          const x = gx + 18 + ((seed * (k + 3)) % 17);
          const z = gz + 18 + ((seed * (k + 8)) % 17);
          const w = 12 + (seed + k * 7) % 8;
          const depth = 11 + (seed + k * 3) % 9;
          const height = 10 + (seed * (k + 2)) % 43;
          const building = addBox(world, x, height / 2, z, w, height, depth, buildingMaterials[(seed + k) % buildingMaterials.length]);
          if (Math.abs(x) < 225 && Math.abs(z) < 225) staticColliders.push({ x, z, rx: w / 2 + 1.4, rz: depth / 2 + 1.4 });
          if (height > 25) {
            const roof = addBox(world, x, height + .25, z, w * .72, .5, depth * .72, mats.roadEdge);
            roof.castShadow = true;
          }
          const windows = new THREE.MeshStandardMaterial({ color: 0x91a99f, emissive: 0x182b25, roughness: .36, metalness: .15 });
          for (let wy = 4; wy < height - 2; wy += 4.5) {
            addBox(world, x, wy, z + depth / 2 + .03, w * .54, .9, .06, windows, false);
          }
        }
      }
    }

    // Neighborhood blocks and low homes beyond the central grid.
    for (let i = 0; i < 30; i++) {
      const x = -270 + (i * 73 % 535);
      const z = 245 + (i * 47 % 180);
      const h = 5 + i % 4;
      addBox(world, x, h / 2, z, 17, h, 14, buildingMaterials[i % buildingMaterials.length]);
      staticColliders.push({ x, z, rx: 10, rz: 8 });
    }
    // Forest canopy, trunks, and the long pine road.
    for (let i = 0; i < 155; i++) {
      const x = -490 + (i * 83 % 330);
      const z = -280 + (i * 61 % 560);
      if (Math.abs(x + 360) < 20 && Math.abs(z) < 250) continue;
      const h = 5 + (i * 7 % 6);
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      tree.userData.fallProgress = 0;
      tree.userData.fallen = false;
      addBox(tree, 0, h * .32, 0, .8, h * .65, .8, mats.trunk, false);
      const crown = new THREE.Mesh(cylinderGeo, i % 3 === 0 ? mats.leaf2 : mats.leaf1);
      crown.position.set(0, h * .85, 0);
      crown.scale.set(2.4 + (i % 3) * .5, h * .45, 2.4 + (i % 3) * .5);
      crown.castShadow = true;
      tree.add(crown);
      tree.userData.height = h;
      tree.userData.crownRadius = 2.4 + (i % 3) * .5;
      trees.push(tree);
      world.add(tree);
    }
    // Mountain ridges frame the northern highway.
    for (let i = 0; i < 16; i++) {
      const mountain = new THREE.Mesh(new THREE.ConeGeometry(32 + (i % 4) * 9, 55 + (i % 5) * 10, 5), mats.mountain);
      mountain.position.set(-480 + i * 64, 21, -515 - (i % 3) * 24);
      mountain.rotation.y = i * .35;
      mountain.castShadow = true;
      world.add(mountain);
    }
    // Gas station, parking bays, and bridge deck.
    addBox(world, 373, .04, 100, 54, .08, 38, mats.sidewalk, false);
    addBox(world, 373, 4.1, 100, 27, .7, 17, mat(0x52604e), false);
    addBox(world, 373, 8.6, 100, 3, 8.5, 3, mat(0x777970), false);
    for (let i = 0; i < 4; i++) {
      addBox(world, 356 + i * 11, 1.25, 117, 2, 2.5, 2, mat(0xc6b996), false);
      addBox(world, 356 + i * 11, .1, 120, 5, .03, .18, mats.line, false);
    }
    addRoad(-350, 215, 72, 18);
    const bridge = addBox(world, -350, 2, 215, 72, 4, 18, mats.road);
    bridge.castShadow = true;
    for (let i = 0; i < 2; i++) addBox(world, -350, 4.1, 207 + i * 16, 72, .38, .42, mats.roadEdge, false);
    addBox(world, -350, .1, 215, 76, .2, 21, mats.concrete, false);

    const parkingX = -78, parkingZ = 215;
    addBox(world, parkingX, .03, parkingZ, 95, .04, 52, mats.roadEdge, false);
    for (let i = 0; i < 8; i++) addBox(world, parkingX - 40 + i * 11, .07, parkingZ - 13, .22, .02, 13, mats.line, false);
    checkpointMarker = new THREE.Mesh(new THREE.TorusGeometry(4.5, .28, 8, 28), new THREE.MeshStandardMaterial({ color: 0xf0c574, emissive: 0x815317, roughness: .3 }));
    checkpointMarker.position.set(0, 4.8, -82);
    checkpointMarker.visible = false;
    world.add(checkpointMarker);
  }
  makeWorld();
  const physics = new CANNON.World();
  physics.gravity.set(0, -9.82, 0);
  physics.broadphase = new CANNON.SAPBroadphase(physics);
  physics.solver.iterations = 8;
  const roadPhysicsMaterial = new CANNON.Material("road");
  const carPhysicsMaterial = new CANNON.Material("tank");
  physics.addContactMaterial(new CANNON.ContactMaterial(carPhysicsMaterial, roadPhysicsMaterial, {
    friction: 0, restitution: 0, contactEquationStiffness: 1e7, contactEquationRelaxation: 3
  }));
  const groundBody = new CANNON.Body({ mass: 0, material: roadPhysicsMaterial });
  groundBody.addShape(new CANNON.Plane());
  groundBody.position.set(0, -.13, 0);
  groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  physics.addBody(groundBody);
  for (const collider of staticColliders) {
    const body = new CANNON.Body({ mass: 0 });
    body.addShape(new CANNON.Box(new CANNON.Vec3(collider.rx, 7, collider.rz)));
    body.position.set(collider.x, 7, collider.z);
    physics.addBody(body);
  }
  for (const tree of trees) {
    const body = new CANNON.Body({ mass: 0 });
    body.addShape(new CANNON.Box(new CANNON.Vec3(.42, tree.userData.height * .325, .42)));
    body.position.set(tree.position.x, tree.userData.height * .325, tree.position.z);
    tree.userData.physicsBody = body;
    physics.addBody(body);
  }

  const carRoot = new THREE.Group();
  scene.add(carRoot);
  const carPhysicsBody = new CANNON.Body({ mass: 9000, linearDamping: .52, angularDamping: .9, material: carPhysicsMaterial });
  carPhysicsBody.addShape(new CANNON.Box(new CANNON.Vec3(1.38, .67, 1.95)));
  carPhysicsBody.position.set(0, .68, 0);
  carPhysicsBody.allowSleep = false;
  physics.addBody(carPhysicsBody);
  let lastCollisionToast = 0;
  carPhysicsBody.addEventListener("collide", event => {
    if (event.body !== groundBody && performance.now() - lastCollisionToast > 2500) {
      showToast("To‘siqqa urildingiz — boshqa yo‘ldan aylaning.");
      lastCollisionToast = performance.now();
    }
  });
  const carBody = new THREE.Group();
  carRoot.add(carBody);
  const wheelMeshes = [];
  let turretPivot;
  let barrelTip;
  function buildTank(index) {
    const oldMaterials = new Set();
    const oldGeometries = new Set();
    carBody.traverse(child => {
      if (!child.isMesh) return;
      if (child.geometry !== boxGeo) oldGeometries.add(child.geometry);
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) oldMaterials.add(material);
    });
    oldGeometries.forEach(geometry => geometry.dispose());
    oldMaterials.forEach(material => material.dispose());
    carBody.clear();
    wheelMeshes.length = 0;
    const spec = tankSpecs[index];
    const paint = new THREE.MeshStandardMaterial({ color: spec.color, roughness: .72, metalness: .32 });
    const armor = mat(0x596747, .62, .28);
    const dark = mat(0x202722, .86);
    const steel = mat(0x353b38, .55, .64);
    const glass = new THREE.MeshStandardMaterial({ color: 0xd3c58a, emissive: 0x423a1d, roughness: .3, metalness: .2 });
    const trackGeo = new THREE.BoxGeometry(.52, .9, 3.7);
    for (const x of [-1.29, 1.29]) {
      const track = new THREE.Mesh(trackGeo, dark);
      track.position.set(x, .49, 0);
      track.castShadow = true;
      track.receiveShadow = true;
      carBody.add(track);
      addBox(carBody, x * 1.02, .94, -.05, .13, .12, 3.55, steel);
      const wheelGeo = new THREE.CylinderGeometry(.34, .34, .14, 20);
      for (let i = 0; i < 5; i++) {
        const wheel = new THREE.Mesh(wheelGeo, steel);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x * 1.16, .45, -1.35 + i * .65);
        wheel.castShadow = true;
        carBody.add(wheel);
        wheelMeshes.push(wheel);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, .155, 12), armor);
        hub.rotation.z = Math.PI / 2;
        hub.position.set(x * 1.16, .45, -1.35 + i * .65);
        carBody.add(hub);
      }
      for (let i = 0; i < 13; i++) {
        addBox(carBody, x * 1.18, .07, -1.68 + i * .28, .055, .045, .12, steel, false);
        addBox(carBody, x * 1.18, .91, -1.68 + i * .28, .055, .045, .12, steel, false);
      }
    }
    addBox(carBody, 0, .84, 0, 2.25, .75, 3.45, paint);
    addBox(carBody, 0, 1.23, .86, 2.05, .13, 1.55, armor);
    addBox(carBody, -.65, 1.29, -.83, .55, .19, .75, armor);
    addBox(carBody, .65, 1.29, -.83, .55, .19, .75, armor);
    addBox(carBody, -1.12, .95, -1.28, .16, .25, .48, steel, false);
    addBox(carBody, 1.12, .95, -1.28, .16, .25, .48, steel, false);
    const headLamp = new THREE.MeshStandardMaterial({ color: 0xf5df9a, emissive: 0xc98d36, roughness: .25 });
    addBox(carBody, -.78, .97, -1.75, .23, .18, .07, headLamp, false);
    addBox(carBody, .78, .97, -1.75, .23, .18, .07, headLamp, false);
    addBox(carBody, 0, 1.19, 1.64, .75, .26, .12, dark);
    turretPivot = new THREE.Group();
    turretPivot.position.set(0, 1.34, -.08);
    carBody.add(turretPivot);
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.16, .63, 8), paint);
    turret.scale.z = 1.12;
    turret.castShadow = true;
    turretPivot.add(turret);
    addBox(turretPivot, 0, .16, .32, 1.55, .18, .8, armor);
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(.31, .31, .11, 12), steel);
    hatch.position.set(.35, .39, .27);
    turretPivot.add(hatch);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.16, .23, 2.5, 16), steel);
    barrel.rotation.x = Math.PI / 2 + .055;
    barrel.position.set(0, .18, -1.63);
    barrel.castShadow = true;
    turretPivot.add(barrel);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(.205, .205, .25, 16), dark);
    muzzle.rotation.x = Math.PI / 2 + .055;
    muzzle.position.set(0, .25, -2.84);
    turretPivot.add(muzzle);
    barrelTip = new THREE.Object3D();
    barrelTip.position.set(0, .28, -3.02);
    turretPivot.add(barrelTip);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(.018, .025, 1.3, 6), steel);
    antenna.position.set(-.83, .69, .44);
    antenna.rotation.z = -.1;
    turretPivot.add(antenna);
    $("#car-name").textContent = spec.name;
  }
  buildTank(state.selectedCar);
  carRoot.position.set(0, 0, 0);

  const keys = new Set();
  const clock = new THREE.Clock();
  const minimap = $("#minimap");
  const mapCtx = minimap.getContext("2d");
  const projectiles = [];
  const impactEffects = [];
  const raycaster = new THREE.Raycaster();
  const aimPointer = new THREE.Vector2(0, 0);
  const fallAxis = new THREE.Vector3();
  const fallQuaternion = new THREE.Quaternion();
  let aimedTreeHit = null;
  let aimActive = false;
  let nextShotAt = 0;
  let treesDown = 0;
  let cameraRecoil = 0;
  let toastTimer;
  let modalScreen = null;
  let savedProfile = { sensitivity: 1, camera: "chase" };
  try {
    const pref = JSON.parse(localStorage.getItem("ultimate-drive-settings") || "{}");
    if (Number.isFinite(pref.sensitivity)) savedProfile.sensitivity = pref.sensitivity;
    if (pref.camera === "hood" || pref.camera === "chase") savedProfile.camera = pref.camera;
    state.sensitivity = savedProfile.sensitivity;
    state.cameraMode = savedProfile.camera;
  } catch (error) {
    console.warn("O‘yin sozlamalarini yuklab bo‘lmadi.", error);
  }
  function persist() {
    try {
      tankSpecs.forEach((tank, index) => { tank.unlocked = index < 3 || driverLevel() >= 10; });
      localStorage.setItem("ultimate-drive-save", JSON.stringify({
        selectedCar: state.selectedCar, distance: state.distance, racesWon: state.racesWon, bestRace: state.bestRace
      }));
      const level = driverLevel();
      const levelLabel = document.querySelector(".profile-chip small");
      if (levelLabel) levelLabel.textContent = `${level}-DARAJA`;
    } catch (error) {
      console.warn("Jangchi natijalarini saqlab bo‘lmadi.", error);
      showToast("Natijalarni bu brauzerda saqlab bo‘lmadi.");
    }
  }
  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2300);
  }
  function updateTurretAim() {
    if (!aimActive || !state.driving || !modal.classList.contains("hidden")) return;
    raycaster.setFromCamera(aimPointer, camera);
    aimedTreeHit = null;
    const intersections = raycaster.intersectObjects(trees, true);
    let worldTarget = raycaster.ray.origin.clone().addScaledVector(raycaster.ray.direction, 100);
    if (intersections.length) {
      let tree = intersections[0].object;
      while (tree && !Number.isFinite(tree.userData.height)) tree = tree.parent;
      if (tree && !tree.userData.fallen && tree.userData.fallProgress <= 0) {
        aimedTreeHit = { tree, point: intersections[0].point.clone() };
        worldTarget = intersections[0].point;
      }
    }
    carRoot.updateMatrixWorld(true);
    const localTarget = carRoot.worldToLocal(worldTarget);
    const targetAngle = Math.atan2(-localTarget.x, -localTarget.z);
    let difference = THREE.MathUtils.euclideanModulo(targetAngle - turretPivot.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
    turretPivot.rotation.y += difference * .18;
  }
  function findTreeHit(origin, direction) {
    let nearest = null;
    for (const tree of trees) {
      if (tree.userData.fallen || tree.userData.fallProgress > 0) continue;
      const offsetX = tree.position.x - origin.x;
      const offsetZ = tree.position.z - origin.z;
      const along = offsetX * direction.x + offsetZ * direction.z;
      if (along < 1 || along > 150 || (nearest && along >= nearest.distance)) continue;
      const side = Math.abs(offsetX * direction.z - offsetZ * direction.x);
      if (side > tree.userData.crownRadius + .32) continue;
      const seconds = along / 105;
      const projectileY = origin.y + direction.y * along - 4.9 * seconds * seconds;
      const height = tree.userData.height;
      const insideCanopy = projectileY >= height * .38 && projectileY <= height * 1.3;
      const insideTrunk = projectileY >= 0 && projectileY <= height * .65 && side < .55;
      if (insideCanopy || insideTrunk) nearest = { tree, distance: along, x: origin.x + direction.x * along, z: origin.z + direction.z * along };
    }
    return nearest;
  }
  function knockDownTree(tree, shotOrigin) {
    if (tree.userData.fallen || tree.userData.fallProgress > 0) return;
    if (tree.userData.physicsBody) physics.removeBody(tree.userData.physicsBody);
    const directionX = tree.position.x - shotOrigin.x;
    const directionZ = tree.position.z - shotOrigin.z;
    fallAxis.set(directionZ, 0, -directionX).normalize();
    tree.userData.fallAxis = fallAxis.clone();
    tree.userData.fallProgress = .001;
    treesDown++;
    $("#trees-down").textContent = treesDown;
    cameraRecoil = .22;
    showToast("Nishon aniq tegdi! Daraxt qulab tushdi.");
  }
  function makeImpact(position) {
    const flash = new THREE.Mesh(new THREE.SphereGeometry(.55, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffc75e, transparent: true, opacity: .9 }));
    flash.position.copy(position);
    scene.add(flash);
    impactEffects.push({ mesh: flash, age: 0, duration: .22, scale: 2.8 });
  }
  function fireTank() {
    if (!state.driving || state.paused || !modal.classList.contains("hidden") || performance.now() < nextShotAt) return;
    nextShotAt = performance.now() + 420;
    updateTurretAim();
    carRoot.updateMatrixWorld(true);
    turretPivot.updateMatrixWorld(true);
    const origin = barrelTip.getWorldPosition(new THREE.Vector3());
    let hit = null;
    if (aimActive && aimedTreeHit) {
      const localTarget = carRoot.worldToLocal(aimedTreeHit.point.clone());
      turretPivot.rotation.y = Math.atan2(-localTarget.x, -localTarget.z);
      turretPivot.updateMatrixWorld(true);
      const direction = aimedTreeHit.point.clone().sub(origin).normalize();
      hit = {
        tree: aimedTreeHit.tree,
        distance: Math.hypot(aimedTreeHit.point.x - origin.x, aimedTreeHit.point.z - origin.z),
        x: aimedTreeHit.point.x,
        z: aimedTreeHit.point.z
      };
      addProjectile(origin, direction, hit, true);
      return;
    }
    const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(turretPivot.getWorldQuaternion(new THREE.Quaternion()));
    direction.y += .035;
    direction.normalize();
    hit = findTreeHit(origin, direction);
    addProjectile(origin, direction, hit, false);
  }
  function addProjectile(origin, direction, hit, directHit) {
    const projectileMaterial = new THREE.MeshBasicMaterial({ color: 0xffce70, toneMapped: false });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(.13, 10, 8), projectileMaterial);
    shell.position.copy(origin);
    scene.add(shell);
    const trail = new THREE.Line(new THREE.BufferGeometry().setFromPoints([origin, origin]), new THREE.LineBasicMaterial({ color: 0xffad43, transparent: true, opacity: .72 }));
    scene.add(trail);
    projectiles.push({ mesh: shell, trail, velocity: direction.multiplyScalar(105), origin: origin.clone(), distance: 0, hit, directHit });
    const muzzleFlash = new THREE.PointLight(0xffa43b, 8, 8);
    muzzleFlash.position.copy(origin);
    scene.add(muzzleFlash);
    impactEffects.push({ mesh: muzzleFlash, age: 0, duration: .08, scale: 0 });
    cameraRecoil = .18;
  }
  function updateProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const projectile = projectiles[i];
      const previous = projectile.mesh.position.clone();
      if (!projectile.directHit) projectile.velocity.y -= 9.82 * dt;
      projectile.mesh.position.addScaledVector(projectile.velocity, dt);
      projectile.distance += Math.hypot(projectile.velocity.x, projectile.velocity.z) * dt;
      projectile.trail.geometry.setFromPoints([previous, projectile.mesh.position]);
      if (projectile.hit && projectile.distance >= projectile.hit.distance) {
        const impactPosition = new THREE.Vector3(projectile.hit.x, projectile.mesh.position.y, projectile.hit.z);
        makeImpact(impactPosition);
        knockDownTree(projectile.hit.tree, projectile.origin);
        scene.remove(projectile.mesh, projectile.trail);
        projectile.mesh.geometry.dispose();
        projectile.mesh.material.dispose();
        projectile.trail.geometry.dispose();
        projectile.trail.material.dispose();
        projectiles.splice(i, 1);
      } else if (projectile.distance > 150 || projectile.mesh.position.y < 0) {
        scene.remove(projectile.mesh, projectile.trail);
        projectile.mesh.geometry.dispose();
        projectile.mesh.material.dispose();
        projectile.trail.geometry.dispose();
        projectile.trail.material.dispose();
        projectiles.splice(i, 1);
      }
    }
  }
  function updateTrees(dt) {
    for (const tree of trees) {
      if (tree.userData.fallen || tree.userData.fallProgress <= 0) continue;
      tree.userData.fallProgress = Math.min(1, tree.userData.fallProgress + dt * 1.15);
      const eased = 1 - (1 - tree.userData.fallProgress) ** 3;
      fallQuaternion.setFromAxisAngle(tree.userData.fallAxis, eased * 1.48);
      tree.quaternion.copy(fallQuaternion);
      if (tree.userData.fallProgress >= 1) tree.userData.fallen = true;
    }
    for (let i = impactEffects.length - 1; i >= 0; i--) {
      const effect = impactEffects[i];
      effect.age += dt;
      const progress = Math.min(1, effect.age / effect.duration);
      if (effect.mesh.isPointLight) {
        effect.mesh.intensity = 8 * (1 - progress);
      } else {
        effect.mesh.scale.setScalar(1 + progress * effect.scale);
        effect.mesh.material.opacity = 1 - progress;
      }
      if (progress >= 1) {
        scene.remove(effect.mesh);
        if (effect.mesh.material) effect.mesh.material.dispose();
        effect.mesh.geometry?.dispose();
        impactEffects.splice(i, 1);
      }
    }
    cameraRecoil = Math.max(0, cameraRecoil - dt * .7);
  }
  function districtAt(x, z) {
    if (z < -280) return "SHIMOLIY TIZMA";
    if (x < -250) return "QARAG‘AY O‘RMONI";
    if (x > 270) return "QUYOSHLI SAHRO";
    if (z > 230) return "TURAR JOY HUDUDI";
    return "ASPEN VODIYSI";
  }
  function nearestDistrict() {
    return districts.reduce((best, item) => {
      const d = (item.x - state.x) ** 2 + (item.z - state.z) ** 2;
      return d < best.d ? { d, name: item.name } : best;
    }, { d: Infinity, name: "ASPEN VODIYSI" }).name;
  }
  function drawMap() {
    const ctx = mapCtx;
    const w = minimap.width, h = minimap.height;
    const scale = 0.19;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#18231d";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2 - state.x * scale, h / 2 - state.z * scale);
    ctx.strokeStyle = "#7a806f";
    ctx.lineWidth = 2.1;
    for (let n = -220; n <= 220; n += 55) {
      ctx.beginPath(); ctx.moveTo(n * scale, -350 * scale); ctx.lineTo(n * scale, 350 * scale); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-350 * scale, n * scale); ctx.lineTo(350 * scale, n * scale); ctx.stroke();
    }
    ctx.strokeStyle = "#c0ad7b";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(340 * scale, -350 * scale); ctx.lineTo(340 * scale, 350 * scale); ctx.stroke();
    ctx.fillStyle = "#34513d";
    ctx.fillRect(-500 * scale, -300 * scale, 240 * scale, 600 * scale);
    ctx.fillStyle = "#9c8553";
    ctx.fillRect(390 * scale, -330 * scale, 260 * scale, 660 * scale);
    ctx.fillStyle = "#44696c";
    ctx.beginPath(); ctx.ellipse(-338 * scale, 225 * scale, 125 * scale, 85 * scale, 0, 0, Math.PI * 2); ctx.fill();
    if (state.challenge && state.challenge.points[state.targetIndex]) {
      const point = state.challenge.points[state.targetIndex];
      ctx.fillStyle = "#e2b464";
      ctx.beginPath(); ctx.arc(point.x * scale, point.z * scale, 5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-state.heading);
    ctx.fillStyle = "#f4d28d";
    ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function setDriving(enabled) {
    if (enabled && !state.driving) {
      aimActive = false;
      aimedTreeHit = null;
      turretPivot.rotation.y = 0;
      $("#aim-reticle").style.left = "50%";
      $("#aim-reticle").style.top = "50%";
    }
    state.driving = enabled;
    state.paused = false;
    $("#main-menu").classList.toggle("hidden", enabled);
    $("#drive-hud").classList.toggle("hidden", !enabled);
    if (enabled) {
      $(".scene-vignette").style.background = "linear-gradient(0deg,rgba(5,8,7,.64),transparent 30%,rgba(5,8,7,.16))";
      showToast("Tank boshqaruvi sizda. Nishonga oling va o‘q uzing!");
    } else {
      state.challenge = null;
      $("#mission-status").classList.add("hidden");
      checkpointMarker.visible = false;
      $("#objective-card").innerHTML = "<small>JANG MAYDONI</small><b>Nishonga oling va o‘q uzing.</b><span>Sichqoncha bilan mo‘ljal oling · Daraxtlarni yiqiting</span>";
      $(".scene-vignette").style.background = "";
    }
    keys.clear();
  }
  function teleport(x, z, message) {
    state.x = x; state.z = z; state.speed = 0;
    carPhysicsBody.position.set(x, .68, z);
    carPhysicsBody.velocity.set(0, 0, 0);
    carPhysicsBody.angularVelocity.set(0, 0, 0);
    carRoot.position.set(x, 0, z);
    if (message) showToast(message);
    drawMap();
  }
  function startChallenge(mode, title, points) {
    setDriving(true);
    state.challenge = { mode, title, points, started: performance.now(), collected: 0 };
    state.targetIndex = 0;
    checkpointMarker.position.set(points[0].x, 4.8, points[0].z);
    checkpointMarker.visible = true;
    $("#mission-status").classList.remove("hidden");
    $("#objective-card").innerHTML = `<small>${mode === "race" ? "POYGA DAVOM ETMOQDA" : "FAOL TOPSHIRIQ"}</small><b>${title}</b><span>Oltin belgiga yetib boring</span>`;
    showToast(`${title} — oltin belgiga qarab yuring.`);
    drawMap();
    closeModal();
  }
  function routePoints(seed) {
    return [
      { x: 0, z: -82 },
      { x: seed, z: -82 },
      { x: seed, z: 82 },
      { x: 0, z: 0 }
    ];
  }

  const modal = $("#screen-modal");
  function closeModal() {
    modal.classList.add("hidden");
    modalScreen = null;
    state.paused = false;
    keys.clear();
  }
  function openModal(screen) {
    modalScreen = screen;
    state.paused = state.driving;
    const content = $("#modal-content");
    const title = $("#modal-title");
    const subtitle = $("#modal-subtitle");
    if (screen === "garage") {
      title.textContent = "TANKLAR OMBORI";
      subtitle.textContent = "O‘zingizga mos zirhli tankni tanlang.";
      content.innerHTML = `<div class="car-grid">${tankSpecs.map((tank, index) => `<div class="car-option ${index === state.selectedCar ? "selected" : ""} ${tank.unlocked ? "" : "locked"}" data-car="${index}"><span class="car-swatch" style="background:#${tank.color.toString(16).padStart(6,"0")}"></span><span><b>${tank.name}</b><small>${tank.type} · ${tank.speed} KM/S</small></span><span class="select-label">${tank.unlocked ? (index === state.selectedCar ? "TANLANGAN" : "TANLASH") : "YOPIQ"}</span></div>`).join("")}</div>`;
    } else if (screen === "collection") {
      title.textContent = "TANKLAR TO‘PLAMI";
      subtitle.textContent = "Jangovar tanklar safingizni ko‘zdan kechiring.";
      content.innerHTML = `<div class="collection-grid">${tankSpecs.map((tank, index) => `<div class="collection-card ${tank.unlocked ? "" : "locked"}"><span class="car-swatch" style="display:block;background:#${tank.color.toString(16).padStart(6,"0")}"></span><b>${tank.name}</b><small>${tank.unlocked ? `${tank.type} · ${tank.speed} KM/S` : "10-darajada ochiladi"}</small></div>`).join("")}</div>`;
    } else if (screen === "races") {
      title.textContent = "POYGALAR";
      subtitle.textContent = "Tezligingizni sinang va marraga birinchi yetib boring.";
      content.innerHTML = `<div class="race-list"><article class="list-card"><span class="nav-icon">⌁</span><div><b>ASPEN SHAHAR AYLANA YO‘LI</b><small>4 nazorat nuqtasi · Eng yaxshi vaqt: ${state.bestRace ? `${state.bestRace.toFixed(1)} soniya` : "—"}</small></div><button data-start="race-city">BOSHLASH</button></article><article class="list-card"><span class="nav-icon">⌁</span><div><b>SAHRO YO‘LI</b><small>4 nazorat nuqtasi · Tank tezligi ${tankSpecs[state.selectedCar].speed} km/soat</small></div><button data-start="race-desert">BOSHLASH</button></article></div>`;
    } else if (screen === "missions") {
      title.textContent = "TOPSHIRIQLAR";
      subtitle.textContent = "Vodiyning maxsus sinovlarini bajaring.";
      content.innerHTML = `<div class="mission-list"><article class="list-card"><span class="nav-icon">◎</span><div><b>MANZARALI YO‘L</b><small>To‘rtta nazorat nuqtasidan o‘tib, vodiyni kezib chiqing.</small></div><button data-start="mission-scenic">BOSHLASH</button></article><article class="list-card"><span class="nav-icon">◎</span><div><b>UZUN YO‘L</b><small>Shaharni aylanib, maydonga qayting.</small></div><button data-start="mission-long">BOSHLASH</button></article><article class="list-card"><span class="nav-icon">◈</span><div><b>YO‘L MASOFASI</b><small>${(state.distance / 1000).toFixed(1)} km bosib o‘tildi.</small></div></article></div>`;
    } else if (screen === "map") {
      title.textContent = "OLAM XARITASI";
      subtitle.textContent = `${districtAt(state.x, state.z)} hududidasiz. Boradigan joyni tanlang.`;
      content.innerHTML = `<div class="map-art"><span class="map-place forest">QARAG‘AY O‘RMONI</span><span class="map-place city">ASPEN VODIYSI</span><span class="map-place desert">QUYOSHLI SAHRO</span></div><p class="map-hint">TEZKOR KO‘CHISH · Tank eng yaqin yo‘lga olib boriladi.</p><div class="race-list" style="margin-top:13px"><article class="list-card"><div><b>QARAG‘AY O‘RMONI</b><small>O‘rmon oralab o‘tuvchi sokin yo‘llar</small></div><button data-travel="-310,0">BORISH</button></article><article class="list-card"><div><b>QUYOSHLI SAHRO</b><small>Sharqdagi keng yo‘l</small></div><button data-travel="340,0">BORISH</button></article></div>`;
    } else if (screen === "settings") {
      title.textContent = "SOZLAMALAR";
      subtitle.textContent = "Tank boshqaruvi va kamera sozlamalarini moslang.";
      content.innerHTML = `<label class="setting-row"><span>BURILISH TEZLIGI</span><input id="sensitivity-setting" type="range" min=".5" max="1.8" step=".1" value="${state.sensitivity}"></label><label class="setting-row"><span>KAMERA</span><select id="camera-setting"><option value="chase" ${state.cameraMode === "chase" ? "selected" : ""}>Orqa kamera</option><option value="hood" ${state.cameraMode === "hood" ? "selected" : ""}>Old kamera</option></select></label><div class="setting-row"><span>TO‘LIQ EKRAN</span><button class="secondary-button" data-fullscreen="true">YOQISH</button></div><div class="setting-row"><span>NATIJALARNI TOZALASH</span><button class="secondary-button" data-reset-profile="true">TOZALASH</button></div>`;
    } else if (screen === "profile") {
      title.textContent = "JANGCHI PROFILI";
      subtitle.textContent = "Har bir yo‘l sizning hikoyangiz.";
      content.innerHTML = `<div class="profile-stats"><div><b>${String(driverLevel()).padStart(2, "0")}</b><small>DARAJA</small></div><div><b>${(state.distance / 1000).toFixed(1)} KM</b><small>BOSILGAN YO‘L</small></div><div><b>${state.racesWon}</b><small>YUTUQLAR</small></div></div><div class="list-card"><span class="avatar">Z</span><div><b>ZIRHLI JANGCHI</b><small>Vodiyning himoyachisi · ${tankSpecs[state.selectedCar].name}</small></div></div>`;
    } else if (screen === "pause") {
      title.textContent = "O‘YIN TO‘XTATILDI";
      subtitle.textContent = "Tayyor bo‘lsangiz, jangni davom ettiring.";
      content.innerHTML = `<div class="race-list"><article class="list-card"><div><b>JANGNI DAVOM ETTIRISH</b><small>Ochiq maydonga qaytish</small></div><button data-resume="true">DAVOM</button></article><article class="list-card"><div><b>ASOSIY MENYUGA QAYTISH</b><small>Natijalar avtomatik saqlanadi</small></div><button data-main-menu="true">CHIQISH</button></article></div>`;
    }
    modal.classList.remove("hidden");
  }

  document.querySelectorAll("[data-screen]").forEach(button => button.addEventListener("click", () => openModal(button.dataset.screen)));
  document.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", () => setDriving(true)));
  $("#hero-drive").addEventListener("click", () => setDriving(true));
  $("#close-modal").addEventListener("click", closeModal);
  $("#back-menu").addEventListener("click", () => setDriving(false));
  $("#pause-button").addEventListener("click", () => openModal("pause"));
  $("#reset-car").addEventListener("click", () => resetCar());
  modal.addEventListener("click", event => {
    if (event.target === modal) closeModal();
    const car = event.target.closest("[data-car]");
    if (car) {
      const index = Number(car.dataset.car);
      if (!tankSpecs[index].unlocked) return showToast("Bu tank 10-darajada ochiladi.");
      state.selectedCar = index;
      buildTank(index);
      persist();
      openModal("garage");
      showToast(`${tankSpecs[index].name} jangga tayyor.`);
    }
    const start = event.target.closest("[data-start]");
    if (start) {
      const key = start.dataset.start;
      if (key === "race-city") startChallenge("race", "ASPEN SHAHAR AYLANA YO‘LI", routePoints(110));
      if (key === "race-desert") startChallenge("race", "SAHRO YO‘LI", [{ x: 340, z: -220 }, { x: 340, z: -80 }, { x: 340, z: 100 }, { x: 340, z: 220 }]);
      if (key === "mission-scenic") startChallenge("mission", "MANZARALI YO‘L", [{ x: -310, z: 0 }, { x: -350, z: 215 }, { x: 0, z: -82 }, { x: 340, z: 100 }]);
      if (key === "mission-long") startChallenge("mission", "UZUN YO‘L", routePoints(-110));
    }
    const travel = event.target.closest("[data-travel]");
    if (travel) {
      const [x, z] = travel.dataset.travel.split(",").map(Number);
      closeModal();
      setDriving(true);
      teleport(x, z, `${districtAt(x, z)} hududiga yetib keldingiz.`);
    }
    if (event.target.closest("[data-resume]")) closeModal();
    if (event.target.closest("[data-main-menu]")) { closeModal(); setDriving(false); }
    if (event.target.closest("[data-fullscreen]")) {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => showToast("Bu brauzer to‘liq ekranni qo‘llamaydi."));
      else document.exitFullscreen().catch(() => showToast("To‘liq ekrandan chiqib bo‘lmadi."));
    }
    if (event.target.closest("[data-reset-profile]")) {
      if (confirm("Barcha saqlangan natijalar o‘chirilsinmi? Bu amalni qaytarib bo‘lmaydi.")) {
        state.distance = 0; state.racesWon = 0; state.bestRace = 0; persist(); closeModal(); openModal("profile");
      }
    }
  });
  modal.addEventListener("input", event => {
    if (event.target.id === "sensitivity-setting") state.sensitivity = Number(event.target.value);
    try {
      localStorage.setItem("ultimate-drive-settings", JSON.stringify({ sensitivity: state.sensitivity, camera: state.cameraMode }));
    } catch (error) {
      console.warn("O‘yin sozlamalarini saqlab bo‘lmadi.", error);
      showToast("Sozlamalarni bu brauzerda saqlab bo‘lmadi.");
    }
  });
  modal.addEventListener("change", event => {
    if (event.target.id === "camera-setting") {
      state.cameraMode = event.target.value;
      try { localStorage.setItem("ultimate-drive-settings", JSON.stringify({ sensitivity: state.sensitivity, camera: state.cameraMode })); }
      catch (error) { console.warn("Kamera sozlamasini saqlab bo‘lmadi.", error); }
      showToast(`${state.cameraMode === "hood" ? "Old" : "Orqa"} kamera tanlandi.`);
    }
  });

  function resetCar() {
    state.speed = 0;
    state.heading = 0;
    state.challenge = null;
    turretPivot.rotation.y = 0;
    aimActive = false;
    aimedTreeHit = null;
    $("#aim-reticle").style.left = "50%";
    $("#aim-reticle").style.top = "50%";
    checkpointMarker.visible = false;
    $("#mission-status").classList.add("hidden");
    $("#objective-card").innerHTML = "<small>JANG MAYDONI</small><b>Nishonga oling va o‘q uzing.</b><span>Sichqoncha bilan mo‘ljal oling · Daraxtlarni yiqiting</span>";
    carPhysicsBody.quaternion.set(0, 0, 0, 1);
    teleport(0, 0, "Tank Aspen vodiysiga qaytarildi.");
  }
  function finishCheckpoint() {
    if (!state.challenge) return;
    state.targetIndex++;
    const challenge = state.challenge;
    if (state.targetIndex >= challenge.points.length) {
      const seconds = (performance.now() - challenge.started) / 1000;
      if (challenge.mode === "race") {
        state.racesWon++;
        if (!state.bestRace || seconds < state.bestRace) state.bestRace = seconds;
      }
      persist();
      showToast(challenge.mode === "race" ? `MARRA! ${seconds.toFixed(1)} soniya — ajoyib natija.` : "TOPSHIRIQ BAJARILDI — barakalla!");
      state.challenge = null;
      checkpointMarker.visible = false;
      $("#mission-status").classList.add("hidden");
      $("#objective-card").innerHTML = `<small>COMPLETED</small><b>${challenge.title}</b><span>Keep exploring the open world</span>`;
      return;
    }
    showToast(`${state.targetIndex + 1}-nazorat nuqtasi / ${challenge.points.length}`);
    const nextPoint = challenge.points[state.targetIndex];
    checkpointMarker.position.set(nextPoint.x, 4.8, nextPoint.z);
    drawMap();
  }
  function moveTank(dt) {
    const active = state.driving && !state.paused && modal.classList.contains("hidden");
    const forward = active && (keys.has("KeyW") || keys.has("ArrowUp"));
    const reverse = active && (keys.has("KeyS") || keys.has("ArrowDown"));
    const left = active && (keys.has("KeyA") || keys.has("ArrowLeft"));
    const right = active && (keys.has("KeyD") || keys.has("ArrowRight"));
    const maxSpeed = tankSpecs[state.selectedCar].speed / 3.6;
    if (forward) carPhysicsBody.applyLocalForce(new CANNON.Vec3(0, 0, -62000), new CANNON.Vec3(0, 0, 0));
    if (reverse) carPhysicsBody.applyLocalForce(new CANNON.Vec3(0, 0, state.speed > 1 ? 65000 : 38000), new CANNON.Vec3(0, 0, 0));
    const steer = (left ? 1 : 0) - (right ? 1 : 0);
    if (steer) {
      carPhysicsBody.angularVelocity.y = steer * state.sensitivity * .82 * (reverse ? -1 : 1);
    } else {
      carPhysicsBody.angularVelocity.y *= .72;
    }
    const tireGrip = Math.pow(.035, dt);
    const lateralX = Math.cos(state.heading), lateralZ = -Math.sin(state.heading);
    const lateralSpeed = carPhysicsBody.velocity.x * lateralX + carPhysicsBody.velocity.z * lateralZ;
    carPhysicsBody.velocity.x -= lateralX * lateralSpeed * (1 - tireGrip);
    carPhysicsBody.velocity.z -= lateralZ * lateralSpeed * (1 - tireGrip);
    carPhysicsBody.angularVelocity.x = 0;
    carPhysicsBody.angularVelocity.z = 0;
    physics.step(1 / 60, dt, 3);
    const velocity = carPhysicsBody.velocity;
    const headingEuler = new CANNON.Vec3();
    carPhysicsBody.quaternion.toEuler(headingEuler);
    state.heading = headingEuler.y;
    carPhysicsBody.quaternion.setFromEuler(0, state.heading, 0);
    carPhysicsBody.angularVelocity.x = 0;
    carPhysicsBody.angularVelocity.z = 0;
    const forwardX = -Math.sin(state.heading), forwardZ = -Math.cos(state.heading);
    state.speed = velocity.x * forwardX + velocity.z * forwardZ;
    if (Math.abs(state.speed) > maxSpeed) {
      const factor = maxSpeed / Math.abs(state.speed);
      velocity.x *= factor;
      velocity.z *= factor;
      state.speed = Math.sign(state.speed) * maxSpeed;
    }
    if (Math.abs(carPhysicsBody.position.x) > 720 || Math.abs(carPhysicsBody.position.z) > 720) {
      carPhysicsBody.position.x = THREE.MathUtils.clamp(carPhysicsBody.position.x, -720, 720);
      carPhysicsBody.position.z = THREE.MathUtils.clamp(carPhysicsBody.position.z, -720, 720);
      velocity.x *= .25; velocity.z *= .25;
    }
    state.x = carPhysicsBody.position.x;
    state.z = carPhysicsBody.position.z;
    if (active) state.distance += Math.abs(state.speed * dt);
    carRoot.position.set(state.x, carPhysicsBody.position.y - .67, state.z);
    carRoot.quaternion.set(carPhysicsBody.quaternion.x, carPhysicsBody.quaternion.y, carPhysicsBody.quaternion.z, carPhysicsBody.quaternion.w);
    for (const wheel of wheelMeshes) wheel.rotation.x += state.speed * dt / .34;
    $("#speed").textContent = String(Math.round(Math.abs(state.speed) * 3.6)).padStart(3, "0");
    $("#gear-label").textContent = state.speed < -.5 ? "R" : "D";
    $("#district-name").textContent = districtAt(state.x, state.z);
    const rpm = Math.min(12, Math.round(Math.abs(state.speed) / maxSpeed * 12));
    document.querySelectorAll(".rpm-track i").forEach((bar, i) => bar.style.opacity = i < rpm ? "1" : ".42");
    if (state.challenge) {
      const target = state.challenge.points[state.targetIndex];
      const distance = Math.hypot(target.x - state.x, target.z - state.z);
      $("#mission-status").textContent = `${state.challenge.title}  ·  CHECKPOINT ${state.targetIndex + 1}/${state.challenge.points.length}  ·  ${Math.round(distance)} M`;
      $("#objective-card").innerHTML = `<small>${state.challenge.mode === "race" ? "POYGA DAVOM ETMOQDA" : "FAOL TOPSHIRIQ"}</small><b>${state.challenge.title}</b><span>${state.targetIndex + 1}-nazorat nuqtasi · ${Math.round(distance)} m</span>`;
      if (distance < 13) finishCheckpoint();
    }
    if (performance.now() - state.lastToast > 12000) {
      persist();
      state.lastToast = performance.now();
    }
  }

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), .045);
    moveTank(dt);
    updateProjectiles(dt);
    updateTrees(dt);
    if (state.driving && state.cameraMode === "hood") {
      const forwardX = -Math.sin(state.heading), forwardZ = -Math.cos(state.heading);
      camera.position.set(state.x + forwardX * 3.2, 3.1, state.z + forwardZ * 3.2);
      camera.lookAt(state.x + forwardX * 28, 1.5, state.z + forwardZ * 28);
    } else if (state.driving) {
      const distance = 12 + Math.min(Math.abs(state.speed) * .12, 8);
      const target = new THREE.Vector3(state.x + Math.sin(state.heading) * distance, 6 + distance * .24 + cameraRecoil, state.z + Math.cos(state.heading) * distance);
      camera.position.lerp(target, 1 - Math.pow(.015, dt));
      camera.lookAt(state.x, 1.1, state.z);
    } else {
      const t = performance.now() * .00006;
      camera.position.lerp(new THREE.Vector3(3 + Math.sin(t) * 1.5, 6.8, 15.5 + Math.cos(t) * 1.3), .018);
      camera.lookAt(-4, .7, 0);
      carRoot.rotation.y = Math.sin(performance.now() * .00017) * .025;
    }
    updateTurretAim();
    if (state.driving) drawMap();
    renderer.render(scene, camera);
  }
  camera.position.set(3, 6.8, 15.5);
  camera.lookAt(-4, .7, 0);
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  }
  addEventListener("resize", resize);
  renderer.domElement.addEventListener("pointermove", event => {
    const bounds = renderer.domElement.getBoundingClientRect();
    aimPointer.set(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1
    );
    aimActive = true;
    const reticle = $("#aim-reticle");
    reticle.style.left = `${event.clientX}px`;
    reticle.style.top = `${event.clientY}px`;
  });
  renderer.domElement.addEventListener("pointerdown", event => {
    if (event.button === 0) fireTank();
  });
  $("#fire-button").addEventListener("click", fireTank);
  addEventListener("keydown", event => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
    if (event.code === "Escape") {
      if (!modal.classList.contains("hidden")) closeModal();
      else if (state.driving) openModal("pause");
      else openModal("settings");
    }
    if ((event.code === "KeyR") && state.driving) resetCar();
    if (event.code === "Space") {
      if (!event.repeat) fireTank();
      return;
    }
    keys.add(event.code);
  });
  addEventListener("keyup", event => keys.delete(event.code));
  addEventListener("blur", () => keys.clear());
  document.querySelectorAll("[data-drive-key]").forEach(control => {
    const key = control.dataset.driveKey;
    control.addEventListener("pointerdown", event => {
      event.preventDefault();
      keys.add(key);
      control.setPointerCapture(event.pointerId);
    });
    const release = event => {
      event.preventDefault();
      keys.delete(key);
    };
    control.addEventListener("pointerup", release);
    control.addEventListener("pointercancel", release);
    control.addEventListener("lostpointercapture", release);
    control.addEventListener("contextmenu", event => event.preventDefault());
  });
  drawMap();
  animate();
})();