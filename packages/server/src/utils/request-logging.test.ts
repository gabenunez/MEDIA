import { Writable } from "node:stream";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { RequestLogController } from "./request-logging.js";

function createApp() {
  const lines: Array<Record<string, unknown>> = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      for (const line of String(chunk).split("\n")) {
        if (!line.trim()) continue;
        lines.push(JSON.parse(line) as Record<string, unknown>);
      }
      callback();
    },
  });
  const app = Fastify({
    logger: { level: "info", stream },
    logController: new RequestLogController(),
  });
  app.get("/ok", async () => ({ ok: true }));
  app.get("/no-content", async (_request, reply) => reply.status(204).send());
  app.get("/forbidden", async (_request, reply) => reply.status(403).send({ error: "No" }));
  app.get("/missing", async (_request, reply) => reply.status(404).send({ error: "No" }));
  app.post("/json", async (request) => request.body);
  app.get("/boom", async () => {
    throw new Error("boom");
  });
  return { app, lines };
}

describe("RequestLogController", () => {
  it("suppresses successful requests and logs one failure entry", async () => {
    const { app, lines } = createApp();
    await app.inject({ method: "GET", url: "/ok" });
    await app.inject({ method: "GET", url: "/no-content" });
    expect(lines).toHaveLength(0);

    const forbidden = await app.inject({ method: "GET", url: "/forbidden" });
    expect(forbidden.statusCode).toBe(403);
    expect(lines).toMatchObject([
      {
        level: 40,
        statusCode: 403,
        msg: "request failed",
        req: { method: "GET", url: "/forbidden" },
      },
    ]);

    lines.length = 0;
    const missing = await app.inject({ method: "GET", url: "/missing" });
    expect(missing.statusCode).toBe(404);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 40, statusCode: 404, msg: "request failed" });
    await app.close();
  });

  it("logs parser errors once without a stack trace", async () => {
    const { app, lines } = createApp();
    const response = await app.inject({
      method: "POST",
      url: "/json",
      headers: { "content-type": "application/json" },
      payload: "",
    });
    expect(response.statusCode).toBe(400);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 40,
      statusCode: 400,
      code: "FST_ERR_CTP_EMPTY_JSON_BODY",
      msg: "request failed",
    });
    expect(lines[0]).not.toHaveProperty("err");
    await app.close();
  });

  it("logs server failures once with the error", async () => {
    const { app, lines } = createApp();
    const response = await app.inject({ method: "GET", url: "/boom" });
    expect(response.statusCode).toBe(500);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 50,
      statusCode: 500,
      msg: "boom",
      err: { message: "boom" },
      req: { method: "GET", url: "/boom" },
    });
    await app.close();
  });
});
