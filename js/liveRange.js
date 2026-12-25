import { computeBallisticsAtDistance } from './ballistics.js';

const PB_STORAGE_KEY = 'codm_live_range_pb_v1';
const LANE_DISTANCES = [10, 20, 40];

export class LiveTargetRange {
  constructor(canvas, audioEngine, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.audio = audioEngine;
    this.onHudUpdate = callbacks.onHudUpdate || (() => {});
    this.onDrillComplete = callbacks.onDrillComplete || (() => {});

    this.weapon = null;
    this.stats = null;
    this.mode = null;
    this.opticVisual = null;
    this.silenced = false;

    this.subMode = 'free'; // 'free' | 'drill'
    this.behavior = 'static'; // 'static' | 'strafe' | 'peek' | 'popup'
    this.sensitivity = 1.0;
    this.active = false;

    // Aim & gunplay state
    this.aimX = 0.5;
    this.aimY = 0.48;
    this.adsHeld = false;
    this.adsToggled = false;
    this.adsProgress = 0; // 0 = hipfire, 1 = full ADS
    this.isFiring = false;
    this.oneTapFiring = false;

    this.ammo = 30;
    this.reloading = false;
    this.reloadElapsed = 0;
    this.fireCooldown = 0;
    this.muzzleFlashTimer = 0;

    // Multi-touch pointer tracking
    this.aimPointerId = null;
    this.lastTouchX = 0;
    this.lastTouchY = 0;
    this.pointerLocked = false;

    // Entities
    this.targets = [];
    this.tracers = [];
    this.particles = [];
    this.floaters = [];
    this.casings = [];
    this.hitmarker = { timer: 0, kind: 'body', size: 1 };

    // Drill / session metrics
    this.drillRunning = false;
    this.drillTimeLeft = 60.0;
    this.statsCounters = this._freshCounters();

    this.width = 640;
    this.height = 360;
    this._lastFrame = performance.now();
    this._rafId = null;

    this.canvas.style.touchAction = 'none';
    this._bindEvents();
    this._setupResize();
  }

  _freshCounters() {
    return {
      elims: 0,
      shots: 0,
      hits: 0,
      headshots: 0,
      ttkSamples: [],
      streak: 0,
      bestStreak: 0
    };
  }

  setActive(active) {
    this.active = Boolean(active);
    if (this.active) {
      this.resize();
      if (!this._rafId) {
        this._lastFrame = performance.now();
        this._loop();
      }
    } else {
      this.setFiring(false);
      this.setOneTapFire(false);
      this.setAdsHeld(false);
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
    }
  }

  setConfig({ weapon, stats, mode, opticVisual, silenced, subMode, behavior, sensitivity }) {
    const weaponChanged = weapon && (!this.weapon || this.weapon.id !== weapon.id);
    const modeChanged = mode && (!this.mode || this.mode.id !== mode.id);
    const prevMag = this.stats?.magSize;

    if (weapon) this.weapon = weapon;
    if (stats) this.stats = stats;
    if (mode) this.mode = mode;
    if (opticVisual !== undefined) this.opticVisual = opticVisual;
    if (typeof silenced === 'boolean') this.silenced = silenced;
    if (subMode) this.subMode = subMode;
    if (behavior) this.behavior = behavior;
    if (typeof sensitivity === 'number') this.sensitivity = sensitivity;

    const safeMag = Number.isFinite(this.stats?.magSize) && this.stats.magSize > 0 ? this.stats.magSize : 30;
    if (weaponChanged || modeChanged || this.targets.length === 0) {
      this.resetRange();
    } else if (prevMag !== safeMag || !Number.isFinite(this.ammo)) {
      this.ammo = safeMag;
      this.reloading = false;
      this.reloadElapsed = 0;
    }
    this._emitHud();
  }

  resetRange() {
    this.reloading = false;
    this.reloadElapsed = 0;
    this.fireCooldown = 0;
    this.ammo = this.stats?.magSize ?? 30;
    this.tracers = [];
    this.particles = [];
    this.floaters = [];
    this.casings = [];
    this.statsCounters = this._freshCounters();
    this._spawnInitialTargets();
    this._emitHud();
  }

  startDrill() {
    this.subMode = 'drill';
    this.drillRunning = true;
    this.drillTimeLeft = 60.0;
    this.resetRange();
  }

  stopDrill() {
    this.drillRunning = false;
    this.setFiring(false);
    this.setOneTapFire(false);
  }

  getPersonalBest(weaponId, modeId) {
    try {
      const all = JSON.parse(localStorage.getItem(PB_STORAGE_KEY) || '{}');
      return all[`${weaponId}_${modeId}`] || null;
    } catch {
      return null;
    }
  }

  _savePersonalBest(elims, acc, hsPct, avgTtk) {
    if (!this.weapon || !this.mode) return false;
    const key = `${this.weapon.id}_${this.mode.id}`;
    try {
      const all = JSON.parse(localStorage.getItem(PB_STORAGE_KEY) || '{}');
      const prev = all[key];
      if (!prev || elims > prev.elims) {
        all[key] = { elims, acc, hsPct, avgTtk, date: new Date().toISOString().slice(0, 10) };
        localStorage.setItem(PB_STORAGE_KEY, JSON.stringify(all));
        return true;
      }
    } catch {
      // ignore storage errors
    }
    return false;
  }

  /* External Control Triggers (used by Desktop keys & Mobile Multi-Touch Thumb Buttons) */
  setFiring(down) {
    this.isFiring = Boolean(down);
    if (down) this.audio?.unlock();
  }

  setOneTapFire(down) {
    this.oneTapFiring = Boolean(down);
    this.isFiring = Boolean(down);
    if (down) this.audio?.unlock();
  }

  setAdsHeld(down) {
    this.adsHeld = Boolean(down);
  }

  toggleAds() {
    this.adsToggled = !this.adsToggled;
    return this.adsToggled;
  }

  triggerReload() {
    if (!this.stats || this.reloading || this.ammo >= this.stats.magSize) return;
    this.reloading = true;
    this.reloadElapsed = 0;
    this.audio?.playReloadStart();
    this._emitHud();
  }

  requestPointerLock() {
    this.canvas.requestPointerLock?.();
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
    const w = Math.max(260, parent.clientWidth);
    const h = Math.max(180, parent.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = w;
    this.height = h;
  }

  _bindEvents() {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      this._emitHud();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.audio?.unlock();

      if (e.pointerType === 'touch') {
        // Dedicated aim finger on canvas (independent of right-side thumb buttons)
        if (this.aimPointerId === null) {
          this.aimPointerId = e.pointerId;
          this.lastTouchX = e.clientX;
          this.lastTouchY = e.clientY;
          this.canvas.setPointerCapture?.(e.pointerId);
        }
        return;
      }

      // Desktop mouse
      const rect = this.canvas.getBoundingClientRect();
      if (!this.pointerLocked) {
        this.aimX = Math.max(0.04, Math.min(0.96, (e.clientX - rect.left) / rect.width));
        this.aimY = Math.max(0.06, Math.min(0.94, (e.clientY - rect.top) / rect.height));
      }
      if (e.button === 2) {
        this.setAdsHeld(true);
      } else if (e.button === 0) {
        this.setFiring(true);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId !== this.aimPointerId) return;
        const dx = (e.clientX - this.lastTouchX) / Math.max(200, this.width);
        const dy = (e.clientY - this.lastTouchY) / Math.max(150, this.height);
        this.lastTouchX = e.clientX;
        this.lastTouchY = e.clientY;
        const sens = this.sensitivity * (this.adsProgress > 0.5 ? 0.72 : 1.15);
        this.aimX = Math.max(0.04, Math.min(0.96, this.aimX + dx * sens));
        this.aimY = Math.max(0.06, Math.min(0.94, this.aimY + dy * sens));
        return;
      }

      if (this.pointerLocked) {
        const sens = 0.0014 * this.sensitivity * (this.adsProgress > 0.5 ? 0.7 : 1.0);
        this.aimX = Math.max(0.04, Math.min(0.96, this.aimX + e.movementX * sens));
        this.aimY = Math.max(0.06, Math.min(0.94, this.aimY + e.movementY * sens));
      } else {
        const rect = this.canvas.getBoundingClientRect();
        this.aimX = Math.max(0.04, Math.min(0.96, (e.clientX - rect.left) / rect.width));
        this.aimY = Math.max(0.06, Math.min(0.94, (e.clientY - rect.top) / rect.height));
      }
    });

    const releasePointer = (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === this.aimPointerId) this.aimPointerId = null;
        return;
      }
      if (e.button === 2) this.setAdsHeld(false);
      else if (e.button === 0) this.setFiring(false);
    };

    this.canvas.addEventListener('pointerup', releasePointer);
    this.canvas.addEventListener('pointercancel', releasePointer);
    window.addEventListener('mouseup', () => {
      this.setFiring(false);
      this.setAdsHeld(false);
    });
  }

  _spawnInitialTargets() {
    this.targets = LANE_DISTANCES.map((dist, idx) => this._createTarget(dist, idx));
  }

  _createTarget(distanceMeters, laneIndex) {
    const modeHp = this.mode?.hp ?? 100;
    const baseHp = 100;
    const armorMax = Math.max(0, modeHp - baseHp);
    const laneCenterX = [0.24, 0.50, 0.76][laneIndex % 3];

    return {
      id: Math.random().toString(36).slice(2, 8),
      laneIndex,
      distanceMeters,
      x: laneCenterX + (Math.random() - 0.5) * 0.05,
      baseX: laneCenterX,
      vx: (Math.random() > 0.5 ? 1 : -1) * (0.11 + laneIndex * 0.02),
      crouch: 0, // 0 standing, 1 crouched
      crouchPhase: Math.random() * Math.PI * 2,
      popupState: 1, // 1 up, 0 down
      popupTimer: 1.5 + Math.random() * 2.5,
      hp: baseHp,
      maxHp: baseHp,
      armor: armorMax,
      maxArmor: armorMax,
      firstHitTime: null,
      hitFlash: 0
    };
  }

  _getTargetRects(t) {
    // Perspective depth projection from distance (10m..50m)
    const depthNorm = Math.max(0, Math.min(1, (t.distanceMeters - 8) / 48));
    const scale = 1.05 - depthNorm * 0.58;
    const zoom = 1 + this.adsProgress * this._getZoomFactor();

    // Transform around aim point when zooming in ADS
    const projX = (t.x - this.aimX) * zoom + 0.5;
    const horizonY = 0.42;
    const baseFloorY = 0.86 - depthNorm * 0.24;
    const projFloorY = (baseFloorY - this.aimY) * zoom + 0.5;

    const totalH = Math.min(this.height * 0.58, 220) * scale * zoom * (1 - t.crouch * 0.28);
    const totalW = totalH * 0.42;
    const cx = projX * this.width;
    const bottomY = projFloorY * this.height;
    const topY = bottomY - totalH;

    const headR = totalH * 0.095;
    const head = { cx, cy: topY + headR, r: headR };
    const upperChest = { x: cx - totalW * 0.36, y: topY + headR * 2.1, w: totalW * 0.72, h: totalH * 0.23 };
    const lowerChest = { x: cx - totalW * 0.30, y: upperChest.y + upperChest.h, w: totalW * 0.60, h: totalH * 0.19 };
    const leftArm = { x: upperChest.x - totalW * 0.20, y: upperChest.y + 2, w: totalW * 0.19, h: totalH * 0.33 };
    const rightArm = { x: upperChest.x + upperChest.w + totalW * 0.01, y: upperChest.y + 2, w: totalW * 0.19, h: totalH * 0.33 };
    const leftLeg = { x: lowerChest.x, y: lowerChest.y + lowerChest.h, w: lowerChest.w * 0.46, h: totalH * 0.36 };
    const rightLeg = { x: lowerChest.x + lowerChest.w * 0.54, y: lowerChest.y + lowerChest.h, w: lowerChest.w * 0.46, h: totalH * 0.36 };

    return { cx, topY, bottomY, totalH, totalW, head, upperChest, lowerChest, limbs: [leftArm, rightArm, leftLeg, rightLeg], horizonY };
  }

  _getZoomFactor() {
    if (this.opticVisual === 'optic_sniper' || this.weapon?.archetype === 'SNIPER') return 0.62;
    if (this.opticVisual === 'optic_scope_mid') return 0.38;
    if (this.opticVisual === 'optic_holo') return 0.22;
    if (this.opticVisual === 'optic_reddot') return 0.18;
    return 0.14;
  }

  _hitTestTarget(px, py, rects) {
    const dx = px - rects.head.cx;
    const dy = py - rects.head.cy;
    if (dx * dx + dy * dy <= rects.head.r * rects.head.r) return 'head';

    const inR = (r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
    if (inR(rects.upperChest)) return 'upperChest';
    if (inR(rects.lowerChest)) return 'lowerChest';
    for (const l of rects.limbs) {
      if (inR(l)) return 'limbs';
    }
    return null;
  }

  _fireRound() {
    if (!this.weapon || !this.stats || !this.mode) return;
    if (this.reloading || this.ammo <= 0) return;

    this.ammo--;
    this.statsCounters.shots++;
    this.fireCooldown = 60 / Math.max(1, this.stats.rpm);
    this.muzzleFlashTimer = 0.055;

    this.audio?.playShot({ archetype: this.weapon.archetype, silenced: this.silenced });

    // Eject brass casing
    this.casings.push({
      x: this.width * 0.64,
      y: this.height * 0.84,
      vx: 140 + Math.random() * 90,
      vy: -170 - Math.random() * 80,
      rot: Math.random() * Math.PI,
      vrot: 10 + Math.random() * 8,
      life: 0.65
    });

    // Compute dynamic BSA spread interpolated by ADS progress
    const currentSpreadDeg =
      this.stats.hipfireSpreadScore * (1 - this.adsProgress) +
      this.stats.adsSpreadScore * this.adsProgress;
    const spreadPx = Math.max(2, currentSpreadDeg * 16);
    const angle = Math.random() * Math.PI * 2;
    const rad = Math.sqrt(Math.random()) * spreadPx;

    // Crosshair is centered when zoomed in ADS, or at aimX/aimY in hipfire
    const crossX = (this.aimX * (1 - this.adsProgress) + 0.5 * this.adsProgress) * this.width;
    const crossY = (this.aimY * (1 - this.adsProgress) + 0.5 * this.adsProgress) * this.height;
    const shotX = crossX + Math.cos(angle) * rad;
    const shotY = crossY + Math.sin(angle) * rad;

    // Apply interactive recoil kick to aim point (player can drag down to counter!)
    const recScale = 0.014 * (1 - this.adsProgress * 0.2);
    this.aimY = Math.max(0.05, this.aimY - this.stats.verticalRecoil * recScale);
    this.aimX = Math.max(
      0.04,
      Math.min(0.96, this.aimX + (Math.random() - 0.5) * 2 * this.stats.horizontalRecoil * recScale * 0.85)
    );

    // Check BR projectile travel time vs MP instant hitscan
    const useBallisticFlight = Boolean(this.mode.applyBulletTravelTime);

    // Sort targets front-to-back (closest first)
    const sorted = [...this.targets].sort((a, b) => a.distanceMeters - b.distanceMeters);

    if (!useBallisticFlight) {
      this._resolveImpact(shotX, shotY, sorted);
      // Visual hitscan tracer
      this.tracers.push({
        x0: this.width * 0.58,
        y0: this.height * 0.94,
        x1: shotX,
        y1: shotY,
        life: 0.09,
        maxLife: 0.09,
        isProjectile: false
      });
    } else {
      // Spawn ballistic tracer traveling at bulletSpeedMs (requires leading distant moving targets!)
      const estDist = 25;
      const travelSec = Math.max(0.03, estDist / Math.max(100, this.stats.bulletSpeedMs));
      this.tracers.push({
        x0: this.width * 0.58,
        y0: this.height * 0.94,
        x1: shotX,
        y1: shotY,
        elapsed: 0,
        travelSec,
        isProjectile: true,
        resolved: false
      });
    }

    if (this.ammo <= 0) {
      this.triggerReload();
    }
    this._emitHud();
  }

  _resolveImpact(px, py, sortedTargets) {
    let hitAny = false;
    for (const t of sortedTargets) {
      if (t.popupState < 0.5) continue;
      const rects = this._getTargetRects(t);
      const zone = this._hitTestTarget(px, py, rects);
      if (!zone) continue;

      hitAny = true;
      this.statsCounters.hits++;
      if (zone === 'head') this.statsCounters.headshots++;
      if (t.firstHitTime === null) t.firstHitTime = performance.now();
      t.hitFlash = 0.14;

      const bal = computeBallisticsAtDistance(this.weapon, this.stats, this.mode, t.distanceMeters, zone);
      let dmg = bal.damagePerShot;

      let hitKind = zone === 'head' ? 'head' : 'body';
      let brokeArmor = false;

      if (t.armor > 0) {
        if (zone !== 'head') hitKind = 'armor';
        const absorbed = Math.min(t.armor, dmg);
        t.armor = +(t.armor - absorbed).toFixed(1);
        dmg = +(dmg - absorbed).toFixed(1);
        if (t.armor <= 0) {
          brokeArmor = true;
          this.audio?.playArmorBreak();
          this._spawnShatterParticles(px, py, '#38bdf8', 12);
        }
      }

      if (dmg > 0) {
        t.hp = Math.max(0, +(t.hp - dmg).toFixed(1));
      }

      this.hitmarker = { timer: 0.18, kind: hitKind, size: zone === 'head' ? 1.35 : 1.0 };
      this.audio?.playHitmarker(hitKind);

      // Floating damage number
      this.floaters.push({
        x: px + (Math.random() - 0.5) * 14,
        y: py - 8,
        vy: -46,
        text: `${Math.round(bal.damagePerShot)}${zone === 'head' ? '!' : ''}`,
        color: zone === 'head' ? '#f5b93b' : brokeArmor || hitKind === 'armor' ? '#38bdf8' : '#f1f5f9',
        life: 0.72
      });

      this._spawnShatterParticles(px, py, zone === 'head' ? '#f5b93b' : '#cbd5e1', 5);

      // Elimination check
      if (t.hp <= 0) {
        const realTtk = Math.round(performance.now() - t.firstHitTime);
        this.statsCounters.elims++;
        this.statsCounters.streak++;
        this.statsCounters.bestStreak = Math.max(this.statsCounters.bestStreak, this.statsCounters.streak);
        this.statsCounters.ttkSamples.push(realTtk);
        this.audio?.playKill();
        this._spawnShatterParticles(rects.cx, rects.topY + rects.totalH * 0.4, '#22c55e', 16);

        // Respawn fresh target in same lane
        const idx = this.targets.indexOf(t);
        if (idx !== -1) {
          const nextDist = this.subMode === 'drill' ? [10, 20, 35, 45][Math.floor(Math.random() * 4)] : t.distanceMeters;
          this.targets[idx] = this._createTarget(nextDist, t.laneIndex);
        }
      }
      break;
    }

    if (!hitAny) {
      this.statsCounters.streak = 0;
    }
  }

  _spawnShatterParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 140;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 30,
        color,
        size: 2 + Math.random() * 2.5,
        life: 0.35 + Math.random() * 0.2
      });
    }
  }

  _update(dt) {
    // 1. ADS transition using exact stats.adsTimeMs
    const wantAds = this.adsHeld || this.adsToggled || this.oneTapFiring;
    const adsSec = Math.max(0.06, (this.stats?.adsTimeMs ?? 250) / 1000);
    if (wantAds) {
      this.adsProgress = Math.min(1, this.adsProgress + dt / adsSec);
    } else {
      this.adsProgress = Math.max(0, this.adsProgress - dt / (adsSec * 0.85));
    }

    // 2. Reload progress using exact stats.reloadTimeMs
    if (this.reloading) {
      const reloadSec = Math.max(0.4, (this.stats?.reloadTimeMs ?? 2000) / 1000);
      this.reloadElapsed += dt;
      if (this.reloadElapsed >= reloadSec) {
        this.reloading = false;
        this.reloadElapsed = 0;
        this.ammo = this.stats?.magSize ?? 30;
        this.audio?.playReloadFinish();
        this._emitHud();
      }
    }

    // 3. Fire cadence
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.muzzleFlashTimer > 0) this.muzzleFlashTimer -= dt;
    if (this.hitmarker.timer > 0) this.hitmarker.timer -= dt;

    if (this.isFiring && !this.reloading && this.fireCooldown <= 0) {
      if (this.subMode !== 'drill' || this.drillRunning) {
        this._fireRound();
        if (this.weapon?.fireMode === 'bolt-action') {
          this.isFiring = false;
        }
      }
    }

    // 4. 60s Drill timer
    if (this.subMode === 'drill' && this.drillRunning) {
      this.drillTimeLeft = Math.max(0, this.drillTimeLeft - dt);
      if (this.drillTimeLeft <= 0) {
        this.drillRunning = false;
        this.setFiring(false);
        this.setOneTapFire(false);
        const summary = this._buildSummary();
        const isNewPb = this._savePersonalBest(summary.elims, summary.accuracy, summary.hsPct, summary.avgTtk);
        this.onDrillComplete({ ...summary, isNewPb });
      }
    }

    // 5. Target movement behaviors
    for (const t of this.targets) {
      if (t.hitFlash > 0) t.hitFlash -= dt;

      if (this.behavior === 'strafe' || this.behavior === 'peek') {
        t.x += t.vx * dt;
        const bound = 0.11;
        if (t.x > t.baseX + bound || t.x < t.baseX - bound) {
          t.vx *= -1;
          t.x = Math.max(t.baseX - bound, Math.min(t.baseX + bound, t.x));
        }
        if (this.behavior === 'peek') {
          t.crouchPhase += dt * 3.4;
          t.crouch = Math.sin(t.crouchPhase) > 0.35 ? 1 : 0;
        } else {
          t.crouch = 0;
        }
        t.popupState = 1;
      } else if (this.behavior === 'popup') {
        t.crouch = 0;
        t.popupTimer -= dt;
        if (t.popupTimer <= 0) {
          t.popupState = t.popupState > 0.5 ? 0 : 1;
          t.popupTimer = t.popupState > 0.5 ? 1.8 + Math.random() * 1.6 : 0.9 + Math.random() * 1.1;
        }
      } else {
        t.crouch = 0;
        t.popupState = 1;
      }
    }

    // 6. Ballistic tracers & particles
    const sorted = [...this.targets].sort((a, b) => a.distanceMeters - b.distanceMeters);
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      if (tr.isProjectile) {
        tr.elapsed += dt;
        if (tr.elapsed >= tr.travelSec && !tr.resolved) {
          tr.resolved = true;
          this._resolveImpact(tr.x1, tr.y1, sorted);
          this.tracers.splice(i, 1);
        }
      } else {
        tr.life -= dt;
        if (tr.life <= 0) this.tracers.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 320 * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.y += f.vy * dt;
      f.life -= dt;
      if (f.life <= 0) this.floaters.splice(i, 1);
    }

    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy += 580 * dt;
      c.rot += c.vrot * dt;
      c.life -= dt;
      if (c.life <= 0) this.casings.splice(i, 1);
    }
  }

  _buildSummary() {
    const c = this.statsCounters;
    const accuracy = c.shots > 0 ? Math.round((c.hits / c.shots) * 100) : 0;
    const hsPct = c.hits > 0 ? Math.round((c.headshots / c.hits) * 100) : 0;
    const avgTtk =
      c.ttkSamples.length > 0
        ? Math.round(c.ttkSamples.reduce((a, b) => a + b, 0) / c.ttkSamples.length)
        : 0;
    return { elims: c.elims, shots: c.shots, hits: c.hits, accuracy, hsPct, avgTtk, bestStreak: c.bestStreak };
  }

  _emitHud() {
    const summary = this._buildSummary();
    this.onHudUpdate({
      ...summary,
      ammo: this.ammo,
      magSize: this.stats?.magSize ?? 30,
      reloading: this.reloading,
      drillRunning: this.drillRunning,
      drillTimeLeft: this.drillTimeLeft,
      pointerLocked: this.pointerLocked,
      pb: this.weapon && this.mode ? this.getPersonalBest(this.weapon.id, this.mode.id) : null
    });
  }

  _render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!ctx || w <= 0 || h <= 0) return;

    // 1. Tactical Training Range Perspective Backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0a0f18');
    bg.addColorStop(0.45, '#131d2d');
    bg.addColorStop(1, '#080c13');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Perspective floor grid & distance lane lines
    const horizonY = h * 0.42;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;

    // Converging lane verticals
    for (let i = -4; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + i * (w * 0.055), horizonY);
      ctx.lineTo(w * 0.5 + i * (w * 0.24), h);
      ctx.stroke();
    }

    // Distance lane markers (50m, 35m, 20m, 10m)
    const markers = [
      { label: '50m', y: h * 0.52 },
      { label: '35m', y: h * 0.61 },
      { label: '20m', y: h * 0.72 },
      { label: '10m', y: h * 0.85 }
    ];
    ctx.font = '700 10px JetBrains Mono, monospace';
    for (const m of markers) {
      ctx.strokeStyle = 'rgba(245, 185, 59, 0.16)';
      ctx.beginPath();
      ctx.moveTo(0, m.y);
      ctx.lineTo(w, m.y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(245, 185, 59, 0.48)';
      ctx.fillText(m.label, 10, m.y - 4);
    }

    // 2. Render Targets (back-to-front)
    const backToFront = [...this.targets].sort((a, b) => b.distanceMeters - a.distanceMeters);
    for (const t of backToFront) {
      if (t.popupState < 0.5) continue;
      const r = this._getTargetRects(t);
      const flash = t.hitFlash > 0;

      // Limbs
      ctx.fillStyle = flash ? 'rgba(248, 250, 252, 0.45)' : 'rgba(71, 85, 105, 0.55)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1.2;
      for (const l of r.limbs) {
        ctx.fillRect(l.x, l.y, l.w, l.h);
        ctx.strokeRect(l.x, l.y, l.w, l.h);
      }

      // Lower chest
      ctx.fillStyle = flash ? 'rgba(56, 189, 248, 0.55)' : 'rgba(56, 189, 248, 0.22)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.fillRect(r.lowerChest.x, r.lowerChest.y, r.lowerChest.w, r.lowerChest.h);
      ctx.strokeRect(r.lowerChest.x, r.lowerChest.y, r.lowerChest.w, r.lowerChest.h);

      // Upper chest
      ctx.fillStyle = flash ? 'rgba(245, 185, 59, 0.65)' : 'rgba(245, 185, 59, 0.28)';
      ctx.strokeStyle = 'rgba(245, 185, 59, 0.9)';
      ctx.fillRect(r.upperChest.x, r.upperChest.y, r.upperChest.w, r.upperChest.h);
      ctx.strokeRect(r.upperChest.x, r.upperChest.y, r.upperChest.w, r.upperChest.h);

      // Head
      ctx.beginPath();
      ctx.arc(r.head.cx, r.head.cy, r.head.r, 0, Math.PI * 2);
      ctx.fillStyle = flash ? 'rgba(239, 68, 68, 0.75)' : 'rgba(239, 68, 68, 0.36)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.95)';
      ctx.stroke();

      // Overhead HP + BR Armor Bars + Distance Tag
      const barW = Math.max(44, r.totalW * 1.15);
      const bx = r.cx - barW / 2;
      const by = r.topY - 22;

      ctx.fillStyle = 'rgba(7, 10, 16, 0.8)';
      ctx.fillRect(bx, by, barW, 5);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(bx, by, barW * (t.hp / t.maxHp), 5);

      if (t.maxArmor > 0) {
        ctx.fillStyle = 'rgba(7, 10, 16, 0.8)';
        ctx.fillRect(bx, by - 6, barW, 4);
        ctx.fillStyle = t.maxArmor >= 200 ? '#f5b93b' : '#38bdf8';
        ctx.fillRect(bx, by - 6, barW * (t.armor / t.maxArmor), 4);
      }

      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 9.5px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${t.distanceMeters}m`, r.cx, by - (t.maxArmor > 0 ? 10 : 4));
      ctx.textAlign = 'start';
    }

    // 3. Tracers
    for (const tr of this.tracers) {
      if (tr.isProjectile) {
        const p = Math.min(1, tr.elapsed / tr.travelSec);
        const pPrev = Math.max(0, p - 0.22);
        const xA = tr.x0 + (tr.x1 - tr.x0) * pPrev;
        const yA = tr.y0 + (tr.y1 - tr.y0) * pPrev;
        const xB = tr.x0 + (tr.x1 - tr.x0) * p;
        const yB = tr.y0 + (tr.y1 - tr.y0) * p;
        ctx.strokeStyle = '#fcd34d';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(xA, yA);
        ctx.lineTo(xB, yB);
        ctx.stroke();
      } else {
        ctx.strokeStyle = `rgba(253, 224, 71, ${(tr.life / tr.maxLife) * 0.75})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tr.x0, tr.y0);
        ctx.lineTo(tr.x1, tr.y1);
        ctx.stroke();
      }
    }

    // 4. Particles & Ejected Brass Casings
    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life * 2);
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    for (const c of this.casings) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(-4, -1.5, 8, 3);
      ctx.restore();
    }

    // 5. Floating Damage Numbers
    ctx.font = '700 13px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    for (const f of this.floaters) {
      ctx.globalAlpha = Math.min(1, f.life * 1.8);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'start';

    // 6. Muzzle Flash (bottom-right weapon vignette)
    if (this.muzzleFlashTimer > 0 && !this.silenced) {
      const fx = w * 0.58;
      const fy = h * 0.92;
      const fg = ctx.createRadialGradient(fx, fy, 4, fx, fy, 42);
      fg.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      fg.addColorStop(0.4, 'rgba(245, 185, 59, 0.7)');
      fg.addColorStop(1, 'rgba(245, 185, 59, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(fx, fy, 42, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. Crosshair & Equipped Optic Sight Picture
    const cx = (this.aimX * (1 - this.adsProgress) + 0.5 * this.adsProgress) * w;
    const cy = (this.aimY * (1 - this.adsProgress) + 0.5 * this.adsProgress) * h;

    if (this.adsProgress > 0.65) {
      this._renderOpticOverlay(ctx, w, h, cx, cy);
    } else {
      // Dynamic hipfire crosshair that tightens with adsProgress
      const spread = (this.stats?.hipfireSpreadScore ?? 2.5) * (1 - this.adsProgress) + (this.stats?.adsSpreadScore ?? 0.4) * this.adsProgress;
      const gap = Math.max(5, spread * 10);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - gap - 9, cy);
      ctx.lineTo(cx - gap, cy);
      ctx.moveTo(cx + gap, cy);
      ctx.lineTo(cx + gap + 9, cy);
      ctx.moveTo(cx, cy - gap - 9);
      ctx.lineTo(cx, cy - gap);
      ctx.moveTo(cx, cy + gap);
      ctx.lineTo(cx, cy + gap + 9);
      ctx.stroke();
    }

    // 8. Expanding CODM Hitmarker X
    if (this.hitmarker.timer > 0) {
      const hmCol = this.hitmarker.kind === 'head' ? '#ef4444' : this.hitmarker.kind === 'armor' ? '#38bdf8' : '#ffffff';
      const s = (10 + (0.18 - this.hitmarker.timer) * 28) * this.hitmarker.size;
      ctx.strokeStyle = hmCol;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy - s); ctx.lineTo(cx - 4, cy - 4);
      ctx.moveTo(cx + s, cy - s); ctx.lineTo(cx + 4, cy - 4);
      ctx.moveTo(cx - s, cy + s); ctx.lineTo(cx - 4, cy + 4);
      ctx.moveTo(cx + s, cy + s); ctx.lineTo(cx + 4, cy + 4);
      ctx.stroke();
    }

    // 9. Circular Reload Ring around Crosshair
    if (this.reloading) {
      const reloadSec = Math.max(0.4, (this.stats?.reloadTimeMs ?? 2000) / 1000);
      const prog = Math.min(1, this.reloadElapsed / reloadSec);
      ctx.strokeStyle = 'rgba(245, 185, 59, 0.28)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#f5b93b';
      ctx.beginPath();
      ctx.arc(cx, cy, 22, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      ctx.stroke();
    }

    // 10. Bottom-Right Live Ammo Counter on Canvas
    const mag = this.stats?.magSize ?? 30;
    ctx.fillStyle = 'rgba(8, 12, 19, 0.72)';
    ctx.fillRect(w - 104, h - 34, 92, 24);
    ctx.strokeStyle = 'rgba(245, 185, 59, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(w - 104, h - 34, 92, 24);
    ctx.fillStyle = this.ammo <= Math.ceil(mag * 0.25) ? '#f87171' : '#f5b93b';
    ctx.font = '700 13px JetBrains Mono, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(this.reloading ? 'RELOAD' : `${this.ammo} / ${mag}`, w - 18, h - 17);
    ctx.textAlign = 'start';
  }

  _renderOpticOverlay(ctx, w, h, cx, cy) {
    const isSniper = this.opticVisual === 'optic_sniper' || this.weapon?.archetype === 'SNIPER';
    if (isSniper || this.opticVisual === 'optic_scope_mid') {
      const scopeR = Math.min(w, h) * (isSniper ? 0.41 : 0.34);
      // Dark outer vignette outside scope circle
      ctx.save();
      ctx.fillStyle = 'rgba(4, 7, 12, 0.88)';
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.arc(cx, cy, scopeR, 0, Math.PI * 2, true);
      ctx.fill();

      // Mil-dot crosshairs
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - scopeR, cy); ctx.lineTo(cx + scopeR, cy);
      ctx.moveTo(cx, cy - scopeR); ctx.lineTo(cx, cy + scopeR);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, scopeR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (this.opticVisual === 'optic_holo') {
      // EOTech ring + dot
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(cx - 42, cy - 32, 84, 64);
      ctx.strokeStyle = '#f5b93b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#f5b93b';
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (this.opticVisual === 'optic_reddot') {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(cx, cy, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Tactical Iron Sight front post
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 16, cy + 4); ctx.lineTo(cx - 6, cy + 4);
      ctx.moveTo(cx + 6, cy + 4); ctx.lineTo(cx + 16, cy + 4);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(cx - 1.5, cy - 3, 3, 10);
    }
  }

  _loop() {
    if (!this.active) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this._lastFrame) / 1000);
    this._lastFrame = now;

    this._update(dt);
    this._render();

    // Throttle HUD DOM updates during 60s drill timer
    if (this.drillRunning) {
      this._emitHud();
    }

    this._rafId = requestAnimationFrame(() => this._loop());
  }
}
