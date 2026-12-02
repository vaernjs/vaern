# Benchmarks

Measurements for Vaern 0.0.9 against 0.0.8, including the runs Vaern loses.
Every benchmark was re-run for 0.0.9. Earlier releases' sections follow.
Machine data and raw values are in [bench.json](bench.json).

All runs: Microsoft Windows 11 Pro (x86_64), 11th Gen Intel(R) Core(TM) i7-11850H @ 2.50GHz (8 cores, 16 threads), 16 GB RAM. For 0.0.8, the builds measured were made from `main` before the version number was set; for its `vaern:mcp` re-run, the 0.0.7 binary was built from the `v0.0.7` tag in the same session, and its size matches the release's; the hardening re-run used the 0.0.7 build measured in the 0.0.7 section.

## 0.0.9 against 0.0.8 (2026-12-02)

0.0.9 is a performance release. The 0.0.8 binary was built from the
`v0.0.8` release commit and measured in the same session; the 0.0.9 build
was made from `main` before the version number was set. Each hyperfine row
is `-N`, run once with each version listed first. Other processes kept the
machine busy, so startup and MCP connect were also measured as paired,
interleaved rounds: each round runs both binaries back to back, alternating
which goes first, and the table gives the median of the per-round
differences with a bootstrap 95% interval.

| Benchmark | 0.0.9 | 0.0.8 | Order | Status |
|---|---|---|---|---|
| Startup and greeting | 12.9 ms ± 1.5 | 14.6 ms ± 0.5 | 0.0.8 first | **Win, −1.7 ms** |
| Startup and greeting | 12.6 ms ± 0.7 | 15.8 ms ± 1.7 | 0.0.9 first | **Win, −3.1 ms** |
| Startup and greeting, paired (300 rounds) | | | interleaved | **−1.98 ms** (−2.08 .. −1.83) |
| Startup and greeting, `--no-journal` | 11.2 ms ± 1.3 | 11.7 ms ± 0.5 | 0.0.8 first | Within noise |
| Startup and greeting, `--no-journal` | 10.4 ms ± 0.9 | 12.9 ms ± 1.4 | 0.0.9 first | Win, −2.4 ms |
| Startup, `--no-journal`, paired (300 rounds) | | | interleaved | **−1.22 ms** (−1.35 .. −1.11) |
| Loopback fetch and JSON parse | 18.2 ms ± 3.5 | 20.6 ms ± 5.7 | 0.0.8 first | Within noise |
| Loopback fetch and JSON parse | 19.5 ms ± 6.9 | 21.8 ms ± 2.4 | 0.0.9 first | Within noise |
| MCP connect, one call, close | 36.1 ms ± 2.7 | 42.0 ms ± 7.3 | 0.0.8 first | Within noise |
| MCP connect, one call, close | 39.4 ms ± 5.3 | 36.1 ms ± 2.1 | 0.0.9 first | Within noise (+3.3 ms, under σ) |
| MCP connect, paired (150 rounds) | | | interleaved | −1.37 ms (−1.83 .. −1.02) |
| MCP connect, `--no-journal` | 31.5 ms ± 3.9 | 29.0 ms ± 1.6 | 0.0.8 first | Within noise (+2.5 ms, under σ) |
| MCP connect, `--no-journal` | 28.2 ms ± 1.4 | 30.5 ms ± 3.7 | 0.0.9 first | Within noise |
| Arithmetic loop (1M) | 39.7 ms ± 1.3 | 42.0 ms ± 2.7 | 0.0.8 first | Within noise |
| Arithmetic loop (1M) | 44.1 ms ± 3.0 | 43.6 ms ± 1.7 | 0.0.9 first | Within noise |
| Arithmetic loop (50M) | 1.374 s ± 0.074 | 1.333 s ± 0.042 | 0.0.8 first | Within noise |
| Arithmetic loop (50M) | 1.358 s ± 0.071 | 1.409 s ± 0.074 | 0.0.9 first | Within noise |
| Parallel HTTP (100 requests) | 51.5 ms ± 5.4 | 59.3 ms ± 8.9 | 0.0.8 first | Within noise |
| Parallel HTTP (100 requests) | 53.3 ms ± 5.7 | 55.1 ms ± 9.3 | 0.0.9 first | Within noise |
| Idle HTTP server, CPU over 3 s | 0.0 ms | 0.0 ms | | Unchanged |

**Loss, every release:** the 50M arithmetic loop takes 1.37 s against Node's
0.249 s ± 0.007, 5.5x slower. QuickJS interprets bytecode; V8 compiles the
loop. A newer quickjs-ng was tried for this release and not taken, because
out-of-memory errors could no longer be caught by the script.

Where the startup time went: the JavaScript behind `vaern:ai` and
`vaern:mcp` is now compiled the first time a module imports it, not on
every run, and the run journal's directory and file are created on a helper
thread while the engine starts. About 5.4 ms of every run is process
creation on Windows (an empty Rust binary), which no change here can remove.

Connecting to an MCP server costs about 19 ms over a plain run, measured in
the paired rounds (0.0.9: 32.6 against 13.6 ms; 0.0.8: 33.9 against
15.5 ms). That cost is unchanged; 0.0.8's published +26.3 ms came from a
busier session. The paired gain is the startup work saved in two processes.

Memory. Peak RSS for `hello.ts` is 7.8 MB against 7.9 MB for 0.0.8, the
largest peak working set over 5 runs each. `bench/agent-loop.ts` peaks at
10.3 MB after 1,000 metered model calls and at 10.3 MB after 10,000 (3 runs
each, `--no-journal`): memory does not grow with the length of a run.

Model call overhead, from `bench/agent-loop.ts`, 2,000 sequential calls to a
loopback stub in the same process, 3 runs each:

| Calls | With the journal | `--no-journal` |
|---|---|---|
| Metered (a budget is set) | 0.61 ms | 0.19 ms |
| Plain (no budget) | 0.19 ms | 0.18 ms |

The 0.4 ms a metered call adds is the reserve being synced to disk before
the call is sent, so a crash cannot leave a dispatched call that the budget
does not know about. [docs/journal.md](../docs/journal.md) states it as the
cost of crash-safe budgeting.

Binary size of the 0.0.9 build, stripped: 10,361,856 bytes (0.0.8:
10,335,744, +26,112), 5,366,784 bytes under the 15 MiB budget.

## 0.0.8 against 0.0.7, after `vaern:mcp` (2026-11-26)

Every run now registers the MCP bridges and its event loop checks for MCP work, so startup and loopback fetch were repeated. Each row is one hyperfine call, `-N`, 3 warmups, 30 runs, with the journal on unless noted. `node -e 0` took 42.2 ms ± 3.1 in this session.

| Benchmark | 0.0.8 | 0.0.7 | Order | Status |
|---|---|---|---|---|
| Startup and greeting | 20.1 ms ± 1.2 | 18.9 ms ± 1.0 | 0.0.7 first | **Loss, +1.2 ms** |
| Startup and greeting | 20.1 ms ± 1.4 | 19.8 ms ± 1.5 | 0.0.8 first | +0.3 ms, within noise |
| Startup and greeting, `--no-journal` | 17.9 ms ± 0.8 | 18.9 ms ± 3.1 | 0.0.7 first | Within noise |
| Loopback fetch and JSON parse | 29.9 ms ± 8.9 | 27.8 ms ± 8.4 | 0.0.7 first | Within noise |
| Loopback fetch and JSON parse | 28.1 ms ± 8.0 | 27.8 ms ± 5.3 | 0.0.8 first | Within noise |

0.0.8 read 20.1 ms in both startup calls, against 18.9 and 19.8 ms for 0.0.7, so startup with the journal is reported as a loss of up to 1.2 ms. It has not been profiled; the startup prelude and the bridges registered at every start grew with `vaern:mcp`. Peak RSS for `hello.ts` is 8.3 MB against 8.2 MB, the largest peak working set over 5 runs each.

A new row, not a regression: starting an MCP server. `bench/mcp-connect.ts` connects to `examples/mcp/calc-server.ts`, calls its tool once and closes it, so it runs two vaern processes. Same binary, one hyperfine call:

| Benchmark | Wall time | Against `hello.ts` (21.3 ms ± 1.2) |
|---|---|---|
| MCP connect, one call, close | 47.6 ms ± 4.0 | +26.3 ms |
| The same, `--no-journal` (caller and server) | 40.1 ms ± 2.7 | +18.8 ms |

Binary size of the 0.0.8 release build, stripped: 10,335,744 bytes (0.0.7: 9,891,328, +444,416, of which 42,496 came with the hardening below), 5,392,896 bytes under the 15 MiB budget. Tokio's `process` feature and the MCP protocol, server and client are the rest.

## 0.0.8 against 0.0.7, after the hardening (2026-11-11)

Measured after the response cap moved to 64 MiB and journal records were limited to 1 MiB of a body. Only the two runs those changes touch were repeated. The 0.0.7 column is the build measured for 0.0.7, below. Each row is one hyperfine call with the journal on.

| Benchmark | 0.0.8 build | 0.0.7 | Order | Status |
|---|---|---|---|---|
| Startup and greeting | 19.4 ms ± 1.1 | 19.7 ms ± 1.6 | 0.0.7 first | Within noise |
| Startup and greeting | 19.8 ms ± 1.9 | 18.9 ms ± 1.3 | 0.0.8 build first | Within noise |
| Loopback fetch and JSON parse | 25.6 ms ± 7.6 | 27.5 ms ± 8.0 | 0.0.7 first | Within noise |
| Loopback fetch and JSON parse | 28.7 ms ± 8.1 | 24.5 ms ± 5.7 | 0.0.8 build first | Within noise |

Whichever build ran second was faster in all four calls, so the differences are an effect of order, not of the build. The journal's startup cost reported for 0.0.7 is unchanged.

Binary size at that point, stripped: 9,933,824 bytes (0.0.7: 9,891,328, +42,496).

## 0.0.7 against 0.0.6 (2026-11-09)

All runs: Microsoft Windows 11 Pro (x86_64), 11th Gen Intel(R) Core(TM) i7-11850H @ 2.50GHz (8 cores, 16 threads), 16 GB RAM, 2026-11-09. Wall time is the hyperfine mean ± σ with `-N` and 3 warmups, over 30 runs for startup and fetch, 20 for the others and 10 for the 50M loop. Peak RSS is the largest peak working set over 5 runs. The 0.0.7 build measured was made the day before the release, without its version number and without one later fix that renames a temporary file in the journal; the binary size below is the release build's. The 0.0.6 binary was built from the `v0.0.6` tag in the same session. Since 0.0.6, every `vaern run` writes a journal. Each row is one hyperfine call with 0.0.6 listed first, and startup and parallel HTTP were repeated with 0.0.7 first. The machine was busier than on 2026-11-07 (`node -e 0` took 80 ms, against 39 ms then), so σ is wider; compare within a row only. The journal goes to `$VAERN_HOME` on the local system disk.

| Benchmark | 0.0.7 | 0.0.7, `--no-journal` | 0.0.6 | Comparison | Peak RSS (0.0.7 / 0.0.6) | Status |
|---|---|---|---|---|---|---|
| Startup and greeting | 26.4 ms ± 3.2 | 19.6 ms ± 3.0 | 19.8 ms ± 1.4 | `node -e 0`: 80.3 ms | 7.7 / 7.8 MB | **Loss with the journal, +6.6 ms** (+4.6 ms with 0.0.7 first); without it, within noise |
| Loopback fetch and JSON parse | 32.6 ms ± 4.1 | 29.0 ms ± 5.8 | 30.9 ms ± 8.6 | | 9.6 / 10.3 MB | Within noise |
| Arithmetic loop (1M) | 74.7 ms ± 8.8 | | 67.2 ms ± 11.3 | Node: 155.5 ms | 8.0 / 8.1 MB | +7.5 ms, within σ; about the journal's startup cost. Win vs Node |
| Arithmetic loop (50M) | 2.336 s ± 0.139 | | 2.254 s ± 0.124 | Node: 0.435 s | | Within noise of 0.0.6; **loss, 5.4x slower than Node** |
| Parallel HTTP (100 requests) | 77.9 ms ± 12.1 | | 70.2 ms ± 7.9 | | 17.1 / 17.7 MB | +7.7 ms (+3.7 ms with 0.0.7 first), within σ; about the journal's startup cost |
| Idle HTTP server, CPU over 3 s | 0.0 ms | | 0.0 ms | | | Unchanged |

The journal costs about 5 ms per run on this machine. Creating a run directory and file takes about 1.5 ms here and syncing one record about 1.8 ms more, measured on their own; the journal syncs once, at `run.end`, so that accounts for about 3 ms. The rest has not been profiled. `vaern run --no-journal` removes the cost.

Binary size, stripped: 9,891,328 bytes (0.0.6: 16,103,936; the LTO build below: 9,427,456, +463,872 for the journal, `vaern:ai` and replay), 5,837,312 bytes under the 15 MiB budget.

## Earlier measurements

### 0.0.6 against 0.0.5 (2026-11-04)

All runs: Microsoft Windows 11 Pro (x86_64), 11th Gen Intel(R) Core(TM) i7-11850H @ 2.50GHz (8 cores, 16 threads), 16 GB RAM, 2026-11-04.
Wall time is the hyperfine mean ± σ with `-N` and 3 warmups, over 30 runs for startup and fetch, 20 for the others and 10 for the 50M loop. Each table row comes from one hyperfine call with 0.0.5 listed first; a second session with 0.0.6 first gave the same verdicts except where noted. Peak RSS is the largest peak working set over 5 runs.

| Benchmark | 0.0.6 | 0.0.5 | Comparison | Peak RSS (0.0.6 / 0.0.5) | Status |
|---|---|---|---|---|---|
| Startup and greeting | 15.7 ms | 14.4 ms | `node -e 0`: 42.2 ms | 7.9 / 8.0 MB | **Loss vs 0.0.5, +1.3 ms**; win vs Node |
| Loopback fetch and JSON parse | 24.0 ms | 23.1 ms | | 10.3 / 10.4 MB | Within noise (σ 8.6 and 4.9 ms) |
| Arithmetic loop (1M) | 42.6 ms | 42.7 ms | Node: 83.2 ms | 8.2 / 8.4 MB | Win vs Node (Node startup dominates) |
| Arithmetic loop (50M) | 1.401 s | 1.383 s | Node: 0.252 s | | **Loss, 5.6x slower than Node**; within noise of 0.0.5 |
| Parallel HTTP (100 requests) | 50.0 ms | 50.1 ms | | 17.4 / 19.6 MB | Same time, 2.2 MB less memory |
| Idle HTTP server, CPU over 3 s | 0.0 ms | 0.0 ms | | | Unchanged |

The startup loss held in both orders (+1.1 ms with 0.0.6 first). It has not been profiled yet; the startup prelude grew in this release with `URL`, `TextDecoder` and `vaern:fs`. With 0.0.6 first, the 50M loop read 8% slower than 0.0.5, which did not hold with 0.0.5 first, so it is reported as noise.

Binary size, stripped: 16,103,936 bytes (0.0.5: 15,860,224, +243,712). This is 375,296 bytes over the 15 MiB budget.

### Hardening after 0.0.6 (2026-11-07)

Re-run on 2026-11-07 on the same machine, after the fetch body cap, the pool timer and the streaming backpressure change. The 0.0.6 binary was built from the `v0.0.6` tag in the same session; each row is one hyperfine call with 0.0.6 listed first, using the commands below, and startup and parallel HTTP were repeated with the new build first. Absolute times are lower than on 2026-11-04 for both builds; compare within a row only.

| Benchmark | Unreleased | 0.0.6 | Comparison | Status |
|---|---|---|---|---|
| Startup and greeting | 10.7 ms ± 1.1 | 10.1 ms ± 0.6 | `node -e 0`: 39.3 ms | **Loss, +0.6 ms** (+0.7 ms with the new build first) |
| Loopback fetch and JSON parse | 16.1 ms ± 3.7 | 17.3 ms ± 5.8 | | Within noise |
| Arithmetic loop (1M) | 38.2 ms ± 1.4 | 38.8 ms ± 2.3 | Node: 86.9 ms | Within noise; win vs Node |
| Arithmetic loop (50M) | 1.415 s ± 0.043 | 1.412 s ± 0.045 | Node: 0.262 s | **Loss, 5.4x slower than Node**; unchanged from 0.0.6 |
| Parallel HTTP (100 requests) | 50.0 ms ± 3.7 | 48.2 ms ± 3.4 | | Within noise (−1.2% with the new build first) |
| Idle HTTP server, CPU over 3 s | 0.0 ms | 0.0 ms | | Unchanged |

The startup loss has not been profiled. The likely cause is the larger JavaScript prelude evaluated at every start (the managed-header list, the stream wait map and the `TextDecoder` option checks); the fetch client and its pool timer are built only on the first fetch, so `hello.ts` does not pay for them.

Binary size, stripped: 16,166,912 bytes (0.0.6: 16,103,936, +62,976), 438,272 bytes over the 15 MiB budget.

### With fat LTO (2026-11-07)

The release profile then gained `lto = "fat"` and `codegen-units = 1`. The same comparison, same session, 0.0.6 listed first:

| Benchmark | Unreleased, LTO | 0.0.6 | Comparison | Status |
|---|---|---|---|---|
| Startup and greeting | 10.4 ms ± 1.3 | 10.9 ms ± 0.8 | | Within noise (−0.4 ms with the new build first); the loss above is gone |
| Loopback fetch and JSON parse | 14.2 ms ± 3.0 | 15.0 ms ± 2.5 | | Within noise |
| Arithmetic loop (1M) | 38.9 ms ± 1.7 | 39.9 ms ± 2.3 | | Within noise |
| Arithmetic loop (50M) | 1.348 s ± 0.026 | 1.409 s ± 0.052 | Node: 0.249 s | 4% faster than 0.0.6; **loss, 5.4x slower than Node** |
| Parallel HTTP (100 requests) | 47.2 ms ± 2.7 | 45.4 ms ± 3.7 | | Within noise |
| Idle HTTP server, CPU over 3 s | 0.0 ms | 0.0 ms | | Unchanged |

Binary size, stripped: 9,427,456 bytes (0.0.6: 16,103,936, −6,676,480), 6,301,184 bytes under the 15 MiB budget. The cost is build time: a cold `cargo build --release` takes about 10 minutes on this machine instead of about 2.

## Reproduction commands

Build first with `cargo build --release`. To compare two versions, pass both binaries to the same hyperfine call.

### Startup

```bash
hyperfine -N --warmup 3 --runs 30 'target/release/vaern run examples/hello.ts' 'target/release/vaern run --no-journal examples/hello.ts' 'node -e 0'
```

### Loopback fetch

```bash
hyperfine -N --warmup 3 --runs 30 'target/release/vaern run examples/fetch-json.ts'
```

### Compute loops

At 1M iterations Node's process startup outweighs the loop. At 50M the loop dominates and Node wins: Vaern interprets QuickJS bytecode without a JIT, while V8 compiles the loop to machine code.

```bash
hyperfine -N --warmup 3 --runs 20 'target/release/vaern run bench/compute-loop.ts' 'node bench/compute-loop.ts'
```

```bash
hyperfine -N --warmup 2 --runs 10 'target/release/vaern run bench/compute-heavy.ts' 'node bench/compute-heavy.ts'
```

### Parallel HTTP

```bash
hyperfine -N --warmup 3 --runs 20 'target/release/vaern run bench/serve-concurrent.ts'
```

### MCP connect

```bash
hyperfine -N --warmup 3 --runs 30 'target/release/vaern run examples/hello.ts' 'target/release/vaern run bench/mcp-connect.ts' 'target/release/vaern run --no-journal bench/mcp-connect.ts'
```

### Model call overhead

The script serves an OpenAI-compatible stub and calls it sequentially. `metered` sets a budget; `plain` sets none.

```bash
target/release/vaern run bench/agent-loop.ts 2000 metered
target/release/vaern run bench/agent-loop.ts 2000 plain
```

### Idle server CPU

Pass any number of binaries to compare them. Windows reports process CPU time in 15.6 ms steps.

```bash
node bench/idle-cpu.mjs target/release/vaern
```
