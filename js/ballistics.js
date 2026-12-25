export const ATTACHMENT_SLOTS = [
  'muzzle',
  'barrel',
  'optic',
  'stock',
  'perk',
  'laser',
  'underbarrel',
  'ammunition',
  'rear_grip'
];

export const SLOT_LABELS = {
  muzzle: 'Muzzle',
  barrel: 'Barrel',
  optic: 'Optic',
  stock: 'Stock',
  perk: 'Perk',
  laser: 'Laser',
  underbarrel: 'Underbarrel',
  ammunition: 'Ammunition',
  rear_grip: 'Rear Grip'
};

export const MAX_ATTACHMENTS = 5;

export const HITBOXES = [
  { id: 'head', label: 'Head' },
  { id: 'upperChest', label: 'Upper Chest' },
  { id: 'lowerChest', label: 'Lower Chest' },
  { id: 'limbs', label: 'Limbs' }
];

/**
 * Count equipped attachments across valid slots.
 */
export function getEquippedCount(equipped = {}) {
  let count = 0;
  for (const slot of ATTACHMENT_SLOTS) {
    if (equipped[slot]) count++;
  }
  return count;
}

/**
 * Enforce strict 5-attachment limit across the 9 CODM slots (max 1 per slot).
 * Takes into account any conflicting slots that would be auto-unequipped.
 */
export function canEquipAttachment(equipped = {}, slot, attachmentId, weapon = null) {
  if (!ATTACHMENT_SLOTS.includes(slot)) {
    return { allowed: false, reason: `Unknown slot: ${slot}` };
  }
  if (!attachmentId) {
    return { allowed: true, reason: '' };
  }
  if (weapon) {
    const pool = weapon.attachments?.[slot] || [];
    if (!pool.some((a) => a.id === attachmentId)) {
      return { allowed: false, reason: `Attachment not valid for ${weapon.name}` };
    }
  }
  if (equipped[slot]) {
    return { allowed: true, reason: '' };
  }
  // Check how many existing slots would be auto-unequipped due to conflicts
  let freed = 0;
  if (weapon) {
    const att = weapon.attachments?.[slot]?.find((a) => a.id === attachmentId);
    const attConflicts = new Set(att?.conflictsWith || []);
    for (const s of ATTACHMENT_SLOTS) {
      if (!equipped[s] || s === slot) continue;
      const other = weapon.attachments?.[s]?.find((a) => a.id === equipped[s]);
      if (attConflicts.has(s) || (other?.conflictsWith || []).includes(slot)) {
        freed++;
      }
    }
  }
  const currentCount = getEquippedCount(equipped);
  if (currentCount - freed >= MAX_ATTACHMENTS) {
    return {
      allowed: false,
      reason: `Max ${MAX_ATTACHMENTS}/${MAX_ATTACHMENTS} attachments equipped. Unequip a slot before adding another.`
    };
  }
  return { allowed: true, reason: '' };
}

/**
 * Compute map of slots currently locked by an equipped attachment's conflictsWith.
 * Returns { [blockedSlot]: { bySlot, byName } }
 */
export function getSlotConflicts(weapon, equipped = {}) {
  const locked = {};
  if (!weapon) return locked;
  for (const slot of ATTACHMENT_SLOTS) {
    const id = equipped[slot];
    if (!id) continue;
    const att = weapon.attachments?.[slot]?.find((a) => a.id === id);
    for (const targetSlot of att?.conflictsWith || []) {
      if (ATTACHMENT_SLOTS.includes(targetSlot)) {
        locked[targetSlot] = { bySlot: slot, byName: att.name };
      }
    }
  }
  return locked;
}

/**
 * Equip or unequip an attachment while enforcing max-5 and auto-unequipping conflicting slots.
 */
export function applyEquipWithConflicts(weapon, equipped = {}, slot, attachmentId) {
  const check = canEquipAttachment(equipped, slot, attachmentId, weapon);
  if (!check.allowed) {
    return { allowed: false, equipped: { ...equipped }, autoUnequipped: [], reason: check.reason };
  }

  const next = { ...equipped };
  const autoUnequipped = [];

  if (!attachmentId) {
    delete next[slot];
    return { allowed: true, equipped: next, autoUnequipped, reason: '' };
  }

  const att = weapon?.attachments?.[slot]?.find((a) => a.id === attachmentId);
  const attConflicts = new Set(att?.conflictsWith || []);

  for (const s of ATTACHMENT_SLOTS) {
    if (!next[s] || s === slot) continue;
    const other = weapon?.attachments?.[s]?.find((a) => a.id === next[s]);
    if (attConflicts.has(s) || (other?.conflictsWith || []).includes(slot)) {
      delete next[s];
      autoUnequipped.push(s);
    }
  }

  next[slot] = attachmentId;
  return { allowed: true, equipped: next, autoUnequipped, reason: '' };
}

/**
 * Strip any stale, invalid, or conflicting attachment IDs for a given weapon.
 */
export function sanitizeEquipped(weapon, equipped = {}) {
  if (!weapon) return {};
  let clean = {};
  for (const slot of ATTACHMENT_SLOTS) {
    const id = equipped?.[slot];
    if (!id) continue;
    const res = applyEquipWithConflicts(weapon, clean, slot, id);
    if (res.allowed) clean = res.equipped;
  }
  return clean;
}

/**
 * Resolve equipped attachment objects from weapon data.
 */
export function resolveEquippedAttachments(weapon, equipped = {}) {
  const list = [];
  for (const slot of ATTACHMENT_SLOTS) {
    const id = equipped[slot];
    if (!id) continue;
    const pool = weapon.attachments?.[slot] || [];
    const found = pool.find((a) => a.id === id);
    if (found) {
      list.push({ slot, attachment: found });
    }
  }
  // Strictly enforce max 5 even if corrupted external state was passed
  return list.slice(0, MAX_ATTACHMENTS);
}

function clampMultiplier(pct) {
  return Math.max(0.25, 1 + pct / 100);
}

/**
 * Compute base vs. built weapon stats and exact deltas.
 */
export function computeWeaponStats(weapon, equipped = {}) {
  const equippedList = resolveEquippedAttachments(weapon, equipped);

  const sums = {
    rangePct: 0,
    adsTimePct: 0,
    sprintToFirePct: 0,
    reloadTimePct: 0,
    magSizeDelta: 0,
    rpmPct: 0,
    damagePct: 0,
    movementSpeedPct: 0,
    adsMovementSpeedPct: 0,
    bulletSpeedPct: 0,
    adsSpreadPct: 0,
    hipfireSpreadPct: 0,
    verticalRecoilPct: 0,
    horizontalRecoilPct: 0,
    hitFlinchPct: 0
  };

  let silenced = false;
  let magSizeOverride = null;

  for (const { attachment } of equippedList) {
    const m = attachment.modifiers || {};
    for (const key of Object.keys(sums)) {
      if (typeof m[key] === 'number' && Number.isFinite(m[key])) {
        sums[key] += m[key];
      }
    }
    if (typeof m.magSizeAdd === 'number' && Number.isFinite(m.magSizeAdd)) {
      sums.magSizeDelta += m.magSizeAdd;
    }
    if (typeof m.magSizeSet === 'number' && Number.isFinite(m.magSizeSet) && m.magSizeSet > 0) {
      magSizeOverride = Math.round(m.magSizeSet);
    }
    if (m.silenced) silenced = true;
  }

  const b = weapon.baseStats;
  const safeBaseMag = Number.isFinite(Number(b.magSize)) && Number(b.magSize) > 0 ? Math.round(Number(b.magSize)) : 30;
  const baseRanges = weapon.damageRanges.map((r) => ({ ...r }));

  const rangeMult = clampMultiplier(sums.rangePct);
  const damageMult = clampMultiplier(sums.damagePct);

  const builtRanges = baseRanges.map((r) => ({
    maxMeters: r.maxMeters >= 999 ? 999 : +(r.maxMeters * rangeMult).toFixed(1),
    damage: +(r.damage * damageMult).toFixed(1)
  }));

  const base = {
    ...b,
    magSize: safeBaseMag,
    damageRanges: baseRanges,
    firstRangeMeters: baseRanges[0]?.maxMeters ?? 0,
    silenced: false
  };

  const computedMag = magSizeOverride !== null
    ? magSizeOverride
    : Math.max(1, Math.round(safeBaseMag + sums.magSizeDelta));

  const built = {
    rpm: Math.round(b.rpm * clampMultiplier(sums.rpmPct)),
    adsTimeMs: Math.round(b.adsTimeMs * clampMultiplier(sums.adsTimePct)),
    sprintToFireMs: Math.round(b.sprintToFireMs * clampMultiplier(sums.sprintToFirePct)),
    reloadTimeMs: Math.round(b.reloadTimeMs * clampMultiplier(sums.reloadTimePct)),
    magSize: computedMag,
    movementSpeedMs: +(b.movementSpeedMs * clampMultiplier(sums.movementSpeedPct)).toFixed(2),
    adsMovementSpeedMs: +(b.adsMovementSpeedMs * clampMultiplier(sums.adsMovementSpeedPct)).toFixed(2),
    bulletSpeedMs: Math.round(b.bulletSpeedMs * clampMultiplier(sums.bulletSpeedPct)),
    adsSpreadScore: +(b.adsSpreadScore * clampMultiplier(sums.adsSpreadPct)).toFixed(3),
    hipfireSpreadScore: +(b.hipfireSpreadScore * clampMultiplier(sums.hipfireSpreadPct)).toFixed(2),
    verticalRecoil: +(b.verticalRecoil * clampMultiplier(sums.verticalRecoilPct)).toFixed(2),
    horizontalRecoil: +(b.horizontalRecoil * clampMultiplier(sums.horizontalRecoilPct)).toFixed(2),
    hitFlinch: +(b.hitFlinch * clampMultiplier(sums.hitFlinchPct)).toFixed(2),
    damageRanges: builtRanges,
    firstRangeMeters: builtRanges[0]?.maxMeters ?? 0,
    silenced
  };

  const numericKeys = [
    'rpm',
    'adsTimeMs',
    'sprintToFireMs',
    'reloadTimeMs',
    'magSize',
    'movementSpeedMs',
    'adsMovementSpeedMs',
    'bulletSpeedMs',
    'adsSpreadScore',
    'hipfireSpreadScore',
    'verticalRecoil',
    'horizontalRecoil',
    'hitFlinch',
    'firstRangeMeters'
  ];

  const deltas = {};
  for (const key of numericKeys) {
    const diff = +(built[key] - base[key]).toFixed(3);
    const pct = base[key] !== 0 ? +((diff / base[key]) * 100).toFixed(1) : 0;
    deltas[key] = { diff, pct };
  }

  return {
    base,
    built,
    deltas,
    sums,
    equippedList,
    equippedCount: equippedList.length,
    silenced
  };
}

/**
 * Get multiplier for a selected hitbox zone.
 */
export function getHitboxMultiplier(weapon, hitbox = 'upperChest') {
  const m = weapon.hitboxMultipliers || {};
  if (hitbox === 'limbs') {
    const arms = m.arms ?? 1.0;
    const legs = m.legs ?? 0.9;
    return +((arms + legs) / 2).toFixed(3);
  }
  return m[hitbox] ?? 1.0;
}

/**
 * Get base damage (before hitbox multiplier) at a given distance.
 */
export function getDamageAtDistance(damageRanges, distanceMeters) {
  for (const seg of damageRanges) {
    if (distanceMeters <= seg.maxMeters) {
      return seg.damage;
    }
  }
  return damageRanges[damageRanges.length - 1]?.damage ?? 0;
}

/**
 * Compute per-distance ballistics: Damage, STK, Pure TTK, Bullet Travel Time, Effective TTK, ADS + TTK.
 */
export function computeBallisticsAtDistance(weapon, statsObj, mode, distanceMeters, hitbox = 'upperChest') {
  const rawDamage = getDamageAtDistance(statsObj.damageRanges, distanceMeters);
  const multiplier = getHitboxMultiplier(weapon, hitbox);
  const damagePerShot = +(rawDamage * multiplier).toFixed(1);
  const stk = damagePerShot > 0 ? Math.max(1, Math.ceil(mode.hp / damagePerShot)) : 99;
  const shotIntervalMs = 60000 / Math.max(1, statsObj.rpm);
  const pureTtkMs = Math.round((stk - 1) * shotIntervalMs);
  const bulletTravelMs = mode.applyBulletTravelTime
    ? Math.round((distanceMeters / Math.max(1, statsObj.bulletSpeedMs)) * 1000)
    : 0;
  const effectiveTtkMs = pureTtkMs + bulletTravelMs;
  const adsPlusTtkMs = Math.round(statsObj.adsTimeMs + effectiveTtkMs);

  return {
    distanceMeters,
    rawDamage,
    multiplier,
    damagePerShot,
    stk,
    pureTtkMs,
    bulletTravelMs,
    effectiveTtkMs,
    adsPlusTtkMs
  };
}

/**
 * Generate a 0..maxMeters TTK & Damage curve for Chart.js.
 */
export function computeTtkCurve(weapon, statsObj, mode, hitbox = 'upperChest', maxMeters = 80, step = 2) {
  const points = [];
  for (let d = 0; d <= maxMeters; d += step) {
    points.push(computeBallisticsAtDistance(weapon, statsObj, mode, d, hitbox));
  }
  return points;
}

function clampBar(val) {
  return Math.max(8, Math.min(100, Math.round(val)));
}

/**
 * Compute CODM-style 6-bar summary (0..100): Damage, Fire Rate, Accuracy, Mobility, Range, Control.
 */
export function computeCodmBars(weapon, statsObj) {
  const rawDmg = statsObj.damageRanges?.[0]?.damage ?? 25;
  const damage = clampBar(22 + rawDmg * 0.78);
  const fireRate = clampBar(18 + (statsObj.rpm / 1000) * 72);
  const accuracy = clampBar(94 - statsObj.adsSpreadScore * 64 - statsObj.hitFlinch * 10);
  const mobility = clampBar(
    60 +
      (statsObj.movementSpeedMs - 5.5) * 14 +
      (statsObj.adsMovementSpeedMs - 2.0) * 6 -
      (statsObj.adsTimeMs - 200) * 0.14 -
      (statsObj.sprintToFireMs - 110) * 0.08
  );
  const range =
    statsObj.firstRangeMeters >= 999
      ? clampBar(76 + (statsObj.bulletSpeedMs / 1200) * 18)
      : clampBar(22 + statsObj.firstRangeMeters * 1.45 + (statsObj.bulletSpeedMs - 500) * 0.03);
  const control = clampBar(
    96 - statsObj.verticalRecoil * 22 - statsObj.horizontalRecoil * 18 - statsObj.hitFlinch * 8
  );

  return { damage, fireRate, accuracy, mobility, range, control };
}

/**
 * Compute deltas between a reference stats object (either Base or Perfect Build) and Built stats.
 */
export function computeStatDeltas(referenceStats, builtStats) {
  const numericKeys = [
    'rpm',
    'adsTimeMs',
    'sprintToFireMs',
    'reloadTimeMs',
    'magSize',
    'movementSpeedMs',
    'adsMovementSpeedMs',
    'bulletSpeedMs',
    'adsSpreadScore',
    'hipfireSpreadScore',
    'verticalRecoil',
    'horizontalRecoil',
    'hitFlinch',
    'firstRangeMeters'
  ];
  const deltas = {};
  for (const key of numericKeys) {
    const r = referenceStats[key] ?? 0;
    const b = builtStats[key] ?? 0;
    const diff = +(b - r).toFixed(3);
    const pct = r !== 0 ? +((diff / r) * 100).toFixed(1) : 0;
    deltas[key] = { diff, pct };
  }
  return deltas;
}
