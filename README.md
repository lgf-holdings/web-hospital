# web-hospital

Web Hospital website and Cloudflare support-workflow source.

- `index.html` is the public site. GitHub Pages hosts a non-submitting preview;
  after Cloudflare deployment, the Worker serves the live site and support API
  from the same origin.
- `pricing.json` is the public source of truth for guide prices.
- `SUPPORT_AGENTS.md` defines the support team's roles, client-safety rules, and operations.
- `support-worker.js`, `migrations/`, and `admin.html` implement the Cloudflare Worker, private case queue, and staff inbox.

The deployment workflow provisions D1 automatically. Support intake is disabled
until Cloudflare Access is configured and the repository variable
`WEB_HOSPITAL_SUPPORT_INTAKE_ENABLED` is explicitly set to `true`. Follow the
deployment and Access setup in `SUPPORT_AGENTS.md`; do not advertise support as
live until the workflow succeeds and the public and staff flows are verified.

Run local unit tests with:

```sh
npm test
```