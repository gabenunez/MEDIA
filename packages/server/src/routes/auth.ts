import type { FastifyInstance, FastifyReply } from "fastify";
import type { AuthService } from "../services/auth.js";
import type { ConfigManager } from "../config.js";
import {
  LoginRateLimiter,
  loginClientKey,
  loginLockoutMessage,
} from "../services/login-rate-limit.js";

const MAX_PASSWORD_LENGTH = 1024;

function rejectLocked(reply: FastifyReply, retryAfterSeconds: number) {
  reply.header("Retry-After", String(retryAfterSeconds));
  return reply.status(429).send({ error: loginLockoutMessage(retryAfterSeconds) });
}

export async function authRoutes(
  app: FastifyInstance,
  auth: AuthService,
  configManager: ConfigManager,
  loginAttempts = new LoginRateLimiter(),
) {
  app.get("/api/auth/status", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const required = auth.isPasswordRequired();
    const publicPrefix = configManager.get().server.public_prefix ?? "";
    return {
      required,
      authenticated: auth.isAuthenticated(request),
      // Android TV uses this to persist a server URL that includes basePath.
      publicPrefix,
    };
  });

  app.post<{ Body: { password?: string; rememberTv?: boolean } }>(
    "/api/auth/login",
    async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      if (!auth.isPasswordRequired()) {
        return { success: true };
      }

      const client = loginClientKey(request.ip);
      const gate = loginAttempts.check(client);
      if (gate.blocked) {
        return rejectLocked(reply, gate.retryAfterSeconds);
      }

      const password = request.body?.password;
      const passwordOk =
        typeof password === "string" &&
        password.length > 0 &&
        password.length <= MAX_PASSWORD_LENGTH &&
        auth.verifyPassword(password);
      if (!passwordOk) {
        const failure = loginAttempts.recordFailure(client);
        if (failure.blocked) {
          return rejectLocked(reply, failure.retryAfterSeconds);
        }
        return reply.status(401).send({ error: "Invalid password" });
      }

      loginAttempts.recordSuccess(client);

      const rememberTv = request.body?.rememberTv === true;
      const token = auth.createSessionToken(rememberTv);
      reply.header("Cache-Control", "no-store");
      reply.header("Set-Cookie", auth.allSessionCookies(token, request.protocol === "https"));
      // Only native TV pairing needs the body token when HttpURLConnection drops
      // Set-Cookie. Browsers keep the session in the HttpOnly cookie.
      return rememberTv ? { success: true, token } : { success: true };
    },
  );

  app.post("/api/auth/tv-session", async (request, reply) => {
    if (!auth.isPasswordRequired()) return { success: true };
    const current = auth.getSessionToken(request);
    const token = current ? auth.rememberTvSession(current) : null;
    if (!token) return reply.status(401).send({ error: "Authentication required" });

    reply.header("Cache-Control", "no-store");
    reply.header("Set-Cookie", auth.allSessionCookies(token, request.protocol === "https"));
    return { success: true };
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const token = auth.getSessionToken(request);
    if (token) auth.revokeSession(token);
    reply.header("Set-Cookie", auth.clearAllSessionCookies());
    return { success: true };
  });

  app.put<{
    Body: { password?: string; currentPassword?: string; remove?: boolean };
  }>("/api/settings/password", async (request, reply) => {
    const required = auth.isPasswordRequired();
    const body = request.body ?? {};
    const password = typeof body.password === "string" ? body.password : "";
    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const remove = body.remove === true;

    if (required) {
      if (!auth.isAuthenticated(request)) {
        return reply.status(401).send({ error: "Authentication required" });
      }
      if (
        !currentPassword ||
        currentPassword.length > MAX_PASSWORD_LENGTH ||
        !auth.verifyPassword(currentPassword)
      ) {
        return reply.status(401).send({ error: "Current password is incorrect" });
      }
    }

    if (remove) {
      auth.clearPassword();
      reply.header("Set-Cookie", auth.clearAllSessionCookies());
      return { success: true, passwordConfigured: false };
    }

    if (!password.trim()) {
      return reply.status(400).send({ error: "Password is required" });
    }
    if (password.length < 8) {
      return reply.status(400).send({ error: "Password must be at least 8 characters" });
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return reply.status(400).send({ error: "Password is too long" });
    }

    auth.setPassword(password);
    const token = auth.createSessionToken();
    reply.header("Set-Cookie", auth.allSessionCookies(token, request.protocol === "https"));

    return { success: true, passwordConfigured: true };
  });
}
