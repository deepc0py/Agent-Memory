# Fork notes

This repository is a fork of
[Tencent/TencentDB-Agent-Memory](https://github.com/Tencent/TencentDB-Agent-Memory)
(MIT, Copyright © 2026 Tencent). The upstream `LICENSE` is retained unchanged, as
the MIT terms require.

The fork exists to run the memory system **entirely locally**, with no calls to
any Tencent Cloud service. This document records what was removed, what was kept,
and what was already broken in the upstream open-source drop before any of these
changes were made.

---

## 1. What called Tencent, and what happened to it

| Integration | Where | Status |
|---|---|---|
| **Tencent Cloud VectorDB (TCVDB)** | `MemoryCore/src/core/store/tcvdb{,-client,-skill-store}.ts` | **Removed.** Real, complete HTTP client (auth, retries, hybridSearch). Was an opt-in backend; `sqlite` was already the default. |
| **`@tencentdb-agent-memory/tcvdb-text`** | `MemoryCore/src/core/store/bm25-local.ts` | **Removed.** Local jieba/BM25 sparse encoder — no network, but consumed *only* by the TCVDB stores. SQLite keyword search is unaffected: it ranks with SQLite's own FTS5 `bm25()`. |
| **COS object storage (gateway)** | `MemoryCore/src/gateway/server.ts` (`SharedCosClient`, per-instance `CosStorageBackend`) | **Removed.** Every call site dynamically imported `src/integrations/cos/cos-backend.js`, a directory **absent from this repo** — so these paths already threw at runtime. |
| **COS STS file reader (SDKs)** | `sdk/.../src/cos.ts`, `sdk/.../cos.py` | **Removed.** Full Tencent COS V5 request-signing implementations. They fetched STS credentials from `POST /v2/cos/secret` — **an endpoint this gateway never implemented**, so `read_file()` was already non-functional. |
| **COS backend (proxy)** | `MemoryProxy/src/storage/cos-storage.ts`, `cos-types.ts` | **Removed.** Reachable only via `@context-proxy/cost-guard`, a private package that is **not published** (npm 404) and not vendored here. `getProxyStorage()` explicitly refuses to degrade from `cos`, so `backend: cos` could not start. |
| **"Shark" config service** | `MemoryCore/src/core/instance-config-provider.ts`, gateway `shark.*` config | **Removed.** Internal Tencent credential/config plane supplying per-instance VDB + COS credentials. |
| **`cos-nodejs-sdk-v5`** | `MemoryCore` + `MemoryProxy` `package.json` | **Removed.** Declared as a dependency in both, **never imported** by any source file. |
| **`x-qcloud-transaction-id`** | `v2-router.ts`, `otlp-backend.ts` | **Removed.** Vendor tracing header; `x-request-id` is still honoured. |
| **`qclaw` embedding provider** | `config.ts`, `embedding.ts` | **Renamed** to `proxy`. The proxy-forwarding behaviour (`Remote-URL` header) is unchanged and vendor-neutral. |
| **Tencent LLM/registry endpoints** | docs, `.env.example`, YAML templates | **Replaced** with neutral placeholders (`api.openai.com`, `registry.example.com`). These were example values, not code. |
| **`memory_tencentdb` Hermes plugin** | `MemoryCore/hermes-plugin/` | **Removed**, along with its installer. |
| **CodeBuddy / WorkBuddy adapters** | `MemoryProxy` (~87 files) | **Kept** — see §4. |

## 2. What this changes for you

- **Storage is local, always.** SQLite (`sqlite-vec` for dense vectors, FTS5/BM25
  for keyword) plus the local filesystem for L2/L3 documents. This was already the
  default path; it is now the only path.
- **No loss of retrieval quality.** Hybrid search still works. The BM25 half is
  served by SQLite FTS5, which is independent of the removed Tencent tokenizer.
- **Renames**, all with backward compatibility where user state is involved:
  - data dir `~/.memory-tencentdb` → `~/.agent-memory`; env `MEMORY_TENCENTDB_ROOT`
    → `AGENT_MEMORY_ROOT`. Old spellings and the older `~/memory-tdai` layout are
    still honoured, so existing installs keep their store.
  - OpenClaw plugin id `memory-tencentdb` → `agent-memory`. The old id is still
    accepted for `plugins.slots.contextEngine`.
  - Packages `@tencentdb-agent-memory/*` → `@agent-memory/*`; Python
    `tencentdb_agent_memory` → `agent_memory`.
  - Agent tool `tdai_read_cos` → `tdai_read_file` (it was always backend-agnostic).
- **Removed without replacement:** the SDK `read_file()` / client-mode
  `tdai_read_file` tool. Both depended on the COS STS endpoint the gateway does not
  implement. The **in-process** `tdai_read_file` tool still works — it goes through
  `IStorageBackend` and resolves to local storage.
- **`deployMode: service` no longer gives you a shared data plane.** It still wires
  Redis state, MongoDB metadata, and quota reporting, but the memory store and file
  storage are now node-local. Genuine multi-node sharing requires implementing
  `IMemoryStore` and `IStorageBackend` against shared infrastructure. This is stated
  in `README.deployment.md` rather than papered over.

## 3. Security fixes made along the way

These are pre-existing upstream issues found during the audit, not consequences of
the removal:

1. **TypeScript SDK disabled TLS verification globally.** `HttpTransport` defaulted
   `rejectUnauthorized` to `false`, and on its fallback path executed
   `process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"` — a **process-global** setting.
   Importing the SDK and constructing a client silently disabled certificate
   verification for *every other HTTPS client in the host application*. Verification
   is now on by default; opting out is per-client and never touches the environment.
2. **Python SDK defaulted `verify=False`** on all four HTTP stubs, so every request
   accepted any certificate. Now `True`.
3. **Offload backend client hardcoded `rejectUnauthorized: false`** for all HTTPS
   requests. Now opt-in via `OFFLOAD_BACKEND_INSECURE_TLS=1`.

No hardcoded credentials were found anywhere in the repository.

## 4. Deliberately kept

**CodeBuddy / WorkBuddy adapters** (`MemoryProxy/src/agent-adapters/`, ~87 files).
CodeBuddy and WorkBuddy are Tencent products, but these adapters are *inbound*
client-compatibility shims: they let those clients talk to this proxy over the
OpenAI Responses API. They send nothing to Tencent. Removing them would delete
working functionality with no privacy or security benefit. Delete them if you don't
use those clients — nothing else depends on them.

## 5. Pre-existing problems this fork did *not* introduce

Worth knowing before you build on this:

- **There are no tests.** Zero test files across ~191k lines and 717 source files,
  in any component. `.gitignore` still references a `__tests__/` tree
  (`__tests__/soak/`, `__tests__/devcloud-multipod/`) that was stripped before
  release. Every `test`, `test:watch`, and `test:coverage` script is advertised but
  has nothing to run.
- **The code does not typecheck.** `MemoryCore` had **no `tsconfig.json` at all**;
  one was added here. It reports **211 errors** (228 before this fork's changes —
  the reduction is incidental, from deleted code). The build passes only because
  `tsdown`/rolldown strips types without checking them.
- **`src/integrations/` is entirely absent** — COS, Redis, observability, and the
  native OpenTelemetry adapters. All are loaded via dynamic `import()`, so they fail
  at runtime rather than at build time. `deployMode: service` explicitly throws
  without it.
- **15 of 25 npm scripts in `MemoryCore` pointed at files that don't exist**
  (`test:oss` → missing `vitest.oss.config.ts`, all `test:standalone:*`, all
  `smoke:skill:*`, `seed-v2`), including a `postinstall` that ran a missing patch
  script under `2>/dev/null || true` — silently. These have been removed.
- **`README.docker.md` claimed the project was "Proprietary — Tencent Cloud"**,
  contradicting the MIT `LICENSE`. Corrected to MIT.
- **`npm install` needs `--legacy-peer-deps`** (npm 10 fails with an internal
  `edgesOut` error otherwise), and there is no lockfile for `MemoryCore` or the SDKs.

## 6. Verification performed

- `MemoryCore`: typecheck compared file-by-file against a pre-change baseline —
  **211 errors vs 228, with no file gaining errors and no new file appearing**.
  `npx tsdown` builds.
- `MemoryProxy`: **5 errors vs 6 baseline**; the one that disappeared was inside the
  deleted COS factory code.
- SDKs: TypeScript SDK compiles clean (`tsc`); Python modules parse.
- YAML config templates re-validated with `yaml.safe_load`.

No runtime or end-to-end testing was possible — there are no tests, and no
Tencent-side services to test against.
