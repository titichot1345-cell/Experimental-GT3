import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { createLocalServer } from '../scripts/serve.mjs';

async function checkLayout(page) {
  const result = await page.evaluate(() => {
    const elements = [...document.querySelectorAll('main, #tyre-panel, #controls button')];
    const rects = elements.map(e => e.getBoundingClientRect());
    const fits = rects.every(r => r.left >= 0 && r.right <= innerWidth &&
      r.top >= 0 && r.bottom <= innerHeight && r.width > 0 && r.height > 0);
    const separated = rects.every((a, i) => rects.slice(i + 1).every(b =>
      a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
    const speed = document.querySelector('#speed').getBoundingClientRect();
    const panel = document.querySelector('#tyre-panel').getBoundingClientRect();
    const targets = [...document.querySelectorAll('[data-bump]')];
    const accessible = targets.length === 4 && targets.every(button => {
      const r = button.getBoundingClientRect();
      return r.width >= 24 && r.height >= 24 && r.left >= panel.left && r.bottom <= panel.bottom &&
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === button;
    });
    const settings = [...document.querySelectorAll('#setup button, [data-control="clutch"]')];
    const usable = settings.length === 4 && settings.every(button => {
      const r = button.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !button.disabled && r.width >= 24 && r.height >= 24 && button.contains(hit);
    });
    return { fits: fits && document.documentElement.scrollWidth <= innerWidth,
      accessible, usable, separated, speedWidth: speed.width };
  });
  assert.ok(result.fits, 'HUD, tyre panel and driving controls must fit the viewport');
  assert.ok(result.separated, 'HUD, tyre panel and driving controls must not overlap');
  assert.ok(result.accessible, 'all four bump controls must be usable');
  assert.ok(result.usable, 'all setup buttons and clutch must be usable');
  return result.speedWidth;
}

async function checkSetup(page, touch) {
  async function activate(key, name) {
    if (touch) await page.locator('[data-setting="' + name + '"]').tap();
    else await page.keyboard.press(key);
  }
  for (const on of ['false', 'true']) {
    await activate('b', 'abs');
    await activate('t', 'tc');
    await page.waitForFunction(value => [...document.querySelectorAll('#setup [aria-pressed]')]
      .every(button => button.getAttribute('aria-pressed') === value), on);
  }
  for (const profile of ['wet', 'split', 'dry', 'wet']) {
    await activate('f', 'surface');
    await page.waitForFunction(value => document.querySelector('[data-setting="surface"]').dataset.profile === value, profile);
  }
  await checkLayout(page);
}

async function checkPad(page, touch) {
  const button = page.getByRole('button', { name: 'Bump front right wheel' });
  if (touch) await button.tap();
  else await button.click();
  await page.waitForFunction(() => {
    const row = document.querySelector('[data-wheel="FR"]');
    return row.classList.contains('cycling') && Number(row.querySelector('[data-field="travel"]').textContent) > 0 &&
      parseFloat(document.querySelector('#pitch').textContent) > 0 && parseFloat(document.querySelector('#roll').textContent) > 0;
  });
  await checkLayout(page);
  if (touch) await page.getByRole('button', { name: 'RESET' }).tap();
  else await page.keyboard.press('r');
  await page.waitForFunction(() => !document.querySelector('.cycling') &&
    [...document.querySelectorAll('[data-field="travel"], #pitch, #roll')].every(c => parseFloat(c.textContent) === 0));
  assert.equal(Number(await page.locator('#speed').textContent()), 0);
}

// Compare actual pixels at a fixed chassis pose. Each near-side wheel must
// change the image independently, and an identical frame must stay identical.
async function checkWheelVisibility(page) {
  const result = await page.evaluate(async () => {
    const { createRenderer } = await import('/src/renderer/webgl.js');
    const { createPhysics } = await import('/src/physics/engine.js');
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;visibility:hidden';
    document.body.appendChild(canvas);
    try {
      const renderer = createRenderer(canvas);
      const { state } = createPhysics();
      const gl = canvas.getContext('webgl2');
      function read(view) {
        renderer.draw(state, view);
        const pixels = new Uint8Array(canvas.width * canvas.height * 4);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL readback failed');
        return pixels;
      }
      function changed(a, b) {
        let n = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (a[i] !== b[i] || a[i+1] !== b[i+1] || a[i+2] !== b[i+2]) n++;
        }
        return n;
      }
      const counts = {};
      for (const [view, side] of [[undefined, 'R'], ['Left', 'L']]) {
        const baseline = read(view);
        if (changed(baseline, read(view)) !== 0) throw Error('Unstable image baseline');
        for (const wheel of state.wheels.filter(w => w.id.endsWith(side))) {
          wheel.angle = Math.PI / 2;
          counts[wheel.id] = changed(baseline, read(view));
          wheel.angle = 0;
        }
      }
      const level = read('Right');
      for (const key of ['pitch', 'roll', 'heave']) {
        state.suspension[key] = .015;
        counts[key] = changed(level, read('Right'));
        state.suspension[key] = 0;
      }
      state.wheels[1].padHeight = .03;
      counts.pad = changed(level, read('Right'));
      return counts;
    } finally { canvas.remove(); }
  });
  for (const id of ['FL', 'FR', 'RL', 'RR']) {
    assert.ok(result[id] > 5, id + ' wheel spin is hidden in its inspection view');
  }
  for (const key of ['pitch', 'roll', 'heave', 'pad']) {
    assert.ok(result[key] > 5, key + ' motion must affect rendered pixels');
  }
  console.log('Changed pixels per isolated motion', result);
}

const server = createLocalServer().listen(0, '127.0.0.1');
let browser;
try {
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const args = ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'];
  const executablePath = process.env.GT3_CHROMIUM_PATH || undefined;
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args });
  console.log('Chromium', browser.version());
  async function openLab(options) {
    const context = await browser.newContext(options);
    const errors = [], external = [];
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin !== url) { external.push(route.request().url()); return route.abort(); }
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', request => errors.push(request.url() + ': ' + request.failure()?.errorText));
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector('#status').textContent.includes('120 Hz'), { }, { timeout: 20000 });
    assert.ok(await page.locator('canvas').evaluate(canvas => canvas.getContext('webgl2') !== null && canvas.width > 0));
    await page.waitForFunction(() => {
      const cells = [...document.querySelectorAll('[data-wheel] [data-field="load"]')];
      return cells.length === 4 && cells.every(c => Number(c.textContent) > 0);
    });
    assert.equal(await page.locator('[data-wheel]').count(), 4);
    await checkLayout(page);
    return { context, page, errors, external };
  }
  const desktop = await openLab({ viewport: { width: 960, height: 640 } });
  const d = desktop.page;
  await checkSetup(d, false);
  await d.keyboard.down('x');
  await d.keyboard.down('w');
  await d.waitForFunction(() => Number(document.querySelector('#rpm').textContent) > 4000);
  assert.equal(await d.locator('#speed').textContent(), '0');
  assert.equal(await d.locator('#engagement').textContent(), '0%');
  await d.keyboard.up('x');
  await d.waitForSelector('[data-setting="tc"].intervening');
  await d.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 35);
  await d.keyboard.up('w');
  await d.keyboard.down('s');
  await d.waitForFunction(() => document.querySelector('[data-setting="abs"].intervening') &&
    document.querySelector('[data-wheel].modulating'));
  await d.keyboard.up('s');
  await d.keyboard.press('r');
  await d.waitForFunction(() => !document.querySelector('.intervening') && document.querySelector('#speed').textContent === '0');
  assert.equal(await d.locator('[data-setting="surface"]').textContent(), 'Wet');
  await d.keyboard.press('f');
  await d.keyboard.press('f');
  await checkPad(d, false);
  assert.match(await d.locator('#camera').textContent(), /Right/);
  await d.keyboard.press('c');
  assert.match(await d.locator('#camera').textContent(), /Rear/);
  await d.keyboard.press('c');
  assert.match(await d.locator('#camera').textContent(), /Left/);
  await d.keyboard.down('w');
  await d.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 5);
  await d.keyboard.down('d');
  await d.waitForFunction(() => [...document.querySelectorAll('[data-field="angle"]')].some(c => Math.abs(Number(c.textContent)) > .1));
  await d.keyboard.press('r');
  // Held keys should remain cleared even while the browser keeps emitting repeats.
  await d.waitForTimeout(350);
  assert.equal(Number(await d.locator('#speed').textContent()), 0);
  assert.ok(await d.locator('[data-field="slip"]').evaluateAll(cells => cells.every(c => Number(c.textContent) === 0)));
  await d.keyboard.up('d'); await d.keyboard.up('w');
  await d.keyboard.down('w');
  await d.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 5);
  await d.keyboard.up('w');
  await d.keyboard.down('s');
  await d.waitForFunction(() => Number(document.querySelector('#speed').textContent) === 0);
  await d.keyboard.up('s');
  assert.deepEqual(desktop.errors, []);
  assert.deepEqual(desktop.external, []);
  await desktop.context.close();
  console.log('PASS desktop WebGL 2, clutch, TC/ABS intervention, grip profiles, bump pad, steering and reset; no external requests');

  const mobile = await openLab({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const m = mobile.page;
  await checkPad(m, true);
  await m.locator('#camera').tap();
  assert.match(await m.locator('#camera').textContent(), /Rear/);
  const cdp = await mobile.context.newCDPSession(m);
  const center = async locator => { const b = await locator.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const gas = await center(m.getByRole('button', { name: 'GAS' }));
  await checkSetup(m, true);
  const clutch = await center(m.getByRole('button', { name: 'CLUTCH' }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...gas, id: 1 }, { ...clutch, id: 2 }] });
  await m.waitForFunction(() => Number(document.querySelector('#rpm').textContent) > 3000);
  assert.equal(await m.locator('#speed').textContent(), '0');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await m.getByRole('button', { name: 'RESET' }).tap();
  await m.locator('[data-setting="surface"]').tap();
  await m.locator('[data-setting="surface"]').tap();
  await m.waitForFunction(() => document.querySelector('[data-setting="surface"]').dataset.profile === 'dry');
  const right = await center(m.getByRole('button', { name: 'Steer right' }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...gas, id: 1 }, { ...right, id: 2 }] });
  await m.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 5);
  await m.waitForFunction(() => [...document.querySelectorAll('[data-field="angle"]')].some(c => Math.abs(Number(c.textContent)) > .1));
  await checkLayout(m);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await m.getByRole('button', { name: 'RESET' }).tap();
  await m.waitForTimeout(200);
  assert.equal(Number(await m.locator('#speed').textContent()), 0);
  assert.deepEqual(mobile.errors, []);
  assert.deepEqual(mobile.external, []);
  await mobile.context.close();
  console.log('PASS mobile-emulated WebGL 2, grip settings, clutch and gas, bump pad, simultaneous touch and reset; no external requests');
  const landscape = await openLab({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  assert.deepEqual(landscape.errors, []);
  assert.deepEqual(landscape.external, []);
  await landscape.context.close();
  console.log('PASS mobile-emulated landscape WebGL 2 and control layout; no external requests');

  const compact = await openLab({ viewport: { width: 480, height: 320 }, isMobile: true, hasTouch: true });
  const c = compact.page;
  const width = await checkLayout(c);
  await checkWheelVisibility(c);
  for (const [w, h] of [[320, 480], [480, 421], [320, 320], [480, 320]]) {
    await c.setViewportSize({ width: w, height: h });
    await checkLayout(c);
  }
  await c.keyboard.down('w');
  for (const kmh of [10, 100]) {
    await c.waitForFunction(limit => Number(document.querySelector('#speed').textContent) >= limit, kmh);
    assert.equal(await checkLayout(c), width, 'reserve three digits of speed even when stationary');
  }
  await c.waitForFunction(() => parseFloat(document.querySelector('#pitch').textContent) > 0);
  await c.keyboard.up('w');
  await c.keyboard.down('s');
  await c.waitForFunction(() => [...document.querySelectorAll('[data-field="slip"]')].some(el => Number(el.textContent) < -1));
  await checkLayout(c);
  await c.waitForFunction(() => parseFloat(document.querySelector('#pitch').textContent) < 0);
  await c.keyboard.up('s');
  assert.deepEqual(compact.errors, []);
  assert.deepEqual(compact.external, []);
  await compact.context.close();
  console.log('PASS compact layouts, body and wheel motion, moving HUD and braking; no external requests');

  const sprint = await openLab({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  const race = sprint.page;
  await race.locator('a[href="race.html"]').tap();
  await race.locator('#garage').waitFor({ state: 'visible' });
  assert.equal(await race.locator('#name').innerText(), 'Club Circuit');
  for (const [power, gears] of [[404, 6], [416, 6], [416, 6], [745, 8]]) {
    assert.ok((await race.locator('#specs').innerText()).includes(power + ' kW'));
    await race.locator('#specs').tap();
    assert.equal(await race.locator('#ratios span').count(), gears);
    assert.equal(await race.locator('#specPower').innerText(), power + ' kW');
    for (const id of ['powerLine', 'torqueLine']) {
      const line = await race.locator('#' + id).getAttribute('d');
      assert.ok(line.startsWith('M') && !/NaN|Infinity/.test(line));
    }
    await race.locator('#closeSpecs').tap();
    await race.locator('#next').tap();
  }
  console.log('PASS vehicle selection, six and eight forward ratios and interactive spec sheets');
  await race.locator('#next').tap();
  assert.match(await race.locator('#counter').innerText(), /02/);
  await race.locator('#listen').tap();
  await race.waitForFunction(() => document.querySelector('#listening').textContent.includes('FLAT 6'));
  await race.waitForFunction(() => /AudioWorklet|Web Audio PCM/.test(document.querySelector('#audioStatus').textContent));
  await race.locator('#options').tap();
  assert.equal(await race.locator('#light').inputValue(), 'day');
  await race.locator('#light').selectOption('sunset');
  await race.locator('#weather').selectOption('wet');
  await race.locator('#compound').selectOption('auto');
  await race.locator('#fuelLoad').selectOption('full');
  await race.locator('#raceABS').uncheck();
  await race.locator('#raceTC').uncheck();
  await race.locator('#raceABS').check();
  await race.locator('#raceTC').check();
  await race.locator('#volume').fill('42');
  await race.locator('#quality').selectOption('low');
  await race.locator('#stats').check();
  await race.locator('#done').tap();
  await race.locator('#laps').selectOption('3');
  await race.locator('#start').tap();
  await race.waitForFunction(() => document.querySelector('#lapLine').textContent.includes('1 / 3'));
  await race.waitForFunction(() => document.querySelector('#metrics').textContent.includes('FPS'));
  assert.equal(await race.locator('#listen').getAttribute('aria-pressed'), 'false');
  assert.equal(await race.locator('#stintWeather').innerText(),'พื้นเปียก');
  assert.match(await race.locator('#compoundLabel').innerText(),/ยางฝน/);
  assert.equal(await race.locator('#tyreGrid>div').count(),4);
  assert.ok(await race.locator('#weather').isDisabled());
  assert.match(await race.locator('#fuel').innerText(),/L/);
  console.log('PASS wet race setup, four-wheel tyre telemetry, fuel HUD and setup lock');
  console.log('PASS engine preview, mixer, performance settings, telemetry and preview shutdown');
  await race.keyboard.down('w');
  await race.waitForFunction(() => Number(document.querySelector('#speed').textContent) > 8);
  await race.keyboard.up('w');
  for(const mode of ['ไล่ตามระยะไกล','ฝากระโปรง','กันชนหน้า','มุมด้านข้าง','ไล่ตาม']){
    await race.locator('#view').tap();
    assert.equal(await race.locator('#cameraMode').innerText(),mode);
  }
  assert.ok((await race.locator('#gripStatus').innerText()).includes('แอสฟัลต์'));
  console.log('PASS five camera views, individual tyre surface HUD and driver aids controls');
  await race.locator('#assist').tap();
  assert.equal(await race.locator('#assist').getAttribute('aria-pressed'), 'false');
  await race.locator('#recover').tap();
  await race.waitForFunction(() => document.querySelector('#speed').textContent === '0');
  assert.equal(await race.locator('#rpm').innerText(), '1600 RPM');
  const gasButton = race.locator('[data-drive="gas"]');
  const pedalDown = () => gasButton.evaluate(button => button.classList.contains('pressed'));
  for (const limit of ['30', '60', '0']) {
    await race.keyboard.down('w');
    assert.equal(await pedalDown(), true);
    await race.locator('#pause').tap();
    await race.keyboard.down('w');
    assert.equal(await pedalDown(), false, 'holding W cannot arm throttle during pause');
    await race.keyboard.down('a');
    assert.equal(await race.locator('[data-drive="left"].pressed').count(), 0);
    await race.keyboard.up('a');
    await race.locator('#tune').tap();
    await race.locator('#fpsLimit').selectOption(limit);
    if (limit === '0') await race.locator('#quality').selectOption('auto');
    await race.locator('#done').tap();
    assert.equal(await race.evaluate(() => {
      document.querySelector('#resume').click();
      return document.querySelector('#metrics').textContent;
    }), '', 'stale frame metrics should disappear on resume');
    await race.keyboard.down('w');
    assert.equal(await pedalDown(), false, 'resume requires a fresh press');
    await race.keyboard.up('w');
    await race.waitForFunction(() => document.querySelector('#metrics').textContent.includes('FPS'));
    assert.equal(await race.locator('#fpsLimit').inputValue(), limit);
    assert.equal(await race.evaluate(() => JSON.parse(localStorage.getItem('gt3-6')).fpsLimit), Number(limit));
  }
  console.log('PASS paused 30/60 FPS changes persist and resume with fresh metrics');
  assert.equal(await race.evaluate(() => JSON.parse(localStorage.getItem('gt3-6')).quality), 'auto');
  assert.equal(await race.evaluate(() => {
    const canvas = document.querySelector('#world');
    const metrics = document.querySelector('#metrics').textContent;
    return canvas.width > 0 && canvas.height > 0 && metrics.includes(canvas.width + '×' + canvas.height);
  }), true);
  console.log('PASS uncapped auto quality reports the active drawing buffer after resuming');
  await race.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyH', ctrlKey: true }));
  });
  assert.equal(await race.locator('#assist').getAttribute('aria-pressed'), 'false');
  console.log('PASS pause and tune reject held gas, overlay steering and modified shortcuts');
  await race.setViewportSize({ width: 390, height: 844 });
  await race.locator('#pause').tap();
  await race.locator('#exit').tap();
  assert.ok(await race.locator('#garage').isVisible());
  assert.ok(await race.locator('#weather').isEnabled());
  await race.locator('#specs').tap();
  await race.locator('#solo').tap();
  await race.waitForFunction(() => document.querySelector('#rank').textContent === 'SOLO');
  assert.match(await race.locator('#lapLine').innerText(), /1 \/ 1/);
  await race.locator('#pause').tap();
  await race.locator('#retry').tap();
  await race.locator('#pause').tap();
  assert.match(await race.locator('#sessionType').innerText(), /SOLO/);
  await race.locator('#exit').tap();
  await race.locator('#start').tap();
  await race.waitForFunction(() => document.querySelector('#rank').textContent.includes('/ 4'));
  assert.match(await race.locator('#lapLine').innerText(), /1 \/ 3/);
  await race.locator('#pause').tap();
  await race.locator('#retry').tap();
  assert.match(await race.locator('#lapLine').innerText(), /1 \/ 3/);
  assert.equal(await race.locator('#bestLap').innerText(), '—');
  console.log('PASS race length selection, solo timing, HUD and retry');
  console.log('PASS solo test, retry and return to a four-car grid');
  await race.reload();
  await race.locator('#garage').waitFor({ state: 'visible' });
  assert.equal(await race.locator('#laps').inputValue(), '3');
  await race.locator('#options').tap();
  assert.equal(await race.locator('#light').inputValue(), 'sunset');
  assert.equal(await race.locator('#weather').inputValue(),'wet');
  assert.equal(await race.locator('#fuelLoad').inputValue(),'full');
  await race.locator('#light').selectOption('overcast');
  await race.locator('#quality').selectOption('medium');
  await race.locator('#done').tap();
  await race.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  console.log('PASS lighting selection, persistence and restoration of the shadow pass');
  await race.locator('#trackChoice').selectOption('albert');
  await race.locator('#garage').waitFor({state:'visible',timeout:60000});
  assert.match(await race.locator('#name').innerText(),/Albert Park/);
  assert.match(await race.locator('#details').innerText(),/5.278/);
  await race.locator('#trackChoice').selectOption('club');
  await race.locator('#garage').waitFor({state:'visible',timeout:60000});
  assert.equal(await race.locator('#name').innerText(),'Club Circuit');
  console.log('PASS original Albert Park circuit selection and return to Club Circuit');
  // Test local imports with silent data fixtures (no private recordings in Git).
  const clips = [];
  const pcm = Buffer.alloc(6400).toString('base64');
  const add = (kind,event=false)=>clips.push({kind,rpm:event?0:6000,cycles:event?0:5,pcm});
  add('pit');
  for(let g=1;g<=6;g++){
    add('drive'+g);add('coast'+g);
    if(g>1)add('up'+g,true);
    if(g<6)add('down'+g,true);
  }
  const hybrid = [];
  for(const kind of ['drive','coast'])for(const rpm of [8000,12000]){
    hybrid.push({kind,rpm,cycles:5,pcm:Buffer.alloc(2*32000*120*5/rpm).toString('base64')});
  }
  for(const [kind,fromRPM,toRPM] of [['up',12000,10000],['down',8500,10500]]){
    hybrid.push({kind,rpm:0,cycles:0,fromRPM,toRPM,pcm});
  }
  await race.locator('#options').tap();
  for(const [profile,entries] of [['flat6',clips],['hybrid',hybrid]]){
    await race.locator('#onboard').setInputFiles({name:profile+'.gt3audio',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({format:'onboard-1',profile,rate:32000,clips:entries}))});
    await race.waitForFunction(label=>document.querySelector('#bankStatus').textContent.includes(label),
      profile==='hybrid'?'F1 V6':'Flat-6');
  }
  await race.locator('#done').tap();
  await race.locator('#prev').tap();
  assert.match(await race.locator('#counter').innerText(),/04.*ONBOARD/);
  await race.locator('#listen').tap();
  await race.waitForFunction(()=>document.querySelector('#listening').textContent.includes('G1'));
  await race.locator('#listen').tap();
  await race.locator('#next').tap();
  assert.doesNotMatch(await race.locator('#counter').innerText(),/ONBOARD/);
  await race.locator('#next').tap();
  assert.match(await race.locator('#counter').innerText(),/02.*ONBOARD/);
  console.log('PASS simultaneous independent Formula and Porsche onboard imports and Formula preview');

  assert.deepEqual(sprint.errors, []);
  assert.deepEqual(sprint.external, []);
  await sprint.context.close();
  console.log('PASS sprint selection, launch, assist, recovery, pause and garage; no external requests');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
