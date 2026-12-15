import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/workflow.js", ["workflow.js", "text/javascript"]],
  ["/style.css", ["style.css", "text/css"]]
]);
const port = Number(process.env.PORT || 8080);
createServer(async (req, res) => {
  const file = files.get(req.url.split("?")[0]);
  if (!file || !["GET", "HEAD"].includes(req.method)) {
    res.writeHead(404).end("Not found");
    return;
  }
  try {
    const data = await readFile(new URL("./webapp/" + file[0], import.meta.url));
    res.writeHead(200, { "Content-Type": file[1] + "; charset=utf-8", "Cache-Control": "no-store" });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    res.writeHead(500).end("Unable to read file");
  }
}).listen(port, "127.0.0.1", () => console.log("Open http://127.0.0.1:" + port));
