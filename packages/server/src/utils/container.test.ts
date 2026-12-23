import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getContainerMediaFolders, isContainerInstall } from "./container.js";

const dirs: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("isContainerInstall", () => {
  it("honors the official image marker and explicit overrides", () => {
    vi.stubEnv("MEDIA_CONTAINER", "1");
    expect(isContainerInstall()).toBe(true);

    vi.stubEnv("MEDIA_CONTAINER", "0");
    expect(isContainerInstall()).toBe(false);
  });
});

describe("getContainerMediaFolders", () => {
  it("lists readable media directories with friendly movie and TV labels", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-container-"));
    dirs.push(dir);
    const mediaRoot = path.join(dir, "media");
    const mntRoot = path.join(dir, "mnt");
    fs.mkdirSync(path.join(mediaRoot, "tv_shows"), { recursive: true });
    fs.mkdirSync(path.join(mediaRoot, "movies"), { recursive: true });
    fs.mkdirSync(path.join(mediaRoot, ".hidden"), { recursive: true });
    fs.mkdirSync(path.join(mntRoot, "Family_Videos"), { recursive: true });
    fs.writeFileSync(path.join(mediaRoot, "readme.txt"), "not a folder");

    expect(getContainerMediaFolders([mediaRoot, mntRoot], path.join(dir, "missing-mountinfo"))).toEqual([
      { label: "Movies", path: path.join(mediaRoot, "movies"), kind: "movies" },
      { label: "TV Shows", path: path.join(mediaRoot, "tv_shows"), kind: "tv" },
      { label: "Family Videos", path: path.join(mntRoot, "Family_Videos"), kind: "other" },
    ]);
  });

  it("offers custom Docker bind mounts while excluding app state volumes", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-container-mounts-"));
    dirs.push(dir);
    const library = path.join(dir, "library");
    const movies = path.join(dir, "drive-movies");
    fs.mkdirSync(library);
    fs.mkdirSync(movies);
    const mountInfo = path.join(dir, "mountinfo");
    fs.writeFileSync(mountInfo, [
      `100 1 0:1 / ${library} rw - ext4 /dev/sda1 rw`,
      `101 1 0:1 / ${movies} rw - ext4 /dev/sdb1 rw`,
      "102 1 0:1 / /data rw - ext4 /dev/sdc1 rw",
      "103 1 0:1 / /config rw - ext4 /dev/sdd1 rw",
      "104 1 0:1 / /etc/resolv.conf rw - ext4 /dev/sde1 rw",
    ].join("\n"));

    expect(getContainerMediaFolders([path.join(dir, "missing-media")], mountInfo, [])).toEqual([
      { label: "Movies", path: movies, kind: "movies" },
      { label: "Library", path: library, kind: "other" },
    ]);
  });

  it("ignores roots that do not exist inside the container", () => {
    expect(getContainerMediaFolders(["/definitely/missing/media-root"], "/missing-mountinfo")).toEqual([]);
  });
});
