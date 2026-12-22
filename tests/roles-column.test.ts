import { describe, expect, it } from 'vitest';
import { columnWidth } from '../src/ui/roles-column';

describe('the tokens column of the pairs tables', () => {
  it('is as wide as its names until it is dragged', () => {
    expect(columnWidth(1000, 300)).toBe(300);
    expect(columnWidth(1000, 300, 420)).toBe(420);
    expect(columnWidth(1000, 300, 200)).toBe(200);
  });
  it('never takes more than 66% of the table', () => {
    expect(columnWidth(1000, 900)).toBe(660);
    expect(columnWidth(1000, 300, 5000)).toBe(660);
    expect(columnWidth(150, 300, 10)).toBe(99);
  });
  it('is never dragged out of sight', () => {
    expect(columnWidth(1000, 300, -50)).toBe(128);
  });
});
