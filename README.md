[![npm version](https://img.shields.io/npm/v/%40vaernjs%2Fvaern.svg)](https://www.npmjs.com/package/@vaernjs/vaern)
[![CI](https://github.com/vaernjs/vaern/actions/workflows/ci.yml/badge.svg)](https://github.com/vaernjs/vaern/actions/workflows/ci.yml)
[![licence](https://img.shields.io/github/license/vaernjs/vaern.svg)](./LICENSE)

# vaern

Vaern is an agent-native JavaScript and TypeScript runtime. It is being built so that capability sandboxing, replayable runs and data-residency enforcement live in the engine instead of in libraries. Maintained by DEVLOGIX TECHNOLOGY (PRIVATE) LIMITED (DevLogix).

## Status

**Latest release: v0.1.0, published 12 December 2026.** This is an early native runtime: the API surface is small and will change before v1.0. `@vaernjs/vaern` on npm ships the `vaern` binary for Linux x64 and arm64, macOS x64 and arm64, and Windows x64.

Of the four guarantees Vaern is built for, three ship today and one does not exist yet. The sandbox's limits are in its row:

| Guarantee | State in v0.1.0 |
|---|---|
| `agent()` and `tool()` built into the runtime (`vaern:ai`) | Shipped, with budgets the runtime enforces |
| Replayable runs: recorded effects served back by `vaern replay` | Shipped; [docs/journal.md](./docs/journal.md) says what a replay does and does not reproduce |
| Capability sandboxing from a `vaern.toml` policy | Shipped as allow and deny lists for file reads and writes, network hosts, environment variables and the programs started as MCP servers. A capability the file leaves out stays unrestricted, and `import`, `serve()` listeners and what a started server does are not governed; [docs/subset.md](./docs/subset.md#vaerntoml) has the rules |
| Data-residency enforcement | Not implemented |

### Works today

- `vaern run <file>` for JavaScript and TypeScript. Types are stripped at load time and stack traces keep their line and column numbers. `enum`, `namespace` and decorators are rejected with a `file:line:col` error, because they emit runtime code that type stripping cannot produce.
- Relative ES module imports, and ES module packages already installed in `node_modules`.
- `console`, `setTimeout` and `setInterval`, `queueMicrotask`, `process.argv`, `process.env` and `process.exit()`.
- `fetch` with `Headers`, `Request`, `Response`, `AbortController`, redirects and timeouts; `URL`, `URLSearchParams`, `TextEncoder` and `TextDecoder`.
- `serve()` from `vaern:http`, an HTTP server with Web-standard `Request` and `Response` and streamed bodies.
- Whole-file `readFile`, `writeFile` and `appendFile` from `vaern:fs`, and the same calls under `node:fs` and `node:fs/promises`.
- A `vaern.toml` policy, found by walking up from the script, that limits which files a run reads and writes, which hosts `fetch` and model calls reach, which variables `process.env` shows and which programs `connect()` starts. A refusal throws `PermissionDeniedError` naming the rule, and is journalled and replayed.
- `model()`, `tool()` and `agent()` from `vaern:ai`, against any OpenAI-compatible chat endpoint, on a cloud service or on your own machine. No model call or tool effect is dispatched unless its reserve fits the remaining budget. Amounts are estimates from the prices the script gives; provider billing may drift.
- Replayable runs: every effect is recorded in a hash-chained journal under `.vaern/runs`. `vaern journal verify` checks a journal and `vaern replay` reproduces the transcript.
- MCP servers declared in JavaScript with no SDK install: `server()` from `vaern:mcp` declares one, `vaern mcp serve` serves it over stdio, and `connect()` starts it as a second `vaern` process. `connect({ command })` starts any other stdio MCP server that speaks revision 2026-07-28 or 2025-11-25. Every connect, call and close is journalled and metered in the calling run. See [examples/mcp](./examples/mcp).

[docs/subset.md](./docs/subset.md) lists every API that works, its limits, and what is absent.

### Not implemented yet

- Data-residency enforcement.
- A default-deny policy: today a capability `vaern.toml` leaves out is unrestricted, and with no `vaern.toml` nothing is.
- `node:*` modules other than `node:fs`; CommonJS packages; downloading packages.
- MCP over HTTP, MCP Tasks and elicitation.

### v0.1 scope

| v0.1 target | State in v0.1.0 |
|---|---|
| QuickJS-ng engine with an async Tokio event loop | Done |
| TypeScript type stripping with SWC (no bundling, no type-checking) | Done |
| CLI: `vaern run`, `vaern --version`, `vaern --help` | Done, plus `replay`, `journal` and `mcp` |
| `console`, `process.argv`, `process.env`, `process.exit()`, timers | Done |
| Native `fetch` and a basic file I/O subset | Done: `fetch`, and whole-file I/O through `vaern:fs` and `node:fs` |
| Capability shield: `vaern.toml` blocks unauthorised disk reads, disk writes and network egress | Done, as allow and deny lists for `vaern:fs`, `node:fs`, `fetch`, model calls, `process.env` and MCP server commands; a capability the file leaves out stays unrestricted |
| `vaern:mcp` virtual module for declaring tools and servers | Done, over stdio |

### Performance in v0.1.0

Measured on Windows x64 against 0.0.9 in the same session. [bench/README.md](./bench/README.md) has the method, every row and the commands to reproduce them.

| Benchmark | v0.1.0 | v0.0.9 |
|---|---|---|
| Startup, `hello.ts` with the journal (paired median) | 12.4 ms | 12.8 ms |
| Engine ready, `hello.ts`, measured in process (median) | 1.83 ms | not measurable |
| Peak memory, `hello.ts` | 7.0 MiB | 6.8 MiB |
| MCP connect, one call, close (paired median) | 27.6 ms | 28.1 ms |
| 50M-iteration arithmetic loop | 1.33 s | 1.37 s |

Peak memory is a loss of 0.2 MiB, most likely code pages of the larger binary. The arithmetic loop is a loss to Node, which runs it in 0.27 s, about 5x faster, because QuickJS interprets bytecode and V8 compiles the loop.

## Install

```bash
npm install -g @vaernjs/vaern
npx @vaernjs/vaern --version
```

npm installs a prebuilt binary for your platform through optional dependencies: Linux x64 and arm64, macOS x64 and arm64, Windows x64.
From 0.1.0 the Windows binary links the C runtime statically and needs no Visual C++ redistributable; 0.0.9 and earlier load `VCRUNTIME140.dll`.
Other platforms, or installs that skip optional dependencies, fall back to a diagnostics CLI (`vaern doctor`).

## Example

```ts
// latest.ts
interface Manifest {
  name: string;
  version: string;
}

const res = await fetch("https://registry.npmjs.org/@vaernjs/vaern/latest");
const pkg = (await res.json()) as Manifest;
console.log(`${pkg.name} ${pkg.version}, HTTP ${res.status}`);
```

```bash
vaern run latest.ts
```

## Repository layout

- `crates/vaern-core`: Engine: runtime, TypeScript type stripping, module loader, `fetch`, HTTP server, run journal and replay, `vaern:ai` and `vaern:mcp`.
- `crates/vaern-cli`: The `vaern` command-line binary and its argument parser.
- `packages/vaern`: Distribution package published to npm as `@vaernjs/vaern`.
- `packages/vaern-<os>-<arch>`: Platform packages `@vaernjs/vaern-<os>-<arch>` that carry the native binary, built and published by CI.
- `tests/sandbox_run`, `examples`, `bench`: End-to-end fixtures run against the release binary, runnable examples and benchmarks.
- `docs`: The supported API subset ([subset.md](./docs/subset.md)) and the run journal and replay ([journal.md](./docs/journal.md)).
- `scripts/`: Release validation, pre-publish gates, and version management utilities.
- `.github/workflows/`: Continuous integration and the npm release pipeline.

## Licence

MIT License. Copyright (c) 2026 DEVLOGIX TECHNOLOGY (PRIVATE) LIMITED.
See [LICENSE](./LICENSE).

## Links

- Website: <a href="https://vaernjs.tech">vaernjs.tech</a>
- DevLogix: <a href="https://devlogix.com.pk">devlogix.com.pk</a>
- Repository: <a href="https://github.com/vaernjs/vaern">github.com/vaernjs/vaern</a>
- Issues: <a href="https://github.com/vaernjs/vaern/issues">github.com/vaernjs/vaern/issues</a>
- npm: <a href="https://www.npmjs.com/package/@vaernjs/vaern">@vaernjs/vaern</a>
