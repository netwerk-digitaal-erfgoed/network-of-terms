import { describe, expect, it } from 'vitest';
import { QueryMode, queryVariants } from '../../src/index.js';

describe('Search query', () => {
  it('transforms simple query', () => {
    expect(variantsWithoutWords('test', QueryMode.OPTIMIZED)).toEqual(
      new Map([
        ['query', 'test'],
        ['virtuosoQuery', "'test'"],
        ['foldedQuery', 'test'],
      ]),
    );
  });

  it('transforms multiple word query', () => {
    expect(
      variantsWithoutWords('Dr. H. Colijnstraat', QueryMode.OPTIMIZED),
    ).toEqual(
      new Map([
        ['query', 'dr. h. colijnstraat'],
        ['virtuosoQuery', "'dr.' AND 'h.' AND 'colijnstraat'"],
        ['foldedQuery', 'dr h colijnstraat'],
      ]),
    );
  });

  it('trims whitespaces', () => {
    expect(variantsWithoutWords('   a   b  c  ', QueryMode.OPTIMIZED)).toEqual(
      new Map([
        ['query', 'a b c'],
        ['virtuosoQuery', "'a' AND 'b' AND 'c'"],
        ['foldedQuery', 'a b c'],
      ]),
    );
  });

  it('skips already present boolean operators', () => {
    expect(variantsWithoutWords('a AND b c or d', QueryMode.OPTIMIZED)).toEqual(
      new Map([
        ['query', 'a and b c or d'],
        ['virtuosoQuery', "'a' and 'b' AND 'c' or 'd'"],
        ['foldedQuery', 'a and b c or d'],
      ]),
    );
  });

  it('escapes quotation marks', () => {
    expect(
      variantsWithoutWords("Rex Stewart's 'Big' Eight", QueryMode.OPTIMIZED),
    ).toEqual(
      new Map([
        ['query', "rex stewart's 'big' eight"],
        [
          'virtuosoQuery',
          "'rex' AND 'stewart\\'s' AND '\\'big\\'' AND 'eight'",
        ],
        ['foldedQuery', 'rex stewart s big eight'],
      ]),
    );
  });

  it('removes stop words', () => {
    expect(
      variantsWithoutWords('Sammy Dowds & Leslie', QueryMode.OPTIMIZED),
    ).toEqual(
      new Map([
        ['query', 'sammy dowds & leslie'],
        ['virtuosoQuery', "'sammy' AND 'dowds' AND 'leslie'"],
        ['foldedQuery', 'sammy dowds leslie'],
      ]),
    );
  });

  it('folds diacritics and splits words on non-letters', () => {
    expect(
      variantsWithoutWords(
        'Desiré Wiśniewski-Łukasz O’Brien',
        QueryMode.OPTIMIZED,
      ).get('foldedQuery'),
    ).toBe('desire wisniewski łukasz o brien');
  });

  it('keeps syllables that decompose into letters, such as Hangul', () => {
    expect(
      variantsWithoutWords('한국', QueryMode.OPTIMIZED).get('foldedQuery'),
    ).toBe('한국');
  });

  it('binds each folded word separately', () => {
    expect(foldedWords('Jan de Vries')).toEqual([
      'jan',
      'de',
      'vries',
      'jan',
      'jan',
      'jan',
    ]);
  });

  it('leaves out words beyond the sixth', () => {
    expect(foldedWords('a b c d e f g')).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
    ]);
  });

  it('binds empty words for a query without letters or digits', () => {
    expect(foldedWords('?!')).toEqual(['', '', '', '', '', '']);
  });

  it('keeps raw queries unchanged, apart from the folded variant', () => {
    expect(
      variantsWithoutWords("Rex Stewart's Big Eight", QueryMode.RAW),
    ).toEqual(
      new Map([
        ['query', "Rex Stewart's Big Eight"],
        ['virtuosoQuery', "Rex Stewart's Big Eight"],
        ['foldedQuery', 'rex stewart s big eight'],
      ]),
    );
  });
});

const variantsWithoutWords = (query: string, mode: QueryMode) =>
  new Map(
    [...queryVariants(query, mode)].filter(
      ([name]) => !name.startsWith('foldedWord'),
    ),
  );

const foldedWords = (query: string) =>
  [...queryVariants(query, QueryMode.OPTIMIZED)]
    .filter(([name]) => name.startsWith('foldedWord'))
    .map(([, word]) => word);
