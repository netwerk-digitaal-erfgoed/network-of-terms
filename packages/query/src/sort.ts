import type RDF from '@rdfjs/types';

// One collation for every server, so the order does not depend on the runtime’s locale.
const collator = new Intl.Collator('nl');

export const alphabetically = collator.compare;

/**
 * The alphabetically first of a term’s labels, or an empty string if it has none. A source
 * returns labels in no fixed order, so taking the first one it returns would order terms
 * differently from one response to the next.
 */
export const firstLabel = (labels: RDF.Literal[]) =>
  labels.reduce(
    (first: string | undefined, label) =>
      first === undefined || alphabetically(label.value, first) < 0
        ? label.value
        : first,
    undefined,
  ) ?? '';

/**
 * Order by IRI, by code point. A blank node’s label is minted anew for every response, so it
 * orders nothing and blank nodes are left as they are.
 */
export const byIri = (left: RDF.Term, right: RDF.Term) =>
  left.termType !== 'NamedNode' || right.termType !== 'NamedNode'
    ? 0
    : left.value < right.value
      ? -1
      : left.value > right.value
        ? 1
        : 0;
