# Run journal

`vaern run` records each run in an append-only journal whose records are
chained by SHA-256, so an edit to any record is detected. This page is the
on-disk format.

## Where it is

```
<home>/runs/<run-id>/journal.jsonl
<home>/runs/latest            the newest run id
```

`<home>` is `$VAERN_HOME` when set, else `.vaern` in the working directory.
`<run-id>` is the UTC start time and six hex digits, for example
`20261110-093012-4f1a2b`. `vaern run --no-journal` writes nothing. Runs are
never deleted by the runtime.

The run directory is created while the engine starts, before the script is
read. A run that stops before its first record (the script file is missing
or unreadable, or the engine fails to start) has its empty directory
removed, and `latest` then names a run with no journal: `vaern journal
verify latest` exits 1 with `run '<id>' has no journal`.
When several runs start at the same moment in one home, `latest` names one
of them; pass the run id to address another.

A script cannot open anything under `<home>` with `vaern:fs`: reads, writes
and appends there reject with `EPERM`, so a run cannot edit its own journal
or a budget ledger that way. The chain itself proves only that a file is
internally consistent. Anyone who can write the file by other means can
rewrite it with a recomputed chain, so keep the final hash that `vaern
journal verify` prints somewhere else when the record has to be trusted
later.

## Lines

One record per line:

```
{"h":"<64 lowercase hex>","r":<record JSON>}
```

- `h` = SHA-256 of: the previous line's `h` (64 zeros for the first line),
  a newline (`0x0a`), then the exact bytes of `<record JSON>`.
- The record starts at byte 76 of the line and ends one byte before the
  newline, so the bytes that were hashed can be taken from the line as
  written. Nothing needs to be re-serialised to check a hash.
- `jq .r journal.jsonl` prints the records.

## Records

Every record starts with `seq` (0, 1, 2, …), `kind` and `at_us`
(microseconds since the Unix epoch). Records contain no floating-point
numbers.

| kind | fields |
|---|---|
| `run.start` | `vaern` (version), `script`, `script_sha256`, `argv`, `budget_caps` {`nano_usd`, `tokens`} (from `--budget-usd` and `--budget-tokens`; `null` when not given), `random_seed` (32 hex digits: the four 32-bit words, in order, that seed `Math.random`), `policy`: the `vaern.toml` in force as {`path`, `sha256`, `env_allow`, `mcp_commands`} (the `[env] allow` and `[mcp] commands` lists, each `null` when the file has no such key), or `null` when no policy applied, and `mcp`: `"serve"` for a run started by `vaern mcp serve` |
| `module.load` | `path`, `sha256` of the source as read. One per module evaluated, the entry script first |
| `console` | `fd` (1 stdout, 2 stderr), `text`: exactly what was written, newline included. A write over 1 MiB keeps its first 1 MiB and adds `truncated` |
| `fetch` | `eid`, `dur_us`, `turn`, `req` {`method`, `url`, `headers`, `body`}, then `res` {`status`, `status_text`, `url` (after redirects), `headers`, `body`} or `error` {`stage`, `url`, `message`, `action`} |
| `fs` | `eid`, `dur_us`, `turn`, `req` {`op`, `path` as passed; writes add `len` and `sha256` of the data}, then `res` (`text` or `bytes` for reads, `{}` for writes) or `error` {`stage`, `code`, `path`, `message`, `action`} |
| `model.call` | `eid`, `dur_us`, `turn`, `req` {`base_url`, `model`, `body`: the request body as sent}, then `res` {`status`, `body`: the response text as received (for a streamed call, the event stream as received), `usage` {`input_tokens`, `output_tokens`}, `charged_nano_usd`} or `error` {`stage`, `url`, `status`, `message`, `action`, `sent` (false when the call failed before any of the request was written), `charged_nano_usd` (the reserve the failure kept, 0 when nothing was sent)}. A call refused before dispatch (`stage` `config`) is not recorded |
| `tool.call` | `eid`, `req` {`name`, `args`}. Written when the tool starts, so the effects it makes follow it |
| `tool.result` | `eid` (the same as its `tool.call`), `dur_us`, `req` {`name`}, then `res` {`value`} or `error` {`stage`, `message`} |
| `mcp.connect` | `eid`, `dur_us`, `turn`, `req` {`script` (the path resolved against the calling module), `budget` {`nano_usd`, `tokens`} (the server's grant), `timeout_ms`, `script_sha256`; a restart adds `conn` (the request id of the first connect) and `restart` (1 to 3); a command server has instead `command`, `args`, `env` (the names of the variables `connect()` set, never their values), `cwd` and `timeout_ms`}, then `res` {`protocol_version`, `server` {`name`, `version`}, `instructions`, `tools` (the list as received), `server_run` (the server's own run id; `null` when the caller keeps no journal)} or `error` {`stage`, `code`, `server`, `message`, `action`, `sent`, and `exit_code` and `stderr` (its last 4 KiB) when the server left them} |
| `mcp.call` | `eid`, `dur_us`, `turn`, `req` {`server`, `tool`, `args`}, then `res` {`content`, `structured`, `is_error`, `spent_nano_usd`, `spent_tokens` (what the server reported it had spent so far; `null` when it reported nothing)} or `error` {`stage`, `code`, `server`, `message`, `action`, `sent`, and `exit_code`, `stderr` and `rpc` (the JSON-RPC error code) when known} |
| `mcp.close` | `eid`, `dur_us`, `turn`, `req` {`server`, `conn`, `start` (the request id of the server's start, when it was restarted), `at`: `"run.end"` for a connection the script left open}, then `res` {`server_run`, `exit_code`, `spent_nano_usd`, `spent_tokens`} |
| `mcp.exit` | `eid`, `dur_us`, `turn`, `req` {`server`, `conn`, `start`}, then `res` {`server_run`, `exit_code`}: a server that exited without being closed. No script call starts it; its `eid` is taken when the exit is seen |
| `budget.reserve` | `rid`, `run`, `for` (`model.call`, `tool.call`, `mcp.connect` for a server's grant, or `mcp.call` for a handle's declared cost), `nano_usd`, `tokens`, `remaining_nano_usd`, `remaining_tokens` (before this reserve; `null` without a limit). Synced to disk before the call is sent |
| `ledger.open` | `name`, `spent_nano_usd`, `spent_tokens`: a named ledger's balance when this run opened it, unsettled reserves included |
| `budget.settle` | `rid`, `run`, `nano_usd`, `tokens`: the amount charged for that reserve |
| `run.end` | `exit_code`, `error` (when the run failed), `records` (count including this one), `transcript_sha256` |

A `fetch`, `model.call` or `mcp.call` record also has `aborted: true` when
the script aborted the call's `AbortSignal` while the call was pending. The
script's promise rejected at that moment, so the `res` or `error` that
follows is what arrived after it, which the script never saw: a reply can
complete in the instant between the abort and the cancellation of its
request.

The transcript is the run's `console` records in order. `transcript_sha256`
is SHA-256 over, for each of them, `<fd>:<UTF-8 byte length of text>:<text>`.

Effects (`fetch`, `fs`, `model.call`, a tool call's two records, and the
`mcp.*` records):
- `eid` numbers effects in the order the script started them. The record
  is written when the effect completes, so records appear in completion
  order.
- A `fetch`, `fs` or `model.call` that the run's `vaern.toml` refused
  records `error` {`denied` (`fs.read`, `fs.write` or `net`), `target`,
  `policy`, `reason`, `action`, `message`} in place of the fields above; a
  model call adds `charged_nano_usd`, which is 0. A `fetch` refused at a
  redirect hop sent its earlier hops; the refused host received nothing.
- A body is stored as `{"utf8": text}` when it is valid UTF-8, else as
  `{"b64": base64}`.
- No record holds more than 1 MiB (1,048,576 bytes) of one body or one
  console write. Content over that keeps its first 1 MiB, cut back to a
  character boundary for text, and gains `"truncated": {"len", "sha256"}`:
  the length and SHA-256 of all of it. This applies to a fetch's request
  and response bodies, a `vaern:fs` read, a model call's request and reply,
  and a console write. The script still receives everything; only the
  record is cut. `transcript_sha256` still covers every console write in
  full. A journal therefore grows by at most about 2 MiB per effect, but
  there is no limit on the number of records or on the size of the file.
  Tool arguments and results are recorded whole.
- The values of the `Authorization`, `Proxy-Authorization`, `Cookie`,
  `Set-Cookie`, `X-Api-Key` and `Api-Key` headers are stored as
  `"[redacted]"`.
- In every recorded URL (a fetch's `url`, a response's final `url`, a
  `Location` or `Content-Location` header, a model call's `base_url`, and
  the `url` and `message` of an error) the password of `user:password@host` is stored as
  `[redacted]`, and so is the value of any query parameter whose name
  contains `key`, `token`, `secret`, `password`, `passwd`, `signature` or
  `credential`, ignoring case. A user name is kept. A URL with nothing to
  redact is recorded exactly as the script gave it.
- Secrets carried anywhere else are recorded as sent: a request or response
  body, a header not listed above, a query parameter with another name, the
  script's arguments in `run.start`, and anything the script prints.
- Money is integer nano-USD (10^-9 USD). `charged_nano_usd` is computed
  from the reported usage, or is the call's estimate when the server
  reported none, or reported zero tokens for a reply with content (see
  `vaern:ai` in the runtime subset).
- The API key of a model call is not recorded.
- If an effect completes but its record cannot be written, the script gets
  the journal error in place of the result.

Tool arguments that do not match the tool's `parameters` are refused before the tool starts and are not recorded. Effects made inside a tool's `run` are recorded as usual; nothing in their records links them to the tool call.

Incoming `serve()` requests are not recorded.

A server started by `connect()` from `vaern:mcp` keeps its own journal, in
the same home, as a run of its own with `mcp` `"serve"` in its `run.start`.
The tools it serves are recorded there as `tool.call` and `tool.result`;
the requests that asked for them arrived on stdin and are not. The calling
run records what it sent and got back as `mcp.*` effects, and names the
server's run in `server_run`. `runs/latest` names the run started last, so
after a `connect()` it names a server's run.

A named budget's ledger, `<home>/budgets/<name>.jsonl`, uses the same line format and the same two record kinds, without `remaining_*`. `vaern journal verify` takes run ids only; the ledger is verified each time a run loads it.

## Durability

Each line is written and flushed when it is appended. `budget.reserve` and
`run.end` are also synced to disk. `process.exit()` seals the journal with its exit code.

The sync on `budget.reserve` is what a budget costs. A call is never sent
before its reserve is on disk, so a crash cannot leave a dispatched call that
the budget does not know about. Measured with `bench/agent-loop.ts` (2,000
sequential model calls to a loopback stub, release build, Windows), a
metered call takes 0.61 ms and an unmetered one 0.19 ms: about 0.4 ms per
call is the price of crash-safe budgeting. Under `--no-journal` a run's own
budget records no reserve, and the two cost the same.

```
vaern run bench/agent-loop.ts 2000 metered
vaern run bench/agent-loop.ts 2000 plain
```

## Verifying

```
vaern journal verify <run-id|latest>
```

prints the record count and the final hash.

| Exit code | Meaning |
|---|---|
| 0 | Every hash verifies and the run ends with `run.end` |
| 2 | Every hash verifies but there is no `run.end`. The run was interrupted (Ctrl+C, a crash), or its last records were removed |
| 1 | A record does not verify. The error names the first bad record |

Edits, reordering, inserted or deleted records, and records after `run.end`
are all detected. Removing records from the end leaves a valid but unsealed
chain, which looks the same as an interrupted run. To rule that out, keep the
final hash that `vaern journal verify` prints and compare it later.

## Replaying

Runs are replayable: every effect is recorded, and `vaern replay`
reproduces the transcript.

```
vaern replay <run-id|latest>
```

Run it from the directory the run was recorded in, since the journal keeps
the script and module paths as they were given. The replay:

1. Verifies the chain and requires `run.end`.
2. Hashes every module in `module.load` and stops with "has changed since
   the run was recorded" if one differs, before any code runs.
3. Runs the script with the recorded `argv`, the recorded `random_seed`, and
   the recorded `budget_caps` and `ledger.open` balances. No request is sent,
   no file is read or written, and no ledger is opened.
4. Matches each effect the script starts against the recorded effect with the
   same `eid`: same kind, same `req` bytes. Its recorded outcome is handed
   back in journal order, with outcomes that share a `turn` handed back
   together, and never before the loop turn it was recorded in: the promise
   jobs the script queued until then run first, as they did in the run.
   A tool's `run` runs again; the effects it makes are served the same way.
5. Compares each console write with the recorded one, byte for byte, and
   prints only what matches. At the end it compares the exit code and error.

| Exit code | Meaning |
|---|---|
| 0 | The transcript, exit code and error match. A summary line goes to stderr |
| 1 | The first difference, with its record `seq` and both sides cut to 200 bytes, or a reason the run cannot be replayed |

A run cannot be replayed when a record holds only the start of something
the script received: a response body, a file read, a model reply or a
console write over 1 MiB. `vaern replay` refuses it before running anything,
with `replay TRUNCATED` and the record's `seq`. A request body over the
limit does not prevent a replay; its length and hash are compared.

Read live during a replay, so a script whose output depends on them can
diverge: `Date.now()`, `performance.now()`, `process.env`, and the order of
timers against effects. `process.env` is narrowed by the `env_allow` list
in `run.start`, so it holds the same names as in the run, with the values
the replay's environment has now. A replay does not load `vaern.toml`:
operations the policy refused come back from the journal as the same
`PermissionDeniedError`. Fragments of a streamed model reply are handed back
together with its completion. Redacted header values come back as
`"[redacted]"`, and a response's `url` and an error's `url` come back with
their credentials redacted, so a script that prints one diverges there. A stream that failed part-way records only its error, so the
fragments it delivered first are not handed back. A `fetch` or model call
that an `AbortSignal` stopped, or that has `aborted: true`, is held until
the script aborts the same signal again, so the call rejects with the script's own reason, in the
recorded order. A replay in which the script never aborts it waits on it
and diverges there. `serve()` stops a replay,
because incoming requests are not recorded.

`connect()` starts no server under `vaern replay`. Each `mcp.connect`,
`mcp.call` and `mcp.close` is matched like any other effect and its
recorded outcome handed back, including a call that timed out or was
aborted. The server script's SHA-256 is part of the matched request, so a
changed server diverges at its connect. An `mcp.exit` is handed back where
the run saw it, so the replay restarts the connection at the same calls. A
run started by `vaern mcp serve` is refused with `replay MCP_SERVED`:
replay the run that called `connect()`, by its run id, since
`vaern replay latest` names the server's run there.
