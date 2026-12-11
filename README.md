[![npm version](https://img.shields.io/npm/v/%40vaernjs%2Fvaern.svg)](https://www.npmjs.com/package/@vaernjs/vaern)
[![CI](https://github.com/vaernjs/vaern/actions/workflows/ci.yml/badge.svg)](https://github.com/vaernjs/vaern/actions/workflows/ci.yml)
[![licence](https://img.shields.io/github/license/vaernjs/vaern.svg)](./LICENSE)

# vaern

Vaern is an agent-native JavaScript and TypeScript runtime. It is being built so that capability sandboxing, replayable runs and data-residency enforcement live in the engine instead of in libraries. Maintained by DEVLOGIX TECHNOLOGY (PRIVATE) LIMITED (DevLogix).

## Status

**Latest release: v0.0.9, published 2 December 2026.** This is an early native runtime: the API surface is small and will change before v1.0. `@vaernjs/vaern` on npm ships the `vaern` binary for Linux x64 and arm64, macOS x64 and arm64, and Windows x64.

Of the four guarantees Vaern is built for, two ship today and two do not exist yet:

| Guarantee | State in v0.0.9 |
|---|---|
| `agent()` and `tool()` built into the runtime (`vaern:ai`) | Shipped, with budgets the runtime enforces |
| Replayable runs: recorded effects served back by `vaern replay` | Shipped; [docs/journal.md](./docs/journal.md) says what a replay does and does not reproduce |
| Capability sandboxing from a `vaern.toml` policy | Not implemented. A script can read and write any file and reach any host the process can |
| Data-residency enforcement | Not implemented |

### Works today

- `vaern run <file>` for JavaScript and TypeScript. Types are stripped at load time and stack traces keep their line and column numbers. `enum`, `namespace` and decorators are rejected with a `file:line:col` error, because they emit runtime code that type stripping cannot produce.
- Relative ES module imports, and ES module packages already installed in `node_modules`.
- `console`, `setTimeout` and `setInterval`, `queueMicrotask`, `process.argv`, `process.env` and `process.exit()`.
- `fetch` with `Headers`, `Request`, `Response`, `AbortController`, redirects and timeouts; `URL`, `URLSearchParams`, `TextEncoder` and `TextDecoder`.
- `serve()` from `vaern:http`, an HTTP server with Web-standard `Request` and `Response` and streamed bodies.
- Whole-file `readFile`, `writeFile` and `appendFile` from `vaern:fs`.
- `model()`, `tool()` and `agent()` from `vaern:ai`, against any OpenAI-compatible chat endpoint, on a cloud service or on your own machine. No model call or tool effect is dispatched unless its reserve fits the remaining budget. Amounts are estimates from the prices the script gives; provider billing may drift.
- Replayable runs: every effect is recorded in a hash-chained journal under `.vaern/runs`. `vaern journal verify` checks a journal and `vaern replay` reproduces the transcript.
- MCP servers declared in JavaScript with no SDK install: `server()` from `vaern:mcp` declares one, `vaern mcp serve` serves it over stdio, and `connect()` starts it as a second `vaern` process. Every connect, call and close is journalled and metered in the calling run. See [examples/mcp](./examples/mcp).

[docs/subset.md](./docs/subset.md) lists every API that works, its limits, and what is absent.

### Not implemented yet

- Data-residency enforcement. Capability sandboxing (`vaern.toml`) and `node:fs` are on `main` but in no release yet.
- `node:*` modules other than `node:fs`; CommonJS packages; downloading packages.
- MCP over HTTP, MCP Tasks and elicitation. Connecting to stdio MCP servers that are not vaern scripts is on `main`, not released.

### Progress toward v0.1

| v0.1 target | State |
|---|---|
| QuickJS-ng engine with an async Tokio event loop | Done |
| TypeScript type stripping with SWC (no bundling, no type-checking) | Done |
| CLI: `vaern run`, `vaern --version`, `vaern --help` | Done, plus `replay`, `journal` and `mcp` |
| `console`, `process.argv`, `process.env`, `process.exit()`, timers | Done |
| Native `fetch` and a basic file I/O subset | `fetch` done; file I/O through `vaern:fs`, and `node:fs` on `main`, not released |
| Capability shield: `vaern.toml` blocks unauthorised disk reads, disk writes and network egress | Allow and deny lists for `vaern:fs`, `fetch`, model calls and `process.env` on `main`, not released; a capability the file leaves out stays unrestricted |
| `vaern:mcp` virtual module for declaring tools and servers | Done, over stdio |

### Performance in v0.0.9

Measured on Windows x64 against 0.0.8 in the same session. [bench/README.md](./bench/README.md) has the method, every row and the commands to reproduce them.

| Benchmark | v0.0.9 | v0.0.8 |
|---|---|---|
| Startup, `hello.ts` with the journal (median) | 11.5 ms | 15.5 ms |
| Peak memory, `hello.ts` | 6.9 MB | 7.9 MB |
| MCP connect, one call, close (median) | 28.7 ms | 35.6 ms |
| 50M-iteration arithmetic loop | 1.58 s | 1.57 s |

The arithmetic loop is a loss: Node runs it in 0.26 s, about 6x faster, because QuickJS interprets bytecode and V8 compiles the loop.

## Install

```bash
npm install -g @vaernjs/vaern
npx @vaernjs/vaern --version
```

npm installs a prebuilt binary for your platform through optional dependencies: Linux x64 and arm64, macOS x64 and arm64, Windows x64.
The Windows binary in 0.0.9 and earlier loads the Microsoft Visual C++ runtime (`VCRUNTIME140.dll`), which most Windows installs already have. Builds from `main` link the C runtime statically and need no redistributable.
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
