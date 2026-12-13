[![npm version](https://img.shields.io/npm/v/%40vaernjs%2Fvaern.svg)](https://www.npmjs.com/package/@vaernjs/vaern)
[![CI](https://github.com/vaernjs/vaern/actions/workflows/ci.yml/badge.svg)](https://github.com/vaernjs/vaern/actions/workflows/ci.yml)
[![licence](https://img.shields.io/github/license/vaernjs/vaern.svg)](./LICENSE)

# vaern

Vaern is an open-source JavaScript and TypeScript runtime for AI agents, written in Rust on the QuickJS-ng engine. Model calls, tools, MCP servers, spending budgets, a capability sandbox and replayable runs are part of the runtime itself, not libraries a script can skip. Maintained by DEVLOGIX TECHNOLOGY (PRIVATE) LIMITED (DevLogix).

## Why Vaern

An AI agent is a program that spends money, reads files, calls APIs and starts other programs on a model's say-so. Vaern enforces the limits on those effects in the engine:

- **Built-in AI agents.** `model()`, `tool()` and `agent()` from `vaern:ai` work with any OpenAI-compatible chat API, hosted or self-hosted (Ollama, llama.cpp, vLLM). Streaming, tool calling and schema-checked structured output are included.
- **Budgets the runtime enforces.** Set a limit in tokens and estimated USD. No model call or tool effect is sent unless its cost fits what is left, and a script cannot raise a limit set on the command line.
- **Capability sandbox.** A `vaern.toml` policy limits which files a run reads and writes, which hosts it reaches, which environment variables it sees and which programs it starts. A refused operation throws `PermissionDeniedError` naming the rule.
- **Replayable runs and an audit log.** Every effect (HTTP request, file access, model call, tool call, console output) is recorded in a hash-chained journal. `vaern journal verify` detects tampering, and `vaern replay` runs the script again with every effect served from the journal, offline, to reproduce or debug a run.
- **MCP servers in TypeScript.** Declare a Model Context Protocol server in a few lines with no SDK install, serve it over stdio, or connect an agent to any existing stdio MCP server.
- **TypeScript with no build step.** `.ts` files run directly. Types are stripped with SWC at load time and stack traces keep their original line and column numbers.
- **One native binary.** No runtime to install beside it. A small script starts and exits in about 11 ms and peaks at about 7 MiB of memory.

## Status

The current release is **v0.1.0**, published on npm as [`@vaernjs/vaern`](https://www.npmjs.com/package/@vaernjs/vaern) with native binaries for Linux x64 and arm64, macOS x64 and arm64 (Apple Silicon), and Windows x64. Vaern follows semantic versioning, and the [notes of each release](https://github.com/vaernjs/vaern/releases) list what changed.

## Install

```bash
npm install -g @vaernjs/vaern
vaern --version
```

Or run it without installing:

```bash
npx @vaernjs/vaern run hello.ts
```

npm installs the prebuilt binary for your platform through optional dependencies; nothing runs in a `postinstall` script. Linux needs glibc 2.35 or newer. The Windows binary needs no Visual C++ redistributable. On a platform without a binary, `vaern doctor` explains what is missing.

## Quick start

Run TypeScript directly:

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

### An AI agent with a budget

```ts
// agent.ts
import { agent, budget, model, tool } from "vaern:ai";

budget({ usd: 0.05, tokens: 20000 });

// Any OpenAI-compatible endpoint. The runtime sends VAERN_AI_API_KEY from its
// own environment; the script never sees it unless the policy allows it.
const llm = model({
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  price: { inputPerMTok: 0.15, outputPerMTok: 0.6 },
});

const add = tool({
  name: "add",
  description: "Add two integers.",
  parameters: {
    type: "object",
    properties: { a: { type: "integer" }, b: { type: "integer" } },
    required: ["a", "b"],
  },
  run: ({ a, b }: { a: number; b: number }) => a + b,
});

const out = await agent({ model: llm, tools: [add], maxSteps: 4 }).run("What is 17 + 25?");
console.log(out.text);
```

```bash
vaern run agent.ts
vaern replay latest          # the same run again, served from its journal
vaern journal verify latest  # check the journal's hash chain
```

A call that would exceed the budget is refused with `BudgetError` before anything is sent.

### An MCP server in TypeScript

```ts
// calc-server.ts
import { tool } from "vaern:ai";
import { server } from "vaern:mcp";

const add = tool({
  name: "add",
  description: "Add two integers.",
  parameters: {
    type: "object",
    properties: { a: { type: "integer" }, b: { type: "integer" } },
    required: ["a", "b"],
  },
  run: ({ a, b }: { a: number; b: number }) => ({ sum: a + b }),
});

server({ name: "calc", version: "1.0.0", tools: [add] });
```

```bash
vaern mcp serve calc-server.ts
```

Any MCP client can start this server over stdio. An agent can use it, or any other stdio MCP server, through `connect()`:

```ts
import { connect } from "vaern:mcp";

const calc = await connect({ script: "./calc-server.ts" });
const other = await connect({ command: "node", args: ["./weather-server.js"] });

const tools = [...(await calc.tools()), ...(await other.tools())];
```

Vaern speaks MCP revisions 2026-07-28 and 2025-11-25. Every connect and tool call is journalled and metered in the calling run. [examples/mcp](./examples/mcp) has a complete agent.

### A sandboxed run

Put a `vaern.toml` next to the script, or pass one with `--policy`:

```toml
[fs]
read = ["./data"]
write = ["./out"]

[net]
allow = ["api.openai.com"]

[env]
allow = ["PATH"]

[mcp]
commands = ["node"]
```

With this policy the script can read `./data`, write `./out`, reach only `api.openai.com` and see one environment variable. Model calls still carry `VAERN_AI_API_KEY`, which the runtime reads itself, so neither the script nor its dependencies can use the key around the budget. Anything else is refused:

```ts
import { readFile } from "node:fs/promises";

try {
  await readFile("/etc/passwd");
} catch (err) {
  if (err instanceof PermissionDeniedError) console.log(err.reason, err.action);
}
```

## Security model

- Checks run in the Rust engine, on the physical path or the host a request names, before the operation starts. A symbolic link or `..` cannot lead outside an allowed directory, a file with more than one hard link is refused under a path rule, and a redirect is checked at every hop.
- A run under a policy cannot write a policy file, so it cannot widen the policy of a later run.
- Each table in `vaern.toml` is optional. A capability the file leaves out is unrestricted, and with no `vaern.toml` a run is unrestricted.
- Not governed by `vaern.toml`: `import` of local modules, listeners opened with `serve()`, and what an MCP server does once `connect()` has started it. Network rules match host names, not the addresses DNS returns.
- Journals record request and response bodies. URL credentials and secret-looking query parameters are redacted, and the values of environment variables passed to MCP servers are never written.

[docs/subset.md](./docs/subset.md#vaerntoml) has the full rules.

## Node.js compatibility

Vaern is not a drop-in Node.js replacement. It provides:

- ES modules: relative imports and ES module packages installed in `node_modules`.
- Web APIs: `fetch`, `Request`, `Response`, `Headers`, `AbortController`, `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder` and streams.
- `console`, `setTimeout`, `setInterval`, `queueMicrotask`, `process.argv`, `process.env` and `process.exit()`.
- `node:fs` and `node:fs/promises` with `readFile`, `writeFile` and `appendFile`, plus `vaern:fs` and an HTTP server, `serve()` from `vaern:http`.

It does not provide CommonJS (`require`), `Buffer`, synchronous file functions or `node:*` modules other than `node:fs`, and it does not install packages: use npm for that. TypeScript `enum`, `namespace` and decorators are rejected with a `file:line:col` error, because type stripping cannot produce the code they emit. [docs/subset.md](./docs/subset.md) lists every supported API and its limits.

## Performance

Measured on Windows x64. [bench/README.md](./bench/README.md) has the method, every row and the commands to reproduce them.

| Benchmark | Vaern 0.1.0 |
|---|---|
| Run `hello.ts`, process start to exit | 10.8 ms |
| Engine ready, measured in process | 1.83 ms |
| Peak memory, `hello.ts` | 7.0 MiB |
| MCP connect, one tool call, close | 30 ms |
| Overhead per metered model call, journalled | 0.65 ms |
| Binary size, stripped | 10.3 MB |
| 50M-iteration arithmetic loop | 1.33 s (Node.js: 0.27 s) |

CPU-bound code is about 5x slower than Node.js, because QuickJS interprets bytecode where V8 compiles it. Vaern is built for agents, whose time goes to model calls and I/O, not tight loops.

## FAQ

**Which models does Vaern work with?** Any API that implements OpenAI-compatible chat completions: hosted providers, and local servers such as Ollama, llama.cpp and vLLM. No provider is built in.

**Can I use npm packages?** Yes, ES module packages installed with npm into `node_modules`. CommonJS packages are not supported.

**How is a replay different from running the script again?** A replay makes no network requests, model calls or file writes. Every effect is served from the journal, and the replay fails at the first point where the script does something different.

**Does Vaern work with Claude Desktop, Cursor or other MCP clients?** `vaern mcp serve` speaks MCP over stdio, the transport desktop MCP clients use to start local servers, at revisions 2026-07-28 and 2025-11-25. A client that speaks one of those revisions can start a Vaern server as it starts any other.

## Documentation

- [docs/subset.md](./docs/subset.md): every API, `vaern.toml`, `vaern:ai`, `vaern:mcp` and their limits.
- [docs/journal.md](./docs/journal.md): the journal format, verification and what a replay reproduces.
- [examples](./examples): runnable scripts, including agents, MCP servers and an HTTP server.
- [bench/README.md](./bench/README.md): benchmarks, including the runs Vaern loses.

## Repository layout

- `crates/vaern-core`: the engine: runtime, TypeScript type stripping, module loader, `fetch`, HTTP server, capability policy, run journal and replay, `vaern:ai` and `vaern:mcp`.
- `crates/vaern-cli`: the `vaern` command-line binary.
- `packages/vaern`: the npm package `@vaernjs/vaern`.
- `packages/vaern-<os>-<arch>`: the platform packages that carry the native binaries.
- `tests/sandbox_run`, `examples`, `bench`: end-to-end tests run against the release binary, examples and benchmarks.
- `docs`: the API reference and the journal format.
- `scripts`, `.github/workflows`: release checks, continuous integration and the npm release pipeline.

## Licence

MIT License. Copyright (c) 2026 DEVLOGIX TECHNOLOGY (PRIVATE) LIMITED.
See [LICENSE](./LICENSE).

## Links

- Website: <a href="https://vaernjs.tech">vaernjs.tech</a>
- DevLogix: <a href="https://devlogix.com.pk">devlogix.com.pk</a>
- Repository: <a href="https://github.com/vaernjs/vaern">github.com/vaernjs/vaern</a>
- Issues: <a href="https://github.com/vaernjs/vaern/issues">github.com/vaernjs/vaern/issues</a>
- npm: <a href="https://www.npmjs.com/package/@vaernjs/vaern">@vaernjs/vaern</a>
