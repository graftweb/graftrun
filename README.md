# graftrun: the Graft runtime origin on Cloudflare Workers

The public runtime origin of [Graft](https://github.com/graftweb/graft), https://{app}.graftrun.top/: the static site of
[@graftweb/runtime](https://www.npmjs.com/package/@graftweb/runtime) and the small Worker that comes with it, serving
https://<key>.graftrun.top/ for every app a Graft host loads. Hosts use it by default, or explicitly as

    createHost({ runtime: { origin: "https://{app}.graftrun.top" } });

This repository deploys graftrun.top, and it is also the template for running a runtime origin on a domain of your own.

## Run your own

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/graftweb/graftrun)

The button copies this repository into your GitHub account and sets up Workers Builds for it (or fork it and deploy
with GitHub Actions, below). Then point your hosts at it:

    createHost({ runtime: { origin: "https://{app}.<your domain>" } });

What you need:

1. **A domain of its own**, in your Cloudflare account, that is a different site from every host page: for example
   graftrun.example while your app is erp.example.com. A subdomain of your app's domain would share its cookies and be
   the same site, which the runtime origin must not be.
2. **A proxied wildcard DNS record** "*" in that zone (any target, for example AAAA 100::). The Worker route needs it;
   Universal SSL covers *.<domain>.
3. **wrangler.jsonc** edited in the two marked places:
   - (1) the route: "*.<domain>/*" with zone_name "<domain>", in place of graftrun.top;
   - (2) FRAME_ANCESTORS: "*" for a public runtime origin, else your host origins separated by spaces.
4. **RUNTIME_HOSTS** for the build, equal to FRAME_ANCESTORS (written into __graft/runtime.json, which the loader
   checks; "*" when unset).

After the button: edit wrangler.jsonc in the new repository (the first build fails until the route names your zone),
commit, and it deploys. Remove or disable .github/workflows/deploy.yml if you use Workers Builds, so that only one of
the two deploys.

## Deploy

Use one of the two:

- **GitHub Actions** (.github/workflows/deploy.yml; this is how graftrun.top deploys): on every push to main, and by
  hand (Actions → Deploy → Run workflow). It needs the repository secrets CLOUDFLARE_API_TOKEN (a token with the "Edit
  Cloudflare Workers" permissions on the account and the zone) and CLOUDFLARE_ACCOUNT_ID; without them it only runs
  "wrangler deploy --dry-run". Set the repository variable RUNTIME_HOSTS when FRAME_ANCESTORS is not "*", and
  SMOKE_DOMAIN to your domain (default graftrun.top).
- **Workers Builds** (Settings → Builds of the Worker in the Cloudflare dashboard): build command "npm run build",
  deploy command "npx wrangler deploy", and the build variable RUNTIME_HOSTS when FRAME_ANCESTORS is not "*". This
  deploys without the gate below.

### The deploy gate

Every host that uses a runtime origin loads its apps from it, so the workflow does not replace the running version
before the new one has been tried on the real network (scripts/gate.mjs):

1. **Stage**: "wrangler versions upload" uploads the build as a new Worker version, and "wrangler versions deploy" adds
   it to the deployment at 0% of the traffic, next to the version serving now. Visitors still get the old version.
2. **Test the new version**: scripts/check.mjs, the smoke test of @graftweb/runtime, and Graft's loading and full
   end-to-end suites in Chromium, Firefox and WebKit (from the Graft release of the deployed runtime, with their host
   page on http://localhost:4400). Their requests carry the header
   `Cloudflare-Workers-Version-Overrides: <worker name>="<version id>"`, which sends them to the new version.
3. **Promote**: the new version gets 100% of the traffic ("wrangler triggers deploy" then applies the routes of
   wrangler.jsonc), and the checks, the smoke test and the suites run again. They have to: browsers fetch a service
   worker's script without the extra headers of a test, so in step 2 /__graft/sw.js still came from the old version.
4. **Roll back**: when any step fails, or the run is cancelled, all traffic goes back to the version that served before.

A change of deployment takes a while to reach every Cloudflare machine, and until then some requests still go to the
version before, version override or not. So before steps 2 and 3 test anything, scripts/check.mjs (--settle 60) asks
for /__graft/version every 2 s, each time on a new <key>.<domain>, until every answer has come from the new version for
60 seconds in a row.

Only a Worker that does not exist yet is deployed directly (there is nothing serving to protect), then checked. When
Cloudflare cannot say which version serves now (an API error, a token without read access), the gate stops before
uploading anything. The Cloudflare secrets reach only the steps of scripts/gate.mjs: npm ci, the build and the suites
(which run code from dependencies and from the Graft repository) never see them.

The suites need a runtime origin that lets http://localhost:4400 embed apps: RUNTIME_HOSTS "*" (and FRAME_ANCESTORS
"*"), or both listing that origin. Otherwise the workflow skips them with a warning and gates on the checks alone.
One case is left out (E2E_SKIP in deploy.yml): "an app can widen the CSP of its next load" shows the attack by
fetching the host page's origin, which a page on an https runtime origin cannot reach (mixed content, local network
access) whatever its CSP; CI runs it.

CI (.github/workflows/ci.yml) builds and runs "wrangler deploy --dry-run" for every pull request, and runs the Worker
under "wrangler dev" with the smoke test, the version check and the same end-to-end suites against it.

## Zone settings

- **Encrypted Client Hello (ECH): turn it off** for this zone (SSL/TLS → Edge Certificates; where the dashboard has no
  switch, the API: PATCH /zones/{zone_id}/settings/ech with {"value": "off"}). With ECH on, browsers that use it send
  Cloudflare's shared outer name instead of your host name; networks that block ECH — some national networks, and
  corporate proxies that inspect TLS — then fail the connection, and every app of every host using this runtime
  origin fails to load there. The runtime origin serves only public files, so ECH protects nothing here.
- **No HTML rewriting**: keep Rocket Loader, Email Address Obfuscation, the automatic setup of Web Analytics (Real User
  Monitoring) and similar features off. They insert scripts into HTML responses, which the loader page's strict
  Content-Security-Policy refuses. As a backstop the Worker marks every response `Cache-Control: no-transform`, which
  Cloudflare honours by leaving the response as it is.

## Check a deployment

    npm install
    npm run smoke -- graftrun.top         # a random <key>.<domain>: status codes and headers of every file
    node scripts/check.mjs graftrun.top   # the version, scripts on the loader page, ECH and the certificate

https://<key>.graftrun.top/__graft/version tells what a deployment runs:

    {"runtime":"0.3.1","commit":"<commit of this repository>","worker":"<Worker version id>"}

runtime is the version of @graftweb/runtime and commit the commit this repository was built from (both written into
__graft/runtime.json by "npm run build"); worker is the Cloudflare Worker version that answered. scripts/check.mjs
compares them with --runtime, --commit and --worker, and fails when the loader page has a script other than its own
(Cloudflare Web Analytics, Rocket Loader and similar features insert theirs), when the zone publishes an ECH key, or
when the certificate of <key>.<domain> is not valid for more than 14 days.

## Monitor

.github/workflows/monitor.yml runs scripts/check.mjs and the smoke test against SMOKE_DOMAIN (default graftrun.top)
every hour, and by hand (Actions → Monitor → Run workflow). A failure opens an issue titled "Monitor: the runtime
origin fails its checks", unless one is open already; the next run that passes closes it. It needs no secrets.

Its reputation job runs scripts/reputation.mjs: whether Google Safe Browsing flags the domain. Chrome, Firefox and
Safari use Safe Browsing and show a full-page warning in place of every app on a flagged domain. Without a key it reads
the site status of Google's Transparency Report (the endpoint behind transparencyreport.google.com/safe-browsing/search;
not a documented API, so an answer it cannot read is a warning, not a failure). With a SAFE_BROWSING_API_KEY secret (a
Google Cloud API key with the Safe Browsing API enabled) it also asks the Lookup API v4 for the domain's pages. A flag
opens an issue titled "Monitor: Safe Browsing flags the runtime origin"; the next clean run closes it.
`node scripts/reputation.mjs testsafebrowsing.appspot.com/s/malware.html` shows what a flagged site looks like.

## Develop and deploy by hand

    npm install
    npm run dev                           # wrangler dev; then: npm run smoke -- http://127.0.0.1:8787
    npx wrangler login && npm run deploy

## Upgrade

The site and the Worker come from @graftweb/runtime: raise its version in package.json and package-lock.json and
deploy. Dependabot opens these pull requests (and those for wrangler) every week, and those for the GitHub Actions
every month. They are never
merged automatically: CI runs the end-to-end suites of the new runtime release against it, someone merges by hand, and
the merge goes through the deploy gate. Apps keep working across upgrades: the service worker of each app origin
updates itself, and the host pushes packages again when needed.

## Abuse and the public runtime origin

graftrun.top serves only the files of @graftweb/runtime. It stores and serves no content of anyone's app: a host page
pushes an app's files into the visitor's browser, and the service worker of the app's origin serves them from there.
Because it lets any page embed apps (frame-ancestors \*), a page anywhere can also show content of its own on a
<key>.graftrun.top origin, and every host using the public runtime origin depends on that one domain keeping a good
reputation.

- **Reporting**: report a page that misuses graftrun.top (phishing, malware, content that is unlawful where it is
  shown) in a [GitHub issue](https://github.com/graftweb/graftrun/issues), or privately through the repository's
  security advisories, with the URL of the page that embeds it. That page, on its own domain, is the one serving the
  content; reports to its host or registrar are what removes it.
- **What the maintainers do**: confirm the report; ask Cloudflare, Google Safe Browsing (Search Console, Security
  issues, Request review; it needs the domain verified there) and Microsoft SmartScreen to review graftrun.top if they
  flagged it; and, if a host keeps misusing it, list the hosts allowed to embed apps
  instead of "\*". That last step breaks every other host that has not been added, so it is the last resort.
- **What graftrun.top does not promise**: availability, a support channel, or that it keeps accepting every host. It
  is for trying Graft, for demos and for small projects.

**Organizations should run their own runtime origin** (see "Run your own" above): a domain of their own, with
FRAME_ANCESTORS and RUNTIME_HOSTS listing their host origins, so that no other page can use it and its reputation,
availability and upgrades are theirs alone. Point the hosts at it with
`createHost({ runtime: { origin: "https://{app}.<your domain>" } })`.

## License

Apache-2.0, as Graft.
