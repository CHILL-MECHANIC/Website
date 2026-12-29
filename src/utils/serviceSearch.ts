// Local search over the existing service catalogue. No extra service list.

export interface SearchableService {
  id: string;
  name: string;
  description: string;
  price: number;
}

export interface SearchableCategory {
  type: string;
  title: string;
  description: string;
  services: SearchableService[];
}

export interface RankedService extends SearchableService {
  score: number;
}

export interface RankedCategory {
  type: string;
  title: string;
  description: string;
  showAll: boolean;
  allScore: number;
  services: RankedService[];
}

const MIN_FILTER_LENGTH = 3;

// Everyday names for categories that already exist in the catalogue.
const CATEGORY_SYNONYMS: Record<string, string[]> = {
  ac: ['ac', 'acs', 'air conditioner', 'air conditioners', 'air conditioning', 'airconditioner', 'split ac', 'window ac'],
  refrigerator: ['fridge', 'fridges', 'refrigerator', 'refrigerators', 'refrigeration'],
  'washing-machine': ['washing machine', 'washing machines', 'washer', 'washers', 'laundry machine', 'laundry machines', 'wm'],
  ro: ['ro', 'water purifier', 'water purifiers', 'purifier', 'purifiers', 'water filtration'],
  geyser: ['geyser', 'geysers', 'water heater', 'water heaters', 'heater', 'heaters'],
  microwave: ['microwave', 'microwaves', 'microwave oven'],
  'water-dispenser': ['water dispenser', 'water dispensers', 'dispenser', 'dispensers'],
  'deep-freezer': ['deep freezer', 'deep freezers', 'freezer', 'freezers'],
};

export function normalizeSearchText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

export function shouldFilterSuggestions(query: string) {
  return normalizeSearchText(query).length >= MIN_FILTER_LENGTH;
}

function tokensOf(value: string) {
  return normalizeSearchText(value).split(' ').filter(Boolean);
}

function singular(token: string) {
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

function maxDistance(length: number) {
  if (length < 4) return 0;
  if (length <= 6) return 1;
  return 2;
}

// Damerau-Levenshtein: insertions, deletions, substitutions, and adjacent swaps.
export function editDistance(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i++) dp[i][0] = i;
  for (let j = 0; j < cols; j++) dp[0][j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[a.length][b.length];
}

function fuzzyEquals(query: string, candidate: string) {
  const allowed = maxDistance(query.length);
  if (!allowed || Math.abs(query.length - candidate.length) > allowed) return false;
  return editDistance(query, candidate) <= allowed;
}

function missingLetters(query: string, candidate: string) {
  if (query.length < 4 || candidate.length <= query.length || candidate.length - query.length > 2) return false;
  let i = 0;
  for (const char of candidate) {
    if (char === query[i]) i += 1;
    if (i === query.length) return true;
  }
  return false;
}

function phraseHit(haystack: string, phrase: string) {
  const p = normalizeSearchText(phrase);
  if (!p) return false;
  if (` ${haystack} `.includes(` ${p} `)) return true;
  return p.length >= 2 && tokensOf(haystack).some(token => token.startsWith(p) || singular(token).startsWith(singular(p)));
}

function tokenMatch(queryToken: string, haystackTokens: string[], haystack: string): 'exact' | 'prefix' | 'partial' | 'fuzzy' | null {
  const query = singular(queryToken);
  if (!query) return null;
  if (haystackTokens.some(token => token === queryToken || singular(token) === query)) return 'exact';
  if (query.length >= 2 && haystackTokens.some(token => token.startsWith(queryToken) || singular(token).startsWith(query))) return 'prefix';
  if (query.length >= 3 && phraseHit(haystack, queryToken)) return 'partial';
  if (query.length >= 4 && haystackTokens.some(token => fuzzyEquals(query, singular(token)) || fuzzyEquals(queryToken, token) || missingLetters(query, singular(token)) || missingLetters(queryToken, token))) return 'fuzzy';
  return null;
}

function synonymPhrases(type: string) {
  return CATEGORY_SYNONYMS[type] || [];
}

function queryMatchesSynonym(query: string, phrases: string[]) {
  const q = normalizeSearchText(query);
  return phrases.some(phrase => {
    const p = normalizeSearchText(phrase);
    if (!p) return false;
    if (q === p) return true;
    if (p.length >= 4 && (p.startsWith(q) || fuzzyEquals(q, p) || missingLetters(q, p))) return true;
    const qTokens = tokensOf(q);
    const pTokens = tokensOf(p);
    return pTokens.length > 1 && qTokens.length === pTokens.length && pTokens.every(token => qTokens.some(qToken => qToken === token || singular(qToken) === singular(token) || (qToken.length >= 4 && fuzzyEquals(qToken, token))));
  });
}

function categoryTokenMatch(token: string, category: SearchableCategory) {
  return synonymPhrases(category.type).some(phrase => tokensOf(phrase).some(part => part === token || singular(part) === singular(token) || (token.length >= 4 && (part.startsWith(token) || fuzzyEquals(token, part) || missingLetters(token, part)))));
}

function tokenRelatesToCategory(token: string, category: SearchableCategory) {
  return categoryTokenMatch(token, category);
}

function categoryRelatesToQuery(query: string, category: SearchableCategory) {
  if (queryMatchesSynonym(query, synonymPhrases(category.type))) return true;
  return tokensOf(query).some(token => tokenRelatesToCategory(token, category));
}

function scoreName(query: string, name: string): number {
  const q = normalizeSearchText(query);
  const n = normalizeSearchText(name);
  if (!q || !n) return 0;
  if (n === q) return 1000;
  if (n.startsWith(q)) return 900;
  if (phraseHit(n, q)) return 800;

  const qTokens = tokensOf(q);
  const nameTokens = tokensOf(n);
  if (qTokens.length && qTokens.every(token => nameTokens.some(nameToken => nameToken === token || singular(nameToken) === singular(token)))) return 760;
  if (qTokens.length && qTokens.every(token => token.length >= 2 && nameTokens.some(nameToken => nameToken.startsWith(token) || singular(nameToken).startsWith(singular(token))))) return 720;

  const tokenKinds = qTokens.map(token => tokenMatch(token, nameTokens, n));
  if (tokenKinds.some(kind => !kind)) return 0;
  if (tokenKinds.every(kind => kind === 'exact' || kind === 'prefix' || kind === 'partial')) return 600;
  return 400;
}

function scoreServiceName(query: string, category: SearchableCategory, service: SearchableService) {
  const direct = scoreName(query, service.name);
  if (direct > 0) return direct;
  const qTokens = tokensOf(query);
  const rest = qTokens.filter(token => !tokenRelatesToCategory(token, category));
  const restQuery = rest.join(' ');
  if (!rest.length || rest.length === qTokens.length || restQuery.length < 2) return 0;
  return scoreName(restQuery, service.name);
}

function rankedGroup(category: SearchableCategory, services: RankedService[], best: number, categoryIndex: number) {
  return {
    type: category.type,
    title: category.title,
    description: category.description,
    showAll: false,
    allScore: 0,
    services,
    categoryIndex,
    best,
  };
}

export function rankServiceSuggestions(query: string, categories: SearchableCategory[]): RankedCategory[] {
  const nameMatches = categories.map((category, categoryIndex) => {
    const services = category.services
      .map((service, serviceIndex) => ({ ...service, score: scoreServiceName(query, category, service), serviceIndex }))
      .filter(service => service.score > 0)
      .sort((a, b) => b.score - a.score || a.serviceIndex - b.serviceIndex)
      .map(({ serviceIndex: _, ...service }) => service);
    return rankedGroup(category, services, services[0]?.score || 0, categoryIndex);
  }).filter(category => category.services.length > 0);

  if (nameMatches.length) {
    nameMatches.sort((a, b) => b.best - a.best || a.categoryIndex - b.categoryIndex);
    return nameMatches.map(({ categoryIndex: _, best: __, ...category }) => category);
  }

  return categories
    .filter(category => categoryRelatesToQuery(query, category))
    .map(category => ({
      type: category.type,
      title: category.title,
      description: category.description,
      showAll: false,
      allScore: 0,
      services: category.services.map(service => ({ ...service, score: 0 })),
    }));
}

export function catalogueFromDetails(details: Record<string, { title: string; description: string; services: SearchableService[] }>): SearchableCategory[] {
  return Object.entries(details).map(([type, category]) => ({
    type,
    title: category.title,
    description: category.description,
    services: category.services,
  }));
}
