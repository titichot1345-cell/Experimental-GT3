const status = document.querySelector('#status');
try {
  const [{ createRenderer, VIEWS }, { createPhysics }, { SURFACES }, inputs] = await Promise.all([
    import('./src/renderer/webgl.js'), import('./src/physics/engine.js'),
    import('./src/physics/assists.js'), import('./src/input/controls.js')
  ]);
  const renderer = createRenderer(document.querySelector('#track'));
  const physics = createPhysics();
  const controls = inputs.createControls(document.querySelector('#controls'), () => physics.reset());
  const selectedView = inputs.createViewSelector(document.querySelector('#camera'), VIEWS);
  inputs.bindBumpButtons(document.querySelector('#tyre-panel'), physics.bump);
  inputs.bindSetup(document.querySelector('#setup'), physics, SURFACES);
  const abs = document.querySelector('[data-setting="abs"]');
  const tc = document.querySelector('[data-setting="tc"]');
  const surface = document.querySelector('[data-setting="surface"]');
  const engagement = document.querySelector('#engagement');
  const transfer = document.querySelector('#transfer');
  const clutch = document.querySelector('[data-control="clutch"]');
  function showAid(button, enabled, cut) {
    const percent = Math.round(cut * 100);
    button.setAttribute('aria-pressed', String(enabled));
    button.classList.toggle('intervening', enabled && percent > 0);
    button.querySelector('span').textContent = !enabled ? 'Off' : percent ? percent + '%' : 'On';
  }
  const pitch = document.querySelector('#pitch');
  const roll = document.querySelector('#roll');
  const degrees = radians => (Math.round(radians * 18000 / Math.PI) / 100).toFixed(2) + '°';
  const speed = document.querySelector('#speed');
  const gear = document.querySelector('#gear');
  const rpm = document.querySelector('#rpm');
  const rows = Object.fromEntries([...document.querySelectorAll('[data-wheel]')].map(row =>
    [row.dataset.wheel, Object.fromEntries([...row.querySelectorAll('[data-field]')]
      .map(cell => [cell.dataset.field, cell]))]));
  let lastTelemetry = -Infinity;
  let previous = performance.now();
  function frame(now) {
    const input = controls.read();
    physics.advance(Math.max(0, (now - previous) / 1000), input);
    clutch.classList.toggle('held', input.clutch > 0);
    previous = now;
    const state = physics.state;
    renderer.draw(state, selectedView());
    speed.textContent = (state.speed * 3.6).toFixed(0);
    gear.textContent = state.gear;
    rpm.textContent = state.rpm.toFixed(0);
    if (now - lastTelemetry >= 100) {
      showAid(abs, state.setup.abs, state.aids.absCut);
      showAid(tc, state.setup.tc, state.aids.tcCut);
      const profile = state.setup.surface;
      surface.textContent = profile[0].toUpperCase() + profile.slice(1);
      surface.dataset.profile = profile;
      engagement.textContent = Math.round(state.powertrain.clutch * 100) + '%';
      transfer.textContent = Math.round(state.powertrain.transferTorque);
      pitch.textContent = degrees(state.suspension.pitch);
      roll.textContent = degrees(state.suspension.roll);
      for (const wheel of state.wheels) {
        const cells = rows[wheel.id];
        cells.load.textContent = wheel.normalLoad.toFixed(0);
        const mm = Math.round(wheel.compression * 1000);
        cells.travel.textContent = mm > 0 ? '+' + mm : mm;
        cells.travel.style.setProperty('--travel', Math.min(Math.abs(mm), 50) + '%');
        cells.travel.classList.toggle('rebound', mm < 0);
        cells.travel.parentElement.classList.toggle('cycling', wheel.padTime > 0);
        cells.slip.parentElement.classList.toggle('modulating', wheel.absCut > .005);
        cells.slip.textContent = (wheel.slipRatio * 100).toFixed(1);
        cells.angle.textContent = (wheel.slipAngle * 180 / Math.PI).toFixed(1);
        cells.grip.textContent = (wheel.utilization * 100).toFixed(0);
      }
      lastTelemetry = now;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  status.textContent = 'Powertrain lab · 120 Hz';
  status.classList.add('ready');
} catch (error) {
  status.textContent = 'Unable to start: ' + error.message;
}
