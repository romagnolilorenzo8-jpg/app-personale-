/* LifeApp — interfaccia (nessuna dipendenza esterna).
   Funziona in due modi:
   - con il server di casa (le richieste /api/... vanno al server)
   - "modalità iPhone" (window.LOCALE: tutto salvato nella memoria del telefono) */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $("#app");
const LOC = !!window.LOCALE;
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const STANDALONE = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const MESI_L = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const COLORI = ["#1d3557", "#9c4a4a", "#3f6f6a", "#8a7444", "#5c6f91", "#4f7a68", "#7a5c7e", "#2f5d8a", "#7c828c"];
const GRUPPI_APP = {
  scadenza: { ico: "⏰", nome: "Scadenze", col: "#b0643c", cat: ["scadenza"] },
  personale: { ico: "🙋", nome: "Personali", col: "#5c6f91", cat: ["personale", "casa", "veicoli"] },
  universita: { ico: "🎓", nome: "Università", col: "#8a7444", cat: ["universita"] },
  lavoro: { ico: "💼", nome: "Lavoro", col: "#3f6f6a", cat: ["lavoro"] },
  salute: { ico: "🩺", nome: "Visite", col: "#9c4a4a", cat: ["salute"] },
  altro: { ico: "📌", nome: "Altro", col: "#7c828c", cat: ["altro"] },
};
const gruppoDi = (cat) => Object.keys(GRUPPI_APP).find((k) => GRUPPI_APP[k].cat.includes(cat)) || "altro";
const COL_CAT = new Proxy({}, { get: (_, c) => GRUPPI_APP[gruppoDi(c)].col });
const CMD_INVIA = "Invia a Scrigno";

const S = { cartelle: [], byId: {}, figli: {}, daSmistare: 0, stato: null };
const memo = { get: (k) => { try { return localStorage.getItem("scrigno-" + k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem("scrigno-" + k) : localStorage.setItem("scrigno-" + k, v); } catch { /* */ } } };

/* ================================================================== utilità */
const svg = (id, cls = "ico") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
/* Le pagine già viste si aprono subito: le risposte restano valide 20 secondi
   e vengono cancellate a ogni modifica (salvataggio, spostamento, eliminazione…). */
const memoria = new Map();
let giroMemoria = 0;   // cambia a ogni modifica: una lettura partita prima non rimette in memoria dati vecchi
const svuotaMemoria = () => { memoria.clear(); giroMemoria++; };
async function api(url, opts = {}) {
  const get = !opts.method || opts.method.toUpperCase() === "GET";
  if (get && !opts.fresco) { const c = memoria.get(url); if (c && Date.now() - c.t < 20000) return structuredClone(c.v); }
  if (!get) svuotaMemoria();
  const giro = giroMemoria;
  try {
    const dati = LOC ? await window.LOCALE.api(url, opts) : await apiRete(url, opts);
    if (get && giro === giroMemoria && !/cassaforte|impostazioni/.test(url)) memoria.set(url, { t: Date.now(), v: structuredClone(dati) });
    return dati;
  } finally { if (!get) svuotaMemoria(); }
}
// qualsiasi scrittura nella memoria del telefono (anche da altre parti dell'app) svuota la memoria a breve termine
if (LOC && window.LOCALE && !window.LOCALE._avvolto) {
  const api0 = window.LOCALE.api.bind(window.LOCALE), carica0 = window.LOCALE.carica.bind(window.LOCALE);
  window.LOCALE.api = (url, o = {}) => { if (o.method && o.method.toUpperCase() !== "GET") svuotaMemoria(); return api0(url, o); };
  window.LOCALE.carica = (...x) => { svuotaMemoria(); return carica0(...x).finally(svuotaMemoria); };
  window.LOCALE._avvolto = true;
}
async function apiRete(url, opts) {
  const o = { credentials: "same-origin", ...opts, headers: { ...(opts.headers || {}) } };
  if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers["Content-Type"] = "application/json"; delete o.json; }
  const r = await fetch(url, o);
  if (r.status === 401 && !/accedi|sblocca|impostazioni\/password|importa/.test(url)) {
    S.stato = { configurato: true, accesso: false }; mostraAccesso(); throw new Error("Accesso richiesto");
  }
  const ct = r.headers.get("content-type") || "";
  const dati = ct.includes("json") ? await r.json() : await r.text();
  if (!r.ok) { const e = new Error((dati && dati.errore) || "Errore " + r.status); e.status = r.status; Object.assign(e, dati || {}); throw e; }
  return dati;
}

/* lo stile è sobrio: niente emoji all'inizio di avvisi e titoli dei fogli */
const SENZA_EMOJI = /^(?:[\p{Extended_Pictographic}\u2600-\u27BF\u{1F1E6}-\u{1F1FF}][\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+/u;
const togliEmoji = (t) => String(t ?? "").replace(SENZA_EMOJI, "");
function toast(msg, ms = 2800) {
  const t = $("#toast"); t.textContent = togliEmoji(msg); t.classList.add("on");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), ms);
}
function dimensione(b) {
  if (b == null) return "";
  if (b < 1024) return b + " B";
  if (b < 1048576) return (b / 1024).toFixed(0) + " KB";
  if (b < 1073741824) return (b / 1048576).toFixed(1).replace(".", ",") + " MB";
  return (b / 1073741824).toFixed(1).replace(".", ",") + " GB";
}
const dataIt = (iso) => { if (!iso) return ""; const d = new Date(iso.length === 10 ? iso + "T00:00" : iso); return `${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`; };
const oggiIso = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const giorniA = (iso) => Math.round((new Date(iso + "T00:00") - new Date(oggiIso() + "T00:00")) / 86400000);
const oraDa = (iso) => (iso && iso.length > 10 ? iso.slice(11, 16) : "");
const senzaEst = (n) => n.replace(/\.[a-z0-9]{1,5}$/i, "");

function iconaFile(d) {
  const m = d.mime || "", n = (d.nome || "").toLowerCase();
  if (m.includes("pdf")) return "📕";
  if (m.startsWith("image/")) return "🖼️";
  if (m.startsWith("video/")) return "🎞️";
  if (m.startsWith("audio/")) return "🎧";
  if (/\.(docx?|odt|pages|rtf)$/.test(n)) return "📝";
  if (/\.(xlsx?|ods|numbers|csv)$/.test(n)) return "📊";
  if (/\.(zip|rar|7z)$/.test(n)) return "🗜️";
  if (/\.url$/.test(n)) return "🔗";
  if (m.startsWith("text/")) return "📄";
  return "📎";
}
const urlFile = (d, scarica) => (LOC ? d._url : `/api/documenti/${d.id}/file${scarica ? "?scarica=1" : ""}`);
const urlMini = (d) => (LOC ? d._url : `/api/documenti/${d.id}/miniatura`);

function tagScadenza(iso) {
  if (!iso) return "";
  const g = giorniA(iso);
  if (g < 0) return `<span class="tag danger">Scaduto il ${dataIt(iso)}</span>`;
  if (g === 0) return `<span class="tag danger">Scade oggi</span>`;
  if (g <= 30) return `<span class="tag warn">Scade tra ${g} giorn${g === 1 ? "o" : "i"}</span>`;
  return `<span class="tag ok">Scade il ${dataIt(iso)}</span>`;
}
async function copia(testo, cosa = "Copiato") {
  try { await navigator.clipboard.writeText(testo); }
  catch { const t = document.createElement("textarea"); t.value = testo; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
  toast("✅ " + cosa);
}
/* Condividi / salva su File un file (foglio di condivisione di iPhone) */
async function condividiFile(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === "AbortError") return false; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  return true;
}
async function fileDi(d) {
  const blob = LOC ? await window.LOCALE.blobDoc(d.id) : await (await fetch(urlFile(d))).blob();
  return new File([blob], d.nome, { type: d.mime || blob.type });
}

/* ================================================================== fogli modali */
function foglio(html, { onClose, classe = "" } = {}) {
  const v = document.createElement("div");
  v.className = "velo";
  v.innerHTML = `<div class="foglio ${classe}" role="dialog"><div class="maniglia"></div>${html}</div>`;
  const h3 = v.querySelector(".foglio > h3"), primo = h3?.firstChild;
  if (primo?.nodeType === 3) primo.textContent = togliEmoji(primo.textContent);
  const chiudi = () => { v.remove(); onClose && onClose(); };
  v.addEventListener("click", (e) => { if (e.target === v || e.target.closest("[data-chiudi]")) chiudi(); });
  document.body.appendChild(v);
  v.chiudi = chiudi;
  return v;
}
const xBtn = `<button class="iconbtn x" data-chiudi aria-label="Chiudi">✕</button>`;

function conferma(testo, etichetta = "Elimina", spiegazione = "") {
  return new Promise((res) => {
    const v = foglio(`<h3>${esc(testo)}</h3>${spiegazione ? `<p class="muted" style="margin-top:-6px">${spiegazione}</p>` : ""}
      <div class="riga"><button class="btn sec" data-chiudi>Annulla</button><button class="btn danger" id="ok">${esc(etichetta)}</button></div>`, { onClose: () => res(false) });
    $("#ok", v).onclick = () => { res(true); v.remove(); };
  });
}
function chiedi(titolo, valore = "", { tipo = "text", etichetta = "Salva", placeholder = "", aiuto = "" } = {}) {
  return new Promise((res) => {
    const v = foglio(`<h3>${esc(titolo)} ${xBtn}</h3><form>${aiuto ? `<p class="muted small" style="margin-top:-8px">${aiuto}</p>` : ""}
      <input type="${tipo}" id="val" value="${esc(valore)}" placeholder="${esc(placeholder)}">
      <div style="height:12px"></div><button class="btn block">${esc(etichetta)}</button></form>`, { onClose: () => res(null) });
    $("form", v).onsubmit = (e) => { e.preventDefault(); res($("#val", v).value); v.remove(); };
    if (tipo !== "date") setTimeout(() => $("#val", v).focus(), 80);
  });
}

/* ================================================================== cartelle */
async function caricaCartelle() {
  const r = await api("/api/cartelle");
  S.cartelle = r.cartelle; S.daSmistare = r.da_smistare; S.byId = {}; S.figli = {};
  for (const c of r.cartelle) { S.byId[c.id] = c; (S.figli[c.padre ?? "root"] ||= []).push(c); }
  const b = $("#badge-smistare"); b.hidden = !S.daSmistare; b.textContent = S.daSmistare;
}
function radice(c) { while (c && c.padre != null) c = S.byId[c.padre]; return c; }
function coloreCartella(c) { const i = (S.figli.root || []).indexOf(radice(c)); return COLORI[(i < 0 ? 0 : i) % COLORI.length]; }
function percorso(id) { const out = []; let c = S.byId[id]; while (c) { out.unshift(c); c = S.byId[c.padre]; } return out; }
const nomePercorso = (id, n = 3) => percorso(id).slice(-n).map((p) => p.nome).join(" › ");

function htmlCartelle(lista) {
  return `<div class="griglia">${lista.map((c) => {
    const info = [c.sottocartelle ? `${c.sottocartelle} cartell${c.sottocartelle === 1 ? "a" : "e"}` : "", c.totale ? `${c.totale} document${c.totale === 1 ? "o" : "i"}` : ""].filter(Boolean).join(" · ") || "Vuota";
    return `<a class="cartella" href="#/c/${c.id}" style="--c:${coloreCartella(c)}"><div class="ico">${esc(c.icona)}</div>
      <div class="nome">${esc(c.nome)}</div><div class="info">${info}</div></a>`;
  }).join("")}</div>`;
}

function sceltaCartella(titolo, { attuale = null, consentiRadice = false, escludi = null, etichetta = "Scegli questa" } = {}) {
  return new Promise((res) => {
    const aperte = new Set(percorso(attuale).map((c) => c.id));
    let sel = attuale;
    const v = foglio(`<h3>${esc(titolo)} ${xBtn}</h3><p class="muted small" style="margin:-8px 4px 10px">Tocca una cartella per aprirla e sceglierla.</p>
      <div class="card albero" id="alb"></div>
      <div style="height:12px"></div><div class="riga"><button class="btn sec" id="nuova">＋ Nuova</button><button class="btn" id="ok">${esc(etichetta)}</button></div>`,
      { onClose: () => res(undefined) });
    const disegna = () => {
      const nodo = (c, liv) => {
        if (escludi && percorso(c.id).some((p) => p.id === escludi)) return "";
        const figli = S.figli[c.id] || [], ap = aperte.has(c.id);
        return `<div class="nodo ${sel === c.id ? "sel" : ""}" data-id="${c.id}" style="padding-left:${8 + liv * 20}px">
          <span class="freccia ${ap ? "aperta" : ""}" data-fr="${c.id}">${figli.length ? "▶" : ""}</span><span>${esc(c.icona)}</span>
          <span style="flex:1">${esc(c.nome)}</span>${sel === c.id ? "<b style='color:var(--accent)'>✓</b>" : ""}</div>${ap ? figli.map((f) => nodo(f, liv + 1)).join("") : ""}`;
      };
      $("#alb", v).innerHTML = (consentiRadice ? `<div class="nodo ${sel === null ? "sel" : ""}" data-id=""><span class="freccia"></span>🏠<span style="flex:1">Pagina principale</span>${sel === null ? "✓" : ""}</div>` : "") +
        (S.figli.root || []).map((c) => nodo(c, 0)).join("");
      $("#ok", v).textContent = sel != null ? `${etichetta}: ${S.byId[sel].nome}` : etichetta;
    };
    $("#alb", v).onclick = (e) => {
      const n = e.target.closest(".nodo"); if (!n) return;
      const id = n.dataset.id ? +n.dataset.id : null;
      const kids = id != null && (S.figli[id] || []).length;
      if (e.target.dataset.fr && kids) { aperte.has(id) ? aperte.delete(id) : aperte.add(id); } else { sel = id; if (kids) aperte.add(id); }
      disegna();
    };
    $("#ok", v).onclick = () => { if (sel === null && !consentiRadice) return toast("Scegli una cartella"); res(sel); v.remove(); };
    $("#nuova", v).onclick = async () => {
      const nome = await chiedi(sel ? `Nuova cartella dentro “${S.byId[sel].nome}”` : "Nuova cartella principale", "", { placeholder: "Es. Moto, Oculista, Polizza casa…" });
      if (!nome) return;
      const r = await api("/api/cartelle", { method: "POST", json: { nome, padre: sel } });
      await caricaCartelle(); if (sel) aperte.add(sel); sel = r.id; disegna();
    };
    disegna();
  });
}

/* ================================================================== suggerimenti di cartella */
const REGOLE = [
  [/contratto d.?affitto|locazione|contratto di affitto/, /^contratto d.affitto/], [/ricevuta.*affitto|affitto .*(?:pagato|ricevuta)|canone/, /^ricevute affitto/],
  [/rogito|\batto\b|mutuo|compravendita/, /^atto e mutuo/], [/condominio|condominial|amministratore/, /^condominio/],
  [/curriculum|\bcv\b|resume|europass/, /^curriculum/], [/fototessera|foto tessera|foto-tessera|passport photo/, /^fototessera/],
  [/bollo/, /^bollo/], [/assicura|polizza|rca\b|quietanza/, /^assicurazione/], [/revision/, /^revisione/],
  [/libretto|carta di circolazione/, /^libretto/], [/tagliando|manutenz|officina|gomme/, /^manutenzione/],
  [/analisi|emocromo|sangue|prelievo|laboratorio/, /^analisi del sangue/],
  [/panoramica|ortopan|rx.*dent|radiograf.*dent|dentist|odonto/, /^radiografie denti/],
  [/referto|visita|lettera di dimissione/, /^referti/], [/ecograf|risonanza|\btac\b|radiograf|\brx\b/, /^esami e radiografie/],
  [/ricetta|farmac/, /^ricette/], [/vaccin|green ?pass/, /^vaccini/],
  [/bolletta|enel|\bluce\b|\bgas\b|acqua|\btari\b|hera|a2a|iren|eni plenitude|tim\b|fastweb|vodafone|wind/, /^bollette/], [/contratto|affitto/, /^contratt/],
  [/garanzia|scontrino|fattura/, /^garanzie/], [/busta ?paga|buste paga|cedolino|\bbp\b/, /^buste paga/], [/contratto di lavoro|assunzione|contratto/, /^contratt/], [/\b730\b|redditi|\bf24\b|\bcud\b|certificazione unica/, /^dichiarazione/],
  [/carta d.?identit|\bcie\b/, /^carta d/], [/patente/, /^patente/], [/passaporto/, /^passaporto/], [/tessera sanitaria|codice fiscale/, /^tessera sanitaria/],
];
function suggerimenti(testo) {
  const n = (testo || "").toLowerCase().replace(/[_\-.]+/g, " ");
  const moto = /moto|scooter|ciclomotore/.test(n), auto = /\bauto\b|macchina|vettura/.test(n);
  for (const [chiave, cartella] of REGOLE) {
    if (!chiave.test(n)) continue;
    let c = S.cartelle.filter((x) => cartella.test(x.nome.toLowerCase()));
    const sotto = (x, nome) => percorso(x.id).some((p) => p.nome.toLowerCase() === nome);
    if (moto) c = c.filter((x) => !sotto(x, "auto"));
    if (auto) c = c.filter((x) => !sotto(x, "motorino"));
    if (c.length) return c.slice(0, 3);
  }
  return [];
}
const conScadenza = (id) => id != null && /bollo|assicura|revision|patente|carta d|passaporto|tessera|polizz|garanzi|contratt/i.test(percorso(id).map((p) => p.nome).join(" "));

/* ================================================================== aggiungere documenti */
function scegliFile({ cartella = null, foto = false, dopo } = {}) {
  const inp = $("#file-input");
  inp.value = ""; inp.accept = foto ? "image/*" : "";
  foto ? inp.setAttribute("capture", "environment") : inp.removeAttribute("capture");
  inp.onchange = () => inp.files.length && doveSalvo([...inp.files], { cartella, dopo });
  inp.click();
}

/* Foglio “Salva documento”: dove lo metto? quando scade? */
function doveSalvo(files, { cartella = null, dopo } = {}) {
  const uno = files.length === 1;
  const sugg = suggerimenti(files.map((f) => f.name).join(" "));
  let dest = cartella ?? (sugg.length === 1 ? sugg[0].id : null);
  const anteprima = files[0].type.startsWith("image/") ? `<img src="${URL.createObjectURL(files[0])}" alt="">` : `<span>${iconaFile({ mime: files[0].type, nome: files[0].name })}</span>`;
  const v = foglio(`<h3>Salva documento ${xBtn}</h3>
    <div class="salva-testa"><div class="salva-thumb">${anteprima}</div>
      <div style="flex:1;min-width:0">${uno ? `<label class="campo" style="margin:0"><span>Nome</span><input type="text" id="s-nome" value="${esc(senzaEst(files[0].name))}"></label>`
        : `<b>${files.length} file</b><div class="muted small">${dimensione(files.reduce((a, f) => a + f.size, 0))}</div>`}</div></div>
    <div class="etichetta">📁 Dove lo salvo?</div>
    <button class="dest" id="s-dest"></button>
    <div class="chips" id="s-sugg" style="margin-top:8px"></div>
    <div id="s-scad"></div>
    <button class="btn block" id="s-ok" style="margin-top:14px">Salva</button>
    ${cartella == null ? `<button class="btn sec block" id="s-dopo" style="margin-top:8px">Decido dopo (va in “Da smistare”)</button>` : ""}`);
  const disegna = () => {
    $("#s-dest", v).innerHTML = dest != null
      ? `<span class="ico" style="--c:${coloreCartella(S.byId[dest])}">${esc(S.byId[dest].icona)}</span><span style="flex:1;text-align:left"><b>${esc(S.byId[dest].nome)}</b><br><span class="muted small">${esc(nomePercorso(dest, 4))}</span></span><span class="muted">Cambia ›</span>`
      : `<span class="ico">📂</span><span style="flex:1;text-align:left"><b>Scegli una cartella</b><br><span class="muted small">Tocca per vedere tutte le cartelle</span></span><span class="muted">›</span>`;
    $("#s-sugg", v).innerHTML = sugg.filter((c) => c.id !== dest).map((c) => `<button class="chip" data-id="${c.id}">✨ ${esc(nomePercorso(c.id, 2))}</button>`).join("");
    const mostra = conScadenza(dest);
    const val = $("#s-data", v)?.value || "";
    $("#s-scad", v).innerHTML = mostra || val
      ? `<label class="campo" style="margin-top:14px"><span>⏰ Quando scade? <i class="muted">(facoltativo, ti avviso prima)</i></span><input type="date" id="s-data" value="${esc(val)}"></label>`
      : `<button class="link-btn" id="s-agg-scad">＋ Aggiungi una data di scadenza</button>`;
    $("#s-agg-scad", v) && ($("#s-agg-scad", v).onclick = () => { $("#s-scad", v).innerHTML = `<label class="campo" style="margin-top:14px"><span>⏰ Quando scade?</span><input type="date" id="s-data"></label>`; });
  };
  $("#s-dest", v).onclick = async () => { const c = await sceltaCartella("Dove lo salvo?", { attuale: dest }); if (c !== undefined) { dest = c; disegna(); } };
  $("#s-sugg", v).onclick = (e) => { const b = e.target.closest("[data-id]"); if (b) { dest = +b.dataset.id; disegna(); } };
  const salva = async (cart) => {
    const nome = uno ? $("#s-nome", v).value.trim() : null;
    const scadenza = $("#s-data", v)?.value || null;
    v.remove();
    await caricaFile(files, { cartella: cart, scadenza, nome });
    dopo && dopo();
  };
  $("#s-ok", v).onclick = () => { if (dest == null) return $("#s-dest", v).click(); salva(dest); };
  $("#s-dopo", v) && ($("#s-dopo", v).onclick = () => salva(null));
  disegna();
}

async function caricaFile(files, { cartella = null, scadenza = null, nome = null } = {}) {
  const v = foglio(`<h3>Salvataggio…</h3><p class="muted">${files.length} file · ${dimensione(files.reduce((a, f) => a + f.size, 0))}</p><div class="progresso"><div id="pb"></div></div>`);
  const fine = async (ok, msg) => {
    v.remove();
    if (ok) { toast(`✅ Salvat${files.length === 1 ? "o" : "i"} ${cartella != null ? "in " + S.byId[cartella].nome : "in Da smistare"}${scadenza ? " · ⏰ promemoria impostato" : ""}`); await caricaCartelle(); }
    else toast("⚠️ " + msg);
  };
  if (LOC) {
    $("#pb", v).style.width = "60%";
    try { svuotaMemoria(); await window.LOCALE.carica(files, { cartella, scadenza, nome }); svuotaMemoria(); await fine(true); }
    catch (e) { await fine(false, e.name === "QuotaExceededError" ? "Spazio esaurito sul telefono" : e.message); }
    return;
  }
  await new Promise((res) => {
    const fd = new FormData();
    svuotaMemoria();
    files.forEach((f) => fd.append("file", f, f.name));
    if (cartella != null) fd.append("cartella", cartella);
    if (scadenza) fd.append("scadenza", scadenza);
    if (nome) fd.append("nome", nome);
    const x = new XMLHttpRequest();
    x.open("POST", "/api/documenti");
    x.upload.onprogress = (e) => e.lengthComputable && ($("#pb", v).style.width = (e.loaded / e.total) * 100 + "%");
    x.onload = async () => {
      if (x.status < 300) await fine(true);
      else { let m = "Errore nel salvataggio"; try { m = JSON.parse(x.responseText).errore; } catch { /* */ } await fine(false, m); }
      res();
    };
    x.onerror = async () => { await fine(false, "Server non raggiungibile"); res(); };
    x.send(fd);
  });
}

/* trascina e rilascia (computer) */
let dragN = 0;
addEventListener("dragenter", (e) => { if (S.stato?.accesso && e.dataTransfer?.types?.includes("Files")) { dragN++; $("#drop").hidden = false; } });
addEventListener("dragleave", () => { if (--dragN <= 0) { dragN = 0; $("#drop").hidden = true; } });
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  e.preventDefault(); dragN = 0; $("#drop").hidden = true;
  const files = [...(e.dataTransfer?.files || [])]; if (!files.length) return;
  const m = location.hash.match(/^#\/c\/(\d+)/);
  doveSalvo(files, { cartella: m ? +m[1] : null, dopo: render });
});

function fab(cartella, dopo) {
  const b = document.createElement("button"); b.className = "fab"; b.innerHTML = "<span>＋</span>"; b.setAttribute("aria-label", "Aggiungi");
  b.onclick = () => {
    b.classList.add("aperto"); setTimeout(() => b.classList.remove("aperto"), 600);
    const v = foglio(`<h3>Aggiungi ${cartella != null ? `in ${esc(S.byId[cartella].nome)}` : ""} ${xBtn}</h3><div class="azioni-grandi">
      <button data-m="foto"><span>📷</span>Fotografa un documento</button>
      <button data-m="file"><span>📄</span>Scegli un file o una foto</button>
      ${cartella !== undefined ? `<button data-m="cartella"><span>📁</span>Nuova cartella</button>` : ""}
    </div>`);
    v.addEventListener("click", async (e) => {
      const m = e.target.closest("[data-m]")?.dataset.m; if (!m) return; v.remove();
      if (m === "file" || m === "foto") scegliFile({ cartella: cartella ?? null, foto: m === "foto", dopo });
      if (m === "cartella") {
        const nome = await chiedi("Nome della nuova cartella", "", { placeholder: "Es. Moto, Oculista, Polizza casa…" }); if (!nome) return;
        await api("/api/cartelle", { method: "POST", json: { nome, padre: cartella ?? null } });
        await caricaCartelle(); toast("📁 Cartella creata"); dopo && dopo();
      }
    });
  };
  app.appendChild(b);
}

/* ================================================================== documenti */
function htmlDocs(docs, { mostraCartella = false, suggerisci = false } = {}) {
  if (!docs.length) return "";
  return `<div class="lista">${docs.map((d) => {
    const thumb = (d.mime || "").startsWith("image/") ? `<img loading="lazy" decoding="async" src="${urlMini(d)}" alt="" onerror="this.replaceWith('🖼️')">` : iconaFile(d);
    const sub = [mostraCartella ? (d.cartella ? "📁 " + esc(d.nome_cartella) : "📥 Da smistare") : "", dataIt(d.creato), dimensione(d.dimensione)].filter(Boolean).join(" · ");
    const sg = suggerisci ? suggerimenti(d.nome + " " + (d.note || "")) : [];
    return `<div class="voce" data-doc="${d.id}"><div class="thumb">${thumb}</div><div class="corpo"><div class="tit">${esc(d.nome)}</div>
      <div class="sub">${sub}</div>${d.scadenza ? `<div style="margin-top:4px">${tagScadenza(d.scadenza)}</div>` : ""}
      ${suggerisci ? `<div class="sugg-riga">${sg.map((c) => `<button class="sugg" data-sposta="${d.id}" data-in="${c.id}">✨ ${esc(nomePercorso(c.id, 2))}</button>`).join("")}<button class="sugg altro" data-scegli="${d.id}">📁 Scegli cartella</button></div>` : ""}
      </div><div class="dx">›</div></div>`;
  }).join("")}</div>`;
}
function collegaDocs(el, docs, ricarica) {
  el.addEventListener("click", async (e) => {
    const sp = e.target.closest("[data-sposta]"), sc = e.target.closest("[data-scegli]");
    if (sp || sc) {
      e.stopPropagation();
      const id = +(sp || sc).dataset[sp ? "sposta" : "scegli"];
      const dest = sp ? +sp.dataset.in : await sceltaCartella("Sposta in…", { etichetta: "Sposta qui" });
      if (dest === undefined) return;
      await api(`/api/documenti/${id}`, { method: "PATCH", json: { sposta: true, cartella: dest } });
      toast("📁 Spostato in " + S.byId[dest].nome); await caricaCartelle(); ricarica && ricarica(); return;
    }
    const v = e.target.closest("[data-doc]"); if (!v) return;
    const d = docs.find((x) => x.id === +v.dataset.doc); if (d) apriDoc(d, ricarica);
  });
}

/* Visualizzatore a schermo intero */
function visore(d) {
  const m = d.mime || "";
  let corpo = `<div class="vuoto" style="color:#fff"><span class="big">${iconaFile(d)}</span>Anteprima non disponibile per questo tipo di file.<br>Usa “Condividi” per aprirlo con un'altra app.</div>`;
  if (m.startsWith("image/")) corpo = `<img src="${urlFile(d)}" alt="">`;
  else if (m.includes("pdf") || m.startsWith("text/") || m.startsWith("video/") || m.startsWith("audio/"))
    corpo = m.startsWith("video/") ? `<video src="${urlFile(d)}" controls playsinline></video>` : m.startsWith("audio/") ? `<audio src="${urlFile(d)}" controls></audio>` : `<iframe src="${urlFile(d)}" title="Documento"></iframe>`;
  const v = document.createElement("div");
  v.className = "visore";
  v.innerHTML = `<div class="visore-barra"><button class="vbtn" data-x>✕ Chiudi</button><span class="vtit">${esc(d.nome)}</span><button class="vbtn" data-sh>📤</button></div><div class="visore-corpo">${corpo}</div>`;
  v.querySelector("[data-x]").onclick = () => v.remove();
  v.querySelector("[data-sh]").onclick = async () => condividiFile(await fileDi(d));
  document.body.appendChild(v);
}

function apriDoc(d, ricarica) {
  const m = d.mime || "";
  const prev = m.startsWith("image/") ? `<img src="${urlMini(d)}" alt="">` : `<div class="big">${iconaFile(d)}</div>`;
  const perc = d.cartella ? percorso(d.cartella).map((c) => esc(c.nome)).join(" › ") : "📥 Da smistare";
  const v = foglio(`<h3><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.nome)}</span> ${xBtn}</h3>
    <div class="anteprima-doc" data-a="apri">${prev}<div class="tocca">Tocca per aprire</div></div>
    <p class="small muted" style="margin:12px 4px 6px">${perc} · aggiunto il ${dataIt(d.creato)} · ${dimensione(d.dimensione)}</p>
    ${d.scadenza ? `<p style="margin:0 4px 8px">${tagScadenza(d.scadenza)}</p>` : ""}
    ${d.note ? `<div class="card small" style="margin-bottom:8px;white-space:pre-wrap">${esc(d.note)}</div>` : ""}
    <button class="btn block" data-a="apri">👁️ Apri documento</button>
    <div class="azioni">
      <button class="btn sec" data-a="condividi">📤 Condividi / Salva su File</button>
      <button class="btn sec" data-a="sposta">📁 Sposta</button>
      <button class="btn sec" data-a="rinomina">✏️ Rinomina</button>
      <button class="btn sec" data-a="scadenza">⏰ ${d.scadenza ? "Cambia scadenza" : "Aggiungi scadenza"}</button>
      <button class="btn sec" data-a="note">🗒️ Note</button>
      <button class="btn danger" data-a="elimina">🗑️ Elimina</button>
    </div>`);
  const fatto = async (msg) => { v.remove(); toast(msg); await caricaCartelle(); ricarica && ricarica(); };
  v.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    try {
      if (a === "apri") visore(d);
      else if (a === "sposta") {
        const dest = await sceltaCartella("Sposta in…", { attuale: d.cartella, etichetta: "Sposta qui" }); if (dest === undefined) return;
        await api(`/api/documenti/${d.id}`, { method: "PATCH", json: { sposta: true, cartella: dest } }); fatto("📁 Spostato in " + S.byId[dest].nome);
      } else if (a === "rinomina") {
        const n = await chiedi("Rinomina", d.nome); if (!n) return;
        await api(`/api/documenti/${d.id}`, { method: "PATCH", json: { nome: n } }); fatto("✏️ Rinominato");
      } else if (a === "note") {
        const n = await chiedi("Note", d.note || "", { placeholder: "Es. numero polizza, importo, targa…" }); if (n === null) return;
        await api(`/api/documenti/${d.id}`, { method: "PATCH", json: { note: n } }); fatto("🗒️ Note salvate");
      } else if (a === "scadenza") {
        const n = await chiedi("Quando scade?", d.scadenza || "", { tipo: "date", etichetta: "Salva", aiuto: "Lascia vuoto per togliere la scadenza." }); if (n === null) return;
        await api(`/api/documenti/${d.id}`, { method: "PATCH", json: n ? { scadenza: n } : { togli_scadenza: true } });
        fatto(n ? "⏰ Scadenza salvata" : "Scadenza rimossa");
      } else if (a === "elimina") {
        if (!(await conferma(`Eliminare “${d.nome}”?`, "Elimina", "Il documento verrà cancellato definitivamente."))) return;
        await api(`/api/documenti/${d.id}`, { method: "DELETE" }); fatto("🗑️ Eliminato");
      } else if (a === "condividi") await condividiFile(await fileDi(d));
    } catch (err) { if (err.name !== "AbortError") toast("⚠️ " + err.message); }
  });
}

/* ================================================================== calendario dell'iPhone */
function isoConFuso(local) {
  const d = new Date(local), off = -d.getTimezoneOffset(), s = off >= 0 ? "+" : "-", a = Math.abs(off);
  return `${local.length === 16 ? local + ":00" : local}${s}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}
/* Calendario dell'iPhone: si apre il file dell'evento, iOS lo mostra e basta toccare "Aggiungi" */
const fileCalAuto = () => memo.get("cal-file") !== "no";
const calAutomatico = fileCalAuto;
function aggiungiAlCalendario(a) { apriIcs(a); }
function apriIcs(a) {
  if (LOC) location.href = window.LOCALE.icsUrl(a);
  else location.href = `/api/appuntamenti/${(Array.isArray(a) ? a[0] : a).id}.ics`;
}
const passo = (n, html) => `<div class="passo"><div class="num">${n}</div><div style="flex:1;min-width:0">${html}</div></div>`;
const cod = (t) => `<div class="codice"><span>${esc(t)}</span><button data-cp="${esc(t)}">Copia</button></div>`;

/* ================================================================== VISTE */
function bannerInstalla() {
  if (!IOS || STANDALONE || sessionStorage.getItem("no-installa")) return "";
  return `<div class="avviso install"><div class="av-ico">${svg("telefono")}</div>
    <div style="flex:1"><b>Installa LifeApp sulla Home</b>
      <div class="small">Tocca <b>Condividi</b> <span class="ios-share">⎙</span> → <b>Aggiungi alla schermata Home</b>.${LOC ? " Poi apri LifeApp sempre dall'icona: lì i documenti restano al sicuro." : ""}</div>
      <button class="link-btn" id="non-ora">Più tardi</button></div></div>`;
}


/* Prossime cose da fare: solo gli appuntamenti in arrivo, in ordine di tempo */
const isoLocale = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
async function prossimeCose(max = 6) {
  const appts = await api("/api/appuntamenti");
  return appts.map((a) => { const g = GRUPPI_APP[gruppoDi(a.categoria)];
    return { tipo: "app", data: a.inizio.slice(0, 10), ora: a.tutto_il_giorno ? "" : oraDa(a.inizio), titolo: a.titolo, ico: a.icona || g.ico, col: g.col, etichetta: g.nome, rif: a }; })
    .sort((a, b) => (a.data + (a.ora || "00:00")).localeCompare(b.data + (b.ora || "00:00"))).slice(0, max);
}
function htmlProssime(lista) {
  if (!lista.length) return `<a class="card vuoto-mini" href="#/agenda">✨ Niente in programma. <b>Aggiungi un appuntamento →</b></a>`;
  return `<div class="lista prossime">${lista.map((x, i) => {
    const d = new Date(x.data + "T00:00"), g = giorniA(x.data);
    const quando = g < 0 ? `<span class="tag danger">${-g === 1 ? "Ieri" : `${-g} giorni fa`}</span>` : g === 0 ? `<span class="tag danger">Oggi</span>` : g === 1 ? `<span class="tag warn">Domani</span>` : `<span class="tag">Tra ${g} giorni</span>`;
    return `<div class="voce" data-pc="${i}"><div class="datebox" style="--c:${x.col}"><div class="m">${MESI[d.getMonth()]}</div><div class="g">${d.getDate()}</div></div>
      <div class="corpo"><div class="tit">${esc(x.ico)} ${esc(x.titolo)}</div><div class="sub">${GIORNI[d.getDay()]}${x.ora ? " · " + x.ora : ""} · ${esc(x.etichetta)}</div></div>${quando}</div>`;
  }).join("")}</div>`;
}
function collegaProssime(el, lista, ricarica) {
  el && el.addEventListener("click", (e) => {
    const v = e.target.closest("[data-pc]"); if (!v) return;
    const x = lista[+v.dataset.pc];
    if (x.tipo === "app") apriAppuntamento(x.rif, ricarica);
    if (x.tipo === "scad") apriDoc(x.rif, ricarica);
    if (x.tipo === "comp") modificaVoceDiario(x.rif, ricarica);
  });
}

/* ================================================================== FILTRI APPUNTAMENTI (Home e Calendario) */
/* All'inizio sono tutti accesi: toccandone uno lo spegni, e vedi solo le categorie rimaste accese. */
const filtriApp = () => { try { const s = JSON.parse(memo.get("filtri-app") || "null"); return Array.isArray(s) ? s.filter((k) => GRUPPI_APP[k]) : Object.keys(GRUPPI_APP); } catch { return Object.keys(GRUPPI_APP); } };
function htmlFiltriApp(conte = {}) {
  const on = filtriApp(), tutti = on.length === Object.keys(GRUPPI_APP).length;
  return `<div class="filtri-app">${Object.entries(GRUPPI_APP).map(([k, v]) => `<button type="button" class="fchip ${on.includes(k) ? "on" : ""}" data-fa="${k}" style="--c:${v.col}" aria-pressed="${on.includes(k)}"><i></i>${v.nome}${conte[k] ? `<b>${conte[k]}</b>` : ""}</button>`).join("")}
    ${tutti ? "" : `<button type="button" class="fchip reset" data-fa="*">Mostra tutti</button>`}</div>`;
}
function collegaFiltriApp(el, dopo) {
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fa]"); if (!b) return;
    const k = b.dataset.fa; let on = filtriApp();
    on = k === "*" ? Object.keys(GRUPPI_APP) : on.includes(k) ? on.filter((x) => x !== k) : [...on, k];
    memo.set("filtri-app", JSON.stringify(on)); dopo();
  });
}
const vociProssime = (l) => l.map((a) => { const g = GRUPPI_APP[gruppoDi(a.categoria)];
  return { tipo: "app", data: a.inizio.slice(0, 10), ora: a.tutto_il_giorno ? "" : oraDa(a.inizio), titolo: a.titolo, ico: a.icona || g.ico, col: g.col, etichetta: g.nome, rif: a }; });

/* ------------------------------------------------------------------ LA GIORNATA: 24 ore, con gli impegni colorati */
const ORA_PX = 42;
/* gli appuntamenti giorno per giorno (quelli di più giorni compaiono in ognuno) */
function appPerGiorno(lista) {
  const m = {};
  lista.forEach((a) => { let d = a.inizio.slice(0, 10); const f = (a.fine || a.inizio).slice(0, 10); for (let i = 0; i < 62 && d <= f; i++) { (m[d] ||= []).push(a); d = piuGiorni(d, 1); } });
  return m;
}
/* minuti occupati nel giorno g: null se è "tutto il giorno" */
function fasciaApp(a, g) {
  if (a.tutto_il_giorno || !a.inizio.includes("T")) return null;
  const d0 = a.inizio.slice(0, 10), fine = a.fine && a.fine.includes("T") ? a.fine : null, d1 = fine ? fine.slice(0, 10) : d0;
  const da = d0 < g ? 0 : minutiDi(oraDa(a.inizio));
  let al = d1 > g ? 1440 : fine ? minutiDi(oraDa(fine)) : da + 60;
  if (d0 < g && d1 > g) return null;   // dura tutto il giorno
  if (al <= da) al = Math.min(1440, da + 30);
  return { da, al };
}
const testoNote = (t) => String(t || "").replace(/^Documento in LifeApp$/, "").trim();
function htmlGiornata(g, lista, { frecce = true } = {}) {
  const d = new Date(g + "T00:00"), rel = giorniA(g);
  const quando = rel === 0 ? "Oggi" : rel === 1 ? "Domani" : rel === -1 ? "Ieri" : "";
  const tutto = [], ore = [];
  lista.forEach((a) => { const f = fasciaApp(a, g); if (f) ore.push({ a, ...f }); else tutto.push(a); });
  ore.sort((x, y) => x.da - y.da || y.al - x.al);
  // impegni sovrapposti: uno accanto all'altro
  let gruppo = [], fineGruppo = -1;
  const chiudi = () => { const n = Math.max(...gruppo.map((x) => x.col + 1)); gruppo.forEach((x) => (x.n = n)); gruppo = []; };
  ore.forEach((x) => {
    if (x.da >= fineGruppo && gruppo.length) chiudi();
    const occupate = gruppo.filter((y) => y.al > x.da).map((y) => y.col);
    x.col = 0; while (occupate.includes(x.col)) x.col++;
    gruppo.push(x); fineGruppo = Math.max(fineGruppo, x.al);
  });
  if (gruppo.length) chiudi();
  const minuti = ore.reduce((t, x) => t + (x.al - x.da), 0);
  const riassunto = !lista.length ? "Giornata libera" : [ore.length ? `${ore.length} impegn${ore.length === 1 ? "o" : "i"} · ${minuti >= 60 ? `${dec(minuti / 60, minuti % 60 ? 1 : 0)} or${minuti === 60 ? "a" : "e"}` : `${minuti} min`}` : "", tutto.length ? `${tutto.length} avvis${tutto.length === 1 ? "o" : "i"}` : ""].filter(Boolean).join(" · ");
  const col = (a) => GRUPPI_APP[gruppoDi(a.categoria)].col;
  const dett = (a) => [a.luogo ? esc(a.luogo) : "", testoNote(a.note) ? esc(testoNote(a.note)) : ""].filter(Boolean);
  const adesso = new Date(), oraMin = adesso.getHours() * 60 + adesso.getMinutes();
  return `<div class="giornata" data-giorno="${g}">
    <div class="gg-testa">
      <div class="gg-titolo"><b>${GIORNI[d.getDay()][0].toUpperCase() + GIORNI[d.getDay()].slice(1)} ${d.getDate()} ${MESI_L[d.getMonth()]}</b>${quando ? ` <span class="tag">${quando}</span>` : ""}<small>${riassunto}</small></div>
      ${frecce ? `<button type="button" class="gg-freccia" data-gg="-1" aria-label="Giorno prima">‹</button><button type="button" class="gg-freccia" data-gg="1" aria-label="Giorno dopo">›</button>` : ""}
      <button type="button" class="gg-piu" id="cg-nuovo" aria-label="Aggiungi un impegno">${svg("piu")}</button>
    </div>
    ${tutto.length ? `<div class="gg-tutto"><div class="gg-et">Tutto il giorno</div>${tutto.map((a) => `<div class="cg-app gg-avviso ${a.completato ? "fatto" : ""}" data-app="${a.id}" style="--c:${col(a)}">
        <button type="button" class="cg-spunta" data-fatto="${a.id}" aria-label="${a.completato ? "Segna come da fare" : "Segna come fatto"}">${a.completato ? "✓" : ""}</button>
        <div class="cg-corpo"><b>${esc(a.titolo)}${a.allegati ? ` <i class="clip">📎${a.allegati}</i>` : ""}</b><span>${[GRUPPI_APP[gruppoDi(a.categoria)].nome, ...dett(a)].join(" · ")}</span></div><span class="dx">›</span></div>`).join("")}</div>` : ""}
    ${!lista.length ? `<button type="button" class="cg-vuoto" id="cg-vuoto"><b>Giornata libera</b><span class="small muted">Tocca per aggiungere un impegno</span></button>`
    : `<div class="gg-ore" style="--ora:${ORA_PX}px" role="list" aria-label="Le 24 ore della giornata">
      ${Array.from({ length: 24 }, (_, h) => `<button type="button" class="gg-ora" data-ora="${h}" aria-label="Aggiungi alle ${h}:00"><span>${String(h).padStart(2, "0")}</span></button>`).join("")}
      ${ore.map(({ a, da, al, col: c, n }) => {
        const alto = Math.max(22, ((al - da) / 60) * ORA_PX - 2), basso = alto < 40;
        return `<div role="listitem" class="gg-ev cg-app ${a.completato ? "fatto" : ""} ${basso ? "basso" : ""}" data-app="${a.id}" style="--c:${col(a)};top:${(da / 60) * ORA_PX + 1}px;height:${alto}px;--col:${c};--n:${n}">
          <b>${esc(a.titolo)}${a.allegati ? ` <i class="clip">📎${a.allegati}</i>` : ""}</b>
          <span>${hhmm(da)}–${al >= 1440 ? "24:00" : hhmm(al)}${dett(a).length ? " · " + dett(a)[0] : ""}</span>${dett(a)[1] && alto > 62 ? `<i>${dett(a)[1]}</i>` : ""}</div>`;
      }).join("")}
      ${rel === 0 ? `<div class="gg-adesso" style="top:${(oraMin / 60) * ORA_PX}px" aria-hidden="true"></div>` : ""}
    </div>`}
  </div>`;
}
/* i tocchi dentro la giornata: frecce, ore vuote, spunte, impegni */
async function toccoGiornata(e, { g, lista, cambia, dopo }) {
  const fr = e.target.closest("[data-gg]"); if (fr) { cambia(piuGiorni(g, +fr.dataset.gg)); return true; }
  if (e.target.closest("#cg-nuovo, #cg-vuoto")) { schedaAppuntamento({ inizio: g }, dopo); return true; }
  const sp = e.target.closest("[data-fatto]");
  if (sp) {
    const a = lista.find((x) => x.id === +sp.dataset.fatto); a.completato = !a.completato;
    await api(`/api/appuntamenti/${a.id}`, { method: "PUT", json: a });
    toast(a.completato ? "Fatto: resta nel calendario" : "Di nuovo da fare"); dopo(); return true;
  }
  const v = e.target.closest("[data-app]"); if (v) { schedaAppuntamento(lista.find((a) => a.id === +v.dataset.app), dopo); return true; }
  const o = e.target.closest("[data-ora]"); if (o) { schedaAppuntamento({ inizio: `${g}T${String(o.dataset.ora).padStart(2, "0")}:00` }, dopo); return true; }
  return false;
}

/* ================================================================== HOME */
const GIORNI_HOME = 15, MAX_HOME = 5;
function htmlProssimiColore(lista) {   // un filo del colore della categoria, il resto sobrio
  return `<div class="prossimi">${lista.map((x, i) => {
    const d = new Date(x.data + "T00:00"), g = giorniA(x.data);
    const quando = g < 0 ? "In corso" : g === 0 ? "Oggi" : g === 1 ? "Domani" : `tra ${g} giorni`;
    return `<button type="button" class="pr-app" data-pc="${i}" style="--c:${x.col}"><span class="pr-data"><small>${MESI[d.getMonth()]}</small><b>${d.getDate()}</b></span>
      <span class="pr-corpo"><b>${esc(x.titolo)}${x.rif && x.rif.allegati ? ` <i class="clip">📎${x.rif.allegati}</i>` : ""}</b><span><i class="pr-cat">${esc(x.etichetta)}</i>${GIORNI[d.getDay()]}${x.ora ? " · " + x.ora : ""}</span></span>
      <span class="pr-quando ${g <= 1 ? "vicino" : ""}">${quando}</span></button>`;
  }).join("")}</div>`;
}
/* due settimane, da lunedì: un colpo d'occhio sui prossimi giorni */
function htmlDueSettimane(appts) {
  const m = {};
  appts.forEach((a) => { let d = a.inizio.slice(0, 10); const f = (a.fine || a.inizio).slice(0, 10); for (let i = 0; i < 31 && d <= f; i++) { (m[d] ||= []).push(a); d = piuGiorni(d, 1); } });
  const inizio = lunedi(oggiIso());
  let h = "";
  for (let i = 0; i < 14; i++) {
    const k = piuGiorni(inizio, i), d = new Date(k + "T00:00"), l = m[k] || [];
    const punti = [...new Set(l.map((a) => (a.completato ? "fatto" : GRUPPI_APP[gruppoDi(a.categoria)].col)))].slice(0, 3).map((c) => (c === "fatto" ? `<i class="fatto"></i>` : `<i style="--c:${c}"></i>`)).join("");
    const cls = [k === oggiIso() ? "oggi" : "", k < oggiIso() ? "fuori" : "", d.getDay() % 6 === 0 ? "weekend" : ""].filter(Boolean).join(" ");
    h += `<button type="button" class="cal-d ${cls}" data-g="${k}" aria-label="${d.getDate()} ${MESI_L[d.getMonth()]}${l.length ? `, ${l.length} appuntament${l.length === 1 ? "o" : "i"}` : ""}"><span>${d.getDate()}</span><em>${punti}</em></button>`;
  }
  return `<div class="settimane" id="h-cal"><div class="sett-testa">${["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"].map((x) => `<span>${x}</span>`).join("")}</div><div class="sett-griglia">${h}</div></div>`;
}
async function vistaHome() {
  const [info, appts, tuttiApp, allen, corse, carteTutte, pagamenti, pesi] = await Promise.all([LOC ? api("/api/impostazioni") : Promise.resolve(null),
    api("/api/appuntamenti"), api("/api/appuntamenti?tutti=true"), api("/api/diario?tipo=allenamento"), api("/api/diario?tipo=corsa"), caricaCarte(), caricaPagamenti(), api("/api/diario?tipo=peso")]);
  const urgenti = ordinaPag(pagamenti.filter((x) => !x.pagato && x.scadenza && giorniA(x.scadenza) <= 7));
  const carte = ordinaCarte(carteTutte);
  const ora = new Date().getHours(), oggi = new Date();
  const saluto = ora < 6 ? "Buonanotte" : ora < 13 ? "Buongiorno" : ora < 18 ? "Buon pomeriggio" : "Buonasera";
  const backupVecchio = LOC && info.documenti > 0 && (!info.ultimo_backup || giorniA(info.ultimo_backup.slice(0, 10)) < -30);
  const ultAll = giorniAllenamento(allen)[0], stC = corse.length ? statCorse(corse) : null, ultC = stC?.l[stC.n - 1], pAtt = ultimoPeso(pesi);
  const palestraSub = [ultAll ? `Pesi ${dataIt(ultAll.data).replace(/ \d{4}$/, "")} · ${ultAll.esercizi.length} eserciz${ultAll.esercizi.length === 1 ? "io" : "i"}` : "",
    ultC ? `Corsa ${kmT(ultC.extra.km)} km a ${passoTesto(ultC.extra.passo)}/km` : ""].filter(Boolean).join(" · ") || "Allenamenti, corse e peso";
  const settimana = giorniAllenamento(allen).filter((d) => d.data >= lunedi(oggiIso())).length + (stC ? stC.l.filter((x) => x.data >= lunedi(oggiIso())).length : 0);
  const giornoNome = GIORNI[oggi.getDay()][0].toUpperCase() + GIORNI[oggi.getDay()].slice(1);
  const prossimo = appts.filter((a) => !a.completato && (a.fine || a.inizio) >= (a.tutto_il_giorno ? oggiIso() : new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16))).sort((x, y) => x.inizio.localeCompare(y.inizio))[0];
  app.innerHTML = `
    <section class="hero h-hero" aria-label="Oggi">
      <div class="hh-alto"><div><div class="hh-saluto">${saluto}</div><div class="hh-data">${giornoNome}<br><span>${oggi.getDate()}</span> ${MESI_L[oggi.getMonth()]}</div></div>
        <a class="logo-app" href="#/io" aria-label="I miei dati"><img src="static/icona.svg" alt="LifeApp"></a></div>
      <button class="hh-meteo" id="h-meteo" type="button">${svg("meteo")}<span>Meteo</span></button>
      <hr class="hero-riga">
      ${prossimo ? `<button class="hh-pross" id="h-pross" type="button"><span><span class="hp-et">Prossimo impegno</span><b>${esc(prossimo.titolo)}</b></span>
        <span class="hp-quando">${quandoBreve(prossimo)}</span></button>`
        : `<button class="hh-pross" id="h-pross" type="button"><span><span class="hp-et">Agenda libera</span><b>Nessun impegno in arrivo</b></span><span class="hp-quando">Aggiungi ›</span></button>`}
    </section>
    ${bannerInstalla()}
    <div class="cerca-home">${svg("cerca")}<input type="search" id="q" placeholder="Cerca nei documenti" enterkeyhint="search" autocomplete="off"></div>
    <div id="q-ris"></div>
    <div class="azioni-rapide">
      <button data-h="foto">${svg("foto")}Fotografa</button>
      <button data-h="file">${svg("carica")}Carica file</button>
      <button data-h="app">${svg("appunt")}Appuntamento</button>
      <button data-h="pw">${svg("chiave")}Password</button>
    </div>
    <div class="home-griglia">
      <div class="col">
        <div class="sezione"><h2>La tua giornata</h2><a href="#/agenda">Calendario</a></div>
        ${htmlDueSettimane(tuttiApp)}
        <div class="cal-giorno h-giornata" id="h-giorno" aria-live="polite"></div>
        <div id="h-vita"></div>
      </div>
      <div class="col">
        <div class="sezione"><h2>Le mie carte</h2><a href="#/carte">${carte.length ? "Tutte" : "Apri"}</a></div>
        <div class="carte-mini" id="h-carte">${carte.slice(0, 10).map((c) => `<button type="button" class="carta-btn" data-carta="${esc(c.id)}">${htmlCarta(c, "mini")}</button>`).join("")}
          <button type="button" class="carta-btn" id="h-nuova-carta" aria-label="Aggiungi una carta"><span class="carta mini nuova"><span class="piu">＋</span>${carte.length ? "" : "<small>Aggiungi le tue carte fedeltà</small>"}</span></button></div>
        <div class="sezione"><h2>Palestra</h2><a href="#/palestra">Apri</a></div>
        <a class="palestra-card" href="#/palestra"><span class="pc-ico">${svg("pesi")}</span><div style="flex:1;min-width:0"><b>Allenamenti</b><div class="small muted">${palestraSub}</div></div><span class="dx">›</span></a>
        <div class="pc-dati"><a href="#/palestra"><small>Questa settimana</small><b>${settimana}</b></a><a href="#/corsa"><small>Km nel mese</small><b>${stC ? kmT(stC.mese) : "—"}</b></a><a href="#/corpo"><small>Peso</small><b>${pAtt ? kgTesto(pAtt.extra.peso) : "—"}</b></a></div>
        ${urgenti.length && radicePagamenti() ? `<a class="avviso pag-avviso" href="#/c/${radicePagamenti().id}"><div class="av-ico">${svg("euro")}</div><div style="flex:1"><b>${urgenti.length} pagament${urgenti.length === 1 ? "o" : "i"} da fare · ${euro(urgenti.reduce((t, x) => t + (x.importo || 0), 0))}</b>
          <div class="small muted">${esc(urgenti[0].titolo)}: ${statoPag(urgenti[0])[1].toLowerCase()}</div></div><span class="dx">›</span></a>` : ""}
        ${S.daSmistare ? `<a class="avviso" href="#/da-smistare"><div class="av-ico">${svg("archivio")}</div><div style="flex:1"><b>${S.daSmistare} document${S.daSmistare === 1 ? "o" : "i"} da sistemare</b><div class="small muted">Tocca per metterl${S.daSmistare === 1 ? "o" : "i"} nella cartella giusta</div></div><span class="dx">›</span></a>` : ""}
        ${backupVecchio ? `<a class="avviso" href="#/altro"><div class="av-ico">${svg("salva")}</div><div style="flex:1"><b>Fai un backup</b><div class="small muted">${info.ultimo_backup ? "L'ultimo è del " + dataIt(info.ultimo_backup.slice(0, 10)) : "Non hai ancora salvato una copia"}: serve un minuto</div></div><span class="dx">›</span></a>` : ""}
      </div>
    </div>`;
  $("#non-ora") && ($("#non-ora").onclick = () => { sessionStorage.setItem("no-installa", "1"); $(".avviso.install").remove(); });
  $(".azioni-rapide").onclick = (e) => {
    const h = e.target.closest("[data-h]")?.dataset.h; if (!h) return;
    if (h === "foto" || h === "file") scegliFile({ foto: h === "foto", dopo: render });
    if (h === "app") schedaAppuntamento({}, render);
    if (h === "pw") location.hash = "#/password";
  };
  $("#h-pross").onclick = () => schedaAppuntamento(prossimo || {}, render);
  // la giornata scelta resta qui in Home: tocca un giorno o usa le frecce
  const perG = appPerGiorno(tuttiApp);
  const disegnaGiorno = () => {
    const g = S.giornoHome, l = (perG[g] || []).slice().sort((x, y) => x.inizio.localeCompare(y.inizio));
    $("#h-giorno").innerHTML = htmlGiornata(g, l);
    $$("#h-cal .cal-d").forEach((x) => x.classList.toggle("sel", x.dataset.g === g));
  };
  const cambia = (g) => { S.giornoHome = g; disegnaGiorno(); };
  if (!S.giornoHome || S.giornoHome < lunedi(oggiIso()) || S.giornoHome > piuGiorni(lunedi(oggiIso()), 13)) S.giornoHome = oggiIso();
  $("#h-cal").onclick = (e) => { const b = e.target.closest("[data-g]"); if (b) cambia(b.dataset.g); };
  $("#h-giorno").onclick = (e) => toccoGiornata(e, { g: S.giornoHome, lista: perG[S.giornoHome] || [], cambia, dopo: render });
  disegnaGiorno();
  disegnaVitaHome($("#h-vita")).catch(() => {});
  $("#h-carte").onclick = (e) => {
    if (e.target.closest("#h-nuova-carta")) return aggiungiCarta(null, render);
    const b = e.target.closest("[data-carta]"); if (b) mostraCarta(carte.find((c) => c.id === b.dataset.carta), render);
  };
  // ricerca nei documenti mentre scrivi
  const q = $("#q"), ris = $("#q-ris");
  let tq;
  q.oninput = () => {
    clearTimeout(tq);
    const t = q.value.trim();
    if (t.length < 2) { ris.innerHTML = ""; return; }
    tq = setTimeout(async () => {
      const l = await api("/api/documenti?cerca=" + encodeURIComponent(t));
      if (q.value.trim() !== t) return;
      ris.innerHTML = `<div class="q-box">${l.length ? `<div id="q-docs">${htmlDocs(l.slice(0, 5), { mostraCartella: true })}</div>${l.length > 5 ? `<a class="q-tutti" href="#/cerca/${encodeURIComponent(t)}">Vedi tutti i ${l.length} risultati ›</a>` : ""}`
        : `<div class="q-vuoto">Nessun documento per “${esc(t)}”</div>`}</div>`;
      if (l.length) collegaDocs($("#q-docs"), l.slice(0, 5), render);
    }, 220);
  };
  q.onkeydown = (e) => { if (e.key === "Enter" && q.value.trim()) location.hash = "#/cerca/" + encodeURIComponent(q.value.trim()); };
  meteoInBreve($("#h-meteo"));
}
/* "Oggi 10:30", "Domani", "ven 18 dic" */
function quandoBreve(a) {
  const g = giorniA(a.inizio.slice(0, 10)), ora = a.tutto_il_giorno ? "" : oraDa(a.inizio), d = new Date(a.inizio.slice(0, 10) + "T00:00");
  const giorno = g <= 0 ? "Oggi" : g === 1 ? "Domani" : g < 7 ? GIORNI[d.getDay()][0].toUpperCase() + GIORNI[d.getDay()].slice(1, 3) : `${d.getDate()} ${MESI[d.getMonth()]}`;
  return ora ? `${giorno}<br><b>${ora}</b>` : `<b>${giorno}</b>`;
}
/* il meteo in una riga sotto la data; toccandola si apre il dettaglio */
async function meteoInBreve(el) {
  const M = window.Meteo, l = M.luogo();
  el.onclick = () => apriMeteo(() => meteoInBreve(el));
  if (!l) { el.innerHTML = `${svg("meteo")}<span>Imposta il meteo</span>`; return; }
  el.innerHTML = `${svg("meteo")}<span>${esc(l.nome)}</span>`;
  try {
    const d = await M.previsioni(l);
    if (!el.isConnected) return;
    el.innerHTML = `${svg("meteo")}<span>${esc(l.nome)}</span><b>${Math.round(d.adesso.temp)}°</b><span>${esc(d.adesso.testo)}</span><i class="sep"></i><span>max ${Math.round(d.oggi.max)}° min ${Math.round(d.oggi.min)}°</span>`;
  } catch (e) { /* senza rete resta solo il nome della città */ }
}
function apriMeteo(dopo) {
  const v = foglio(`<h3>Meteo ${xBtn}</h3><section class="meteo" id="meteo" aria-label="Meteo"><div class="mt-carico">Carico il meteo…</div></section>`, { onClose: dopo });
  disegnaMeteo($("#meteo", v));
}

/* ------------------------------------------------------------------ meteo (dati chiesti via https e mai salvati) */
const tileMeteo = (ico, et, val, sub = "") => `<div class="mt-t"><span class="mt-te">${ico} ${et}</span><b>${val}</b>${sub ? `<small>${esc(String(sub))}</small>` : ""}</div>`;
async function disegnaMeteo(el) {
  if (!el) return;
  const M = window.Meteo, l = M.luogo();
  if (!l) {
    el.innerHTML = `<div class="mt-vuoto"><div class="mt-big-ico">🌤️</div><b>Meteo</b><p class="small muted">Scegli dove vuoi vedere il meteo: lo ricordo per le prossime volte.</p>
      <div class="riga"><button class="btn" id="mt-gps">📍 Posizione attuale</button><button class="btn sec" id="mt-citta">🔎 Scegli città</button></div></div>`;
    $("#mt-gps", el).onclick = async () => { try { M.salvaLuogo(await M.posizioneAttuale()); disegnaMeteo(el); } catch (e) { toast("⚠️ " + e.message, 3500); sceltaCitta(() => disegnaMeteo(el)); } };
    $("#mt-citta", el).onclick = () => sceltaCitta(() => disegnaMeteo(el));
    return;
  }
  try {
    const d = await M.previsioni(l), a = d.adesso, o = d.oggi;
    if (!el.isConnected) return;
    const nomeG = (iso) => { const x = new Date(iso + "T00:00"), g = GIORNI[x.getDay()]; return `${g[0].toUpperCase()}${g.slice(1, 3)} ${x.getDate()}`; };
    el.innerHTML = `
      <div class="mt-testa"><button class="mt-luogo" id="mt-luogo">📍 ${esc(l.nome)} <span>⌄</span></button><span class="mt-agg">aggiornato alle ${a.ora}</span></div>
      ${htmlStoricoMeteo(l)}
      <div class="mt-ora"><div class="mt-ico">${a.ico}</div><div class="mt-temp">${Math.round(a.temp)}<sup>°</sup></div>
        <div class="mt-info"><b>${a.testo}</b><span>Percepita ${Math.round(a.percepita)}°</span><span>Max ${Math.round(o.max)}° · min ${Math.round(o.min)}°</span></div></div>
      <div class="mt-griglia">
        ${tileMeteo("💧", "Umidità", `${Math.round(a.umidita)}%`)}
        ${tileMeteo("🌬️", "Vento", `${Math.round(a.vento)} km/h`, `${a.dir}${a.raffiche ? ` · raffiche ${Math.round(a.raffiche)}` : ""}`)}
        ${tileMeteo("🌧️", "Pioggia oggi", `${o.pioggia ?? 0}%`, o.mm ? `${dec(o.mm, 1)} mm` : "")}
        ${tileMeteo("☀️", "Indice UV", `${Math.round(a.uv ?? 0)}`, a.uvTesto)}
        ${tileMeteo("🧭", "Pressione", `${Math.round(a.pressione)}`, "hPa")}
        ${tileMeteo("🌅", "Alba", o.alba, `tramonto ${o.tramonto}`)}
      </div>
      <div class="mt-ore" aria-label="Prossime ore">${d.ore.slice(0, 12).map((h, i) => `<div class="mt-h"><span>${i ? h.ora.slice(0, 2) : "Ora"}</span><i title="${esc(h.testo)}">${h.ico}</i><b>${Math.round(h.temp)}°</b><small>${h.pioggia ? "💧" + h.pioggia + "%" : "&nbsp;"}</small></div>`).join("")}</div>
      <div class="mt-giorni">${d.prossimi.map((g) => `<div class="mt-g"><div class="mt-gn">${nomeG(g.data)}</div><div class="mt-gi" title="${esc(g.testo)}">${g.ico}</div>
        <div class="mt-gt"><b>${Math.round(g.max)}°</b><span>${Math.round(g.min)}°</span></div>
        <div class="mt-gd"><span>Pioggia</span><b>${g.pioggia ?? 0}%</b></div><div class="mt-gd"><span>Umidità</span><b>${g.umidita ?? "—"}%</b></div><div class="mt-gd"><span>Vento</span><b>${Math.round(g.vento)} km/h</b></div></div>`).join("")}</div>`;
    $("#mt-luogo", el).onclick = () => sceltaCitta(() => disegnaMeteo(el));
    collegaStoricoMeteo(el);
  } catch (e) {
    if (!el.isConnected) return;
    el.innerHTML = `${htmlStoricoMeteo(l)}<div class="mt-vuoto"><div class="mt-big-ico">📡</div><b>Meteo non disponibile</b><p class="small muted">${esc(e.message)}</p><button class="btn sec" id="mt-riprova">Riprova</button></div>`;
    $("#mt-riprova", el).onclick = () => disegnaMeteo(el);
    collegaStoricoMeteo(el);
  }
}
/* le città già cercate restano qui: un tocco e vedi il loro meteo */
function htmlStoricoMeteo(l) {
  const st = window.Meteo.storico();
  return `<div class="mt-storico">${l?.gps ? "" : `<button type="button" class="mt-sc" data-gps="1">📍 Qui</button>`}
    ${st.map((c, i) => { const doppio = st.some((d, j) => j !== i && d.nome === c.nome) && c.zona;
      return `<button type="button" class="mt-sc ${window.Meteo.stesso(c, l) ? "on" : ""}" data-sc="${i}">${esc(c.nome)}${doppio ? ` <small>${esc(c.zona.split(",")[0])}</small>` : ""}</button>`; }).join("")}
    <button type="button" class="mt-sc piu" data-piu="1" aria-label="Cerca un'altra città">＋ Città</button></div>`;
}
function collegaStoricoMeteo(el) {
  const box = $(".mt-storico", el); if (!box) return;
  box.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.piu) return sceltaCitta(() => disegnaMeteo(el));
    if (b.dataset.gps) { try { window.Meteo.salvaLuogo(await window.Meteo.posizioneAttuale()); } catch (err) { return toast("⚠️ " + err.message, 3500); } }
    else window.Meteo.salvaLuogo(window.Meteo.storico()[+b.dataset.sc]);
    disegnaMeteo(el);
  };
}
function sceltaCitta(dopo) {
  const v = foglio(`<h3>📍 Luogo del meteo ${xBtn}</h3>
    <button class="btn block" id="sc-gps">📍 Usa la mia posizione attuale</button>
    <form id="sc-f" class="riga" style="margin-top:12px"><input type="search" name="q" placeholder="Cerca una città…" autocomplete="off" enterkeyhint="search"><button class="btn">Cerca</button></form>
    <div class="lista" id="sc-ris" style="margin-top:10px"></div>
    ${window.Meteo.storico().length ? `<div class="sezione" style="margin-top:18px"><h2>Città cercate</h2></div><div class="lista" id="sc-storico">${window.Meteo.storico().map((c, i) =>
      `<div class="voce" data-st="${i}"><div class="thumb">🕘</div><div class="corpo"><div class="tit">${esc(c.nome)}</div><div class="sub">${esc(c.zona || "")}</div></div><button class="btn sec small" data-togli="${i}" aria-label="Togli ${esc(c.nome)}">✕</button></div>`).join("")}</div>` : ""}`);
  $("#sc-storico", v) && ($("#sc-storico", v).onclick = (e) => {
    const t = e.target.closest("[data-togli]");
    if (t) { window.Meteo.togliStorico(window.Meteo.storico()[+t.dataset.togli]); t.closest(".voce").remove(); return; }
    const r = e.target.closest("[data-st]"); if (r) { window.Meteo.salvaLuogo(window.Meteo.storico()[+r.dataset.st]); v.chiudi(); dopo(); }
  });
  $("#sc-gps", v).onclick = async () => { try { window.Meteo.salvaLuogo(await window.Meteo.posizioneAttuale()); v.chiudi(); dopo(); } catch (e) { toast("⚠️ " + e.message, 3500); } };
  $("#sc-f", v).onsubmit = async (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim(); if (!q) return;
    try {
      const l = await window.Meteo.cercaCitta(q);
      $("#sc-ris", v).innerHTML = l.length ? l.map((c, i) => `<div class="voce" data-i="${i}"><div class="thumb">📍</div><div class="corpo"><div class="tit">${esc(c.nome)}</div><div class="sub">${esc(c.zona)}</div></div></div>`).join("")
        : `<div class="small muted" style="padding:12px">Nessuna città trovata</div>`;
      $$("#sc-ris [data-i]", v).forEach((b) => (b.onclick = () => { const c = l[+b.dataset.i]; window.Meteo.salvaLuogo({ nome: c.nome, zona: c.zona, lat: c.lat, lon: c.lon }); v.chiudi(); dopo(); }));
    } catch (err) { toast("⚠️ " + err.message); }
  };
  setTimeout(() => $("#sc-f [name=q]", v)?.focus(), 80);
}

/* ================================================================== CARTELLE (nella barra in basso) */
async function vistaCartelle() {
  const foto = await fotoProfilo().catch(() => null);
  const radici = S.figli.root || [];
  app.innerHTML = `<div class="top"><h1>Cartelle<small>${radici.length} cartelle · tutti i tuoi documenti</small></h1></div>
    <form class="cerca" id="f-cerca"><input type="search" id="q" placeholder="Cerca un documento…" enterkeyhint="search"></form>
    <div class="rapide">
      <a class="rapida" href="#/io"><span class="ri">${foto ? `<img src="${urlMini(foto)}" alt="">` : svg("info")}</span><b>I miei dati</b><small>CV e fototessera</small></a>
      <a class="rapida" href="#/scadenze"><span class="ri">${svg("timer")}</span><b>Scadenze</b><small>Bolli e assicurazioni</small></a>
      <a class="rapida" href="#/password"><span class="ri">${svg("chiave")}</span><b>Password</b><small>Cifrate</small></a>
      ${radicePagamenti() ? `<a class="rapida pag-rapida" href="#/c/${radicePagamenti().id}"><span class="ri">${svg("euro")}</span><b>Pagamenti</b><small>pagoPA, multe…</small></a>` : ""}
      ${S.daSmistare ? `<a class="rapida evid" href="#/da-smistare"><span class="ri">📥</span><b>Da smistare</b><small>${S.daSmistare} document${S.daSmistare === 1 ? "o" : "i"}</small></a>` : ""}
    </div>
    <div class="sezione"><h2>Le tue cartelle</h2><a href="#" id="nuova-rad">＋ Nuova</a></div>${htmlCartelle(radici)}`;
  $("#f-cerca").onsubmit = (e) => { e.preventDefault(); const q = $("#q").value.trim(); if (q) location.hash = "#/cerca/" + encodeURIComponent(q); };
  $("#nuova-rad").onclick = async (e) => {
    e.preventDefault();
    const nome = await chiedi("Nuova cartella principale", "", { placeholder: "Es. Animali, Scuola, Viaggi…" }); if (!nome) return;
    await api("/api/cartelle", { method: "POST", json: { nome, padre: null } }); await caricaCartelle(); vistaCartelle();
  };
  fab(null, vistaCartelle);
}

/* ================================================================== CARTE FEDELTÀ (come Stocard, tutto salvato sul telefono) */
// [chiave, nome, colore 1, colore 2, colore del testo] — solo colori e nome, il vero logo lo dà la foto della carta (facoltativa)
const NEGOZI = [
  ["coop", "Coop", "#e2001a", "#a30013", "#ffffff"], ["conad", "Conad", "#e30613", "#f08a00", "#ffffff"], ["esselunga", "Esselunga Fidaty", "#ffd500", "#f2b400", "#1d3f8f"],
  ["carrefour", "Carrefour", "#0050aa", "#1d6fd6", "#ffffff"], ["despar", "Despar", "#00843d", "#00a650", "#ffffff"], ["eurospin", "Eurospin", "#0060ae", "#003f7d", "#ffd200"],
  ["lidl", "Lidl Plus", "#0050aa", "#003a80", "#fff000"], ["pam", "Pam Panorama", "#d50032", "#9e0025", "#ffffff"], ["famila", "Famila", "#c8102e", "#8f0c21", "#ffffff"],
  ["md", "MD", "#ffd100", "#ffb000", "#d0021b"], ["penny", "Penny", "#cd1719", "#9e1013", "#ffffff"], ["sicon", "Sì con te", "#e2001a", "#ff5a36", "#ffffff"],
  ["tigota", "Tigotà", "#e4007c", "#ac005f", "#ffffff"], ["acquasapone", "Acqua & Sapone", "#0098d8", "#00699a", "#ffffff"], ["decathlon", "Decathlon", "#0082c3", "#005d8c", "#ffffff"],
  ["ikea", "IKEA Family", "#0058a3", "#003d73", "#ffda1a"], ["mediaworld", "MediaWorld", "#df0000", "#1a1a1a", "#ffffff"], ["euronics", "Euronics", "#0050a0", "#00346b", "#ffe600"],
  ["leroymerlin", "Leroy Merlin", "#78be20", "#4b8410", "#ffffff"], ["feltrinelli", "laFeltrinelli", "#e30613", "#a5000b", "#ffffff"], ["sephora", "Sephora", "#111111", "#3a3a3a", "#ffffff"],
  ["douglas", "Douglas", "#0b0b0b", "#1d3b39", "#9bdcd2"], ["ovs", "OVS", "#00205b", "#001238", "#ffffff"], ["eni", "Eni Live", "#ffd200", "#f2b700", "#111111"],
  ["q8", "Q8 Star", "#00468c", "#002f5e", "#ffcc00"], ["farmacia", "Farmacia", "#00a651", "#007a3d", "#ffffff"], ["biblioteca", "Biblioteca", "#6b4f3a", "#3d2e23", "#f5e6c8"],
  ["palestra", "Palestra", "#111827", "#374151", "#22d3ee"],
];
const FORMATI_CODICE = [["auto", "Automatico"], ["EAN13", "EAN-13 (13 cifre)"], ["EAN8", "EAN-8 (8 cifre)"], ["UPC", "UPC-A (12 cifre)"], ["CODE128", "Code 128"],
  ["CODE39", "Code 39"], ["ITF", "ITF (interleaved 2 of 5)"], ["codabar", "Codabar"], ["QR", "QR code"]];
const DA_ZXING = { EAN_13: "EAN13", EAN_8: "EAN8", UPC_A: "UPC", UPC_E: "UPCE", CODE_128: "CODE128", CODE_39: "CODE39", ITF: "ITF", CODABAR: "codabar", QR_CODE: "QR" };

const caricaCarte = async () => (await api("/api/carte")) || [];
const salvaCarte = (l) => api("/api/carte", { method: "PUT", json: l });
const ordinaCarte = (l) => l.slice().sort((a, b) => (b.usata || 0) - (a.usata || 0) || a.nome.localeCompare(b.nome));
const negozioDi = (c) => NEGOZI.find((n) => n[0] === c.negozio);
function stileCarta(c) {
  const n = negozioDi(c), a = n ? n[2] : c.colore || "#2563eb";
  return `--ca:${a};--cb:${n ? n[3] : `color-mix(in srgb, ${a} 62%, #000)`};--ct:${n ? n[4] : "#ffffff"}`;
}
const ultime4 = (s) => { s = String(s || "").replace(/\s/g, ""); return s.length > 4 ? `•••• ${s.slice(-4)}` : s; };
const spazia = (s) => String(s || "").replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ");
const htmlCarta = (c, cls = "") => `<span class="carta ${cls} ${c.foto ? "con-foto" : ""}" style="${stileCarta(c)}">${c.foto ? `<img src="${esc(c.foto)}" alt="">` : ""}
  <span class="carta-nome">${esc(c.nome || "Carta")}</span>${c.numero ? `<span class="carta-num">${esc(ultime4(c.numero))}</span>` : ""}</span>`;

/* codici: controllo la cifra finale per capire se il numero è un EAN */
const cifraOk = (s) => { const d = s.slice(0, -1).split("").reverse().map(Number); const t = d.reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0); return (10 - (t % 10)) % 10 === +s.slice(-1); };
function formatoCarta(c) {
  if (c.formato && c.formato !== "auto") return c.formato;
  const n = String(c.numero || "").replace(/\s/g, "");
  if (/^\d+$/.test(n) && cifraOk(n)) { if (n.length === 13) return "EAN13"; if (n.length === 8) return "EAN8"; if (n.length === 12) return "UPC"; }
  return "CODE128";
}
function caricaScript(src, globale) {
  if (window[globale]) return Promise.resolve();
  return new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => ko(new Error("Componente non disponibile")); document.head.appendChild(s); });
}
async function disegnaCodice(el, c) {
  const num = String(c.numero || "").replace(/\s/g, "");
  if (!num) { el.innerHTML = ""; return; }
  const f = formatoCarta(c);
  if (f === "QR") {
    await caricaScript("static/qrcode.js", "qrcode");
    const q = window.qrcode(0, "M"); q.addData(num); q.make();
    el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); el.classList.add("qr"); return;
  }
  await caricaScript("static/barcode.min.js", "JsBarcode");
  el.classList.remove("qr");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); el.replaceChildren(svg);
  const opz = { format: f, displayValue: false, margin: 10, height: 110, width: 2, background: "#ffffff", lineColor: "#000000" };
  let valido = true;
  try { window.JsBarcode(svg, num, { ...opz, valid: (v) => { valido = v; } }); } catch { valido = false; }
  if (!valido) window.JsBarcode(svg, num, { ...opz, format: "CODE128" });   // numero non adatto a quel tipo: uso il Code 128
  const w = svg.getAttribute("width"), h = svg.getAttribute("height");
  svg.setAttribute("viewBox", `0 0 ${parseFloat(w)} ${parseFloat(h)}`); svg.removeAttribute("width"); svg.removeAttribute("height");
}

/* lettore di codici a barre (fotocamera o foto), caricato solo quando serve */
function suggerimentiZxing() {
  const h = new Map(), F = window.ZXing.BarcodeFormat;
  h.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.ITF, F.CODABAR, F.QR_CODE, F.DATA_MATRIX, F.PDF_417, F.AZTEC]);
  h.set(window.ZXing.DecodeHintType.TRY_HARDER, true);
  return h;
}
const risultato = (r) => { const nome = window.ZXing.BarcodeFormat[r.getBarcodeFormat()]; return { testo: r.getText(), formato: DA_ZXING[nome] || null, nomeFormato: nome }; };
function scansionaCodice() {
  return new Promise((risolvi) => {
    let fatto = false, lettore = null;
    const fine = (x) => { if (fatto) return; fatto = true; try { lettore?.reset(); } catch { /* */ } v.remove(); risolvi(x); };
    const v = foglio(`<h3>📷 Scansiona la carta ${xBtn}</h3>
      <div class="scanner"><video id="sc-video" playsinline muted autoplay></video><div class="sc-mirino"></div><div class="sc-stato" id="sc-stato">Avvio la fotocamera…</div></div>
      <p class="small muted" style="margin:8px 2px">Inquadra il codice a barre (o il QR) della carta: lo leggo da solo.</p>
      <button type="button" class="btn sec block" id="sc-foto">🖼️ Leggilo da una foto</button>`, { onClose: () => fine(null) });
    const stato = (t) => { const s = $("#sc-stato", v); if (s) s.textContent = t; };
    caricaScript("static/zxing.min.js", "ZXing").then(async () => {
      if (fatto) return;
      if (!navigator.mediaDevices?.getUserMedia) return stato("Fotocamera non disponibile: usa una foto.");
      lettore = new window.ZXing.BrowserMultiFormatReader(suggerimentiZxing(), 250);
      try {
        await lettore.decodeFromConstraints({ video: { facingMode: "environment" } }, $("#sc-video", v), (r) => { if (r && !fatto) { navigator.vibrate?.(40); fine(risultato(r)); } });
        stato("");
      } catch { stato("Non posso usare la fotocamera: consenti l'accesso, oppure usa una foto."); }
    }).catch((e) => stato(e.message));
    $("#sc-foto", v).onclick = () => {
      const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
      inp.onchange = async () => {
        const file = inp.files[0]; if (!file) return;
        stato("Leggo la foto…");
        try {
          await caricaScript("static/zxing.min.js", "ZXing");
          const url = URL.createObjectURL(file);
          try { fine(risultato(await new window.ZXing.BrowserMultiFormatReader(suggerimentiZxing()).decodeFromImageUrl(url))); } finally { URL.revokeObjectURL(url); }
        } catch { stato(""); toast("Non riesco a leggere il codice: fai la foto più da vicino, dritta e con luce", 4000); }
      };
      inp.click();
    };
  });
}

/* pagina con tutte le carte */
async function vistaCarte() {
  const carte = ordinaCarte(await caricaCarte());
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/" aria-label="Indietro">‹</a><h1>Carte fedeltà<small>${carte.length ? `${carte.length} cart${carte.length === 1 ? "a" : "e"} · funzionano anche senza internet` : "Come nel portafoglio, ma sul telefono"}</small></h1></div>
    ${carte.length > 4 ? `<div class="cerca"><input type="search" id="q-carte" placeholder="Cerca una carta…"></div>` : ""}
    <div class="carte-griglia" id="carte">${carte.map((c) => `<button type="button" class="carta-btn" data-carta="${esc(c.id)}" data-nome="${esc(c.nome.toLowerCase())}">${htmlCarta(c)}</button>`).join("")}
      <button type="button" class="carta-btn" id="nuova-carta"><span class="carta nuova"><span class="piu">＋</span><b>Aggiungi una carta</b><small>Coop, Conad, Esselunga…</small></span></button></div>`;
  $("#carte").onclick = (e) => {
    if (e.target.closest("#nuova-carta")) return aggiungiCarta(null, vistaCarte);
    const b = e.target.closest("[data-carta]"); if (b) mostraCarta(carte.find((c) => c.id === b.dataset.carta), vistaCarte);
  };
  $("#q-carte") && ($("#q-carte").oninput = (e) => { const q = e.target.value.toLowerCase().trim(); $$("#carte [data-carta]").forEach((b) => (b.hidden = q && !b.dataset.nome.includes(q))); });
}

/* una carta aperta: codice grande da mostrare alla cassa */
async function mostraCarta(c, dopo) {
  let blocco = null;
  const v = foglio(`<div class="mc">${htmlCarta(c, "grande")}
    <div class="mc-codice"><div class="mc-svg" id="mc-svg"></div><div class="mc-num">${esc(spazia(c.numero))}</div></div>
    <p class="small muted mc-aiuto">Mostralo alla cassa. Se il lettore non lo legge, alza la luminosità dello schermo.</p>
    ${c.note ? `<p class="mc-note">📝 ${esc(c.note)}</p>` : ""}
    <div class="azioni"><button class="btn sec" id="mc-copia">📋 Copia numero</button><button class="btn sec" id="mc-mod">✏️ Modifica</button></div>
    <button class="btn block" data-chiudi style="margin-top:8px">Fatto</button></div>`, { classe: "foglio-carta", onClose: () => { blocco?.release?.().catch(() => {}); } });
  $("#mc-copia", v).onclick = () => copia(c.numero, "Numero copiato");
  $("#mc-mod", v).onclick = () => { v.chiudi(); moduloCarta(c, dopo); };
  try { await disegnaCodice($("#mc-svg", v), c); } catch (e) { $("#mc-svg", v).innerHTML = `<div class="small muted" style="padding:20px">${esc(e.message)}</div>`; }
  try { blocco = await navigator.wakeLock?.request("screen"); } catch { /* lo schermo può spegnersi: pazienza */ }
  const l = await caricaCarte(), x = l.find((y) => y.id === c.id);   // la più usata va per prima
  if (x) { x.usata = Date.now(); await salvaCarte(l); }
}

/* nuova carta: prima il negozio, poi numero (scansionato o scritto) */
function aggiungiCarta(c, dopo) {
  if (c) return moduloCarta(c, dopo);
  const v = foglio(`<h3>💳 Nuova carta ${xBtn}</h3>
    <div class="cerca" style="margin-bottom:12px"><input type="search" id="ng-q" placeholder="Cerca il negozio…" autocomplete="off"></div>
    <div class="negozi" id="negozi">
      <button type="button" class="ng" data-ng=""><span class="carta mini altra"><span class="carta-nome">＋ Altra carta</span></span></button>
      ${NEGOZI.map((n) => `<button type="button" class="ng" data-ng="${n[0]}" data-nome="${esc(n[1].toLowerCase())}">${htmlCarta({ negozio: n[0], nome: n[1] }, "mini")}</button>`).join("")}</div>`);
  $("#ng-q", v).oninput = (e) => { const q = e.target.value.toLowerCase().trim(); $$("#negozi [data-nome]", v).forEach((b) => (b.hidden = q && !b.dataset.nome.includes(q))); };
  $("#negozi", v).onclick = (e) => {
    const b = e.target.closest("[data-ng]"); if (!b) return;
    const n = NEGOZI.find((x) => x[0] === b.dataset.ng), q = $("#ng-q", v).value.trim();
    v.remove();
    moduloCarta({ negozio: n ? n[0] : null, nome: n ? n[1] : q ? q[0].toUpperCase() + q.slice(1) : "", colore: "#2563eb", formato: "auto", numero: "" }, dopo, true);
  };
  setTimeout(() => $("#ng-q", v)?.focus(), 80);
}
function moduloCarta(c, dopo, nuova = false) {
  let foto = c.foto || null;
  const v = foglio(`<h3>${nuova ? "Nuova carta" : "Modifica carta"} ${xBtn}</h3>
    <div class="anteprima-carta" id="cf-ant"></div>
    <label class="campo"><span>Nome</span><input type="text" id="cf-nome" value="${esc(c.nome || "")}" placeholder="Es. Coop, Biblioteca, Palestra"></label>
    <div class="campo"><span>Numero della carta</span><div class="riga" style="gap:8px"><input type="text" id="cf-num" value="${esc(c.numero || "")}" autocomplete="off" autocapitalize="off" placeholder="Scansiona o scrivi il numero" style="flex:1">
      <button type="button" class="btn sec" id="cf-scan" style="flex:none">📷 Scansiona</button></div></div>
    <div class="mc-svg prova" id="cf-prova"></div>
    <label class="campo"><span>Tipo di codice</span><select id="cf-form">${FORMATI_CODICE.map(([k, t]) => `<option value="${k}" ${k === (c.formato || "auto") ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    ${c.negozio ? "" : `<label class="campo"><span>Colore</span><input type="color" id="cf-col" value="${esc(c.colore || "#2563eb")}"></label>`}
    <div class="campo"><span>Foto della carta <i class="muted">(facoltativa: così vedi il vero logo)</i></span>
      <div class="riga" style="gap:8px"><button type="button" class="btn sec" id="cf-foto">📷 ${foto ? "Cambia foto" : "Aggiungi foto"}</button><button type="button" class="btn sec" id="cf-via-foto" ${foto ? "" : "hidden"}>Togli</button></div></div>
    <label class="campo"><span>Note <i class="muted">(facoltativo)</i></span><input type="text" id="cf-note" value="${esc(c.note || "")}" placeholder="Es. tessera di mamma, PIN, punti…"></label>
    <button class="btn block" id="cf-salva">Salva</button>
    ${nuova ? "" : `<button type="button" class="btn danger block" id="cf-del" style="margin-top:8px">🗑️ Elimina carta</button>`}`);
  const q = (s) => $(s, v);
  const attuale = () => ({ ...c, nome: q("#cf-nome").value.trim() || "Carta", numero: q("#cf-num").value.trim(), formato: q("#cf-form").value, colore: q("#cf-col")?.value || c.colore || null, foto, note: q("#cf-note").value.trim() });
  let tm;
  const aggiorna = () => {
    const x = attuale();
    q("#cf-ant").innerHTML = htmlCarta(x, "grande");
    clearTimeout(tm); tm = setTimeout(() => disegnaCodice(q("#cf-prova"), x).catch(() => {}), 150);
  };
  ["#cf-nome", "#cf-num", "#cf-form", "#cf-col"].forEach((s) => q(s) && q(s).addEventListener("input", aggiorna));
  q("#cf-scan").onclick = async () => {
    const r = await scansionaCodice(); if (!r) return;
    q("#cf-num").value = r.testo;
    if (r.formato) q("#cf-form").value = r.formato;
    else { q("#cf-form").value = "CODE128"; toast(`Codice di tipo ${r.nomeFormato}: lo mostro come Code 128`, 4000); }
    toast("✅ Codice letto"); aggiorna();
  };
  q("#cf-foto").onclick = () => {
    const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
    inp.onchange = async () => { if (!inp.files[0]) return; foto = await window.Copertine.riduci(inp.files[0], 720); q("#cf-via-foto").hidden = false; q("#cf-foto").textContent = "📷 Cambia foto"; aggiorna(); };
    inp.click();
  };
  q("#cf-via-foto").onclick = () => { foto = null; q("#cf-via-foto").hidden = true; q("#cf-foto").textContent = "📷 Aggiungi foto"; aggiorna(); };
  q("#cf-salva").onclick = async () => {
    const x = attuale();
    if (!x.numero) { toast("Scansiona o scrivi il numero della carta"); q("#cf-num").focus(); return; }
    const l = await caricaCarte();
    if (nuova) l.push({ ...x, id: crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2), creata: new Date().toISOString(), usata: Date.now() });
    else { const i = l.findIndex((y) => y.id === c.id); if (i >= 0) l[i] = { ...l[i], ...x }; }
    try { await salvaCarte(l); v.chiudi(); toast(nuova ? "💳 Carta aggiunta" : "✅ Salvata"); if (dopo) dopo(); }
    catch (err) { toast("⚠️ " + err.message); }
  };
  q("#cf-del") && (q("#cf-del").onclick = async () => {
    if (!(await conferma(`Eliminare la carta “${c.nome}”?`))) return;
    await salvaCarte((await caricaCarte()).filter((y) => y.id !== c.id)); v.chiudi(); toast("🗑️ Carta eliminata"); if (dopo) dopo();
  });
  aggiorna();
}

/* ================================================================== PAGAMENTI (pagoPA dell'università, multe, tasse, bollette…) */
const COLORI_PAG = { "università": "#8a7444", universita: "#8a7444", multe: "#9c4a4a", "tasse e tributi": "#5c6f91", bollette: "#b0643c", "sanità e ticket": "#3f6f6a", altro: "#7c828c" };
const colorePag = (cat) => (cat && COLORI_PAG[cat.nome.toLowerCase()]) || "#1d3557";
const caricaPagamenti = async () => (await api("/api/pagamenti")) || [];
const salvaPagamenti = (l) => api("/api/pagamenti", { method: "PUT", json: l });
const radicePagamenti = () => S.cartelle.find((c) => c.tipo === "pagamenti" && c.padre == null);
const categoriePag = () => { const r = radicePagamenti(); return r ? (S.figli[r.id] || []) : []; };
const codiceSpaziato = (s) => String(s || "").replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ");
function statoPag(x) {
  if (x.pagato) return ["pagato", "✓ Pagato"];
  if (!x.scadenza) return ["", "Da pagare"];
  const g = giorniA(x.scadenza);
  return g < 0 ? ["scaduto", `Scaduto da ${-g} giorn${g === -1 ? "o" : "i"}`] : g === 0 ? ["oggi", "Scade oggi"] : g <= 7 ? ["vicino", `Tra ${g} giorn${g === 1 ? "o" : "i"}`] : ["", `Scade il ${dataIt(x.scadenza).replace(/ \d{4}$/, "")}`];
}
const ordinaPag = (l) => l.slice().sort((a, b) => (a.pagato - b.pagato) || (a.pagato ? (b.data_pagamento || "").localeCompare(a.data_pagamento || "") : (a.scadenza || "9999").localeCompare(b.scadenza || "9999")));
function htmlPagamento(x) {
  const cat = S.byId[x.cartella], [cls, testo] = statoPag(x);
  return `<button type="button" class="pag ${cls}" data-pag="${esc(x.id)}" style="--c:${colorePag(cat)}"><span class="pag-ico">${esc(cat?.icona || "💶")}</span>
    <span class="pag-corpo"><b>${esc(x.titolo)}</b><span>${esc(cat?.nome || "Pagamenti")}${x.codice ? " · pagoPA" : ""}${x.doc ? " · 📎" : ""}</span></span>
    <span class="pag-dx"><b>${euro(x.importo)}</b><i>${testo}</i></span></button>`;
}
function riepilogoPag(l) {
  const da = l.filter((x) => !x.pagato), anno = oggiIso().slice(0, 4);
  const somma = (v) => v.reduce((t, x) => t + (x.importo || 0), 0);
  const scaduti = da.filter((x) => x.scadenza && giorniA(x.scadenza) < 0), presto = da.filter((x) => x.scadenza && giorniA(x.scadenza) >= 0 && giorniA(x.scadenza) <= 30);
  const pagatiAnno = l.filter((x) => x.pagato && (x.data_pagamento || x.scadenza || "").startsWith(anno));
  return `<div class="bilancio pag-bil"><div class="bil-top"><div><div class="bil-et">Da pagare</div><div class="bil-num">${euro(somma(da))}</div>
      <div class="bil-sub">${da.length ? `${da.length} pagament${da.length === 1 ? "o" : "i"} in sospeso` : "Sei in pari, niente da pagare 🎉"}</div></div><div class="bil-ico">${svg("euro")}</div></div>
    <div class="bil-griglia">
      <div><div class="bil-et">Scaduti</div><div class="bil-n ${scaduti.length ? "giu" : ""}">${scaduti.length ? euro(somma(scaduti)) : "—"}</div><div class="bil-sub">${scaduti.length} da sistemare</div></div>
      <div><div class="bil-et">Entro 30 giorni</div><div class="bil-n">${presto.length ? euro(somma(presto)) : "—"}</div><div class="bil-sub">${presto.length} in arrivo</div></div>
      <div><div class="bil-et">Pagati nel ${anno}</div><div class="bil-n su">${euro(somma(pagatiAnno))}</div><div class="bil-sub">${pagatiAnno.length} pagament${pagatiAnno.length === 1 ? "o" : "i"}</div></div>
    </div></div>`;
}
const htmlListePag = (l) => {
  const da = ordinaPag(l.filter((x) => !x.pagato)), fatti = ordinaPag(l.filter((x) => x.pagato));
  return `${da.length ? `<div class="sezione"><h2>Da pagare</h2><span class="muted small">${da.length}</span></div><div class="pag-lista">${da.map(htmlPagamento).join("")}</div>` : ""}
    ${fatti.length ? `<details class="pag-fatti" ${da.length ? "" : "open"}><summary><span>✓ Pagati</span><span class="muted small">${fatti.length}</span></summary><div class="pag-lista">${fatti.map(htmlPagamento).join("")}</div></details>` : ""}
    ${!l.length ? `<button class="vuoto-cta" id="pag-primo"><span class="big">💶</span><b>Aggiungi il primo pagamento</b><span class="muted small">Un avviso pagoPA, una multa, una rata…</span></button>` : ""}`;
};

/* pagina principale: riepilogo, categorie e tutti i pagamenti */
async function vistaPagamenti(c) {
  const [pag, docs] = await Promise.all([caricaPagamenti(), api(`/api/documenti?cartella=${c.id}`)]);
  const cats = categoriePag();
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/cartelle" aria-label="Indietro">‹</a><h1 style="font-size:28px"><span class="icona-titolo">${esc(c.icona)}</span> ${esc(c.nome)}<small>pagoPA, multe, tasse, bollette</small></h1></div>
    ${riepilogoPag(pag)}
    <div class="sezione"><h2>Categorie</h2><a href="#" id="pag-cat-nuova">＋ Nuova</a></div>
    <div class="pag-cat">${cats.map((k) => { const l = pag.filter((x) => x.cartella === k.id), da = l.filter((x) => !x.pagato);
      return `<a class="pag-cat-t" href="#/c/${k.id}" style="--c:${colorePag(k)}"><span class="pag-cat-ico">${esc(k.icona)}</span><b>${esc(k.nome)}</b>
        <small>${da.length ? `${da.length} da pagare · ${euro(da.reduce((t, x) => t + (x.importo || 0), 0))}` : l.length ? "tutto pagato ✓" : "vuota"}</small></a>`; }).join("")}</div>
    <button class="btn block" id="pag-nuovo" style="margin-top:14px">＋ Nuovo pagamento</button>
    <div id="pag-liste">${htmlListePag(pag)}</div>
    ${docs.length ? `<div class="sezione"><h2>Documenti</h2><span class="muted small">${docs.length}</span></div><div id="docs">${htmlDocs(docs)}</div>` : ""}`;
  const ric = () => vistaPagamenti(S.byId[c.id] || c);
  if (docs.length) collegaDocs($("#docs"), docs, ric);
  collegaPagamenti(app, pag, ric, null);
  $("#pag-cat-nuova").onclick = async (e) => {
    e.preventDefault();
    const nome = await chiedi("Nuova categoria di pagamenti", "", { placeholder: "Es. Abbonamenti, Condominio, Assicurazioni…" }); if (!nome || !nome.trim()) return;
    await api("/api/cartelle", { method: "POST", json: { nome: nome.trim(), padre: c.id } }); await caricaCartelle(); ric();
  };
}
/* dentro una categoria (es. Università): i suoi pagamenti sopra, i documenti sotto */
async function htmlPagamentiCategoria(cat) {
  const l = (await caricaPagamenti()).filter((x) => x.cartella === cat.id);
  return { l, html: `${riepilogoPag(l)}<button class="btn block" id="pag-nuovo" style="margin:4px 0 6px">＋ Nuovo pagamento in ${esc(cat.nome)}</button><div id="pag-liste">${htmlListePag(l)}</div>` };
}
function collegaPagamenti(el, lista, ric, catPre) {
  $("#pag-nuovo", el) && ($("#pag-nuovo", el).onclick = () => schedaPagamento({ cartella: catPre ?? categoriePag()[0]?.id ?? null }, ric));
  $("#pag-primo", el) && ($("#pag-primo", el).onclick = () => schedaPagamento({ cartella: catPre ?? categoriePag()[0]?.id ?? null }, ric));
  $("#pag-liste", el) && ($("#pag-liste", el).onclick = (e) => { const b = e.target.closest("[data-pag]"); if (b) schedaPagamento(lista.find((x) => x.id === b.dataset.pag), ric); });
}

/* carico un file nella cartella giusta e ne restituisco l'identificativo */
async function caricaUnFile(file, cartella, app = null) {
  svuotaMemoria();
  if (LOC) return (await window.LOCALE.carica([file], { cartella, app })).ids[0];
  const fd = new FormData(); fd.append("file", file, file.name); if (cartella != null) fd.append("cartella", cartella);
  if (app != null) fd.append("appuntamento", app);
  const r = await fetch("/api/documenti", { method: "POST", body: fd, credentials: "same-origin" });
  if (!r.ok) throw new Error("Caricamento non riuscito");
  svuotaMemoria(); return (await r.json()).ids[0];
}

/* scheda di un pagamento: nuovo o da modificare */
async function schedaPagamento(x, dopo) {
  const nuovo = !x.id, cats = categoriePag();
  let cat = x.cartella ?? cats[0]?.id ?? null, pagato = !!x.pagato, doc = x.doc || null;
  const v = foglio(`<h3>💶 ${nuovo ? "Nuovo pagamento" : "Pagamento"} ${xBtn}</h3>
    ${nuovo ? "" : `<div class="pag-testa" id="pg-testa"></div>`}
    <input type="text" id="pg-tit" class="ap-titolo" value="${esc(x.titolo || "")}" placeholder="Cosa devi pagare? (es. 2ª rata tasse universitarie)" autocomplete="off">
    <div class="ap-et">Categoria</div>
    <div class="pag-scelta" id="pg-cat">${cats.map((k) => `<button type="button" data-k="${k.id}" class="${k.id === cat ? "on" : ""}" style="--c:${colorePag(k)}"><span>${esc(k.icona)}</span>${esc(k.nome)}</button>`).join("")}</div>
    <div class="riga" style="margin-top:12px"><label class="campo"><span>Importo (€)</span><input type="text" id="pg-imp" inputmode="decimal" value="${x.importo != null ? String(x.importo).replace(".", ",") : ""}" placeholder="0,00"></label>
      <label class="campo"><span>Scadenza</span><input type="date" id="pg-scad" value="${esc(x.scadenza || "")}"></label></div>
    <label class="campo"><span>Codice avviso pagoPA <i class="muted">(18 cifre, facoltativo)</i></span><input type="text" id="pg-cod" inputmode="numeric" autocomplete="off" value="${esc(codiceSpaziato(x.codice))}" placeholder="3020 0000 0000 0000 00"></label>
    <label class="campo"><span>Ente <i class="muted">(facoltativo)</i></span><input type="text" id="pg-ente" value="${esc(x.ente || "")}" placeholder="Es. Università di Camerino, Comune di Ancona"></label>
    <div class="pag-pagato"><button type="button" class="chip ${pagato ? "on" : ""}" id="pg-pagato">${pagato ? "✓ Pagato" : "Segna come pagato"}</button>
      <label class="campo" id="pg-quando" ${pagato ? "" : "hidden"}><span>Pagato il</span><input type="date" id="pg-data" value="${esc(x.data_pagamento || oggiIso())}"></label></div>
    <div class="campo"><span>Avviso o ricevuta <i class="muted">(PDF o foto)</i></span><div class="pag-doc" id="pg-doc"></div></div>
    <label class="campo"><span>Note <i class="muted">(facoltativo)</i></span><input type="text" id="pg-note" value="${esc(x.note || "")}" placeholder="Es. pagato con la carta, IUV…"></label>
    <button class="btn block" id="pg-salva">Salva</button>
    ${nuovo ? "" : `<button type="button" class="btn danger block" id="pg-del" style="margin-top:8px">🗑️ Elimina pagamento</button>`}`);
  const q = (s) => $(s, v);
  const importo = () => { const t = q("#pg-imp").value.trim().replace(/\s|€/g, ""); if (!t) return null; const n = +(/,/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t); return isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
  const codice = () => q("#pg-cod").value.replace(/\D/g, "");
  const testa = () => {
    if (!q("#pg-testa")) return;
    const y = { ...x, pagato, scadenza: q("#pg-scad").value || null }, [cls, t] = statoPag(y), k = S.byId[cat];
    q("#pg-testa").innerHTML = `<div class="pag-grande ${cls}" style="--c:${colorePag(k)}"><span class="pag-ico">${esc(k?.icona || "💶")}</span><div><b>${euro(importo() || 0)}</b><span>${t}</span></div></div>
      ${codice() ? `<div class="pag-cod"><span>Codice avviso</span><b>${esc(codiceSpaziato(codice()))}</b><div class="riga"><button type="button" class="btn sec small" id="pg-copia">📋 Copia codice</button>
        <a class="btn sec small" href="https://checkout.pagopa.it/" target="_blank" rel="noopener">Paga su pagoPA ↗</a></div></div>` : ""}`;
    q("#pg-copia") && (q("#pg-copia").onclick = () => copia(codice(), "Codice avviso copiato"));
  };
  const disegnaDoc = async () => {
    const box = q("#pg-doc");
    if (doc) {
      const d = (await api(`/api/documenti?cartella=${cat}`)).find((y) => y.id === doc) || (await api("/api/documenti")).find((y) => y.id === doc);
      if (d) { box.innerHTML = `<button type="button" class="btn sec" id="pg-apri">📎 ${esc(d.nome)}</button><button type="button" class="btn sec small" id="pg-stacca">Scollega</button>`;
        q("#pg-apri").onclick = () => apriDoc(d, () => {}); q("#pg-stacca").onclick = () => { doc = null; disegnaDoc(); }; return; }
      doc = null;
    }
    box.innerHTML = `<button type="button" class="btn sec" id="pg-allega">📎 Allega un file</button>`;
    q("#pg-allega").onclick = () => {
      const inp = document.createElement("input"); inp.type = "file"; inp.accept = "application/pdf,image/*";
      inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return;
        try { doc = await caricaUnFile(f, cat); toast("📎 File salvato nella cartella " + (S.byId[cat]?.nome || "")); await caricaCartelle(); disegnaDoc(); }
        catch (err) { toast("⚠️ " + err.message); }
      };
      inp.click();
    };
  };
  q("#pg-cat").onclick = (e) => { const b = e.target.closest("[data-k]"); if (!b) return; cat = +b.dataset.k; $$("#pg-cat button", v).forEach((y) => y.classList.toggle("on", y === b)); testa(); };
  q("#pg-pagato").onclick = () => { pagato = !pagato; q("#pg-pagato").classList.toggle("on", pagato); q("#pg-pagato").textContent = pagato ? "✓ Pagato" : "Segna come pagato"; q("#pg-quando").hidden = !pagato; testa(); };
  q("#pg-cod").oninput = () => { const c = codice().slice(0, 18); const pos = q("#pg-cod").selectionStart === q("#pg-cod").value.length; q("#pg-cod").value = codiceSpaziato(c); if (pos) q("#pg-cod").setSelectionRange(999, 999); testa(); };
  ["#pg-imp", "#pg-scad"].forEach((s) => q(s).addEventListener("input", testa));
  q("#pg-salva").onclick = async () => {
    const titolo = q("#pg-tit").value.trim(), imp = importo();
    if (!titolo) { toast("Scrivi cosa devi pagare"); q("#pg-tit").focus(); return; }
    if (Number.isNaN(imp) || imp < 0) { toast("L'importo non è valido"); q("#pg-imp").focus(); return; }
    if (codice() && codice().length !== 18) { toast("Il codice avviso pagoPA ha 18 cifre"); q("#pg-cod").focus(); return; }
    const dati = { ...x, titolo, cartella: cat, importo: imp, scadenza: q("#pg-scad").value || null, codice: codice() || null, ente: q("#pg-ente").value.trim(),
      pagato, data_pagamento: pagato ? q("#pg-data").value || oggiIso() : null, doc, note: q("#pg-note").value.trim() };
    const l = await caricaPagamenti();
    if (nuovo) l.push({ ...dati, id: crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2), creato: new Date().toISOString() });
    else { const i = l.findIndex((y) => y.id === x.id); if (i >= 0) l[i] = dati; }
    try { await salvaPagamenti(l); v.chiudi(); toast(nuovo ? "💶 Pagamento aggiunto" : pagato && !x.pagato ? "✅ Segnato come pagato" : "✅ Salvato"); if (dopo) dopo(); }
    catch (err) { toast("⚠️ " + err.message); }
  };
  q("#pg-del") && (q("#pg-del").onclick = async () => {
    if (!(await conferma(`Eliminare “${x.titolo}”?`, "Elimina", "L'eventuale file allegato resta nella cartella."))) return;
    await salvaPagamenti((await caricaPagamenti()).filter((y) => y.id !== x.id)); v.chiudi(); toast("🗑️ Eliminato"); if (dopo) dopo();
  });
  testa(); disegnaDoc();
  if (nuovo && matchMedia("(pointer:fine)").matches) setTimeout(() => q("#pg-tit").focus(), 80);
}

/* ================================================================== CALENDARIO */
const FASCE = [["tutto", "", "Tutto il giorno"], ["notte", "", "Notte", 0, 6], ["mattina", "", "Mattina", 6, 12], ["pomeriggio", "", "Pomeriggio", 12, 18], ["sera", "", "Sera", 18, 24]];
const cal = { mese: null, giorno: null, vista: memo.get("cal-vista") || "mese" };
async function vistaAgenda() {
  const tutti = await api("/api/appuntamenti?tutti=true");
  if (!LOC && !S.feedCal) { try { const s = await api("/api/impostazioni"); S.feedCal = `webcal://${location.host}/calendario/${s.token_calendario}.ics`; } catch (e) { /* resta il comando */ } }
  if (!cal.giorno) { cal.giorno = oggiIso(); cal.mese = cal.giorno.slice(0, 7); }
  const statoApple = S.feedCal ? `<span class="ok">Sincronizzato in automatico</span>` : fileCalAuto() ? `<span class="ok">Ogni appuntamento nuovo va nel Calendario</span>` : "Spento: lo aggiungi tu dall'appuntamento";
  app.innerHTML = `<div class="top"><h1>Calendario<small>${cal.vista === "elenco" ? "I prossimi impegni, giorno per giorno" : "Tocca un giorno per vedere i suoi appuntamenti"}</small></h1><button class="btn sec small" id="cal-oggi">Oggi</button></div>
    <div class="cal-barra"><div class="segmento" id="cal-vista"><button type="button" data-v="mese" class="${cal.vista === "mese" ? "on" : ""}">Mese</button><button type="button" data-v="elenco" class="${cal.vista === "elenco" ? "on" : ""}">Elenco</button></div></div>
    <div id="cal-filtri"></div>
    <div class="cal" id="calendario" ${cal.vista === "elenco" ? "hidden" : ""}>
      <div class="cal-testa"><button class="iconbtn" id="cal-prima" aria-label="Mese precedente">‹</button><b id="cal-titolo"></b><button class="iconbtn" id="cal-dopo" aria-label="Mese successivo">›</button></div>
      <div class="cal-sett">${["L", "M", "M", "G", "V", "S", "D"].map((x) => `<span>${x}</span>`).join("")}</div>
      <div class="cal-griglia" id="cal-griglia"></div>
    </div>
    <div class="cal-giorno" id="cal-giorno" aria-live="polite" ${cal.vista === "elenco" ? "hidden" : ""}></div>
    <div id="cal-elenco" ${cal.vista === "elenco" ? "" : "hidden"}></div>
    <button class="cal-apple" id="collega" type="button"><span class="ca-ico"><small>${GIORNI[new Date().getDay()].slice(0, 3)}</small><b>${new Date().getDate()}</b></span>
      <span class="ca-testo"><b>Calendario dell'iPhone</b><span>${statoApple}</span></span><span class="dx">›</span></button>`;
  const perGiorno = () => {
    const on = filtriApp(), m = {};
    tutti.filter((a) => on.includes(gruppoDi(a.categoria))).forEach((a) => {
      let d = a.inizio.slice(0, 10); const f = (a.fine || a.inizio).slice(0, 10);
      for (let i = 0; i < 62 && d <= f; i++) { (m[d] ||= []).push(a); d = piuGiorni(d, 1); }
    });
    return m;
  };
  let mappa = perGiorno();
  const disegnaFiltri = () => {
    const conte = {};
    tutti.filter((a) => a.inizio.slice(0, 7) === cal.mese).forEach((a) => { const k = gruppoDi(a.categoria); conte[k] = (conte[k] || 0) + 1; });
    $("#cal-filtri").innerHTML = htmlFiltriApp(conte);
  };
  const disegnaMese = () => {
    const [y, m] = cal.mese.split("-").map(Number), primo = new Date(y, m - 1, 1), inizio = new Date(y, m - 1, 1 - ((primo.getDay() + 6) % 7));
    $("#cal-titolo").textContent = `${MESI_L[m - 1][0].toUpperCase()}${MESI_L[m - 1].slice(1)} ${y}`;
    let h = "";
    for (let i = 0; i < 42; i++) {
      const d = new Date(inizio.getFullYear(), inizio.getMonth(), inizio.getDate() + i), k = isoLocale(d), l = mappa[k] || [];
      if (i === 35 && d.getMonth() !== m - 1) break;   // 5 righe quando bastano
      const cls = [d.getMonth() !== m - 1 ? "fuori" : "", k === oggiIso() ? "oggi" : "", k === cal.giorno ? "sel" : "", l.length ? "pieno" : ""].filter(Boolean).join(" ");
      const punti = [...new Set(l.map((a) => (a.completato ? "fatto" : GRUPPI_APP[gruppoDi(a.categoria)].col)))].slice(0, 3).map((c) => (c === "fatto" ? `<i class="fatto"></i>` : `<i style="--c:${c}"></i>`)).join("");
      h += `<button type="button" class="cal-d ${cls}" data-g="${k}" aria-label="${d.getDate()} ${MESI_L[d.getMonth()]}${l.length ? `, ${l.length} appuntament${l.length === 1 ? "o" : "i"}` : ""}"><span>${d.getDate()}</span><em>${punti}</em></button>`;
    }
    $("#cal-griglia").innerHTML = h;
  };
  const rigaApp = (a) => {
    const gr = GRUPPI_APP[gruppoDi(a.categoria)];
    return `<div class="cg-app ${a.completato ? "fatto" : ""}" data-app="${a.id}" style="--c:${gr.col}"><button type="button" class="cg-spunta" data-fatto="${a.id}" aria-label="${a.completato ? "Segna come da fare" : "Segna come completato"}">${a.completato ? "✓" : ""}</button><div class="cg-ora">${a.tutto_il_giorno ? "tutto il giorno" : `${oraDa(a.inizio)}<small>${oraDa(a.fine)}</small>`}</div>
      <div class="cg-corpo"><b>${esc(a.titolo)}${a.allegati ? ` <i class="clip">📎${a.allegati}</i>` : ""}</b><span>${[gr.nome, a.luogo ? esc(a.luogo) : "", testoNote(a.note) ? esc(testoNote(a.note)) : ""].filter(Boolean).join(" · ")}</span></div><span class="dx">›</span></div>`;
  };
  /* elenco: da oggi in avanti, raggruppato per giorno */
  const disegnaElenco = () => {
    const giorni = Object.keys(mappa).filter((k) => k >= oggiIso()).sort().slice(0, 40);
    $("#cal-elenco").innerHTML = giorni.length ? giorni.map((k) => {
      const d = new Date(k + "T00:00"), rel = giorniA(k), l = mappa[k].slice().sort((a, b) => a.inizio.localeCompare(b.inizio));
      const quando = rel === 0 ? "Oggi" : rel === 1 ? "Domani" : rel < 7 ? "" : `tra ${rel} giorni`;
      return `<div class="elenco-giorno"><div class="eg-testa"><b>${d.getDate()} ${MESI_L[d.getMonth()]}</b><span>${GIORNI[d.getDay()]}${d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""}</span>${quando ? `<span class="tag">${quando}</span>` : ""}</div>${l.map(rigaApp).join("")}</div>`;
    }).join("") : `<button class="cg-vuoto" id="cg-vuoto"><b>Nessun impegno in arrivo</b><span class="small muted">Tocca per aggiungere un appuntamento</span></button>`;
  };
  const disegnaGiorno = () => {
    const g = cal.giorno, l = (mappa[g] || []).slice().sort((a, b) => a.inizio.localeCompare(b.inizio));
    $("#cal-giorno").innerHTML = htmlGiornata(g, l);
  };
  const vaiAlGiorno = (g) => {
    cal.giorno = g;
    if (g.slice(0, 7) !== cal.mese) { cal.mese = g.slice(0, 7); disegnaFiltri(); disegnaMese(); }
    else $$("#cal-griglia .cal-d").forEach((x) => x.classList.toggle("sel", x.dataset.g === g));
    disegnaGiorno();
  };
  const vai = (delta) => { const [y, m] = cal.mese.split("-").map(Number); cal.mese = isoLocale(new Date(y, m - 1 + delta, 1)).slice(0, 7); disegnaFiltri(); disegnaMese(); };
  $("#cal-prima").onclick = () => vai(-1);
  $("#cal-dopo").onclick = () => vai(1);
  $("#cal-oggi").onclick = () => { cal.giorno = oggiIso(); cal.mese = cal.giorno.slice(0, 7); disegnaFiltri(); disegnaMese(); disegnaGiorno(); if (cal.vista === "elenco") scrollTo({ top: 0, behavior: "smooth" }); };
  $("#cal-vista").onclick = (e) => {
    const b = e.target.closest("[data-v]"); if (!b || b.dataset.v === cal.vista) return;
    cal.vista = b.dataset.v; memo.set("cal-vista", cal.vista); vistaAgenda();
  };
  $("#cal-griglia").onclick = (e) => { const b = e.target.closest("[data-g]"); if (b) vaiAlGiorno(b.dataset.g); };
  let x0 = null;   // scorri a destra/sinistra per cambiare mese
  $("#calendario").addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  $("#calendario").addEventListener("touchend", (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 55) vai(dx < 0 ? 1 : -1); });
  collegaFiltriApp($("#cal-filtri"), () => { mappa = perGiorno(); disegnaFiltri(); disegnaMese(); disegnaGiorno(); disegnaElenco(); });
  $("#cal-giorno").onclick = (e) => toccoGiornata(e, { g: cal.giorno, lista: tutti, cambia: vaiAlGiorno, dopo: vistaAgenda });
  const tocco = async (e) => {
    if (e.target.closest("#cg-nuovo, #cg-vuoto")) return schedaAppuntamento({ inizio: cal.giorno }, vistaAgenda);
    const sp = e.target.closest("[data-fatto]");
    if (sp) {
      const a = tutti.find((x) => x.id === +sp.dataset.fatto); a.completato = !a.completato;
      await api(`/api/appuntamenti/${a.id}`, { method: "PUT", json: a });
      toast(a.completato ? "Completato: resta nel calendario, non più in Home" : "Di nuovo da fare"); mappa = perGiorno(); disegnaMese(); disegnaGiorno(); disegnaElenco(); return;
    }
    const v = e.target.closest("[data-app]"); if (v) schedaAppuntamento(tutti.find((a) => a.id === +v.dataset.app), vistaAgenda);
  };
  $("#cal-elenco").onclick = tocco;
  $("#collega").onclick = () => apriCalendarioIphone(vistaAgenda);
  const b = document.createElement("button"); b.className = "fab"; b.innerHTML = "<span>＋</span>"; b.setAttribute("aria-label", "Nuovo appuntamento");
  b.onclick = () => schedaAppuntamento({ inizio: cal.giorno }, vistaAgenda); app.appendChild(b);
  disegnaFiltri(); disegnaMese(); disegnaGiorno(); disegnaElenco();
}

/* ------------------------------------------------------------------ scheda appuntamento: nuovo o modifica, tutto a tocchi */
const DURATE = [[30, "30 min"], [60, "1 ora"], [90, "1 h 30"], [120, "2 ore"], [180, "3 ore"]];
/* avviso sul Calendario dell'iPhone: minuti prima dell'inizio, null = nessuno (negativo = dopo l'inizio, per i giorni interi) */
const AVVISI_ORA = [[null, "Nessuno"], [0, "All'inizio"], [15, "15 min prima"], [30, "30 min prima"], [60, "1 ora prima"], [120, "2 ore prima"], [1440, "1 giorno prima"], [2880, "2 giorni prima"], [10080, "1 settimana prima"]];
const AVVISI_GIORNO = [[null, "Nessuno"], [-540, "Il giorno stesso alle 9"], [900, "Il giorno prima alle 9"], [2340, "2 giorni prima alle 9"], [9540, "1 settimana prima alle 9"]];
const testoAvviso = (m, tutto) => { if (m == null) return ""; const t = (tutto ? AVVISI_GIORNO : AVVISI_ORA).find((x) => x[0] === m); return t ? t[1] : m >= 0 ? `${m} min prima` : "il giorno stesso"; };
const minutiDi = (t) => { const [h, m] = String(t || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const hhmm = (n) => { n = Math.max(0, Math.min(23 * 60 + 59, n)); return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`; };
function schedaAppuntamento(a = {}, dopo) {
  const nuovo = !a.id;
  let gr = a.categoria ? gruppoDi(a.categoria) : memo.get("ultima-cat-app") && GRUPPI_APP[memo.get("ultima-cat-app")] ? memo.get("ultima-cat-app") : "personale";
  let tutto = !!a.tutto_il_giorno, capito = null, completato = !!a.completato, avviso = a.avviso ?? null;
  const g0 = (a.inizio || oggiIso()).slice(0, 10), da0 = oraDa(a.inizio) || "09:00", al0 = oraDa(a.fine) || hhmm(minutiDi(da0) + 60);
  let durata = Math.max(15, minutiDi(al0) - minutiDi(da0));
  const v = foglio(`<h3>${nuovo ? "Nuovo appuntamento" : "Appuntamento"} ${xBtn}</h3>
    ${nuovo ? `<input type="text" id="ap-veloce" class="ap-veloce" placeholder="✨ Scrivi veloce: “dentista martedì alle 10”" autocomplete="off" enterkeyhint="done">
      <div class="small muted ap-capito" id="ap-capito"></div>` : ""}
    <input type="text" id="ap-tit" class="ap-titolo" value="${esc(a.titolo || "")}" placeholder="Cosa devi fare?" autocomplete="off">
    <div class="ap-cat" id="ap-cat">${Object.entries(GRUPPI_APP).map(([k, x]) => `<button type="button" data-k="${k}" class="${k === gr ? "on" : ""}" style="--c:${x.col}"><span>${x.ico}</span>${x.nome}</button>`).join("")}</div>
    <div class="ap-et">Giorno</div>
    <div class="ap-giorni" id="ap-giorni"></div>
    <label class="ap-altra-data"><span>📅 Altra data</span><input type="date" id="ap-data" value="${esc(g0)}"></label>
    <div class="ap-et">Orario</div>
    <div class="ap-chips"><button type="button" class="chip ${tutto ? "on" : ""}" id="ap-tutto">Tutto il giorno</button></div>
    <div id="ap-ore" ${tutto ? "hidden" : ""}>
      <div class="riga"><label class="campo"><span>Dalle</span><input type="time" id="ap-da" value="${esc(da0)}"></label><label class="campo"><span>Alle</span><input type="time" id="ap-al" value="${esc(al0)}"></label></div>
      <div class="ap-chips" id="ap-durate">${DURATE.map(([m, t]) => `<button type="button" class="chip" data-m="${m}">${t}</button>`).join("")}</div>
    </div>
    <div class="ap-riepilogo" id="ap-riep"></div>
    <div class="ap-et">🔔 Avviso sul Calendario</div>
    <div class="ap-chips ap-avvisi" id="ap-avvisi"></div>
    <details class="ap-altro" ${a.luogo || a.note ? "open" : ""}><summary>📍 Luogo e note</summary>
      <label class="campo"><span>Dove</span><input type="text" id="ap-luogo" value="${esc(a.luogo || "")}" placeholder="Es. Studio dentistico, via Roma 12"></label>
      <label class="campo"><span>Note</span><input type="text" id="ap-note" value="${esc(a.note || "")}" placeholder="Es. portare le analisi"></label></details>
    <div class="ap-allegati-box"><div class="ap-et">🎟️ Biglietti e allegati</div>
      <div class="ap-allegati" id="ap-all"></div>
      <button type="button" class="ap-agg-all" id="ap-agg-all">＋ Aggiungi biglietto, foto o PDF</button>
      <div class="small muted ap-all-nota">Restano solo qui, nell'appuntamento: non finiscono tra i documenti.</div></div>
    ${nuovo ? "" : `<button type="button" class="chip ap-fatto ${a.completato ? "on" : ""}" id="ap-fatto">${a.completato ? "✓ Completato" : "Segna come completato"}</button>`}
    <button class="btn block" id="ap-salva">${nuovo ? "Salva" + (calAutomatico() ? " e aggiungi al Calendario" : "") : "Salva modifiche"}</button>
    ${nuovo ? "" : `<button type="button" class="btn sec block" id="ap-cal" style="margin-top:8px">📲 Aggiungi al Calendario dell'iPhone</button><div class="azioni"><button class="btn danger" id="ap-del">🗑️ Elimina</button></div>`}`);
  const q = (s) => $(s, v);
  const rapidi = Array.from({ length: 7 }, (_, i) => piuGiorni(oggiIso(), i));
  const disegnaGiorni = () => {
    const cur = q("#ap-data").value;
    q("#ap-giorni").innerHTML = rapidi.map((g, i) => { const d = new Date(g + "T00:00");
      return `<button type="button" class="ap-g ${g === cur ? "on" : ""}" data-g="${g}"><small>${i === 0 ? "Oggi" : i === 1 ? "Domani" : GIORNI[d.getDay()].slice(0, 3)}</small><b>${d.getDate()}</b></button>`; }).join("");
  };
  const riepilogo = () => {
    const g = q("#ap-data").value;
    $$("#ap-durate .chip", v).forEach((b) => b.classList.toggle("on", !tutto && minutiDi(q("#ap-al").value) - minutiDi(q("#ap-da").value) === +b.dataset.m));
    if (!g) { q("#ap-riep").textContent = ""; return; }
    const d = new Date(g + "T00:00");
    q("#ap-riep").innerHTML = `🗓️ <b>${GIORNI[d.getDay()]} ${d.getDate()} ${MESI_L[d.getMonth()]}</b> · ${tutto ? "tutto il giorno" : `${q("#ap-da").value} – ${q("#ap-al").value}`}`;
  };
  const scegliGruppo = (k) => { gr = k; $$("#ap-cat button", v).forEach((x) => x.classList.toggle("on", x.dataset.k === k)); };
  q("#ap-cat").onclick = (e) => { const b = e.target.closest("[data-k]"); if (b) scegliGruppo(b.dataset.k); };
  q("#ap-giorni").onclick = (e) => { const b = e.target.closest("[data-g]"); if (!b) return; q("#ap-data").value = b.dataset.g; disegnaGiorni(); riepilogo(); };
  q("#ap-data").onchange = () => { disegnaGiorni(); riepilogo(); };
  const disegnaAvvisi = () => {
    const l = tutto ? AVVISI_GIORNO : AVVISI_ORA;
    if (avviso != null && !l.some((x) => x[0] === avviso)) avviso = null;   // passando da orario a giorno intero
    q("#ap-avvisi").innerHTML = l.map(([m, t]) => `<button type="button" class="chip ${m === avviso ? "on" : ""}" data-av="${m ?? ""}">${t}</button>`).join("");
  };
  q("#ap-avvisi").onclick = (e) => { const b = e.target.closest("[data-av]"); if (!b) return; avviso = b.dataset.av === "" ? null : +b.dataset.av; disegnaAvvisi(); };
  disegnaAvvisi();
  q("#ap-tutto").onclick = () => { tutto = !tutto; q("#ap-tutto").classList.toggle("on", tutto); q("#ap-ore").hidden = tutto; disegnaAvvisi(); riepilogo(); };
  q("#ap-da").onchange = () => { q("#ap-al").value = hhmm(minutiDi(q("#ap-da").value) + durata); riepilogo(); };
  q("#ap-al").onchange = () => { const d = minutiDi(q("#ap-al").value) - minutiDi(q("#ap-da").value); if (d > 0) durata = d; riepilogo(); };
  q("#ap-durate").onclick = (e) => { const b = e.target.closest("[data-m]"); if (!b) return; durata = +b.dataset.m; q("#ap-al").value = hhmm(minutiDi(q("#ap-da").value) + durata); riepilogo(); };
  // scrittura veloce: riempie i campi da sola
  let tv;
  q("#ap-veloce") && (q("#ap-veloce").oninput = () => {
    clearTimeout(tv);
    tv = setTimeout(async () => {
      const t = q("#ap-veloce").value.trim();
      if (!t) { q("#ap-capito").textContent = ""; return; }
      const r = await api("/api/appuntamenti/analizza", { method: "POST", json: { testo: t } });
      if (q("#ap-veloce").value.trim() !== t) return;
      if (!r.data) { q("#ap-capito").textContent = "🤔 Scrivi anche il giorno (es. domani, lunedì, il 16 dicembre)"; return; }
      capito = r;
      q("#ap-tit").value = r.titolo || q("#ap-tit").value;
      scegliGruppo(gruppoDi(r.categoria));
      q("#ap-data").value = r.data;
      tutto = !!r.tutto_il_giorno; q("#ap-tutto").classList.toggle("on", tutto); q("#ap-ore").hidden = tutto; disegnaAvvisi();
      if (!tutto && r.inizio) { q("#ap-da").value = oraDa(r.inizio) || q("#ap-da").value; q("#ap-al").value = oraDa(r.fine) || hhmm(minutiDi(q("#ap-da").value) + 60); durata = Math.max(15, minutiDi(q("#ap-al").value) - minutiDi(q("#ap-da").value)); }
      q("#ap-capito").textContent = "✨ Ho compilato i campi qui sotto: controlla e salva";
      disegnaGiorni(); riepilogo();
    }, 350);
  });
  // biglietti e allegati: solo dentro l'appuntamento. Se è nuovo, li carico dopo il salvataggio.
  let allegati = [], inAttesa = [];
  const disegnaAllegati = () => {
    const voce = (ico, nome, attr, img) => `<div class="ap-all" ${attr}><span class="ap-all-ico">${img ? `<img src="${img}" alt="">` : ico}</span><span class="ap-all-nome">${esc(nome)}</span><button type="button" class="ap-all-x" aria-label="Togli">✕</button></div>`;
    q("#ap-all").innerHTML = allegati.map((d) => voce(iconaFile(d), d.nome, `data-doc="${d.id}"`, (d.mime || "").startsWith("image/") ? urlMini(d) : ""))
      .concat(inAttesa.map((f, i) => voce(f.type.startsWith("image/") ? "🖼️" : f.type.includes("pdf") ? "📄" : "📎", f.name, `data-attesa="${i}"`, f.type.startsWith("image/") ? (f._u ||= URL.createObjectURL(f)) : ""))).join("");
  };
  const caricaAllegati = async () => { if (!nuovo) { allegati = await api(`/api/documenti?app=${a.id}`, { fresco: true }); disegnaAllegati(); } };
  q("#ap-agg-all").onclick = () => {
    const inp = document.createElement("input"); inp.type = "file"; inp.multiple = true; inp.accept = "image/*,application/pdf,.pkpass,.pdf";
    inp.onchange = async () => {
      const files = [...inp.files]; if (!files.length) return;
      if (nuovo) { inAttesa.push(...files); disegnaAllegati(); return; }
      try { for (const f of files) await caricaUnFile(f, null, a.id); toast(files.length > 1 ? `🎟️ ${files.length} allegati aggiunti` : "🎟️ Allegato aggiunto"); await caricaAllegati(); }
      catch (err) { toast("⚠️ " + err.message); }
    };
    inp.click();
  };
  q("#ap-all").onclick = async (e) => {
    const r = e.target.closest(".ap-all"); if (!r) return;
    if (e.target.closest(".ap-all-x")) {
      if (r.dataset.attesa != null) { inAttesa.splice(+r.dataset.attesa, 1); disegnaAllegati(); return; }
      const d = allegati.find((x) => x.id === +r.dataset.doc);
      if (!(await conferma(`Togliere “${d.nome}”?`, "Togli"))) return;
      await api(`/api/documenti/${d.id}`, { method: "DELETE" }); await caricaAllegati(); return;
    }
    if (r.dataset.doc) visore(allegati.find((x) => x.id === +r.dataset.doc));
    else { const f = inAttesa[+r.dataset.attesa]; visore({ nome: f.name, mime: f.type, _url: URL.createObjectURL(f), id: 0 }); }
  };
  const leggi = () => {
    const g = q("#ap-data").value, da = q("#ap-da").value, al = q("#ap-al").value;
    const stesso = a.categoria && gruppoDi(a.categoria) === gr;
    const icona = stesso && a.icona ? a.icona : capito && gruppoDi(capito.categoria) === gr && capito.icona ? capito.icona : GRUPPI_APP[gr].ico;
    return { ...(nuovo ? {} : a), titolo: q("#ap-tit").value.trim(), categoria: stesso ? a.categoria : capito && gruppoDi(capito.categoria) === gr ? capito.categoria : gr, icona,
      tutto_il_giorno: tutto, inizio: tutto ? g : `${g}T${da}`, fine: tutto ? g : `${g}T${al}`, luogo: q("#ap-luogo").value.trim(), note: q("#ap-note").value.trim(), completato, avviso };
  };
  q("#ap-salva").onclick = async () => {
    const dati = leggi();
    if (!dati.titolo) { toast("Scrivi cosa devi fare"); q("#ap-tit").focus(); return; }
    if (!q("#ap-data").value) { toast("Scegli il giorno"); return; }
    if (!tutto && minutiDi(q("#ap-al").value) <= minutiDi(q("#ap-da").value)) { toast("L'orario di fine deve essere dopo l'inizio"); return; }
    try {
      const x = await api(nuovo ? "/api/appuntamenti" : `/api/appuntamenti/${a.id}`, { method: nuovo ? "POST" : "PUT", json: dati });
      if (nuovo && inAttesa.length) for (const f of inAttesa) await caricaUnFile(f, null, x.id);
      memo.set("ultima-cat-app", gr); cal.giorno = dati.inizio.slice(0, 10); cal.mese = cal.giorno.slice(0, 7);
      v.remove();
      if (nuovo) dopoSalvataggio(x, dopo); else { toast("✅ Salvato"); if (dopo) dopo(); }
    } catch (err) { toast("⚠️ " + err.message); }
  };
  q("#ap-cal") && (q("#ap-cal").onclick = () => { v.remove(); aggiungiAlCalendario(leggi()); });
  q("#ap-fatto") && (q("#ap-fatto").onclick = () => { completato = !completato; q("#ap-fatto").classList.toggle("on", completato); q("#ap-fatto").textContent = completato ? "✓ Completato" : "Segna come completato"; });
  q("#ap-del") && (q("#ap-del").onclick = async () => {
    if (!(await conferma(`Eliminare “${a.titolo}”?`, "Elimina", allegati.length ? `Verranno eliminati anche ${allegati.length === 1 ? "il biglietto allegato" : `i ${allegati.length} allegati`}.` : ""))) return;
    await api(`/api/appuntamenti/${a.id}`, { method: "DELETE" }); v.remove(); toast("🗑️ Eliminato"); if (dopo) dopo();
  });
  disegnaGiorni(); riepilogo(); caricaAllegati();
  if (nuovo && matchMedia("(pointer:fine)").matches) setTimeout(() => q("#ap-tit").focus(), 80);
}

/* ================================================================== PALESTRA: schede in alto (Pesi · Corsa · Corpo, e in futuro altre) */
const SEZ_PALESTRA = [["palestra", "", "Pesi"], ["corsa", "", "Corsa"], ["corpo", "", "Corpo"]];
const htmlTestaPalestra = (k, sotto) => `<div class="top"><a class="iconbtn" href="#/" aria-label="Indietro">‹</a><h1 style="font-size:28px">Palestra<small>${sotto}</small></h1></div>
  <nav class="tab-palestra">${SEZ_PALESTRA.map(([h, i, n]) => `<a href="#/${h}" class="${h === k ? "on" : ""}">${n}</a>`).join("")}</nav>`;
async function vistaCorpo() {
  const [tutti, prof] = await Promise.all([api("/api/diario?tipo=peso"), api("/api/profilo")]);
  const ordT = tutti.slice().sort((x, y) => (x.data || "").localeCompare(y.data || "") || x.id - y.id);
  const ord = ordT.filter((x) => x.extra?.peso), vite = ordT.filter((x) => x.extra?.vita), grassi = ordT.filter((x) => x.extra?.grasso);
  const pAtt = ord[ord.length - 1], vAtt = vite[vite.length - 1], gAtt = grassi[grassi.length - 1];
  const alt = +prof.altezza || null, b = bmi(pAtt?.extra?.peso, alt);
  // variazione nell'ultimo mese: confronto con la misura più vicina a 30 giorni fa
  const rif = pAtt ? ord.filter((x) => x.data <= piuGiorni(pAtt.data, -25)).pop() : null;
  const delta = rif ? pAtt.extra.peso - rif.extra.peso : null;
  const whtr = vAtt && alt ? vAtt.extra.vita / alt : null;
  const magra = pAtt && gAtt ? pAtt.extra.peso * (1 - gAtt.extra.grasso / 100) : null;
  const fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString("it-IT");
  app.innerHTML = htmlTestaPalestra("corpo", "Peso, misure e composizione") + `
    <div class="al-numeri corpo-numeri">
      <button type="button" class="corpo-dato" id="agg-peso"><small>Peso</small><b>${pAtt ? kgTesto(pAtt.extra.peso) : "—"}</b><small>${pAtt ? dataIt(pAtt.data).replace(/ \d{4}$/, "") : "tocca per inserirlo"}</small></button>
      <div><small>Ultimo mese</small><b class="${delta == null ? "" : delta <= 0 ? "stato-ok" : "stato-warn"}">${delta == null ? "—" : (delta > 0 ? "+" : delta < 0 ? "−" : "") + fmt1(Math.abs(delta)) + " kg"}</b><small>${rif ? "dal " + dataIt(rif.data).replace(/ \d{4}$/, "") : "servono più misure"}</small></div>
      <div><small>BMI</small><b>${b ? dec(b.v, 1) : "—"}</b><small>${b ? b.etichetta : "serve peso e altezza"}</small></div>
      <button type="button" class="corpo-dato" id="agg-alt"><small>Altezza</small><b>${alt ? alt + " cm" : "—"}</b><small>${alt ? "tocca per cambiarla" : "tocca per inserirla"}</small></button>
      <div><small>Girovita</small><b>${vAtt ? fmt1(vAtt.extra.vita) + " cm" : "—"}</b><small>${whtr ? `vita/altezza ${dec(whtr, 2)} · ${whtr < 0.5 ? "nella norma" : whtr < 0.6 ? "da tenere d'occhio" : "alto"}` : "misura all'ombelico"}</small></div>
      <div><small>Massa grassa</small><b>${gAtt ? fmt1(gAtt.extra.grasso) + "%" : "—"}</b><small>${magra ? `massa magra ${kgTesto(magra)}` : "dalla bilancia smart"}</small></div>
    </div>
    <button class="btn block" id="nuovo-peso" style="margin:14px 0 10px">Nuova misurazione</button>
    ${ord.length >= 2 ? `<div class="grafico-card"><div class="g-tit">Peso</div><div id="g-peso"></div></div>` : `<p class="small muted" style="margin:6px 4px">Segna il peso ogni tanto: qui vedrai come cambia nel tempo.</p>`}
    ${vite.length >= 2 ? `<div class="grafico-card"><div class="g-tit">Girovita</div><div id="g-vita-c"></div></div>` : ""}
    ${grassi.length >= 2 ? `<div class="grafico-card"><div class="g-tit">Massa grassa</div><div id="g-grasso"></div></div>` : ""}
    ${ordT.length ? `<div class="sezione"><h2>Storico</h2></div><div class="lista" id="storico-corpo">${ordT.slice().reverse().slice(0, 15).map((x) => { const d = new Date(x.data + "T00:00"), e = x.extra || {};
      return `<div class="voce" data-mis="${x.id}"><div class="datebox" style="--c:var(--accent)"><div class="m">${MESI[d.getMonth()]}</div><div class="g">${d.getDate()}</div></div><div class="corpo"><div class="tit">${e.peso ? kgTesto(e.peso) : "—"}</div>
        <div class="sub">${[e.vita ? `vita ${fmt1(e.vita)} cm` : "", e.grasso ? `grasso ${fmt1(e.grasso)}%` : "", dataIt(x.data)].filter(Boolean).join(" · ")}</div></div><div class="dx">›</div></div>`; }).join("")}</div>` : ""}`;
  const ric = () => vistaCorpo();
  ["#agg-peso", "#agg-alt", "#nuovo-peso"].forEach((s) => ($(s).onclick = () => aggiornaCorpo(prof, pAtt, ric)));
  $("#storico-corpo") && ($("#storico-corpo").onclick = (e) => { const v = e.target.closest("[data-mis]"); if (v) aggiornaCorpo(prof, pAtt, ric, tutti.find((x) => x.id === +v.dataset.mis)); });
  const linea = (el, l, campo, nome, slot, fmt) => {
    const vals = l.map((x) => x.extra[campo]);
    window.Grafici.linea(el, { categorie: l.map((x) => dataIt(x.data).replace(/ \d{4}$/, "")), serie: [{ nome, slot, tipo: "linea", punti: true, valori: vals }],
      ...intervalloY(vals), formato: fmt, titoloTabella: "Vedi i numeri in tabella" });
  };
  $("#g-peso") && linea($("#g-peso"), ord, "peso", "Peso", 1, (v) => kgTesto(v).replace(" kg", ""));
  $("#g-vita-c") && linea($("#g-vita-c"), vite, "vita", "Girovita (cm)", 2, (v) => fmt1(v));
  $("#g-grasso") && linea($("#g-grasso"), grassi, "grasso", "Massa grassa (%)", 3, (v) => fmt1(v));
}

/* ------------------------------------------------------------------ le mie case: in affitto e di proprietà */
function htmlCase(figli) {
  const aff = figli.filter((f) => f.tipo === "affitto"), prop = figli.filter((f) => f.tipo === "proprieta"), altro = figli.filter((f) => !["affitto", "proprieta"].includes(f.tipo));
  const vuoto = (t) => `<div class="card vuoto-mini small">${t}</div>`;
  return `<div class="sezione" style="margin-top:6px"><h2>🔑 In affitto</h2></div>${aff.length ? htmlCartelle(aff) : vuoto("Nessuna casa in affitto. Tocca “Aggiungi una casa”.")}
    <div class="sezione"><h2>🏡 Di proprietà</h2></div>${prop.length ? htmlCartelle(prop) : vuoto("Nessuna casa di proprietà.")}
    ${altro.length ? `<div class="sezione"><h2>📂 Altro della casa</h2></div>${htmlCartelle(altro)}` : ""}`;
}
function nuovaCasa(padre) {
  let tipo = "affitto";
  const v = foglio(`<h3>🏠 Nuova casa ${xBtn}</h3><form id="fc">
    <label class="campo"><span>Nome o indirizzo</span><input type="text" name="nome" required placeholder="Es. Via Roma 12, Casa al mare, Appartamento Bologna"></label>
    <div class="campo"><span>È…</span><div class="scelta-gruppo due" id="tipo-casa">
      <button type="button" data-t="affitto" class="on" style="--c:#0ea5a4"><span>🔑</span>In affitto</button>
      <button type="button" data-t="proprieta" style="--c:#f59e0b"><span>🏡</span>Di proprietà</button></div></div>
    <p class="small muted" id="spiega-casa" style="margin:-2px 4px 14px"></p>
    <button class="btn block">Crea</button></form>`);
  const spiega = () => ($("#spiega-casa", v).textContent = tipo === "affitto"
    ? "Dentro troverai: Contratto d'affitto, Bollette, Ricevute affitto, Manutenzione e le note."
    : "Dentro troverai: Atto e mutuo, Bollette, Condominio, Assicurazione casa, Manutenzione e le note.");
  spiega();
  $("#tipo-casa", v).onclick = (e) => { const b = e.target.closest("[data-t]"); if (!b) return; tipo = b.dataset.t; $$("#tipo-casa button", v).forEach((x) => x.classList.toggle("on", x === b)); spiega(); };
  setTimeout(() => $("[name=nome]", v).focus(), 80);
  $("#fc", v).onsubmit = async (e) => {
    e.preventDefault();
    const nome = new FormData(e.target).get("nome").trim(); if (!nome) return;
    const r = await api("/api/cartelle", { method: "POST", json: { nome, padre, tipo } });
    v.chiudi(); await caricaCartelle(); toast(tipo === "affitto" ? "🔑 Casa in affitto aggiunta" : "🏡 Casa di proprietà aggiunta"); location.hash = `#/c/${r.id}`;
  };
}

/* ------------------------------------------------------------------ note nelle cartelle (es. appunti su un lavoro) */
const eCartellaLavori = (c) => c && c.padre == null && /^lavoro/i.test(c.nome);
const eCartellaCase = (c) => c && c.padre == null && /^casa\b/i.test(c.nome);
const CON_MODELLO = ["lavoro", "affitto", "proprieta"];
const TESTA_MODELLO = {
  lavoro: ["💼", "Il mio lavoro", "Contratto, buste paga e i riquadri con i tuoi appunti."],
  affitto: ["🔑", "Casa in affitto", "Contratto d'affitto, bollette, ricevute e i riquadri con i tuoi appunti."],
  proprieta: ["🏡", "Casa di proprietà", "Atto e mutuo, bollette, condominio e i riquadri con i tuoi appunti."],
};
/* Riquadri: ogni lavoro (o casa, o cartella) ha dei riquadri con un titolo, in cui si scrive direttamente.
   Si salvano da soli mentre scrivi. */
const RIQUADRI_PRONTI = [["📅", "Periodo"], ["🕒", "Orari e turni"], ["💶", "Paga"], ["👥", "Colleghi e responsabili"], ["🧰", "Mansioni"], ["💬", "Commenti"],
  ["📍", "Indirizzo"], ["📞", "Contatti"], ["⭐", "Com'è andata"], ["🔑", "Proprietario"], ["💡", "Utenze"], ["🛠️", "Lavori da fare"]];
function htmlNote(c) {
  const note = c.note || [];
  if (!note.length && !CON_MODELLO.includes(c.tipo)) return "";
  return `<div class="sezione"><h2>🗂️ Riquadri</h2><a href="#" id="nuovo-riquadro">＋ Aggiungi</a></div>
    ${note.length ? `<div class="riquadri">${note.map((n) => `<div class="riquadro" data-rq="${esc(String(n.id))}">
        <div class="rq-testa"><span class="rq-ico">${esc(n.icona || "📝")}</span><b>${esc(n.titolo || "Nota")}</b><i class="rq-stato"></i>
          <button class="rq-menu" aria-label="Opzioni">⋯</button></div>
        <textarea rows="2" placeholder="Tocca per scrivere…">${esc(n.testo || "")}</textarea></div>`).join("")}</div>`
      : `<button class="vuoto-cta" id="primo-riquadro" style="margin-top:0;padding:20px"><span style="font-size:30px">🗂️</span><b>Aggiungi i tuoi riquadri</b><span class="muted small">Periodo, orari, paga, colleghi… ognuno nel suo riquadro</span></button>`}`;
}
function cresci(t) { t.style.height = "auto"; t.style.height = Math.max(t.scrollHeight, 52) + "px"; }
function collegaNote(c, dopo) {
  const nuovo = (e) => { e && e.preventDefault(); aggiungiRiquadro(c, dopo); };
  $("#nuovo-riquadro") && ($("#nuovo-riquadro").onclick = nuovo);
  $("#primo-riquadro") && ($("#primo-riquadro").onclick = nuovo);
  $$(".riquadro").forEach((box) => {
    const t = $("textarea", box), stato = $(".rq-stato", box), id = box.dataset.rq;
    let timer;
    const salva = async () => {
      clearTimeout(timer);
      const n = (c.note || []).find((x) => String(x.id) === id);
      if (!n || n.testo === t.value) return;
      n.testo = t.value; stato.textContent = "…";
      try { await api(`/api/cartelle/${c.id}`, { method: "PATCH", json: { note: c.note } }); stato.textContent = "✓ Salvato"; setTimeout(() => (stato.textContent = ""), 1800); }
      catch (err) { stato.textContent = "⚠️ non salvato"; }
    };
    cresci(t);
    t.oninput = () => { cresci(t); stato.textContent = ""; clearTimeout(timer); timer = setTimeout(salva, 800); };
    t.onblur = salva;
    $(".rq-menu", box).onclick = () => menuRiquadro(c, (c.note || []).find((x) => String(x.id) === id), dopo);
  });
}
async function salvaNote(c, note) {
  await api(`/api/cartelle/${c.id}`, { method: "PATCH", json: { note } });
  await caricaCartelle();
}
function aggiungiRiquadro(c, dopo, titoloIniziale = "") {
  const presenti = (c.note || []).map((n) => (n.titolo || "").toLowerCase());
  const pronti = RIQUADRI_PRONTI.filter(([, t]) => !presenti.includes(t.toLowerCase()));
  let icona = "📝";
  const v = foglio(`<h3>🗂️ Nuovo riquadro <span class="muted small" style="font-weight:500">· ${esc(c.nome)}</span> ${xBtn}</h3>
    ${pronti.length ? `<div class="etichetta">Scegli un riquadro pronto</div><div class="pronti">${pronti.map(([ic, t]) => `<button class="chip" data-ic="${ic}" data-t="${esc(t)}">${ic} ${esc(t)}</button>`).join("")}</div>
      ${c.tipo === "lavoro" && pronti.length > 3 ? `<button class="link-btn" id="tutti-std">＋ Aggiungi tutti quelli del lavoro (Periodo, Orari, Paga, Colleghi, Mansioni, Commenti)</button>` : ""}` : ""}
    <form id="fr" style="margin-top:12px"><div class="etichetta">…oppure creane uno tuo</div>
      <div class="riga" style="gap:8px"><input type="text" name="icona" value="📝" style="flex:0 0 64px;text-align:center;font-size:20px" aria-label="Icona">
        <input type="text" name="titolo" value="${esc(titoloIniziale)}" placeholder="Es. Divisa, Parcheggio, Ferie…" style="flex:1"></div>
      <button class="btn block" style="margin-top:12px">Aggiungi</button></form>`);
  const crea = async (lista) => {
    c.note = [...(c.note || []), ...lista.map(([ic, t]) => ({ titolo: t, icona: ic, testo: "" }))];
    await salvaNote(c, c.note); v.chiudi(); toast(lista.length > 1 ? "🗂️ Riquadri aggiunti" : "🗂️ Riquadro aggiunto");
    if (dopo) await dopo();
    const ultimo = $$(".riquadro textarea").pop(); if (ultimo && lista.length === 1) { ultimo.focus(); ultimo.scrollIntoView({ block: "center" }); }
  };
  $$(".pronti [data-t]", v).forEach((b) => (b.onclick = () => crea([[b.dataset.ic, b.dataset.t]])));
  $("#tutti-std", v) && ($("#tutti-std", v).onclick = () => crea(RIQUADRI_PRONTI.slice(0, 6).filter(([, t]) => !presenti.includes(t.toLowerCase()))));
  $("#fr", v).onsubmit = (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    if (!d.titolo.trim()) return toast("Scrivi il titolo del riquadro");
    crea([[[...d.icona.trim()].slice(0, 2).join("") || "📝", d.titolo.trim()]]);
  };
}
function menuRiquadro(c, n, dopo) {
  if (!n) return;
  const v = foglio(`<h3>${esc(n.icona || "📝")} ${esc(n.titolo || "Nota")} ${xBtn}</h3><div class="lista">
    <div class="voce" data-m="rinomina"><div class="thumb">✏️</div><div class="corpo"><div class="tit">Rinomina</div></div></div>
    <div class="voce" data-m="icona"><div class="thumb">😀</div><div class="corpo"><div class="tit">Cambia icona</div></div></div>
    <div class="voce" data-m="su"><div class="thumb">⬆️</div><div class="corpo"><div class="tit">Sposta più in alto</div></div></div>
    ${n.testo ? `<div class="voce" data-m="copia"><div class="thumb">📋</div><div class="corpo"><div class="tit">Copia il testo</div></div></div>` : ""}
    <div class="voce" data-m="elimina"><div class="thumb">🗑️</div><div class="corpo"><div class="tit" style="color:var(--danger)">Elimina riquadro</div></div></div></div>`);
  v.addEventListener("click", async (e) => {
    const m = e.target.closest("[data-m]")?.dataset.m; if (!m) return; v.chiudi();
    const note = c.note || [];
    if (m === "rinomina") { const t = await chiedi("Nuovo titolo", n.titolo || ""); if (!t || !t.trim()) return; n.titolo = t.trim(); }
    if (m === "icona") { const t = await chiedi("Nuova icona", n.icona || "📝", { aiuto: "Apri la tastiera delle emoji e scegline una." }); if (!t) return; n.icona = [...t.trim()].slice(0, 2).join(""); }
    if (m === "su") { const i = note.indexOf(n); if (i > 0) { note.splice(i, 1); note.splice(i - 1, 0, n); } }
    if (m === "copia") return copia(n.testo, "Testo copiato");
    if (m === "elimina") {
      if (n.testo && !(await conferma(`Eliminare il riquadro “${n.titolo}”?`, "Elimina", "Anche il testo scritto dentro verrà cancellato."))) return;
      note.splice(note.indexOf(n), 1);
    }
    await salvaNote(c, note); toast("✅ Fatto"); if (dopo) dopo();
  });
}
// (compatibilità) aprire una "nota" ora significa aggiungere un riquadro
function modificaNota(c, n, dopo) { return aggiungiRiquadro(c, dopo); }

async function vistaCartella(id) {
  const c = S.byId[id];
  if (!c) { location.hash = "#/"; return; }
  if (c.tipo === "pagamenti") return vistaPagamenti(c);
  const catPag = S.byId[c.padre]?.tipo === "pagamenti" ? await htmlPagamentiCategoria(c) : null;
  const docs = await api(`/api/documenti?cartella=${id}`);
  const figli = S.figli[id] || [];
  const perc = percorso(id);
  const indietro = perc.length > 1 ? `#/c/${perc[perc.length - 2].id}` : "#/cartelle";
  app.innerHTML = `
    <div class="top"><a class="iconbtn" href="${indietro}" aria-label="Indietro">‹</a>
      <h1 style="font-size:26px"><span class="icona-titolo">${esc(c.icona)}</span> ${esc(c.nome)}</h1>
      <button class="iconbtn" id="menu" aria-label="Opzioni">⋯</button></div>
    <div class="crumbs"><a href="#/cartelle">📁 Cartelle</a>${perc.map((p) => ` › <a href="#/c/${p.id}">${esc(p.nome)}</a>`).join("")}</div>
    ${TESTA_MODELLO[c.tipo] ? `<div class="lavoro-testa ${c.tipo}"><span>${TESTA_MODELLO[c.tipo][0]}</span><div style="flex:1"><b>${TESTA_MODELLO[c.tipo][1]}</b><div class="small muted">${TESTA_MODELLO[c.tipo][2]}</div></div>
      ${c.tipo !== "lavoro" ? `<button class="btn sec small" id="cambia-tipo">${c.tipo === "affitto" ? "🏡 È mia" : "🔑 In affitto"}</button>` : ""}</div>` : ""}
    ${catPag ? `<div id="pag-box">${catPag.html}</div>` : ""}
    ${eCartellaLavori(c) ? `<button class="btn block" id="nuovo-lavoro" style="margin-bottom:14px">💼 Aggiungi un lavoro</button>` : ""}
    ${eCartellaCase(c) ? `<button class="btn block" id="nuova-casa" style="margin-bottom:14px">🏠 Aggiungi una casa</button>` : ""}
    ${eVeicolo(c) ? `<div id="veicolo-box"></div>` : ""}${cartellaSalute()?.id === c.id ? `<div id="salute-box"></div>` : ""}
    ${eCartellaLavori(c) && figli.some((f) => f.tipo === "lavoro")
      ? `<div class="sezione" style="margin-top:6px"><h2>💼 I miei lavori</h2></div>${htmlCartelle(figli.filter((f) => f.tipo === "lavoro"))}
         ${figli.some((f) => f.tipo !== "lavoro") ? `<div class="sezione"><h2>🏛️ Tasse e altro</h2></div>${htmlCartelle(figli.filter((f) => f.tipo !== "lavoro"))}` : ""}`
      : eCartellaCase(c) ? htmlCase(figli)
      : cartellaMezzi()?.id === c.id ? await htmlMezzi(figli)
      : c.tipo === "lavoro" && figli.some((f) => f.tipo === "lavoro")
      ? `${figli.some((f) => f.tipo !== "lavoro") ? htmlCartelle(figli.filter((f) => f.tipo !== "lavoro")) : ""}
         <div class="sezione"><h2>📦 Incarichi e sedi</h2></div>${htmlCartelle(figli.filter((f) => f.tipo === "lavoro"))}`
      : figli.length ? htmlCartelle(figli) : ""}
    ${htmlNote(c)}
    ${c.tipo === "lavoro" ? `<button class="btn sec block" id="nuovo-incarico" style="margin-top:16px">${svg("piu")} Aggiungi un incarico o una sede</button>` : ""}
    ${docs.length ? `<div class="sezione"><h2>Documenti</h2><span class="muted small">${docs.length}</span></div><div id="docs">${htmlDocs(docs)}</div>` : ""}
    ${!docs.length && !catPag && !CON_MODELLO.includes(c.tipo) && !eCartellaLavori(c) && !eCartellaCase(c) && cartellaMezzi()?.id !== c.id ? `<button class="vuoto-cta" id="agg"><span class="big">${figli.length ? "📄" : esc(c.icona)}</span><b>${figli.length ? "Aggiungi un documento qui" : "Questa cartella è vuota"}</b><span class="muted small">Tocca per fotografare o scegliere un file</span></button>` : ""}`;
  const ric = () => vistaCartella(id);
  if (docs.length) collegaDocs($("#docs"), docs, ric);
  if (catPag) collegaPagamenti($("#pag-box"), catPag.l, ric, c.id);
  collegaNote(c, ric);
  $("#nuova-casa") && ($("#nuova-casa").onclick = () => nuovaCasa(id));
  $("#nuovo-mezzo") && ($("#nuovo-mezzo").onclick = () => nuovoMezzo(id));
  $("#veicolo-box") && (await disegnaVeicolo($("#veicolo-box"), c, ric));
  $("#salute-box") && (await disegnaSalute($("#salute-box"), ric));
  $("#nuovo-incarico") && ($("#nuovo-incarico").onclick = async () => {
    const nome = await chiedi(`Nuovo incarico in “${c.nome}”`, "", { placeholder: "Es. Inventario Coop Ancona",
      aiuto: "Creo una cartella con dentro Contratto, Buste paga e lo spazio per le note." });
    if (!nome || !nome.trim()) return;
    const r = await api("/api/cartelle", { method: "POST", json: { nome: nome.trim(), padre: id, tipo: "lavoro", icona: c.icona || "💼" } });
    await caricaCartelle(); toast("✅ Incarico aggiunto"); location.hash = `#/c/${r.id}`;
  });
  $("#cambia-tipo") && ($("#cambia-tipo").onclick = async () => {
    const nuovo = c.tipo === "affitto" ? "proprieta" : "affitto";
    if (!(await conferma(nuovo === "proprieta" ? "Segnare questa casa come di tua proprietà?" : "Segnare questa casa come in affitto?", "Conferma",
      "Aggiungo le cartelle che mancano (nessun documento viene spostato o cancellato)."))) return;
    await api(`/api/cartelle/${id}`, { method: "PATCH", json: { tipo: nuovo } }); await caricaCartelle(); toast("✅ Aggiornato"); ric();
  });
  $("#nuovo-lavoro") && ($("#nuovo-lavoro").onclick = async () => {
    const nome = await chiedi("Nome del lavoro", "", { placeholder: "Es. Bar Centrale, Amazon, Ripetizioni…", aiuto: "Creo la cartella con dentro Contratto e Buste paga, più lo spazio per le tue note." });
    if (!nome || !nome.trim()) return;
    const r = await api("/api/cartelle", { method: "POST", json: { nome: nome.trim(), padre: id, tipo: "lavoro", icona: "💼" } });
    await caricaCartelle(); toast("💼 Lavoro aggiunto"); location.hash = `#/c/${r.id}`;
  });
  $("#agg") && ($("#agg").onclick = () => $(".fab").click());
  $("#menu").onclick = () => {
    const v = foglio(`<h3>${esc(c.icona)} ${esc(c.nome)} ${xBtn}</h3><div class="lista">
      <div class="voce" data-m="nota"><div class="thumb">🗂️</div><div class="corpo"><div class="tit">Aggiungi un riquadro</div><div class="sub">Uno spazio con un titolo dove scrivere i tuoi appunti</div></div></div>
      <div class="voce" data-m="sotto"><div class="thumb">📁</div><div class="corpo"><div class="tit">Nuova sottocartella</div></div></div>
      <div class="voce" data-m="rinomina"><div class="thumb">✏️</div><div class="corpo"><div class="tit">Rinomina</div></div></div>
      <div class="voce" data-m="icona"><div class="thumb">😀</div><div class="corpo"><div class="tit">Cambia icona</div><div class="sub">Scegli una emoji</div></div></div>
      <div class="voce" data-m="sposta"><div class="thumb">↪️</div><div class="corpo"><div class="tit">Sposta cartella</div></div></div>
      <div class="voce" data-m="elimina"><div class="thumb">🗑️</div><div class="corpo"><div class="tit" style="color:var(--danger)">Elimina cartella</div><div class="sub">I documenti non vengono cancellati: tornano in “Da smistare”</div></div></div></div>`);
    v.addEventListener("click", async (e) => {
      const m = e.target.closest("[data-m]")?.dataset.m; if (!m) return; v.remove();
      try {
        if (m === "nota") return modificaNota(c, null, ric);
        if (m === "sotto") { const n = await chiedi(`Nuova cartella dentro “${c.nome}”`, "", { placeholder: "Es. 2026, Polizza, Fatture…" }); if (!n) return; await api("/api/cartelle", { method: "POST", json: { nome: n, padre: id } }); }
        if (m === "rinomina") { const n = await chiedi("Rinomina cartella", c.nome); if (!n) return; await api(`/api/cartelle/${id}`, { method: "PATCH", json: { nome: n } }); }
        if (m === "icona") { const n = await chiedi("Nuova icona", c.icona, { placeholder: "🚗", aiuto: "Apri la tastiera delle emoji (🙂 o 🌐) e scegline una." }); if (!n) return; await api(`/api/cartelle/${id}`, { method: "PATCH", json: { icona: [...n.trim()].slice(0, 2).join("") } }); }
        if (m === "sposta") { const p = await sceltaCartella("Sposta cartella in…", { attuale: c.padre, consentiRadice: true, escludi: id, etichetta: "Sposta qui" }); if (p === undefined) return; await api(`/api/cartelle/${id}`, { method: "PATCH", json: { padre: p, sposta_padre: true } }); }
        if (m === "elimina") {
          if (!(await conferma(`Eliminare la cartella “${c.nome}”?`, "Elimina", "Le sottocartelle vengono eliminate; i documenti finiscono in “Da smistare”."))) return;
          await api(`/api/cartelle/${id}`, { method: "DELETE" }); await caricaCartelle(); location.hash = indietro; return;
        }
        await caricaCartelle(); ric();
      } catch (err) { toast("⚠️ " + err.message); }
    });
  };
  fab(id, ric);
}

async function vistaDaSmistare() {
  const docs = await api("/api/documenti?da_smistare=true");
  app.innerHTML = `<div class="top"><h1>Da smistare<small>Documenti senza cartella</small></h1></div>
    ${docs.length ? `<p class="muted small" style="margin:-6px 4px 14px">Tocca un suggerimento ✨ per spostare il documento con un tocco.</p><div id="docs">${htmlDocs(docs, { suggerisci: true })}</div>`
      : `<div class="vuoto"><span class="big">✨</span><b>Tutto in ordine!</b><br>Qui finiscono i documenti che decidi di sistemare dopo${LOC ? "." : " e quelli inviati dal menu Condividi dell'iPhone."}</div>`}
    ${LOC ? `<div class="card" style="margin-top:16px"><b>📂 Hai salvato file nell'app File?</b><p class="small muted" style="margin:6px 0 12px">Se usi il comando “${CMD_INVIA}” dal menu Condividi, i file finiscono in <b>File › LifeApp › In arrivo</b>. Importali da qui:</p>
      <button class="btn block" id="importa">📂 Importa da File</button></div>` : ""}`;
  if (docs.length) collegaDocs($("#docs"), docs, vistaDaSmistare);
  $("#importa") && ($("#importa").onclick = () => scegliFile({ dopo: vistaDaSmistare }));
  fab(undefined, vistaDaSmistare);
}

async function vistaElenco(titolo, sotto, url) {
  const docs = await api(url);
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/cartelle">‹</a><h1 style="font-size:26px">${titolo}<small>${sotto}</small></h1></div>
    ${docs.length ? `<div id="docs">${htmlDocs(docs, { mostraCartella: true })}</div>` : `<div class="vuoto"><span class="big">🔎</span>Nessun documento trovato.</div>`}`;
  if (docs.length) collegaDocs($("#docs"), docs, render);
}

async function vistaScadenze() {
  const docs = await api("/api/scadenze");
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/cartelle">‹</a><h1 style="font-size:26px">⏰ Scadenze<small>Bolli, assicurazioni, revisioni, documenti</small></h1></div>
    ${docs.length ? `<div id="docs">${htmlDocs(docs, { mostraCartella: true })}</div>`
      : `<div class="vuoto"><span class="big">⏰</span>Nessuna scadenza impostata.<br>Quando salvi un bollo o un'assicurazione, LifeApp ti chiede quando scade.<br>Puoi anche aprire un documento e toccare <b>⏰ Aggiungi scadenza</b>.</div>`}`;
  if (docs.length) collegaDocs($("#docs"), docs, vistaScadenze);
}

/* ------------------------------------------------------------------ agenda */
function formAppuntamento(a) {
  const g = gruppoDi(a.categoria);
  return `<label class="campo"><span>Cosa</span><input type="text" id="a-tit" value="${esc(a.titolo)}"></label>
    <div class="campo"><span>Tipo</span><div class="scelta-gruppo" id="a-gruppo">${Object.entries(GRUPPI_APP).map(([k, v]) =>
      `<button type="button" data-g="${k}" class="${k === g ? "on" : ""}" style="--c:${v.col}"><span>${v.ico}</span>${v.nome}</button>`).join("")}</div></div>
    <label class="campo"><span>Giorno</span><input type="date" id="a-data" value="${esc((a.inizio || "").slice(0, 10))}"></label>
    <label class="switch"><span>Tutto il giorno</span><input type="checkbox" id="a-tutto" ${a.tutto_il_giorno ? "checked" : ""}></label>
    <div class="riga" id="a-ore" ${a.tutto_il_giorno ? "hidden" : ""}>
      <label class="campo"><span>Dalle</span><input type="time" id="a-da" value="${esc(oraDa(a.inizio) || "09:00")}"></label>
      <label class="campo"><span>Alle</span><input type="time" id="a-a" value="${esc(oraDa(a.fine) || "10:00")}"></label></div>
    <label class="campo"><span>Dove <i class="muted">(facoltativo)</i></span><input type="text" id="a-luogo" value="${esc(a.luogo || "")}" placeholder="Es. Studio dentistico, via Roma 12"></label>
    <label class="campo"><span>Note <i class="muted">(facoltativo)</i></span><input type="text" id="a-note" value="${esc(a.note || "")}" placeholder="Es. portare le analisi, a digiuno…"></label>`;
}
function leggiForm(el, base) {
  const tutto = $("#a-tutto", el).checked, g = $("#a-data", el).value;
  const gr = $("#a-gruppo .on", el)?.dataset.g || gruppoDi(base.categoria);
  const categoria = GRUPPI_APP[gr].cat.includes(base.categoria) ? base.categoria : gr;
  return { ...base, categoria, icona: gr === gruppoDi(base.categoria) && base.icona ? base.icona : GRUPPI_APP[gr].ico, titolo: $("#a-tit", el).value.trim(), tutto_il_giorno: tutto,
    inizio: tutto ? g : `${g}T${$("#a-da", el).value || "09:00"}`, fine: tutto ? g : `${g}T${$("#a-a", el).value || "10:00"}`,
    luogo: $("#a-luogo", el).value.trim(), note: $("#a-note", el).value.trim() };
}
function collegaForm(el) {
  $("#a-gruppo", el).onclick = (e) => { const b = e.target.closest("[data-g]"); if (!b) return; $$("#a-gruppo button", el).forEach((x) => x.classList.toggle("on", x === b)); };
  $("#a-tutto", el).onchange = (e) => ($("#a-ore", el).hidden = e.target.checked);
  $("#a-da", el).onchange = () => {
    const [h, m] = $("#a-da", el).value.split(":").map(Number), [h2, m2] = $("#a-a", el).value.split(":").map(Number);
    if (h * 60 + m >= h2 * 60 + m2) $("#a-a", el).value = `${String(Math.min(23, h + 1)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  };
}
function htmlAppt(a) {
  const d = new Date(a.inizio.slice(0, 10) + "T00:00");
  const quando = a.tutto_il_giorno ? "Tutto il giorno" : `${oraDa(a.inizio)} – ${oraDa(a.fine)}`;
  const g = giorniA(a.inizio.slice(0, 10));
  const rel = g === 0 ? `<span class="tag danger">Oggi</span>` : g === 1 ? `<span class="tag warn">Domani</span>` : g > 0 && g <= 7 ? `<span class="tag warn">Tra ${g} giorni</span>` : "";
  const gr = GRUPPI_APP[gruppoDi(a.categoria)];
  return `<div class="voce" data-app="${a.id}"><div class="datebox" style="--c:${gr.col}"><div class="m">${MESI[d.getMonth()]}</div><div class="g">${d.getDate()}</div></div>
    <div class="corpo"><div class="tit">${esc(a.icona || gr.ico)} ${esc(a.titolo)}</div><div class="sub">${GIORNI[d.getDay()]} · ${quando}${a.luogo ? " · " + esc(a.luogo) : ""}</div>
    <div style="margin-top:4px"><span class="tag gruppo" style="--c:${gr.col}">${gr.ico} ${gr.nome}</span> ${rel}</div></div><div class="dx">›</div></div>`;
}

function dopoSalvataggio(a, dopo = vistaAgenda) {
  if (fileCalAuto()) { toast("✅ Salvato. Tocca “Aggiungi” per metterlo nel Calendario"); dopo(); setTimeout(() => apriIcs(a), 400); return; }
  foglio(`<div style="text-align:center;padding:6px 0 4px"><div style="font-size:54px">✅</div>
    <h3 style="justify-content:center">Appuntamento salvato</h3>
    <p class="muted" style="margin-top:-8px">${esc(a.icona)} <b>${esc(a.titolo)}</b><br>${dataIt(a.inizio)}${a.tutto_il_giorno ? "" : ` · ${oraDa(a.inizio)}–${oraDa(a.fine)}`}</p></div>
    <button class="btn block" id="cal">📲 Aggiungi al Calendario dell'iPhone</button>
    <div style="height:8px"></div><button class="btn sec block" data-chiudi>Fatto</button>`, { onClose: () => dopo() });
  $("#cal").onclick = () => { $$(".velo").forEach((x) => x.remove()); dopo(); aggiungiAlCalendario(a); };
}

function apriAppuntamento(a, ricarica) { schedaAppuntamento(a, ricarica); }

/* ------------------------------------------------------------------ password */
function generaPassword(n = 16) {
  const c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?-_";
  const a = new Uint32Array(n); crypto.getRandomValues(a);
  return [...a].map((x) => c[x % c.length]).join("");
}
async function vistaPassword() {
  let voci;
  try { voci = await api("/api/cassaforte"); }
  catch (e) {
    if (e.status !== 423) throw e;
    const nuova = !!e.nuova;
    app.innerHTML = `<div class="top"><h1>Password</h1></div><div class="accesso" style="min-height:58vh"><form class="box" id="f">
      <div style="font-size:60px">🔐</div><h2>${nuova ? "Crea la tua cassaforte" : "Cassaforte bloccata"}</h2>
      <p class="muted">${nuova ? "Scegli una password principale: servirà per aprire le tue password salvate, che vengono cifrate." : "Inserisci la password principale per vedere le tue password."}</p>
      <input type="password" id="pw" placeholder="${nuova ? "Password principale (min. 6 caratteri)" : "Password principale"}" autocomplete="${nuova ? "new-password" : "current-password"}">
      ${nuova ? `<div style="height:10px"></div><input type="password" id="pw2" placeholder="Ripeti la password" autocomplete="new-password">` : ""}
      <div style="height:12px"></div><button class="btn block">${nuova ? "Crea cassaforte" : "Apri"}</button>
      ${nuova ? `<p class="small" style="margin-top:14px">⚠️ <b>Non dimenticarla</b>: per sicurezza nessuno può recuperarla, nemmeno noi.</p>` : ""}</form></div>`;
    $("#f").onsubmit = async (ev) => {
      ev.preventDefault();
      if (nuova && $("#pw").value !== $("#pw2").value) return toast("Le due password non coincidono");
      try { await api("/api/cassaforte/sblocca", { method: "POST", json: { password: $("#pw").value } }); vistaPassword(); }
      catch (err) { toast("⚠️ " + err.message); }
    };
    return;
  }
  const disegna = (filtro = "") => {
    const f = filtro.toLowerCase();
    const l = voci.filter((v) => !f || [v.titolo, v.utente, v.sito, v.categoria].some((x) => (x || "").toLowerCase().includes(f)));
    $("#lista").innerHTML = l.length ? `<div class="lista">${l.map((v) => `<div class="voce" data-v="${v.id}">
      <div class="thumb" style="background:${COLORI[(v.titolo.charCodeAt(0) || 0) % COLORI.length]};color:#fff;font-weight:700;font-size:19px">${esc(v.titolo[0]?.toUpperCase() || "?")}</div>
      <div class="corpo"><div class="tit">${esc(v.titolo)}</div><div class="sub">${esc(v.utente || v.sito || "—")}</div></div>
      <button class="btn sec small" data-copia="${v.id}">Copia</button></div>`).join("")}</div>`
      : `<div class="vuoto"><span class="big">🔑</span>${voci.length ? "Nessun risultato." : "Nessuna password salvata.<br>Tocca <b>＋</b> per aggiungerne una."}</div>`;
  };
  app.innerHTML = `<div class="top"><h1>Password<small>🔒 Cifrate e protette</small></h1><button class="iconbtn" id="blocca" title="Blocca">🔒</button></div>
    <div class="cerca"><input type="search" id="q" placeholder="Cerca…"></div><div style="height:10px"></div><div id="lista"></div>
    <p class="small muted" style="margin:14px 4px">La cassaforte si chiude da sola dopo 5 minuti che non usi l'app.</p>`;
  disegna();
  $("#q").oninput = (e) => disegna(e.target.value);
  $("#blocca").onclick = async () => { await api("/api/cassaforte/blocca", { method: "POST" }); vistaPassword(); };
  $("#lista").onclick = (e) => {
    const c = e.target.closest("[data-copia]");
    if (c) { e.stopPropagation(); return copia(voci.find((v) => v.id === +c.dataset.copia).segreto, "Password copiata"); }
    const r = e.target.closest("[data-v]"); if (r) dettaglioVoce(voci.find((v) => v.id === +r.dataset.v));
  };
  const b = document.createElement("button"); b.className = "fab"; b.innerHTML = "<span>＋</span>"; b.onclick = () => modificaVoce({}); app.appendChild(b);
}
function dettaglioVoce(v) {
  const f = foglio(`<h3>${esc(v.titolo)} ${xBtn}</h3><div class="card">
    ${v.utente ? `<div class="small muted">Utente / email</div><div class="codice"><span>${esc(v.utente)}</span><button data-c="u">Copia</button></div>` : ""}
    <div class="small muted">Password</div><div class="codice"><span class="occhio" id="pw">••••••••••</span><button data-c="vedi">Mostra</button><button data-c="p">Copia</button></div>
    ${v.sito ? `<div class="small muted">Sito</div><div class="codice"><span><a href="${esc(/^https?:/.test(v.sito) ? v.sito : "https://" + v.sito)}" target="_blank" rel="noopener">${esc(v.sito)}</a></span></div>` : ""}
    ${v.note ? `<div class="small muted">Note</div><div style="white-space:pre-wrap;margin-top:4px">${esc(v.note)}</div>` : ""}</div>
    <div class="azioni"><button class="btn sec" data-c="mod">✏️ Modifica</button><button class="btn danger" data-c="del">🗑️ Elimina</button></div>`);
  f.addEventListener("click", async (e) => {
    const c = e.target.dataset.c; if (!c) return;
    if (c === "u") copia(v.utente, "Utente copiato");
    if (c === "p") copia(v.segreto, "Password copiata");
    if (c === "vedi") { const s = $("#pw", f); const vis = s.textContent !== v.segreto; s.textContent = vis ? v.segreto : "••••••••••"; e.target.textContent = vis ? "Nascondi" : "Mostra"; }
    if (c === "mod") { f.remove(); modificaVoce(v); }
    if (c === "del" && (await conferma(`Eliminare “${v.titolo}”?`))) { await api(`/api/cassaforte/${v.id}`, { method: "DELETE" }); f.remove(); toast("🗑️ Eliminata"); vistaPassword(); }
  });
}
function modificaVoce(v) {
  const f = foglio(`<h3>${v.id ? "Modifica" : "Nuova password"} ${xBtn}</h3><form id="fv">
    <label class="campo"><span>Per cosa?</span><input type="text" name="titolo" value="${esc(v.titolo || "")}" placeholder="Es. Poste, Banca, Netflix, Wi-Fi casa" required></label>
    <label class="campo"><span>Utente / email</span><input type="text" name="utente" value="${esc(v.utente || "")}" autocapitalize="off" autocomplete="off"></label>
    <label class="campo"><span>Password</span><div class="riga" style="gap:8px"><input type="text" name="segreto" value="${esc(v.segreto || "")}" class="occhio" autocapitalize="off" autocomplete="off" style="flex:3">
      <button type="button" class="btn sec" id="gen" style="flex:1" title="Genera">🎲 Crea</button></div></label>
    <label class="campo"><span>Sito <i class="muted">(facoltativo)</i></span><input type="text" name="sito" value="${esc(v.sito || "")}" autocapitalize="off"></label>
    <label class="campo"><span>Note <i class="muted">(facoltativo)</i></span><textarea name="note" placeholder="PIN, codici di recupero, domande di sicurezza…">${esc(v.note || "")}</textarea></label>
    <button class="btn block">Salva</button></form>`);
  $("#gen", f).onclick = () => { $("[name=segreto]", f).value = generaPassword(); toast("🎲 Password sicura creata"); };
  $("#fv", f).onsubmit = async (e) => {
    e.preventDefault();
    const dati = Object.fromEntries(new FormData(e.target));
    try {
      await api(v.id ? `/api/cassaforte/${v.id}` : "/api/cassaforte", { method: v.id ? "PUT" : "POST", json: dati });
      f.remove(); toast("🔐 Salvata"); vistaPassword();
    } catch (err) { toast("⚠️ " + err.message); }
  };
}

/* ------------------------------------------------------------------ altro / impostazioni */
function applicaAspetto(tema, modo) {
  const d = document.documentElement;
  if (modo !== undefined) { if (modo) d.dataset.modo = modo; else delete d.dataset.modo; memo.set("modo", modo || null); }
  const bg = getComputedStyle(d).getPropertyValue("--bg").trim();
  $$('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", bg));
}
const htmlAspetto = () => {
  const modo = document.documentElement.dataset.modo || "";
  return `<div class="gruppo-tit">Aspetto</div>
    <div class="segmento" id="modo">${[["", "Automatico"], ["chiaro", "Chiaro"], ["scuro", "Scuro"]].map(([k, n]) =>
      `<button type="button" data-modo="${k}" class="${k === modo ? "on" : ""}">${n}</button>`).join("")}</div>
    <div class="gruppo-nota">Automatico segue l'impostazione dell'iPhone.</div>`;
};
function collegaAspetto() {
  $$("#modo [data-modo]").forEach((b) => (b.onclick = () => {
    applicaAspetto(null, b.dataset.modo); $$("#modo button").forEach((x) => x.classList.toggle("on", x === b));
  }));
}
/* una riga in stile Impostazioni */
const voceImp = ({ id = "", href = "", ico, tit, sub = "", val = "", cls = "", freccia = true, attr = "" }) => {
  const tag = href ? "a" : "div";
  return `<${tag} class="voce ${cls}" ${id ? `id="${id}"` : ""} ${href ? `href="${href}"` : ""} ${attr}><div class="thumb ic">${svg(ico)}</div>
    <div class="corpo"><div class="tit">${tit}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>${val ? `<span class="valore">${val}</span>` : ""}${freccia ? `<div class="dx">›</div>` : ""}</${tag}>`;
};
/* guide passo passo: in un foglio, così la pagina resta pulita */
function guida(titolo, html) { foglio(`<h3>${titolo} ${xBtn}</h3><div class="guida">${html}</div>`); }

function cambiaPassword(titolo) {
  const v = foglio(`<h3>${titolo} ${xBtn}</h3><form id="fp"><label class="campo"><span>Password attuale</span><input type="password" name="attuale" autocomplete="current-password"></label>
    <label class="campo"><span>Nuova password</span><input type="password" name="nuova" autocomplete="new-password" minlength="6"></label><button class="btn block">Cambia</button></form>`);
  $("#fp", v).onsubmit = async (e) => {
    e.preventDefault();
    try { await api("/api/impostazioni/password", { method: "POST", json: Object.fromEntries(new FormData(e.target)) }); v.remove(); toast("🔑 Password cambiata"); }
    catch (err) { toast("⚠️ " + err.message); }
  };
}
/* Calendario dell'iPhone: le strade possibili, spiegate in un foglio */
function apriCalendarioIphone(ricarica) {
  const feed = S.feedCal;
  const v = foglio(`<h3>Calendario dell'iPhone ${xBtn}</h3><div class="scelta-cal">
    ${feed ? `<div class="opz consigliata"><h4>${svg("agenda")}Abbonamento automatico <span class="pill">Consigliato</span></h4>
      <p>L'iPhone si abbona al calendario di LifeApp: ogni appuntamento che inserisci qui compare da solo nel Calendario di Apple, senza Comandi Rapidi. iOS lo aggiorna in automatico.</p>
      <a class="btn block" href="${feed}">Abbonati al calendario</a>${cod(feed)}</div>`
    : `<div class="opz"><h4>${svg("server")}Sincronizzazione automatica</h4>
      <p>Perché ogni appuntamento arrivi da solo nel Calendario di Apple serve un indirizzo a cui l'iPhone possa abbonarsi: arriverà con il <b>server di casa</b>. Quando sarà acceso basterà un tocco su “Abbonati”, una volta sola.</p></div>`}
    <div class="opz ${feed ? "" : "consigliata"}"><h4>${svg("carica")}Evento a ogni salvataggio ${fileCalAuto() ? `<span class="pill ok">Attivo</span>` : ""}</h4><p>Quando salvi un appuntamento nuovo si apre subito l'evento con orario, luogo, note e promemoria: tocchi <b>Aggiungi</b> e finisce nel Calendario. Per quelli che hai già: aprili e tocca <b>Aggiungi al Calendario dell'iPhone</b>.</p>
      <label class="voce switch-voce" style="padding:6px 0"><div class="corpo"><div class="tit">Apri l'evento quando salvo</div></div><span class="switch"><input type="checkbox" id="cal-file" ${memo.get("cal-file") !== "no" ? "checked" : ""}></span></label></div>
  </div>`);
  $("#cal-file", v).onchange = (e) => { memo.set("cal-file", e.target.checked ? null : "no"); toast(e.target.checked ? "Si aprirà l'evento a ogni salvataggio" : "Spento"); ricarica && ricarica(); };
  return v;
}
const statoCalIphone = () => (S.feedCal ? "Abbonamento" : fileCalAuto() ? "Evento a ogni salvataggio" : "Spento");

async function testaAltro() {
  const [prof, foto, futuri] = await Promise.all([api("/api/profilo").catch(() => ({})), fotoProfilo().catch(() => null), api("/api/appuntamenti").catch(() => [])]);
  const nome = (prof.nome || "").trim(), iniz = nome ? nome.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase() : "";
  return { futuri: futuri.filter((a) => !a.completato).length,
    html: `<a class="al-profilo" href="#/io"><span class="avatar">${foto ? `<img src="${urlMini(foto)}" alt="">` : iniz || "LA"}</span>
      <span><b>${esc(nome || "I miei dati")}</b><small>Documenti personali, fototessere e curriculum</small></span><span class="dx">›</span></a>` };
}

async function vistaAltroLocale() {
  const [s, t] = await Promise.all([api("/api/impostazioni"), testaAltro()]);
  const percentuale = s.uso && s.quota ? Math.max(1, Math.round((s.uso / s.quota) * 100)) : null;
  const gBk = s.ultimo_backup ? -giorniA(s.ultimo_backup.slice(0, 10)) : null;
  app.innerHTML = `<div class="top"><h1>Altro<small>Impostazioni e collegamenti con l'iPhone</small></h1></div>
  ${t.html}
  <div class="al-numeri">
    <div><small>Documenti</small><b>${s.documenti}</b></div>
    <div><small>Appuntamenti in arrivo</small><b>${t.futuri}</b></div>
    <div><small>Spazio usato</small><b>${s.uso != null ? dimensione(s.uso) : "—"}</b></div>
    <div><small>Ultimo backup</small><b class="${gBk == null || gBk > 30 ? "stato-warn" : "stato-ok"}">${gBk == null ? "Mai" : gBk === 0 ? "Oggi" : gBk === 1 ? "Ieri" : `${gBk} giorni fa`}</b></div>
  </div>
  ${percentuale != null ? `<div class="progresso" style="margin-top:12px"><div style="width:${percentuale}%"></div></div><div class="gruppo-nota">Circa ${dimensione(s.quota)} disponibili per LifeApp. ${s.persistente ? "L'iPhone conserverà questi dati." : "Installa LifeApp sulla Home e fai backup regolari."}</div>` : ""}

  ${IOS && !STANDALONE ? `<div class="gruppo-tit">Da fare subito</div><div class="lista">${voceImp({ id: "inst", ico: "telefono", tit: "Installa sulla schermata Home", sub: "Così LifeApp si apre come un'app" })}</div>` : ""}

  <div class="gruppo-tit">Backup</div>
  <div class="lista">
    ${voceImp({ id: "bk", ico: "salva", tit: "Crea backup e salvalo su File", sub: "Un unico file con tutto, password cifrate" })}
    ${voceImp({ id: "rip", ico: "ripristina", tit: "Ripristina da un backup" })}
  </div>
  <div class="gruppo-nota">I documenti sono salvati solo su questo iPhone: conserva il backup su iCloud Drive o su un computer.</div>

  <div class="gruppo-tit">iPhone</div>
  <div class="lista">
    ${voceImp({ id: "cal-iphone", ico: "agenda", tit: "Calendario dell'iPhone", sub: statoCalIphone() })}
    ${voceImp({ id: "condividi", ico: "condividi", tit: "Ricevere file da “Condividi”", sub: "Da WhatsApp, Mail, Foto, Safari" })}
  </div>

  ${htmlAspetto()}

  <div class="gruppo-tit">Copertine</div>
  <div class="lista"><label class="voce switch-voce"><div class="thumb ic">${svg("immagine")}</div><div class="corpo"><div class="tit">Copertine automatiche</div><div class="sub">Invia solo il titolo a Wikipedia/Wikidata, TVMaze, Open Library e Apple Books</div></div>
    <span class="switch"><input type="checkbox" id="cop-auto" ${copertineAttive() ? "checked" : ""}></span></label></div>

  <div class="gruppo-tit">Sicurezza</div>
  <div class="lista">
    ${voceImp({ href: "#/password", ico: "chiave", tit: "Le mie password" })}
    ${voceImp({ id: "cambia", ico: "scudo", tit: "Cambia password della cassaforte" })}
    ${voceImp({ id: "intro", ico: "info", tit: "Rivedi la presentazione" })}
  </div>

  <div class="gruppo-tit">Server di casa</div>
  <div class="lista">${voceImp({ id: "srv", ico: "server", tit: "Passare al server di casa", sub: "Sincronizzazione automatica con il Calendario" })}</div>
  <input type="file" id="file-backup" accept=".zip,application/zip" hidden>`;
  collegaAspetto();
  $("#inst") && ($("#inst").onclick = () => guida("Installa sulla Home", passo(1, "In basso in Safari tocca <b>Condividi</b> (il quadrato con la freccia verso l'alto).")
    + passo(2, "Scorri e tocca <b>Aggiungi alla schermata Home</b> → <b>Aggiungi</b>.") + passo(3, "Da ora apri LifeApp <b>solo dall'icona</b> sulla Home.")));
  $("#cal-iphone").onclick = () => apriCalendarioIphone(vistaAltroLocale);
  $("#condividi").onclick = () => guida("Ricevere file da “Condividi”", `<p class="small muted">Senza server, iPhone non permette di mandare un file direttamente dentro LifeApp. Il modo più comodo:</p>
    <p class="small"><b>Metodo veloce:</b> da qualsiasi app tocca <b>Condividi</b> → <b>Salva su File</b> → cartella <b>LifeApp › In arrivo</b>. Poi in LifeApp: <b>Da smistare → Importa da File</b>.</p>
    <p class="small"><b>Con un tocco solo:</b> crea un Comando Rapido che salva il file al posto tuo.</p>
    ${passo(1, `Comandi Rapidi → <b>+</b> → chiamalo ${cod(CMD_INVIA)}`)}
    ${passo(2, "Tocca <b>ⓘ</b> in basso → attiva <b>Mostra nel foglio di condivisione</b>.")}
    ${passo(3, "Aggiungi l'azione <b>Salva file</b>: salva <b>Input comando rapido</b>, disattiva <b>Chiedi dove salvare</b> e scegli la cartella <b>LifeApp › In arrivo</b>.")}
    ${passo(4, "Aggiungi <b>Mostra notifica</b> con il testo “Salvato per LifeApp”.")}`);
  $("#srv").onclick = () => guida("Server di casa", `<p class="small">Quando il computer di casa sarà pronto: crea un backup qui, apri LifeApp dal server e vai su <b>Altro → Importa backup dall'iPhone</b>. Tutto (cartelle, documenti, appuntamenti, password) verrà copiato lì.</p>
    <p class="small muted">Con il server gli appuntamenti arrivano da soli nel Calendario dell'iPhone e i file si possono inviare direttamente dal menu Condividi.</p>`);
  $("#cop-auto").onchange = (e) => { memo.set("copertine", e.target.checked ? null : "no"); toast(e.target.checked ? "Copertine automatiche attive" : "Copertine automatiche spente"); };
  $("#bk").onclick = async () => {
    const v = foglio(`<h3>Preparo il backup…</h3><div class="progresso"><div style="width:70%"></div></div>`);
    try { const f = await window.LOCALE.esportaBackup(); v.remove(); await condividiFile(f); toast("Backup pronto: scegli “Salva su File”"); vistaAltroLocale(); }
    catch (e) { v.remove(); toast("⚠️ " + e.message); }
  };
  $("#rip").onclick = () => $("#file-backup").click();
  $("#file-backup").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (!(await conferma("Ripristinare questo backup?", "Ripristina", "Tutto quello che c'è ora in LifeApp su questo iPhone verrà sostituito dal contenuto del backup."))) return;
    try { svuotaMemoria(); const r = await window.LOCALE.ripristina(f); await caricaCartelle(); toast(`Ripristinati ${r.documenti} documenti e ${r.appuntamenti} appuntamenti`); location.hash = "#/"; }
    catch (err) { toast("⚠️ " + err.message); }
  };
  $("#cambia").onclick = () => cambiaPassword("Cambia password della cassaforte");
  $("#intro").onclick = () => benvenuto(true);
}

async function vistaAltroServer() {
  const [s, t] = await Promise.all([api("/api/impostazioni"), testaAltro()]);
  const base = location.origin;
  S.feedCal = `webcal://${location.host}/calendario/${s.token_calendario}.ics`;
  app.innerHTML = `<div class="top"><h1>Altro<small>Impostazioni e collegamenti con l'iPhone</small></h1></div>
  ${t.html}
  <div class="al-numeri">
    <div><small>Documenti</small><b>${s.documenti ?? "—"}</b></div>
    <div><small>Appuntamenti in arrivo</small><b>${t.futuri}</b></div>
    <div><small>Server</small><b>${esc(s.nome_host || "—")}</b></div>
    <div><small>Calendario iPhone</small><b class="stato-ok">Automatico</b></div>
  </div>

  <div class="gruppo-tit">iPhone</div>
  <div class="lista">
    ${voceImp({ id: "cal-iphone", ico: "agenda", tit: "Calendario dell'iPhone", sub: "Abbonamento automatico, senza Comandi" })}
    ${voceImp({ id: "condividi", ico: "condividi", tit: "Invia file da “Condividi”" })}
    ${voceImp({ id: "siri", ico: "chat", tit: "“Ehi Siri, nuovo appuntamento”" })}
    ${voceImp({ id: "inst", ico: "telefono", tit: "Installa sulla schermata Home" })}
  </div>

  ${htmlAspetto()}

  <div class="gruppo-tit">Dati</div>
  <div class="lista">
    ${voceImp({ href: "/api/backup", attr: "download", ico: "salva", tit: "Scarica backup completo", sub: "Documenti e password (cifrate) in un file .zip" })}
    ${voceImp({ id: "importa", ico: "ripristina", tit: "Importa backup dall'iPhone", sub: "Copia qui tutto quello che avevi sul telefono" })}
  </div>
  <div class="gruppo-tit">Sicurezza</div>
  <div class="lista">
    ${voceImp({ href: "#/password", ico: "chiave", tit: "Le mie password" })}
    ${voceImp({ id: "cambia", ico: "scudo", tit: "Cambia password", sub: "Usata anche per cifrare la cassaforte" })}
    ${voceImp({ id: "rig-api", ico: "ripristina", tit: "Rigenera codice per i Comandi Rapidi", freccia: false })}
    ${voceImp({ id: "rig-cal", ico: "ripristina", tit: "Rigenera link del calendario", freccia: false })}
    ${voceImp({ id: "esci", ico: "esci", tit: "Esci", cls: "pericolo", freccia: false })}
  </div>
  <div class="gruppo-nota">Dati salvati in: <span class="occhio">${esc(s.cartella_dati)}</span></div>
  <input type="file" id="file-backup" accept=".zip,application/zip" hidden>`;
  collegaAspetto();
  $("#cal-iphone").onclick = () => apriCalendarioIphone(vistaAltroServer);
  $("#condividi").onclick = () => guida("Invia file da “Condividi”", `<p class="small muted">Crei una volta sola un Comando Rapido: comparirà nel menu Condividi di qualsiasi app. I file arrivano in <b>Da smistare</b>.</p>
    ${passo(1, `Apri <b>Comandi Rapidi</b> → <b>+</b> → chiamalo ${cod(CMD_INVIA)}`)}
    ${passo(2, "Tocca <b>ⓘ</b> e attiva <b>Mostra nel foglio di condivisione</b>.")}
    ${passo(3, `Aggiungi <b>Ottieni contenuti dell'URL</b> con questo URL:${cod(base + "/api/documenti")}`)}
    ${passo(4, `<b>Mostra di più</b>: Metodo <b>POST</b>. In <b>Intestazioni</b> aggiungi chiave <b>X-Token</b> con valore:${cod(s.token_api)}`)}
    ${passo(5, "Corpo richiesta: <b>Modulo</b>. Aggiungi un campo <b>File</b> con chiave <b>file</b> e valore <b>Input comando rapido</b>.")}
    ${passo(6, "Aggiungi <b>Mostra notifica</b>: “Salvato in LifeApp”.")}`);
  $("#siri").onclick = () => guida("“Ehi Siri, nuovo appuntamento”", `${passo(1, "Comandi Rapidi → <b>+</b> → chiamalo <b>Nuovo appuntamento</b>.")}
    ${passo(2, "Azione <b>Dettare testo</b> (Italiano).")}
    ${passo(3, `Azione <b>Ottieni contenuti dell'URL</b>: ${cod(base + "/api/appuntamenti/rapido")} Metodo <b>POST</b>, intestazione <b>X-Token</b> = ${cod(s.token_api)} Corpo <b>JSON</b>: chiave <b>testo</b> = <i>Testo dettato</i>.`)}
    ${passo(4, "Azione <b>Pronuncia testo</b> con la chiave <b>frase</b> del risultato.")}
    <p class="small muted">Con l'abbonamento al calendario l'appuntamento comparirà da solo nel Calendario dell'iPhone.</p>`);
  $("#inst").onclick = () => guida("Installa sulla Home", passo(1, "Apri con <b>Safari</b> sull'iPhone uno di questi indirizzi:" + (s.indirizzi || []).map((i) => cod(i)).join("")) + passo(2, "Tocca <b>Condividi</b> → <b>Aggiungi alla schermata Home</b>."));
  $("#esci").onclick = async () => { await api("/api/esci", { method: "POST" }); location.reload(); };
  const rig = async (q, msg) => { if (!(await conferma(msg, "Rigenera"))) return; await api("/api/impostazioni/rigenera/" + q, { method: "POST" }); toast("Fatto: aggiorna i Comandi Rapidi"); vistaAltroServer(); };
  $("#rig-api").onclick = () => rig("token_api", "Rigenerare il codice? I Comandi Rapidi esistenti smetteranno di funzionare.");
  $("#rig-cal").onclick = () => rig("token_calendario", "Rigenerare il link? Il calendario in abbonamento smetterà di aggiornarsi.");
  $("#cambia").onclick = () => cambiaPassword("Cambia password");
  $("#importa").onclick = () => $("#file-backup").click();
  $("#file-backup").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const pw = await chiedi("Password della cassaforte dell'iPhone", "", { tipo: "password", etichetta: "Importa", aiuto: "Serve per copiare anche le password salvate sul telefono. Lascia vuoto se non avevi creato la cassaforte." });
    if (pw === null) return;
    const v = foglio(`<h3>Importazione…</h3><div class="progresso"><div style="width:60%"></div></div>`);
    try {
      const fd = new FormData(); fd.append("file", f, f.name); fd.append("password", pw);
      svuotaMemoria();
      const r = await fetch("/api/importa", { method: "POST", body: fd, credentials: "same-origin" });
      const d = await r.json(); v.remove();
      if (!r.ok) throw new Error(d.errore || "Errore");
      await caricaCartelle(); toast(`Importati ${d.documenti} documenti, ${d.appuntamenti} appuntamenti, ${d.password} password`, 4500);
    } catch (err) { v.remove(); toast("⚠️ " + err.message); }
  };
}


/* ================================================================== IO: la mia pagina personale */
const CAMPI_PROFILO = [["nome", "Nome e cognome", "text"], ["nascita", "Data di nascita", "date"], ["luogo_nascita", "Luogo di nascita", "text"],
  ["cf", "Codice fiscale", "text"], ["indirizzo", "Indirizzo", "text"], ["telefono", "Telefono", "tel"], ["email", "Email", "email"],
  ["sangue", "Gruppo sanguigno", "text"], ["taglie", "Taglie (vestiti, scarpe…)", "text"], ["note", "Altre informazioni", "text"]];
/* Restituisce la cartella "Fototessera" / "Curriculum"; se non c'è la crea dentro "Documenti personali" */
async function assicuraCartella(nome, icona) {
  let c = cartellaPersonale(nome);
  if (c) return c.id;
  let dp = S.cartelle.find((x) => x.padre == null && x.nome === "Documenti personali");
  if (!dp) dp = { id: (await api("/api/cartelle", { method: "POST", json: { nome: "Documenti personali", padre: null, icona: "🪪" } })).id };
  const r = await api("/api/cartelle", { method: "POST", json: { nome, padre: dp.id, icona } });
  await caricaCartelle();
  return r.id;
}
const cartellaPersonale = (nome) => S.cartelle.find((c) => c.nome === nome && S.byId[c.padre]?.nome === "Documenti personali") || S.cartelle.find((c) => c.nome === nome);
async function fotoProfilo() {
  const c = cartellaPersonale("Fototessera");
  if (!c) return null;
  const docs = (await api(`/api/documenti?cartella=${c.id}`)).filter((d) => (d.mime || "").startsWith("image/"));
  return docs[0] || null;
}
function caricaIn(cartella, { foto = false, scatta = false, frontale = false, dopo } = {}) {
  const inp = $("#file-input");
  inp.value = ""; inp.accept = foto ? "image/*" : "";
  scatta ? inp.setAttribute("capture", frontale ? "user" : "environment") : inp.removeAttribute("capture");
  inp.onchange = async () => { if (inp.files.length) { await caricaFile([...inp.files], { cartella }); if (dopo) dopo(); } };
  inp.click();
}
function eta(iso) {
  if (!iso) return null;
  const n = new Date(iso + "T00:00"), o = new Date();
  let a = o.getFullYear() - n.getFullYear();
  if (o.getMonth() < n.getMonth() || (o.getMonth() === n.getMonth() && o.getDate() < n.getDate())) a--;
  return a;
}

async function vistaIo() {
  await caricaCartelle();
  const cFoto = cartellaPersonale("Fototessera"), cCv = cartellaPersonale("Curriculum");
  if (!cFoto || !cCv) {
    if (!cFoto) await assicuraCartella("Fototessera", "📸");
    if (!cCv) await assicuraCartella("Curriculum", "📄");
    return vistaIo();
  }
  const [prof, diario, foto, cv] = await Promise.all([api("/api/profilo"), api("/api/diario"),
    cFoto ? api(`/api/documenti?cartella=${cFoto.id}`) : [], cCv ? api(`/api/documenti?cartella=${cCv.id}`) : []]);
  const fotoImg = foto.filter((d) => (d.mime || "").startsWith("image/"));
  const quanti = (t) => diario.filter((x) => x.tipo === t).length;
  const st = statEsami(diario.filter((x) => x.tipo === "esame")), b = bilancio(diario.filter((x) => x.tipo === "acquisto"));
  const anni = eta(prof.nascita);
  const totDoc = S.cartelle.reduce((a, c) => a + (c.documenti || 0), 0) + S.daSmistare;
  app.innerHTML = `
    <div class="io-testa">
      <button class="io-foto" id="cambia-foto" aria-label="Fototessera">${fotoImg[0] ? `<img src="${urlMini(fotoImg[0])}" alt="">` : "<span>👤</span>"}<i>📷</i></button>
      <h1 class="grad">${esc(prof.nome || "Io")}</h1>
      <div class="muted">${[anni != null ? `${anni} anni` : "", prof.luogo_nascita ? esc(prof.luogo_nascita) : ""].filter(Boolean).join(" · ") || "Tocca “Modifica” per aggiungere i tuoi dati"}</div>
    </div>
    <div class="sezione"><h2>La mia vita in numeri</h2></div>
    <div class="numeri">
      <a href="#/diario/film"><b data-conta="${quanti("film")}">${quanti("film")}</b><span>🎬 film</span></a>
      <a href="#/diario/libro"><b data-conta="${quanti("libro")}">${quanti("libro")}</b><span>📚 libri</span></a>
      <a href="#/diario/serie"><b data-conta="${quanti("serie")}">${quanti("serie")}</b><span>📺 serie</span></a>
      <a href="#/diario/compleanno"><b data-conta="${quanti("compleanno")}">${quanti("compleanno")}</b><span>🎂 compleanni</span></a>
      <a href="#/diario/esame"><b>${st.n ? dec(st.ponderata ?? st.media, 1) : "—"}</b><span>🎓 media</span></a>
      <a href="#/diario/acquisto"><b class="${b.saldo >= 0 ? "su" : "giu"}">${quanti("acquisto") ? segno(Math.round(b.saldo)) : "—"}</b><span>💶 bilancio</span></a>
      <a href="#/"><b data-conta="${totDoc}">${totDoc}</b><span>📄 documenti</span></a>
      <a href="#/password"><b>🔐</b><span>password</span></a>
    </div>
    <div class="grafico-card" style="margin-top:12px"><div class="g-tit">Film, libri e serie mese per mese</div><div id="g-vita"></div></div>
    <div class="sezione"><h2>Dati personali</h2><a href="#" id="mod-prof">✏️ Modifica</a></div>
    <div class="lista">${CAMPI_PROFILO.filter(([k]) => prof[k]).map(([k, n, tipo]) => `<div class="voce dato"><div class="corpo"><div class="sub">${n}</div>
      <div class="tit" style="white-space:normal">${esc(tipo === "date" ? dataIt(prof[k]) : prof[k])}</div></div><button class="btn sec small" data-cp="${esc(prof[k])}">Copia</button></div>`).join("")
      || `<button class="vuoto-cta" id="primo-prof" style="margin:0;border:0"><span class="big">🪪</span><b>Aggiungi i tuoi dati</b><span class="muted small">Codice fiscale, indirizzo, taglie… sempre a portata di mano</span></button>`}</div>
    <div class="sezione"><h2>Curriculum</h2>${cCv ? `<a href="#/c/${cCv.id}">Apri cartella</a>` : ""}</div>
    ${cv.length ? `<div id="cv">${htmlDocs(cv.slice(0, 3))}</div>` : ""}
    <button class="btn sec block" id="carica-cv" style="margin-top:${cv.length ? 10 : 0}px">📄 ${cv.length ? "Carica una nuova versione" : "Carica il tuo curriculum"}</button>
    <div class="sezione"><h2>Fototessere</h2>${cFoto ? `<a href="#/c/${cFoto.id}">Apri cartella</a>` : ""}</div>
    <div class="fototessere">${fotoImg.map((d) => `<button data-foto="${d.id}"><img src="${urlMini(d)}" alt=""></button>`).join("")}
      <button id="nuova-foto" class="aggiungi-foto"><span>＋</span>Aggiungi</button></div>`;
  const ric = () => vistaIo();
  const modifica = () => {
    const v = foglio(`<h3>🪪 I miei dati ${xBtn}</h3><form id="fp">${CAMPI_PROFILO.map(([k, n, tipo]) => `<label class="campo"><span>${n}</span><input type="${tipo}" name="${k}" value="${esc(prof[k] || "")}" ${k === "cf" ? 'autocapitalize="characters"' : ""}></label>`).join("")}
      <button class="btn block">Salva</button></form>`);
    $("#fp", v).onsubmit = async (e) => { e.preventDefault(); await api("/api/profilo", { method: "PUT", json: Object.fromEntries(new FormData(e.target)) }); v.chiudi(); toast("✅ Dati salvati"); ric(); };
  };
  $("#mod-prof").onclick = (e) => { e.preventDefault(); modifica(); };
  graficoVita($("#g-vita"), diario);
  window.Grafici.conta(app);
  $("#primo-prof") && ($("#primo-prof").onclick = modifica);
  const sceltaFoto = () => {
    const v = foglio(`<h3>📸 Fototessera ${xBtn}</h3><div class="azioni-grandi">
      <button data-m="selfie"><span>🤳</span>Scatta una foto</button><button data-m="galleria"><span>🖼️</span>Scegli dalle foto</button></div>`);
    v.addEventListener("click", async (e) => { const m = e.target.closest("[data-m]")?.dataset.m; if (!m) return; v.chiudi();
      caricaIn(cFoto?.id ?? await assicuraCartella("Fototessera", "📸"), { foto: true, scatta: m === "selfie", frontale: true, dopo: ric }); });
  };
  $("#cambia-foto").onclick = sceltaFoto;
  $("#nuova-foto").onclick = sceltaFoto;
  $("#carica-cv").onclick = async () => caricaIn(cCv?.id ?? await assicuraCartella("Curriculum", "📄"), { dopo: ric });
  if (cv.length) collegaDocs($("#cv"), cv, ric);
  $$("[data-foto]").forEach((b) => (b.onclick = () => apriDoc(fotoImg.find((d) => d.id === +b.dataset.foto), ric)));
}


/* ================================================================== PALESTRA */
/* Forza stimata = massimale stimato: il peso che potresti sollevare una volta sola.
   Media delle formule di Epley e Brzycki, affidabili fino a ~12 ripetizioni: oltre, le ripetizioni in più
   non gonfiano il numero (20 kg × 20 non "vale" 33 kg). Rende confrontabili serie con carichi e ripetizioni diversi.
   Esercizi a corpo libero (carico 0): si segue il numero di ripetizioni. */
const forzaStimata = (kg, reps) => {
  if (!(kg > 0)) return reps;
  if (reps <= 1) return kg;
  const r = Math.min(reps, 12);
  return (kg * (1 + r / 30) + (kg * 36) / (37 - r)) / 2;
};
/* misure di un giorno di allenamento */
const MISURE_ES = { forza: ["💪", "Forza stimata"], carico: ["🏋️", "Carico massimo"], volume: ["📦", "Volume"] };
function misuraGiorno(d, m, lib) {
  if (m === "carico") return lib ? Math.max(...d.set.map((x) => x.reps || 0)) : Math.max(...d.set.map((x) => x.kg || 0));
  if (m === "volume") return d.set.reduce((t, x) => t + (lib ? x.reps || 0 : (x.kg || 0) * (x.reps || 0)), 0);
  return d.forza;
}
const nomeMisura = (m, lib) => (lib ? { forza: "Ripetizioni (serie migliore)", carico: "Ripetizioni massime", volume: "Ripetizioni totali" } : { forza: "Forza stimata (1 ripetizione)", carico: "Carico più pesante", volume: "Volume (kg × ripetizioni)" })[m];
const SPIEGA_MISURE = (lib) => lib ? "Un punto per ogni giorno di allenamento. <b>Ripetizioni</b> della serie migliore, oppure il totale di tutte le serie."
  : `Un punto per ogni giorno di allenamento.<br><b>Forza stimata</b>: il peso che potresti sollevare una volta sola, calcolato dalla serie migliore (es. 80 kg × 8 ≈ 100 kg; oltre 12 ripetizioni non aumenta).
     <b>Carico massimo</b>: il peso più alto usato quel giorno. <b>Volume</b>: tutto il lavoro fatto, la somma di kg × ripetizioni di tutte le serie.`;
const kgTesto = (n) => (n == null ? "—" : (Math.round(n * 10) / 10).toLocaleString("it-IT") + " kg");
const valoreForza = (kg, n) => (kg > 0 ? kgTesto(n) : `${Math.round(n)} rip.`);
const chiaveEs = (n) => n.trim().toLowerCase();
const serieDi = (e = {}) => (Array.isArray(e.set) && e.set.length ? e.set : Array.from({ length: Math.min(Math.max(1, e.serie || 1), 30) }, () => ({ kg: e.kg || 0, reps: e.reps || 0 })));
const kgCorto = (n) => (Math.round(n * 10) / 10).toLocaleString("it-IT");
function testoSerie(e = {}) {   // "20×12 · 30×10 · 40×8 kg" oppure "80 kg × 8 · 3 serie"
  const s = serieDi(e);
  if (s.length > 1 && s.every((x) => x.kg === s[0].kg && x.reps === s[0].reps)) return (s[0].kg ? `${kgTesto(s[0].kg)} × ${s[0].reps}` : `${s[0].reps} ripetizioni`) + ` · ${s.length} serie`;
  if (s.length > 1) return s.every((x) => !x.kg) ? s.map((x) => x.reps).join(" · ") + " ripetizioni" : s.map((x) => (x.kg ? `${kgCorto(x.kg)}×${x.reps}` : `${x.reps} rip.`)).join(" · ") + (s.some((x) => x.kg) ? " kg" : "");
  return (e.kg ? `${kgTesto(e.kg)} × ${e.reps}` : `${e.reps} ripetizioni`) + (e.serie > 1 ? ` · ${e.serie} serie` : "");
}
const forzaSerie = (s) => forzaStimata(s.kg || 0, s.reps || 0);
const extraGiorno = (d) => ({ set: d.set, kg: d.best.kg, reps: d.best.reps, serie: d.set.length });
function raggruppaEsercizi(allen) {
  const m = new Map();
  allen.slice().sort((a, b) => (a.data || "").localeCompare(b.data || "") || (a.creato || "").localeCompare(b.creato || "") || a.id - b.id)
    .forEach((x) => { const k = chiaveEs(x.titolo); if (!m.has(k)) m.set(k, { nome: x.titolo, voci: [] }); m.get(k).voci.push(x); });
  for (const g of m.values()) {
    g.corpoLibero = g.voci.every((x) => !x.extra?.kg);
    // tutte le serie dello stesso giorno = un allenamento; vale la serie migliore del giorno
    const gg = new Map();
    g.voci.forEach((x) => { const d = x.data || ""; if (!gg.has(d)) gg.set(d, { data: d, voci: [] }); gg.get(d).voci.push(x); });
    g.giorni = [...gg.values()].map((d) => {
      const set = d.voci.flatMap((x) => serieDi(x.extra)), best = set.reduce((a, x) => (forzaSerie(x) > forzaSerie(a) ? x : a), set[0]);
      return { ...d, set, best, forza: forzaSerie(best) };
    });
    g.forze = g.giorni.map((d) => d.forza);
    g.ultima = g.voci[g.voci.length - 1]; g.ultimoG = g.giorni[g.giorni.length - 1]; g.record = Math.max(...g.forze);
    g.progresso = g.forze[0] ? (g.forze[g.forze.length - 1] / g.forze[0] - 1) * 100 : 0;
  }
  return [...m.values()].sort((a, b) => (b.ultima.data || "").localeCompare(a.ultima.data || ""));
}
/* Giorni di allenamento: tutti gli esercizi fatti nello stesso giorno, il più recente per primo */
function giorniAllenamento(allen) {
  const m = new Map();
  for (const g of raggruppaEsercizi(allen)) for (const d of g.giorni) {
    if (!m.has(d.data)) m.set(d.data, { data: d.data, esercizi: [] });
    m.get(d.data).esercizi.push({ nome: g.nome, corpoLibero: g.corpoLibero, ...d });
  }
  const l = [...m.values()].sort((a, b) => b.data.localeCompare(a.data));
  l.forEach((d) => { d.esercizi.sort((a, b) => Math.min(...a.voci.map((x) => x.id)) - Math.min(...b.voci.map((x) => x.id)));
    d.serie = d.esercizi.reduce((t, e) => t + e.set.length, 0); d.volume = d.esercizi.reduce((t, e) => t + e.set.reduce((u, x) => u + (x.kg || 0) * (x.reps || 0), 0), 0); });
  return l;
}
const giornoLungo = (iso) => { const d = new Date(iso + "T00:00"); return `${GIORNI[d.getDay()]} ${d.getDate()} ${MESI_L[d.getMonth()]} ${d.getFullYear()}`; };
function htmlGiorno(d) {
  const x = new Date(d.data + "T00:00");
  return `<a class="voce" href="#/allenamento/${d.data}"><div class="datebox" style="--c:var(--accent)"><div class="m">${MESI[x.getMonth()]}</div><div class="g">${x.getDate()}</div></div>
    <div class="corpo"><div class="tit">${GIORNI[x.getDay()][0].toUpperCase() + GIORNI[x.getDay()].slice(1)} · ${d.esercizi.length} eserciz${d.esercizi.length === 1 ? "io" : "i"} · ${d.serie} serie</div>
    <div class="sub">${d.esercizi.map((e) => esc(e.nome)).join(" · ")}</div></div><div class="dx">›</div></a>`;
}
function graficoEsercizio(el, g, m = "forza") {
  el.innerHTML = "";
  if (g.giorni.length < 2) { el.innerHTML = `<div class="small muted" style="padding:14px 4px">Hai fatto <b>${esc(g.nome)}</b> in un solo allenamento: dal prossimo vedrai qui l'andamento.</div>`; return; }
  const lib = g.corpoLibero, vals = g.giorni.map((d) => Math.round(misuraGiorno(d, m, lib) * 10) / 10);
  const fmt = (v) => (lib ? String(Math.round(v)) : m === "volume" ? Math.round(v).toLocaleString("it-IT") : kgTesto(v).replace(" kg", ""));
  const iv = intervalloY(vals);
  window.Grafici.linea(el, { categorie: g.giorni.map((d) => dataIt(d.data).replace(/ \d{4}$/, "")),
    etichette: g.giorni.map((d) => `Allenamento del ${dataIt(d.data)} · ${testoSerie(extraGiorno(d))}`),
    serie: [{ nome: nomeMisura(m, lib), slot: m === "volume" ? 3 : m === "carico" ? 2 : 1, tipo: "linea", punti: true, valori: vals }],
    ...(m === "volume" ? { ...iv, yMin: 0, tickY: iv.tickY.filter((t) => t >= 0).length > 1 ? [0, ...iv.tickY.filter((t) => t > 0)] : iv.tickY } : iv),
    formato: fmt, titoloTabella: "Vedi i numeri in tabella" });
}
const htmlMisure = (id, attiva = "forza") => `<div class="misure" id="${id}">${Object.entries(MISURE_ES).map(([k, [ico, n]]) => `<button type="button" class="${k === attiva ? "on" : ""}" data-m="${k}">${n}</button>`).join("")}</div>`;

function bmi(peso, altezza) {
  if (!peso || !altezza) return null;
  const v = peso / Math.pow(altezza / 100, 2);
  return { v, etichetta: v < 18.5 ? "sottopeso" : v < 25 ? "normopeso" : v < 30 ? "sovrappeso" : "obesità" };
}
const ultimoPeso = (pesi) => pesi.filter((x) => x.extra?.peso).sort((a, b) => (b.data || "").localeCompare(a.data || "") || b.id - a.id)[0];
function scintilla(valori) {   // minigrafico della tendenza, nel colore della serie 1
  if (valori.length < 2) return "";
  const w = 84, h = 28, lo = Math.min(...valori), hi = Math.max(...valori), r = hi - lo || 1;
  const pts = valori.map((v, i) => `${(i / (valori.length - 1)) * (w - 4) + 2},${h - 3 - ((v - lo) / r) * (h - 6)}`);
  return `<svg class="scintilla" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts.join(" ")}"/><circle cx="${pts[pts.length - 1].split(",")[0]}" cy="${pts[pts.length - 1].split(",")[1]}" r="3"/></svg>`;
}
function intervalloY(valori) {   // asse con valori "tondi" (es. 70 · 80 · 90 · 100 · 110)
  const lo0 = Math.min(...valori), hi0 = Math.max(...valori), pad = (hi0 - lo0) * 0.15 || Math.max(2, hi0 * 0.08);
  const grezzo = (hi0 - lo0 + 2 * pad) / 4, mag = Math.pow(10, Math.floor(Math.log10(grezzo || 1)));
  const passo = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= grezzo) || 10 * mag;
  const lo = Math.max(0, Math.floor((lo0 - pad) / passo) * passo), hi = Math.ceil((hi0 + pad) / passo) * passo;
  const tickY = []; for (let v = lo; v <= hi + passo / 2; v += passo) tickY.push(Math.round(v * 100) / 100);
  return { yMin: lo, yMax: hi, tickY };
}

/* i numeri della settimana e le ultime 8 settimane */
function statSettimane(giorni) {
  const l0 = lunedi(oggiIso()), sett = [];
  for (let w = 7; w >= 0; w--) {
    const da = piuGiorni(l0, -7 * w), a = piuGiorni(da, 6), g = giorni.filter((d) => d.data >= da && d.data <= a);
    sett.push({ da, n: g.length, serie: g.reduce((t, d) => t + d.serie, 0), volume: g.reduce((t, d) => t + d.volume, 0) });
  }
  return sett;
}
const tonnellate = (kg) => (kg >= 1000 ? (Math.round(kg / 100) / 10).toLocaleString("it-IT") + " t" : Math.round(kg).toLocaleString("it-IT") + " kg");
async function vistaPalestra() {
  const allen = await api("/api/diario?tipo=allenamento");
  const esercizi = raggruppaEsercizi(allen), esPrimo = Math.max(0, esercizi.findIndex((g) => g.giorni.length > 1)), giorni = giorniAllenamento(allen);
  const sett = statSettimane(giorni), ora = sett[sett.length - 1], maxN = Math.max(1, ...sett.map((x) => x.n));
  const bozza = leggiSessione(), ultimo = giorni[0];
  const record = esercizi.filter((g) => !g.corpoLibero).map((g) => { const d = g.giorni.find((x) => x.forza === g.record); return { g, d }; })
    .sort((a, b) => b.d.data.localeCompare(a.d.data)).slice(0, 5);
  app.innerHTML = htmlTestaPalestra("palestra", "Pesi, corsa e corpo") + `
    <section class="hero p-hero">
      ${bozza ? `<div class="hm">Allenamento in corso</div><div class="ph-tit">Iniziato alle ${new Date(bozza.inizio).toTimeString().slice(0, 5)}</div>
        <div class="hm ph-sub">${bozza.esercizi.length ? bozza.esercizi.map((e) => esc(e.nome)).join(", ") : "Nessun esercizio ancora"}</div>
        <a class="btn block ph-btn" href="#/sessione">${svg("avvia")} Riprendi l'allenamento</a>`
      : `<div class="hm">${ultimo && giorniA(ultimo.data) >= 0 ? "Allenamento di oggi salvato" : ultimo ? `Ultimo allenamento ${-giorniA(ultimo.data) <= 0 ? "oggi" : -giorniA(ultimo.data) === 1 ? "ieri" : `${-giorniA(ultimo.data)} giorni fa`}` : "Pronto quando vuoi"}</div>
        <div class="ph-tit">${ultimo && giorniA(ultimo.data) >= 0 ? "Fatto anche oggi" : ora.n ? `${ora.n} allenament${ora.n === 1 ? "o" : "i"} questa settimana` : "Pronto per allenarti?"}</div>
        <button class="btn block ph-btn" id="inizia" type="button">${svg("avvia")} Inizia allenamento</button>
        ${ultimo ? `<button class="ph-ripeti" id="ripeti" type="button">${svg("ripeti")}<span>Ripeti l'ultimo<small>${ultimo.esercizi.map((e) => esc(e.nome)).slice(0, 4).join(", ")}${ultimo.esercizi.length > 4 ? "…" : ""}</small></span></button>` : ""}`}
    </section>
    ${bozza ? "" : `<button class="link-btn p-singolo" id="nuovo-es" type="button">${svg("matita")} Segna un esercizio fatto un altro giorno</button>`}
    <div class="sezione"><h2>Questa settimana</h2><a href="#/allenamento">Storico</a></div>
    <div class="p-sett con-barre"><div><small>Allenamenti</small><b>${ora.n}</b></div><div><small>Serie</small><b>${ora.serie}</b></div><div><small>Volume</small><b>${ora.volume ? tonnellate(ora.volume) : "—"}</b></div></div>
    <div class="p-barre" aria-label="Allenamenti nelle ultime 8 settimane">${sett.map((x, k) => `<i class="${k === sett.length - 1 ? "ora" : ""}" style="height:${Math.round((x.n / maxN) * 100)}%" title="${x.n}"></i>`).join("")}</div>
    <div class="p-barre-et"><span>8 settimane fa</span><span>questa</span></div>
    ${esercizi.length ? `<div class="sezione"><h2>Andamento</h2></div><div class="grafico-card">
      <div class="pronti scorri" id="es-scelta">${esercizi.map((g, i) => `<button type="button" class="chip ${i === esPrimo ? "on" : ""}" data-es="${i}">${esc(g.nome)}</button>`).join("")}</div>
      ${htmlMisure("es-misura")}
      <div id="g-es"></div><details class="spiega-forma"><summary>Cosa misurano?</summary><p>${SPIEGA_MISURE(false)}</p></details></div>
      ${record.length ? `<div class="sezione"><h2>Record personali</h2></div><div class="lista">${record.map(({ g, d }, k) => {
        const recente = giorniA(d.data) >= -14;
        return `<a class="voce record" href="#/palestra/${encodeURIComponent(g.nome)}"><span class="rc-medaglia ${recente ? "oro" : ""}">${k + 1}</span><div class="corpo"><div class="tit">${esc(g.nome)}</div>
          <div class="sub">${kgCorto(d.best.kg)} kg × ${d.best.reps} · ${dataIt(d.data).replace(/ \d{4}$/, "")}${recente ? " · nuovo" : ""}</div></div><span class="rc-n"><b>${kgTesto(g.record)}</b><small>massimale stimato</small></span></a>`; }).join("")}</div>` : ""}
      <div class="sezione"><h2>Ultimi allenamenti</h2>${giorni.length > 4 ? `<a href="#/allenamento">Tutti (${giorni.length})</a>` : ""}</div>
      <div class="lista" id="allenamenti">${giorni.slice(0, 4).map(htmlGiorno).join("")}</div>
      <div class="sezione"><h2>I miei esercizi</h2><span class="muted small">${esercizi.length}</span></div>
      <div class="esercizi">${esercizi.map((g) => { const u = extraGiorno(g.ultimoG);
        return `<a class="esercizio" href="#/palestra/${encodeURIComponent(g.nome)}">
          <div class="es-testa"><b>${esc(g.nome)}</b><span class="es-ultima">${testoSerie(u)} · ${dataIt(g.ultimoG.data).replace(/ \d{4}$/, "")}</span></div>
          ${scintilla(g.forze)}
          <div class="es-piede"><b>${valoreForza(u.kg, g.corpoLibero ? g.record : g.forze[g.forze.length - 1])}</b>${g.giorni.length > 1 ? `<span class="tag ${g.progresso >= 0 ? "ok" : "danger"}">${g.progresso >= 0 ? "+" : "−"}${Math.abs(Math.round(g.progresso))}%</span>` : `<span class="muted small">1 volta</span>`}</div></a>`; }).join("")}</div>`
      : `<div class="vuoto">Nessun esercizio ancora.<br>Tocca <b>Inizia allenamento</b>: per ogni esercizio vedrai i carichi dell'ultima volta.</div>`}`;
  const ric = () => vistaPalestra();
  $("#inizia") && ($("#inizia").onclick = () => { scriviSessione(nuovaSessione()); location.hash = "#/sessione"; });
  $("#ripeti") && ($("#ripeti").onclick = () => { scriviSessione(nuovaSessione(ultimo.esercizi.map((e) => e.nome))); location.hash = "#/sessione"; });
  $("#nuovo-es") && ($("#nuovo-es").onclick = () => registraEsercizio(null, ric));
  if ($("#g-es")) {
    let scelto = esPrimo, misura = memo.get("misura-es") || "forza";
    const disegna = () => { $$("#es-misura button").forEach((x) => x.classList.toggle("on", x.dataset.m === misura)); graficoEsercizio($("#g-es"), esercizi[scelto], misura); };
    $("#es-scelta").onclick = (e) => { const b = e.target.closest("[data-es]"); if (!b) return; scelto = +b.dataset.es; $$("#es-scelta .chip").forEach((x) => x.classList.toggle("on", x === b)); disegna(); };
    $("#es-misura").onclick = (e) => { const b = e.target.closest("[data-m]"); if (!b) return; misura = b.dataset.m; memo.set("misura-es", misura); disegna(); };
    disegna();
  }
}

/* ------------------------------------------------------------------ allenamento dal vivo, pensato per la palestra:
   un esercizio alla volta, numeri grandi, + e − al posto della tastiera, un solo pulsante per salvare la serie */
const ESERCIZI_SUGGERITI = [
  ["Petto", ["Panca piana", "Panca inclinata con manubri", "Croci ai cavi", "Chest press", "Piegamenti"]],
  ["Schiena", ["Lat machine", "Trazioni", "Rematore con bilanciere", "Pulley basso", "Stacco da terra"]],
  ["Gambe", ["Squat", "Leg press", "Affondi", "Leg extension", "Leg curl", "Stacco rumeno", "Calf raise"]],
  ["Spalle", ["Military press", "Alzate laterali", "Shoulder press con manubri", "Face pull"]],
  ["Braccia", ["Curl con bilanciere", "Curl con manubri", "Push down ai cavi", "French press", "Dip"]],
  ["Addome", ["Crunch", "Crunch ai cavi", "Leg raise"]],
];
const RECUPERI = [60, 90, 120, 180];
const leggiSessione = () => {
  let b; try { b = JSON.parse(memo.get("sessione") || "null"); } catch { b = null; }
  if (b && b.v !== 2) {   // bozza della versione precedente: tengo solo le serie già segnate come fatte
    b = { v: 2, inizio: b.inizio || Date.now(), cur: 0, esercizi: (b.esercizi || []).map((e) => ({ nome: e.nome, kg: null, reps: null,
      fatte: (e.set || []).filter((x) => x.fatto && +x.reps > 0).map((x) => ({ kg: +x.kg || 0, reps: +x.reps })) })) };
  }
  return b;
};
const scriviSessione = (b) => memo.set("sessione", b ? JSON.stringify(b) : null);
const nuovaSessione = (nomi = []) => ({ v: 2, inizio: Date.now(), cur: 0, esercizi: nomi.map((nome) => ({ nome, fatte: [], kg: null, reps: null })) });
let timerSess = null, timerRec = null;
function fermaTimerSessione() { clearInterval(timerSess); clearInterval(timerRec); timerSess = timerRec = null; }
const durataTesto = (ms) => { const m = Math.floor(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${d2(m % 60)}` : `${m} min`; };
const cronometro = (sec) => `${Math.floor(sec / 60)}:${d2(sec % 60)}`;
const kgVal = (n) => (n > 0 ? kgCorto(n) : "0");
const serieTesto = (x) => (x.kg > 0 ? `${kgCorto(x.kg)} kg × ${x.reps}` : `${x.reps} ripetizioni`);

async function vistaSessione() {
  let b = leggiSessione();
  if (!b) { location.hash = "#/palestra"; return; }
  scriviSessione(b);
  document.body.classList.add("in-sessione");
  const allen = await api("/api/diario?tipo=allenamento"), gruppi = raggruppaEsercizi(allen);
  const storia = (nome) => gruppi.find((g) => chiaveEs(g.nome) === chiaveEs(nome));
  const salva = () => scriviSessione(b);
  // i numeri proposti per la prossima serie: quelli appena usati, altrimenti quelli della volta scorsa
  const proposta = (e) => {
    if (e.kg != null) return { kg: e.kg, reps: e.reps };
    const g = storia(e.nome), n = e.fatte.length;
    if (e.fatte.length) return { ...e.fatte[n - 1] };
    if (g) { const l = g.ultimoG.set, x = l[n] || l[l.length - 1]; return { kg: x.kg || 0, reps: x.reps || 10 }; }
    return { kg: 20, reps: 10 };
  };
  const disegna = () => {
    const e = b.esercizi[b.cur];
    app.innerHTML = `<div class="fx">
      <header class="fx-barra"><a class="iconbtn" href="#/palestra" aria-label="Torna alla Palestra (l'allenamento resta aperto)">‹</a>
        <div class="fx-tempo"><small>Allenamento</small><b id="sess-tempo">${cronometro(Math.floor((Date.now() - b.inizio) / 1000))}</b></div>
        <button class="btn small" id="sess-fine" type="button">Fine</button></header>
      <nav class="fx-esercizi" id="fx-es" aria-label="Esercizi di oggi">${b.esercizi.map((x, i) => `<button type="button" class="fx-chip ${i === b.cur ? "on" : ""}" data-es="${i}">
        ${esc(x.nome)}${x.fatte.length ? `<i>${x.fatte.length}</i>` : ""}</button>`).join("")}<button type="button" class="fx-chip piu" id="sess-agg">＋ Esercizio</button></nav>
      ${e ? htmlEsercizioFocus(e) : htmlSceltaPrimo()}
    </div>`;
    if (e) collegaFocus(e);
    else collegaSceltaPrimo();
    $(`#fx-es [data-es="${b.cur}"]`)?.scrollIntoView({ inline: "center", block: "nearest" });
  };
  const htmlEsercizioFocus = (e) => {
    const g = storia(e.nome), ult = g?.ultimoG, p = proposta(e), n = e.fatte.length, prec = ult ? ult.set[n] : null;
    const recResta = b.recFine ? Math.max(0, Math.round((b.recFine - Date.now()) / 1000)) : 0;
    return `<section class="fx-card">
      <div class="fx-nome"><h1>${esc(e.nome)}</h1><button type="button" class="fx-togli" id="fx-togli" aria-label="Togli ${esc(e.nome)} dall'allenamento">${svg("cestino")}</button></div>
      <p class="fx-ultima">${ult ? `Ultima volta, ${dataIt(ult.data).replace(/ \d{4}$/, "")}: <b>${ult.set.map((x) => (x.kg ? `${kgCorto(x.kg)}×${x.reps}` : `${x.reps}`)).join(" · ")}</b>` : "Prima volta: scegli il peso e tocca Salva serie"}</p>
      <div class="fx-serie"><span>Serie ${n + 1}</span>${prec ? `<small>la volta scorsa ${serieTesto(prec)}</small>` : ""}</div>
      <div class="stepper" data-campo="kg"><button type="button" class="st-btn" data-d="-2.5" aria-label="Meno 2,5 kg">−</button>
        <label class="st-val"><input id="fx-kg" inputmode="decimal" enterkeyhint="done" value="${kgVal(p.kg)}" aria-label="Chili"><small>${p.kg > 0 ? "chili" : "corpo libero"}</small></label>
        <button type="button" class="st-btn" data-d="2.5" aria-label="Più 2,5 kg">+</button></div>
      <div class="stepper" data-campo="reps"><button type="button" class="st-btn" data-d="-1" aria-label="Una ripetizione in meno">−</button>
        <label class="st-val"><input id="fx-reps" inputmode="numeric" enterkeyhint="done" value="${p.reps}" aria-label="Ripetizioni"><small>ripetizioni</small></label>
        <button type="button" class="st-btn" data-d="1" aria-label="Una ripetizione in più">+</button></div>
      <div class="fx-rec" id="fx-rec" ${recResta ? "" : "hidden"}><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" class="rc-fondo"/><circle cx="22" cy="22" r="19" class="rc-anello" id="rc-anello"/></svg>
        <div><small>Recupero</small><b id="rc-t">${cronometro(recResta)}</b></div><button type="button" class="chip" data-rec="15">+15 s</button><button type="button" class="chip" data-rec="stop">Salta</button></div>
      <button type="button" class="btn block fx-salva" id="fx-salva">${svg("spunta")} Salva serie ${n + 1}</button>
      ${e.fatte.length ? `<ol class="fx-fatte" id="fx-fatte">${e.fatte.map((x, k) => { const pr = ult?.set[k], dk = pr && x.kg > 0 && pr.kg > 0 ? x.kg - pr.kg : null;
        return `<li><span class="ff-n">${k + 1}</span><b>${serieTesto(x)}</b>${dk ? `<em class="${dk > 0 ? "su" : "giu"}">${dk > 0 ? "+" : "−"}${kgCorto(Math.abs(dk))} kg</em>` : ""}
          <button type="button" data-togli-serie="${k}" aria-label="Togli la serie ${k + 1}">✕</button></li>`; }).join("")}</ol>` : ""}
      <div class="fx-recupero-scelta">Recupero: ${RECUPERI.map((s) => `<button type="button" class="${s === recuperoStd() ? "on" : ""}" data-durata="${s}">${s < 120 ? s + " s" : s / 60 + " min"}</button>`).join("")}</div>
    </section>
    ${b.esercizi.length > b.cur + 1 && e.fatte.length ? `<button class="btn sec block" id="fx-prossimo" type="button">Prossimo: ${esc(b.esercizi[b.cur + 1].nome)} ›</button>` : ""}`;
  };
  const htmlSceltaPrimo = () => `<section class="fx-vuoto"><h1>Da cosa iniziamo?</h1><p>Scegli il primo esercizio: per ognuno ti mostro i pesi dell'ultima volta.</p>
    <div class="lista" id="fx-primi">${gruppi.slice(0, 6).map((g) => `<button type="button" class="voce" data-nome="${esc(g.nome)}"><div class="corpo"><div class="tit">${esc(g.nome)}</div>
      <div class="sub">Ultima volta: ${testoSerie(extraGiorno(g.ultimoG))}</div></div><div class="dx">＋</div></button>`).join("")}
      <button type="button" class="voce" id="fx-altro"><div class="corpo"><div class="tit">${gruppi.length ? "Un altro esercizio…" : "Scegli un esercizio…"}</div><div class="sub">Cerca o scegli tra i suggeriti</div></div><div class="dx">›</div></button></div></section>`;
  const aggiungi = (nome) => {
    const i = b.esercizi.findIndex((x) => chiaveEs(x.nome) === chiaveEs(nome));
    if (i >= 0) b.cur = i;
    else { b.esercizi.push({ nome: storia(nome)?.nome || nome.trim(), fatte: [], kg: null, reps: null }); b.cur = b.esercizi.length - 1; }
    salva(); disegna();
  };
  const collegaSceltaPrimo = () => {
    $("#fx-primi").onclick = (ev) => { const v = ev.target.closest("[data-nome]"); if (v) aggiungi(v.dataset.nome); else if (ev.target.closest("#fx-altro")) sceltaEsercizio(gruppi, aggiungi); };
  };
  const collegaFocus = (e) => {
    const kgI = $("#fx-kg"), rI = $("#fx-reps");
    const leggi = () => ({ kg: Math.max(0, Math.round((parseFloat(String(kgI.value).replace(",", ".")) || 0) * 4) / 4), reps: Math.max(0, parseInt(rI.value, 10) || 0) });
    const aggiorna = () => { const v = leggi(); e.kg = v.kg; e.reps = v.reps; salva(); kgI.nextElementSibling.textContent = v.kg > 0 ? "chili" : "corpo libero"; };
    [kgI, rI].forEach((i) => { i.onfocus = () => i.select(); i.onchange = () => { aggiorna(); i.value = i === kgI ? kgVal(e.kg) : e.reps; }; i.onkeydown = (ev) => { if (ev.key === "Enter") i.blur(); }; });
    // + e −: un tocco cambia di un passo, tenendo premuto continua
    $$(".stepper").forEach((st) => {
      const inp = $("input", st);
      const passo = (d) => {
        const v = leggi();
        if (st.dataset.campo === "kg") { e.kg = Math.max(0, Math.round((v.kg + d) * 4) / 4); inp.value = kgVal(e.kg); e.reps = v.reps; }
        else { e.reps = Math.max(1, v.reps + d); inp.value = e.reps; e.kg = v.kg; }
        inp.nextElementSibling.textContent = st.dataset.campo === "kg" ? (e.kg > 0 ? "chili" : "corpo libero") : "ripetizioni";
        salva(); navigator.vibrate?.(5);
      };
      $$(".st-btn", st).forEach((btn) => {
        let t1, t2;
        const stop = () => { clearTimeout(t1); clearInterval(t2); };
        btn.onpointerdown = (ev) => { ev.preventDefault(); const d = +btn.dataset.d; passo(d); t1 = setTimeout(() => { t2 = setInterval(() => passo(d), 90); }, 420); };
        btn.onpointerup = btn.onpointerleave = btn.onpointercancel = stop;
        btn.onclick = (ev) => { if (ev.detail === 0) passo(+btn.dataset.d); };   // tastiera / VoiceOver
      });
    });
    $("#fx-salva").onclick = () => {
      const v = leggi();
      if (!(v.reps > 0)) { toast("Indica quante ripetizioni hai fatto"); return; }
      e.fatte.push(v); e.kg = v.kg; e.reps = v.reps;
      b.recFine = Date.now() + recuperoStd() * 1000; salva();
      navigator.vibrate?.(15);
      disegna(); avviaRecupero();
      $(".fx-fatte li:last-child")?.classList.add("nuova");
    };
    $("#fx-fatte") && ($("#fx-fatte").onclick = async (ev) => {
      const t = ev.target.closest("[data-togli-serie]"); if (!t) return;
      const k = +t.dataset.togliSerie;
      if (!(await conferma(`Togliere la serie ${k + 1}?`, "Togli serie", `${serieTesto(e.fatte[k])} di ${e.nome}`))) return;
      e.fatte.splice(k, 1); salva(); disegna();
    });
    $("#fx-togli").onclick = async () => {
      if (e.fatte.length && !(await conferma(`Togliere ${e.nome} dall'allenamento?`, "Togli esercizio", `Le ${e.fatte.length} serie fatte non verranno salvate.`))) return;
      b.esercizi.splice(b.cur, 1); b.cur = Math.max(0, Math.min(b.cur, b.esercizi.length - 1)); salva(); disegna();
    };
    $("#fx-rec").onclick = (ev) => {
      const r = ev.target.closest("[data-rec]")?.dataset.rec; if (!r) return;
      if (r === "stop") { b.recFine = null; salva(); $("#fx-rec").hidden = true; clearInterval(timerRec); }
      else { b.recFine = Math.max(Date.now(), b.recFine || 0) + 15000; salva(); avviaRecupero(); }
    };
    $(".fx-recupero-scelta").onclick = (ev) => {
      const d = ev.target.closest("[data-durata]"); if (!d) return;
      memo.set("recupero", d.dataset.durata); $$(".fx-recupero-scelta button").forEach((x) => x.classList.toggle("on", x === d));
    };
    $("#fx-prossimo") && ($("#fx-prossimo").onclick = () => { b.cur++; salva(); disegna(); scrollTo({ top: 0 }); });
    avviaRecupero();
  };
  // recupero: un anello che si svuota, dentro la scheda (niente finestre sopra i pulsanti)
  const avviaRecupero = () => {
    clearInterval(timerRec);
    const el = $("#fx-rec"); if (!el || !b.recFine) return;
    const totale = Math.max(1, (b.recFine - Date.now()) / 1000);
    const giro = () => {
      const resta = Math.max(0, Math.round((b.recFine - Date.now()) / 1000));
      if (!$("#fx-rec")) { clearInterval(timerRec); return; }
      if (resta <= 0) { clearInterval(timerRec); el.hidden = true; b.recFine = null; salva(); navigator.vibrate?.([200, 100, 200]); toast("Recupero finito: vai con la prossima serie"); return; }
      el.hidden = false; $("#rc-t").textContent = cronometro(resta);
      $("#rc-anello").style.strokeDashoffset = String(119.4 * (1 - resta / Math.max(totale, resta)));
    };
    giro(); timerRec = setInterval(giro, 500);
  };
  const fine = async () => {
    const fatti = b.esercizi.filter((e) => e.fatte.length);
    if (!fatti.length) {
      if (await conferma("Chiudere senza salvare?", "Chiudi allenamento", "Non hai ancora salvato nessuna serie.")) { scriviSessione(null); fermaTimerSessione(); location.hash = "#/palestra"; }
      return;
    }
    if (!(await conferma("Finire l'allenamento?", "Salva e finisci", `${fatti.length} eserciz${fatti.length === 1 ? "io" : "i"}, ${fatti.reduce((t, e) => t + e.fatte.length, 0)} serie.`))) return;
    const data = isoLocale(new Date(b.inizio)), nuoviRecord = [];
    let volume = 0, serie = 0;
    for (const e of fatti) {
      const set = e.fatte, best = set.reduce((a, x) => (forzaStimata(x.kg, x.reps) > forzaStimata(a.kg, a.reps) ? x : a));
      const g = storia(e.nome); if (g && !g.corpoLibero && best.kg > 0 && forzaStimata(best.kg, best.reps) > g.record + 0.05) nuoviRecord.push({ nome: e.nome, f: forzaStimata(best.kg, best.reps), prima: g.record });
      volume += set.reduce((t, x) => t + x.kg * x.reps, 0); serie += set.length;
      await api("/api/diario", { method: "POST", json: { tipo: "allenamento", titolo: e.nome, data, commento: "",
        extra: set.length > 1 ? { kg: best.kg, reps: best.reps, serie: set.length, set } : { kg: best.kg, reps: best.reps, serie: null } } });
    }
    const durata = Date.now() - b.inizio;
    scriviSessione(null); fermaTimerSessione();
    foglio(`<div class="fx-fatto">${svg("trofeo", "ico grande")}<h3>Allenamento salvato</h3><p>${nuoviRecord.length ? `Hai battuto ${nuoviRecord.length === 1 ? "un record" : nuoviRecord.length + " record"}. Ottimo lavoro.` : "Ben fatto: anche oggi è nel diario."}</p></div>
      <div class="riep-sess"><div><small>Durata</small><b>${durataTesto(durata)}</b></div><div><small>Serie</small><b>${serie}</b></div><div><small>Volume</small><b>${tonnellate(volume)}</b></div></div>
      ${nuoviRecord.length ? `<div class="gruppo-tit" style="margin-left:2px">Nuovi record</div><div class="lista">${nuoviRecord.map((r) => `<div class="voce dato record"><span class="rc-medaglia oro">★</span><div class="corpo"><div class="tit">${esc(r.nome)}</div><div class="sub">prima ${kgTesto(r.prima)}</div></div><span class="rc-n"><b>${kgTesto(r.f)}</b><small>massimale stimato</small></span></div>`).join("")}</div>` : ""}
      <div class="lista" style="margin-top:12px">${fatti.map((e) => `<div class="voce dato"><div class="corpo"><div class="tit">${esc(e.nome)}</div><div class="sub">${testoSerie({ set: e.fatte, kg: e.fatte[0].kg, reps: e.fatte[0].reps })}</div></div></div>`).join("")}</div>
      <button class="btn block" data-chiudi style="margin-top:14px">Fatto</button>`, { onClose: () => { if (location.hash === "#/sessione") location.hash = "#/palestra"; } });
  };
  disegna();
  clearInterval(timerSess);
  timerSess = setInterval(() => { const t = $("#sess-tempo"); if (!t) { clearInterval(timerSess); return; } t.textContent = cronometro(Math.floor((Date.now() - b.inizio) / 1000)); }, 1000);
  app.onclick = async (ev) => {
    if (!$(".fx")) return;
    const t = ev.target;
    if (t.closest("#sess-agg")) return sceltaEsercizio(gruppi, aggiungi, b.esercizi.map((x) => x.nome));
    if (t.closest("#sess-fine")) return fine();
    const c = t.closest("[data-es]"); if (c) { b.cur = +c.dataset.es; salva(); disegna(); }
  };
}
const recuperoStd = () => +(memo.get("recupero") || 90);

/* scegli un esercizio: i tuoi (con i pesi dell'ultima volta), poi i suggeriti per gruppo muscolare */
function sceltaEsercizio(gruppi, scegli, gia = []) {
  const presi = new Set(gia.map(chiaveEs));
  const v = foglio(`<h3>Aggiungi esercizio ${xBtn}</h3>
    <div class="cerca-home" style="margin-bottom:14px">${svg("cerca")}<input type="search" id="se-q" placeholder="Cerca o scrivi il nome" autocomplete="off" enterkeyhint="done"></div>
    <div id="se-l"></div>`, { classe: "alto" });
  const q = $("#se-q", v), l = $("#se-l", v);
  const voce = (nome, sub) => `<button type="button" class="voce" data-nome="${esc(nome)}"><div class="corpo"><div class="tit">${esc(nome)}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div><div class="dx">${presi.has(chiaveEs(nome)) ? "✓" : "＋"}</div></button>`;
  const mostra = () => {
    const t = chiaveEs(q.value || ""), c = (n) => !t || chiaveEs(n).includes(t);
    const miei = gruppi.filter((g) => c(g.nome)), noti = new Set(gruppi.map((g) => chiaveEs(g.nome)));
    const sugg = ESERCIZI_SUGGERITI.map(([m, l2]) => [m, l2.filter((n) => c(n) && !noti.has(chiaveEs(n)))]).filter(([, l2]) => l2.length);
    const esatto = t && [...noti, ...ESERCIZI_SUGGERITI.flatMap(([, l2]) => l2.map(chiaveEs))].includes(t);
    l.innerHTML = (t && !esatto ? `<div class="lista">${voce(q.value.trim(), "Nuovo esercizio")}</div>` : "")
      + (miei.length ? `<div class="gruppo-tit">I tuoi esercizi</div><div class="lista">${miei.map((g) => voce(g.nome, `Ultima volta: ${testoSerie(extraGiorno(g.ultimoG))}`)).join("")}</div>` : "")
      + sugg.map(([m, l2]) => `<div class="gruppo-tit">${m}</div><div class="lista">${l2.map((n) => voce(n)).join("")}</div>`).join("");
  };
  q.oninput = mostra; mostra();
  l.onclick = (e) => { const x = e.target.closest("[data-nome]"); if (!x) return; v.chiudi(); scegli(x.dataset.nome); };
}

async function vistaEsercizio(nome) {
  const allen = await api("/api/diario?tipo=allenamento");
  const g = raggruppaEsercizi(allen).find((x) => chiaveEs(x.nome) === chiaveEs(nome));
  if (!g) { location.hash = "#/palestra"; return; }
  const ultimaF = g.forze[g.forze.length - 1], lib = g.corpoLibero, n = g.giorni.length;
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/palestra" aria-label="Indietro">‹</a><h1 style="font-size:26px">${esc(g.nome)}<small>${n} allenament${n === 1 ? "o" : "i"}</small></h1></div>
    <div class="bilancio">
      <div class="bil-top"><div><div class="bil-et">${lib ? "Ripetizioni (ultimo allenamento)" : "Forza stimata (ultimo allenamento)"}</div><div class="bil-num">${valoreForza(g.ultimoG.best.kg, ultimaF)}</div>
        <div class="bil-sub">${lib ? "esercizio a corpo libero" : "il peso che potresti sollevare una volta sola"}</div></div><div class="bil-ico">🏋️</div></div>
      <div class="bil-griglia">
        <div><div class="bil-et">Record</div><div class="bil-n">${valoreForza(lib ? 0 : 1, g.record)}</div></div>
        <div><div class="bil-et">Progresso</div><div class="bil-n ${g.progresso >= 0 ? "su" : "giu"}">${n > 1 ? (g.progresso >= 0 ? "+" : "") + dec(g.progresso, 0) + "%" : "—"}</div><div class="bil-sub">dal primo allenamento</div></div>
      </div></div>
    <div class="grafico-card"><div class="g-tit">Andamento per allenamento</div>${htmlMisure("es-misura", memo.get("misura-es") || "forza")}<div id="g-forza"></div>
      <details class="spiega-forma"><summary>Cosa misurano?</summary><p>${SPIEGA_MISURE(lib)}</p></details></div>
    <button class="btn block" id="agg-serie" style="margin:4px 0 4px">${svg("piu")} Aggiungi ${esc(g.nome)}</button>
    <div class="sezione"><h2>Allenamenti</h2></div>
    <div class="lista" id="storico">${g.giorni.slice().reverse().map((d) => { const x = new Date(d.data + "T00:00"), com = d.voci.map((v) => v.commento).filter(Boolean).join(" · ");
      return `<div class="voce" ${d.voci.length > 1 ? `data-giorno="${d.data}"` : `data-al="${d.voci[0].id}"`}><div class="datebox" style="--c:var(--accent)"><div class="m">${MESI[x.getMonth()]}</div><div class="g">${x.getDate()}</div></div>
        <div class="corpo"><div class="tit">${testoSerie(extraGiorno(d))}</div>
        <div class="sub">${lib ? `${d.set.length} serie` : `Forza stimata ${kgTesto(d.forza)}`}${d.forza === g.record && n > 1 ? " · 🏆 record" : ""}${com ? " · " + esc(com) : ""}</div></div><div class="dx">›</div></div>`; }).join("")}</div>`;
  const ric = () => vistaEsercizio(g.nome);
  $("#agg-serie").onclick = () => registraEsercizio(g.nome, ric);
  $("#storico").onclick = (e) => {
    const v = e.target.closest("[data-al], [data-giorno]"); if (!v) return;
    if (v.dataset.giorno) location.hash = "#/allenamento/" + v.dataset.giorno;
    else registraEsercizio(g.nome, ric, g.voci.find((x) => x.id === +v.dataset.al));
  };
  const misuraEs = () => { const m = memo.get("misura-es") || "forza"; $$("#es-misura button").forEach((x) => x.classList.toggle("on", x.dataset.m === m)); graficoEsercizio($("#g-forza"), g, m); };
  $("#es-misura").onclick = (e) => { const b = e.target.closest("[data-m]"); if (!b) return; memo.set("misura-es", b.dataset.m); misuraEs(); };
  misuraEs();
}

/* Un giorno di allenamento (tutti gli esercizi di quel giorno) oppure l'elenco di tutti i giorni */
async function vistaAllenamento(data) {
  const allen = await api("/api/diario?tipo=allenamento"), giorni = giorniAllenamento(allen);
  if (!data) {
    app.innerHTML = `<div class="top"><a class="iconbtn" href="#/palestra" aria-label="Indietro">‹</a><h1 style="font-size:28px">🗓️ <span class="grad">Allenamenti</span><small>${giorni.length} giorni in palestra</small></h1></div>
      ${giorni.length ? `<div class="lista">${giorni.map(htmlGiorno).join("")}</div>` : `<div class="vuoto"><span class="big">🏋️</span>Nessun allenamento ancora.</div>`}`;
    return;
  }
  const i = giorni.findIndex((d) => d.data === data), d = giorni[i];
  const prima = giorni[i + 1], dopoG = i > 0 ? giorni[i - 1] : null;
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/palestra" aria-label="Indietro">‹</a><h1 style="font-size:26px">Allenamento<small>${giornoLungo(data)}</small></h1></div>
    <div class="giorno-nav">${prima ? `<a class="chip" href="#/allenamento/${prima.data}">‹ ${dataIt(prima.data).replace(/ \d{4}$/, "")}</a>` : "<span></span>"}
      ${dopoG ? `<a class="chip" href="#/allenamento/${dopoG.data}">${dataIt(dopoG.data).replace(/ \d{4}$/, "")} ›</a>` : "<span></span>"}</div>
    ${d ? `<div class="bilancio corpo"><div class="bil-griglia" style="margin-top:0">
        <div class="corpo-dato"><div class="bil-et">Esercizi</div><div class="bil-n">${d.esercizi.length}</div></div>
        <div class="corpo-dato"><div class="bil-et">Serie</div><div class="bil-n">${d.serie}</div></div>
        <div class="corpo-dato"><div class="bil-et">Volume</div><div class="bil-n">${Math.round(d.volume).toLocaleString("it-IT")} kg</div><div class="bil-sub">carico × ripetizioni</div></div></div></div>
      <div class="lista" id="giorno-es">${d.esercizi.map((e) => e.voci.map((v) => `<div class="voce" data-al="${v.id}"><div class="thumb">🏋️</div><div class="corpo"><div class="tit">${esc(e.nome)}</div>
        <div class="sub">${testoSerie(v.extra)}${v.commento ? " · " + esc(v.commento) : ""}</div></div>
        <a class="dx link-btn" href="#/palestra/${encodeURIComponent(e.nome)}" aria-label="Andamento di ${esc(e.nome)}">📈</a></div>`).join("")).join("")}</div>`
      : `<div class="vuoto"><span class="big">🏋️</span>Nessun esercizio in questo giorno.</div>`}
    <button class="btn block" id="agg-giorno" style="margin-top:12px">${svg("piu")} Aggiungi un esercizio a questo allenamento</button>`;
  const ric = () => vistaAllenamento(data);
  $("#agg-giorno").onclick = () => registraEsercizio(null, ric, null, data);
  $("#giorno-es") && ($("#giorno-es").onclick = (ev) => {
    if (ev.target.closest("a")) return;
    const v = ev.target.closest("[data-al]"); if (!v) return;
    const x = allen.find((y) => y.id === +v.dataset.al); registraEsercizio(x.titolo, ric, x);
  });
}

async function registraEsercizio(nome, dopo, voce, dataPre = null) {
  const gruppi = raggruppaEsercizi(await api("/api/diario?tipo=allenamento")), nomi = gruppi.map((g) => g.nome);
  const e = voce?.extra || {};
  const v = foglio(`<h3>${voce ? "Modifica" : "Registra un esercizio"} ${xBtn}</h3><form id="fe">
    <label class="campo"><span>Esercizio</span><input type="text" name="titolo" value="${esc(nome || "")}" required placeholder="Es. Panca piana" autocomplete="off" enterkeyhint="next"></label>
    ${!nome ? `<div class="pronti scorri" id="es-pronti"></div>` : ""}
    <div class="precedenti" id="prec" aria-live="polite"></div>
    <div class="serie-intest"><span></span><span>Peso</span><span>Ripetizioni</span><span></span></div>
    <div id="righe-serie"></div>
    <button type="button" class="btn sec block" id="piu-serie" style="margin:2px 0 6px">${svg("piu")} Aggiungi una serie</button>
    <p class="aiuto-serie">Per gli esercizi a corpo libero lascia il peso a 0.</p>
    <div class="anteprima-forza" id="ant-forza"></div>
    <label class="campo"><span>Data</span><input type="date" name="data" value="${esc(voce?.data || dataPre || oggiIso())}"></label>
    <label class="campo"><span>Note <i class="muted">(facoltativo)</i></span><input type="text" name="commento" value="${esc(voce?.commento || "")}" placeholder="Es. con fermo al petto, presa stretta…"></label>
    <button class="btn block">Salva</button>
    ${voce ? `<button type="button" class="btn danger block" id="del-es" style="margin-top:8px">Elimina</button>` : ""}</form>`);
  const f = $("#fe", v), box = $("#righe-serie", v);
  /* i carichi delle volte precedenti, solo da leggere */
  const precedenti = () => {
    const g = gruppi.find((x) => chiaveEs(x.nome) === chiaveEs(f.titolo.value || ""));
    const giorni = g ? g.giorni.filter((d) => !voce || !d.voci.some((x) => x.id === voce.id)).slice().reverse() : [];
    if (!giorni.length) { $("#prec", v).innerHTML = ""; return; }
    const [u, ...altri] = giorni;
    $("#prec", v).innerHTML = `<div class="prec-testa"><b>Ultima volta</b><span>${dataIt(u.data)}${g.corpoLibero ? "" : ` · record ${kgTesto(g.record)}`}</span></div>
      <div class="prec-serie">${u.set.map((x) => `<span>${x.kg ? `${kgCorto(x.kg)} × ${x.reps}` : `${x.reps} rip.`}</span>`).join("")}</div>
      ${altri.length ? `<div class="prec-altre">${altri.slice(0, 3).map((d) => `<div><span>${dataIt(d.data).replace(/ \d{4}$/, "")}</span><b>${testoSerie(extraGiorno(d))}</b></div>`).join("")}</div>` : ""}`;
  };
  f.titolo.addEventListener("input", precedenti);
  const leggi = () => $$(".riga-serie", box).map((r) => ({ kg: parseFloat($("[name=kg]", r).value) || 0, reps: parseInt($("[name=reps]", r).value, 10) || 0 }));
  const anteprima = () => {
    const s = leggi().filter((x) => x.reps > 0);
    $$(".riga-serie", box).forEach((r, i) => { $(".n-serie", r).textContent = i + 1; $(".togli", r).hidden = $$(".riga-serie", box).length < 2; });
    if (!s.length) { $("#ant-forza", v).innerHTML = ""; return; }
    const best = s.reduce((a, x) => (forzaStimata(x.kg, x.reps) > forzaStimata(a.kg, a.reps) ? x : a));
    $("#ant-forza", v).innerHTML = best.kg > 0 ? `Forza stimata: <b>${kgTesto(forzaStimata(best.kg, best.reps))}</b> <span class="muted">(${s.length > 1 ? `dalla serie migliore, ${kgCorto(best.kg)} kg × ${best.reps}` : "il peso che potresti sollevare una volta"})</span>` : `Esercizio a corpo libero: conto le ripetizioni`;
  };
  const riga = (s = {}) => {
    box.insertAdjacentHTML("beforeend", `<div class="riga-serie"><span class="n-serie"></span>
      <label class="unita"><input type="number" name="kg" inputmode="decimal" step="0.25" min="0" value="${s.kg ?? ""}" placeholder="0" aria-label="Peso in chili"><i>kg</i></label>
      <label class="unita"><input type="number" name="reps" inputmode="numeric" min="1" max="200" value="${s.reps || ""}" required placeholder="0" aria-label="Ripetizioni"><i>rip.</i></label>
      <button type="button" class="togli" aria-label="Togli serie">✕</button></div>`);
    const r = box.lastElementChild;
    $(".togli", r).onclick = () => { r.remove(); anteprima(); };
    $$("input", r).forEach((i) => (i.oninput = anteprima));
    return r;
  };
  const iniziali = voce ? (Array.isArray(e.set) && e.set.length ? e.set : Array.from({ length: Math.min(e.serie || 1, 20) }, () => ({ kg: e.kg, reps: e.reps }))) : [{}];
  iniziali.forEach((s) => riga(s)); anteprima(); precedenti();
  $("#piu-serie", v).onclick = () => { const s = leggi(), u = s[s.length - 1] || {}; const r = riga({ kg: u.kg || "", reps: u.reps || "" }); anteprima(); $("[name=kg]", r).focus(); $("[name=kg]", r).select?.(); };
  /* suggerimenti sotto il nome: i tuoi esercizi e quelli comuni, filtrati mentre scrivi */
  const tutti = [...nomi, ...ESERCIZI_SUGGERITI.flatMap(([, l]) => l).filter((n) => !nomi.some((m) => chiaveEs(m) === chiaveEs(n)))];
  const suggerisci = () => {
    const el = $("#es-pronti", v); if (!el) return;
    const t = chiaveEs(f.titolo.value || ""), l = tutti.filter((n) => !t || (chiaveEs(n).includes(t) && chiaveEs(n) !== t)).slice(0, 10);
    el.innerHTML = l.map((n) => `<button type="button" class="chip" data-n="${esc(n)}">${esc(n)}</button>`).join("");
  };
  /* scelto un esercizio già fatto, propongo le serie dell'ultima volta (se non hai ancora scritto niente) */
  const proponiUltima = () => {
    const g = gruppi.find((x) => chiaveEs(x.nome) === chiaveEs(f.titolo.value || ""));
    if (voce || !g || leggi().some((x) => x.kg || x.reps)) return;
    box.innerHTML = ""; g.ultimoG.set.forEach((x) => riga({ kg: x.kg || 0, reps: x.reps })); anteprima();
  };
  f.titolo.addEventListener("input", suggerisci); f.titolo.addEventListener("change", proponiUltima);
  suggerisci();
  $("#es-pronti", v) && ($("#es-pronti", v).onclick = (ev) => {
    const b = ev.target.closest("[data-n]"); if (!b) return;
    f.titolo.value = b.dataset.n; precedenti(); suggerisci(); proponiUltima();
  });
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const d = { titolo: f.titolo.value, data: f.data.value, commento: f.commento.value };
    const set = leggi().filter((x) => x.reps > 0);
    if (!set.length) { toast("⚠️ Indica le ripetizioni"); return; }
    const esistente = nomi.find((n) => chiaveEs(n) === chiaveEs(d.titolo));
    const best = set.reduce((a, x) => (forzaStimata(x.kg, x.reps) > forzaStimata(a.kg, a.reps) ? x : a));
    const dati = { tipo: "allenamento", titolo: esistente || d.titolo.trim(), data: d.data || oggiIso(), commento: d.commento,
      extra: set.length > 1 ? { kg: best.kg, reps: best.reps, serie: set.length, set } : { kg: best.kg, reps: best.reps, serie: null } };
    try { await api(voce ? `/api/diario/${voce.id}` : "/api/diario", { method: voce ? "PUT" : "POST", json: voce ? { ...voce, ...dati } : dati }); v.chiudi(); toast("Salvato"); if (dopo) dopo(); }
    catch (err) { toast("⚠️ " + err.message); }
  };
  $("#del-es", v) && ($("#del-es", v).onclick = async () => {
    if (!(await conferma("Eliminare questa registrazione?"))) return;
    await api(`/api/diario/${voce.id}`, { method: "DELETE" }); v.chiudi(); toast("🗑️ Eliminata"); if (dopo) dopo();
  });
}

/* ================================================================== CORSA */
const d2 = (n) => String(n).padStart(2, "0");
const kmT = (n) => (Math.round((n || 0) * 100) / 100).toLocaleString("it-IT", { maximumFractionDigits: 2 });
const tempoTesto = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${d2(m)}:${d2(x)}` : `${m}:${d2(x)}`; };
const passoTesto = (s) => { if (!s) return "—"; s = Math.round(s); return `${Math.floor(s / 60)}:${d2(s % 60)}`; };
const ordinaCorse = (l) => l.slice().sort((a, b) => (a.data || "").localeCompare(b.data || "") || a.id - b.id);
/* Indice di forma (VDOT di Jack Daniels): stima la capacità aerobica dalla corsa, tenendo conto INSIEME di velocità e durata.
   Così 10 km a 5:48 valgono più di 1 km a 5:48: tenere un ritmo più a lungo è più difficile. */
function indiceForma(km, sec) {
  if (!km || !sec) return null;
  const t = sec / 60, v = (km * 1000) / t;
  return (-4.6 + 0.182258 * v + 0.000104 * v * v) / (0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t));
}
function tempoEquivalente(indice, km = 10) {   // il tempo che, a parità di forma, faresti su quella distanza
  let lo = km * 100, hi = km * 1800;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (indiceForma(km, m) > indice) lo = m; else hi = m; }
  return Math.round((lo + hi) / 2);
}
const formaDi = (x) => indiceForma(x.extra.km, x.extra.secondi);
const formaTesto = (f) => (f == null ? "—" : f.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
function statCorse(corse) {
  const l = ordinaCorse(corse), mese = oggiIso().slice(0, 7);
  const km = l.reduce((t, x) => t + x.extra.km, 0), sec = l.reduce((t, x) => t + x.extra.secondi, 0);
  return { l, n: l.length, km, sec, passo: km ? sec / km : null,
    migliore: l.reduce((a, x) => (formaDi(x) > formaDi(a) ? x : a), l[0]),
    lunga: l.reduce((a, x) => (x.extra.km > a.extra.km ? x : a), l[0]),
    mese: l.filter((x) => (x.data || "").startsWith(mese)).reduce((t, x) => t + x.extra.km, 0) };
}
function ticksPasso(vals) {   // asse del passo con tacche "tonde" (es. 5:00 · 5:30 · 6:00), valori negativi = più in alto è più veloce
  const lo0 = Math.min(...vals), hi0 = Math.max(...vals), r = hi0 - lo0;
  const passo = [5, 10, 15, 30, 60, 120, 300].find((k) => (r + 2 * k) / k <= 6) || 600;
  const lo = Math.floor((lo0 - (r ? r * 0.1 : passo / 2)) / passo) * passo, hi = Math.ceil((hi0 + (r ? r * 0.1 : passo / 2)) / passo) * passo;
  const tickY = []; for (let v = lo; v <= hi + 0.1; v += passo) tickY.push(v);
  return { yMin: lo, yMax: hi, tickY };
}
const lunedi = (iso) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const piuGiorni = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/* luoghi in cui ho corso, il più frequente per primo */
function luoghiCorsa(corse) {
  const m = new Map();
  ordinaCorse(corse).forEach((x) => { const n = (x.extra.luogo || "").trim(); if (!n) return; const k = n.toLowerCase(); if (!m.has(k)) m.set(k, { nome: n, l: [] }); m.get(k).l.push(x); });
  return [...m.values()].map((g) => ({ ...g, n: g.l.length, km: g.l.reduce((t, x) => t + x.extra.km, 0), ultima: g.l[g.l.length - 1] })).sort((a, b) => b.n - a.n || b.ultima.data.localeCompare(a.ultima.data));
}

function htmlCorsa(x, st) {
  const e = x.extra, d = new Date(x.data + "T00:00");
  const rec = st && st.n > 1 && x.id === st.migliore.id ? " · 🏆 miglior prestazione" : st && st.n > 1 && x.id === st.lunga.id ? " · 🏅 la più lunga" : "";
  return `<div class="voce" data-corsa="${x.id}"><div class="datebox" style="--c:var(--accent)"><div class="m">${MESI[d.getMonth()]}</div><div class="g">${d.getDate()}</div></div>
    <div class="corpo"><div class="tit">${kmT(e.km)} km · ${tempoTesto(e.secondi)}</div><div class="sub">${passoTesto(e.passo)} /km${e.luogo ? ` · 📍 ${esc(e.luogo)}` : ""} · forma ${formaTesto(formaDi(x))}${rec}${x.commento ? " · " + esc(x.commento) : ""}</div></div>
    <span class="forma-pill">${formaTesto(formaDi(x))}</span><div class="dx">›</div></div>`;
}
const htmlStatCorse = (st, titolo = "Km totali") => `<div class="bilancio"><div class="bil-top"><div><div class="bil-et">${titolo}</div><div class="bil-num">${kmT(st.km)} km</div>
    <div class="bil-sub">${st.n} cors${st.n === 1 ? "a" : "e"} · ${tempoTesto(st.sec)} di corsa · passo medio ${passoTesto(st.passo)}/km</div></div><div class="bil-ico">${svg("corsa")}</div></div>
  <div class="bil-griglia">
    <div><div class="bil-et">Miglior prestazione</div><div class="bil-n">${formaTesto(formaDi(st.migliore))}</div><div class="bil-sub">${kmT(st.migliore.extra.km)} km a ${passoTesto(st.migliore.extra.passo)} · ${dataIt(st.migliore.data).replace(/ \d{4}$/, "")}</div></div>
    <div><div class="bil-et">Vale come</div><div class="bil-n">${tempoTesto(tempoEquivalente(formaDi(st.migliore), 10))}</div><div class="bil-sub">sui 10 km</div></div>
    <div><div class="bil-et">La più lunga</div><div class="bil-n">${kmT(st.lunga.extra.km)} km</div><div class="bil-sub">${dataIt(st.lunga.data).replace(/ \d{4}$/, "")}</div></div>
    <div><div class="bil-et">Questo mese</div><div class="bil-n">${kmT(st.mese)} km</div></div>
  </div></div>`;
const SPIEGA_FORMA = `<details class="spiega-forma"><summary>Come si calcola l'indice di forma?</summary><p>Non conta solo il passo: conta anche <b>quanto a lungo</b> lo tieni. Uso la formula di Jack Daniels (VDOT), la stessa usata dagli allenatori:
  <b>1 km a 5:48</b> vale 27,9 · <b>5 km a 5:48</b> vale 32,1 · <b>10 km a 5:48</b> vale 33,6. Più alto = più in forma. Accanto vedi a quanto equivale sui 10 km.</p></details>`;
function graficiCorse(st, prefisso = "") {
  const corto = (iso) => dataIt(iso).replace(/ \d{4}$/, "");
  const gf = $(`#${prefisso}g-forma`);
  if (gf) {
    const vals = st.l.map((x) => Math.round(formaDi(x) * 10) / 10);
    window.Grafici.linea(gf, { categorie: st.l.map((x) => corto(x.data)),
      etichette: st.l.map((x) => `${corto(x.data)} · ${kmT(x.extra.km)} km in ${tempoTesto(x.extra.secondi)}${x.extra.luogo ? " · " + x.extra.luogo : ""} · ≈ 10 km in ${tempoTesto(tempoEquivalente(formaDi(x)))}`),
      serie: [{ nome: "Indice di forma", slot: 1, tipo: "linea", punti: true, valori: vals }], ...intervalloY(vals), formato: (v) => formaTesto(v), titoloTabella: "Vedi i numeri in tabella" });
  }
  const gd = $(`#${prefisso}g-dist`);
  if (gd) {
    const ult = st.l.slice(-20);
    window.Grafici.colonne(gd, { categorie: ult.map((x) => corto(x.data)), serie: [{ nome: "Km", slot: 3, valori: ult.map((x) => x.extra.km) }], formato: (v) => kmT(v), titoloTabella: "Vedi le corse in tabella" });
  }
}

async function vistaCorsa(luogo) {
  if (luogo) return vistaLuogoCorsa(luogo);
  const corse = await api("/api/diario?tipo=corsa");
  const st = corse.length ? statCorse(corse) : null, luoghi = luoghiCorsa(corse);
  app.innerHTML = htmlTestaPalestra("corsa", "Km, tempo, passo e luoghi") + `
    ${st ? htmlStatCorse(st) : ""}
    <button class="btn block" id="nuova-corsa" style="margin:4px 0 6px">${svg("piu")} Registra una corsa</button>
    ${st && st.n >= 2 ? `<div class="grafico-card"><div class="g-tit">Andamento: indice di forma</div><div id="g-forma"></div>${SPIEGA_FORMA}</div>` : ""}
    ${st ? `<div class="grafico-card"><div class="g-tit">Resistenza: km a settimana</div><div id="g-km"></div></div>` : ""}
    ${st && st.n >= 2 ? `<div class="grafico-card"><div class="g-tit">Km per corsa</div><div id="g-dist"></div></div>` : ""}
    ${st ? `<div class="sezione"><h2>Le mie corse</h2><span class="muted small">${st.n}</span></div>
      <div class="lista" id="corse">${st.l.slice().reverse().map((x) => htmlCorsa(x, st)).join("")}</div>`
      : `<div class="vuoto"><span class="big">🏃</span>Nessuna corsa ancora.<br>Tocca <b>Registra una corsa</b>: scrivi km e tempo, il passo lo calcolo io.</div>`}
    ${luoghi.length ? `<div class="sezione"><h2>📍 I miei luoghi</h2><span class="muted small">${luoghi.length}</span></div>
      <div class="luoghi">${luoghi.map((g) => `<a class="luogo-t" href="#/corsa/${encodeURIComponent(g.nome)}"><span class="lt-ico">📍</span><span class="lt-testo"><b>${esc(g.nome)}</b>
        <small>${g.n} cors${g.n === 1 ? "a" : "e"} · ${kmT(g.km)} km · ultima ${dataIt(g.ultima.data).replace(/ \d{4}$/, "")}</small></span>${g.n > 1 ? scintilla(g.l.map(formaDi)) : ""}<span class="dx">›</span></a>`).join("")}</div>` : ""}`;
  const ric = () => vistaCorsa();
  $("#nuova-corsa").onclick = () => registraCorsa(null, ric);
  $("#corse") && ($("#corse").onclick = (e) => { const v = e.target.closest("[data-corsa]"); if (v) registraCorsa(corse.find((x) => x.id === +v.dataset.corsa), ric); });
  if (st) graficiCorse(st);
  if ($("#g-km")) {
    const corto = (iso) => dataIt(iso).replace(/ \d{4}$/, "");
    const fine = lunedi(oggiIso()), sett = Array.from({ length: 12 }, (_, i) => piuGiorni(fine, (i - 11) * 7));
    const km = sett.map((w) => Math.round(st.l.filter((x) => lunedi(x.data) === w).reduce((t, x) => t + x.extra.km, 0) * 10) / 10);
    window.Grafici.colonne($("#g-km"), { categorie: sett.map(corto), serie: [{ nome: "Km", slot: 1, valori: km }], formato: (v) => kmT(v), titoloTabella: "Vedi i km in tabella" });
  }
}

/* un luogo: le corse fatte lì e il loro andamento */
async function vistaLuogoCorsa(nome) {
  const corse = await api("/api/diario?tipo=corsa");
  const qui = corse.filter((x) => (x.extra.luogo || "").trim().toLowerCase() === nome.trim().toLowerCase());
  if (!qui.length) { location.hash = "#/corsa"; return; }
  const st = statCorse(qui), vero = st.l[st.l.length - 1].extra.luogo;
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/corsa" aria-label="Indietro">‹</a><h1 style="font-size:26px">📍 ${esc(vero)}<small>${st.n} cors${st.n === 1 ? "a" : "e"} qui</small></h1>
      <button class="iconbtn" id="rinomina-luogo" aria-label="Rinomina il luogo">✏️</button></div>
    ${htmlStatCorse(st, "Km corsi qui")}
    <button class="btn block" id="corsa-qui" style="margin:4px 0 6px">${svg("piu")} Registra una corsa qui</button>
    ${st.n >= 2 ? `<div class="grafico-card"><div class="g-tit">Andamento a ${esc(vero)}: indice di forma</div><div id="l-g-forma"></div>${SPIEGA_FORMA}</div>
      <div class="grafico-card"><div class="g-tit">Km per corsa</div><div id="l-g-dist"></div></div>` : `<p class="small muted" style="margin:8px 4px">Dalla prossima corsa qui vedrai il tuo andamento in questo luogo.</p>`}
    <div class="sezione"><h2>Corse a ${esc(vero)}</h2><span class="muted small">${st.n}</span></div>
    <div class="lista" id="corse">${st.l.slice().reverse().map((x) => htmlCorsa(x, st)).join("")}</div>`;
  const ric = () => vistaLuogoCorsa(vero);
  $("#corsa-qui").onclick = () => registraCorsa(null, ric, vero);
  $("#corse").onclick = (e) => { const v = e.target.closest("[data-corsa]"); if (v) registraCorsa(qui.find((x) => x.id === +v.dataset.corsa), ric); };
  $("#rinomina-luogo").onclick = async () => {
    const nuovo = await chiedi("Nuovo nome del luogo", vero, { aiuto: `Cambia il nome in tutte le ${st.n} corse fatte qui.` });
    if (!nuovo || !nuovo.trim() || nuovo.trim() === vero) return;
    for (const x of qui) await api(`/api/diario/${x.id}`, { method: "PUT", json: { ...x, extra: { ...x.extra, luogo: nuovo.trim() } } });
    toast("✅ Luogo rinominato"); location.hash = "#/corsa/" + encodeURIComponent(nuovo.trim());
  };
  graficiCorse(st, "l-");
}

/* Modulo: si scrivono due valori tra km, tempo e passo; il terzo lo calcolo io. Il luogo si sceglie tra quelli già usati. */
async function registraCorsa(voce, dopo, luogoPre = "") {
  const e = voce?.extra || {}, t = Math.round(e.secondi || 0), pa = Math.round(e.passo || 0);
  const luoghi = luoghiCorsa(await api("/api/diario?tipo=corsa")).map((g) => g.nome);
  const nm = (n, v, ph, extra = "") => `<input type="number" name="${n}" inputmode="numeric" min="0" ${extra} value="${v ?? ""}" placeholder="${ph}">`;
  const luogo0 = e.luogo || luogoPre || "";
  const v = foglio(`<h3>🏃 ${voce ? "Modifica corsa" : "Registra una corsa"} ${xBtn}</h3>
    <p class="small muted" style="margin-top:-6px">Scrivi <b>due</b> di questi tre valori: il terzo lo calcolo io.</p>
    <form id="fco" novalidate>
      <label class="campo" data-g="km"><span>Distanza (km)</span><input type="number" name="km" inputmode="decimal" step="any" min="0" value="${e.km ?? ""}" placeholder="es. 5,2"></label>
      <div class="campo" data-g="tempo"><span>Tempo</span><div class="tempo-riga">${nm("th", t >= 3600 ? Math.floor(t / 3600) : "", "ore", 'max="48"')}<b>:</b>${nm("tm", t ? Math.floor((t % 3600) / 60) : "", "min", 'max="59"')}<b>:</b>${nm("ts", t ? t % 60 : "", "sec", 'max="59"')}</div></div>
      <div class="campo" data-g="passo"><span>Passo medio (min/km)</span><div class="tempo-riga passo">${nm("pm", pa ? Math.floor(pa / 60) : "", "min", 'max="30"')}<b>:</b>${nm("ps", pa ? pa % 60 : "", "sec", 'max="59"')}<span class="muted">/km</span></div></div>
      <div class="anteprima-forza" id="co-ant"></div>
      <label class="campo"><span>📍 Luogo</span><input type="text" name="luogo" list="luoghi-corsa" value="${esc(luogo0)}" autocomplete="off" placeholder="Es. Cus Camerino, lungomare…"></label>
      <datalist id="luoghi-corsa">${luoghi.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
      ${luoghi.length ? `<div class="pronti" id="co-luoghi" style="margin:-4px 0 12px">${luoghi.slice(0, 8).map((n) => `<button type="button" class="chip ${n.toLowerCase() === luogo0.toLowerCase() ? "on" : ""}" data-l="${esc(n)}">📍 ${esc(n)}</button>`).join("")}</div>` : ""}
      <label class="campo"><span>Data</span><input type="date" name="data" value="${esc(voce?.data || oggiIso())}"></label>
      <label class="campo"><span>Note <i class="muted">(facoltativo)</i></span><input type="text" name="commento" value="${esc(voce?.commento || "")}" placeholder="Es. ripetute, gara, con amici…"></label>
      <button class="btn block">Salva</button>
      ${voce ? `<button type="button" class="btn danger block" id="co-del" style="margin-top:8px">🗑️ Elimina</button>` : ""}</form>`);
  const f = $("#fco", v);
  const n = (k) => (f[k].value === "" ? 0 : +f[k].value);
  const leggi = { km: () => (f.km.value === "" ? null : +f.km.value) || null, tempo: () => n("th") * 3600 + n("tm") * 60 + n("ts") || null, passo: () => n("pm") * 60 + n("ps") || null };
  const scrivi = {
    km: (x) => (f.km.value = Math.round(x * 100) / 100),
    tempo: (x) => { x = Math.round(x); f.th.value = x >= 3600 ? Math.floor(x / 3600) : ""; f.tm.value = Math.floor((x % 3600) / 60); f.ts.value = x % 60; },
    passo: (x) => { x = Math.round(x); f.pm.value = Math.floor(x / 60); f.ps.value = x % 60; },
  };
  let ordine = [];
  const calcola = () => {
    $$("[data-g]", v).forEach((g) => g.classList.remove("auto"));
    // tengo ferma la distanza quando possibile: si ricalcola il passo, oppure il tempo se hai cambiato il passo
    const L = ordine[0], km = leggi.km(), te = leggi.tempo(), pa = leggi.passo();
    const c = L === "passo" ? (km ? "tempo" : "km") : L === "km" ? (te ? "passo" : "tempo") : L === "tempo" ? (km ? "passo" : "km") : null;
    const servono = { passo: km && te, tempo: km && pa, km: te && pa };
    if (c && servono[c]) {
      if (c === "passo") scrivi.passo(te / km); else if (c === "tempo") scrivi.tempo(km * pa); else scrivi.km(te / pa);
      $(`[data-g=${c}]`, v).classList.add("auto");
    }
    const kmF = leggi.km(), teF = leggi.tempo(), fo = indiceForma(kmF, teF);
    $("#co-ant", v).innerHTML = kmF && teF ? `🏃 <b>${kmT(kmF)} km</b> in <b>${tempoTesto(teF)}</b> · passo <b>${passoTesto(teF / kmF)} /km</b> · ${(kmF / (teF / 3600)).toLocaleString("it-IT", { maximumFractionDigits: 1 })} km/h
      <br>💪 Indice di forma <b>${formaTesto(fo)}</b> <span class="muted">(≈ 10 km in ${tempoTesto(tempoEquivalente(fo))})</span>` : "";
  };
  $$("[data-g]", v).forEach((g) => g.addEventListener("input", () => { ordine = [g.dataset.g, ...ordine.filter((x) => x !== g.dataset.g)]; calcola(); }));
  calcola();
  $("#co-luoghi", v) && ($("#co-luoghi", v).onclick = (ev) => { const b = ev.target.closest("[data-l]"); if (!b) return; f.luogo.value = b.dataset.l; $$("#co-luoghi .chip", v).forEach((x) => x.classList.toggle("on", x === b)); });
  f.luogo.oninput = () => $$("#co-luoghi .chip", v).forEach((x) => x.classList.toggle("on", x.dataset.l.toLowerCase() === f.luogo.value.trim().toLowerCase()));
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const km = leggi.km(), te = leggi.tempo();
    if (!km || !te) { toast("Scrivi due valori tra distanza, tempo e passo"); return; }
    const scritto = f.luogo.value.trim(), luogo = luoghi.find((x) => x.toLowerCase() === scritto.toLowerCase()) || scritto;   // stesso luogo, stessa scritta
    const dati = { tipo: "corsa", titolo: "Corsa", data: f.data.value || oggiIso(), commento: f.commento.value.trim(), extra: { km, secondi: te, luogo } };
    try {
      const prima = (await api("/api/diario?tipo=corsa")).filter((x) => x.id !== voce?.id);
      const x = await api(voce ? `/api/diario/${voce.id}` : "/api/diario", { method: voce ? "PUT" : "POST", json: voce ? { ...voce, ...dati } : dati });
      const rec = prima.length && formaDi(x) > Math.max(...prima.map(formaDi));
      v.chiudi(); toast(rec ? `🏆 Miglior prestazione di sempre: indice ${formaTesto(formaDi(x))}!` : `🏃 Salvata: ${kmT(x.extra.km)} km a ${passoTesto(x.extra.passo)} /km · forma ${formaTesto(formaDi(x))}`, 3500); if (dopo) dopo();
    } catch (err) { toast("⚠️ " + err.message); }
  };
  $("#co-del", v) && ($("#co-del", v).onclick = async () => {
    if (!(await conferma("Eliminare questa corsa?"))) return;
    await api(`/api/diario/${voce.id}`, { method: "DELETE" }); v.chiudi(); toast("🗑️ Eliminata"); if (dopo) dopo();
  });
}

memo.set("strava", null); memo.set("cibi", null);   // pulizia di funzioni tolte

function aggiornaCorpo(prof, pAtt, dopo, voce = null) {
  const e = voce?.extra || {};
  const v = foglio(`<h3>${voce ? "Modifica misurazione" : "Nuova misurazione"} ${xBtn}</h3><form id="fc">
    <div class="riga"><label class="campo"><span>Peso (kg)</span><input type="number" name="peso" inputmode="decimal" step="0.1" min="20" max="400" value="${e.peso ?? ""}" placeholder="${pAtt ? kgCorto(pAtt.extra.peso) : "es. 72,5"}"></label>
      <label class="campo"><span>Data</span><input type="date" name="data" value="${esc(voce?.data || oggiIso())}"></label></div>
    <div class="riga"><label class="campo"><span>Girovita (cm) <i class="muted">facoltativo</i></span><input type="number" name="vita" inputmode="decimal" step="0.5" min="40" max="250" value="${e.vita ?? ""}" placeholder="es. 84"></label>
      <label class="campo"><span>Massa grassa (%) <i class="muted">facoltativo</i></span><input type="number" name="grasso" inputmode="decimal" step="0.1" min="2" max="70" value="${e.grasso ?? ""}" placeholder="es. 18"></label></div>
    ${voce ? "" : `<label class="campo"><span>Altezza (cm)</span><input type="number" name="altezza" inputmode="numeric" min="100" max="230" value="${esc(prof.altezza || "")}" placeholder="es. 178"></label>`}
    <p class="small muted" style="margin:-4px 4px 12px">Il girovita si misura all'altezza dell'ombelico, la mattina. La massa grassa la trovi sulle bilance smart.</p>
    <button class="btn block">Salva</button>
    ${voce ? `<button type="button" class="btn danger block" id="del-mis" style="margin-top:8px">Elimina</button>` : ""}</form>`);
  setTimeout(() => $("[name=peso]", v).focus(), 80);
  $("#fc", v).onsubmit = async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(ev.target));
    const extra = {}; ["peso", "vita", "grasso"].forEach((k) => { if (d[k]) extra[k] = +d[k]; });
    try {
      if (Object.keys(extra).length) await api(voce ? `/api/diario/${voce.id}` : "/api/diario", { method: voce ? "PUT" : "POST", json: { ...(voce || {}), tipo: "peso", titolo: "Peso", data: d.data || oggiIso(), extra } });
      else if (voce) { toast("Inserisci almeno una misura"); return; }
      if (d.altezza && d.altezza !== String(prof.altezza || "")) await api("/api/profilo", { method: "PUT", json: { ...prof, altezza: d.altezza } });
      v.chiudi(); toast("Salvato"); if (dopo) dopo();
    } catch (err) { toast("⚠️ " + err.message); }
  };
  $("#del-mis", v) && ($("#del-mis", v).onclick = async () => {
    if (!(await conferma("Eliminare questa misurazione?"))) return;
    await api(`/api/diario/${voce.id}`, { method: "DELETE" }); v.chiudi(); if (dopo) dopo();
  });
}

/* ================================================================== DIARIO: film, libri, serie, compleanni */
const TIPI_D = {
  film: { ico: "🎬", nome: "Film", plurale: "Film visti", verbo: "visto il", vuoto: "Scrivi in chat: “stasera ho visto After”" },
  libro: { ico: "📚", nome: "Libri", plurale: "Libri letti", verbo: "letto il", vuoto: "Scrivi in chat: “ho letto Il nome della rosa”" },
  serie: { ico: "📺", nome: "Serie TV", plurale: "Serie viste", verbo: "vista il", vuoto: "Scrivi in chat: “ho finito la serie Stranger Things”" },
  compleanno: { ico: "🎂", nome: "Compleanni", plurale: "Compleanni", verbo: "", vuoto: "Scrivi in chat: “il 6 agosto è il compleanno di Marco Rossi”" },
  esame: { ico: "🎓", nome: "Esami", plurale: "Esami superati", verbo: "", vuoto: "Scrivi in chat: “ho passato l'esame di Analisi 1 con 28”" },
  acquisto: { ico: "💶", nome: "Acquisti", plurale: "Acquisti", verbo: "", vuoto: "Scrivi in chat: “ho comprato una maglia a 40 euro” e poi “ho venduto la maglia a 50 euro”" },
};
const CATEGORIE_ACQ = { vestiti: "👕 Vestiti", veicoli: "🚗 Veicoli", tecnologia: "📱 Tecnologia", casa: "🛋️ Casa", collezionismo: "🃏 Collezionismo", altro: "📦 Altro" };
const euro = (n) => (n == null ? "—" : n.toLocaleString("it-IT", { style: "currency", currency: "EUR", minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }));
const segno = (n) => (n > 0 ? "+" : "") + euro(n);
const votoTesto = (e) => { const c = esameCalcolato(e); return c.lode ? "30 e lode" : votoBreve(c.voto); };
function bilancio(lista) {
  const b = { speso: 0, incassato: 0, spesoRiv: 0, incassatoRiv: 0, nRiv: 0, magazzino: 0, nMag: 0 };
  for (const x of lista) {
    const e = x.extra || {}, p = e.prezzo || 0;
    b.speso += p;
    if (e.vendita != null) { b.incassato += e.vendita; if (e.prezzo != null) { b.spesoRiv += p; b.incassatoRiv += e.vendita; b.nRiv++; } }
    else { b.magazzino += p; b.nMag++; }
  }
  b.saldo = b.incassato - b.speso; b.guadagno = b.incassatoRiv - b.spesoRiv;
  return b;
}
/* Un esame può essere classico (un voto), diviso in moduli (es. 12 CFU = 2 moduli da 6), e ogni modulo può essere
   diviso in parti (es. 6 CFU = 3 parti da 2). Voto vuoto = ancora da fare.
   Il voto finale è la media pesata sui crediti e l'esame entra in media e nei crediti SOLO quando è finito tutto. */
function esameCalcolato(e) {
  e = e || {};
  if (e.esito) {
    const fatto = e.esito === "idoneo";
    return { voto: null, cfu: e.cfu || 0, cfuFatti: fatto ? e.cfu || 0 : 0, completo: fatto, fatti: fatto ? 1 : 0, totali: 1, lode: false, moduli: null, idoneita: true, esito: e.esito, daFare: e.esito === "da fare" };
  }
  if (e.moduli && e.moduli.length) {
    const moduli = e.moduli.map((m) => {
      if (!m.parti?.length) return { ...m, cfu: m.cfu || 6 };
      const cfu = m.parti.reduce((t, q) => t + (q.cfu || 2), 0), finito = m.parti.every((q) => q.voto);
      return { ...m, cfu, voto: finito ? m.parti.reduce((t, q) => t + q.voto * (q.cfu || 2), 0) / cfu : null, lode: finito && m.parti.every((q) => q.lode) };
    });
    const foglie = moduli.flatMap((m) => (m.parti?.length ? m.parti.map((q) => ({ ...q, cfu: q.cfu || 2 })) : [m]));
    const cfu = moduli.reduce((t, m) => t + m.cfu, 0), fatte = foglie.filter((q) => q.voto), completo = fatte.length === foglie.length;
    return { voto: completo ? moduli.reduce((t, m) => t + m.voto * m.cfu, 0) / cfu : null, cfu, cfuFatti: fatte.reduce((t, q) => t + q.cfu, 0), completo,
      fatti: fatte.length, totali: foglie.length, lode: completo && foglie.every((q) => q.lode), moduli, foglie, daFare: !fatte.length };
  }
  const cfu = e.cfu || 6;
  return { voto: e.voto || null, cfu, cfuFatti: e.voto ? cfu : 0, completo: !!e.voto, fatti: e.voto ? 1 : 0, totali: 1, lode: !!e.lode && !!e.voto, moduli: null, daFare: !e.voto };
}
/* la prossima data utile di un esame non finito: la sua, o quella del primo modulo / parte ancora da fare */
function prossimoAppello(x) {
  const c = esameCalcolato(x.extra), oggi = oggiIso();
  if (c.completo || (c.idoneita && !c.daFare)) return null;
  const date = [...(c.foglie || []).filter((q) => !q.voto).map((q) => q.data), x.data].filter((d) => d && d >= oggi).sort();
  return date[0] || null;
}
const votoBreve = (v) => (v == null ? "⏳" : Number.isInteger(v) ? String(v) : dec(v, 1));
function statEsami(lista) {
  const tutti = lista.map((x) => esameCalcolato(x.extra)), v = tutti.filter((e) => e.completo && !e.idoneita);
  const idonei = tutti.filter((e) => e.idoneita && e.completo);
  const cfu = v.reduce((a, e) => a + e.cfu, 0) + idonei.reduce((a, e) => a + e.cfu, 0);
  const cfuVoto = v.reduce((a, e) => a + e.cfu, 0);
  const media = v.length ? v.reduce((a, e) => a + e.voto, 0) / v.length : null;
  const ponderata = cfuVoto ? v.reduce((a, e) => a + e.voto * e.cfu, 0) / cfuVoto : null;
  const aperti = tutti.filter((e) => !e.completo && !(e.idoneita && e.esito === "non idoneo"));
  return { n: v.length, idonei: idonei.length, inCorso: aperti.filter((e) => !e.daFare).length, daFare: aperti.filter((e) => e.daFare).length,
    cfuDaFare: aperti.reduce((a, e) => a + e.cfu, 0), nonIdonei: tutti.filter((e) => e.esito === "non idoneo").length,
    media, ponderata, cfu, base: ponderata ? (ponderata * 110) / 30 : null, lodi: v.filter((e) => e.lode).length };
}
const dec = (n, c = 2) => (n == null ? "—" : n.toLocaleString("it-IT", { minimumFractionDigits: c, maximumFractionDigits: c }));
const stelle = (v) => (v ? "★".repeat(v) + "☆".repeat(5 - v) : "");
function prossimoComp(x) {
  const o = new Date(oggiIso() + "T00:00");
  let d = new Date(o.getFullYear(), x.mese - 1, x.giorno);
  if (d < o) d = new Date(o.getFullYear() + 1, x.mese - 1, x.giorno);
  return d;
}
function infoComp(x) {
  const d = prossimoComp(x), g = Math.round((d - new Date(oggiIso() + "T00:00")) / 86400000);
  const anni = x.anno ? d.getFullYear() - x.anno : null;
  const quando = g === 0 ? "🎉 Oggi!" : g === 1 ? "Domani" : `Tra ${g} giorni`;
  return { d, g, anni, quando, testo: `${x.giorno} ${MESI_L[x.mese - 1]}${anni ? ` · compie ${anni} anni` : ""}` };
}
function htmlVoceDiario(x) {
  if (x.tipo === "compleanno") {
    const i = infoComp(x);
    return `<div class="voce" data-dv="${x.id}"><div class="datebox" style="--c:#ec4899"><div class="m">${MESI[x.mese - 1]}</div><div class="g">${x.giorno}</div></div>
      <div class="corpo"><div class="tit">🎂 ${esc(x.titolo)}</div><div class="sub">${esc(i.testo)}</div>
      <div style="margin-top:4px"><span class="tag ${i.g <= 1 ? "danger" : i.g <= 14 ? "warn" : ""}">${i.quando}</span></div></div><div class="dx">›</div></div>`;
  }
  if (x.tipo === "esame") {
    const c = esameCalcolato(x.extra);
    if (c.idoneita) return `<div class="voce" data-dv="${x.id}"><div class="voto-esame ${c.completo ? "idoneo" : "non-idoneo"}">${c.completo ? "✓" : "✗"}</div>
      <div class="corpo"><div class="tit">${esc(x.titolo)}</div><div class="sub">${[c.completo ? "Idoneo" : "Non idoneo", c.cfu ? `${c.cfu} CFU` : "", x.data ? dataIt(x.data) : ""].filter(Boolean).join(" · ")}</div>
      ${x.commento ? `<div class="commento">“${esc(x.commento)}”</div>` : ""}</div><div class="dx">›</div></div>`;
    const dettaglio = c.moduli ? c.moduli.map((m) => `<span class="mod ${m.voto ? "ok" : ""}">${esc(m.nome)}: <b>${m.voto ? (m.lode ? "30L" : votoBreve(m.voto)) : "—"}</b> <i>${m.cfu} CFU${m.parti?.length ? ` · ${m.parti.length} parti` : ""}</i></span>`).join("") : "";
    return `<div class="voce" data-dv="${x.id}"><div class="voto-esame ${c.lode ? "lode" : ""} ${c.completo ? "" : "attesa"}">${votoBreve(c.voto)}${c.lode ? "<small>L</small>" : ""}</div>
      <div class="corpo"><div class="tit">${esc(x.titolo)}</div><div class="sub">${[`${c.cfu} CFU`, c.moduli ? (c.completo ? `${c.moduli.length} moduli` : `in corso: ${c.cfuFatti} di ${c.cfu} CFU`) : "", x.data ? dataIt(x.data) : ""].filter(Boolean).join(" · ")}</div>
      ${dettaglio ? `<div class="moduli-riga">${dettaglio}</div>` : ""}
      ${x.commento ? `<div class="commento">“${esc(x.commento)}”</div>` : ""}</div><div class="dx">›</div></div>`;
  }
  if (x.tipo === "acquisto") {
    const e = x.extra || {}, venduto = e.vendita != null, diff = venduto && e.prezzo != null ? e.vendita - e.prezzo : null;
    return `<div class="voce" data-dv="${x.id}"><div class="thumb poster" style="--c:${venduto ? "#22c55e" : "#a855f7"}">${(CATEGORIE_ACQ[e.categoria] || "📦").split(" ")[0]}</div>
      <div class="corpo"><div class="tit">${esc(x.titolo)}</div>
      <div class="sub">🛒 Pagato <b>${euro(e.prezzo)}</b>${x.data ? " il " + dataIt(x.data) : ""}</div>
      ${venduto ? `<div class="sub">💰 Venduto <b>${euro(e.vendita)}</b>${e.data_vendita ? " il " + dataIt(e.data_vendita) : ""}</div>` : `<div class="sub muted">Non ancora venduto</div>`}</div>
      ${diff != null ? `<div class="delta ${diff >= 0 ? "su" : "giu"}">${segno(diff)}</div>` : `<div class="dx">›</div>`}</div>`;
  }
  const t = TIPI_D[x.tipo], cop = x.extra?.copertina;
  return `<div class="voce" data-dv="${x.id}"><div class="thumb poster ${cop ? "con-cop" : ""}" style="--c:${COLORI[(x.titolo.charCodeAt(0) || 0) % COLORI.length]}">${cop
      ? `<img loading="lazy" src="${esc(cop)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.classList.remove('con-cop');this.replaceWith('${t.ico}')">` : t.ico}</div>
    <div class="corpo"><div class="tit">${esc(x.titolo)}</div>
    <div class="sub">${[x.autore ? esc(x.autore) : "", x.stato === "in corso" ? "📖 in corso" : "", x.data ? dataIt(x.data) : ""].filter(Boolean).join(" · ")}</div>
    ${x.voto ? `<div class="stelle">${stelle(x.voto)}</div>` : ""}
    ${x.commento ? `<div class="commento">“${esc(x.commento)}”</div>` : ""}</div><div class="dx">›</div></div>`;
}

/* Menu principale del Diario: un riquadro per sezione, con un'anteprima di cosa c'è dentro */
const ICO_D = { film: "film", libro: "libro", serie: "serie", compleanno: "torta", esame: "laurea", acquisto: "euro" };
/* stati di film, libri e serie: "" = visto / letto */
const STATI_C = {
  film: [["", "Visti"], ["in corso", "Sto guardando"], ["da vedere", "Da vedere"]],
  serie: [["", "Viste"], ["in corso", "Sto guardando"], ["da vedere", "Da vedere"]],
  libro: [["", "Letti"], ["in corso", "Sto leggendo"], ["da leggere", "Da leggere"]],
};
const STATO_UNO = { film: { "": "Visto", "in corso": "Lo sto guardando", "da vedere": "Da vedere" }, serie: { "": "Vista", "in corso": "La sto guardando", "da vedere": "Da vedere" }, libro: { "": "Letto", "in corso": "Lo sto leggendo", "da leggere": "Da leggere" } };
/* dove sei arrivato con un film o una serie: "Stagione 2 · Puntata 5 · al minuto 23" */
const testoMinuto = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`);
function testoPunto(x, corto) {
  const p = x.extra?.punto; if (!p || x.stato !== "in corso") return "";
  const pezzi = x.tipo === "serie" ? [p.stagione != null ? (corto ? `S${p.stagione}` : `Stagione ${p.stagione}`) : "", p.episodio != null ? (corto ? `E${p.episodio}` : `Puntata ${p.episodio}`) : ""] : [];
  if (p.minuto) pezzi.push(corto ? testoMinuto(p.minuto) : `al minuto ${testoMinuto(p.minuto)}`);
  return pezzi.filter(Boolean).join(corto ? " · " : " · ");
}
/* "1:12" o "72" → 72 minuti */
const leggiMinuto = (t) => { t = String(t || "").trim(); if (!t) return null; const m = t.match(/^(\d{1,2})[:.,h ]\s*(\d{1,2})/); const n = m ? +m[1] * 60 + +m[2] : parseInt(t, 10); return Number.isFinite(n) ? Math.max(0, Math.min(600, n)) : null; };
const coloreTitolo = (t) => COLORI[[...(t || "x")].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORI.length];
/* copertina: l'immagine se c'è, altrimenti una locandina tipografica col titolo */
const htmlCopertina = (x, cls = "") => {
  const cop = x.extra?.copertina, ico = svg(ICO_D[x.tipo]);
  return `<span class="thumb poster ${cop ? "con-cop" : "tipo"} ${cls}" style="--c:${coloreTitolo(x.titolo)}">${cop
    ? `<img loading="lazy" src="${esc(cop)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.classList.replace('con-cop','tipo');this.remove()">` : ""}
    <span class="pt-tit">${esc(x.titolo)}</span>${x.autore ? `<span class="pt-aut">${esc(x.autore)}</span>` : ""}<span class="pt-ico">${ico}</span></span>`;
};
async function vistaDiarioMenu() {
  const tutte = await api("/api/diario");
  const di = (t) => tutte.filter((x) => x.tipo === t).sort((a, b) => (b.data || "").localeCompare(a.data || "") || b.id - a.id);
  const comp = di("compleanno").map((x) => ({ x, i: infoComp(x) })).sort((a, b) => a.i.g - b.i.g)[0];
  const st = statEsami(di("esame")), bil = bilancio(di("acquisto"));
  const anno = String(new Date().getFullYear());
  const fatti = (t) => di(t).filter((x) => !x.stato), nAnno = (t) => fatti(t).filter((x) => (x.data || "").startsWith(anno)).length;
  const nomi = { film: "Film", libro: "Libri", serie: "Serie TV" }, verbi = { film: "visti", libro: "letti", serie: "viste" };
  const tile = (t) => {
    const l = fatti(t), conCop = l.filter((x) => x.extra?.copertina).slice(0, 3), primo = l[0];
    return `<a class="cu-tile" href="#/diario/${t}" aria-label="${nomi[t]}: ${nAnno(t)} ${verbi[t]} nel ${anno}">
      <span class="cu-pila">${conCop.length ? conCop.map((x, k) => `<span class="cu-c c${k}"><img src="${esc(x.extra.copertina)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></span>`).join("")
        : primo ? `<span class="cu-c c0">${htmlCopertina(primo)}</span>` : `<span class="cu-vuoto">${svg(ICO_D[t])}</span>`}</span>
      <span class="cu-testo"><small>${nomi[t]}</small><b>${nAnno(t)}</b><i>${verbi[t]} nel ${anno}</i></span></a>`;
  };
  // cosa hai in corso o in lista: un tocco e ci arrivi
  const ora = [
    ...di("libro").filter((x) => x.stato === "in corso").slice(0, 2).map((x) => [x, "Stai leggendo"]),
    ...di("serie").filter((x) => x.stato === "in corso").slice(0, 2).map((x) => [x, "Stai guardando"]),
    ...di("film").filter((x) => x.stato === "in corso").slice(0, 2).map((x) => [x, "Film a metà"]),
  ];
  const lista = { film: di("film").filter((x) => x.stato === "da vedere").length, serie: di("serie").filter((x) => x.stato === "da vedere").length, libro: di("libro").filter((x) => x.stato === "da leggere").length };
  const sotto = {
    compleanno: comp ? `${comp.x.titolo} · ${comp.i.quando.replace("🎉 ", "").toLowerCase()}` : "Non dimenticarne nessuno",
    esame: st.n ? `Media ${dec(st.ponderata ?? st.media, 2)} · ${st.cfu} CFU${st.daFare + st.inCorso ? ` · ${st.daFare + st.inCorso} da fare` : ""}` : st.daFare ? `${st.daFare} da fare` : "Voti, crediti e prossimi esami",
    acquisto: di("acquisto").length ? `Bilancio ${segno(Math.round(bil.saldo))}` : "Spese e rivendite",
  };
  const daFare = ordinaDaFare(di("dafare")), nFatte = di("dafare").length - daFare.length;
  app.innerHTML = `<div class="top"><h1>Diario<small>Quello che vuoi fare, vedi, leggi e studi</small></h1></div>
    <section class="df-card" id="df" aria-label="Cose da fare">
      <div class="df-card-testa"><h2>Cose da fare</h2><a href="#/diario/dafare">${daFare.length > 4 ? `Tutte e ${daFare.length}` : nFatte ? "Vedi anche le fatte" : "Apri"}</a></div>
      ${daFare.length ? `<div class="df-lista">${daFare.slice(0, 4).map(htmlVoceDaFare).join("")}</div>` : ""}
      <form class="df-agg"><input type="text" id="df-nuovo" placeholder="${daFare.length ? "Aggiungi un'altra cosa…" : "Cosa vuoi fare? Es. Un viaggio a Lisbona"}" autocomplete="off" enterkeyhint="done" aria-label="Nuova cosa da fare"><button class="btn" aria-label="Aggiungi">${svg("piu")}</button></form>
    </section>
    <div class="sezione"><h2>Film, libri e serie</h2></div>
    <div class="cultura">${["film", "libro", "serie"].map(tile).join("")}</div>
    ${ora.length || lista.film + lista.serie + lista.libro ? `<div class="cu-ora">
      ${ora.map(([x, et]) => `<a class="cu-in-corso" href="#/diario/${x.tipo}/in corso">${htmlCopertina(x, "mini")}<span><small>${et}</small><b>${esc(x.titolo)}</b>${testoPunto(x, true) ? `<em class="cu-punto">${testoPunto(x, true)}</em>` : ""}</span></a>`).join("")}
      ${Object.entries(lista).filter(([, n]) => n).map(([t, n]) => `<a class="chip" href="#/diario/${t}/${t === "libro" ? "da leggere" : "da vedere"}">${n} ${t === "libro" ? (n === 1 ? "libro da leggere" : "libri da leggere") : t === "film" ? `film da vedere` : `seri${n === 1 ? "e" : "e"} da vedere`}</a>`).join("")}</div>` : ""}
    <div class="sezione"><h2>Studio e vita</h2></div>
    <div class="lista dm-lista diario-menu">${["esame", "compleanno", "acquisto"].map((k) => `<a class="voce dm-tile" href="#/diario/${k}"><div class="thumb">${svg(ICO_D[k])}</div>
      <div class="corpo"><div class="tit">${TIPI_D[k].nome}</div><div class="sub">${esc(sotto[k])}</div></div><span class="dm-n">${di(k).length}</span><div class="dx">›</div></a>`).join("")}
      ${await htmlStudioVita()}</div>`;
  collegaDaFare($("#df"), di("dafare"), async (o) => { await vistaDiarioMenu(); if (o?.fuoco) $("#df-nuovo").focus(); });
}

/* ------------------------------------------------------------------ COSE DA FARE: i tuoi progetti e le cose che vuoi fare */
const ordinaDaFare = (l) => l.filter((x) => x.stato !== "fatto").sort((a, b) => (a.data || "9999").localeCompare(b.data || "9999") || a.id - b.id);
function entroTesto(d) {
  const g = giorniA(d);
  return g < 0 ? ["scaduta", `doveva essere entro il ${dataIt(d).replace(/ \d{4}$/, "")}`] : g === 0 ? ["vicina", "entro oggi"] : g === 1 ? ["vicina", "entro domani"]
    : g <= 7 ? ["vicina", `entro ${GIORNI[new Date(d + "T00:00").getDay()]}`] : ["", `entro il ${dataIt(d).replace(new RegExp(` ${new Date().getFullYear()}$`), "")}`];
}
const htmlVoceDaFare = (x) => {
  const e = x.data && x.stato !== "fatto" ? entroTesto(x.data) : null;
  return `<div class="df-voce ${x.stato === "fatto" ? "fatta" : ""}" data-df="${x.id}">
    <button type="button" class="df-spunta" data-spunta="${x.id}" aria-label="${x.stato === "fatto" ? `Rimetti da fare: ${esc(x.titolo)}` : `Fatto: ${esc(x.titolo)}`}">${svg("spunta")}</button>
    <button type="button" class="df-corpo"><b>${esc(x.titolo)}</b>${e || x.commento ? `<span>${e ? `<em class="${e[0]}">${e[1]}</em>` : ""}${e && x.commento ? " · " : ""}${x.commento ? esc(x.commento) : ""}</span>` : ""}</button></div>`;
};
/* aggiunta veloce, spunta e modifica: uguali in Diario e nella pagina Cose da fare */
function collegaDaFare(el, lista, dopo) {
  const f = $(".df-agg", el);
  f && (f.onsubmit = async (ev) => {
    ev.preventDefault();
    const i = $("input", f), t = i.value.trim(); if (!t) { i.focus(); return; }
    await api("/api/diario", { method: "POST", json: { tipo: "dafare", titolo: t, data: null, stato: "" } });
    toast("Aggiunta alle cose da fare"); dopo({ fuoco: true });
  });
  el.addEventListener("click", async (ev) => {
    const sp = ev.target.closest("[data-spunta]");
    if (sp) {
      const x = lista.find((y) => y.id === +sp.dataset.spunta), fatta = x.stato !== "fatto";
      sp.closest(".df-voce").classList.toggle("fatta", fatta); navigator.vibrate?.(10);
      await api(`/api/diario/${x.id}`, { method: "PUT", json: { ...x, stato: fatta ? "fatto" : "", extra: { ...(x.extra || {}), fatta_il: fatta ? oggiIso() : null } } });
      if (fatta) toast("Fatto! Bravo"); setTimeout(dopo, fatta ? 450 : 0); return;
    }
    const v = ev.target.closest(".df-corpo"); if (v) schedaDaFare(lista.find((y) => y.id === +v.closest("[data-df]").dataset.df), dopo);
  });
}
function schedaDaFare(x, dopo) {
  const v = foglio(`<h3>${x.id ? "Cosa da fare" : "Nuova cosa da fare"} ${xBtn}</h3><form id="fdf">
    <label class="campo"><span>Cosa vuoi fare</span><input type="text" name="titolo" value="${esc(x.titolo || "")}" required placeholder="Es. Imparare lo spagnolo" autocomplete="off"></label>
    <label class="campo"><span>Entro quando <i class="muted">(facoltativo)</i></span><input type="date" name="data" value="${esc(x.data || "")}"></label>
    <div class="pronti df-quando">${[["Questa settimana", 6 - ((new Date().getDay() + 6) % 7)], ["Questo mese", null], ["Tra 3 mesi", 91]].map(([n, gg]) => `<button type="button" class="chip" data-gg="${gg ?? "mese"}">${n}</button>`).join("")}</div>
    <label class="campo"><span>Note <i class="muted">(facoltativo)</i></span><textarea name="commento" placeholder="Perché ti va, da dove iniziare, chi coinvolgere…">${esc(x.commento || "")}</textarea></label>
    <button class="btn block">Salva</button>
    ${x.id ? `<button type="button" class="btn sec block" id="df-stato" style="margin-top:8px">${x.stato === "fatto" ? "Rimetti da fare" : "Segna come fatta"}</button>
      <button type="button" class="btn danger block" id="df-del" style="margin-top:8px">Elimina</button>` : ""}</form>`);
  const f = $("#fdf", v);
  $(".df-quando", v).onclick = (e) => {
    const b = e.target.closest("[data-gg]"); if (!b) return;
    const o = new Date(); f.data.value = b.dataset.gg === "mese" ? isoLocale(new Date(o.getFullYear(), o.getMonth() + 1, 0)) : piuGiorni(oggiIso(), +b.dataset.gg);
  };
  const salva = async (extra = {}) => {
    const dati = { ...x, tipo: "dafare", titolo: f.titolo.value.trim(), data: f.data.value || null, commento: f.commento.value.trim(), stato: x.stato || "", ...extra };
    if (!dati.titolo) { toast("Scrivi cosa vuoi fare"); return; }
    await api(x.id ? `/api/diario/${x.id}` : "/api/diario", { method: x.id ? "PUT" : "POST", json: dati }); v.chiudi(); toast("Salvato"); dopo();
  };
  f.onsubmit = (e) => { e.preventDefault(); salva(); };
  $("#df-stato", v) && ($("#df-stato", v).onclick = () => salva({ stato: x.stato === "fatto" ? "" : "fatto" }));
  $("#df-del", v) && ($("#df-del", v).onclick = async () => {
    if (!(await conferma(`Eliminare “${x.titolo}”?`, "Elimina", "La togli dalle cose da fare."))) return;
    await api(`/api/diario/${x.id}`, { method: "DELETE" }); v.chiudi(); toast("Eliminata"); dopo();
  });
}
async function vistaDaFare(opz = {}) {
  const tutte = await api("/api/diario?tipo=dafare"), aperte = ordinaDaFare(tutte);
  const fatte = tutte.filter((x) => x.stato === "fatto").sort((a, b) => (b.extra?.fatta_il || "").localeCompare(a.extra?.fatta_il || "") || b.id - a.id);
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/diario" aria-label="Diario">‹</a><h1>Cose da fare<small>${aperte.length ? `${aperte.length} da fare${fatte.length ? ` · ${fatte.length} fatt${fatte.length === 1 ? "a" : "e"}` : ""}` : "Le cose che vuoi fare, prima o poi"}</small></h1></div>
    <div id="df">
      <form class="df-agg"><input type="text" id="df-nuovo" placeholder="Cosa vuoi fare? Es. Rinnovare il passaporto" autocomplete="off" enterkeyhint="done" aria-label="Nuova cosa da fare"><button class="btn" aria-label="Aggiungi">${svg("piu")}</button></form>
      ${aperte.length ? `<div class="df-lista">${aperte.map(htmlVoceDaFare).join("")}</div>`
        : `<div class="vuoto-mini df-vuoto">${fatte.length ? "Hai fatto tutto. Scrivi qui sopra la prossima idea." : "Scrivi qui sopra un progetto, un'idea, un viaggio, un corso: quando l'hai fatto, toccane il cerchio."}</div>`}
      ${fatte.length ? `<details class="df-fatte"><summary>Fatte <span>${fatte.length}</span></summary><div class="df-lista">${fatte.map(htmlVoceDaFare).join("")}</div></details>` : ""}
    </div>`;
  collegaDaFare($("#df"), tutte, (o) => vistaDaFare(o || {}));
  if (opz.fuoco) $("#df-nuovo").focus();
}

/* ------------------------------------------------------------------ FILM, LIBRI, SERIE: una galleria di copertine */
async function vistaCultura(tipo, statoScelto) {
  const tutte = (await api(`/api/diario?tipo=${tipo}`)).sort((a, b) => (b.data || "").localeCompare(a.data || "") || b.id - a.id);
  const stati = STATI_C[tipo], t = TIPI_D[tipo];
  const stato = stati.some(([k]) => k === statoScelto) ? statoScelto : "";
  const conta = (k) => tutte.filter((x) => (x.stato || "") === k).length;
  const lista = tutte.filter((x) => (x.stato || "") === stato);
  const anno = String(new Date().getFullYear()), voti = lista.filter((x) => x.voto).map((x) => x.voto);
  const vuoti = {
    "": `Ancora niente qui. Tocca <b>＋</b> quando hai finito ${tipo === "libro" ? "un libro" : tipo === "film" ? "un film" : "una serie"}, oppure scrivilo in chat.`,
    "da vedere": `La tua lista è vuota. Hai sentito parlare di ${tipo === "film" ? "un film" : "una serie"} che vuoi vedere? Tocca <b>＋</b> e segnalo qui.`,
    "da leggere": "La tua lista è vuota. Tocca <b>＋</b> per segnare un libro che vuoi leggere.",
    "in corso": tipo === "libro" ? "Nessun libro in lettura. Quando ne inizi uno, segnalo qui." : tipo === "film" ? "Nessun film lasciato a metà. Se ne interrompi uno, segna qui il minuto." : "Nessuna serie in corso.",
  };
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/diario" aria-label="Diario">‹</a><h1>${t.nome}<small>${tutte.length ? `${conta("")} ${STATI_C[tipo][0][1].toLowerCase()}` : "Ancora vuoto"}</small></h1></div>
    <div class="segmento cu-stati" role="tablist">${stati.map(([k, n]) => `<button type="button" role="tab" data-st="${k}" class="${k === stato ? "on" : ""}" aria-selected="${k === stato}">${n}${conta(k) ? ` <i>${conta(k)}</i>` : ""}</button>`).join("")}</div>
    ${stato === "" && lista.length ? `<div class="cu-numeri"><span><b>${lista.filter((x) => (x.data || "").startsWith(anno)).length}</b> nel ${anno}</span>${voti.length ? `<span>voto medio <b>${dec(voti.reduce((a, b) => a + b, 0) / voti.length, 1)}</b> ★</span>` : ""}</div>` : ""}
    ${lista.length ? `<div class="galleria" id="dl">${lista.map((x) => `<button type="button" class="voce cu-card" data-dv="${x.id}">${htmlCopertina(x)}
        <span class="tit">${esc(x.titolo)}</span>
        <span class="sub">${[tipo === "libro" && x.autore ? esc(x.autore) : "", stato === "" && x.voto ? `<span class="stelle-mini" aria-label="${x.voto} stelle su 5">${"★".repeat(x.voto)}</span>` : "", stato === "" && !x.voto && x.data ? dataIt(x.data).replace(/ \d{4}$/, "") : "", testoPunto(x, true) ? `<b class="cu-punto">${testoPunto(x, true)}</b>` : ""].filter(Boolean).join(" · ")}</span></button>`).join("")}</div>`
      : `<div class="vuoto cu-vuoto-testo">${vuoti[stato]}</div>`}`;
  $$(".cu-stati [data-st]").forEach((b) => (b.onclick = () => vistaCultura(tipo, b.dataset.st)));
  const ricarica = () => vistaCultura(tipo, stato);
  $("#dl") && ($("#dl").onclick = (e) => { const v = e.target.closest("[data-dv]"); if (v) modificaVoceDiario(lista.find((x) => x.id === +v.dataset.dv), ricarica); });
  cercaCopertineMancanti(tutte, ricarica);
  const b = document.createElement("button"); b.className = "fab"; b.setAttribute("aria-label", `Aggiungi a ${stati.find(([k]) => k === stato)[1]}`); b.innerHTML = "<span>＋</span>";
  b.onclick = () => modificaVoceDiario({ tipo, stato, data: stato ? null : oggiIso(), extra: {} }, ricarica); app.appendChild(b);
}
/* ------------------------------------------------------------------ ESAMI: libretto, prossimi esami, superati */
const cfuObiettivo = () => +(memo.get("cfu-laurea") || 180);
const VOTI = ["", ...Array.from({ length: 13 }, (_, i) => String(18 + i)), "30L"];
const votoDa = (s) => (s === "30L" ? { voto: 30, lode: true } : { voto: +s || null, lode: false });
const votoA = (m) => (!m?.voto ? "" : m.lode && m.voto === 30 ? "30L" : String(m.voto));
const nomeVoto = (s) => (s === "" ? "Da fare" : s === "30L" ? "30 e lode" : s);
function quandoEsame(d) {
  const g = giorniA(d);
  return g === 0 ? "Oggi" : g === 1 ? "Domani" : g < 7 ? `Tra ${g} giorni` : g < 60 ? `Tra ${Math.round(g / 7)} settiman${Math.round(g / 7) === 1 ? "a" : "e"}` : `Tra ${Math.round(g / 30)} mesi`;
}
async function vistaEsami() {
  const lista = await api("/api/diario?tipo=esame"), st = statEsami(lista), ob = cfuObiettivo();
  const conC = lista.map((x) => ({ x, c: esameCalcolato(x.extra), quando: prossimoAppello(x) }));
  const aperti = conC.filter((e) => !e.c.completo && e.c.esito !== "non idoneo")
    .sort((a, b) => (a.quando || "9999").localeCompare(b.quando || "9999") || a.x.titolo.localeCompare(b.x.titolo));
  const fatti = conC.filter((e) => !aperti.includes(e)).sort((a, b) => (b.x.data || "").localeCompare(a.x.data || "") || b.x.id - a.x.id);
  const perc = Math.min(100, Math.round((st.cfu / ob) * 100));
  const card = ({ x, c, quando }) => {
    const d = quando ? new Date(quando + "T00:00") : null;
    const pezzi = c.foglie ? c.moduli.map((m) => (m.parti?.length ? m.parti.map((q) => ({ ...q, nome: `${m.nome} · ${q.nome}` })) : [m])).flat() : null;
    return `<button type="button" class="voce pe-card" data-dv="${x.id}">
      <div class="pe-data ${d ? "" : "vuota"}">${d ? `<small>${MESI[d.getMonth()]}</small><b>${d.getDate()}</b>` : `<small>data</small><b>—</b>`}</div>
      <div class="corpo"><div class="tit">${esc(x.titolo)}</div>
        <div class="sub">${[d ? quandoEsame(quando) + ((() => { const o = quando === x.data && x.extra?.ora ? x.extra.ora : pezziEsame(x.titolo, x.extra || {}, null).find((q) => !q.fatto && q.data === quando)?.ora; return o ? ` alle ${o}` : ""; })()) : "Data da fissare", quando === x.data ? esc(x.extra?.aula || "") : "", c.idoneita ? "idoneità" : "", c.cfu ? `${c.cfu} CFU` : ""].filter(Boolean).join(" · ")}</div>
        ${c.totali > 1 ? `<div class="pe-barra" role="img" aria-label="${c.cfuFatti} crediti su ${c.cfu} già fatti"><i style="width:${Math.round((c.cfuFatti / c.cfu) * 100)}%"></i></div>
          <div class="pe-pezzi">${pezzi.map((q) => `<span class="${q.voto ? "ok" : ""}">${esc(q.nome)} <b>${q.voto ? (q.lode ? "30L" : q.voto) : "da fare"}</b></span>`).join("")}</div>` : ""}
      </div><div class="dx">›</div></button>`;
  };
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/diario" aria-label="Diario">‹</a><h1>Esami<small>${lista.length ? "Il tuo libretto" : "Ancora vuoto"}</small></h1></div>
    <section class="hero libretto" aria-label="Libretto">
      <div class="lb-alto"><div><div class="hm">Media ponderata</div><div class="lb-media" data-conta="${st.ponderata ?? ""}" data-dec="2">${dec(st.ponderata)}</div>
          <div class="hm lb-aritm">Media aritmetica ${dec(st.media)}</div></div>
        <div class="lb-base"><div class="hm">Base di laurea</div><b>${dec(st.base, 1)}</b><small>su 110</small></div></div>
      <button type="button" class="lb-cfu" id="lb-obiettivo" aria-label="Crediti: ${st.cfu} su ${ob}. Tocca per cambiare il totale">
        <span class="lb-cfu-testo"><b>${st.cfu}</b> di ${ob} CFU</span><span class="lb-cfu-perc">${perc}%</span>
        <span class="lb-traccia"><i style="width:${perc}%"></i></span></button>
      <div class="lb-numeri">
        <div><small>Superati</small><b>${st.n}</b></div>
        <div><small>Lodi</small><b>${st.lodi}</b></div>
        <div><small>Da fare</small><b>${aperti.length}</b></div>
      </div>
      <p class="lb-nota">${[`${st.n} esam${st.n === 1 ? "e superato" : "i superati"}`, st.inCorso ? `${st.inCorso} in corso` : "", st.idonei ? `${st.idonei} idoneità` : "", `Crediti ${st.cfu}`].filter(Boolean).join(" · ")}</p>
    </section>
    <div class="sezione"><h2>Prossimi esami</h2>${aperti.length ? `<span class="muted small">${st.cfuDaFare} CFU da fare</span>` : ""}</div>
    <div class="lista" id="es-pross">${aperti.map(card).join("")}
      <button type="button" class="voce pe-nuovo" id="es-nuovo-da-fare"><div class="thumb">${svg("piu")}</div><div class="corpo"><div class="tit">Aggiungi un esame da dare</div>
        <div class="sub">Lo metti ora, il voto lo scrivi quando l'hai passato</div></div></button></div>
    <div class="sezione"><h2>Superati</h2>${fatti.length ? `<span class="muted small">${fatti.length}</span>` : ""}</div>
    ${fatti.length ? `<div class="lista" id="dl">${fatti.map((e) => htmlVoceDiario(e.x)).join("")}</div>`
      : `<div class="vuoto-mini">Quando passi un esame, aprilo dai <b>Prossimi esami</b> e scrivi il voto: finisce qui e conta nella media.</div>`}
    ${st.n >= 2 ? `<div class="grafico-card"><div class="g-tit">Andamento dei voti</div><div id="g-voti"></div></div>` : ""}`;
  const ricarica = () => vistaEsami();
  app.onclick = (ev) => {
    const v = ev.target.closest("[data-dv]");
    if (v) { const x = lista.find((y) => y.id === +v.dataset.dv); return x.extra?.moduli?.length ? schedaEsame(x, ricarica) : modificaEsame(x, ricarica); }
    if (ev.target.closest("#es-nuovo-da-fare")) return modificaEsame({ tipo: "esame", data: null, extra: { voto: null, cfu: 6 } }, ricarica);
    if (ev.target.closest("#lb-obiettivo")) {
      return chiedi("Quanti crediti servono per la laurea?", String(ob), { tipo: "number", aiuto: "Di solito 180 per la triennale, 120 per la magistrale, 300 o 360 per il ciclo unico." })
        .then((n) => { if (n && +n > 0) { memo.set("cfu-laurea", String(Math.round(+n))); ricarica(); } });
    }
  };
  $("#g-voti") && graficoVoti($("#g-voti"), lista);
  window.Grafici.conta(app);
  const b = document.createElement("button"); b.className = "fab"; b.setAttribute("aria-label", "Aggiungi esame"); b.innerHTML = "<span>＋</span>";
  b.onclick = () => modificaEsame({ tipo: "esame", data: oggiIso(), extra: {} }, ricarica); app.appendChild(b);
}

/* scheda di un esame: unico, a moduli (anche divisi in parti) o idoneità */
/* Gli esami da fare (e ogni modulo o parte con la sua data) finiscono nel Calendario di LifeApp e, se attivo, in quello dell'iPhone.
   Ogni pezzo tiene il collegamento al suo appuntamento in .app. Restituisce gli appuntamenti nuovi o cambiati, da aprire per l'iPhone. */
function pezziEsame(titolo, extra, data) {
  if (extra.moduli?.length) return extra.moduli.flatMap((m) => (m.parti?.length
    ? m.parti.map((q) => ({ ref: q, nome: `${titolo} · ${m.nome} · ${q.nome}`, data: q.data, ora: q.ora, fatto: q.voto != null }))
    : [{ ref: m, nome: `${titolo} · ${m.nome}`, data: m.data, ora: m.ora, fatto: m.voto != null }]));
  const c = esameCalcolato(extra);
  return [{ ref: extra, nome: titolo, data, ora: extra.ora, luogo: extra.aula, fatto: c.completo || (c.idoneita && !c.daFare) }];
}
const appDiEsame = (e) => [e?.app, ...(e?.moduli || []).flatMap((m) => [m.app, ...(m.parti || []).map((q) => q.app)])].filter(Boolean);
async function esameNelCalendario(titolo, extra, data, vecchioExtra = {}) {
  const tutti = await api("/api/appuntamenti?tutti=true"), perId = new Map(tutti.map((a) => [a.id, a]));
  const usati = new Set(), daAprire = [];
  for (const pz of pezziEsame(titolo, extra, data)) {
    const vecchio = pz.ref.app ? perId.get(pz.ref.app) : null;
    if (!vecchio) delete pz.ref.app;
    if (pz.fatto) { if (vecchio) usati.add(vecchio.id); continue; }   // già fatto: resta in calendario come ricordo
    if (!pz.data) continue;                                            // senza data: niente calendario (il vecchio viene tolto sotto)
    const ora = pz.ora, fine = ora ? hhmm(Math.min(minutiDi(ora) + 120, 23 * 60 + 59)) : null;
    const dati = { titolo: `Esame di ${pz.nome}`, categoria: "universita", icona: "🎓", tutto_il_giorno: !ora,
      inizio: ora ? `${pz.data}T${ora}` : pz.data, fine: ora ? `${pz.data}T${fine}` : pz.data, luogo: pz.luogo ?? vecchio?.luogo ?? "" };
    if (vecchio) {
      const cambiato = vecchio.inizio !== dati.inizio || vecchio.titolo !== dati.titolo || (vecchio.luogo || "") !== dati.luogo;
      if (vecchio.inizio === dati.inizio && !vecchio.tutto_il_giorno) dati.fine = vecchio.fine;   // la fine spostata a mano resta
      await api(`/api/appuntamenti/${vecchio.id}`, { method: "PUT", json: { ...vecchio, ...dati } });
      usati.add(vecchio.id);
      if (cambiato) daAprire.push({ ...vecchio, ...dati });
    } else {
      const a = await api("/api/appuntamenti", { method: "POST", json: dati });
      pz.ref.app = a.id; usati.add(a.id); daAprire.push(a);
    }
  }
  // pezzi senza più data, tolti o cambiati di tipo: via dal calendario
  for (const id of new Set([...appDiEsame(vecchioExtra), ...appDiEsame(extra)])) if (!usati.has(id) && perId.has(id)) await api(`/api/appuntamenti/${id}`, { method: "DELETE" });
  for (const pz of pezziEsame(titolo, extra, data)) if (pz.ref.app && !usati.has(pz.ref.app)) delete pz.ref.app;
  return daAprire;
}
/* scheda di un esame a moduli: si legge a colpo d'occhio, e ogni parziale si aggiorna con un tocco */
function schedaEsame(x, dopo) {
  const e = x.extra || {}, c = esameCalcolato(e), oggi = oggiIso();
  const pezzi = pezziEsame(x.titolo, e, null).filter((q) => !q.fatto && q.data && q.data >= oggi).sort((a, b) => (a.data + (a.ora || "")).localeCompare(b.data + (b.ora || "")));
  const prossimo = pezzi[0];
  const fatte = c.foglie.filter((q) => q.voto), media = fatte.length ? fatte.reduce((t, q) => t + q.voto * q.cfu, 0) / fatte.reduce((t, q) => t + q.cfu, 0) : null;
  const quando = (q) => (q.data ? `${giorniA(q.data) === 0 ? "oggi" : giorniA(q.data) === 1 ? "domani" : `${+q.data.slice(8)} ${MESI[+q.data.slice(5, 7) - 1]}${q.data.slice(0, 4) !== oggi.slice(0, 4) ? " " + q.data.slice(0, 4) : ""}`}${q.ora ? ` · ${q.ora}` : ""}` : "data da fissare");
  const riga = (q, nome, k) => `<button type="button" class="pz-riga ${q.voto ? "fatto" : prossimo?.ref === q ? "prossimo" : ""}" data-pz="${k}">
      <span class="pz-punto">${q.voto ? svg("spunta") : ""}</span>
      <span class="pz-nome"><b>${esc(nome)}</b><small>${q.cfu} CFU${q.voto ? "" : ` · ${quando(q)}`}</small></span>
      ${q.voto ? `<span class="pz-esito">${q.lode ? "30L" : q.voto}</span>` : `<span class="pz-dafare">${q.data && giorniA(q.data) < 0 ? "passato?" : "da fare"}</span>`}</button>`;
  const v = foglio(`<h3>${esc(x.titolo)} ${xBtn}</h3>
    <div class="es-scheda-testa">
      <div class="est-cerchio" style="--p:${Math.round((c.cfuFatti / c.cfu) * 100)}"><b>${c.completo ? (c.lode ? "30L" : dec(c.voto, Number.isInteger(c.voto) ? 0 : 1)) : `${c.cfuFatti}/${c.cfu}`}</b><small>${c.completo ? "voto finale" : "CFU fatti"}</small></div>
      <div class="est-info"><div><small>Crediti</small><b>${c.cfu} CFU</b></div><div><small>${c.completo ? "Parziali" : "Media finora"}</small><b>${c.completo ? `${c.totali} su ${c.totali}` : media ? dec(media, 1) : "—"}</b></div>
        <div class="est-pross"><small>Prossimo</small><b>${prossimo ? `${esc(prossimo.nome.split(" · ").slice(1).join(" · "))}` : c.completo ? "Esame finito" : "nessuna data"}</b>${prossimo ? `<em>${quando(prossimo)}</em>` : ""}</div></div></div>
    ${c.completo ? "" : `<p class="small muted" style="margin:0 4px 12px">Entra nella media e nei crediti quando hai fatto tutti i ${c.cfu} CFU. Tocca un parziale per mettere voto, data e ora.</p>`}
    ${e.moduli.map((m, i) => `<div class="pz-modulo"><div class="pz-mod-testa"><b>${esc(m.nome)}</b><span>${m.cfu} CFU${m.parti?.length ? ` · ${m.parti.filter((q) => q.voto).length}/${m.parti.length} parti` : ""}</span>${m.voto ? `<em>${m.lode ? "30L" : dec(m.voto, Number.isInteger(m.voto) ? 0 : 1)}</em>` : ""}</div>
      ${m.parti?.length ? m.parti.map((q, j) => riga(q, q.nome, `${i}:${j}`)).join("") : riga(m, "Esame del modulo", `${i}`)}</div>`).join("")}
    <button type="button" class="btn sec block" id="es-modifica" style="margin-top:14px">Modifica moduli, parti e crediti</button>`);
  $("#es-modifica", v).onclick = () => { v.chiudi(); modificaEsame(x, dopo); };
  v.onclick = (ev) => {
    const b = ev.target.closest("[data-pz]"); if (!b) return;
    const [i, j] = b.dataset.pz.split(":").map(Number), m = e.moduli[i], q = j == null ? m : m.parti[j];
    v.chiudi(); parzialeVeloce(x, q, j == null ? m.nome : `${m.nome} · ${q.nome}`, dopo);
  };
}
/* un parziale: voto, data e ora (e il Calendario si aggiorna) */
function parzialeVeloce(x, q, nome, dopo) {
  let voto = votoA(q);
  const v = foglio(`<h3>${esc(nome)} ${xBtn}</h3><form id="fpz">
    <div class="campo"><span>Voto</span><div class="voti" id="pz-voti">${VOTI.map((s) => `<button type="button" data-voto="${s}" class="${s === "" ? "da-fare" : s === "30L" ? "lode" : ""}">${s === "" ? "Da fare" : s === "30L" ? "30 L" : s}</button>`).join("")}</div></div>
    <div class="riga"><label class="campo"><span>Data</span><input type="date" name="data" value="${esc(q.data || "")}"></label><label class="campo"><span>Ora</span><input type="time" name="ora" value="${esc(q.ora || "")}"></label></div>
    <p class="small muted" style="margin:-4px 4px 12px">Con la data (e l'esame ancora da fare) lo metto nel Calendario${calAutomatico() ? " e sull'iPhone" : ""}.</p>
    <button class="btn block">Salva</button></form>`);
  const disegna = () => $$("#pz-voti button", v).forEach((b) => b.classList.toggle("on", b.dataset.voto === voto));
  $("#pz-voti", v).onclick = (ev) => { const b = ev.target.closest("[data-voto]"); if (b) { voto = b.dataset.voto; disegna(); } };
  disegna();
  $("#fpz", v).onsubmit = async (ev) => {
    ev.preventDefault(); const f = ev.target, vecchio = structuredClone(x.extra);
    Object.assign(q, votoDa(voto), { data: f.data.value || null, ora: f.ora.value || null });
    try {
      const daAprire = await esameNelCalendario(x.titolo, x.extra, null, vecchio);
      await api(`/api/diario/${x.id}`, { method: "PUT", json: { ...x, extra: x.extra } });
      v.chiudi(); toast(voto ? `${nome}: ${voto === "30L" ? "30 e lode" : voto}` : "Salvato");
      if (daAprire.length && fileCalAuto()) setTimeout(() => apriIcs(daAprire.length === 1 ? daAprire[0] : daAprire), 500);
      const nuovo = (await api("/api/diario?tipo=esame", { fresco: true })).find((y) => y.id === x.id);
      if (dopo) await dopo();
      if (nuovo) schedaEsame(nuovo, dopo);
    } catch (err) { toast("⚠️ " + err.message); }
  };
}
function modificaEsame(x, dopo) {
  const e = x.extra || {};
  let tipo = e.esito ? "idoneita" : e.moduli?.length ? "moduli" : "voto";
  let voto = x.id || e.voto !== undefined ? votoA(e) : "";
  let moduli = (e.moduli || []).map((m) => ({ ...m, parti: m.parti?.map((q) => ({ ...q })) }));
  const nuovo = !x.id;
  const v = foglio(`<h3>${nuovo ? "Nuovo esame" : esc(x.titolo)} ${xBtn}</h3><form id="fs" novalidate>
    <label class="campo"><span>Materia</span><input type="text" name="titolo" value="${esc(x.titolo || "")}" required placeholder="Es. Analisi 1" autocomplete="off"></label>
    <div class="campo"><span>Com'è fatto l'esame</span><div class="segmento tre" id="valutazione" role="group">
      <button type="button" data-val="voto">Unico</button><button type="button" data-val="moduli">A moduli</button><button type="button" data-val="idoneita">Idoneità</button></div><p class="aiuto-mod" id="spiega-tipo" style="margin:8px 2px 0"></p></div>
    <div id="classico">
      <label class="campo cfu-campo"><span>Crediti (CFU)</span><input type="number" name="cfu" inputmode="numeric" min="1" max="60" value="${e.esito ? 6 : e.cfu ?? 6}"></label>
      <div class="campo"><span>Voto</span><div class="voti" id="voti" role="radiogroup" aria-label="Voto">${VOTI.map((s) => `<button type="button" role="radio" data-voto="${s}" class="${s === "" ? "da-fare" : s === "30L" ? "lode" : ""}">${s === "" ? "Da fare" : s === "30L" ? "30 L" : s}</button>`).join("")}</div></div>
    </div>
    <div id="blocco-moduli"><p class="aiuto-mod">Metti data e ora di ogni parziale da fare: lo trovi nel Calendario${calAutomatico() ? " e in quello dell'iPhone" : ""}.</p>
      <div id="lista-moduli"></div>
      <button type="button" class="btn sec block" id="agg-modulo">${svg("piu")} Aggiungi un modulo</button>
      <div id="tot-moduli" class="totale-moduli" aria-live="polite"></div></div>
    <div id="blocco-idoneita"><div class="riga"><label class="campo"><span>Esito</span><select name="esito">
        <option value="da fare" ${e.esito === "da fare" ? "selected" : ""}>Da fare</option><option value="idoneo" ${e.esito === "idoneo" ? "selected" : ""}>Idoneo</option><option value="non idoneo" ${e.esito === "non idoneo" ? "selected" : ""}>Non idoneo</option></select></label>
      <label class="campo"><span>Crediti (CFU)</span><input type="number" name="cfu_id" inputmode="numeric" min="0" max="30" value="${e.esito ? e.cfu ?? "" : ""}" placeholder="es. 3"></label></div>
      <p class="aiuto-mod">Le idoneità (inglese, laboratori…) contano nei crediti ma non nella media.</p></div>
    <div class="riga es-quando"><label class="campo"><span id="et-data">Data</span><input type="date" name="data" value="${esc(x.data || "")}"></label>
      <label class="campo" id="es-ora-campo"><span>A che ora</span><input type="time" name="ora" value="${esc(e.ora || "")}"></label></div>
    <div id="es-dove"><label class="campo"><span>Aula o luogo <i class="muted">(facoltativo)</i></span><input type="text" name="aula" value="${esc(e.aula || "")}" placeholder="Es. Aula 3, Polo Fibonacci" autocomplete="off"></label>
      <p class="aiuto-mod" id="es-cal-nota">Con la data lo metto anche nel Calendario${calAutomatico() ? " e nel Calendario dell'iPhone" : ""}.</p></div>
    <label class="campo"><span>Note <i class="muted">(facoltativo)</i></span><textarea name="commento" placeholder="Es. professore, argomenti, com'è andata…">${esc(x.commento || "")}</textarea></label>
    <button class="btn block" id="es-salva">Salva</button>
    ${x.id ? `<button type="button" class="btn danger block" id="del" style="margin-top:8px">Elimina esame</button>` : ""}</form>`);
  const f = $("#fs", v);
  const opz = (sel) => VOTI.map((s) => `<option value="${s}" ${s === sel ? "selected" : ""}>${nomeVoto(s)}</option>`).join("");
  /* legge dallo schermo lo stato dei moduli (nomi, crediti, voti, date) */
  const leggi = () => {
    moduli = $$(".modulo", v).map((el, i) => {
      const m = { nome: $("[data-k=nome]", el).value.trim() || `Modulo ${i + 1}`, data: $("[data-k=data]", el)?.value || null, ora: $("[data-k=ora]", el)?.value || null, ...(el.dataset.app ? { app: +el.dataset.app } : {}) };
      const parti = $$(".parte", el);
      if (parti.length) m.parti = parti.map((q, j) => ({ nome: $("[data-p=nome]", q).value.trim() || `Parte ${j + 1}`, cfu: +$("[data-p=cfu]", q).value || 2, ...votoDa($("[data-p=voto]", q).value), data: $("[data-p=data]", q).value || null, ora: $("[data-p=ora]", q).value || null, ...(q.dataset.app ? { app: +q.dataset.app } : {}) }));
      else Object.assign(m, { cfu: +$("[data-k=cfu]", el).value || 6, ...votoDa($("[data-k=voto]", el).value) });
      return m;
    });
    return moduli;
  };
  const totale = () => {
    const c = esameCalcolato({ moduli: leggi() });
    $("#tot-moduli", v).innerHTML = `<div><span>Totale</span><b>${c.cfu} CFU</b></div>
      <div><span>${c.completo ? "Voto finale" : "Fatti"}</span><b>${c.completo ? `${dec(c.voto, 2)}${c.lode ? " e lode" : ""}` : `${c.cfuFatti} di ${c.cfu} CFU`}</b></div>
      ${c.completo ? "" : `<p>Entra nella media e nei crediti quando hai fatto tutti i ${c.cfu} CFU.</p>`}`;
    $$(".modulo", v).forEach((el, i) => {
      const m = c.moduli[i], out = $(".mod-voto", el);
      if (out) out.textContent = m.parti?.length ? (m.voto ? `voto del modulo ${dec(m.voto, 2)}` : `${m.parti.filter((q) => q.voto).length} di ${m.parti.length} parti fatte`) : "";
    });
  };
  const disegnaModuli = () => {
    const campiEsito = (x, k) => `<div class="pz-campi"><label class="pz-voto"><small>Voto</small><select data-${k}="voto" aria-label="Voto">${opz(votoA(x))}</select></label>
          <label><small>Data</small><input type="date" data-${k}="data" value="${esc(x.data || "")}" aria-label="Data"></label>
          <label><small>Ora</small><input type="time" data-${k}="ora" value="${esc(x.ora || "")}" aria-label="Ora"></label></div>`;
    $("#lista-moduli", v).innerHTML = moduli.map((m, i) => `<div class="modulo ed-mod" data-app="${m.parti?.length ? "" : m.app || ""}">
      <div class="ed-testa"><span class="ed-num">${i + 1}</span><b>Modulo ${i + 1}</b>${moduli.length > 1 ? `<button type="button" class="ed-togli" data-togli="${i}">${svg("cestino")} Togli</button>` : ""}</div>
      <div class="ed-griglia"><label class="ed-campo ed-largo"><small>Nome del modulo</small><input type="text" data-k="nome" value="${esc(m.nome || `Modulo ${i + 1}`)}" placeholder="Es. Meccanica"></label>
        <label class="ed-campo"><small>Crediti</small>${m.parti?.length ? `<span class="ed-fisso">${m.parti.reduce((t, q) => t + (q.cfu || 2), 0)} CFU</span>`
          : `<input type="number" data-k="cfu" inputmode="numeric" min="1" max="30" value="${m.cfu || 6}" aria-label="Crediti del modulo">`}</label></div>
      ${m.parti?.length ? `<div class="ed-sotto">Diviso in ${m.parti.length} parti <i>(i crediti del modulo sono la somma delle parti)</i></div>
        <div class="parti">${m.parti.map((q, j) => `<div class="parte ed-parte" data-app="${q.app || ""}">
          <div class="ed-testa piccola"><span class="ed-num">${i + 1}.${j + 1}</span><b>Parte ${j + 1}</b>${m.parti.length > 1 ? `<button type="button" class="ed-togli" data-togli-parte="${i}:${j}">✕ Togli</button>` : ""}</div>
          <div class="ed-griglia"><label class="ed-campo ed-largo"><small>Nome della parte</small><input type="text" data-p="nome" value="${esc(q.nome || `Parte ${j + 1}`)}"></label>
            <label class="ed-campo"><small>Crediti</small><input type="number" data-p="cfu" inputmode="numeric" min="1" max="30" value="${q.cfu || 2}" aria-label="Crediti della parte"></label></div>
          ${campiEsito(q, "p")}</div>`).join("")}</div>
        <div class="ed-azioni"><button type="button" class="chip" data-agg-parte="${i}">＋ Aggiungi una parte</button><button type="button" class="chip" data-unisci="${i}">Non è diviso in parti</button></div>`
      : `${campiEsito(m, "k")}
        <button type="button" class="ed-dividi" data-dividi="${i}">Il modulo è diviso in parziali? <b>Dividilo in parti</b></button>`}
      <div class="mod-voto"></div></div>`).join("");
    totale();
  };
  const mostra = () => {
    $$("#valutazione button", v).forEach((b) => b.classList.toggle("on", b.dataset.val === tipo));
    $("#spiega-tipo", v) && ($("#spiega-tipo", v).innerHTML = { voto: "Un solo esame, con un voto.", moduli: "Più moduli, ognuno con i suoi crediti e il suo voto. Se un modulo si dà in più parziali, dividilo in parti: ognuna ha voto, data e ora.", idoneita: "Senza voto: superato o no (es. inglese, laboratori)." }[tipo]);
    $("#classico", v).hidden = tipo !== "voto"; $("#blocco-moduli", v).hidden = tipo !== "moduli"; $("#blocco-idoneita", v).hidden = tipo !== "idoneita";
    $$("#voti button", v).forEach((b) => { b.classList.toggle("on", b.dataset.voto === voto); b.setAttribute("aria-checked", b.dataset.voto === voto); });
    const daFare = tipo === "voto" ? voto === "" : tipo === "idoneita" ? f.esito.value === "da fare" : !esameCalcolato({ moduli }).completo;
    $("#et-data", v).innerHTML = daFare ? "Quando lo darai" : "Data dell'esame";
    $("#es-ora-campo", v).hidden = !daFare || tipo === "moduli"; $("#es-dove", v).hidden = !daFare || tipo === "moduli";
    $(".es-quando", v).hidden = tipo === "moduli";
    if (tipo === "moduli" && !$(".modulo", v)) disegnaModuli();
  };
  $("#valutazione", v).onclick = (ev) => {
    const b = ev.target.closest("[data-val]"); if (!b) return;
    if (b.dataset.val === "moduli" && !moduli.length) {
      const c = +f.cfu.value || 12, n = c > 6 && c % 6 === 0 ? c / 6 : 2;
      moduli = Array.from({ length: n }, (_, i) => ({ nome: `Modulo ${i + 1}`, cfu: c % n === 0 ? c / n : 6, voto: null }));
      if (voto) moduli[0] = { ...moduli[0], ...votoDa(voto) };
    }
    tipo = b.dataset.val; mostra();
  };
  $("#voti", v).onclick = (ev) => { const b = ev.target.closest("[data-voto]"); if (b) { voto = b.dataset.voto; mostra(); } };
  f.esito.onchange = mostra;
  $("#agg-modulo", v).onclick = () => { leggi(); moduli.push({ nome: `Modulo ${moduli.length + 1}`, cfu: 6, voto: null }); disegnaModuli(); mostra(); };
  $("#lista-moduli", v).addEventListener("click", (ev) => {
    const t = ev.target.closest("button"); if (!t) return;
    const d = t.dataset;
    if (d.togli == null && d.togliParte == null && d.dividi == null && d.unisci == null && d.aggParte == null) return;
    leggi();
    if (d.togli != null) moduli.splice(+d.togli, 1);
    if (d.togliParte != null) { const [i, j] = d.togliParte.split(":").map(Number); moduli[i].parti.splice(j, 1); }
    if (d.dividi != null) {   // es. 6 CFU → 3 parti da 2; altrimenti in due
      const m = moduli[+d.dividi], c = m.cfu || 6, n = c >= 6 && c % 3 === 0 ? 3 : 2, base = Math.floor(c / n);
      m.parti = Array.from({ length: n }, (_, j) => ({ nome: `Parte ${j + 1}`, cfu: j === n - 1 ? c - base * (n - 1) : base, voto: null }));
      if (m.voto) Object.assign(m.parti[0], { voto: m.voto, lode: m.lode });
      m.voto = null; m.lode = false;
    }
    if (d.unisci != null) { const m = moduli[+d.unisci]; m.cfu = m.parti.reduce((t2, q) => t2 + (q.cfu || 2), 0); m.voto = null; m.lode = false; delete m.parti; }
    if (d.aggParte != null) { const m = moduli[+d.aggParte]; m.parti.push({ nome: `Parte ${m.parti.length + 1}`, cfu: 2, voto: null }); }
    disegnaModuli(); mostra();
  });
  $("#lista-moduli", v).addEventListener("input", () => { totale(); mostra(); });
  $("#lista-moduli", v).addEventListener("change", () => { totale(); mostra(); });
  if (moduli.length) disegnaModuli();
  mostra();
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!f.titolo.value.trim()) { toast("Scrivi il nome della materia"); f.titolo.focus(); return; }
    const extra = tipo === "moduli" ? { moduli: leggi() } : tipo === "idoneita" ? { esito: f.esito.value, cfu: f.cfu_id.value === "" ? null : +f.cfu_id.value }
      : { ...votoDa(voto), cfu: +f.cfu.value || 6 };
    const titolo = f.titolo.value.trim(), data = f.data.value || null;
    if (tipo !== "moduli") { if (e.app) extra.app = e.app; if (data && !f.ora.closest("[hidden]")) { if (f.ora.value) extra.ora = f.ora.value; if (f.aula.value.trim()) extra.aula = f.aula.value.trim(); } }
    try {
      const daAprire = await esameNelCalendario(titolo, extra, tipo === "moduli" ? null : data, e);
      await api(x.id ? `/api/diario/${x.id}` : "/api/diario", { method: x.id ? "PUT" : "POST", json: { ...x, tipo: "esame", titolo, data, commento: f.commento.value, extra } });
      v.chiudi();
      if (daAprire.length && fileCalAuto()) setTimeout(() => apriIcs(daAprire.length === 1 ? daAprire[0] : daAprire), 500);
      const c = esameCalcolato(extra);
      toast(c.completo && !c.idoneita ? `Complimenti: ${f.titolo.value.trim()} con ${c.lode ? "30 e lode" : dec(c.voto, Number.isInteger(c.voto) ? 0 : 2)}` : "Salvato");
      if (dopo) dopo();
    } catch (err) { toast("⚠️ " + err.message); }
  };
  $("#del", v) && ($("#del", v).onclick = async () => {
    if (!(await conferma(`Eliminare ${x.titolo}?`, "Elimina esame", "Lo togli dal libretto e dalla media."))) return;
    // via anche dal calendario i pezzi non ancora fatti
    for (const pz of pezziEsame(x.titolo, e, x.data)) if (pz.ref.app && !pz.fatto) await api(`/api/appuntamenti/${pz.ref.app}`, { method: "DELETE" }).catch(() => {});
    await api(`/api/diario/${x.id}`, { method: "DELETE" }); v.chiudi(); toast("Esame eliminato"); if (dopo) dopo();
  });
}

async function vistaDiario(tipo) {
  const [base, sotto] = String(tipo || "").split("/");
  if (base === "esame") return vistaEsami();
  if (base === "dafare") return vistaDaFare();
  if (STATI_C[base]) return vistaCultura(base, sotto == null ? undefined : decodeURIComponent(sotto));
  tipo = base;
  tipo = TIPI_D[tipo] ? tipo : "film";
  const tutte = await api("/api/diario");
  const conta = (t) => tutte.filter((x) => x.tipo === t).length;
  let lista = tutte.filter((x) => x.tipo === tipo);
  const t = TIPI_D[tipo];
  const filtro = tipo === "acquisto" ? memo.get("filtro-acq") || "tutti" : null;
  const tuttiAcq = lista;
  if (filtro === "venduti") lista = lista.filter((x) => x.extra?.vendita != null);
  if (filtro === "da-vendere") lista = lista.filter((x) => x.extra?.vendita == null);
  app.innerHTML = `<div class="top"><a class="iconbtn" href="#/diario" aria-label="Diario">‹</a><h1>${t.nome}<small>${conta(tipo) ? `${conta(tipo)} nel diario` : "Ancora vuoto"}</small></h1></div>
    ${["film", "libro", "serie"].includes(tipo) && lista.length ? (() => { const anno = String(new Date().getFullYear()), voti = lista.filter((x) => x.voto).map((x) => x.voto);
      return `<div class="d-numeri"><div><small>In totale</small><b>${lista.length}</b></div><div><small>Nel ${anno}</small><b>${lista.filter((x) => (x.data || "").startsWith(anno)).length}</b></div><div><small>Voto medio</small><b>${voti.length ? dec(voti.reduce((a, b) => a + b, 0) / voti.length, 1) : "—"}</b></div></div>`; })() : ""}

    ${tipo === "acquisto" && tuttiAcq.length ? htmlBilancio(bilancio(tuttiAcq), filtro) + `<div class="grafico-card"><div class="g-tit">Spese e incassi mese per mese</div><div id="g-acq"></div></div>` : ""}
    ${tipo === "esame" && lista.length && (statEsami(lista).n || statEsami(lista).idonei) ? htmlStatEsami(statEsami(lista)) + `<div class="grafico-card"><div class="g-tit">Andamento dei voti</div><div id="g-voti"></div></div>` : ""}
    ${tipo === "compleanno" ? `<div class="riga" style="margin:4px 0 12px"><button class="btn sec" id="imp-comp">Importa dai Promemoria</button>${lista.length ? `<button class="btn sec" id="cal-comp">Notifiche</button>` : ""}</div>` : ""}
    ${lista.length ? `<div class="lista" id="dl">${lista.map(htmlVoceDiario).join("")}</div>`
      : `<div class="vuoto">Ancora niente qui.<br>Tocca <b>＋</b> per aggiungere.</div>`}`;
  $("#dl") && ($("#dl").onclick = (e) => { const v = e.target.closest("[data-dv]"); if (v) modificaVoceDiario(lista.find((x) => x.id === +v.dataset.dv), () => vistaDiario(tipo)); });
  if (["film", "libro", "serie"].includes(tipo)) cercaCopertineMancanti(lista, () => vistaDiario(tipo));
  $("#cal-comp") && ($("#cal-comp").onclick = () => notificheCompleanni(lista));
  $$("[data-filtro]").forEach((b) => (b.onclick = () => { memo.set("filtro-acq", b.dataset.filtro); vistaDiario("acquisto"); }));
  $("#g-acq") && graficoAcquisti($("#g-acq"), tuttiAcq);
  $("#g-voti") && graficoVoti($("#g-voti"), lista);
  window.Grafici.conta(app);
  $("#imp-comp") && ($("#imp-comp").onclick = () => importaCompleanni(() => vistaDiario("compleanno")));
  const b = document.createElement("button"); b.className = "fab"; b.innerHTML = "<span>＋</span>";
  b.onclick = () => modificaVoceDiario({ tipo, data: oggiIso(), extra: {} }, () => vistaDiario(tipo)); app.appendChild(b);
}
/* ------------------------------------------------------------------ copertine automatiche */
const copertineAttive = () => memo.get("copertine") !== "no";
let cercandoCopertine = false;
/* da cercare: mai cercata, oppure una locandina di film/serie trovata col vecchio metodo (spesso sbagliata) */
const copertinaDaCercare = (x) => ["film", "libro", "serie"].includes(x.tipo) && (
  (!x.extra?.copertina && !x.extra?.copertina_cercata) ||
  (x.tipo !== "libro" && !x.extra?.copertina_da && /^https?:/.test(x.extra?.copertina || "")));
async function cercaCopertineMancanti(lista, dopo) {
  if (!copertineAttive() || cercandoCopertine || !navigator.onLine) return;
  const tutte = lista.filter(copertinaDaCercare), daFare = tutte.slice(0, 12);
  if (!daFare.length) return;
  cercandoCopertine = true;
  let trovate = 0, saltate = 0;
  try {
    for (const x of daFare) {
      const c = await window.Copertine.migliore(x.tipo, x.titolo, x.autore);
      if (c === null) { saltate++; continue; }   // servizio non raggiungibile: riproverò la prossima volta
      // rileggo la voce aggiornata, così non cancello un commento o un voto aggiunto nel frattempo
      const ora = (await api(`/api/diario?tipo=${x.tipo}`, { fresco: true })).find((y) => y.id === x.id);
      if (!ora || !copertinaDaCercare(ora)) continue;
      // meglio la locandina col titolo che una copertina sbagliata: se non sono sicuro non metto niente
      await api(`/api/diario/${x.id}`, { method: "PUT", json: { ...ora, extra: { ...(ora.extra || {}), copertina: c ? c.url : null, copertina_cercata: true, copertina_da: "auto" } } });
      trovate++;
      await window.Copertine.attesa(800);
    }
  } finally { cercandoCopertine = false; }
  if (trovate && dopo && location.hash.startsWith("#/diario") && !$(".velo")) dopo();
}

function sceltaCopertina(x, dopo) {
  const libro = x.tipo === "libro";
  const v = foglio(`<h3>🖼️ Copertina · ${esc(x.titolo)} ${xBtn}</h3>
    <form id="cop-cerca" class="cop-cerca"><input type="search" id="cop-q" value="${esc(x.titolo)}" autocomplete="off" enterkeyhint="search" aria-label="Cerca"><button class="btn sec">Cerca</button></form>
    <p class="muted small" style="margin:6px 0 10px">${libro ? "Puoi aggiungere l'autore." : "Se è quello sbagliato aggiungi l'anno, es. “Dune 1984”."} Tocca quella giusta.</p>
    <div class="copertine cop-scelta" id="cop-lista"><div class="muted small">Ricerca in corso…</div></div>
    <div class="riga" style="margin-top:12px"><button class="btn sec" id="cop-foto">📷 Usa una mia foto</button>${x.extra?.copertina ? `<button class="btn danger" id="cop-togli">Togli</button>` : ""}</div>`);
  const salva = async (url) => {
    await api(`/api/diario/${x.id}`, { method: "PUT", json: { ...x, extra: { ...(x.extra || {}), copertina: url, copertina_cercata: true, copertina_da: "scelta" } } });
    v.chiudi(); toast(url ? "🖼️ Copertina aggiornata" : "Copertina tolta"); if (dopo) dopo();
  };
  let giro = 0;
  const cerca = (testo) => {
    const mio = ++giro;
    $("#cop-lista", v).innerHTML = `<div class="muted small">Ricerca in corso…</div>`;
    window.Copertine.cerca(x.tipo, testo, x.autore).then((c) => {
      if (mio !== giro) return;
      c = c || [];
      $("#cop-lista", v).innerHTML = c.length ? c.map((k, i) => `<button type="button" data-i="${i}"><img src="${esc(k.url)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"><small>${esc(k.fonte)}</small></button>`).join("")
        : `<div class="muted small">Non ho trovato copertine${navigator.onLine ? ". Prova con il titolo originale o con l'anno" : " (sei senza connessione)"}. Puoi anche usare una tua foto.</div>`;
      $$("#cop-lista [data-i]", v).forEach((b) => (b.onclick = () => salva(c[+b.dataset.i].url)));
    });
  };
  cerca(x.titolo);
  $("#cop-cerca", v).onsubmit = (e) => { e.preventDefault(); const t = $("#cop-q", v).value.trim(); if (t) { $("#cop-q", v).blur(); cerca(t); } };
  $("#cop-foto", v).onclick = () => {
    const inp = $("#file-input"); inp.value = ""; inp.accept = "image/*"; inp.removeAttribute("capture");
    inp.onchange = async () => { if (inp.files[0]) salva(await window.Copertine.riduci(inp.files[0])); };
    inp.click();
  };
  $("#cop-togli", v) && ($("#cop-togli", v).onclick = () => salva(null));
}

/* ------------------------------------------------------------------ grafici */
function ultimiMesi(n = 12) {
  const o = new Date(), out = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(o.getFullYear(), o.getMonth() - i, 1); out.push({ k: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, nome: `${MESI[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, breve: MESI[d.getMonth()] }); }
  return out;
}
function graficoVoti(el, esami) {
  const fatti = esami.map((x) => ({ x, c: esameCalcolato(x.extra) })).filter((e) => e.c.completo && !e.c.idoneita)
    .sort((a, b) => (a.x.data || a.x.creato || "").localeCompare(b.x.data || b.x.creato || ""));
  if (fatti.length < 2) { el.closest(".grafico-card")?.remove(); return; }
  let somma = 0, cfu = 0;
  const media = fatti.map((e) => { somma += e.c.voto * e.c.cfu; cfu += e.c.cfu; return somma / cfu; });
  window.Grafici.linea(el, {
    categorie: fatti.map((e) => (e.x.data ? dataIt(e.x.data).replace(/ \d{4}$/, "") : "")),
    etichette: fatti.map((e) => e.x.titolo),
    serie: [{ nome: "Voto", slot: 1, tipo: "punti", valori: fatti.map((e) => e.c.voto) }, { nome: "Media ponderata", slot: 2, tipo: "linea", valori: media }],
    yMin: 18, yMax: 30, tickY: [18, 22, 26, 30],
    formato: (v, asse) => (asse || Number.isInteger(v) ? String(Math.round(v * 100) / 100).replace(".", ",") : dec(v, 2)),
    titoloTabella: "Vedi i voti in tabella",
  });
}
function graficoAcquisti(el, acquisti) {
  const mesi = ultimiMesi(12);
  const speso = mesi.map((m) => acquisti.filter((x) => (x.data || "").startsWith(m.k)).reduce((a, x) => a + (x.extra?.prezzo || 0), 0));
  const incassato = mesi.map((m) => acquisti.filter((x) => (x.extra?.data_vendita || "").startsWith(m.k)).reduce((a, x) => a + (x.extra?.vendita || 0), 0));
  const primo = mesi.findIndex((_, i) => speso[i] || incassato[i]);
  if (primo < 0) { el.closest(".grafico-card")?.remove(); return; }
  const da = Math.min(primo, mesi.length - 6);
  window.Grafici.colonne(el, {
    categorie: mesi.slice(da).map((m) => m.nome), etichettaCategoria: (c) => c.split(" ")[0],
    serie: [{ nome: "Speso", slot: 1, valori: speso.slice(da) }, { nome: "Incassato", slot: 2, valori: incassato.slice(da) }],
    formato: (v, asse) => (asse && v >= 1000 ? Math.round(v / 100) / 10 + "K" : euro(v)), titoloTabella: "Vedi i numeri mese per mese",
  });
}
function graficoVita(el, diario) {
  const mesi = ultimiMesi(12);
  const conta = (tipo) => mesi.map((m) => diario.filter((x) => x.tipo === tipo && (x.data || x.creato || "").startsWith(m.k)).length);
  const serie = [{ nome: "Film", slot: 1, valori: conta("film") }, { nome: "Libri", slot: 2, valori: conta("libro") }, { nome: "Serie TV", slot: 3, valori: conta("serie") }];
  const primo = mesi.findIndex((_, i) => serie.some((x) => x.valori[i]));
  if (primo < 0) { el.closest(".grafico-card")?.remove(); return; }
  const da = Math.min(primo, mesi.length - 6);
  serie.forEach((x) => (x.valori = x.valori.slice(da)));
  window.Grafici.colonne(el, { categorie: mesi.slice(da).map((m) => m.nome), etichettaCategoria: (c) => c.split(" ")[0], serie, formato: (v) => String(Math.round(v)), titoloTabella: "Vedi i numeri mese per mese" });
}

function htmlBilancio(b, filtro) {
  return `<div class="bilancio">
    <div class="bil-top"><div><div class="bil-et">Bilancio complessivo</div><div class="bil-num ${b.saldo >= 0 ? "su" : "giu"}">${segno(b.saldo)}</div>
      <div class="bil-sub">Spesi ${euro(b.speso)} · incassati ${euro(b.incassato)}</div></div><div class="bil-ico">${svg("euro")}</div></div>
    <div class="bil-griglia">
      <div><div class="bil-et">Comprato e rivenduto</div><div class="bil-n ${b.guadagno >= 0 ? "su" : "giu"}">${segno(b.guadagno)}</div><div class="bil-sub">${b.nRiv} cos${b.nRiv === 1 ? "a" : "e"}: ${euro(b.spesoRiv)} → ${euro(b.incassatoRiv)}</div></div>
      <div><div class="bil-et">Ancora da vendere</div><div class="bil-n">${euro(b.magazzino)}</div><div class="bil-sub">${b.nMag} cos${b.nMag === 1 ? "a" : "e"} pagat${b.nMag === 1 ? "a" : "e"}</div></div>
    </div></div>
    <div class="filtri">${[["tutti", "Tutti"], ["da-vendere", "Da vendere"], ["venduti", "Venduti"]].map(([k, n]) => `<button class="chip ${filtro === k ? "on" : ""}" data-filtro="${k}">${n}</button>`).join("")}</div>`;
}
function htmlStatEsami(st) {
  return `<div class="bilancio">
    <div class="bil-top"><div><div class="bil-et">Media ${st.ponderata ? "ponderata" : ""}</div><div class="bil-num" data-conta="${st.ponderata ?? st.media ?? ""}" data-dec="2">${dec(st.ponderata ?? st.media)}</div>
      <div class="bil-sub">${st.n} esam${st.n === 1 ? "e" : "i"} superat${st.n === 1 ? "o" : "i"}${st.lodi ? ` · ${st.lodi} lod${st.lodi === 1 ? "e" : "i"} ✨` : ""}${st.inCorso ? ` · ${st.inCorso} in corso` : ""}${st.idonei ? ` · ${st.idonei} idoneit${st.idonei === 1 ? "à" : "à"} ✓` : ""}</div></div><div class="bil-ico">🎓</div></div>
    <div class="bil-griglia">
      <div><div class="bil-et">Media aritmetica</div><div class="bil-n">${dec(st.media)}</div></div>
      <div><div class="bil-et">Crediti</div><div class="bil-n">${st.cfu || "—"}</div></div>
      <div><div class="bil-et">Base di laurea</div><div class="bil-n">${dec(st.base, 1)}</div><div class="bil-sub">su 110</div></div>
    </div></div>`;
}

function modificaVoceDiario(x, dopo) {
  if (x.tipo === "esame") return modificaEsame(x, dopo);
  if (x.tipo === "acquisto") return modificaVoceSpeciale(x, dopo);
  const comp = x.tipo === "compleanno", t = TIPI_D[x.tipo], cultura = !!STATI_C[x.tipo];
  let voto = x.voto || 0, stato = x.stato || "";
  const cop = x.extra?.copertina;
  const nuovoTit = { film: "Nuovo film", libro: "Nuovo libro", serie: "Nuova serie", compleanno: "Nuovo compleanno" }[x.tipo];
  const v = foglio(`<h3>${x.id ? esc(x.titolo) : nuovoTit} ${xBtn}</h3>
    ${x.id && !comp ? `<div class="scheda-cop"><button type="button" id="cambia-cop" class="cop-grande">${cop ? `<img src="${esc(cop)}" alt="" referrerpolicy="no-referrer">` : htmlCopertina(x)}<i>${cop ? "Cambia copertina" : "Scegli la copertina"}</i></button></div>` : ""}<form id="fd">
    <label class="campo"><span>${comp ? "Nome" : "Titolo"}</span><input type="text" name="titolo" value="${esc(x.titolo || "")}" required placeholder="${comp ? "Es. Marco Rossi" : x.tipo === "libro" ? "Es. Il nome della rosa" : x.tipo === "film" ? "Es. Interstellar" : "Es. The Bear"}" autocomplete="off"></label>
    ${comp ? `<div class="riga"><label class="campo"><span>Giorno</span><select name="giorno">${Array.from({ length: 31 }, (_, i) => `<option ${x.giorno === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>
      <label class="campo" style="flex:2"><span>Mese</span><select name="mese">${MESI_L.map((m, i) => `<option value="${i + 1}" ${x.mese === i + 1 ? "selected" : ""}>${m}</option>`).join("")}</select></label>
      <label class="campo"><span>Anno <i class="muted">(facolt.)</i></span><input type="number" name="anno" inputmode="numeric" min="1900" max="2100" value="${x.anno || ""}"></label></div>`
    : `${x.tipo === "libro" ? `<label class="campo"><span>Autore</span><input type="text" name="autore" value="${esc(x.autore || "")}" autocomplete="off"></label>` : ""}
      ${cultura ? `<div class="campo"><span>A che punto sei</span><div class="segmento ${STATI_C[x.tipo].length === 3 ? "tre" : ""}" id="stato-sc">${STATI_C[x.tipo].map(([k]) => `<button type="button" data-st="${k}">${STATO_UNO[x.tipo][k]}</button>`).join("")}</div></div>` : ""}
      ${x.tipo === "film" || x.tipo === "serie" ? `<div id="punto" class="punto-box">
        <div class="ap-et">Dove sei arrivato</div>
        ${x.tipo === "serie" ? `<div class="riga">
          <label class="campo"><span>Stagione</span><div class="passo-num"><button type="button" data-meno="stagione" aria-label="Stagione precedente">−</button><input type="number" name="p_stagione" inputmode="numeric" min="1" max="99" value="${x.extra?.punto?.stagione ?? 1}"><button type="button" data-piu="stagione" aria-label="Stagione successiva">＋</button></div></label>
          <label class="campo"><span>Puntata</span><div class="passo-num"><button type="button" data-meno="episodio" aria-label="Puntata precedente">−</button><input type="number" name="p_episodio" inputmode="numeric" min="1" max="999" value="${x.extra?.punto?.episodio ?? 1}"><button type="button" data-piu="episodio" aria-label="Puntata successiva">＋</button></div></label></div>` : ""}
        <label class="campo"><span>${x.tipo === "serie" ? "Minuto della puntata" : "Minuto a cui sei arrivato"} <i class="muted">(es. 1:12 o 72)</i></span><input type="text" name="p_minuto" inputmode="numeric" value="${x.extra?.punto?.minuto ? `${Math.floor(x.extra.punto.minuto / 60)}:${String(x.extra.punto.minuto % 60).padStart(2, "0")}` : ""}" placeholder="0:00" autocomplete="off"></label>
        ${x.tipo === "serie" ? `<button type="button" class="chip" id="p-finita">Puntata finita: passa alla prossima</button>` : ""}
      </div>` : ""}
      <div id="solo-fatto">
        <label class="campo"><span id="et-quando">${x.tipo === "libro" ? "Finito il" : "Visto il"}</span><input type="date" name="data" value="${esc(x.data || "")}"></label>
        <div class="campo"><span>Quanto ti è piaciuto</span><div class="stelle-input" id="si">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-s="${n}" aria-label="${n} stell${n === 1 ? "a" : "e"}">★</button>`).join("")}</div></div>
      </div>
      <label class="campo"><span>Note <i class="muted">(facoltativo)</i></span><textarea name="commento" placeholder="${x.tipo === "libro" ? "Una frase che ti è rimasta, a chi lo consiglieresti…" : "Cosa ti è piaciuto? Con chi l'hai visto? Chi te l'ha consigliato?"}">${esc(x.commento || "")}</textarea></label>`}
    <button class="btn block">Salva</button>
    ${x.id ? `<button type="button" class="btn danger block" id="del" style="margin-top:8px">Elimina</button>` : ""}
    ${x.id && comp ? `<button type="button" class="btn sec block" id="cal1" style="margin-top:8px">Promemoria ogni anno nel Calendario</button>` : ""}</form>`);
  const mostraStato = () => {
    if (!cultura) return;
    $$("#stato-sc button", v).forEach((b) => b.classList.toggle("on", b.dataset.st === stato));
    $("#solo-fatto", v).hidden = stato === "da vedere" || stato === "da leggere";
    if ($("#punto", v)) $("#punto", v).hidden = stato !== "in corso";
    $("#et-quando", v).textContent = stato === "in corso" ? (x.tipo === "libro" ? "Iniziato il" : "Iniziata il") : x.tipo === "libro" ? "Finito il" : "Visto il";
  };
  if (cultura) {
    $("#stato-sc", v).onclick = (ev) => {
      const b = ev.target.closest("[data-st]"); if (!b) return;
      stato = b.dataset.st;
      if (!stato && !v.querySelector("[name=data]").value) v.querySelector("[name=data]").value = oggiIso();
      mostraStato();
    };
    mostraStato();
  }
  $("#cambia-cop", v) && ($("#cambia-cop", v).onclick = () => { v.chiudi(); sceltaCopertina(x, dopo); });
  if ($("#punto", v)) {
    const campo = (k) => v.querySelector(`[name=p_${k}]`);
    $("#punto", v).onclick = (ev) => {
      const b = ev.target.closest("[data-piu],[data-meno]"); if (b) { const k = b.dataset.piu || b.dataset.meno, c = campo(k); c.value = Math.max(1, (+c.value || 1) + (b.dataset.piu ? 1 : -1)); if (k === "stagione" && b.dataset.piu) campo("episodio").value = 1; }
      if (ev.target.closest("#p-finita")) { campo("episodio").value = (+campo("episodio").value || 0) + 1; campo("minuto").value = ""; toast(`Ora sei alla puntata ${campo("episodio").value}`); }
    };
  }

  const disegnaStelle = () => $$("#si button", v).forEach((b) => b.classList.toggle("on", +b.dataset.s <= voto));
  if (!comp) { disegnaStelle(); $("#si", v).onclick = (e) => { const s = e.target.dataset.s; if (s) { voto = voto === +s ? 0 : +s; disegnaStelle(); } }; }
  $("#fd", v).onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    const lista = stato === "da vedere" || stato === "da leggere";
    for (const k of Object.keys(d)) if (k.startsWith("p_")) delete d[k];
    const fd = new FormData(e.target);
    const punto = stato === "in corso" && (x.tipo === "film" || x.tipo === "serie") ? Object.fromEntries(Object.entries({
      stagione: x.tipo === "serie" ? +fd.get("p_stagione") || null : null, episodio: x.tipo === "serie" ? +fd.get("p_episodio") || null : null, minuto: leggiMinuto(fd.get("p_minuto")) }).filter(([, v]) => v != null)) : null;
    const dati = { ...x, ...d, stato: cultura ? stato : x.stato || "", data: lista ? null : d.data ?? x.data, voto: comp || lista ? null : voto || null, giorno: d.giorno ? +d.giorno : null, mese: d.mese ? +d.mese : null, anno: d.anno ? +d.anno : null };
    // titolo cambiato: la copertina trovata da sola non vale più, la ricerco per il nuovo titolo
    const ricerca = x.id && ["film", "libro", "serie"].includes(x.tipo) && d.titolo && d.titolo.trim() !== x.titolo && x.extra?.copertina_da !== "scelta" && !/^data:/.test(x.extra?.copertina || "");
    if (x.tipo === "film" || x.tipo === "serie") { dati.extra = { ...(x.extra || {}) }; if (punto && Object.keys(punto).length) dati.extra.punto = punto; else if (stato !== "in corso") delete dati.extra.punto; else delete dati.extra.punto; }
    if (ricerca) dati.extra = { ...(dati.extra || x.extra || {}), copertina: null, copertina_cercata: false, copertina_da: "auto" };
    try {
      const r = await api(x.id ? `/api/diario/${x.id}` : "/api/diario", { method: x.id ? "PUT" : "POST", json: dati }); v.remove(); toast("Salvato"); dopo && dopo();
      if (ricerca) cercaCopertineMancanti([{ ...dati, ...(r && r.id ? r : {}) }], dopo);
    }
    catch (err) { toast("⚠️ " + err.message); }
  };
  $("#del", v) && ($("#del", v).onclick = async () => {
    if (!(await conferma(`Eliminare ${x.titolo}?`, "Elimina", "Lo togli dal diario."))) return;
    await api(`/api/diario/${x.id}`, { method: "DELETE" }); v.remove(); toast("Eliminato"); dopo && dopo();
  });
  $("#cal1", v) && ($("#cal1", v).onclick = () => apriIcsCompleanni([x]));
}


function modificaVoceSpeciale(x, dopo) {
  const t = TIPI_D[x.tipo], e = x.extra || {}, esame = x.tipo === "esame";
  const v = foglio(`<h3>${t.ico} ${x.id ? esc(x.titolo) : esame ? "Nuovo esame" : "Nuovo acquisto"} ${xBtn}</h3><form id="fs">
    <label class="campo"><span>${esame ? "Materia" : "Cosa"}</span><input type="text" name="titolo" value="${esc(x.titolo || "")}" required placeholder="${esame ? "Es. Analisi 1" : "Es. Maglia Nike"}"></label>
    ${esame ? `<div class="campo"><span>Valutazione</span><div class="scelta-gruppo tre" id="valutazione">
        <button type="button" data-val="voto" class="${!e.moduli?.length && !e.esito ? "on" : ""}"><span>🔢</span>Voto</button>
        <button type="button" data-val="moduli" class="${e.moduli?.length ? "on" : ""}"><span>🧩</span>A moduli</button>
        <button type="button" data-val="idoneita" class="${e.esito ? "on" : ""}"><span>✅</span>Idoneità</button></div></div>
      <div id="blocco-idoneita" ${e.esito ? "" : "hidden"}><div class="riga"><label class="campo"><span>Esito</span><select name="esito"><option value="idoneo">✅ Idoneo</option><option value="non idoneo" ${e.esito === "non idoneo" ? "selected" : ""}>❌ Non idoneo</option></select></label>
        <label class="campo"><span>Crediti (CFU)</span><input type="number" name="cfu_id" inputmode="numeric" min="0" max="30" value="${e.esito ? e.cfu ?? "" : ""}" placeholder="es. 3"></label></div>
        <p class="small muted" style="margin:-4px 4px 12px">Le idoneità (inglese, obblighi formativi…) contano nei crediti ma non nella media.</p></div>
      <div id="classico" ${e.moduli?.length || e.esito ? "hidden" : ""}><div class="riga"><label class="campo"><span>Voto</span><select name="voto">${Array.from({ length: 13 }, (_, i) => 18 + i).map((n) => `<option ${(e.voto || 30) === n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label class="campo"><span>Crediti (CFU)</span><input type="number" name="cfu" inputmode="numeric" min="1" max="30" value="${e.cfu ?? 6}"></label></div>
        <label class="switch"><span>✨ Con lode</span><input type="checkbox" name="lode" ${e.lode ? "checked" : ""}></label></div>
      <div id="blocco-moduli" ${e.moduli?.length && !e.esito ? "" : "hidden"}><div id="lista-moduli"></div>
        <button type="button" class="link-btn" id="agg-modulo">＋ Aggiungi modulo</button><div id="tot-moduli" class="totale-moduli"></div></div>
      <label class="campo"><span>Data</span><input type="date" name="data" value="${esc(x.data || "")}"></label>`
    : `<label class="campo"><span>Categoria</span><select name="categoria">${Object.entries(CATEGORIE_ACQ).map(([k, n]) => `<option value="${k}" ${(e.categoria || "altro") === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <div class="riga"><label class="campo"><span>🛒 Pagato (€)</span><input type="number" name="prezzo" inputmode="decimal" step="0.01" min="0" value="${e.prezzo ?? ""}"></label>
        <label class="campo"><span>Il</span><input type="date" name="data" value="${esc(x.data || "")}"></label></div>
      <label class="switch"><span>💰 L'ho venduto</span><input type="checkbox" id="venduto" ${e.vendita != null ? "checked" : ""}></label>
      <div class="riga" id="riga-vendita" ${e.vendita != null ? "" : "hidden"}><label class="campo"><span>Venduto a (€)</span><input type="number" name="vendita" inputmode="decimal" step="0.01" min="0" value="${e.vendita ?? ""}"></label>
        <label class="campo"><span>Il</span><input type="date" name="data_vendita" value="${esc(e.data_vendita || oggiIso())}"></label></div>
      <div id="anteprima-diff" class="muted small" style="margin:-4px 4px 10px"></div>`}
    <label class="campo"><span>Note</span><textarea name="commento" placeholder="${esame ? "Es. professore, com'è andata…" : "Es. taglia, dove l'hai comprato, a chi l'hai venduto…"}">${esc(x.commento || "")}</textarea></label>
    <button class="btn block">Salva</button>
    ${x.id ? `<button type="button" class="btn danger block" id="del" style="margin-top:8px">🗑️ Elimina</button>` : ""}</form>`);
  const f = $("#fs", v);
  const diff = () => {
    if (esame || !$("#venduto", v).checked) { $("#anteprima-diff", v) && ($("#anteprima-diff", v).textContent = ""); return; }
    const p = parseFloat(f.prezzo.value), ve = parseFloat(f.vendita.value);
    $("#anteprima-diff", v).innerHTML = !isNaN(p) && !isNaN(ve) ? `Risultato: <b class="${ve - p >= 0 ? "su" : "giu"}">${segno(ve - p)}</b>` : "";
  };
  let moduli = esame ? (e.moduli || []).map((m) => ({ ...m })) : [];
  const opzVoto = (vv) => `<option value="">—</option>` + Array.from({ length: 13 }, (_, i) => 18 + i).map((n) => `<option ${vv === n ? "selected" : ""}>${n}</option>`).join("");
  const leggiModuli = () => $$(".modulo", v).map((el, i) => ({ nome: $("[data-k=nome]", el).value.trim() || `Modulo ${i + 1}`, cfu: +$("[data-k=cfu]", el).value || 6,
    voto: +$("[data-k=voto]", el).value || null, lode: $("[data-k=lode]", el).checked, data: $("[data-k=data]", el).value || null }));
  const totale = () => {
    const c = esameCalcolato({ moduli: leggiModuli() });
    $("#tot-moduli", v).innerHTML = `Totale <b>${c.cfu} CFU</b> · ${c.completo ? `voto finale <b>${dec(c.voto, 2)}</b>${c.lode ? " e lode ✨" : ""}` : `superati ${c.fatti}/${c.totali}: il voto finale arriva quando li hai passati tutti`}`;
  };
  const disegnaModuli = () => {
    $("#lista-moduli", v).innerHTML = moduli.map((m, i) => `<div class="modulo"><div class="riga"><input type="text" data-k="nome" value="${esc(m.nome || `Modulo ${i + 1}`)}" style="flex:3">
      <label class="mini-cfu"><input type="number" data-k="cfu" inputmode="numeric" min="1" max="30" value="${m.cfu || 6}"><span>CFU</span></label>
      ${moduli.length > 1 ? `<button type="button" class="iconbtn" data-togli="${i}" aria-label="Togli">✕</button>` : ""}</div>
      <div class="riga"><select data-k="voto">${opzVoto(m.voto)}</select><label class="mini-lode"><input type="checkbox" data-k="lode" ${m.lode ? "checked" : ""}> lode</label>
      <input type="date" data-k="data" value="${esc(m.data || "")}" style="flex:2"></div></div>`).join("");
    totale();
  };
  if (esame) {
    $("#valutazione", v).onclick = (ev) => {
      const b = ev.target.closest("[data-val]"); if (!b) return;
      $$("#valutazione button", v).forEach((x) => x.classList.toggle("on", x === b));
      const val = b.dataset.val, on = val === "moduli";
      $("#classico", v).hidden = val !== "voto"; $("#blocco-moduli", v).hidden = !on; $("#blocco-idoneita", v).hidden = val !== "idoneita";
      if (on && !moduli.length) {
        const c = +f.cfu.value || 12, n = c > 6 && c % 6 === 0 ? c / 6 : 2;
        moduli = Array.from({ length: n }, (_, i) => ({ nome: `Modulo ${i + 1}`, cfu: 6 }));
      }
      if (on) disegnaModuli();
    };
    $("#agg-modulo", v).onclick = () => { moduli = leggiModuli(); moduli.push({ nome: `Modulo ${moduli.length + 1}`, cfu: 6 }); disegnaModuli(); };
    $("#lista-moduli", v).addEventListener("click", (ev) => { const t = ev.target.closest("[data-togli]"); if (t) { moduli = leggiModuli(); moduli.splice(+t.dataset.togli, 1); disegnaModuli(); } });
    $("#lista-moduli", v).addEventListener("input", totale);
    $("#lista-moduli", v).addEventListener("change", totale);
    if (moduli.length) disegnaModuli();
  }
  if (!esame) {
    $("#venduto", v).onchange = (ev) => { $("#riga-vendita", v).hidden = !ev.target.checked; diff(); };
    f.prezzo.oninput = diff; f.vendita.oninput = diff; diff();
  }
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    const val = esame ? $("#valutazione .on", v)?.dataset.val || "voto" : null;
    const extra = esame ? (val === "moduli" ? { moduli: leggiModuli() } : val === "idoneita" ? { esito: d.esito, cfu: d.cfu_id === "" ? null : +d.cfu_id } : { voto: +d.voto, lode: !!d.lode, cfu: d.cfu ? +d.cfu : 6 })
      : { categoria: d.categoria, prezzo: d.prezzo === "" ? null : +d.prezzo, vendita: $("#venduto", v).checked && d.vendita !== "" ? +d.vendita : null, data_vendita: $("#venduto", v).checked ? d.data_vendita : null };
    try {
      await api(x.id ? `/api/diario/${x.id}` : "/api/diario", { method: x.id ? "PUT" : "POST", json: { ...x, titolo: d.titolo, data: d.data || null, commento: d.commento, extra } });
      v.chiudi(); toast("✅ Salvato"); if (dopo) dopo();
    } catch (err) { toast("⚠️ " + err.message); }
  };
  $("#del", v) && ($("#del", v).onclick = async () => {
    if (!(await conferma(`Eliminare “${x.titolo}”?`))) return;
    await api(`/api/diario/${x.id}`, { method: "DELETE" }); v.chiudi(); toast("🗑️ Eliminato"); if (dopo) dopo();
  });
}

/* Importa i compleanni dall'app Promemoria (tramite un Comando Rapido che li copia negli appunti) */
const istruzioniPromemoria = () => `
  ${passo(1, `Apri <b>Comandi Rapidi</b> → <b>+</b> → chiamalo ${cod("Esporta compleanni")}`)}
  ${passo(2, `Aggiungi l'azione <b>Trova promemoria</b>. Tocca <b>Aggiungi filtro</b> → <b>Elenco</b> → <b>è</b> → scegli la tua lista <b>Compleanni</b>.`)}
  ${passo(3, `Aggiungi <b>Ripeti con ognuno</b>.`)}
  ${passo(4, `Dentro la ripetizione aggiungi l'azione <b>Testo</b>. Nel riquadro inserisci la variabile <b>Elemento ripetizione</b>, scrivi <b>&nbsp;|&nbsp;</b> (barra verticale), poi inserisci di nuovo <b>Elemento ripetizione</b>: toccala, scegli <b>Data di scadenza</b> e come formato <b>ISO 8601</b>.`)}
  ${passo(5, `Dopo <b>Fine ripetizione</b> aggiungi <b>Combina testo</b> con <b>Nuova riga</b>, poi <b>Copia negli appunti</b>.`)}
  ${passo(6, `Tocca <b>▶︎</b> per avviarlo e consenti l'accesso ai Promemoria. Torna qui e tocca <b>Incolla</b>.`)}`;

function importaCompleanni(dopo) {
  let righe = [], esistenti = [];
  const v = foglio(`<h3>📥 Importa compleanni ${xBtn}</h3>
    <p class="muted small" style="margin-top:-6px">Porta qui i compleanni dall'app <b>Promemoria</b> senza riscriverli.</p>
    <details class="card"><summary><span class="sum-ico">⚙️</span><span>Come copiarli dai Promemoria<br><span class="small muted">Una volta sola, circa 2 minuti</span></span></summary><div class="dentro">${istruzioniPromemoria()}</div></details>
    <button class="btn block" id="incolla">📋 Incolla dagli appunti</button>
    <textarea id="testo-imp" placeholder="…oppure incolla o scrivi qui, uno per riga. Es.&#10;Marco Rossi 6 agosto&#10;Compleanno Giulia | 2027-12-03" style="margin-top:10px;min-height:90px"></textarea>
    <div id="anteprima-imp"></div>`);
  const ta = $("#testo-imp", v), prev = $("#anteprima-imp", v);
  api("/api/diario?tipo=compleanno").then((l) => { esistenti = l; if (ta.value.trim()) disegna(); });
  const opzG = (g) => `<option value="">–</option>` + Array.from({ length: 31 }, (_, i) => `<option ${g === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("");
  const opzM = (m) => `<option value="">–</option>` + MESI_L.map((x, i) => `<option value="${i + 1}" ${m === i + 1 ? "selected" : ""}>${x}</option>`).join("");
  const disegna = () => {
    righe = window.ScrignoChat.leggiCompleanni(ta.value);
    if (!righe.length) { prev.innerHTML = ""; return; }
    prev.innerHTML = `<div class="sezione"><h2>Ho trovato ${righe.length} compleann${righe.length === 1 ? "o" : "i"}</h2></div>
      <p class="small muted" style="margin:-4px 4px 8px">Controlla nomi e date; dove manca la data sceglila tu.</p>
      <div class="lista imp">${righe.map((r, i) => {
        const gia = esistenti.find((x) => x.titolo.toLowerCase() === r.nome.toLowerCase());
        return `<div class="imp-riga" data-i="${i}"><input type="checkbox" checked data-k="ok">
          <div style="flex:1;min-width:0"><input type="text" value="${esc(r.nome)}" data-k="nome">${gia ? `<span class="tag">già presente: verrà aggiornato</span>` : ""}</div>
          <select data-k="giorno">${opzG(r.giorno)}</select><select data-k="mese">${opzM(r.mese)}</select></div>`;
      }).join("")}</div>
      <button class="btn block" id="importa" style="margin-top:12px">Importa</button>`;
    $("#importa", v).onclick = salva;
  };
  const salva = async () => {
    const scelti = $$(".imp-riga", v).map((el) => ({ el, r: righe[+el.dataset.i] })).filter(({ el }) => $("[data-k=ok]", el).checked)
      .map(({ el, r }) => ({ ...r, nome: $("[data-k=nome]", el).value.trim(), giorno: +$("[data-k=giorno]", el).value || null, mese: +$("[data-k=mese]", el).value || null }));
    const senza = scelti.filter((x) => !x.nome || !x.giorno || !x.mese);
    if (senza.length) return toast(`⚠️ Manca la data per: ${senza.map((x) => x.nome || "?").join(", ")}`, 4000);
    const salvati = [];
    for (const x of scelti) {
      const gia = esistenti.find((y) => y.titolo.toLowerCase() === x.nome.toLowerCase());
      const voce = { tipo: "compleanno", titolo: x.nome, giorno: x.giorno, mese: x.mese, anno: x.anno || gia?.anno || null };
      salvati.push(gia ? await api(`/api/diario/${gia.id}`, { method: "PUT", json: { ...gia, ...voce } }) : await api("/api/diario", { method: "POST", json: voce }));
    }
    v.chiudi();
    if (dopo) dopo();
    notificheCompleanni(salvati, true);
  };
  ta.oninput = disegna;
  $("#incolla", v).onclick = async () => {
    try { ta.value = await navigator.clipboard.readText(); disegna(); if (!righe.length) toast("Negli appunti non ho trovato compleanni"); }
    catch { ta.focus(); toast("Tieni premuto nel riquadro e scegli “Incolla”", 3500); }
  };
}

/* Notifiche dei compleanni: eventi annuali nel Calendario dell'iPhone */
function notificheCompleanni(lista, importati) {
  const v = foglio(`<div style="text-align:center"><div style="font-size:54px">${importati ? "✅" : "🔔"}</div>
    <h3 style="justify-content:center">${importati ? `${lista.length} compleanni importati` : "Notifiche dei compleanni"}</h3></div>
    <p class="muted" style="margin-top:-6px">Per ricevere la <b>notifica</b> ogni anno, come con Promemoria, aggiungili al <b>Calendario</b>: alle 9 del giorno del compleanno (e la sera prima) l'iPhone ti avvisa.</p>
    <button class="btn block" id="cal">📲 Aggiungi ${lista.length === 1 ? "al" : `tutti e ${lista.length} al`} Calendario</button>
    <div class="card small" style="margin-top:12px">
      ${passo(1, "Tocca il pulsante qui sopra, poi <b>Aggiungi tutti</b> e scegli il calendario.")}
      ${passo(2, "Controlla nel Calendario che compaiano, ad esempio aprendo il giorno di un compleanno: devono avere la scritta “Ripeti: ogni anno”.")}
      ${passo(3, "Solo dopo cancellali dall'app <b>Promemoria</b>.")}
      <p class="muted" style="margin:8px 0 0">Per sicurezza imposta anche: <b>Impostazioni → App → Calendario → Avvisi predefiniti → Eventi di tutto il giorno → Il giorno dell'evento (09:00)</b>.</p></div>
    <button class="btn sec block" data-chiudi style="margin-top:10px">Lo faccio dopo</button>`);
  $("#cal", v).onclick = () => { memo.set("comp-cal", String(lista.length)); apriIcsCompleanni(lista); };
}

/* Compleanni nel Calendario dell'iPhone: evento che si ripete ogni anno, con avviso il giorno prima e il giorno stesso alle 9 */
function apriIcsCompleanni(lista) {
  const e = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  const anno = new Date().getFullYear();
  const r = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LifeApp//IT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const x of lista) {
    const g = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    const d0 = new Date(anno, x.mese - 1, x.giorno), d1 = new Date(anno, x.mese - 1, x.giorno + 1);
    r.push("BEGIN:VEVENT", `UID:compleanno-${x.id}@scrigno`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
      `SUMMARY:${e("🎂 Compleanno di " + x.titolo)}`, `DTSTART;VALUE=DATE:${g(d0)}`, `DTEND;VALUE=DATE:${g(d1)}`, "RRULE:FREQ=YEARLY",
      ...(x.anno ? [`DESCRIPTION:${e("Nato/a nel " + x.anno)}`] : []),
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${e("Domani è il compleanno di " + x.titolo)}`, "TRIGGER:-PT15H", "END:VALARM",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${e("Oggi è il compleanno di " + x.titolo + " 🎂")}`, "TRIGGER:PT9H", "END:VALARM", "END:VEVENT");
  }
  r.push("END:VCALENDAR");
  const file = new File([r.join("\r\n") + "\r\n"], lista.length === 1 ? `Compleanno ${lista[0].titolo}.ics` : "Compleanni.ics", { type: "text/calendar" });
  location.href = URL.createObjectURL(file);
}

/* ================================================================== CHAT */
const AIUTO = ["ho corso 5 km in 28 minuti", "corsa 8 km passo 5:30", "quanti km ho corso?", "panca piana 80 kg per 8", "oggi peso 72,5 kg", "importa i compleanni dai promemoria", "ho comprato una maglia a 40 euro", "ho passato l'esame di Analisi 1 con 28", "esame di Fisica da 12 cfu", "primo modulo di Fisica con 27", "bilancio", "il 6 agosto è il compleanno di Marco Rossi", "stasera ho visto il film After, bellissimo", "ho letto Il nome della rosa di Umberto Eco",
  "il 16 dicembre dentista dalle 10 alle 11", "quando è il compleanno di Marco?", "che film ho visto?"];
const chatStoria = () => { try { return JSON.parse(memo.get("chat") || "[]"); } catch { return []; } };
const chatSalva = (l) => memo.set("chat", JSON.stringify(l.slice(-150)));
let chatAttesa = null;

function htmlMsg(m) {
  const az = (m.azioni || []).map((a) => `<button class="chip" data-az='${esc(JSON.stringify(a))}'>${esc(a.etichetta)}</button>`).join("");
  return `<div class="msg ${m.da}"><div class="bolla">${m.html || esc(m.testo)}</div>${az ? `<div class="msg-az">${az}</div>` : ""}</div>`;
}
function vistaChat(precompila) {
  const storia = chatStoria();
  app.innerHTML = `<div class="top"><h1>Chat<small>Dimmi cosa è successo, al resto penso io</small></h1>
    ${storia.length ? `<button class="iconbtn" id="pulisci" title="Pulisci">🧹</button>` : ""}</div>
    <div id="msgs" class="chat">${storia.length ? storia.map(htmlMsg).join("")
      : htmlMsg({ da: "scrigno", html: `Ciao! 👋 Scrivimi in modo semplice e io lo salvo al posto giusto. Per esempio:`, azioni: AIUTO.map((t) => ({ t: "scrivi", testo: t, etichetta: t })) })}</div>
    <form class="chat-barra" id="cf"><textarea id="ci" rows="1" placeholder="Scrivi o detta… (es. ho visto After)" enterkeyhint="send"></textarea><button class="invia" aria-label="Invia">➤</button></form>`;
  const ci = $("#ci"), msgs = $("#msgs");
  const giu = () => setTimeout(() => scrollTo(0, document.body.scrollHeight), 30);
  giu();
  ci.oninput = () => { ci.style.height = "auto"; ci.style.height = Math.min(ci.scrollHeight, 120) + "px"; };
  ci.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#cf").requestSubmit(); } };
  const aggiungi = (m) => { const l = chatStoria(); l.push(m); chatSalva(l); msgs.insertAdjacentHTML("beforeend", htmlMsg(m)); giu(); };
  const invia = async (testo) => {
    testo = testo.trim(); if (!testo) return;
    if (msgs.querySelector(".msg.scrigno") && !chatStoria().length) msgs.innerHTML = "";
    aggiungi({ da: "io", testo });
    try { aggiungi(await rispondi(testo)); } catch (e) { aggiungi({ da: "scrigno", testo: "⚠️ Non sono riuscito a salvarlo: " + e.message }); }
  };
  $("#cf").onsubmit = (e) => { e.preventDefault(); const t = ci.value; ci.value = ""; ci.style.height = "auto"; invia(t); };
  $("#pulisci") && ($("#pulisci").onclick = async () => { if (await conferma("Cancellare la conversazione?", "Cancella", "Quello che hai salvato resta nel diario.")) { chatSalva([]); vistaChat(); } });
  msgs.onclick = async (e) => {
    const b = e.target.closest("[data-az]"); if (!b) return;
    const a = JSON.parse(b.dataset.az);
    try {
      if (a.t === "scrivi") return invia(a.testo);
      if (a.t === "annulla") { await api(a.url, { method: "DELETE" }); b.closest(".msg-az").remove(); aggiungi({ da: "scrigno", testo: "↩️ Annullato, non l'ho salvato." }); }
      if (a.t === "voto") { const cur = (await api("/api/diario")).find((y) => y.id === a.id) || a.voce; const x = await api(`/api/diario/${a.id}`, { method: "PUT", json: { ...cur, voto: a.v } }); b.closest(".msg-az").remove(); aggiungi({ da: "scrigno", html: `Fatto: <b>${esc(x.titolo)}</b> <span class="stelle">${stelle(a.v)}</span>` }); }
      if (a.t === "apri") location.hash = a.hash;
      if (a.t === "calComp") apriIcsCompleanni([a.voce]);
      if (a.t === "importaComp") importaCompleanni(null);
      if (a.t === "calApp") aggiungiAlCalendario(a.voce);
      if (a.t === "annullaTutti") { for (const u of a.urls) await api(u, { method: "DELETE" }); b.closest(".msg-az").remove(); aggiungi({ da: "scrigno", testo: "↩️ Annullato, non l'ho salvato." }); }
    } catch (err) { toast("⚠️ " + err.message); }
  };
  if (precompila) { history.replaceState(null, "", "#/chat"); invia(precompila); }
  else if (matchMedia("(pointer:fine)").matches) ci.focus();
}

const trova = (lista, testo) => {
  const n = testo.toLowerCase().trim();
  return lista.find((x) => x.titolo.toLowerCase() === n) || lista.find((x) => x.titolo.toLowerCase().includes(n)) || lista.find((x) => n.includes(x.titolo.toLowerCase()));
};
function rispostaVendita(x) {
  const e = x.extra, diff = e.prezzo != null ? e.vendita - e.prezzo : null;
  return { da: "scrigno", html: `💰 Venduto: <b>${esc(x.titolo)}</b><br>Pagato <b>${euro(e.prezzo)}</b> → venduto <b>${euro(e.vendita)}</b>${diff != null ? `<br>Risultato: <b class="${diff >= 0 ? "su" : "giu"}">${segno(diff)}</b> ${diff > 0 ? "🎉" : diff < 0 ? "😕" : ""}` : ""}`,
    azioni: [{ t: "scrivi", testo: "bilancio", etichetta: "📊 Fammi il bilancio" }, { t: "apri", hash: "#/diario/acquisto", etichetta: "💶 Acquisti" }] };
}
async function rispondi(testo) {
  if (chatAttesa) {
    const a = chatAttesa; chatAttesa = null;
    if (a.motivo === "data_compleanno") testo = `compleanno di ${a.nome} il ${testo}`;
    else if (a.motivo === "nome_compleanno") testo = `compleanno di ${testo} il ${a.giorno}/${a.mese}${a.anno ? "/" + a.anno : ""}`;
    else if (a.motivo === "titolo") testo = `${a.tipo === "libro" ? "ho letto" : a.tipo === "serie" ? "ho visto la serie" : "ho visto il film"} ${testo}`;
    else if (a.motivo === "prezzo") { const n = testo.match(/\d+(?:[.,]\d{1,2})?/); if (n) testo = `${a.frase} a ${n[0]} euro`; }
    else if (a.motivo === "prezzo_acquisto") {
      const n = testo.match(/\d+(?:[.,]\d{1,2})?/);
      const x = await api("/api/diario", { method: "POST", json: { tipo: "acquisto", titolo: a.nome, data: null, extra: { prezzo: n ? parseFloat(n[0].replace(",", ".")) : null, vendita: a.prezzo, data_vendita: a.data, categoria: a.categoria } } });
      return rispostaVendita(x);
    }
  }
  const r = window.ScrignoChat.capisci(testo);
  const giorno = (iso) => { const d = new Date(iso + "T00:00"); return `${GIORNI[d.getDay()]} ${d.getDate()} ${MESI_L[d.getMonth()]}`; };

  if (r.azione === "compleanno") {
    const esistenti = await api("/api/diario?tipo=compleanno");
    const gia = esistenti.find((x) => x.titolo.toLowerCase() === r.nome.toLowerCase());
    const voce = { tipo: "compleanno", titolo: r.nome, giorno: r.giorno, mese: r.mese, anno: r.anno || gia?.anno || null };
    const x = gia ? await api(`/api/diario/${gia.id}`, { method: "PUT", json: { ...gia, ...voce } }) : await api("/api/diario", { method: "POST", json: voce });
    const i = infoComp(x);
    return { da: "scrigno", html: `🎂 ${gia ? "Ho aggiornato" : "Ho segnato"} il compleanno di <b>${esc(x.titolo)}</b>: <b>${x.giorno} ${MESI_L[x.mese - 1]}</b>${i.anni ? ` (compirà ${i.anni} anni)` : ""}.<br>${i.g === 0 ? "È oggi! 🎉" : `Mancano ${i.g} giorni.`} Te lo ricorderò ogni anno qui in LifeApp; per l'avviso sull'iPhone mettilo nel Calendario:`,
      azioni: [{ t: "calComp", voce: x, etichetta: "📲 Promemoria annuale nel Calendario" }, ...(gia ? [] : [{ t: "annulla", url: `/api/diario/${x.id}`, etichetta: "↩️ Annulla" }])] };
  }
  if (r.azione === "diario") {
    const x = await api("/api/diario", { method: "POST", json: { tipo: r.tipo, titolo: r.titolo, autore: r.autore, data: r.data, voto: r.voto, commento: r.commento, stato: r.stato } });
    cercaCopertineMancanti([x]);   // la copertina arriva da sola, in sottofondo
    const t = TIPI_D[r.tipo];
    const dove = r.tipo === "libro" ? (r.stato === "in corso" ? "ai libri che stai leggendo" : "ai libri letti") : r.tipo === "serie" ? "alle serie viste" : "ai film visti";
    const azioni = [];
    if (!x.voto) [1, 2, 3, 4, 5].forEach((n) => azioni.push({ t: "voto", id: x.id, v: n, voce: x, etichetta: "★".repeat(n) }));
    azioni.push({ t: "apri", hash: `#/diario/${r.tipo}`, etichetta: `${t.ico} Apri il diario` }, { t: "annulla", url: `/api/diario/${x.id}`, etichetta: "↩️ Annulla" });
    return { da: "scrigno", html: `${t.ico} Aggiunto ${dove}: <b>${esc(x.titolo)}</b>${x.autore ? " di " + esc(x.autore) : ""}<br><span class="muted">${giorno(x.data)}</span>
      ${x.voto ? `<br><span class="stelle">${stelle(x.voto)}</span>` : ""}${x.commento ? `<br>“${esc(x.commento)}”` : ""}${!x.voto ? "<br>Che voto gli dai?" : ""}`, azioni };
  }
  if (r.azione === "esame" || r.azione === "esame_nuovo") {
    const esami = await api("/api/diario?tipo=esame");
    let x = trova(esami, r.materia);
    const salva = (dati) => (x ? api(`/api/diario/${x.id}`, { method: "PUT", json: { ...x, ...dati } }) : api("/api/diario", { method: "POST", json: { tipo: "esame", titolo: r.materia, ...dati } }));
    const creaModuli = (cfu, almeno) => { const n = Math.max(almeno || 0, cfu > 6 && cfu % 6 === 0 ? cfu / 6 : 2); return Array.from({ length: n }, (_, i) => ({ nome: `Modulo ${i + 1}`, cfu: cfu && cfu % n === 0 ? cfu / n : 6 })); };
    let nuovo = !x, salvato;
    if (r.azione === "esame_nuovo") {
      if (x) return { da: "scrigno", html: `<b>${esc(x.titolo)}</b> è già nei tuoi esami.`, azioni: [{ t: "apri", hash: "#/diario/esame", etichetta: "🎓 I miei esami" }] };
      const n = r.cfu > 6 && r.cfu % 6 === 0 ? r.cfu / 6 : 1;
      salvato = await salva({ data: null, extra: { moduli: Array.from({ length: n }, (_, i) => ({ nome: n > 1 ? `Modulo ${i + 1}` : r.materia, cfu: r.cfu / n })) } });
      return { da: "scrigno", html: `🎓 Ho aggiunto <b>${esc(salvato.titolo)}</b> (${r.cfu} CFU)${n > 1 ? `, diviso in ${n} moduli da ${r.cfu / n} CFU` : ""}.<br>Quando passi un modulo scrivimi ad esempio <i>primo modulo di ${esc(salvato.titolo.toLowerCase())} con 27</i>.`,
        azioni: [{ t: "apri", hash: "#/diario/esame", etichetta: "🎓 I miei esami" }, { t: "annulla", url: `/api/diario/${salvato.id}`, etichetta: "↩️ Annulla" }] };
    }
    if (r.esito) {
      salvato = await salva({ data: r.data, extra: { esito: r.esito, cfu: r.cfu ?? x?.extra?.cfu ?? null } });
      const st = statEsami(await api("/api/diario?tipo=esame"));
      return { da: "scrigno", html: r.esito === "idoneo"
          ? `✅ <b>${esc(salvato.titolo)}</b>: idoneo!${salvato.extra.cfu ? ` (${salvato.extra.cfu} CFU)` : ""} 🎉<br><span class="muted">Le idoneità contano nei crediti (ora ${st.cfu}) ma non nella media.</span>`
          : `❌ <b>${esc(salvato.titolo)}</b>: non idoneo, per questa volta. Lo trovi negli esami: quando lo ripassi scrivimi <i>${esc(salvato.titolo.toLowerCase())} idoneo</i>.`,
        azioni: [{ t: "apri", hash: "#/diario/esame", etichetta: "🎓 I miei esami" }, ...(nuovo ? [{ t: "annulla", url: `/api/diario/${salvato.id}`, etichetta: "↩️ Annulla" }] : [])] };
    }
    const mod = r.modulo || (x?.extra?.moduli && x.extra.moduli.filter((m) => !m.voto).length === 1 ? x.extra.moduli.findIndex((m) => !m.voto) + 1 : null);
    if (mod) {
      let moduli = x?.extra?.moduli?.length ? x.extra.moduli.map((m) => ({ ...m })) : creaModuli(r.cfu || x?.extra?.cfu || 12, mod);
      while (moduli.length < mod) moduli.push({ nome: `Modulo ${moduli.length + 1}`, cfu: 6 });
      const mm = moduli[mod - 1], pj = mm.parti?.findIndex((q) => !q.voto) ?? -1;
      if (mm.parti?.length && pj >= 0) { mm.parti = mm.parti.map((q, j) => (j === pj ? { ...q, voto: r.voto, lode: r.lode, data: r.data } : q)); }
      else moduli[mod - 1] = { ...mm, voto: r.voto, lode: r.lode, data: r.data };
      salvato = await salva({ extra: { moduli }, data: r.data });
      const c = esameCalcolato(salvato.extra), m = salvato.extra.moduli[mod - 1];
      const mancano = c.foglie.filter((q) => !q.voto).map((q) => q.nome);
      const st = statEsami(await api("/api/diario?tipo=esame"));
      return { da: "scrigno", html: `🧩 <b>${esc(salvato.titolo)}</b> — ${esc(m.nome)}: <b>${r.lode ? "30 e lode" : r.voto}</b> (${m.cfu} CFU) ✅<br>` +
        (c.completo ? `🎉 Esame completato! Voto finale <b>${dec(c.voto, 2)}</b>${c.lode ? " e lode" : ""} su ${c.cfu} CFU.<br>La tua media ora è <b>${dec(st.ponderata)}</b>.` : `Manca ancora: ${mancano.map(esc).join(", ")}.`),
        azioni: [{ t: "apri", hash: "#/diario/esame", etichetta: "🎓 I miei esami" }, ...(nuovo ? [{ t: "annulla", url: `/api/diario/${salvato.id}`, etichetta: "↩️ Annulla" }] : [])] };
    }
    salvato = await salva({ data: r.data, extra: { voto: r.voto, lode: r.lode, cfu: r.cfu || x?.extra?.cfu || 6 } });
    const st = statEsami(await api("/api/diario?tipo=esame"));
    return { da: "scrigno", html: `🎓 ${nuovo ? "Complimenti! Ho salvato" : "Ho aggiornato"} <b>${esc(salvato.titolo)}</b> con <b>${votoTesto(salvato.extra)}</b> (${salvato.extra.cfu} CFU${r.cfu ? "" : ", se sono di più cambialo nell'esame"}).<br>La tua media ora è <b>${dec(st.ponderata)}</b> su ${st.n} esam${st.n === 1 ? "e" : "i"}.`,
      azioni: [{ t: "apri", hash: "#/diario/esame", etichetta: "🎓 I miei esami" }, ...(nuovo ? [{ t: "annulla", url: `/api/diario/${salvato.id}`, etichetta: "↩️ Annulla" }] : [])] };
  }
  if (r.azione === "allenamento") {
    const prima = raggruppaEsercizi(await api("/api/diario?tipo=allenamento")).find((g) => chiaveEs(g.nome) === chiaveEs(r.esercizio));
    const x = await api("/api/diario", { method: "POST", json: { tipo: "allenamento", titolo: prima ? prima.nome : r.esercizio, data: r.data, extra: { kg: r.kg, reps: r.reps, serie: r.serie, set: r.set || undefined } } });
    const f = forzaStimata(r.kg, r.reps), record = prima && f > prima.record;
    return { da: "scrigno", html: `💪 Segnato: <b>${esc(x.titolo)}</b> — ${testoSerie(x.extra)}<br>` +
      (r.kg ? `Forza stimata: <b>${kgTesto(f)}</b>` : "") + (record ? `<br>🏆 <b>Nuovo record!</b> Prima era ${valoreForza(r.kg, prima.record)}.` : prima ? `<br><span class="muted">Il tuo record resta ${valoreForza(r.kg, prima.record)}.</span>` : ""),
      azioni: [{ t: "apri", hash: `#/palestra/${encodeURIComponent(x.titolo)}`, etichetta: "📈 Vedi il grafico" }, { t: "annulla", url: `/api/diario/${x.id}`, etichetta: "↩️ Annulla" }] };
  }
  if (r.azione === "corsa") {
    if (!r.km || !r.secondi) return { da: "scrigno", html: `🏃 Mi serve anche ${!r.km ? "la distanza in km" : "il tempo o il passo medio"}. Scrivi ad esempio <i>ho corso 5 km in 28 minuti</i> oppure <i>corsa 8 km passo 5:30</i>.`,
      azioni: [{ t: "apri", hash: "#/corsa", etichetta: "🏃 Apri Corsa" }] };
    const prima = await api("/api/diario?tipo=corsa");
    const x = await api("/api/diario", { method: "POST", json: { tipo: "corsa", titolo: "Corsa", data: r.data, extra: { km: r.km, secondi: r.secondi } } });
    const best = prima.length ? Math.max(...prima.map(formaDi)) : null, rec = best != null && formaDi(x) > best;
    return { da: "scrigno", html: `🏃 Corsa segnata: <b>${kmT(x.extra.km)} km</b> in <b>${tempoTesto(x.extra.secondi)}</b>${r.data !== oggiIso() ? ` (${giorno(r.data)})` : ""}<br>Passo medio: <b>${passoTesto(x.extra.passo)} /km</b>`
      + `<br>Indice di forma: <b>${formaTesto(formaDi(x))}</b> <span class="muted">(≈ 10 km in ${tempoTesto(tempoEquivalente(formaDi(x)))})</span>`
      + (rec ? `<br>🏆 <b>Miglior prestazione di sempre!</b> Prima era ${formaTesto(best)}.` : best != null ? `<br><span class="muted">La tua miglior prestazione resta ${formaTesto(best)}.</span>` : ""),
      azioni: [{ t: "apri", hash: "#/corsa", etichetta: "📈 Vedi i grafici" }, { t: "annulla", url: `/api/diario/${x.id}`, etichetta: "↩️ Annulla" }] };
  }
  if (r.azione === "peso") {
    const x = await api("/api/diario", { method: "POST", json: { tipo: "peso", titolo: "Peso", data: r.data, extra: { peso: r.peso } } });
    const prof = await api("/api/profilo"), b = bmi(r.peso, +prof.altezza);
    return { da: "scrigno", html: `⚖️ Peso segnato: <b>${kgTesto(r.peso)}</b>${b ? `<br>BMI ${dec(b.v, 1)} (${b.etichetta})` : "<br><span class='muted'>Dimmi anche la tua altezza (es. “sono alto 1,78”) e calcolo il BMI.</span>"}`,
      azioni: [{ t: "apri", hash: "#/palestra", etichetta: "🏋️ Palestra" }, { t: "annulla", url: `/api/diario/${x.id}`, etichetta: "↩️ Annulla" }] };
  }
  if (r.azione === "altezza") {
    const prof = await api("/api/profilo"); await api("/api/profilo", { method: "PUT", json: { ...prof, altezza: String(r.altezza) } });
    return { da: "scrigno", html: `📏 Altezza salvata: <b>${r.altezza} cm</b>.`, azioni: [{ t: "apri", hash: "#/palestra", etichetta: "🏋️ Palestra" }] };
  }
  if (r.azione === "rifornimento") {
    const au = await Rac.get("auto"), l = (au.veicoli || []).filter((v) => v.cartella && S.byId[v.cartella]);
    const ve = (r.mezzo && l.find((v) => v.nome.toLowerCase().includes(r.mezzo) || r.mezzo.includes(v.nome.toLowerCase())))
      || (r.carburante && l.filter((v) => (v.carburante || "benzina") === r.carburante).length === 1 && l.find((v) => (v.carburante || "benzina") === r.carburante))
      || (l.length === 1 && l[0]) || l.slice().sort((a, b) => (b.rifornimenti?.at(-1)?.data || "").localeCompare(a.rifornimenti?.at(-1)?.data || ""))[0];
    if (!ve) return { da: "scrigno", html: "Non trovo il mezzo: aprilo in <b>Cartelle › Mezzi di trasporto</b> (o aggiungilo) e poi riprova.", azioni: cartellaMezzi() ? [{ t: "apri", hash: "#/c/" + cartellaMezzi().id, etichetta: "Mezzi di trasporto" }] : [] };
    if (r.carburante && !ve.carburante) ve.carburante = r.carburante;
    const x = { id: nuovoId(), data: r.ieri ? piuGiorni(oggiIso(), -1) : oggiIso(), euro: Math.round(r.euro * 100) / 100, litri: null, km: r.km, prezzo: null };
    ve.rifornimenti = [...(ve.rifornimenti || []), x]; if (r.km && (ve.km == null || r.km > ve.km)) ve.km = r.km;
    await salvaVeicolo(ve);
    const cn = consumi(ve), cb = carburanteDi(ve), li = litriDi(x, ve);
    return { da: "scrigno", html: `Rifornimento per <b>${esc(ve.nome)}</b>: ${euro(x.euro)} di ${cb[1]}, circa ${dec(li, 1)} ${cb[3]}${r.km ? ` a ${kmIt(r.km)} km` : ""}.`
      + (cn.ultimo && r.km ? `<br>Nell'ultimo tratto hai fatto <b>${dec(cn.ultimo, 1)} km/${cb[3]}</b>; con questo rifornimento arrivi a circa <b>${kmIt(cn.autonomia.fino)} km</b>.` : r.km ? "<br>Dal prossimo rifornimento (con i km) ti dico il consumo." : "<br>La prossima volta dimmi anche i km che segna, così calcolo il consumo."),
      azioni: [{ t: "apri", hash: "#/c/" + ve.cartella, etichetta: `Apri ${ve.nome}` }] };
  }
  if (r.azione === "acquisto") {
    const x = await api("/api/diario", { method: "POST", json: { tipo: "acquisto", titolo: r.nome, data: r.data, extra: { prezzo: r.prezzo, categoria: r.categoria } } });
    return { da: "scrigno", html: `🛒 Segnato: <b>${esc(x.titolo)}</b>, prezzo pagato <b>${euro(r.prezzo)}</b> (${CATEGORIE_ACQ[r.categoria] || ""}).<br>Quando lo vendi scrivimi <i>ho venduto ${esc(x.titolo.toLowerCase())} a …</i> e ti faccio il bilancio.`,
      azioni: [{ t: "apri", hash: "#/diario/acquisto", etichetta: "💶 Acquisti e bilancio" }, { t: "annulla", url: `/api/diario/${x.id}`, etichetta: "↩️ Annulla" }] };
  }
  if (r.azione === "vendita") {
    const acq = (await api("/api/diario?tipo=acquisto")).filter((x) => x.extra?.vendita == null);
    const x = trova(acq, r.nome);
    if (!x) {
      chatAttesa = { motivo: "prezzo_acquisto", nome: r.nome, prezzo: r.prezzo, data: r.data, categoria: r.categoria };
      return { da: "scrigno", html: `Non trovo “${esc(r.nome)}” tra le cose comprate e non ancora vendute. A quanto l'avevi pagato? Scrivimi solo il prezzo (oppure “non ricordo”).` };
    }
    const agg = await api(`/api/diario/${x.id}`, { method: "PUT", json: { ...x, extra: { ...x.extra, vendita: r.prezzo, data_vendita: r.data } } });
    return rispostaVendita(agg);
  }
  if (r.azione === "commento") {
    const tutte = (await api("/api/diario")).filter((x) => x.tipo !== "compleanno");
    const x = trova(tutte, r.titolo);
    const cart = !x && (S.cartelle.find((c) => c.nome.toLowerCase() === r.titolo.toLowerCase()) || S.cartelle.find((c) => c.tipo === "lavoro" && c.nome.toLowerCase().includes(r.titolo.toLowerCase())));
    if (cart) {
      const note = [...(cart.note || [])];
      let box = note.find((n) => (n.titolo || "").toLowerCase() === "commenti");
      if (box) box.testo = [box.testo, r.commento].filter(Boolean).join("\n"); else note.push(box = { titolo: "Commenti", icona: "💬", testo: r.commento });
      await salvaNote(cart, note);
      return { da: "scrigno", html: `💬 Ho scritto nel riquadro <b>Commenti</b> di <b>${esc(cart.nome)}</b>: “${esc(r.commento)}”`, azioni: [{ t: "apri", hash: `#/c/${cart.id}`, etichetta: `${cart.icona} Apri ${cart.nome}` }] };
    }
    if (!x) return { da: "scrigno", html: `Non trovo “${esc(r.titolo)}” nel diario. Prova a scrivere ad esempio: <i>ho visto ${esc(r.titolo)}, ${esc(r.commento.toLowerCase())}</i>` };
    const nuovo = x.commento ? `${x.commento}\n${r.commento}` : r.commento;
    await api(`/api/diario/${x.id}`, { method: "PUT", json: { ...x, commento: nuovo } });
    return { da: "scrigno", html: `🗒️ Ho aggiunto il commento a <b>${esc(x.titolo)}</b>: “${esc(r.commento)}”` };
  }
  if (r.azione === "appuntamento") {
    const a = await api("/api/appuntamenti", { method: "POST", json: { titolo: r.titolo, inizio: r.inizio, fine: r.fine, tutto_il_giorno: r.tutto_il_giorno, luogo: r.luogo, categoria: r.categoria, icona: r.icona } });
    if (calAutomatico()) setTimeout(() => apriIcs(a), 600);
    return { da: "scrigno", html: `${esc(a.icona)} Ho salvato in <b>${GRUPPI_APP[gruppoDi(a.categoria)].nome}</b>: <b>${esc(a.titolo)}</b><br>${giorno(a.inizio.slice(0, 10))}${a.tutto_il_giorno ? "" : `, dalle ${oraDa(a.inizio)} alle ${oraDa(a.fine)}`}${a.luogo ? `<br>📍 ${esc(a.luogo)}` : ""}
      ${fileCalAuto() ? "<br>Tocca “Aggiungi” per metterlo nel Calendario." : ""}`,
      azioni: [...(calAutomatico() ? [] : [{ t: "calApp", voce: a, etichetta: "📲 Aggiungi al Calendario" }]), { t: "annulla", url: `/api/appuntamenti/${a.id}`, etichetta: "↩️ Annulla" }] };
  }
  if (r.azione === "domanda") {
    if (r.cosa === "compleanno") {
      const x = trova(await api("/api/diario?tipo=compleanno"), r.nome);
      if (!x) return { da: "scrigno", html: `Non conosco ancora il compleanno di ${esc(r.nome)}. Dimmelo così: <i>il 6 agosto è il compleanno di ${esc(r.nome)}</i>` };
      const i = infoComp(x);
      return { da: "scrigno", html: `🎂 <b>${esc(x.titolo)}</b> compie gli anni il <b>${x.giorno} ${MESI_L[x.mese - 1]}</b>${i.anni ? ` (ne farà ${i.anni})` : ""}. ${i.quando}.` };
    }
    if (r.cosa === "compleanni") {
      const l = (await api("/api/diario?tipo=compleanno")).slice(0, 6);
      return { da: "scrigno", html: l.length ? `🎂 Prossimi compleanni:<br>${l.map((x) => `• <b>${esc(x.titolo)}</b> — ${x.giorno} ${MESI_L[x.mese - 1]} (${infoComp(x).quando.toLowerCase()})`).join("<br>")}` : "Non hai ancora salvato compleanni." };
    }
    if (["film", "libro", "serie"].includes(r.cosa)) {
      const l = (await api("/api/diario?tipo=" + r.cosa));
      const t = TIPI_D[r.cosa];
      return { da: "scrigno", html: l.length ? `${t.ico} ${t.plurale}: <b>${l.length}</b>. Gli ultimi:<br>${l.slice(0, 6).map((x) => `• <b>${esc(x.titolo)}</b>${x.voto ? " " + stelle(x.voto) : ""}${x.data ? ` <span class="muted">(${dataIt(x.data)})</span>` : ""}`).join("<br>")}` : `Non hai ancora salvato ${t.nome.toLowerCase()}.`,
        azioni: [{ t: "apri", hash: `#/diario/${r.cosa}`, etichetta: `${t.ico} Vedi tutti` }] };
    }
    if (r.cosa === "bilancio") {
      const l = await api("/api/diario?tipo=acquisto");
      if (!l.length) return { da: "scrigno", html: "Non hai ancora segnato acquisti. Scrivimi ad esempio <i>ho comprato una maglia a 40 euro</i>." };
      const b = bilancio(l);
      return { da: "scrigno", html: `💶 <b>Bilancio complessivo: <span class="${b.saldo >= 0 ? "su" : "giu"}">${segno(b.saldo)}</span></b><br>Spesi ${euro(b.speso)}, incassati ${euro(b.incassato)}.<br><br>
        🔁 <b>Solo comprato e rivenduto: <span class="${b.guadagno >= 0 ? "su" : "giu"}">${segno(b.guadagno)}</span></b><br>${b.nRiv} cos${b.nRiv === 1 ? "a" : "e"}: pagat${b.nRiv === 1 ? "a" : "e"} ${euro(b.spesoRiv)}, vendut${b.nRiv === 1 ? "a" : "e"} ${euro(b.incassatoRiv)}.<br><br>
        📦 Ancora da vendere: ${b.nMag} cos${b.nMag === 1 ? "a" : "e"} (${euro(b.magazzino)}).`, azioni: [{ t: "apri", hash: "#/diario/acquisto", etichetta: "💶 Vedi tutto" }] };
    }
    if (r.cosa === "esami") {
      const l = await api("/api/diario?tipo=esame");
      if (!l.length) return { da: "scrigno", html: "Non hai ancora segnato esami. Scrivimi ad esempio <i>ho passato l'esame di Analisi 1 con 28</i>." };
      const st = statEsami(l);
      return { da: "scrigno", html: `🎓 Esami superati: <b>${st.n}</b>${st.idonei ? ` + ${st.idonei} idoneità` : ""}, ${st.cfu} crediti${st.inCorso ? ` (+${st.inCorso} in corso)` : ""}<br>Media ponderata: <b>${dec(st.ponderata)}</b><br>Media aritmetica: <b>${dec(st.media)}</b><br>Base di laurea: <b>${dec(st.base, 1)}</b>/110${st.lodi ? `<br>Lodi: ${st.lodi} ✨` : ""}`,
        azioni: [{ t: "apri", hash: "#/diario/esame", etichetta: "🎓 I miei esami" }] };
    }
    if (r.cosa === "corsa") {
      const l = await api("/api/diario?tipo=corsa");
      if (!l.length) return { da: "scrigno", html: "Non hai ancora segnato corse. Scrivimi ad esempio <i>ho corso 5 km in 28 minuti</i>." };
      const st = statCorse(l), u = st.l[st.n - 1];
      return { da: "scrigno", html: `🏃 Hai corso <b>${kmT(st.km)} km</b> in ${st.n} cors${st.n === 1 ? "a" : "e"} (${kmT(st.mese)} km questo mese).<br>Passo medio: <b>${passoTesto(st.passo)} /km</b> · miglior prestazione: <b>${formaTesto(formaDi(st.migliore))}</b> (${kmT(st.migliore.extra.km)} km a ${passoTesto(st.migliore.extra.passo)})<br>Ultima: ${kmT(u.extra.km)} km in ${tempoTesto(u.extra.secondi)} (${dataIt(u.data)})`,
        azioni: [{ t: "apri", hash: "#/corsa", etichetta: "📈 Grafici della corsa" }] };
    }
    if (r.cosa === "palestra") {
      const es = raggruppaEsercizi(await api("/api/diario?tipo=allenamento"));
      if (!es.length) return { da: "scrigno", html: "Non hai ancora segnato esercizi. Scrivimi ad esempio <i>panca piana 80 kg per 8</i>." };
      return { da: "scrigno", html: `🏋️ I tuoi esercizi:<br>${es.slice(0, 6).map((g) => `• <b>${esc(g.nome)}</b>: ${valoreForza(g.ultima.extra.kg, g.forze[g.forze.length - 1])}${g.voci.length > 1 ? ` (${g.progresso >= 0 ? "+" : ""}${Math.round(g.progresso)}% dalla prima volta)` : ""}`).join("<br>")}`,
        azioni: [{ t: "apri", hash: "#/palestra", etichetta: "🏋️ Apri Palestra" }] };
    }
    if (r.cosa === "visite") {
      const l = (await api("/api/appuntamenti")).slice(0, 5);
      return { da: "scrigno", html: l.length ? `🗓️ Prossimi appuntamenti:<br>${l.map((a) => `• <b>${esc(a.titolo)}</b> — ${giorno(a.inizio.slice(0, 10))}${a.tutto_il_giorno ? "" : " " + oraDa(a.inizio)}`).join("<br>")}` : "Nessun appuntamento in programma." };
    }
    if (r.cosa === "scadenze") {
      const l = (await api("/api/scadenze")).filter((d) => giorniA(d.scadenza) >= -30).slice(0, 5);
      return { da: "scrigno", html: l.length ? `⏰ Scadenze:<br>${l.map((d) => `• <b>${esc(d.nome)}</b> — ${dataIt(d.scadenza)}`).join("<br>")}` : "Nessuna scadenza impostata." };
    }
  }
  if (r.azione === "chiedi") {
    chatAttesa = r;
    if (r.motivo === "data_compleanno") return { da: "scrigno", html: `Quando è il compleanno${r.nome ? " di <b>" + esc(r.nome) + "</b>" : ""}? Scrivimi ad esempio <i>6 agosto</i>.` };
    if (r.motivo === "nome_compleanno") return { da: "scrigno", html: `Di chi è il compleanno del ${r.giorno} ${MESI_L[r.mese - 1]}?` };
    if (r.motivo === "titolo") return { da: "scrigno", html: `Qual è il titolo?` };
    if (r.motivo === "prezzo") return { da: "scrigno", html: r.vendita ? "A quanto l'hai venduto?" : "Quanto l'hai pagato?" };
  }
  if (r.azione === "importa_compleanni") return { da: "scrigno", html: "Certo! Posso prendere i compleanni dall'app Promemoria: tocca qui sotto e segui i passaggi.", azioni: [{ t: "importaComp", etichetta: "📥 Importa dai Promemoria" }] };
  if (r.azione === "saluto") return { da: "scrigno", html: r.grazie ? "Di niente! 😊" : `Ciao! 👋 Dimmi pure: un film visto, un libro letto, un compleanno da ricordare o una visita. Ad esempio:`, azioni: r.grazie ? [] : AIUTO.slice(0, 3).map((t) => ({ t: "scrivi", testo: t, etichetta: t })) };
  return { da: "scrigno", html: `Non ho capito bene 🤔 Prova a scrivere in uno di questi modi:`, azioni: AIUTO.map((t) => ({ t: "scrivi", testo: t, etichetta: t })) };
}

/* ------------------------------------------------------------------ presentazione */
function benvenuto(forza) {
  if (!forza && memo.get("benvenuto")) return;
  const pagine = [
    ["", "Benvenuto in LifeApp", "La tua vita in ordine: impegni, documenti, allenamenti ed esami. In un'app sola, semplice da usare."],
    ["agenda", "Gli impegni a colpo d'occhio", "In Home trovi il prossimo appuntamento e le prossime due settimane. Per aggiungerne uno tocca Appuntamento."],
    ["pesi", "In palestra, un tocco per serie", "Tocca Inizia allenamento e scegli l'esercizio. Con + e − regoli peso e ripetizioni, poi Salva serie: il recupero parte da solo."],
    ["laurea", "Esami e media sempre aggiornati", "Segna gli esami da dare e quelli passati, anche divisi in moduli e parti. La media conta un esame solo quando è finito tutto."],
    ["archivio", "Documenti e scadenze", "Fotografa un foglio o scegli un file: lo metti nella cartella giusta e ti avviso prima che scada."],
    LOC ? ["scudo", "Tutto resta sul tuo iPhone", "Niente cloud: i dati sono salvati solo sul telefono. Ogni tanto fai un backup in File, te lo ricordo io."]
      : ["scudo", "Tutto resta a casa tua", "I documenti sono salvati sul tuo server e le password sono cifrate."],
  ];
  let i = 0;
  const v = document.createElement("div");
  v.className = "benvenuto";
  const chiudi = () => { memo.set("benvenuto", "1"); v.remove(); };
  const disegna = () => {
    const [ico, tit, txt] = pagine[i];
    v.innerHTML = `<div class="bv-box" aria-live="polite">${ico ? `<div class="bv-ico">${svg(ico)}</div>` : `<img class="logo" src="static/icona.svg" alt="">`}
      <h1>${tit}</h1><p>${txt}</p>
      <div class="punti">${pagine.map((_, k) => `<span class="${k === i ? "on" : ""}"></span>`).join("")}</div>
      <button class="btn block" id="bv-av">${i === pagine.length - 1 ? "Inizia" : "Avanti"}</button>
      ${i < pagine.length - 1 ? `<button class="link-btn" id="bv-salta">Salta</button>` : ""}</div>`;
    v.querySelector("#bv-av").onclick = () => { if (i < pagine.length - 1) { i++; disegna(); } else chiudi(); };
    v.querySelector("#bv-salta") && (v.querySelector("#bv-salta").onclick = chiudi);
  };
  disegna();
  document.body.appendChild(v);
}

/* ------------------------------------------------------------------ accesso (solo con server) */
function mostraAccesso() {
  $("#tabbar").hidden = true;
  const nuovo = !S.stato.configurato;
  app.innerHTML = `<div class="accesso"><form class="box" id="f">
    <img class="logo" src="static/icona.svg" alt="">
    <h1>LifeApp</h1><p>${nuovo ? "Benvenuto! Scegli una password per proteggere i tuoi documenti e cifrare le tue password." : "Il tuo archivio personale"}</p>
    <input type="password" id="pw" placeholder="${nuovo ? "Scegli una password (min. 6 caratteri)" : "Password"}" autocomplete="${nuovo ? "new-password" : "current-password"}">
    ${nuovo ? `<div style="height:10px"></div><input type="password" id="pw2" placeholder="Ripeti la password" autocomplete="new-password">` : ""}
    <div style="height:14px"></div><button class="btn block">${nuovo ? "Inizia" : "Entra"}</button>
    ${nuovo ? `<p class="small" style="margin-top:16px">⚠️ Non dimenticarla: senza, le password salvate non si possono recuperare.</p>` : ""}
  </form></div>`;
  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    const pw = $("#pw").value;
    if (nuovo && pw !== $("#pw2").value) return toast("Le password non coincidono");
    try {
      await api(nuovo ? "/api/configura" : "/api/accedi", { method: "POST", json: { password: pw } });
      S.stato = { configurato: true, accesso: true }; await avvia();
    } catch (err) { toast("⚠️ " + err.message); }
  };
}

/* ------------------------------------------------------------------ navigazione */
/* Passaggio animato tra le pagine (View Transitions, dove il browser le supporta) */
function render() { return renderPagina(); }
/* la freccia ‹ in alto: se porta alla pagina da cui arrivi, torna indietro nella cronologia (e ritrovi il punto in cui eri) */
document.addEventListener("click", (e) => {
  const a = e.target.closest(".top a.iconbtn[href^='#']"); if (!a || !S.pila || S.pila.length < 2) return;
  const prec = S.pila[S.pila.length - 2], norm = (h) => decodeURIComponent(h || "#/").replace(/^#\/?$/, "#/");
  if (norm(prec.h) === norm(a.getAttribute("href"))) {
    e.preventDefault(); const meta = a.getAttribute("href"); history.back();
    // se la cronologia non era quella che pensavo, ci vado comunque
    setTimeout(() => { if (norm(location.hash) !== norm(meta)) location.hash = meta; }, 400);
  }
});
/* posizione di scorrimento di ogni voce della cronologia (resta anche se l'app si ricarica) */
const posizioni = () => { try { return JSON.parse(sessionStorage.getItem("posizioni") || "{}"); } catch { return {}; } };
let tPos;
addEventListener("scroll", () => {
  clearTimeout(tPos);
  tPos = setTimeout(() => { if (!S.voce || $(".velo")) return; const p = posizioni(); p[S.voce] = Math.round(scrollY); const k = Object.keys(p); if (k.length > 80) delete p[k[0]]; try { sessionStorage.setItem("posizioni", JSON.stringify(p)); } catch {} }, 120);
}, { passive: true });
async function renderPagina() {
  if (!S.stato?.accesso) return;
  $("#tabbar").hidden = false;
  $$(".velo, .visore").forEach((v) => v.remove());
  const h = decodeURIComponent(location.hash.slice(2));
  const [sez, arg] = [h.split("/")[0], h.split("/").slice(1).join("/")];
  const tab = { "": "home", c: "cartelle", cerca: "cartelle", raccolta: "cartelle", scadenze: "cartelle", "da-smistare": "cartelle", password: "cartelle", io: "cartelle", palestra: "home", corsa: "home", corpo: "home", vita: "diario", allenamento: "home", sessione: "home", carte: "home" }[sez] || sez;
  document.body.classList.toggle("in-chat", sez === "chat");
  $$("#tabbar a").forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
  // ogni voce della cronologia ha la sua chiave: tornando indietro si ritrova la posizione di prima
  if (!history.state?.k) history.replaceState({ ...(history.state || {}), k: Date.now().toString(36) + Math.random().toString(36).slice(2, 5) }, "");
  const chiaveVoce = history.state.k, pos = posizioni()[chiaveVoce];
  // la pila delle pagine visitate: serve alla freccia ‹ per tornare indietro davvero (alla posizione di prima)
  { const pila = S.pila || (S.pila = JSON.parse(sessionStorage.getItem("pila") || "[]")); const i = pila.findIndex((x) => x.k === chiaveVoce);
    if (i >= 0) pila.splice(i + 1); else pila.push({ k: chiaveVoce, h: location.hash || "#/" });
    if (pila.length > 60) pila.splice(0, pila.length - 60); try { sessionStorage.setItem("pila", JSON.stringify(pila)); } catch {} }
  S.voce = null; scrollTo(0, 0); S.voce = chiaveVoce;
  app.oninput = app.onclick = null;
  document.body.classList.toggle("in-sessione", sez === "sessione");
  if (sez !== "sessione") { clearInterval(timerSess); clearInterval(timerRec); $(".sess-recupero")?.remove(); }
  const RACCOLTE = { assicura: "🛡️ Assicurazioni", bollo: "🧾 Bolli", revision: "🔧 Revisioni", salute: "🩺 Salute", document: "🪪 Documenti" };
  try {
    if (sez === "c") await vistaCartella(+arg);
    else if (sez === "da-smistare") await vistaDaSmistare();
    else if (sez === "agenda") await vistaAgenda();
    else if (sez === "password") await vistaPassword();
    else if (sez === "diario") await (arg ? vistaDiario(arg) : vistaDiarioMenu());
    else if (sez === "vita") await vistaVita(arg);
    else if (sez === "io") await vistaIo();
    else if (sez === "palestra") await (arg ? vistaEsercizio(arg) : vistaPalestra());
    else if (sez === "corsa") await vistaCorsa(arg);
    else if (sez === "corpo") await vistaCorpo();
    else if (sez === "cartelle") await vistaCartelle();
    else if (sez === "carte") await vistaCarte();
    else if (sez === "allenamento") await vistaAllenamento(arg);
    else if (sez === "sessione") await vistaSessione();
    else if (sez === "chat") vistaChat(arg || "");
    else if (sez === "altro") await (LOC ? vistaAltroLocale() : vistaAltroServer());
    else if (sez === "scadenze") await vistaScadenze();
    else if (sez === "cerca") await vistaElenco("Risultati", `per “${esc(arg)}”`, "/api/documenti?cerca=" + encodeURIComponent(arg));
    else if (sez === "raccolta") await vistaElenco(RACCOLTE[arg] || esc(arg), "Da tutte le cartelle", "/api/documenti?raccolta=" + encodeURIComponent(arg));
    else await vistaHome();
    if (pos && S.voce === chiaveVoce) { scrollTo(0, pos); requestAnimationFrame(() => S.voce === chiaveVoce && scrollTo(0, pos)); setTimeout(() => S.voce === chiaveVoce && Math.abs(scrollY - pos) > 40 && scrollTo(0, pos), 350); }
  } catch (e) {
    console.error(e);
    if (S.stato?.accesso) app.innerHTML = `<div class="vuoto"><span class="big">⚠️</span>${esc(e.message)}<br><br><button class="btn" onclick="render()">Riprova</button></div>`;
  }
}

async function avvia() {
  try { S.stato = await api("/api/stato"); }
  catch (e) {
    app.innerHTML = `<div class="vuoto"><span class="big">📡</span>${LOC ? "Non riesco ad aprire la memoria del telefono.<br>" + esc(e.message) : "Server non raggiungibile.<br>Sei connesso al Wi-Fi di casa?"}<br><br><button class="btn" onclick="avvia()">Riprova</button></div>`;
    return;
  }
  if (!S.stato.accesso) return mostraAccesso();
  await caricaCartelle();
  render();
  benvenuto();
}
addEventListener("hashchange", render);
document.addEventListener("pointerdown", (e) => {
  const el = e.target.closest(".voce, .cartella, .chip, .btn, .azioni-home button, .numeri a, .tabbar a, .sugg, .iconbtn");
  if (!el) return;
  el.classList.add("premuto");
  if (navigator.vibrate && e.pointerType === "touch") navigator.vibrate(6);
  const via = () => { el.classList.remove("premuto"); removeEventListener("pointerup", via); removeEventListener("pointercancel", via); };
  addEventListener("pointerup", via); addEventListener("pointercancel", via);
}, { passive: true });
document.addEventListener("click", (e) => { const b = e.target.closest("[data-cp]"); if (b) copia(b.dataset.cp); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.stato?.accesso) { svuotaMemoria(); caricaCartelle().catch(() => {}); } });
memo.set("cmd-cal", null); memo.set("cal-modo", null);   // il Comando Rapido non si usa più
if ("serviceWorker" in navigator && window.isSecureContext) {
  // quando arriva una versione nuova la carico subito, così l'iPhone non resta indietro
  const giaControllata = !!navigator.serviceWorker.controller;
  let ricaricata = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (giaControllata && !ricaricata && !$(".velo")) { ricaricata = true; location.reload(); } });
  navigator.serviceWorker.register("sw.js").then((r) => { r.update().catch(() => {}); document.addEventListener("visibilitychange", () => { if (!document.hidden) r.update().catch(() => {}); }); }).catch(() => {});
}
applicaAspetto();
avvia();
