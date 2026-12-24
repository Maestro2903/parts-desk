import { cookies } from "next/headers";
import { API_URL, backendHeaders } from "@/lib/backend";
import { STAFF_COOKIE } from "@/lib/site";

// A sleeping backend can take about a minute to wake.
export const maxDuration = 90;

// Forwards /api/* to the backend, so its address and shared secret stay on the server.
async function forward(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const headers = new Headers(backendHeaders(request));
  for (const name of [
    "content-type",
    "x-chat-session",
    "x-hub-signature-256",
    "x-razorpay-signature",
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const staff = url.pathname.startsWith("/api/staff/");
  if (staff) {
    const key = (await cookies()).get(STAFF_COOKIE)?.value;
    if (key) headers.set("authorization", `Bearer ${key}`);
  }

  try {
    const answer = await fetch(new URL(url.pathname + url.search, API_URL), {
      method: request.method,
      headers,
      body: ["GET", "HEAD", "DELETE"].includes(request.method)
        ? undefined
        : await request.arrayBuffer(),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(85_000),
    });
    // A sign-in that ended is dropped, so the next page load asks for a new one.
    if (staff && answer.status === 401) {
      (await cookies()).set(STAFF_COOKIE, "", { path: "/", maxAge: 0 });
    }
    return new Response(answer.body, {
      status: answer.status,
      headers: {
        "content-type": answer.headers.get("content-type") ?? "application/json",
        ...(answer.headers.has("content-disposition") && {
          "content-disposition": answer.headers.get("content-disposition")!,
        }),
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
