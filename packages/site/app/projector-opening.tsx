"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./home.module.css";

const duration = 4800;
const motes = [
  [6, 29], [10, 41], [14, 34], [17, 49], [21, 57],
  [80, 39], [84, 29], [87, 47], [91, 25], [95, 18],
] as const;

let openingShown = false;

type Point = { x: number; y: number };
type Target = Point & { width: number };
type Layout = { width: number; height: number; folders: Target; movie: Target };

function lerp(from: number, to: number, amount: number) {
  return from + (to - from) * amount;
}

function ease(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function move(from: Point, to: Point, amount: number): Point {
  return { x: lerp(from.x, to.x, amount), y: lerp(from.y, to.y, amount) };
}

function aimBeam(path: SVGPathElement, thread: SVGPathElement, gradient: SVGLinearGradientElement, source: Point, target: Point, spread: number) {
  const distance = Math.hypot(target.x - source.x, target.y - source.y) || 1;
  const dx = (target.x - source.x) / distance;
  const dy = (target.y - source.y) / distance;
  const x = target.x + dx * spread * 0.6;
  const y = target.y + dy * spread * 0.6;

  path.setAttribute("d", `M${source.x - dy * 12},${source.y + dx * 12} L${source.x + dy * 12},${source.y - dx * 12} L${x + dy * spread},${y - dx * spread} L${x - dy * spread},${y + dx * spread}Z`);
  thread.setAttribute("d", `M${source.x},${source.y} L${x},${y}`);
  gradient.setAttribute("x1", String(source.x));
  gradient.setAttribute("y1", String(source.y));
  gradient.setAttribute("x2", String(x));
  gradient.setAttribute("y2", String(y));
}

export function ProjectorOpening({ hero, children }: { hero: ReactNode; children: ReactNode }) {
  const openingRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const raysRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const opening = openingRef.current;
    const section = heroRef.current;
    const rays = raysRef.current;
    const folders = section?.querySelector<HTMLElement>('[data-spotlight="folders"]');
    const movie = section?.querySelector<HTMLElement>('[data-spotlight="movie-night"]');
    const beams = rays?.querySelectorAll<SVGPathElement>("[data-beam]");
    const threads = rays?.querySelectorAll<SVGPathElement>("[data-thread]");
    const gradients = rays?.querySelectorAll<SVGLinearGradientElement>("linearGradient");
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (
      !opening || !section || !rays || !folders || !movie ||
      beams?.length !== 2 || threads?.length !== 2 || gradients?.length !== 2 ||
      preference.matches || openingShown
    ) return;

    let layout: Layout;
    let frame = 0;
    let started = 0;
    let finished = false;

    const measure = () => {
      const stage = section.getBoundingClientRect();
      const target = (word: HTMLElement): Target => {
        const box = word.getBoundingClientRect();
        return { x: box.left - stage.left + box.width / 2, y: box.top - stage.top + box.height / 2, width: box.width };
      };
      layout = { width: stage.width, height: stage.height, folders: target(folders), movie: target(movie) };
      rays.setAttribute("viewBox", `0 0 ${stage.width} ${stage.height}`);
    };

    const draw = (elapsed: number) => {
      const { width, height, folders: first, movie: second } = layout;
      const arrive = ease(elapsed / 470);
      const sweep = ease((elapsed - 1120) / 850);
      const reveal = ease((elapsed - 2480) / (duration - 2480));
      const engage = ease(elapsed / 150);
      const target = move(move({ x: first.x + width * 0.038, y: first.y - height * 0.028 }, first, arrive), second, sweep);
      const center = move(target, { x: width * 0.5, y: height * 0.46 }, reveal);
      const left = { x: -20, y: height * lerp(0.22, 0.29, sweep) };
      const right = { x: width + 20, y: height * lerp(0.12, 0.04, sweep) };

      aimBeam(beams[0], threads[0], gradients[0], left, move(target, { x: width * 0.33, y: height * 0.5 }, reveal), height * lerp(0.133, 0.18, reveal));
      aimBeam(beams[1], threads[1], gradients[1], right, move(target, { x: width * 0.67, y: height * 0.34 }, reveal), height * lerp(0.13, 0.19, reveal));

      // An opaque fallback hero can paint before hydration. Ease into the first cue instead of dimming it abruptly.
      const spotlight = engage * (1 - reveal);
      const dim = (amount: number) => 1 - spotlight * amount;
      const set = (name: string, value: number | string) => opening.style.setProperty(`--opening-${name}`, String(value));
      set("x", `${center.x}px`);
      set("y", `${center.y}px`);
      set("rx", `${lerp(Math.max(71, lerp(first.width, second.width, sweep) * 0.65), width * 0.61, reveal)}px`);
      set("ry", `${height * lerp(0.23, 0.84, reveal)}px`);
      set("halo", spotlight * 0.88);
      set("iris", spotlight * 0.84);
      set("folders", dim(lerp(lerp(0.08, 0, arrive), 0.3, sweep)));
      set("movie", dim(0.36 * (1 - sweep)));
      set("surround", dim(0.34));
      set("folder-bloom", spotlight * (1 - sweep) * lerp(0.26, 0.43, arrive));
      set("movie-bloom", spotlight * sweep * 0.48);
      set("actions", dim(0.26));
      set("copy-filter", `blur(${spotlight * 0.85}px)`);
      set("steps", dim(0.45));
      set("steps-filter", `blur(${spotlight * 2.2}px)`);
      set("drift", `${lerp(4, -3, elapsed / duration)}px`);
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      openingShown = true;
      if (started) draw(duration);
      dispose();
    };

    const tick = (now: number) => {
      const elapsed = now - started;
      if (elapsed >= duration) {
        finish();
        return;
      }
      draw(elapsed);
      frame = requestAnimationFrame(tick);
    };

    const resize = new ResizeObserver(measure);
    const intersection = new IntersectionObserver(([entry]) => {
      if (started) {
        if (!entry.isIntersecting) finish();
        return;
      }
      if (entry.intersectionRatio < 0.36) return;
      if (document.hidden || performance.now() > 2000) {
        finish();
        return;
      }

      openingShown = true;
      measure();
      resize.observe(section);
      resize.observe(folders);
      resize.observe(movie);
      started = performance.now();
      draw(0);
      frame = requestAnimationFrame(tick);
    }, { threshold: [0, 0.36] });

    const stopWhenHidden = () => { if (document.hidden) finish(); };
    const stopWithReducedMotion = () => { if (preference.matches) finish(); };
    const dispose = () => {
      cancelAnimationFrame(frame);
      intersection.disconnect();
      resize.disconnect();
      opening.removeAttribute("style");
      document.removeEventListener("pointerdown", finish, true);
      document.removeEventListener("focusin", finish);
      document.removeEventListener("visibilitychange", stopWhenHidden);
      preference.removeEventListener("change", stopWithReducedMotion);
    };
    intersection.observe(section);
    document.addEventListener("pointerdown", finish, { capture: true, passive: true });
    document.addEventListener("focusin", finish);
    document.addEventListener("visibilitychange", stopWhenHidden);
    preference.addEventListener("change", stopWithReducedMotion);
    return dispose;
  }, []);

  return (
    <div ref={openingRef}>
      <section ref={heroRef} className={styles.hero} aria-labelledby="home-title">
        <div className={styles.projector} aria-hidden="true">
          <svg ref={raysRef} className={styles.beamArt} viewBox="0 0 1024 390" preserveAspectRatio="none">
            <defs>
              <linearGradient id="home-beam-teal" gradientUnits="userSpaceOnUse" x1="0" y1="86" x2="385" y2="262">
                <stop stopColor="#8dffe7" stopOpacity=".86" />
                <stop offset=".52" stopColor="#54d1e0" stopOpacity=".53" />
                <stop offset="1" stopColor="#4caaff" stopOpacity=".03" />
              </linearGradient>
              <linearGradient id="home-beam-blue" gradientUnits="userSpaceOnUse" x1="1024" y1="16" x2="747" y2="195">
                <stop stopColor="#aebaff" stopOpacity=".83" />
                <stop offset=".51" stopColor="#829cff" stopOpacity=".56" />
                <stop offset="1" stopColor="#5464b6" stopOpacity=".03" />
              </linearGradient>
              <filter id="home-beam-feather" x="-.15" y="-.25" width="1.3" height="1.5">
                <feGaussianBlur stdDeviation="9" />
              </filter>
            </defs>
            <g filter="url(#home-beam-feather)">
              <path data-beam fill="url(#home-beam-teal)" d="M-24 70 -24 109 380 275 411 171Z" />
              <path data-beam fill="url(#home-beam-blue)" d="M1048 -6 1048 44 752 215 691 102Z" />
            </g>
            <path data-thread stroke="#aaf6f4" d="M-24 89 385 222" />
            <path data-thread stroke="#afbcff" d="M1048 19 712 159" />
          </svg>
          <div className={styles.motes}>
            {motes.map(([x, y]) => (
              <span key={x} className={styles.mote} style={{ left: `${x}%`, top: `${y}%` }} />
            ))}
          </div>
          <div className={styles.beamHalo} />
          <div className={styles.beamIris} />
        </div>
        {hero}
      </section>
      <div className="container">{children}</div>
    </div>
  );
}
