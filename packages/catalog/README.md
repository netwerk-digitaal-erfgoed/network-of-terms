# Network of Terms Catalog

This is the catalog of terminology sources that can be queried through the
[Network of Terms](https://github.com/netwerk-digitaal-erfgoed/network-of-terms).

## Loading the catalog

`getCatalog()` reads the catalog from the `CATALOG_PATH` environment variable if it is set, and otherwise from the
[catalog](catalog) directory that ships with this package. Pass a path to read a catalog from somewhere else. It throws
if the directory doesn’t exist or holds no datasets.

To query a source at another endpoint than its `contentUrl`, set `SPARQL_ENDPOINT_OVERRIDES` to a JSON object that maps
the one to the other, for example to reach a source that NDE runs itself on a host inside the cluster:

    SPARQL_ENDPOINT_OVERRIDES='{"https://sparql.netwerkdigitaalerfgoed.nl/aat": "http://aat-sparql.nde.svc.cluster.local/"}'

## File layout

The [catalog](catalog) directory holds everything that defines the set of terminology sources:

```
catalog/
├── publishers.jsonld         # organizations that publish the terminology sources
├── datasets/
│   └── <dataset>.jsonld      # one file per terminology source
└── queries/
    ├── search/<dataset>.rq   # SPARQL CONSTRUCT for textual search
    └── lookup/<dataset>.rq   # SPARQL CONSTRUCT for URI lookup
```

- `publishers.jsonld` is a single JSON-LD graph of [`schema:Organization`](https://schema.org/Organization) entries. Datasets reference a publisher by `@id` via `schema:creator`.
- Each file under `datasets/` describes one source as a [`schema:Dataset`](https://schema.org/Dataset) with one or more `schema:DataDownload` distributions.
- Each distribution’s `schema:potentialAction` entries point at the matching `.rq` files under `queries/search/` and `queries/lookup/`.

## Data model

Each terminology source is modelled as a [Schema.org Dataset](https://schema.org/Dataset).

Most of the dataset’s properties match the
[NDE Requirements for Datasets](https://netwerk-digitaal-erfgoed.github.io/requirements-datasets), with the following
additions specific to the Network of Terms:

- `schema:url` is used for the HTTP URI prefix of terms in the dataset, e.g. `http://vocab.getty.edu/aat/` for Getty
  resources. This prefix is needed when clients look up terms by their URI in the Network of Terms: the Network then has
  to know which source to consult to retrieve the term. If the dataset is a subset of a broader dataset in the same URI
  space (e.g. ‘Wikidata: persons’ is a subset of ‘Wikidata: all entities’), omit `schema:url`: only the
  broadest dataset declares the prefix, so that lookups resolve to it rather than to an arbitrary subset. A dataset
  that holds terms in more than one URI space declares `schema:url` once per prefix, for example the Rights thesaurus,
  which reuses the canonical Creative Commons and RightsStatements.org URIs alongside its own;
- `schema:inLanguage` is a required property;
- `schema:genre` is a required property, with values restricted to the list of [Termennetwerk onderwerpen](https://data.cultureelerfgoed.nl/termennetwerk/onderwerpen.html);
- `schema:mainEntityOfPage` is a required property;
- each distribution is a [`schema:DataDownload`](https://schema.org/DataDownload) with `schema:contentUrl` pointing at the SPARQL endpoint and `schema:encodingFormat` set to `application/sparql-query`;
- each distribution has two or more [`schema:potentialAction`](https://schema.org/potentialAction)s:
  - a [`schema:SearchAction`](https://schema.org/SearchAction) and
    a [`schema:FindAction`](https://schema.org/FindAction), both with a [`schema:query`](https://schema.org/query)
    property that points to the queries directory;
  - optionally, a number of [`schema:Action`](https://schema.org/Action)s that configure the features that the Network
    of Terms provides for the distribution, such as [Reconciliation](../reconciliation).

The [queries](catalog/queries) directory contains SPARQL queries for retrieving terms from the datasets. There are
two types of queries:

- [search queries](catalog/queries/search) find terms matching a textual string query input;
- [lookup queries](catalog/queries/lookup) retrieve a single term based on its URI.

## Contributing

### Adding a dataset

A terminology source can be added to the catalog when:

- the source is available as a public SPARQL endpoint;
- it publishes at least a URI and a label for each term;
- it complies with the [Requirements for terminologiebronnen](https://docs.nde.nl/requirements-terminologiebronnen/) (in Dutch).

To add it:

- If the dataset’s publisher isn’t in `catalog/publishers.jsonld` yet, add a `schema:Organization` entry for it.
- Create a `your-dataset.jsonld` file in the `catalog/datasets` directory and add a description. Use an existing dataset such as [`aat-materials.jsonld`](catalog/datasets/aat-materials.jsonld) as a template.
- Create a `your-dataset.rq` file in the `queries/search` directory and add your SPARQL search query. A SPARQL
  lookup query goes into the `queries/lookup` directory.
  - If your SPARQL server supports fulltext search relevance scores, you can return them as `vrank:simpleRank` values to
    have search results ordered by rank instead of the default, alphabetical order.
- [Run the tests](../../docs/tests.md) to make sure your dataset description conforms to the
  [dataset SHACL](shacl/dataset.jsonld).
- To try your queries locally, you can
  [run the GraphQL API](../graphql/README.md#for-network-of-terms-developers) with your catalog.

### Writing the SPARQL queries

Search and lookup queries are SPARQL `CONSTRUCT` queries that the Network of Terms executes against the source’s endpoint. At runtime the placeholders are substituted with the request’s input:

- `?query` – the search string, lowercased and trimmed (the default `OPTIMIZED` query mode), without a trailing `*`. Use it for `CONTAINS`, which matches any part of a label anyway.
- `?virtuosoQuery` – the same string with each token quoted and joined by `AND`, ready for Virtuoso’s `bif:contains`. A trailing `*` stays on the last token (`'bakk*'`) only if 4 or more letters or digits precede it, because Virtuoso refuses a shorter wildcard.
- `?fullTextQuery` – the search string, lowercased and trimmed, with a trailing `*` kept, for a full-text engine that reads `*` as a prefix operator, such as Wikidata’s `Search` and Jena’s `text:query`.
- `?foldedQuery` – the search string as lowercase words without diacritical marks (‘Desiré O’Brien’ becomes ‘desire o brien’), split on anything but letters and digits, and joined by single spaces. That is how QLever’s `ql:has-word` index stores words; letters that do not decompose, such as ł, ø and ß, are kept. It is folded in the `RAW` query mode too, drops a `*` wildcard, and is empty for a search string without letters or digits.
- `?foldedWord1` to `?foldedWord6` – the words of `?foldedQuery`, one per variable, for an index that takes one word at a time: `?label ql:has-word ?foldedWord1 ; ql:has-word ?foldedWord2 …`. Each is a constant to the endpoint, so each can use the index, where a word that the query splits off `?foldedQuery` cannot. A search with fewer words repeats its first word in the other variables; words beyond the sixth are left out.
- `?uris` in lookup queries – replaced by `VALUES ?uri { … }` with the URIs being looked up.
- `?datasetUri` in search queries – bound to the IRI of the dataset being searched.

#### One UNION branch per multi-valued property

A term’s labels, notes and related terms are each multi-valued and independent of one another. Joining them with
`OPTIONAL` makes the source return their cross-product, so the rows a term costs are the product of its values rather
than their sum: one richly-linked AAT term produced 658 rows on its own, which filled a `LIMIT` of 1000 before the
second term of a batch was reached, and the terms that did not fit were reported to the caller as not found.

So **give each independently multi-valued property its own branch of a `UNION`**:

```sparql
?uri a skos:Concept .

{
    { ?uri a skos:Concept }
    UNION { ?uri skos:prefLabel ?prefLabel }
    UNION { ?uri skos:altLabel ?altLabel }
    UNION {
        ?uri skos:broader ?broader_uri .
        ?broader_uri skos:prefLabel ?broader_prefLabel .
    }
}
```

Two things about that shape are easy to get wrong:

- **The group is not an `OPTIONAL`.** Wrap it in one and both Virtuoso and GraphDB stop applying the patterns outside
  the group to the branches inside it: Virtuoso drops branches outright, and GraphDB ignores an outer `VALUES ?language`
  and answers with labels in every language the source holds. Neither fails loudly; you get fewer or wrong triples.
- **The first branch repeats a pattern the term already matches**, `?uri a skos:Concept` above. Without it a term
  carrying none of the properties matches no branch at all and drops out of the result. Repeat a pattern that is
  required outside the group, or that the search query’s subquery has already matched.

Test a search query that gains such a group at the API’s default limit of 100, against the query before the change.
Behind `search/muziekschatten-personen.rq`’s `#LIMIT#` subquery, Virtuoso answered the group with more terms than the
limit allows (105 for 100), so that query reads the person’s dates, death place and nationality in `OPTIONAL`s of their
own instead, which multiply little because a person rarely has more than one of each. Virtuoso also evaluates a `BIND`
inside an `OPTIONAL` that matched nothing, so bind outside it, behind `IF(BOUND(…))`.

Keep related single-valued properties together in one `OPTIONAL` instead. Where a `BIND` or `COALESCE` combines
variables from several blocks – a preferred label built from `schema:familyName` and `schema:givenName`, say – they have
to stay in one block, because a `UNION` would leave one side unbound; `lookup/muziekschatten-personen.rq` and four
others do this, and say so. Single-valued properties do not multiply, so there is nothing to gain there anyway.

#### Attributing terms to the right dataset

Several datasets may share a terms URI prefix (`schema:url`), for example when one thesaurus is published as multiple
sub-datasets. A URI lookup can then only be routed by prefix to one of them, so **lookup queries should construct
`?uri skos:inScheme ?datasetUri`** with `?datasetUri` bound to the IRI of the dataset that the term belongs to – either
from the source’s own `skos:inScheme` statements, or from a `VALUES` clause that maps the term’s type to a dataset IRI.
The Network of Terms uses that triple to attribute the term to its own dataset instead of the one the prefix pointed at.

#### Terms that denote a place

A query whose terms denote places should type them `schema:Place` and construct what SKOS cannot
state. The term’s position in the place hierarchy is not part of that: it stays on `skos:broader`
and `skos:narrower`, so a place is never also stated with `schema:containedInPlace`.

```sparql
?uri a skos:Concept , schema:Place ;
    schema:name ?name ;
    schema:additionalType ?featureCode ;
    schema:geo ?geo .
?geo a schema:GeoCoordinates ;
    schema:latitude ?latitude ;
    schema:longitude ?longitude ;
    schema:addressCountry ?countryCode .
```

- `schema:name` is the place’s own name, language-tagged, and nothing else. Where a source
  disambiguates homonyms by appending to the label – GeoNames’ `Bergen (NL)` – that suffix belongs
  on `skos:prefLabel` and not here, and the country it disambiguates by belongs in
  `schema:addressCountry`.
- The coordinates and the country hang off a `schema:geo` node, because `schema:addressCountry`
  does not have `schema:Place` in its domain. `schema:GeoCoordinates` is the only class that takes
  all three, and it is also where `schema:elevation` would go.
- **Mint the `schema:geo` node as an IRI derived from the term’s, not as a blank node.** A blank
  node in a `CONSTRUCT` template is minted once per solution row, and a term with many labels and
  parents carries hundreds of them. `BIND(IRI(CONCAT(STR(?uri), "#geo")) AS ?geo)` gives one node
  per term. The Network of Terms reads the coordinates through it and never returns the IRI.
- `schema:additionalType` is what kind of place this is, in the source’s own vocabulary – a
  GeoNames feature code, a Wikidata class. Construct the **URI**, not a name: the Network of Terms
  harmonises no vocabulary here, and a client either recognises it or joins to it itself. If the
  source names that URI as well, construct the name too and the API returns it alongside. Either
  `schema:name` or `skos:prefLabel` will do, since a vocabulary names its own classes as it sees
  fit; the GeoNames ontology uses `skos:prefLabel`.
- Stating the coordinates flat on the term is still read as-is, for sources that predate the node.
  Each property falls back separately, so a source may add a `schema:geo` node for the country
  alone and leave its coordinates where they are.

#### Terms that denote a person

A query whose terms denote persons should type them `schema:Person` and construct what SKOS cannot
state. The person’s full names are not part of that: they stay on `skos:prefLabel` and
`skos:altLabel`, and alignments to other authorities on `skos:exactMatch`. Keep composing
`skos:scopeNote` as the source did before, since clients read it today.

```sparql
?uri a skos:Concept , schema:Person ;
    schema:givenName ?givenName ;
    schema:familyName ?familyName ;
    schema:birthDate ?birthDate ;
    schema:deathDate ?deathDate ;
    schema:birthPlace ?birthPlace ;
    schema:deathPlace ?deathPlace ;
    schema:hasOccupation ?occupation ;
    schema:nationality ?nationality ;
    schema:gender ?gender ;
    schema:parent ?parent ;
    schema:children ?child ;
    schema:spouse ?spouse ;
    schema:sibling ?sibling ;
    schema:description ?description .
?birthPlace schema:name ?birthPlaceName .
?spouse schema:name ?spouseName .
```

- Every property is optional, and a term gets a `person` node in the API as soon as any of them is
  constructed. `schema:givenName` and `schema:familyName` only where the source states the split
  itself; never cut a whole name in the query.
- **Construct dates as the source states them**; the query package turns each into an
  [EDTF](https://www.loc.gov/standards/datetime/) string with
  [`@lde/date-normalization`](https://www.npmjs.com/package/@lde/date-normalization). A valid
  ISO 8601 or EDTF date passes as it is, without a time of day or time zone, a catalogue notation such as `ca. 1548`, `16XX` or
  `1710/11` is repaired (`1548~`, `16XX`, `1710/1711`), and a value it cannot read without
  guessing, such as `voor 1721`, is left out. So do not filter or rewrite dates in the query.
  Wikidata states every date as a full timestamp, with its precision apart; its queries cut
  the timestamp to the year, month or day it is precise to, and leave out anything coarser.
- A place or nationality is an **entity** the source mentions. Construct the source’s own **URI**
  where it has one, and name it with `schema:name` or `skos:prefLabel` as for
  `schema:additionalType` above. Where the source only has a name, construct the literal as the
  object itself; the API returns it as an entity with a name and no URI. Each object is one
  entity, so construct one per thing the source mentions, and where a source states several
  places, they are read as alternatives it could not decide between. RKDartists states a place
  or nationality as a URI beside Dutch and English literals with nothing pairing them, so its
  queries name the URI with the literals only when the person has one, and construct the
  literals as entities of their own otherwise.
- A gender is an entity too. Construct the source’s own value: `schema:Male` and `schema:Female`
  in either Schema.org namespace come out of the API as `https://schema.org/Male` and
  `https://schema.org/Female`, and any other URI or literal as the source states it. Where a
  source spells out those two as words, as Regiotermen Fryslân (`mannelijk`), The House of
  Legacies (`Man`) and WO2-biografieën (`Man`, `male`) do, the query constructs the Schema.org
  URIs instead.
- A family member is a **person the source identifies**: construct the relative’s URI and name it
  with `schema:name` or `skos:prefLabel`. A literal is not read as a relative, since what sources
  state there is a sentence about one – the NTA’s `vanaf 1607, echtgenoot van: …` – rather than a
  name. A source that puts a `schema:Role` between the person and the relative, as STCN does for
  printers, may construct the role as it is: the relation repeated on the role reaches the
  relative, as for an occupation below.
  PiCo states a relation in two places: as a role in a record on the observation, and as
  `schema:parent`, `schema:children`, `schema:spouse` or `schema:sibling` between
  reconstructions. Construct the latter, which links persons rather than mentions.
- An occupation is read as Schema.org’s **`Role`**, so a source has three ways to state one. A URI
  is an occupation the source identifies, named as above; a literal is a role the source only
  names (`roleName`), which is also where a `schema:jobTitle` goes, as HOL and WO2-biografieën
  state one; and a `schema:Role` node carries the period, with `schema:hasOccupation`
  repeated on it to reach the occupation, or `schema:roleName` where there is none:

  ```sparql
  ?uri schema:hasOccupation ?role .
  ?role a schema:Role ;
      schema:hasOccupation ?occupation ;   # or schema:roleName ?roleName
      schema:startDate ?startDate ;
      schema:endDate ?endDate .
  ```

  Mint the role node as an IRI derived from the term’s, as for `schema:geo`; a blank node is read
  too, but is minted once per solution row. A literal on the role’s `schema:hasOccupation` names
  the role, as it would on the term. RKDartists states an
  occupation’s IRI and its Dutch and English labels as parallel values with nothing pairing them,
  which is why its occupations are literals: pairing them would assign every label to every IRI.

- A **description** is a statement the source makes about the person in prose. Construct one
  `schema:description` per statement, as the source states it, beside the `skos:scopeNote` the
  query composes: a client that wants the statements apart cannot split a scopeNote that joined
  them. RKDartists labels each remark with its subject (`Names remark: …`, `Family relations: …`),
  and the label stays in the value.
- One `UNION` branch per property, since each is multi-valued on its own: a person with seven
  occupations, five alternate names and seven alignments is 19 rows that way and 245 as
  `OPTIONAL`s.
- Both Schema.org namespaces are read, so keep the one the source uses.

#### Terms that denote an organization

A query whose terms denote organizations should type them `schema:Organization` and construct
what SKOS cannot state, in Schema.org’s organization properties. The organization’s names stay on
`skos:prefLabel` and `skos:altLabel`, and alignments to other authorities on `skos:exactMatch`.

```sparql
?uri a skos:Concept , schema:Organization ;
    schema:additionalType ?kind ;
    schema:foundingDate ?foundingDate ;
    schema:dissolutionDate ?dissolutionDate ;
    schema:location ?place , ?address ;
    schema:parentOrganization ?parent ;
    schema:event ?activity ;
    schema:description ?description .
?kind schema:name ?kindName .
?place schema:name ?placeName .
?address a schema:PostalAddress ;
    schema:addressLocality ?locality ;
    schema:addressCountry ?countryCode .
?parent schema:name ?parentName .
?activity a schema:Event ;
    schema:startDate ?startDate ;
    schema:endDate ?endDate ;
    schema:location ?place .
```

- Every property is optional, and a term gets an `organization` node in the API as soon as any of
  them is constructed. Dates are constructed as for a person.
- `schema:additionalType` is what kind of organization this is, a URI in the source’s own
  vocabulary, named as for a place.
- A **location** is a place the source links, by URI and named as above, or an address it states
  only as text: a `schema:PostalAddress` with `schema:addressLocality` and `schema:addressCountry`.
  An address’s own IRI is never returned, so the KB’s skolem IRIs can be constructed as they are.
  Leave out the street, postal code and post office box, which are contact details. An identical
  address stated twice is returned once.
- A **parent organization** is one the source identifies by URI; a literal is left out.
- A **period of activity** is a `schema:Event` on `schema:event`, with its dates and, where the
  source says, its place. It is not the organization’s existence, so never map it onto
  `schema:foundingDate` or `schema:dissolutionDate`. RKDartists states its periods as roles on
  `schema:hasOccupation` and `schema:workLocation`, which are Person-only; its queries construct
  each role as an event, and the place of a `schema:workLocation` role as the event’s and the
  organization’s `schema:location`.
- A **description** is a statement in prose, as for a person.
- One `UNION` branch per property, as for a person.

#### Full-text search

Plain `FILTER(CONTAINS(…))` scans every candidate literal on each request. **Prefer the endpoint’s native full-text index** so the federated query stays fast. Common patterns:

- **Apache Jena Fuseki** – [`text:query`](https://jena.apache.org/documentation/query/text-query.html), e.g. `(?uri ?score) text:query (<field> ?fullTextQuery 100)`.
- **GraphDB (Lucene plugin)** – `?uri luc:term ?fullTextQuery` for labels and IDs, `?uri luc:text ?fullTextQuery` to also include scope notes. See [full-text search](https://graphdb.ontotext.com/documentation/10.8/full-text-search.html).
- **GraphDB (Lucene connector)** – named indexes via `luc:query` / `luc:entities`; list configured connectors with `?cntUri luc:listConnectors ?cntStr`.
- **GraphDB (Elasticsearch connector)** – same pattern under the `elastic:` namespace.
- **OpenLink Virtuoso** – [`bif:contains`](https://docs.openlinksw.com/virtuoso/bifcontainsoptions/), e.g. `?label bif:contains ?virtuosoQuery`.
  Some Virtuoso services, such as KB’s (`data.bibliotheken.nl`) and RKD’s on TriplyDB, silently return no results for that triple-pattern form; use the function form `FILTER(<bif:contains>(?label, ?virtuosoQuery))` there. Other TriplyDB services, such as Adamlink’s and Muziekweb’s, accept both.
- **QLever** – `ql:has-word` on an index built with `--add-has-word-triples`, as in `search/aat.rq`. `?label ql:has-word ?foldedWord1` matches a whole word; for words that start with it, filter the indexed word, which QLever answers as a range lookup: `?label ql:has-word ?word1 . FILTER(STRSTARTS(?word1, ?foldedWord1))`. Give each word a subquery of its own and put those in one more subquery: in one group with the rest of the query, they took QLever seconds to plan. Tag literals with `STRLANG` after the `UNION` group, not inside a branch, or QLever tags every literal of that branch before joining it with the results.
- **Wikidata** – the `wikibase:mwapi` service with `mwapi:search` (titles) or `mwapi:srsearch` (full text). See the [Wikidata MWAPI manual](https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual/MWAPI).
