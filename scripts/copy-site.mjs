// Copies the runtime origin's site out of @graftweb/runtime into ./public, the Worker's static assets, and writes
// __graft/runtime.json: the host origins allowed to embed apps, from RUNTIME_HOSTS (comma or space separated; "*" by
// default, a public runtime origin), and what this build is: the version of @graftweb/runtime and the commit of this
// repository (GITHUB_SHA in GitHub Actions, WORKERS_CI_COMMIT_SHA in Workers Builds, else git), which
// /__graft/version reports. Keep RUNTIME_HOSTS equal to FRAME_ANCESTORS in wrangler.jsonc.
import { siteDir } from "@graftweb/runtime/node";
import { execFileSync } from "node:child_process";
import { cp, readFile, rm, writeFile } from "node:fs/promises";

const out = new URL("../public/", import.meta.url);
await rm(out, { recursive: true, force: true });
await cp(siteDir(), out, { recursive: true });
const hosts = (process.env.RUNTIME_HOSTS ?? "*").split(/[\s,]+/).filter(Boolean);
for (const h of hosts) {
  if (h !== "*" && !/^https?:\/\/[^/\s]+$/.test(h)) throw new Error("RUNTIME_HOSTS: " + h + " is not an origin such as https://erp.example.com");
}
const { version: runtime } = JSON.parse(await readFile(new URL("../node_modules/@graftweb/runtime/package.json", import.meta.url), "utf8"));
const commit = process.env.GITHUB_SHA || process.env.WORKERS_CI_COMMIT_SHA || gitHead();
await writeFile(new URL("__graft/runtime.json", out), JSON.stringify({ hosts, runtime, commit }, null, 2) + "\n");
console.log("public/: the runtime origin's site of @graftweb/runtime " + runtime + ", commit " + commit + "; hosts " + JSON.stringify(hosts));

function gitHead() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}
