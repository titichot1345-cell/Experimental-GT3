# Roadmap
1. Phase 1 — Three.js 0.180.0 / WebGL 2 and vehicle physics foundation: merged via PR #1 into `phase-1-foundation`. Local regression and headless WebGL 2 checks passed.
2. Phase 2 — Four-wheel tyre physics: independent wheel rotation, contact slip and forces, combined grip, yaw dynamics, static axle loads plus downforce, and live per-wheel telemetry. Merged via PR #2 into `phase-1-foundation` at `0aee91f1`.
3. Phase 3 — [Suspension and dynamic load transfer](SUSPENSION.md). Four independent spring/damper reactions, pitch, roll, constrained heave, per-wheel bump pads and live travel telemetry. Merged via PR #3 into `phase-1-foundation` at `e7665654`.
4. Phase 4 — [Powertrain and driver aids](POWERTRAIN.md). Crank inertia, clutch, limited-slip rear differential, ABS, TC, a tyre force curve and dry/wet/split grip profiles merged via PR #4 at `f7ab8dd4`. Settings are tuned against simulator tests. Measured car calibration remains open.
5. Phase 5 — [Sprint race](SPRINT.md). Original practice circuit, local GLB packs, driving assist, AI opponents, simplified contact and a timed one-lap finish merged via PR #5 at `11b3fd3a`.
6. Phase 6 — [Race audio and performance](AUDIO.md). Three engine profiles, optional local recordings, stereo rivals and surface audio, graphics presets and live telemetry merged via PR #6 at `10353175`. Physical-device validation remains open.
7. Phase 7 — [Vehicle-specific physics](VEHICLES.md). Three sprint profiles, per-car shift schedules, gear and torque displays, assisted corner speeds and a solo comparison lap. Merged via PR #7 at `04b3ec9b`.
8. Phase 8 — Track lighting and car shadows. Three sky presets, material-specific reflections and scalable shadows merged via PR #8 at `6cdc0572`. The Spa route, runoff collision and cartoon circuit update merged via PR #9 at `e4868b05`.
9. Phase 9 — Multi-lap races, sector clocks, session best laps and finish classification. Merged via PR #10.
10. Phase 10 — [Albert Park and race dynamics](ALBERT-PARK.md). Modern mapped circuit with original scenery, four independent terrain contacts, grade effects, Ackermann steering and five camera modes. Merged via PR #11.
11. Phase 11 — [Stint management](STINT.md). Independent tyre temperature/wear, wet and dry compounds, fuel consumption and mass, configurable pre-race setup and live HUD. Merged via PR #12.
12. Phase 12 — [Formula onboard audio](AUDIO.md). Add a dedicated eight-speed V6 recording bank, preserve both recorded profiles and route playback through race telemetry.

CI, build automation, deployment, releases, security, backups and AI review remain deferred pending compatibility and quota checks.

The physics lab remains available alongside the sprint. Three.js is bundled into dist/ from a version-locked npm dependency; no runtime CDN is required. Real mobile hardware validation and real-car model calibration remain pending. Future stages are proposals, not activated features.
