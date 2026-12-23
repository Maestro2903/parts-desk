// Forwards /api/* to the backend, so its address and shared secret stay on the server.
const API_URL = process.env.API_URL ?? "http://localhost:8000";
const PROXY_SECRET = process.env.PROXY_SECRET;

// A sleeping backend can take about a minute to wake.
export const maxDuration = 90;

async function forward(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const headers = new Headers();
  for (const name of ["content-type", "x-chat-session", "authorization"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Vercel sets x-real-ip itself and overwrites anything a visitor sends.
  headers.set("x-visitor-ip", request.headers.get("x-real-ip") ?? "unknown");
  if (PROXY_SECRET) headers.set("x-proxy-secret", PROXY_SECRET);

  try {
    const answer = await fetch(new URL(url.pathname + url.search, API_URL), {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(85_000),
    });
    return new Response(answer.body, {
      status: answer.status,
      headers: {
        "content-type": answer.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
  } catch {
    return Response.json(
      { detail: "The shop's server isn't answering. Try again in a minute." },
      { status: 502 },
    );
  }
}

export { forward as GET, forward as POST, forward as PUT };
