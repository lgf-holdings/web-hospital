import { createHmac } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export function deriveRateLimitSecret(apiToken, accountId) {
  if (!apiToken || !accountId) throw new Error("Cloudflare deployment credentials are required.");
  return createHmac("sha256", apiToken)
    .update(`web-hospital-rate-limit-v1:${accountId}`)
    .digest("hex");
}

async function main() {
  const secret = deriveRateLimitSecret(
    process.env.CLOUDFLARE_API_TOKEN,
    process.env.CLOUDFLARE_ACCOUNT_ID
  );
  if (!process.env.GITHUB_ENV) throw new Error("GitHub Actions environment file is unavailable.");
  console.log(`::add-mask::${secret}`);
  await appendFile(process.env.GITHUB_ENV, `RATE_LIMIT_SECRET=${secret}\n`, { mode: 0o600 });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
