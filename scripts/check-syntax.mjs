import { access, readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const scriptsDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptsDirectory, "..");

const classicScripts = [
  "scripts/local-server.cjs",
  "js/apps-script-config.js",
  "js/apps-script-client.js",
  "js/spreadsheet-config.js",
  "js/icons.js",
  "js/data-loader.js",
  "js/login.js",
  "js/charts.js",
  "js/dashboard.js",
  "apps-script/Code.gs"
];

const jsonFiles = [
  "package.json",
  "apps-script/appsscript.json",
  "data/data.example.json"
];

const htmlFiles = ["index.html", "dashboard.html"];

async function checkClassicScript(relativePath) {
  const source = await readFile(path.join(projectRoot, relativePath), "utf8");
  new vm.Script(source, { filename: relativePath });
  console.log(`OK  JavaScript  ${relativePath}`);
}

async function checkJson(relativePath) {
  const source = await readFile(path.join(projectRoot, relativePath), "utf8");
  JSON.parse(source);
  console.log(`OK  JSON        ${relativePath}`);
}

async function checkHtmlScripts(relativePath) {
  const source = await readFile(path.join(projectRoot, relativePath), "utf8");
  const scriptSources = Array.from(source.matchAll(/<script[^>]+src="([^"?]+)(?:\?[^\"]*)?"/g));

  for (const match of scriptSources) {
    const scriptPath = match[1];
    if (/^https?:\/\//i.test(scriptPath)) continue;
    await access(path.join(projectRoot, scriptPath));
  }

  console.log(`OK  HTML refs   ${relativePath}`);
}

try {
  for (const relativePath of classicScripts) {
    await checkClassicScript(relativePath);
  }

  for (const relativePath of jsonFiles) {
    await checkJson(relativePath);
  }

  for (const relativePath of htmlFiles) {
    await checkHtmlScripts(relativePath);
  }
} catch (error) {
  console.error(`FAILED: ${error.message}`);
  process.exitCode = 1;
}
