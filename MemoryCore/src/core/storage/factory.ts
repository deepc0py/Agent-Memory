/**
 * Storage Backend Factory — creates an IStorageBackend from configuration.
 *
 * Only the local filesystem backend ships with core. Deployments that need
 * object storage can implement IStorageBackend themselves and construct it
 * directly rather than going through this factory.
 */

import type { IStorageBackend, StorageBackendConfig, StorageLogger } from "./types.js";
import { LocalStorageBackend } from "./local-backend.js";

const TAG = "[storage][factory]";

/**
 * Create a storage backend instance based on configuration.
 *
 * @param config Backend configuration (type + backend-specific options)
 * @param logger Optional logger
 * @returns IStorageBackend instance
 */
export function createStorageBackend(
  config: StorageBackendConfig,
  logger?: StorageLogger,
): IStorageBackend {
  const rootDir = config.localRootDir ?? "./data/storage";
  logger?.info(`${TAG} Creating local storage backend: rootDir=${rootDir}`);
  return new LocalStorageBackend({ rootDir, logger });
}

/**
 * Create a local storage backend for development.
 * Convenience helper for quick local setup.
 */
export function createLocalStorageBackend(
  rootDir: string,
  logger?: StorageLogger,
): IStorageBackend {
  return new LocalStorageBackend({ rootDir, logger });
}
