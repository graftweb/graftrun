// The deploy gate's Cloudflare steps (.github/workflows/deploy.yml), with wrangler and the Cloudflare secrets:
//   node scripts/gate.mjs stage            uploads this build as a new Worker version and adds it to the deployment at 0%
//                                          of the traffic, next to the version that serves now; prints previous=,
//                                          candidate= and override= (also into $GITHUB_OUTPUT)
//   node scripts/gate.mjs promote <id>     sends all traffic to version <id>, and applies the routes of wrangler.jsonc
//   node scripts/gate.mjs rollback <id>    sends all traffic back to version <id>
// A version at 0% gets no traffic of its own; requests reach it with the header
// Cloudflare-Workers-Version-Overrides: <worker>="<id>" (override=), which the checks and the end-to-end tests send.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const worker = /"name"\s*:\s*"([^"]+)"/.exec(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"))[1];
const [cmd, id] = process.argv.slice(2);
/** What the Cloudflare API answers for a Worker that does not exist: error 10007, "This Worker does not exist". */
const WORKER_MISSING = /\b10007\b|worker does not exist/i;

/** Runs wrangler; returns its stdout and the entries it wrote to its output file (ND-JSON). */
function wrangler(...args) {
  const file = join(mkdtempSync(join(tmpdir(), "wrangler-")), "out.json");
  console.error("$ wrangler " + args.join(" "));
  const stdout = execFileSync("npx", ["wrangler", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: file },
  });
  let entries = [];
  try {
    entries = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {}
  return { stdout, entries };
}

function output(name, value) {
  console.log(name + "=" + value);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, name + "=" + value + "\n");
}

/**
 * The version serving the most traffic now, or null when the Worker does not exist yet. Any other failure (the API,
 * the token's permissions) stops the gate: treating it as a first deployment would send the build to all the traffic
 * unchecked, with nothing to roll back to.
 */
function serving() {
  console.error("$ wrangler deployments status --json");
  const r = spawnSync("npx", ["wrangler", "deployments", "status", "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  process.stderr.write(r.stderr ?? "");
  if (r.status !== 0) {
    if (WORKER_MISSING.test((r.stdout ?? "") + (r.stderr ?? ""))) return null;
    throw new Error("wrangler deployments status failed (exit " + r.status + "); not deploying without knowing what serves now");
  }
  const stdout = r.stdout;
  const versions = JSON.parse(stdout.slice(stdout.indexOf("{"), stdout.lastIndexOf("}") + 1)).versions ?? [];
  return versions.sort((a, b) => b.percentage - a.percentage)[0]?.version_id ?? null;
}

const sha = (process.env.GITHUB_SHA ?? "").slice(0, 12);
const label = "graftrun" + (sha ? " " + sha : "");

if (cmd === "stage") {
  const previous = serving();
  output("previous", previous ?? "");
  let candidate;
  if (previous) {
    const up = wrangler("versions", "upload", "--message", label, ...(sha ? ["--tag", sha] : []));
    candidate = up.entries.find((e) => e.type === "version-upload")?.version_id;
    if (!candidate) throw new Error("wrangler versions upload reported no version id");
    wrangler("versions", "deploy", previous + "@100%", candidate + "@0%", "--yes", "--message", label + ": staged at 0%");
  } else {
    // The Worker's first deployment: there is nothing to keep serving, so it goes out directly and is checked there.
    const dep = wrangler("deploy", "--message", label);
    candidate = dep.entries.find((e) => e.type === "deploy")?.version_id;
    if (!candidate) throw new Error("wrangler deploy reported no version id");
  }
  output("candidate", candidate);
  output("override", worker + '="' + candidate + '"');
} else if ((cmd === "promote" || cmd === "rollback") && id) {
  wrangler("versions", "deploy", id + "@100%", "--yes", "--message", label + (cmd === "promote" ? ": promoted" : ": rolled back"));
  if (cmd === "promote") wrangler("triggers", "deploy");
} else {
  console.error("usage: node scripts/gate.mjs stage | promote <version-id> | rollback <version-id>");
  process.exit(2);
}
