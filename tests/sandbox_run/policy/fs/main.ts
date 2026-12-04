import { readFile, writeFile } from "vaern:fs";

console.log((await readFile("policy/fs/data/ok.txt", "utf8")).trim());
await writeFile("out/policy-fs.txt", "written");
console.log(await readFile("out/policy-fs.txt", "utf8"));

const attempts: Array<[string, () => Promise<unknown>]> = [
  ["outside read", () => readFile("hello.ts")],
  ["dot-dot escape", () => readFile("policy/fs/data/../main.ts")],
  ["deny wins", () => readFile("policy/fs/data/private/key.txt")],
  ["write outside", () => writeFile("policy/fs/data/new.txt", "x")],
];
for (const [label, attempt] of attempts) {
  try {
    await attempt();
    console.log(label, "allowed");
  } catch (err: any) {
    const denied: boolean = err instanceof PermissionDeniedError;
    console.log(label, denied, err.capability, err.reason.split(" '")[0]);
  }
}
