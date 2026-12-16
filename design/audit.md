# Audit — baseline (2026-12-12)

Chromium (Playwright, GPU flags), 1440x900, three.js r128 from cdnjs (CDN took ~11 s to load).

| Measure | Result |
|---|---|
| Walking fps (8 s) | 66.9 avg, worst frame 33.5 ms |
| Drone view fps | 74.5 avg |
| Live match fps | 72.8 avg, worst frame 27.1 ms |
| Draw calls / triangles | not exposed (renderer not on window) |
| index.html size | 75 KB, single file |
| Console errors | none |

Smoke test: start, walk, drone view, night toggle, phone, map, travel to Stadium & pitch, live match with goal — all worked.

## Weakest visuals per view
- street-day: player and pedestrians are box figures; plaza is flat untextured tan; grass flat green; cart is boxes; buildings use repeated noise textures.
- drone-day: stadium readable but flat grey/teal materials, no contact shadows/AO, roads are dark strips, trees are flat stars.
- night-skyline: black sky, no floodlight glow, no window emissives, no bloom; reads as dark daytime.
- stadium-exterior (panel open): fine; UI frozen anyway.
- match-live: players are tiny capsule figures with no animation detail; crowd is cube blocks; pitch lacks texture/lines thickness; camera is static high angle with no cuts or replay.

Top 3 gaps: (1) characters and crowd, (2) lighting/night/post-processing, (3) materials on ground/buildings.
Shots: owner-mode/shots/baseline/
