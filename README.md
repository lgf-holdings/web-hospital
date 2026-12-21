# web-hospital

Static Web Hospital website and Cloudflare support-workflow source.

- `index.html` is the public site, currently published with GitHub Pages.
- `pricing.json` is the public source of truth for guide prices.
- `SUPPORT_AGENTS.md` defines the support team's roles, client-safety rules, and operations.
- `support-worker.js`, `migrations/`, and `admin.html` implement the Cloudflare Worker, private case queue, and staff inbox.

The support backend is **not live until Cloudflare is provisioned and configured**. Follow
the setup, secrets, Access protection, and deployment steps in `SUPPORT_AGENTS.md`.
Do not accept client cases until those checks are complete.

Run local unit tests with:

```sh
npm test
```