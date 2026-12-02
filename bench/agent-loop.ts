// Sequential model calls against an OpenAI-compatible stub served in the same
// process, so the time measured is Vaern's per-call overhead (dispatch,
// journal records, budget reserve and settle) plus a loopback round trip,
// with no model in it.
//   vaern run bench/agent-loop.ts <calls> metered|plain
// "metered" sets a budget, so every call reserves before it is sent and that
// reserve is synced to disk; "plain" sets none, so nothing is reserved.
import { serve } from "vaern:http";
import { budget, model } from "vaern:ai";

const calls = Number(process.argv[2] ?? 1000);
const metered = (process.argv[3] ?? "metered") === "metered";

const reply = JSON.stringify({
  choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 8, completion_tokens: 1 },
});
const server = serve(
  () => new Response(reply, { headers: { "content-type": "application/json" } }),
  { port: 0, hostname: "127.0.0.1" },
);

if (metered) budget({ usd: 1000, tokens: 1_000_000_000 });
const stub = model({
  baseUrl: `http://127.0.0.1:${server.addr.port}/v1`,
  model: "stub",
  price: { inputPerMTok: 0.1, outputPerMTok: 0.4 },
});

const started = performance.now();
for (let i = 0; i < calls; i++) {
  await stub.chat({ messages: [{ role: "user", content: "ping" }], maxTokens: 4 });
}
const elapsed = performance.now() - started;
await server.close();
console.log(`${calls} ${metered ? "metered" : "plain"} calls: ${(elapsed / calls).toFixed(3)} ms per call`);
