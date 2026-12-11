# KNOUX Smart Organizer — Historical Creative Restoration Execution Prompt

**Role:** Creative Director + Principal Product Designer + Senior React/TypeScript Engineer + QA owner.

**Objective:** Restore and elevate the existing KNOUX Smart Organizer from its actual historical work and owner visual references. Continue the current product; do not rebuild, scaffold, or replace working functionality.

## Canonical target and baseline
- Repository: https://github.com/daynightae-cmyk/KNOuX-Gemini-SmartOrganizer
- Main baseline at handoff: `75d029476744e1a9f3eb85d0f9fb5a6703758080`
- Reference handoff branch: `chore/creative-reference-library-20261211`
- New owner library: `references/owner-historical-creative-20261211/`
- Work only in this repository. Do not migrate or redirect the project.
- First inspect current main, HEAD, git status, all branches/worktrees/stashes, active work, packages, CI and tests. If main moved, reconcile the delta. Never discard unique work.

## Existing implementation — preserve it
The audited baseline already includes:
- `ApprovedHomeScreen.tsx` rendering `KnouxOrbit` and `ServicePipeline`.
- `KnouxOrbit.tsx`: interactive vector/SVG orbit, nodes, particles, central action, labels and service navigation; this is not a static wheel.
- `ServicePipeline.tsx`: measured Home pipeline. Never invent progress.
- Home orbit navigation to Smart Scan, Files, Applications, System, Storage and Automation.
- `App.tsx` mounting the real app within `NavigationProvider initialSection="home"` and `CinematicEntry`.
- `CinematicEntry.tsx`: Skip, Escape, Replay, sound preference, reduced motion, focus handling, and browser/native bridge distinction.
The Splash already exists. Refine it and retain the controls; do not substitute a flat image or disconnected mock.

## Existing visual history to inspect
- `dc302104e9695d6fb5daa1e6355069bab2f672d2` — design theme.
- `b43fce22297e658890456c20bc0a3265b2db1d1d` — orbital dial / measured energy tube.
- `98d7f0284dbe9c7b40c6eda54a3720832bd031b2` — Home reference rebuild.
- `d8329d3fecfeeda3fcbf9b15261e7fa82107a2f1` — cinematic entry and service polish.
- `d1ba8765704952816384abbe305ec01c0bf62854` — Splash portal / Home hero.
- `6ebb28c4589fa8bfa120dfbd5ee75acc87b4bb8a` — Google Workspace UI.
- `63b178917b1c7a6650ec918d036849c2d7555592` — Automation Flow Studio.
- `af59306d22b17a60621290fb2f16f88b52ede706` — Services workspace.

Preserve and inspect `references/REF-01..REF-10`, prior DAY/NIGHT references, `docs/evidence/service-polish-20261031/`, `docs/evidence/theme-matrix-20261102-accept-1672/`, `docs/evidence/inner-workspaces-20261103/`, `docs/SERVICE_CAPABILITY_MATRIX.md`, `docs/SERVICE_REGISTRY_EVIDENCE.md`, and `docs/SERVICE_WORKBENCH_ACCEPTANCE.md`.

**Verification caveat:** `docs/evidence/service-polish-20261031/REVIEW.md` is marked PARTIALLY VERIFIED / OWNER_REVIEW_REQUIRED. Packaged/installed runtime, Windows scaling, all service acceptance, GPU performance and owner sign-off were not closed by that report. Re-test; do not convert historical partial evidence into PASS.

## Owner visual library
Read:
- `references/owner-historical-creative-20261211/README.md`
- `references/owner-historical-creative-20261211/CATALOG.md`
- `docs/evidence/creative-restoration-20261211/OWNER_REFERENCE_MANIFEST.csv`

The library includes 10 curated DAY Splash concepts, additional Splash alternatives, 10 curated DAY screens plus 27 extended screens, 10 curated NIGHT screens plus 2 extended screens, 14 panoramic service heroes, and contact sheets. The full audit is 88 source entries / 83 unique payloads / 5 exact duplicate pairs. Full-resolution assets were hash-verified; the owner source folder was not changed. Duplicate aliases are recorded, not copied twice. Curated means prioritized shortlist, not explicit owner approval.

## Visual direction
- Preserve KNOUX brand identity, original logo, violet/cyan luminous language, glass depth, orbital geometry, balanced negative space and typography.
- The orbital dial must stay live, vector-based, legible and functional. No static wheel screenshot.
- Keep Splash cinematic but short, accessible, skippable, reduced-motion aware and connected to the real app.
- Use the fourteen wide banners as service-specific hero references; they are not Splash images or replacement workspaces.
- DAY and NIGHT are first-class. Validate Arabic RTL and English LTR with correct direction and no clipping.
- Keep responsive behavior, keyboard controls, visible focus, contrast and Windows performance.
- Every service has its own information hierarchy and interaction pattern; do not impose generic cards or one shared decorative template.
- Do not invent system metrics, scan results, service states, progress, cleanup savings, integrations or successful actions.

## Service scope
Review Home, Organization Studio, Applications, Files, Smart Scan, Storage, Cleanup, Startup, System Performance, Repair/Recovery, Windows Services, Automation Studio, Google Workspace, Settings/AI Assistant. Use each service's matching hero and screen references. Match design to real capabilities. If something is not safely supported, preserve safe behavior and record the gap rather than fabricate it.

## Required execution — execute, do not merely plan
1. Verify current main SHA, clean/dirty state, branches, worktrees, stashes, open PRs and active-agent work.
2. Read the manifest and map each target route to the correct visual reference.
3. Capture before screenshots at the same viewport/theme/locale combinations you will test afterward.
4. Implement targeted, minimal changes; preserve existing services, routes, auth, provider setup, native bridges, permissions, confirmations and security.
5. Verify orbital navigation, back/return navigation, Splash Skip/Escape/Replay/sound/reduced-motion, theme switching, RTL/LTR, keyboard focus and real service actions.
6. Compare after screenshots with both historical refs and before baseline. Fix clipping, overflow, contrast, alignment, motion and responsive regressions.
7. Run the real lint, typecheck, relevant tests, contract/integration tests and production build scripts in the repository. Record exact command/output.
8. Launch the actual supported Windows runtime; inspect logs. Build success is not runtime proof.
9. Save dated before/after screenshots, test output, tested SHA and any remaining gap under `docs/evidence/`.
10. Commit intended files only, push a feature branch, open/update PR to main, and report evidence. Do not merge without owner authorization.

## Engineering guardrails
No broad rewrites, placeholders, fake data, inert buttons, silent catches, unsafe casts, secrets in Git, destructive file actions, reset/clean, force-push, history rewrite, deletion of branches/worktrees, or database changes. Keep native IPC and permission boundaries intact. If an action is destructive, require explicit user review and confirmation.

## Acceptance evidence
A feature is not accepted because it compiles. Show:
- live orbital navigation and real Home pipeline;
- Splash connected to real Home with its existing controls intact;
- DAY/NIGHT and Arabic RTL/English LTR screenshots;
- each edited service checked individually;
- truthful metrics and working controls;
- tests/build/CI separately reported against the exact SHA;
- Windows runtime launch/log evidence;
- before/after screenshots and unresolved risks;
- owner sign-off explicitly pending until the owner reviews.

## Final report format
REALITY (base/final SHA, branch, status); CHANGES (exact paths); PRESERVED WORK; VISUAL EVIDENCE (viewport/theme/locale/screenshots); TEST EVIDENCE (exact commands and outputs); RUNTIME (OS/app/logs); GAPS & RISKS; OWNER REVIEW; PR / DELIVERY (branch/URL/commit/merge status).

Do not claim COMPLETE, PASS, RELEASED or 100% based on an agent statement, plan, screenshot or build alone. Give evidence for every claim.
