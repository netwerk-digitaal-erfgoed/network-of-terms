import { FastifyInstance } from 'fastify';
import { server } from '../src/server.js';
import { config } from '../src/config.js';
import {
  startDistributionSparqlEndpoint,
  teardown,
  testCatalog,
} from '@netwerk-digitaal-erfgoed/network-of-terms-query/test-utils';
import { IRI } from '@netwerk-digitaal-erfgoed/network-of-terms-query';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The tests check that the API serves a genre by its name, not that the vocabulary defining it is
// online, so its names are fixed here instead of dereferenced from data.cultureelerfgoed.nl.
vi.mock(
  '@netwerk-digitaal-erfgoed/network-of-terms-catalog',
  async (importOriginal) => {
    const catalogPackage =
      await importOriginal<
        typeof import('@netwerk-digitaal-erfgoed/network-of-terms-catalog')
      >();
    const genreNames = new Map([
      [
        'https://data.cultureelerfgoed.nl/termennetwerk/onderwerpen/Personen',
        'Personen',
      ],
      [
        'https://data.cultureelerfgoed.nl/termennetwerk/onderwerpen/Abstracte-begrippen',
        'Abstracte begrippen',
      ],
    ]);
    return {
      ...catalogPackage,
      dereferenceGenre: async (genre: string) => {
        const name = genreNames.get(String(genre));
        return name === undefined
          ? null
          : new catalogPackage.Genre(genre, { nl: name });
      },
    };
  },
);

let httpServer: FastifyInstance;
// Generous enough for regular sources on a busy CI runner, yet below the delay
// of the timeout source and the vitest test timeout (see vite.config.ts).
const timeoutMs = 6000;
const catalog = testCatalog(3000);
describe('Server', () => {
  afterAll(async () => {
    await teardown();
  }, 40_000);
  beforeAll(async () => {
    await startDistributionSparqlEndpoint(3000);
    httpServer = await server(catalog, config);
  }, 40_000);

  it('responds to GraphQL sources query', async () => {
    const body = await query(
      `
        query {
          sources {
            uri
            name
            alternateName
            mainEntityOfPage
            creators {
              uri
              name
              alternateName
            }
            genres {
              uri
              name
            }
            features {
              type
              url
            }
          }
        }
      `,
    );
    expect(body.data.sources).toHaveLength(catalog.datasets.length);
    expect(body.data.sources[3].uri).toEqual('https://data.rkd.nl/rkdartists');
    expect(body.data.sources[3].mainEntityOfPage).toEqual([
      'https://example.com/rkdartists',
    ]);
    expect(body.data.sources[3].features).toContainEqual({
      type: 'RECONCILIATION',
      url: 'https://example.com/reconcile/rkd',
    });
    expect(body.data.sources[3].genres).toContainEqual({
      uri: 'https://data.cultureelerfgoed.nl/termennetwerk/onderwerpen/Personen',
      name: 'Personen',
    });
  });

  it('filters sources by genre', async () => {
    const body = await query(
      `
        query {
          sources(genres: ["https://data.cultureelerfgoed.nl/termennetwerk/onderwerpen/Personen"]) {
            uri
            name
          }
        }
      `,
    );
    expect(body.data.sources).toHaveLength(1);
    expect(body.data.sources[0].uri).toEqual('https://data.rkd.nl/rkdartists');
  });

  it('responds to GraphQL terms query when source does not exist', async () => {
    const body = await query(
      termsQuery({ sources: ['https://example.com/does-not-exist'] }),
    );
    expect(body.errors[0].message).toEqual(
      'Source with URI "https://example.com/does-not-exist" not found',
    );
  });

  it('responds to GraphQL terms query when distribution endpoint does not resolve', async () => {
    const body = await query(
      termsQuery({
        sources: ['https://example.com/distributions/endpoint-error'],
      }),
    );
    expect(body.data.terms).toHaveLength(1);
    expect(body.data.terms[0].result.__typename).toEqual('ServerError');
  });

  it('reports timeout errors', async () => {
    const body = await query(
      termsQuery({
        sources: [
          'https://example.com/distributions/timeout',
          'https://data.netwerkdigitaalerfgoed.nl/rkd/rkdartists/sparql',
        ],
      }),
    );
    expect(body.data.terms).toHaveLength(2);
    expect(body.data.terms[0].result.__typename).toEqual('TimeoutError');
    expect(body.data.terms[1].result.__typename).toEqual('Terms');
    expect(body.data.terms[0].responseTimeMs).toBeGreaterThanOrEqual(timeoutMs);
  });

  it('responds to successful GraphQL terms query', async () => {
    const body = await query(
      termsQuery({ sources: ['https://data.rkd.nl/rkdartists'], query: '.*' }),
    );
    expect(body.data.terms).toHaveLength(1); // Source.
    expect(body.data.terms[0].source.name).toEqual('RKDartists');
    expect(body.data.terms[0].source.uri).toEqual(
      'https://data.rkd.nl/rkdartists',
    );
    expect(body.data.terms[0].source.inLanguage).toEqual(['en', 'nl']);
    expect(body.data.terms[0].result.__typename).toEqual('Terms');
    // expect(body.data.terms[0].result.terms).toHaveLength(5); // Terms found.
    expect(body.data.terms[0].responseTimeMs).toBeGreaterThan(0);

    const artwork = body.data.terms[0].result.terms.find(
      (term: { uri: string }) =>
        term.uri === 'https://example.com/resources/artwork',
    );
    expect(artwork.seeAlso).toEqual(['https://example.com/html/artwork']);
    expect(artwork.definition).toEqual([
      'One of the most famous Dutch paintings',
    ]);
    expect(artwork.exactMatch).toEqual([
      {
        prefLabel: ['Exact match'],
        uri: 'https://example.com/resources/match',
      },
    ]);

    const prefLabels = body.data.terms[0].result.terms.map(
      ({ prefLabel }: { prefLabel: string[] }) => prefLabel[0] ?? '',
    );
    // Results with score must come first.
    expect(prefLabels.slice(0, 2)).toEqual(['Rembrandt', 'Nachtwacht']);
    // The rest sort by a term’s first label in any language, and which label comes first depends
    // on the order in which the source returns them, so only the set is fixed.
    expect([...prefLabels].sort()).toEqual(
      [
        'Rembrandt',
        'Nachtwacht',
        'Kunstige dingen',
        '',
        'Halvewegen',
        'Maastricht (NL)',
        'Marion Michelle Koblitz',
        'Mulisch, Harry',
        'Naamloos',
        'Nergenshuizen',
        'Nergensland',
        'Onbekende schilder',
        '',
        'Petrus Regout & Co.',
        'Rembrandt',
        '',
        'Rijnland',
        'Société Céramique, N.V.',
        'Turner, William',
      ].sort(),
    );

    const relatedPrefLabels = artwork.related.map(
      ({ prefLabel }: { prefLabel: string[] }) => prefLabel[0] ?? '',
    );
    expect(relatedPrefLabels).toEqual(['', 'Kunstige dingen', 'Rembrandt']); // Sorted alphabetically.
  });

  it('queries terms with genre filter', async () => {
    const body = await query(
      termsQuery({
        sources: ['https://data.rkd.nl/rkdartists'],
        genres: [
          'https://data.cultureelerfgoed.nl/termennetwerk/onderwerpen/Personen',
        ],
        query: '.*',
      }),
    );
    expect(body.data.terms).toHaveLength(1);
    expect(body.data.terms[0].source.uri).toEqual(
      'https://data.rkd.nl/rkdartists',
    );
    expect(body.data.terms[0].result.__typename).toEqual('Terms');
  });

  it('responds to successful multilingual GraphQL terms query', async () => {
    const body = await query(
      termsQuery({
        sources: ['https://data.rkd.nl/rkdartists'],
        query: '.*',
        languages: ['en', 'nl'],
      }),
    );
    expect(body.data.terms).toHaveLength(1);
    expect(body.data.terms[0].result.__typename).toEqual('TranslatedTerms');
    expect(body.data.terms[0].result.translatedTerms).toHaveLength(19); // Terms found.
    expect(body.data.terms[0].result.translatedTerms[1].prefLabel).toEqual([
      { language: 'nl', value: 'Nachtwacht' },
      { language: 'en', value: 'The Night Watch' },
    ]);
    expect(body.data.terms[0].result.translatedTerms[1].__typename).toEqual(
      'TranslatedTerm',
    );
    expect(body.data.terms[0].result.translatedTerms[1].place).toBeNull();

    const place = body.data.terms[0].result.translatedTerms.find(
      (term: { uri: string }) =>
        term.uri === 'https://example.com/resources/place',
    );
    expect(place.__typename).toEqual('TranslatedTerm');
    expect(place.place.latitude).toEqual(50.84833);
    expect(place.place.longitude).toEqual(5.68889);
    expect(place.place.addressCountry).toEqual('NL');
  });

  it('responds to successful GraphQL terms query with backwards compatible distribution URI', async () => {
    const body = await query(
      termsQuery({
        sources: [
          'https://data.netwerkdigitaalerfgoed.nl/rkd/rkdartists/sparql',
        ],
        query: '.*',
      }),
    );
    expect(body.data.terms).toHaveLength(1); // Source.
    expect(body.data.terms[0].source.uri).toEqual(
      'https://data.rkd.nl/rkdartists',
    );
    expect(body.data.terms[0].result.terms).toHaveLength(19); // Terms found.
  });

  it('respects GraphQL terms query limit', async () => {
    const body = await query(
      termsQuery({
        sources: [
          'https://data.netwerkdigitaalerfgoed.nl/rkd/rkdartists/sparql',
        ],
        query: '.*',
        limit: 1,
      }),
    );
    expect(body.data.terms[0].result.terms).toHaveLength(1); // Terms found.
  });

  // A lookup is split into batches sized to what each source will take, so this limit is a safety
  // valve rather than something a caller should meet: it only stops one request occupying a source
  // for minutes on end.
  it('refuses a lookup of more URIs than it will take at once', async () => {
    const body = await query(
      lookupQuery({
        uris: Array.from(
          { length: 1001 },
          (_, index) => `https://example.com/resources/term${index}`,
        ),
      }),
    );

    expect(body.data.lookup).toBeNull();
    expect(body.errors[0].message).toEqual(
      'A lookup takes at most 1000 URIs, got 1001.',
    );
  });

  it('responds to GraphQL lookup query', async () => {
    const body = await query(
      lookupQuery({
        uris: [
          'https://example.com/resources/art',
          'https://example.com/resources/iri-does-not-exist-in-dataset',
          'https://example.com/does-not-exist',
          'https://data.cultureelerfgoed.nl/term/id/cht/server-error',
          'http://vocab.getty.edu/aat/timeout',
        ],
      }),
    );

    const term = body.data.lookup[0];
    expect(term.uri).toEqual('https://example.com/resources/art');
    expect(term.source.name).toEqual('RKDartists');
    expect(term.source.uri).toEqual('https://data.rkd.nl/rkdartists');
    expect(term.result.__typename).toEqual('Term');
    expect(term.result.uri).toEqual('https://example.com/resources/art');
    expect(term.result.prefLabel).toEqual(['Kunstige dingen']);
    expect(term.responseTimeMs).toBeGreaterThan(0);

    const termNotFound = body.data.lookup[1];
    expect(termNotFound.uri).toEqual(
      'https://example.com/resources/iri-does-not-exist-in-dataset',
    );
    expect(termNotFound.source.name).toEqual('RKDartists');
    expect(termNotFound.result.__typename).toEqual('NotFoundError');

    const sourceNotFound = body.data.lookup[2];
    expect(sourceNotFound.source.__typename).toEqual('SourceNotFoundError');
    expect(sourceNotFound.source.message).toEqual(
      'No source found that can provide term with URI https://example.com/does-not-exist',
    );
    expect(sourceNotFound.result.__typename).toEqual('NotFoundError');
    expect(sourceNotFound.result.message).toEqual(
      'No term found with URI https://example.com/does-not-exist',
    );

    const serverError = body.data.lookup[3];
    expect(serverError.uri).toEqual(
      'https://data.cultureelerfgoed.nl/term/id/cht/server-error',
    );
    expect(serverError.result.__typename).toEqual('ServerError');

    const timeoutError = body.data.lookup[4];
    expect(timeoutError.uri).toEqual('http://vocab.getty.edu/aat/timeout');
    expect(timeoutError.result.__typename).toEqual('TimeoutError');
  });

  it('resolves URIs across datasets that share a terms prefix', async () => {
    const body = await query(
      lookupQuery({
        uris: [
          'https://example.com/multi-scheme/term-a',
          'https://example.com/multi-scheme/term-b',
        ],
      }),
    );

    expect(body.errors).toBeUndefined();
    expect(body.data.lookup).toHaveLength(2);

    const termA = body.data.lookup[0];
    expect(termA.uri).toEqual('https://example.com/multi-scheme/term-a');
    expect(termA.result.__typename).toEqual('Term');
    expect(termA.result.prefLabel).toEqual(['Term in sub-scheme A']);
    expect(termA.source.uri).toEqual('https://example.com/multi-scheme/A');

    const termB = body.data.lookup[1];
    expect(termB.uri).toEqual('https://example.com/multi-scheme/term-b');
    expect(termB.result.__typename).toEqual('Term');
    expect(termB.result.prefLabel).toEqual(['Term in sub-scheme B']);
    expect(termB.source.uri).toEqual('https://example.com/multi-scheme/B');
  });

  it('responds to successful multilingual GraphQL lookup query', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/art'],
        languages: ['en'],
      }),
    );
    const term = body.data.lookup[0];
    expect(term.result.__typename).toEqual('TranslatedTerm');
    expect(term.result.prefLabel).toEqual([
      {
        language: 'en',
        value: 'All things art',
      },
    ]);
  });

  it('falls back to mul labels, in the first requested language, for terms without labels in the requested languages', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/photographer'],
        languages: ['nl'],
      }),
    );
    const term = body.data.lookup[0];
    expect(term.result.__typename).toEqual('TranslatedTerm');
    expect(term.result.prefLabel).toEqual([
      { language: 'nl', value: 'Marion Michelle Koblitz' },
    ]);
    expect(term.result.place).toBeNull(); // A person denotes no place.
    expect(term.result.person).toBeNull(); // The source states nothing about the person.
  });

  it('returns the person that a term typed as schema:Person denotes', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/rembrandt'],
        languages: ['nl'],
      }),
    );
    const term = body.data.lookup[0];
    expect(term.result.__typename).toEqual('TranslatedTerm');
    expect(term.result.place).toBeNull();
    // Untagged, so returned as Dutch, like any other label.
    expect(term.result.person.givenName).toEqual([
      { language: 'nl', value: 'Rembrandt' },
    ]);
    expect(term.result.person.familyName).toEqual([
      { language: 'nl', value: 'van Rijn' },
    ]);
    // Dates come through as the source states them: EDTF, here an interval.
    expect(term.result.person.birthDate).toEqual('1606-07-15/1607');
    expect(term.result.person.deathDate).toEqual('1669-10-04');
    // A place the source identifies, named by the source’s own vocabulary.
    expect(term.result.person.birthPlace).toEqual([
      {
        uri: 'https://example.com/places/leiden',
        name: [{ language: 'nl', value: 'Leiden (stad)' }],
      },
    ]);
    // A place the source only names: one entity per name, and only in the requested language.
    expect(term.result.person.deathPlace).toEqual([
      { uri: null, name: [{ language: 'nl', value: 'Amsterdam (stad)' }] },
    ]);
    // Occupations the source only names are roles named by them, one per name; a schema:Role
    // node it constructs comes with its occupation or name and its period. They come in the
    // order the source returns them.
    expect(term.result.person.hasOccupation).toHaveLength(4);
    expect(term.result.person.hasOccupation).toEqual(
      expect.arrayContaining([
        {
          occupation: null,
          roleName: [{ language: 'nl', value: 'schilder' }],
          startDate: null,
          endDate: null,
        },
        {
          occupation: null,
          roleName: [{ language: 'nl', value: 'etser' }],
          startDate: null,
          endDate: null,
        },
        {
          occupation: {
            uri: 'https://example.com/occupations/art-collector',
            name: [{ language: 'nl', value: 'kunstverzamelaar' }],
          },
          roleName: [],
          startDate: '1625',
          endDate: '1669',
        },
        {
          occupation: null,
          roleName: [{ language: 'nl', value: 'werkzaam' }],
          startDate: '1625',
          endDate: '1669',
        },
      ]),
    );
    expect(term.result.person.nationality).toEqual([
      { uri: null, name: [{ language: 'nl', value: 'Noord-Nederlands' }] },
    ]);
    expect(term.result.person.gender).toEqual([
      { uri: 'https://schema.org/Male', name: [] },
    ]);
    // Relatives are the persons the source identifies; its sentence about a spouse is left out.
    // An untagged name is read as Dutch, as any untagged label is.
    expect(term.result.person.spouse).toEqual([
      {
        uri: 'https://example.com/resources/saskia',
        name: [{ language: 'nl', value: 'Saskia van Uylenburgh' }],
      },
    ]);
    expect(term.result.person.children).toEqual([
      {
        uri: 'https://example.com/resources/titus',
        name: [{ language: 'nl', value: 'Titus van Rijn' }],
      },
    ]);
    expect(term.result.person.parent).toEqual([]);
    expect(term.result.person.sibling).toEqual([]);
  });

  it('returns a person whose source states only the split into given and family name', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/person-only-split-name'],
        languages: ['nl'],
      }),
    );
    const term = body.data.lookup[0];
    expect(term.result.person.givenName).toEqual([
      { language: 'nl', value: 'Harry' },
    ]);
    expect(term.result.person.familyName).toEqual([
      { language: 'nl', value: 'Mulisch' },
    ]);
    expect(term.result.person.birthDate).toBeNull();
  });

  it('returns a person whose source states only where they were born', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/person-only-born-somewhere'],
        languages: ['en'],
      }),
    );
    const term = body.data.lookup[0];
    expect(term.result.person.birthDate).toBeNull();
    expect(term.result.person.deathDate).toBeNull();
    expect(term.result.person.birthPlace).toEqual([
      {
        uri: 'https://example.com/places/leiden',
        name: [{ language: 'en', value: 'Leiden (city)' }],
      },
    ]);
    expect(term.result.person.hasOccupation).toEqual([]);
  });

  it('returns the denoted person in monolingual lookup too', async () => {
    const body = await query(
      lookupQuery({ uris: ['https://example.com/resources/rembrandt'] }),
    );
    const term = body.data.lookup[0];
    expect(term.result.__typename).toEqual('Term');
    expect(term.result.person.birthDate).toEqual('1606-07-15/1607');
    expect(term.result.person.description).toEqual([
      { language: 'nl', value: 'Hollands schilder en etser.' },
    ]);
    // Names are language-tagged even here, where the term’s own labels are plain strings.
    expect(term.result.person.birthPlace[0].name).toEqual([
      { language: 'nl', value: 'Leiden (stad)' },
    ]);
  });

  it('returns the denoted person’s descriptions in the requested language', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/rembrandt'],
        languages: ['en'],
      }),
    );
    expect(body.data.lookup[0].result.person.description).toEqual([
      { language: 'en', value: 'Dutch painter and etcher.' },
    ]);
  });

  it('returns names in Dutch only in monolingual lookup when the source has them', async () => {
    const body = await query(
      lookupQuery({ uris: ['https://example.com/resources/rembrandt'] }),
    );
    const person = body.data.lookup[0].result.person;
    // The English fallback applies to the set, so the Dutch names do not bring the English ones
    // along as entities of their own.
    expect(person.deathPlace).toEqual([
      { uri: null, name: [{ language: 'nl', value: 'Amsterdam (stad)' }] },
    ]);
    const roleNames = person.hasOccupation.map(
      (role: { roleName: { value: string }[] }) =>
        role.roleName.map((name) => name.value),
    );
    expect(roleNames).toHaveLength(4);
    expect(roleNames).toEqual(
      expect.arrayContaining([['schilder'], ['etser'], [], ['werkzaam']]),
    );
    expect(person.nationality).toHaveLength(1);
  });

  it('falls back to English names in monolingual lookup when there are no Dutch ones', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/person-english-only'],
      }),
    );
    const person = body.data.lookup[0].result.person;
    expect(person.nationality).toEqual([
      { uri: null, name: [{ language: 'en', value: 'British' }] },
    ]);
    expect(person.hasOccupation[0].roleName).toEqual([
      { language: 'en', value: 'painter' },
    ]);
  });

  it('returns no person for one whose source states only an empty date', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/person-empty-date'],
        languages: ['nl'],
      }),
    );
    expect(body.errors).toBeUndefined();
    expect(body.data.lookup[0].result.person).toBeNull();
  });

  it('returns no person for a term that denotes something else', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/place'],
        languages: ['nl'],
      }),
    );
    expect(body.data.lookup[0].result.person).toBeNull();
    expect(body.data.lookup[0].result.organization).toBeNull();
  });

  it('returns the organization that a term typed as schema:Organization denotes', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/ceramique'],
        languages: ['nl'],
      }),
    );
    expect(body.errors).toBeUndefined();
    const term = body.data.lookup[0];
    expect(term.result.person).toBeNull();
    const maastricht = {
      uri: 'https://example.com/places/maastricht',
      name: [{ language: 'nl', value: 'Maastricht (stad)' }],
      addressCountry: null,
    };
    expect(term.result.organization.location).toHaveLength(2);
    expect(term.result.organization).toEqual({
      additionalType: [
        {
          uri: 'https://example.com/types/ceramics-manufactory',
          name: [{ language: 'nl', value: 'aardewerkfabriek' }],
        },
      ],
      foundingDate: '1863',
      dissolutionDate: '1958',
      // A place the source links, and an address it states only as text, untagged and so Dutch,
      // in the order the source returns them.
      location: expect.arrayContaining([
        maastricht,
        {
          uri: null,
          name: [{ language: 'nl', value: 'Maastricht' }],
          addressCountry: 'NL',
        },
      ]),
      parentOrganization: [
        {
          uri: 'https://example.com/resources/sphinx',
          name: [{ language: 'nl', value: 'Sphinx, N.V.' }],
        },
      ],
      // Ordered by when each period began.
      event: [
        { startDate: '1850', endDate: '1958', location: [maastricht] },
        { startDate: '1863', endDate: '1958', location: [] },
      ],
      // Untagged, and so Dutch.
      description: [
        {
          language: 'nl',
          value:
            'Names remark: Vanaf 1863 werd de naam N.V. Société Céramique gevoerd.',
        },
      ],
    });
  });

  it('returns an organization whose source states little about it', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/regout'],
        languages: ['nl'],
      }),
    );
    expect(body.errors).toBeUndefined();
    expect(body.data.lookup[0].result.organization).toEqual({
      additionalType: [],
      foundingDate: null,
      dissolutionDate: null,
      // An address named only in French has nothing left in Dutch and is dropped; one that
      // states its country still says where the organization is, and is returned once.
      location: [{ uri: null, name: [], addressCountry: 'NL' }],
      parentOrganization: [],
      // An undated event located only in French says nothing in Dutch and is dropped.
      event: [
        { startDate: '1834', endDate: null, location: [] },
        { startDate: null, endDate: '1925', location: [] },
      ],
      description: [],
    });
  });

  it('returns the denoted organization in monolingual lookup too, falling back to English', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/ceramique'],
      }),
    );
    expect(body.errors).toBeUndefined();
    const organization = body.data.lookup[0].result.organization;
    expect(organization.foundingDate).toEqual('1863');
    expect(organization.additionalType[0].name).toEqual([
      { language: 'nl', value: 'aardewerkfabriek' },
    ]);
    expect(organization.event[0].location[0].name).toEqual([
      { language: 'nl', value: 'Maastricht (stad)' },
    ]);
  });

  it('returns the place that a term typed as schema:Place denotes', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/place'],
        languages: ['nl'],
      }),
    );
    const term = body.data.lookup[0];
    expect(term.result.__typename).toEqual('TranslatedTerm');
    // The name that the source holds, without the country suffix that the prefLabel carries.
    expect(term.result.prefLabel).toEqual([
      { language: 'nl', value: 'Maastricht (NL)' },
    ]);
    expect(term.result.place.name).toEqual([
      { language: 'nl', value: 'Maastricht' },
    ]);
    expect(term.result.place.latitude).toEqual(50.84833);
    expect(term.result.place.longitude).toEqual(5.68889);
    expect(term.result.place.addressCountry).toEqual('NL');
    expect(term.result.place.additionalType).toEqual([
      {
        uri: 'https://www.geonames.org/ontology#P.PPLA',
        name: [{ language: 'nl', value: 'hoofdplaats van een provincie' }],
      },
    ]);
  });

  it('returns a type whose vocabulary publishes no label', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/place-without-location'],
        languages: ['nl'],
      }),
    );
    const term = body.data.lookup[0];
    // The URI is the point: a client that knows the vocabulary joins to it itself.
    expect(term.result.place.additionalType).toEqual([
      { uri: 'https://www.geonames.org/ontology#H.LK', name: [] },
    ]);
  });

  it('returns the place name in the requested language', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/place'],
        languages: ['en'],
      }),
    );
    const term = body.data.lookup[0];
    expect(term.result.place.name).toEqual([
      { language: 'en', value: 'Maestricht' },
    ]);
    // Named with schema:name where the Dutch one came from skos:prefLabel: a vocabulary names its
    // own classes as it sees fit, so both are read.
    expect(term.result.place.additionalType[0].name).toEqual([
      {
        language: 'en',
        value: 'seat of a first-order administrative division',
      },
    ]);
  });

  it('returns the denoted place in monolingual lookup too', async () => {
    const body = await query(
      lookupQuery({ uris: ['https://example.com/resources/place'] }),
    );
    const term = body.data.lookup[0];
    expect(term.result.__typename).toEqual('Term');
    expect(term.result.place.latitude).toEqual(50.84833);
    expect(term.result.place.longitude).toEqual(5.68889);
    expect(term.result.place.addressCountry).toEqual('NL');
    // The place name is language-tagged even here, where the term’s own labels are plain strings.
    expect(term.result.place.name).toEqual([
      { language: 'nl', value: 'Maastricht' },
    ]);
  });

  it('returns a place that its source describes but does not locate', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/place-without-location'],
        languages: ['nl'],
      }),
    );
    const term = body.data.lookup[0];
    expect(term.result.place.latitude).toBeNull();
    expect(term.result.place.longitude).toBeNull();
    expect(term.result.place.addressCountry).toEqual('NL');
    expect(term.result.place.name).toEqual([
      { language: 'nl', value: 'Rijnland' },
    ]);
  });

  it('returns a named place even in a language its source does not name it in', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/place-only-named'],
        languages: ['en'],
      }),
    );
    const term = body.data.lookup[0];
    // Whether the node exists is a fact about the term, not about the language that was asked for.
    expect(term.result.place).not.toBeNull();
    expect(term.result.place.name).toEqual([]);
  });

  it('returns no place for one whose source publishes unusable coordinates', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/place-without-coordinates'],
        languages: ['nl'],
      }),
    );
    const term = body.data.lookup[0];
    // An empty literal must not read as 0°, and a non-numeric one must not raise a field error.
    expect(body.errors).toBeUndefined();
    // An empty node would read as a place that has been located.
    expect(term.result.place).toBeNull();
  });

  it('returns the coordinates it can read when the source publishes only one', async () => {
    const body = await query(
      lookupQuery({
        uris: ['https://example.com/resources/place-without-longitude'],
        languages: ['nl'],
      }),
    );
    const term = body.data.lookup[0];
    expect(body.errors).toBeUndefined();
    expect(term.result.place.latitude).toEqual(53.20139);
    expect(term.result.place.longitude).toBeNull();
    expect(term.result.place.addressCountry).toBeNull();
  });

  it('falls back to mul labels in non-multilingual lookup', async () => {
    const body = await query(
      lookupQuery({ uris: ['https://example.com/resources/photographer'] }),
    );
    const term = body.data.lookup[0];
    expect(term.result.__typename).toEqual('Term');
    expect(term.result.prefLabel).toEqual(['Marion Michelle Koblitz']);
  });

  it('resolves embedded Source in lookup using the first language from `languages`', async () => {
    const englishFirst = await query(
      lookupQuery({
        uris: ['https://example.com/resources/art'],
        languages: ['en', 'nl'],
      }),
    );
    expect(englishFirst.data.lookup[0].source.description).toEqual(
      'Biographical data of Dutch and foreign artists from the Middle Ages to the present',
    );

    const dutchFirst = await query(
      lookupQuery({
        uris: ['https://example.com/resources/art'],
        languages: ['nl', 'en'],
      }),
    );
    expect(dutchFirst.data.lookup[0].source.description).toEqual(
      'Biografische gegevens van Nederlandse en buitenlandse kunstenaars van de middeleeuwen tot heden',
    );

    const noLanguages = await query(
      lookupQuery({ uris: ['https://example.com/resources/art'] }),
    );
    expect(noLanguages.data.lookup[0].source.description).toEqual(
      'Biografische gegevens van Nederlandse en buitenlandse kunstenaars van de middeleeuwen tot heden',
    );
  });

  it('responds to GraphQL playground requests', async () => {
    const response = await httpServer.inject({
      method: 'GET',
      url: '/graphiql',
    });
    expect(response.statusCode).toEqual(200);
  });

  it.each([
    ['/', 302],
    ['/playground', 301],
  ])(
    '%s redirects to GraphQL playground with status code %i',
    async (url: string, statusCode: number) => {
      const response = await httpServer.inject({
        method: 'GET',
        url: url,
      });
      expect(response.statusCode).toEqual(statusCode);
      expect(response.headers.location).toEqual('/graphiql');
    },
  );
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function query(query: string): Promise<any> {
  const response = await httpServer.inject({
    method: 'POST',
    url: '/graphql',
    headers: { 'Content-Type': 'application/json' },
    payload: { query },
  });
  expect(response.statusCode).toEqual(200);

  return JSON.parse(response.body);
}

function termsQuery({
  sources,
  genres,
  query = 'nachtwacht',
  limit = 100,
  languages,
}: {
  sources: IRI[];
  genres?: IRI[];
  query?: string;
  limit?: number;
  languages?: string[];
}) {
  return `
    query {
      terms(
        sources: [${sources.map((source) => `"${source}"`).join(',')}],
        ${genres !== undefined ? `genres: [${genres.map((genre) => `"${genre}"`).join(',')}]` : ''}
        query: "${query}"
        limit: ${limit}
        timeoutMs: ${timeoutMs}
        ${languages !== undefined ? `languages: [${languages.join(',')}]` : ''}
      ) {
        source {
          uri
          name
          inLanguage
          creators {
            uri
            name
            alternateName
          }
        }
        result {
          __typename
          ... on Terms {
            terms {
              uri
              prefLabel
              altLabel
              hiddenLabel
              definition
              scopeNote
              seeAlso
              broader {
                uri
                prefLabel
              }
              related {
                uri
                prefLabel
              }
              exactMatch {
                uri
                prefLabel 
              }
            }
          }
          ... on TranslatedTerms {
            translatedTerms:terms {
              __typename
              uri
              prefLabel { language value }
              altLabel { language value }
              hiddenLabel { language value }
              definition { language value }
              scopeNote { language value }
              seeAlso
              broader { 
                uri
                prefLabel { language value }
              }
              related {
                uri
                prefLabel { language value } 
              }
              exactMatch {
                uri
                prefLabel { language value }
              }
              place {
                name { language value }
                latitude
                longitude
                addressCountry
                additionalType { uri name { language value } }
              }
              person {
                givenName { language value }
                familyName { language value }
                birthDate
                deathDate
                birthPlace { uri name { language value } }
                deathPlace { uri name { language value } }
                hasOccupation { occupation { uri name { language value } } roleName { language value } startDate endDate }
                nationality { uri name { language value } }
                gender { uri name { language value } }
                parent { uri name { language value } }
                children { uri name { language value } }
                spouse { uri name { language value } }
                sibling { uri name { language value } }
                description { language value }
              }
              organization {
                additionalType { uri name { language value } }
                foundingDate
                dissolutionDate
                location { uri name { language value } addressCountry }
                parentOrganization { uri name { language value } }
                event { startDate endDate location { uri name { language value } addressCountry } }
                description { language value }
              }
            }
          }
          ... on Error {
            message
          }
        }
        responseTimeMs
      }
    }`;
}

function lookupQuery({
  uris,
  languages,
}: {
  uris: string[];
  languages?: string[];
}) {
  return `
    query {
      lookup(
        uris: [${uris.map((uri) => `"${uri}"`).join(',')}],
        timeoutMs: ${timeoutMs}
        ${languages !== undefined ? `languages: [${languages.join(',')}]` : ''}
      ) {
        uri
        source {
          __typename
          ... on Source {
            uri
            name
            description
            creators {
              uri
              name
              alternateName
            }
          }
          ... on Error {
            __typename
            message
          }
        }
        result {
          __typename
          ${
            languages === undefined
              ? `
          ... on Term {
            uri
            prefLabel
            altLabel
            hiddenLabel
            scopeNote
            seeAlso
            broader {
              uri
              prefLabel
            }
            place {
              name { language value }
              latitude
              longitude
              addressCountry
              additionalType { uri name { language value } }
            }
            person {
              givenName { language value }
              familyName { language value }
              birthDate
              deathDate
              birthPlace { uri name { language value } }
              deathPlace { uri name { language value } }
              hasOccupation { occupation { uri name { language value } } roleName { language value } startDate endDate }
              nationality { uri name { language value } }
              gender { uri name { language value } }
              parent { uri name { language value } }
              children { uri name { language value } }
              spouse { uri name { language value } }
              sibling { uri name { language value } }
              description { language value }
            }
            organization {
              additionalType { uri name { language value } }
              foundingDate
              dissolutionDate
              location { uri name { language value } addressCountry }
              parentOrganization { uri name { language value } }
              event { startDate endDate location { uri name { language value } addressCountry } }
              description { language value }
            }
          }
          `
              : `
          ... on TranslatedTerm {
            uri
            prefLabel { language value }
            altLabel { language value }
            hiddenLabel { language value }
            scopeNote { language value }
            seeAlso
            broader {
              uri
              prefLabel { language value }
            }
            place {
              name { language value }
              latitude
              longitude
              addressCountry
              additionalType { uri name { language value } }
            }
            person {
              givenName { language value }
              familyName { language value }
              birthDate
              deathDate
              birthPlace { uri name { language value } }
              deathPlace { uri name { language value } }
              hasOccupation { occupation { uri name { language value } } roleName { language value } startDate endDate }
              nationality { uri name { language value } }
              gender { uri name { language value } }
              parent { uri name { language value } }
              children { uri name { language value } }
              spouse { uri name { language value } }
              sibling { uri name { language value } }
              description { language value }
            }
            organization {
              additionalType { uri name { language value } }
              foundingDate
              dissolutionDate
              location { uri name { language value } addressCountry }
              parentOrganization { uri name { language value } }
              event { startDate endDate location { uri name { language value } addressCountry } }
              description { language value }
            }
          }
          `
          }
          ... on Error {
            message
          }
        }
        responseTimeMs       
      }
    }`;
}
