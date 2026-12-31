import {
  LogController,
  type FastifyReply,
  type FastifyRequest,
} from "fastify";

export class RequestLogController extends LogController {
  private readonly errorLogged = new WeakSet<object>();

  override incomingRequest(): void {}

  override requestCompleted(
    error: Error | null | undefined,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void {
    if (this.errorLogged.has(reply)) {
      this.errorLogged.delete(reply);
      return;
    }
    const statusCode = reply.statusCode;
    if (!error && statusCode < 400) return;
    const fields = {
      req: request,
      statusCode,
      responseTime: reply.elapsedTime,
    };
    if (error) {
      reply.log.error({ ...fields, err: error }, "request failed");
    } else if (statusCode >= 500) {
      reply.log.error(fields, "request failed");
    } else {
      reply.log.warn(fields, "request failed");
    }
  }

  override defaultErrorLog(
    error: Error,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void {
    const statusCode = reply.statusCode;
    if (statusCode < 400) return;
    this.errorLogged.add(reply);
    if (statusCode >= 500) {
      reply.log.error({ req: request, statusCode, err: error }, error.message);
      return;
    }
    reply.log.warn(
      {
        req: request,
        statusCode,
        code: (error as NodeJS.ErrnoException).code,
        message: error.message,
      },
      "request failed",
    );
  }

  override routeNotFound(): void {}

  override streamError(
    error: Error,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void {
    if ((error as NodeJS.ErrnoException).code === "ERR_STREAM_PREMATURE_CLOSE") {
      return;
    }
    reply.log.warn({ req: request, statusCode: reply.statusCode, err: error }, "response stream failed");
  }
}
