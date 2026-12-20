# Security Policy

MEDIA! is self-hosted software that can expose media, account sessions, and configuration on your network. We take security reports seriously.

## Supported versions

Security fixes are made against the latest published beta build on `main`.

## Reporting a vulnerability

Do **not** disclose a vulnerability in a public issue.

Use GitHub's private [Security Advisory form](https://github.com/gabenunez/MEDIA/security/advisories/new) and include:

- the affected MEDIA! version and installation method;
- the affected route, component, or configuration;
- reproduction steps or a minimal proof of concept;
- the security impact you believe is possible;
- any suggested mitigation.

Maintainers will acknowledge the report when possible, investigate privately, and coordinate disclosure after a fix is available. Please allow reasonable time before publishing details.

## Scope

Reports about the MEDIA! server, web app, Android TV app, update flow, authentication, and promotional site are in scope. Vulnerabilities in third-party services such as TMDB, fanart.tv, OpenSubtitles, Wyzie, ThemerrDB, GitHub, or Vercel should be reported to those providers.

## Deployment guidance

- Set a server password before exposing MEDIA! to a network you do not fully trust.
- Use HTTPS through a reverse proxy or VPN for access outside your home network.
- Keep API keys and `config.yaml` private.
- Run MEDIA! with the least filesystem access needed for your media and data directories.
- Keep Docker images and source installs up to date.
