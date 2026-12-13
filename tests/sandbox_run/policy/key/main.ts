// The operator's model key reaches the provider without being visible to
// the script, and only at the endpoint VAERN_AI_BASE_URL names, when set.
import { serve } from "vaern:http";
import { model } from "vaern:ai";

const seen: string[] = [];
const reply = JSON.stringify({
  choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 1, completion_tokens: 1 },
});
const server = serve(
  (req: Request) => {
    seen.push(req.headers.get("authorization") ?? "no key");
    return new Response(reply, { headers: { "content-type": "application/json" } });
  },
  { port: 0, hostname: "127.0.0.1" },
);
console.log(process.env.VAERN_AI_API_KEY === undefined);
const llm = model({ baseUrl: `http://127.0.0.1:${server.addr.port}/v1`, model: "m" });
await llm.chat({ messages: [{ role: "user", content: "hi" }], maxTokens: 4 });
await server.close();
console.log(seen.join(","));
