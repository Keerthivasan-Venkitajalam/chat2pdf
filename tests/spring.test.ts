import { describe, expect, it } from 'vitest';
import { SPRINGS, springEasing, springState } from '../src/ui/spring';

const points = (easing: string) =>
  easing
    .replace(/^linear\(|\)$/g, '')
    .split(', ')
    .map(Number);

describe('springs', () => {
  it('settles at the target within its duration', () => {
    for (const p of Object.values(SPRINGS)) {
      const end = springState(p, 1, 0, p.duration * 1.5);
      expect(Math.abs(end.x)).toBeLessThan(0.02);
    }
  });

  it('as a CSS easing, starts at 0, ends at 1, and overshoots only when it bounces', () => {
    const smooth = points(springEasing(SPRINGS.smooth));
    const bouncy = points(springEasing(SPRINGS.bouncy));
    expect(smooth[0]).toBe(0);
    expect(smooth.at(-1)).toBe(1);
    expect(Math.max(...smooth)).toBeLessThanOrEqual(1);
    expect(smooth.every((v, i) => i === 0 || v >= smooth[i - 1] - 1e-9)).toBe(true);
    expect(Math.max(...bouncy)).toBeGreaterThan(1);
  });

  it('keeps velocity: a spring pushed towards its target arrives sooner', () => {
    const p = SPRINGS.smooth;
    const still = springState(p, 1, 0, 0.1).x;
    const pushed = springState(p, 1, -10, 0.1).x;
    expect(pushed).toBeLessThan(still);
  });

  it('handles over-damped springs', () => {
    const p = { duration: 0.5, bounce: -0.4 };
    const s = springState(p, 1, 0, 1.5);
    expect(Math.abs(s.x)).toBeLessThan(0.05);
    expect(points(springEasing(p)).every((v) => v <= 1)).toBe(true);
  });
});
