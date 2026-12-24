// node --import ./scripts/override.mjs <script>: every fetch of the script carries
// Cloudflare-Workers-Version-Overrides: $WORKER_VERSION_OVERRIDE, which sends it to a Worker version that is in the
// deployment at 0% of the traffic (scripts/gate.mjs). Used to run the smoke test of @graftweb/runtime against it.
const override = process.env.WORKER_VERSION_OVERRIDE;
if (override) {
  const plain = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => {
    const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set("Cloudflare-Workers-Version-Overrides", override);
    return plain(input, { ...init, headers });
  };
}
