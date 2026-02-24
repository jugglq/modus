const DEFAULT_MAX_RESULTS = 5;
const DEFAULT_TIMEOUT_MS = 10_000;

export type SearchProvider = "disabled" | "duckduckgo" | "tavily";

export type SearchConfig = {
  provider: SearchProvider;
  maxResults: number;
  timeoutMs: number;
  apiKey?: string;
  baseUrl?: string;
};

export type SearchResult = {
  title: string;
  url: string;
  snippet: string;
  score?: number;
  provider: Exclude<SearchProvider, "disabled">;
};

export interface SearchClient {
  readonly provider: SearchProvider;
  readonly maxResults: number;
  search(query: string, maxResultsOverride?: number): Promise<SearchResult[]>;
}

const parsePositiveInt = (
  raw: string | undefined,
  fallback: number,
  fieldName: string
): number => {
  if (!raw || raw.trim().length === 0) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    throw new Error(`invalid_${fieldName}`);
  }

  return parsed;
};

const parseSearchProvider = (raw: string | undefined): SearchProvider => {
  if (!raw || raw.trim().length === 0) {
    return "disabled";
  }

  if (raw === "disabled" || raw === "duckduckgo" || raw === "tavily") {
    return raw;
  }

  throw new Error("invalid_search_provider");
};

export const resolveSearchConfigFromEnv = (): SearchConfig => {
  const provider = parseSearchProvider(process.env.SEARCH_PROVIDER?.trim());
  const maxResults = parsePositiveInt(
    process.env.SEARCH_MAX_RESULTS?.trim(),
    DEFAULT_MAX_RESULTS,
    "search_max_results"
  );
  const timeoutMs = parsePositiveInt(
    process.env.SEARCH_TIMEOUT_MS?.trim(),
    DEFAULT_TIMEOUT_MS,
    "search_timeout_ms"
  );
  const apiKey = process.env.SEARCH_API_KEY?.trim();
  const baseUrl = process.env.SEARCH_BASE_URL?.trim();

  if (provider === "tavily" && !apiKey) {
    throw new Error("missing_search_api_key");
  }

  const config: SearchConfig = {
    provider,
    maxResults,
    timeoutMs
  };

  if (apiKey) {
    config.apiKey = apiKey;
  }

  if (baseUrl) {
    config.baseUrl = baseUrl;
  }

  return config;
};

const withTimeout = async (
  timeoutMs: number,
  runRequest: (signal: AbortSignal) => Promise<Response>
): Promise<Response> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await runRequest(controller.signal);
  } finally {
    clearTimeout(timeout);
  }
};

const ensureHttpOk = async (response: Response, field: string): Promise<void> => {
  if (response.ok) {
    return;
  }

  const body = await response.text();
  const normalized = body.trim().slice(0, 512);
  throw new Error(`${field}:${response.status}:${normalized}`);
};

const normalizeSnippet = (raw: string | undefined): string => {
  if (!raw || raw.trim().length === 0) {
    return "(no snippet)";
  }

  return raw.trim();
};

type DuckTopic = {
  Text?: string;
  FirstURL?: string;
  Name?: string;
  Topics?: DuckTopic[];
};

const flattenDuckTopics = (topics: DuckTopic[]): DuckTopic[] => {
  const flat: DuckTopic[] = [];

  for (const topic of topics) {
    if (Array.isArray(topic.Topics)) {
      flat.push(...flattenDuckTopics(topic.Topics));
      continue;
    }

    flat.push(topic);
  }

  return flat;
};

const searchDuckDuckGo = async (
  query: string,
  maxResults: number,
  timeoutMs: number
): Promise<SearchResult[]> => {
  const url = new URL("https://api.duckduckgo.com/");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("no_html", "1");
  url.searchParams.set("skip_disambig", "1");

  const response = await withTimeout(timeoutMs, async (signal) => {
    return fetch(url, { method: "GET", signal });
  });
  await ensureHttpOk(response, "search_provider_error");

  const payload = (await response.json()) as {
    AbstractText?: string;
    AbstractURL?: string;
    Heading?: string;
    RelatedTopics?: DuckTopic[];
  };

  const results: SearchResult[] = [];
  if (payload.AbstractText && payload.AbstractURL) {
    results.push({
      title: payload.Heading?.trim() || query,
      url: payload.AbstractURL,
      snippet: normalizeSnippet(payload.AbstractText),
      provider: "duckduckgo"
    });
  }

  const relatedTopics = Array.isArray(payload.RelatedTopics) ? payload.RelatedTopics : [];
  const flattened = flattenDuckTopics(relatedTopics);
  for (const topic of flattened) {
    if (!topic.FirstURL || !topic.Text) {
      continue;
    }

    results.push({
      title: topic.Name?.trim() || topic.Text.split(" - ")[0]?.trim() || query,
      url: topic.FirstURL,
      snippet: normalizeSnippet(topic.Text),
      provider: "duckduckgo"
    });

    if (results.length >= maxResults) {
      break;
    }
  }

  return results.slice(0, maxResults);
};

const searchTavily = async (
  query: string,
  maxResults: number,
  timeoutMs: number,
  apiKey: string,
  baseUrl?: string
): Promise<SearchResult[]> => {
  const endpoint = `${baseUrl ?? "https://api.tavily.com"}/search`;

  const response = await withTimeout(timeoutMs, async (signal) => {
    return fetch(endpoint, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        query,
        max_results: maxResults,
        search_depth: "basic",
        include_answer: false,
        include_raw_content: false
      })
    });
  });
  await ensureHttpOk(response, "search_provider_error");

  const payload = (await response.json()) as {
    results?: Array<{
      title?: string;
      url?: string;
      content?: string;
      score?: number;
    }>;
  };

  const rows = Array.isArray(payload.results) ? payload.results : [];
  const mapped: SearchResult[] = [];

  for (const row of rows) {
    if (!row.url || !row.title) {
      continue;
    }

    const result: SearchResult = {
      title: row.title.trim(),
      url: row.url,
      snippet: normalizeSnippet(row.content),
      provider: "tavily"
    };

    if (typeof row.score === "number") {
      result.score = row.score;
    }

    mapped.push(result);
  }

  return mapped.slice(0, maxResults);
};

export const createSearchClient = (config: SearchConfig): SearchClient => {
  return {
    provider: config.provider,
    maxResults: config.maxResults,
    async search(query: string, maxResultsOverride?: number): Promise<SearchResult[]> {
      if (config.provider === "disabled") {
        return [];
      }

      const normalizedQuery = query.trim();
      if (normalizedQuery.length === 0) {
        return [];
      }

      const requestedMaxResults =
        typeof maxResultsOverride === "number" && maxResultsOverride > 0
          ? Math.floor(maxResultsOverride)
          : config.maxResults;
      const maxResults = Math.min(Math.max(requestedMaxResults, 1), 10);

      if (config.provider === "duckduckgo") {
        return searchDuckDuckGo(normalizedQuery, maxResults, config.timeoutMs);
      }

      const apiKey = config.apiKey;
      if (!apiKey) {
        throw new Error("missing_search_api_key");
      }

      return searchTavily(normalizedQuery, maxResults, config.timeoutMs, apiKey, config.baseUrl);
    }
  };
};
