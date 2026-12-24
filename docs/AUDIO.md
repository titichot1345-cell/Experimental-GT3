# Race audio and performance

## Listen and adjust

Open the sprint page after building and serving the project. Select a car and tap **ลองเสียง**. The same mixer used during racing plays a solo preview with simulated throttle, gear shifts and braking. Switching cars stops the preview. Starting a sprint activates the full field. Pausing or losing focus fades and suspends the audio context.

In **ตั้งค่า**, adjust master, engine, opponents and track effects independently. The last channel includes tyre noise, airflow and impacts. Browser storage retains these controls and graphics settings when permitted. Tap **เสร็จ** to close. Settings can also be opened from the pause menu.

### Six-speed onboard recordings

In **ตั้งค่า**, open **ชุดเสียงบันทึกจริง** and select a local `.gt3audio` file. Select a Porsche or practice car 02 or 03. **ONBOARD** confirms the recorded engine is active. **ลองเสียง** runs a 33.5-second listening sequence from low revs through all six gears and back down. A standalone build can preload the same data as `window.GT3_ONBOARD` before startup. The repository contains the player and tests. Recordings stay local and are cleared on reload.

A matching pack replaces both the procedural engine and optional WAV layers on that profile. The other vehicles retain their own engine types. Tyres, environmental effects and opponent positioning still use the race mixer. A rejected file leaves any working pack intact.

- The sampler tracks crank phase and blends nearby RPM recordings with separate drive and coast layers in each gear. A single recorded shift is triggered for each adjacent gear change while moving.
- The pit layer fades out as RPM rises. Low-speed, light-throttle first gear extends the blend into the constant-speed pit range. There is no dedicated pit lane or position sensor. Idle uses a slowed low-RPM recording when a stationary take is unavailable.
- Race playback uses the selected vehicle's crank RPM directly. The Porsche setup shifts near 8,850 RPM under load. Older generic simulations can still map 1,000–7,300 simulator RPM to approximately 1,600–8,845 source RPM. The garage onboard preview is a scripted listening sequence. Recording labels are acoustic estimates.
- Packs are JSON up to 12,500,000 bytes. Set `format` to `onboard-1`, `profile` to `flat6`, and `rate` to an integer from 22,050 to 48,000 Hz. Each of at most 120 entries in `clips` has a `kind`, integer `rpm`, integer `cycles` and base64 `pcm` containing signed little-endian 16-bit mono audio. Allow 256 samples to five seconds per clip, with at most 12,000,000 base64 characters overall.
- Supply at least one loop for `pit`, `drive1` through `drive6` and `coast1` through `coast6`. Each loop must span at least two 720-degree cycles. Its nominal 800–10,000 RPM must agree with `120 * cycles * rate / sampleCount` within 60 RPM. Supply one shot per destination gear from `up2` to `up6` and `down5` to `down1`, setting both RPM and cycles to zero.

### Eight-speed Formula onboard recordings (Phase 12)

A second independently installed pack with `profile: "hybrid"` activates the
recorded engine for Formula and practice car 04, without replacing the Porsche
bank. In the same local JSON format, supply at least two distinct RPM anchors
each for `drive` and `coast` (4,500–16,000 RPM), plus recorded one-shots
`up` and `down` with zero cycles/RPM and integer `fromRPM`/`toRPM` estimates
in that same range. The direction must match the RPM change. The sampler
follows the game's crank RPM and load, blends loops, and selects shift events
by observed RPM ratio when the game changes gear. The garage tour demonstrates
all eight forward gears and their downshifts. Both profiles persist through
audio resets and coexist in the field. A standalone build can preload
`window.GT3_FORMULA` alongside `window.GT3_ONBOARD`.

The user-supplied 127.22 s Belgian GP recording was analysed through the
coherent onboard portion (roughly 0–103 s). Harmonic spacing across multiple
orders estimates 720-degree engine cycle rates. The private bank uses 14
acceleration anchors (8,040–11,820 RPM), 16 lift/deceleration anchors
(6,970–11,220 RPM), 19 upshift and 9 downshift one-shots. Loops use resampling,
phase alignment, overlap at the seam and level adjustment of existing PCM
only. Load classification and RPM are approximate; exact source gear and
throttle telemetry are absent. There is no confirmed pit or stationary idle
take; low game RPM retimes the lowest available anchor. No source audio,
PCM or private data is committed to the repository.

### Optional WAV recordings

Expand **นำเข้าเสียงเครื่องยนต์จริง**. Use steady engine recordings you have permission to use. Select WAV files on the local device. The game decodes the left channel and resamples to the output rate. It keeps these files in memory until reload. A new clip at the same profile and RPM replaces the old one.

| Profile | File example | Car selection |
| --- | --- | --- |
| V8 | `v8-3000.wav` | AMG and practice car 01 |
| Flat-six | `flat6-4500.wav` | Porsche variants and practice cars 02 and 03 |
| Turbo V6 | `hybrid-6000.wav` | Formula and practice car 04 |

Supply up to 12 clips, each 0.5–10 seconds, at 800–9,000 RPM and up to 6 MB. Use the simulated tachometer RPM for each filename. The mixer follows playback speed, overlaps loop boundaries and blends nearby clips by logarithmic RPM distance. Procedural sound covers gaps. The local recordings affect the player only.

## Sound model

- The player feeds engine torque, RPM, gear, limiter, individual tyre slip, speed and relative impacts into the mixer. The three voices vary bank order, resonant delays, harmonics and motor speed scaling. Named cars use their own ratios and crank RPM. The generic setup retains its original pitch scaling.
- Engine events excite two filtered exhaust paths plus intake and chassis resonances. The signal includes gearbox whine, upshift cuts, downshift blips, overrun crackles and turbo noise on the hybrid profile. These are designed effects without measured manufacturer calibration.
- Opponents use estimated geared RPM, distance attenuation, radial Doppler shift, listener-relative panning and high-frequency damping. The Spa pit straight has a stronger stereo reflection zone. There is no ray-traced acoustic model.
- Wheel shoulders sample a spatial index of tagged surface triangles. Kerbs, grass and gravel have distinct sounds when the corresponding mesh is reached inside the existing collision corridor. Grip remains under the existing physics model.
- The audio worklet uses the device sample rate and a stereo soft limiter. A short queued PCM path handles browsers where the worklet cannot load. This fallback is more sensitive to rendering stalls. The app makes no network request for audio.

## Graphics

| Preset | Render scale | Texture edge cap | Camera range | Requested MSAA |
| --- | --- | --- | --- | --- |
| Low | 60% | 512 px | 410 m | Off |
| Medium | 80% | 1,024 px | 590 m | 2× |
| High | 100% | 2,048 px | 900 m | 4× |

Scale applies after the screen pixel budget. Hardware limits can lower MSAA. Automatic mode starts at medium for coarse pointers and high otherwise. It measures sustained frame time and adjusts render scale between 55% and 100%. Below 75% it disables MSAA, shortens the horizon and reduces opponent detail. Its 45/60 FPS control targets are tuning values.

Geometry batching partitions large track meshes and billboard batches into cells for frustum culling. The player keeps the full model. Four simplified opponent meshes use vertex colours, a single draw each and fixed wheels. The closest cars retain animated wheels. The game keeps the original texture sources available in memory for switching quality. The forest remains billboard-based at every setting.

## Validation

Run `npm test` and `npm run test:browser` with local Chromium. Automated coverage includes stereo bounds at 44.1, 48 and 96 kHz, deterministic rendering, mute, sample looping, spatial motion, surface lookup, detail reduction, automatic scaling and browser controls.

For a physical-device check, enable **แสดง FPS และภาระการเรนเดอร์**. Run the four-car field in landscape, then portrait. Record FPS, frame time, triangle and draw counts, texture count, internal render dimensions and asset preparation time. JS heap, if exposed, covers JavaScript memory only. Compare auto and fixed settings at the same point on the course. Repeat after 15 minutes to check heating, audio interruptions, controls, focus loss and recovery. Browser emulation does not establish phone frame rates or thermal stability.
