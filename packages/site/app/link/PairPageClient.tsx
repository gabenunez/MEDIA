"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/brand-logo";
import {
  MAX_PAIR_HOST_CHARS,
  MAX_PAIR_PASSWORD_CHARS,
  MAX_PAIR_PORT_CHARS,
  PAIRING_CODE_LENGTH,
  createPhoneSession,
  formatPairingCode,
  normalizePairingCode,
  openPairResult,
  parsePairingFragment,
  parsePairingLookup,
  sealPairRequest,
  validateHttpsServerAddress,
  type PairingInvite,
  type PairResultEnvelope,
} from "@/lib/pairing-crypto";
import styles from "./link.module.css";

type Phase = "checking" | "code" | "resolving" | "form" | "sending" | "waiting" | "success";

const POLL_INTERVAL_MS = 1500;
const WAIT_TIMEOUT_MS = 120_000;

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function friendlyError(error: unknown): string {
  if (error instanceof DOMException && error.name === "AbortError") return "";
  if (error instanceof Error && error.message) return error.message;
  return "Could not send the pairing request. Check your connection and try again.";
}

export function PairPageClient() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [invite, setInvite] = useState<PairingInvite | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const parsed = parsePairingFragment(window.location.hash);
    setInvite(parsed);
    setPhase(parsed ? "form" : "code");
    if (parsed) {
      // Keep the bearer pairing secret out of the address bar after this page has read it.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    return () => abortRef.current?.abort();
  }, []);

  const fullHttpsUrl = /^https:\/\//i.test(host.trim());
  const busy = phase === "sending" || phase === "waiting";
  const resolving = phase === "resolving";
  const confirmationCode = invite?.pairingCode ?? "";
  const formattedConfirmationCode = formatPairingCode(confirmationCode);
  const confirmationCharacters = Array.from({ length: PAIRING_CODE_LENGTH }, (_, index) => confirmationCode[index] ?? "");
  const compactCard = phase === "checking" || phase === "success";

  async function handleCodeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (resolving || busy) return;
    const code = normalizePairingCode(manualCode);
    if (!code) {
      setError(`Enter the ${PAIRING_CODE_LENGTH}-character code shown on your TV.`);
      return;
    }

    setError("");
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("resolving");

    try {
      let response: Response;
      try {
        response = await fetch(`/api/pair/code/${encodeURIComponent(code)}/`, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });
      } catch (networkError) {
        if (controller.signal.aborted) throw networkError;
        throw new Error("Could not reach the pairing service. Check your connection and try again.");
      }
      if (response.status === 404) {
        throw new Error("That code is not active. Check the code shown on your TV and try again.");
      }
      if (!response.ok) {
        throw new Error("Could not look up that code. Check your connection and try again.");
      }
      const body = (await response.json().catch(() => null)) as unknown;
      const resolved = parsePairingLookup(body, code);
      if (!resolved) throw new Error("That code could not be verified. Check the code shown on your TV and try again.");
      setManualCode(code);
      setInvite(resolved);
      setPhase("form");
    } catch (lookupError) {
      if (controller.signal.aborted || (lookupError instanceof DOMException && lookupError.name === "AbortError")) return;
      setError(friendlyError(lookupError));
      setPhase("code");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invite || busy) return;
    setError("");

    const address = validateHttpsServerAddress(host, fullHttpsUrl ? "" : port);
    if (!address.ok) {
      setError(address.error);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("sending");

    try {
      const session = await createPhoneSession(invite);
      const envelope = await sealPairRequest(session, {
        kind: "pair",
        host: address.host,
        port: address.port,
        password,
        confirmationCode: invite.pairingCode,
      });

      let response: Response | null = null;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        try {
          response = await fetch(`/api/pair/${encodeURIComponent(invite.id)}/`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(envelope),
            cache: "no-store",
            signal: controller.signal,
          });
        } catch (networkError) {
          if (controller.signal.aborted) throw networkError;
          throw new Error("Could not reach the secure pairing service. Check your connection and try again.");
        }
        // Retry if the TV has not finished consuming an earlier single-use message.
        if (response.status !== 409) break;
        await abortableDelay(300, controller.signal);
      }
      if (!response) throw new Error("Could not send the pairing request. Please try again.");

      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) {
        const message = isRecord(body) && typeof body.error === "string" ? body.error : "";
        throw new Error(message || "Could not send the pairing request. Enter the current code shown on your TV and try again.");
      }

      setPhase("waiting");
      const deadline = Date.now() + WAIT_TIMEOUT_MS;

      while (Date.now() < deadline) {
        await abortableDelay(POLL_INTERVAL_MS, controller.signal);
        let resultResponse: Response;
        try {
          resultResponse = await fetch(`/api/pair/${encodeURIComponent(invite.id)}/result/`, {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          });
        } catch (networkError) {
          if (controller.signal.aborted) throw networkError;
          continue;
        }
        if (resultResponse.status === 404) continue;
        if (!resultResponse.ok) continue;

        const resultBody = (await resultResponse.json().catch(() => null)) as unknown;
        if (
          !isRecord(resultBody) ||
          resultBody.v !== 1 ||
          typeof resultBody.iv !== "string" ||
          typeof resultBody.ciphertext !== "string"
        ) {
          throw new Error("The TV’s response could not be verified. Use the current code shown on your TV and try again.");
        }
        const result = await openPairResult(session, resultBody as unknown as PairResultEnvelope);
        if (!result) {
          throw new Error("The TV’s response could not be verified. Use the current code shown on your TV and try again.");
        }
        if (result.ok) {
          setPhase("success");
          return;
        }
        setError(result.error || "The TV could not connect to that server. Check the details and try again.");
        setPhase("form");
        return;
      }

      throw new Error("Timed out waiting for your TV. Make sure MEDIA! is still showing the pairing code, then try again.");
    } catch (submitError) {
      if (controller.signal.aborted || (submitError instanceof DOMException && submitError.name === "AbortError")) return;
      setError(friendlyError(submitError));
      setPhase("form");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  return (
    <div className={`${styles.page} pairing-page`}>
      <div className={styles.glow} aria-hidden="true" />
      <section className={`${styles.card}${compactCard ? ` ${styles.cardCompact}` : ""}`} aria-labelledby="pair-heading">
        <div className={styles.brandRow}>
          <BrandLogo alt="MEDIA!" className={styles.brand} priority />
          <span className={styles.secureBadge}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3m-9 0h8a2 2 0 0 1 2 2v7H6v-7a2 2 0 0 1 2-2Z" /></svg>
            Encrypted pairing
          </span>
        </div>

        {phase === "checking" ? (
          <div className={styles.centerState} role="status">
            <span className={styles.spinner} aria-hidden="true" />
            <p>Checking your pairing code…</p>
          </div>
        ) : null}

        {phase === "success" ? (
          <div className={styles.successState} role="status">
            <div className={styles.successIcon} aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="m5 12.5 4.2 4.2L19 7" /></svg>
            </div>
            <p className={styles.eyebrow}>Ready to watch</p>
            <h1 id="pair-heading">TV connected</h1>
            <p className={styles.lead}>Your TV is signed in and ready. You can close this page and start watching.</p>
          </div>
        ) : null}

        {phase !== "checking" && phase !== "success" ? (
          <div className={styles.formLayout}>
            <div className={styles.intro}>
              <p className={styles.eyebrow}>Quick setup</p>
              <h1 id="pair-heading">Connect your Android TV</h1>
              <p className={styles.lead}>{invite
                ? "Enter your MEDIA! server details once. They are encrypted for the TV showing this code."
                : "Enter the four-character code shown on your TV. You can scan the QR code instead."}</p>

              {invite ? (
                <div className={styles.confirmationCard} role="status" aria-live="polite">
                  <p className={styles.confirmationLabel}>{phase === "waiting" ? "Linking your TV" : "Pairing code"}</p>
                  <p className={styles.confirmationHelp}>
                    {phase === "waiting"
                      ? "The code matched. MEDIA! on your TV is continuing automatically:"
                      : "This code is shown on your TV:"}
                  </p>
                  <div
                    className={styles.confirmationInputs}
                    role="group"
                    aria-label={`Pairing code ${formattedConfirmationCode}`}
                  >
                    {confirmationCharacters.map((character, index) => (
                      <input
                        key={index}
                        className={styles.confirmationInput}
                        type="text"
                        value={character}
                        placeholder="-"
                        readOnly
                        tabIndex={-1}
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={`Pairing code character ${index + 1}`}
                      />
                    ))}
                  </div>
                  <p className={styles.confirmationHelp}>
                    {phase === "waiting"
                      ? "Keep MEDIA! open on the TV. No buttons need to be pressed on the TV."
                      : "Enter your server details below. Matching this code links the TV automatically."}
                  </p>
                </div>
              ) : null}
            </div>

            <div className={styles.action}>
              {invite ? (
                <form className={styles.form} onSubmit={handleSubmit} noValidate>
                  <label className={styles.field}>
                    <span>Server address</span>
                    <input
                      name="host"
                      type="url"
                      inputMode="url"
                      autoComplete="url"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="https://media.example.com/media-app"
                      maxLength={MAX_PAIR_HOST_CHARS}
                      value={host}
                      onChange={(event) => {
                        const next = event.target.value;
                        setHost(next);
                        if (/^https:\/\//i.test(next.trim())) setPort("");
                      }}
                      disabled={busy || !invite}
                      required
                    />
                  </label>

                  {!fullHttpsUrl ? (
                    <label className={styles.field}>
                      <span>Port <small>optional</small></span>
                      <input
                        name="port"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="443"
                        maxLength={MAX_PAIR_PORT_CHARS}
                        value={port}
                        onChange={(event) => setPort(event.target.value.replace(/\D/g, ""))}
                        disabled={busy || !invite}
                      />
                    </label>
                  ) : null}

                  <label className={styles.field}>
                    <span>Server password <small>if required</small></span>
                    <input
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      placeholder="Enter your MEDIA! password"
                      maxLength={MAX_PAIR_PASSWORD_CHARS}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      disabled={busy || !invite}
                    />
                  </label>

                  <div className={styles.error} role="alert" aria-live="assertive">{error}</div>

                  <button className={styles.submit} type="submit" disabled={busy || !invite}>
                    {phase === "sending" ? "Encrypting…" : phase === "waiting" ? "Waiting for your TV…" : "Connect TV"}
                    {busy ? <span className={styles.buttonSpinner} aria-hidden="true" /> : null}
                  </button>
                </form>
              ) : (
                <form className={styles.form} onSubmit={handleCodeSubmit} noValidate>
                  <label className={styles.field}>
                    <span>Pairing code</span>
                    <input
                      className={styles.codeInput}
                      name="pairingCode"
                      type="text"
                      inputMode="text"
                      autoComplete="one-time-code"
                      autoCapitalize="characters"
                      spellCheck={false}
                      placeholder="ABCD"
                      maxLength={PAIRING_CODE_LENGTH}
                      value={manualCode}
                      onChange={(event) => setManualCode(event.target.value.toUpperCase())}
                      disabled={resolving}
                      required
                    />
                  </label>

                  <div className={styles.error} role="alert" aria-live="assertive">{error}</div>

                  <button className={styles.submit} type="submit" disabled={resolving}>
                    {resolving ? "Finding your TV…" : "Continue"}
                    {resolving ? <span className={styles.buttonSpinner} aria-hidden="true" /> : null}
                  </button>
                </form>
              )}

              <div className={styles.privacyNote}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 2.9 8.3 7 10 4.1-1.7 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4" /></svg>
                <p>End-to-end encrypted. projectmedia.app cannot read your password and removes pairing data after delivery.</p>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
