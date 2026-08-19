/**
 * Store Factory — creates the storage backend and embedding service
 * based on plugin configuration.
 *
 * Backend:
 * - "sqlite": local SQLite + sqlite-vec (dense) + FTS5/BM25 (keyword)
 *
 * Keyword relevance is served by SQLite's own FTS5 `bm25()` ranking, so no
 * external tokenizer or vector service is required.
 */

import path from "node:path";
import type { MemoryTdaiConfig } from "../../config.js";
import type { IMemoryStore, IEmbeddingService, StoreLogger } from "./types.js";
import { VectorStore } from "./sqlite.js";
import { createEmbeddingService } from "./embedding.js";
import type { EmbeddingService } from "./embedding.js";

// Re-export for convenience
export type { IMemoryStore, IEmbeddingService, StoreLogger };

const TAG = "[memory-tdai][factory]";

export interface StoreBundle {
  store: IMemoryStore;
  embedding: IEmbeddingService;
  /** Snapshot of current store config for manifest writing. */
  storeSnapshot: import("../../utils/manifest.js").StoreConfigSnapshot;
}

/**
 * Create the storage backend and embedding service based on plugin configuration.
 *
 * @param config       Fully resolved plugin config.
 * @param options.dataDir    Plugin data directory.
 * @param options.logger     Logger instance.
 */
export function createStoreBundle(
  config: MemoryTdaiConfig,
  options: { dataDir: string; logger?: StoreLogger },
): StoreBundle {
  const { logger } = options;

  // ── Embedding service (only when enabled) ──
  let embeddingService: EmbeddingService | undefined;
  if (config.embedding.enabled && config.embedding.provider !== "local" && config.embedding.apiKey) {
    embeddingService = createEmbeddingService({
      provider: config.embedding.provider,
      baseUrl: config.embedding.baseUrl,
      apiKey: config.embedding.apiKey,
      model: config.embedding.model,
      dimensions: config.embedding.dimensions,
      sendDimensions: config.embedding.sendDimensions,
      maxInputChars: config.embedding.maxInputChars,
    }, logger);
  }

  // dimensions from config (0 when provider="none" → vec0 deferred)
  const dims = config.embedding.dimensions;
  const dbPath = path.join(options.dataDir, "vectors.db");
  const store = new VectorStore(dbPath, dims, logger);

  logger?.debug?.(
    `${TAG} Store created: backend=sqlite, dbPath=${dbPath}, dimensions=${dims}, ` +
    `embedding=${embeddingService ? "enabled" : "disabled"}`,
  );

  return {
    store,
    embedding: embeddingService as unknown as IEmbeddingService,
    storeSnapshot: {
      type: "sqlite",
      sqlitePath: path.relative(options.dataDir, dbPath),
    },
  };
}
