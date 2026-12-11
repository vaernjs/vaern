// A stdio MCP server that is not a vaern script: plain Node.js, no SDK,
// speaking the 2025-11-25 revision the way third-party servers do. It knows
// nothing of server/discover, answers initialize, lists one tool and echoes.
import { createInterface } from "node:readline";

const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return; // notifications/initialized and the like
  switch (method) {
    case "initialize":
      return send({
        id,
        result: {
          protocolVersion: "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "node-echo", version: "1.0.0" },
        },
      });
    case "tools/list":
      return send({
        id,
        result: {
          tools: [{
            name: "echo",
            description: "Return the text, prefixed with MCP_GREETING.",
            inputSchema: { type: "object", properties: { text: { type: "string" } } },
          }],
        },
      });
    case "tools/call": {
      const text = `${process.env.MCP_GREETING ?? "?"} ${params.arguments.text}`;
      return send({ id, result: { content: [{ type: "text", text }], isError: false } });
    }
    default:
      return send({ id, error: { code: -32601, message: `method not found: ${method}` } });
  }
});
