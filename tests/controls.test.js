import test from 'node:test';
import assert from 'node:assert/strict';
import { createControls, createViewSelector } from '../src/input/controls.js';

class Element extends EventTarget {
  constructor(action) { super(); this.dataset = { control: action }; }
  setPointerCapture() {}
}
const neutral = { clutch: 0, throttle: 0, brake: 0, steer: 0 };
function fixture() {
  const setupWindow = new EventTarget(), setupDocument = new EventTarget();
  globalThis.window = setupWindow;
  globalThis.document = setupDocument;
  const buttons = Object.fromEntries(['throttle', 'brake', 'left', 'right', 'clutch'].map(action => [action, new Element(action)]));
  const reset = new Element('reset');
  const root = { querySelectorAll: () => Object.values(buttons), querySelector: () => reset };
  let count = 0;
  const controls = createControls(root, () => count++);
  function emit(target, name, attrs = {}) {
    const event = new Event(name, { cancelable: true });
    Object.assign(event, attrs);
    target.dispatchEvent(event);
    return event;
  }
  return { buttons, reset, controls, window: setupWindow, document: setupDocument, emit,
    resets: () => count, key: (code, repeat = false) => emit(setupWindow, 'keydown', { code, repeat }),
    keyup: code => emit(setupWindow, 'keyup', { code }) };
}
test('keyboard reset clears held commands and ignores auto-repeat until fresh press', () => {
  const f = fixture();
  f.key('KeyW'); f.key('KeyD');
  assert.deepEqual(f.controls.read(), { ...neutral, throttle: 1, steer: 1 });
  assert.equal(f.key('KeyR').defaultPrevented, true);
  assert.equal(f.resets(), 1);
  assert.deepEqual(f.controls.read(), neutral);
  f.key('KeyR', true); f.key('KeyW', true); f.key('KeyD', true);
  assert.equal(f.resets(), 1);
  assert.deepEqual(f.controls.read(), neutral);
  f.keyup('KeyW'); f.key('KeyW');
  assert.equal(f.controls.read().throttle, 1);
});
test('touch reset clears all simultaneous inputs', () => {
  const f = fixture();
  f.key('KeyW');
  f.emit(f.buttons.right, 'pointerdown', { pointerId: 2 });
  f.emit(f.buttons.brake, 'pointerdown', { pointerId: 3 });
  assert.deepEqual(f.controls.read(), { ...neutral, throttle: 1, brake: 1, steer: 1 });
  f.emit(f.reset, 'click');
  assert.equal(f.resets(), 1);
  assert.deepEqual(f.controls.read(), neutral);
});
test('simultaneous pointer release, cancellation and loss of capture clear independently', () => {
  const f = fixture();
  f.emit(f.buttons.throttle, 'pointerdown', { pointerId: 1 });
  f.emit(f.buttons.right, 'pointerdown', { pointerId: 2 });
  assert.deepEqual(f.controls.read(), { ...neutral, throttle: 1, steer: 1 });
  f.emit(f.buttons.throttle, 'pointercancel', { pointerId: 1 });
  assert.deepEqual(f.controls.read(), { ...neutral, steer: 1 });
  f.emit(f.buttons.right, 'lostpointercapture', { pointerId: 2 });
  assert.deepEqual(f.controls.read(), neutral);
  f.emit(f.buttons.left, 'pointerdown', { pointerId: 5 });
  f.emit(f.buttons.left, 'pointerup', { pointerId: 5 });
  assert.deepEqual(f.controls.read(), neutral);
});
test('focus loss and hidden document release active commands', () => {
  const f = fixture();
  f.key('ArrowUp');
  f.emit(f.buttons.left, 'pointerdown', { pointerId: 2 });
  f.emit(f.window, 'blur');
  assert.deepEqual(f.controls.read(), neutral);
  f.key('ArrowDown');
  f.document.hidden = true;
  f.emit(f.document, 'visibilitychange');
  assert.deepEqual(f.controls.read(), neutral);
});

test('camera click and key cycle views without changing driving inputs', () => {
  const f = fixture();
  const button = new Element();
  const view = createViewSelector(button, ['Right', 'Rear', 'Left']);
  f.key('KeyW');
  assert.equal(view(), 'Right');
  f.emit(button, 'click');
  assert.equal(view(), 'Rear');
  f.key('KeyC');
  assert.equal(view(), 'Left');
  f.key('KeyC', true);
  f.emit(f.window, 'keydown', { code: 'KeyC', ctrlKey: true });
  assert.equal(view(), 'Left');
  assert.equal(f.controls.read().throttle, 1);
  f.key('KeyR');
  assert.equal(view(), 'Left');
  assert.deepEqual(f.controls.read(), neutral);
  f.emit(button, 'click');
  assert.equal(view(), 'Right');
});

test('clutch follows keyboard and simultaneous touch, clearing on reset and focus loss', () => {
  const f = fixture();
  f.key('KeyX');
  f.key('KeyW');
  assert.deepEqual(f.controls.read(), { ...neutral, clutch: 1, throttle: 1 });
  f.key('KeyR');
  assert.deepEqual(f.controls.read(), neutral);
  f.emit(f.buttons.clutch, 'pointerdown', { pointerId: 6 });
  f.emit(f.buttons.throttle, 'pointerdown', { pointerId: 7 });
  assert.deepEqual(f.controls.read(), { ...neutral, clutch: 1, throttle: 1 });
  f.emit(f.buttons.clutch, 'pointercancel', { pointerId: 6 });
  assert.deepEqual(f.controls.read(), { ...neutral, throttle: 1 });
  f.key('KeyX');
  f.emit(f.window, 'blur');
  assert.deepEqual(f.controls.read(), neutral);
});
