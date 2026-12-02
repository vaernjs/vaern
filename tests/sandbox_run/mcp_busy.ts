// Starts 65 calls on one connection in one turn: 64 may wait on the server,
// the 65th is refused.
import { connect } from "vaern:mcp";

const calc = await connect({ script: "./mcp_server.ts" });
const [add] = await calc.tools();
const calls = [];
for (let i = 0; i < 65; i++) calls.push(add.call({ a: i, b: 1 }));
const settled = await Promise.allSettled(calls);
const answered = settled.filter((s) => s.status === "fulfilled").length;
const refused = settled.filter((s) => s.status === "rejected");
console.log(`${answered} answered, ${refused.length} refused`);
for (const { reason } of refused) {
  console.log(`${reason.name} ${reason.stage} ${reason.code}: ${reason.message}`);
}
console.log(JSON.stringify(await add.call({ a: 2, b: 3 })));
await calc.close();
