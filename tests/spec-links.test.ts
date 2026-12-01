import { describe, expect, it } from 'vitest';
import { BASIS } from '../src/policy/basis';
import { specLink } from '../src/policy/spec';

describe('DTCG spec links', () => {
  it('links every rule that stands on a DTCG section to that section', () => {
    for (const [code, b] of Object.entries(BASIS)) {
      const s = specLink(code);
      if (b.source !== 'DTCG') expect(s, code).toBeUndefined();
      else {
        expect(s, code).toBeDefined();
        expect(s!.url).toMatch(/^https:\/\/www\.designtokens\.org\/tr\/2025\.10\/(format|color)\/#[a-z0-9-]+$/);
      }
    }
  });

  it('names the section and says whether it is required', () => {
    expect(specLink('invalid-name')).toMatchObject({ label: 'DTCG 5.1.1', title: 'Format 5.1.1 Character restrictions', required: true });
    expect(specLink('empty-group')!.required).toBe(false);
  });
});
