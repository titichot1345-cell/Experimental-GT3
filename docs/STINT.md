# Phase 11 — Stint management

Before the race, open the garage setup button or Settings. Select dry/wet
pavement, automatic/slick/wet tyres, and automatic/light/full fuel. Settings
persist locally. The setup is locked during the session. Retry begins a new
stint; recovery retains tyre condition and fuel. No mandatory pit stop or
refuelling is implemented. A depleted tank removes power and engine audio.

Each tyre's estimated bulk temperature follows rolling, slip and brake heat
against ambient/speed-dependent cooling. Wear accumulates with distance,
dissipated slip work, overheating and off-road abrasion. Temperature, wear,
compound and wet surface factors multiply the previous contact friction budget.
This approximation is evaluated at 120 Hz and shared with assisted target speed
planning. Rivals use a wet-weather pace factor, not independent tyre solvers.

The fuel model estimates consumption from positive crank power with illustrative
0.30 kg/kWh and idle consumption, density 0.74 kg/L. Nominal spec mass includes
an assumed 30 L reference load. Fuel mass changes static preload, weight,
longitudinal/lateral acceleration and scaled yaw inertia. Auto fuel provides
1.5 L/km plus 12 L reserve, respecting nominal 100/110 L capacities. These
capacities, tyre temperatures, wear coefficients and grip curves are game
assumptions, not homologation data. The model does not reproduce fuel slosh,
measured tyre carcass temperatures, aquaplaning or changing rainfall. Wet mode
uses the overcast lighting preset; there are no rain particles or puddles.

The HUD shows estimated tyre temperature (°C), remaining tyre life (%) and fuel
(litres). The colour strip indicates cold/near-optimal/hot rubber. Fuel below
3 L is flagged. The original physics lab and audio preview keep their original
non-stint reference configuration.

Regression: npm test; npm run test:browser. Physical-device and real telemetry
calibration are still pending. Private imported models and real recordings
remain local, outside the repository.
