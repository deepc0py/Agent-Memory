# 部署与集成指南（开源单机 / 云服务化）

> 📖 **本文档专门讲解部署形态、Hermes 集成与端到端验证。**
> 想了解插件的核心能力、配置参数、CLI 工具，请回到 **[主 README](README.md)**。

`agent-memory` 提供 **两种独立部署形态**，两种形态都能被外部 Agent（典型为 Hermes）通过 HTTP API 调用，并各自适配不同的部署规模与运维要求：

| 形态 | 后端存储 | 状态后端 | 多租户 | 适用场景 |
|------|----------|----------|--------|----------|
| **Standalone（开源单机版）** | SQLite + 本地文件 | 进程内 Map / Timer | 单空间 | 本地开发、单 Agent sidecar、Docker 一体化、离线部署 |
| **Service（多节点接线）** | SQLite + 本地文件（**节点本地**） | Redis（分布式锁 + 任务队列） | 多空间 per-`service_id` | 多租户接线；跨节点共享需自行实现存储后端，见下 |

```
L0  对话原始记录 (Conversation)    ← 自动写入
L1  原子化结构记忆 (Atomic Memory)  ← LLM 提取 + 去重
L2  场景块 (Scene Blocks)           ← LLM 场景抽取
L3  用户画像 (Persona)              ← LLM 人格合成
```

两种形态共享同一份 Gateway 二进制和同一套 v1/v2 HTTP API，只是配置和后端不同。切换形态只需调整 `TDAI_DEPLOY_MODE` 环境变量。

---

## 快速开始（3 步）

```bash
# 1. 进入 MemoryCore 并安装依赖
cd MemoryCore
npm install

# 2. 配置 LLM
export TDAI_LLM_API_KEY="your-api-key"
export TDAI_LLM_BASE_URL="https://api.deepseek.com/v1"
export TDAI_LLM_MODEL="deepseek-chat"

# 3. 启动 Gateway
npx tsx src/gateway/server.ts
```

Gateway 默认监听 `http://127.0.0.1:8420`，数据存储在 `~/.agent-memory/memory-tdai/`。

---

## 部署模式

### Standalone 模式（单机）

零外部依赖，所有数据本地存储。适用于：本地开发、单 Agent sidecar、Docker 一体化部署。

**存储**：SQLite（向量 + 记录） + 本地文件系统（L2/L3 文档）
**状态管理**：进程内 Map/Timer

#### 环境变量配置

```bash
# 必须 — LLM 配置
export TDAI_LLM_API_KEY="sk-xxx"
export TDAI_LLM_BASE_URL="https://api.deepseek.com/v1"   # 默认 https://api.openai.com/v1
export TDAI_LLM_MODEL="deepseek-chat"                     # 默认 gpt-4o
export TDAI_LLM_MAX_TOKENS=4096
export TDAI_LLM_TIMEOUT_MS=120000

# 可选 — 服务配置
export TDAI_GATEWAY_PORT=8420            # 监听端口，默认 8420
export TDAI_GATEWAY_HOST="127.0.0.1"    # 监听地址，默认 127.0.0.1
export TDAI_DATA_DIR="~/.agent-memory/memory-tdai"  # 数据目录
```

#### YAML 配置文件（可选）

配置文件搜索顺序：`$TDAI_GATEWAY_CONFIG` → `./tdai-gateway.yaml` → `<dataDir>/tdai-gateway.yaml`

```yaml
# tdai-gateway.yaml — Standalone 模式
server:
  port: 8420
  host: "127.0.0.1"

data:
  baseDir: "~/.agent-memory/memory-tdai"

llm:
  baseUrl: "https://api.deepseek.com/v1"
  apiKey: "${TDAI_LLM_API_KEY}"
  model: "deepseek-chat"
  maxTokens: 4096
  timeoutMs: 120000

# memory 配置（可选，都有合理默认值）
memory:
  capture:
    enabled: true
    excludeAgents: []
  recall:
    maxResults: 5
    scoreThreshold: 0.3
    strategy: "hybrid"            # hybrid / embedding / keyword
  embedding:
    enabled: true
    provider: "openai"            # none / openai / deepseek / qclaw
    baseUrl: "${TDAI_LLM_BASE_URL}"
    apiKey: "${TDAI_LLM_API_KEY}"
    model: "text-embedding-3-small"
    dimensions: 1536
  bm25:
    enabled: true
    language: "zh"
  pipeline:
    everyNConversations: 5
    enableWarmup: true
    l1IdleTimeoutMs: 30000
    l2IntervalMs: 300000
    l3IntervalMs: 600000
```

#### Docker 部署

```bash
# 纯 Gateway
docker run -d \
  -e TDAI_LLM_API_KEY="sk-xxx" \
  -e TDAI_LLM_BASE_URL="https://api.deepseek.com/v1" \
  -e TDAI_LLM_MODEL="deepseek-chat" \
  -e TDAI_GATEWAY_HOST="0.0.0.0" \
  -p 8420:8420 \
  -v tdai-data:/root/.agent-memory/memory-tdai \
  agentmemory/hermes-memory:latest
```

#### 数据目录结构

```
~/.agent-memory/memory-tdai/
  ├── vectors.db              # SQLite 向量数据库 (L0 + L1)
  ├── conversations/          # L0 对话原始 JSONL
  ├── records/                # L1 结构化记忆
  ├── scene_blocks/           # L2 场景 Markdown 文件
  ├── persona.md              # L3 用户画像
  └── checkpoint.json         # Pipeline 进度
```

---

### 多节点部署（deployMode=service）

`TDAI_DEPLOY_MODE=service` 打开多租户接线：Redis 状态后端（分布式锁 + 任务队列）、
MongoDB 元数据存储、严格 `instanceId` 校验与配额上报。

> ⚠️ **本 fork 不提供共享的记忆数据面。** 上游用腾讯云 TCVDB + COS 做跨节点共享，
> 这两个集成已被移除。现在每个节点的记忆向量库是**节点本地的 SQLite**、L2/L3 文档是
> **节点本地文件系统** —— 多副本部署时各节点各写各的，跨节点读不到对方的记忆。
>
> 需要真正的多节点共享，必须自行实现 `IMemoryStore`（`MemoryCore/src/core/store/types.ts`）
> 与 `IStorageBackend`（`MemoryCore/src/core/storage/types.ts`）并注入。接口是稳定的；
> SQLite 实现（`store/sqlite.ts`）和本地实现（`storage/local-backend.ts`）可作参考。
>
> 单节点部署不受影响：Redis / MongoDB 接线本身是可用的。

#### 环境变量配置

```bash
# ── 部署模式 ──
export TDAI_DEPLOY_MODE=service

# ── LLM（同 standalone） ──
export TDAI_LLM_BASE_URL="https://api.openai.com/v1"
export TDAI_LLM_API_KEY="sk-xxxx"
export TDAI_LLM_MODEL="gpt-4o"

# ── 服务端口 ──
export TDAI_GATEWAY_PORT=8420

# ── Redis（分布式状态后端） ──
export STATE_BACKEND=redis
export REDIS_HOST="redis.example.com"
export REDIS_PORT=6379
export REDIS_PASSWORD="xxxx"
export REDIS_KEY_PREFIX="tdai_memory_prod"

# ── 数据目录（每节点本地） ──
export TDAI_DATA_DIR="/var/lib/agent-memory"

# ── 可选调优 ──
export CONFIG_MAX_INSTANCES=1000            # 每进程缓存的 instance store 上限
```

#### YAML 配置文件

```yaml
# tdai-gateway.yaml — 多节点模式
deployMode: "service"

server:
  port: 8420

data:
  baseDir: "/var/lib/agent-memory"

stateBackend: "redis"
redis:
  host: "redis.example.com"
  port: 6379
  password: "xxxx"
  keyPrefix: "tdai_memory_prod"

instancePool:
  maxInstances: 1000
```


## Hermes 插件配置

提供两种 Hermes 插件，对应不同部署场景。

### v2 插件：`agent_memory_v2`（外部 Gateway）

连接已运行的 Gateway 服务（本地或远程），通过 v2 REST API 通信。适用于多 Agent 共享 Gateway、K8s 集群部署。

**安装插件**：

```bash
ln -s "$(pwd)/MemoryCore/hermes-plugin/memory/agent_memory_v2" \
      <hermes-agent>/plugins/memory/agent_memory_v2
```

**安装 Python SDK**：

```bash
pip install tdai-memory
```

**Hermes 配置** (`~/.hermes/config.yaml`)：

```yaml
memory:
  provider: agent_memory_v2
```

**环境变量**：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `TDAI_MEMORY_ENDPOINT` | `http://127.0.0.1:8420` | Gateway 服务地址 |
| `TDAI_MEMORY_API_KEY` | `""` | Bearer Token（service 模式必填） |
| `TDAI_MEMORY_SERVICE_ID` | `""` | 实例/空间 ID（多租户隔离键） |

**工具列表**：

| 工具 | 用途 | 参数 |
|------|------|------|
| `tdai_memory_search` | 搜索 L1 结构化记忆 | `query`(必填), `limit`(默认 5) |
| `tdai_conversation_search` | 搜索 L0 原始对话 | `query`(必填), `limit`(默认 5) |
| `tdai_read_scene` | 读取 L2 场景内容 | `scene_id`(必填) |

**特性**：基于 `tdai_memory` Python SDK (httpx)、Bearer Token 认证、多租户隔离、熔断器（5 次失败 → 60s 冷却）、线程安全。

---

### 选择建议

| 场景 | 推荐插件 | 部署模式 | Gateway |
|------|----------|----------|---------|
| 本地开发 / 单 Agent | `agent_memory` (v1) | standalone | 插件自动管理 |
| Docker 单容器 | `agent_memory` (v1) | standalone | 插件自动管理 |
| 多 Agent 共享记忆 | `agent_memory_v2` (v2) | service | 独立部署 |
| K8s 集群 | `agent_memory_v2` (v2) | service | K8s Service |
| 多租户 SaaS | `agent_memory_v2` (v2) | service | 多副本 + Redis |

---

## API 概览

### v1 API（Standalone 兼容）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/health` | 健康检查 |
| POST | `/recall` | 记忆召回（prefetch） |
| POST | `/capture` | 对话捕获（sync_turn） |
| POST | `/search/memories` | L1 记忆搜索 |
| POST | `/search/conversations` | L0 对话搜索 |
| POST | `/session/end` | 会话结束 + 刷新 |
| POST | `/seed` | 批量导入历史对话 |

### v2 API（多租户，需 Bearer Token + x-tdai-service-id）

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/v2/conversation/add` | L0 添加对话 |
| POST | `/v2/conversation/query` | L0 查询对话 |
| POST | `/v2/conversation/search` | L0 搜索对话 |
| POST | `/v2/conversation/delete` | L0 删除对话 |
| POST | `/v2/atomic/add` | L1 添加记忆 |
| POST | `/v2/atomic/query` | L1 查询记忆 |
| POST | `/v2/atomic/search` | L1 搜索记忆 |
| POST | `/v2/atomic/delete` | L1 删除记忆 |
| POST | `/v2/scenario/ls` | L2 列出场景 |
| POST | `/v2/scenario/read` | L2 读取场景 |
| POST | `/v2/scenario/write` | L2 写入场景 |
| POST | `/v2/scenario/rm` | L2 删除场景 |
| POST | `/v2/persona/read` | L3 读取画像 |
| POST | `/v2/persona/write` | L3 写入画像 |

---

## 配置参考

### 全部环境变量

| 变量 | 默认值 | 适用模式 | 说明 |
|------|--------|----------|------|
| **Gateway 基础** |
| `TDAI_DEPLOY_MODE` | `standalone` | 全部 | `standalone` 或 `service` |
| `TDAI_GATEWAY_PORT` | `8420` | 全部 | 监听端口 |
| `TDAI_GATEWAY_HOST` | `127.0.0.1` | 全部 | 监听地址 |
| `TDAI_DATA_DIR` | `~/.agent-memory/memory-tdai` | 全部 | 数据目录 |
| `TDAI_GATEWAY_CONFIG` | (搜索) | 全部 | 配置文件路径 |
| **LLM** |
| `TDAI_LLM_API_KEY` | `""` | 全部 | LLM API Key |
| `TDAI_LLM_BASE_URL` | `https://api.openai.com/v1` | 全部 | LLM API 地址 |
| `TDAI_LLM_MODEL` | `gpt-4o` | 全部 | 模型名称 |
| `TDAI_LLM_MAX_TOKENS` | `4096` | 全部 | 最大输出 token |
| `TDAI_LLM_TIMEOUT_MS` | `120000` | 全部 | LLM 请求超时 |
| **Service 模式** |
| `STATE_BACKEND` | (auto) | service | `redis` 或 `local` |
| `REDIS_HOST` | `127.0.0.1` | service | Redis 地址 |
| `REDIS_PORT` | `6379` | service | Redis 端口 |
| `REDIS_PASSWORD` | (无) | service | Redis 密码 |
| `REDIS_KEY_PREFIX` | `tdai_memory` | service | Redis key 前缀 |
| **调优** |
| `CONFIG_MAX_INSTANCES` | `1000` | service | 最大缓存实例数 |
| `SCANNER_SPACES` | `default` | service | Scanner 扫描空间列表 |
| `TDAI_SPACE_ID` | `default` | service | 当前空间 ID |

---

## 典型部署示例

### 示例 1：本地开发（最简）

```bash
export TDAI_LLM_API_KEY="sk-xxx"
export TDAI_LLM_BASE_URL="https://api.deepseek.com/v1"
export TDAI_LLM_MODEL="deepseek-chat"
npx tsx src/gateway/server.ts
```

### 示例 2：Docker All-in-One（Hermes + Gateway）

```bash
docker run -d \
  -e MODEL_API_KEY="sk-xxx" \
  -e MODEL_BASE_URL="https://api.deepseek.com/v1" \
  -e MODEL_NAME="deepseek-chat" \
  -p 8420:8420 \
  -v hermes-data:/home/agentuser \
  agentmemory/hermes-memory:latest
```

### 示例 3：多 Agent + 共享 Gateway

```bash
# 1. 启动 Gateway（service 模式）
cd MemoryCore
TDAI_DEPLOY_MODE=service \
TDAI_GATEWAY_PORT=3100 \
TDAI_GATEWAY_HOST=0.0.0.0 \
STATE_BACKEND=local \
npx tsx src/gateway/server.ts

# 2. 每个 Hermes Agent 配置不同的 service_id
# Agent A:
export TDAI_MEMORY_ENDPOINT="http://gateway-host:3100"
export TDAI_MEMORY_API_KEY="shared-key"
export TDAI_MEMORY_SERVICE_ID="agent-code-assistant"

# Agent B:
export TDAI_MEMORY_ENDPOINT="http://gateway-host:3100"
export TDAI_MEMORY_API_KEY="shared-key"
export TDAI_MEMORY_SERVICE_ID="agent-customer-support"
```

### 示例 4：K8s 生产部署

参考 `MemoryCore/deploy/k8s/tdai-memory.yaml`（Gateway + Redis Cluster）和 `MemoryCore/deploy/k8s/multi-hermes.yaml`（多 Hermes Agent 编排）。

---

## 端到端验证（E2E）

> ⚠️ **本仓库不含测试代码。** 上游的 `__tests__/` 目录（E2E 脚本、standalone/service
> 冒烟测试）没有随开源发布一起提供，相关 npm script 也已从 `package.json` 移除。
> 下面是手动验证 standalone 部署的最小步骤。

```bash
cd MemoryCore
npm install --legacy-peer-deps
npx tsx src/gateway/server.ts &

# 健康检查
curl -s localhost:8420/health | jq

# 写入一轮对话
curl -s -X POST localhost:8420/v2/conversation/add \
  -H 'Content-Type: application/json' \
  -d '{"session_id":"smoke-1","messages":[{"role":"user","content":"我用 Postgres 做主库"}]}' | jq

# 检索
curl -s -X POST localhost:8420/v2/memory/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"数据库","limit":5}' | jq
```
