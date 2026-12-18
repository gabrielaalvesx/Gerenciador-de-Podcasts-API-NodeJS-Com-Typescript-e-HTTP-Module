import { DatabaseSync } from "node:sqlite";
import { mkdirSync, copyFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type Show = {
  id: number;
  name: string;
  category: string;
  following: number;
};
export type Episode = {
  id: number;
  showId: number;
  title: string;
  bytes: number;
  created: string;
  plays: number;
};

export function openCatalog(dir: string, demo: boolean) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "onda.sqlite"));
  db.exec(`
 CREATE TABLE IF NOT EXISTS shows(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE COLLATE NOCASE,category TEXT,following INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS episodes(id INTEGER PRIMARY KEY AUTOINCREMENT,showId INTEGER REFERENCES shows(id),title TEXT,file TEXT,bytes INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP,plays INTEGER DEFAULT 0);
 CREATE INDEX IF NOT EXISTS by_show ON episodes(showId);
 `);
  if (!demo) db.exec("PRAGMA user_version=1");
  if (demo && !db.prepare("PRAGMA user_version").get()?.user_version) {
    db.exec("BEGIN");
    try {
      const examples = [
        ["Entre Códigos", "Tecnologia", "Pulso digital"],
        ["Fora de Órbita", "Ciência", "Viagem lunar"],
        ["Ponto e Vírgula", "Cultura", "Pausa para o café"],
      ];
      examples.forEach(([name, category, title], index) => {
        const file = "sample" + index + ".mp3";
        copyFileSync("samples/" + (index + 1) + ".mp3", join(dir, file));
        const id = db
          .prepare("INSERT INTO shows(name,category) VALUES(?,?)")
          .run(name, category).lastInsertRowid;
        db.prepare(
          "INSERT INTO episodes(showId,title,file,bytes) VALUES(?,?,?,?)",
        ).run(id, "Vinheta • " + title, file, statSync(join(dir, file)).size);
      });
      db.exec("PRAGMA user_version=1; COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      db.close();
      throw error;
    }
  }
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS covers(showId INTEGER PRIMARY KEY REFERENCES shows(id),mime TEXT NOT NULL, image BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS favorites(episodeId INTEGER PRIMARY KEY REFERENCES episodes(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS listens(id INTEGER PRIMARY KEY,episodeId INTEGER REFERENCES episodes(id) ON DELETE CASCADE,started TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS by_episode ON listens(episodeId,id);
    CREATE TRIGGER IF NOT EXISTS log_play AFTER UPDATE OF plays ON episodes WHEN NEW.plays>OLD.plays
    BEGIN INSERT INTO listens(episodeId) VALUES(NEW.id); END;
  `);
  return db;
}

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
export function feed(show: Show, episodes: Episode[], base: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>
 <rss version="2.0"><channel><title>${escapeXml(show.name)}</title><link>${base}/</link>
 <description>${escapeXml(show.category)}</description><language>pt-BR</language>
 ${episodes
   .map(
     (e) => `<item><title>${escapeXml(e.title)}</title>
 <guid>${base}/audio/${e.id}</guid>
 <pubDate>${new Date(e.created.replace(" ", "T") + "Z").toUTCString()}</pubDate>
 <enclosure url="${base}/audio/${e.id}" length="${e.bytes}" type="audio/mpeg"/></item>`,
   )
   .join("")}
 </channel></rss>`;
}
