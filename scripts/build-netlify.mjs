import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const dist = path.join(root, "dist");

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const entries = ["index.html", "dashboard.html", "css", "js"];

for (const entry of entries) {
  await cp(path.join(root, entry), path.join(dist, entry), { recursive: true });
}

await mkdir(path.join(dist, "assets"), { recursive: true });
await cp(
  path.join(root, "assets", "lldikti-building.jpg"),
  path.join(dist, "assets", "lldikti-building.jpg")
);
