// Minimal Express-style req/res/router shim so the original API handlers run
// unchanged inside a Web-standard (Cloudflare Worker) server route.

export type Request = {
  query: Record<string, string | undefined>;
  headers: Record<string, string | undefined>;
  protocol: string;
  get(name: string): string | undefined;
  log?: { error: (...args: unknown[]) => void };
};

export type Response = ReturnType<typeof createRes>;

export function createReq(request: globalThis.Request): Request {
  const url = new URL(request.url);
  const query: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    if (!(k in query)) query[k] = v;
  });
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => (headers[k] = v));
  return {
    query,
    headers,
    protocol: url.protocol.replace(":", ""),
    get: (name) => headers[name.toLowerCase()] ?? (name.toLowerCase() === "host" ? url.host : undefined),
    log: { error: (...a) => console.error(...a) },
  };
}

export function createRes() {
  const headers = new Headers({ "Access-Control-Allow-Origin": "*" });
  let statusCode = 200;
  let result: globalThis.Response | null = null;
  const res = {
    get headersSent() {
      return result !== null;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers.set(name, value);
      return res;
    },
    json(body: unknown) {
      headers.set("content-type", "application/json");
      result = new globalThis.Response(JSON.stringify(body), { status: statusCode, headers });
      return res;
    },
    send(body: string | Uint8Array | ArrayBuffer | null) {
      result = new globalThis.Response(body, { status: statusCode, headers });
      return res;
    },
    end() {
      if (!result) result = new globalThis.Response(null, { status: statusCode, headers });
      return res;
    },
    redirect(code: number, location: string) {
      headers.set("location", location);
      result = new globalThis.Response(null, { status: code, headers });
      return res;
    },
    toResponse() {
      return result ?? new globalThis.Response(null, { status: statusCode, headers });
    },
  };
  return res;
}

type Handler = (req: Request, res: Response) => Promise<void> | void;
export type IRouter = { get(path: string, h: Handler): void; routes: Map<string, Handler> };

export function Router(): IRouter {
  const routes = new Map<string, Handler>();
  return { routes, get: (p, h) => void routes.set(p, h) };
}
