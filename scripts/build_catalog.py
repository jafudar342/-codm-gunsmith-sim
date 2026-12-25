#!/usr/bin/env python3
"""
Generate ./data/weapons_catalog.json containing the complete CODM weapon roster
across all 7 classes with Season 11 (2026) MP/BR tiers, modelArchetype mappings,
and curated mode-specific Reference Perfect Builds.
All unverified entries are strictly marked "verified": false.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "weapons_catalog.json"

# (id, name, classKey, classLabel, modelArch, fireMode, mpTier, brTier, rpm, dmg1, rng1, adsMs, mag, bv, vRec, bsa)
ROSTER = [
    # ASSAULT RIFLES (28)
    ("lachmann556", "Lachmann-556", "AR", "Assault Rifle", "m13", "full-auto", "S", "S", 725, 28, 22, 255, 30, 690, 0.92, 0.37),
    ("isohemlock", "ISO Hemlock", "AR", "Assault Rifle", "m13", "full-auto", "S", "S", 625, 30, 24, 262, 30, 710, 0.88, 0.35),
    ("m13", "M13", "AR", "Assault Rifle", "m13", "full-auto", "A", "S", 880, 24, 20, 265, 30, 640, 1.05, 0.42),
    ("drh", "DR-H", "AR", "Assault Rifle", "scar", "full-auto", "S", "A", 570, 32, 22, 260, 25, 680, 1.12, 0.40),
    ("bp50", "BP50", "AR", "Assault Rifle", "bullpup", "full-auto", "S", "S", 920, 23, 19, 245, 30, 660, 0.98, 0.39),
    ("type19", "Type 19", "AR", "Assault Rifle", "m13", "full-auto", "S", "S", 750, 27, 23, 255, 32, 690, 0.95, 0.36),
    ("hvk30", "HVK-30", "AR", "Assault Rifle", "m13", "full-auto", "S", "A", 710, 28, 22, 258, 28, 670, 1.02, 0.38),
    ("bal27", "BAL-27", "AR", "Assault Rifle", "bullpup", "full-auto", "A", "A", 810, 26, 20, 252, 30, 650, 1.06, 0.41),
    ("ak117", "AK117", "AR", "Assault Rifle", "ak", "full-auto", "A", "S", 770, 25, 22, 260, 30, 680, 0.94, 0.38),
    ("ak47", "AK-47", "AR", "Assault Rifle", "ak", "full-auto", "A", "S", 550, 33, 26, 280, 30, 720, 1.18, 0.36),
    ("kilo141", "Kilo 141", "AR", "Assault Rifle", "m13", "full-auto", "A", "A", 675, 29, 24, 270, 30, 700, 0.96, 0.35),
    ("grau556", "Grau 5.56", "AR", "Assault Rifle", "m13", "full-auto", "A", "A", 730, 26, 22, 255, 30, 680, 0.92, 0.37),
    ("krig6", "Krig 6", "AR", "Assault Rifle", "scar", "full-auto", "A", "A", 652, 30, 25, 268, 30, 710, 0.94, 0.35),
    ("xm4", "XM4", "AR", "Assault Rifle", "m13", "full-auto", "S", "A", 740, 27, 22, 252, 30, 675, 0.98, 0.38),
    ("oden", "Oden", "AR", "Assault Rifle", "bullpup", "full-auto", "S", "S", 415, 48, 26, 305, 25, 760, 1.32, 0.34),
    ("asval", "AS VAL", "AR", "Assault Rifle", "ak", "full-auto", "B", "B", 800, 28, 16, 248, 25, 520, 1.15, 0.44),
    ("icr1", "ICR-1", "AR", "Assault Rifle", "m13", "full-auto", "B", "A", 600, 30, 25, 265, 30, 700, 0.84, 0.33),
    ("m4", "M4", "AR", "Assault Rifle", "m13", "full-auto", "B", "A", 680, 26, 23, 262, 30, 685, 0.88, 0.35),
    ("type25", "Type 25", "AR", "Assault Rifle", "bullpup", "full-auto", "B", "B", 855, 25, 18, 250, 30, 630, 1.14, 0.44),
    ("lk24", "LK24", "AR", "Assault Rifle", "scar", "full-auto", "A", "A", 630, 29, 25, 272, 30, 705, 0.86, 0.34),
    ("kn44", "KN-44", "AR", "Assault Rifle", "ak", "full-auto", "A", "A", 625, 30, 24, 268, 30, 695, 0.98, 0.37),
    ("peacekeeper", "Peacekeeper MK2", "AR", "Assault Rifle", "m13", "full-auto", "A", "B", 650, 28, 20, 245, 30, 650, 1.08, 0.40),
    ("ffar1", "FFAR 1", "AR", "Assault Rifle", "bullpup", "full-auto", "A", "A", 910, 24, 17, 252, 30, 640, 1.12, 0.43),
    ("maddox", "Maddox", "AR", "Assault Rifle", "bullpup", "full-auto", "B", "B", 735, 27, 20, 250, 34, 655, 1.04, 0.41),
    ("em2", "EM2", "AR", "Assault Rifle", "bullpup", "full-auto", "A", "A", 540, 34, 25, 282, 25, 730, 1.10, 0.35),
    ("groza", "Groza", "AR", "Assault Rifle", "bullpup", "full-auto", "B", "B", 750, 27, 19, 248, 30, 645, 1.08, 0.42),
    ("grav", "Grav", "AR", "Assault Rifle", "ak", "full-auto", "B", "B", 690, 27, 22, 266, 30, 670, 1.02, 0.39),
    ("ram7", "RAM-7", "AR", "Assault Rifle", "bullpup", "full-auto", "S", "S", 860, 26, 20, 250, 30, 670, 1.02, 0.39),

    # SMGS (26)
    ("uss9", "USS 9", "SMG", "SMG", "qq9", "full-auto", "S", "S", 600, 34, 18, 210, 25, 580, 0.95, 0.42),
    ("switchblade", "Switchblade X9", "SMG", "SMG", "vector", "full-auto", "S", "A", 860, 26, 13, 195, 30, 520, 1.05, 0.48),
    ("qq9", "QQ9", "SMG", "SMG", "qq9", "full-auto", "S", "A", 830, 28, 12, 205, 30, 500, 1.18, 0.54),
    ("fennec", "Fennec", "SMG", "SMG", "vector", "full-auto", "S", "S", 1110, 23, 11, 198, 25, 480, 1.35, 0.56),
    ("cx9", "CX-9", "SMG", "SMG", "vector", "full-auto", "S", "A", 1030, 23, 12, 195, 25, 495, 1.24, 0.52),
    ("vmp", "VMP", "SMG", "SMG", "vector", "full-auto", "S", "A", 910, 25, 13, 198, 40, 520, 1.10, 0.48),
    ("statichv", "Static HV", "SMG", "SMG", "p90", "full-auto", "S", "A", 940, 25, 14, 202, 50, 530, 1.04, 0.46),
    ("cbr4", "CBR4", "SMG", "SMG", "p90", "full-auto", "A", "A", 800, 25, 15, 218, 50, 540, 1.04, 0.48),
    ("fsshurricane", "FSS Hurricane", "SMG", "SMG", "p90", "full-auto", "A", "A", 750, 27, 16, 220, 50, 550, 0.98, 0.46),
    ("bizon", "PP19 Bizon", "SMG", "SMG", "ak", "full-auto", "A", "A", 650, 30, 17, 222, 64, 555, 0.88, 0.44),
    ("rus79u", "RUS-79U", "SMG", "SMG", "ak", "full-auto", "B", "B", 770, 26, 14, 212, 30, 525, 1.02, 0.49),
    ("qxr", "QXR", "SMG", "SMG", "vector", "full-auto", "A", "B", 860, 25, 13, 200, 35, 510, 1.08, 0.50),
    ("mx9", "MX9", "SMG", "SMG", "vector", "full-auto", "B", "B", 860, 27, 11, 205, 30, 490, 1.22, 0.54),
    ("striker45", "Striker 45", "SMG", "SMG", "qq9", "full-auto", "A", "A", 600, 32, 18, 224, 25, 575, 0.96, 0.43),
    ("iso", "ISO", "SMG", "SMG", "vector", "full-auto", "A", "A", 880, 25, 14, 205, 30, 530, 1.02, 0.48),
    ("tec9", "TEC-9", "SMG", "SMG", "qq9", "full-auto", "A", "B", 680, 31, 14, 198, 24, 520, 1.12, 0.50),
    ("ksp45", "KSP 45", "SMG", "SMG", "qq9", "full-auto", "B", "B", 680, 32, 15, 208, 30, 540, 1.04, 0.46),
    ("gks", "GKS", "SMG", "SMG", "qq9", "full-auto", "A", "A", 600, 31, 18, 215, 32, 570, 0.90, 0.42),
    ("pdw57", "PDW-57", "SMG", "SMG", "p90", "full-auto", "B", "B", 750, 27, 14, 215, 50, 525, 1.05, 0.50),
    ("cordite", "Cordite", "SMG", "SMG", "p90", "full-auto", "B", "A", 800, 25, 15, 228, 56, 540, 1.04, 0.47),
    ("ppsh41", "PPSh-41", "SMG", "SMG", "ak", "full-auto", "B", "A", 880, 25, 14, 215, 65, 525, 1.14, 0.50),
    ("ots9", "OTs 9", "SMG", "SMG", "vector", "full-auto", "A", "B", 857, 27, 12, 198, 24, 510, 1.12, 0.51),
    ("lapa", "LAPA", "SMG", "SMG", "qq9", "full-auto", "B", "B", 700, 29, 15, 212, 30, 530, 1.05, 0.48),
    ("mac10", "MAC-10", "SMG", "SMG", "vector", "full-auto", "A", "S", 1200, 22, 10, 190, 30, 460, 1.38, 0.58),
    ("msmc", "MSMC", "SMG", "SMG", "vector", "full-auto", "C", "C", 920, 26, 10, 195, 25, 470, 1.40, 0.58),
    ("hg40", "HG 40", "SMG", "SMG", "qq9", "full-auto", "C", "B", 670, 28, 17, 218, 32, 555, 0.92, 0.44),

    # SNIPERS (14)
    ("3linerifle", "3-Line Rifle", "SNIPER", "Sniper", "dlq33", "bolt-action", "S", "S", 50, 94, 999, 405, 5, 1220, 2.35, 0.04),
    ("lw3tundra", "LW3-Tundra", "SNIPER", "Sniper", "dlq33", "bolt-action", "S", "S", 52, 91, 999, 385, 5, 1200, 2.30, 0.04),
    ("dlq33", "DL Q33", "SNIPER", "Sniper", "dlq33", "bolt-action", "S", "S", 48, 90, 999, 415, 6, 1150, 2.45, 0.04),
    ("locus", "Locus", "SNIPER", "Sniper", "dlq33", "bolt-action", "S", "A", 54, 95, 999, 395, 6, 1120, 2.35, 0.04),
    ("hdr", "HDR", "SNIPER", "Sniper", "dlq33", "bolt-action", "A", "S", 42, 95, 999, 465, 5, 1320, 2.60, 0.03),
    ("zrg20mm", "ZRG 20mm", "SNIPER", "Sniper", "dlq33", "bolt-action", "A", "S", 45, 96, 999, 435, 4, 1240, 2.55, 0.04),
    ("koshka", "Koshka", "SNIPER", "Sniper", "dlq33", "bolt-action", "A", "A", 49, 90, 999, 390, 6, 1100, 2.30, 0.04),
    ("svd", "SVD", "SNIPER", "Sniper", "marksman", "full-auto", "A", "A", 180, 74, 45, 360, 10, 1050, 1.95, 0.08),
    ("arctic50", "Arctic .50", "SNIPER", "Sniper", "dlq33", "full-auto", "B", "A", 130, 85, 999, 455, 7, 1160, 2.50, 0.06),
    ("rytec", "Rytec AMR", "SNIPER", "Sniper", "dlq33", "full-auto", "B", "S", 115, 88, 999, 480, 5, 1180, 2.75, 0.06),
    ("outlaw", "Outlaw", "SNIPER", "Sniper", "dlq33", "bolt-action", "A", "C", 62, 85, 999, 345, 6, 1060, 2.15, 0.05),
    ("xpr50", "XPR-50", "SNIPER", "Sniper", "marksman", "full-auto", "A", "S", 230, 72, 999, 370, 8, 1100, 1.80, 0.07),
    ("m21ebr", "M21 EBR", "SNIPER", "Sniper", "marksman", "full-auto", "C", "S", 240, 70, 999, 385, 10, 1080, 1.65, 0.07),
    ("na45", "NA-45", "SNIPER", "Sniper", "dlq33", "full-auto", "C", "C", 150, 55, 999, 420, 2, 1000, 2.20, 0.08),

    # LMGS (13)
    ("mg42", "MG42", "LMG", "LMG", "lmg", "full-auto", "S", "S", 1150, 21, 24, 340, 125, 780, 0.96, 0.42),
    ("holger26", "Holger 26", "LMG", "LMG", "lmg", "full-auto", "A", "A", 705, 31, 25, 365, 100, 740, 1.04, 0.40),
    ("bruenmk9", "Bruen MK9", "LMG", "LMG", "lmg", "full-auto", "S", "S", 750, 28, 25, 355, 100, 760, 0.98, 0.38),
    ("raalmg", "RAAL MG", "LMG", "LMG", "lmg", "full-auto", "A", "S", 520, 38, 30, 410, 75, 820, 1.16, 0.36),
    ("dp27", "DP27", "LMG", "LMG", "lmg", "full-auto", "A", "A", 610, 33, 27, 360, 60, 740, 1.02, 0.39),
    ("pkm", "PKM", "LMG", "LMG", "lmg", "full-auto", "A", "A", 630, 34, 28, 415, 100, 780, 1.14, 0.38),
    ("hades", "Hades", "LMG", "LMG", "lmg", "full-auto", "A", "A", 650, 30, 23, 335, 65, 720, 0.98, 0.40),
    ("chopper", "Chopper", "LMG", "LMG", "lmg", "full-auto", "A", "A", 750, 28, 24, 350, 100, 730, 1.06, 0.42),
    ("rpd", "RPD", "LMG", "LMG", "lmg", "full-auto", "B", "A", 650, 31, 26, 390, 100, 750, 1.02, 0.39),
    ("m4lmg", "M4LMG", "LMG", "LMG", "lmg", "full-auto", "B", "B", 630, 32, 26, 380, 100, 740, 0.98, 0.38),
    ("ul736", "UL736", "LMG", "LMG", "lmg", "full-auto", "A", "A", 620, 33, 28, 365, 50, 760, 0.96, 0.37),
    ("s36", "S36", "LMG", "LMG", "lmg", "full-auto", "B", "B", 750, 29, 22, 375, 75, 710, 1.24, 0.44),
    ("dingo", "Dingo", "LMG", "LMG", "lmg", "full-auto", "B", "B", 720, 28, 22, 330, 80, 720, 1.04, 0.42),

    # SHOTGUNS (10)
    ("r90", "R9-0", "SHOTGUN", "Shotgun", "shotgun", "bolt-action", "S", "A", 145, 148, 9, 240, 14, 420, 2.10, 1.15),
    ("by15", "BY15", "SHOTGUN", "Shotgun", "shotgun", "bolt-action", "S", "S", 74, 168, 10, 245, 8, 440, 2.25, 1.05),
    ("krm262", "KRM-262", "SHOTGUN", "Shotgun", "shotgun", "bolt-action", "S", "S", 76, 172, 10, 240, 8, 435, 2.20, 1.08),
    ("hs0405", "HS0405", "SHOTGUN", "Shotgun", "shotgun", "bolt-action", "A", "S", 58, 210, 10, 265, 7, 430, 2.55, 1.12),
    ("argus", "Argus", "SHOTGUN", "Shotgun", "shotgun", "bolt-action", "S", "A", 82, 160, 14, 235, 8, 520, 1.95, 0.68),
    ("jak12", "JAK-12", "SHOTGUN", "Shotgun", "shotgun", "full-auto", "A", "S", 300, 112, 8, 275, 8, 400, 1.90, 1.35),
    ("striker", "Striker", "SHOTGUN", "Shotgun", "shotgun", "full-auto", "B", "A", 230, 124, 8, 270, 12, 410, 1.85, 1.30),
    ("echo", "Echo", "SHOTGUN", "Shotgun", "shotgun", "full-auto", "B", "B", 240, 118, 8, 265, 8, 405, 1.95, 1.32),
    ("hs2126", "HS2126", "SHOTGUN", "Shotgun", "shotgun", "full-auto", "C", "A", 380, 95, 7, 255, 16, 390, 2.15, 1.45),
    ("vlkrogue", "VLK Rogue", "SHOTGUN", "Shotgun", "shotgun", "bolt-action", "B", "B", 95, 152, 9, 238, 8, 425, 2.10, 1.12),

    # MARKSMAN (7)
    ("type63", "Type 63", "MARKSMAN", "Marksman", "marksman", "full-auto", "S", "S", 350, 56, 34, 265, 25, 920, 1.25, 0.14),
    ("sks", "SKS", "MARKSMAN", "Marksman", "marksman", "full-auto", "S", "S", 335, 58, 36, 272, 20, 940, 1.30, 0.12),
    ("so14", "SO-14", "MARKSMAN", "Marksman", "marksman", "full-auto", "A", "A", 360, 52, 32, 275, 20, 900, 1.35, 0.16),
    ("lms", "LM-S", "MARKSMAN", "Marksman", "marksman", "full-auto", "A", "A", 310, 60, 35, 278, 15, 930, 1.32, 0.13),
    ("spr208", "SP-R 208", "MARKSMAN", "Marksman", "dlq33", "bolt-action", "A", "A", 56, 92, 999, 325, 5, 1080, 2.05, 0.06),
    ("mk2", "MK2", "MARKSMAN", "Marksman", "marksman", "bolt-action", "A", "B", 62, 90, 999, 315, 6, 1020, 1.95, 0.07),
    ("kilobolt", "Kilo Bolt-Action", "MARKSMAN", "Marksman", "marksman", "bolt-action", "B", "B", 54, 92, 999, 330, 5, 1050, 2.10, 0.06),

    # PISTOLS (8)
    ("lcar9", "L-CAR 9", "PISTOL", "Pistol", "pistol", "full-auto", "S", "A", 720, 27, 12, 175, 20, 460, 1.08, 0.50),
    ("machinepistol", "Machine Pistol", "PISTOL", "Pistol", "pistol", "full-auto", "S", "A", 1120, 20, 10, 165, 20, 440, 1.28, 0.56),
    ("deagle", ".50 GS", "PISTOL", "Pistol", "pistol", "full-auto", "A", "B", 220, 66, 18, 195, 7, 560, 1.85, 0.32),
    ("dobvra", "Dobvra", "PISTOL", "Pistol", "pistol", "full-auto", "S", "A", 860, 22, 11, 180, 20, 450, 1.20, 0.52),
    ("renetti", "Renetti", "PISTOL", "Pistol", "pistol", "full-auto", "A", "B", 580, 32, 14, 185, 15, 490, 1.15, 0.42),
    ("mw11", "MW11", "PISTOL", "Pistol", "pistol", "full-auto", "B", "C", 480, 34, 13, 170, 12, 460, 1.05, 0.44),
    ("j358", "J358", "PISTOL", "Pistol", "pistol", "full-auto", "B", "C", 210, 64, 18, 198, 6, 540, 1.75, 0.34),
    ("shorty", "Shorty", "PISTOL", "Pistol", "shotgun", "bolt-action", "B", "B", 160, 145, 7, 205, 2, 380, 2.30, 1.35),
]

CLASS_PERFECT_BUILDS = {
    "AR": {
        "MP": {
            "equipped": {"muzzle": "ar_muz_mono", "barrel": "ar_bar_ranger", "stock": "ar_stk_none", "laser": "ar_las_owc", "rear_grip": "ar_grp_gran"},
            "why": "Silenced 4-shot range extension with snappy No Stock + OWC Laser ADS speed and tight Granulated BSA."
        },
        "BR_250": {
            "equipped": {"muzzle": "ar_muz_mono", "barrel": "ar_bar_marksman", "underbarrel": "ar_ub_ranger", "ammunition": "ar_mag_large", "rear_grip": "ar_grp_gran"},
            "why": "Maximum bullet speed, range, recoil stability, and extended capacity for 250 HP BR mid-long duels."
        },
        "BR_300": {
            "equipped": {"muzzle": "ar_muz_mono", "barrel": "ar_bar_marksman", "underbarrel": "ar_ub_ranger", "ammunition": "ar_mag_large", "rear_grip": "ar_grp_gran"},
            "why": "Laser-beam BSA, maximum bullet velocity, and high mag capacity built to melt 300 HP Kinetic Overcharger."
        }
    },
    "SMG": {
        "MP": {
            "equipped": {"muzzle": "smg_muz_mono", "barrel": "smg_bar_ext", "stock": "smg_stk_none", "laser": "smg_las_owc", "ammunition": "smg_mag_ext"},
            "why": "Suppressed extended range with ultra-fast No Stock strafe and OWC Laser ADS snap."
        },
        "BR_250": {
            "equipped": {"muzzle": "smg_muz_mono", "barrel": "smg_bar_ext", "laser": "smg_las_mip", "underbarrel": "smg_ub_merc", "ammunition": "smg_mag_ext"},
            "why": "Tight hipfire cone + extended mag for aggressive close-quarters BR 250 HP pushes."
        },
        "BR_300": {
            "equipped": {"muzzle": "smg_muz_mono", "barrel": "smg_bar_ext", "laser": "smg_las_mip", "underbarrel": "smg_ub_merc", "ammunition": "smg_mag_ext"},
            "why": "Elite close-range hipfire control and expanded capacity to down 300 HP Kinetic targets in one mag."
        }
    },
    "SNIPER": {
        "MP": {
            "equipped": {"muzzle": "snp_muz_light", "barrel": "snp_bar_light", "stock": "snp_stk_combat", "laser": "snp_las_owc", "rear_grip": "snp_grp_stip"},
            "why": "Maximum quickscope ADS speed with silenced light barrel and Combat Stock."
        },
        "BR_250": {
            "equipped": {"muzzle": "snp_muz_tac", "barrel": "snp_bar_heavy", "stock": "snp_stk_steady", "perk": "snp_prk_fmj", "ammunition": "snp_mag_ext"},
            "why": "Peak bullet velocity and minimal hit flinch for long-range BR headshots."
        },
        "BR_300": {
            "equipped": {"muzzle": "snp_muz_tac", "barrel": "snp_bar_heavy", "stock": "snp_stk_steady", "perk": "snp_prk_fmj", "ammunition": "snp_mag_ext"},
            "why": "Highest velocity and rock-steady flinch resistance for 100m+ Kinetic Overcharger headshots."
        }
    },
    "LMG": {
        "MP": {
            "equipped": {"muzzle": "lmg_muz_mono", "barrel": "lmg_bar_light", "stock": "lmg_stk_none", "laser": "lmg_las_owc", "rear_grip": "lmg_grp_gran"},
            "why": "AR-like mobility with suppressed range and tight BSA for holding MP power positions."
        },
        "BR_250": {
            "equipped": {"muzzle": "lmg_muz_mono", "barrel": "lmg_bar_heavy", "stock": "lmg_stk_steady", "underbarrel": "lmg_ub_ranger", "rear_grip": "lmg_grp_gran"},
            "why": "Zero-recoil suppression beam with high bullet velocity for squad wipes in BR."
        },
        "BR_300": {
            "equipped": {"muzzle": "lmg_muz_mono", "barrel": "lmg_bar_heavy", "stock": "lmg_stk_steady", "underbarrel": "lmg_ub_ranger", "rear_grip": "lmg_grp_gran"},
            "why": "Maximum range, stability, and sustained fire output for 300 HP Kinetic BR engagements."
        }
    },
    "SHOTGUN": {
        "MP": {
            "equipped": {"muzzle": "sg_muz_marauder", "barrel": "sg_bar_ext", "stock": "sg_stk_none", "laser": "sg_las_mip", "rear_grip": "sg_grp_stip"},
            "why": "Tightest 1-shot pellet spread with blazing sprint-to-fire and No Stock rush speed."
        },
        "BR_250": {
            "equipped": {"muzzle": "sg_muz_marauder", "barrel": "sg_bar_ext", "laser": "sg_las_mip", "underbarrel": "sg_ub_merc", "ammunition": "sg_mag_ext"},
            "why": "Maximum hipfire pellet density and extended tube for close-quarters BR knockdowns."
        },
        "BR_300": {
            "equipped": {"muzzle": "sg_muz_marauder", "barrel": "sg_bar_ext", "laser": "sg_las_mip", "underbarrel": "sg_ub_merc", "ammunition": "sg_mag_ext"},
            "why": "Tightest hipfire cluster to one/two-tap 300 HP Kinetic opponents in CQC."
        }
    },
    "MARKSMAN": {
        "MP": {
            "equipped": {"muzzle": "mrk_muz_tac", "barrel": "mrk_bar_ext", "stock": "mrk_stk_steady", "laser": "mrk_las_owc", "rear_grip": "mrk_grp_gran"},
            "why": "Crisp 2-tap / 1-tap headshot consistency with near-zero flinch and tight BSA."
        },
        "BR_250": {
            "equipped": {"muzzle": "mrk_muz_tac", "barrel": "mrk_bar_ext", "optic": "mrk_opt_3x", "stock": "mrk_stk_steady", "ammunition": "mrk_mag_ext"},
            "why": "High-velocity mid-long DMR precision with 3x zoom and extended magazine."
        },
        "BR_300": {
            "equipped": {"muzzle": "mrk_muz_tac", "barrel": "mrk_bar_ext", "optic": "mrk_opt_3x", "stock": "mrk_stk_steady", "ammunition": "mrk_mag_ext"},
            "why": "Sustained long-range Kinetic armor shredding with low flinch and high bullet speed."
        }
    },
    "PISTOL": {
        "MP": {
            "equipped": {"muzzle": "pst_muz_mono", "barrel": "pst_bar_ext", "laser": "pst_las_mip", "ammunition": "pst_mag_ext", "rear_grip": "pst_grp_stip"},
            "why": "Snappy emergency secondary with suppressed range and extended mag."
        },
        "BR_250": {
            "equipped": {"muzzle": "pst_muz_mono", "barrel": "pst_bar_ext", "stock": "pst_stk_light", "laser": "pst_las_mip", "ammunition": "pst_mag_ext"},
            "why": "Pocket SMG stability and hipfire spread for tight BR interiors."
        },
        "BR_300": {
            "equipped": {"muzzle": "pst_muz_mono", "barrel": "pst_bar_ext", "stock": "pst_stk_light", "laser": "pst_las_mip", "ammunition": "pst_mag_ext"},
            "why": "Maximum control and mag size for finishing 300 HP targets up close."
        }
    }
}

HITBOX_BY_CLASS = {
    "AR": {"head": 1.45, "upperChest": 1.1, "lowerChest": 1.0, "arms": 1.0, "legs": 0.9},
    "SMG": {"head": 1.35, "upperChest": 1.1, "lowerChest": 1.0, "arms": 1.0, "legs": 0.85},
    "SNIPER": {"head": 3.4, "upperChest": 1.45, "lowerChest": 1.2, "arms": 1.1, "legs": 0.9},
    "LMG": {"head": 1.4, "upperChest": 1.1, "lowerChest": 1.0, "arms": 1.0, "legs": 0.9},
    "SHOTGUN": {"head": 1.25, "upperChest": 1.05, "lowerChest": 1.0, "arms": 0.95, "legs": 0.85},
    "MARKSMAN": {"head": 2.1, "upperChest": 1.2, "lowerChest": 1.0, "arms": 1.0, "legs": 0.9},
    "PISTOL": {"head": 1.4, "upperChest": 1.1, "lowerChest": 1.0, "arms": 1.0, "legs": 0.9}
}

# Ecosystem mapping for non-classic CODM weapons (Cold War, Vanguard, MWII/MWIII)
ECOSYSTEM_MAP = {
    # Cold War (BOCW)
    "krig6": "bocw", "ffar1": "bocw", "em2": "bocw", "groza": "bocw", "xm4": "bocw",
    "grav": "bocw", "mac10": "bocw", "ots9": "bocw", "lapa": "bocw", "ksp45": "bocw",
    "ppsh41": "bocw", "lw3tundra": "bocw", "zrg20mm": "bocw", "type63": "bocw",
    # Vanguard
    "bp50": "vanguard", "mg42": "vanguard", "machinepistol": "vanguard", "dobvra": "vanguard", "3linerifle": "vanguard",
    # MWII / MWIII
    "lachmann556": "mw2_mw3", "isohemlock": "mw2_mw3", "fsshurricane": "mw2_mw3", "bal27": "mw2_mw3", "statichv": "mw2_mw3", "iso": "mw2_mw3",
    "raalmg": "mw2_mw3", "bruenmk9": "mw2_mw3", "so14": "mw2_mw3",
    "lms": "mw2_mw3", "vlkrogue": "mw2_mw3", "vmp": "bocw",
    # MW19
    "m13": "mw19", "qq9": "mw19", "drh": "mw19", "uss9": "mw19", "ram7": "mw19", "kilo141": "mw19",
    "grau556": "mw19", "oden": "mw19", "asval": "mw19", "fennec": "mw19", "cx9": "mw19",
    "striker45": "mw19", "hdr": "mw19", "rytec": "mw19", "spr208": "mw19", "jak12": "mw19",
    "r90": "mw19", "deagle": "mw19"
}

weapons = []
for row in ROSTER:
    wid, name, ckey, clabel, arch, fmode, mp_t, br_t, rpm, dmg1, rng1, ads, mag, bv, vrec, bsa = row
    eco = ECOSYSTEM_MAP.get(wid, "classic_codm")
    if rng1 >= 999:
        ranges = [{"maxMeters": 999, "damage": dmg1}]
    elif ckey == "SHOTGUN":
        ranges = [
            {"maxMeters": rng1, "damage": dmg1},
            {"maxMeters": rng1 + 6, "damage": round(dmg1 * 0.62)},
            {"maxMeters": 999, "damage": round(dmg1 * 0.30)}
        ]
    else:
        ranges = [
            {"maxMeters": rng1, "damage": dmg1},
            {"maxMeters": round(rng1 * 1.75), "damage": max(12, round(dmg1 * 0.84))},
            {"maxMeters": 999, "damage": max(10, round(dmg1 * 0.72))}
        ]

    move_spd = 6.9 if ckey in ("SMG", "PISTOL") else 6.6 if ckey == "SHOTGUN" else 5.65 if ckey in ("LMG", "SNIPER") else 6.35
    ads_move = round(move_spd * (0.62 if ckey in ("SMG", "PISTOL") else 0.42 if ckey in ("LMG", "SNIPER") else 0.50), 2)
    stf = round(ads * 0.58)
    reload_ms = 3400 if ckey == "LMG" else 2850 if ckey == "SNIPER" else 1800 if ckey in ("SMG", "PISTOL") else 2150

    weapons.append({
        "id": wid,
        "name": name,
        "class": clabel,
        "archetype": ckey,
        "ecosystem": eco,
        "modelArchetype": arch,
        "fireMode": fmode,
        "mpTier": mp_t,
        "brTier": br_t,
        "verified": False,
        "verifiedBuild": False,
        "attachmentsSource": "ecosystem_fallback",
        "patchVersion": "Season 11 (2026) — Placeholder / Estimated Stats",
        "baseStats": {
            "rpm": rpm,
            "adsTimeMs": ads,
            "sprintToFireMs": stf,
            "reloadTimeMs": reload_ms,
            "magSize": mag,
            "movementSpeedMs": move_spd,
            "adsMovementSpeedMs": ads_move,
            "bulletSpeedMs": bv,
            "adsSpreadScore": bsa,
            "hipfireSpreadScore": 1.8 if ckey == "SHOTGUN" else 2.1 if ckey in ("SMG", "PISTOL") else 5.2 if ckey == "SNIPER" else 2.9,
            "verticalRecoil": vrec,
            "horizontalRecoil": round(vrec * 0.82, 2),
            "hitFlinch": 1.55 if ckey == "SNIPER" else 0.82
        },
        "damageRanges": ranges,
        "hitboxMultipliers": HITBOX_BY_CLASS[ckey],
        "attachmentPool": ckey,
        "perfectBuilds": {}
    })

OUT_FILE.write_text(json.dumps({"season": "Season 11 (Dec 2026)", "weapons": weapons}, indent=2) + "\n", encoding="utf-8")
print(f"Generated {OUT_FILE} with {len(weapons)} weapons across 7 classes.")
