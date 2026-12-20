#!/usr/bin/env node
/**
 * Bump the channel version and prepend a CHANGELOG section for automated releases.
 *
 * Environment:
 *   RELEASE_CHANNEL — stable or beta (default: stable)
 *   PR_TITLE  — merged pull request title (optional)
 *   PR_BODY   — merged pull request body (optional, first non-empty line used)
 *
 * GitHub Actions: appends `version` and `tag` to GITHUB_OUTPUT when set.
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PACKAGE_JSON_PATHS = [
  "package.json",
  "packages/web/package.json",
  "packages/server/package.json",
  "packages/shared/package.json",
  "packages/site/package.json",
];

const RELEASE_COMMIT_RE = /^Release v\d+\.\d+\.\d+/i;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function parseVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
  if (!match) throw new Error(`Expected semver X.Y.Z or X.Y.Z-beta.N, got ${version}`);
  return {
    core: `${match[1]}.${match[2]}.${match[3]}`,
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

function bumpStable(version) {
  const parsed = parseVersion(version);
  return parsed.prerelease
    ? parsed.core
    : `${parsed.core.split(".").slice(0, 2).join(".")}.${parsed.patch + 1}`;
}

function bumpBeta(version) {
  const parsed = parseVersion(version);
  if (parsed.prerelease) {
    const beta = /^beta\.(\d+)$/.exec(parsed.prerelease);
    if (!beta) throw new Error(`Expected a beta.N prerelease, got ${version}`);
    return `${parsed.core}-beta.${Number(beta[1]) + 1}`;
  }
  return `${parsed.core.split(".").slice(0, 2).join(".")}.${parsed.patch + 1}-beta.1`;
}

function latestVersionTag() {
  try {
    const output = execSync("git tag --merged HEAD -l 'v*' --sort=-version:refname", {
      encoding: "utf8",
    }).trim();
    const tags = output
      .split("\n")
      .filter((tag) => /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag));
    return tags[0] ?? null;
  } catch {
    return null;
  }
}

function commitsSinceTag(tag) {
  const range = tag ? `${tag}..HEAD` : "HEAD";
  try {
    const output = execSync(`git log ${range} --pretty=format:%s --no-merges`, {
      encoding: "utf8",
    }).trim();
    if (!output) return [];
    return output
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !RELEASE_COMMIT_RE.test(line));
  } catch {
    return [];
  }
}

function firstBodyLine(body) {
  if (!body?.trim()) return "";
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("<!--")) continue;
    return trimmed;
  }
  return "";
}

function formatBullet(commit) {
  return `- ${commit}`;
}

function buildChangelogBody({ prTitle, prBodyLine, commits }) {
  const bullets = [];
  const seen = new Set();

  const add = (line) => {
    const normalized = line.trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    bullets.push(formatBullet(normalized));
  };

  if (prTitle) {
    add(`**Release** — ${prTitle}`);
  }
  if (prBodyLine && prBodyLine !== prTitle) {
    add(prBodyLine);
  }

  for (const commit of commits) {
    if (commit === prTitle || commit === prBodyLine) continue;
    add(commit);
  }

  if (bullets.length === 0) {
    bullets.push("- **Release** — maintenance update");
  }

  return bullets.join("\n");
}

function prependChangelog(version, body, channel) {
  const today = new Date().toISOString().slice(0, 10);
  const betaNote = channel === "beta"
    ? "> **Beta release.** Optional prerelease build.\n\n"
    : "";
  const section = `## ${version} — ${today}\n\n${betaNote}### Changes\n\n${body}\n\n`;
  const changelogPath = path.join(process.cwd(), "CHANGELOG.md");
  const markdown = fs.readFileSync(changelogPath, "utf8");
  const marker = "# Changelog";
  const markerIndex = markdown.indexOf(marker);
  if (markerIndex === -1) {
    throw new Error("CHANGELOG.md is missing '# Changelog' header");
  }

  const afterHeader = markdown.indexOf("\n", markerIndex);
  const insertAt = afterHeader === -1 ? markdown.length : afterHeader + 1;
  const updated = `${markdown.slice(0, insertAt)}\n${section}${markdown.slice(insertAt).replace(/^\n+/, "")}`;
  fs.writeFileSync(changelogPath, updated);
}

function setVersion(version) {
  for (const relativePath of PACKAGE_JSON_PATHS) {
    const filePath = path.join(process.cwd(), relativePath);
    const pkg = readJson(filePath);
    pkg.version = version;
    writeJson(filePath, pkg);
  }
}

function writeGithubOutput(version) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  fs.appendFileSync(outputPath, `version=${version}\n`);
  fs.appendFileSync(outputPath, `tag=v${version}\n`);
}

const channel = process.env.RELEASE_CHANNEL === "beta" ? "beta" : "stable";
const prTitle = process.env.PR_TITLE?.trim() ?? "";
const prBodyLine = firstBodyLine(process.env.PR_BODY ?? "");
const currentVersion = readJson(path.join(process.cwd(), "package.json")).version;
const nextVersion = channel === "beta"
  ? bumpBeta(currentVersion)
  : bumpStable(currentVersion);
const tag = latestVersionTag();
const commits = commitsSinceTag(tag);

prependChangelog(
  nextVersion,
  buildChangelogBody({ prTitle, prBodyLine, commits }),
  channel,
);
setVersion(nextVersion);

execSync(`node scripts/extract-changelog.mjs v${nextVersion}`, { stdio: "inherit" });

writeGithubOutput(nextVersion);
console.log(`Prepared release ${currentVersion} -> ${nextVersion} (since ${tag ?? "root"})`);
