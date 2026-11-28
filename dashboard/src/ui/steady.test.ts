import { describe, expect, it } from 'vitest';
import { longestTexts } from './steady';

describe('longestTexts', () => {
  it('keeps the longest texts, longest first, each once', () => {
    expect(longestTexts(['ab', 'abcd', 'a', 'abcd', 'abc'], 2)).toEqual(['abcd', 'abc']);
  });

  it('orders texts of one length the same way whatever order they came in', () => {
    expect(longestTexts(['bb', 'aa', 'cc'], 3)).toEqual(['aa', 'bb', 'cc']);
    expect(longestTexts(['cc', 'bb', 'aa'], 3)).toEqual(['aa', 'bb', 'cc']);
  });

  it('returns everything when fewer texts than asked for exist, and nothing for none', () => {
    expect(longestTexts(['x'], 5)).toEqual(['x']);
    expect(longestTexts([], 5)).toEqual([]);
  });
});
