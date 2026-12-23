# Reverse proxy (Apache / nginx)

MEDIA! can be served under a public path prefix (for example `/reel`) when your reverse proxy forwards **all** paths under that prefix to the app.

Set the prefix in **Settings → Connections → Reverse proxy**, or in `config.yaml`:

```yaml
server:
  public_prefix: /reel
```

Saving from Settings builds a new release when the prefix changes and promotes it through the blue/green gateway, so Next.js `basePath` updates without restarting the public listener.

## Apache example

```apache
# HTTPS vhost — proxy /reel and everything under it to MEDIA! on port 1818
ProxyPreserveHost On
ProxyPass        /reel http://127.0.0.1:1818/reel
ProxyPassReverse /reel http://127.0.0.1:1818/reel
```

Or strip the prefix at the proxy and set Next.js `basePath` at build time (not currently used — prefer preserving `/reel` as above).

**Do not** only proxy the exact URL `/reel`. These must also reach the app:

- `/reel/_next/...` — JS, CSS, fonts
- `/reel/api/...` — API, images, streams
- `/reel/media/...`, `/reel/watch/...` — navigation

If `/reel/media/...` redirects to `/media/...` or returns 404, the proxy is misconfigured.

On HTTPS vhosts, also forward the original scheme so Chromecast (and other clients) do not get `http://` stream URLs:

```apache
RequestHeader set X-Forwarded-Proto "https"
RequestHeader set X-Forwarded-Port "443"

Run the reverse proxy on the same host as MEDIA!. The public gateway trusts forwarded identity and protocol headers only from a loopback reverse proxy; headers sent by direct clients are discarded.
```

Chromecast's built-in receiver loads over HTTPS and will refuse mixed-content HTTP media. The TV fetches your public `/reel/api/stream/...` URL directly — it does not use your desktop as a proxy.

## Verify

After the host updates config:

```bash
curl -sI 'https://your-host/reel/_next/static/chunks/' | head -5
curl -s  'https://your-host/reel/api/health'
```

Both should return 200 (or 308 within `/reel`), not 404 at the site root.

## Direct access

`http://your-server:1818/` continues to work without any proxy or `basePath`.
