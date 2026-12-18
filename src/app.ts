import { createServer, type IncomingMessage } from "node:http";
import { createReadStream, createWriteStream, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";
import { openCatalog, feed, type Show, type Episode } from "./catalog.ts";

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function field(value: unknown, max = 100) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\u0000-\u001f\ufffe\uffff]/.test(value) ||
    !value.isWellFormed()
  )
    throw new ApiError(400, "Campo inválido ou muito longo.");
  return value.trim();
}
async function body(req: IncomingMessage) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    throw new ApiError(415, "Envie JSON.");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > 4096)
      throw new ApiError(413, "JSON muito grande.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString()) ?? {};
  } catch {
    throw new ApiError(400, "JSON inválido.");
  }
}
async function upload(req: IncomingMessage, path: string) {
  if (req.headers["content-type"] !== "audio/mpeg")
    throw new ApiError(415, "Envie um MP3.");
  const bytes = Number(req.headers["content-length"]);
  if (!Number.isSafeInteger(bytes) || bytes < 4)
    throw new ApiError(400, "Informe o tamanho do MP3.");
  if (bytes > 100 * 1024 * 1024) throw new ApiError(413, "Limite de 100 MB.");
  await pipeline(req, createWriteStream(path, { flags: "wx" }));
  const stream = createReadStream(path, { end: 3 });
  for await (const b of stream) {
    if (
      b.toString("ascii", 0, 3) !== "ID3" &&
      !(b[0] === 255 && (b[1] & 230) === 226)
    )
      throw new ApiError(415, "Cabeçalho MP3 inválido.");
  }
  return bytes;
}

export function createApp(dir = "data", demo = true) {
  const db = openCatalog(dir, demo);
  const assets = new Map(
    [
      ["/", "index.html"],
      ["/app.js", "app.js"],
      ["/style.css", "style.css"],
    ].map(([path, file]) => [path, readFileSync("public/" + file)] as const),
  );
  const server = createServer(async (req, res) => {
    const send = (status: number, data: unknown, type = "application/json") => {
      res.writeHead(status, { "Content-Type": type + "; charset=utf-8" });
      res.end(type === "application/json" ? JSON.stringify(data) : data);
    };
    try {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; object-src 'none'",
      );
      const port = req.socket.localPort;
      const host = req.headers.host;
      if (
        !["localhost:" + port, "127.0.0.1:" + port].includes(host || "") ||
        (req.headers.origin && req.headers.origin !== "http://" + host)
      )
        throw new ApiError(403, "Origem inválida.");
      const base = "http://" + host;
      const { pathname: p, searchParams: q } = new URL(req.url!, base);
      const method = req.method;
      const get = method === "GET";
      if (get && assets.has(p))
        return send(
          200,
          assets.get(p),
          p === "/"
            ? "text/html"
            : p.endsWith("js")
              ? "text/javascript"
              : "text/css",
        );
      if (get && p === "/api/podcasts")
        return send(
          200,
          db
            .prepare(
              "SELECT *, EXISTS(SELECT 1 FROM covers WHERE showId=shows.id) AS hasCover FROM shows ORDER BY id",
            )
            .all(),
        );
      if (method === "POST" && p === "/api/podcasts") {
        const data = await body(req);
        const info = db
          .prepare("INSERT OR IGNORE INTO shows(name,category) VALUES(?,?)")
          .run(field(data.name, 60), field(data.category, 32));
        if (!info.changes) throw new ApiError(409, "Esse podcast já existe.");
        return send(201, { id: info.lastInsertRowid });
      }
      const cols =
        "SELECT id,showId,title,bytes,created,plays,EXISTS(SELECT 1 FROM favorites WHERE episodeId=episodes.id) AS favorite FROM episodes";
      if (get && p === "/api/episodes") {
        const needle = (q.get("q") || "").toLocaleLowerCase("pt-BR");
        const rows = db.prepare(cols + " ORDER BY id DESC").all() as Episode[];
        const shows = db.prepare("SELECT * FROM shows").all() as Show[];
        const names = new Map(
          shows.map((s) => [s.id, s.name + " " + s.category]),
        );
        return send(
          200,
          rows.filter(
            (e) =>
              (!q.has("showId") || e.showId === Number(q.get("showId"))) &&
              (e.title + " " + names.get(e.showId))
                .toLocaleLowerCase("pt-BR")
                .includes(needle),
          ),
        );
      }
      const route = p.match(
        /^\/api\/podcasts\/(\d+)\/(episodes|feed\.xml|subscription|cover)$/,
      );
      if (route) {
        const show = db
          .prepare("SELECT * FROM shows WHERE id=?")
          .get(Number(route[1])) as Show | undefined;
        if (!show) throw new ApiError(404, "Podcast não encontrado.");
        if (route[2] === "cover") {
          if (get) {
            const cover = db
              .prepare("SELECT mime,image FROM covers WHERE showId=?")
              .get(show.id);
            if (!cover) throw new ApiError(404, "Sem capa.");
            res.writeHead(200, { "Content-Type": String(cover.mime) });
            return res.end(cover.image);
          }
          if (method === "DELETE") {
            db.prepare("DELETE FROM covers WHERE showId=?").run(show.id);
            return send(200, { ok: true });
          }
          if (method === "PUT") {
            const limit = 5 * 1024 * 1024;
            if (Number(req.headers["content-length"]) > limit)
              throw new ApiError(413, "Limite de 5 MB.");
            const chunks: Buffer[] = [];
            let size = 0;
            for await (const chunk of req) {
              if ((size += chunk.length) > limit)
                throw new ApiError(413, "Limite de 5 MB.");
              chunks.push(chunk);
            }
            const image = Buffer.concat(chunks);
            const sig = image.subarray(0, 12).toString("hex");
            const mime = sig.startsWith("89504e470d0a1a0a")
              ? "image/png"
              : sig.startsWith("ffd8ff")
                ? "image/jpeg"
                : /^52494646........57454250$/.test(sig)
                  ? "image/webp"
                  : null;
            if (!mime || mime !== req.headers["content-type"])
              throw new ApiError(415, "Use PNG, JPG ou WebP.");
            db.prepare("INSERT OR REPLACE INTO covers VALUES(?,?,?)").run(
              show.id,
              mime,
              image,
            );
            return send(200, { ok: true });
          }
        }
        if (get && route[2] === "feed.xml")
          return send(
            200,
            feed(
              show,
              db
                .prepare(cols + " WHERE showId=? ORDER BY id DESC")
                .all(show.id) as Episode[],
              base,
            ),
            "application/rss+xml",
          );
        if (
          route[2] === "subscription" &&
          (method === "PUT" || method === "DELETE")
        ) {
          const following = Number(method === "PUT");
          db.prepare("UPDATE shows SET following=? WHERE id=?").run(
            following,
            show.id,
          );
          return send(200, { following });
        }
        if (method === "POST" && route[2] === "episodes") {
          const title = field(q.get("title"));
          const file = randomUUID() + ".mp3";
          const path = join(dir, file);
          try {
            const bytes = await upload(req, path);
            const result = db
              .prepare(
                "INSERT INTO episodes(showId,title,file,bytes) VALUES(?,?,?,?)",
              )
              .run(show.id, title, file, bytes);
            return send(201, { id: result.lastInsertRowid });
          } catch (error) {
            await rm(path, { force: true });
            throw error;
          }
        }
      }
      if (get && p === "/api/history")
        return send(
          200,
          db.prepare("SELECT * FROM listens ORDER BY id DESC LIMIT 100").all(),
        );
      if (get && p === "/api/audience") {
        return send(
          200,
          db
            .prepare(
              "SELECT date(started,'localtime') AS day,count(*) AS total FROM listens WHERE started>=datetime('now','-31 days') GROUP BY day ORDER BY day",
            )
            .all(),
        );
      }
      const edit = p.match(/^\/api\/episodes\/(\d+)(\/favorite)?$/);
      if (edit) {
        const id = Number(edit[1]);
        const item = db
          .prepare("SELECT file,showId FROM episodes WHERE id=?")
          .get(id);
        if (!item) throw new ApiError(404, "Episódio não encontrado.");
        if (edit[2] && (method === "PUT" || method === "DELETE")) {
          db.prepare(
            method === "PUT"
              ? "INSERT OR IGNORE INTO favorites VALUES(?)"
              : "DELETE FROM favorites WHERE episodeId=?",
          ).run(id);
          return send(200, { favorite: method === "PUT" });
        }
        if (!edit[2] && method === "PATCH") {
          const data = await body(req);
          const showId = Number(data.showId ?? item.showId);
          if (!db.prepare("SELECT id FROM shows WHERE id=?").get(showId))
            throw new ApiError(400, "Podcast inválido.");
          const result = db
            .prepare("UPDATE episodes SET title=?,showId=? WHERE id=?")
            .run(field(data.title), showId, id);
          if (!result.changes)
            throw new ApiError(404, "Episódio não encontrado.");
          return send(200, { id });
        }
        if (!edit[2] && method === "DELETE") {
          const file = String(item.file);
          if (!/^(sample[0-9]+|[a-f0-9-]{36})\.mp3$/.test(file))
            throw new ApiError(400, "Nome de arquivo inválido.");
          db.prepare("DELETE FROM episodes WHERE id=?").run(id);
          await rm(join(dir, file), { force: true });
          return send(200, { ok: true });
        }
      }
      const play = p.match(/^\/api\/episodes\/(\d+)\/plays$/);
      if (play && method === "POST") {
        if (req.headers["content-type"] !== "application/json")
          throw new ApiError(415, "Use application/json.");
        const updated = db
          .prepare(
            "UPDATE episodes SET plays=plays+1 WHERE id=? RETURNING plays",
          )
          .get(Number(play[1]));
        if (updated) return send(200, updated);
      }
      const audio = p.match(/^\/audio\/(\d+)$/);
      if (audio && (get || method === "HEAD")) {
        const row = db
          .prepare("SELECT file,bytes FROM episodes WHERE id=?")
          .get(Number(audio[1]));
        if (row) {
          const size = Number(row.bytes);
          let start = 0,
            end = size - 1;
          const range = req.headers.range;
          res.setHeader("Accept-Ranges", "bytes");
          if (range) {
            const match = range.match(/^bytes=(\d*)-(\d*)$/);
            if (match) {
              start = match[1]
                ? Number(match[1])
                : Math.max(0, size - Number(match[2]));
              if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
            }
            if (!match || start > end) {
              res.writeHead(416, { "Content-Range": "bytes */" + size });
              return res.end();
            }
            res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
          }
          res.writeHead(range ? 206 : 200, {
            "Content-Type": "audio/mpeg",
            "Content-Length": end - start + 1,
          });
          if (method === "HEAD") return res.end();
          await pipeline(
            createReadStream(join(dir, String(row.file)), { start, end }),
            res,
          );
          return;
        }
      }
      throw new ApiError(404, "Recurso não encontrado.");
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      if (error instanceof ApiError)
        return send(error.status, { error: error.message });
      console.error(error);
      send(500, { error: "Erro interno." });
    }
  });
  server.on("close", () => db.close());
  return server;
}
