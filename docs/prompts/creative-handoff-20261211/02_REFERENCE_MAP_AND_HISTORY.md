# Historical Product and Visual Reference Map

## Audited current implementation at baseline 75d0294
- `apps/gemini-ui/src/components/home/ApprovedHomeScreen.tsx` renders `KnouxOrbit` and `ServicePipeline`.
- `apps/gemini-ui/src/visual/KnouxOrbit.tsx` implements live SVG orbital navigation with real service nodes.
- `apps/gemini-ui/src/visual/ServicePipeline.tsx` derives the pipeline from measured Home state.
- `App.tsx` mounts `CinematicEntry` around the actual app.
- `CinematicEntry.tsx` supports Skip, Escape, Replay, sound preference and reduced motion.
- Existing Home orbit targets include Smart Scan, Files, Applications, System, Storage and Automation.

## Historical commits
| Commit | Work |
|---|---|
| `dc302104e9695d6fb5daa1e6355069bab2f672d2` | Design theme |
| `b43fce22297e658890456c20bc0a3265b2db1d1d` | Orbit dial and measured energy tube |
| `98d7f0284dbe9c7b40c6eda54a3720832bd031b2` | Home reference rebuild |
| `d8329d3fecfeeda3fcbf9b15261e7fa82107a2f1` | Cinematic entry and service polish |
| `d1ba8765704952816384abbe305ec01c0bf62854` | Splash portal / Home hero |
| `6ebb28c4589fa8bfa120dfbd5ee75acc87b4bb8a` | Google Workspace UI |
| `63b178917b1c7a6650ec918d036849c2d7555592` | Automation Flow Studio |
| `af59306d22b17a60621290fb2f16f88b52ede706` | Services workspaces |

## Existing evidence to preserve
- `references/REF-01..REF-10`
- `missions/VISUAL_REDESIGN_DAY_NIGHT_20261027/references/day/` and `night/`
- `docs/evidence/service-polish-20261031/`
- `docs/evidence/theme-matrix-20261102-accept-1672/`
- `docs/evidence/inner-workspaces-20261103/`
- `docs/SERVICE_CAPABILITY_MATRIX.md`, `docs/SERVICE_REGISTRY_EVIDENCE.md`, `docs/SERVICE_WORKBENCH_ACCEPTANCE.md`

The service-polish review says PARTIALLY VERIFIED / OWNER_REVIEW_REQUIRED. Packaged runtime, Windows scaling, individual service acceptance, GPU performance, and owner sign-off remain unclosed in that historical report. Revalidate against current source and runtime.
