interface Env {
  API_URL: string;
  PROXY_SECRET?: string;
}

export default {
  // Static files are served before this runs. Only /api/* reaches it.
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });

    const headers = new Headers();
    for (const name of ["content-type", "x-chat-session", "authorization"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    // Set here, never copied from the visitor, so they can't be faked.
    headers.set("x-visitor-ip", request.headers.get("cf-connecting-ip") ?? "unknown");
    if (env.PROXY_SECRET) headers.set("x-proxy-secret", env.PROXY_SECRET);

    try {
      const answer = await fetch(new URL(url.pathname + url.search, env.API_URL), {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
        redirect: "manual",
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
  },

  // Keeps the free Render server awake. /healthz never touches the database.
  async scheduled(_event, env): Promise<void> {
    const answer = await fetch(new URL("/healthz", env.API_URL), {
      signal: AbortSignal.timeout(90_000),
    });
    if (!answer.ok) throw new Error(`Health check failed with ${answer.status}`);
  },
} satisfies ExportedHandler<Env>;
