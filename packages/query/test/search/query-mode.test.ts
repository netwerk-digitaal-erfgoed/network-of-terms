import { describe, expect, it } from 'vitest';
import { QueryMode, queryVariants } from '../../src/index.js';

describe('Search query', () => {
  it('transforms simple query', () => {
    expect(variantsWithoutWords('test', QueryMode.OPTIMIZED)).toEqual(
      new Map([
        ['query', 'test'],
        ['virtuosoQuery', "'test'"],
        ['fullTextQuery', 'test'],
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
        ['fullTextQuery', 'dr. h. colijnstraat'],
        ['foldedQuery', 'dr h colijnstraat'],
      ]),
    );
  });

  it('trims whitespaces', () => {
    expect(variantsWithoutWords('   a   b  c  ', QueryMode.OPTIMIZED)).toEqual(
      new Map([
        ['query', 'a b c'],
        ['virtuosoQuery', "'a' AND 'b' AND 'c'"],
        ['fullTextQuery', 'a b c'],
        ['foldedQuery', 'a b c'],
      ]),
    );
  });

  it('skips already present boolean operators', () => {
    expect(variantsWithoutWords('a AND b c or d', QueryMode.OPTIMIZED)).toEqual(
      new Map([
        ['query', 'a and b c or d'],
        ['virtuosoQuery', "'a' and 'b' AND 'c' or 'd'"],
        ['fullTextQuery', 'a and b c or d'],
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
        ['fullTextQuery', "rex stewart's 'big' eight"],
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
        ['fullTextQuery', 'sammy dowds & leslie'],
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
      variantsWithoutWords("Rex Stewart's Big Eight*", QueryMode.RAW),
    ).toEqual(
      new Map([
        ['query', "Rex Stewart's Big Eight*"],
        ['virtuosoQuery', "Rex Stewart's Big Eight*"],
        ['fullTextQuery', "Rex Stewart's Big Eight*"],
        ['foldedQuery', 'rex stewart s big eight'],
      ]),
    );
  });

  describe('prefix search with a trailing *', () => {
    it.each([
      [
        'leaves a whole word as it is',
        'Amsterdam',
        'fullTextQuery',
        'amsterdam',
      ],
      [
        'strips the * for substring matching',
        'Hellevoetsl*',
        'query',
        'hellevoetsl',
      ],
      ['strips the space before the *', 'amsterdam *', 'query', 'amsterdam'],
      [
        'keeps the * for full-text engines',
        'Den Haa*',
        'fullTextQuery',
        'den haa*',
      ],
      ['leaves a * inside the search alone', 'a*b c', 'query', 'a*b c'],
      ['keeps a search of only stars', ' ** ', 'query', '**'],
      [
        'adds the * for Virtuoso after 4 characters',
        'Jim Bakk*',
        'virtuosoQuery',
        "'jim' AND 'bakk*'",
      ],
      [
        'drops the * for Virtuoso after 3 characters',
        'Jim Bak*',
        'virtuosoQuery',
        "'jim' AND 'bak'",
      ],
      [
        'counts for Virtuoso only the characters after punctuation',
        'nieuw-hel*',
        'virtuosoQuery',
        "'nieuw-hel'",
      ],
      [
        'drops the * for Virtuoso after punctuation',
        'nieuw-*',
        'virtuosoQuery',
        "'nieuw-'",
      ],
      ['leaves the folded query unchanged', 'Amste*', 'foldedQuery', 'amste'],
    ])('%s: %j binds ?%s to %j', (_, search, variable, expected) => {
      expect(queryVariants(search, QueryMode.OPTIMIZED).get(variable)).toBe(
        expected,
      );
    });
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
