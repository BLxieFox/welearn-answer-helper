import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(root, "welearn-answer-helper.user.js");
const outputPath = path.join(root, "extension", "content.js");

const source = await readFile(sourcePath, "utf8");
const content = source.replace(
  /^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\r?\n/,
  "",
);

if (content === source) {
  throw new Error("Userscript metadata block was not found.");
}

await writeFile(
  outputPath,
  `// Generated from welearn-answer-helper.user.js. Run "npm run build" after edits.\n${content}`,
  "utf8",
);

console.log(`Built ${path.relative(root, outputPath)}`);
