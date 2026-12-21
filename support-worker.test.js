import test from "node:test";
import assert from "node:assert/strict";
import worker, { classifyCase, validateSubmission } from "./support-worker.js";
import { configureWorker } from "./scripts/configure-worker.mjs";
import { setDatabaseId, uniqueSupportDatabase } from "./scripts/provision-d1.mjs";
import { deriveRateLimitSecret } from "./scripts/derive-rate-secret.mjs";

function validCase(overrides = {}) {
  return {
    issue: "My website has a problem",
    email: "owner@example.co.za",
    details: "The contact form shows an error.",
    money: false,
    takeover: false,
    down: false,
    locked: false,
    consent: true,
    honeypot: "",
    ...overrides
  };
}

class TestDatabase {
  constructor() {
    this.requestCount = 0;
    this.ticket = null;
  }

  prepare(sql) {
    let values = [];
    return {
      bind: (...args) => {
        values = args;
        return {
          first: async () => ({ request_count: ++this.requestCount }),
          run: async () => {
            if (sql.includes("INSERT INTO support_tickets")) this.ticket = values;
            return { meta: { changes: 1 } };
          },
          all: async () => ({ results: [] })
        };
      }
    };
  }
}

function supportEnvironment(overrides = {}) {
  return {
    ALLOWED_ORIGINS: "https://lgf-holdings.github.io",
    SUPPORT_INTAKE_ENABLED: "true",
    RATE_LIMIT_SECRET: "a".repeat(32),
    AI_MODEL: "test-model",
    DB: new TestDatabase(),
    ASSETS: {
      fetch: async () => new Response(JSON.stringify({
        currency: "ZAR",
        customer_message: "Guide prices; confirm the quote.",
        services: [{ name: "Website repair", display_price: "From R 950", billing: "per agreed repair" }]
      }))
    },
    AI: {
      run: async () => ({ response: "Internal notes for a human technician." })
    },
    ...overrides
  };
}

function supportRequest(overrides = {}) {
  const body = validCase(overrides);
  return new Request("https://support.example.workers.dev/api/support", {
    method: "POST",
    headers: {
      Origin: "https://lgf-holdings.github.io",
      "Content-Type": "application/json",
      "CF-Connecting-IP": "192.0.2.10"
    },
    body: JSON.stringify(body)
  });
}

test("validates and normalizes support intake", () => {
  const parsed = validateSubmission(validCase({ email: "  OWNER@Example.co.za " }));
  assert.equal(parsed.email, "owner@example.co.za");
  assert.equal(parsed.details, "The contact form shows an error.");
});

test("D1 bootstrap reuses only one named database and safely fills its ID", () => {
  const found = uniqueSupportDatabase([{ name: "web-hospital-support", uuid: "a".repeat(32) }]);
  assert.equal(found.uuid, "a".repeat(32));
  assert.equal(uniqueSupportDatabase([]), null);
  assert.throws(() => uniqueSupportDatabase([
    { name: "web-hospital-support", uuid: "a".repeat(32) },
    { name: "web-hospital-support", uuid: "b".repeat(32) }
  ]), /More than one/);
  const config = 'database_id = "REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID"';
  assert.equal(setDatabaseId(config, "a".repeat(32)), `database_id = "${"a".repeat(32)}"`);
  assert.throws(() => setDatabaseId('database_id = "manual-id"', "a".repeat(32)), /differs/);
});

test("rate-limit key is stable per account and distinct across accounts", () => {
  const first = deriveRateLimitSecret("deployment-token", "account-one");
  assert.equal(first, deriveRateLimitSecret("deployment-token", "account-one"));
  assert.notEqual(first, deriveRateLimitSecret("deployment-token", "account-two"));
  assert.equal(first.length, 64);
});

test("deployment configuration keeps intake disabled until Access is fully configured", () => {
  const config = `[vars]
ACCESS_TEAM_DOMAIN = "unconfigured.invalid"
ACCESS_AUD = "unconfigured"
ADMIN_EMAILS = "unconfigured@example.invalid"
AI_MODEL = "@cf/meta/llama-3.1-8b-instruct"
SUPPORT_INTAKE_ENABLED = "false"
`;
  const disabled = configureWorker(config);
  assert.match(disabled, /SUPPORT_INTAKE_ENABLED = "false"/);
  assert.match(disabled, /ACCESS_TEAM_DOMAIN = "unconfigured.invalid"/);
  const enabled = configureWorker(config, {
    supportIntakeEnabled: "true",
    accessTeamDomain: "hospital.cloudflareaccess.com",
    accessAudience: "audience-token",
    adminEmails: "owner@example.com",
    aiModel: "@cf/meta/llama-3.1-8b-instruct"
  });
  assert.match(enabled, /SUPPORT_INTAKE_ENABLED = "true"/);
  assert.match(enabled, /ADMIN_EMAILS = "owner@example.com"/);
  assert.throws(() => configureWorker(config, { supportIntakeEnabled: "true" }), /Access configuration/);
  assert.throws(() => configureWorker(config, {
    supportIntakeEnabled: "true",
    accessTeamDomain: "https:\/\/evil.example/path",
    accessAudience: "audience-token",
    adminEmails: "owner@example.com"
  }), /team domain/);
});

test("rejects unconsented, oversized, invalid, and honeypot submissions", () => {
  assert.throws(() => validateSubmission(validCase({ consent: false })), /Consent/);
  assert.throws(() => validateSubmission(validCase({ details: "tiny" })), /5 to 2,000/);
  assert.throws(() => validateSubmission(validCase({ details: "x".repeat(2001) })), /5 to 2,000/);
  assert.throws(() => validateSubmission(validCase({ email: "not-an-email" })), /valid contact email/);
  assert.throws(() => validateSubmission(validCase({ honeypot: "bot value" })), /Invalid request/);
  assert.throws(() => validateSubmission(validCase({ issue: "not an allowed category" })), /valid issue type/);
  assert.throws(() => validateSubmission(validCase({ details: "My password is hunter2 and I cannot log in." })), /Remove passwords/);
  assert.throws(() => validateSubmission(validCase({ details: "Card 4111 1111 1111 1111 was used." })), /Remove passwords/);
});

test("routes high-risk reports to staff before routine cases", () => {
  assert.equal(classifyCase(validCase({ money: true })), "priority");
  assert.equal(classifyCase(validCase({ takeover: true })), "urgent");
  assert.equal(classifyCase(validCase({ issue: "An account was hacked or locked" })), "urgent");
  assert.equal(classifyCase(validCase({ issue: "I lost files or customer data" })), "urgent");
  assert.equal(classifyCase(validCase({ down: true })), "urgent");
  assert.equal(classifyCase(validCase()), "routine");
});

test("health endpoint works without exposing configuration", async () => {
  const request = new Request("https://support.example.workers.dev/api/health");
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("support intake stays disabled and does not read client details before activation", async () => {
  const env = supportEnvironment({ SUPPORT_INTAKE_ENABLED: "false" });
  const response = await worker.fetch(supportRequest(), env);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not configured yet/);
  assert.equal(env.DB.ticket, null);
});

test("Worker serves a same-origin API configuration without caching it", async () => {
  const response = await worker.fetch(new Request("https://support.example.workers.dev/support-config.js"), {});
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'window.WEB_HOSPITAL_SUPPORT_API_URL = "https://support.example.workers.dev";');
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("public support endpoint rejects unapproved origins", async () => {
  const request = new Request("https://support.example.workers.dev/api/support", {
    method: "POST",
    headers: {
      Origin: "https://evil.example",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(validCase())
  });
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 403);
});

test("public support endpoint rejects oversized request bodies before database access", async () => {
  const request = new Request("https://support.example.workers.dev/api/support", {
    method: "POST",
    headers: {
      Origin: "https://lgf-holdings.github.io",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ details: "x".repeat(9000) })
  });
  const response = await worker.fetch(request, supportEnvironment());
  assert.equal(response.status, 413);
});

test("public support endpoint requires JSON", async () => {
  const request = new Request("https://support.example.workers.dev/api/support", {
    method: "POST",
    headers: {
      Origin: "https://lgf-holdings.github.io",
      "Content-Type": "text/plain"
    },
    body: "issue=website"
  });
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 415);
});

test("routine cases run all specialists concurrently and store a client-safe response", async () => {
  let active = 0;
  let maxActive = 0;
  const env = supportEnvironment({
    AI: {
      run: async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise(resolve => setTimeout(resolve, 5));
        active--;
        return { response: "Internal specialist note." };
      }
    }
  });
  const response = await worker.fetch(supportRequest(), env);
  const data = await response.json();
  assert.equal(response.status, 201);
  assert.equal(data.urgency, "routine");
  assert.equal(data.status, "open");
  assert.equal(maxActive, 3);
  assert.match(data.guidance, /backup first/);
  assert.doesNotMatch(data.guidance, /Internal specialist note/);
  assert.equal(JSON.parse(env.DB.ticket[7]).length, 3);
});

test("high-risk cases are stored for staff and return conservative guidance", async () => {
  const env = supportEnvironment();
  const response = await worker.fetch(supportRequest({ money: true }), env);
  const data = await response.json();
  assert.equal(response.status, 202);
  assert.equal(data.urgency, "priority");
  assert.equal(data.status, "needs_human");
  assert.match(data.guidance, /Contact your bank/);
  assert.equal(env.DB.ticket[5], "needs_human");
});

test("AI failure explicitly queues the case for human review", async () => {
  const env = supportEnvironment({
    AI: { run: async () => { throw new Error("model unavailable"); } }
  });
  const response = await worker.fetch(supportRequest(), env);
  const data = await response.json();
  assert.equal(response.status, 202);
  assert.equal(data.analysis_available, false);
  assert.equal(data.status, "needs_human");
  assert.equal(env.DB.ticket[8], 0);
});

test("admin inbox refuses requests without Cloudflare Access authentication", async () => {
  const request = new Request("https://support.example.workers.dev/api/admin/tickets");
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 401);
});
