// The runtime origin's Worker comes with @graftweb/runtime, so a version upgrade of the package upgrades it too.
// This repository adds one path, /__graft/version: what this deployment runs (the runtime version and the commit,
// written into __graft/runtime.json by the build) and which Worker version answered, for the deploy gate and the monitor.
import runtime from "@graftweb/runtime/deploy/cloudflare/worker.js";
import { COMMON } from "@graftweb/runtime/deploy/headers.mjs";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== "/__graft/version" || (request.method !== "GET" && request.method !== "HEAD")) return runtime.fetch(request, env, ctx);
    const r = await env.ASSETS.fetch(new Request(new URL("/__graft/runtime.json", url)));
    const { runtime: version = null, commit = null } = r.ok ? await r.json() : {};
    const body = JSON.stringify({ runtime: version, commit, worker: env.CF_VERSION_METADATA?.id ?? null }) + "\n";
    return new Response(request.method === "HEAD" ? null : body, {
      headers: { ...COMMON, "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
    });
  },
};
