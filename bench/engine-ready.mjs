// Engine-ready time as vaern measures it in process: from the first
// instruction in main to the start of the entry module's evaluation.
//
//   node bench/engine-ready.mjs <vaern binary> [vaern run arguments...]
//
// Runs `vaern run` with VAERN_STARTUP_TRACE=1, 3 times as warmup and then
// 30 times, and prints the median, the 95th percentile and the range.
import { spawnSync } from "node:child_process";

const [bin, ...args] = process.argv.slice(2);
if (!bin || args.length === 0) {
  console.error("usage: node bench/engine-ready.mjs <vaern binary> <script> [args...]");
  process.exit(2);
}

const sample = () => {
  const run = spawnSync(bin, ["run", ...args], {
    env: { ...process.env, VAERN_STARTUP_TRACE: "1" },
    encoding: "utf8",
  });
  const found = /vaern: engine ready in ([0-9.]+) ms/.exec(run.stderr ?? "");
  if (!found) {
    console.error(`no engine-ready line from ${bin}; stderr was:\n${run.stderr}`);
    process.exit(1);
  }
  return Number(found[1]);
};

for (let i = 0; i < 3; i++) sample();
const times = Array.from({ length: 30 }, sample).sort((a, b) => a - b);
const at = (q) => times[Math.min(times.length - 1, Math.floor(q * times.length))];
console.log(
  `${args.join(" ")}: median ${at(0.5).toFixed(2)} ms, p95 ${at(0.95).toFixed(2)} ms, ` +
    `range ${times[0].toFixed(2)} to ${times[times.length - 1].toFixed(2)} ms`,
);
