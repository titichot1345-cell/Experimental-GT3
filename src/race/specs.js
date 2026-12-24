import { torqueAt } from '../physics/powertrain.js';

const format = value => Math.round(value).toLocaleString('en-US');
const el = id => document.getElementById(id);

// Plot the same full-load values as the clutch solver, including the power cap.
export function showSpecs(car, title) {
  const rpm = car.redlineRPM, start = car.idleRPM;
  el('specName').textContent = title;
  el('specEngine').textContent = car.engine + '   /   ' + car.ratios.length + ' เกียร์';
  el('specPower').textContent = format(car.powerKW) + ' kW';
  el('specTorque').textContent = format(Math.max(...car.curve.map(k => k[1]))) + ' Nm';
  el('specMass').textContent = format(car.mass) + ' kg';
  const rows = [
    ['รอบเปลี่ยนเกียร์', format(car.shiftUpRPM) + ' RPM'],
    ['รอบตัด', format(rpm) + ' RPM'],
    ['ฐานล้อ', format(car.wheelbase * 1000) + ' mm'],
    ['น้ำหนักที่เพลาหลัง', (car.rearLoadFraction * 100).toFixed(1) + '%'],
    ['แรงกดที่ 200 กม./ชม.', format(.5 * car.airDensity * car.liftArea * (200 / 3.6) ** 2) + ' N'],
    ['อัตราทดเฟืองท้าย', car.finalDrive.toFixed(2)]
  ];
  el('specData').replaceChildren();
  for (const [key, value] of rows) {
    const name = document.createElement('dt'), number = document.createElement('dd');
    name.textContent = key;
    number.textContent = value;
    el('specData').append(name, number);
  }
  el('ratios').replaceChildren(...car.ratios.map((ratio, i) => {
    const col = document.createElement('span');
    const g = document.createElement('b');
    g.textContent = 'G' + (i + 1);
    col.append(g, ratio.toFixed(3));
    return col;
  }));
  const path = power => Array.from({ length: 161 }, (_, i) => {
    const speed = start + (rpm - start) * i / 160;
    const torque = torqueAt(car, speed);
    const value = power ? torque * speed * Math.PI / 30000 : torque;
    return (i ? 'L' : 'M') + i * 2 + ' ' + (96 - value * .12).toFixed(2);
  }).join(' ');
  el('powerLine').setAttribute('d', path(true));
  el('torqueLine').setAttribute('d', path(false));
  const shift = 320 * (car.shiftUpRPM - start) / (rpm - start);
  el('shiftMarker').setAttribute('d', 'M' + shift + ' 0v96');
  el('plotStart').textContent = format(start);
  el('plotEnd').textContent = format(rpm);
  el('specSheet').showModal();
}
