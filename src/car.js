import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { InDashCluster } from './dashCluster.js';

// Generates a crisp tileable OEM pebble-grain micro-bump canvas texture for the Uno Way black plastics
function createPlasticGrainTexture(size = 256, contrast = 28, repeat = 22) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 128 + (Math.random() - 0.5) * contrast * 2;
    d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, v));
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

function createFabricWeaveTexture(size = 128, repeat = 16) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const bright = ((x + y) / 2) % 2 === 0;
      const shade = bright ? 156 : 104;
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

// Ensures procedural Blender meshes without baked UVs still receive uniform micro-noise / fabric bump maps
function ensureBoxUVs(geometry) {
  if (!geometry || geometry.attributes.uv || !geometry.attributes.position) return;
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    if (ax >= ay && ax >= az) {
      uvs[i * 2] = pz;
      uvs[i * 2 + 1] = py;
    } else if (ay >= ax && ay >= az) {
      uvs[i * 2] = px;
      uvs[i * 2 + 1] = pz;
    } else {
      uvs[i * 2] = px;
      uvs[i * 2 + 1] = py;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

export class FiatUnoCar {
  constructor(scene, world, audio) {
    this.scene = scene;
    this.world = world;
    this.audio = audio;

    // Root physics container: position on road + heading (rotation.y)
    this.root = new THREE.Group();
    this.root.name = 'Uno_Physics_Root';
    scene.add(this.root);

    // Suspension tilt & bounce sub-group holding the visual GLB car body
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.name = 'Uno_Suspension_Body';
    this.root.add(this.bodyGroup);

    // Vehicle Physics State
    this.pos = new THREE.Vector3(0, 0, -14);
    this.vel = new THREE.Vector3(0, 0, 0);
    this.heading = 0;          // 0 = facing +Z
    this.speed = 0;            // forward speed (m/s)
    this.lateralSpeed = 0;     // sideways drift velocity (m/s)
    this.steeringWheel = 0;    // normalized steering wheel position [-1..+1], where ±1 = 2 full turns (±720°)
    this.steerAngle = 0;       // current front wheel angle (rad)
    this.wheelSpin = 0;        // cumulative wheel spin (rad)
    this.vy = 0;               // vertical air velocity (m/s)
    this.grounded = true;
    this.airTime = 0;

    // Suspension spring-damper state
    this.suspY = 0;
    this.suspVelY = 0;
    this.pitch = 0;
    this.roll = 0;
    this.slopePitch = 0;
    this.slopeRoll = 0;

    // Engine, Clutch & Gearbox telemetry (5-speed Manual with real Clutch & Stalling!)
    this.rpm = 850;
    this.engineRunning = true;
    this.crankingTimer = 0;       // > 0 while starter motor is cranking!
    this.clutchPedal = 0;         // 0 = fully engaged (foot off), 1 = fully depressed (disengaged)
    this.stallGraceTimer = 0;     // brief bogging/shudder time before engine dies
    this.transmission = 'manual'; // 'manual' | 'auto'
    this.gearIndex = 0;           // Start safely in Neutral (or Gear 1) -> Neutral lets you clutch-in & shift to 1st without insta-stalling!
    this.gear = 'N';
    this.shiftCooldown = 0;
    this.shiftLight = false;
    this.revLimiterPhase = 0;
    this.lightsOn = true;
    this.drifting = false;

    // Rigged model references populated on GLB load
    this.wheels = [];
    this.steeringWheelPivot = null;
    this.dashCluster = null;
    this.matHalogen = null;
    this.matTaillightRed = null;
    this.matTaillightClear = null;
    this.matGlassWindow = null;
    this.headlightSpots = [];
    this.loaded = false;

    // Skid mark trail pool
    this.skidMeshes = [];
    this.skidIndex = 0;
    this.skidTimer = 0;
    this._initSkidPool();
  }

  _initSkidPool() {
    const geo = new THREE.PlaneGeometry(0.22, 0.72);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0b0c0e,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (let i = 0; i < 220; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.scene.add(m);
      this.skidMeshes.push(m);
    }
  }

  _dropSkidMark(localX, localZ) {
    const wp = new THREE.Vector3(localX, 0.015, localZ);
    wp.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.heading).add(this.pos);
    wp.y = this.world.getGroundHeight(wp.x, wp.z) + 0.025;
    const m = this.skidMeshes[this.skidIndex];
    this.skidIndex = (this.skidIndex + 1) % this.skidMeshes.length;
    m.position.copy(wp);
    m.rotation.set(0, this.heading, 0);
    m.visible = true;
  }

  load(onProgress) {
    return new Promise((resolve, reject) => {
      const loader = new GLTFLoader();
      loader.load(
        '/models/fiat_uno_way.glb',
        (gltf) => {
          const model = gltf.scene;
          this._upgradeMaterials(model);
          this._rigWheelsAndCockpit(model);
          this._mountLiveDashCluster(model);
          this._attachDynamicHeadlights();

          this.bodyGroup.add(model);
          this.loaded = true;
          this.reset();
          resolve(this);
        },
        (evt) => {
          if (onProgress && evt.total > 0) {
            onProgress(evt.loaded / evt.total);
          }
        },
        reject
      );
    });
  }

  _upgradeMaterials(model) {
    const grainTex = createPlasticGrainTexture(256, 26, 22);
    const fineGrainTex = createPlasticGrainTexture(256, 18, 26);
    const fabricTex = createFabricWeaveTexture(128, 16);

    model.traverse((node) => {
      if (!node.isMesh) return;
      ensureBoxUVs(node.geometry);
      node.castShadow = true;
      node.receiveShadow = true;

      const mats = Array.isArray(node.material) ? node.material : [node.material];
      const upgraded = mats.map((m) => {
        if (!m) return m;
        const name = m.name || '';

        if (name.startsWith('Mat_Paint_Silver')) {
          return new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0x9aa4b2),
            metalness: 0.42,
            roughness: 0.20,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.35,
          });
        }
        if (name.startsWith('Mat_Plastic_Cladding')) {
          return new THREE.MeshStandardMaterial({
            name,
            color: new THREE.Color(0x26292e),
            metalness: 0.0,
            roughness: 0.78,
            bumpMap: grainTex,
            bumpScale: 0.005,
            envMapIntensity: 0.65,
          });
        }
        if (name.startsWith('Mat_Steering_Rim')) {
          return new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0x2a2c30),
            metalness: 0.0,
            roughness: 0.62,
            clearcoat: 0.14,
            clearcoatRoughness: 0.50,
            bumpMap: fineGrainTex,
            bumpScale: 0.0025,
            envMapIntensity: 0.85,
          });
        }
        if (name.startsWith('Mat_Trim_Black')) {
          const isSteeringWheel =
            (node.name && node.name.includes('Steering_Wheel')) ||
            (node.parent && node.parent.name && node.parent.name.includes('Steering_Wheel'));
          if (isSteeringWheel) {
            return new THREE.MeshPhysicalMaterial({
              name: 'Mat_Steering_Rim',
              color: new THREE.Color(0x2a2c30),
              metalness: 0.0,
              roughness: 0.62,
              clearcoat: 0.14,
              clearcoatRoughness: 0.50,
              bumpMap: fineGrainTex,
              bumpScale: 0.0025,
              envMapIntensity: 0.85,
            });
          }
          return new THREE.MeshStandardMaterial({
            name,
            color: new THREE.Color(0x26292e),
            metalness: 0.0,
            roughness: 0.74,
            bumpMap: fineGrainTex,
            bumpScale: 0.0035,
            envMapIntensity: 0.65,
          });
        }
        if (name.startsWith('Mat_Glass_Window')) {
          node.castShadow = false;
          const gMat = new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0x10222b),
            metalness: 0.05,
            roughness: 0.04,
            transparent: true,
            opacity: 0.36,
            clearcoat: 1.0,
            clearcoatRoughness: 0.02,
            envMapIntensity: 1.6,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          this.matGlassWindow = gMat;
          return gMat;
        }
        if (name.startsWith('Mat_Glass_Headlight')) {
          node.castShadow = false;
          return new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0xeef6ff),
            metalness: 0.0,
            roughness: 0.04,
            transparent: true,
            opacity: 0.22,
            clearcoat: 1.0,
            envMapIntensity: 1.5,
            depthWrite: false,
          });
        }
        if (name.startsWith('Mat_Light_Halogen')) {
          const mat = new THREE.MeshStandardMaterial({
            name,
            color: new THREE.Color(0xffe099),
            emissive: new THREE.Color(0xffb84d),
            emissiveIntensity: 3.5,
            roughness: 0.1,
          });
          this.matHalogen = mat;
          return mat;
        }
        if (name.startsWith('Mat_Taillight_Red')) {
          const mat = new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0x880a0a),
            emissive: new THREE.Color(0xcc1108),
            emissiveIntensity: 0.45,
            roughness: 0.12,
            clearcoat: 1.0,
          });
          this.matTaillightRed = mat;
          return mat;
        }
        if (name.startsWith('Mat_Taillight_Clear')) {
          const mat = new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0xdce2e8),
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: 0.0,
            roughness: 0.14,
            clearcoat: 0.9,
          });
          this.matTaillightClear = mat;
          return mat;
        }
        if (name.startsWith('Mat_Fabric_Charcoal')) {
          return new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0x282b30),
            metalness: 0.0,
            roughness: 0.88,
            sheen: 0.35,
            sheenRoughness: 0.85,
            sheenColor: new THREE.Color(0x4b515c),
            bumpMap: fabricTex,
            bumpScale: 0.008,
          });
        }
        if (name.startsWith('Mat_Fabric_Way_Insert')) {
          return new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0x586575),
            metalness: 0.0,
            roughness: 0.86,
            sheen: 0.45,
            sheenRoughness: 0.82,
            sheenColor: new THREE.Color(0x7c8ca0),
            bumpMap: fabricTex,
            bumpScale: 0.011,
          });
        }
        if (name.startsWith('Mat_Interior_Accent')) {
          return new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0xb6bcc6),
            metalness: 0.50,
            roughness: 0.38,
            clearcoat: 0.35,
            clearcoatRoughness: 0.24,
            envMapIntensity: 1.35,
          });
        }
        if (name.startsWith('Mat_Interior_Dark')) {
          return new THREE.MeshStandardMaterial({
            name,
            color: new THREE.Color(0x2a2c30),
            metalness: 0.0,
            roughness: 0.70,
            bumpMap: fineGrainTex,
            bumpScale: 0.003,
            envMapIntensity: 0.65,
            side: THREE.DoubleSide,
          });
        }
        if (name.startsWith('Mat_Alloy_Wheel')) {
          return new THREE.MeshPhysicalMaterial({
            name,
            color: new THREE.Color(0xd4d9e0),
            metalness: 0.90,
            roughness: 0.18,
            clearcoat: 0.7,
            envMapIntensity: 1.4,
          });
        }
        if (name.startsWith('Mat_Chrome')) {
          return new THREE.MeshStandardMaterial({
            name,
            color: new THREE.Color(0xf4f6fa),
            metalness: 1.0,
            roughness: 0.05,
            envMapIntensity: 1.6,
          });
        }
        if (name.startsWith('Mat_Tire_Rubber')) {
          return new THREE.MeshStandardMaterial({
            name,
            color: new THREE.Color(0x26292e),
            metalness: 0.0,
            roughness: 0.80,
            bumpMap: fineGrainTex,
            bumpScale: 0.004,
            envMapIntensity: 0.55,
          });
        }
        if (name.startsWith('Mat_Interior_Light')) {
          m.side = THREE.DoubleSide;
          return m;
        }
        return m;
      });

      node.material = Array.isArray(node.material) ? upgraded : upgraded[0];
    });
  }

  _rigWheelsAndCockpit(model) {
    // 1. Locate animatable Steering Wheel Pivot inside the cabin!
    this.steeringWheelPivot = model.getObjectByName('Steering_Wheel_Pivot');
    if (this.steeringWheelPivot) {
      this.steeringBaseQuat = this.steeringWheelPivot.quaternion.clone();
    }

    // 2. Rig all 4 wheel pivots for clean Steering + Rolling (keeping brake calipers stationary!)
    const wheelDefs = [
      { name: 'Wheel_FL_Pivot', isFront: true, isLeft: true },
      { name: 'Wheel_FR_Pivot', isFront: true, isLeft: false },
      { name: 'Wheel_RL_Pivot', isFront: false, isLeft: true },
      { name: 'Wheel_RR_Pivot', isFront: false, isLeft: false },
    ];

    for (const def of wheelDefs) {
      const pivot = model.getObjectByName(def.name);
      if (!pivot || !pivot.parent) continue;

      // Create outer steerGroup at pivot's exact position
      const steerGroup = new THREE.Group();
      steerGroup.name = def.name + '_SteerRig';
      steerGroup.position.copy(pivot.position);
      pivot.parent.add(steerGroup);

      // Re-parent pivot inside steerGroup at (0,0,0), keeping its base rotation (0 left, PI right)
      pivot.position.set(0, 0, 0);
      steerGroup.add(pivot);

      // Create spinGroup inside pivot for rolling tire/rim/hub/cap, leaving Brake stationary!
      const spinGroup = new THREE.Group();
      spinGroup.name = def.name + '_SpinRig';
      pivot.add(spinGroup);

      const children = [...pivot.children];
      for (const ch of children) {
        if (ch === spinGroup) continue;
        if (ch.name && ch.name.includes('Brake')) {
          // Brake disc & caliper stay mounted to steering knuckle, never spinning!
          continue;
        }
        spinGroup.add(ch);
      }

      this.wheels.push({
        steerGroup,
        spinGroup,
        isFront: def.isFront,
        isLeft: def.isLeft,
      });
    }
  }

  _mountLiveDashCluster(model) {
    // Hide the static frozen Blender gauge mesh(es) so the live CanvasTexture cluster takes its place cleanly
    model.traverse((node) => {
      if (node.name && node.name.startsWith('Interior_Instrument_Cluster')) {
        node.visible = false;
      }
    });
    this.dashCluster = new InDashCluster();
    this.bodyGroup.add(this.dashCluster.mesh);
  }

  _attachDynamicHeadlights() {
    // 2 Real-Time Warm Halogen SpotLights beaming forward (+Z) from the Uno's headlights!
    for (const sx of [-0.56, 0.56]) {
      const spot = new THREE.SpotLight(0xffe0a8, 18, 42, Math.PI * 0.28, 0.55, 1.4);
      spot.position.set(sx, 0.76, 1.78);
      const target = new THREE.Object3D();
      target.position.set(sx * 1.15, 0.15, 14.0);
      this.bodyGroup.add(spot);
      this.bodyGroup.add(target);
      spot.target = target;
      this.headlightSpots.push(spot);
    }
  }

  setCockpitViewMode(isCockpit) {
    if (this.matGlassWindow) {
      // Crystal-clear windshield when driving from inside the cabin; sleek dark tint from outside!
      this.matGlassWindow.opacity = isCockpit ? 0.10 : 0.36;
    }
  }

  setLights(on) {
    this.lightsOn = on;
    for (const sp of this.headlightSpots) {
      sp.visible = on;
    }
    if (this.matHalogen) {
      this.matHalogen.emissiveIntensity = on ? 3.8 : 0.0;
    }
  }

  setTransmission(mode) {
    this.transmission = mode;
    if (mode === 'auto') {
      this.engineRunning = true;
      this.crankingTimer = 0;
      this.clutchPedal = 0;
      this.stallGraceTimer = 0;
      this.rpm = Math.max(850, this.rpm);
    } else if (Math.abs(this.speed) < 0.5) {
      this.gearIndex = 0;
      this.gear = 'N';
    }
  }

  startEngine(clutchHeld) {
    if (this.engineRunning || this.crankingTimer > 0) return { ok: false, reason: 'already_on' };
    // Must be in Neutral OR holding the Clutch pedal to start the engine!
    if (this.transmission === 'manual' && this.gearIndex !== 0 && !clutchHeld && this.clutchPedal < 0.55) {
      // Starter lurch jolt when trying to start in gear without clutch!
      this.suspVelY -= 0.7;
      this.pitch += 0.03;
      this.audio.playBump(0.45);
      return { ok: false, reason: 'need_clutch_or_neutral' };
    }
    this.crankingTimer = 0.55;
    this.stallGraceTimer = 0;
    return { ok: true };
  }

  shiftUp(clutchHeld) {
    if (this.transmission !== 'manual') return { ok: false, reason: 'auto' };
    if (this.gearIndex >= 5) return { ok: false, reason: 'max_gear' };
    // Require clutch depressed to shift into or out of gear!
    if (!clutchHeld && this.clutchPedal < 0.55) {
      this.audio.playGrind();
      return { ok: false, reason: 'need_clutch' };
    }
    this.gearIndex += 1;
    this.gear = this.gearIndex === -1 ? 'R' : this.gearIndex === 0 ? 'N' : String(this.gearIndex);
    this.shiftCooldown = 0.12;
    this.audio.playShift(true);
    return { ok: true, gear: this.gear };
  }

  shiftDown(clutchHeld) {
    if (this.transmission !== 'manual') return { ok: false, reason: 'auto' };
    if (this.gearIndex <= -1) return { ok: false, reason: 'min_gear' };
    if (!clutchHeld && this.clutchPedal < 0.55) {
      this.audio.playGrind();
      return { ok: false, reason: 'need_clutch' };
    }
    // Prevent slamming straight into Reverse while rolling fast forward
    if (this.gearIndex === 0 && this.speed > 2.5) {
      this.audio.playGrind();
      return { ok: false, reason: 'too_fast_for_reverse' };
    }
    this.gearIndex -= 1;
    this.gear = this.gearIndex === -1 ? 'R' : this.gearIndex === 0 ? 'N' : String(this.gearIndex);
    this.shiftCooldown = 0.11;
    this.audio.playShift(false);
    return { ok: true, gear: this.gear };
  }

  _triggerStall(onStall) {
    if (!this.engineRunning) return;
    this.engineRunning = false;
    this.crankingTimer = 0;
    this.stallGraceTimer = 0;
    this.rpm = 0;
    this.shiftLight = false;
    // Physical dying-engine shudder!
    this.suspVelY -= 1.1;
    this.pitch += 0.04;
    this.audio.playStall();
    if (onStall) onStall();
  }

  reset() {
    this.pos.set(0, this.world.getGroundHeight(0, -14), -14);
    this.heading = 0;
    this.speed = 0;
    this.lateralSpeed = 0;
    this.steeringWheel = 0;
    this.steerAngle = 0;
    this.vy = 0;
    this.grounded = true;
    this.airTime = 0;
    this.suspY = 0;
    this.suspVelY = 0;
    this.pitch = 0;
    this.roll = 0;
    this.slopePitch = 0;
    this.slopeRoll = 0;
    this.engineRunning = true;
    this.crankingTimer = 0;
    this.clutchPedal = 0;
    this.stallGraceTimer = 0;
    // Start in Neutral in Manual mode so it idles happily until you clutch-in & select 1st!
    this.gearIndex = 0;
    this.gear = 'N';
    this.rpm = 850;
    this.shiftCooldown = 0;
    this.shiftLight = false;
    this._syncTransform();
  }

  update(dt, input, onAirLand, onStall, onEngineStart) {
    if (!this.loaded) return;

    // Authentic 1.0 Fire Evo (75 cv) 5-Speed Fiat Uno Way Gear Table (~126 km/h top in 5th)
    const GEAR_SPECS = {
      '-1': { maxV: 10.5, minV: 1.3, torque: 1.05, engBrake: 2.2 },  // R (~38 km/h)
      '1':  { maxV: 10.8, minV: 1.3, torque: 1.25, engBrake: 2.5 },  // 1st (~39 km/h)
      '2':  { maxV: 18.6, minV: 3.3, torque: 0.78, engBrake: 1.8 },  // 2nd (~67 km/h)
      '3':  { maxV: 25.8, minV: 5.8, torque: 0.52, engBrake: 1.3 },  // 3rd (~93 km/h)
      '4':  { maxV: 31.2, minV: 8.2, torque: 0.34, engBrake: 0.95 }, // 4th (~112 km/h)
      '5':  { maxV: 35.0, minV: 10.5, torque: 0.24, engBrake: 0.65 },// 5th (~126 km/h top)
    };

    const maxSpeedAuto = 35.0;
    const maxReverseAuto = -10.5;
    const baseAccel = 3.6;        // realistic 1.0 Fire Evo base acceleration (~4.5 m/s^2 peak in 1st!)
    const brakeRate = 18.0;
    const dragCoast = 0.95;
    const handbrake = input.handbrake;

    const throttle = input.gas ? 1 : 0;
    const braking = input.brake ? 1 : 0;
    const clutchInput = input.clutch ? 1 : 0;
    const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);

    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);

    // Progressive keyboard-friendly Clutch Pedal travel (fast press ~0.09s, smooth bite-point release ~0.34s!)
    if (this.transmission === 'manual') {
      const clutchRate = clutchInput > this.clutchPedal ? 12.0 : 3.2;
      this.clutchPedal = THREE.MathUtils.clamp(
        this.clutchPedal + Math.sign(clutchInput - this.clutchPedal) * clutchRate * dt,
        0,
        1
      );
      if (Math.abs(clutchInput - this.clutchPedal) < 0.02) this.clutchPedal = clutchInput;
    } else {
      this.clutchPedal = 0;
    }

    // Handle Starter Motor Cranking -> Engine Firing Up!
    if (this.crankingTimer > 0) {
      this.crankingTimer -= dt;
      this.rpm = 260 + Math.sin(performance.now() * 0.028) * 45;
      if (this.crankingTimer <= 0) {
        this.crankingTimer = 0;
        this.engineRunning = true;
        this.rpm = 1450; // fresh startup flare!
        if (onEngineStart) onEngineStart();
      }
    }

    // 1. Realistic 4-turn lock-to-lock steering rack (2 full turns / ±720° per side, ~22.5:1 mechanical ratio)
    const speedRatio = Math.min(1, Math.abs(this.speed) / 35);
    const maxLockAngle = 0.56; // ±32° front tire full lock at 2 full steering wheel turns
    // Full ±2 turns at city/parking speeds; progressively calmer steering envelope at highway speeds
    let maxWheelNorm = THREE.MathUtils.lerp(1.0, 0.16, Math.pow(speedRatio, 0.80));
    if (handbrake) maxWheelNorm = Math.max(maxWheelNorm, 0.65);

    if (steerInput !== 0) {
      // Realistic hand-over-hand turning speed (~1.3s from center to 2 full turns at low speed, calmer at speed)
      const baseTurnRate = THREE.MathUtils.lerp(0.76, 0.30, speedRatio);
      // Slightly quicker when counter-steering back across center to catch slides naturally
      const isCounterSteer = Math.sign(steerInput) !== Math.sign(this.steeringWheel) && Math.abs(this.steeringWheel) > 0.04;
      const turnRate = isCounterSteer ? baseTurnRate * 1.55 : baseTurnRate;
      this.steeringWheel = THREE.MathUtils.clamp(
        this.steeringWheel + steerInput * turnRate * dt,
        -maxWheelNorm,
        maxWheelNorm
      );
    } else {
      // Realistic front-axle caster self-centering: holds angle when parked, gently unwinds as you roll
      const absV = Math.abs(this.speed);
      const baseReturn = Math.min(0.62, absV * 0.032);
      // Soft ease-out near dead center so it glides straight instead of snapping
      const centerEase = 0.35 + 0.65 * Math.min(1, Math.abs(this.steeringWheel) / 0.14);
      const step = baseReturn * centerEase * dt;
      if (Math.abs(this.steeringWheel) <= step) {
        this.steeringWheel = 0;
      } else {
        this.steeringWheel -= Math.sign(this.steeringWheel) * step;
      }
    }

    // Clamp gently if accelerating into a tighter high-speed steering envelope
    if (Math.abs(this.steeringWheel) > maxWheelNorm) {
      this.steeringWheel = THREE.MathUtils.lerp(
        this.steeringWheel,
        Math.sign(this.steeringWheel) * maxWheelNorm,
        Math.min(1, dt * 4.5)
      );
    }

    // Exact 1:1 mechanical link between steering wheel turns and front tire angle
    this.steerAngle = this.steeringWheel * maxLockAngle;

    // 2. Longitudinal acceleration, progressive Clutch Engagement & Engine Stalling!
    let longAccel = 0;
    let onRevLimiter = false;
    // Engagement factor: 1.0 when foot off clutch (pedal=0), 0.0 when pedal >= 0.72, smooth bite zone [0.20..0.72]!
    const clutchEngage = 1.0 - THREE.MathUtils.smoothstep(this.clutchPedal, 0.15, 0.72);
    const clutching = this.shiftCooldown > 0 || clutchEngage < 0.08;

    if (this.transmission === 'manual') {
      const g = this.gearIndex;
      const spec = GEAR_SPECS[String(g)];

      if (this.grounded) {
        if (braking) {
          if (Math.abs(this.speed) > 0.15) {
            longAccel = -Math.sign(this.speed) * brakeRate;
          } else {
            this.speed = 0;
          }
        } else if (!this.engineRunning) {
          // Engine is DEAD — car only coasts or drags in gear!
          const deadGearDrag = (g !== 0 ? spec.engBrake * 1.4 * clutchEngage : 0);
          if (Math.abs(this.speed) > 0.08) {
            longAccel = -Math.sign(this.speed) * (dragCoast + deadGearDrag);
          } else {
            this.speed = 0;
          }
        } else if (g === 0 || clutching) {
          // Neutral or Clutch fully pressed: free coasting!
          if (Math.abs(this.speed) > 0.08) {
            longAccel = -Math.sign(this.speed) * dragCoast;
          } else {
            this.speed = 0;
          }
        } else if (g === -1) {
          // Reverse gear with clutch engagement & smooth rev-limiter hold
          const revSpeed = Math.max(0, -this.speed);
          const revFrac = revSpeed / spec.maxV;
          if (throttle && !handbrake) {
            if (this.speed > 0.3) {
              longAccel = -brakeRate * 0.7;
            } else if (revFrac < 1.0) {
              const limTaper = 1.0 - THREE.MathUtils.smoothstep(revFrac, 0.88, 1.0);
              longAccel = -baseAccel * spec.torque * clutchEngage * Math.max(0.22, 1 - revFrac * 0.65) * limTaper;
              if (revFrac >= 0.985) onRevLimiter = true;
            } else {
              onRevLimiter = true;
              // Hold smoothly at reverse top speed instead of jerking backward
              longAccel = Math.min(2.5, (revSpeed - spec.maxV) * 2.0);
            }
          } else {
            if (Math.abs(this.speed) > 0.08) {
              longAccel = -Math.sign(this.speed) * (dragCoast + spec.engBrake * clutchEngage);
            } else {
              this.speed = 0;
            }
          }
        } else {
          // Forward gears 1..5 with real clutch bite, torque curve & smooth rev-limiter hold (no awkward braking!)
          const fwdSpeed = Math.max(0, this.speed);
          const gearRatioFrac = fwdSpeed / spec.maxV;
          const lowEndBog = g >= 3 ? THREE.MathUtils.clamp(0.35 + gearRatioFrac * 1.45, 0.35, 1.0) : 1.0;

          if (throttle && !handbrake) {
            if (this.speed < -0.3) {
              longAccel = brakeRate * 0.7;
            } else if (gearRatioFrac < 1.0) {
              const highEndTaper = Math.max(0.24, 1.0 - Math.max(0, gearRatioFrac - 0.70) * 1.9);
              // Smoothly taper thrust to 0 right at spec.maxV so top speed holds steady without lurching
              const limTaper = 1.0 - THREE.MathUtils.smoothstep(gearRatioFrac, 0.90, 1.0);
              longAccel = baseAccel * spec.torque * clutchEngage * lowEndBog * highEndTaper * limTaper;
              if (gearRatioFrac >= 0.985) onRevLimiter = true;
            } else {
              onRevLimiter = true;
              // Only gently bleed excess speed if downshifted from faster gear; never slam brakes at top speed!
              const excess = fwdSpeed - spec.maxV;
              longAccel = excess > 0.05 ? -Math.min(5.0, excess * 1.8) : 0;
            }
          } else {
            const overRevBrake = gearRatioFrac > 1.02 ? (gearRatioFrac - 1.0) * 12.0 : 0;
            if (Math.abs(this.speed) > 0.08) {
              longAccel = -Math.sign(this.speed) * (dragCoast + (spec.engBrake + overRevBrake) * clutchEngage);
            } else {
              this.speed = 0;
            }
          }
        }

        if (handbrake) {
          longAccel -= Math.sign(this.speed) * 11.5;
        }

        const prevSign = Math.sign(this.speed);
        this.speed = THREE.MathUtils.clamp(this.speed + longAccel * dt, -14.0, 48.0);
        if (braking && prevSign !== 0 && Math.sign(this.speed) !== prevSign) {
          this.speed = 0;
        }
        if (!throttle && !braking && Math.abs(this.speed) < 0.08) this.speed = 0;
      }
    } else {
      // Automatic Mode (AT — tuned to realistic 1.0 Fire Evo pace!)
      if (this.grounded) {
        if (throttle && !handbrake) {
          if (this.speed < -0.5) {
            longAccel = brakeRate;
          } else {
            const powerCurve = Math.max(0.16, 1.0 - (this.speed / maxSpeedAuto) * 0.80);
            longAccel = 4.4 * powerCurve;
          }
        } else if (braking) {
          if (this.speed > 0.6) {
            longAccel = -brakeRate;
          } else {
            longAccel = -3.8;
          }
        } else {
          if (Math.abs(this.speed) > 0.08) {
            longAccel = -Math.sign(this.speed) * 1.4;
          } else {
            this.speed = 0;
          }
        }

        if (handbrake) {
          longAccel -= Math.sign(this.speed) * 9.5;
        }

        this.speed = THREE.MathUtils.clamp(this.speed + longAccel * dt, maxReverseAuto, maxSpeedAuto);
        if (!throttle && !braking && Math.abs(this.speed) < 0.08) this.speed = 0;
      }
    }

    // 3. Turning & Handbrake Drift Lateral Physics
    const absSpeed = Math.abs(this.speed);
    const dirSign = this.speed >= -0.05 ? 1 : -1;
    const turnGain = handbrake ? 1.55 : 1.0;
    const turnFactor = Math.min(1.0, absSpeed / 2.2);
    const yawRate = (this.speed / 2.38) * Math.tan(this.steerAngle) * turnGain * turnFactor;

    if (this.grounded) {
      this.heading += yawRate * dt;
    } else {
      this.heading += yawRate * dt * 0.35;
    }

    // Lateral slip (drifting) when handbrake is held or cornering hard at speed
    const cornerForce = yawRate * this.speed;
    if (this.grounded) {
      const targetLat = handbrake && absSpeed > 4.5
        ? -Math.sign(this.steerAngle || 1) * Math.min(9.5, absSpeed * 0.42)
        : -cornerForce * 0.06;
      const latGrip = handbrake ? 2.4 : 8.5;
      this.lateralSpeed = THREE.MathUtils.lerp(this.lateralSpeed, targetLat, Math.min(1, dt * latGrip));
    }

    // Advance horizontal position (local +Z is forward, local +X is left)
    const fwdX = Math.sin(this.heading);
    const fwdZ = Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    this.pos.x += (fwdX * this.speed + rightX * this.lateralSpeed) * dt;
    this.pos.z += (fwdZ * this.speed + rightZ * this.lateralSpeed) * dt;

    // World perimeter soft bounce (260x260 playground bounds at ±122m)
    const bound = 121.0;
    if (Math.abs(this.pos.x) > bound) {
      this.pos.x = Math.sign(this.pos.x) * bound;
      this.speed *= -0.35;
      this.audio.playBump(0.6);
    }
    if (Math.abs(this.pos.z) > bound) {
      this.pos.z = Math.sign(this.pos.z) * bound;
      this.speed *= -0.35;
      this.audio.playBump(0.6);
    }

    // Static building/pillar collisions from world
    const colHit = this.world.resolveStaticCollisions(this.pos, 1.45);
    if (colHit) {
      this.speed *= -0.28;
      this.audio.playBump(0.65);
    }

    // 4. Ground Height, Ramp Launches, Gravity & Tall Uno Way Suspension Bounce!
    const groundY = this.world.getGroundHeight(this.pos.x, this.pos.z);
    const groundNormal = this.world.getGroundNormal(this.pos.x, this.pos.z);

    // Check ramp vertical launch velocity when driving up a slope
    const prevY = this.pos.y;
    if (this.grounded) {
      const nextGroundY = this.world.getGroundHeight(
        this.pos.x + fwdX * this.speed * dt,
        this.pos.z + fwdZ * this.speed * dt
      );
      const slopeVy = (nextGroundY - groundY) / Math.max(dt, 0.001);

      if (groundY < prevY - 0.14 && this.vy > -1.0) {
        // Launched off the top edge of a ramp!
        this.grounded = false;
        this.airTime = 0;
      } else {
        // Detect sharp bump (speed bump / lombada!) -> kick suspension spring!
        const deltaH = groundY - prevY;
        if (Math.abs(deltaH) > 0.015) {
          this.suspVelY -= deltaH * 8.5;
        }
        this.pos.y = groundY;
        this.vy = Math.max(0, slopeVy);
      }
    }

    if (!this.grounded) {
      this.airTime += dt;
      this.vy -= 21.5 * dt; // punchy fun arcade gravity
      this.pos.y += this.vy * dt;
      if (this.pos.y <= groundY) {
        this.pos.y = groundY;
        const impact = Math.abs(this.vy);
        this.suspVelY = -Math.min(3.5, impact * 0.28);
        if (impact > 4.0) {
          this.audio.playBump(Math.min(1.0, impact / 14));
          if (onAirLand && this.airTime > 0.45) {
            onAirLand(this.airTime);
          }
        }
        this.vy = 0;
        this.grounded = true;
        this.airTime = 0;
      }
    }

    // Spring-damper suspension bounce (authentic tall crossover Uno Way feel!)
    const springK = 52.0;
    const damperC = 9.5;
    this.suspVelY += (-springK * this.suspY - damperC * this.suspVelY) * dt;
    this.suspY = THREE.MathUtils.clamp(this.suspY + this.suspVelY * dt, -0.11, 0.11);

    // Compute slope pitch/roll from ground normal in car's local frame
    const localNx = groundNormal.x * rightX + groundNormal.z * rightZ;
    const localNz = groundNormal.x * fwdX + groundNormal.z * fwdZ;
    const targetSlopePitch = this.grounded ? Math.asin(THREE.MathUtils.clamp(localNz, -0.65, 0.65)) : THREE.MathUtils.clamp(-this.vy * 0.025, -0.35, 0.35);
    const targetSlopeRoll = this.grounded ? -Math.asin(THREE.MathUtils.clamp(localNx, -0.5, 0.5)) : 0;

    this.slopePitch = THREE.MathUtils.lerp(this.slopePitch, targetSlopePitch, Math.min(1, dt * 10));
    this.slopeRoll = THREE.MathUtils.lerp(this.slopeRoll, targetSlopeRoll, Math.min(1, dt * 10));

    // Dynamic pitch (squat on acceleration, nose-dive on braking) & cornering body roll!
    const targetDynPitch = THREE.MathUtils.clamp(-longAccel * 0.0028, -0.055, 0.065);
    const targetDynRoll = THREE.MathUtils.clamp(-cornerForce * 0.0068, -0.095, 0.095);
    this.pitch = THREE.MathUtils.lerp(this.pitch, targetDynPitch, Math.min(1, dt * 8));
    this.roll = THREE.MathUtils.lerp(this.roll, targetDynRoll, Math.min(1, dt * 7));

    // 5. Drift Detection & Tire Skid Marks
    const driftIntensity = this.grounded && absSpeed > 4.0
      ? Math.min(1, (Math.abs(this.lateralSpeed) - 1.4) / 4.2 + (handbrake && absSpeed > 5 ? 0.55 : 0))
      : 0;
    this.drifting = driftIntensity > 0.25;

    if (this.drifting) {
      this.skidTimer += dt;
      if (this.skidTimer > 0.032) {
        this.skidTimer = 0;
        this._dropSkidMark(-0.73, -1.21);
        this._dropSkidMark( 0.73, -1.21);
      }
    }

    // 6. Wheel Spin, Front Wheel Steering & Live Cockpit Steering Wheel Rotation!
    const wheelRadius = 0.298;
    const dSpin = (this.speed * dt) / wheelRadius;
    this.wheelSpin += dSpin;

    for (const w of this.wheels) {
      if (w.isFront) {
        w.steerGroup.rotation.y = this.steerAngle;
      }
      // Left wheels roll forward with +X, right wheels (rotated PI around Y) roll forward with -X!
      w.spinGroup.rotation.x = w.isLeft ? this.wheelSpin : -this.wheelSpin;
    }

    if (this.steeringWheelPivot && this.steeringBaseQuat) {
      // Exact 2 full turns (±720° = ±4π rad) from center to full lock on each side!
      const spinQ = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        this.steeringWheel * (Math.PI * 4)
      );
      this.steeringWheelPivot.quaternion.copy(this.steeringBaseQuat).multiply(spinQ);
    }

    // 7. Dynamic Brake Lights & Reverse Lights!
    const isBrakeLight = braking || handbrake;
    const isReverseLight = this.transmission === 'manual' ? this.gearIndex === -1 : this.speed < -0.25;
    if (this.matTaillightRed) {
      const baseTail = this.lightsOn ? 0.65 : 0.12;
      this.matTaillightRed.emissiveIntensity = isBrakeLight ? 3.8 : baseTail;
    }
    if (this.matTaillightClear) {
      this.matTaillightClear.emissiveIntensity = isReverseLight ? 2.8 : 0.0;
    }

    // 8. Engine RPM, Real Clutch Coupling & Engine Stall Detection!
    const kmh = absSpeed * 3.6;
    if (this.transmission === 'manual') {
      const g = this.gearIndex;
      this.gear = g === -1 ? 'R' : g === 0 ? 'N' : String(g);

      if (!this.engineRunning) {
        if (this.crankingTimer <= 0) {
          this.rpm = THREE.MathUtils.lerp(this.rpm, 0, Math.min(1, dt * 10));
          if (this.rpm < 15) this.rpm = 0;
        }
        this.shiftLight = false;
      } else if (g === 0 || clutching) {
        // Free-revving in Neutral or with Clutch depressed (realistic 1.0 flywheel inertia: ~2.3s from idle to 6000 RPM!)
        this.stallGraceTimer = 0;
        if (throttle) {
          // Progressive 1.0 climb: ~2300 RPM/s, easing slightly near redline
          const climbRate = 2500 - Math.max(0, (this.rpm - 4200) * 0.28);
          this.rpm = Math.min(6400, this.rpm + climbRate * dt);
          if (this.rpm >= 6280) {
            this.revLimiterPhase += dt * 38;
            this.rpm = 6260 + Math.sin(this.revLimiterPhase) * 180;
          }
        } else {
          // Smooth flywheel decel back to 850 RPM idle (~1750 RPM/s)
          this.rpm = Math.max(850, this.rpm - 1750 * dt);
        }
        this.shiftLight = false;
      } else {
        const spec = GEAR_SPECS[String(g)];
        const wheelSpeedInGear = g === -1 ? Math.max(0, -this.speed) : Math.max(0, this.speed);
        // Raw wheel-coupled RPM (0 at 0 km/h -> 6500 at spec.maxV!)
        let coupledRpm = (wheelSpeedInGear / spec.maxV) * 6500;
        const freeRpm = throttle ? Math.min(3400, this.rpm + 1900 * dt) : 850;

        // Blend free engine RPM and wheel-coupled RPM across the clutch bite point!
        let targetRpm = THREE.MathUtils.lerp(freeRpm, coupledRpm, clutchEngage);

        // Realistic gentle clutch-slip launch floor in 1st / Reverse / 2nd IF giving gas
        if (throttle && !braking && !handbrake && (g === 1 || g === -1)) {
          targetRpm = Math.max(targetRpm, 1250 + (wheelSpeedInGear / 2.6) * 550);
        } else if (throttle && !braking && !handbrake && g === 2 && wheelSpeedInGear > 1.4) {
          targetRpm = Math.max(targetRpm, 1020);
        }

        // Check STALLING conditions when clutch is engaged in gear!
        const lugging =
          clutchEngage > 0.55 &&
          (
            (wheelSpeedInGear < spec.minV && (!throttle || g >= 3 || braking || handbrake)) ||
            (wheelSpeedInGear < 0.6 && g === 2 && !throttle) ||
            (braking && wheelSpeedInGear < spec.minV * 1.15)
          );

        if (lugging) {
          targetRpm = Math.min(targetRpm, 280 + (wheelSpeedInGear / Math.max(0.5, spec.minV)) * 220);
          this.stallGraceTimer += dt;
          this.suspVelY += Math.sin(performance.now() * 0.055) * 0.14;
          if (this.stallGraceTimer > 0.36 && this.rpm < 560) {
            this._triggerStall(onStall);
          }
        } else {
          this.stallGraceTimer = Math.max(0, this.stallGraceTimer - dt * 2.5);
        }

        if (this.engineRunning) {
          if (onRevLimiter || targetRpm >= 6420) {
            this.revLimiterPhase += dt * 40;
            targetRpm = 6360 + Math.sin(this.revLimiterPhase) * 180;
          }
          // Smooth realistic flywheel rate limit so RPM never teleports instantaneously
          const maxDeltaUp = 2800 * dt;
          const maxDeltaDown = 2400 * dt;
          const diff = THREE.MathUtils.clamp(targetRpm, 180, 6600) - this.rpm;
          this.rpm += THREE.MathUtils.clamp(diff, -maxDeltaDown, maxDeltaUp);
          this.shiftLight = g >= 1 && g < 5 && this.rpm > 5750;
        }
      }
    } else {
      this.shiftLight = false;
      if (this.speed < -0.2) {
        this.gearIndex = -1;
        this.gear = 'R';
        this.rpm = 1050 + kmh * 82;
      } else if (kmh < 1.2 && !throttle) {
        this.gearIndex = 0;
        this.gear = 'N';
        this.rpm = THREE.MathUtils.lerp(this.rpm, 850, Math.min(1, dt * 6));
      } else {
        const gearBounds = [0, 30, 58, 86, 108, 126];
        let g = 1;
        for (let i = 1; i <= 5; i++) {
          if (kmh >= gearBounds[i - 1]) g = i;
        }
        this.gearIndex = g;
        this.gear = String(g);
        const lo = gearBounds[g - 1];
        const hi = gearBounds[g];
        const frac = THREE.MathUtils.clamp((kmh - lo) / (hi - lo), 0, 1);
        const targetRpm = 1450 + frac * 4650 + (throttle ? 380 : 0);
        this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, Math.min(1, dt * 8));
      }
    }

    // 9. Update Live 3D In-Dash Instrument Cluster inside the Cockpit!
    if (this.dashCluster) {
      this.dashCluster.update(dt, {
        rpm: this.rpm,
        speedKmh: kmh,
        gear: this.gear,
        transmission: this.transmission,
        lightsOn: this.lightsOn,
        handbrake,
        engineRunning: this.engineRunning,
        cranking: this.crankingTimer > 0,
        shiftLight: this.shiftLight,
      });
    }

    // 10. Update Procedural Audio (reflecting live engine state & starter cranking!)
    this.audio.update(this.rpm, throttle, Math.max(0, driftIntensity), input.horn, this.engineRunning, this.crankingTimer > 0);

    // 11. Apply final transforms
    this._syncTransform();
  }

  _syncTransform() {
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.heading, 0);

    this.bodyGroup.position.set(0, this.suspY, 0);
    this.bodyGroup.rotation.set(this.slopePitch + this.pitch, 0, this.slopeRoll + this.roll);
  }

  getSpeedKmh() {
    return Math.abs(this.speed) * 3.6;
  }

  getWorldCenter() {
    return new THREE.Vector3(this.pos.x, this.pos.y + 0.72, this.pos.z);
  }
}
