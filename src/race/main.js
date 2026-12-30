import { showSpecs } from './specs.js';
import { COMPOUNDS } from '../physics/stint.js';
import { STEP } from '../physics/engine.js';
import { createRace } from './race.js';
import { lapCount } from './timing.js';
import { localPack, practicePack } from './assets.js';
import { createView, cameraModes } from './view.js';
import { soundFrame, profile } from '../audio/telemetry.js';
import { onboardPreview, previewLength, formulaPreview, formulaPreviewLength } from '../audio/onboard.js';
import { createSound } from '../audio/output.js';
import { createMonitor, createFrameLimiter } from './performance.js';
import { settings } from './settings.js';
import { controls } from './controls.js';

const el = id => document.getElementById(id);
let embedded = window.GT3_MODELS, dirty = true;
function fmt(seconds) {
  const ticks = Math.round(seconds * 100);
  return Math.floor(ticks / 6000) + ':' + ((ticks % 6000) / 100).toFixed(2).padStart(5, '0');
}
const titles = { 'Porsche-2024': 'Porsche 992 GT3 R • 2024', 'AMG-GT3': 'Mercedes-AMG GT3',
  'Porsche-992': 'Porsche 992 GT3 R', 'Formula-2020': 'Mercedes F1 • 2020' };
let pack, models, race, view, paintMap, selected = 0, assist = true, cameraMode = 0, sourceFiles, currentCircuit = 'club';
let cameraNoticeUntil=0;
let mode = 'loading', countdown = 0, last = 0, accumulator = 0;
const input = controls(() => mode === 'driving');

const sound = createSound(text => { el('audioStatus').textContent = text; });
const hasRecording = () => sound.hasBank(profile(models[0].title));
if (window.GT3_ONBOARD) {
  sound.install(window.GT3_ONBOARD);
  delete window.GT3_ONBOARD;
}
if (window.GT3_FORMULA) {
  sound.install(window.GT3_FORMULA);
  delete window.GT3_FORMULA;
}
const monitor = createMonitor(matchMedia('(pointer: coarse)').matches);
const limiter = createFrameLimiter();
const options = settings(changed => {
  race?.physics.configure({abs:options.abs,tc:options.tc});
  if (view && changed) {
    view.configure(monitor.configure(options.quality), sceneLight());
    setupLabel();
    dirty = true;
  }
}, sound);
const sceneLight = () => ((mode === 'garage' || mode === 'loading' ? options.weather : race?.physics.state.stint?.weather) === 'wet' ? 'overcast' : options.light);
const compoundName = c => c === 'wet' ? 'ยางฝน' : 'สลิค';
function setupLabel() {
  el('stintSetup').textContent = (options.weather === 'wet' ? 'พื้นเปียก' : 'พื้นแห้ง') + ' · ' +
    compoundName(options.compound === 'auto' ? (options.weather === 'wet' ? 'wet' : 'slick') : options.compound) +
    ' · ' + ({auto:'น้ำมันตามระยะ',light:'12 L',full:'เต็มถัง'}[options.fuel]);
}
function lockSetup(locked) {
  el('stintOptions').disabled = locked;
  el('stintHelp').textContent = locked ? 'กลับไปเลือกรถเพื่อเปลี่ยนการตั้งค่าก่อนเริ่มแข่ง' : 'เลือกก่อนเริ่มแข่ง • ไม่บังคับเข้าพิต';
}
let preview, solo = false, chosenLaps = 1;
try { chosenLaps = lapCount(Number(localStorage.getItem('gt3-laps'))); } catch { /* optional */ }
el('laps').value = chosenLaps;
el('laps').onchange = () => {
  chosenLaps = lapCount(Number(el('laps').value));
  try { localStorage.setItem('gt3-laps', chosenLaps); } catch { /* optional */ }
};
const lapStr = value => value === null ? '—' : fmt(value);

function resultTables() {
  const rows = el('classification'), history = el('lapHistory');
  rows.replaceChildren();
  history.replaceChildren();
  function row(container, columns, highlighted) {
    const tr = container.insertRow();
    tr.classList.toggle('highlighted', highlighted);
    columns.forEach(text => { tr.insertCell().textContent = text; });
  }
  race.standings().forEach((driver, place) => {
    const model = models[race.cars.indexOf(driver)];
    const label = titles[model.title] ?? model.title;
    row(rows, [(place + 1) + '. ' + label + (driver === race.player ? ' (คุณ)' : ''),
      driver.timing.laps.length + '/' + race.session.totalLaps,
      driver.finish === null ? 'ยังแข่งอยู่' : fmt(driver.finish)], driver === race.player);
  });
  const { best, laps } = race.player.timing;
  laps.forEach((lap, index) => row(history, [String(index + 1), ...lap.sectors.map(fmt),
    fmt(lap.time)], lap.time === best));
}
function stopPreview() {
  if (!preview) return;
  clearInterval(preview);
  preview = null;
  sound.stop();
  el('listen').setAttribute('aria-pressed', 'false');
  el('listen').querySelector('span').textContent = 'ลองเสียง';
  el('listening').hidden = true;
}
el('listen').onclick = () => {
  if (preview) return stopPreview();
  const recorded = hasRecording();
  const formula = profile(models[0].title) === 'hybrid';
  const makePreview = formula ? formulaPreview : onboardPreview;
  const duration = formula ? formulaPreviewLength : previewLength;
  const demo = createRace(pack.course, 1, models);
  const label = { v8: 'V8', flat6: 'FLAT 6', hybrid: 'V6 TURBO' }[profile(models[0].title)];
  el('listen').setAttribute('aria-pressed', 'true');
  el('listen').querySelector('span').textContent = 'หยุดเสียง';
  el('listening').hidden = false;
  sound.update(recorded ? makePreview(0, options.mix) : soundFrame(demo, pack, models, options.mix));
  sound.start(true);
  const origin = performance.now();
  preview = setInterval(() => {
    const t = (performance.now() - origin) / 1000;
    if (recorded) {
      if (t >= duration) return stopPreview();
      const frame = makePreview(t, options.mix);
      const { sourceRPM, pit, gear, load } = frame.voices[0];
      el('listening').textContent = (pit ? 'พิต' : 'G' + gear + (load ? ' • เร่ง' : ' • ผ่อน')) +
        '   /   ' + sourceRPM + ' RPM';
      sound.update(frame);
      return;
    }
    if (t >= 9) return stopPreview();
    while (demo.session.time < t) {
      const s = demo.session.time;
      demo.tick({ steer: 0, throttle: Number(s > .77 && s < 7.1), brake: Number(s > 7.35) });
    }
    const state = demo.physics.state;
    el('listening').textContent = label + '   /   ' + Math.round(state.rpm) + ' RPM   /   G' + state.gear;
    sound.update(soundFrame(demo, pack, models, options.mix));
  }, 1000 / 60);
};

function minimap(course) {
  const map = el('map'), ctx = map.getContext('2d');
  const xs = course.points.map(p => p[0]), zs = course.points.map(p => p[2]);
  const x = Math.min(...xs), z = Math.min(...zs);
  const scale = Math.min(262 / (Math.max(...xs) - x), 282 / (Math.max(...zs) - z));
  const point = (px, pz) => [19 + (px - x) * scale, 19 + (pz - z) * scale];
  const track = new Path2D();
  for (const [px, , pz] of course.points) track.lineTo(...point(px, pz));
  track.closePath();
  return () => {
    ctx.clearRect(0, 0, map.width, map.height);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#081322c0';
    ctx.stroke(track);
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'white';
    ctx.stroke(track);
    for (let i = race.cars.length - 1; i >= 0; i--) {
      const p = course.at(race.cars[i].distance, race.cars[i].offset);
      ctx.beginPath();
      ctx.arc(...point(p.x, p.z), i ? 8 : 12, 0, 2 * Math.PI);
      ctx.fillStyle = i ? '#ff6945' : '#dcff40';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#071324';
      ctx.stroke();
    }
  };
}

function selectCar(change, single = false) {
  stopPreview();
  dirty = true;
  selected = (selected + change + pack.fleet.length) % pack.fleet.length;
  models = pack.fleet.slice(selected).concat(pack.fleet.slice(0, selected));
  race = createRace(pack.course, single ? 1 : models.length, models, single ? 1 : chosenLaps);
  race.session.assist = assist;
  setupLabel();
  race.physics.configure({abs:options.abs,tc:options.tc});
  const count = 'CAR  0' + (selected + 1) + ' / 0' + models.length;
  el('counter').textContent = hasRecording() ? count + '   •   ONBOARD' : count;
  el('model').textContent = titles[models[0].title] ?? models[0].title;
  el('assist').setAttribute('aria-pressed', String(assist));
  const car = race.physics.car;
  el('specs').hidden = !car.curve;
  if (car.curve) el('specs').textContent = car.engine + '  ·  ' + car.powerKW + ' kW  ·  ' +
    car.mass.toLocaleString('en-US') + ' kg  ·  ' + car.ratios.length + ' เกียร์';
}
function garage() {
  mode = 'garage';
  lockSetup(false);
  view.configure(monitor.configure(options.quality), sceneLight());
  input.reset();
  el('overlay').hidden = el('hud').hidden = el('loading').hidden = true;
  el('garage').hidden = false;
  selectCar(0);
}
async function load(files, circuit = files ? 'imported' : 'club') {
  if(mode==='loading'&&pack) return;
  const priorMode=mode;
  mode='loading';
  el('garage').hidden=true;
  stopPreview();
  const began = performance.now();
  el('loading').hidden = false;
  try {
    const next = files ? await localPack(files,circuit) : practicePack(circuit);
    view?.dispose();
    pack = next;
    sourceFiles=files;
    currentCircuit=circuit;
    el('trackChoice').querySelector('[value="imported"]').hidden=!files;
    el('trackChoice').value=circuit;
    el('trackChoice').querySelector('[value="imported"]').textContent='Spa / สนามจากไฟล์';
    view = createView(el('world'), pack);
    view.configure(monitor.configure(options.quality, performance.now() - began), sceneLight());
    paintMap = minimap(pack.course);
    selected = 0;
    el('name').textContent = pack.title === 'Spa-1992-Mobile' ? 'Spa-Francorchamps' : pack.title;
    el('details').textContent = (pack.title === 'Spa-1992-Mobile' ? '1992  •  ' : '') +
      (pack.course.length / 1000).toFixed(circuit==='albert'?3:2) + ' กม.  /  ' + (circuit==='albert'?'14 โค้ง  /  ':'') + pack.fleet.length + ' คัน';
    el('prev').hidden = el('next').hidden = pack.fleet.length < 2;
    garage();
  } catch (error) {
    if (view) {
      mode=priorMode;
      el('garage').hidden=false;
      el('trackChoice').value=currentCircuit;
      el('loading').hidden = true;
      el('details').textContent = 'เปิดไฟล์ไม่ได้ • ' + error.message;
    } else {
      el('loading').textContent = 'เปิดเกมไม่ได้ กรุณาใช้เบราว์เซอร์ที่รองรับ WebGL 2 • ' + error.message;
    }
  }
}
function start(single) {
  view.resetCamera();
  solo = single;
  selectCar(0, single);
  race = createRace(pack.course, single ? 1 : models.length, models, single ? 1 : chosenLaps, options);
  race.session.assist = assist;
  race.physics.configure({abs:options.abs,tc:options.tc});
  lockSetup(true);
  el('sessionType').textContent = single ? 'GT3 / SOLO' : 'GT3 / ' + race.session.totalLaps + ' LAP';
  el('garage').hidden = el('overlay').hidden = true;
  el('hud').hidden = false;
  limiter.reset();
  el('metrics').textContent = '';
  countdown = 3;
  accumulator = 0;
  last = performance.now();
  mode = 'driving';
  view.configure(monitor.configure(options.quality), sceneLight());
  sound.update(soundFrame(race, pack, models, options.mix, cameraMode===1||cameraMode===4));
  sound.start(true);
}
function pause(finish = false) {
  if (mode !== 'driving') return;
  sound.stop();
  mode = finish ? 'finished' : 'paused';
  input.reset();
  el('overlay').hidden = false;
  el('resume').hidden = finish;
  el('raceResults').hidden = !finish;
  if (finish) resultTables();
  const result = solo ? 'จบรอบทดสอบ' : 'อันดับ ' + race.session.position + ' / ' + models.length;
  el('result').textContent = finish ? result : 'หยุดชั่วคราว';
  el('summary').textContent = finish ? 'เวลารวม  ' + fmt(race.player.finish) + '  •  รอบดีที่สุด  ' + lapStr(race.player.timing.best) :
    'ใช้ลูกศรหรือ WASD ขับรถ • C เปลี่ยนกล้อง • R คืนรถ • H เปิดหรือปิดตัวช่วย';
}
function resume() {
  if (mode !== 'paused') return;
  limiter.reset();
  monitor.resetSamples();
  el('metrics').textContent = '';
  last = performance.now();
  mode = 'driving';
  sound.update(soundFrame(race, pack, models, options.mix, cameraMode===1||cameraMode===4));
  sound.start();
  el('overlay').hidden = true;
}
function hud() {
  const s = race.physics.state;
  el('speed').textContent = Math.round(s.speed * 3.6);
  el('gear').textContent = s.gear;
  el('rpm').textContent = Math.round(s.rpm / 10) * 10 + ' RPM';
  const kinds=new Set(s.wheels.map(w=>w.surfaceKind));
  const labels={road:'แอสฟัลต์',kerb:'เคิร์บ',grass:'หญ้า',gravel:'กรวด'};
  el('gripStatus').textContent=[...kinds].map(k=>labels[k]??k).join(' / ')+
    (s.aids.tcCut>.07?' • TC':'')+(s.aids.absCut>.07?' • ABS':'');
  el('speedo').classList.toggle('shift', s.rpm >= race.physics.car.shiftUpRPM * .965);
  el('rev').style.transform = 'scaleX(' + Math.min(1, s.rpm / race.physics.car.redlineRPM) + ')';
  const { timing } = race.player, { totalLaps, time } = race.session;
  el('progress').value = Math.max(0, Math.min(1, race.player.distance / (pack.course.length * totalLaps)));
  const lap = Math.min(totalLaps, timing.laps.length + 1);
  const current = race.player.finish !== null ? timing.last : timing.lapStart === null ? null : time - timing.lapStart;
  el('lapLine').textContent = 'รอบ ' + lap + ' / ' + totalLaps +
    (race.player.finish !== null ? '  •  จบการแข่งขัน' : timing.lapStart === null ? '  •  รอผ่านสตาร์ต' : '  •  S' + Math.min(3, 1 + timing.sectors.length));
  el('lapClock').textContent = lapStr(current);
  el('bestLap').textContent = lapStr(timing.best);
  el('lastLap').hidden = timing.last === null;
  el('lastLap').textContent = timing.last === null ? '' : 'รอบก่อน ' + fmt(timing.last);
  el('rank').textContent = solo ? 'SOLO' : 'P' + race.session.position + ' / ' + models.length;
  el('clock').textContent = fmt(race.session.time);
  el('cameraMode').hidden=performance.now()>cameraNoticeUntil;
  el('notice').textContent = countdown > 0 ? Math.ceil(countdown) : race.session.time < .85 ? 'GO' :
    race.session.flash ? 'ชน' : s.longitudinalSpeed < -2 ? 'กดคืนรถ' : '';
  const stint = s.stint;
  if (stint) {
    el('stintWeather').textContent = stint.weather === 'wet' ? 'พื้นเปียก' : 'พื้นแห้ง';
    el('fuel').textContent = stint.litres.toFixed(1) + ' L';
    el('fuel').classList.toggle('lowFuel', stint.litres < 3);
    el('fuelLevel').value = stint.litres / stint.capacity;
    el('compoundLabel').textContent = compoundName(stint.compound) + ' • ยางคงเหลือ';
    const optimum = COMPOUNDS[stint.compound].optimum;
    for (let i=0;i<4;i++) {
      const cell = el('tyre'+s.wheels[i].id), tyre = stint.tyres[i];
      cell.querySelector('b').textContent = Math.round(tyre.temperature) + '°';
      cell.querySelector('span').textContent = Math.round((1-tyre.wear)*100) + '%';
      cell.dataset.heat = tyre.temperature < optimum-18 ? 'cold' : tyre.temperature > optimum+18 ? 'hot' : 'good';
    }
    if (stint.empty && countdown <= 0) el('notice').textContent = 'น้ำมันหมด';
  }
  paintMap();
}
function frame(now) {
  const elapsed = Math.max(0, (now - last) / 1000);
  const dt = Math.min(.16, elapsed);
  last = now;
  if (mode === 'garage' && dirty) {
    view.draw(race, models, true, cameraMode);
    dirty = false;
  }
  if (mode === 'driving') {
    if (countdown > 0) countdown -= elapsed;
    else {
      accumulator += dt;
      const command = input.read();
      while (accumulator >= STEP) {
        race.tick(command);
        accumulator -= STEP;
      }
    }
    sound.update(soundFrame(race, pack, models, options.mix, cameraMode===1||cameraMode===4));
    const renderElapsed = limiter.sample(now, options.fpsLimit);
    if (renderElapsed !== null || race.player.finish !== null) {
    const sample = monitor.sample(renderElapsed ?? 0, options.quality === 'auto', options.fpsLimit);
    if (sample?.resize) view.rescale(sample.scale);
    const info = view.draw(race, models, false, cameraMode);
    if (sample) {
      if (options.stats) {
        const heap = performance.memory?.usedJSHeapSize;
        el('metrics').textContent = [
          Math.round(sample.fps) + ' FPS   ' + sample.ms.toFixed(1) + ' ms',
          info.triangles.toLocaleString('en') + ' TRI   ' + info.calls + ' CALLS',
          info.width + '×' + info.height + '   ' + info.textures + ' TEX',
          'LOAD ' + (sample.loadTime / 1000).toFixed(2) + ' s' + (heap ? '  JS ' + Math.round(heap / 1048576) + ' MB' : '')
        ].join('\n');
      }
    }
    hud();
    }
    if (race.player.finish !== null) pause(true);
  }
  requestAnimationFrame(frame);
}
el('onboard').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  stopPreview();
  try {
    if (file.size > 12500000) throw new Error('ชุดเสียงมีขนาดใหญ่เกินไป');
    const raw = JSON.parse(await file.text());
    const count = sound.install(raw);
    el('bankStatus').textContent = (raw.profile === 'hybrid' ? 'F1 V6' : 'Flat-6') + ' • ' + count + ' คลิป';
    if (mode === 'garage') selectCar(0);
  } catch {
    el('bankStatus').textContent = 'เปิดชุดเสียงไม่สำเร็จ ตรวจไฟล์ .gt3audio';
  }
  e.target.value = '';
};
const bankLabels = ['flat6','hybrid'].filter(name=>sound.hasBank(name)).map(name=>name==='hybrid'?'F1 V6':'Flat-6');
if (bankLabels.length) el('bankStatus').textContent = bankLabels.join(' / ') + ' • ใช้เสียงบันทึกจริง';
el('files').onchange = async e => {
  const files = [...e.target.files];
  if (files.length) await load(files,'imported');
  e.target.value = '';
};
el('trackChoice').onchange=()=>load(sourceFiles,el('trackChoice').value);
el('specs').onclick = () => showSpecs(race.physics.car, el('model').textContent);
el('next').onclick = () => selectCar(1);
el('prev').onclick = () => selectCar(-1);
el('start').onclick = () => start(false);
el('retry').onclick = () => start(solo);
el('solo').onclick = () => {
  el('specSheet').close();
  start(true);
};
el('pause').onclick = () => pause();
el('resume').onclick = resume;
el('exit').onclick = garage;
el('view').onclick = () => {
  cameraMode=(cameraMode+1)%cameraModes.length;
  view.resetCamera();
  el('cameraMode').textContent=cameraModes[cameraMode].label;
  el('cameraMode').hidden=false;
  cameraNoticeUntil=performance.now()+1800;
};
el('recover').onclick = () => { race.recover(); view.resetCamera(); };
el('assist').onclick = () => {
  race.session.assist = assist = !assist;
  race.player.lane = race.player.offset;
  el('assist').setAttribute('aria-pressed', String(assist));
};
addEventListener('keydown', e => {
  if (e.repeat || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
  if (el('panel').open || el('specSheet').open) return;
  if (e.code === 'Escape') return mode === 'paused' ? resume() : pause();
  if (mode !== 'driving') return;
  const button = { KeyC: 'view', KeyR: 'recover', KeyH: 'assist' }[e.code];
  if (button) el(button).click();
});
addEventListener('blur', () => { stopPreview(); input.reset(); pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { stopPreview(); pause(); } });
addEventListener('resize', () => { dirty = true; });
if (embedded) {
  el('import').hidden = true;
  const files = embedded.map(str => ({
    arrayBuffer() {
      const binary = atob(str);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes.buffer;
    }
  }));
  load(files,'albert');
  embedded = null;
  delete window.GT3_MODELS;
} else load();
requestAnimationFrame(frame);
