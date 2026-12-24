// Self-contained so the same renderer runs inside an AudioWorklet, in the
// file:// fallback, and in deterministic offline renders. No DOM or imports.
export function createMixer(rate, seed = 1931) {
  const tau = Math.PI * 2;
  const clamp = (x, limit = 1) => Math.max(0, Math.min(limit, x));
  const sat = x => x / (1 + Math.abs(x));
  const coeff = hz => 1 - Math.exp(-tau * hz / rate);
  const ms = seconds => Math.round(rate * seconds);
  function noise() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed / 2147483648;
  }
  // Band-pass with unity peak gain, used for pipe mouths and body panels.
  function band(hz, q) {
    const w = tau * hz / rate, alpha = Math.sin(w) / (2 * q);
    const b = alpha / (1 + alpha), a1 = 2 * Math.cos(w) / (1 + alpha), a2 = (alpha - 1) / (1 + alpha);
    let u = 0, v = 0;
    return x => {
      const y = b * x + u;
      u = a1 * y + v;
      v = a2 * y - b * x;
      return y;
    };
  }
  function low(hz) {
    const k = coeff(hz);
    let z = 0;
    return x => (z += (x - z) * k);
  }
  function pipe(seconds, decay, tone) {
    const line = new Float32Array(ms(seconds)), damp = low(tone);
    let i = 0;
    return x => {
      const y = line[i];
      line[i] = damp(x + decay * y);
      if (++i === line.length) i = 0;
      return y;
    };
  }
  const configs = {
    // Bank order in firing sequence, nominal header delays and resonances.
    v8: { order: [0, 1, 1, 0, 1, 0, 0, 1], length: .00391, bass: 102, bark: 425, air: 1550, spread: .13, ratio: .92 },
    flat6: { order: [0, 1, 0, 1, 0, 1], length: .00252, bass: 192, bark: 790, air: 2380, spread: .055, ratio: 1.155 },
    hybrid: { order: [0, 1, 0, 1, 0, 1], length: .00169, bass: 243, bark: 1170, air: 3040, spread: .036, ratio: 1.56 }
  };
  const slow = coeff(7), fast = coeff(33), release = Math.exp(-1 / (rate * .052));
  const hissFade = Math.exp(-1 / (rate * .17));
  function motor(name, detailed) {
    const spec = configs[name] || configs.v8, n = spec.order.length;
    const headL = pipe(spec.length, -.53, 4200), headR = pipe(spec.length * 1.09, -.47, 4150);
    const chamber = pipe(.68 * spec.length, -.39, 6500);
    const body = band(spec.bass, 1.03), bark = band(spec.bark, 1.95), rasp = band(spec.air, 1.1);
    const intake = band(spec.bark * 1.73, 2.55), cutoff = low(name === 'v8' ? 4600 : 6300);
    const manifold = band(185, 1.36), chest = band(86, .75), spit = band(970, .72), dc = low(31);
    const widths = Array.from(spec.order, () => 1 + noise() * spec.spread);
    const rise = coeff(3400), decay = Math.exp(-1 / (rate * (name === 'v8' ? .00064 : .00039)));
    let phase = 0, cylinder = 0, period = 1, l = 0, r = 0, lp = 0, rp = 0;
    let rpm = 1050, load = 0, torque = 0, pop = 0, shift = 0, blip = 0, flutter = 0;
    let wobble = 0, turbine = 0, boost = 0, dump = 0, gear = 0, cut = 0;
    let lastLoad = 0, lastGear = 0, ready = false;
    let target = {}, gain = 0, pan = 0, filter = 0;
    const voice = {
      left: 0, right: 0,
      set(next) {
        target = next;
        if (!ready) rpm = target.rpm;
        if (ready && target.gear !== lastGear) {
          shift = 1;
          if (target.gear < lastGear) blip = 1;
          else if (lastLoad > .25) pop = .65;
        }
        if (ready && lastLoad > .55 && next.load < .15 && rpm > 3300 && !target.cut) {
          pop = Math.max(pop, .54);
          dump = boost;
        }
        lastGear = target.gear;
        lastLoad = target.load;
        ready = true;
      },
      step() {
        if (!ready) return;
        gain += (target.gain - gain) * slow;
        if (gain < .0001 && !target.gain) { voice.left = voice.right = 0; return; }
        rpm += (target.rpm - rpm) * (target.gear > 1 ? fast : slow);
        load += (target.load - load) * fast;
        pan += (target.pan - pan) * fast;
        const rev = clamp(rpm / (target.redline || 7800), 1.22), idle = clamp(1.8 - rpm / 850);
        const crank = rpm * (target.redline ? 1 : spec.ratio) * (1 + wobble * (.003 + idle * .033) + blip * .115);
        phase += crank * n / (120 * rate);
        if (phase >= period) {
          phase -= period;
          wobble = .63 * wobble + .37 * noise();
          period = 1 + noise() * (.009 + idle * .036);
          const fire = !target.cut || (++cut % 6 < 3);
          torque = (.32 + .9 * load + .34 * blip) * (1 - shift * .75);
          const impulse = (fire ? 1 : .1) * widths[cylinder] * (1 + noise() * (.09 + .2 * idle)) *
            (.75 + torque) * (1 - .29 * rev);
          if (spec.order[cylinder]) r += impulse;
          else l += impulse;
          if (++cylinder === n) cylinder = 0;
          if (pop > .065 && noise() > .5) flutter = pop;
        }
        const air = noise();
        l *= decay;
        r *= decay;
        lp += (l - lp) * rise;
        rp += (r - rp) * rise;
        const a = lp + .83 * headL(lp), b = rp + .81 * headR(rp);
        const pressure = a + b, out = pressure - dc(pressure);
        const exhaust = out + .47 * chamber(out);
        const turbulence = air * (.012 + .047 * torque + .125 * pressure);
        const lowEnd = body(exhaust);
        const growl = bark(exhaust + .5 * turbulence);
        const high = rasp(exhaust + turbulence);
        const roar = intake(.44 * (a - b) + turbulence);
        const bankBeat = manifold(a - b);
        let sample = bankBeat * (name === 'v8' ? 1.32 : .36) + (name === 'v8' ? 2 : 1.2) * lowEnd + 1.1 * growl + .46 * out +
          (.6 + torque) * high + (.55 + torque) * roar;
        if (detailed) {
          gear += (rpm * (.28 + .021 * target.gear) / rate);
          if (gear > 1) gear -= 1;
          const howl = Math.sin(tau * gear + 1.5 * wobble) + .28 * Math.sin(tau * 2 * gear);
          sample += howl * (.007 + .019 * rev) * clamp(target.speed / 9) + .58 * chest(exhaust);
          if (name === 'hybrid') {
            boost += (rev * (.45 + load * .55) - boost) * .00017 * 48000 / rate;
            turbine += (1290 + 3640 * boost) / rate;
            if (turbine > 1) turbine -= 1;
            sample += .05 * boost * Math.sin(tau * turbine) + air * (.32 * dump + .04 * boost);
          }
        }
        sample += spit(air * (.4 * shift + flutter * 2.3)) + .5 * shift * air;
        sample = cutoff(sat(sample * 1.42)) * (.57 + .35 * load + .14 * rev);
        filter += (sample - filter) * target.brightness;
        shift *= 1 - 29 / rate;
        blip *= release;
        pop *= hissFade;
        dump *= hissFade;
        flutter *= 1 - 180 / rate;
        const stereo = detailed ? .052 * (a - b) : 0;
        voice.left = gain * (filter + stereo) * (1 - pan);
        voice.right = gain * (filter - stereo) * (1 + pan);
      }
    };
    return voice;
  }

  const chassis = band(69, 1.15), metal = band(1260, .95);
  const skidA = band(815, 14), skidB = band(1350, 18), grit = band(3600, 1.2);
  const airL = low(580), airR = low(680), road = band(176, .78);
  const earlyL = pipe(.0221, .27, 4700), earlyR = pipe(.0324, .29, 5000);
  const lateL = pipe(.0817, .43, 3400), lateR = pipe(.1059, .39, 3150);
  const wash = low(6), rough = low(115), dcL = low(26), dcR = low(26);
  const bank = [], recordings = [];
  const onboard = new Map();
  let factory;
  function setOnboard(pack, makeVoice) {
    onboard.set(pack.profile, pack);
    factory = makeVoice;
    bank.length = 0;
  }
  let frame, impact = 0, clonk = 0, squeal = 0, rubber = 0, rumble = 0, kerb = 0, gust = 0;
  let speed = 0, echo = 0, master = 0, lastContact = 0, lastGear = 0, gravel = 0;
  let trackGain = 0, motorGain = 0, rivalsGain = 0;
  // Optional mono recordings are aligned by nominal RPM. Crossfade neighbouring
  // anchors in log space and overlap the loop ends to avoid a discontinuity.
  function setSamples(samples) {
    recordings.length = 0;
    for (const s of samples) {
      recordings.push({ ...s, position: 0, overlap: Math.min(ms(.07), s.data.length >> 2), weight: 0, speed: 1 });
    }
  }
  function set(next) {
    frame = next;
    const self = frame.voices[0];
    if (frame.contacts !== lastContact) {
      impact = frame.impact;
      lastContact = frame.contacts;
    }
    if (lastGear && self.gear !== lastGear && !onboard.has(self.name)) clonk = .45;
    lastGear = self.gear;
    for (let i = 0; i < frame.voices.length; i++) {
      const info = frame.voices[i];
      if (!bank[i] || bank[i].name !== info.name) {
        const voice = onboard.has(info.name) ? factory(onboard.get(info.name), rate, i) : motor(info.name, !i);
        bank[i] = { name: info.name, voice };
      }
      bank[i].voice.set(info);
    }
    bank.length = frame.voices.length;
    let sum = 0;
    for (const s of recordings) {
      s.speed = clamp(self.rpm / s.rpm, 2);
      s.target = s.name === self.name && !onboard.has(self.name) ? clamp(1 - Math.abs(Math.log2(self.rpm / s.rpm)) / .61) : 0;
      sum += s.target * s.target;
    }
    for (const s of recordings) s.target /= Math.max(1, Math.sqrt(sum));
  }
  function render(left, right) {
    if (!frame || !bank.length) { left.fill(0); right.fill(0); return; }
    for (let i = 0; i < left.length; i++) {
      const car = frame.voices[0], n = noise(), m = noise();
      speed += (car.speed - speed) * slow;
      const velocity = clamp(speed / 75);
      gust += (velocity * velocity - gust) * slow;
      rubber += (frame.slip - rubber) * fast;
      rumble += (frame.kerb - rumble) * fast;
      gravel += (frame.gravel - gravel) * fast;
      echo += (frame.echo - echo) * slow;
      motorGain += (frame.engine - motorGain) * slow;
      rivalsGain += (frame.rivals - rivalsGain) * slow;
      trackGain += (frame.effects - trackGain) * slow;
      master += (frame.volume - master) * slow;
      let l = 0, r = 0;
      for (let k = 0; k < bank.length; k++) {
        const v = bank[k].voice;
        v.step();
        const g = k ? rivalsGain : motorGain;
        l += v.left * g;
        r += v.right * g;
      }
      let layer = 0, present = 0;
      for (let k = 0; k < recordings.length; k++) {
        const s = recordings[k];
        s.weight += (s.target - s.weight) * slow;
        if (s.weight < .0001) continue;
        const t = s.position | 0, x = s.position - t, wave = s.data;
        let y = wave[t] + x * (wave[t + 1] - wave[t]);
        const j = t - (wave.length - 1 - s.overlap);
        if (j >= 0) y += (wave[j] - y) * j / s.overlap;
        layer += y * s.weight;
        present += s.weight * s.weight;
        s.position += s.speed;
        if (s.position >= wave.length - 1) s.position -= wave.length - 1 - s.overlap;
      }
      const blend = layer * (.35 + .48 * car.load) * motorGain * car.gain;
      l += blend - bank[0].voice.left * motorGain * .65 * present;
      r += blend - bank[0].voice.right * motorGain * .65 * present;
      const air = wash(n);
      squeal += (795 + 134 * rubber + air * 1170 + rough(m) * 250) / rate;
      if (squeal > 1) squeal -= 1;
      const tyre = rubber * (.62 * skidA(n) + .43 * skidB(m) + .057 * Math.sin(tau * squeal));
      kerb += speed * 2.55 / rate;
      if (kerb > 1) kerb -= 1;
      const strike = rumble * (kerb < .21 ? .48 : -.12) * clamp(speed / 10);
      const debris = gravel * (n > .96 ? 1.5 * m : .18 * m);
      const hit = n * (clonk + impact * 1.65);
      const thump = chassis(hit * 4 + strike * 2 + debris) + metal(hit + debris) * .75;
      const floor = tyre + thump + .5 * strike + velocity * .42 * road(n) +
        grit(m) * (.036 * velocity + .09 * rubber + .2 * frame.grass);
      const wind = gust * .48 + frame.grass * .65;
      l += (floor + wind * airL(n) + .18 * debris) * trackGain;
      r += (floor + wind * airR(m) + .23 * debris) * trackGain;
      const eL = earlyL(l), eR = earlyR(r);
      const mixL = l + echo * (eR + .64 * lateL(eL));
      const mixR = r + echo * (eL + .64 * lateR(eR));
      impact *= release;
      clonk *= 1 - 98 / rate;
      // Symmetric soft knee with bounded output and DC rejection.
      const a = master * (mixL - dcL(mixL)) * .60, b = master * (mixR - dcR(mixR)) * .60;
      left[i] = .96 * a / Math.sqrt(1 + a * a);
      right[i] = .96 * b / Math.sqrt(1 + b * b);
    }
  }
  return { set, render, setSamples, setOnboard };
}
