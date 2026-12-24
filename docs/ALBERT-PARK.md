# Phase 10 — Albert Park and race dynamics

## Circuit construction

The new default in the self-contained private game is Albert Park, Melbourne. Use the garage circuit selector to choose the imported Spa circuit or Club Circuit. The publicly distributed code-only game also offers Albert Park with procedural vehicles.

- Official [2026 Formula 1 circuit guide](https://www.formula1.com/en/latest/article/circuit-guide-2026-australian-grand-prix-albert-park.19zPlhKhMbTaVNFIPKAAMa) documents the current 5.278 km distance and fourteen turns.
- The post-2022 configuration is projected from [bacinger/f1-circuits, Albert Park GeoJSON](https://github.com/bacinger/f1-circuits/blob/master/circuits/au-1953.geojson), blob `17690507fd11090c13bf4f2f5a897c7756ac42c4`, with the full [MIT licence](ALBERT-PARK-DATA-LICENSE.md). Latitude and longitude are converted to local metric coordinates, interpolated with a centripetal spline and resampled. The measured polyline is normalized uniformly to 5,278 m. One world unit is one metre.
- The [Australian Grand Prix Corporation media kit](https://www.fia.com/sites/default/files/gp22_166_media_kit_v2.pdf#page=19) describes the 2022 layout changes and widened corners.
- The illustrated model sheet and track cross-section supplied by the user inform the original cartoon environments, red/white beveled kerbs, catch fencing, concrete barriers, stacked tyre modules, garage bays, blue grandstands and low-poly park trees. The lake, building placement, trackside details and road widths are authored approximations. Elevation and camber are continuous illustrative profiles, not LiDAR or a surveying dataset. The lap length is exact after normalization, but individual widths, heights, corner radii and object positions are not survey-verified. The pit lane remains available as scenery and a physical corridor without scheduled pit service.

## Physics

The race runs the existing 120 Hz chassis simulation with eight contact substeps. Independent wheel surface samples provide friction, rolling resistance and filtered heights for the actual contact points. Kerbs, grass, gravel and road have different dry friction and small deterministic surface roughness. The interpolated grade and camber supply an approximate gravity component on the road plane. Ackermann steering gives the inside front tyre a tighter angle. Visual front-wheel steering and rear-wheel drive use the simulation state. The body heave, pitch and roll and wheel positions use the suspension state. Pedal and digital steering commands are smoothed at the simulation tick. ABS and TC can be enabled or disabled separately in settings. Track following remains optional.

The solver is a planar vehicle with constrained suspension heave. The road dimensions, compounds, tyre coefficients and heights have not been calibrated against real measured GT3 data. Walls use simplified collision footprints. Camera choices are close chase, far chase, hood, front bumper and outside side camera. No modeled cockpit, crash damage or pit services are included.

## Tests

Run `npm test` for track length and closure, individual tyre surface forces, slope response, wall collisions, steering and an assisted Albert Park lap. Run `npm run test:browser` for local WebGL 2 and emulated touch layouts, camera cycling and circuit selection. The private offline release keeps the prior model and recorded-sound payload unchanged.
