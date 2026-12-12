import { describe, expect, it } from 'vitest';
import { canMake, spread } from '../../apps/api/src/inventory/stock-figures.util';

describe('spread: one item in several groups of a project', () => {
  it('fills the groups from top to bottom: used, then set aside, then free stock', () => {
    expect(spread([10, 10], { used: 12, held: 3, free: 2 })).toEqual([
      { used: 10, held: 0, toSetAside: 0, missing: 0 },
      { used: 2, held: 3, toSetAside: 2, missing: 3 },
    ]);
  });
  it('shows extra goods on the last line and never a minus', () => {
    expect(spread([4, 1], { used: 9, held: 2, free: 5 })).toEqual([
      { used: 4, held: 0, toSetAside: 0, missing: 0 },
      { used: 5, held: 2, toSetAside: 0, missing: 0 },
    ]);
  });
  it('keeps decimals exact', () => {
    expect(spread([0.3], { used: 0.1, held: 0.1, free: 0 })[0].missing).toBe(0.1);
  });
});

describe('canMake', () => {
  const free = (id: string) => ({ cam: 17, dvr: 5, wire: 0.3 } as Record<string, number>)[id] || 0;
  const part = (skuId: string, quantity: number, isService = false) => ({ skuId, quantity, isService });
  it('is limited by the part that runs out first', () => expect(canMake([part('cam', 8), part('dvr', 1)], free)).toBe(2));
  it('ignores services, and has no limit with only services', () => {
    expect(canMake([part('dvr', 1), part('work', 1, true)], free)).toBe(5);
    expect(canMake([part('work', 1, true)], free)).toBeNull();
  });
  it('counts decimals correctly', () => expect(canMake([part('wire', 0.1)], free)).toBe(3));
  it('is zero when a part is out of stock', () => expect(canMake([part('none', 1)], free)).toBe(0));
});
