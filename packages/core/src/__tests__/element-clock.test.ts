import { beforeEach, describe, expect, it } from 'vitest';
import { ElementClock } from '../element-clock';

describe('ElementClock', () => {
  let clock: ElementClock;

  beforeEach(() => {
    clock = new ElementClock();
    clock.reset(5);
  });

  it('goes on between two changes of the position', () => {
    clock.read(5.04, 10.04);

    expect(clock.read(5.04, 10.06)).toBeCloseTo(5.06);
    expect(clock.read(5.04, 10.07)).toBeCloseTo(5.07);
  });

  it('corrects a change that was read late', () => {
    clock.read(5.04, 10.055);
    expect(clock.read(5.08, 10.08)).toBeCloseTo(5.08);

    expect(clock.read(5.12, 10.135)).toBeCloseTo(5.135);
  });

  it('does not advance until the element starts', () => {
    expect(clock.read(5, 10.1)).toBe(5);
    clock.read(5.01, 10.2);

    expect(clock.read(5.01, 10.21)).toBeCloseTo(5.02);
  });

  it('stops when the element waits for its audio', () => {
    clock.read(5.04, 10.04);

    expect(clock.read(5.04, 10.3)).toBe(5.04);
  });

  it('forgets the previous position after seeking', () => {
    clock.read(5.04, 10.04);
    clock.reset(1);

    expect(clock.read(1, 10.06)).toBe(1);
  });
});
