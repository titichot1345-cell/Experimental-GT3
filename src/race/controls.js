export function controls() {
  const held = new Map();
  const bindings = { ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  const buttons = [...document.querySelectorAll('[data-drive]')];
  function update() {
    const values = new Set(held.values());
    buttons.forEach(b => b.classList.toggle('pressed', values.has(b.dataset.drive)));
  }
  function release(key) {
    held.delete(key);
    update();
  }
  function reset() {
    held.clear();
    update();
  }
  for (const b of buttons) {
    b.onpointerdown = e => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      held.set(e.pointerId, b.dataset.drive);
      update();
    };
    b.onpointerup = b.onlostpointercapture = b.onpointercancel = e => release(e.pointerId);
    b.oncontextmenu = e => e.preventDefault();
  }
  addEventListener('keydown', e => {
    const action = bindings[e.code];
    if (document.querySelector('dialog[open]') || !action || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    held.set(e.code, action);
    update();
  });
  addEventListener('keyup', e => release(e.code));
  return {
    reset,
    read() {
      const values = new Set(held.values());
      const brake = Number(values.has('brake'));
      return { brake, throttle: brake ? 0 : Number(values.has('gas')),
        steer: Number(values.has('right')) - Number(values.has('left')) };
    }
  };
}
