import { model } from "vaern:ai";

const show = (err: any): void =>
  console.log(err instanceof PermissionDeniedError, err.capability, err.target);

await fetch("https://example.com/").then(() => console.log("sent"), show);

const m = model({
  baseUrl: "https://models.example.com/v1",
  model: "m",
  price: { inputPerMTok: 1, outputPerMTok: 2 },
});
await m.chat({ messages: [{ role: "user", content: "hi" }], maxTokens: 8 })
  .then(() => console.log("called"), show);

console.log(JSON.stringify(Object.keys(process.env)));
