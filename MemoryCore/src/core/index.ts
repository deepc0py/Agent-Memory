/**
 * TDAI Core — barrel re-export for core types and service facade.
 *
 * This module exports ONLY the host-neutral interfaces and the TdaiCore facade.
 * Host-specific adapters live in `../adapters/`.
 */

// Types & interfaces
export type {
  Logger,
  RuntimeContext,
  LLMRunParams,
  LLMRunner,
  LLMRunnerCreateOptions,
  LLMRunnerFactory,
  HostAdapter,
  CompletedTurn,
  RecallResult,
  CaptureResult,
  MemorySearchParams,
  ConversationSearchParams,
} from "./types.js";

// TdaiCore service facade
export { TdaiCore } from "./tdai-core.js";
export type { TdaiCoreOptions } from "./tdai-core.js";

// Store pool (per-instanceId Store instances)
export { StorePool } from "./store/store-pool.js";
export type { PooledStore, StorePoolOptions } from "./store/store-pool.js";

// Storage backend (local filesystem abstraction).
export {
  LocalStorageBackend,
  StoragePaths,
  StorageAdapter,
  createStorageBackend,
  createLocalStorageBackend,
} from "./storage/index.js";
export type {
  IStorageBackend,
  StorageBackendConfig,
  StorageObject,
  PutObjectOptions,
  ListObjectsOptions,
  ListResult,
  ListEntry,
  StorageLogger,
} from "./storage/index.js";
