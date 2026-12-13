#!/usr/bin/env node
/**
 * test-sandbox.mjs — run the release binary against the fixtures in
 * tests/sandbox_run/ and assert exact stdout, stderr and exit codes.
 *
 *   cargo build --release
 *   node scripts/test-sandbox.mjs
 *
 * The binary is copied into the sandbox folder first, so the run does not
 * depend on the working directory or on anything else in the repository.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const repoRoot = path.resolve(import.meta.dirname, "..");
const sandbox = path.join(repoRoot, "tests", "sandbox_run");
const exe = process.platform === "win32" ? "vaern.exe" : "vaern";
const built = path.join(repoRoot, "target", "release", exe);
const binary = path.join(sandbox, exe);

if (!fs.existsSync(built)) {
  console.error(`missing ${built}\nrun: cargo build --release`);
  process.exit(1);
}
fs.copyFileSync(built, binary);
fs.chmodSync(binary, 0o755);
// Fixtures that write files do so under out/, recreated empty for every run.
fs.rmSync(path.join(sandbox, "out"), { recursive: true, force: true });
fs.mkdirSync(path.join(sandbox, "out"));
// Two names for one file, for policy/gaps: git cannot store a hard link.
fs.writeFileSync(path.join(sandbox, "out", "gaps-original.txt"), "original");
fs.linkSync(path.join(sandbox, "out", "gaps-original.txt"), path.join(sandbox, "out", "gaps-linked.txt"));
// Package fixtures live in resolve/packages because node_modules is never
// tracked; they are installed by copying them into place for each run.
const installed = path.join(sandbox, "resolve", "node_modules");
fs.rmSync(installed, { recursive: true, force: true });
fs.cpSync(path.join(sandbox, "resolve", "packages"), installed, { recursive: true });
// A linked package, as pnpm installs them. "junction" is ignored outside
// Windows, where it lets the link be made without extra privileges.
fs.symlinkSync(path.join(installed, "greeter"), path.join(installed, "linked-greeter"), "junction");
// Files at and one byte past the vaern:fs read cap, made at run time so the
// repository carries no 64 MiB fixture.
const readCap = 64 * 1024 * 1024;
for (const [name, size] of [["exact.bin", readCap], ["over.bin", readCap + 1]]) {
  const file = path.join(sandbox, "out", name);
  fs.writeFileSync(file, "");
  fs.truncateSync(file, size);
}

const aiOffline =
  '{"usd":0.001,"tokens":50}\n' +
  "RESERVE_EXCEEDS_REMAINING tokens 141 50\n" +
  "42\n" +
  "args arguments at $.n: expected integer, found string\n";

// One client session on stdin: the tool call goes last, as its reply is
// the only one that waits on the script.
const lines = (messages) => messages.map((m) => JSON.stringify(m) + "\n").join("");
const mcpMeta = (version) => ({
  "io.modelcontextprotocol/protocolVersion": version,
  "io.modelcontextprotocol/clientCapabilities": {},
});
const mcpRequests = lines([
  { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: mcpMeta("2026-07-28") } },
  { jsonrpc: "2.0", id: 2, method: "tools/list", params: { _meta: mcpMeta("2024-11-05") } },
  {
    jsonrpc: "2.0", id: 3, method: "tools/call",
    params: { name: "add", arguments: { a: 2, b: 3 }, _meta: mcpMeta("2026-07-28") },
  },
]);
const mcpReplies = lines([
  {
    jsonrpc: "2.0", id: 1,
    result: {
      resultType: "complete",
      tools: [
        {
          name: "add", description: "Adds two numbers",
          inputSchema: {
            type: "object",
            properties: { a: { type: "number" }, b: { type: "number" } },
            required: ["a", "b"],
          },
        },
        { name: "fail", description: "", inputSchema: { type: "object", properties: {} } },
      ],
      ttlMs: 0,
      cacheScope: "private",
    },
  },
  {
    jsonrpc: "2.0", id: 2,
    error: {
      code: -32022, message: "Unsupported protocol version",
      data: { supported: ["2026-07-28", "2025-11-25"], requested: "2024-11-05" },
    },
  },
  {
    jsonrpc: "2.0", id: 3,
    result: {
      content: [{ type: "text", text: '{"sum":5}' }],
      isError: false, structuredContent: { sum: 5 }, resultType: "complete",
    },
  },
]);

const cases = [
  {
    name: "--version reports 0.1.0",
    args: ["--version"],
    code: 0,
    stdout: "vaern 0.1.0\n",
  },
  {
    name: "hello.ts strips types and prints",
    args: ["run", "hello.ts"],
    code: 0,
    stdout: "Hello from Vaern (Runtime)!\n",
    stderr: "",
  },
  {
    name: "VAERN_STARTUP_TRACE reports engine-ready time even when the script exits",
    args: ["run", "exit_test.ts"],
    env: { VAERN_STARTUP_TRACE: "1" },
    code: 42,
    stdout: "",
    stderrIncludes: ["vaern: engine ready in ", " ms\n"],
  },
  {
    name: "argv_env.ts receives the script argument",
    args: ["run", "argv_env.ts", "sandbox-arg"],
    code: 0,
    stdout: "Arg: sandbox-arg\n",
  },
  {
    name: "env_test.ts reads the host environment",
    args: ["run", "env_test.ts"],
    env: { VAERN_SANDBOX_VALUE: "from-host" },
    code: 0,
    stdout: "Env: from-host\n",
  },
  {
    name: "a misspelt vaern.toml key stops the run with its line and column",
    args: ["run", "policy/typo/main.ts"],
    code: 1,
    stdout: "",
    stderrIncludes: ["invalid policy '", "vaern.toml:3:1': unknown key 'reed' in [fs]"],
  },
  {
    name: "a valid vaern.toml found above the script lets the run start",
    args: ["run", "policy/valid/main.ts"],
    code: 0,
    stdout: "policy loaded\n",
    stderr: "",
  },
  {
    name: "vaern.toml limits vaern:fs reads and writes, deny entries win",
    args: ["run", "policy/fs/main.ts"],
    code: 0,
    stdout:
      "readable\n" +
      "written\n" +
      "outside read true fs.read [fs] read does not include it\n" +
      "dot-dot escape true fs.read [fs] read does not include it\n" +
      "deny wins true fs.read [fs] deny lists\n" +
      "write outside true fs.write [fs] write does not include it\n",
    stderr: "",
  },
  {
    name: "vaern.toml refuses hard-linked files, policy files and IPv4-mapped spellings",
    args: ["run", "policy/gaps/main.ts"],
    code: 0,
    stdout:
      "linked read true fs.read true the file has 2 hard links, and [fs] rules cannot tell where the others are\n" +
      "linked write true fs.write true the file has 2 hard links, and [fs] rules cannot tell where the others are\n" +
      "plain\n" +
      "policy write true fs.write a run under a policy cannot write a policy file\n" +
      "mapped true net 127.0.0.1:9\n",
    stderr: "",
  },
  {
    name: "vaern.toml refuses fetch and model hosts and narrows process.env",
    args: ["run", "policy/net/main.ts"],
    env: { VAERN_SANDBOX_VALUE: "visible" },
    code: 0,
    stdout:
      "true net example.com:443\n" +
      "true net models.example.com:443\n" +
      '["VAERN_SANDBOX_VALUE"]\n',
    stderr: "",
  },
  {
    name: "the operator's model key is sent without being visible to the script",
    args: ["run", "--no-journal", "policy/key/main.ts"],
    env: { VAERN_AI_API_KEY: "sandbox-key", VAERN_AI_BASE_URL: "" },
    code: 0,
    stdout: "true\nBearer sandbox-key\n",
    stderr: "",
  },
  {
    name: "the operator's model key is withheld from an endpoint it is not bound to",
    args: ["run", "--no-journal", "policy/key/main.ts"],
    env: { VAERN_AI_API_KEY: "sandbox-key", VAERN_AI_BASE_URL: "http://127.0.0.1:9/v1" },
    code: 0,
    stdout: "true\nno key\n",
    stderr: "",
  },
  {
    name: "--policy naming a missing file stops the run",
    args: ["run", "--policy", "policy/missing.toml", "hello.ts"],
    code: 1,
    stdout: "",
    stderrIncludes: ["missing.toml"],
  },
  {
    name: "exit_test.ts exits with 42",
    args: ["run", "exit_test.ts"],
    code: 42,
    stdout: "",
  },
  {
    name: "exit_code.ts ends with process.exitCode when nothing calls exit()",
    args: ["run", "exit_code.ts"],
    code: 3,
    stdout: "",
    stderr: "",
  },
  {
    name: "timer_order.js fires due timers by deadline, then in the order set",
    args: ["run", "timer_order.js"],
    code: 0,
    stdout: "zero\na\nb\nc\nd\ne\nf\ng\nh\nlate\n",
    stderr: "",
  },
  {
    name: "timer_clamp.js runs out-of-range delays as 0 and drains microtasks per timer",
    args: ["run", "timer_clamp.js"],
    code: 0,
    stdout: "inf\ninf microtask\nzero\n2^31\nnan\n",
    stderr: "",
  },
  {
    name: "serve_throw.ts answers a throwing handler with 500 and keeps serving",
    args: ["run", "serve_throw.ts"],
    code: 0,
    stdout: "serve_throw passed\n",
    stderrIncludes: [
      "[ERROR] GET /throw: Error: intentional unhandled failure",
      "serve_throw.ts:8:15",
      "[ERROR] POST /double-read: TypeError: Body has already been consumed",
    ],
    stderrExcludes: ["panicked"],
  },
  {
    name: "serve_drain.ts lets close() finish a request already in flight",
    args: ["run", "serve_drain.ts"],
    code: 0,
    stdout: "serve_sigint drained, exit 0\n",
    stderr: "",
  },
  {
    name: "bad_syntax.ts reports file:line:col without a panic",
    args: ["run", "bad_syntax.ts"],
    code: 1,
    stderrIncludes: ["bad_syntax.ts:1:"],
    stderrExcludes: ["panicked"],
  },
  {
    name: "parse_error.js reports the SyntaxError name, message and location",
    args: ["run", "parse_error.js"],
    code: 1,
    stdout: "",
    stderrIncludes: ["SyntaxError: unexpected token in expression", "parse_error.js:2:"],
    stderrExcludes: ["panicked"],
  },
  {
    name: "accessor.ts rejects an auto-accessor at its location",
    args: ["run", "accessor.ts"],
    code: 1,
    stdout: "",
    stderrIncludes: ["unsupported TypeScript feature 'accessor' in 'accessor.ts:2:3'", "getter and setter"],
    stderrExcludes: ["panicked", "SyntaxError"],
  },
  {
    name: "throws.js reports file:line:col and fails",
    args: ["run", "throws.js"],
    code: 1,
    stderrIncludes: ["Error: boom", "throws.js:1:"],
    stderrExcludes: ["panicked"],
  },
  {
    name: "timer_throws.js fails when a timer callback throws",
    args: ["run", "timer_throws.js"],
    code: 1,
    stdout: "",
    stderrIncludes: ["Error: timer boom", "timer_throws.js:2:"],
    stderrExcludes: ["panicked"],
  },
  {
    name: "no_test_tls.ts finds no built-in TLS test server",
    args: ["run", "no_test_tls.ts"],
    code: 0,
    stdout: "rejected\n",
  },
  {
    name: "body_cap.ts answers an oversized body with 413 before the handler",
    args: ["run", "body_cap.ts"],
    code: 0,
    stdout: "status 413, handler ran 0 times\n",
  },
  {
    name: "console_error.js prints an Error with its frames and cause",
    args: ["run", "console_error.js"],
    code: 0,
    stdout:
      "Error: boom\n    at <anonymous> (console_error.js:2:44)\n" +
      "Caused by: TypeError: inner\n    at <anonymous> (console_error.js:2:44)\n",
    stderr: "",
  },
  {
    name: "url_subset.js parses URLs the way the WHATWG parser does",
    args: ["run", "url_subset.js"],
    code: 0,
    stdout:
      "user p%40ss example.com:8443 /b ?x=1 #top\n" +
      "[::1] 3000 http://[::1]:3000\n" +
      "https://example.com/dir/up?q=a%20b\n" +
      "https://example.com/%7Efoo\n" +
      "?tag=b&q=x+y%26z b 2\n" +
      "v https://example.com/?k=v\n" +
      "https://example.com/new%20path?k=v\n" +
      "false true\n" +
      "a=1&b=two+words\n",
    stderr: "",
  },
  {
    name: "managed_headers.js refuses framing headers on fetch and on served responses",
    args: ["run", "managed_headers.js"],
    code: 0,
    stdout:
      "TypeError: fetch: header 'transfer-encoding' is set by the runtime and cannot be supplied; remove it\n" +
      "500\n",
    stderrIncludes: [
      "[ERROR] GET /: TypeError: serve: handler response: header 'content-length' is set by the runtime",
    ],
    stderrExcludes: ["panicked"],
  },
  {
    name: "multiline_stack.ts reports the source line under multi-line types",
    args: ["run", "multiline_stack.ts"],
    code: 1,
    stdout: "at fail (multiline_stack.ts:12:29)\n",
    stderrIncludes: ["Error: failed uncaught", "multiline_stack.ts:12:29", "multiline_stack.ts:21:1"],
    stderrExcludes: ["panicked"],
  },
  {
    name: "node_fs.ts uses node:fs and fs/promises over vaern:fs",
    args: ["run", "node_fs.ts"],
    code: 0,
    stdout: '"one\\ntwo\\n"\n' + "FsError ENOENT undefined\n",
    stderr: "",
  },
  {
    name: "fs_subset.ts writes, appends and reads files with typed errors",
    args: ["run", "fs_subset.ts"],
    code: 0,
    stdout:
      '"line one\\nline two\\n" 18\n' +
      "FsError open EEXIST true\n" +
      "FsError open ENOENT true\n" +
      "FsError open EISDIR true\n",
    stderr: "",
  },
  {
    name: "fs_limits.ts reads a file at the cap and refuses one a byte over it",
    args: ["run", "fs_limits.ts"],
    code: 0,
    stdout: "67108864\nFsError EFBIG\n",
    stderr: "",
  },
  {
    name: "resolve/linked.ts imports a package through a directory link",
    args: ["run", "resolve/linked.ts"],
    code: 0,
    stdout: "hello, link\n",
    stderr: "",
  },
  {
    name: "resolve/main.ts imports packages from node_modules through exports and main",
    args: ["run", "resolve/main.ts"],
    code: 0,
    stdout: "hello, vaern 1.2.3 5\ntrue\n",
    stderr: "",
  },
  {
    name: "resolve/missing_package.js lists every node_modules directory tried",
    args: ["run", "resolve/missing_package.js"],
    code: 1,
    stdout: "",
    stderrIncludes: [
      "module resolution failed for 'not-installed'",
      `tried: ${path.join(sandbox, "resolve", "node_modules", "not-installed")}\n`,
      `tried: ${path.join(sandbox, "node_modules", "not-installed")}\n`,
      "Vaern does not download packages.",
    ],
    stderrExcludes: ["panicked", "runtime exception"],
  },
  {
    name: "heap_limit.js stops at the heap limit with a located error",
    args: ["run", "heap_limit.js"],
    code: 1,
    stdout: "",
    stderrIncludes: ["InternalError: out of memory", "heap_limit.js:3:"],
    stderrExcludes: ["panicked"],
  },
  {
    name: "ai_offline.ts refuses a model call over budget and runs tools, journalled",
    args: ["run", "ai_offline.ts"],
    env: { VAERN_HOME: "out/home" },
    code: 0,
    stdout: aiOffline,
    stderr: "",
  },
  {
    name: "replay latest reproduces ai_offline.ts from its journal",
    args: ["replay", "latest"],
    env: { VAERN_HOME: "out/home" },
    code: 0,
    stdout: aiOffline,
    stderrIncludes: ["reproduced: 4 console records, exit code 0"],
  },
  {
    name: "replay of an unknown run id fails with the next step",
    args: ["replay", "no-such-run"],
    env: { VAERN_HOME: "out/home" },
    code: 1,
    stdout: "",
    stderrIncludes: ["'no-such-run' is not a run id", "or `latest`"],
  },
  {
    name: "mcp serve answers N, refuses an older version and calls a tool",
    args: ["mcp", "serve", "mcp_server.ts"],
    env: { VAERN_HOME: "out/home" },
    input: mcpRequests,
    code: 0,
    stdout: mcpReplies,
    stderr: "adding 2 and 3\n",
  },
  {
    // The server's console goes to its stderr, which the client keeps for
    // its errors and does not print.
    name: "connect() starts mcp_server.ts and calls its tools",
    args: ["run", "mcp_client.ts"],
    env: { VAERN_HOME: "out/home" },
    code: 0,
    stdout: 'calc 2026-07-28 add,fail\n{"sum":5}\nToolError run: Error: no luck\n',
    stderr: "",
  },
  {
    // A server that is not a vaern script, started by command: plain Node,
    // which knows only initialize, as servers built on the MCP SDKs do.
    name: "connect() starts a command server and speaks 2025-11-25 with it",
    args: ["run", "mcp_command.ts"],
    env: { VAERN_HOME: "out/home", NODE_BIN: process.execPath },
    code: 0,
    stdout:
      "node-echo 1.0.0 2025-11-25 echo\n" +
      '"hello from vaern"\n' +
      "McpError spawn SPAWN_FAILED\n",
    stderr: "",
  },
  {
    // Calls past the per-connection bound are refused, not queued, and the
    // connection keeps working once the others are answered.
    name: "a connection refuses a call past 64 waiting with McpError BUSY",
    args: ["run", "mcp_busy.ts"],
    env: { VAERN_HOME: "out/home" },
    code: 0,
    stdout:
      "64 answered, 1 refused\n" +
      "McpError call BUSY: 64 calls are already waiting on this server\n" +
      '{"sum":5}\n',
    stderr: "",
  },
  {
    // The whole start runs to one deadline: timeoutMs, here 6 s.
    name: "connect() fails a server that stops after the probe at timeoutMs",
    args: ["run", "mcp_start_timeout.ts", "./mcp_stuck_after_probe.ts", "6000"],
    env: { VAERN_HOME: "out/home" },
    code: 0,
    stdout: "McpError timeout TIMEOUT step tools_list\n",
    stderr: "",
    minMs: 6000,
    maxMs: 9000,
  },
  {
    // A timeoutMs under 5 s still gives the start 5 s.
    name: "connect() fails a server that never answers at the 5 s floor",
    args: ["run", "mcp_start_timeout.ts", "./mcp_stuck_before_probe.ts", "1000"],
    env: { VAERN_HOME: "out/home" },
    code: 0,
    stdout: "McpError timeout TIMEOUT step negotiate\n",
    stderr: "",
    minMs: 5000,
    maxMs: 8000,
  },
];

const norm = (s) => s.replaceAll("\r\n", "\n");
let failed = 0;

for (const c of cases) {
  const began = performance.now();
  const r = spawnSync(binary, c.args, {
    cwd: sandbox,
    encoding: "utf8",
    env: { ...process.env, ...c.env },
    input: c.input ?? "",
  });
  const took = performance.now() - began;
  const stdout = norm(r.stdout ?? "");
  const stderr = norm(r.stderr ?? "");
  const problems = [];

  // Cases that pin a time bound give the window the run must end in.
  if (c.minMs !== undefined && took < c.minMs) problems.push(`ended after ${Math.round(took)} ms, before ${c.minMs} ms`);
  if (c.maxMs !== undefined && took >= c.maxMs) problems.push(`ended after ${Math.round(took)} ms, not before ${c.maxMs} ms`);

  if (r.status !== c.code) problems.push(`exit code ${r.status}, expected ${c.code}`);
  if (c.stdout !== undefined && stdout !== c.stdout) {
    problems.push(`stdout ${JSON.stringify(stdout)}, expected ${JSON.stringify(c.stdout)}`);
  }
  if (c.stderr !== undefined && stderr !== c.stderr) {
    problems.push(`stderr ${JSON.stringify(stderr)}, expected ${JSON.stringify(c.stderr)}`);
  }
  for (const needle of c.stderrIncludes ?? []) {
    if (!stderr.includes(needle)) problems.push(`stderr lacks ${JSON.stringify(needle)}: ${stderr}`);
  }
  for (const needle of c.stderrExcludes ?? []) {
    if (stderr.includes(needle)) problems.push(`stderr contains ${JSON.stringify(needle)}: ${stderr}`);
  }

  if (problems.length === 0) {
    console.log(`PASS  ${c.name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${c.name}`);
    for (const p of problems) console.log(`      ${p}`);
  }
}

console.log(`\n${cases.length - failed}/${cases.length} sandbox cases passed`);
process.exit(failed === 0 ? 0 : 1);
