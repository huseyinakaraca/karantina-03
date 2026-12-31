import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Input } from './Input';

type Listener = (e: Record<string, unknown>) => void;

function createMockEnv() {
  const winListeners = new Map<string, Listener[]>();
  const docListeners = new Map<string, Listener[]>();
  const el = {
    requestPointerLock: () => undefined,
  } as unknown as HTMLElement;

  const docObj = {
    pointerLockElement: null as HTMLElement | null,
    hidden: false,
    addEventListener: (type: string, fn: Listener) => {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    exitPointerLock: () => {
      docObj.pointerLockElement = null;
    },
  };

  const winObj = {
    addEventListener: (type: string, fn: Listener) => {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    },
  };

  const emitWin = (type: string, e: Record<string, unknown> = {}) => {
    for (const fn of winListeners.get(type) ?? []) fn(e);
  };
  const emitDoc = (type: string, e: Record<string, unknown> = {}) => {
    for (const fn of docListeners.get(type) ?? []) fn(e);
  };

  return { el, docObj, winObj, emitWin, emitDoc };
}

describe('Input render/sim step separation', () => {
  const origWin = globalThis.window;
  const origDoc = globalThis.document;
  let env: ReturnType<typeof createMockEnv>;
  let input: Input;

  beforeEach(() => {
    env = createMockEnv();
    (globalThis as unknown as { window: unknown }).window = env.winObj;
    (globalThis as unknown as { document: unknown }).document = env.docObj;
    input = new Input(env.el);
    env.docObj.pointerLockElement = env.el;
    env.emitDoc('pointerlockchange');
  });

  afterEach(() => {
    (globalThis as unknown as { window: unknown }).window = origWin;
    (globalThis as unknown as { document: unknown }).document = origDoc;
  });

  it('preserves KeyE and mousePressed across skipped physics frames at 144 FPS', () => {
    env.emitWin('keydown', { code: 'KeyE', repeat: false, preventDefault: () => {} });
    env.emitWin('keyup', { code: 'KeyE' });
    env.emitWin('mousedown', { button: 0, target: null });
    env.emitWin('mouseup', { button: 0 });

    // 2 render frames where stepFixed() does NOT run
    input.endRenderFrame();
    expect(input.hit('KeyE')).toBe(true);
    expect(input.mouseHit(0)).toBe(true);
    input.endRenderFrame();
    expect(input.hit('KeyE')).toBe(true);
    expect(input.mouseHit(0)).toBe(true);

    // 3rd frame runs stepFixed() -> consumed exactly once
    input.endSimStep();
    expect(input.hit('KeyE')).toBe(false);
    expect(input.mouseHit(0)).toBe(false);
  });

  it('fires KeyE and mousePressed only once when two sim substeps run at 30 FPS', () => {
    env.emitWin('keydown', { code: 'KeyE', repeat: false, preventDefault: () => {} });
    env.emitWin('mousedown', { button: 0, target: null });

    // Substep 1
    expect(input.hit('KeyE')).toBe(true);
    expect(input.mouseHit(0)).toBe(true);
    input.endSimStep();

    // Substep 2 in same render frame
    expect(input.hit('KeyE')).toBe(false);
    expect(input.mouseHit(0)).toBe(false);
    input.endSimStep();
    input.endRenderFrame();
  });

  it('consumes Escape on endRenderFrame without dropping KeyE', () => {
    env.emitWin('keydown', { code: 'Escape', repeat: false, preventDefault: () => {} });
    env.emitWin('keydown', { code: 'KeyE', repeat: false, preventDefault: () => {} });
    input.endRenderFrame();
    expect(input.hit('Escape')).toBe(false);
    expect(input.hit('KeyE')).toBe(true);
  });

  it('clears all pending inputs on blur, visibilitychange, and unlock', () => {
    env.emitWin('keydown', { code: 'KeyE', repeat: false, preventDefault: () => {} });
    env.emitWin('mousedown', { button: 0, target: null });
    env.emitWin('blur');
    expect(input.hit('KeyE')).toBe(false);
    expect(input.mouseHit(0)).toBe(false);

    env.emitWin('keydown', { code: 'KeyE', repeat: false, preventDefault: () => {} });
    env.docObj.hidden = true;
    env.emitDoc('visibilitychange');
    expect(input.hit('KeyE')).toBe(false);

    env.docObj.hidden = false;
    env.emitDoc('visibilitychange');
    env.emitWin('keydown', { code: 'KeyE', repeat: false, preventDefault: () => {} });
    env.docObj.pointerLockElement = null;
    env.emitDoc('pointerlockchange');
    expect(input.hit('KeyE')).toBe(false);
  });
});
