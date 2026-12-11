import fs, { promises } from "node:fs";
import { readFile } from "fs/promises";

const file: string = "out/node-fs.txt";
await promises.writeFile(file, "one\n");
await promises.writeFile(file, "two\n", { flag: "a" });
console.log(JSON.stringify(await readFile(file, "utf8")));

fs.readFile("out/missing.txt", "utf8", (err: any, data?: string) => {
  console.log(err.name, err.code, data);
});
