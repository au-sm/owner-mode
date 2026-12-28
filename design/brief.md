# Owner Mode: Art Brief (Phase 1)

Layout, HUD, text and gameplay frozen; the four interiors (§11) are user-requested new content. Units unchanged (person 2.4 u, pitch 70×46, ring road ±130). North = −z.

## 1. Concept: "Harbour Light"
A warm Mediterranean-sunbelt coastal city: sand stucco, terracotta, palms. The hero stadium has a pearl-white ETFE ribbon roof, steel stair towers and a teal (#17C3B2) bowl; the plaza is travertine with awninged kiosks; streets are patched asphalt with kerbs, bollards and café chairs. Light tells the story: day haze, copper golden hour, lilac blue hour, floodlit wet night. Tone: civic pride, no parody brands.

## 2. Lighting by time of day
Roam: Golden. Matches: Night (Dusk intro). `?tod=` capture only.

| | Day 13:30 | Golden 18:40 | Dusk 19:25 | Night 22:00 |
|---|---|---|---|---|
| Sun elev / azimuth | 58° / 200° | 9° / 255° | −3° (fill at 6°) / 265° | moon 35° / 140° |
| Key colour/intensity | #FFF4E5, 3.2 | #FFB36B, 2.4 | #FF8A5C, 0.35 | #9FB4FF, 0.18 |
| HDRI (env intensity) | kloofendal_48d_partly_cloudy_puresky (1.0) | venice_sunset (0.8) | Sky shader, PMREM (0.5) | dikhololo_night (0.25) |
| Exposure (AgX) | 1.0 | 0.9 | 1.2 | 1.35 |
| FogExp2 | #CFDCE6, 0.0012 | #E9A77F, 0.0020 | #4A4F7A, 0.0026 | #10142A, 0.0016 |
| Practicals | off | windows 0.3 | lamps, windows 1.0 | floods, LEDs 2.5, wet roads |

Night floods: 4 masts, roof LEDs, fake volumetric cones on High+.

## 3. Palette and materials
| Surface | Albedo (sRGB) | Rough | Metal | Notes |
|---|---|---|---|---|
| Asphalt | #3B3D42 | 0.85 (wet 0.25) | 0 | patch decals |
| Travertine | #D9C9AE | 0.7 | 0 | |
| Pitch grass | #3E8A3F/#357A37 | 0.9 | 0 | 5 u stripes |
| Concrete | #B9B4AA | 0.8 | 0 | |
| Stucco | #E6D3B3, #D98E6A | 0.85 | 0 | window atlas |
| Glass | #2A3D4C | 0.05 | 0.9 | night emissive |
| Brushed steel | #C3CAD4 | 0.35 | 1.0 | |
| Car paint | per palette | 0.25 + clearcoat 1 | 0.6 | |
| Signage | club colours | 0.4 | 0 | emissive ×3 night |
Accents: teal #17C3B2, gold #FFC857, navy #1B2540, coral #FF5D5D.

## 4. Characters
7.5 heads, 2.4 u (±8%), 3 builds, 5 skins, 4 hairstyles; match players 0.85 scale.
- **Home:** teal shirt, gold collar/cuffs, white shorts, teal socks; GK gold/navy.
- **Away:** coral shirt, navy shorts/socks; GK purple #7B5CD6.
- **Fans:** 60% teal/white, 10% coral (away corner), 30% neutrals.
- **Staff:** vendors navy apron/teal cap; stewards #F2C230 hi-vis; groundskeepers olive; press charcoal.
- **Pedestrians:** linen, sand, denim, olive, terracotta.
- **Animations:** idle, walk, jog, sprint, turn, pass, shot, GK dive, tackle, celebrate, knee slide, dejected, clap, cheer, scarf wave, sit, vendor serve, drive-sit, podium talk, typing.
- **Crowd LODs:** skinned <25 u, VAT, baked 8-angle impostors.

## 5. Cars (original, badge-free)
1. Compact hatch
2. Mid sedan
3. Crossover SUV
4. Pickup
5. City shuttle van (club livery)
6. Hero golf cart

Paints: pearl, graphite, navy, sand, sage, coral; 2 LODs.

## 6. Camera language
Full-frame focal lengths; vFOV = 2·atan(12/f).
- **Follow (walk):** 28 mm, 6.5 u back, 2.6 up, 0.6 right; damping 0.12 s pos / 0.08 s look; sprint 24 mm; collision r 0.4.
- **Follow (drive):** 24 mm, 9 u back, 3.2 u up, speed FOV +6°.
- **Drone:** 35 mm, existing orbit.
- **Main broadcast:** halfway gantry 22 u up, 36 u back, 50–135 mm, ball + 4 nearest players, pan half-life 0.35 s, no cuts in play.
- **Tight:** 200 mm, same gantry.
- **Behind goal:** 8 u high, end line, 35 mm.
- **Player cam:** 85 mm, touchline, 1.6 u high; goals and full time.
- **Replay:** 8 s buffer at 30 Hz. Goal: hold 0.6 s, 12-frame teal/gold wipe (no text), behind-goal 0.5×, tight 0.35× f/2.8, wipe to player cam.
- **Cinematic:** 24 / 50 / 85–135 mm, f/2–4.
- **Reduced motion:** no shake, blur or drift; cuts only.

## 7. Post stack per tier
| | Low | Medium | High | Cinematic (capture) |
|---|---|---|---|---|
| Tone map | AgX | AgX | AgX | AgX |
| AO | none (blob shadows) | none | GTAO half-res | GTAO full |
| Bloom | none (glow sprites) | half-res, 0.35 | mip bloom, 0.45, threshold 1.0 | 0.5 |
| AA | none | SMAA | SMAA | TAA/accumulated SSAA 8× |
| DOF | no | no | replays/cinematics | yes |
| Motion blur | no | no | no | 8 sub-frames, 180° shutter |
| Vignette | no | 0.2 | 0.25 | 0.3 |
| LUT | no | yes | yes | yes |

In-house `.cube` LUTs. Pixel ratio: 1 / 1 / min(dpr,1.5) / 2.

## 8. Budgets per tier
| | Low | Medium | High | Cinematic |
|---|---|---|---|---|
| Draw calls | ≤150 | ≤350 | ≤600 | ≤1200 |
| Triangles | 250K | 700K | 1.5M | 4M |
| Texture GPU memory | 64 MB | 192 MB | 400 MB | 800 MB |
| Shadow map | 1024, hard | 2048 PCF | 2×2048 CSM | 4096 CSM |
| Target fps | 30 | 50 | ≥55 at 1440×900 | offline |
| Download | ≤15 MB | ≤35 MB | ≤60 MB | same as High |

KTX2 + Draco GLB, vendored locally. Interiors lazy-load (≤8 MB, inside the 60 MB); inside, the exterior hides except window views, so interior budgets replace the totals.

## 9. Asset list for /game-assets (verify each ID and licence before download)
| Purpose | Candidate | Source page | Licence |
|---|---|---|---|
| Day HDRI | kloofendal_48d_partly_cloudy_puresky 2K | polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | CC0 |
| Golden HDRI | venice_sunset 2K | polyhaven.com/a/venice_sunset | CC0 |
| Night HDRI | dikhololo_night 1K | polyhaven.com/a/dikhololo_night | CC0 |
| Asphalt | Asphalt025C 1K | ambientcg.com/view?id=Asphalt025C | CC0 |
| Plaza paving | PavingStones130 1K | ambientcg.com/view?id=PavingStones130 | CC0 |
| Concrete | Concrete034 1K | ambientcg.com/view?id=Concrete034 | CC0 |
| Grass | Grass004 1K | ambientcg.com/view?id=Grass004 | CC0 |
| Stucco | Plaster001 1K | ambientcg.com/view?id=Plaster001 | CC0 |
| Brushed metal | Metal032 1K | ambientcg.com/view?id=Metal032 | CC0 |
| Interior surfaces | WoodFloor051, Carpet012, Tiles074 | ambientcg.com | CC0 |
| Interior furniture | Furniture Kit + Poly Haven models | kenney.nl/assets/furniture-kit | CC0 |
| Character rigs | Universal Base Characters | quaternius.com | CC0 |
| Animations | Universal Animation Library | quaternius.com | CC0 |
| Cars (base meshes, restyled) | Car Kit | kenney.nl/assets/car-kit | CC0 |
| Street props | City Kit (Roads) | kenney.nl/assets/city-kit-roads | CC0 |
| Palms/trees | Stylized Nature MegaKit or Ultimate Nature Pack | quaternius.com | CC0 |
| Post/loaders | GTAO, SMAA, Bloom, Bokeh, LUT passes; CSM; Sky; KTX2/Draco | github.com/mrdoob/three.js | MIT |

Skip three.js example models (Mixamo/brand).

## 10. Trailer shot list (~70 s, 1080p60)
1. 0:00 Sunrise, 24 mm crane onto the roof.
2. 0:05 Golden 135 mm plaza haze.
3. 0:09 Follow cam past concessions.
4. 0:14 Low 35 mm cart on ring road.
5. 0:19 Dusk drone orbit, lights on.
6. 0:23 85 mm fans at gates.
7. 0:27 Suite balcony toast.
8. 0:31 Locker room 35 mm: team walks the tunnel into floodlight bloom.
9. 0:38 Owner's office: 50 mm silhouette at the window at kickoff.
10. 0:42 Broadcast build-up, 200 mm shot, goal.
11. 0:48 Replay grammar.
12. 0:54 Knee slide, confetti, fireworks.
13. 0:59 Media center 85 mm podium, flashes.
14. 1:04 Cart on wet streets; pull-back on stadium.

## 11. New interiors
Doorway trigger, 0.4 s fade, lazy-loaded chunk. Camera 24 mm, 3.5 u back, 2 u up, ceiling-clamped. Local cubemap, baked AO/lightmaps; RectAreaLights High+.

| Space | Location | Look | Camera | Budget (tris / draws, High) |
|---|---|---|---|---|
| Owner's office | South stand top, halfway, window north over pitch | Walnut desk, travertine, 2 emissive finance screens, backlit trophy shelf, 3000K pendants | 50 mm over-shoulder to window; pitch via exterior LOD2 | 60K / 70 |
| VIP suites (3–4) | East upper level, via the VIP suites marker | Lounge sofas, oak bar, catering buffet, glass front, balcony row of 6 leather seats, teal accent wall | 28 mm; 85 mm balcony reveal | 45K / 50 each, one active |
| Locker room | Under south stand; tunnel to halfway touchline | 24 oak lockers, teal-lit nameplates, hung home kits, benches, tactics board, tiled showers through a doorway, concrete tunnel with gold LEDs | 35 mm handheld; tunnel 24 mm | 80K / 90 |
| Media center | Under south stand by ticket office; booth on broadcast gantry | Backdrop with existing sponsor names, podium, mic table, 4 chair rows, camera risers; booth with monitors and pitch window | 35 mm wide, 85 mm podium | 55K / 60 |

## 12. PHOTOREAL OVERRIDE (user order 2026-12-12, supersedes any stylized wording above)

The user said the current game is "too simple" and asked to "upgrade all the graphic like a real world" and "upgrade everything you could".
Target is a believable real-world city and stadium, not a stylized or low-poly look. Every agent follows this section first.

- Materials: all surfaces use photo-scanned 2K PBR sets (color, normal, roughness, AO) with world-space UVs so nothing stretches. Add macro variation (a second, larger-scale noise/dirt layer) so tiling never reads. No flat-colored surfaces anywhere visible.
- Buildings: real facade textures (Facade021A/022A/024A, Bricks105, Plaster001) on varied-height blocks with ledges, cornices, balconies, rooftop units, window recesses with interior-mapped rooms at night. No plain boxes.
- Vegetation: Poly Haven scanned trees/shrubs/grass (island_tree_01–03, jacaranda_tree, shrub_*, grass_medium_01), instanced, with wind sway in the vertex shader.
- Street dressing: scanned street lamps, hydrants, bins, benches, barriers, planters, manhole covers, lane markings (Road012A), curbs with bevels.
- Cars: procedural but realistic: beveled body, clearcoat car paint (MeshPhysicalMaterial clearcoat 1, metallic flakes via normal noise), glass with env reflections, tires and rims, emissive head/tail lights with bloom. No low-poly kit cars.
- People: Quaternius Universal Base Characters (realistic proportions) with skin/kit PBR materials, blended animation. Crowd = instanced impostors/LOD of the same rigs, with color variation and motion.
- Lighting: HDRI image-based lighting at 4K (day, golden hour, night), physically-correct lights, ACES/AgX tone mapping, cascaded soft shadows, GTAO, screen-space reflections or reflection probes on wet/glossy surfaces, bloom only on true emissives, volumetric-looking floodlight beams, light fog/haze with height falloff.
- Camera: subtle filmic grain, vignette, mild chromatic aberration only in Cinematic tier, DOF in cutscenes/photo mode, motion blur in Cinematic capture.
- Interiors: Poly Haven scanned furniture, Marble012/WoodFloor051/Carpet012/Tiles074 floors, area-light style ceiling panels, baked-looking AO.
- Performance: High tier still targets 60 fps on a recent Mac; Cinematic tier is for video capture and may drop below 30 fps.

Asset paths after optimization (assets/):
- hdri/<id>_4k.hdr (kloofendal_48d_partly_cloudy_puresky, venice_sunset, dikhololo_night) and kloppenheim_02_puresky_2k.hdr
- textures/<Name>/{color,normal,roughness,ao}.jpg  (Name from PLAN.md)
- models/<id>.glb (Poly Haven, textures embedded, resized for budget)
- characters/*.glb and animations/*.glb (Quaternius)

## 13. CARTOON OVERRIDE (2026-12-28, supersedes section 12 PHOTOREAL)

User direction: "make cartoon style, but make all the buildings and facilities to be sophisticated". Earlier notes were "quality is too low" and "there is no door in the front" (the media center).
The target is an original, high-end animated-feature film set: stylized surfaces on architecture that is detailed and believable. It is not a toy town, low-poly, or candy colours, and it does not imitate any existing game or film. Every agent applies this section first. Section 12 still applies only where this section is silent (asset paths, budgets).

- **Palette (rich, tasteful, warm-biased):** stucco is sand #E9CFA3, terracotta #D9835F, cream #F1E4CB, ochre #E5B25D, blush #E7BFAE, chalk #F4EFE6, butter #F0D791, sage #B4C7B2, rust #C97F63 and powder blue #A9BFD0. Office spandrels are stone #D8C8AE, sage #9FB2A4, slate #62778C, clay #C4906F, navy #34445C and bronze #B59F7A. Club accents stay teal #17C3B2, gold #FFC857, navy #1B2540 and coral #FF5D5D. Shadows lean lavender or navy and are never black. Saturation comes from paint, not from neon.
- **Materials:** clean painted surfaces with soft gradients and a subtle hand-painted feel.
  - Photo PBR sets stay loaded, but their detail is toned down to about 30–50 % toward the texture's own average colour. Normal maps run at 30 % and specular is softer. A gentle low-frequency brush variation is added. The shared shader patch is `src/interiors/_toon.js` (`toonify`, `toonifyTree`).
  - Signs, menus and banners are canvas-painted (lit atlases).
  - Glass is painted: a sky gradient and soft diagonal streaks behind crisp mullions. It is not a mirror.
  - Office towers use the procedural painted curtain wall (`CURTAIN_GLSL`) in place of the photo facade sets.
- **Shape language:** bevelled edges and rounded corners on hero architecture (RoundedBoxGeometry piers, crowns, canopies, counters). Silhouettes are chunky and readable, built from layers: plinth, canopy, slab ledges, crown. Fine detail is real geometry where it is seen up close (door frames, push bars, handles, sconces, menus, awnings with stripes and valances). It is shader-painted where it is seen from afar (mullions, spandrels, blinds).
- **Lighting:** there is no direct sun. This is the user's standing rule, so the default TOD stays `'nosun'` and `?tod=golden` is for capture only. Form comes from the sky and hemi light plus painted shading baked into the materials:
  - A fixed painted key ramp on the world normal, from the plaza side (south-west, high), in 3 soft steps of 0.80, about 0.93 and 1.05.
  - A soft contact-AO band 0 to 2.4 m above the floor, mostly on walls.
  - Tops are slightly brighter.
  - Warm practicals: canopy soffit strips, crown reveals, sconces and pendants (`M.warmLight`), scaled by night from 0.55 to 3.15.
  - Lit-lobby door glass, so every entrance glows at dusk.
- **Entrances:** every enterable building or room has a clear front door. Each has a framed double glass door with push bars and pull handles, a transom, a lit sign over the door, a canopy with downlights, sconces, planters, and a two-step 8 cm granite threshold. The stadium has gates, turnstiles and canopies.
- **Post (owned by the integrator/render.js):** the cameras agent's stylized animated-film grade (Neutral tone mapping, soft bloom, light vignette, no grain or chromatic aberration, a thin tinted ink outline on High/Cinematic, aerial depth fog).
- **Never:** imitate another game's or film's look, characters, logos, map or UI. No noisy photo grime on hero surfaces. No black outlines on architecture from geometry (the post outline is tinted and fades with distance).

## 14. CUTE TOY STYLE (2026-12-28, updates section 13)

User direction: "more cute style like mario", "isn't that more fun looking?". The target is an original, cheerful toy-world set. It stays sophisticated: real structure (trusses, ribs, setbacks, lobbies) that reads clearly, just cute. It is not a copy of any game. There are no pipes, question blocks, mushrooms, coin blocks, castles, or any other game's logos, fonts, characters or level art. Section 13 still applies where this section is silent (no-sun default, entrances, canvas signage, budgets).

- **Palette (brighter, cheerful, still tasteful):**
  - Base colours: sunny yellow #FFD76A, sky blue #8FD0F5, mint #9FE6C4, coral #FF9A82, cream #FFF1D6, grass green #A9DC84, peach #FFC49A, lilac #C9B8F0, butter #FFE9A0 and chalk #FAF5EA.
  - Office bodies: sky #7CC0EA, mint #7FD6B4, sunny #F6CF5A, coral #F59A80, cream #F3EAD6, soft navy #4A6A9E, lilac #B5A4E6 and teal #4FC3B5.
  - Club accents: teal #17C3B2, gold #FFC857, coral #FF5D5D/#FF7A66 and navy #1B2540/#22304F.
  - Shadows stay lavender or navy, never black. The pitch keeps its natural grass saturation (sat 1.0).
- **Materials:**
  - Glossy toy plastic and painted wood: smooth surfaces and low roughness variation.
  - `toonify` now adds a soft toy highlight (`gloss`, default 0.14) on top of the painted key ramp, plus a small paint saturation lift (`sat`, default 1.14). Both are per-material options; set `sat: 1, gloss: 0` to opt out.
- **Shapes:** chunkier and rounder, with bigger bevels (RoundedBox radius 0.1–0.4 m on hero pieces) and softly bulging extrusions (bevelled ExtrudeGeometry canopies and arches). Structure is exaggerated a little so it reads at toy scale:
  - fat truss chords with gold webs
  - coral ribs with cream inlays
  - porthole windows in the stadium crown
- **Playful details:**
  - rounded windows (crown portholes)
  - striped umbrellas and awnings
  - flags on the roof masts and waving corner flags
  - pennant bunting under the stadium canopy
  - planters with round glossy bushes
  - LED ribbons and screens animated in the club palette (patterns only, no text)
  - Motion is gentle (flags wave, pennants sway) and stops under `prefers-reduced-motion` (`uWind` 0, LED time frozen).
- **No ink outlines:** the post outline is off on every tier (user disliked lines on people and objects). Never add geometric or shader outlines.
