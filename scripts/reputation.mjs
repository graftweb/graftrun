// Whether Google Safe Browsing flags the runtime origin's domain. Browsers that use Safe Browsing (Chrome, Firefox,
// Safari) show a full-page warning in place of every app on a flagged domain, and anyone can publish an app on it.
//   node scripts/reputation.mjs [domain]          (default graftrun.top)
// Without a key it asks the site status of Google's Transparency Report, which needs none; that endpoint is what
// transparencyreport.google.com/safe-browsing/search uses and is not a documented API. With SAFE_BROWSING_API_KEY
// (a Google Cloud API key with the Safe Browsing API enabled) it also asks the Lookup API v4 for the domain's pages.
// Exit status: 0 not flagged, or the status could not be read (a warning: the endpoint is undocumented); 1 flagged.
const domain = process.argv[2] ?? "graftrun.top";
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
const key = Array.from(crypto.getRandomValues(new Uint8Array(26)), (b) => B32[b & 31]).join("");

let flagged = 0;
let unknown = 0;
const report = (state, what, detail = "") => {
  console.log({ ok: "✓ ", flagged: "✗ ", unknown: "? " }[state] + what + (detail ? "  " + detail : ""));
  if (state === "flagged") flagged++;
  if (state === "unknown") unknown++;
};

// The Transparency Report's site status: )]}' and then [["sb.ssr", status, flag, flag, flag, flag, flag, time, site, ...]].
// status 1: no unsafe content found; 2: the site is unsafe; 3: some pages are unsafe; 4: check a specific URL (a site
// too large to rate as a whole); 5: hosts uncommon downloads; 6: no data. The flags say what kind of harm was found.
const STATUS = { 1: "no unsafe content found", 2: "the site is unsafe", 3: "some pages on the site are unsafe", 4: "check a specific URL", 5: "hosts files that are not commonly downloaded", 6: "no available data" };
{
  const url = "https://transparencyreport.google.com/transparencyreport/api/v3/safebrowsing/status?site=" + encodeURIComponent(domain);
  const got = await fetch(url)
    .then(async (r) => (r.ok ? JSON.parse((await r.text()).replace(/^\)\]\}'\s*/, "")) : { error: "status " + r.status }))
    .catch((e) => ({ error: String(e?.cause ?? e) }));
  const row = Array.isArray(got) ? got.find((x) => Array.isArray(x) && x[0] === "sb.ssr") : null;
  const what = "Safe Browsing status of " + domain + " (Transparency Report)";
  if (!row || typeof row[1] !== "number") {
    report("unknown", what, got.error ?? "unexpected answer: " + JSON.stringify(got).slice(0, 200));
  } else {
    const status = row[1];
    const bad = [2, 3, 5].includes(status) || row.slice(2, 7).some((f) => f === true);
    report(bad ? "flagged" : "ok", what, (STATUS[status] ?? "status " + status) + "  " + JSON.stringify(row));
  }
}

// The Lookup API v4, with a key: the pages a browser opens first.
const apiKey = process.env.SAFE_BROWSING_API_KEY;
if (apiKey) {
  const urls = ["https://" + domain + "/", "https://" + key + "." + domain + "/", "https://" + key + "." + domain + "/__graft/init"];
  const body = {
    client: { clientId: "graftrun-monitor", clientVersion: "1" },
    threatInfo: {
      threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
      platformTypes: ["ANY_PLATFORM"],
      threatEntryTypes: ["URL"],
      threatEntries: urls.map((url) => ({ url })),
    },
  };
  const got = await fetch("https://safebrowsing.googleapis.com/v4/threatMatches:find?key=" + encodeURIComponent(apiKey), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
    .then(async (r) => (r.ok ? r.json() : { error: "status " + r.status }))
    .catch((e) => ({ error: String(e?.cause ?? e) }));
  if (got.error) report("unknown", "Safe Browsing Lookup API v4", got.error);
  else {
    const matches = got.matches ?? [];
    report(matches.length ? "flagged" : "ok", "Safe Browsing Lookup API v4 for " + urls.length + " URLs", matches.map((m) => m.threatType + " " + m.threat.url).join(", "));
  }
}

console.log(flagged ? domain + " is flagged" : unknown ? "could not read every status of " + domain + "; not flagged as far as known" : domain + " is not flagged");
process.exit(flagged ? 1 : 0);
