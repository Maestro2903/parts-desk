import { NextResponse, type NextRequest } from "next/server";
import { CHAT_HOST, CHAT_URL, STAFF_COOKIE } from "@/lib/site";

const under = (path: string, ...roots: string[]) =>
  roots.some((root) => path === root || path.startsWith(`${root}/`));

/**
 * One app, two sites. Customers get only the chat; staff get only the shop, behind a sign-in.
 * This decides what each address shows. The backend checks the password itself on every request.
 */
export function proxy(request: NextRequest) {
  const { pathname: path, search } = request.nextUrl;
  const go = (to: string) => NextResponse.redirect(new URL(to, request.url));
  const missing = () =>
    path.startsWith("/api/")
      ? NextResponse.json({ detail: "Not found" }, { status: 404 })
      : NextResponse.rewrite(new URL("/not-here", request.url), { status: 404 });

  if (request.headers.get("host") === CHAT_HOST) {
    if (path === "/") return NextResponse.rewrite(new URL(`/chat${search}`, request.url));
    if (path === "/chat") return go(`/${search}`);
    return under(
      path,
      "/bill",
      "/api/bill",
      "/api/chat",
      "/api/logo",
      "/api/parts",
      "/api/razorpay",
      "/api/ready",
      "/api/whatsapp",
    )
      ? NextResponse.next()
      : missing();
  }

  if (path === "/chat") return NextResponse.redirect(CHAT_URL);
  if (under(path, "/api/chat", "/api/bill", "/bill")) return missing();
  const signedIn = request.cookies.has(STAFF_COOKIE);
  if (path === "/") return go(signedIn ? "/shop" : "/login");
  if (path === "/login" && signedIn) return go("/shop");
  if (under(path, "/shop") && !signedIn) {
    return go(`/login?next=${encodeURIComponent(path + search)}`);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/|icon\\.svg$|thread\\.svg$).*)"] };
