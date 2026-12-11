# vaern

**An agent-native JavaScript & TypeScript runtime.** Vaern runs TypeScript directly, with `fetch` and an HTTP server built in, on an embedded QuickJS-ng engine driven by Rust and Tokio. Model calls, tools, budgets, replayable runs, MCP servers declared in JavaScript and a `vaern.toml` capability policy are part of the runtime.

[VaernJS](https://vaernjs.tech) is a [DevLogix](https://devlogix.com.pk) project · licensed MIT

---

> ### Status: v0.1.0, early native runtime
>
> This release ships the native `vaern` binary for Linux, macOS and Windows.
> The API surface is small and will change before v1.0.

**Works today**

- `vaern run <file>`: JavaScript and TypeScript, with types stripped at load time and line numbers kept
- Relative ES module imports, and ES module packages already installed in `node_modules`
- `console`, `setTimeout` / `setInterval`, `queueMicrotask`
- `process.argv`, `process.env`, `process.exit()`
- `fetch` with `Headers`, `Response`, `AbortController`, redirects and timeouts (hyper and rustls)
- `URL`, `URLSearchParams`, `TextEncoder` and `TextDecoder`
- `serve()` from `vaern:http`, an HTTP server with Web-standard `Request` / `Response` and streamed bodies
- `readFile`, `writeFile` and `appendFile` from `vaern:fs`, and the same calls under `node:fs` and `node:fs/promises`
- A `vaern.toml` policy, found by walking up from the script, that limits which files a run reads and writes, which hosts `fetch` and model calls reach, which variables `process.env` shows and which programs `connect()` starts. A refusal throws `PermissionDeniedError` and is journalled. A capability the file leaves out stays unrestricted
- `model()`, `tool()` and `agent()` from `vaern:ai`, against any OpenAI-compatible endpoint, on a cloud service or on your own machine, with streaming and schema-checked structured output
- Budgets in tokens and estimated USD: no model call or tool effect is dispatched unless the reserve fits the remaining budget. Provider billing may drift from the estimate
- Replayable runs: every effect is recorded in a hash-chained journal; `vaern journal verify` checks it and `vaern replay` reproduces the transcript
- MCP servers in JavaScript, no SDK install: `server()` from `vaern:mcp` declares one, `vaern mcp serve` serves it over stdio, and `connect()` starts it as a second `vaern` process whose tools an `agent()` can call, journalled and metered in the calling run. `connect({ command })` starts any other stdio MCP server speaking revision 2026-07-28 or 2025-11-25
- Uncaught exceptions, unhandled rejections and throwing timers exit non-zero with a `file:line:col` location

**Not implemented yet**

- `node:*` modules other than `node:fs`, CommonJS packages and downloading packages
- A default-deny policy, and data-residency enforcement
- MCP over HTTP, MCP Tasks and elicitation

TypeScript `enum`, `namespace` and decorators are rejected with a located error, because they emit runtime code that type stripping cannot produce.

---

## Install

```bash
npm install -g @vaernjs/vaern      # global CLI
npx @vaernjs/vaern --version       # without installing
```

npm installs one prebuilt binary for your platform through `optionalDependencies`, the same way `esbuild` does. Nothing is downloaded in a `postinstall` script; the platform packages are ordinary npm packages gated by `os` and `cpu`.

| Platform | Package |
|---|---|
| Linux x86_64 | `@vaernjs/vaern-linux-x64` |
| Linux arm64 | `@vaernjs/vaern-linux-arm64` |
| macOS arm64 | `@vaernjs/vaern-darwin-arm64` |
| macOS x86_64 | `@vaernjs/vaern-darwin-x64` |
| Windows x86_64 | `@vaernjs/vaern-win32-x64` |

Linux binaries need glibc 2.35 or newer. On an unsupported platform, or when optional dependencies are skipped, `vaern` falls back to a small diagnostics CLI. Run `vaern doctor` there to see why.

## Quick start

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

## Programmatic use

```js
const { binaryPath, hasNativeBinary, vaern } = require("@vaernjs/vaern");

if (hasNativeBinary()) vaern(["run", "app.ts"]);
```

## Links

- Website: <a href="https://vaernjs.tech">vaernjs.tech</a>
- DevLogix: <a href="https://devlogix.com.pk">devlogix.com.pk</a>
- Repository: <a href="https://github.com/vaernjs/vaern">github.com/vaernjs/vaern</a>
- Issues: <a href="https://github.com/vaernjs/vaern/issues">github.com/vaernjs/vaern/issues</a>
- npm: <a href="https://www.npmjs.com/package/@vaernjs/vaern">@vaernjs/vaern</a>

## Licence

MIT License. Copyright (c) 2026 DEVLOGIX TECHNOLOGY (PRIVATE) LIMITED ([DevLogix](https://devlogix.com.pk)).
See [`LICENSE`](./LICENSE).

## Development

```bash
git clone https://github.com/vaernjs/vaern.git && cd vaern
cargo build --release
npm run check          # pre-publish validation
npm run pack:dry       # inspect exactly what would be published
```

Issues and pull requests welcome. We would rather be corrected now than wrong later.
