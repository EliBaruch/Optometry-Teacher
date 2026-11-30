/**
 * The instrument stage keeps a recorded result safe: a game hands its result over at the first
 * Record (`ctx.onRecord`, through ui-kit's useRecordOnce) and the stage delivers it exactly once,
 * however the review after it is closed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { buildFindings, createServices, type ClinicalCase, type GameServices, type MiniGameDone, type MiniGameModule, type MiniGameResult } from '@core';
import { ServicesProvider, type RecordingContext } from '@ui-kit';
import { TestStage } from './TestStage';

const avatar = { skin: 2, hair: 'short', hairColor: '#333', irisColor: '#456', outfit: '#223' } as const;
const kase: ClinicalCase = {
  id: 'stage-case', difficulty: 3, tags: [],
  patient: { name: 'Ada Stone', age: 61, sex: 'F', occupation: 'Baker', personality: 'Cheerful.', avatar },
  chiefComplaint: 'Blur.', history: [], findings: buildFindings(61, {}), essentialTests: ['retinoscopy'], helpfulTests: [],
  diagnosis: 'dx', differentials: [], urgency: 'routine', management: '', teachingPoints: [],
};
const RESULT: MiniGameResult = { testId: 'retinoscopy', accuracy: 0.9, timeMs: 1200, findings: [{ label: 'Ret', value: '−1.00', eye: 'OD', flag: 'abnormal' }] };

let host: HTMLDivElement;
let services: GameServices;
let game: { ctx: RecordingContext; done: MiniGameDone; cleaned: number } | null;
const mg: MiniGameModule = {
  id: 'retinoscopy', title: 'Retinoscopy', instructions: '', icon: 'retinoscopy', teaches: [],
  mount(el, ctx, done) {
    const g = { ctx: ctx as RecordingContext, done, cleaned: 0 };
    game = g;
    el.textContent = 'scope';
    return () => void g.cleaned++;
  },
  report: () => [],
};

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.appendChild(host);
  services = createServices({});
  game = null;
});
afterEach(() => {
  render(null, host);
  host.remove();
  vi.useRealTimers();
});

function open(onResult: (r: MiniGameResult) => void, onClose: () => void) {
  const show = (stage: MiniGameModule | null) => act(() => {
    render(
      <ServicesProvider services={services}>
        <TestStage services={services} kase={kase} mg={stage} reduced techOk={false} onResult={(r) => onResult(r)} onTech={() => {}} onClose={onClose} />
      </ServicesProvider>, host);
  });
  show(mg);
  act(() => { vi.advanceTimersByTime(50); });
  expect(game).not.toBeNull();
  return { close: () => show(null) };
}

describe('TestStage: a recorded result is never lost', () => {
  it('offers the game a way to hand its result over at Record', () => {
    open(() => {}, () => {});
    expect(typeof game!.ctx.onRecord).toBe('function');
  });

  it('record, then the review\'s Done: delivered once', () => {
    const onResult = vi.fn();
    const onClose = vi.fn();
    open(onResult, onClose);
    act(() => game!.ctx.onRecord!(RESULT));
    expect(onResult).not.toHaveBeenCalled();
    act(() => game!.done(RESULT));
    act(() => game!.done(RESULT));
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0]![0]).toMatchObject({ testId: 'retinoscopy', accuracy: 0.9 });
  });

  it('record, then the close button instead of Done: the result is charted, not dropped', () => {
    const onResult = vi.fn();
    const onClose = vi.fn();
    open(onResult, onClose);
    act(() => game!.ctx.onRecord!(RESULT));
    const closeBtn = document.querySelector<HTMLButtonElement>('.lm-modal__close')!;
    act(() => closeBtn.click());
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0]![0]).toMatchObject(RESULT);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('record, then Escape: the same', () => {
    const onResult = vi.fn();
    open(onResult, () => {});
    act(() => game!.ctx.onRecord!(RESULT));
    act(() => { document.querySelector('.lm-modal__panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(onResult).toHaveBeenCalledTimes(1);
  });

  it('record, then the stage is closed from outside: still delivered, and only once', () => {
    const onResult = vi.fn();
    const stage = open(onResult, () => {});
    act(() => game!.ctx.onRecord!(RESULT));
    stage.close();
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(game!.cleaned).toBe(1);
  });

  it('closing before any Record records nothing', () => {
    const onResult = vi.fn();
    const onClose = vi.fn();
    open(onResult, onClose);
    act(() => document.querySelector<HTMLButtonElement>('.lm-modal__close')!.click());
    expect(onResult).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a game that never records early still works: done alone delivers', () => {
    const onResult = vi.fn();
    open(onResult, () => {});
    act(() => game!.done(RESULT));
    expect(onResult).toHaveBeenCalledTimes(1);
  });
});
