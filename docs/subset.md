# Vaern runtime subset

This is the exact surface `vaern run` provides in v0.1.0. Anything not listed
here is absent. A section's **Limits** list says where an API differs from the
web or Node.js behaviour of the same name.

What a run writes to its journal is in [journal.md](journal.md). Two of its
rules change what a script's effects leave on disk: credentials in recorded
URLs are redacted, and a record holds at most 1 MiB of one body or console
write, so a run that read or printed more cannot be replayed.

## Running files

- `vaern run <file>` runs `.js`, `.mjs` and `.ts` files as ES modules. Top-level
  `await` works.
- `.ts` files have their types removed before they run. No type-checking is
  done. Removed types are overwritten with spaces, so line and column numbers
  in stack traces and errors match the `.ts` source.
- Columns count UTF-8 bytes, as the engine reports them, in `.js` and `.ts`
  files alike. On a line with non-ASCII text before the reported position,
  the column is higher than the one an editor shows: one more for each extra
  byte, so 1 for `é`, 2 for `文` and 3 for an emoji.
- TypeScript constructs that emit runtime code are rejected with a
  `file:line:col` error: `enum`, `const enum`, `namespace`/`module` blocks and
  decorators. Their `declare` forms (`declare enum`, `declare namespace`,
  `declare module`, `declare global`) hold types only and are removed.
- Auto-accessor fields (`accessor x = 1`) are rejected the same way. The
  engine cannot parse them, and removing the keyword would turn a getter and
  setter on the prototype into a plain field.
- A syntax error the engine finds in a `.js` file is reported as
  `SyntaxError: <message>` with its `file:line:col`.
- Imports used only as types are removed, as TypeScript removes them, so a
  module that exports nothing at runtime can still be imported for its types.
- A module where types cannot be overwritten in place is re-printed from the
  syntax tree instead. It runs the same code, but reported line numbers can
  differ from the source. This applies to constructor parameter properties
  (`constructor(private x: number)`), `import x = require(...)`, `export =`,
  `export as namespace`, a `<T>value` type assertion that spans lines, and
  any removal that would leave a line ending before `(`, `[`, a template,
  `+`, `-` or `/`.
- With `VAERN_STARTUP_TRACE` set to any non-empty value, `vaern run` writes
  `vaern: engine ready in <ms> ms` to stderr when the entry module starts
  evaluating. The time runs from the start of `main`, so it leaves out
  process creation and includes the policy, the journal, the engine, the
  globals and compiling the entry module. Modules the entry imports are
  loaded after the line is written. The line is not part of the journal.

## Modules

- Relative imports (`./x.ts`, `../lib/y.js`) with the exact file name,
  extension included. There is no extension or `index` lookup.
- `vaern:http`, which exports `serve`.
- `vaern:fs`, which exports `readFile`, `writeFile` and `appendFile`.
- `vaern:ai`, which exports `model`, `ModelError`, `tool`, `ToolError`,
  `agent`, `AgentError`, `budget` and `BudgetError`.
- Packages already installed in `node_modules`, imported by name (`pkg`,
  `@scope/pkg`, `pkg/sub`). Static and dynamic `import()` both work.

### Package resolution

- `node_modules/<name>` is looked for in the importer's directory, then each
  parent up to the filesystem root, as Node.js does. The first package
  directory found is the only one used.
- With `exports` in `package.json`: a string, a conditions object or a
  subpath map, including patterns with one `*` (the longest matching prefix
  wins). Conditions are read in the order the package declares them, and
  the first of `vaern`, `import` or `default` is used. `node` and `require`
  never match. A nested conditions object where nothing matches is skipped
  and the next sibling condition is tried, as in Node.js. A `null` target or
  an unlisted subpath is not exported.
- Without `exports`: `pkg/sub` names an exact file in the package, and `pkg`
  uses the `module` field, then `main` only when `"type": "module"` is set.
  Otherwise the package has no ES module entry point and the import fails.
- Every target must stay inside the package directory and outside any
  nested `node_modules`.
- The resolved file is reached through its real path, so a linked package
  (as a pnpm store creates) is one module however it is imported. `.ts`
  files inside packages have their types removed as usual.
- A file under `node_modules/<package>` whose real path leaves that
  package's real directory, such as an `index.js` linked to a file elsewhere,
  is refused before it is read. Linking the whole package directory, as pnpm
  and `npm link` do, is unaffected.
- A module outside the project (the working directory and the entry
  script's directory) that fails to parse reports its location but not the
  parser's message, which can quote the file's contents. Errors thrown while
  such a module runs are reported as usual; no policy applies to which files
  a script imports yet.
- A failed import reports the specifier, the importer, the reason, every
  path or `package.json` field tried, and what to do next.

Limits: QuickJS shortens a thrown message to 256 bytes, so a script that
catches a failed import sees only the reason; the full list of paths
appears when the failure ends the run.

Absent: `node:*` modules other than `node:fs` and `node:fs/promises`
(importing one fails with its own message), the
`imports` field (`#name` specifiers), a package importing itself by name,
array targets in `exports`, `require` and CommonJS, JSON imports, absolute
paths and URL imports, and downloading packages from a registry.

## Globals

### console

`console.log`, `console.info`, `console.warn` and `console.error`. `log` and
`info` write to stdout; `warn` and `error` write to stderr. Arguments are
joined with a space.

- Strings print as they are. `undefined`, `null`, symbols and bigints (`10n`)
  print as their names or values.
- An `Error` prints as `Name: message`, then its stack frames, then
  `Caused by: ...` for each `cause`, up to eight levels deep.
- Other objects and arrays print as `JSON.stringify` output. Inside them,
  errors print as `"Name: message"` and bigints as `"10n"`. Functions and
  `undefined` values are left out, and a cyclic object prints as
  `[object Object]`.

Absent: `console.debug`, `trace`, `table`, `dir`, `time`, `count`, `assert`,
`group` and format specifiers such as `%s`.

### Timers and scheduling

`setTimeout`, `setInterval`, `clearTimeout`, `clearInterval` and
`queueMicrotask`. Extra `setTimeout` arguments are passed to the callback. An
exception thrown in a timer callback ends the run with exit code 1.

Absent: `setImmediate`.

### process

- `process.argv`: `[executable, script, ...args]`.
- `process.env`: the host environment, read at startup. When a
  `vaern.toml` has `[env] allow`, only the variables it lists are present.
- `process.exit(code)` and `process.exitCode`.

Nothing else on `process` exists.

### TextEncoder and TextDecoder

- `TextEncoder.encode(string)` returns UTF-8 bytes. Lone surrogates encode as
  U+FFFD.
- `new TextDecoder(label, { fatal, ignoreBOM })` accepts only the labels
  `utf-8`, `utf8` and `unicode-1-1-utf-8`. Any other label throws
  `RangeError`.
- `decode(bytes, { stream })` takes an `ArrayBuffer` or any view of one.
  Invalid bytes decode to U+FFFD, following the WHATWG Encoding Standard; with
  `fatal: true` they throw `TypeError`. A leading byte order mark is removed
  unless `ignoreBOM` is set. With `stream: true`, a code point split across
  calls is held until the next call completes it.
- An omitted input decodes to `""`; `null` or any other non-buffer throws
  `TypeError`. Options may be omitted or `null`; any other non-object throws
  `TypeError`.

Absent: `TextEncoder.encodeInto`, every encoding other than UTF-8,
`TextEncoderStream` and `TextDecoderStream`.

### URL and URLSearchParams

`URL` is parsed by the same WHATWG parser that `fetch` uses for request URLs.
It supports credentials, IPv6 hosts, relative resolution against a base,
percent-encoding and default-port normalisation.

- `new URL(input, base)` throws `TypeError` for an invalid URL. `URL.canParse`
  and `URL.parse` return `false` and `null` instead of throwing.
- `href`, `origin`, `protocol`, `username`, `password`, `host`, `hostname`,
  `port`, `pathname`, `search` and `hash`, each with the standard setter
  except `origin`.
- `searchParams` is live: changing it updates `search` and `href`, and setting
  `search` or `href` replaces its contents.
- `toString()` and `toJSON()` return `href`.

`URLSearchParams` accepts a query string (with or without a leading `?`), a
record object, an iterable of pairs or another `URLSearchParams`. It provides
`append`, `delete` (with an optional value), `get`, `getAll`, `has` (with an
optional value), `set`, `sort`, `forEach`, `keys`, `values`, `entries`,
iteration, `size` and `toString`. Encoding follows
`application/x-www-form-urlencoded`: a space is written as `+`.

Absent: `URL.createObjectURL` and `URL.revokeObjectURL`.

### Headers

`get`, `set`, `append`, `has`, `delete`, `forEach`, `entries` and iteration.
Names are case-insensitive.

### ReadableStream

`new ReadableStream({ start(controller) })`, where the controller has
`enqueue`, `close` and `error`, and `getReader()`, whose reader has `read` and
`cancel`.

Absent: `pull`, queuing strategies, `pipeTo`, `pipeThrough`, `tee`, async
iteration, `WritableStream` and `TransformStream`.

### Request and Response

- Bodies can be a string, `Uint8Array`, `ArrayBuffer` or `ReadableStream`.
- Body methods are `text()`, `json()` and `arrayBuffer()`. Each body can be
  read once; a second read throws `TypeError`. Streamed bodies are read in
  full before decoding, so a code point split across chunks decodes
  correctly, and `arrayBuffer()` returns the exact bytes.

Absent: `blob()`, `formData()`, `bytes()`, `clone()`, and the static methods
`Response.json`, `Response.redirect` and `Response.error`.

### fetch

`fetch(url, init)` takes a string, or anything whose `String()` form is a URL
(such as a `URL`). It supports HTTP/1.1 over plain TCP or TLS 1.2 and 1.3,
trusting the public Mozilla root certificates.

- `init.method`, `init.headers` and `init.signal` (an `AbortSignal`).
- `init.body` can be a string, `Uint8Array` or a `ReadableStream` of
  `Uint8Array` chunks. Any other body type throws `TypeError`.
- `init.timeout` is a Vaern extension, not part of the web standard: the
  request deadline in milliseconds. It defaults to 30000, and `0` disables
  it.
- Redirects are always followed, up to 20 hops. A 303 response changes any
  method other than GET or HEAD to GET; 301 and 302 change POST to GET; 307
  and 308 keep the method and body. `Authorization` and `Cookie` are dropped
  when a redirect changes origin, and a redirect from `https` to `http` is
  refused.
- `init.redirect` accepts only `"follow"`. `"manual"` and `"error"` throw
  `TypeError`.
- `Host`, `Content-Length`, `Transfer-Encoding`, `Connection`, `Upgrade`, `TE`
  and `Trailer` are set by the runtime from the URL and body. Supplying one
  in `init.headers` throws `TypeError`.
- An abort stops the request whether it is sent before the request starts,
  while it is in flight, or between redirect hops.
- The whole response body is read before `fetch` resolves, and bodies over
  64 MiB, a quarter of the heap cap, are refused with a `read` error. A
  `Content-Length` over the limit is refused before any of the body is
  read. A model reply is held to the same limit.
- A response that arrives but cannot be handed to the script, for example
  because its headers do not fit in what is left of the heap, rejects the
  `fetch` promise with the engine's error (`InternalError: out of memory`).
  The same holds for a `vaern:ai` reply. A request that cannot be handed
  to a `serve()` handler is answered with 500 and logged.
- Idle connections are kept for reuse for 90 seconds, at most 8 per host.
- A failed request rejects with an error whose `stage` names the step that
  failed: `dns`, `connect`, `tls`, `send` or `read`. Timeouts and aborts
  report the step they interrupted.
- When a `vaern.toml` is in force, its `[net]` rules are checked before the
  request and before each redirect hop. A refused host rejects with
  `PermissionDeniedError`; on the first hop nothing is sent, and on a later
  hop the request stops before it reaches the refused host.

Absent: `Request` objects as input, `mode`, `credentials`, `cache`,
`referrer`, `integrity`, `keepalive`, a cookie store, HTTP/2, proxies and
client certificates. `ArrayBuffer`, `Blob`, `FormData` and `URLSearchParams`
are not accepted as request bodies.

### AbortController and AbortSignal

`new AbortController()` with `signal` and `abort(reason)`. A signal has
`aborted`, `reason`, `addEventListener("abort", ...)` and
`removeEventListener`. `AbortSignal.abort(reason)` and
`AbortSignal.timeout(ms)` are also provided.

Absent: `AbortSignal.any`, `throwIfAborted` and the `onabort` property.

### From the engine

QuickJS-ng provides the standard ECMAScript built-ins, plus `performance.now`,
`atob`, `btoa`, `WeakRef` and `FinalizationRegistry`.

In a journalled run, `Math.random` is xoshiro128** seeded with 128 bits
from the operating system, and the seed is recorded in the journal's
`run.start`. It is not suitable for cryptography, and neither is the
engine's generator, which is used when the journal is off.

Absent: `crypto` (including `getRandomValues` and `randomUUID`),
`structuredClone`, `Blob`, `File`, `FormData`, `EventTarget`, `Event`,
`WebSocket`, `navigator`, `Buffer` and `global`.

## vaern:http

`serve(handler, { port, hostname })` starts an HTTP/1.1 server and returns
`{ addr: { hostname, port }, close() }`. The defaults are `127.0.0.1` and port
`8000`; pass port `0` to let the system choose one. `handler(request)` returns
a `Response`, or a promise of one.

- Request bodies are capped at 1 MiB. A larger body is answered with 413
  before the handler runs.
- Headers must arrive within 10 seconds (408 otherwise), and the body within
  30 seconds.
- A server keeps at most 1024 connections open; another one is answered with
  503 and closed. At most 128 requests can wait for the handler at once;
  another one is answered with 503 before its body is read.
- A handler that throws is answered with 500.
- A `ReadableStream` response body is sent as the client reads it. While a
  slow client has the buffer full, only that response waits; timers, other
  requests and fetches keep running. A fast client does not hold the thread
  either: after every 16 chunks the response lets pending timers and events
  run. A client that reads nothing for 30
  seconds, or disconnects, ends the response with an error logged to stderr,
  and the body is aborted rather than ended short.
- A response carrying `Host`, `Content-Length`, `Transfer-Encoding`,
  `Connection`, `Upgrade`, `TE` or `Trailer` throws `TypeError` when the
  handler returns it, and the request is answered with 500. The runtime sets
  the framing headers from the body.
- `close()` waits up to 5 seconds for requests in flight. Ctrl+C (SIGINT)
  closes servers the same way; SIGTERM is not handled.

## vaern:fs

Whole-file reads and writes, as named and default exports. Every function
returns a promise; the work runs off the JavaScript thread.

- `readFile(path, options)` resolves to a string when `options` is `"utf8"`,
  `"utf-8"` or `{ encoding }` with one of those, and to a `Uint8Array`
  otherwise. Invalid UTF-8 reads as U+FFFD; a byte order mark is kept.
- `writeFile(path, data, options)` creates or replaces the file. `data` is a
  string (written as UTF-8), an `ArrayBuffer` or any view of one. With
  `{ flag: "wx" }` it fails if the file already exists; `"w"` is the default
  and the only other flag.
- `appendFile(path, data)` creates the file or adds to its end.
- A relative path resolves against the current working directory. Parent
  directories are not created.
- Every path is resolved to the physical file it reaches before it is
  opened: symbolic links are followed (including a link to a file that does
  not exist yet), `..` is applied after them, and on Windows the `\\?\`
  prefix is removed. `FsError.path` is that physical path, so a file can be
  named with a different spelling than the one the script passed. More than
  40 links in one path fails with `ELOOP`.
- Files larger than 64 MiB, a quarter of the heap cap, are refused with
  `EFBIG` before any byte is read. A read under that limit whose result
  still does not fit in the heap rejects with `InternalError: out of
  memory`.
- A failure rejects with an `FsError` whose `stage` is `resolve`, `open`,
  `read` or `write`, whose `code` is `ENOENT`, `EACCES`, `EEXIST`, `EISDIR`,
  `ENOTDIR`, `EFBIG`, `ELOOP`, `EPERM` or `EIO`, whose `path` is the physical path, and whose
  `action` says what to do next. A bad argument (a non-string path, an
  unsupported encoding or flag, data of another type) rejects with
  `TypeError`.
- The runtime's home directory (`$VAERN_HOME`, else `.vaern` in the working
  directory) is refused whole: a read, write or append whose physical path
  is that directory or anything under it rejects with `EPERM`, whether the
  path names it directly, through a symbolic link or through `..`. Run
  journals, budget ledgers and their lock files live there, so a script
  cannot erase its spending or rewrite its transcript with `vaern:fs`. A
  script that needs files of its own keeps them elsewhere; a home set to a
  directory the script works in makes that whole directory unusable to it.
  This covers `vaern:fs` only: `import` can still load a file under the
  home as a module, and another program the script reaches is not
  restrained.
- When a `vaern.toml` is in force, its `[fs]` table is checked next, on the
  same physical path (see [vaern.toml](#vaerntoml)). A refusal rejects with
  `PermissionDeniedError`, not `FsError`. Without a `vaern.toml`, a script
  can read and write anything outside the home that the process can.

Absent: synchronous variants, `stat`, `readdir`, `mkdir`, `rm`, `rename`,
file handles, streams and `file:` URLs as paths.

### node:fs

`node:fs` and `node:fs/promises`, also imported as `fs` and `fs/promises`,
give the three `vaern:fs` operations their Node.js names, so code written
for Node runs where it uses only them. Every call goes through `vaern:fs`:
the same path resolution, home-directory refusal, `vaern.toml` checks,
journal records and replay.

- `node:fs/promises` exports `readFile`, `writeFile` and `appendFile`, and a
  default object with the three. `fs.promises` is the same object.
- `node:fs` exports the callback forms of the same three, `promises`, and a
  default object with all four. The callback is called with `(err)` or
  `(null, value)` after the call returns; a call without a function as its
  last argument throws `TypeError`.
- Options are those of `vaern:fs`, plus Node's flags where they mean the
  same thing: `readFile` takes flag `"r"`, `appendFile` flag `"a"`, and
  `writeFile` with flag `"a"` appends. Other flags reject with `TypeError`.
  `mode` is ignored.
- Results and errors are those of `vaern:fs`: a read without an encoding
  resolves to a `Uint8Array`, not a `Buffer`, and a failure is an `FsError`
  or `PermissionDeniedError`, with the same `code` values Node uses.

Absent: the synchronous functions (`readFileSync` and the others), every
other `fs` function, `Buffer`, `fs.constants` and `FileHandle`.

## vaern.toml

A `vaern.toml` file states what a run may touch. `vaern run` and
`vaern mcp serve` use the file `--policy <file>` names, else the first
`vaern.toml` in the script's directory or a directory above it. The file is
read before the engine starts; one that does not parse, or that has an
unknown table, an unknown key or a value of the wrong type, stops the run
with exit code 1 and an error at its `vaern.toml:line:col`. The journal's
`run.start` records the file's path and SHA-256, or `null` when no policy
is in force.

```toml
[fs]
read = ["./data", "./out"]
write = ["./out"]
deny = ["./data/private"]

[net]
allow = ["api.openai.com", "*.example.com", "127.0.0.1:8080"]
deny = ["internal.example.com"]

[env]
allow = ["PATH", "OPENAI_API_KEY"]

[mcp]
commands = ["npx"]
```

- `[fs] read` and `[fs] write` list the files and directories `vaern:fs` may
  read and write; a directory covers everything under it. `[fs] deny` lists
  paths refused even when an allow entry covers them.
- A relative entry is relative to the directory holding `vaern.toml`, not to
  the working directory. Entries and the path a script passes are both
  resolved to physical paths at each check, so a symbolic link or `..`
  cannot reach outside an allowed directory.
- A file with more than one hard link is refused for reading when `[fs]
  read` or `[fs] deny` is present, and for writing when `[fs] write` or
  `[fs] deny` is present. Every name of a hard-linked file is the same
  file, and a rule sees only the name the script passed, so a link inside
  an allowed directory could reach a file outside it or under a deny entry.
  The count is read from the opened file, and a refused write leaves the
  file unchanged.
- Under a policy, a run cannot write the policy file in force or any file
  named `vaern.toml`, whatever `[fs] write` says: one written next to a
  script would replace the policy found above it for the next run.
- A key that is absent leaves that capability unrestricted, as before. A key
  that is present is the complete list: `write = []` refuses every write.
- `[net] allow` and `[net] deny` list the hosts `fetch` and `vaern:ai` model
  calls may reach. An entry is a host name, an IPv4 address or an IPv6
  address in brackets, optionally with `:port`; without a port it covers
  every port. `*.example.com` covers every name below `example.com` but not
  `example.com` itself. Names compare without case. A URL without a port is
  checked at its scheme's default, 80 or 443. Deny entries win over allows.
- Rules match the host as the URL names it, not the address it resolves to:
  a name in `[net] allow` is reachable whatever address its DNS returns.
  An IPv4-mapped IPv6 address, such as `[::ffff:127.0.0.1]`, is checked as
  the IPv4 address it reaches, in a request and in an entry.
- `[env] allow` lists the variables `process.env` holds; the others are
  removed before the script starts. On Windows the names compare without
  case. An API key `vaern:ai` would read from the environment must be
  listed to be found.
- `[mcp] commands` lists the programs `connect({ command })` may start, each
  exactly as the script names it (without case on Windows). Arguments are
  not checked. A server started from a script is not a command and is not
  affected.
- With `[env] allow`, a server `connect()` starts, script or command,
  inherits only the listed variables, plus those `connect()` sets with
  `env`. A program named without a path is then found only if `PATH` is
  listed, and on Windows some programs also need `SystemRoot`.
- A refused operation rejects with `PermissionDeniedError`, a global class.
  Its `capability` is `fs.read`, `fs.write`, `net` or `mcp.command`;
  `target` is the physical path, `host:port` or the program; `policy` is
  the path of the `vaern.toml`; `reason` names the rule that refused it;
  and `action` says what to change. A refused file or network operation is
  recorded in the journal and replays as the same error. A refused
  `connect()` starts nothing and is not recorded; a replay refuses it again
  from the `[mcp] commands` list in `run.start`.
- Not governed by `vaern.toml`: `import` of local modules, listeners opened
  with `serve()`, and what a server `connect()` started does once it runs.
  A script server applies the `vaern.toml` found from its own script; a
  command server runs with the permissions of the process.

## vaern:ai

Chat completions against any OpenAI-compatible endpoint
(`POST <baseUrl>/chat/completions`), on a cloud service or on localhost. No
provider is built in.

```ts
import { model } from "vaern:ai";

const m = model({
  baseUrl: "http://127.0.0.1:11434/v1",  // or VAERN_AI_BASE_URL
  model: "llama3.2",
  apiKey: undefined,                      // or the operator's VAERN_AI_API_KEY
  price: { inputPerMTok: 0, outputPerMTok: 0 },
  maxOutputTokens: 512,
});
const reply = await m.chat({ messages: [{ role: "user", content: "Hi" }] });
reply.text; reply.usage; reply.costUsd; reply.finishReason; reply.effect;

for await (const ev of m.stream({ messages: [{ role: "user", content: "Hi" }] })) {
  if (!ev.done) console.log(ev.delta);   // each text fragment as it arrives
  else console.log(ev.costUsd);          // the last event: chat()'s result, done: true
}
```

- `model(options)`: `baseUrl` and `model` are required; `baseUrl` falls back
  to `VAERN_AI_BASE_URL` in `process.env`. Without `apiKey`, the runtime uses
  `VAERN_AI_API_KEY` from its own environment, which `process.env` need not
  expose: leave it out of `[env] allow` and no module of the script, a
  dependency included, can read the key and call the provider around the
  budget. When `VAERN_AI_BASE_URL` is set in the runtime's environment, that
  key is sent only to calls whose `baseUrl` is that URL (a trailing `/` aside),
  so a model pointed at another allowed host does not receive it. The key is
  sent as `Authorization: Bearer <key>` and never written to the journal.
  `price` is USD per million tokens for input and output (default 0).
  `maxOutputTokens` defaults to 1024; `timeoutMs` to 60000.
- `chat({ messages, maxTokens, temperature, schema, schemaName, responseFormat, tools, signal })`:
  `messages` is passed through as given. `max_tokens` is always sent:
  `maxTokens` when set, else the model's `maxOutputTokens`. `responseFormat`
  is sent as `response_format` and `tools` as `tools`, unchanged.
- `schema` asks for structured output: it is sent as
  `response_format: { type: "json_schema", json_schema: { name: schemaName ?? "reply", schema, strict: true } }`,
  and the reply's text is parsed as JSON and checked against `schema` before
  the script sees it. The parsed value is the result's `json`. Only these
  keywords are understood: `type` (a name or a list of names), `properties`,
  `required`, `items`, `enum`, `additionalProperties` (`true` or `false`),
  `title` and `description`. A schema with any other keyword is refused with
  stage `config` and is not sent. `schema` and `responseFormat` cannot be
  combined.
- `stream({ messages, maxTokens, temperature, signal })` returns an async iterator.
  The request is sent with `stream: true` and
  `stream_options: { include_usage: true }` and read as server-sent events.
  Each text fragment is yielded as `{ delta }` when it arrives; the last
  event is `{ delta: "", done: true }` plus the fields `chat()` returns. The
  request starts on the first `next()`, so a stream that is never read sends
  nothing. Leaving the loop early stops delivery, not the request: it runs
  to completion and is recorded and charged. To stop the request, abort its
  `signal`. A failure is thrown from the
  loop. `schema` and `tools` cannot be streamed. A streamed call does not
  follow redirects, and `timeoutMs` applies to the wait for the response and
  to each gap between events. The whole stream must also finish within 10
  times `timeoutMs` (ten minutes by default), counted from the request,
  however steadily events arrive; one that does not fails at stage
  `connect` and keeps its reserve charged.
- The result: `text` (the first choice's content, `""` when absent), `json`
  (only with `schema`), `usage`
  `{ inputTokens, outputTokens }` as the server reported them (`null` when
  it did not), `costUsd`, `finishReason`, and `effect`, the call's `eid` in
  the journal (`null` when journalling is off).
- `costUsd` is computed by the runtime from the reported usage and `price`.
  When the server reports no usage, the call is charged its estimate: input
  bytes / 3 + 16 per message, plus the full `max_tokens`. So is a reply
  that reports zero input and zero output tokens while carrying text or
  tool calls: `usage` shows the zeros as reported, and `costUsd` is the
  estimate. This is an estimate; what a provider bills can differ.
- A failure rejects with a `ModelError` whose `stage` is `config` (bad
  options; nothing was sent), `connect` (no response), `http` (a non-2xx
  status, with `status` set and up to 500 bytes of the body in the
  message), `parse` (the reply is not an OpenAI-style completion), `schema`
  (the reply is not JSON or does not match `schema`; `path` names the place,
  such as `$.items[2].name`) or `journal` (the reply arrived but could not
  be recorded). It also carries `url` and `action`. A failure after
  dispatch also carries `costUsd` and `effect`: what the failed call was
  charged, and its `eid` in the journal.
- A call whose endpoint the `vaern.toml` `[net]` rules refuse rejects with
  `PermissionDeniedError`, sends nothing and is charged nothing. A redirect
  to a refused host fails the call with a `connect` `ModelError`.
- A failed call is charged by whether its request can have reached the
  server. When no connection could be made, or the URL was refused, nothing
  was written, so the call is charged nothing and its reserve is returned.
  Every other failure keeps the whole reserve charged: an HTTP error
  status, a reply that cannot be parsed, a broken connection, and a timeout,
  because the request was sent and the runtime cannot know whether the
  provider billed it. A `schema` failure is charged from the reported usage
  like a reply that matched.

### Tools

```ts
import { tool } from "vaern:ai";

const add = tool({
  name: "add",                        // 1-64 of [a-zA-Z0-9_-]
  description: "Adds two numbers.",
  parameters: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } },
                required: ["a", "b"], additionalProperties: false },
  run: async ({ a, b }) => ({ sum: a + b }),
});
await add.call({ a: 2, b: 3 });       // { sum: 5 }
```

- `parameters` uses the schema subset above and must describe an object;
  it defaults to an object with no properties. A bad name, schema or
  `cost.usd` throws `TypeError` from `tool()`.
- `call(args)` checks `args` against `parameters`, then runs `run`.
  Arguments and the result are passed as JSON copies: `run` gets a copy of
  `args`, and `call` resolves to a copy of what `run` returned.
- A failure rejects with a `ToolError` carrying `tool` and `stage`: `args`
  (the arguments do not match; `path` names the place, and `run` was not
  called), `run` (`run` threw; the message is `Name: message` and `cause`
  is what was thrown), `result` (the result is not JSON-serialisable) or
  `journal`.
- `cost: { usd }` is what one run of the tool is reserved and charged
  against the budget (see Budgets); the default is 0, which reserves nothing.

### Agents

```ts
import { agent } from "vaern:ai";

const a = agent({ model: m, system: "Be brief.", tools: [add], maxSteps: 8 });
const out = await a.run("What is 2 + 3?");
out.text; out.steps; out.usage; out.costUsd;
```

- `run(input)` takes a string (sent as the user message) or a list of
  messages. It calls the model with the tools in OpenAI function format.
  A reply without tool calls is the answer. Otherwise each tool call runs
  in order through the tool's `call`, its result goes back as a `tool`
  message (JSON text), and the model is called again.
- A tool whose `run` throws does not end the run: `Error: <message>` goes
  back as the tool's result. An unknown tool, arguments that are not JSON
  or that do not match `parameters` go back the same way once per run; the
  second time, `run` rejects with that `ToolError`.
- `maxSteps` (default 8) bounds the number of model calls. Reaching it
  rejects with an `AgentError` whose `code` is `STEP_LIMIT` and whose
  `steps` lists what happened.
- The result: `text` (the final reply), `steps` (`{ type: "model", text,
  toolCalls, costUsd, effect }` and `{ type: "tool", name, args, result }`
  or `{ type: "tool", name, error }`, in order), and `usage` and `costUsd`
  summed over the model calls. `maxTokens` and `temperature` given to
  `agent()` are passed to every model call.
- Model calls and tool runs are journalled as usual: `model.call`,
  `tool.call` and `tool.result`.

### Budgets

No model call or tool effect is dispatched unless the reserve fits the
remaining budget. Reserves and charges are estimates in USD and tokens,
computed from the prices the script gives; what a provider bills can drift
from them.

The prices are the script's own: `price` in `model()`, 0 when it is left
out. A USD limit, from `budget({ usd })` or `--budget-usd`, therefore binds
only as far as those prices are true. A model declared with no price, or
with a price of 0, reserves and is charged 0 USD on every call, and no USD
limit ever stops it. The token limit does not depend on prices: every call
reserves its tokens whatever the script declares, so `--budget-tokens` is
the limit the person starting the run can rely on. Set it whenever the
script is not trusted to state its prices.

When a USD limit is set and a model whose prices come to 0 makes a call, the
runtime writes one line to stderr, once per run, naming the model and
saying that the USD budget does not limit it. The call still goes ahead.
The line is part of the run's transcript.

```ts
import { budget } from "vaern:ai";

budget({ usd: 0.25, tokens: 50_000 });   // once, before the first model call
budget.remaining();                      // { usd: 0.24..., tokens: 49_100 }
```

- Before a model call is sent, it reserves its input estimate (request
  bytes / 3, plus 16 per message) plus the full output cap that is sent as
  `max_tokens`, in tokens and at the model's prices. A tool reserves its
  `cost.usd`. The reserve is written to disk before the call is sent.
- A reserve larger than what remains rejects with a `BudgetError` whose
  `code` is `RESERVE_EXCEEDS_REMAINING`, with `unit` (`usd` or `tokens`),
  `reserve` and `remaining`. Nothing is sent and no connection is opened.
- When a call returns, its reserve is replaced by the charge computed from
  the reported usage. A reply without usage, a reply with text or tool
  calls that reports zero tokens, a tool run, and a failed call whose
  request was sent keep their whole reserve charged. A call that failed
  before anything was sent gets its reserve back. A charge above the reserve stands, and
  later reserves see it.
- `budget({ usd, tokens })` returns what remains, as `budget.remaining()`
  does; a unit without a limit is `null`. Limits only go down: a later call
  can lower them but not raise them, and `vaern run --budget-usd` and
  `--budget-tokens` cap what a script can ask for. Those caps apply even if
  the script never calls `budget()`. Calling `budget()` for the first time
  after a model call or priced tool run has started throws `BudgetError`
  `INVALID`, so no spending goes uncounted.
- `budget({ name: "nightly", usd: 1 })` keeps spending across runs in
  `.vaern/budgets/nightly.jsonl` (under `$VAERN_HOME` when set), in the
  journal's chained format. The name must be given in the first `budget()`
  call. A reserve that was never settled, as a crash leaves it, counts as
  fully spent. One run uses a named budget at a time; a second gets
  `BudgetError` `LEDGER_BUSY`. An edited ledger fails to load.

- `signal` is an `AbortSignal`, as for `fetch`; anything else is a
  `TypeError`. A signal already aborted rejects the call with an
  `AbortError` (the signal's reason, as `fetch` builds it) before anything
  is reserved, sent or recorded. Aborting while the call is in flight
  rejects it at once the same way: a pending `chat()` rejects, and a
  stream drops the fragments not yet read and throws from its loop. The
  request is stopped and its connection closed, and the call is still
  recorded as a failed `model.call`. It is charged by the rule above: it
  keeps its reserve unless the abort came before any of the request was
  written.

Absent: embeddings, other endpoints, retries, schema keywords
outside the list above, and checking of replies requested with
`responseFormat`.

## vaern:mcp

MCP servers in JavaScript, with no SDK install. The transport is stdio, and
a script can start only servers that are themselves vaern scripts.

### Serving tools

```ts
import { tool } from "vaern:ai";
import { server } from "vaern:mcp";

const add = tool({ name: "add", parameters: { type: "object", properties: { a: { type: "number" } } },
                   run: ({ a }) => ({ twice: a * 2 }) });
server({ name: "calc", version: "1.0.0", tools: [add] });
```

- `vaern mcp serve <file>` runs the file, then serves the tools it passed
  to `server()` to one MCP client over stdin and stdout. It takes
  `--no-journal`, `--budget-usd` and `--budget-tokens` as `vaern run` does.
  `console` output goes to stderr, so stdout carries the protocol only. The
  process exits 0 when the client closes stdin.
- It speaks MCP 2026-07-28 and 2025-11-25. A request naming an older
  revision gets JSON-RPC error -32022 with the supported list.
- `tools/call` runs the tool as its `call()` would: arguments that do not
  match `parameters` get error -32602, a tool that throws answers with
  `isError: true` and the message as text. A result goes back as its JSON
  text, and also as `structuredContent` when it is not a string (2026-07-28)
  or is an object (2025-11-25). Each call is journalled and metered in the
  server's own run.
- `notifications/cancelled` stops the server waiting on that request; its
  result is not sent.
- `server()` under `vaern run` throws `McpError`.

### Connecting

```ts
import { connect } from "vaern:mcp";

const calc = await connect({ script: "./calc.ts", budget: { usd: 0.05, tokens: 20_000 },
                             timeoutMs: 30_000, cost: { add: { usd: 0.001 } } });
const [add] = await calc.tools();
await add.call({ a: 21 });          // { twice: 42 }
await calc.close();
```

- `connect({ script })` starts `vaern mcp serve <script>` with this same
  binary, the path resolved against the calling module's directory, and
  agrees a revision with it. The server keeps its journal in the caller's
  home, or none when the caller keeps none.
- `connect({ command, args, env, cwd })` starts any other program that
  speaks MCP over stdin and stdout, such as a server built on an MCP SDK.
  `command` is a program name looked up on `PATH`, or a path; on Windows a
  `.cmd` launcher needs its full name, such as `npx.cmd`. `args` is an
  array of strings, `env` adds variables to the environment the program
  inherits, and a relative `cwd` is resolved against the calling module's
  directory. Such a server must speak 2026-07-28 or 2025-11-25; it keeps no
  journal and reports no spending, so `budget` is refused with `TypeError`
  and only `cost` is charged. The caller's `[mcp] commands` decides whether
  it may start and `[env] allow` what it inherits; once started it runs
  with the permissions of the process.
- The connection has `name`, `version`, `protocolVersion`, `instructions`,
  `restarts`, `tools()` and `close()`. `close()` closes the server's stdin,
  waits 2 s for it to exit, then kills it. Connections left open are
  closed the same way when the run ends.
- A handle has `name`, `description`, `parameters` (the server's
  `inputSchema`, not checked against the schema subset), `cost` {`usd`},
  `server` and `call(args, { signal }?)`. It resolves to the result's
  `structuredContent`, else the text of its text blocks, else its content
  list. `agent()` takes handles and `tool()` values in one list.
- Failures: arguments the server refuses throw `ToolError` stage `args`,
  and a result with `isError` throws `ToolError` stage `run`, as a local
  tool does. Everything else throws `McpError` with `stage` (`config`,
  `spawn`, `negotiate`, `call`, `exited`, `timeout`), `code`, `server`,
  `exitCode` and `stderr` (its last 4 KiB) when known, and `action`.
- A message on the pipe is at most 1 MiB, in either direction. A server
  that answers with a longer line is stopped, and every call in flight on
  it throws `McpError` stage `call`, code `TOO_LARGE` (stage `negotiate`
  when it was the tool list); the next call starts the server again. A
  `vaern mcp serve` server that is sent a longer request stops reading and
  exits, and says why on stderr.
- A connection holds at most 64 calls that are sent or queued and not yet
  answered. A call past that throws `McpError` stage `call`, code `BUSY`,
  at once, and is neither sent nor charged; await some calls before
  starting more, or `connect()` again for a second server process.
- `timeoutMs` (default 60000) also bounds the whole start, from launching
  the server to its tool list, and never to less than 5 s. A server that
  stops answering while starting is killed, and `connect()` throws
  `McpError` stage `timeout`, code `TIMEOUT`, whose message names the
  step: `negotiate` or `tools_list`. A restart runs to the same bound.
  Each of the two negotiation probes waits at most 10 s, so a server that
  answers nothing fails after 20 s at most, sooner when `timeoutMs` is
  shorter.
- `timeoutMs` bounds each call. A call past it throws `McpError` stage
  `timeout`; an aborted `signal` rejects it with the
  signal's `AbortError`, as `fetch` does. Either way the server is sent
  `notifications/cancelled`, and the call is charged as sent, since the
  server may have run it.
- A server that exits while calls are in flight fails each with `McpError`
  stage `exited`, carrying its exit code and stderr tail. Those calls are
  never sent again. The connection's next call starts the server again, at
  most 3 times; after that calls throw `McpError` code `RESTART_LIMIT`.

### Budgets and the journal

- `budget` is what the server may spend: reserved in the caller's budget
  before the server starts, and passed to it as its `--budget-usd` and
  `--budget-tokens` caps, which its script cannot raise. It defaults to
  nothing in both units, so a server that calls models needs `usd` and
  `tokens` granted. A `BudgetError` refuses the connect when the grant
  does not fit, and nothing is started.
- The server reports its spend in each result's `_meta`
  (`dev.vaern/spent`). At `close()` the grant is settled at the last spend
  reported; a server that exited on its own keeps the whole grant charged,
  since its spend is unknown. A restart reserves a new grant.
- `cost` is reserved and charged per call in the caller's budget, as a
  `tool()`'s `cost` is. The default is 0, which reserves nothing.
- A raw `fetch()` to a model's URL, in the caller or in a server, is
  journalled but not metered, as anywhere else in this release.
- Each connect, call, close and unrequested exit is a record in the
  caller's journal: `mcp.connect`, `mcp.call`, `mcp.close` and `mcp.exit`
  (see [journal.md](journal.md)). `vaern replay` of the caller starts no
  server and serves them from there. For a command server the journal
  holds the command, its arguments and the names of the `env` variables,
  never their values.

Deferred: MCP Tasks and elicitation.

Absent: resources, prompts and completions, sampling, roots,
`subscriptions/listen`, HTTP and other remote transports, OAuth, MCP
revisions before 2025-11-25, and an `outputSchema` from `tool()`.

## Limits

- The JavaScript heap is capped at 256 MiB. Exceeding it throws
  `InternalError: out of memory` at the allocation's location, and the run
  exits with code 1.
- Each module source, the entry file included, must be valid UTF-8 and at
  most 64 MiB, a quarter of the heap cap. A larger file fails to load with
  an error naming the file and the limit, before any of it is read. A
  leading UTF-8 byte order mark is ignored, so it does not shift reported
  columns.
