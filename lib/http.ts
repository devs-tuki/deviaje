import "server-only";
import { AgentError } from "./agent";
import { TukiError } from "./tuki";

/** Convierte cualquier error en una respuesta JSON con un mensaje para el vendedor. */
export function errorResponse(e: unknown): Response {
  if (e instanceof TukiError) {
    const status = e.status >= 500 ? 502 : e.status === 401 ? 503 : e.status;
    return Response.json({ error: e.message, code: e.code, retryable: e.retryable }, { status });
  }
  if (e instanceof AgentError) return Response.json({ error: e.message }, { status: e.status });
  console.error("unexpected", e);
  return Response.json({ error: "Algo salió mal. Probá de nuevo en un momento." }, { status: 500 });
}
