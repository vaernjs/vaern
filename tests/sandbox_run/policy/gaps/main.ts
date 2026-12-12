import { readFile, writeFile } from "vaern:fs";

const show = (label: string) => (err: any): void =>
  console.log(label, err instanceof PermissionDeniedError, err.capability, err.target.endsWith("gaps-linked.txt"), err.reason);

// out/gaps-linked.txt is a hard link to out/gaps-original.txt, made by the
// test runner.
await readFile("out/gaps-linked.txt", "utf8").then(() => console.log("linked read allowed"), show("linked read"));
await writeFile("out/gaps-linked.txt", "x").then(() => console.log("linked write allowed"), show("linked write"));

await writeFile("out/gaps-plain.txt", "plain");
console.log(await readFile("out/gaps-plain.txt", "utf8"));

// Inside [fs] write, but a policy file.
await writeFile("out/vaern.toml", "").then(() => console.log("policy write allowed"), (err: any) =>
  console.log("policy write", err instanceof PermissionDeniedError, err.capability, err.reason));

await fetch("http://[::ffff:127.0.0.1]:9/").then(() => console.log("mapped allowed"), (err: any) =>
  console.log("mapped", err instanceof PermissionDeniedError, err.capability, err.target));
