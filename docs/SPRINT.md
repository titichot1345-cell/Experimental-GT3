# Sprint race

The lab and the race share a fixed-step solver. Named cars in sprint and solo runs use [vehicle-specific parameters](VEHICLES.md). Race mode has a three-second countdown, one, three or five timed laps, standings, a minimap, a finish screen and one to four cars. The race clock includes the approach from the starting grid. The first forward crossing starts the lap clock. Three equally spaced checkpoints record sector times and the last checkpoint completes the lap. Reverse recrossings do not increment the counter. Race timing runs at the simulation tick rate, and recovery does not reset timing or advance distance. The selected race length persists locally. Solo remains a one-lap test.

Cars on different laps share the same physical circuit. Contact and following use the shortest signed distance around the loop, while classification uses unwrapped progress and recorded finish times. Cars that finish before the player continue driving at race pace. The session freezes when the player finishes, so competitors still running are marked accordingly. The results table shows the classification at that moment and the player's best lap and splits. There are no track-limit penalties, pit services, tyre wear or persistent leaderboards.

| Action | Keyboard | Touch |
| --- | --- | --- |
| Accelerate / brake | W / S or up / down | เร่ง / เบรก |
| Select a passing line or steer manually | A / D or left / right | ‹ / › |
| Toggle steering and braking assistance | H | ช่วยขับ |
| Switch chase distance | C | กล้อง |
| Recover at current progress | R | คืนรถ |
| Pause or resume | Escape | Pause / ขับต่อ |

## Loading local assets

The built-in course and cars work on a clean checkout. Select all the unpacked GLBs at once with **เปิดชุด GLB**. The browser parses them in memory and uses file selection order for the garage. Reloading returns to the practice pack. No server upload or account is required.

Use self-contained glTF 2.0 binary files with metres, Y up and the nose toward negative Z. These files require game-specific metadata. A generic vehicle export will require preparation first.

- The track scene has `extras.kind = "track"`, a display `name` in extras and an ordered closed `extras.route` array. Each row contains horizontal X, elevation Y, horizontal Z, half-width and lateral rise per metre. Omit the repeated endpoint. Keep adjacent samples 1–20 m apart, with at least 16 samples, half-widths 3.5–25 m and absolute cross slopes below 0.5.
- Optional billboard nodes have `extras.billboard = true` with identity transforms. Supply indexed four-vertex quads ordered bottom-left, bottom-right, top-right, top-left in the XY plane. The renderer batches each set with instancing and faces the cards toward the camera. Each card uses the complete texture.
- Each vehicle scene has `extras.kind = "vehicle"` and a display `name` in extras. Direct children named `Body`, `FL`, `FR`, `RL` and `RR` carry the body and wheel assemblies. Each wheel pivot sits at its hub. Textures are embedded in binary buffer views.
- Private model files are excluded from the public source tree. Use models with appropriate permissions for any distribution.

## Scope and verification

The course projects each fixed step onto nearby segments and unwraps distance at the timing line. Height and bank orient the car visually. Longitudinal physics are planar. Rivals use per-car corner speed, power and traction estimates with passing offsets. The Club circuit has a grass verge between the six-metre road half-width and the rail at 13 metres. On imports with supported wall materials, the player's nose, centre and tail collide against nearby guardrails, fences and pit dividers from either side. Imported packs without recognised barriers retain the road-width fallback. The player slows on grass and gravel. The visual height follows surface triangles where available. Rivals stay on their planned lanes and vehicle contacts use simplified footprints.

The original Spa-1992-Mobile route crossed into the parallel pit lane. Cars and the minimap now use the main straight at that junction. The pit buildings and lane remain visible. There are no scheduled stops or pit services. Select **คืนรถ** to recover on the racing surface. Local track textures use a limited colour palette, with illustrated tree cards and banded clouds. Vehicle paint, decals and recordings are unchanged.

Collision detection is approximate. Gaps in imported geometry can allow a car through. There is no detailed scenery collision, body damage or validation against measured engine maps.

Run `npm test` for route validation, projection, banking, contacts, recovery, standings and a complete assisted lap, alongside the lab regressions. Run `npm run test:browser` for the local WebGL lab and the practice race, including the touch UI. The suite needs no private assets. Keep physical-device profiling separate from emulated viewport checks.
