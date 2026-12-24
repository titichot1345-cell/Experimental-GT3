// Illustrative, SI-based stint model. These are tuning parameters, not measured
// manufacturer tyre/fuel data. Each tyre evolves independently at 120 Hz.
export const COMPOUNDS = Object.freeze({
  slick: Object.freeze({ optimum: 86, initial: 72, width: 43, dry: 1, wet: .64 }),
  wet: Object.freeze({ optimum: 66, initial: 56, width: 35, dry: .86, wet: .87 })
});
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export function createStint(car, options) {
  const weather = options.weather === 'wet' ? 'wet' : 'dry';
  const compound = Object.hasOwn(COMPOUNDS, options.compound) ? options.compound : weather === 'wet' ? 'wet' : 'slick';
  const capacity = car.sound === 'hybrid' ? 110 : 100;
  const referenceFuel = 30; // nominal vehicle specifications include this assumed load
  const litres = options.fuel === 'full' ? capacity : options.fuel === 'light' ? 12 :
    clamp((options.distance ?? 5000) / 1000 * 1.5 + 12, 12, capacity);
  return { weather, compound, ambient: weather === 'wet' ? 19 : 30, capacity,
    litres, initialLitres: litres, consumed: 0, empty: false, mass: car.mass + .74 * (litres - referenceFuel),
    referenceFuel, tyres: Array.from({length:4}, () => ({temperature:COMPOUNDS[compound].initial, wear:0})) };
}
export function tyreGrip(stint, index, surface = 'road') {
  if (!stint) return 1;
  const c = COMPOUNDS[stint.compound], t = stint.tyres[index];
  const thermal = clamp(1 - .10 * ((t.temperature - c.optimum) / c.width) ** 2, .76, 1);
  const rain = stint.weather === 'wet' && ['grass','gravel','kerb'].includes(surface) ? .83 : 1;
  return c[stint.weather] * thermal * (1 - .25 * t.wear) * rain;
}
export function averageGrip(stint) {
  return stint ? stint.tyres.reduce((sum, _, i) => sum + tyreGrip(stint, i), 0) / 4 : 1;
}
export function advanceStint(stint, car, state, dt) {
  const c = COMPOUNDS[stint.compound];
  for (let i = 0; i < 4; i++) {
    const w = state.wheels[i], t = stint.tyres[i];
    const speed = Math.abs(w.longitudinalSpeed);
    const slipPower = Math.abs(w.fx * (w.omega * car.wheelRadius - w.longitudinalSpeed)) +
      Math.abs(w.fy * w.lateralSpeed);
    const brakePower = Math.abs(w.brakeTorqueApplied * w.omega);
    const heat = .60 * slipPower + .022 * brakePower + .016 * w.normalLoad * speed;
    const cooling = (7 + .68 * speed + (stint.weather === 'wet' ? 14 : 0)) *
      (t.temperature - stint.ambient);
    t.temperature = clamp(t.temperature + (heat - cooling) * dt / 19000, stint.ambient, 150);
    const abrasion = w.surfaceKind === 'gravel' ? 2.6 : w.surfaceKind === 'grass' ? 1.35 : 1;
    const overheat = 1 + Math.max(0, t.temperature - c.optimum - 12) / 45;
    t.wear = clamp(t.wear + (speed * .000003 + slipPower / 8e7) * abrasion * overheat * dt, 0, 1);
  }
  if (!stint.empty) {
    const kw = Math.max(0, state.powertrain.engineTorque * state.powertrain.omega / 1000);
    // Approximate brake-specific fuel consumption + idle flow. kg -> litres.
    const used = Math.min(stint.litres, (.00052 + kw * .30 / 3600) * dt / .74);
    stint.litres -= used;
    stint.consumed = stint.initialLitres - stint.litres;
    stint.empty = stint.litres <= 0;
    stint.mass = car.mass + .74 * (stint.litres - stint.referenceFuel);
  }
}
