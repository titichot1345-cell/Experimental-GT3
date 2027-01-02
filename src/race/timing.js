// Race clocks are advanced only by the fixed simulation step. The grid
// launch contributes to total race time but starts no flying lap.
export const lapOptions = Object.freeze([1, 3, 5]);
export function lapCount(value) {
  return lapOptions.includes(value) ? value : 1;
}

export function newTiming() {
  return { nextGate: 0, lapStart: null, sectorStart: null, sectors: [], laps: [],
    best: null, last: null };
}

export function recordCrossings(car, from, endTime, length, total, step = 0) {
  const t = car.timing;
  if (car.finish !== null || car.distance <= from) return;
  while (t.nextGate <= total * 3) {
    const gate = (t.nextGate / 3) * length;
    if (from >= gate || car.distance < gate) break;
    const fraction = (gate - from) / (car.distance - from);
    const time = endTime - (1 - fraction) * step;
    if (t.nextGate === 0) {
      t.lapStart = t.sectorStart = time;
    } else {
      t.sectors.push(time - t.sectorStart);
      t.sectorStart = time;
      if (t.nextGate % 3 === 0) {
        const lap = { time: time - t.lapStart, sectors: t.sectors };
        t.laps.push(lap);
        t.last = lap.time;
        t.best = t.best === null ? lap.time : Math.min(t.best, lap.time);
        t.lapStart = time;
        t.sectors = [];
        if (t.laps.length === total) {
          car.finish = time;
          car.finishDistance = car.distance;
        }
      }
    }
    t.nextGate++;
  }
}

export function orderedCars(cars) {
  return [...cars].sort((a, b) => {
    if (a.finish !== null && b.finish !== null) return a.finish - b.finish ||
      (b.finishDistance ?? 0) - (a.finishDistance ?? 0);
    if (a.finish !== null) return -1;
    if (b.finish !== null) return 1;
    return b.distance - a.distance;
  });
}

// Physical contact and following need loop-relative distances. Timing and
// classification always use the original unwrapped distances.
export function trackGap(distance, reference, length) {
  const delta = distance - reference;
  return delta - Math.round(delta / length) * length;
}
