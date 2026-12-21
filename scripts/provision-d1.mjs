import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const API_BASE = "https://api.cloudflare.com/client/v4";
const ACCOUNT_ID_PATTERN = /^[a-f0-9]{32}$/i;
const DATABASE_ID_PATTERN = /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;

export function uniqueSupportDatabase(databases) {
  const matches = databases.filter(database => database.name === "web-hospital-support");
  if (matches.length > 1) {
    throw new Error("More than one D1 database named web-hospital-support exists.");
  }
  if (matches.length === 0) return null;
  if (!DATABASE_ID_PATTERN.test(matches[0].uuid)) {
    throw new Error("Cloudflare returned an invalid D1 database ID.");
  }
  return matches[0];
}

export function setDatabaseId(config, databaseId) {
  if (!DATABASE_ID_PATTERN.test(databaseId)) {
    throw new Error("Cloudflare returned an invalid D1 database ID.");
  }
  const pattern = /^database_id\s*=\s*"([^"]+)"$/m;
  const match = config.match(pattern);
  if (!match) throw new Error("The D1 database_id setting is missing from wrangler.toml.");
  if (match[1] !== "REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID" && match[1] !== databaseId) {
    throw new Error("The configured D1 database ID differs from the Cloudflare database.");
  }
  return config.replace(pattern, `database_id = "${databaseId}"`);
}

async function cloudflareRequest(path, token, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...options.headers
    }
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Cloudflare API returned invalid JSON (${response.status}).`);
  }
  if (!response.ok || payload.success !== true) {
    throw new Error(`Cloudflare API request failed (${response.status}).`);
  }
  return payload.result;
}

async function main() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId || !ACCOUNT_ID_PATTERN.test(accountId)) {
    throw new Error("Set CLOUDFLARE_API_TOKEN and a valid CLOUDFLARE_ACCOUNT_ID in workflow secrets.");
  }

  const accountPath = `/accounts/${accountId}/d1/database`;
  const query = new URLSearchParams({ name: "web-hospital-support" });
  const databases = await cloudflareRequest(`${accountPath}?${query}`, token);
  let database = uniqueSupportDatabase(databases);
  if (!database) {
    database = await cloudflareRequest(accountPath, token, {
      method: "POST",
      body: JSON.stringify({ name: "web-hospital-support" })
    });
    if (database.name !== "web-hospital-support" || !DATABASE_ID_PATTERN.test(database.uuid)) {
      throw new Error("Cloudflare did not return the expected D1 database.");
    }
  }

  const configPath = fileURLToPath(new URL("../wrangler.toml", import.meta.url));
  const config = await readFile(configPath, "utf8");
  await writeFile(configPath, setDatabaseId(config, database.uuid));
  console.log("Cloudflare D1 database is ready for the deployment.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
