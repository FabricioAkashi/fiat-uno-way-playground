import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CarAudio } from './audio.js';
import { PlaygroundWorld } from './world.js';
import { FiatUnoCar } from './car.js';

// ==============================================================================
// FIAT NOVO UNO WAY (FER4R10) — THREE.JS DRIVING PLAYGROUND
// ==============================================================================

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();

// Glossy PMREM studio/sky environment reflection map so the Prata Bari silver paint pops!
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;
pmrem.dispose();

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.08, 450);

// Instantiate World, Audio & Car
const audio = new CarAudio();
const world = new PlaygroundWorld(scene);
const car = new FiatUnoCar(scene, world, audio);

// Input State
const input = {
  gas: false,
  brake: false,
  clutch: false,
  left: false,
  right: false,
  handbrake: false,
  horn: false,
};

// Camera Modes: Chase -> Cockpit Driver POV -> Hood -> Free Orbit Showcase
const CAM_MODES = ['Chase', 'Cockpit', 'Hood', 'Orbit'];
let camModeIdx = 0;

// Smooth chase & cockpit camera state + mouse drag orbit offset
const camPos = new THREE.Vector3(0, 3.2, -21);
const camLook = new THREE.Vector3(0, 0.9, -12);
let orbitYaw = 0;
let orbitPitch = 0.24;
let orbitDist = 6.2;
let cockpitYaw = 0;
let cockpitPitch = 0;
let isDragging = false;
let lastMouseX = 0;
let lastMouseY = 0;

// Lighting Time Modes
const TIME_MODES = ['day', 'sunset', 'night'];
const TIME_LABELS = { day: 'Day', sunset: 'Sunset', night: 'Night' };
let timeIdx = 0;

// UI Elements
const loaderEl = document.getElementById('loader');
const loaderFill = document.getElementById('loader-fill');
const loaderStatus = document.getElementById('loader-status');
const hudSpeed = document.getElementById('hud-speed');
const hudGear = document.getElementById('hud-gear');
const hudMode = document.getElementById('hud-mode');
const hudRpm = document.getElementById('hud-rpm');
const shiftPill = document.getElementById('shift-pill');
const clusterHud = document.querySelector('.cluster-hud');
const clutchMeter = document.getElementById('clutch-meter');
const clutchFill = document.getElementById('clutch-fill');
const rpmArc = document.getElementById('rpm-arc');
const statCones = document.getElementById('stat-cones');
const statGoals = document.getElementById('stat-goals');
const toastEl = document.getElementById('toast');

const btnCam = document.getElementById('btn-cam');
const camLabel = document.getElementById('cam-label');
const btnTrans = document.getElementById('btn-trans');
const transLabel = document.getElementById('trans-label');
const btnIgnition = document.getElementById('btn-ignition');
const ignitionLabel = document.getElementById('ignition-label');
const btnTime = document.getElementById('btn-time');
const timeLabel = document.getElementById('time-label');
const btnLights = document.getElementById('btn-lights');
const btnAudio = document.getElementById('btn-audio');
const audioLabel = document.getElementById('audio-label');
const btnReset = document.getElementById('btn-reset');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2200);
}

function cycleCamera() {
  camModeIdx = (camModeIdx + 1) % CAM_MODES.length;
  const mode = CAM_MODES[camModeIdx];
  camLabel.textContent = mode;
  car.setCockpitViewMode(mode === 'Cockpit');
  if (mode === 'Orbit') {
    orbitYaw = 0.68;
    orbitPitch = 0.22;
    orbitDist = 5.6;
  } else if (mode === 'Cockpit') {
    cockpitYaw = 0;
    cockpitPitch = 0;
  } else {
    orbitYaw = 0;
    orbitPitch = 0.24;
  }
  showToast(`Camera: ${mode}`);
}

function syncIgnitionUI() {
  if (car.crankingTimer > 0) {
    ignitionLabel.textContent = 'Starting…';
    btnIgnition.classList.remove('is-danger');
    btnIgnition.classList.add('is-active');
    clusterHud.classList.remove('is-stalled');
  } else if (car.engineRunning) {
    ignitionLabel.textContent = 'Engine ON';
    btnIgnition.classList.remove('is-danger');
    btnIgnition.classList.add('is-active');
    clusterHud.classList.remove('is-stalled');
  } else {
    ignitionLabel.textContent = 'STALLED (I)';
    btnIgnition.classList.remove('is-active');
    btnIgnition.classList.add('is-danger');
    clusterHud.classList.add('is-stalled');
  }
}

function triggerIgnition() {
  const res = car.startEngine(input.clutch);
  if (res.ok) {
    showToast('Cranking starter…');
    syncIgnitionUI();
  } else if (res.reason === 'need_clutch_or_neutral') {
    showToast('Hold Clutch (Shift) or shift to Neutral to start!');
  }
}

function toggleTransmission() {
  const next = car.transmission === 'manual' ? 'auto' : 'manual';
  car.setTransmission(next);
  const isManual = next === 'manual';
  transLabel.textContent = isManual ? 'Manual (MT)' : 'Auto (AT)';
  hudMode.textContent = isManual ? 'MT' : 'AT';
  btnTrans.classList.toggle('is-active', isManual);
  clutchMeter.classList.toggle('is-hidden', !isManual);
  syncIgnitionUI();
  showToast(isManual ? 'Manual + Clutch (Hold Shift/F + E/Q)' : 'Automatic Gearbox');
}

function cycleTime() {
  timeIdx = (timeIdx + 1) % TIME_MODES.length;
  const mode = TIME_MODES[timeIdx];
  timeLabel.textContent = TIME_LABELS[mode];
  world.setTimeOfDay(mode);
  // Automatically switch headlights ON when entering sunset or night!
  if (mode !== 'day' && !car.lightsOn) {
    car.setLights(true);
    btnLights.classList.add('is-active');
  }
  showToast(`Lighting: ${TIME_LABELS[mode]}`);
}

function toggleLights() {
  car.setLights(!car.lightsOn);
  btnLights.classList.toggle('is-active', car.lightsOn);
  showToast(car.lightsOn ? 'Headlights ON' : 'Headlights OFF');
}

function toggleAudio() {
  const on = audio.toggle();
  audioLabel.textContent = on ? 'Sound On' : 'Sound Off';
  btnAudio.classList.toggle('is-active', on);
}

function resetAll() {
  car.reset();
  world.resetProps();
  statCones.textContent = '0 / 18';
  syncIgnitionUI();
  showToast('Reset — Hold Shift + E for 1st Gear');
}

// Keyboard Listeners
window.addEventListener('keydown', (e) => {
  const k = e.code;
  if (k === 'KeyW' || k === 'ArrowUp') input.gas = true;
  if (k === 'KeyS' || k === 'ArrowDown') input.brake = true;
  if (k === 'ShiftLeft' || k === 'ShiftRight' || k === 'KeyF') input.clutch = true;
  if (k === 'KeyA' || k === 'ArrowLeft') input.left = true;
  if (k === 'KeyD' || k === 'ArrowRight') input.right = true;
  if (k === 'Space') {
    input.handbrake = true;
    e.preventDefault();
  }
  if (k === 'KeyH') input.horn = true;

  if (!e.repeat) {
    if (k === 'KeyE' || k === 'PageUp') {
      const r = car.shiftUp(input.clutch);
      if (r.ok) showToast(`Gear ${r.gear}`);
      else if (r.reason === 'need_clutch') showToast('Hold Clutch (Shift / F) to shift!');
    }
    if (k === 'KeyQ' || k === 'PageDown') {
      const r = car.shiftDown(input.clutch);
      if (r.ok) showToast(`Gear ${r.gear}`);
      else if (r.reason === 'need_clutch') showToast('Hold Clutch (Shift / F) to shift!');
      else if (r.reason === 'too_fast_for_reverse') showToast('Slow down before Reverse!');
    }
    if (k === 'KeyI' || k === 'Enter') triggerIgnition();
    if (k === 'KeyT') toggleTransmission();
    if (k === 'KeyC') cycleCamera();
    if (k === 'KeyN') cycleTime();
    if (k === 'KeyL') toggleLights();
    if (k === 'KeyM') toggleAudio();
    if (k === 'KeyR') resetAll();
  }
});

window.addEventListener('keyup', (e) => {
  const k = e.code;
  if (k === 'KeyW' || k === 'ArrowUp') input.gas = false;
  if (k === 'KeyS' || k === 'ArrowDown') input.brake = false;
  if (k === 'ShiftLeft' || k === 'ShiftRight' || k === 'KeyF') input.clutch = false;
  if (k === 'KeyA' || k === 'ArrowLeft') input.left = false;
  if (k === 'KeyD' || k === 'ArrowRight') input.right = false;
  if (k === 'Space') input.handbrake = false;
  if (k === 'KeyH') input.horn = false;
});

// Toolbar Buttons
btnCam.addEventListener('click', cycleCamera);
btnTrans.addEventListener('click', toggleTransmission);
btnIgnition.addEventListener('click', triggerIgnition);
btnTime.addEventListener('click', cycleTime);
btnLights.addEventListener('click', toggleLights);
btnAudio.addEventListener('click', toggleAudio);
btnReset.addEventListener('click', resetAll);

// Touch D-Pad
document.querySelectorAll('.touch-btn').forEach((btn) => {
  const key = btn.dataset.key;
  const set = (v) => { input[key] = v; };
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); set(true); });
  btn.addEventListener('pointerup', () => set(false));
  btn.addEventListener('pointerleave', () => set(false));
  btn.addEventListener('pointercancel', () => set(false));
});

// Mouse Drag Camera Orbit & Wheel Zoom
canvas.addEventListener('pointerdown', (e) => {
  isDragging = true;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});

window.addEventListener('pointerup', () => { isDragging = false; });

window.addEventListener('pointermove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  if (CAM_MODES[camModeIdx] === 'Cockpit') {
    cockpitYaw = THREE.MathUtils.clamp(cockpitYaw - dx * 0.0055, -1.30, 1.30);
    cockpitPitch = THREE.MathUtils.clamp(cockpitPitch - dy * 0.0045, -0.32, 0.36);
  } else {
    orbitYaw -= dx * 0.0065;
    orbitPitch = THREE.MathUtils.clamp(orbitPitch + dy * 0.005, 0.06, 1.05);
  }
});

canvas.addEventListener('wheel', (e) => {
  orbitDist = THREE.MathUtils.clamp(orbitDist + e.deltaY * 0.005, 3.2, 14.0);
}, { passive: true });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Load the exported Blender GLB model!
car
  .load((pct) => {
    const p = Math.round(pct * 100);
    loaderFill.style.width = `${Math.max(10, p)}%`;
    loaderStatus.textContent = `Loading Fiat Uno Way… ${p}%`;
  })
  .then(() => {
    loaderFill.style.width = '100%';
    loaderStatus.textContent = 'Ready to drive!';
    setTimeout(() => loaderEl.classList.add('is-hidden'), 260);
  })
  .catch((err) => {
    console.error('Failed to load GLB:', err);
    loaderStatus.textContent = 'Failed to load model — check console.';
  });

// Smooth Camera Controller
function updateCamera(dt) {
  const mode = CAM_MODES[camModeIdx];
  const carCenter = car.getWorldCenter();

  if (mode === 'Chase') {
    camera.up.set(0, 1, 0);
    if (camera.near !== 0.08) camera.near = 0.08;
    // Gently recenter orbitYaw behind car while driving
    if (!isDragging && Math.abs(car.speed) > 1.2) {
      orbitYaw = THREE.MathUtils.lerp(orbitYaw, 0, Math.min(1, dt * 2.5));
    }
    const totalYaw = car.heading + orbitYaw;
    const dist = orbitDist + Math.min(1.6, Math.abs(car.speed) * 0.035);
    const desiredPos = new THREE.Vector3(
      car.pos.x - Math.sin(totalYaw) * dist * Math.cos(orbitPitch),
      car.pos.y + 1.35 + dist * Math.sin(orbitPitch),
      car.pos.z - Math.cos(totalYaw) * dist * Math.cos(orbitPitch)
    );
    desiredPos.y = Math.max(world.getGroundHeight(desiredPos.x, desiredPos.z) + 0.55, desiredPos.y);

    const desiredLook = new THREE.Vector3(
      car.pos.x + Math.sin(car.heading) * 2.4,
      car.pos.y + 0.95,
      car.pos.z + Math.cos(car.heading) * 2.4
    );

    camPos.lerp(desiredPos, Math.min(1, dt * 7.5));
    camLook.lerp(desiredLook, Math.min(1, dt * 10.0));
    camera.fov = THREE.MathUtils.lerp(camera.fov, 56 + Math.min(12, Math.abs(car.speed) * 0.3), Math.min(1, dt * 5));
    camera.updateProjectionMatrix();
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  } else if (mode === 'Cockpit') {
    // Authentic First-Person Driver Seat POV behind the 3-spoke Fiat steering wheel!
    // Smoothly re-center gaze forward while driving if not mouse-dragging
    if (!isDragging && Math.abs(car.speed) > 1.0) {
      cockpitYaw = THREE.MathUtils.lerp(cockpitYaw, 0, Math.min(1, dt * 3.0));
      cockpitPitch = THREE.MathUtils.lerp(cockpitPitch, 0, Math.min(1, dt * 3.0));
    }

    // CRITICAL: update from car.root downward so bodyGroup.matrixWorld uses THIS frame's position
    // (otherwise at high speed the camera lags 1 full frame behind the car, sliding behind the front seat!)
    car.root.updateMatrixWorld(true);

    // Driver eye position cleanly forward of seatback/headrest, aligned with steering wheel & gauges
    const eyeLocal = new THREE.Vector3(0.34, 1.15, -0.06);
    // True spherical look direction inside cabin (left/right ±74 deg, up/down ±20 deg)
    const lookDir = new THREE.Vector3(
      Math.sin(cockpitYaw) * Math.cos(cockpitPitch),
      Math.sin(cockpitPitch) - 0.10,
      Math.cos(cockpitYaw) * Math.cos(cockpitPitch)
    );
    const lookLocal = eyeLocal.clone().addScaledVector(lookDir, 3.0);

    const eyeWorld = eyeLocal.applyMatrix4(car.bodyGroup.matrixWorld);
    const lookWorld = lookLocal.applyMatrix4(car.bodyGroup.matrixWorld);

    // Keep camera roll subtly matched to car's body roll/slope so horizon feels natural
    const upWorld = new THREE.Vector3(0, 1, 0)
      .applyQuaternion(car.bodyGroup.getWorldQuaternion(new THREE.Quaternion()))
      .lerp(new THREE.Vector3(0, 1, 0), 0.55)
      .normalize();

    if (camera.near !== 0.04) {
      camera.near = 0.04;
    }
    camera.fov = THREE.MathUtils.lerp(camera.fov, 66, Math.min(1, dt * 8));
    camera.updateProjectionMatrix();
    camera.up.copy(upWorld);
    camera.position.copy(eyeWorld);
    camera.lookAt(lookWorld);
  } else if (mode === 'Hood') {
    camera.up.set(0, 1, 0);
    if (camera.near !== 0.08) camera.near = 0.08;
    const eyeLocal = new THREE.Vector3(0.0, 1.24, 0.42);
    const lookLocal = new THREE.Vector3(0.0, 0.88, 6.0);
    car.root.updateMatrixWorld(true);
    camera.fov = THREE.MathUtils.lerp(camera.fov, 66, Math.min(1, dt * 8));
    camera.updateProjectionMatrix();
    camera.position.copy(eyeLocal.applyMatrix4(car.bodyGroup.matrixWorld));
    camera.lookAt(lookLocal.applyMatrix4(car.bodyGroup.matrixWorld));
  } else {
    // Free Orbit Showcase Camera
    camera.up.set(0, 1, 0);
    if (camera.near !== 0.08) camera.near = 0.08;
    const desiredPos = new THREE.Vector3(
      carCenter.x + Math.sin(car.heading + orbitYaw) * orbitDist * Math.cos(orbitPitch),
      carCenter.y + orbitDist * Math.sin(orbitPitch),
      carCenter.z + Math.cos(car.heading + orbitYaw) * orbitDist * Math.cos(orbitPitch)
    );
    desiredPos.y = Math.max(world.getGroundHeight(desiredPos.x, desiredPos.z) + 0.4, desiredPos.y);
    camera.fov = THREE.MathUtils.lerp(camera.fov, 50, Math.min(1, dt * 6));
    camera.updateProjectionMatrix();
    camera.position.lerp(desiredPos, Math.min(1, dt * 10));
    camera.lookAt(carCenter);
  }
}

// Main Loop (capped cleanly at 100 FPS)
const TARGET_FPS = 100;
const FRAME_INTERVAL_MS = 1000 / TARGET_FPS;
let lastFrameTime = performance.now();

function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  const elapsedMs = now - lastFrameTime;
  if (elapsedMs < FRAME_INTERVAL_MS) return;

  // Keep steady cadence without drifting behind the frame budget
  lastFrameTime = now - (elapsedMs % FRAME_INTERVAL_MS);
  const dt = Math.min(0.05, elapsedMs / 1000);

  if (car.loaded) {
    car.update(
      dt,
      input,
      (airSecs) => {
        showToast(`AIR TIME ${airSecs.toFixed(1)}s!`);
      },
      () => {
        syncIgnitionUI();
        showToast('ENGINE STALLED! Hold Shift + Press I to restart');
      },
      () => {
        syncIgnitionUI();
        showToast('Engine Started!');
      }
    );

    world.updateProps(dt, car, (evtType, count) => {
      if (evtType === 'cone') {
        statCones.textContent = `${count} / 18`;
        if (count === 18) showToast('ALL 18 CONES CLEARED!');
      } else if (evtType === 'goal') {
        statGoals.textContent = String(count);
        showToast(`GOLAZO! #${count}`);
      }
    });

    // Update Fiat Uno Cluster HUD & Live Clutch Pedal Bar
    const kmh = Math.round(car.getSpeedKmh());
    hudSpeed.textContent = String(kmh);
    hudGear.textContent = car.gear;
    hudRpm.textContent = String(Math.round(car.rpm));
    clutchFill.style.height = `${Math.round(car.clutchPedal * 100)}%`;

    if (!car.engineRunning) {
      shiftPill.textContent = car.crankingTimer > 0 ? 'STARTING…' : 'STALLED';
      shiftPill.classList.add('is-lit');
    } else {
      shiftPill.textContent = 'SHIFT ▲';
      shiftPill.classList.toggle('is-lit', car.shiftLight);
    }

    const rpmFrac = car.engineRunning ? THREE.MathUtils.clamp((car.rpm - 800) / 5700, 0, 1) : 0;
    rpmArc.style.strokeDashoffset = String(348 * (1 - rpmFrac));
    rpmArc.style.stroke = !car.engineRunning ? '#ef4444' : rpmFrac > 0.85 ? '#ef4444' : '#f59e0b';

    // Keep shadow camera centered around car for razor-sharp shadows everywhere!
    world.sun.target.position.copy(car.pos);
    world.sun.target.updateMatrixWorld();
  }

  updateCamera(dt);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
