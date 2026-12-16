# Owner Mode — Cinematic 3D Upgrade Pipeline

Goal: take `owner-mode/index.html` (three.js r128, one 75 KB file, primitive boxes) to a
cinematic, near-photoreal open-world look, and export it as both a playable web game and
rendered 3D video (match highlights, district flyovers).

Ground rules for every step
- Original look and IP only. Aim for AAA *quality* (lighting, materials, animation, camera),
  never another game's name, logo, characters, map, UI, music or art direction.
- Gameplay, economy, missions and text stay as they are unless the user asks. The team
  changes how things look, move and sound.
- Assets must be CC0 or otherwise free for any use (Poly Haven, ambientCG, Kenney,
  Quaternius, three.js examples). Record every asset in `assets/CREDITS.md`.
- Ask the user before downloading anything: list file, source, license, size.
- Keep it running in Chrome on this Mac at 60 fps on the "High" tier, with Medium/Low
  tiers for weaker machines.
- Never edit the published artifact directly. Work in `owner-mode/`, keep
  `index_v<N>_backup.html` before big changes, republish only after QA passes.

Honest ceiling: a browser build reaches high-end WebGL quality (PBR materials, HDR
lighting, soft shadows, ambient occlusion, bloom, depth of field, animated characters).
True console AAA fidelity needs an engine like Unreal 5 and an art team. The video export
path (offline, frame-by-frame) can push quality further than real-time play, because
each frame may take seconds to render.

## Phases

| # | Phase | Runs | Output |
|---|---|---|---|
| 0 | Baseline audit | `/game-audit` | `design/audit.md`, `shots/baseline/*.png`, fps numbers |
| 1 | Art brief | agent `game-art-director` | `design/brief.md` |
| 2 | Asset plan + download | `/game-assets` (asks before downloading) | `assets/`, `assets/CREDITS.md` |
| 3 | Engine upgrade | agent `game-engine-upgrader` | modular build on modern three.js, post-processing, quality tiers |
| 4 | Builders (parallel, 8 agents) | `game-environment-artist`, `game-character-animator`, `game-cinematics-director`, `game-audio-designer`, `game-interior-owner-office`, `game-interior-suites`, `game-interior-locker-room`, `game-interior-media-center` | each writes only its own module under `src/` |
| 5 | Integrate | agent `game-integrator` (only editor of `index.html` / `src/main.js`) | merged build |
| 6 | QA (parallel, read-only) | `game-visual-critic`, `game-perf-qa` | fix lists |
| 7 | Fix loop | `game-integrator` applies fixes, then QA again (max 2 loops) | |
| 8 | Video | `/game-capture-video` | `video/*.mp4` (1080p60 or 4K30) |
| 9 | Publish | `/game-upgrade publish` | republished artifact (multi-file via publish_files) |

Run everything with `/game-upgrade`. It confirms with the user before launching agents.

## Target structure after Phase 3

```
owner-mode/
  index.html          shell, importmap, UI overlays (unchanged look of menus/phone)
  src/main.js         boot, game loop, state (logic moved verbatim from the old file)
  src/render.js       renderer, tone mapping, shadows, post-processing, quality tiers
  src/world.js        district, stadium, roads, props        (environment-artist)
  src/characters.js   people, players, crowd, cars            (character-animator)
  src/cameras.js      follow cam, broadcast cams, replays, cinematic paths (cinematics)
  src/audio.js        crowd, ambience, engine sounds          (audio-designer)
  src/capture.js      deterministic clock + frame export hook for video
  assets/             glb, hdr, ktx2/jpg textures, ogg
  design/             brief, audit, fix lists
  shots/              before/after screenshots
  video/              rendered mp4s
```

## Quality bar checklist (used by the critic)

1. Lighting: HDRI environment, sun with soft shadows, time of day, emissive night windows and floodlights with bloom.
2. Materials: PBR (albedo, normal, roughness) on roads, grass, concrete, glass, cars; no flat untextured boxes in view.
3. Characters: skinned, animated (idle, walk, run, kick, cheer); crowd instanced with LOD.
4. Camera: smooth follow cam with collision; broadcast match cameras; replay; cinematic paths.
5. Post: ACES/AgX tone mapping, GTAO/SSAO, bloom, SMAA, DOF and motion blur in cinematics only.
6. Atmosphere: fog/haze, sky, clouds, wet-road reflections at night, particles (confetti, smoke).
7. Performance: High tier ≥ 55 fps at 1440x900 on this Mac; Low tier playable.
8. Nothing broken: every mission, phone app, match flow and save still works.

## Added scope (user request 2026-12-12): four new interiors

| Interior | Where | What it does (default, no new economy effects) |
|---|---|---|
| Owner's office | High in the stadium, window over the pitch | Desk screen opens the existing finance/season panels; window view at kickoff |
| Suites (3–4) | Stadium upper level | Interior of the existing VIP suites area; opens its upgrade panel; watch a match from the suite balcony camera |
| Player locker room | Under the stands, linked to the tunnel | Start the match from here with a tunnel walk-out cinematic |
| Media center | Press room plus a broadcast booth | Post-match press conference screen showing the result and fan-rating change |

Owners: art director (brief section "New interiors"), environment artist (geometry, lighting, lazy-loaded chunks), character animator (players in locker room, reporters), cinematics (walk-out, window, press-conference cams), integrator (doors, triggers, wiring to existing panels).
