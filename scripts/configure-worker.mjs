import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const EMAIL_PATTERN = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
const TEAM_DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i;
const AUDIENCE_PATTERN = /^[a-z\d._-]{1,256}$/i;
const MODEL_PATTERN = /^@[a-z\d-]+(?:\/[a-z\d._-]+)+$/i;

function setVariable(config, name, value) {
  const section = config.match(/^\[vars\]\s*$/m);
  if (!section || section.index === undefined) throw new Error("The [vars] section is missing from wrangler.toml.");
  const start = section.index + section[0].length;
  const nextSection = config.slice(start).search(/^\[[^\]]+\]\s*$/m);
  const end = nextSection === -1 ? config.length : start + nextSection;
  const body = config.slice(start, end);
  const pattern = new RegExp(`^${name}\\s*=.*$`, "gm");
  const matches = body.match(pattern) || [];
  if (matches.length !== 1) throw new Error(`Expected exactly one ${name} setting in [vars].`);
  return `${config.slice(0, start)}${body.replace(pattern, () => `${name} = ${JSON.stringify(value)}`)}${config.slice(end)}`;
}

function validatedAccessSettings(settings, enabled) {
  const teamDomain = settings.accessTeamDomain?.trim() || "";
  const audience = settings.accessAudience?.trim() || "";
  const emails = settings.adminEmails?.split(",").map(email => email.trim()).filter(Boolean) || [];
  const anyConfigured = teamDomain || audience || emails.length;

  if (enabled && (!teamDomain || !audience || emails.length === 0)) {
    throw new Error("Access configuration is required before support intake can be enabled.");
  }
  if (anyConfigured && (!teamDomain || !audience || emails.length === 0)) {
    throw new Error("Provide the Access team domain, audience, and at least one admin email together.");
  }
  if (teamDomain && !TEAM_DOMAIN_PATTERN.test(teamDomain)) {
    throw new Error("The Access team domain must be a hostname without a scheme or path.");
  }
  if (audience && !AUDIENCE_PATTERN.test(audience)) {
    throw new Error("The Access application audience contains unsupported characters.");
  }
  if (emails.some(email => !EMAIL_PATTERN.test(email))) {
    throw new Error("The admin email allow-list contains an invalid email address.");
  }

  return {
    teamDomain: teamDomain || "unconfigured.invalid",
    audience: audience || "unconfigured",
    emails: emails.join(",") || "unconfigured@example.invalid"
  };
}

export function configureWorker(config, settings = {}) {
  const enabled = settings.supportIntakeEnabled === "true";
  const access = validatedAccessSettings(settings, enabled);
  const model = settings.aiModel?.trim();
  if (model && !MODEL_PATTERN.test(model)) {
    throw new Error("The Workers AI model must be a valid model identifier.");
  }

  let output = setVariable(config, "ACCESS_TEAM_DOMAIN", access.teamDomain);
  output = setVariable(output, "ACCESS_AUD", access.audience);
  output = setVariable(output, "ADMIN_EMAILS", access.emails);
  output = setVariable(output, "SUPPORT_INTAKE_ENABLED", String(enabled));
  if (model) output = setVariable(output, "AI_MODEL", model);
  return output;
}

async function main() {
  const configPath = fileURLToPath(new URL("../wrangler.toml", import.meta.url));
  const config = await readFile(configPath, "utf8");
  const output = configureWorker(config, {
    accessTeamDomain: process.env.ACCESS_TEAM_DOMAIN,
    accessAudience: process.env.ACCESS_AUD,
    adminEmails: process.env.ADMIN_EMAILS,
    aiModel: process.env.WEB_HOSPITAL_AI_MODEL,
    supportIntakeEnabled: process.env.WEB_HOSPITAL_SUPPORT_INTAKE_ENABLED
  });
  await writeFile(configPath, output);
  console.log(`Worker deployment configuration is ready; support intake is ${process.env.WEB_HOSPITAL_SUPPORT_INTAKE_ENABLED === "true" ? "enabled" : "disabled"}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
