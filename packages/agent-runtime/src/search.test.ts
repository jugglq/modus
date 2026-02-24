import assert from "node:assert/strict";
import test from "node:test";

import { createSearchClient, resolveSearchConfigFromEnv } from "./search.js";

const withEnv = async (
  values: Partial<Record<string, string | undefined>>,
  runCase: () => Promise<void> | void
) => {
  const originals = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    originals.set(key, process.env[key]);

    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  try {
    await runCase();
  } finally {
    for (const [key, value] of originals.entries()) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
};

test("resolveSearchConfigFromEnv defaults to disabled provider", async () => {
  await withEnv(
    {
      SEARCH_PROVIDER: undefined,
      SEARCH_MAX_RESULTS: undefined,
      SEARCH_TIMEOUT_MS: undefined,
      SEARCH_API_KEY: undefined,
      SEARCH_BASE_URL: undefined
    },
    () => {
      const config = resolveSearchConfigFromEnv();
      assert.equal(config.provider, "disabled");
      assert.equal(config.maxResults, 5);
      assert.equal(config.timeoutMs, 10_000);
    }
  );
});

test("resolveSearchConfigFromEnv validates tavily api key", async () => {
  await withEnv(
    {
      SEARCH_PROVIDER: "tavily",
      SEARCH_API_KEY: undefined
    },
    () => {
      assert.throws(() => {
        resolveSearchConfigFromEnv();
      }, /missing_search_api_key/);
    }
  );
});

test("resolveSearchConfigFromEnv validates max results", async () => {
  await withEnv(
    {
      SEARCH_PROVIDER: "disabled",
      SEARCH_MAX_RESULTS: "0"
    },
    () => {
      assert.throws(() => {
        resolveSearchConfigFromEnv();
      }, /invalid_search_max_results/);
    }
  );
});

test("disabled search provider always returns empty results", async () => {
  const client = createSearchClient({
    provider: "disabled",
    maxResults: 5,
    timeoutMs: 10_000
  });

  const results = await client.search("best suv in china");
  assert.deepEqual(results, []);
});

test("duckduckgo search maps abstract and related topics", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    assert.match(url, /duckduckgo\.com/);
    assert.match(url, /format=json/);
    assert.match(url, /q=big(\+|%20)suv/);

    return new Response(
      JSON.stringify({
        AbstractText: "Primary abstract result",
        AbstractURL: "https://example.com/primary",
        Heading: "Primary Heading",
        RelatedTopics: [
          { Text: "Li Auto L6 - details", FirstURL: "https://example.com/l6" },
          {
            Name: "Nested group",
            Topics: [{ Text: "Aito M7 - details", FirstURL: "https://example.com/m7" }]
          }
        ]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  try {
    const client = createSearchClient({
      provider: "duckduckgo",
      maxResults: 2,
      timeoutMs: 10_000
    });

    const results = await client.search("big suv");
    assert.equal(results.length, 2);
    assert.equal(results[0]?.title, "Primary Heading");
    assert.equal(results[0]?.provider, "duckduckgo");
    assert.equal(results[1]?.url, "https://example.com/l6");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("tavily search maps provider response", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    assert.equal(headers.authorization, "Bearer test-search-key");
    const body = JSON.parse(String(init?.body ?? "{}")) as { query: string; max_results: number };
    assert.equal(body.query, "china nev suv");
    assert.equal(body.max_results, 3);

    return new Response(
      JSON.stringify({
        results: [
          {
            title: "Candidate A",
            url: "https://example.com/a",
            content: "A summary",
            score: 0.91
          },
          {
            title: "Candidate B",
            url: "https://example.com/b",
            content: "B summary",
            score: 0.86
          }
        ]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  try {
    const client = createSearchClient({
      provider: "tavily",
      apiKey: "test-search-key",
      maxResults: 3,
      timeoutMs: 10_000,
      baseUrl: "https://api.tavily.com"
    });

    const results = await client.search("china nev suv");
    assert.equal(results.length, 2);
    assert.equal(results[0]?.provider, "tavily");
    assert.equal(results[0]?.score, 0.91);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
