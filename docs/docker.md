# Running MEDIA! with Docker

The Docker image bundles the API server, the web UI, and `ffmpeg` in one
container. Configuration and state live in mounted volumes, so upgrades are a
simple image pull — nothing is lost.

- **Config + state** persist in the `/config` and `/data` volumes.
- **Your media** is mounted read-only.
- **Updates** are `docker compose pull && docker compose up -d`.

---

## Quick start (Docker Compose — recommended)

1. Create a folder and add a `docker-compose.yml`:

   ```yaml
   services:
     media:
       image: ghcr.io/gabenunez/media:latest
       container_name: media
       restart: unless-stopped
       ports:
         - "1818:1818"
       environment:
         TMDB_API_KEY: ""          # optional; can also be set in the web UI
         OPENSUBTITLES_API_KEY: "" # optional
         WYZIE_API_KEY: ""         # optional
       volumes:
         - ./config:/config
         - ./data:/data
         - /path/to/movies:/media/movies:ro
         - /path/to/tv:/media/tv:ro
       healthcheck:
         test: ["CMD", "curl", "-fsS", "http://127.0.0.1:1818/api/health"]
         interval: 30s
         timeout: 5s
         retries: 3
         start_period: 40s
   ```

2. Edit the `/path/to/...` host paths to point at your media folders. Remove the line for movies or TV if you don't have that kind of media.

3. Start it:

   ```bash
   docker compose up -d
   ```

4. Open **http://localhost:1818**. Under **Add your folders**, MEDIA! detects the container and lists folders already shared under `/media` and `/mnt`. Select one or more folders, choose whether each should scan as Movies or TV Shows, optionally give each a custom name, then select **Add libraries and scan**. You can also enter a custom folder path, or follow the on-screen volume and `docker compose up -d --force-recreate` steps if you need to expose another host drive. The same shared-folder guidance remains available from **Browse** and **Settings → Libraries → Media Libraries**.

After scanning finds titles, MEDIA! offers an optional API keys step before the ready screen; keys are tested before saving and can be changed later in Settings. Press **Go to your library** when ready. Add a [TMDB API key](https://www.themoviedb.org/settings/api) for posters and descriptions, or set `TMDB_API_KEY` before starting the container for the first time.

---

## Quick start (plain `docker run`)

```bash
docker run -d --name media \
  -p 1818:1818 \
  -v "$PWD/config:/config" \
  -v "$PWD/data:/data" \
  -v /path/to/movies:/media/movies:ro \
  -v /path/to/tv:/media/tv:ro \
  --restart unless-stopped \
  ghcr.io/gabenunez/media:latest
```

---

## Updating

```bash
docker compose pull
docker compose up -d
```

Your config, database, watch history, and artwork are in the `/config` and
`/data` volumes, so they carry over untouched. The in-app updater is disabled
inside containers; the Owner profile can view the pull and recreate command in
**Settings → System → Updates** instead.

Docker Compose replaces the container, so expect a brief connection gap while
the new container starts. Native Linux/systemd and source installs use the
staged blue/green updater for zero-downtime promotion.

Pin a specific version instead of `latest` for reproducible deploys:

```yaml
image: ghcr.io/gabenunez/media:v1.1.10
```

---

## Volumes

| Container path | Purpose | Notes |
|----------------|---------|-------|
| `/config` | `config.yaml` | Seeded on first run; edit here or in the web UI. |
| `/data` | Database, artwork cache, transcode cache, auth secret | Keep this to preserve your library + history. |
| `/media/...` | Your movies/TV | Mount **read-only** (`:ro`). Paths you enter in Settings must match these. |

> **Library paths are container paths.** If you mount
> `/mnt/nas/movies:/media/movies:ro`, add the library as `/media/movies`
> when adding the library.

---

## Configuration

Most settings are editable in the web UI (**/settings**). The container also
reads these optional environment variables on **first run** (when it seeds
`config.yaml`):

| Variable | Default | Description |
|----------|---------|-------------|
| `TMDB_API_KEY` | _(empty)_ | Metadata + posters. Free from themoviedb.org. |
| `OPENSUBTITLES_API_KEY` | _(empty)_ | Online subtitle search (OpenSubtitles). |
| `WYZIE_API_KEY` | _(empty)_ | Extra subtitle sources via Wyzie (SubDL, Podnapisi, and more). |
| `MEDIA_LANGUAGE` | `en-US` | Metadata language. |
| `MEDIA_PORT` | `1818` | Internal listen port. |

To change config later, edit `./config/config.yaml` and restart the container,
or use the Settings page.

### Hardware-accelerated encoding

MEDIA! detects supported encoders and runs a small startup test before using
them. Streaming uses the selected hardware encoder;
CPU encoding is the automatic fallback. Configure it in **Settings → Playback → Video
encoding**, or in `config/config.yaml`:

```yaml
transcoding:
  enabled: true
  hls_segment_duration: 6
  hardware_acceleration: auto
  # hardware_device: /dev/dri/renderD128
  cache_dir: ./data/transcode-cache
```

For Intel Quick Sync or AMD VAAPI on Linux, pass the render device into the
container and add it to the container's render group. Check the group ID on the
host with `stat -c '%g' /dev/dri/renderD128`:

```yaml
services:
  media:
    devices:
      - /dev/dri:/dev/dri
    group_add:
      - "993" # replace with the host render group ID
```

For NVIDIA NVENC, install the NVIDIA Container Toolkit on the host and request
the GPU in Compose:

```yaml
services:
  media:
    gpus: all
```

Choose **NVIDIA NVENC**, **Intel Quick Sync**, or **AMD VAAPI** explicitly in
Settings if automatic selection picks a different device. Apple VideoToolbox
is available when the server runs natively on macOS; Linux containers cannot
access the host Mac's VideoToolbox encoder. The default CPU path still works
without any device passthrough.

---

## Reverse proxy / subpath

To serve under a subpath (e.g. `https://example.com/media`), set
`public_prefix` in `config/config.yaml`:

```yaml
server:
  public_prefix: /media
```

See [`docs/reverse-proxy.md`](./reverse-proxy.md) for Apache/nginx examples.

---

## Building the image yourself

```bash
docker build -t media-app:local .
docker run -d --name media -p 1818:1818 \
  -v "$PWD/config:/config" -v "$PWD/data:/data" \
  media-app:local
```

Or with compose — uncomment `build: .` (and comment out `image:`) in
`docker-compose.yml`.

---

## Health & troubleshooting

- **Health:** `docker inspect --format '{{.State.Health.Status}}' media`
- **Logs:** `docker compose logs -f media`
- **API check:** `curl http://localhost:1818/api/health`
- **No posters?** Set a TMDB API key in Settings, then rescan.
- **Library empty?** Confirm the library path matches the **container** mount
  path, and that the media volume is readable.
- **Transcoding fails?** `ffmpeg` is included; check logs for the failing
  command. Hardware failures retry with CPU encoding automatically. HDR/4K
  software transcodes are CPU-heavy, so prefer a working hardware encoder when
  one is available.

---

## Notes

- The container runs the API and the Next.js web server together, supervised so
  a crash of either restarts the pair. `tini` reaps `ffmpeg`/node child
  processes cleanly, and `SIGTERM` shuts everything down gracefully.
- Multi-arch images are published for `linux/amd64` and `linux/arm64`.
