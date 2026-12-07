import {
  IRI,
  StringDictionary,
} from '@netwerk-digitaal-erfgoed/network-of-terms-query';

// The genres are maintained in PoolParty and copied to the RCE Linked Data Platform daily.
// Query the platform: it stays up when PoolParty is taken out of service, and answers faster.
export const genreEndpoint =
  'https://api.linkeddata.cultureelerfgoed.nl/datasets/thesauri/onderwerpen-not/sparql';

export class Genre {
  constructor(
    public readonly iri: IRI,
    public readonly name: StringDictionary,
  ) {}
}

/**
 * Look up a genre’s names. All genres are fetched in one query and cached together; once the
 * cache expires, the stale genres are served while they are refreshed in the background.
 */
export const dereferenceGenre = async (genre: IRI): Promise<Genre | null> => {
  const canLoad = Date.now() >= retryAfter;
  if (cache) {
    if (cache.expires <= Date.now() && canLoad) {
      loadGenres().catch(console.error);
    }
    return cache.genres.get(String(genre)) ?? null;
  }

  // The last load failed recently: don’t make every request wait for the endpoint.
  if (!canLoad) return null;

  // No cached data: wait for the load.
  try {
    return (await loadGenres()).get(String(genre)) ?? null;
  } catch (error) {
    console.error(error);
    return null;
  }
};

const timeout = 10_000;
const maxAge = 86_400_000; // 24 hours in ms.
// Minimum time between two loads, so a failing endpoint gets one query a minute at most.
const retryDelay = 60_000;
const query = `
  PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
  SELECT ?concept ?label WHERE { ?concept a skos:Concept ; skos:prefLabel ?label }`;

let cache: { genres: Map<string, Genre>; expires: number } | undefined;
// Shared by all callers, so concurrent lookups and refreshes send a single query.
let loading: Promise<Map<string, Genre>> | undefined;
let retryAfter = 0;

interface SparqlResults {
  results: {
    bindings: {
      concept: { value: string };
      label: { value: string; 'xml:lang'?: string };
    }[];
  };
}

const loadGenres = (): Promise<Map<string, Genre>> => {
  loading ??= fetchGenres()
    .then((genres) => {
      cache = { genres, expires: Date.now() + maxAge };
      return genres;
    })
    .finally(() => {
      loading = undefined;
      retryAfter = Date.now() + retryDelay;
    });
  return loading;
};

const fetchGenres = async (): Promise<Map<string, Genre>> => {
  // The timeout covers the response body too.
  const response = await fetch(
    `${genreEndpoint}?${new URLSearchParams({ query })}`,
    {
      headers: { Accept: 'application/sparql-results+json' },
      signal: AbortSignal.timeout(timeout),
    },
  );
  if (!response.ok) {
    // Free the connection instead of leaving it to the timeout.
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status} for genres from ${genreEndpoint}`);
  }

  const { results } = (await response.json()) as SparqlResults;
  const genres = new Map<string, Genre>();
  for (const { concept, label } of results.bindings) {
    const language = label['xml:lang'];
    if (language === undefined) continue;
    const genre = genres.get(concept.value) ?? new Genre(concept.value, {});
    genre.name[language] = label.value;
    genres.set(concept.value, genre);
  }

  if (genres.size === 0) {
    // Treat as failure so callers don’t cache an empty set of genres.
    throw new Error(`No genres returned from ${genreEndpoint}`);
  }

  return genres;
};
