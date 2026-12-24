# Phase 3 — Suspension and dynamic load transfer

The [Phase 2 tyre solver](FOUR_WHEEL_TYRES.md) now receives the vertical reaction at each wheel on every substep. The public clock is 120 Hz with eight internal steps per tick. The physics runs independently of Three.js.

## Geometry and assumptions

The four hubs follow prescribed contact heights. Each vertical spring and damper acts at the wheel's forward offset `a` and right offset `b` from the centre of mass. Positive heave means downward movement, positive pitch raises the nose and positive roll raises the right side. The stationary ride position with no aerodynamic load defines zero displacement.

| Parameter | Nominal value |
| --- | --- |
| Centre-of-mass height | 0.34 m |
| Pitch / roll inertia | 1,850 / 580 kg m² |
| Spring rate at each front / rear wheel | 135 / 105 kN/m |
| Damping at each front / rear wheel | 4,600 / 5,100 N s/m |
| Extra rate past 35 mm of compression | 260 kN/m |
| Test pad peak / complete cycle | 30 mm / 0.8 s |

These are prototype settings. The rates include the assumed suspension motion ratio. The front axle carries a larger share of roll stiffness to limit rear slip during a sustained powered turn. The original wheelbase, track widths, 45/55 static load split and 50/50 aerodynamic split are preserved.

## One integration step

1. Sample the four pads. Each follows a raised cosine through one cycle, starting and ending at zero displacement and velocity.
2. Calculate compression `x = padHeight + heave − a × pitch − b × roll`. The rate follows the same equation using velocities. Spring force equals static wheel preload plus `k × x` and the additional bump-stop force above 35 mm. Damper force equals `c × compressionRate`.
3. Solve the common vertical velocity so the sum of positive spring-plus-damper reactions equals weight plus downforce. With the trial heave rate set to zero, divide the remaining force by the sum of damping coefficients for supported wheels. Remove any corner with a nonpositive reaction and repeat. Each pass starts from the same geometry and velocities. Every corner is eligible again on the next substep.
4. Use the resulting normal load in that wheel's combined grip limit `μ × normalLoad`. An unloaded wheel produces zero tyre force. Steering, drive and brake torques continue through the existing contact and rotation model.
5. Compute pitch and roll moments from contact forces at ground level, rolling resistance and vertical reactions at the wheel offsets. Drag acts through the centre of mass. Subtract each corner's allocated aero load and static preload from its reaction before summing vertical moments. Static preloads balance around the centre of mass.
6. Integrate angular rates and then angles. Integrate the solved heave rate once. At steady state, the forward force shifts `forwardForce × cgHeight / wheelbase` to the rear. The rightward force shifts `rightForce × cgHeight / track` to the left for the current equal tracks.

## Interface and limits

- `physics.bump(id)` starts one cycle for FL, FR, RL or RR. It returns false for an invalid ID or a pad already moving. Different pads can run together. Reset clears the body, corners and accumulator.
- `state.suspension` contains `heave` (m), `pitch` and `roll` (rad) and their rates per second. Each wheel reports `compression`, `compressionRate`, `springForce`, `damperForce`, `normalLoad`, `inContact`, `padHeight`, `padSpeed` and remaining `padTime` in SI units.
- Wheel forces and travel describe the final contact sample. Body pose includes the subsequent integration step. The HUD samples at 10 Hz and the renderer draws each frame. The shell rotates around its centre of mass while wheel hubs follow their own pads.
- The small-angle model assumes vertical force balance without heave inertia. Wheel unloading sets tyre force to zero. The visual hubs follow the test pads even when unloaded. The rig does not simulate wheel flight, unsprung mass, tyre compliance, linkage geometry, camber or a road mesh. The moving pads are repeatable test inputs. Real vehicle and device validation remain open.
