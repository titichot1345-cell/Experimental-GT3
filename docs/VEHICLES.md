# Phase 7 — Sprint vehicle setups

Select the strip under a car name in the garage. The plot shows full-load power and torque against RPM. The dashed line marks the upshift target. The table includes gear ratios, rear axle share and aerodynamic load at 200 km/h. **ลองขับเดี่ยว** starts a single standing-start lap. **เริ่มแข่ง** starts the selected field. A solo lap starts 6 m before the timing line. The timer includes the approach. For comparisons use the same course, start mode, controls and assists.

## Setup values

| Entry | In-game mass | Power cap | Wheelbase | Shift / limit RPM | Gears | Drag / downforce areas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Porsche-2024, Porsche-992, practice 02/03 | 1,350 kg | 416 kW | 2.507 m | 8,850 / 9,250 | 6 | 1.08 / 2.62 m² |
| AMG-GT3, practice 01 | 1,400 kg | 404 kW | 2.630 m | 7,380 / 7,800 | 6 | 1.065 / 2.48 m² |
| Formula-2020, practice 04 | 790 kg | 745 kW combined | 3.720 m | 12,000 / 15,000 | 8 | 1.27 / 5.65 m² |

The two 992 meshes represent one model family. They share physics and the optional local flat-six recording. An unrecognized model uses the reference chassis and default V8 sound. The lab retains the original generic car.

## Reference points and assumptions

- [Porsche 911 GT3 R (992) technical data](https://newsroom.porsche.com/en_AU/2022/motorsports/porsche-911-gt3-r-generation-992-customer-racing-car-premiere-29225.html) supplies an approximate 1,250 kg base subject to balance of performance, 2,507 mm wheelbase, approximately 416 kW, 9,250 RPM limit and six speeds. The game adds a fixed 100 kg allowance.
- [Mercedes-AMG GT3](https://www.mercedes-amg.com/en/mercedes-amg-gt3) lists a V8, 404 kW, 650 Nm and a six-speed transmission. The sprint mass and wheel geometry are setup assumptions.
- [Mercedes-AMG F1 W11 technical specification](https://media.mercedes-benz.com/en/article/95002cb8-fdee-4190-82fb-c2b00feaf8db) lists 746 kg and eight forward gears. The sprint adds a fixed 44 kg allowance and assumes the combined output and wheelbase. The model represents electric assistance in the full-load curve. It has no energy storage or deployment strategy.

The curves, shift points, individual ratios, mass distribution, inertia, clutch response, spring and damper rates, tyre grip, brakes and aero coefficients are simulation tuning. No measured telemetry or series-specific balance-of-performance file was supplied. Fuel mass remains fixed. ABS and TC are game assists on all profiles, including Formula. The track surface remains planar in the dynamics solver.

## Model integration

Each physics instance owns its setup and wheel geometry. Reset and recovery preserve the profile. Engine torque is interpolated between RPM knots and capped by power divided by angular speed. The upshift logic accounts for tyre slip only with the clutch engaged and road speed at least 90% of the shift threshold. The hub-speed safeguard still protects downshifts. Tyre cornering stiffness increases with the square root of the aero load multiplier.

The assisted line uses a cached corner-speed plan for each profile. It reserves grip for corrections, limits speed by gearing and applies a backwards braking pass across the lap boundary. Opponents use simplified, power- and traction-limited acceleration. Only the player runs the full four-wheel solver. In traffic, use the left and right controls to choose a passing line.

## Reproduction

Run `npm ci`, `npm test`, `npm run test:browser` and `node scripts/vehicle-check.mjs`. The last command simulates 45 seconds at full throttle on a level dry straight, then full braking to rest. It uses a 120 Hz clock with ABS and TC enabled. The 100–0 distance starts at the interpolated 100 km/h crossing during braking.

| Simulation | 0–100 km/h | 0–200 km/h | Speed at 45 s | 100–0 km/h |
| --- | ---: | ---: | ---: | ---: |
| 992 | 3.79 s | 9.96 s | 274.8 km/h | 26.1 m |
| AMG | 3.57 s | 10.09 s | 277.1 km/h | 26.5 m |
| Formula | 2.81 s | 5.08 s | 337.0 km/h | 19.6 m |

These are deterministic results for this game build. Real-car calibration and physical phone performance checks remain open.
