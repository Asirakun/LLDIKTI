import { cp, mkdir, rm, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const root = process.cwd();
const dist = path.join(root, "dist");
if (path.dirname(dist) !== root || path.basename(dist) !== "dist") throw new Error("Invalid build directory");

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const entries = ["index.html", "dashboard.html", "css", "js", "assets"];

for (const entry of entries) {
  await cp(path.join(root, entry), path.join(dist, entry), { recursive: true });
}

// Content versions keep cached scripts fresh after each deployment.
for (const htmlFile of ["index.html", "dashboard.html"]) {
  const source = await readFile(path.join(dist, htmlFile), "utf8");
  const references = [...source.matchAll(/(?:src|href)="((?:js|css)\/[^"?]+)(?:\?[^\"]*)?"/g)];
  let output = source;
  for (const match of references) {
    const bytes = await readFile(path.join(dist, match[1]));
    const version = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
    output = output.replace(match[0], match[0].replace(/="[^"]+"$/, `="${match[1]}?v=${version}"`));
  }
  await writeFile(path.join(dist, htmlFile), output);
}
