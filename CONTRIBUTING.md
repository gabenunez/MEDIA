# Contributing to MEDIA!

Thanks for helping make MEDIA! better. Bug reports, design feedback, documentation fixes, and focused pull requests are all welcome.

## Before opening an issue

- Search existing issues to avoid duplicates.
- Include the MEDIA! version, installation method (Docker, Linux installer, or source), browser or Android TV version, and clear reproduction steps.
- Remove passwords, API keys, hostnames, file paths, and other private information from logs and screenshots.
- Report security vulnerabilities privately using the process in [SECURITY.md](SECURITY.md).

## Development setup

Requirements are Node.js 20 or later, pnpm 10, and FFmpeg. Android TV work also needs JDK 17 and the Android SDK.

```bash
pnpm install
./scripts/dev.sh
```

Before opening a pull request, run the checks relevant to your change:

```bash
pnpm test
pnpm typecheck
pnpm build
```

For promotional-site changes, also run:

```bash
pnpm --filter @media-app/site test
pnpm --filter @media-app/site typecheck
pnpm --filter @media-app/site build
```

## Pull requests

- Keep changes focused and explain the problem they solve.
- Include screenshots or recordings for visual changes, especially TV focus and layout changes.
- Add or update tests when behavior changes.
- Update user-facing documentation when setup, settings, or workflows change.
- Preserve existing design behavior without unrelated refactors.
- By contributing, you agree that your contribution is licensed under the repository's [MIT License](LICENSE).

## Release channels

- Open prerelease work against the `beta` branch. Beta builds use SemVer prerelease versions such as `1.0.2-beta.1`.
- Promote tested beta changes to `main` for stable releases. Stable versions use `X.Y.Z` and are the only versions published as `latest` Docker images.
- Merging a pull request into `beta` runs the Release workflow automatically. It bumps the prerelease version, commits and pushes to `beta`, tags the release, and publishes the GitHub prerelease.
- Run the Release workflow with channel `stable` when it is time to cut a stable release. It runs the tests, bumps the version and changelog, pushes a `release/vX.Y.Z` branch, and prints a link for opening the pull request into protected `main`. Merging that pull request tags the merged commit and publishes the stable release without pushing directly to `main`.
- Before dispatching a stable release, review `README.md` and `packages/site` and update feature lists, screenshots, installation docs, FAQ content, release cards, and metadata to match the release. Do the same for a beta when user-facing behavior, setup, settings, or screenshots changed. Commit README and website updates to the release branch before it is merged.
- `scripts/release.sh` remains available for manually cutting a release from a matching branch after its README and website updates are committed.

## Design and TV changes

The project is built for remote-first TV use as well as the browser. Focus should move one predictable step per D-pad press, stay visible, and remain separate from selected states. Test TV changes on the Android TV emulator when available, including D-pad and Back behavior at 720p and 1080p.

## Community

Be direct, kind, and constructive. Technical disagreement is welcome; harassment or personal attacks are not. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
