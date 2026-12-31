import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

export function createStaticServer(rootDir = process.cwd()) {
  const base = resolve(rootDir);
  return createServer(async (req, res) => {
    try {
      const urlPath = (req.url ?? "/").split("?")[0];
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const abs = resolve(join(base, rel));
      if (!abs.startsWith(base)) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      const data = await readFile(abs);
      res.writeHead(200, { "Content-Type": MIME[extname(abs)] ?? "application/octet-stream" });
      res.end(data);
    } catch {
      res.writeHead(404).end("Not found");
    }
  });
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) {
  const port = Number(process.env.PORT ?? 4173);
  const server = createStaticServer(new URL(".", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"));
  server.listen(port, "127.0.0.1", () => {
    console.log(`Scarlet Gambit (TooltipRemake) running at http://127.0.0.1:${port}`);
  });
}