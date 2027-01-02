import { IncomingMessage, ServerResponse } from "http";
import { PassThrough } from "stream";
import type express from "express";

export interface InternalResponse {
  ok: boolean;
  status: number;
  json: () => Promise<any>;
}

export type InternalApiFetch = (
  apiPath: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string }
) => Promise<InternalResponse>;

/** Memanggil Express app langsung di dalam proses tanpa melewati jaringan/WAF. */
export function createInternalApiFetch(app: express.Express): InternalApiFetch {
  return (apiPath, init = {}) =>
    new Promise((resolve, reject) => {
      const socket = new PassThrough() as any;
      socket.remoteAddress = "127.0.0.1";
      socket.encrypted = true;

      const req = new IncomingMessage(socket);
      req.method = (init.method ?? "GET").toUpperCase();
      req.url = apiPath.startsWith("/api") ? apiPath : `/api${apiPath.startsWith("/") ? "" : "/"}${apiPath}`;

      const headers: Record<string, string> = {};
      if (init.headers) {
        for (const [k, v] of Object.entries(init.headers)) {
          if (v !== undefined) headers[k.toLowerCase()] = v;
        }
      }
      const bodyBuf = init.body ? Buffer.from(init.body, "utf8") : null;
      if (bodyBuf && !headers["content-length"]) {
        headers["content-length"] = String(bodyBuf.length);
      }
      req.headers = headers;

      const res = new ServerResponse(req);
      const chunks: Buffer[] = [];
      let settled = false;

      const origWrite = res.write.bind(res);
      const origEnd = res.end.bind(res);

      res.write = ((chunk: any, encoding?: any, cb?: any) => {
        if (chunk) {
          chunks.push(
            Buffer.isBuffer(chunk)
              ? chunk
              : Buffer.from(chunk, (typeof encoding === "string" ? encoding : "utf8") as BufferEncoding)
          );
        }
        return origWrite(chunk, encoding, cb);
      }) as any;

      res.end = ((chunk?: any, encoding?: any, cb?: any) => {
        if (chunk && typeof chunk !== "function") {
          chunks.push(
            Buffer.isBuffer(chunk)
              ? chunk
              : Buffer.from(chunk, (typeof encoding === "string" ? encoding : "utf8") as BufferEncoding)
          );
        }
        const result = origEnd(chunk, encoding, cb);
        if (!settled) {
          settled = true;
          const raw = Buffer.concat(chunks).toString("utf8");
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode,
            json: async () => JSON.parse(raw),
          });
        }
        return result;
      }) as any;

      res.on("error", (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      app(req as any, res as any);

      queueMicrotask(() => {
        if (bodyBuf) req.push(bodyBuf);
        req.push(null);
      });
    });
}
