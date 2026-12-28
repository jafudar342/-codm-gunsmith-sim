import Chart from 'https://esm.sh/chart.js@4.4.3/auto';
import {
  ATTACHMENT_SLOTS,
  SLOT_LABELS,
  MAX_ATTACHMENTS,
  HITBOXES,
  getEquippedCount,
  canEquipAttachment,
  getSlotConflicts,
  applyEquipWithConflicts,
  sanitizeEquipped,
  computeWeaponStats,
  computeBallisticsAtDistance,
  computeTtkCurve,
  computeCodmBars,
  computeStatDeltas
} from './ballistics.js';
import { OPTIMIZER_GOALS, optimizeBuilds, evaluateBuildVerdict } from './optimizer.js';
import { GunsmithViewer3D } from './viewer3d.js';
import { FiringRange2D } from './simulator2d.js';
import { RangeAudioEngine } from './audioEngine.js';
import { LiveTargetRange } from './liveRange.js';

const STORAGE_KEY = 'codm_gunsmith_saved_builds_v1';
const SVG_NS = 'http://www.w3.org/2000/svg';

const ARMORY_CLASSES = [
  { id: 'ALL', label: 'ALL' },
  { id: 'AR', label: 'ASSAULT RIFLES' },
  { id: 'SMG', label: 'SMGS' },
  { id: 'SNIPER', label: 'SNIPERS' },
  { id: 'LMG', label: 'LMGS' },
  { id: 'SHOTGUN', label: 'SHOTGUNS' },
  { id: 'MARKSMAN', label: 'MARKSMAN' },
  { id: 'PISTOL', label: 'PISTOLS' }
];

const SLOT_CALLOUT_OFFSETS = {
  stock: { dx: -72, dy: -94 },
  optic: { dx: -8, dy: -112 },
  barrel: { dx: 34, dy: -104 },
  muzzle: { dx: 92, dy: -72 },
  perk: { dx: -110, dy: 68 },
  rear_grip: { dx: -48, dy: 112 },
  ammunition: { dx: 18, dy: 116 },
  underbarrel: { dx: 72, dy: 96 },
  laser: { dx: 116, dy: 56 }
};

const CODM_BAR_META = [
  { key: 'damage', label: 'Damage' },
  { key: 'fireRate', label: 'Fire Rate' },
  { key: 'accuracy', label: 'Accuracy' },
  { key: 'mobility', label: 'Mobility' },
  { key: 'range', label: 'Range' },
  { key: 'control', label: 'Control' }
];

const state = {
  modes: [],
  catalog: [],
  weaponOverridesIndex: {},
  weaponCache: {},
  attachmentsPools: {},
  archetypesManifest: {},
  attachmentModelsManifest: { attachments: {} },
  metaFeed: null,

  currentModeId: 'MP',
  currentWeaponId: 'm13',
  equipped: {},
  activeView: 'gunsmith',
  activeSlot: null,
  hoverPreview: null,
  compareRef: 'perfect', // 'perfect' | 'base'
  distanceMeters: 20,
  hitbox: 'upperChest',
  chartMetric: 'effectiveTtkMs',
  compareOverlay: false,
  wireframe: false,
  turntable: false,
  detailsExpanded: false,
  optimizerGoal: 'mp_flex',

  armoryClass: 'ALL',
  armoryTier: 'ALL',
  armorySearch: '',
  armoryScope: 'verified', // 'verified' | 'all'
  metaIntelMode: 'mp',
  rangeSubMode: 'free', // 'free' | 'drill' | 'spray'
  rangeBehavior: 'static', // 'static' | 'strafe' | 'peek' | 'popup'
  rangeTestBuild: 'yours', // 'yours' | 'perfect'
  rangeSensitivity: 1.0
};

let viewer3d = null;
let range2d = null;
let liveRange = null;
let audioEngine = null;
let ttkChart = null;
let toastTimer = null;

const calloutNodes = {};
const calloutSvgEls = {};

const els = {
  btnEnterLandscape: document.getElementById('btnEnterLandscape'),
  btnOpenArmory: document.getElementById('btnOpenArmory'),
  btnMobileModeCycle: document.getElementById('btnMobileModeCycle'),
  currentWeaponName: document.getElementById('currentWeaponName'),
  weaponClassBadge: document.getElementById('weaponClassBadge'),
  verifiedBadge: document.getElementById('verifiedBadge'),
  modeSwitcher: document.getElementById('modeSwitcher'),
  btnClearBuild: document.getElementById('btnClearBuild'),
  btnSaveLoad: document.getElementById('btnSaveLoad'),
  btnCredits: document.getElementById('btnCredits'),
  btnShareUrl: document.getElementById('btnShareUrl'),
  btnMobileVerdictPill: document.getElementById('btnMobileVerdictPill'),
  mobVerdictLabel: document.getElementById('mobVerdictLabel'),
  btnMobileStatsToggle: document.getElementById('btnMobileStatsToggle'),

  mobileVerdictPopover: document.getElementById('mobileVerdictPopover'),
  mobPopTitle: document.getElementById('mobPopTitle'),
  mobPopDetails: document.getElementById('mobPopDetails'),
  btnCloseMobVerdict: document.getElementById('btnCloseMobVerdict'),
  btnMobApplyPerfect: document.getElementById('btnMobApplyPerfect'),
  btnMobCopyCodmCode: document.getElementById('btnMobCopyCodmCode'),
  btnMobClear: document.getElementById('btnMobClear'),
  btnMobShare: document.getElementById('btnMobShare'),

  mobileQuick3d: document.getElementById('mobileQuick3d'),
  btnMobFire: document.getElementById('btnMobFire'),
  btnMobReset: document.getElementById('btnMobReset'),
  mobileSlotStrip: document.getElementById('mobileSlotStrip'),
  mobSlotCount: document.getElementById('mobSlotCount'),
  mobSlotChips: document.getElementById('mobSlotChips'),

  verdictBanner: document.getElementById('verdictBanner'),
  verdictGradeBadge: document.getElementById('verdictGradeBadge'),
  verdictScore: document.getElementById('verdictScore'),
  verdictTitle: document.getElementById('verdictTitle'),
  verdictDetails: document.getElementById('verdictDetails'),
  btnCopyCodmCode: document.getElementById('btnCopyCodmCode'),
  btnApplyPerfect: document.getElementById('btnApplyPerfect'),

  viewer3dContainer: document.getElementById('viewer3dContainer'),
  calloutSvg: document.getElementById('calloutSvg'),
  calloutLayer: document.getElementById('calloutLayer'),

  gunsmithLeftHud: document.getElementById('gunsmithLeftHud'),
  slotCounterText: document.getElementById('slotCounterText'),
  slotPips: document.getElementById('slotPips'),
  modeQuickTag: document.getElementById('modeQuickTag'),
  silencedTag: document.getElementById('silencedTag'),
  limitWarning: document.getElementById('limitWarning'),
  btnTestFire: document.getElementById('btnTestFire'),
  btnToggleTurntable: document.getElementById('btnToggleTurntable'),
  btnToggleWireframe: document.getElementById('btnToggleWireframe'),
  btnResetCamera: document.getElementById('btnResetCamera'),
  btnToggleCalibrate: document.getElementById('btnToggleCalibrate'),
  calibrateDrawer: document.getElementById('calibrateDrawer'),
  btnCloseCalibrate: document.getElementById('btnCloseCalibrate'),
  calRotLabel: document.getElementById('calRotLabel'),
  btnRotX: document.getElementById('btnRotX'),
  btnRotY: document.getElementById('btnRotY'),
  btnRotZ: document.getElementById('btnRotZ'),
  calScaleSlider: document.getElementById('calScaleSlider'),
  calScaleVal: document.getElementById('calScaleVal'),
  calSocketSelect: document.getElementById('calSocketSelect'),
  calSockX: document.getElementById('calSockX'),
  calSockY: document.getElementById('calSockY'),
  calSockZ: document.getElementById('calSockZ'),
  calMeshList: document.getElementById('calMeshList'),
  btnCopyCalJson: document.getElementById('btnCopyCalJson'),

  btnCollapseTelemetry: document.getElementById('btnCollapseTelemetry'),

  telemetryHud: document.getElementById('telemetryHud'),
  telemetryContextTag: document.getElementById('telemetryContextTag'),
  telemetryPreviewBadge: document.getElementById('telemetryPreviewBadge'),
  heroKpis: document.getElementById('heroKpis'),
  hudDistanceSlider: document.getElementById('hudDistanceSlider'),
  hudDistanceVal: document.getElementById('hudDistanceVal'),
  hudHitboxSelector: document.getElementById('hudHitboxSelector'),
  codmBarsContainer: document.getElementById('codmBarsContainer'),
  btnToggleDetails: document.getElementById('btnToggleDetails'),
  detailsChevron: document.getElementById('detailsChevron'),
  detailsDrawer: document.getElementById('detailsDrawer'),
  detailsRefColLabel: document.getElementById('detailsRefColLabel'),
  detailedStatsList: document.getElementById('detailedStatsList'),

  attachmentTray: document.getElementById('attachmentTray'),
  traySlotTitle: document.getElementById('traySlotTitle'),
  trayQuickSlots: document.getElementById('trayQuickSlots'),
  btnUnequipSlot: document.getElementById('btnUnequipSlot'),
  btnCloseTray: document.getElementById('btnCloseTray'),
  trayCarousel: document.getElementById('trayCarousel'),

  overlayRange2d: document.getElementById('overlayRange2d'),
  liveRangeContainer: document.getElementById('liveRangeContainer'),
  liveRangeCanvas: document.getElementById('liveRangeCanvas'),
  sprayLabContainer: document.getElementById('sprayLabContainer'),
  rangeBehaviorNav: document.getElementById('rangeBehaviorNav'),
  btnStartDrill: document.getElementById('btnStartDrill'),
  btnFpsLock: document.getElementById('btnFpsLock'),
  btnRangeMute: document.getElementById('btnRangeMute'),
  btnLiveReset: document.getElementById('btnLiveReset'),
  liveTimerPill: document.getElementById('liveTimerPill'),
  liveTimerVal: document.getElementById('liveTimerVal'),
  liveElimsVal: document.getElementById('liveElimsVal'),
  liveAccVal: document.getElementById('liveAccVal'),
  liveHsVal: document.getElementById('liveHsVal'),
  liveTtkVal: document.getElementById('liveTtkVal'),
  liveStreakVal: document.getElementById('liveStreakVal'),
  livePbCell: document.getElementById('livePbCell'),
  livePbVal: document.getElementById('livePbVal'),
  mobSensSlider: document.getElementById('mobSensSlider'),
  mobSensVal: document.getElementById('mobSensVal'),
  btnTouchAds: document.getElementById('btnTouchAds'),
  btnTouchReload: document.getElementById('btnTouchReload'),
  btnTouchFire: document.getElementById('btnTouchFire'),
  btnTouchOneTap: document.getElementById('btnTouchOneTap'),
  drillSummaryCard: document.getElementById('drillSummaryCard'),
  drillPbBadge: document.getElementById('drillPbBadge'),
  drillSummaryGrid: document.getElementById('drillSummaryGrid'),
  btnDrillAgain: document.getElementById('btnDrillAgain'),
  btnDrillClose: document.getElementById('btnDrillClose'),
  rangeDistanceSlider: document.getElementById('rangeDistanceSlider'),
  rangeDistanceValue: document.getElementById('rangeDistanceValue'),
  chkCompareOverlay: document.getElementById('chkCompareOverlay'),
  lblCompareOverlay: document.getElementById('lblCompareOverlay'),
  btnResetTarget: document.getElementById('btnResetTarget'),
  rangeHpText: document.getElementById('rangeHpText'),
  rangeHpFill: document.getElementById('rangeHpFill'),
  rangeMagText: document.getElementById('rangeMagText'),
  rangeShotsText: document.getElementById('rangeShotsText'),
  rangeAccText: document.getElementById('rangeAccText'),
  rangeZoneText: document.getElementById('rangeZoneText'),
  range2dCanvas: document.getElementById('range2dCanvas'),

  overlayTtkLab: document.getElementById('overlayTtkLab'),
  ttkModeTag: document.getElementById('ttkModeTag'),
  labHitboxSelector: document.getElementById('labHitboxSelector'),
  chartMetricSelect: document.getElementById('chartMetricSelect'),
  ttkChartCanvas: document.getElementById('ttkChartCanvas'),
  dropoffSummary: document.getElementById('dropoffSummary'),

  overlayOptimizer: document.getElementById('overlayOptimizer'),
  optimizerGoalSelect: document.getElementById('optimizerGoalSelect'),
  optimizerGoalDesc: document.getElementById('optimizerGoalDesc'),
  btnRunOptimizer: document.getElementById('btnRunOptimizer'),
  optimizerResults: document.getElementById('optimizerResults'),

  overlayMetaIntel: document.getElementById('overlayMetaIntel'),
  metaSeasonTag: document.getElementById('metaSeasonTag'),
  metaUpdatedTag: document.getElementById('metaUpdatedTag'),
  metaSummaryText: document.getElementById('metaSummaryText'),
  metaTierGrid: document.getElementById('metaTierGrid'),
  metaBalanceList: document.getElementById('metaBalanceList'),
  metaFeedList: document.getElementById('metaFeedList'),

  armoryModal: document.getElementById('armoryModal'),
  btnCloseArmory: document.getElementById('btnCloseArmory'),
  btnArmoryVerifiedOnly: document.getElementById('btnArmoryVerifiedOnly'),
  btnArmoryWikiSynced: document.getElementById('btnArmoryWikiSynced'),
  btnArmoryAll: document.getElementById('btnArmoryAll'),
  armoryCountTag: document.getElementById('armoryCountTag'),
  armoryClassTabs: document.getElementById('armoryClassTabs'),
  armorySearchInput: document.getElementById('armorySearchInput'),
  armoryTierFilters: document.getElementById('armoryTierFilters'),
  armoryWeaponGrid: document.getElementById('armoryWeaponGrid'),

  buildsModal: document.getElementById('buildsModal'),
  btnCloseModal: document.getElementById('btnCloseModal'),
  buildNameInput: document.getElementById('buildNameInput'),
  btnSaveCurrentBuild: document.getElementById('btnSaveCurrentBuild'),
  savedBuildsList: document.getElementById('savedBuildsList'),
  jsonBuildBox: document.getElementById('jsonBuildBox'),
  btnExportJson: document.getElementById('btnExportJson'),
  btnImportJson: document.getElementById('btnImportJson'),

  creditsModal: document.getElementById('creditsModal'),
  btnCloseCredits: document.getElementById('btnCloseCredits'),
  creditsList: document.getElementById('creditsList'),

  toast: document.getElementById('toast')
};

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2800);
}

function getCurrentMode() {
  return state.modes.find((m) => m.id === state.currentModeId) || state.modes[0];
}

function getCurrentWeapon() {
  return state.weaponCache[state.currentWeaponId];
}

function getEffectiveEquipped() {
  if (!state.hoverPreview) return state.equipped;
  const weapon = getCurrentWeapon();
  const { slot, attachmentId } = state.hoverPreview;
  const res = applyEquipWithConflicts(weapon, state.equipped, slot, attachmentId);
  return res.allowed ? res.equipped : state.equipped;
}

async function fetchJson(relPath) {
  const res = await fetch(relPath);
  if (!res.ok) throw new Error(`Failed to load ${relPath} (${res.status})`);
  return res.json();
}

/**
 * Load weapon data with priority override:
 * 1) Individual ./data/weapons/<id>.json if listed in index.json
 * 2) Otherwise resolve from ./data/weapons_catalog.json + attachments_pool.json + archetypes_manifest.json
 */
async function loadWeapon(weaponId) {
  if (!state.weaponCache[weaponId]) {
    if (state.weaponOverridesIndex[weaponId]) {
      const overrideData = await fetchJson(state.weaponOverridesIndex[weaponId].file);
      state.weaponCache[weaponId] = overrideData;
    } else {
      const catEntry = state.catalog.find((w) => w.id === weaponId);
      if (!catEntry) throw new Error(`Unknown weapon: ${weaponId}`);

      const resolved = JSON.parse(JSON.stringify(catEntry));
      // Use real CoD Wiki scraped attachments if present; otherwise fall back to true ecosystem pool
      if (resolved.attachments && Object.keys(resolved.attachments).length > 0) {
        resolved.attachmentsSource = resolved.attachmentsSource || 'cod_wiki';
      } else {
        const ecoKey = resolved.ecosystem || 'classic_codm';
        const classKey = resolved.attachmentPool || resolved.archetype || 'AR';
        const ecoPools = state.attachmentsPools.ecosystems?.[ecoKey] || state.attachmentsPools.ecosystems?.classic_codm || {};
        resolved.attachments = ecoPools[classKey] || ecoPools.AR || {};
        resolved.attachmentsSource = resolved.attachmentsSource || 'ecosystem_fallback';
      }

      // Map real PBR .glb model from dedicated models or archetypes manifest
      const archId = resolved.modelArchetype || 'm13';
      if (archId === 'm13' || archId === 'qq9' || archId === 'dlq33') {
        const baseOverride = state.weaponCache[archId] || (await fetchJson(`./data/weapons/${archId}.json`));
        state.weaponCache[archId] = baseOverride;
        resolved.modelUrl = baseOverride.modelUrl;
        resolved.modelTransform = baseOverride.modelTransform;
        resolved.modelSockets = baseOverride.modelSockets;
        resolved.modelCredit = baseOverride.modelCredit;
      } else if (state.archetypesManifest[archId]) {
        const arch = state.archetypesManifest[archId];
        resolved.modelUrl = arch.modelUrl;
        resolved.modelTransform = arch.modelTransform;
        if (arch.modelSockets) resolved.modelSockets = arch.modelSockets;
        resolved.modelCredit = arch.credit;
      }

      state.weaponCache[weaponId] = resolved;
    }
  }
  state.currentWeaponId = weaponId;
  return state.weaponCache[weaponId];
}

function parseHashState() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#build=')) return null;
  try {
    return JSON.parse(decodeURIComponent(atob(hash.slice('#build='.length))));
  } catch {
    return null;
  }
}

function buildShareHash() {
  const payload = { w: state.currentWeaponId, m: state.currentModeId, e: state.equipped };
  return `#build=${btoa(encodeURIComponent(JSON.stringify(payload)))}`;
}

/* On-Gun Callout Nodes & SVG Leader Lines */
function initCalloutNodes() {
  els.calloutLayer.innerHTML = '';
  els.calloutSvg.innerHTML = '';

  for (const slot of ATTACHMENT_SLOTS) {
    const chip = document.createElement('button');
    chip.className = 'callout-chip';
    chip.dataset.slot = slot;
    chip.innerHTML = `
      <span class="callout-slot-label">${SLOT_LABELS[slot]}</span>
      <span class="callout-att-name">+ Empty</span>
    `;
    chip.addEventListener('click', () => openSlotTray(slot));
    els.calloutLayer.appendChild(chip);
    calloutNodes[slot] = chip;

    const line = document.createElementNS(SVG_NS, 'polyline');
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', 'rgba(148, 163, 184, 0.45)');
    line.setAttribute('stroke-width', '1.25');

    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('r', '3.5');
    dot.setAttribute('fill', '#94a3b8');
    dot.setAttribute('stroke', '#090c12');
    dot.setAttribute('stroke-width', '1.2');

    els.calloutSvg.appendChild(line);
    els.calloutSvg.appendChild(dot);
    calloutSvgEls[slot] = { line, dot };
  }
}

function updateCalloutContent() {
  const weapon = getCurrentWeapon();
  if (!weapon) return;
  const count = getEquippedCount(state.equipped);
  const atLimit = count >= MAX_ATTACHMENTS;
  const conflicts = getSlotConflicts(weapon, state.equipped);

  for (const slot of ATTACHMENT_SLOTS) {
    const chip = calloutNodes[slot];
    const svgObj = calloutSvgEls[slot];
    if (!chip || !svgObj) continue;

    const pool = weapon.attachments?.[slot] || [];
    const hasOptions = pool.length > 0;
    chip.classList.toggle('hidden', !hasOptions);
    if (!hasOptions) {
      svgObj.line.style.display = 'none';
      svgObj.dot.style.display = 'none';
      continue;
    }

    const eqId = state.equipped[slot];
    const eqObj = pool.find((a) => a.id === eqId);
    const conflict = conflicts[slot];
    const isLocked = atLimit && !eqId;
    const isActive = state.activeSlot === slot;

    chip.classList.toggle('equipped', Boolean(eqObj));
    chip.classList.toggle('active', isActive);
    chip.classList.toggle('locked', isLocked);
    chip.classList.toggle('conflict-locked', Boolean(conflict));

    chip.querySelector('.callout-att-name').textContent = eqObj
      ? eqObj.name
      : conflict
      ? `LOCKED BY ${SLOT_LABELS[conflict.bySlot].toUpperCase()}`
      : isLocked
      ? 'Locked (5/5)'
      : '+ Empty';

    const strokeColor = isActive
      ? '#38bdf8'
      : eqObj
      ? 'rgba(245, 185, 59, 0.8)'
      : conflict
      ? 'rgba(239, 68, 68, 0.55)'
      : 'rgba(148, 163, 184, 0.4)';
    svgObj.line.setAttribute('stroke', strokeColor);
    svgObj.dot.setAttribute('fill', isActive ? '#38bdf8' : eqObj ? '#f5b93b' : conflict ? '#ef4444' : '#94a3b8');
  }
}

function handleAnchorsProjected(projected, width, height) {
  const showCallouts = state.activeView === 'gunsmith';
  els.calloutLayer.classList.toggle('hidden', !showCallouts);
  els.calloutSvg.classList.toggle('hidden', !showCallouts);
  if (!showCallouts) return;

  const isCompactMob = height <= 540;
  const trayOpen = Boolean(state.activeSlot);
  const rightHudVisible = !isCompactMob || els.telemetryHud.classList.contains('mobile-expanded');
  const rightHudW = rightHudVisible ? els.telemetryHud.offsetWidth || 312 : 24;
  const minX = isCompactMob ? 215 : 96;
  const maxX = Math.max(minX + 120, width - rightHudW - (isCompactMob ? 64 : 96));
  const minY = isCompactMob ? 84 : 122;
  const maxY = trayOpen ? Math.max(minY + 80, height - (isCompactMob ? 150 : 240)) : height - 48;

  for (const slot of ATTACHMENT_SLOTS) {
    const pt = projected[slot];
    const chip = calloutNodes[slot];
    const svgObj = calloutSvgEls[slot];
    if (!pt || !chip || !svgObj) continue;

    if (!pt.visible || chip.classList.contains('hidden')) {
      chip.style.display = 'none';
      svgObj.line.style.display = 'none';
      svgObj.dot.style.display = 'none';
      continue;
    }

    chip.style.display = 'flex';
    svgObj.line.style.display = '';
    svgObj.dot.style.display = '';

    const scaleOff = isCompactMob ? 0.65 : 1.0;
    const off = SLOT_CALLOUT_OFFSETS[slot] || { dx: 0, dy: -90 };
    const cx = Math.max(minX, Math.min(maxX, pt.x + off.dx * scaleOff));
    const cy = Math.max(minY, Math.min(maxY, pt.y + off.dy * scaleOff));

    chip.style.left = `${cx}px`;
    chip.style.top = `${cy}px`;

    const elbowX = pt.x + (cx - pt.x) * 0.42;
    svgObj.line.setAttribute('points', `${pt.x.toFixed(1)},${pt.y.toFixed(1)} ${elbowX.toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${cy.toFixed(1)}`);
    svgObj.dot.setAttribute('cx', pt.x.toFixed(1));
    svgObj.dot.setAttribute('cy', pt.y.toFixed(1));
  }
}

const SHORT_SLOT_LABELS = {
  muzzle: 'Muzzle',
  barrel: 'Barrel',
  optic: 'Optic',
  stock: 'Stock',
  laser: 'Laser',
  underbarrel: 'Underbarrel',
  ammunition: 'Ammo',
  rear_grip: 'Grip',
  perk: 'Perk'
};

function renderMobileSlotStrip() {
  const weapon = getCurrentWeapon();
  if (!weapon) return;
  const count = getEquippedCount(state.equipped);
  const conflicts = getSlotConflicts(weapon, state.equipped);
  els.mobSlotCount.textContent = `${count}/${MAX_ATTACHMENTS}`;
  els.mobSlotChips.innerHTML = '';
  for (const slot of ATTACHMENT_SLOTS) {
    const pool = weapon.attachments?.[slot] || [];
    if (pool.length === 0) continue;
    const isEq = Boolean(state.equipped[slot]);
    const conflict = conflicts[slot];
    const btn = document.createElement('button');
    btn.className = `mob-slot-chip ${isEq ? 'equipped' : ''} ${conflict ? 'conflict-locked' : ''}`;
    const label = conflict ? `${SHORT_SLOT_LABELS[slot]} 🔒` : SHORT_SLOT_LABELS[slot] || SLOT_LABELS[slot];
    btn.innerHTML = `${isEq ? '<span class="mob-slot-dot"></span>' : ''}<span>${label}</span>`;
    btn.title = conflict ? `Locked by ${SLOT_LABELS[conflict.bySlot]}` : SLOT_LABELS[slot];
    btn.addEventListener('click', () => openSlotTray(slot));
    els.mobSlotChips.appendChild(btn);
  }
}

/* Bottom Attachment Carousel Tray */
function openSlotTray(slot) {
  state.activeSlot = slot;
  state.hoverPreview = null;
  els.attachmentTray.classList.add('open');
  els.attachmentTray.setAttribute('aria-hidden', 'false');
  els.mobileSlotStrip.classList.add('hidden');
  els.mobileVerdictPopover.classList.add('hidden');
  renderAttachmentTray();
  updateCalloutContent();
  viewer3d?.focusSlot(slot);
}

function closeSlotTray() {
  state.activeSlot = null;
  state.hoverPreview = null;
  els.attachmentTray.classList.remove('open');
  els.attachmentTray.setAttribute('aria-hidden', 'true');
  if (state.activeView === 'gunsmith') {
    els.mobileSlotStrip.classList.remove('hidden');
  }
  updateCalloutContent();
  renderTelemetryAndVerdict();
  viewer3d?.resetCamera();
}

function renderAttachmentTray() {
  const weapon = getCurrentWeapon();
  if (!weapon || !state.activeSlot) return;

  const slot = state.activeSlot;
  const pool = weapon.attachments?.[slot] || [];
  const equippedId = state.equipped[slot] || null;
  const count = getEquippedCount(state.equipped);
  const atLimit = count >= MAX_ATTACHMENTS;
  const isLocked = atLimit && !equippedId;

  els.traySlotTitle.textContent = SLOT_LABELS[slot].toUpperCase();
  els.btnUnequipSlot.classList.toggle('hidden', !equippedId);

  els.trayQuickSlots.innerHTML = '';
  for (const s of ATTACHMENT_SLOTS) {
    if ((weapon.attachments?.[s] || []).length === 0) continue;
    const qbtn = document.createElement('button');
    qbtn.className = `qslot-btn ${state.equipped[s] ? 'equipped' : ''} ${s === slot ? 'active' : ''}`;
    qbtn.textContent = SLOT_LABELS[s];
    qbtn.addEventListener('click', () => openSlotTray(s));
    els.trayQuickSlots.appendChild(qbtn);
  }

  els.trayCarousel.innerHTML = '';
  for (const att of pool) {
    const isSelected = equippedId === att.id;
    const card = document.createElement('button');
    card.className = `att-card ${isSelected ? 'selected' : ''} ${isLocked ? 'locked' : ''}`;

    const prosHtml = (att.pros || []).map((p) => `<span class="mod-pro">+ ${p}</span>`).join('');
    const consHtml = (att.cons || []).map((c) => `<span class="mod-con">- ${c}</span>`).join('');

    card.innerHTML = `
      <div class="att-card-head">
        <span class="att-card-name">${att.name}</span>
        ${isSelected ? '<span class="att-card-badge">EQUIPPED</span>' : ''}
      </div>
      <div class="att-card-mods">${prosHtml}${consHtml}</div>
    `;

    card.addEventListener('mouseenter', () => {
      if (!isSelected && !isLocked) {
        state.hoverPreview = { slot, attachmentId: att.id };
        renderTelemetryAndVerdict();
      }
    });

    card.addEventListener('mouseleave', () => {
      if (state.hoverPreview) {
        state.hoverPreview = null;
        renderTelemetryAndVerdict();
      }
    });

    card.addEventListener('click', () => {
      state.hoverPreview = null;
      handleEquip(slot, isSelected ? null : att.id);
    });

    els.trayCarousel.appendChild(card);
  }
}

function handleEquip(slot, attachmentId) {
  const weapon = getCurrentWeapon();
  const res = applyEquipWithConflicts(weapon, state.equipped, slot, attachmentId);
  if (!res.allowed) {
    els.limitWarning.textContent = res.reason;
    els.limitWarning.classList.remove('hidden');
    showToast(res.reason);
    return;
  }

  els.limitWarning.classList.add('hidden');
  state.equipped = res.equipped;
  if (res.autoUnequipped.length > 0) {
    const names = res.autoUnequipped.map((s) => SLOT_LABELS[s]).join(', ');
    showToast(`Auto-unequipped ${names} (conflicts with ${SLOT_LABELS[slot]})`);
  }

  renderAll();
  if (state.activeSlot) renderAttachmentTray();
}

/* Verdict Banner + Right Telemetry HUD (with VS: PERFECT | BASE) */
function renderTelemetryAndVerdict() {
  const weapon = getCurrentWeapon();
  const mode = getCurrentMode();
  if (!weapon || !mode) return;

  const effectiveEq = getEffectiveEquipped();
  const verdict = evaluateBuildVerdict(weapon, mode, effectiveEq, state.distanceMeters, state.hitbox);
  const statsResult = computeWeaponStats(weapon, effectiveEq);

  // 1. Update Verdict Banner
  els.verdictBanner.classList.toggle('hidden', state.activeView !== 'gunsmith');
  els.verdictBanner.classList.toggle('verdict-perfect', verdict.isPerfect);
  els.verdictGradeBadge.className = `verdict-grade ${verdict.gradeClass}`;
  els.verdictGradeBadge.textContent = verdict.grade;
  els.verdictScore.textContent = `${verdict.score}%`;

  const shareCode = verdict.refBuild?.shareCode || '';
  if (els.btnCopyCodmCode) {
    els.btnCopyCodmCode.classList.toggle('hidden', !shareCode);
    els.btnCopyCodmCode.dataset.code = shareCode;
    els.btnCopyCodmCode.textContent = shareCode ? `📋 ${shareCode}` : '📋 COPY CODE';
  }
  if (els.btnMobCopyCodmCode) {
    els.btnMobCopyCodmCode.classList.toggle('hidden', !shareCode);
    els.btnMobCopyCodmCode.dataset.code = shareCode;
    els.btnMobCopyCodmCode.textContent = shareCode ? `📋 ${shareCode}` : '📋 CODE';
  }

  const srcLinkHtml = verdict.refBuild?.buildSourceUrl
    ? ` <a href="${verdict.refBuild.buildSourceUrl}" target="_blank" rel="noopener noreferrer" style="color:var(--cyan);text-decoration:underline;margin-left:4px;font-size:10px">[${verdict.refBuild.buildSourceLabel || 'Source'} ↗]</a>`
    : '';

  if (!verdict.isVerifiedBuild) {
    els.verdictTitle.textContent = `COMMUNITY / UNVERIFIED BUILD (${mode.shortLabel})`;
    els.verdictDetails.innerHTML = `<span>${verdict.summary}</span>${srcLinkHtml}`;
    els.btnApplyPerfect.classList.toggle('hidden', verdict.isExactMatch);
  } else if (verdict.isPerfect) {
    els.verdictTitle.textContent = `★ PERFECT BUILD — Optimal for ${mode.label}`;
    els.verdictDetails.innerHTML = `<span>${verdict.summary}</span>${srcLinkHtml}`;
    els.btnApplyPerfect.classList.add('hidden');
  } else {
    els.verdictTitle.textContent = `COMPARING VS. PERFECT BUILD (${mode.shortLabel})`;
    els.verdictDetails.innerHTML =
      verdict.tradeoffs
        .map((t) => `<span class="tradeoff-pill ${t.good ? 'good' : 'bad'}">${t.text}</span>`)
        .join('') + srcLinkHtml;
    els.btnApplyPerfect.classList.remove('hidden');
  }

  // 2. Reference Stats (VS: PERFECT or VS: BASE)
  const usePerfectRef = state.compareRef === 'perfect';
  const refStats = usePerfectRef ? verdict.refStats : statsResult.base;
  const built = statsResult.built;
  const deltas = computeStatDeltas(refStats, built);

  els.detailsRefColLabel.textContent = usePerfectRef ? 'PERF' : 'BASE';
  els.lblCompareOverlay.textContent = usePerfectRef ? 'Compare vs. Perfect' : 'Compare vs. Base';
  els.telemetryPreviewBadge.classList.toggle('hidden', !state.hoverPreview);

  const hbLabel = HITBOXES.find((h) => h.id === state.hitbox)?.label || 'Upper Chest';
  els.telemetryContextTag.textContent = `${state.distanceMeters}m · ${hbLabel.toUpperCase()}`;

  const refBal = computeBallisticsAtDistance(weapon, refStats, mode, state.distanceMeters, state.hitbox);
  const builtBal = computeBallisticsAtDistance(weapon, built, mode, state.distanceMeters, state.hitbox);

  // Update Mobile Topbar Verdict Pill & Popover
  els.btnMobileVerdictPill.classList.toggle('is-perfect', verdict.isPerfect);
  els.mobVerdictLabel.textContent = verdict.isPerfect ? '★ PERFECT' : `${verdict.grade.replace('-TIER', '')} ${verdict.score}%`;
  els.mobPopTitle.textContent = verdict.isPerfect
    ? `★ PERFECT BUILD (${mode.shortLabel})`
    : `${verdict.grade} (${verdict.score}%) vs. Perfect`;
  els.mobPopDetails.innerHTML =
    (verdict.isPerfect
      ? `<span>${verdict.summary}</span>`
      : verdict.tradeoffs.map((t) => `<span class="tradeoff-pill ${t.good ? 'good' : 'bad'}">${t.text}</span>`).join('')) +
    srcLinkHtml;
  els.btnMobApplyPerfect.classList.toggle('hidden', verdict.isPerfect);

  const ttkDiff = builtBal.effectiveTtkMs - refBal.effectiveTtkMs;
  const adsDiff = built.adsTimeMs - refStats.adsTimeMs;
  const stkDiff = builtBal.stk - refBal.stk;

  const fmtDelta = (val, unit, lowerBetter = true) => {
    if (val === 0) return `<span class="delta-neutral">±0${unit}</span>`;
    const good = lowerBetter ? val < 0 : val > 0;
    return `<span class="${good ? 'delta-good' : 'delta-bad'}">${val > 0 ? '+' : ''}${val}${unit}</span>`;
  };

  els.heroKpis.innerHTML = `
    <div class="hero-kpi">
      <div class="micro-label">EFF. TTK</div>
      <div class="hero-kpi-val">${builtBal.effectiveTtkMs}ms</div>
      <div class="hero-kpi-delta">${fmtDelta(ttkDiff, 'ms', true)}</div>
    </div>
    <div class="hero-kpi">
      <div class="micro-label">ADS TIME</div>
      <div class="hero-kpi-val">${built.adsTimeMs}ms</div>
      <div class="hero-kpi-delta">${fmtDelta(adsDiff, 'ms', true)}</div>
    </div>
    <div class="hero-kpi">
      <div class="micro-label">STK (${mode.hp})</div>
      <div class="hero-kpi-val">${builtBal.stk}</div>
      <div class="hero-kpi-delta">${fmtDelta(stkDiff, ' rds', true)}</div>
    </div>
  `;

  // 3. CODM 6-Bar Summary
  const refBars = computeCodmBars(weapon, refStats);
  const builtBars = computeCodmBars(weapon, built);

  els.codmBarsContainer.innerHTML = CODM_BAR_META.map(({ key, label }) => {
    const rVal = refBars[key];
    const cVal = builtBars[key];
    const diff = cVal - rVal;
    const baseWidth = Math.min(rVal, cVal);
    const diffLeft = Math.min(rVal, cVal);
    const diffWidth = Math.abs(diff);
    const diffClass = diff > 0 ? 'good' : diff < 0 ? 'bad' : '';
    const diffText =
      diff === 0
        ? ''
        : `<span class="${diff > 0 ? 'delta-good' : 'delta-bad'}">${diff > 0 ? '+' : ''}${diff}</span>`;

    return `
      <div class="codm-bar-row">
        <div class="codm-bar-meta">
          <span>${label}</span>
          <span class="codm-bar-vals"><span>${cVal}</span>${diffText}</span>
        </div>
        <div class="codm-bar-track">
          <div class="codm-bar-base" style="width:${baseWidth}%"></div>
          ${diffWidth > 0 ? `<div class="codm-bar-diff ${diffClass}" style="left:${diffLeft}%;width:${diffWidth}%"></div>` : ''}
        </div>
      </div>
    `;
  }).join('');

  // 4. Detailed 14-Attribute Drawer
  const rows = [
    { key: 'adsTimeMs', label: 'ADS Time', lowerBetter: true, fmt: (v) => `${v}ms` },
    { key: 'sprintToFireMs', label: 'Sprint-to-Fire', lowerBetter: true, fmt: (v) => `${v}ms` },
    { key: 'verticalRecoil', label: 'Vertical Recoil', lowerBetter: true, fmt: (v) => v.toFixed(2) },
    { key: 'horizontalRecoil', label: 'Horiz. Recoil', lowerBetter: true, fmt: (v) => v.toFixed(2) },
    { key: 'adsSpreadScore', label: 'ADS Spread (BSA)', lowerBetter: true, fmt: (v) => `${v.toFixed(2)}°` },
    { key: 'hipfireSpreadScore', label: 'Hipfire Spread', lowerBetter: true, fmt: (v) => `${v.toFixed(2)}°` },
    { key: 'bulletSpeedMs', label: 'Bullet Speed', lowerBetter: false, fmt: (v) => `${v}m/s` },
    { key: 'magSize', label: 'Mag Capacity', lowerBetter: false, fmt: (v) => `${v}` },
    { key: 'reloadTimeMs', label: 'Reload Time', lowerBetter: true, fmt: (v) => `${(v / 1000).toFixed(2)}s` },
    { key: 'movementSpeedMs', label: 'Move Speed', lowerBetter: false, fmt: (v) => `${v.toFixed(2)}` },
    { key: 'adsMovementSpeedMs', label: 'ADS Strafe', lowerBetter: false, fmt: (v) => `${v.toFixed(2)}` },
    { key: 'hitFlinch', label: 'Hit Flinch', lowerBetter: true, fmt: (v) => v.toFixed(2) },
    { key: 'rpm', label: 'Fire Rate', lowerBetter: false, fmt: (v) => `${v}` },
    { key: 'firstRangeMeters', label: '1st Dropoff', lowerBetter: false, fmt: (v) => (v >= 999 ? '∞' : `${v}m`) }
  ];

  els.detailedStatsList.innerHTML = rows
    .map((r) => {
      const rVal = refStats[r.key];
      const cVal = built[r.key];
      const d = deltas[r.key];
      let dCls = 'delta-neutral';
      let dStr = '0%';
      if (Math.abs(d.diff) > 0.001) {
        const isGood = r.lowerBetter ? d.diff < 0 : d.diff > 0;
        dCls = isGood ? 'delta-good' : 'delta-bad';
        dStr = r.key === 'magSize' ? `${d.diff > 0 ? '+' : ''}${d.diff}` : `${d.pct > 0 ? '+' : ''}${d.pct}%`;
      }
      return `
        <div class="stat-row">
          <span style="color:var(--text-secondary)">${r.label}</span>
          <span class="mono" style="color:var(--text-muted)">${r.fmt(rVal)}</span>
          <span class="mono" style="font-weight:700">${r.fmt(cVal)}</span>
          <span class="mono ${dCls}">${dStr}</span>
        </div>
      `;
    })
    .join('');

  return { verdict, statsResult, refStats };
}

function renderTtkChart(weapon, refStats, builtStats, mode) {
  els.ttkModeTag.textContent = `${mode.label} · ${mode.armorLabel}`;
  const refCurve = computeTtkCurve(weapon, refStats, mode, state.hitbox, 80, 2);
  const builtCurve = computeTtkCurve(weapon, builtStats, mode, state.hitbox, 80, 2);

  const labels = refCurve.map((p) => `${p.distanceMeters}m`);
  const metricKey = state.chartMetric;
  const metricTitle =
    metricKey === 'effectiveTtkMs'
      ? `Effective TTK (ms) — ${mode.label}`
      : metricKey === 'adsPlusTtkMs'
      ? `ADS + TTK (ms) — ${mode.label}`
      : `Damage per Shot (${HITBOXES.find((h) => h.id === state.hitbox)?.label})`;

  const refLabel = state.compareRef === 'perfect' ? 'Perfect Meta Build' : 'Base Weapon';
  const refData = refCurve.map((p) => p[metricKey]);
  const builtData = builtCurve.map((p) => p[metricKey]);

  if (!ttkChart) {
    ttkChart = new Chart(els.ttkChartCanvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: refLabel,
            data: refData,
            borderColor: '#38bdf8',
            backgroundColor: 'rgba(56, 189, 248, 0.08)',
            borderDash: [6, 4],
            borderWidth: 2,
            pointRadius: 0,
            tension: 0.1
          },
          {
            label: 'Current Loadout',
            data: builtData,
            borderColor: '#f5b93b',
            backgroundColor: 'rgba(245, 185, 59, 0.14)',
            borderWidth: 2.6,
            pointRadius: 0,
            fill: true,
            tension: 0.1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: '#e2e8f0', font: { size: 11, family: 'JetBrains Mono, monospace' } } },
          title: { display: true, text: metricTitle, color: '#38bdf8', font: { size: 13, weight: 'bold', family: 'Chakra Petch, sans-serif' } }
        },
        scales: {
          x: { ticks: { color: '#94a3b8', maxTicksLimit: 9, font: { size: 11, family: 'JetBrains Mono, monospace' } }, grid: { color: 'rgba(148, 163, 184, 0.08)' } },
          y: { beginAtZero: true, ticks: { color: '#94a3b8', font: { size: 11, family: 'JetBrains Mono, monospace' } }, grid: { color: 'rgba(148, 163, 184, 0.1)' } }
        }
      }
    });
  } else {
    ttkChart.data.labels = labels;
    ttkChart.data.datasets[0].label = refLabel;
    ttkChart.data.datasets[0].data = refData;
    ttkChart.data.datasets[1].data = builtData;
    ttkChart.options.plugins.title.text = metricTitle;
    ttkChart.update('none');
  }

  let prevM = 0;
  els.dropoffSummary.innerHTML = builtStats.damageRanges
    .map((seg) => {
      const rangeStr = seg.maxMeters >= 999 ? `${prevM}m+` : `${prevM}–${seg.maxMeters}m`;
      prevM = seg.maxMeters;
      return `<span class="dropoff-chip">${rangeStr}: <strong class="mono-gold">${seg.damage}</strong> base dmg</span>`;
    })
    .join('');
}

/* Searchable Full Armory Modal */
function renderArmoryModal() {
  els.armoryClassTabs.innerHTML = ARMORY_CLASSES.map(
    (c) => `<button class="armory-class-btn ${state.armoryClass === c.id ? 'active' : ''}" data-aclass="${c.id}">${c.label}</button>`
  ).join('');

  els.armoryClassTabs.querySelectorAll('[data-aclass]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.armoryClass = btn.dataset.aclass;
      renderArmoryModal();
    });
  });

  const q = state.armorySearch.trim().toLowerCase();
  const tierKey = state.currentModeId === 'MP' ? 'mpTier' : 'brTier';

  const isVerifiedWeapon = (w) =>
    Boolean(state.weaponOverridesIndex[w.id]?.verifiedBuild || w.verifiedBuild);

  const filtered = state.catalog
    .filter((w) => {
      const isVerified = isVerifiedWeapon(w);
      const isWiki = !isVerified && w.attachmentsSource === 'cod_wiki';
      if (state.armoryScope === 'verified' && !isVerified) return false;
      if (state.armoryScope === 'wiki' && !isWiki) return false;
      if (state.armoryClass !== 'ALL' && w.archetype !== state.armoryClass) return false;
      if (state.armoryTier !== 'ALL' && w[tierKey] !== state.armoryTier) return false;
      if (q && !w.name.toLowerCase().includes(q) && !w.class.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      const va = isVerifiedWeapon(a) ? 2 : a.attachmentsSource === 'cod_wiki' ? 1 : 0;
      const vb = isVerifiedWeapon(b) ? 2 : b.attachmentsSource === 'cod_wiki' ? 1 : 0;
      if (va !== vb) return vb - va;
      return a.name.localeCompare(b.name);
    });

  els.armoryCountTag.textContent = `${filtered.length} / ${state.catalog.length} WEAPONS`;

  els.armoryWeaponGrid.innerHTML = '';
  for (const w of filtered) {
    const isVerified = isVerifiedWeapon(w);
    const isWiki = !isVerified && w.attachmentsSource === 'cod_wiki';
    const card = document.createElement('button');
    card.className = `armory-gun-card ${w.id === state.currentWeaponId ? 'selected' : ''}`;
    card.innerHTML = `
      <div class="meta-gun-head">
        <span class="meta-gun-name">${w.name}</span>
        <span class="tier-pill tier-${w[tierKey] || 'B'}">${state.currentModeId === 'MP' ? 'MP' : 'BR'} ${w[tierKey] || 'B'}</span>
      </div>
      <div class="meta-gun-head">
        <span class="micro-label">${w.class}</span>
        ${isVerified ? '<span class="verified-chip">✓ VERIFIED</span>' : isWiki ? '<span class="mini-tag mini-tag-cyan">WIKI</span>' : ''}
      </div>
      <div class="armory-gun-stats">
        <span>${w.baseStats.rpm} RPM</span>
        <span>DMG ${w.damageRanges[0].damage}</span>
        <span>MAG ${w.baseStats.magSize}</span>
      </div>
    `;
    card.addEventListener('click', async () => {
      state.equipped = {};
      state.hoverPreview = null;
      await loadWeapon(w.id);
      closeSlotTray();
      els.armoryModal.classList.add('hidden');
      renderAll();
      if (state.activeView === 'optimizer') runAndRenderOptimizer();
      showToast(`Loaded ${w.name} (${w.class})`);
    });
    els.armoryWeaponGrid.appendChild(card);
  }
}

/* Season Meta & Community Intel Tab */
function renderMetaIntel() {
  if (!state.metaFeed) return;
  const mf = state.metaFeed;
  els.metaSeasonTag.textContent = mf.season || 'SEASON 11';
  els.metaUpdatedTag.textContent = mf.updatedAt ? `SYNCED ${mf.updatedAt.slice(0, 10)}` : '';
  els.metaSummaryText.textContent = mf.summary || '';

  const isMp = state.metaIntelMode === 'mp';
  const ids = isMp ? mf.mpMetaTop || [] : mf.brMetaTop || [];

  els.metaTierGrid.innerHTML = '';
  for (const wid of ids) {
    const w = state.catalog.find((x) => x.id === wid);
    if (!w) continue;
    const tier = isMp ? w.mpTier : w.brTier;
    const card = document.createElement('button');
    card.className = 'meta-gun-card';
    card.innerHTML = `
      <div class="meta-gun-head">
        <span class="meta-gun-name">${w.name}</span>
        <span class="tier-pill tier-${tier}">${tier}-TIER</span>
      </div>
      <span class="micro-label">${w.class}</span>
      <span class="mono-cyan" style="font-size:10px">★ Load Perfect Build →</span>
    `;
    card.addEventListener('click', async () => {
      state.currentModeId = isMp ? 'MP' : 'BR_300';
      const loaded = await loadWeapon(w.id);
      const mode = getCurrentMode();
      state.distanceMeters = mode.defaultRange;
      syncDistanceSliders();
      const verdict = evaluateBuildVerdict(loaded, mode, {}, state.distanceMeters, state.hitbox);
      state.equipped = { ...verdict.refBuild.equipped };
      closeSlotTray();
      renderAll();
      switchView('gunsmith');
      showToast(`Loaded ${loaded.name} Perfect ${mode.shortLabel} Build!`);
    });
    els.metaTierGrid.appendChild(card);
  }

  // Balance highlights
  els.metaBalanceList.innerHTML = '';
  for (const item of mf.balanceHighlights || []) {
    const div = document.createElement('div');
    div.className = 'meta-balance-item';
    div.innerHTML = `
      <div class="meta-gun-head">
        <strong style="font-family:var(--font-display)">${item.weaponName}</strong>
        <span class="mini-tag mini-tag-gold">${item.change}</span>
      </div>
      <span class="muted-desc" style="font-size:12px">${item.note}</span>
    `;
    div.addEventListener('click', async () => {
      if (state.catalog.some((w) => w.id === item.weaponId)) {
        await loadWeapon(item.weaponId);
        const mode = getCurrentMode();
        const verdict = evaluateBuildVerdict(getCurrentWeapon(), mode, {}, state.distanceMeters, state.hitbox);
        state.equipped = { ...verdict.refBuild.equipped };
        renderAll();
        switchView('gunsmith');
      }
    });
    els.metaBalanceList.appendChild(div);
  }

  // Live Community & Patch Feed
  els.metaFeedList.innerHTML = (mf.feed || [])
    .map((f) => {
      const srcCls = `src-${(f.source || 'Forum').split(' ')[0]}`;
      return `
        <a class="feed-card" href="${f.url}" target="_blank" rel="noopener noreferrer">
          <div class="feed-meta-row">
            <span class="src-badge ${srcCls}">${f.source}</span>
            <span class="micro-label">${f.channel || f.tag || ''} · ${f.publishedAt || ''}</span>
          </div>
          <div class="feed-title">${f.title}</div>
        </a>
      `;
    })
    .join('');
}

function renderHitboxSelectors() {
  const shortLabels = { head: 'HEAD', upperChest: 'UPPER', lowerChest: 'LOWER', limbs: 'LIMBS' };
  [els.hudHitboxSelector, els.labHitboxSelector].forEach((container) => {
    container.innerHTML = '';
    for (const hb of HITBOXES) {
      const btn = document.createElement('button');
      btn.className = `seg-btn ${hb.id === state.hitbox ? 'active' : ''}`;
      btn.textContent = shortLabels[hb.id] || hb.label;
      btn.addEventListener('click', () => {
        state.hitbox = hb.id;
        renderHitboxSelectors();
        renderAll();
      });
      container.appendChild(btn);
    }
  });
}

function renderModeSwitcher() {
  els.modeSwitcher.innerHTML = '';
  for (const mode of state.modes) {
    const btn = document.createElement('button');
    btn.className = `mode-btn ${mode.id === state.currentModeId ? 'active' : ''}`;
    btn.textContent = mode.shortLabel;
    btn.title = mode.description;
    btn.dataset.modeId = mode.id;
    btn.addEventListener('click', () => {
      state.currentModeId = mode.id;
      state.distanceMeters = mode.defaultRange;
      syncDistanceSliders();
      renderAll();
      if (state.activeView === 'optimizer') runAndRenderOptimizer();
    });
    els.modeSwitcher.appendChild(btn);
  }
}

function syncDistanceSliders() {
  els.hudDistanceSlider.value = String(state.distanceMeters);
  els.hudDistanceVal.textContent = `${state.distanceMeters}m`;
  els.rangeDistanceSlider.value = String(state.distanceMeters);
  els.rangeDistanceValue.textContent = `${state.distanceMeters}m`;
}

function switchView(viewId) {
  state.activeView = viewId;
  document.querySelectorAll('[data-view]').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === viewId);
  });

  const isGunsmith = viewId === 'gunsmith';
  els.gunsmithLeftHud.classList.toggle('hidden', !isGunsmith);
  els.telemetryHud.classList.toggle('hidden', !isGunsmith);
  els.verdictBanner.classList.toggle('hidden', !isGunsmith);
  els.mobileQuick3d.classList.toggle('hidden', !isGunsmith);
  els.mobileSlotStrip.classList.toggle('hidden', !isGunsmith || Boolean(state.activeSlot));
  els.mobileVerdictPopover.classList.add('hidden');
  els.telemetryHud.classList.remove('mobile-expanded');
  els.btnMobileStatsToggle.classList.remove('active');
  els.btnMobileStatsToggle.setAttribute('aria-expanded', 'false');

  if (!isGunsmith) els.attachmentTray.classList.remove('open');
  else if (state.activeSlot) els.attachmentTray.classList.add('open');

  els.overlayRange2d.classList.toggle('hidden', viewId !== 'range2d');
  els.overlayTtkLab.classList.toggle('hidden', viewId !== 'ttklab');
  els.overlayOptimizer.classList.toggle('hidden', viewId !== 'optimizer');
  els.overlayMetaIntel.classList.toggle('hidden', viewId !== 'metaintel');

  if (viewId === 'range2d') {
    const isSpray = state.rangeSubMode === 'spray';
    liveRange?.setActive(!isSpray);
    requestAnimationFrame(() => {
      if (isSpray) range2d?.resize();
      else liveRange?.resize();
    });
  } else {
    liveRange?.setActive(false);
  }
  if (viewId === 'ttklab') requestAnimationFrame(() => ttkChart?.resize());
  else if (viewId === 'optimizer') runAndRenderOptimizer();
  else if (viewId === 'metaintel') renderMetaIntel();
}

function renderOptimizerGoals() {
  els.optimizerGoalSelect.innerHTML = '';
  for (const goal of OPTIMIZER_GOALS) {
    const opt = document.createElement('option');
    opt.value = goal.id;
    opt.textContent = goal.label;
    if (goal.id === state.optimizerGoal) opt.selected = true;
    els.optimizerGoalSelect.appendChild(opt);
  }
  const active = OPTIMIZER_GOALS.find((g) => g.id === state.optimizerGoal);
  els.optimizerGoalDesc.textContent = active?.description || '';
}

function runAndRenderOptimizer() {
  const weapon = getCurrentWeapon();
  const mode = getCurrentMode();
  if (!weapon || !mode) return;

  const top3 = optimizeBuilds(weapon, mode, state.optimizerGoal);
  els.optimizerResults.innerHTML = '';

  for (const build of top3) {
    const card = document.createElement('div');
    card.className = 'opt-card';
    card.innerHTML = `
      <div>
        <div class="opt-card-head">
          <span class="opt-rank">#${build.rank} ${build.title}</span>
          <span class="mini-tag mini-tag-cyan">SCORE ${build.score}</span>
        </div>
        <div class="opt-chips" style="margin-top:8px">
          ${build.attachments.map((a) => `<div class="opt-chip"><span class="micro-label">${SLOT_LABELS[a.slot]}:</span> ${a.name}</div>`).join('')}
        </div>
      </div>
      <div>
        <div class="opt-highlights" style="margin-bottom:8px">
          ${build.highlights.map((h) => `<span>${h}</span>`).join('')}
        </div>
        <button class="hud-btn hud-btn-gold" style="width:100%">Apply Build &amp; Inspect 3D</button>
      </div>
    `;
    card.querySelector('button').addEventListener('click', () => {
      state.equipped = { ...build.equipped };
      els.limitWarning.classList.add('hidden');
      closeSlotTray();
      renderAll();
      switchView('gunsmith');
      showToast(`Applied ${build.title} (${getEquippedCount(state.equipped)}/5)`);
    });
    els.optimizerResults.appendChild(card);
  }
}

function renderAll() {
  const weapon = getCurrentWeapon();
  const mode = getCurrentMode();
  if (!weapon || !mode) return;

  const { verdict, statsResult, refStats } = renderTelemetryAndVerdict();
  const count = statsResult.equippedCount;

  els.currentWeaponName.textContent = weapon.name;
  els.weaponClassBadge.textContent = weapon.class.toUpperCase();
  els.modeSwitcher.querySelectorAll('.mode-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.modeId === state.currentModeId);
  });

  if (weapon.verified === false) {
    els.verifiedBadge.classList.remove('hidden');
    els.verifiedBadge.title = weapon.patchVersion || 'Placeholder / Estimated Statistics';
  } else {
    els.verifiedBadge.classList.add('hidden');
  }

  els.slotCounterText.textContent = `${count} / ${MAX_ATTACHMENTS}`;
  els.slotPips.querySelectorAll('.pip').forEach((pip, idx) => pip.classList.toggle('filled', idx < count));
  els.modeQuickTag.textContent = mode.label;
  els.btnMobileModeCycle.textContent = mode.shortLabel;
  els.silencedTag.classList.toggle('hidden', !statsResult.silenced);
  if (count < MAX_ATTACHMENTS) els.limitWarning.classList.add('hidden');

  updateCalloutContent();
  renderMobileSlotStrip();
  renderTtkChart(weapon, refStats, statsResult.built, mode);

  viewer3d?.updateWeapon(weapon, state.equipped);
  range2d?.setConfig({
    weapon,
    baseStats: refStats,
    builtStats: statsResult.built,
    mode,
    distanceMeters: state.distanceMeters,
    compareOverlay: state.compareOverlay
  });

  // Sync Live Target Practice with either YOUR BUILD or PERFECT BUILD
  const usePerfect = state.rangeTestBuild === 'perfect';
  const activeEq = usePerfect ? verdict.refBuild.equipped : state.equipped;
  const activeStatsRes = usePerfect ? computeWeaponStats(weapon, activeEq) : statsResult;
  const opticAtt = weapon.attachments?.optic?.find((a) => a.id === activeEq.optic);
  const resolvedOpticVisual = opticAtt?.sightType
    ? opticAtt.sightType === 'holo'
      ? 'optic_holo'
      : opticAtt.sightType === 'sniper'
      ? 'optic_sniper'
      : 'optic_reddot'
    : opticAtt?.visualType || null;
  liveRange?.setConfig({
    weapon,
    stats: activeStatsRes.built,
    mode,
    opticVisual: resolvedOpticVisual,
    silenced: activeStatsRes.silenced,
    subMode: state.rangeSubMode === 'drill' ? 'drill' : 'free',
    behavior: state.rangeBehavior,
    sensitivity: state.rangeSensitivity
  });
}

/* Save / Load & JSON Import/Export */
function getSavedBuilds() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

function setSavedBuilds(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

function renderSavedBuildsList() {
  const list = getSavedBuilds();
  if (list.length === 0) {
    els.savedBuildsList.innerHTML = '<p class="muted-desc">No saved builds yet.</p>';
    return;
  }
  els.savedBuildsList.innerHTML = '';
  list.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'saved-build-item';
    row.innerHTML = `
      <div>
        <div style="font-weight:700">${item.name}</div>
        <div class="micro-label">${item.weaponId.toUpperCase()} · ${item.modeId} · ${getEquippedCount(item.equipped)}/5</div>
      </div>
      <div style="display:flex;gap:6px">
        <button class="hud-btn hud-btn-secondary" data-action="load">Load</button>
        <button class="hud-btn hud-btn-ghost" data-action="del">Del</button>
      </div>
    `;
    row.querySelector('[data-action="load"]').addEventListener('click', async () => {
      await loadWeapon(item.weaponId);
      state.currentModeId = item.modeId || state.currentModeId;
      state.equipped = { ...(item.equipped || {}) };
      renderAll();
      els.buildsModal.classList.add('hidden');
      showToast(`Loaded "${item.name}"`);
    });
    row.querySelector('[data-action="del"]').addEventListener('click', () => {
      setSavedBuilds(getSavedBuilds().filter((_, i) => i !== idx));
      renderSavedBuildsList();
    });
    els.savedBuildsList.appendChild(row);
  });
}

function bindEvents() {
  // Mobile Portrait Fullscreen Landscape Button
  els.btnEnterLandscape.addEventListener('click', async () => {
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      if (screen.orientation?.lock) {
        await screen.orientation.lock('landscape');
      }
    } catch {
      showToast('Please rotate your device horizontally to continue.');
    }
  });

  // Mobile Landscape Controls
  els.btnMobileModeCycle.addEventListener('click', () => {
    const idx = state.modes.findIndex((m) => m.id === state.currentModeId);
    const next = state.modes[(idx + 1) % state.modes.length];
    if (!next) return;
    state.currentModeId = next.id;
    state.distanceMeters = next.defaultRange;
    syncDistanceSliders();
    renderAll();
    if (state.activeView === 'optimizer') runAndRenderOptimizer();
    showToast(`Mode: ${next.label}`);
  });

  els.btnMobileStatsToggle.addEventListener('click', () => {
    els.mobileVerdictPopover.classList.add('hidden');
    const exp = els.telemetryHud.classList.toggle('mobile-expanded');
    els.btnMobileStatsToggle.classList.toggle('active', exp);
    els.btnMobileStatsToggle.setAttribute('aria-expanded', String(exp));
  });

  els.btnCollapseTelemetry.addEventListener('click', () => {
    els.telemetryHud.classList.remove('mobile-expanded');
    els.btnMobileStatsToggle.classList.remove('active');
    els.btnMobileStatsToggle.setAttribute('aria-expanded', 'false');
  });

  els.btnMobileVerdictPill.addEventListener('click', () => {
    els.telemetryHud.classList.remove('mobile-expanded');
    els.btnMobileStatsToggle.classList.remove('active');
    els.mobileVerdictPopover.classList.toggle('hidden');
  });
  els.btnCloseMobVerdict.addEventListener('click', () => els.mobileVerdictPopover.classList.add('hidden'));
  els.btnMobApplyPerfect.addEventListener('click', () => {
    els.btnApplyPerfect.click();
    els.mobileVerdictPopover.classList.add('hidden');
  });
  const copyCodmCode = async (btn) => {
    const code = btn?.dataset?.code || '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      showToast(`COPIED! ${code}`);
    } catch {
      showToast(`CODM Code: ${code}`);
    }
  };
  els.btnCopyCodmCode?.addEventListener('click', () => copyCodmCode(els.btnCopyCodmCode));
  els.btnMobCopyCodmCode?.addEventListener('click', () => copyCodmCode(els.btnMobCopyCodmCode));

  els.btnMobClear.addEventListener('click', () => {
    els.btnClearBuild.click();
    els.mobileVerdictPopover.classList.add('hidden');
  });
  els.btnMobShare.addEventListener('click', () => {
    els.btnShareUrl.click();
    els.mobileVerdictPopover.classList.add('hidden');
  });

  els.btnMobFire.addEventListener('click', () => viewer3d?.triggerTestFire());
  els.btnMobReset.addEventListener('click', () => {
    closeSlotTray();
    viewer3d?.resetCamera();
  });

  // View Pill Nav
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // Apply Perfect Build (from Verdict Banner)
  els.btnApplyPerfect.addEventListener('click', () => {
    const weapon = getCurrentWeapon();
    const mode = getCurrentMode();
    if (!weapon || !mode) return;
    const verdict = evaluateBuildVerdict(weapon, mode, state.equipped, state.distanceMeters, state.hitbox);
    state.equipped = { ...verdict.refBuild.equipped };
    els.limitWarning.classList.add('hidden');
    renderAll();
    if (state.activeSlot) renderAttachmentTray();
    showToast(`Applied ★ Perfect ${mode.shortLabel} Build!`);
  });

  // VS: PERFECT | BASE toggle
  document.querySelectorAll('[data-compare-ref]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.compareRef = btn.dataset.compareRef;
      document.querySelectorAll('[data-compare-ref]').forEach((b) => b.classList.toggle('active', b === btn));
      renderAll();
    });
  });

  // Armory Modal
  els.btnOpenArmory.addEventListener('click', () => {
    renderArmoryModal();
    els.armoryModal.classList.remove('hidden');
    els.armorySearchInput.focus();
  });
  els.btnCloseArmory.addEventListener('click', () => els.armoryModal.classList.add('hidden'));
  els.armoryModal.addEventListener('click', (e) => {
    if (e.target === els.armoryModal) els.armoryModal.classList.add('hidden');
  });
  els.armorySearchInput.addEventListener('input', (e) => {
    state.armorySearch = e.target.value;
    renderArmoryModal();
  });
  els.armoryTierFilters.querySelectorAll('[data-tier]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.armoryTier = btn.dataset.tier;
      els.armoryTierFilters.querySelectorAll('[data-tier]').forEach((b) => b.classList.toggle('active', b === btn));
      renderArmoryModal();
    });
  });

  document.querySelectorAll('[data-armory-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.armoryScope = btn.dataset.armoryScope;
      document.querySelectorAll('[data-armory-scope]').forEach((b) => b.classList.toggle('active', b === btn));
      renderArmoryModal();
    });
  });

  // Meta Intel MP / BR Filter
  document.querySelectorAll('[data-meta-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.metaIntelMode = btn.dataset.metaMode;
      document.querySelectorAll('[data-meta-mode]').forEach((b) => b.classList.toggle('active', b === btn));
      renderMetaIntel();
    });
  });

  // Clear Build
  els.btnClearBuild.addEventListener('click', () => {
    state.equipped = {};
    state.hoverPreview = null;
    renderAll();
    if (state.activeSlot) renderAttachmentTray();
    showToast('Cleared all attachments');
  });

  // 3D Armory Controls
  els.btnTestFire.addEventListener('click', () => viewer3d?.triggerTestFire());
  els.btnToggleTurntable.addEventListener('click', () => {
    state.turntable = !state.turntable;
    els.btnToggleTurntable.classList.toggle('active', state.turntable);
    viewer3d?.setTurntable(state.turntable);
  });
  els.btnToggleWireframe.addEventListener('click', () => {
    state.wireframe = !state.wireframe;
    els.btnToggleWireframe.classList.toggle('active', state.wireframe);
    viewer3d?.setWireframe(state.wireframe);
  });
  els.btnResetCamera.addEventListener('click', () => {
    closeSlotTray();
    viewer3d?.resetCamera();
  });

  // Calibration Drawer
  const syncCalUI = () => {
    if (!viewer3d) return;
    const cfg = viewer3d.getCalibrationConfig();
    els.calRotLabel.textContent = `${cfg.modelTransform.rotationDeg.join(', ')}°`;
    els.calScaleSlider.value = String(cfg.modelTransform.scale);
    els.calScaleVal.textContent = `${cfg.modelTransform.scale.toFixed(2)}×`;
    const slot = els.calSocketSelect.value || 'muzzle';
    const c = cfg.modelSockets[slot] || [0, 0, 0];
    els.calSockX.value = c[0];
    els.calSockY.value = c[1];
    els.calSockZ.value = c[2];
  };
  els.btnToggleCalibrate.addEventListener('click', () => {
    const isHidden = els.calibrateDrawer.classList.toggle('hidden');
    els.btnToggleCalibrate.classList.toggle('active', !isHidden);
    if (!isHidden) syncCalUI();
  });
  els.btnCloseCalibrate.addEventListener('click', () => {
    els.calibrateDrawer.classList.add('hidden');
    els.btnToggleCalibrate.classList.remove('active');
  });
  const rotateAxis = (idx) => {
    if (!viewer3d) return;
    const cfg = viewer3d.getCalibrationConfig();
    cfg.modelTransform.rotationDeg[idx] = (cfg.modelTransform.rotationDeg[idx] + 90) % 360;
    viewer3d.setModelTransform(cfg.modelTransform);
    syncCalUI();
  };
  els.btnRotX.addEventListener('click', () => rotateAxis(0));
  els.btnRotY.addEventListener('click', () => rotateAxis(1));
  els.btnRotZ.addEventListener('click', () => rotateAxis(2));
  els.calScaleSlider.addEventListener('input', (e) => {
    if (!viewer3d) return;
    const cfg = viewer3d.getCalibrationConfig();
    cfg.modelTransform.scale = Number(e.target.value);
    viewer3d.setModelTransform(cfg.modelTransform);
    els.calScaleVal.textContent = `${cfg.modelTransform.scale.toFixed(2)}×`;
  });
  els.calSocketSelect.addEventListener('change', syncCalUI);
  const onSocketInput = () => {
    if (!viewer3d) return;
    viewer3d.setSlotSocket(els.calSocketSelect.value, [
      Number(els.calSockX.value) || 0,
      Number(els.calSockY.value) || 0,
      Number(els.calSockZ.value) || 0
    ]);
  };
  els.calSockX.addEventListener('input', onSocketInput);
  els.calSockY.addEventListener('input', onSocketInput);
  els.calSockZ.addEventListener('input', onSocketInput);
  els.btnCopyCalJson.addEventListener('click', async () => {
    if (!viewer3d) return;
    const json = JSON.stringify(viewer3d.getCalibrationConfig(), null, 2);
    try {
      await navigator.clipboard.writeText(json);
      showToast('Calibration JSON copied!');
    } catch {
      showToast('Check console for calibration JSON.');
      console.info(json);
    }
  });

  // 3D Credits Modal
  els.btnCredits.addEventListener('click', async () => {
    const items = [];
    for (const id of Object.keys(state.weaponOverridesIndex)) {
      const w = await loadWeapon(id).catch(() => null);
      if (w?.modelCredit) items.push({ label: `Weapon: ${w.name}`, ...w.modelCredit });
    }
    for (const arch of Object.values(state.archetypesManifest)) {
      if (arch?.credit) items.push({ label: `Archetype: ${arch.label}`, ...arch.credit });
    }
    const seenAtt = new Set();
    for (const entry of Object.values(state.attachmentModelsManifest.attachments || {})) {
      if (entry?.credit && !seenAtt.has(entry.id)) {
        seenAtt.add(entry.id);
        items.push({ label: `Attachment: ${entry.id}`, ...entry.credit });
      }
    }
    els.creditsList.innerHTML = items
      .map(
        (c) => `
        <div class="credit-item">
          <span class="micro-label">${c.label}</span>
          <a href="${c.url}" target="_blank" rel="noopener noreferrer">${c.title}</a>
          <span class="muted-desc">by <strong>${c.author}</strong> · License: ${c.license}</span>
        </div>`
      )
      .join('');
    els.creditsModal.classList.remove('hidden');
  });
  els.btnCloseCredits.addEventListener('click', () => els.creditsModal.classList.add('hidden'));
  els.creditsModal.addEventListener('click', (e) => {
    if (e.target === els.creditsModal) els.creditsModal.classList.add('hidden');
  });

  // Attachment Tray
  els.btnCloseTray.addEventListener('click', closeSlotTray);
  els.btnUnequipSlot.addEventListener('click', () => {
    if (state.activeSlot) handleEquip(state.activeSlot, null);
  });

  // Telemetry Details Drawer
  els.btnToggleDetails.addEventListener('click', () => {
    state.detailsExpanded = !state.detailsExpanded;
    els.detailsDrawer.classList.toggle('hidden', !state.detailsExpanded);
    els.btnToggleDetails.setAttribute('aria-expanded', String(state.detailsExpanded));
    els.detailsChevron.textContent = state.detailsExpanded ? '▾' : '▸';
  });

  // Synced Distance Sliders
  const onDistanceChange = (e) => {
    state.distanceMeters = Number(e.target.value);
    syncDistanceSliders();
    renderAll();
  };
  els.hudDistanceSlider.addEventListener('input', onDistanceChange);
  els.rangeDistanceSlider.addEventListener('input', onDistanceChange);

  // 2D Range & Live Target Practice Controls
  document.querySelectorAll('[data-range-submode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.rangeSubMode = btn.dataset.rangeSubmode;
      document.querySelectorAll('[data-range-submode]').forEach((b) => b.classList.toggle('active', b === btn));
      const isSpray = state.rangeSubMode === 'spray';
      const isDrill = state.rangeSubMode === 'drill';
      els.liveRangeContainer.classList.toggle('hidden', isSpray);
      els.sprayLabContainer.classList.toggle('hidden', !isSpray);
      els.rangeBehaviorNav.classList.toggle('hidden', isSpray);
      els.btnStartDrill.classList.toggle('hidden', !isDrill);
      els.liveTimerPill.classList.toggle('hidden', !isDrill);
      els.livePbCell.classList.toggle('hidden', !isDrill);
      els.drillSummaryCard.classList.add('hidden');

      if (isDrill) {
        liveRange?.startDrill();
      } else {
        liveRange?.stopDrill();
      }
      liveRange?.setActive(!isSpray && state.activeView === 'range2d');
      renderAll();
      requestAnimationFrame(() => (isSpray ? range2d?.resize() : liveRange?.resize()));
    });
  });

  document.querySelectorAll('[data-behavior]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.rangeBehavior = btn.dataset.behavior;
      document.querySelectorAll('[data-behavior]').forEach((b) => b.classList.toggle('active', b === btn));
      renderAll();
    });
  });

  document.querySelectorAll('[data-range-build]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.rangeTestBuild = btn.dataset.rangeBuild;
      document.querySelectorAll('[data-range-build]').forEach((b) => b.classList.toggle('active', b === btn));
      renderAll();
      showToast(state.rangeTestBuild === 'perfect' ? 'Testing ★ Perfect Meta Build' : 'Testing Your Custom Build');
    });
  });

  els.btnStartDrill.addEventListener('click', () => {
    els.drillSummaryCard.classList.add('hidden');
    liveRange?.startDrill();
  });
  els.btnDrillAgain.addEventListener('click', () => {
    els.drillSummaryCard.classList.add('hidden');
    liveRange?.startDrill();
  });
  els.btnDrillClose.addEventListener('click', () => els.drillSummaryCard.classList.add('hidden'));
  els.btnLiveReset.addEventListener('click', () => {
    els.drillSummaryCard.classList.add('hidden');
    if (state.rangeSubMode === 'drill') liveRange?.startDrill();
    else liveRange?.resetRange();
  });
  els.btnFpsLock.addEventListener('click', () => liveRange?.requestPointerLock());
  els.btnRangeMute.addEventListener('click', () => {
    const nextMuted = !audioEngine.isMuted();
    audioEngine.setMuted(nextMuted);
    els.btnRangeMute.textContent = nextMuted ? '🔇' : '🔊';
  });

  // Desktop keyboard shortcuts when in Live Range
  window.addEventListener('keydown', (e) => {
    if (state.activeView !== 'range2d' || state.rangeSubMode === 'spray') return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'Shift') liveRange?.setAdsHeld(true);
    if (e.key === 'r' || e.key === 'R') liveRange?.triggerReload();
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') liveRange?.setAdsHeld(false);
  });

  // Mobile Multi-Touch Range Buttons (separate pointerIds from canvas aim drag)
  els.mobSensSlider.addEventListener('input', (e) => {
    state.rangeSensitivity = Number(e.target.value);
    els.mobSensVal.textContent = `${state.rangeSensitivity.toFixed(1)}x`;
    renderAll();
  });
  const bindHoldBtn = (el, onDown, onUp) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('pressed');
      el.setPointerCapture?.(e.pointerId);
      onDown();
    });
    const up = (e) => {
      e.preventDefault();
      el.classList.remove('pressed');
      onUp();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  bindHoldBtn(els.btnTouchFire, () => liveRange?.setFiring(true), () => liveRange?.setFiring(false));
  bindHoldBtn(els.btnTouchOneTap, () => liveRange?.setOneTapFire(true), () => liveRange?.setOneTapFire(false));
  els.btnTouchAds.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const isOn = liveRange?.toggleAds();
    els.btnTouchAds.classList.toggle('active', Boolean(isOn));
  });
  els.btnTouchReload.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    liveRange?.triggerReload();
  });

  els.chkCompareOverlay.addEventListener('change', (e) => {
    state.compareOverlay = e.target.checked;
    renderAll();
  });
  els.btnResetTarget.addEventListener('click', () => range2d?.resetTarget());
  els.chartMetricSelect.addEventListener('change', (e) => {
    state.chartMetric = e.target.value;
    renderAll();
  });

  // Optimizer
  els.optimizerGoalSelect.addEventListener('change', (e) => {
    state.optimizerGoal = e.target.value;
    renderOptimizerGoals();
    runAndRenderOptimizer();
  });
  els.btnRunOptimizer.addEventListener('click', runAndRenderOptimizer);

  // Share URL
  els.btnShareUrl.addEventListener('click', async () => {
    window.history.replaceState(null, '', buildShareHash());
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('Shareable build URL copied!');
    } catch {
      showToast('URL hash updated — copy from address bar.');
    }
  });

  // Builds Modal
  els.btnSaveLoad.addEventListener('click', () => {
    renderSavedBuildsList();
    els.buildsModal.classList.remove('hidden');
  });
  els.btnCloseModal.addEventListener('click', () => els.buildsModal.classList.add('hidden'));
  els.buildsModal.addEventListener('click', (e) => {
    if (e.target === els.buildsModal) els.buildsModal.classList.add('hidden');
  });
  els.btnSaveCurrentBuild.addEventListener('click', () => {
    const weapon = getCurrentWeapon();
    const name = els.buildNameInput.value.trim() || `${weapon.name} ${state.currentModeId}`;
    const list = getSavedBuilds();
    list.unshift({ name, weaponId: state.currentWeaponId, modeId: state.currentModeId, equipped: { ...state.equipped }, savedAt: Date.now() });
    setSavedBuilds(list.slice(0, 20));
    els.buildNameInput.value = '';
    renderSavedBuildsList();
    showToast(`Saved "${name}"`);
  });
  els.btnExportJson.addEventListener('click', () => {
    els.jsonBuildBox.value = JSON.stringify({ weaponId: state.currentWeaponId, modeId: state.currentModeId, equipped: state.equipped }, null, 2);
    showToast('Build JSON generated');
  });
  els.btnImportJson.addEventListener('click', async () => {
    try {
      const parsed = JSON.parse(els.jsonBuildBox.value);
      const wId = parsed.weaponId || parsed.w;
      const mId = parsed.modeId || parsed.m;
      const eq = parsed.equipped || parsed.e || {};
      if (!wId) throw new Error('Missing weaponId');
      await loadWeapon(wId);
      if (mId && state.modes.some((m) => m.id === mId)) state.currentModeId = mId;
      const sanitized = {};
      let c = 0;
      for (const s of ATTACHMENT_SLOTS) {
        if (eq[s] && c < MAX_ATTACHMENTS) {
          sanitized[s] = eq[s];
          c++;
        }
      }
      state.equipped = sanitized;
      renderAll();
      els.buildsModal.classList.add('hidden');
      showToast('Build imported');
    } catch (err) {
      showToast(`Invalid JSON: ${err.message}`);
    }
  });
}

async function init() {
  try {
    const [modesData, indexData, catalogData, poolsData, archData, attManifestData, metaData] = await Promise.all([
      fetchJson('./data/modes.json'),
      fetchJson('./data/weapons/index.json'),
      fetchJson('./data/weapons_catalog.json'),
      fetchJson('./data/attachments_pool.json'),
      fetchJson('./data/archetypes_manifest.json').catch(() => ({ archetypes: {} })),
      fetchJson('./data/attachments_models.json').catch(() => ({ attachments: {} })),
      fetchJson('./data/meta_feed.json').catch(() => null)
    ]);

    state.modes = modesData.modes || [];
    state.catalog = catalogData.weapons || [];
    state.attachmentsPools = poolsData || {};
    state.archetypesManifest = archData.archetypes || {};
    state.attachmentModelsManifest = attManifestData || { attachments: {} };
    state.metaFeed = metaData;

    for (const ov of indexData.weapons || []) {
      state.weaponOverridesIndex[ov.id] = ov;
    }
    const verifiedCount = state.catalog.filter(
      (w) => Boolean(state.weaponOverridesIndex[w.id]?.verifiedBuild || w.verifiedBuild)
    ).length;
    const wikiCount = state.catalog.filter(
      (w) => !(state.weaponOverridesIndex[w.id]?.verifiedBuild || w.verifiedBuild) && w.attachmentsSource === 'cod_wiki'
    ).length;
    if (els.btnArmoryVerifiedOnly) els.btnArmoryVerifiedOnly.textContent = `VERIFIED (${verifiedCount})`;
    if (els.btnArmoryWikiSynced) els.btnArmoryWikiSynced.textContent = `WIKI-SYNCED (${wikiCount})`;
    if (els.btnArmoryAll) els.btnArmoryAll.textContent = `ALL (${state.catalog.length})`;

    const shared = parseHashState();
    if (shared?.w && (state.weaponOverridesIndex[shared.w] || state.catalog.some((w) => w.id === shared.w))) {
      state.currentWeaponId = shared.w;
      if (shared.m && state.modes.some((m) => m.id === shared.m)) state.currentModeId = shared.m;
      const sanitized = {};
      let c = 0;
      for (const s of ATTACHMENT_SLOTS) {
        if (shared.e?.[s] && c < MAX_ATTACHMENTS) {
          sanitized[s] = shared.e[s];
          c++;
        }
      }
      state.equipped = sanitized;
    }

    await loadWeapon(state.currentWeaponId);
    state.equipped = sanitizeEquipped(getCurrentWeapon(), state.equipped);

    const mode = getCurrentMode();
    state.distanceMeters = mode.defaultRange;
    syncDistanceSliders();

    initCalloutNodes();
    els.calSocketSelect.innerHTML = ATTACHMENT_SLOTS.map((s) => `<option value="${s}">${SLOT_LABELS[s]}</option>`).join('');

    viewer3d = new GunsmithViewer3D(els.viewer3dContainer, handleAnchorsProjected, ({ meshes }) => {
      if (!meshes || meshes.length === 0) {
        els.calMeshList.innerHTML = '<span class="muted-desc">Procedural fallback active</span>';
        return;
      }
      els.calMeshList.innerHTML = '';
      meshes.slice(0, 60).forEach((m) => {
        const lbl = document.createElement('label');
        lbl.className = 'cal-mesh-item';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = m.visible;
        cb.addEventListener('change', () => viewer3d.setMeshVisible(m.name, cb.checked));
        const span = document.createElement('span');
        span.textContent = m.name;
        lbl.append(cb, span);
        els.calMeshList.appendChild(lbl);
      });
    });
    viewer3d.setAttachmentManifest(state.attachmentModelsManifest);

    audioEngine = new RangeAudioEngine();
    liveRange = new LiveTargetRange(els.liveRangeCanvas, audioEngine, {
      onHudUpdate: (h) => {
        els.liveTimerVal.textContent = `${h.drillTimeLeft.toFixed(1)}s`;
        els.liveElimsVal.textContent = String(h.elims);
        els.liveAccVal.textContent = `${h.accuracy}%`;
        els.liveHsVal.textContent = `${h.hsPct}%`;
        els.liveTtkVal.textContent = `${h.avgTtk}ms`;
        els.liveStreakVal.textContent = String(h.bestStreak);
        els.livePbVal.textContent = h.pb ? `${h.pb.elims}` : '—';
        els.btnFpsLock.classList.toggle('active', Boolean(h.pointerLocked));
      },
      onDrillComplete: (sum) => {
        els.drillPbBadge.classList.toggle('hidden', !sum.isNewPb);
        els.drillSummaryGrid.innerHTML = `
          <div class="drill-stat-box"><div class="micro-label">ELIMINATIONS</div><div class="mono-gold" style="font-size:18px">${sum.elims}</div></div>
          <div class="drill-stat-box"><div class="micro-label">ACCURACY</div><div class="mono" style="font-size:18px">${sum.accuracy}%</div></div>
          <div class="drill-stat-box"><div class="micro-label">HEADSHOT %</div><div class="mono-cyan" style="font-size:18px">${sum.hsPct}%</div></div>
          <div class="drill-stat-box"><div class="micro-label">AVG REAL TTK</div><div class="mono" style="font-size:18px">${sum.avgTtk}ms</div></div>
        `;
        els.drillSummaryCard.classList.remove('hidden');
      }
    });

    range2d = new FiringRange2D(els.range2dCanvas, (tel) => {
      els.rangeHpText.textContent = `${tel.hpRemaining} / ${tel.targetHp}`;
      const pct = Math.max(0, Math.min(100, (tel.hpRemaining / Math.max(1, tel.targetHp)) * 100));
      els.rangeHpFill.style.width = `${pct}%`;
      els.rangeMagText.textContent = `${tel.ammoRemaining}/${tel.magSize}`;
      els.rangeShotsText.textContent = String(tel.shotsFired);
      els.rangeAccText.textContent = `${tel.accuracy}%`;
      els.rangeZoneText.textContent = tel.lastHitZone;
    });

    renderModeSwitcher();
    renderHitboxSelectors();
    renderOptimizerGoals();
    bindEvents();
    renderAll();
  } catch (err) {
    console.error('Initialization failed:', err);
    showToast(`Failed to load simulator: ${err.message}`);
  }
}

init();
