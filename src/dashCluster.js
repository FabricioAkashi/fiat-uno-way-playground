import * as THREE from 'three';

// Live 3D In-Dash Fiat Novo Uno Way Instrument Cluster (CanvasTexture mounted inside the binnacle)
// Approved symmetrical layout: Left Tachometer (0-8k RPM) · Big Central Amber LCD · Right Speedometer (0-200 km/h)
export class InDashCluster {
  constructor() {
    this.width = 1024;
    this.height = 440;

    // Offscreen static dial face cache (bezel, ticks, numerals, redline — drawn once!)
    this.staticCanvas = document.createElement('canvas');
    this.staticCanvas.width = this.width;
    this.staticCanvas.height = this.height;
    this._renderStaticLayer(this.staticCanvas.getContext('2d'));

    // Dynamic live canvas composited at ~30 Hz
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;

    // Plane sized to fit cleanly inside the 3D arched binnacle hood (28.4 x 11.4 cm)
    // Transparent outside the semi-elliptical aperture so zero corners poke out of the curved arch!
    const geo = new THREE.PlaneGeometry(0.284, 0.114);
    this.material = new THREE.MeshStandardMaterial({
      map: this.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.texture,
      emissiveIntensity: 0.92,
      roughness: 0.18,
      metalness: 0.05,
      transparent: true,
      alphaTest: 0.08,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'Interior_Live_Dash_Cluster';
    // Placed inside driver binnacle (X=+0.34, Y=0.954, Z=+0.526), facing -Z toward driver and tilted slightly up
    this.mesh.position.set(0.34, 0.954, 0.526);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.set(-THREE.MathUtils.degToRad(12), Math.PI, 0);

    this.odoKm = 142850.0;
    this._accum = 0;

    // Initial idle render
    this.render({
      rpm: 850,
      speedKmh: 0,
      gear: 'N',
      transmission: 'manual',
      lightsOn: true,
      handbrake: false,
      engineRunning: true,
      cranking: false,
      shiftLight: false,
    });
  }

  _polar(cx, cy, r, deg) {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  _drawDialStatic(ctx, cx, cy, r) {
    const faceGrad = ctx.createRadialGradient(cx, cy - r * 0.25, r * 0.1, cx, cy, r);
    faceGrad.addColorStop(0, '#1b1e24');
    faceGrad.addColorStop(0.76, '#0e1014');
    faceGrad.addColorStop(1, '#07080a');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = faceGrad;
    ctx.fill();

    const ringGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    ringGrad.addColorStop(0, '#d8dde6');
    ringGrad.addColorStop(0.45, '#8f98a6');
    ringGrad.addColorStop(1, '#4f5561');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = r * 0.08;
    ctx.strokeStyle = ringGrad;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.stroke();
  }

  _renderStaticLayer(ctx) {
    const W = this.width;
    const H = this.height;
    ctx.clearRect(0, 0, W, H);

    // Semi-elliptical dark cluster backing matching the 3D binnacle arch interior
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(W * 0.5, H - 10, 496, 418, 0, Math.PI, 0, false);
    ctx.closePath();
    ctx.fillStyle = '#090b0e';
    ctx.fill();
    ctx.clip();

    // --- LEFT DIAL: TACHOMETER (0-8 x1000 RPM) ---
    const tCx = 242;
    const tCy = 270;
    const tR = 114;
    this._drawDialStatic(ctx, tCx, tCy, tR);

    const aStart = ((-135 + (6 / 8) * 270 - 90) * Math.PI) / 180;
    const aEnd = ((-135 + 270 - 90) * Math.PI) / 180;
    ctx.beginPath();
    ctx.arc(tCx, tCy, tR * 0.82, aStart, aEnd);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#dc2626';
    ctx.stroke();

    for (let i = 0; i <= 16; i++) {
      const deg = -135 + (i / 16) * 270;
      const major = i % 2 === 0;
      const val = i / 2;
      const isRed = val >= 6;
      const [x1, y1] = this._polar(tCx, tCy, tR * (major ? 0.70 : 0.77), deg);
      const [x2, y2] = this._polar(tCx, tCy, tR * 0.88, deg);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineWidth = major ? 3.5 : 1.9;
      ctx.lineCap = 'round';
      ctx.strokeStyle = isRed ? '#ef4444' : major ? '#f4f7fb' : '#858f9e';
      ctx.stroke();

      if (major) {
        const [tx, ty] = this._polar(tCx, tCy, tR * 0.54, deg);
        ctx.fillStyle = isRed ? '#f87171' : '#eef2f7';
        ctx.font = '700 22px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(val), tx, ty);
      }
    }
    ctx.fillStyle = '#8b95a5';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RPM', tCx, tCy + tR * 0.36);
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('x1000', tCx, tCy + tR * 0.52);

    // --- RIGHT DIAL: SPEEDOMETER (0-200 km/h) ---
    const sCx = 782;
    const sCy = 270;
    const sR = 114;
    this._drawDialStatic(ctx, sCx, sCy, sR);

    for (let v = 0; v <= 200; v += 10) {
      const deg = -135 + (v / 200) * 270;
      const major = v % 20 === 0;
      const [x1, y1] = this._polar(sCx, sCy, sR * (major ? 0.71 : 0.78), deg);
      const [x2, y2] = this._polar(sCx, sCy, sR * 0.88, deg);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineWidth = major ? 3.5 : 1.8;
      ctx.lineCap = 'round';
      ctx.strokeStyle = major ? '#f7f9fc' : '#858f9e';
      ctx.stroke();

      if (v % 40 === 0) {
        const [tx, ty] = this._polar(sCx, sCy, sR * 0.52, deg);
        ctx.fillStyle = '#eef2f7';
        ctx.font = '700 20px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(v), tx, ty);
      }
    }
    ctx.fillStyle = '#9aa4b2';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('km/h', sCx, sCy + sR * 0.38);
    ctx.fillStyle = '#6c7585';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillText('UNO WAY', sCx, sCy + sR * 0.56);

    // --- CENTER AMBER LCD OUTER BEZEL ---
    const lx = 386;
    const ly = 136;
    const lw = 252;
    const lh = 228;
    const bGrad = ctx.createLinearGradient(lx, ly, lx + lw, ly + lh);
    bGrad.addColorStop(0, '#c2c8d2');
    bGrad.addColorStop(0.5, '#6d7582');
    bGrad.addColorStop(1, '#3f454f');
    ctx.fillStyle = '#0c0e12';
    ctx.strokeStyle = bGrad;
    ctx.lineWidth = 4;
    this._roundRect(ctx, lx - 6, ly - 6, lw + 12, lh + 12, 18);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  _drawNeedle(ctx, cx, cy, r, deg) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(((deg - 90) * Math.PI) / 180);

    ctx.shadowColor = 'rgba(255, 72, 24, 0.85)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(-r * 0.14, -4.6);
    ctx.lineTo(r * 0.80, -1.6);
    ctx.lineTo(r * 0.85, 0);
    ctx.lineTo(r * 0.80, 1.6);
    ctx.lineTo(-r * 0.14, 4.6);
    ctx.closePath();
    ctx.fillStyle = '#ff3d1a';
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(-r * 0.08, 0);
    ctx.lineTo(r * 0.78, 0);
    ctx.strokeStyle = '#ff9c7a';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.15, 0, Math.PI * 2);
    ctx.fillStyle = '#1b1e24';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#6c7482';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.055, 0, Math.PI * 2);
    ctx.fillStyle = '#3c424d';
    ctx.fill();
  }

  update(dt, state) {
    // Accumulate real odometer distance driven
    if (state.speedKmh > 0.2) {
      this.odoKm += (state.speedKmh / 3600) * dt;
    }
    this._accum += dt;
    if (this._accum < 0.032) return; // smooth ~31 Hz redraw cadence
    this._accum = 0;
    this.render(state);
  }

  render(state) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;

    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(this.staticCanvas, 0, 0);

    const stalled = !state.engineRunning && !state.cranking;
    const rpm = stalled ? 0 : Math.max(0, state.rpm);
    const speed = Math.round(state.speedKmh);

    // 1. Top Telltale Warning Strip (Lights, Handbrake, Battery, Oil)
    const items = [
      { label: '≡D', active: state.lightsOn, color: '#22c55e', dx: -86 },
      { label: '(P)', active: state.handbrake, color: '#ef4444', dx: -28 },
      { label: 'BATT', active: stalled, color: '#ef4444', dx: 30 },
      { label: 'OIL', active: stalled, color: '#ef4444', dx: 86 },
    ];
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 17px ui-monospace, monospace';
    for (const it of items) {
      ctx.shadowColor = it.active ? it.color : 'transparent';
      ctx.shadowBlur = it.active ? 10 : 0;
      ctx.fillStyle = it.active ? it.color : 'rgba(255,255,255,0.14)';
      ctx.fillText(it.label, W * 0.5 + it.dx, 92);
    }
    ctx.restore();

    // 2. Central Big Fiat Amber LCD
    const x = 386;
    const y = 136;
    const w = 252;
    const h = 228;

    ctx.save();
    const bg = ctx.createLinearGradient(x, y, x, y + h);
    if (stalled) {
      bg.addColorStop(0, '#450d0d');
      bg.addColorStop(1, '#260707');
    } else {
      bg.addColorStop(0, '#e5850b');
      bg.addColorStop(1, '#be5a08');
    }
    ctx.fillStyle = bg;
    this._roundRect(ctx, x, y, w, h, 12);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.42)';
    ctx.lineWidth = 5;
    this._roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 10);
    ctx.stroke();

    const ink = stalled ? '#fecaca' : '#1b0d02';
    const inkDim = stalled ? 'rgba(254,202,202,0.34)' : 'rgba(27,13,2,0.26)';

    // Header row
    ctx.fillStyle = ink;
    ctx.font = '800 18px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(state.transmission === 'manual' ? 'MT 1.0' : 'AT 1.0', x + 14, y + 11);

    ctx.textAlign = 'right';
    ctx.font = '800 17px ui-monospace, monospace';
    if (stalled) {
      ctx.fillText('STALL!', x + w - 14, y + 11);
    } else if (state.cranking) {
      ctx.fillText('START', x + w - 14, y + 11);
    } else if (state.shiftLight) {
      ctx.fillText('SHIFT ▲', x + w - 14, y + 11);
    } else {
      ctx.fillText('FER4R10', x + w - 14, y + 11);
    }

    ctx.fillStyle = inkDim;
    ctx.fillRect(x + 12, y + 38, w - 24, 2);

    // Big Gear + Digital Speed
    ctx.fillStyle = ink;
    ctx.font = '900 78px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(state.gear), x + 18, y + 90);

    ctx.textAlign = 'right';
    ctx.font = '900 54px ui-monospace, monospace';
    ctx.fillText(String(speed), x + w - 14, y + 80);
    ctx.font = '800 16px ui-monospace, monospace';
    ctx.fillText('km/h', x + w - 14, y + 114);

    ctx.fillStyle = inkDim;
    ctx.fillRect(x + 12, y + 136, w - 24, 2);

    // Segmented Fuel (F) & Coolant Temp (C) bars
    const barY = y + 151;
    ctx.fillStyle = ink;
    ctx.font = '800 16px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('F', x + 14, barY + 7);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i < 5 ? ink : inkDim;
      ctx.fillRect(x + 32 + i * 14, barY, 10, 14);
    }

    ctx.fillStyle = ink;
    ctx.fillText('C', x + 134, barY + 7);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i < 3 ? ink : inkDim;
      ctx.fillRect(x + 152 + i * 14, barY, 10, 14);
    }

    // Bottom RPM & Live Odometer
    ctx.fillStyle = inkDim;
    ctx.fillRect(x + 12, y + h - 40, w - 24, 2);

    ctx.fillStyle = ink;
    ctx.font = '700 16px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(rpm)} RPM`, x + 14, y + h - 20);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.floor(this.odoKm)} km`, x + w - 14, y + h - 20);
    ctx.restore();

    // 3. Sweeping Analog Needles (Left Tacho & Right Speedo)
    const tachoDeg = -135 + Math.min(1, rpm / 8000) * 270;
    const speedoDeg = -135 + Math.min(1, state.speedKmh / 200) * 270;
    this._drawNeedle(ctx, 242, 270, 114, tachoDeg);
    this._drawNeedle(ctx, 782, 270, 114, speedoDeg);

    this.texture.needsUpdate = true;
  }
}
