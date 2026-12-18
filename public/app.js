const $ = (selector) => document.querySelector(selector);
let shows = [],
  episodes = [],
  page = "all",
  events = [],
  days = [],
  editing = null,
  active = null;
const audio = $("audio");
async function api(path, method = "GET", data, type = "application/json") {
  const res = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": type },
    body: data,
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error);
  return json;
}
function node(tag, text, cls = "") {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}
function cover(id) {
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 400;
  const ctx = c.getContext("2d");
  const index = (id - 1) % 3;
  const [bg, ink] = [
    ["#6844ee", "#d9ff78"],
    ["#ff9872", "#491f63"],
    ["#c5ec61", "#153f37"],
  ][index];
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 900, 400);
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineWidth = 6;
  for (let i = 0; i < 48; i++) {
    ctx.beginPath();
    if (index === 0) {
      const x = i * 20;
      const h = 24 + Math.pow(Math.sin(i * 0.18 + id), 2) * 138;
      ctx.roundRect(x, 200 - h, 11, h * 2, 6);
      ctx.fill();
    } else if (index === 1) {
      ctx.ellipse(460, 206, 365, 65 + i * 2, i * 0.043 - 1.5, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.moveTo(-10, 20 * i - 210);
      ctx.bezierCurveTo(320, 20 * i + 380, 530, 12 * i - 560, 930, 18 * i + 15);
      ctx.stroke();
    }
  }
  return c;
}
function render() {
  const q = $("#query").value.trim().toLowerCase();
  const following = page === "subs";
  const detail = ["fav", "history"].includes(page);
  const stats = page === "stats";
  for (const b of document.querySelectorAll("nav button"))
    b.setAttribute("aria-pressed", String(page === b.id));
  $("h1").textContent = {
    all: "Minha biblioteca",
    subs: "Minhas assinaturas",
    fav: "Meus favoritos",
    history: "Histórico",
    stats: "Audiência",
  }[page];
  $("#cards").hidden = detail || stats;
  $("#list").hidden =
    $("#add").parentElement.hidden =
    $("#query").hidden =
      stats;
  $("#dashboard").hidden = !stats;
  $("#summary").hidden = stats;
  if (stats) {
    dashboard();
    return;
  }
  $("#add").hidden = detail;
  $("main h2").textContent =
    page === "history"
      ? "Últimas 100 reproduções"
      : page === "fav"
        ? "Episódios favoritos"
        : "Episódios recentes";
  const available = shows.filter((s) => !following || s.following);
  const matches = (s) => (s.name + " " + s.category).toLowerCase().includes(q);
  const catalog = new Map(available.map((s) => [s.id, s]));
  const source =
    page === "history"
      ? events.map((ev) => ({
          ...episodes.find((e) => e.id === ev.episodeId),
          started: ev.started,
        }))
      : episodes;
  const tracks = source.filter(
    (e) =>
      catalog.has(e.showId) &&
      (page !== "fav" || e.favorite) &&
      (matches(catalog.get(e.showId)) || e.title.toLowerCase().includes(q)),
  );
  const visible = available.filter(
    (s) => matches(s) || tracks.some((e) => e.showId === s.id),
  );
  $("#summary").textContent = [
    visible.length + " podcast" + (visible.length === 1 ? "" : "s"),
    tracks.length + " episódio" + (tracks.length === 1 ? "" : "s"),
    tracks.reduce((sum, e) => sum + e.plays, 0) + " inícios de reprodução",
  ].join("   ·   ");
  if (detail)
    $("#summary").textContent =
      tracks.length + (page === "history" ? " registros" : " favoritos");
  $("#cards").replaceChildren();
  for (const s of detail ? [] : visible) {
    const card = node("article", "");
    const actions = node("div", "");
    const sub = node("button", s.following ? "✓ Assinado" : "+ Assinar");
    sub.setAttribute("aria-pressed", String(!!s.following));
    sub.onclick = async () => {
      await api(
        "podcasts/" + s.id + "/subscription",
        s.following ? "DELETE" : "PUT",
      );
      await refresh();
    };
    const rss = node("a", "RSS");
    rss.href = "/api/podcasts/" + s.id + "/feed.xml";
    rss.target = "_blank";
    const image = node("img", "");
    if (s.hasCover) {
      image.src = "/api/podcasts/" + s.id + "/cover";
      image.alt = "Capa de " + s.name;
    }
    const change = node("button", "Capa");
    change.title = "Enviar capa PNG, JPG ou WebP de até 5 MB";
    change.onclick = () => {
      picture.dataset.id = s.id;
      picture.value = "";
      picture.click();
    };
    actions.append(sub, change, rss);
    if (s.hasCover) {
      const reset = iconButton("reset", "Restaurar capa original");
      reset.onclick = async () => {
        if (confirm("Remover a capa enviada?")) {
          await api("podcasts/" + s.id + "/cover", "DELETE");
          await refresh();
        }
      };
      actions.append(reset);
    }
    card.append(
      s.hasCover ? image : cover(s.id),
      node("h3", s.name),
      node("span", s.category, "muted"),
      actions,
    );
    $("#cards").append(card);
  }
  if (!visible.length)
    $("#cards").append(
      node(
        "p",
        q
          ? "Nenhum resultado."
          : following
            ? "Assine um podcast na Biblioteca."
            : "Crie seu primeiro podcast.",
      ),
    );
  $("#list").replaceChildren();
  for (const e of tracks) {
    const row = node("div", "", "track");
    const play = iconButton("play", "Reproduzir");
    play.className = "listen";
    play.setAttribute("aria-label", "Reproduzir " + e.title);
    const info = node("div", "");
    info.append(
      node("b", e.title),
      node(
        "span",
        catalog.get(e.showId).name +
          " · " +
          (e.started
            ? new Date(e.started.replace(" ", "T") + "Z").toLocaleString(
                "pt-BR",
              )
            : new Date(e.created.replace(" ", "T") + "Z").toLocaleDateString(
                "pt-BR",
              )),
        "muted",
      ),
    );
    play.onclick = async () => {
      startVisualizer();
      active = e.id;
      $("#now").textContent = e.title;
      $("footer").hidden = false;
      audio.src = "/audio/" + e.id;
      try {
        await audio.play();
      } catch (err) {
        if (err.name !== "AbortError")
          alert("Não foi possível reproduzir esse MP3.");
        return;
      }
      await api("episodes/" + e.id + "/plays", "POST", "{}");
      await refresh();
    };
    const fav = iconButton(
      "heart",
      e.favorite ? "Remover dos favoritos" : "Adicionar aos favoritos",
    );
    fav.setAttribute("aria-pressed", String(!!e.favorite));
    fav.onclick = async () => {
      await api(
        "episodes/" + e.id + "/favorite",
        e.favorite ? "DELETE" : "PUT",
      );
      await refresh();
    };
    const edit = iconButton("edit", "Editar episódio");
    edit.onclick = () => openForm(false, e);
    const del = iconButton("trash", "Excluir episódio");
    del.onclick = () => {
      $("#confirm p").textContent =
        "“" +
        e.title +
        "” será removido com o áudio, os favoritos e as estatísticas deste episódio. Essa ação é permanente.";
      $("#confirm").showModal();
      $("#cancel").focus();
      $("#remove").onclick = async () => {
        $("#confirm").close();
        if (active === e.id) $("#stop").click();
        await api("episodes/" + e.id, "DELETE");
        await refresh();
      };
    };
    row.append(
      play,
      info,
      node("small", e.plays + (e.plays === 1 ? " início" : " inícios")),
      fav,
      edit,
      del,
    );
    $("#list").append(row);
  }
  if (!tracks.length)
    $("#list").append(node("p", "Nenhum episódio para exibir.", "muted"));
}
async function refresh() {
  [shows, episodes, events, days] = await Promise.all([
    api("podcasts"),
    api("episodes"),
    api("history"),
    api("audience"),
  ]);
  if (active)
    $("#now").textContent = episodes.find((e) => e.id === active)?.title || "";
  $("#add").disabled = !shows.length;
  render();
}
$("#stop").onclick = () => {
  audio.pause();
  active = null;
  audio.removeAttribute("src");
  audio.load();
  $("footer").hidden = true;
};
for (const b of document.querySelectorAll("nav button"))
  b.onclick = () => {
    page = b.id;
    $("#query").value = "";
    render();
    $("main").animate(
      [
        { opacity: 0.65, transform: "translateY(4px)" },
        { opacity: 1, transform: "none" },
      ],
      reduced.matches ? 0 : 220,
    );
  };
$("#query").oninput = render;
const dialog = $("dialog"),
  form = $("form");
function openForm(podcast, item = null) {
  editing = item;
  form.reset();
  $("#pod").hidden = $("#pod").disabled = !podcast;
  $("#ep").hidden = $("#ep").disabled = podcast;
  $("select").replaceChildren(...shows.map((s) => new Option(s.name, s.id)));
  $("dialog h2").textContent = podcast ? "Novo podcast" : "Enviar episódio";
  $("dialog p").textContent = "";
  const file = form.elements.mp3;
  file.disabled = file.parentElement.hidden = !!item;
  if (item) {
    $("dialog h2").textContent = "Editar episódio";
    form.elements.title.value = item.title;
    $("select").value = item.showId;
  }
  dialog.showModal();
}
$("#new").onclick = () => openForm(true);
$("#add").onclick = () => openForm(false);
$("#close").onclick = () => dialog.close();
form.onsubmit = async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  $("#save").disabled = true;
  try {
    if (editing)
      await api(
        "episodes/" + editing.id,
        "PATCH",
        JSON.stringify({
          title: data.get("title"),
          showId: Number(data.get("show")),
        }),
      );
    else if (data.has("name"))
      await api("podcasts", "POST", JSON.stringify(Object.fromEntries(data)));
    else
      await api(
        "podcasts/" +
          data.get("show") +
          "/episodes?title=" +
          encodeURIComponent(data.get("title")),
        "POST",
        data.get("mp3"),
        "audio/mpeg",
      );
    dialog.close();
    if (!editing) page = "all";
    $("#query").value = "";
    await refresh();
  } catch (err) {
    $("dialog p").textContent = err.message;
  } finally {
    $("#save").disabled = false;
  }
};
window.onunhandledrejection = (event) => alert(event.reason.message);

const paths = {
  heart: "M12 21L3 12C-3 4 7-1 12 6C17-1 27 4 21 12Z",
  trash: "M3 6H21M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17",
  edit: "M3 21L4 16L17 3L21 7L8 20Z M14 6L18 10",
  reset: "M3 10A9 9 0 1 1 5 18 M3 4V10H9",
  moon: "M20 15A9 9 0 0 1 9 4A9 9 0 1 0 20 15Z",
  sun: "M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12M12 1V4M12 20V23M1 12H4M20 12H23M4 4L6 6M18 18L20 20M4 20L6 18M18 6L20 4",
  pause: "M7 5V19M17 5V19",
  play: "M6 4L20 12L6 20Z",
};
function setIcon(button, name, label) {
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML =
    '<svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="' +
    (name === "pause" ? 4 : 1.8) +
    '"><path d="' +
    paths[name] +
    '"/></svg>';
}
function iconButton(name, label) {
  const b = node("button", "", "icon " + name);
  setIcon(b, name, label);
  return b;
}
const picture = $("#picture");
picture.onchange = async () => {
  const file = picture.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024)
    return alert("Escolha uma capa de até 5 MB.");
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
  } catch {
    return alert("Imagem inválida.");
  }
  await api(
    "podcasts/" + picture.dataset.id + "/cover",
    "PUT",
    file,
    file.type,
  );
  await refresh();
};
$("#cancel").onclick = () => $("#confirm").close();
function theme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  setIcon(
    $("#theme"),
    dark ? "sun" : "moon",
    dark ? "Usar tema claro" : "Usar tema escuro",
  );
}
theme(
  localStorage.ondaTheme === "dark" ||
    (!localStorage.ondaTheme &&
      matchMedia("(prefers-color-scheme: dark)").matches),
);
$("#theme").onclick = () => {
  const dark = !document.documentElement.classList.contains("dark");
  localStorage.ondaTheme = dark ? "dark" : "light";
  theme(dark);
};

function dashboard() {
  const panel = $("#dashboard");
  const metrics = node("div", "", "metrics");
  const totals = shows
    .map((s) => ({
      name: s.name,
      total: episodes
        .filter((e) => e.showId === s.id)
        .reduce((a, e) => a + e.plays, 0),
    }))
    .sort((a, b) => b.total - a.total);
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() + i - 6);
    const key = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    return {
      name: date.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
      }),
      total: days.find((d) => d.day === key)?.total || 0,
    };
  });
  for (const [label, n] of [
    ["Inícios de reprodução", totals.reduce((a, s) => a + s.total, 0)],
    ["Últimos 7 dias", week.reduce((a, s) => a + s.total, 0)],
    ["Episódios favoritos", episodes.filter((e) => e.favorite).length],
  ]) {
    const card = node("article", "");
    card.append(node("span", label), node("b", n));
    metrics.append(card);
  }
  const charts = node("div", "", "charts");
  for (const [title, rows] of [
    ["Últimos 7 dias", week],
    ["Por podcast · total", totals],
  ]) {
    const card = node("article", "");
    card.append(node("h2", title));
    const max = Math.max(1, ...rows.map((r) => r.total));
    for (const r of rows) {
      const bar = node("progress", "");
      bar.max = max;
      bar.value = r.total;
      bar.setAttribute("aria-label", r.name + " • " + r.total);
      const line = node("div", "", "bar");
      line.append(node("span", r.name), bar, node("b", r.total));
      card.append(line);
    }
    if (!rows.length) card.append(node("p", "Crie um podcast na Biblioteca."));
    charts.append(card);
  }
  panel.replaceChildren(
    metrics,
    charts,
    node(
      "p",
      "O total inclui as contagens anteriores à atualização. O gráfico diário usa os novos inícios de reprodução no player.",
      "muted",
    ),
  );
}

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const wave = $("#wave"),
  ctx = wave.getContext("2d"),
  seek = $("#seek");
let context, analyser, samples, frame;
function startVisualizer() {
  if (!context && window.AudioContext) {
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    samples = new Uint8Array(analyser.fftSize);
    context
      .createMediaElementSource(audio)
      .connect(analyser)
      .connect(context.destination);
  }
  context?.resume();
}
function draw() {
  cancelAnimationFrame(frame);
  if (analyser) analyser.getByteTimeDomainData(samples);
  ctx.clearRect(0, 0, 960, 88);
  const fraction = audio.currentTime / audio.duration || 0;
  for (let i = 0; i < 96; i++) {
    let peak = 0;
    if (samples && !reduced.matches)
      for (let j = 0; j < 20; j++)
        peak = Math.max(peak, Math.abs(samples[i * 20 + j] - 128));
    const h = Math.min(84, 7 + peak * 2);
    ctx.fillStyle = i / 96 <= fraction ? "#cefa75" : "#a58afc";
    ctx.beginPath();
    ctx.roundRect(i * 10, 44 - h / 2, 6, h, 3);
    ctx.fill();
  }
  if (!audio.paused && !reduced.matches) frame = requestAnimationFrame(draw);
}
function clock(t) {
  return Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
}
function sync() {
  const d = audio.duration || 0;
  seek.value = d ? (audio.currentTime / d) * 1000 : 0;
  $("#time").textContent = clock(audio.currentTime) + " / " + clock(d);
  if (audio.paused || reduced.matches) draw();
}
audio.onloadedmetadata = audio.ontimeupdate = sync;
audio.onplay = () => {
  setIcon($("#toggle"), "pause", "Pausar");
  draw();
};
audio.onpause = () => {
  setIcon($("#toggle"), "play", "Reproduzir");
  cancelAnimationFrame(frame);
};
$("#toggle").onclick = async () => {
  if (!audio.paused) return audio.pause();
  const replay = audio.ended;
  const id = active;
  startVisualizer();
  await audio.play();
  if (replay) {
    await api("episodes/" + id + "/plays", "POST", "{}");
    await refresh();
  }
};
seek.oninput = () => {
  if (audio.duration) audio.currentTime = (seek.value / 1000) * audio.duration;
};
$("#volume").oninput = (event) => (audio.volume = Number(event.target.value));
refresh();
