import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { createApp } from "../src/app.ts";

const dir = mkdtempSync(join(tmpdir(), "onda-"));
let server: ReturnType<typeof createApp>;
let url: string;
async function start() {
  server = createApp(dir, false);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  url = "http://127.0.0.1:" + address.port;
}
async function stop() {
  server.close();
  await once(server, "close");
}
before(start);
after(async () => {
  await stop();
  rmSync(dir, { recursive: true, force: true });
});
function call(
  path: string,
  method = "GET",
  body?: string | Buffer<ArrayBuffer>,
  type = "application/json",
) {
  return fetch(url + path, { method, body, headers: { "Content-Type": type } });
}
const show = "/api/podcasts";
const upload = show + "/1/episodes?title=A%26B";
const mp3 = readFileSync("samples/1.mp3");
test("Valida JSON e impede duplicatas", async () => {
  const data = JSON.stringify({ name: "Dev & Som", category: "Arte" });
  assert.equal((await call(show, "POST", "{")).status, 400);
  assert.equal((await call(show, "POST", data)).status, 201);
  assert.equal((await call(show, "POST", data)).status, 409);
});
test("Recusa mídia inválida e publica MP3 no RSS", async () => {
  assert.equal((await call(upload, "POST", "falso", "audio/mpeg")).status, 415);
  assert.equal((await call(upload, "POST", mp3, "audio/mpeg")).status, 201);
  const rss = await (await call(show + "/1/feed.xml")).text();
  assert.match(rss, /Dev &amp; Som/);
  assert.match(rss, /A&amp;B/);
  assert.ok(rss.includes(url + "/audio/1"));
});
test("Busca por nome e categoria", async () => {
  for (const q of ["dev", "arte", "A%26B", "xyz"]) {
    const rows = await (await call("/api/episodes?q=" + q)).json();
    assert.equal(rows.length, q === "xyz" ? 0 : 1);
  }
});
test("Entrega o trecho exato e rejeita intervalos impossíveis", async () => {
  const range = (bytes: string) =>
    fetch(url + "/audio/1", { headers: { Range: "bytes=" + bytes } });
  const res = await range("2-11");
  assert.equal(res.status, 206);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), mp3.subarray(2, 12));
  assert.equal((await range("10-1")).status, 416);
});
test("Preserva assinatura e contador após reiniciar", async () => {
  const sub = show + "/1/subscription";
  assert.equal((await call(sub, "PUT")).status, 200);
  assert.equal((await call("/api/episodes/1/plays", "POST", "{}")).status, 200);
  await stop();
  await start();
  assert.equal((await (await call(show)).json())[0].following, 1);
  assert.equal((await (await call("/api/episodes")).json())[0].plays, 1);
  assert.equal((await (await call(sub, "DELETE")).json()).following, 0);
});
test("Bloqueia origem externa e trata rota ausente", async () => {
  assert.equal(
    (await fetch(url, { headers: { origin: "https://example.org" } })).status,
    403,
  );
  assert.equal((await call("/audio/99")).status, 404);
});
test("Registra histórico e agrupa por dia", async () => {
  const history = await (await call("/api/history")).json();
  assert.equal(history.length, 1);
  assert.equal(history[0].episodeId, 1);
  assert.equal((await (await call("/api/audience")).json())[0].total, 1);
});
test("Aceita uma capa e permite restaurar a arte padrão", async () => {
  const path = show + "/1/cover";
  const png = readFileSync("docs/painel.png");
  assert.equal((await call(path, "PUT", mp3, "image/png")).status, 415);
  assert.equal((await call(path, "PUT", png, "image/png")).status, 200);
  assert.deepEqual(Buffer.from(await (await call(path)).arrayBuffer()), png);
  assert.equal((await call(path, "DELETE")).status, 200);
  assert.equal((await call(path)).status, 404);
});
test("Mantém edição e favorito ao reabrir", async () => {
  const path = "/api/episodes/1";
  assert.equal((await call(path, "PATCH", '{"title":" "}')).status, 400);
  assert.equal((await call(path, "PATCH", '{"title":"Novo"}')).status, 200);
  assert.equal((await call(path + "/favorite", "PUT")).status, 200);
  await stop();
  await start();
  const [item] = await (await call("/api/episodes")).json();
  assert.equal(item.title, "Novo");
  assert.equal(item.favorite, 1);
});
test("Exclusão remove mídia, favorito e histórico associado", async () => {
  assert.equal((await call("/api/episodes/1", "DELETE")).status, 200);
  assert.equal((await call("/audio/1")).status, 404);
  assert.deepEqual(await (await call("/api/history")).json(), []);
  assert.deepEqual(await (await call("/api/audience")).json(), []);
  assert.deepEqual(await (await call("/api/episodes")).json(), []);
});
