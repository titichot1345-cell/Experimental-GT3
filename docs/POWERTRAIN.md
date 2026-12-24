# Phase 4 — Powertrain and driver aids

The lab keeps the [Phase 3 suspension](SUSPENSION.md), 120 Hz clock and eight equal substeps. All four tyres sample the same pre-integration state before the drive and brake controllers run. The automatic gear schedule still uses forward road speed with a hub-speed check before downshifts. Wheelspin alone cannot request an upshift.

## Crank, clutch and rear differential

The engine stores angular velocity in rad/s. The full-load torque curve peaks at 525 N m at 4,900 rpm. Throttle, traction control, shift torque reduction, closed-throttle drag and a fuel cut at 7,800 rpm determine net crank torque. The limiter releases after a 160 rpm drop. Idle and redline bound the integrated speed.

| Nominal parameter | Value |
| --- | ---: |
| Crank and flywheel inertia | 0.19 kg m² |
| Maximum clutch torque | 680 N m |
| Maximum engagement rate | 10 per second |
| Torque handover duration | 105 ms |
| Rear viscous coupling | 16 N m per rad/s |
| Maximum transfer from either half of the split | 32% of absolute axle torque |

1. Predict free crank velocity from engine torque and free mean rear hub velocity from the two tyre reactions.
2. Multiply hub velocity by the selected gear and final drive ratio `G`. The difference from the crank gives clutch slip.
3. Solve the torque required to synchronise the two speeds over one substep. Divide slip by `dt × (1 / crankInertia + G² × efficiency / (2 × wheelInertia))`. Back-drive uses reciprocal efficiency.
4. Limit torque by clutch engagement and available crank momentum. Subtract clutch torque at the crank and apply geared torque at the axle. When braking, disconnect the engine to let each service brake act independently. On lift-off, wait for a faster free crank to spin down before re-engagement. A coupled slower crank provides engine braking.
5. Start with equal rear torque. Transfer torque to the slower hub in proportion to the hub speed difference, within the bias cap. The two corrections sum to zero. Front wheel drive torque stays at zero.

The automatic clutch engages progressively with engine and shaft speed. A gear change reduces engagement and engine torque, then restores both. The driver can override engagement by holding X or CLUTCH. The six forward ratios and 250 ms minimum interval between shifts carry over from Phase 2.

## Tyre curve and grip

The combined demand vector retains the previous longitudinal and lateral stiffnesses. Let `x` be demand magnitude divided by the current grip limit. The force magnitude as a fraction of that limit follows this curve before sliding loss.

| Demand | Response |
| --- | --- |
| x ≤ 0.75 | x |
| 0.75 < x < 1.25 | 1 − (1.25 − x)² |
| x ≥ 1.25 | 1 |

Longitudinal slip beyond `1.25 × gripLimit / longitudinalStiffness` reduces the force by a fraction `0.2 × excess / (0.16 + excess)`. The force retains its direction and stays inside the friction circle. Zero normal load gives zero force.

Dry uses the original coefficient of 1.35. Wet scales it by 0.55. Split applies the wet factor to the left wheels only, independent of world position and yaw. These settings model changes in available friction on the flat lab grid. They omit standing water, weather, surface geometry and tyre temperatures.

## ABS and traction control

Both proportional-integral controllers sample current slip at 960 Hz. Their nominal slip target is `1.12 × gripLimit / longitudinalStiffness`, bounded to 3.5–15%. Integral terms and cut requests stay between zero and one.

- ABS uses each wheel's signed braking slip. It reduces the corresponding brake torque request and releases control at or below 2.5 m/s along the wheel so the car can stop. The passive brake still cannot reverse wheel rotation.
- TC uses the larger excess slip of the two driven tyres. It reduces engine input and the positive clutch torque ceiling. Brake application overrides the accelerator. Disabling the aid, lifting the throttle or opening the clutch fully clears the TC controller on the next physics step.

## API and telemetry

- `physics.configure({ abs: true, tc: true, surface: 'wet' })` accepts partial settings. Supported profiles are `dry`, `wet` and `split`. Invalid values are ignored. Changes affect the next simulation step.
- `advance(seconds, { throttle, brake, steer, clutch })` accepts a clutch pedal from zero (automatic) to one (open). Reset preserves setup and clears the mechanical state, controller memory and any bump cycles.
- `state.powertrain` exposes crank speed, shaft rpm, clutch engagement, engine and clutch torque, shift time remaining, limiter flag, axle torque and signed leftward transfer. The shaft reading precedes wheel integration. Crank speed reflects the completed substep.
- `state.aids` reports maximum ABS cut and requested TC reduction. Each wheel exposes brake torque requested by the pedal, commanded after ABS and actually applied by the passive brake. Cut readings are fractions. The HUD samples at 10 Hz.

All rates and gains are generic prototype assumptions. The controllers use direct simulation signals. Wheel sensors, hydraulic delays, clutch heat, engine stalls, gear synchronisers and validation against measured GT3 data remain outside this model.
