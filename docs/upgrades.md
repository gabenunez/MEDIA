# Zero-downtime upgrades

Linux/systemd and source installs use staged blue/green releases.

1. Fetch the target ref into `releases/<release>/app` without touching the live checkout.
2. Install dependencies and build there.
3. Take a SQLite backup and run the candidate's migrations against a snapshot first.
4. Start the candidate API and web server on the inactive loopback slot while the current release keeps serving traffic.
5. Check `/api/health` and the web entry point.
6. Atomically switch the stable public gateway to the candidate slot.
7. Let the previous slot drain active requests and HLS sessions, then retire it.
8. Sync the checked-out source in the install root to the promoted release and prune old staged builds.

The public listener is owned by the stable runtime supervisor, so the gateway PID does not change during a normal upgrade. Existing direct streams continue on the old slot until they finish. HLS transcodes use shared cache ownership markers, allowing the new slot to serve continued playlist and segment requests without starting a duplicate encoder. If an old slot must be retired at the drain timeout, partial HLS output is preserved so the new slot can resume it.

## Update discovery

The server checks `https://www.projectmedia.app/api/update-feed/` for release metadata. The website refreshes its public GitHub release lookup at most once every five minutes and serves the cached stable and beta releases, so MEDIA! servers do not call the GitHub API directly. Set `MEDIA_UPDATE_FEED_URL` to point an install at a different compatible feed.

Update checks, notifications, beta channel selection, failure dismissal, and in-app upgrades are limited to the server Owner profile. Other Adult and Kids profiles receive no update notifications or update controls, and update endpoints return HTTP 403 for them.

## Commands

```bash
./update.sh                 # fetch, build, and promote the configured branch
MEDIA_RELEASE_TAG=v1.2.3 ./update.sh
./scripts/rollback.sh       # promote the previous staged release
pnpm release:status         # show active slot, gateway, and slot status
```

In-app updates trigger the same flow and always fetch the release tag requested by the update dialog. A launch-time `MEDIA_RELEASE_REF` inherited from the active slot cannot override that tag. Changing `server.public_prefix` from Settings also builds and promotes a fresh release through the gateway.

## Safety

- Database backups are written to `data/.deploy/backups/` and the newest five are kept.
- The candidate's migrations are tested against a snapshot before the live database is touched.
- Health checks verify the expected release ID through the public gateway, not just an open port.
- Failed candidate health checks leave the active slot serving and persist the captured candidate error in the update dialog and Settings for copying.
- A failure after gateway promotion automatically switches back while the previous slot is still alive.
- If an active versioned release later stops becoming healthy, the runtime supervisor first retries that immutable release in the opposite slot. If the retry still fails, it starts and promotes the previous healthy staged release without changing the public gateway process.
- The runtime supervisor is wrapped by a service loop so a crashed supervisor is restarted automatically, including on non-systemd seedboxes.
- During the one-time legacy cutover, the managed gateway is started before the old server is stopped and keeps retrying the public port. An updater crash cannot leave the port unserved, and failures restore the legacy server as a last resort.
- A hard-killed slot supervisor removes orphaned API/web children before restarting the slot instead of leaving the slot retrying on occupied ports.
- Release retention defaults to four builds and can be adjusted with `MEDIA_KEEP_RELEASES`.
- Active request/stream draining defaults to 120 seconds and can be adjusted with `MEDIA_DRAIN_TIMEOUT_SECONDS`.
- The runtime supervisor serializes health checks and the active slot restart handles a brief unresponsive period first. Automatic release failover waits 120 seconds by default so the same slot can recover before traffic moves to another release. Adjust this with `MEDIA_FAILOVER_TIMEOUT_SECONDS`; invalid values fall back to the default.
- Slot API probes allow a sustained failure window before restarting the slot, protecting active streams from brief event-loop pauses. The web health check also retries transient render or proxy stalls before marking a release unhealthy. Slot readiness retries default to 5 seconds and can be adjusted with `MEDIA_SLOT_RESTART_DELAY_MS`.
- Once an installation is running a versioned staged release, automatic failover never uses the mutable install checkout. Its compiled artifacts can lag behind synced source files and point a recovery process at stale data paths. Only legacy installs that have not adopted staged releases may use the root checkout.

For installs that predate staged releases, the first transition adopts the stable gateway once. Subsequent upgrades do not restart the service.
