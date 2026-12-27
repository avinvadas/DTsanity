import { beforeEach, describe, expect, it } from 'vitest';
import { evidence } from '../src/io/prompt';
import { addFiles, clearAll, store } from '../src/state/app';
import { loadText } from './helpers';

/**
 * `{ref.size.sm}` where the token is `size.sm`: a build script that puts each tier's files under a name of its
 * own (`ref`, `sys`) makes the reference right, and dropping the prefix would break it. It's reported, with no fix.
 */

const brokenOf = (reference: string) => {
  const px = (value: number) => ({ $type: 'dimension', $value: { value, unit: 'px' } });
  addFiles([loadText(JSON.stringify({ size: { sm: px(4), medium: px(8) }, use: { $type: 'dimension', $value: reference } }), 'tokens.json')]);
  return store.get().model.issues.find((i) => i.code === 'unresolved-reference');
};

beforeEach(() => clearAll());

describe('a reference with a prefix its token does not have', () => {
  it('is reported, naming the token, with no fix', () => {
    const issue = brokenOf('{ref.size.sm}')!;
    expect(issue.message).toBe("{ref.size.sm} doesn't exist, but {size.sm} does. “ref.” may be a prefix added when the tokens are built.");
    expect(evidence(issue.message)).toBe(issue.message);
    expect(issue.fix).toBeUndefined();
  });

  it('gets no fix when it is misspelled too', () => {
    const issue = brokenOf('{r.size.mediun}')!;
    expect(issue.message).toContain('Did you mean {size.medium}?');
    expect(issue.fix).toBeUndefined();
  });

  it('is told apart from a typo, which still gets one', () => {
    expect(brokenOf('{size.mediun}')!.fix).toMatchObject({ label: 'Use {size.medium}' });
  });

  it('is told apart from a missing dot, which still gets one', () => {
    expect(brokenOf('{sizemedium}')!.fix).toMatchObject({ label: 'Use {size.medium}' });
  });
});
