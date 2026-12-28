import {
  ATTACHMENT_SLOTS,
  MAX_ATTACHMENTS,
  computeWeaponStats,
  computeBallisticsAtDistance
} from './ballistics.js';

export const OPTIMIZER_GOALS = [
  {
    id: 'mp_rush',
    label: 'MP Aggressive Rush',
    description: 'Fastest ADS, Sprint-to-Fire, strafe mobility, and close-range lethality (10m).'
  },
  {
    id: 'mp_flex',
    label: 'MP Flex / Control',
    description: 'Balanced ADS handling, tight recoil, BSA, and mid-range TTK (25m).'
  },
  {
    id: 'br_beam',
    label: 'BR Long-Range Beam',
    description: 'Tight BSA, low recoil, high bullet velocity, extended range & mag capacity (55m).'
  },
  {
    id: 'br_hipfire',
    label: 'BR Hipfire / Close Range',
    description: 'Minimal hipfire spread, snappy sprint-to-fire, mobility, and large mag (10m).'
  },
  {
    id: 'quickscope',
    label: 'Quickscope / Mobility',
    description: 'Maximum ADS speed, sprint-to-fire, movement speed, and manageable flinch.'
  }
];

function scoreBuild(weapon, mode, equipped, goalId) {
  const { base, built } = computeWeaponStats(weapon, equipped);

  // Percentage improvements relative to base (positive = better)
  const adsImp = (base.adsTimeMs - built.adsTimeMs) / Math.max(1, base.adsTimeMs);
  const stfImp = (base.sprintToFireMs - built.sprintToFireMs) / Math.max(1, base.sprintToFireMs);
  const moveImp = (built.movementSpeedMs - base.movementSpeedMs) / Math.max(0.1, base.movementSpeedMs);
  const adsMoveImp = (built.adsMovementSpeedMs - base.adsMovementSpeedMs) / Math.max(0.1, base.adsMovementSpeedMs);
  const bsaImp = (base.adsSpreadScore - built.adsSpreadScore) / Math.max(0.01, base.adsSpreadScore);
  const hipImp = (base.hipfireSpreadScore - built.hipfireSpreadScore) / Math.max(0.1, base.hipfireSpreadScore);
  const vRecImp = (base.verticalRecoil - built.verticalRecoil) / Math.max(0.1, base.verticalRecoil);
  const hRecImp = (base.horizontalRecoil - built.horizontalRecoil) / Math.max(0.1, base.horizontalRecoil);
  const flinchImp = (base.hitFlinch - built.hitFlinch) / Math.max(0.1, base.hitFlinch);
  const bvImp = (built.bulletSpeedMs - base.bulletSpeedMs) / Math.max(1, base.bulletSpeedMs);
  const magImp = (built.magSize - base.magSize) / Math.max(1, base.magSize);
  const reloadImp = (base.reloadTimeMs - built.reloadTimeMs) / Math.max(1, base.reloadTimeMs);

  const evalDist =
    goalId === 'mp_rush' || goalId === 'br_hipfire'
      ? 10
      : goalId === 'mp_flex'
      ? 25
      : goalId === 'br_beam'
      ? 55
      : 30;

  const baseBal = computeBallisticsAtDistance(weapon, base, mode, evalDist, 'upperChest');
  const builtBal = computeBallisticsAtDistance(weapon, built, mode, evalDist, 'upperChest');

  const ttkImp =
    (baseBal.effectiveTtkMs - builtBal.effectiveTtkMs) / Math.max(100, baseBal.effectiveTtkMs + 100);
  const adsTtkImp =
    (baseBal.adsPlusTtkMs - builtBal.adsPlusTtkMs) / Math.max(150, baseBal.adsPlusTtkMs);

  let score = 0;

  switch (goalId) {
    case 'mp_rush':
      score =
        adsImp * 34 +
        stfImp * 24 +
        moveImp * 18 +
        adsMoveImp * 16 +
        adsTtkImp * 22 +
        hipImp * 8 +
        reloadImp * 6 +
        vRecImp * 4 -
        Math.max(0, -bsaImp - 0.25) * 10;
      break;

    case 'mp_flex':
      score =
        adsTtkImp * 24 +
        ttkImp * 16 +
        adsImp * 16 +
        bsaImp * 20 +
        vRecImp * 18 +
        hRecImp * 14 +
        magImp * 8 +
        flinchImp * 8 +
        (built.silenced ? 3 : 0);
      break;

    case 'br_beam':
      score =
        bsaImp * 30 +
        vRecImp * 26 +
        hRecImp * 20 +
        ttkImp * 22 +
        bvImp * 18 +
        magImp * 16 +
        flinchImp * 8 +
        (built.silenced ? 4 : 0) +
        adsImp * 4;
      break;

    case 'br_hipfire':
      score =
        hipImp * 38 +
        stfImp * 22 +
        moveImp * 18 +
        magImp * 16 +
        ttkImp * 16 +
        vRecImp * 8 +
        reloadImp * 8;
      break;

    case 'quickscope':
      score =
        adsImp * 48 +
        stfImp * 22 +
        moveImp * 14 +
        adsMoveImp * 10 +
        flinchImp * 14 +
        bvImp * 8 +
        reloadImp * 6;
      break;

    default:
      score = adsImp * 20 + bsaImp * 20 + vRecImp * 20 + ttkImp * 20;
  }

  return { score, built, base, builtBal, evalDist };
}

/**
 * Evaluate valid 5-attachment builds and return the Top 3 distinct recommendations.
 */
export function optimizeBuilds(weapon, mode, goalId = 'mp_flex') {
  // Pre-rank each slot's attachments individually and take top 2 per slot to keep search instant (<25ms)
  const slotCandidates = {};
  for (const slot of ATTACHMENT_SLOTS) {
    const pool = weapon.attachments?.[slot] || [];
    if (pool.length === 0) continue;

    const ranked = pool
      .map((att) => {
        const res = scoreBuild(weapon, mode, { [slot]: att.id }, goalId);
        return { att, singleScore: res.score };
      })
      .sort((a, b) => b.singleScore - a.singleScore);

    slotCandidates[slot] = ranked.slice(0, 2).map((r) => r.att);
  }

  const availableSlots = ATTACHMENT_SLOTS.filter((s) => slotCandidates[s]?.length > 0);
  const slotCombos = [];

  // Generate all combinations of MAX_ATTACHMENTS (5) slots out of availableSlots (9)
  function chooseSlots(startIdx, chosen) {
    if (chosen.length === MAX_ATTACHMENTS) {
      slotCombos.push([...chosen]);
      return;
    }
    for (let i = startIdx; i < availableSlots.length; i++) {
      chosen.push(availableSlots[i]);
      chooseSlots(i + 1, chosen);
      chosen.pop();
    }
  }
  chooseSlots(0, []);

  const allResults = [];

  // Enumerate candidate attachments for each 5-slot combo
  function expandCombo(slots, idx, currentEquipped) {
    if (idx === slots.length) {
      const evalRes = scoreBuild(weapon, mode, currentEquipped, goalId);
      allResults.push({
        equipped: { ...currentEquipped },
        score: evalRes.score,
        built: evalRes.built,
        base: evalRes.base,
        builtBal: evalRes.builtBal,
        evalDist: evalRes.evalDist
      });
      return;
    }
    const slot = slots[idx];
    for (const att of slotCandidates[slot]) {
      currentEquipped[slot] = att.id;
      expandCombo(slots, idx + 1, currentEquipped);
    }
    delete currentEquipped[slot];
  }

  for (const combo of slotCombos) {
    expandCombo(combo, 0, {});
  }

  allResults.sort((a, b) => b.score - a.score);

  // Pick Top 3 builds that differ by at least 2 attachments for meaningful variety
  const top = [];
  for (const candidate of allResults) {
    const isDistinct = top.every((picked) => {
      let diffs = 0;
      for (const slot of ATTACHMENT_SLOTS) {
        if ((picked.equipped[slot] || null) !== (candidate.equipped[slot] || null)) {
          diffs++;
        }
      }
      return diffs >= 2;
    });
    if (isDistinct) {
      top.push(candidate);
      if (top.length >= 3) break;
    }
  }

  // Build readable labels and highlights
  const rankTitles = ['Optimal Meta Pick', 'Balanced Alternative', 'Specialized Variant'];

  return top.map((item, index) => {
    const attachmentNames = ATTACHMENT_SLOTS.filter((s) => item.equipped[s]).map((s) => {
      const found = weapon.attachments[s].find((a) => a.id === item.equipped[s]);
      return { slot: s, name: found?.name || item.equipped[s] };
    });

    const adsDelta = item.built.adsTimeMs - item.base.adsTimeMs;
    const bsaPct = Math.round(
      ((item.built.adsSpreadScore - item.base.adsSpreadScore) / Math.max(0.01, item.base.adsSpreadScore)) * 100
    );
    const vRecPct = Math.round(
      ((item.built.verticalRecoil - item.base.verticalRecoil) / Math.max(0.01, item.base.verticalRecoil)) * 100
    );

    return {
      rank: index + 1,
      title: rankTitles[index] || `Build #${index + 1}`,
      score: Math.round(50 + item.score * 1.4),
      equipped: item.equipped,
      attachments: attachmentNames,
      highlights: [
        `ADS ${item.built.adsTimeMs}ms (${adsDelta >= 0 ? '+' : ''}${adsDelta}ms)`,
        `BSA ${bsaPct >= 0 ? '+' : ''}${bsaPct}%`,
        `V-Recoil ${vRecPct >= 0 ? '+' : ''}${vRecPct}%`,
        `TTK@${item.evalDist}m: ${item.builtBal.effectiveTtkMs}ms`
      ]
    };
  });
}

function defaultGoalForMode(weapon, mode) {
  if (weapon.archetype === 'SNIPER' && mode.id === 'MP') return 'quickscope';
  if (mode.id === 'MP') return weapon.archetype === 'SMG' || weapon.archetype === 'SHOTGUN' ? 'mp_rush' : 'mp_flex';
  if (weapon.archetype === 'SMG' || weapon.archetype === 'SHOTGUN') return 'br_hipfire';
  return 'br_beam';
}

export function isExactBuildMatch(eqA = {}, eqB = {}) {
  for (const slot of ATTACHMENT_SLOTS) {
    if ((eqA[slot] || null) !== (eqB[slot] || null)) return false;
  }
  return true;
}

/**
 * Resolve the Reference Perfect Meta Build for a weapon + mode.
 * Only marks isVerified = true if weapon.verifiedBuild === true AND every single
 * attachment ID exists on weapon.attachments with zero conflicts.
 */
export function getReferencePerfectBuild(weapon, mode) {
  const curated = weapon?.perfectBuilds?.[mode.id];
  if (curated?.equipped) {
    const entries = Object.entries(curated.equipped).filter(([, id]) => Boolean(id));
    const cleanEq = {};
    let allValid = entries.length > 0 && entries.length <= MAX_ATTACHMENTS;

    for (const [slot, id] of entries) {
      if (!ATTACHMENT_SLOTS.includes(slot)) {
        allValid = false;
        break;
      }
      const att = weapon.attachments?.[slot]?.find((a) => a.id === id);
      if (!att) {
        allValid = false;
        break;
      }
      cleanEq[slot] = id;
    }

    // Check conflicts between all pairs
    if (allValid) {
      for (const [slot, id] of Object.entries(cleanEq)) {
        const att = weapon.attachments?.[slot]?.find((a) => a.id === id);
        for (const cSlot of att?.conflictsWith || []) {
          if (cleanEq[cSlot]) {
            allValid = false;
            break;
          }
        }
      }
    }

    if (allValid) {
      const isVerified = Boolean(weapon.verifiedBuild === true || curated.verified === true);
      return {
        equipped: cleanEq,
        why: curated.why || `Reference ${mode.label} build.`,
        isCurated: true,
        isVerified,
        shareCode: curated.shareCode || '',
        buildSourceLabel: curated.buildSourceLabel || (isVerified ? 'Season 11 Meta' : 'Community Estimate'),
        buildSourceUrl: curated.buildSourceUrl || (isVerified ? 'https://www.reddit.com/r/CODMobile_Loadouts/' : '')
      };
    }
  }

  const goalId = defaultGoalForMode(weapon, mode);
  const top = optimizeBuilds(weapon, mode, goalId)[0];
  return {
    equipped: top?.equipped || {},
    why: `Algorithmic ${mode.label} estimate (unverified weapon build).`,
    isCurated: false,
    isVerified: false,
    shareCode: '',
    buildSourceLabel: 'Algorithmic Optimizer',
    buildSourceUrl: ''
  };
}

/**
 * Evaluate the user's current build against the mode's Reference Perfect Build.
 */
export function evaluateBuildVerdict(weapon, mode, currentEquipped = {}, distanceMeters = 20, hitbox = 'upperChest') {
  const refBuild = getReferencePerfectBuild(weapon, mode);
  const goalId = defaultGoalForMode(weapon, mode);

  const curRes = computeWeaponStats(weapon, currentEquipped);
  const refRes = computeWeaponStats(weapon, refBuild.equipped);

  const exactMatch = isExactBuildMatch(currentEquipped, refBuild.equipped);
  const curScoreObj = scoreBuild(weapon, mode, currentEquipped, goalId);
  const refScoreObj = scoreBuild(weapon, mode, refBuild.equipped, goalId);

  let score = 100;
  if (!exactMatch) {
    // Compare normalized build score against reference score + attachment count completeness
    const scoreDiff = refScoreObj.score - curScoreObj.score;
    const slotCount = curRes.equippedCount;
    const emptyPenalty = Math.max(0, MAX_ATTACHMENTS - slotCount) * 7;
    const rawPct = 96 - Math.max(0, scoreDiff * 2.1) - emptyPenalty;
    score = Math.max(25, Math.min(97, Math.round(rawPct)));
  }

  let grade = 'SUBOPTIMAL';
  let gradeClass = 'grade-sub';
  if (!refBuild.isVerified) {
    grade = 'COMMUNITY / UNVERIFIED';
    gradeClass = 'grade-a';
  } else if (exactMatch || score >= 98) {
    grade = '★ PERFECT META';
    gradeClass = 'grade-perfect';
  } else if (score >= 90) {
    grade = 'S-TIER';
    gradeClass = 'grade-s';
  } else if (score >= 80) {
    grade = 'A-TIER';
    gradeClass = 'grade-a';
  } else if (score >= 65) {
    grade = 'B-TIER';
    gradeClass = 'grade-b';
  }

  // Plain-English Trade-Off Verdict pills vs. Perfect Build
  const tradeoffs = [];
  if (!exactMatch) {
    const curBal = computeBallisticsAtDistance(weapon, curRes.built, mode, distanceMeters, hitbox);
    const refBal = computeBallisticsAtDistance(weapon, refRes.built, mode, distanceMeters, hitbox);

    const adsDiff = curRes.built.adsTimeMs - refRes.built.adsTimeMs;
    if (Math.abs(adsDiff) >= 6) {
      tradeoffs.push({
        text: `${adsDiff > 0 ? '+' : ''}${adsDiff}ms ${adsDiff > 0 ? 'slower' : 'faster'} ADS`,
        good: adsDiff < 0
      });
    }

    const ttkDiff = curBal.effectiveTtkMs - refBal.effectiveTtkMs;
    if (Math.abs(ttkDiff) >= 12) {
      tradeoffs.push({
        text: `${ttkDiff > 0 ? '+' : ''}${ttkDiff}ms ${ttkDiff > 0 ? 'slower' : 'faster'} TTK`,
        good: ttkDiff < 0
      });
    }

    const vRecPct = Math.round(
      ((curRes.built.verticalRecoil - refRes.built.verticalRecoil) / Math.max(0.1, refRes.built.verticalRecoil)) * 100
    );
    if (Math.abs(vRecPct) >= 4) {
      tradeoffs.push({
        text: `${vRecPct > 0 ? '+' : ''}${vRecPct}% vertical recoil`,
        good: vRecPct < 0
      });
    }

    const bsaPct = Math.round(
      ((curRes.built.adsSpreadScore - refRes.built.adsSpreadScore) / Math.max(0.01, refRes.built.adsSpreadScore)) * 100
    );
    if (Math.abs(bsaPct) >= 5 && tradeoffs.length < 3) {
      tradeoffs.push({
        text: `${bsaPct > 0 ? '+' : ''}${bsaPct}% ADS spread`,
        good: bsaPct < 0
      });
    }

    const rngPct =
      refRes.built.firstRangeMeters < 999
        ? Math.round(
            ((curRes.built.firstRangeMeters - refRes.built.firstRangeMeters) /
              Math.max(1, refRes.built.firstRangeMeters)) *
              100
          )
        : 0;
    if (Math.abs(rngPct) >= 6 && tradeoffs.length < 3) {
      tradeoffs.push({
        text: `${rngPct > 0 ? '+' : ''}${rngPct}% range`,
        good: rngPct > 0
      });
    }

    const magDiff = curRes.built.magSize - refRes.built.magSize;
    if (Math.abs(magDiff) >= 3 && tradeoffs.length < 3) {
      tradeoffs.push({
        text: `${magDiff > 0 ? '+' : ''}${magDiff} mag`,
        good: magDiff > 0
      });
    }

    if (tradeoffs.length === 0) {
      tradeoffs.push({ text: `${curRes.equippedCount}/5 slots equipped`, good: curRes.equippedCount === 5 });
    }
  }

  return {
    isPerfect: exactMatch && refBuild.isVerified,
    isVerifiedBuild: refBuild.isVerified,
    isExactMatch: exactMatch,
    score,
    grade,
    gradeClass,
    refBuild,
    refStats: refRes.built,
    currentStats: curRes.built,
    tradeoffs: tradeoffs.slice(0, 3),
    summary: refBuild.why
  };
}
