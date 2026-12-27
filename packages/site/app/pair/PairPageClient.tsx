"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  MAX_PAIR_HOST_CHARS,
  MAX_PAIR_PASSWORD_CHARS,
  MAX_PAIR_PORT_CHARS,
  createConfirmationCode,
  createPhoneSession,
  formatConfirmationCode,
  openPairResult,
  parsePairingFragment,
  sealPairHello,
  sealPairRequest,
  validateHttpsServerAddress,
  type PairingInvite,
  type PairResultEnvelope,
  type PhonePairingSession,
} from "@/lib/pairing-crypto";
import styles from "./pair.module.css";

type Phase = "checking" | "invalid" | "form" | "sending" | "waiting" | "success";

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
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [password, setPassword] = useState("");
  const [confirmationCode, setConfirmationCode] = useState("");
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const sessionRef = useRef<PhonePairingSession | null>(null);
  const sessionPromiseRef = useRef<Promise<PhonePairingSession | null> | null>(null);
  const helloPromiseRef = useRef<Promise<void> | null>(null);
  const queuedHelloCodeRef = useRef("");

  useEffect(() => {
    const parsed = parsePairingFragment(window.location.hash);
    if (!parsed) {
      setPhase("invalid");
      return;
    }
    let active = true;
    setInvite(parsed);
    setPhase("form");
    const code = createConfirmationCode();
    setConfirmationCode(code);
    // Keep the bearer pairing secret out of the address bar after this page has read it.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);

    // Announce the encrypted comparison code immediately so the TV can display it
    // before the person finishes entering server details.
    sessionPromiseRef.current = createPhoneSession(parsed)
      .then((session) => {
        if (!active) return null;
        sessionRef.current = session;
        void announceConfirmation(session, code).catch(() => undefined);
        return session;
      })
      .catch(() => null);

    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, []);

  const fullHttpsUrl = /^https:\/\//i.test(host.trim());
  const busy = phase === "sending" || phase === "waiting";

  function announceConfirmation(session: PhonePairingSession, code: string): Promise<void> {
    if (helloPromiseRef.current) return helloPromiseRef.current;
    const promise = (async () => {
      const envelope = await sealPairHello(session, code);
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const response = await fetch(`/api/pair/${encodeURIComponent(session.invite.id)}/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(envelope),
          cache: "no-store",
        });
        const body = (await response.json().catch(() => null)) as unknown;
        if (response.ok) {
          queuedHelloCodeRef.current = code;
          return;
        }
        if (response.status === 409) {
          // Our same announcement may already be waiting for the TV. A newer code
          // waits for the old single-use slot to clear instead of being dropped.
          if (queuedHelloCodeRef.current === code) return;
          await new Promise((resolve) => window.setTimeout(resolve, 300));
          continue;
        }
        const message = isRecord(body) && typeof body.error === "string" ? body.error : "";
        throw new Error(message || "Could not announce the confirmation code to your TV.");
      }
      throw new Error("Timed out sending the confirmation code to your TV. Please try again.");
    })();
    helloPromiseRef.current = promise;
    void promise.catch(() => {
      if (helloPromiseRef.current === promise) helloPromiseRef.current = null;
    });
    return promise;
  }

  function rotateConfirmationCode(session: PhonePairingSession) {
    const nextCode = createConfirmationCode();
    setConfirmationCode(nextCode);
    helloPromiseRef.current = null;
    queuedHelloCodeRef.current = "";
    void announceConfirmation(session, nextCode).catch(() => undefined);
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
      if (!confirmationCode) throw new Error("The confirmation code is still being prepared. Please try again.");
      const session = sessionRef.current ?? (await sessionPromiseRef.current);
      if (!session) throw new Error("This secure pairing session could not be started. Scan a fresh QR code and try again.");
      sessionRef.current = session;
      await announceConfirmation(session, confirmationCode);
      const envelope = await sealPairRequest(session, {
        kind: "pair",
        host: address.host,
        port: address.port,
        password,
        confirmationCode,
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
        // The TV normally consumes the hello message within two seconds. Wait for that
        // single-use slot to clear before posting the encrypted server details.
        if (response.status !== 409) break;
        await abortableDelay(300, controller.signal);
      }
      if (!response) throw new Error("Could not send the pairing request. Please try again.");

      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) {
        const message = isRecord(body) && typeof body.error === "string" ? body.error : "";
        throw new Error(message || "Could not send the pairing request. Scan the current QR code on your TV and try again.");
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
          throw new Error("The TV’s response could not be verified. Scan a fresh QR code and try again.");
        }
        const result = await openPairResult(session, resultBody as unknown as PairResultEnvelope);
        if (!result) {
          throw new Error("The TV’s response could not be verified. Scan a fresh QR code and try again.");
        }
        if (result.ok) {
          setPhase("success");
          return;
        }
        setError(result.error || "The TV could not connect to that server. Check the details and try again.");
        setPhase("form");
        rotateConfirmationCode(session);
        return;
      }

      throw new Error("Timed out waiting for your TV. Make sure MEDIA! is still showing the QR code, then try again.");
    } catch (submitError) {
      if (controller.signal.aborted || (submitError instanceof DOMException && submitError.name === "AbortError")) return;
      setError(friendlyError(submitError));
      setPhase("form");
      if (sessionRef.current) rotateConfirmationCode(sessionRef.current);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.glow} aria-hidden="true" />
      <section className={styles.card} aria-labelledby="pair-heading">
        <div className={styles.brandRow}>
          <span className={styles.brand}>MEDIA<span>!</span></span>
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

        {phase === "invalid" ? (
          <div className={styles.messageState}>
            <p className={styles.eyebrow}>Pairing link needed</p>
            <h1 id="pair-heading">Scan the QR code on your TV</h1>
            <p className={styles.lead}>This page needs the fresh code shown by MEDIA! on your Android TV. Open the app on your TV, then scan its QR code with your phone’s camera.</p>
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

        {phase !== "checking" && phase !== "invalid" && phase !== "success" ? (
          <>
            <p className={styles.eyebrow}>Quick setup</p>
            <h1 id="pair-heading">Connect your Android TV</h1>
            <p className={styles.lead}>Enter your MEDIA! server details once. This phone encrypts them for the TV that showed the QR code.</p>

            {confirmationCode ? (
              <div className={styles.confirmationCard} role="status" aria-live="polite">
                <p className={styles.confirmationLabel}>{phase === "waiting" ? "Verify your TV" : "Your pairing code"}</p>
                <p className={styles.confirmationHelp}>
                  {phase === "waiting"
                    ? "MEDIA! on your TV should now show this code:"
                    : "Your TV will show this code when you open this page:"}
                </p>
                <p className={styles.confirmationCode} aria-label={`Confirmation code ${formatConfirmationCode(confirmationCode)}`}>
                  {formatConfirmationCode(confirmationCode)}
                </p>
                <p className={styles.confirmationHelp}>
                  {phase === "waiting"
                    ? <>Only choose <strong>Confirm &amp; connect</strong> on the TV if the codes match.</>
                    : "Enter your server details below. On the TV, confirm only if it shows this same code."}
                </p>
              </div>
            ) : null}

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
                  disabled={busy}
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
                    disabled={busy}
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
                  disabled={busy}
                />
              </label>

              <div className={styles.error} role="alert" aria-live="assertive">{error}</div>

              <button className={styles.submit} type="submit" disabled={busy}>
                {phase === "sending" ? "Encrypting…" : phase === "waiting" ? "Waiting for your TV…" : "Connect TV"}
                {busy ? <span className={styles.buttonSpinner} aria-hidden="true" /> : null}
              </button>
            </form>


            <div className={styles.privacyNote}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 2.9 8.3 7 10 4.1-1.7 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4" /></svg>
              <p>End-to-end encrypted. projectmedia.app relays only ciphertext, cannot read your password, and deletes each message after delivery.</p>
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
