import * as THREE from 'three';

// Generates rich procedural Brazilian asphalt tarmac with painted test track, drift pad,
// crosswalks, roundabout, parking bays & realistic grain!
function createAsphaltTexture() {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Base warm-grey weathered asphalt
  ctx.fillStyle = '#31353c';
  ctx.fillRect(0, 0, size, size);

  // Subtle multi-tone aggregate speckle
  for (let i = 0; i < 65000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const shade = 40 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Helper: map world coords [-130, 130] -> canvas [0, 2048]
  const toC = (w) => ((w + 130) / 260) * size;
  const toS = (w) => (w / 260) * size;

  // Darker paved outer oval track ring
  ctx.strokeStyle = '#252930';
  ctx.lineWidth = toS(18);
  ctx.beginPath();
  ctx.roundRect(toC(-92), toC(-92), toS(184), toS(184), toS(46));
  ctx.stroke();

  // Crisp yellow double center line around the oval road
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = toS(0.55);
  ctx.setLineDash([toS(4.5), toS(3.5)]);
  ctx.beginPath();
  ctx.roundRect(toC(-92), toC(-92), toS(184), toS(184), toS(46));
  ctx.stroke();
  ctx.setLineDash([]);

  // White edge lines on oval track
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.72)';
  ctx.lineWidth = toS(0.45);
  ctx.beginPath();
  ctx.roundRect(toC(-100), toC(-100), toS(200), toS(200), toS(52));
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(toC(-84), toC(-84), toS(168), toS(168), toS(40));
  ctx.stroke();

  // Central Drift Skidpad Circles (centered at X=0, Z=18)
  const padX = toC(0);
  const padZ = toC(18);
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.35)';
  ctx.lineWidth = toS(0.5);
  for (const r of [12, 22, 32]) {
    ctx.beginPath();
    ctx.arc(padX, padZ, toS(r), 0, Math.PI * 2);
    ctx.stroke();
  }
  // Subtle rubber tire marks on drift ring
  ctx.strokeStyle = 'rgba(15, 17, 20, 0.28)';
  ctx.lineWidth = toS(2.2);
  ctx.beginPath();
  ctx.arc(padX, padZ, toS(17), 0.3, Math.PI * 1.75);
  ctx.stroke();

  // Straight central drag / runway strip (X=0, Z=-80..+70)
  ctx.fillStyle = '#272b32';
  ctx.fillRect(toC(-7), toC(-80), toS(14), toS(65));
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = toS(0.45);
  ctx.setLineDash([toS(3), toS(3)]);
  ctx.beginPath();
  ctx.moveTo(toC(0), toC(-78));
  ctx.lineTo(toC(0), toC(-16));
  ctx.stroke();
  ctx.setLineDash([]);

  // Painted Parking Challenge Bays (West side X = -42..-26, Z = -20..+16)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = toS(0.32);
  for (let i = 0; i < 6; i++) {
    const pz = -18 + i * 5.2;
    ctx.strokeRect(toC(-44), toC(pz), toS(6.5), toS(3.4));
  }

  // Painted Crosswalk near spawn
  ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(toC(-5.5 + i * 2.0), toC(-26), toS(1.0), toS(3.8));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

export class PlaygroundWorld {
  constructor(scene) {
    this.scene = scene;

    // Heightfield features (ramps & speed bumps)
    this.ramps = [];
    this.bumps = [];

    // Static AABB / cylinder colliders
    this.colliders = [];

    // Dynamic physics props (traffic cones & soccer ball!)
    this.cones = [];
    this.ball = null;
    this.goalCenter = new THREE.Vector3(0, 0, 56);
    this.goalsScored = 0;
    this.conesKnocked = 0;

    // Street lamp lights (illuminated at sunset & night)
    this.lampLights = [];
    this.lampBulbs = [];

    // Lighting rig references
    this.sun = null;
    this.hemi = null;
    this.fill = null;

    this._buildLighting();
    this._buildGround();
    this._buildRampsAndBumps();
    this._buildEnvironmentProps();
    this._buildDynamicCones();
    this._buildSoccerBallAndGoal();

    this.setTimeOfDay('day');
  }

  _buildLighting() {
    this.hemi = new THREE.HemisphereLight(0xdbeafe, 0x3b4048, 0.9);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff6e5, 2.4);
    this.sun.position.set(-48, 66, -38);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const d = 68;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.camera.near = 5;
    this.sun.shadow.camera.far = 210;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);

    this.fill = new THREE.DirectionalLight(0xbfd8ff, 0.55);
    this.fill.position.set(42, 26, 44);
    this.scene.add(this.fill);
  }

  setTimeOfDay(mode) {
    if (mode === 'day') {
      this.scene.background = new THREE.Color(0xb8d4f2);
      this.scene.fog = new THREE.FogExp2(0xc4daf2, 0.0036);
      this.sun.color.setHex(0xfff7ea);
      this.sun.intensity = 2.45;
      this.sun.position.set(-48, 68, -38);
      this.hemi.color.setHex(0xdbeafe);
      this.hemi.groundColor.setHex(0x3f444c);
      this.hemi.intensity = 0.95;
      this.fill.intensity = 0.55;
      this._setLamps(0.0);
    } else if (mode === 'sunset') {
      this.scene.background = new THREE.Color(0xd98a5b);
      this.scene.fog = new THREE.FogExp2(0xc87a56, 0.0048);
      this.sun.color.setHex(0xff944d);
      this.sun.intensity = 2.2;
      this.sun.position.set(-85, 22, 52);
      this.hemi.color.setHex(0xffc99e);
      this.hemi.groundColor.setHex(0x2d2430);
      this.hemi.intensity = 0.72;
      this.fill.intensity = 0.35;
      this._setLamps(1.2);
    } else {
      // Night mode — headlights & street lamps shine!
      this.scene.background = new THREE.Color(0x090d16);
      this.scene.fog = new THREE.FogExp2(0x0a0f1c, 0.0068);
      this.sun.color.setHex(0x7ca2d6);
      this.sun.intensity = 0.35;
      this.sun.position.set(35, 58, -45);
      this.hemi.color.setHex(0x22304a);
      this.hemi.groundColor.setHex(0x0b0e14);
      this.hemi.intensity = 0.42;
      this.fill.intensity = 0.12;
      this._setLamps(2.4);
    }
  }

  _setLamps(strength) {
    for (const l of this.lampLights) {
      l.intensity = strength * 14;
      l.visible = strength > 0.01;
    }
    for (const b of this.lampBulbs) {
      b.material.emissiveIntensity = strength > 0.01 ? 3.5 : 0.05;
    }
  }

  _buildGround() {
    const tex = createAsphaltTexture();
    const groundGeo = new THREE.PlaneGeometry(260, 260);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.86,
      metalness: 0.04,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Outer green grassy border ring & distant low-poly hills
    const grassGeo = new THREE.RingGeometry(130, 340, 48);
    grassGeo.rotateX(-Math.PI / 2);
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x3b5936, roughness: 0.96 });
    const grass = new THREE.Mesh(grassGeo, grassMat);
    grass.position.y = -0.05;
    this.scene.add(grass);

    // Concrete perimeter guardrails around the 260x260 plaza
    const railMat = new THREE.MeshStandardMaterial({ color: 0x8c939e, roughness: 0.82 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.65 });
    for (const side of [-125, 125]) {
      const barH = new THREE.Mesh(new THREE.BoxGeometry(252, 0.85, 0.65), railMat);
      barH.position.set(0, 0.42, side);
      barH.receiveShadow = true;
      barH.castShadow = true;
      this.scene.add(barH);

      const barV = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.85, 252), railMat);
      barV.position.set(side, 0.42, 0);
      barV.receiveShadow = true;
      barV.castShadow = true;
      this.scene.add(barV);
    }
    // Corner red-white apex kerbs along the oval
    for (const [cx, cz] of [[-78, -78], [78, -78], [-78, 78], [78, 78]]) {
      const kerb = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 0.35, 16), stripeMat);
      kerb.position.set(cx, 0.17, cz);
      kerb.receiveShadow = true;
      this.scene.add(kerb);
    }
  }

  _buildRampsAndBumps() {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x646b75, roughness: 0.78 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.52 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.7 });

    // Helper: create a driveable launch ramp aligned along +Z (or -Z)
    const addLaunchRamp = (cx, cz, width, length, height, dirZ = 1) => {
      // Wedge mesh
      const shape = new THREE.Shape();
      if (dirZ > 0) {
        shape.moveTo(-length / 2, 0);
        shape.lineTo(length / 2, 0);
        shape.lineTo(length / 2, height);
        shape.closePath();
      } else {
        shape.moveTo(-length / 2, 0);
        shape.lineTo(length / 2, 0);
        shape.lineTo(-length / 2, height);
        shape.closePath();
      }
      const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
      // Extrude builds in XY with depth along Z -> rotate so shape X maps to world Z, shape Y to world Y, depth to world X!
      geo.translate(0, 0, -width / 2);
      geo.rotateY(-Math.PI / 2);

      const mesh = new THREE.Mesh(geo, concreteMat);
      mesh.position.set(cx, 0, cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Yellow safety lip stripe on top edge
      const lip = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.12, 0.35), yellowMat);
      lip.position.set(cx, height - 0.06, cz + dirZ * (length / 2 - 0.18));
      this.scene.add(lip);

      this.ramps.push({ cx, cz, halfW: width / 2, halfL: length / 2, height, dirZ, type: 'wedge' });
    };

    // Helper: driveable tabletop bridge ramp (up-slope -> flat deck -> down-slope along Z!)
    const addTabletop = (cx, cz, width, slopeL, flatL, height) => {
      const totalL = slopeL * 2 + flatL;
      const shape = new THREE.Shape();
      shape.moveTo(-totalL / 2, 0);
      shape.lineTo(totalL / 2, 0);
      shape.lineTo(flatL / 2, height);
      shape.lineTo(-flatL / 2, height);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
      geo.translate(0, 0, -width / 2);
      geo.rotateY(-Math.PI / 2);

      const mesh = new THREE.Mesh(geo, concreteMat);
      mesh.position.set(cx, 0, cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Side yellow safety curbs
      for (const sx of [-width / 2 + 0.15, width / 2 - 0.15]) {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, flatL), yellowMat);
        curb.position.set(cx + sx, height + 0.08, cz);
        this.scene.add(curb);
      }

      this.ramps.push({ cx, cz, halfW: width / 2, halfL: totalL / 2, flatHalf: flatL / 2, slopeL, height, type: 'table' });
    };

    // 2 Fun Launch Ramps on the East Stunt Plaza (facing +Z and -Z)
    addLaunchRamp(30, -10, 6.2, 11.0, 2.35, 1);
    addLaunchRamp(44, 18, 6.2, 12.0, 2.75, -1);

    // 1 Tabletop Jump Bridge on the South-East straight
    addTabletop(68, 0, 6.8, 7.5, 9.0, 1.85);

    // 3 Iconic Brazilian Yellow-and-Black Speed Bumps (Lombadas!) near the front runway
    const bumpW = 12.5;
    const bumpL = 1.9;
    const bumpH = 0.22;
    const segs = 10;
    const sw = bumpW / segs;
    // Rotate half-cylinder FIRST so cylinder axis maps to X (road width) and arch bulges along +Y,
    // THEN squash world Y down to bumpH (22 cm) so segments sit flush edge-to-edge with zero gaps!
    const bumpSegGeo = new THREE.CylinderGeometry(bumpL / 2, bumpL / 2, sw, 16, 1, false, 0, Math.PI);
    bumpSegGeo.rotateZ(Math.PI / 2);
    bumpSegGeo.scale(1, bumpH / (bumpL / 2), 1);

    for (const bz of [-42, -52, -62]) {
      const grp = new THREE.Group();
      for (let i = 0; i < segs; i++) {
        const m = new THREE.Mesh(bumpSegGeo, i % 2 === 0 ? yellowMat : blackMat);
        m.position.set(-bumpW / 2 + sw * (i + 0.5), 0, 0);
        m.receiveShadow = true;
        m.castShadow = true;
        grp.add(m);
      }
      grp.position.set(0, 0, bz);
      this.scene.add(grp);
      this.bumps.push({ cx: 0, cz: bz, halfW: bumpW / 2, halfL: bumpL / 2, height: bumpH });
    }
  }

  _buildEnvironmentProps() {
    // 1. Dark Corrugated Steel Garage / Hangar (homage to the original reference photo's dark steel gate!)
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x22262e, metalness: 0.45, roughness: 0.52 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b414c, metalness: 0.5, roughness: 0.48 });
    const garage = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(18, 6.2, 12), steelMat);
    body.position.set(0, 3.1, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    garage.add(body);

    // Corrugated ribs on front wall
    for (let i = -8; i <= 8; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.28, 6.0, 0.25), steelMat);
      rib.position.set(i * 1.0, 3.0, 6.1);
      garage.add(rib);
    }
    const gRoof = new THREE.Mesh(new THREE.BoxGeometry(19.2, 0.45, 13.2), roofMat);
    gRoof.position.set(0, 6.35, 0);
    gRoof.castShadow = true;
    garage.add(gRoof);

    // Warm glowing "OFICINA UNO" sign stripe
    const signMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: 0x991b1b,
      emissiveIntensity: 0.6,
      roughness: 0.35,
    });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.9, 0.25), signMat);
    sign.position.set(0, 5.2, 6.25);
    garage.add(sign);

    garage.position.set(-22, 0, -48);
    this.scene.add(garage);
    this.colliders.push({ type: 'box', minX: -31.4, maxX: -12.6, minZ: -54.5, maxZ: -41.5 });

    // 2. Stylized Brazilian Trees around outer edge of playground
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.95 });
    const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x2f6b35, roughness: 0.85 });
    const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x3f8241, roughness: 0.85 });

    const treeCoords = [
      [-54, -46], [-58, -18], [-56, 26], [-52, 54], [-18, 76], [24, 78],
      [62, 66], [84, 34], [84, -36], [56, -68], [22, -74], [-42, -76],
      [-108, -40], [-108, 40], [108, -40], [108, 40], [0, -110], [0, 110],
    ];
    for (let i = 0; i < treeCoords.length; i++) {
      const [tx, tz] = treeCoords[i];
      const t = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 3.2, 8), trunkMat);
      trunk.position.y = 1.6;
      trunk.castShadow = true;
      t.add(trunk);

      const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(2.4 + (i % 3) * 0.45, 1), i % 2 === 0 ? leafMat1 : leafMat2);
      crown.position.y = 4.3;
      crown.scale.y = 0.85;
      crown.castShadow = true;
      t.add(crown);

      t.position.set(tx, 0, tz);
      this.scene.add(t);
      this.colliders.push({ type: 'cyl', x: tx, z: tz, r: 0.75 });
    }

    // 3. Street Lamp Posts around the plaza (automatically glow warm amber at Sunset & Night!)
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x454c57, metalness: 0.65, roughness: 0.4 });
    const lampCoords = [
      [-14, -22], [14, -22], [-28, 18], [28, 18], [-18, 52], [18, 52],
    ];
    for (const [lx, lz] of lampCoords) {
      const post = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 7.6, 10), poleMat);
      pole.position.y = 3.8;
      pole.castShadow = true;
      post.add(pole);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.14), poleMat);
      arm.position.set(lx > 0 ? -0.65 : 0.65, 7.5, 0);
      post.add(arm);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xffefc2,
        emissive: 0xffb347,
        emissiveIntensity: 0.05,
        roughness: 0.2,
      });
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.28), bulbMat);
      bulb.position.set(lx > 0 ? -1.25 : 1.25, 7.36, 0);
      post.add(bulb);
      this.lampBulbs.push(bulb);

      const pl = new THREE.PointLight(0xffb85c, 0, 30, 1.5);
      pl.position.set(lx + (lx > 0 ? -1.25 : 1.25), 7.0, lz);
      pl.visible = false;
      this.scene.add(pl);
      this.lampLights.push(pl);

      post.position.set(lx, 0, lz);
      this.scene.add(post);
      this.colliders.push({ type: 'cyl', x: lx, z: lz, r: 0.35 });
    }
  }

  _buildDynamicCones() {
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.48 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.78 });

    // 18 Cones: slalom line along West runway + drift pad ring!
    const coords = [];
    // 8 slalom cones along X = -18, Z = -12 .. +37
    for (let i = 0; i < 8; i++) coords.push([-18, -12 + i * 7.0]);
    // 10 cones around outer drift circle (center 0, 18, radius 12)
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      coords.push([Math.cos(a) * 12, 18 + Math.sin(a) * 12]);
    }

    for (const [cx, cz] of coords) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.46), baseMat);
      base.position.y = 0.03;
      base.castShadow = true;
      g.add(base);

      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.70, 14), orangeMat);
      cone.position.y = 0.41;
      cone.castShadow = true;
      g.add(cone);

      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.122, 0.16, 14), whiteMat);
      stripe.position.y = 0.46;
      g.add(stripe);

      g.position.set(cx, 0, cz);
      this.scene.add(g);

      this.cones.push({
        mesh: g,
        homeX: cx,
        homeZ: cz,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        rz: 0,
        vrx: 0,
        vrz: 0,
        knocked: false,
      });
    }
  }

  _buildSoccerBallAndGoal() {
    // Classic oversized playground soccer ball you can dribble & punt with the Uno!
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#181a1f';
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 8; col++) {
        if ((row + col) % 2 === 0) {
          ctx.beginPath();
          ctx.arc(col * 64 + 32, row * 64 + 32, 20, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    const ballTex = new THREE.CanvasTexture(canvas);
    ballTex.colorSpace = THREE.SRGBColorSpace;

    const r = 1.05;
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(r, 28, 20),
      new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.42 })
    );
    ballMesh.castShadow = true;
    ballMesh.receiveShadow = true;
    ballMesh.position.set(0, r, 18);
    this.scene.add(ballMesh);

    this.ball = {
      mesh: ballMesh,
      r,
      vx: 0,
      vy: 0,
      vz: 0,
      scoredCooldown: 0,
    };

    // Mini Soccer Goal at North end of plaza (X=0, Z=56)
    const postMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.25 });
    const netMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, wireframe: true, transparent: true, opacity: 0.35 });
    const goal = new THREE.Group();
    const gw = 10.5;
    const gh = 4.4;
    const gd = 3.2;

    for (const sx of [-gw / 2, gw / 2]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, gh, 12), postMat);
      p.position.set(sx, gh / 2, 0);
      p.castShadow = true;
      goal.add(p);
      this.colliders.push({ type: 'cyl', x: sx, z: 56, r: 0.35 });
    }
    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, gw + 0.28, 12), postMat);
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.set(0, gh, 0);
    crossbar.castShadow = true;
    goal.add(crossbar);

    const net = new THREE.Mesh(new THREE.BoxGeometry(gw, gh, gd, 8, 4, 3), netMat);
    net.position.set(0, gh / 2, gd / 2);
    goal.add(net);

    goal.position.copy(this.goalCenter);
    this.scene.add(goal);
  }

  getGroundHeight(x, z) {
    let h = 0;

    // Evaluate launch ramps & tabletop bridge
    for (const r of this.ramps) {
      if (Math.abs(x - r.cx) <= r.halfW && Math.abs(z - r.cz) <= r.halfL) {
        if (r.type === 'wedge') {
          const t = r.dirZ > 0
            ? (z - (r.cz - r.halfL)) / (r.halfL * 2)
            : ((r.cz + r.halfL) - z) / (r.halfL * 2);
          h = Math.max(h, Math.max(0, Math.min(1, t)) * r.height);
        } else if (r.type === 'table') {
          const dz = Math.abs(z - r.cz);
          if (dz <= r.flatHalf) {
            h = Math.max(h, r.height);
          } else {
            const t = 1 - (dz - r.flatHalf) / r.slopeL;
            h = Math.max(h, Math.max(0, Math.min(1, t)) * r.height);
          }
        }
      }
    }

    // Evaluate Brazilian speed bumps (smooth cosine hump)
    for (const b of this.bumps) {
      if (Math.abs(x - b.cx) <= b.halfW && Math.abs(z - b.cz) <= b.halfL) {
        const u = (z - b.cz) / b.halfL;
        h = Math.max(h, b.height * Math.cos(u * Math.PI * 0.5));
      }
    }

    return h;
  }

  getGroundNormal(x, z) {
    const eps = 0.35;
    const hL = this.getGroundHeight(x - eps, z);
    const hR = this.getGroundHeight(x + eps, z);
    const hD = this.getGroundHeight(x, z - eps);
    const hU = this.getGroundHeight(x, z + eps);
    return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
  }

  resolveStaticCollisions(carPos, carRadius) {
    let hit = false;
    for (const c of this.colliders) {
      if (c.type === 'cyl') {
        const dx = carPos.x - c.x;
        const dz = carPos.z - c.z;
        const dist = Math.hypot(dx, dz);
        const minDist = carRadius + c.r;
        if (dist < minDist && dist > 0.001) {
          const push = (minDist - dist) / dist;
          carPos.x += dx * push;
          carPos.z += dz * push;
          hit = true;
        }
      } else if (c.type === 'box') {
        const cx = Math.max(c.minX, Math.min(carPos.x, c.maxX));
        const cz = Math.max(c.minZ, Math.min(carPos.z, c.maxZ));
        const dx = carPos.x - cx;
        const dz = carPos.z - cz;
        const dist = Math.hypot(dx, dz);
        if (dist < carRadius) {
          if (dist > 0.001) {
            const push = (carRadius - dist) / dist;
            carPos.x += dx * push;
            carPos.z += dz * push;
          } else {
            carPos.z = c.maxZ + carRadius;
          }
          hit = true;
        }
      }
    }
    return hit;
  }

  updateProps(dt, car, onEvent) {
    const carPos = car.pos;
    const carSpeed = Math.abs(car.speed);
    const carFwdX = Math.sin(car.heading) * car.speed;
    const carFwdZ = Math.cos(car.heading) * car.speed;

    // 1. Update Knockable Cones
    for (const c of this.cones) {
      const dx = c.mesh.position.x - carPos.x;
      const dz = c.mesh.position.z - carPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.55 && Math.abs(c.mesh.position.y - carPos.y) < 1.3) {
        const nx = dx / Math.max(0.01, dist);
        const nz = dz / Math.max(0.01, dist);
        const kick = Math.max(4.5, carSpeed * 1.15);
        c.vx = nx * kick + carFwdX * 0.45;
        c.vz = nz * kick + carFwdZ * 0.45;
        c.vy = Math.min(7.5, 2.2 + carSpeed * 0.25);
        c.vrx = (Math.random() - 0.5) * 14;
        c.vrz = (Math.random() - 0.5) * 14;
        if (!c.knocked) {
          c.knocked = true;
          this.conesKnocked++;
          car.audio.playBump(0.35);
          if (onEvent) onEvent('cone', this.conesKnocked);
        }
      }

      if (c.knocked || Math.abs(c.vx) > 0.01 || Math.abs(c.vz) > 0.01 || c.mesh.position.y > 0.01) {
        c.vy -= 18.0 * dt;
        c.mesh.position.x += c.vx * dt;
        c.mesh.position.y += c.vy * dt;
        c.mesh.position.z += c.vz * dt;
        c.rx += c.vrx * dt;
        c.rz += c.vrz * dt;

        const gy = this.getGroundHeight(c.mesh.position.x, c.mesh.position.z);
        if (c.mesh.position.y <= gy + 0.14) {
          c.mesh.position.y = gy + 0.14;
          c.vy *= -0.35;
          if (Math.abs(c.vy) < 0.6) c.vy = 0;
          c.vx *= Math.max(0, 1 - 4.5 * dt);
          c.vz *= Math.max(0, 1 - 4.5 * dt);
          c.vrx *= Math.max(0, 1 - 5.5 * dt);
          c.vrz *= Math.max(0, 1 - 5.5 * dt);
        }
        c.mesh.rotation.set(c.rx, 0, c.rz);
      }
    }

    // 2. Update Giant Soccer Ball + Goal Detection!
    const b = this.ball;
    if (b) {
      if (b.scoredCooldown > 0) b.scoredCooldown -= dt;

      const dx = b.mesh.position.x - carPos.x;
      const dz = b.mesh.position.z - carPos.z;
      const dist = Math.hypot(dx, dz);
      const minD = 1.65 + b.r;
      if (dist < minD && Math.abs(b.mesh.position.y - (carPos.y + 0.7)) < 1.6) {
        const nx = dx / Math.max(0.01, dist);
        const nz = dz / Math.max(0.01, dist);
        b.mesh.position.x = carPos.x + nx * minD;
        b.mesh.position.z = carPos.z + nz * minD;
        const kick = Math.max(5.5, carSpeed * 1.45);
        b.vx = nx * kick + carFwdX * 0.5;
        b.vz = nz * kick + carFwdZ * 0.5;
        b.vy = Math.min(9.5, 1.8 + carSpeed * 0.28);
        car.audio.playBump(0.55);
      }

      b.vy -= 18.0 * dt;
      b.mesh.position.x += b.vx * dt;
      b.mesh.position.y += b.vy * dt;
      b.mesh.position.z += b.vz * dt;

      // Roll ball realistically
      b.mesh.rotation.x += (b.vz * dt) / b.r;
      b.mesh.rotation.z -= (b.vx * dt) / b.r;

      const gy = this.getGroundHeight(b.mesh.position.x, b.mesh.position.z);
      if (b.mesh.position.y < gy + b.r) {
        b.mesh.position.y = gy + b.r;
        b.vy *= -0.58;
        if (Math.abs(b.vy) < 0.5) b.vy = 0;
        b.vx *= Math.max(0, 1 - 0.85 * dt);
        b.vz *= Math.max(0, 1 - 0.85 * dt);
      }

      // Arena bounds for ball
      const lim = 120;
      if (Math.abs(b.mesh.position.x) > lim) {
        b.mesh.position.x = Math.sign(b.mesh.position.x) * lim;
        b.vx *= -0.7;
      }
      if (Math.abs(b.mesh.position.z) > lim) {
        b.mesh.position.z = Math.sign(b.mesh.position.z) * lim;
        b.vz *= -0.7;
      }

      // Check GOLAZO inside mini soccer goal (X in [-5, 5], Z in [56.2, 59.5])!
      if (
        b.scoredCooldown <= 0 &&
        Math.abs(b.mesh.position.x) < 4.9 &&
        b.mesh.position.z > 56.2 &&
        b.mesh.position.z < 59.8 &&
        b.mesh.position.y < 4.4
      ) {
        this.goalsScored++;
        b.scoredCooldown = 3.0;
        b.mesh.position.set(0, b.r + 3.0, 18);
        b.vx = 0;
        b.vy = 0;
        b.vz = 0;
        if (onEvent) onEvent('goal', this.goalsScored);
      }
    }
  }

  resetProps() {
    this.conesKnocked = 0;
    for (const c of this.cones) {
      c.mesh.position.set(c.homeX, 0, c.homeZ);
      c.mesh.rotation.set(0, 0, 0);
      c.vx = c.vy = c.vz = c.rx = c.rz = c.vrx = c.vrz = 0;
      c.knocked = false;
    }
    if (this.ball) {
      this.ball.mesh.position.set(0, this.ball.r, 18);
      this.ball.vx = this.ball.vy = this.ball.vz = 0;
    }
  }
}
