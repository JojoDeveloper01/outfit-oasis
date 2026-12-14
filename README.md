

## Deployment

The site runs on a private server and deploys itself: the server checks GitHub every two minutes.

| Branch | URL |
| --- | --- |
| `main` | https://outfit.josethbalcazar.com |
| `dev` | https://dev-outfit.josethbalcazar.com |

Open a pull request into `dev`, check the dev site, then open a pull request from `dev` into `main`.
`/healthz` shows the commit that is running. A release that fails its health check is rolled back.

Each environment keeps its own local database and uploads. Configuration is a `.env` file on the server:

- `SESSION_SECRET` (required)
- `STAFF_EMAIL`, `STAFF_PASSWORD`: first staff account
- `CLIENT_ID`, `CLIENT_SECRET`, `REDIRECT_URI`, `REFRESH_TOKEN`, `EMAIL`: Gmail, optional
- `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`: payments, optional

For local development: `pnpm install`, `SESSION_SECRET=$(openssl rand -hex 32) COOKIE_SECURE=false pnpm dev`
after `node scripts/init-db.mjs`. Run `pnpm test` before opening a pull request.
