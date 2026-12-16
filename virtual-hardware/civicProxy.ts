import type { ProxyOptions } from "vite";

// Keep browser requests on the editor origin. Never forward arbitrary URLs.
export const civicProxy: Record<string, ProxyOptions> = {};
for (const n of [1, 2, 3, 4]) {
  const prefix = "/civic/S" + n;
  civicProxy["^" + prefix + "/(login|logout|devices/[ABCD][123]/(faults|brain|analog|probe))$"] = {
    target: "http://127.0.0.1:" + (9200 + n),
    changeOrigin: true,
    rewrite: (path) => "/api/v1" + path.slice(prefix.length),
    bypass(req, res) {
      if (
        req.method !== "POST" ||
        req.headers.origin !== "http://127.0.0.1:5178" ||
        req.headers["content-type"] !== "application/json"
      ) {
        res.writeHead(403).end();
        return false;
      }
    },
  };
}
