export function createControls(root, onReset) {
  const keys = new Set();
  const pointers = new Map();
  const keyMap = { KeyX: 'clutch', ArrowUp: 'throttle', KeyW: 'throttle', ArrowDown: 'brake',
    KeyS: 'brake', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  const clear = () => { keys.clear(); pointers.clear(); };
  const reset = () => { clear(); onReset(); };
  window.addEventListener('keydown', event => {
    if (keyMap[event.code]) {
      event.preventDefault();
      // Ignore auto-repeat: after reset or focus loss a fresh press is required.
      if (!event.repeat) keys.add(event.code);
    }
    if (event.code === 'KeyR') {
      event.preventDefault();
      if (!event.repeat) reset();
    }
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
  for (const button of root.querySelectorAll('[data-control]')) {
    const action = button.dataset.control;
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, action);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(name, event => pointers.delete(event.pointerId));
    }
  }
  root.querySelector('[data-reset]').addEventListener('click', reset);
  function active(action) {
    return [...keys].some(key => keyMap[key] === action) || [...pointers.values()].includes(action);
  }
  return { read: () => ({ throttle: Number(active('throttle')), brake: Number(active('brake')),
    steer: Number(active('right')) - Number(active('left')), clutch: Number(active('clutch')) }) };
}

// Camera selection is independent of driving inputs and survives a car reset.
export function createViewSelector(button, views) {
  let index = 0;
  const show = () => { button.textContent = 'View · ' + views[index]; };
  function cycle() {
    index = (index + 1) % views.length;
    show();
  }
  show();
  button.disabled = false;
  button.addEventListener('click', cycle);
  window.addEventListener('keydown', event => {
    if (event.code === 'KeyC' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) cycle();
  });
  return () => views[index];
}

// One click starts a timed pad cycle. No held key or pointer state is needed.
export function bindBumpButtons(root, bump) {
  for (const button of root.querySelectorAll('[data-bump]')) {
    button.disabled = false;
    button.addEventListener('click', () => bump(button.dataset.bump));
  }
}

// Lab settings stay selected across a vehicle reset.
export function bindSetup(root, physics, surfaces) {
  const buttons = [...root.querySelectorAll('[data-setting]')];
  const keys = new Map([['KeyB', 'abs'], ['KeyT', 'tc'], ['KeyF', 'surface']]);
  function change(key) {
    const setup = physics.state.setup;
    const value = key === 'surface' ? surfaces[(surfaces.indexOf(setup.surface) + 1) % surfaces.length] : !setup[key];
    physics.configure({ [key]: value });
  }
  for (const button of buttons) {
    button.addEventListener('click', () => change(button.dataset.setting));
    button.disabled = false;
  }
  window.addEventListener('keydown', event => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (keys.has(event.code)) change(keys.get(event.code));
  });
}
