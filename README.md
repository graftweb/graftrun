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
  hand (Actions → Deploy → Run workflow). With the repository secrets CLOUDFLARE_API_TOKEN (a token with the "Edit
  Cloudflare Workers" permissions on the account and the zone) and CLOUDFLARE_ACCOUNT_ID, it builds, runs
  "wrangler deploy" and checks the deployed origin with the smoke test; without them it only runs
  "wrangler deploy --dry-run". Set the repository variable RUNTIME_HOSTS when FRAME_ANCESTORS is not "*", and
  SMOKE_DOMAIN to your domain (default graftrun.top).
- **Workers Builds** (Settings → Builds of the Worker in the Cloudflare dashboard): build command "npm run build",
  deploy command "npx wrangler deploy", and the build variable RUNTIME_HOSTS when FRAME_ANCESTORS is not "*".

CI (.github/workflows/ci.yml) builds and runs "wrangler deploy --dry-run" for every pull request.

## Zone settings

- **Encrypted Client Hello (ECH): turn it off** for this zone (SSL/TLS → Edge Certificates; where the dashboard has no
  switch, the API: PATCH /zones/{zone_id}/settings/ech with {"value": "off"}). With ECH on, browsers that use it send
  Cloudflare's shared outer name instead of your host name; networks that block ECH — some national networks, and
  corporate proxies that inspect TLS — then fail the connection, and every app of every host using this runtime
  origin fails to load there. The runtime origin serves only public files, so ECH protects nothing here.
- **No HTML rewriting**: keep Rocket Loader, Email Address Obfuscation and similar features off. They insert scripts
  into HTML responses, which the loader page's strict Content-Security-Policy refuses.

## Check a deployment

    npm install
    npm run smoke -- graftrun.top         # a random <key>.<domain>: status codes and headers of every file

## Develop and deploy by hand

    npm install
    npm run dev                           # wrangler dev; then: npm run smoke -- http://127.0.0.1:8787
    npx wrangler login && npm run deploy

## Upgrade

The site and the Worker come from @graftweb/runtime: raise its version in package.json and package-lock.json (Dependabot
opens these pull requests) and deploy. Apps keep working across upgrades: the service worker of each app origin updates
itself, and the host pushes packages again when needed.

## License

Apache-2.0, as Graft.
