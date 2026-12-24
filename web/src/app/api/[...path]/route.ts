import { cookies } from "next/headers";
import { API_URL, backendHeaders, STAFF_COOKIE } from "@/lib/backend";

// A sleeping backend can take about a minute to wake.
export const maxDuration = 90;

// Forwards /api/* to the backend, so its address and shared secret stay on the server.
async function forward(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const headers = new Headers(backendHeaders(request));
  for (const name of ["content-type", "x-chat-session", "authorization"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  let fromCookie = false;
  if (url.pathname.startsWith("/api/staff/") && !headers.has("authorization")) {
    const password = (await cookies()).get(STAFF_COOKIE)?.value;
    if (password) {
      headers.set("authorization", `Bearer ${password}`);
      fromCookie = true;
    }
  }

  try {
    const answer = await fetch(new URL(url.pathname + url.search, API_URL), {
      method: request.method,
      headers,
      body: ["GET", "DELETE"].includes(request.method) ? undefined : await request.arrayBuffer(),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(85_000),
    });
    // An old password must not lock someone out of their own orders.
    if (fromCookie && answer.status === 401) {
      (await cookies()).set(STAFF_COOKIE, "", { path: "/api", maxAge: 0 });
    }
    return new Response(answer.body, {
      status: answer.status,
      headers: {
        "content-type": answer.headers.get("content-type") ?? "application/json",
        // Photos are named by their content, so they can be kept. Nothing else can.
        "cache-control":
          (answer.headers.get("content-type")?.startsWith("image/") &&
            answer.headers.get("cache-control")) ||
          "no-store",
      },
    });
  } catch {
    return Response.json(
      { detail: "The shop's server isn't answering. Try again in a minute." },
      { status: 502 },
    );
  }
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };
