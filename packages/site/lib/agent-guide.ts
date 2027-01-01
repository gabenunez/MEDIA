import { DOCKER_IMAGE, GITHUB_REPO, SITE_URL } from "@/lib/content";

export const AGENT_GUIDE_PATH = "/agents.md";
export const AGENT_GUIDE_URL = `${SITE_URL}${AGENT_GUIDE_PATH}`;

export const AGENT_INSTALL_PROMPT = `Install MEDIA! on this machine. Follow the installation steps at ${AGENT_GUIDE_URL}.

Ask me for my media folders and any approvals you need before making changes, then verify the server is running and tell me the URL and next steps.`;

export function getAgentGuide(): string {
  return `# MEDIA! installation guide for agents

You are installing MEDIA!, a free, open-source, self-hosted movie and TV server, for the user on this machine.

- Website: ${SITE_URL}
- Agent guide: ${AGENT_GUIDE_URL}
- Source: ${GITHUB_REPO}
- Default app URL: http://localhost:1818
- Health check: http://localhost:1818/api/health
- Docker image: ${DOCKER_IMAGE}

Your job is to choose a safe installation path for this machine, install MEDIA!, verify it is healthy, and report the URL and next steps.

## Ground rules

1. Ask before system-level or destructive changes: using sudo, installing or removing packages, opening firewall ports, stopping existing services or containers, overwriting existing files, or deleting data.
2. Ask the user for the exact absolute paths to their Movies and TV folders and the directory where MEDIA! should live. Do not scan the disk for media or assume standard folder names. Never mount all of /, the home directory, or a downloads root.
3. Inspect before writing. If a MEDIA! install, config.yaml, docker-compose.yml, config/, or data/ already exists, do not overwrite it. Explain what you found and ask whether to update it or use a different directory.
4. Check whether port 1818 is in use. Do not stop the process using it. Ask whether to use a different host port. For Docker, change only the host side of 1818:1818. For native installs, update the configured port.
5. Do not expose MEDIA! to the public internet, configure a reverse proxy, change authentication, or enable beta releases unless the user asks.
6. Never print API keys, passwords, or other secrets.
7. Do not report success until the health endpoint returns JSON with ok set to true and the web UI responds. If installation fails, stop and summarize the failing step and the relevant logs.

## 1. Inspect the machine

Run non-destructive checks first:

~~~bash
uname -s
uname -m
command -v docker && docker --version
docker compose version
docker info >/dev/null 2>&1 && echo "docker daemon: ready" || echo "docker daemon: unavailable"
command -v node && node --version
command -v pnpm && pnpm --version
command -v ffmpeg && ffmpeg -version | head -n 1
command -v git && git --version
command -v systemctl && echo "systemd: available" || echo "systemd: unavailable"
curl -fsS --max-time 2 http://127.0.0.1:1818/api/health || true
(command -v lsof >/dev/null && lsof -nP -iTCP:1818 -sTCP:LISTEN) || true
~~~

Then ask the user for:

- The absolute path to their Movies folder, if any.
- The absolute path to their TV Shows folder, if any.
- Their preferred install directory. Suggest a dedicated new directory such as ~/media-app for Docker or source, or /opt/media-app for the Linux service installer.
- Approval for sudo, package installation, systemd changes, and any firewall change that may be required.

Use one grouped message so the user can answer everything at once. Do not guess paths or permissions.

## 2. Choose an installation path

### Option A: Docker Compose (preferred)

Use this when Docker and the Compose plugin are available and the Docker daemon is running. This works on Linux, macOS, and Windows with Docker.

1. Create a dedicated install directory only after the user confirms it. If docker-compose.yml, config/, or data/ already exists there, stop and ask.
2. Write a docker-compose.yml in that directory using the user's confirmed absolute host paths. Keep only the movie and TV mounts the user actually needs:

~~~yaml
services:
  media:
    image: ${DOCKER_IMAGE}
    container_name: media
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    ports:
      - "1818:1818"
    volumes:
      - ./config:/config
      - ./data:/data
      - /absolute/path/to/movies:/media/movies:ro
      - /absolute/path/to/tv:/media/tv:ro
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://127.0.0.1:1818/api/health"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 40s
~~~

If port 1818 is taken and the user approves another host port, change only the left side of the port mapping, for example "1820:1818", and use port 1820 in the verification commands below.

3. Start the service and wait for it to become healthy:

~~~bash
cd "$INSTALL_DIR"
docker compose up -d
docker compose ps
~~~

Poll the health endpoint for up to 90 seconds:

~~~bash
for attempt in $(seq 1 30); do
  curl -fsS http://127.0.0.1:1818/api/health && exit 0
  sleep 3
done
exit 1
~~~

If the container is unhealthy or the health check fails, inspect its logs with docker compose logs --tail=100 media and report the failure. Do not delete the config or data volumes.

4. Docker onboarding detects folders shared under /media. The user will select /media/movies and/or /media/tv in the web UI. Do not create profiles or libraries yourself.

### Option B: Linux without Docker

Use this on Debian/Ubuntu, Fedora/RHEL, or CentOS/RHEL when Docker is unavailable and the user explicitly approves sudo, system packages, a systemd service, and any firewall change.

The installer creates a dedicated service user, clones MEDIA! into the install directory, builds it, installs a systemd unit named media, starts it, and may open the selected port if UFW is active.

Ask the user to approve the exact install directory, service user, port, media folders, and firewall behavior first. Download the installer to a temporary file and run it interactively when possible so the user can confirm each prompt:

~~~bash
installer="$(mktemp)"
curl -fsSL https://raw.githubusercontent.com/gabenunez/MEDIA/main/install.sh -o "$installer"
bash "$installer"
rm -f "$installer"
~~~

For a non-interactive run, only after the user explicitly approves every value and the possible firewall change, pass the choices through environment variables:

~~~bash
MEDIA_NONINTERACTIVE=1 \\
MEDIA_INSTALL_DIR=/opt/media-app \\
MEDIA_USER=media \\
MEDIA_PORT=1818 \\
MEDIA_MOVIES_PATH=/absolute/path/to/movies \\
MEDIA_TV_PATH=/absolute/path/to/tv \\
bash "$installer"
~~~

Set MEDIA_MOVIES_PATH or MEDIA_TV_PATH to skip when the user does not have that library. Do not use MEDIA_NONINTERACTIVE=1 without approval because it also accepts firewall changes automatically.

After the installer finishes, verify:

~~~bash
systemctl is-active media
curl -fsS http://127.0.0.1:1818/api/health
curl -fsS -o /dev/null -w "%{http_code}\\n" http://127.0.0.1:1818/
~~~

The last command must print 200. If the service is not active, inspect sudo journalctl -u media -n 100 --no-pager and report the error.

### Option C: Source install

Use this on macOS or as a fallback when Docker and the Linux service installer are not available. Do not use this path on Windows without the user's explicit approval; Docker is the supported Windows path.

Requirements are Node.js 20 or later, pnpm 10.26.1, git, and FFmpeg. Ask before installing missing prerequisites. On macOS, Homebrew may be used to install them if it is already available.

1. Clone MEDIA! into a new directory chosen by the user. Do not overwrite an existing checkout.

~~~bash
git clone https://github.com/gabenunez/MEDIA.git "$INSTALL_DIR"
cd "$INSTALL_DIR"
~~~

2. Install dependencies and build:

~~~bash
corepack enable
corepack prepare pnpm@10.26.1 --activate
pnpm install --frozen-lockfile
pnpm build
~~~

If corepack is unavailable or cannot write its shims without elevated permissions, ask before using an alternative. Do not silently use sudo.

3. If config.yaml does not exist, copy config.example.yaml to config.yaml and set the user's confirmed Movie and TV paths. Leave API keys empty; the user can add them in the web UI. If config.yaml already exists, do not overwrite it.

4. Start MEDIA! without blocking the agent session:

~~~bash
cd "$INSTALL_DIR"
mkdir -p .run
nohup bash scripts/start-prod.sh > .run/media.log 2>&1 &
echo $! > .run/media.pid
~~~

Tell the user this is a background process, not a boot service, and how to stop it: kill "$(cat .run/media.pid)". Offer to configure systemd or launchd separately if they want MEDIA! to start at boot.

5. Verify:

~~~bash
curl -fsS http://127.0.0.1:1818/api/health
curl -fsS -o /dev/null -w "%{http_code}\\n" http://127.0.0.1:1818/
~~~

If either check fails, inspect .run/media.log and report the failure instead of claiming success.

## 3. Verify and hand off

Before finishing, confirm:

1. http://127.0.0.1:1818/api/health returns JSON containing "ok":true. Use the selected host port if it is not 1818.
2. The root URL responds with HTTP 200.
3. The service is set to restart or persist the way the user expects. Be explicit if a source install is only running via nohup.

Then give the user a short handoff:

- The install method and directory.
- The URL to open, including the LAN URL if appropriate. Do not change firewall rules to make it reachable without approval.
- How to view logs and restart or stop the service.
- How to update: Docker uses docker compose pull && docker compose up -d; Linux and source installs use Settings -> System -> Updates from the Owner profile or ./update.sh.
- The next onboarding steps: open the URL, press Continue, select or confirm the media folders, optionally add API keys (skip is fine), and press Go to your library.

## Quick reference

- Installation docs: ${SITE_URL}/install/
- Docker guide: ${GITHUB_REPO}/blob/main/docs/docker.md
- Updates guide: ${GITHUB_REPO}/blob/main/docs/upgrades.md
- Linux service logs: sudo journalctl -u media -n 100 --no-pager
- Docker logs: docker compose logs --tail=100 media
`;
}
