/**
 * Storage — barrel re-export for the storage abstraction layer.
 *
 * Exposes the backend interface, the local filesystem backend, and the
 * adapter that wraps them.
 */

// Types & interfaces
export type {
  IStorageBackend,
  StorageBackendConfig,
  StorageObject,
  PutObjectOptions,
  ListObjectsOptions,
  ListResult,
  ListEntry,
  StorageLogger,
} from "./types.js";
export { StoragePaths } from "./types.js";

// Default implementation
export { LocalStorageBackend } from "./local-backend.js";
export type { LocalStorageBackendOptions } from "./local-backend.js";
export { StorageAdapter } from "./adapter.js";

// Factory
export {
  createStorageBackend,
  createLocalStorageBackend,
} from "./factory.js";
