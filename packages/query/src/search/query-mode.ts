export enum QueryMode {
  RAW = 'raw',
  OPTIMIZED = 'optimized',
}

export function queryVariants(query: string, type: QueryMode) {
  switch (type) {
    case QueryMode.RAW:
      return new Map([
        ['query', query],
        ['virtuosoQuery', query],
        ['fullTextQuery', query],
        ...foldedVariants(query),
      ]);
    case QueryMode.OPTIMIZED: {
      const fullTextQuery = stringQuery(query);
      const words = withoutWildcard(fullTextQuery);
      return new Map([
        ['query', words],
        ['virtuosoQuery', virtuosoQuery(words, words !== fullTextQuery)],
        ['fullTextQuery', fullTextQuery],
        ...foldedVariants(query),
      ]);
    }
  }
}

/**
 * Whether the query has a letter or digit to search for. One without, such as “-”, folds to an
 * empty string, which a word index such as QLever’s `ql:has-word` matches with every word.
 * Other sources may read such a query as a pattern, such as “.*”.
 */
export const hasSearchableWords = (query: string) => foldedQuery(query) !== '';

const stringQuery = (query: string) =>
  query.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The search words without a trailing `*`, which asks for prefix matching. A search of only `*` is
 * kept as it is: no words would match every label on a `CONTAINS` source.
 */
const withoutWildcard = (query: string) =>
  query.replace(/\s*\*+$/, '') || query;

/**
 * Lowercase words without diacritical marks, separated by single spaces, as a word index such as
 * QLever’s `ql:has-word` stores them. Letters that do not decompose, such as ł, ø and ß, are kept.
 */
const foldedQuery = (query: string) =>
  query
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * The number of ?foldedWord variables. A query template cannot grow with the search string, so it
 * has this many fixed slots: a search with fewer words repeats its first word in the others, and
 * words beyond this number are left out.
 */
const foldedWordCount = 6;

/**
 * ?foldedQuery and, for an index that takes one word at a time, such as QLever’s `ql:has-word`,
 * ?foldedWord1 to ?foldedWord6: each a constant to the endpoint, so each can use its index.
 */
const foldedVariants = (query: string): [string, string][] => {
  const folded = foldedQuery(query);
  const words = folded.split(' ');
  return [
    ['foldedQuery', folded],
    ...Array.from({ length: foldedWordCount }, (_, index): [string, string] => [
      `foldedWord${index + 1}`,
      words[index] ?? words[0],
    ]),
  ];
};

/**
 * Virtuoso refuses a wildcard with fewer than 4 letters or digits before it (error FT370), so a
 * shorter prefix finds only the whole word.
 */
const virtuosoQuery = (words: string, isPrefix: boolean) => {
  const quoted = join(quote(filterStopWords(split(escape(words)))));
  const prefix = /[\p{L}\p{N}]+$/u.exec(words)?.[0] ?? '';
  return isPrefix && [...prefix].length >= 4
    ? `${quoted.slice(0, -1)}*'`
    : quoted;
};

const escape = (query: string) => query.replace(/'/g, "\\'");

const split = (query: string) => query.split(/\s+/);

/**
 * Quote parts that are not boolean operators.
 */
const quote = (queryParts: string[]) =>
  queryParts.map((part) => (isBooleanOperator(part) ? part : `'${part}'`));

const filterStopWords = (queryParts: string[]) =>
  queryParts.filter((part) => part !== '&');

/**
 * Join query parts with boolean AND if they are not yet connected with a boolean.
 */
const join = (queryParts: string[]) =>
  queryParts.reduce((previousValue, currentValue, currentIndex, array) => {
    const previous = array[currentIndex - 1];
    if (!isBooleanOperator(previous) && !isBooleanOperator(currentValue)) {
      return `${previousValue} AND ${currentValue}`;
    }

    return `${previousValue} ${currentValue}`;
  });

const isBooleanOperator = (maybeBool: string) =>
  maybeBool.toLowerCase() === 'and' || maybeBool.toLowerCase() === 'or';
