import { computeBallisticsAtDistance } from './ballistics.js';

export class FiringRange2D {
  constructor(canvas, onTelemetryUpdate) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onTelemetryUpdate = onTelemetryUpdate || (() => {});

    this.weapon = null;
    this.baseStats = null;
    this.builtStats = null;
    this.mode = null;
    this.distanceMeters = 20;
    this.compareOverlay = false;

    this.aimX = 0.5;
    this.aimY = 0.42;
    this.isPointerDown = false;
    this.fireTimer = null;
    this.lastShotTimestamp = 0;

    this.canvas.style.touchAction = 'none';
    this._resetState();
    this._bindEvents();
    this._setupResize();
  }

  _resetState() {
    this.shotsFired = 0;
    this.hits = 0;
    this.totalDamage = 0;
    this.killShot = null;
    this.killTimeMs = null;
    this.firstShotTime = null;
    this.impactsBuilt = [];
    this.impactsBase = [];
    this.recoilOffsetBuilt = { x: 0, y: 0 };
    this.recoilOffsetBase = { x: 0, y: 0 };
    this.ammoRemaining = this.builtStats ? this.builtStats.magSize : 30;
    this.lastHitZone = '—';
  }

  setConfig({ weapon, baseStats, builtStats, mode, distanceMeters, compareOverlay }) {
    const weaponChanged = weapon && (!this.weapon || this.weapon.id !== weapon.id);
    const modeChanged = mode && (!this.mode || this.mode.id !== mode.id);

    if (weapon) this.weapon = weapon;
    if (baseStats) this.baseStats = baseStats;
    if (builtStats) this.builtStats = builtStats;
    if (mode) this.mode = mode;
    if (typeof distanceMeters === 'number') this.distanceMeters = distanceMeters;
    if (typeof compareOverlay === 'boolean') this.compareOverlay = compareOverlay;

    if (weaponChanged || modeChanged) {
      this.resetTarget();
    } else {
      if (this.builtStats && this.ammoRemaining > this.builtStats.magSize) {
        this.ammoRemaining = this.builtStats.magSize;
      }
      this.render();
      this._emitTelemetry();
    }
  }

  resetTarget() {
    this._stopFiring();
    this._resetState();
    this.render();
    this._emitTelemetry();
  }

  _setupResize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    this.resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(() => this.resize());
    });
    this.resizeObserver.observe(parent);
    this.resize();
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(300, parent.clientWidth);
    const h = Math.max(280, parent.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = w;
    this.height = h;
    this.render();
  }

  _bindEvents() {
    const getNormPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: Math.max(0.05, Math.min(0.95, (clientX - rect.left) / rect.width)),
        y: Math.max(0.05, Math.min(0.95, (clientY - rect.top) / rect.height))
      };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.canvas.setPointerCapture?.(e.pointerId);
      const pos = getNormPos(e);
      this.aimX = pos.x;
      this.aimY = pos.y;
      this.isPointerDown = true;
      this._startFiring();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pos = getNormPos(e);
      this.aimX = pos.x;
      this.aimY = pos.y;
      this.render();
    });

    const stop = () => {
      this.isPointerDown = false;
      this._stopFiring();
    };

    this.canvas.addEventListener('pointerup', stop);
    this.canvas.addEventListener('pointercancel', stop);
    this.canvas.addEventListener('pointerleave', () => {
      if (!this.isPointerDown) this.render();
    });
  }

  _startFiring() {
    if (!this.weapon || !this.builtStats || !this.mode) return;
    this._stopFiring();

    const intervalMs = 60000 / Math.max(1, this.builtStats.rpm);
    const now = performance.now();

    // Respect bolt-action cooldown
    if (this.weapon.fireMode === 'bolt-action' && now - this.lastShotTimestamp < intervalMs * 0.85) {
      return;
    }

    this._fireSingleRound();

    if (this.weapon.fireMode !== 'bolt-action') {
      this.fireTimer = setInterval(() => {
        if (!this.isPointerDown || this.ammoRemaining <= 0) {
          this._stopFiring();
          return;
        }
        this._fireSingleRound();
      }, intervalMs);
    }
  }

  _stopFiring() {
    if (this.fireTimer) {
      clearInterval(this.fireTimer);
      this.fireTimer = null;
    }
    // Slight recoil recovery when releasing trigger
    this.recoilOffsetBuilt.x *= 0.25;
    this.recoilOffsetBuilt.y *= 0.25;
    this.recoilOffsetBase.x *= 0.25;
    this.recoilOffsetBase.y *= 0.25;
  }

  /**
   * Compute target silhouette geometry in canvas pixels, scaled gently by engagement distance.
   */
  _getTargetZones() {
    const w = this.width || 600;
    const h = this.height || 380;
    const cx = w * 0.5;
    // Scale silhouette from 1.15x at 5m down to 0.52x at 80m
    const t = Math.max(0, Math.min(1, (this.distanceMeters - 5) / 75));
    const scale = 1.12 - t * 0.56;
    const baseH = Math.min(h * 0.78, 300) * scale;
    const baseW = baseH * 0.44;
    const topY = (h - baseH) * 0.52;

    const headR = baseH * 0.088;
    const head = { cx, cy: topY + headR, r: headR };

    const upperChest = {
      x: cx - baseW * 0.34,
      y: topY + headR * 2.15,
      w: baseW * 0.68,
      h: baseH * 0.22
    };

    const lowerChest = {
      x: cx - baseW * 0.29,
      y: upperChest.y + upperChest.h,
      w: baseW * 0.58,
      h: baseH * 0.18
    };

    const leftArm = {
      x: upperChest.x - baseW * 0.20,
      y: upperChest.y + 4,
      w: baseW * 0.19,
      h: baseH * 0.34
    };

    const rightArm = {
      x: upperChest.x + upperChest.w + baseW * 0.01,
      y: upperChest.y + 4,
      w: baseW * 0.19,
      h: baseH * 0.34
    };

    const leftLeg = {
      x: lowerChest.x,
      y: lowerChest.y + lowerChest.h,
      w: lowerChest.w * 0.46,
      h: baseH * 0.37
    };

    const rightLeg = {
      x: lowerChest.x + lowerChest.w * 0.54,
      y: lowerChest.y + lowerChest.h,
      w: lowerChest.w * 0.46,
      h: baseH * 0.37
    };

    return { scale, head, upperChest, lowerChest, limbs: [leftArm, rightArm, leftLeg, rightLeg] };
  }

  _hitTest(px, py, zones) {
    const dx = px - zones.head.cx;
    const dy = py - zones.head.cy;
    if (dx * dx + dy * dy <= zones.head.r * zones.head.r) return 'head';

    const inRect = (r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
    if (inRect(zones.upperChest)) return 'upperChest';
    if (inRect(zones.lowerChest)) return 'lowerChest';
    for (const limb of zones.limbs) {
      if (inRect(limb)) return 'limbs';
    }
    return null;
  }

  _bsaRadiusPx(spreadDeg) {
    // Convert angular spread (degrees) + engagement distance into visual pixel radius on canvas
    const distFactor = 0.45 + (this.distanceMeters / 80) * 1.45;
    return Math.max(3, spreadDeg * 24 * distFactor);
  }

  _fireSingleRound() {
    if (this.ammoRemaining <= 0) return;

    const now = performance.now();
    this.lastShotTimestamp = now;
    if (this.firstShotTime === null) this.firstShotTime = now;

    this.ammoRemaining--;
    this.shotsFired++;

    const w = this.width || 600;
    const h = this.height || 380;
    const zones = this._getTargetZones();
    const distScale = 0.65 + (this.distanceMeters / 80) * 0.9;

    // Built shot recoil & BSA
    const bsaBuilt = this._bsaRadiusPx(this.builtStats.adsSpreadScore);
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * bsaBuilt;

    const impactX = this.aimX * w + this.recoilOffsetBuilt.x + Math.cos(angle) * radius;
    const impactY = this.aimY * h + this.recoilOffsetBuilt.y + Math.sin(angle) * radius;

    const hitZone = this._hitTest(impactX, impactY, zones);
    let dmg = 0;

    if (hitZone) {
      this.hits++;
      const bal = computeBallisticsAtDistance(this.weapon, this.builtStats, this.mode, this.distanceMeters, hitZone);
      dmg = bal.damagePerShot;
      this.totalDamage = +(this.totalDamage + dmg).toFixed(1);
      this.lastHitZone =
        hitZone === 'head'
          ? 'Head'
          : hitZone === 'upperChest'
          ? 'Upper Chest'
          : hitZone === 'lowerChest'
          ? 'Lower Chest'
          : 'Limbs';

      if (this.killShot === null && this.totalDamage >= this.mode.hp) {
        this.killShot = this.shotsFired;
        const travelMs = this.mode.applyBulletTravelTime
          ? Math.round((this.distanceMeters / Math.max(1, this.builtStats.bulletSpeedMs)) * 1000)
          : 0;
        this.killTimeMs = Math.round(now - this.firstShotTime + travelMs);
      }
    } else {
      this.lastHitZone = 'Miss';
    }

    this.impactsBuilt.push({ x: impactX, y: impactY, hit: Boolean(hitZone), zone: hitZone, dmg });

    // Advance built recoil for next shot
    this.recoilOffsetBuilt.y -= this.builtStats.verticalRecoil * 4.4 * distScale;
    this.recoilOffsetBuilt.x += (Math.random() - 0.5) * 2 * this.builtStats.horizontalRecoil * 3.8 * distScale;

    // Optional Base comparison ghost shot
    if (this.compareOverlay && this.baseStats) {
      const bsaBase = this._bsaRadiusPx(this.baseStats.adsSpreadScore);
      const bAngle = Math.random() * Math.PI * 2;
      const bRad = Math.sqrt(Math.random()) * bsaBase;
      const bx = this.aimX * w + this.recoilOffsetBase.x + Math.cos(bAngle) * bRad;
      const by = this.aimY * h + this.recoilOffsetBase.y + Math.sin(bAngle) * bRad;
      this.impactsBase.push({ x: bx, y: by });

      this.recoilOffsetBase.y -= this.baseStats.verticalRecoil * 4.4 * distScale;
      this.recoilOffsetBase.x += (Math.random() - 0.5) * 2 * this.baseStats.horizontalRecoil * 3.8 * distScale;
    }

    this.render();
    this._emitTelemetry();
  }

  _emitTelemetry() {
    const targetHp = this.mode?.hp ?? 100;
    const accuracy = this.shotsFired > 0 ? Math.round((this.hits / this.shotsFired) * 100) : 0;
    this.onTelemetryUpdate({
      shotsFired: this.shotsFired,
      hits: this.hits,
      accuracy,
      totalDamage: this.totalDamage,
      targetHp,
      hpRemaining: Math.max(0, +(targetHp - this.totalDamage).toFixed(1)),
      ammoRemaining: this.ammoRemaining,
      magSize: this.builtStats?.magSize ?? 30,
      killShot: this.killShot,
      killTimeMs: this.killTimeMs,
      lastHitZone: this.lastHitZone
    });
  }

  render() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const w = this.width || 600;
    const h = this.height || 380;

    ctx.clearRect(0, 0, w, h);

    // Tactical dark firing range backdrop
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 30, w * 0.5, h * 0.5, w * 0.72);
    grad.addColorStop(0, '#131a27');
    grad.addColorStop(1, '#090d14');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle range grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const gridStep = 32;
    for (let x = gridStep; x < w; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = gridStep; y < h; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Distance label watermark
    ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`RANGE: ${this.distanceMeters}m  |  TARGET HP: ${this.mode?.hp ?? 100}`, 14, 22);

    // Target Silhouette
    const zones = this._getTargetZones();

    // Limbs
    ctx.fillStyle = 'rgba(71, 85, 105, 0.38)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1.25;
    for (const r of zones.limbs) {
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }

    // Lower Chest
    ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.6)';
    ctx.fillRect(zones.lowerChest.x, zones.lowerChest.y, zones.lowerChest.w, zones.lowerChest.h);
    ctx.strokeRect(zones.lowerChest.x, zones.lowerChest.y, zones.lowerChest.w, zones.lowerChest.h);

    // Upper Chest
    ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
    ctx.fillRect(zones.upperChest.x, zones.upperChest.y, zones.upperChest.w, zones.upperChest.h);
    ctx.strokeRect(zones.upperChest.x, zones.upperChest.y, zones.upperChest.w, zones.upperChest.h);

    // Head
    ctx.beginPath();
    ctx.arc(zones.head.cx, zones.head.cy, zones.head.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(239, 68, 68, 0.32)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.9)';
    ctx.stroke();

    // Base comparison impacts (if overlay enabled)
    if (this.compareOverlay) {
      for (const pt of this.impactsBase) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // Built impacts
    for (const pt of this.impactsBuilt) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.hit ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = pt.zone === 'head' ? '#ef4444' : pt.hit ? '#38bdf8' : 'rgba(148,163,184,0.5)';
      ctx.fill();
      if (pt.hit) {
        ctx.strokeStyle = '#0b0f17';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Crosshair + BSA Cone
    const cx = this.aimX * w + this.recoilOffsetBuilt.x;
    const cy = this.aimY * h + this.recoilOffsetBuilt.y;

    if (this.compareOverlay && this.baseStats) {
      const baseR = this._bsaRadiusPx(this.baseStats.adsSpreadScore);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(this.aimX * w + this.recoilOffsetBase.x, this.aimY * h + this.recoilOffsetBase.y, baseR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
    }

    if (this.builtStats) {
      const builtR = this._bsaRadiusPx(this.builtStats.adsSpreadScore);
      ctx.beginPath();
      ctx.arc(cx, cy, builtR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Crosshair reticle
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy);
    ctx.lineTo(cx - 3, cy);
    ctx.moveTo(cx + 3, cy);
    ctx.lineTo(cx + 9, cy);
    ctx.moveTo(cx, cy - 9);
    ctx.lineTo(cx, cy - 3);
    ctx.moveTo(cx, cy + 3);
    ctx.lineTo(cx, cy + 9);
    ctx.stroke();

    // Eliminated banner
    if (this.killShot !== null) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.7)';
      ctx.lineWidth = 1.2;
      const bw = 270;
      const bh = 30;
      const bx = (w - bw) / 2;
      const by = h - 42;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = '#34d399';
      ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`TARGET ELIMINATED — ${this.killShot} SHOTS (${this.killTimeMs}ms)`, w / 2, by + 19);
      ctx.textAlign = 'start';
    }
  }
}
