// The `/api/ai/*` routes only exist on the local web dev server, where the
// user's keys live in this origin. Any page the developer visits can send
// requests to localhost, so every route refuses ones a browser marks as coming
// from elsewhere. Non-browser clients send neither header and are let through.

function forbidden(): Response {
  return new Response(
    JSON.stringify({ ok: false, code: "cross_origin", error: "Cross-origin request refused" }),
    { status: 403, headers: { "content-type": "application/json" } },
  );
}

export function rejectCrossOrigin(req: Request): Response | null {
  // The app only calls these routes with fetch(). An `<img>` or a link in a note
  // or an answer is same-origin too, but must not make the proxy fetch a URL.
  const dest = req.headers.get("sec-fetch-dest");
  if (dest && dest !== "empty") return forbidden();

  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return forbidden();

  const origin = req.headers.get("origin");
  if (!origin) return null;
  // `req.url` carries the server's own idea of its hostname; Host is what the
  // browser actually addressed.
  const host = req.headers.get("host") ?? new URL(req.url).host;
  try {
    return new URL(origin).host === host ? null : forbidden();
  } catch {
    return forbidden();
  }
}

/** Upstream error text sometimes quotes the credential it rejected. */
export function redact(text: string, secret: string): string {
  return secret.length >= 4 ? text.split(secret).join("***") : text;
}
