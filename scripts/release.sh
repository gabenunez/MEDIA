#!/usr/bin/env bash
# Create a GitHub release from CHANGELOG.md without GitHub Actions.
#
# Usage (run from the matching release branch):
#   ./scripts/release.sh                              # stable from main
#   ./scripts/release.sh v1.0.2-beta.1                # beta from beta
#   ./scripts/release.sh --beta v1.0.2-beta.1         # beta from beta
#
# Requires: git, node, pnpm, gh (https://cli.github.com/) authenticated for the repo.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# shellcheck source=lib/ui.sh
source "$ROOT/scripts/lib/ui.sh"

CHANNEL="${MEDIA_RELEASE_CHANNEL:-stable}"
TAG=""
for arg in "$@"; do
  case "$arg" in
    --beta)
      CHANNEL="beta"
      ;;
    --stable)
      CHANNEL="stable"
      ;;
    -h|--help)
      sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      media_fail "Unknown option: $arg"
      ;;
    *)
      if [[ -n "$TAG" ]]; then
        media_fail "Only one tag can be released at a time (got: $TAG and $arg)"
      fi
      TAG="$arg"
      ;;
  esac
done

case "$CHANNEL" in
  beta|stable) ;;
  *) media_fail "Release channel must be beta or stable (got: $CHANNEL)" ;;
esac

BRANCH="$(git branch --show-current)"
if [[ "$CHANNEL" == "stable" && "$BRANCH" != "main" ]]; then
  media_fail "Stable releases must be cut from main (current branch: ${BRANCH:-detached})"
fi
if [[ "$CHANNEL" == "beta" && "$BRANCH" != "beta" ]]; then
  media_fail "Beta releases must be cut from beta (current branch: ${BRANCH:-detached})"
fi

if [[ -z "$TAG" ]]; then
  VERSION="$(node -e "console.log(require('./package.json').version)")"
  TAG="v${VERSION}"
fi

if [[ ! "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  media_fail "Tag must look like v0.1.45 (got: $TAG)"
fi

if ! command -v gh >/dev/null 2>&1; then
  media_fail "GitHub CLI (gh) is required. Install: https://cli.github.com/"
fi

if ! gh auth status >/dev/null 2>&1; then
  media_fail "gh is not authenticated. Run: gh auth login"
fi

media_step "Validating CHANGELOG for $TAG"
NOTES_FILE="$(mktemp)"
trap 'rm -f "$NOTES_FILE"' EXIT
node scripts/extract-changelog.mjs "$TAG" > "$NOTES_FILE"

media_step "Running test suite"
pnpm test
media_ok "Tests passed"

if [[ "$CHANNEL" == "stable" ]]; then
  REMOTE_MAIN=$(git ls-remote --exit-code origin refs/heads/main | cut -f 1)
  if [[ "$REMOTE_MAIN" != "$(git rev-parse HEAD)" ]]; then
    media_fail "Stable releases must be published from the current merged main commit on origin. Merge the release PR and update local main first."
  fi
fi

if git rev-parse "$TAG" >/dev/null 2>&1; then
  media_ok "Tag $TAG already exists locally"
else
  media_step "Creating annotated tag $TAG"
  git tag -a "$TAG" -m "Release $TAG"
  media_ok "Created tag $TAG"
fi

if [[ "$CHANNEL" == "beta" ]]; then
  media_step "Pushing $BRANCH and $TAG to origin"
  git push origin "$BRANCH"
else
  media_step "Pushing $TAG to origin"
fi
git push origin "$TAG"
media_ok "Pushed to GitHub"

media_step "Publishing GitHub release for $TAG"
if gh release view "$TAG" >/dev/null 2>&1; then
  if [[ "$CHANNEL" == "beta" ]]; then
    gh release edit "$TAG" --title "MEDIA! $TAG" --notes-file "$NOTES_FILE" --prerelease --latest=false
  else
    gh release edit "$TAG" --title "MEDIA! $TAG" --notes-file "$NOTES_FILE" --prerelease=false --latest
  fi
  media_ok "Updated existing $CHANNEL release $TAG"
else
  if [[ "$CHANNEL" == "beta" ]]; then
    gh release create "$TAG" --title "MEDIA! $TAG" --notes-file "$NOTES_FILE" --verify-tag --prerelease --latest=false
  else
    gh release create "$TAG" --title "MEDIA! $TAG" --notes-file "$NOTES_FILE" --verify-tag --latest
  fi
  media_ok "Created $CHANNEL release $TAG"
fi

media_ok "Done. Installs can update with: MEDIA_RELEASE_TAG=$TAG bash scripts/update.sh"
