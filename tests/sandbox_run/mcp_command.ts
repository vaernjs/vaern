// Connects to mcp_node_server.mjs, a server that is not a vaern script, by
// command. NODE_BIN is the node that runs the sandbox suite.
import { connect } from "vaern:mcp";

const echo = await connect({
  command: process.env.NODE_BIN ?? "node",
  args: ["mcp_node_server.mjs"],
  env: { MCP_GREETING: "hello" },
});
const [tool] = await echo.tools();
console.log(echo.name, echo.version, echo.protocolVersion, tool.name);
console.log(JSON.stringify(await tool.call({ text: "from vaern" })));
await echo.close();

try {
  await connect({ command: "no-such-mcp-server-command" });
} catch (err: any) {
  console.log(err.name, err.stage, err.code);
}
