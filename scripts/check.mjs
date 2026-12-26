// Checks a deployed runtime origin beyond the smoke test of @graftweb/runtime:
//   node scripts/check.mjs <domain|origin> [--runtime 0.3.1] [--commit <sha>] [--worker <version-id>] [--wait <seconds>]
//                                          [--settle <seconds>] [--min-days 14]
// - version: /__graft/version reports the expected runtime version, commit and Worker version (each one checked when
//   given); --wait retries until it does, while a deployment spreads across Cloudflare's network. One answer is not
//   enough there: for a while after a change, some of Cloudflare's machines still route to the version before, with or
//   without a version override. --settle asks again every 2 s, on a new <key>.<domain> each time, until every answer
//   has been the expected one for that many seconds (within --wait);
// - the loader page has no script but its own (Web Analytics, Rocket Loader and other HTML rewriting add theirs);
// - with a domain: no ECH key in the HTTPS DNS record (README, Zone settings), and a valid certificate for
//   <key>.<domain> that expires in more than --min-days days.
// WORKER_VERSION_OVERRIDE=<worker>="<version-id>" sends every request of the checks to that Worker version.
import { connect } from "node:tls";

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf("--" + name);
  return i < 0 ? undefined : argv.splice(i, 2)[1];
};
const want = { runtime: opt("runtime"), commit: opt("commit"), worker: opt("worker") };
const wait = Number(opt("wait") ?? 0);
const settle = Number(opt("settle") ?? 0);
const minDays = Number(opt("min-days") ?? 14);
const arg = argv[0] ?? "graftrun.top";
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
const randomOrigin = () => arg.includes("://") ? arg.replace(/\/$/, "") : "https://" + Array.from(crypto.getRandomValues(new Uint8Array(26)), (b) => B32[b & 31]).join("") + "." + arg;
const origin = randomOrigin();
const host = new URL(origin).hostname;
const override = process.env.WORKER_VERSION_OVERRIDE;
const headers = override ? { "Cloudflare-Workers-Version-Overrides": override } : {};

let failed = 0;
const report = (ok, what, detail = "") => {
  console.log((ok ? "✓ " : "✗ ") + what + (detail ? "  " + detail : ""));
  if (!ok) failed++;
};

// The version.
const version = (at) =>
  fetch(at + "/__graft/version", { headers, cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { error: "status " + r.status }))
    .catch((e) => ({ error: String(e?.cause ?? e) }));
const matches = (v) => !v.error && Object.entries(want).every(([k, w]) => w === undefined || v[k] === w);
let got = null;
let since = null;
let probes = 0;
let stale = 0;
for (const until = Date.now() + wait * 1000; ; ) {
  got = await version(probes === 0 ? origin : randomOrigin());
  probes++;
  if (!matches(got)) {
    if (since !== null) stale++;
    since = null;
  } else since ??= Date.now();
  if ((since !== null && Date.now() - since >= settle * 1000) || Date.now() >= until) break;
  await new Promise((r) => setTimeout(r, since === null ? 5000 : 2000));
}
const off = Object.entries(want).filter(([k, v]) => v !== undefined && got[k] !== v).map(([k, v]) => k + " " + got[k] + " (want " + v + ")");
const settled = since !== null && Date.now() - since >= settle * 1000;
const tally = settle ? " (" + probes + " requests, " + stale + " answered by another version after a right answer)" : "";
report(off.length === 0 && !got.error && settled, "/__graft/version " + JSON.stringify(got) + tally,
  off.length || got.error ? off.join("; ") : settled ? "" : "not the expected version for " + settle + " s in a row");

// Scripts on the loader page.
// Cloudflare injects its scripts only into responses for browsers, so the request looks like a browser's.
const browser = { accept: "text/html,application/xhtml+xml", "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" };
const html = await fetch(origin + "/__graft/init", { headers: { ...headers, ...browser } }).then((r) => r.text()).catch(() => "");
const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
const foreign = scripts.filter((s) => !/\ssrc="\/__graft\/[^"]+"/.test(s));
const named = (s) => /\ssrc="([^"]*)"/.exec(s)?.[1] ?? "an inline script";
report(scripts.length > 0 && foreign.length === 0, "the loader page loads only its own scripts",
  foreign.length ? "also " + foreign.map(named).join(", ") : scripts.length ? "" : "no script at all");

if (origin.startsWith("https://") && !arg.includes("://")) {
  // ECH: Cloudflare publishes its key in the HTTPS record when ECH is on.
  const dns = await fetch("https://cloudflare-dns.com/dns-query?name=" + host + "&type=HTTPS", { headers: { accept: "application/dns-json" } })
    .then((r) => r.json())
    .catch((e) => ({ error: String(e) }));
  const records = (dns.Answer ?? []).filter((a) => a.type === 65).map((a) => a.data);
  report(!dns.error && !records.some((d) => /\bech=/.test(d)), "ECH is off", dns.error ?? (records.some((d) => /\bech=/.test(d)) ? "the HTTPS record has an ech key: " + records.join(" | ") : ""));

  // The certificate.
  const cert = await new Promise((resolve) => {
    const s = connect({ host, port: 443, servername: host, timeout: 15_000 }, () => {
      const c = s.getPeerCertificate();
      resolve({ authorized: s.authorized, error: s.authorizationError, validTo: c.valid_to, issuer: c.issuer?.O ?? c.issuer?.CN });
      s.end();
    });
    s.on("error", (e) => resolve({ authorized: false, error: String(e) }));
    s.on("timeout", () => { s.destroy(); resolve({ authorized: false, error: "timeout" }); });
  });
  const days = cert.validTo ? Math.floor((Date.parse(cert.validTo) - Date.now()) / 86_400_000) : NaN;
  report(cert.authorized && days > minDays, "the certificate of " + host,
    cert.authorized ? "expires " + cert.validTo + " (" + days + " days), issuer " + cert.issuer : "not valid: " + cert.error);
}

console.log(failed ? failed + " check(s) failed on " + origin : "all checks passed on " + origin);
process.exit(failed ? 1 : 0);
