// The deploy gate copies this file next to packages/e2e/playwright.config.ts of a Graft checkout: the same suites, with
// every request carrying Cloudflare-Workers-Version-Overrides: $WORKER_VERSION_OVERRIDE, which sends it to the Worker
// version under test while that version gets no traffic of its own (scripts/gate.mjs).
import base from "./playwright.config";

const override = process.env.WORKER_VERSION_OVERRIDE;
const extraHTTPHeaders: Record<string, string> = override ? { "Cloudflare-Workers-Version-Overrides": override } : {};

export default { ...base, use: { ...base.use, extraHTTPHeaders } };
