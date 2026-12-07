import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import type { IRI } from '@netwerk-digitaal-erfgoed/network-of-terms-query';

const genreIri: IRI = 'http://example.com/genre/1';
const otherGenreIri: IRI = 'http://example.com/genre/2';

const sparqlResponse = (
  labels: { concept?: IRI; language?: string; value: string }[],
) =>
  new Response(
    JSON.stringify({
      head: { vars: ['concept', 'label'] },
      results: {
        bindings: labels.map((label) => ({
          concept: { type: 'uri', value: label.concept ?? genreIri },
          label: {
            type: 'literal',
            value: label.value,
            ...(label.language && { 'xml:lang': label.language }),
          },
        })),
      },
    }),
    { headers: { 'Content-Type': 'application/sparql-results+json' } },
  );

let fetchMock: MockInstance;

beforeEach(() => {
  fetchMock = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () =>
      sparqlResponse([{ language: 'nl', value: 'Testgenre' }]),
    );
});

afterEach(async () => {
  vi.restoreAllMocks();
  // Reset module to clear caches between tests.
  vi.resetModules();
});

const importGenre = async () => import('../src/genre.js');

const afterExpiry = 86_400_001;
const afterRetryDelay = 60_001;

describe('dereferenceGenre', () => {
  it('fetches all genres in one query and caches them', async () => {
    fetchMock.mockImplementation(async () =>
      sparqlResponse([
        { language: 'nl', value: 'Testgenre' },
        { language: 'en', value: 'Test genre' },
        { concept: otherGenreIri, language: 'nl', value: 'Ander genre' },
      ]),
    );
    const { dereferenceGenre, genreEndpoint } = await importGenre();

    const result = await dereferenceGenre(genreIri);

    expect(result!.iri).toEqual(genreIri);
    expect(result!.name).toEqual({ nl: 'Testgenre', en: 'Test genre' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(`${url.origin}${url.pathname}`).toEqual(genreEndpoint);
    expect(url.searchParams.get('query')).toContain(
      'SELECT ?concept ?label WHERE { ?concept a skos:Concept ; skos:prefLabel ?label }',
    );

    // Other genres come from the same cached result without querying again.
    const other = await dereferenceGenre(otherGenreIri);
    expect(other!.name).toEqual({ nl: 'Ander genre' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends a single query for concurrent lookups', async () => {
    const { dereferenceGenre } = await importGenre();

    const results = await Promise.all([
      dereferenceGenre(genreIri),
      dereferenceGenre(genreIri),
      dereferenceGenre(otherGenreIri),
    ]);

    expect(results.map((result) => result?.name.nl)).toEqual([
      'Testgenre',
      'Testgenre',
      undefined,
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns null when fetch fails, and does not query again within the retry delay', async () => {
    fetchMock.mockRejectedValue(new Error('Network error'));
    const { dereferenceGenre } = await importGenre();

    expect(await dereferenceGenre(genreIri)).toBeNull();
    expect(await dereferenceGenre(genreIri)).toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns stale data and refreshes in the background when cache expires', async () => {
    const { dereferenceGenre } = await importGenre();

    // Prime the cache.
    await dereferenceGenre(genreIri);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Expire the cache.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + afterExpiry);

    // Update mock to return new data for the background refresh.
    fetchMock.mockImplementation(async () =>
      sparqlResponse([{ language: 'nl', value: 'Updated genre' }]),
    );

    // Should return stale data immediately.
    const stale = await dereferenceGenre(genreIri);
    expect(stale!.name.nl).toEqual('Testgenre');

    // Wait for background refresh to complete.
    await vi.waitFor(async () =>
      expect((await dereferenceGenre(genreIri))!.name.nl).toEqual(
        'Updated genre',
      ),
    );
  });

  it('returns null when the upstream answers with an error status', async () => {
    fetchMock.mockImplementation(
      async () => new Response('Not found', { status: 404 }),
    );
    const { dereferenceGenre } = await importGenre();

    const result = await dereferenceGenre(genreIri);

    expect(result).toBeNull();
  });

  it('ignores labels without a language', async () => {
    fetchMock.mockImplementation(async () =>
      sparqlResponse([
        { value: 'Zonder taal' },
        { language: 'nl', value: 'Testgenre' },
      ]),
    );
    const { dereferenceGenre } = await importGenre();

    const result = await dereferenceGenre(genreIri);

    expect(result!.name).toEqual({ nl: 'Testgenre' });
  });

  it('does not cache empty results when upstream returns no labels', async () => {
    fetchMock.mockImplementation(async () => sparqlResponse([]));
    const { dereferenceGenre } = await importGenre();

    const result = await dereferenceGenre(genreIri);
    expect(result).toBeNull();

    // Recovery: upstream returns labels on the first call after the retry delay.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + afterRetryDelay);
    fetchMock.mockImplementation(async () =>
      sparqlResponse([{ language: 'nl', value: 'Testgenre' }]),
    );

    const recovered = await dereferenceGenre(genreIri);
    expect(recovered).not.toBeNull();
    expect(recovered!.name.nl).toEqual('Testgenre');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps stale data when background refresh fails', async () => {
    const { dereferenceGenre } = await importGenre();

    // Prime the cache.
    await dereferenceGenre(genreIri);

    // Expire the cache and make refresh fail.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + afterExpiry);
    fetchMock.mockRejectedValue(new Error('Server down'));

    // Should still return stale data.
    const stale = await dereferenceGenre(genreIri);
    expect(stale!.name.nl).toEqual('Testgenre');

    // Wait for the failed background refresh to settle.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    // Data should still be the original stale data.
    const stillStale = await dereferenceGenre(genreIri);
    expect(stillStale!.name.nl).toEqual('Testgenre');
  });

  it('does not trigger multiple concurrent refreshes', async () => {
    const { dereferenceGenre } = await importGenre();

    // Prime the cache.
    await dereferenceGenre(genreIri);

    // Expire the cache.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + afterExpiry);

    // Make refresh slow.
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve(sparqlResponse([{ language: 'nl', value: 'Refreshed' }])),
            50,
          ),
        ),
    );

    // Call multiple times while refresh is pending.
    await dereferenceGenre(genreIri);
    await dereferenceGenre(genreIri);
    await dereferenceGenre(otherGenreIri);

    // Wait for background refresh.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    // Should have only triggered one refresh despite multiple calls.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
