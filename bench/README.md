# Benchmarks

Measurements for Vaern 0.1.0 against 0.0.9, including the runs Vaern loses.
Every benchmark was re-run for 0.1.0. Earlier releases' sections follow.
Machine data and raw values are in [bench.json](bench.json).

All runs: one Windows x64 machine. For 0.0.8, the builds measured were made from `main` before the version number was set; for its `vaern:mcp` re-run, the 0.0.7 binary was built from the `v0.0.7` tag in the same session, and its size matches the release's; the hardening re-run used the 0.0.7 build measured in the 0.0.7 section.

## 0.1.0 against 0.0.9 (2026-12-12)

0.1.0 is a feature release: the `vaern.toml` capability policy, `node:fs`,
and `connect()` to any stdio MCP server. Nothing in it was meant to make
runs faster, and the numbers show that it did not make them slower. The
0.0.9 binary was built from the `v0.0.9` tag in the same session with the
same toolchain; its size, 10,121,728 bytes, matches the 0.0.9 section
below. Both binaries were run from the same directory under `target/`.

Where a binary is run from matters on this machine. The same 0.1.0
binary launched from a directory under `%TEMP%` took 5.36 ms longer per
`hello.ts` run (paired, 95% CI 5.04 .. 5.82) than launched from
`target/release`, most likely the operating system's scanning of
executables there. A comparison with one binary under `%TEMP%` and the
other outside it measures that, not Vaern. The fast exit below was first
measured that way and reported as about 5 ms faster in its commit
message; run from the same directory, it saves about 0.3 ms.

| Benchmark | 0.1.0 | 0.0.9 | Order | Status |
|---|---|---|---|---|
| Startup and greeting | 10.8 ms ± 0.7 | 11.4 ms ± 0.6 | 0.0.9 first | Within noise (−0.6 ms, about σ) |
| Startup and greeting | 11.3 ms ± 0.9 | 13.7 ms ± 3.5 | 0.1.0 first | Within noise (0.0.9's σ is 3.5 ms) |
| Startup and greeting, paired, 300 rounds | 12.43 ms | 12.75 ms | interleaved | Win, −0.30 ms (−0.48 .. −0.11) |
| Startup and greeting, `--no-journal` | 9.3 ms ± 0.6 | 10.3 ms ± 1.7 | 0.0.9 first | Within noise |
| Startup and greeting, `--no-journal` | 11.2 ms ± 2.1 | 11.0 ms ± 1.9 | 0.1.0 first | Within noise |
| Startup and greeting, `--no-journal`, paired, 300 rounds | 9.53 ms | 9.74 ms | interleaved | Win, −0.28 ms (−0.36 .. −0.18) |
| Loopback fetch and JSON parse | 21.8 ms ± 4.1 | 19.7 ms ± 4.5 | 0.0.9 first | Within noise (+2.1 ms, under σ) |
| Loopback fetch and JSON parse | 23.4 ms ± 3.4 | 23.8 ms ± 3.8 | 0.1.0 first | Within noise |
| MCP connect, one call, close | 30.6 ms ± 2.6 | 36.5 ms ± 4.9 | 0.0.9 first | Win, −5.9 ms |
| MCP connect, one call, close | 29.9 ms ± 2.6 | 30.1 ms ± 3.2 | 0.1.0 first | Within noise |
| MCP connect, paired, 150 rounds | 27.59 ms | 28.12 ms | interleaved | Win, −0.78 ms (−1.13 .. −0.28) |
| MCP connect, `--no-journal` | 24.2 ms ± 1.2 | 25.1 ms ± 1.5 | 0.0.9 first | Within noise |
| MCP connect, `--no-journal` | 25.7 ms ± 2.6 | 27.7 ms ± 3.5 | 0.1.0 first | Within noise |
| Arithmetic loop (1M) | 41.3 ms ± 1.6 | 42.1 ms ± 2.2 | 0.0.9 first | Within noise |
| Arithmetic loop (1M) | 39.0 ms ± 1.5 | 39.1 ms ± 1.9 | 0.1.0 first | Within noise |
| Arithmetic loop (50M) | 1.332 s ± 0.023 | 1.368 s ± 0.039 | 0.0.9 first | Within noise |
| Arithmetic loop (50M) | 1.365 s ± 0.052 | 1.347 s ± 0.031 | 0.1.0 first | Within noise (+18 ms) |
| Parallel HTTP (100 requests) | 49.6 ms ± 4.1 | 49.2 ms ± 2.6 | 0.0.9 first | Within noise |
| Parallel HTTP (100 requests) | 48.3 ms ± 3.5 | 48.9 ms ± 2.5 | 0.1.0 first | Within noise |
| Idle HTTP server, CPU over 3 s | 0.0 ms | 0.0 ms | | Unchanged |

The single-order MCP connect win of 5.9 ms is not repeated in the other
order; the paired rounds put it at 0.78 ms. The small startup wins are
the fast exit: a run that ends without an error now exits without
freeing the engine's heap or joining the I/O threads.

**Loss, every release:** the 50M arithmetic loop takes 1.33 to 1.37 s
against Node's 0.274 s ± 0.014, about 5x slower. QuickJS interprets
bytecode; V8 compiles the loop. 0.1.0 does not change the interpreter.

**Loss:** peak working set is 0.2 MiB higher. Largest of 5 runs (3 for
the agent loop), with peak private memory (`PeakPagefileUsage`):

| Run | 0.1.0 | 0.0.9 |
|---|---|---|
| `hello.ts` | 7.04 MiB, private 1.22 MiB | 6.84 MiB, private 1.21 MiB |
| `hello.ts --no-journal` | 6.82 MiB, private 1.18 MiB | 6.63 MiB, private 1.17 MiB |
| `agent-loop.ts 1000 metered --no-journal` | 10.21 MiB, private 2.48 MiB | 9.91 MiB, private 2.45 MiB |

Private memory is unchanged, so the difference is most likely code pages:
the binary is larger and the policy lookup runs on every start, with or
without a `vaern.toml`. The 0.0.9 build reads 6.84 MiB here against the 6.86
published below: the "MB" in earlier sections are MiB.

Model call overhead, from `bench/agent-loop.ts`, 2,000 sequential calls,
median of 3 runs:

| Calls | With the journal | `--no-journal` |
|---|---|---|
| Metered, 0.1.0 | 0.65 ms | 0.19 ms |
| Metered, 0.0.9 | 0.65 ms | 0.19 ms |
| Plain, 0.1.0 | 0.20 ms | 0.17 ms |
| Plain, 0.0.9 | 0.21 ms | 0.19 ms |

Unchanged. The 0.45 ms a metered call adds with the journal is the
reserve synced to disk before the call is sent.

Engine ready, measured in process. The budget is 5 ms: from the first
instruction in `main` to the start of the entry module's evaluation, with
the engine initialised, its globals installed, the policy looked up, the
journal open and the entry module read, transpiled and compiled.
`VAERN_STARTUP_TRACE=1` makes `vaern run` print that time on stderr, and
`node bench/engine-ready.mjs <binary> [arguments]` reproduces the table.
0.0.9 cannot report it.

| Run of `examples/hello.ts` | Median | p95 | Range |
|---|---|---|---|
| With the journal | 1.83 ms | 2.54 ms | 1.61 to 2.59 ms |
| `--no-journal` | 1.28 ms | 1.61 ms | 1.18 to 1.64 ms |

Both are inside the budget. Of a 10.8 ms `hello.ts` run, about 5.4 ms is
creating the process on Windows (an empty Rust binary, measured for
0.0.9), and the rest is
loading the executable before `main` and running the script.

Binary size of the 0.1.0 build, stripped: 10,326,016 bytes (0.0.9:
10,121,728, +204,288), 5,402,624 bytes under the 15 MiB budget. The
`toml` crate that parses `vaern.toml` accounts for 141,312 bytes.

## 0.0.9 against 0.0.8 (2026-12-02)

0.0.9 is a performance release. The 0.0.8 binary was built from the
`v0.0.8` release commit and the 0.0.9 binary from the code this release
ships; both were measured in the same session with the same toolchain.
Each hyperfine row is `-N`, run once with each version listed first. Other processes kept
the machine busy, so startup and MCP connect were also measured as paired,
interleaved rounds: each round runs both binaries back to back, alternating
which goes first, and the table gives the median of the per-round
differences with a bootstrap 95% interval.

| Benchmark | 0.0.9 | 0.0.8 | Order | Status |
|---|---|---|---|---|
| Startup and greeting | 13.0 ms ± 1.8 | 16.1 ms ± 1.5 | 0.0.8 first | **Win, −3.1 ms** |
| Startup and greeting | 10.9 ms ± 1.5 | 15.1 ms ± 1.5 | 0.0.9 first | **Win, −4.2 ms** |
| Startup and greeting, paired (300 rounds) | 11.47 ms median | 15.47 ms median | interleaved | **−4.07 ms** (−4.23 .. −4.00) |
| Startup and greeting, `--no-journal` | 8.7 ms ± 1.9 | 11.9 ms ± 1.7 | 0.0.8 first | **Win, −3.3 ms** |
| Startup and greeting, `--no-journal` | 9.2 ms ± 1.2 | 11.7 ms ± 1.2 | 0.0.9 first | **Win, −2.5 ms** |
| Startup, `--no-journal`, paired (300 rounds) | 10.13 ms median | 13.68 ms median | interleaved | **−3.55 ms** (−3.72 .. −3.44) |
| Loopback fetch and JSON parse | 16.7 ms ± 4.9 | 20.8 ms ± 4.7 | 0.0.8 first | Within noise (−4.1 ms, under σ) |
| Loopback fetch and JSON parse | 16.5 ms ± 4.2 | 21.1 ms ± 3.9 | 0.0.9 first | Win, −4.6 ms |
| MCP connect, one call, close | 26.8 ms ± 3.1 | 36.2 ms ± 4.5 | 0.0.8 first | **Win, −9.5 ms** |
| MCP connect, one call, close | 28.4 ms ± 3.7 | 33.9 ms ± 2.4 | 0.0.9 first | **Win, −5.5 ms** |
| MCP connect, paired (150 rounds) | 28.70 ms median | 35.57 ms median | interleaved | **−7.00 ms** (−7.55 .. −6.66) |
| MCP connect, `--no-journal` | 22.6 ms ± 3.4 | 28.2 ms ± 3.5 | 0.0.8 first | Win, −5.6 ms |
| MCP connect, `--no-journal` | 22.3 ms ± 2.8 | 29.3 ms ± 3.0 | 0.0.9 first | **Win, −7.0 ms** |
| Arithmetic loop (1M) | 46.0 ms ± 4.0 | 48.1 ms ± 3.1 | 0.0.8 first | Within noise |
| Arithmetic loop (1M) | 45.4 ms ± 2.8 | 51.2 ms ± 2.8 | 0.0.9 first | Win, −5.7 ms (startup) |
| Arithmetic loop (50M) | 1.584 s ± 0.092 | 1.568 s ± 0.050 | 0.0.8 first | Within noise (+16 ms) |
| Arithmetic loop (50M) | 1.641 s ± 0.070 | 1.567 s ± 0.050 | 0.0.9 first | **Loss, +74 ms, about σ** |
| Parallel HTTP (100 requests) | 48.3 ms ± 3.7 | 47.6 ms ± 1.6 | 0.0.8 first | Within noise (+0.8 ms) |
| Parallel HTTP (100 requests) | 47.9 ms ± 1.5 | 52.3 ms ± 8.0 | 0.0.9 first | Within noise |
| Idle HTTP server, CPU over 3 s | 0.0 ms | 0.0 ms | | Unchanged |

**Loss, every release:** the 50M arithmetic loop takes 1.58 s against Node's
0.260 s ± 0.006, about 6x slower. QuickJS interprets bytecode; V8 compiles
the loop. 0.0.9 does not change the interpreter, and the +74 ms in one order
is inside the spread of the other. quickjs-ng 0.15 (rquickjs 0.15) runs the
same loop in 1.107 s ± 0.049 against 1.539 s ± 0.035 for this build, 28%
faster, and was not taken: it marks every `InternalError` uncatchable,
out-of-memory included, so a script can no longer catch running out of heap
and three heap-limit tests fail. Taking it needs a change to the vendored
engine, not to Vaern.

Where the startup time went, each change measured on its own in paired
rounds against the commit before it (the first against 0.0.8), with peak
working set from the same session:

| Change | Startup | Peak working set, `hello.ts` |
|---|---|---|
| `vaern:ai` and `vaern:mcp` compiled on first import, not every run; journal created on a helper thread | −1.98 ms (−2.08 .. −1.83) against 0.0.8 | 7.9 → 7.8 MB |
| Bootstrap read from bytecode compiled at build time, not parsed from source | −1.57 ms (−1.69 .. −1.40) | 7.78 → 7.61 MB |
| `vaern:ai` and `vaern:mcp` read from bytecode on first import | MCP connect −2.83 ms (−3.16 .. −2.55); `hello.ts` within noise | |
| Tokio runtime started by the first effect, not at engine start | −0.45 ms (−0.64 .. −0.11) | 7.62 → 7.41 MB |
| Seeded `Math.random` read from bytecode | −0.50 ms | 7.41 → 7.37 MB |
| Command line parsed without clap | within noise | 7.37 → 7.13 MB |
| Web APIs (`fetch`, `URL`, streams, `vaern:fs` bridges) read from bytecode on first use | −0.38 ms (−0.51 .. −0.23) | 7.14 → 7.04 MB |
| Engine waits for the journal thread to start | within noise | removes a 1-in-8 run at +0.13 MB |

About 5.4 ms of every run is process creation on Windows (an empty Rust
binary), which no change here can remove.

Connecting to an MCP server costs 17.2 ms over a plain run in the paired
medians (28.70 against 11.47 ms); for 0.0.8 it is 20.1 ms (35.57 against
15.47 ms). The connect path itself did not change; its I/O runtime now
starts on the first effect instead of at engine start.

Memory. Largest peak working set over 5 runs, and peak private memory
(`PeakPagefileUsage`), which leaves out the shared code pages:

| Binary | `hello.ts` | `hello.ts --no-journal` |
|---|---|---|
| 0.0.9 | 6.86 MB, private 1.23 MB | 6.64 MB, private 1.18 MB |
| 0.0.8, same toolchain | 7.90 MB, private 1.86 MB | 7.75 MB, private 1.87 MB |
| 0.0.8, published npm package | 7.80 MB, private 1.86 MB | 7.59 MB, private 1.82 MB |

An empty Rust binary peaks at 4.66 MB on this machine; most of the rest is
code pages touched once. `bench/agent-loop.ts` with metered calls and
`--no-journal` peaks at 9.91 MB after 1,000 calls, 10.08 MB after 10,000 and
10.05 MB after 30,000 (0.0.8: 10.27 and 10.36 MB); with the journal, 10.07
and 10.27 MB after 1,000 and 10,000. Memory does not grow with the length of
a run.

Model call overhead, from `bench/agent-loop.ts`, 2,000 sequential calls to a
loopback stub in the same process, median of 3 runs:

| Calls | With the journal | `--no-journal` |
|---|---|---|
| Metered (a budget is set), 0.0.9 | 0.63 ms | 0.19 ms |
| Metered, 0.0.8 | 0.65 ms | 0.19 ms |
| Plain (no budget), 0.0.9 | 0.21 ms | 0.22 ms |
| Plain, 0.0.8 | 0.20 ms | 0.18 ms |

Unchanged from 0.0.8. The 0.4 ms a metered call adds is the reserve being
synced to disk before the call is sent, so a crash cannot leave a dispatched
call that the budget does not know about. [docs/journal.md](../docs/journal.md)
states it as the cost of crash-safe budgeting.

Binary size of the 0.0.9 build, stripped: 10,121,728 bytes (0.0.8:
10,335,744, −214,016), 5,606,912 bytes under the 15 MiB budget. Removing
clap accounts for 359,936 bytes.

Toolchain. Every row above, and every Windows row in earlier sections, was
measured on local release builds, not on the published packages. The
published Windows packages are built by CI with MSVC: the 0.0.8 package's
binary is 12,286,976 bytes and loads `VCRUNTIME140.dll` and the Universal
CRT at run time. Its memory is in the table above; its startup was not
measured separately.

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

All runs: one Windows x64 machine, 2026-11-09. Wall time is the hyperfine mean ± σ with `-N` and 3 warmups, over 30 runs for startup and fetch, 20 for the others and 10 for the 50M loop. Peak RSS is the largest peak working set over 5 runs. The 0.0.7 build measured was made the day before the release, without its version number and without one later fix that renames a temporary file in the journal; the binary size below is the release build's. The 0.0.6 binary was built from the `v0.0.6` tag in the same session. Since 0.0.6, every `vaern run` writes a journal. Each row is one hyperfine call with 0.0.6 listed first, and startup and parallel HTTP were repeated with 0.0.7 first. The machine was busier than on 2026-11-07 (`node -e 0` took 80 ms, against 39 ms then), so σ is wider; compare within a row only. The journal goes to `$VAERN_HOME` on the local system disk.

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

All runs: one Windows x64 machine, 2026-11-04.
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

### Engine ready

```bash
node bench/engine-ready.mjs target/release/vaern examples/hello.ts
node bench/engine-ready.mjs target/release/vaern --no-journal examples/hello.ts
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
