# Phase 1 — GT3 Vehicle Physics

> Historical Phase 1 implementation, merged in PR #1 and preserved in `src/physics/phase1-reference.js`. The active Phase 2 engine replaces its single-track model; see [Phase 2 four-wheel physics](FOUR_WHEEL_TYRES.md) for the current behaviour and telemetry.

## Design
The Phase 1 reference engine is independent of Three.js and uses SI units. An accumulator steps at 120 Hz and limits catch-up to 250 ms per render frame. This deliberately discards excess elapsed time following pauses to avoid a simulation backlog.

| Parameter | Prototype value |
| --- | --- |
| Mass | 1,320 kg |
| Wheelbase | 2.8 m |
| Wheel radius | 0.33 m |
| Peak nominal engine torque | 525 N m |
| Transmission | Six automatic forward gears |
| Redline | 7,800 rpm |
| Nominal tyre grip coefficient | 1.35 |
| Drag area (CdA) | 0.92 m² |
| Downforce area (ClA, positive downward) | 2.4 m² |

All values are authored gameplay assumptions; no real car telemetry, homologation or manufacturer records are used.

Longitudinal acceleration combines approximate engine torque through gear ratios and final drive, rear-wheel traction limit, braking, rolling resistance and aerodynamic drag. Braking has priority over throttle and speed cannot go negative. Drag and downforce grow with speed squared. A single-track kinematic steering approximation caps lateral force against an approximate combined grip budget; increased lateral demand reduces longitudinal force capacity. The current steering approximation does not simulate actual tyre slip, oversteer, understeer or yaw dynamics.

## Force telemetry contract
- `brakeRequest`: pedal demand in newtons before available grip/momentum limits.
- `brakeForce`: opposing force actually applied after grip and available forward momentum limits. At rest, a pressed brake may request force while applied braking is zero.
- `rollingResistance` and `drag`: actual opposing forces, capped to avoid applying more than available forward momentum plus drive impulse. All force telemetry is in newtons.
- `accel`: change of speed divided by the fixed step. Regression tests check consistency with the net force and mass, including the final stopping step.
- Invalid, null or non-object controls use neutral input; invalid numeric values are sanitized, and normal inputs are clamped.

## Historical next engineering work
- Validate with synthetic benchmarks and, if available, lawfully provided measured reference data.
- Four-wheel tyre slip/load model, suspension geometry and weight transfer.
- Engine/transmission inertia, clutch, differential, individual wheel torque, ABS and TC.
- Surface variation, collisions and reverse, and a real closed test circuit.
- Real-device compatibility and performance tests. Headless desktop/mobile-emulated browser checks passed; no measured real-car accuracy is claimed.
