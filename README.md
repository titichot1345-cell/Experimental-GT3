# GT3 Racing
A new, original web-native GT3-inspired racing simulator. Three.js r180 / WebGL 2 handles rendering; JavaScript implements the simulation independently. No legacy game code or proprietary game engine.

## Phase 12 — Real Formula engine recording

A local eight-speed V6 audio pack uses actual onboard PCM clips for acceleration,
lift and shift events, independently of the six-speed Porsche bank. The garage
preview and live Formula telemetry drive the same recording sampler. See
[recording formats and assumptions](docs/AUDIO.md).

## Phase 11 — Tyre and fuel management

Prepare wet or dry tyres and fuel in the garage. Individual temperatures, wear, road grip and fuel mass affect the live race; the HUD shows all four tyres and remaining litres. Recovery keeps the same stint; retry starts a fresh stint. Pit stops remain optional scenery. See [model assumptions](docs/STINT.md).

## Phase 10 — Albert Park and race dynamics

Choose **สนาม** in the garage for the new Melbourne circuit, Club Circuit or an imported track. Albert Park follows the modern mapped centerline at 5.278 km and uses independently generated cartoon park scenery. Five camera views are available via **กล้อง** or C. Track grade, individual tyre contact surfaces, steering geometry and suspension motion now affect the race solver. See [circuit data, model assumptions and tests](docs/ALBERT-PARK.md).

## Phase 9 — Race distance and session timing

Choose **จำนวนรอบ** in the garage for a one-, three- or five-lap race. Solo testing remains one timed lap. The race clock starts at green, and the individual lap clock starts at the timing stripe. Each lap contains three equal-distance sectors. The HUD shows the current lap and personal best for this session. The finish screen shows the standings at the player's finish, completion status, and the player's lap and sector times. Results are held in the current session. Retry resets race timing without changing the selected race length.

## Phase 8 — Track lighting and car shadows

Open **ตั้งค่า → แสงสนาม** to choose daylight (กลางวัน), sunset (แสงเย็น) or overcast (เมฆครึ้ม). The selection persists locally. Lighting changes the sky, haze, surface tint and shadow direction while leaving grip and lap timing unchanged.

Paint, glass, rubber and trim respond differently to light. Reflections sample a generated panorama, so passing cars and actual track buildings do not appear in the reflections. Nearby cars cast shadows on a local plane aligned with the road. Changes in elevation can make those shadows less accurate over crests. Low graphics and render scales below 75% keep contact shadows under the body and wheels while disabling the shadow map and panorama reflections.

## Phase 7 — Vehicle-specific physics

On the race screen, select a car and tap the specification strip below its name. The sheet plots the same torque and power curves used by the simulator. Tap **ลองขับเดี่ยว** to drive a one-lap solo test or close the sheet and choose **เริ่มแข่ง** for the field. The HUD displays crank RPM and a shift warning. Retry keeps the current mode.

The Porsche 992 entries share one setup. The AMG and Formula models have their own drivetrains, chassis and aero. Practice cars 01, 02/03 and 04 map to AMG, Porsche and Formula respectively. The physics lab keeps its reference configuration. See [assumptions, sources and repeatable tests](docs/VEHICLES.md).

## Phase 6 — Race audio and performance

In the sprint garage, **ลองเสียง** previews the selected engine. The three synthesized profiles use a nine-second launch, upshift and braking sequence. Open **ตั้งค่า** for a four-channel mixer, local WAV or `.gt3audio` import, graphics settings and the performance display. The repository distributes code only for the vehicle and recording imports.

With a flat-six onboard pack loaded, Porsche and practice cars 02 and 03 use recorded sounds for low-speed running, acceleration, overrun and gear changes. **ONBOARD** identifies these cars. Their 33.5-second preview runs through all six gears and back down. During a race, the same sampler follows the actual simulation.

See [audio, graphics and device checks](docs/AUDIO.md) for the signal path, onboard pack format, WAV naming convention, automated checks and physical-device test plan.

## Phase 5 — Sprint race

After building and serving the app, open [the race](http://127.0.0.1:8000/race.html) or select **GT3 • Race** in the lab. The included Club Circuit runs offline with four procedural cars. The Thai race screen also accepts a local GLB pack. Select **เปิดชุด GLB** and pick one course and up to four vehicles together. See the [pack format and limitations](docs/SPRINT.md).

Hold **เร่ง** or W to follow the course with steering and braking assistance. Change lines with A/D to pass. **ช่วยขับ** switches to manual steering and braking. Use **เบรก** or S to brake. **คืนรถ** recovers a stalled or reversed car on its current segment. The race finishes after the selected number of full laps.

## Phase 4 — Powertrain and driver aids

The engine now spins independently of the wheels. An automatic clutch handles launch and gear changes. A limited-slip differential shares torque between the rear tyres. ABS and TC start enabled on dry grip.

| Control | Key | Effect |
| --- | --- | --- |
| CLUTCH | Hold X | Disengage the automatic clutch. Hold GAS at the same time to rev in place. |
| ABS | B | Toggle anti-lock braking. Amber shows the largest brake torque reduction across the four wheels. |
| TC | T | Toggle traction control. Amber shows the current drive reduction request. |
| Dry / Wet / Split | F | Cycle grip on all tyres, or use wet grip on the left and dry grip on the right. |

**Try it.** Select **Wet** and hold **GAS**. Watch the rear slip readings and the TC indicator. Brake hard and watch the amber slip values identify wheels under ABS control. Reset, disable one aid and repeat. Reset keeps the selected aids, grip and camera. The grip profiles are bench settings tied to the wheels. They can change during a run.

With space available, **Clutch** shows the engagement percentage and **LSD** shows the torque shifted toward the left rear wheel in Nm. A negative value means transfer to the right.

### Suspension and dynamic load transfer

The four tyres now react to independent spring and damper forces. Accelerate to load the rear, brake to load the front or turn to load the outside tyres. Each wheel's available grip follows its own normal load. The shell pitches, rolls and moves vertically relative to the hubs on the flat test grid.

### Try a single-wheel bump

Tap **FR** under **Bump** while parked in the default right-side view. A test pad lifts the front right hub by 30 mm and returns it over 0.8 s. Watch **Pitch**, **Roll** and all four **Load N** readings as the body settles. **Travel mm** shows compression in green (+) and extension in amber (−) relative to rest. Body movement means this reading can differ from the pad height. Try **FL**, **RL** or **RR** separately or overlap different pads. You can also trigger them while driving. Reset cancels every cycle.

### Run locally

Run these commands with Node.js 24 and npm.
```sh
npm ci
npm run build
npm run serve
```
Open `http://127.0.0.1:8000` in a WebGL 2 browser. Initial dependency installation needs internet access; the generated `dist/` contains version-locked Three.js r180 (including its MIT license) and requires no CDN or external connection during gameplay. Serve the contents of `dist/` via HTTP; do not open the source HTML directly or publish unbuilt source.

Drive with **W / ↑** for throttle, **S / ↓** for brakes, **A / D** or **← / →** to steer and **R** to reset. Touch controls are on screen. Reset and focus loss clear active inputs. Release held keys and press again to resume.

Press **C** or tap **View** to cycle **Right → Rear → Left**. The default right-side view shows FR and RR. Use the left-side view to inspect FL and RL. Each wheel has a yellow index mark to make rotation visible. Rear restores the centred chase camera. Reset keeps the selected view.

## Tests
```sh
npm test
npx playwright install chromium --only-shell
npm run test:browser
```
The first command runs numerical, input-event and local build/HTTP tests, including clutch response, differential torque, wet and dry grip, ABS and TC comparisons, suspension equilibrium, dynamic transfer, wheel unloading, individual bump inputs, high-speed steering recovery, gear selection during wheelspin, braking and re-launch. The browser command runs actual headless WebGL 2 rendering and input checks using local Chromium and software GPU rendering. The compact layout test checks each wheel by comparing rendered pixels and verifies the HUD at rest, during acceleration to three digits and under braking. Browser installation may be restricted on some environments; set `GT3_CHROMIUM_PATH` to the path of a compatible installed Chromium executable if needed. No automated deployment or CI is activated by these commands.

See [powertrain and driver aids](docs/POWERTRAIN.md), [suspension physics](docs/SUSPENSION.md), [Phase 2 tyre physics](docs/FOUR_WHEEL_TYRES.md), [Phase 1 reference](docs/VEHICLE_PHYSICS.md), [roadmap](docs/ROADMAP.md), [tooling policy](TOOLING_POLICY.md), and [QA results](docs/QA_LOG.md).

This prototype uses nominal values and a vertical force balance with pitch and roll inertia. It omits wheel hop, detailed linkage kinematics and measured tyre curves. Real GT3 calibration and physical Android/iOS performance remain unverified. Keep paid services and automated workflows disabled pending the required checks.
