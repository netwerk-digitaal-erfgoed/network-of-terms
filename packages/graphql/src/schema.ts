export const schema = (languages: string[]) => `
  """
  A term source is a collection of terms.
  """
  type Source {
    uri: ID!
    name: String!
    alternateName: String
    description: String!
    creators: [Creator]!
    features: [Feature]!
    genres: [Genre]!
    inLanguage: [Language]!
    mainEntityOfPage: [String]!
    status: SourceStatus
  }

  """
  The organization that provides and manages one or more term sources.
  """
  type Creator {
    uri: ID
    name: String!
    alternateName: String!
  }
  
  """
  A feature available for a source.
  """
  type Feature {
    type: FeatureType!
    url: ID
  }

  enum FeatureType {
    "Reconciliation Service API."
    RECONCILIATION

    "Genre-based filtering of search results."
    GENRE_FILTER
  }
  
  """
  A genre (category) that a source provides terms about.
  """
  type Genre {
    uri: ID!
    name: String!
  }
  
  """
  The latest known status of the terminology source.
  """
  type SourceStatus {
    isAvailable: Boolean!
    lastChecked: String!
  }

  """
  A description of a concept or entity, expressed in the SKOS vocabulary.
  """
  type Term {
    uri: ID!
    prefLabel: [String]!
    altLabel: [String]!
    hiddenLabel: [String]!
    definition: [String]!
    "For the full definition of the term, use \`definition\` instead of \`scopeNote\`. The contents of \`scopeNote\` may change later."
    scopeNote: [String]!
    seeAlso: [String]!
    broader: [RelatedTerm]
    narrower: [RelatedTerm]
    related: [RelatedTerm]
    exactMatch: [RelatedTerm]

    "The place that this term denotes, if its source describes one. Null when the source describes no place, whether because the term denotes something else or because the source gives no details about the place."
    place: Place

    "The person that this term denotes, if its source describes one. Null when the source describes no person, whether because the term denotes something else or because the source gives no details about the person. Whether the node exists does not depend on the requested languages: a source that names things only in a language the client did not ask for yields a node with those fields empty."
    person: Person

    "The organization that this term denotes, if its source describes one. Null when the source describes no organization, whether because the term denotes something else or because the source gives no details about the organization. As for \`person\`, whether the node exists does not depend on the requested languages."
    organization: Organization
  }

  type RelatedTerm {
    uri: ID!
    prefLabel: [String]!
  }
  
  enum Language {
    ${languages.join(' ')}
  }

  type Query {
    "Query one or more sources for terms."
    terms(
      "List of URIs of sources to query."
      sources: [ID]!,

      "Optional list of genres to filter results within sources that support genre-based filtering."
      genres: [ID],

      "A literal search query, for example \`Rembrandt\`."
      query: String!,

      "The mode in which the literal search query (\`query\`) is interpreted before it is sent to the term sources."      
      queryMode: QueryMode = OPTIMIZED,
      
      "List of languages in which to return terms, in preferred order. If one or more languages are specified, terms are returned as \`TranslatedTerm\`s. The available languages depend on what each source provides (see \`Source.inLanguage\`). Terms are never excluded from the result: if a term has no labels in the requested languages, labels tagged ‘mul’ (default for all languages) are returned in the first requested language, untagged literals are returned as Dutch (\`nl\`), and otherwise the label field is empty."
      languages: [Language],
      
      "Maximum number of terms to return."
      limit: Int = 100,

      "Timeout period in milliseconds that we wait for sources to respond."
      timeoutMs: Int = 10000
    ): [TermsQueryResult]
    
    "List all sources that can be queried for terms."
    sources(
      "List of genre URIs to filter sources by."
      genres: [ID]
    ): [Source]
    
    "Look up terms by their URI."
    lookup(
      "List of term URIs."
      uris: [ID]!,
      
      "List of languages in which to return the term, in preferred order. If one or more languages are specified, any term found is returned as a \`TranslatedTerm\`. The available languages depend on what each source provides (see \`Source.inLanguage\`). Terms are never excluded from the result: if a term has no labels in the requested languages, labels tagged ‘mul’ (default for all languages) are returned in the first requested language, untagged literals are returned as Dutch (\`nl\`), and otherwise the label field is empty."
      languages: [Language],
      
      "Timeout period in milliseconds that we wait for sources to respond."
      timeoutMs: Int = 10000
    ): [LookupQueryResult]
  }
  
  """
  The mode in which the literal search query (\`query\`) is interpreted before it is sent to the term sources.
  """
  enum QueryMode {
    "Optimize search query input for term sources. The default."
    OPTIMIZED
    
    "Send the unaltered query input to the term sources. For advanced users that want to have full control over the search query."
    RAW
  }

  type TermsQueryResult {
    "The term source that provides the terms."
    source: Source!
    terms: [Term]! @deprecated(reason: "Use 'result' instead")
    result: TermsResult!
    
    "Response time in milliseconds."
    responseTimeMs: Int!
  }

  union TermsResult = Terms | TranslatedTerms | TimeoutError | ServerError

  type Terms {
    terms: [Term]
  }
  
  type TranslatedTerms {
    terms: [TranslatedTerm]
  }
  
  """
  A description of a concept or entity, expressed in the SKOS vocabulary, with labels in the requested languages.
  """
  type TranslatedTerm {
    uri: ID!
    prefLabel: [LanguageString]!
    altLabel: [LanguageString]!
    hiddenLabel: [LanguageString]!
    definition: [LanguageString]!
    scopeNote: [LanguageString]!
    seeAlso: [String]!
    broader: [TranslatedRelatedTerm]
    narrower: [TranslatedRelatedTerm]
    related: [TranslatedRelatedTerm]
    exactMatch: [TranslatedRelatedTerm]

    "The place that this term denotes, if its source describes one. Null when the source describes no place, whether because the term denotes something else or because the source gives no details about the place."
    place: Place

    "The person that this term denotes, if its source describes one. Null when the source describes no person, whether because the term denotes something else or because the source gives no details about the person. Whether the node exists does not depend on the requested languages: a source that names things only in a language the client did not ask for yields a node with those fields empty."
    person: Person

    "The organization that this term denotes, if its source describes one. Null when the source describes no organization, whether because the term denotes something else or because the source gives no details about the organization. As for \`person\`, whether the node exists does not depend on the requested languages."
    organization: Organization
  }

  """
  The place that a term denotes. It carries only what SKOS cannot state: the term’s position in the place hierarchy stays on \`broader\` and \`narrower\`.
  """
  type Place {
    "The place’s own name, in the requested languages. Unlike \`prefLabel\`, it is the name the source holds and nothing else, without any suffix a source appends to tell homonyms apart. It is language-tagged in the monolingual API too, because this node arrived after \`Term\`’s plain-string labels were frozen."
    name: [LanguageString]!

    "Latitude of the place, in the WGS 84 coordinate reference system."
    latitude: Float

    "Longitude of the place, in the WGS 84 coordinate reference system."
    longitude: Float

    "The country that the place is in, as an ISO 3166-1 alpha-2 code, for example \`NL\`. Where a source tells homonymous places apart by appending the country to \`prefLabel\`, this is that country as data."
    addressCountry: String

    "What kind of place this is, according to the source’s own vocabulary – a GeoNames feature code such as \`https://www.geonames.org/ontology#P.PPLA\`, for example. The vocabularies differ per source and the Network of Terms does not harmonise them, so a client either recognises the vocabulary or joins to it itself."
    additionalType: [AdditionalType]!
  }

  """
  A type from a vocabulary outside the Network of Terms, identified by its URI. \`name\` is empty unless the vocabulary is published with one, which most are not.
  """
  type AdditionalType {
    uri: ID!
    name: [LanguageString]!
  }

  """
  The person that a term denotes. It carries only what SKOS cannot state: the person’s full names stay on \`prefLabel\` and \`altLabel\`, and their alignments to other sources on \`exactMatch\`.
  """
  type Person {
    "The person’s given name, where the source states it apart from the family name. Empty where the source publishes the name whole; \`prefLabel\` carries the whole name either way."
    givenName: [LanguageString]!

    "The person’s family name, where the source states it apart from the given name."
    familyName: [LanguageString]!

    "Date of birth, as an EDTF string (Extended Date/Time Format, the Library of Congress profile of ISO 8601-1 and 8601-2): a date at whatever precision the source knows (\`1606\`, \`1606-07\`, \`1606-07-15\`), an interval (\`1606-07-15/1607\`), or a qualified date (\`1620~\` for circa, \`1643?\` for uncertain, \`139X\` for a decade). A valid date is returned as the source states it, without a time of day or time zone. A catalogue notation is repaired: \`ca. 1548\` becomes \`1548~\`, \`1710/11\` becomes \`1710/1711\`, \`17e eeuw\` becomes \`16XX\`. Null when the source states none, or only something that cannot be read as a date without guessing, such as \`voor 1721\`."
    birthDate: String

    "Date of death, in the same form as \`birthDate\`."
    deathDate: String

    "Where the person was born, as the entities the source mentions: identified by URI where the source links the place, by name alone where it does not. Several entries are alternatives the source could not decide between, as when the literature disagrees on a painter’s birthplace; they are not several places."
    birthPlace: [Entity]!

    "Where the person died, as for \`birthPlace\`."
    deathPlace: [Entity]!

    "What the person does or did, each as a role: the occupation as a term in the source’s vocabulary, or a role the source only names, with the period where the source states one."
    hasOccupation: [OccupationRole]!

    "The person’s nationality, as for \`birthPlace\`."
    nationality: [Entity]!

    "The person’s gender, as for \`birthPlace\`. Male and female are always \`https://schema.org/Male\` and \`https://schema.org/Female\`, whichever Schema.org namespace the source uses; any other gender is returned as the source states it."
    gender: [Entity]!

    "The person’s parents, each a person the source identifies by URI, with the names it gives them. A relative the source does not identify is left out: a sentence about one names no person."
    parent: [Reference]!

    "The person’s children, as for \`parent\`."
    children: [Reference]!

    "The person’s spouses, as for \`parent\`."
    spouse: [Reference]!

    "The person’s siblings, as for \`parent\`."
    sibling: [Reference]!

    "What the source says about the person in prose, in the requested languages: one entry per statement, passed through as the source states it. A source may label a statement with what it is about, as RKDartists does with \`Names remark:\`; the label is part of the value. Unlike \`scopeNote\`, which a source may assemble from several of these and from the person’s dates, each entry is one statement."
    description: [LanguageString]!
  }

  """
  The organization that a term denotes. It carries only what SKOS cannot state: the organization’s names stay on \`prefLabel\` and \`altLabel\`, and its alignments to other sources on \`exactMatch\`.
  """
  type Organization {
    "What kind of organization this is, according to the source’s own vocabulary, as on \`Place\`."
    additionalType: [AdditionalType]!

    "When the organization was founded, as an EDTF string like \`Person.birthDate\`. Null when the source states none."
    foundingDate: String

    "When the organization was dissolved, as an EDTF string. Null when the source states none."
    dissolutionDate: String

    "Where the organization is or was, as the places the source mentions."
    location: [Location]!

    "The organizations it belongs to, each one the source identifies by URI, with the names it gives them. An organization the source only names is left out."
    parentOrganization: [Reference]!

    "When, and where the source says, the organization was active: one entry per period the source states, ordered by when it began. A period of activity is not the organization’s existence, which \`foundingDate\` and \`dissolutionDate\` date: a source may date the activity under an earlier name, or only one of the organization’s kinds of work."
    event: [Event]!

    "What the source says about the organization in prose, as for \`Person.description\`."
    description: [LanguageString]!
  }

  """
  A place, identified by URI where the source links it, with the names its vocabulary gives it; or an address the source states only as text, in which case \`uri\` is null. Where the URI belongs to a source the Network of Terms covers, \`lookup\` resolves it to a term.
  """
  type Location {
    uri: ID

    "The place’s names, in the requested languages; for an address, its locality."
    name: [LanguageString]!

    "The country, as an ISO 3166-1 alpha-2 code like \`Place.addressCountry\`. Null when the source states none."
    addressCountry: String
  }

  """
  A period in which an organization was active, in the shape of Schema.org’s \`Event\`.
  """
  type Event {
    "When the period began, as an EDTF string like \`Person.birthDate\`. Null when the source states no beginning."
    startDate: String

    "When the period ended, as an EDTF string. Null when the source states no end."
    endDate: String

    "Where the organization was active in this period. Empty when the source states only when."
    location: [Location]!
  }

  """
  Something a source refers to by URI, with whatever names its vocabulary publishes for it – the shape of an \`exactMatch\`, which always has a URI and sometimes labels. The vocabularies differ per source and the Network of Terms does not harmonise them, but where the URI belongs to a source the Network of Terms covers – a GeoNames or Wikidata place, say – \`lookup\` resolves it to a term.
  """
  type Reference {
    uri: ID!
    name: [LanguageString]!
  }

  """
  Something a source mentions. Identified by a URI where the source links it, with the names its vocabulary gives it; by name alone where it does not, in which case \`uri\` is null and each name the source states is an entity of its own, since nothing tells its names in two languages for one thing apart from its names for two. Where the URI belongs to a source the Network of Terms covers – a GeoNames or Wikidata place, say – \`lookup\` resolves it to a term.
  """
  type Entity {
    uri: ID
    name: [LanguageString]!
  }

  """
  What a person does or did, in the shape of Schema.org’s \`Role\`. At least one of \`occupation\` and \`roleName\` is set: the occupation where the source identifies it as a term, the role’s own name where the source only names it. A period is given where the source states one; an occupation without a period leaves both dates null.
  """
  type OccupationRole {
    "The occupation, as a term in the source’s own vocabulary, with whatever names the source gives it. Null where the source only names the role."
    occupation: Reference

    "The role’s own name, in the requested languages. Empty where the source identifies the occupation as a term instead."
    roleName: [LanguageString]!

    "When the role began, as an EDTF string like \`birthDate\`. Null where the source states no period."
    startDate: String

    "When the role ended, as an EDTF string. Null where the source states no period or the role is current."
    endDate: String
  }
  
  type TranslatedRelatedTerm {
    uri: ID!
    prefLabel: [LanguageString]!
  }
  
  type LanguageString {
    language: Language!
    value: String!
  }

  type LookupQueryResult {
    "The term’s URI."
    uri: ID!

    "The term source that provides the term or an error if no source could be found."
    source: SourceResult!

    "The term if the lookup succeeded; an error otherwise."
    result: LookupResult!
    
    "Response time in milliseconds."
    responseTimeMs: Int!
  }

  union SourceResult = Source | SourceNotFoundError

  union LookupResult = Term | TranslatedTerm | NotFoundError | TimeoutError | ServerError

  """
  The term source failed to respond within the timeout period.
  """
  type TimeoutError implements Error {
    message: String!
  }

  """
  The term source responded with an error.
  """
  type ServerError implements Error {
    message: String!
  }

  """
  No source could be found that can provide the term.
  """
  type SourceNotFoundError implements Error {
    message: String!
  }

  """
  The term could not be found.
  """
  type NotFoundError implements Error {
    message: String!
  }

  interface Error {
    message: String!
  }
`;
