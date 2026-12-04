# Deployment

How World Game runs in production, what it costs, and what to do when something goes wrong. This
is the one page for deployment: what is live, how to keep its data, and the alternatives.

What was checked before launch is in the [readiness report](readiness-report.md) (2026-10-26).

## What is live

Since 2026-11-30 the site, API and multiplayer WebSocket server run on one **Heroku Basic** dyno
(app `ericz-world-game`, US, container stack) at <https://world-game.ericzwierzynski.dev>. That is a
DNS-only Cloudflare CNAME to Heroku's DNS target, with a Heroku-managed (ACM) certificate. Heroku
builds the repository's `Dockerfile` through [heroku.yml](../heroku.yml).

**Pushing `main` deploys.** Heroku's GitHub integration deploys `main` automatically after CI
passes. After a push, check GitHub Actions, then `heroku releases -a ericz-world-game` and
`heroku logs -a ericz-world-game --tail`, then `/health/ready`, then join a room from two browsers.
To roll back: `heroku releases:rollback vNN -a ericz-world-game`.

Settings are Heroku config vars (`heroku config -a ericz-world-game`):

| Setting                           | Value                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------- |
| `PUBLIC_ORIGIN`                   | `https://world-game.ericzwierzynski.dev`. Rooms and sign-in work only from this address.          |
| `TRUST_PROXY`, `CLIENT_IP_HEADER` | `1` and `x-forwarded-for`. The server reads the last entry, the address Heroku's router appended. |
| `DATABASE_PATH`                   | `/tmp/world-game.sqlite` (the dyno disk; restored from R2 on start)                               |
| `DAILY_SECRET`                    | set once at launch. Must never change, or the daily puzzle changes.                               |
| `LITESTREAM_*`                    | the R2 backup (next section)                                                                      |

Cost: $7 a month at most (billed by the second) from the Heroku student credit, plus $0 for R2.

What this setup does not give:

- **A disk.** The dyno's filesystem is erased on every deploy and on Heroku's daily restart.
  Litestream restores the database from R2 on start, so data survives. A room that is open during
  a restart ends.
- **Optional sign-in.** Guest play includes nicknames, ranked dailies, leaderboards, and multiplayer.
  To enable cross-device sign-in, use a verified `MAIL_FROM` with `RESEND_API_KEY`, or configure
  `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` or `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
  Register the callback at `PUBLIC_ORIGIN` plus `/api/auth/google/callback` or `/api/auth/github/callback`.
- **Optional admin counters.** Set `METRICS_TOKEN` and send it as a bearer token to
  `GET /admin/counters`. With the token unset, the endpoint returns 404.

### Backups (Litestream to Cloudflare R2, on since 2026-11-30)

R2 bucket `world-game-backup` (Eastern North America), with an R2 API token limited to that bucket.
On start, the container restores the database from the bucket. While running, it ships changes
about every ten seconds, so a hard kill can lose the last few seconds. A restart test on Heroku
(2026-11-30) kept a guest session.

**Only one server may replicate to the bucket at a time.** Before starting another host with the
same `LITESTREAM_REPLICA_URL`, stop the old one, or the backup is corrupted.

To set it up on a new host: create the bucket and a token limited to it, then set
`LITESTREAM_REPLICA_URL` = `s3://<bucket>/world-game.sqlite`,
`LITESTREAM_ENDPOINT` = `https://<account>.r2.cloudflarestorage.com`, and the token's
`LITESTREAM_ACCESS_KEY_ID` and `LITESTREAM_SECRET_ACCESS_KEY`. The log should say `replicating to`,
and no longer warn `no-backup`.

### Alternatives

The rest of this page is background that applies to any host: the design, sizing, settings, a VM
alternative, the backup drill and how to watch the server.

## The shape of it

One Node process serves the site (`dist/`), the JSON API (`/api`) and the WebSocket (`/ws`) on one
port, with SQLite on a disk. Litestream copies the database to cheap object storage as it changes.
Cloudflare provides DNS. HTTPS terminates at Heroku, and the browser and service worker cache
versioned assets. The same dyno serves the site, API, and WebSockets.

```
players ── HTTPS ── Heroku router ── dyno (Node.js + Hono + WebSockets) ── SQLite
          Cloudflare DNS resolves the host                                └─ Litestream ── R2
```

## Costs (checked 2026-10-23; check again before buying)

These are from search results, not the providers' price pages, and prices moved a lot in 2026
(Hetzner raised cloud prices in April and June).

| Item                         | Estimate                                                                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Hetzner Cloud, 2 vCPU / 4 GB | CX22 was replaced by CX23; reported at about €5.5–6 a month with an IPv4 address (€0.50). Sources disagree: check hetzner.com/cloud |
| Cloudflare R2 (backups)      | Free up to 10 GB, 1 million writes and 10 million reads a month; then $0.015 per GB-month                                           |
| Cloudflare DNS and CDN       | Free plan                                                                                                                           |
| Resend (sign-in email)       | Free: 3,000 emails a month, at most 100 a day. Pro is $20 a month for 50,000                                                        |
| Domain                       | About $10–15 a year (not priced here)                                                                                               |
| **Total at launch scale**    | **About $6–8 a month plus the domain**, inside the $5–10 target                                                                     |

Sources: [Hetzner's 2026 price rise](https://findstack.com/resources/hetzner-price-increase-2026),
[a cloud price comparison](https://kimmo.suominen.com/stuff/cpc-2026-08.txt),
[R2 pricing](https://developers.cloudflare.com/r2/platform/pricing/),
[Resend pricing](https://resend.com/pricing.md),
[Litestream releases](https://github.com/benbjohnson/litestream/releases) (the Dockerfile pins
`0.5.17`, checked in the restore drill on 2026-10-26).

The 100 emails a day on the free Resend plan caps new sign-ins and returning sign-ins together.
At that point move to Pro or add a second sender.

## Sizing

`scripts/loadtest.ts` run against `npm start` on a developer machine (Intel i7-8700K, much faster
than a small VM), 300 simulated players for 60 seconds: 100 in party rooms, 100 playing the
ranked Daily Five over HTTP, 100 queueing for Quick Duels.

| Measure                        | Result                           |
| ------------------------------ | -------------------------------- |
| Errors                         | 0                                |
| Move latency (p50 / p95 / p99) | 1 / 4 / 23 ms                    |
| HTTP latency (p50 / p95 / p99) | 2 / 87 / 275 ms                  |
| Server CPU                     | mean 21 %, peak 85 % of one core |
| Server memory                  | 246 MB                           |

Node runs the game on one core, so a 2 vCPU machine has room for a second process only if you
split traffic, which this design does not do: **one process is the limit**. On a cheaper core
expect roughly two to three times the CPU for the same crowd. Treat these as triggers to move up:

- CPU above 70 % of a core for ten minutes (`/admin/counters` and the host's graphs), or
- move latency p95 above 150 ms in `loadtest`, or
- memory above 60 % of the machine.

The next step is a bigger single machine (a dedicated vCPU plan). Going beyond one process would
need rooms and the queue shared between processes, which is real work and not planned.

## For a paid launch: decisions and accounts (all need the owner)

1. Choose a host using the deployment workflow.
2. Register the domain and point it at Cloudflare.
3. Create the Cloudflare R2 bucket and an API token limited to it.
4. Create the Resend account, verify the sending domain, create an API key.
5. Optional: register Google and GitHub OAuth apps (callbacks below).
6. Set `VITE_PRIVACY_CONTACT` (an email people can write to) when building: the privacy page shows
   it. Have the privacy page reviewed; it describes what the code does and is not legal advice.
7. Make `DAILY_SECRET` (`openssl rand -hex 32`) and `METRICS_TOKEN`, and keep them somewhere safe.
   Changing `DAILY_SECRET` changes every future daily puzzle, so do it only on purpose.

## Settings

`.env.example` lists every variable. The ones a deployment must set:

| Variable                      | Value                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------ |
| `NODE_ENV`                    | `production` (the image sets it)                                                           |
| `PUBLIC_ORIGIN`               | `https://your.domain` (cookies, links, CSP and sharing tags use it)                        |
| `DAILY_SECRET`                | the long secret; the server refuses to start in production without it                      |
| `DATABASE_PATH`               | `/data/world-game.sqlite` on the persistent volume                                         |
| `TRUST_PROXY`                 | `1` behind Cloudflare or Caddy, so limits see the player's address                         |
| `CLIENT_IP_HEADER`            | `x-forwarded-for` on Heroku; empty for the Caddy VM example                                |
| `RESEND_API_KEY`, `MAIL_FROM` | sign-in email (without them, magic links cannot be sent in production)                     |
| `GOOGLE_*`, `GITHUB_*`        | optional; callbacks `https://your.domain/api/auth/google/callback` and `…/github/callback` |
| `METRICS_TOKEN`               | opens `/admin/counters` for monitoring                                                     |
| `LITESTREAM_*`                | the backup bucket (see below)                                                              |
| `VITE_PRIVACY_CONTACT`        | build-time contact email shown on `/#/privacy` (configured in `heroku.yml`)                |

## Deploy on a VM (Hetzner)

1. Create the server (Ubuntu or Debian), add your SSH key, install Docker and the compose plugin.
2. Install Caddy for TLS (or use Cloudflare's proxy with an origin certificate) and proxy your
   domain to `127.0.0.1:8789`. WebSockets pass through Caddy's `reverse_proxy` unchanged.
3. Copy the repository (or build the image elsewhere and push it to a registry), create `.env`
   from `.env.example`, and run `docker compose up -d --build`.
4. Check `https://your.domain/health/ready`, open the site, play a Daily, make a room.
5. In Cloudflare: proxy the DNS record, set SSL mode to Full (strict), and add a cache rule so
   `/assets/*`, `/textures/*` and `/data/*` cache (they carry long cache headers already).
   Do not cache `/api/*` or `/ws`.

On a VM, set `TRUST_PROXY=1` in `.env` (Caddy replaces `X-Forwarded-For`, so leave
`CLIENT_IP_HEADER` empty), and firewall port 8789 or keep the compose file's `127.0.0.1` binding so
nobody can reach the app around the proxy. With Cloudflare's proxy in front, also allow only
Cloudflare's addresses to reach ports 80 and 443, since `CF-Connecting-IP` is believed as sent.

## Backups

With `LITESTREAM_REPLICA_URL` set, the container restores the database from the bucket when the
disk is empty, then runs the server under `litestream replicate`, which ships every change within
about ten seconds and keeps 72 hours of history. Without it the entrypoint logs a warning and
runs unprotected.

### Restore drill (run this once before trusting it)

On 2026-12-04, Litestream 0.5.17 replicated a test database to a local Versity Gateway bucket
and restored it to a new file. SQLite integrity and app readiness passed in 0.15 seconds, and the
original guest cookie, nickname, and open Daily attempt were verified in 0.17 seconds total.
These times cover the local fixture. Measure the Heroku and R2 recovery time during a separate
drill to account for dyno startup, network transfer, and the production database size.

Run on 2026-10-26 and passed: after the data volume was deleted, the new container restored every
player, the nickname and the started daily, and an old session cookie still worked. It takes about
ten minutes and uses Versity Gateway, a small local S3 server, as a stand-in for R2 (MinIO no longer
publishes images):

```bash
# 1. Start the S3 stand-in (its "backups" bucket is created on start) and the app, backing up to it.
export DAILY_SECRET=$(openssl rand -hex 32) METRICS_TOKEN=drill-token \
  LITESTREAM_REPLICA_URL=s3://backups/world-game.sqlite LITESTREAM_ENDPOINT=http://s3:9000 \
  LITESTREAM_ACCESS_KEY_ID=drilladmin LITESTREAM_SECRET_ACCESS_KEY=drillsecret
docker compose --profile backup up -d --build s3 app
docker compose logs app | grep "replicating to"

# 2. Make some data: play a Daily at http://localhost:8789, set a nickname. Note the counters:
curl -H "Authorization: Bearer drill-token" http://localhost:8789/admin/counters

# 3. Destroy the disk, as a lost server would.
docker compose stop app && docker compose rm -f app && docker volume rm world-game_data

# 4. Start again: the entrypoint restores from the bucket (quietly; Litestream logs no line for it).
docker compose --profile backup up -d app
curl -H "Authorization: Bearer drill-token" http://localhost:8789/admin/counters
# The same players and daily sessions are back, and the nickname with them.

# 5. Clean up.
docker compose --profile backup down -v
```

For R2 instead of the stand-in, set `LITESTREAM_ENDPOINT` to `https://<account>.r2.cloudflarestorage.com`
and use an R2 API token's key pair.

## Rolling back and restoring

- **A bad release:** deploy the previous image (`docker compose up -d` with the old tag, or
  `git checkout <tag> && docker compose up -d --build`). The database schema only moves forward
  (numbered migrations), so a rollback after a release that added a migration keeps the new
  tables; older code ignores tables it does not know. Do not roll back across a migration that
  changed a column's meaning without restoring a backup.
- **A damaged or lost database:** stop the app, delete the volume's database files, start it:
  Litestream restores the latest copy. To go back in time, run
  `litestream restore -timestamp 2026-01-01T12:00:00Z -config /etc/litestream.yml /data/world-game.sqlite`
  inside the container before starting the server.
- **A leaked secret:** rotate it in `.env` and restart. A new `DAILY_SECRET` changes upcoming
  puzzles; a new `METRICS_TOKEN` or API key only needs the restart. Signed-in sessions are
  unaffected by any of these.

## Watching it

- `GET /health` answers while the process is up. `GET /health/ready` checks whether SQLite can
  answer a query. Use the HTTPS readiness URL for uptime checks and confirm the monitor can deliver
  a test failure notification. This check covers the serving database. Verify backup freshness
  separately in the Litestream logs and by restoring a copy in isolation.
- `GET /admin/counters` with `Authorization: Bearer $METRICS_TOKEN` returns uptime, rooms, sockets,
  queue length, players, accounts, daily sessions, matches, daily `usage` totals (from schema
  migration #4 `usage_counts`), and memory.
- Logs are one JSON object per line on standard output (`docker compose logs app`): starts, stops,
  one line per API request (path only, no query string, no email, no address) and errors.
  Browser crashes arrive as `client_error` lines carrying the code the crash page shows the player
  (`id`), the message, a short stack and the screen; search for a code a player quotes.
- CI (`.github/workflows/ci.yml`) runs lint, types, unit tests and an audit, then builds and
  runs the browser tests against the production build in Chromium (desktop and phone) and WebKit.
  It has passed since 2026-10-27; see the readiness report.

## After launch

Run `npx tsx scripts/loadtest.ts` against a staging copy before expecting a crowd, and run the
`security-review` skill once the repository has a remote to compare against.
