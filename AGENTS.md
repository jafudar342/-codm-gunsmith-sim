# Project Rules: CODM Gunsmith 2D/3D Simulator

## Hosting & Tech Constraints
- Target host: GitHub Pages (100% static). NEVER add a Node/Python backend or server-side API.
- Use plain HTML5, CSS3, and native ES Modules (`type="module"`). Load Three.js and Chart.js via pinned ESM CDN URLs (e.g., esm.sh or jsdelivr).
- ALWAYS use relative asset/fetch paths (`./data/weapons/index.json`, never `/data/...`) so the site works under `https://<user>.github.io/<repo>/`.

## CODM Gunsmith Rules
- Enforce a strict maximum of 5 equipped attachments at once across the 9 standard slots: `muzzle`, `barrel`, `optic`, `stock`, `perk`, `laser`, `underbarrel`, `ammunition`, `rear_grip`. Only 1 attachment per slot.
- Separate weapon stats completely from UI code. Store all weapons in `./data/weapons/<id>.json`.
- NEVER silently fabricate exact CODM weapon statistics. If a weapon's verified in-game numbers are missing, clearly mark the entry `"verified": false` and add a visible "Unverified / Placeholder Stats" badge in the UI.
- Support explicit Mode Presets in `./data/modes.json`:
  - `MP`: 100 HP, typical engagement 0-40m, high weight on ADS time & sprint-to-fire.
  - `BR_250`: 250 HP (Standard Armor), engagement 0-100m, includes Bullet Speed travel time in effective TTK.
  - `BR_300`: 300 HP (Kinetic Overcharger), engagement 0-100m, high weight on BSA, recoil stability, mag size, and damage range.

## Verification
- After edits, start a local static server, open the app in the browser tool, confirm zero console errors, test switching between MP and BR 300 HP, and verify attachment limit enforcement.

## Security & Auto-Deploy Workflow
- **Zero Secret or PII Leaks:** NEVER print, echo, log, embed, or commit `Sketchfabapi.txt`, `.env`, API tokens, credentials, personal email addresses (only `@users.noreply.github.com` is permitted), phone numbers, or hardcoded local Windows paths (`C:\Users\...`).
- **Pre-Commit Secret & Path Scan:** Before every `git commit`, scan all staged changes (`git diff --cached`) to verify no token strings, forbidden files, private emails, or local user paths are included.
- **Autonomous Push & Deploy Verification:** After browser verification passes, automatically stage, commit, and `git push` verified changes to `origin/main`, then confirm the GitHub Pages deployment succeeds without errors.

