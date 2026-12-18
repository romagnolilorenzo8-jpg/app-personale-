/* LifeApp — "La tua vita": auto, spese e abbonamenti, abitudini, studio, prestiti, salute, viaggi.
   Ogni sezione è una "raccolta" (un oggetto JSON salvato sul telefono o sul server di casa, incluso nel backup).
   Usa le funzioni comuni di app.js (api, foglio, toast, svg, esc, euro, dataIt, oggiIso, giorniA, piuGiorni…). */
"use strict";

/* ------------------------------------------------------------------ dati */
const Rac = {
  async get(n) { return (await api("/api/raccolte/" + n, { fresco: true })) || {}; },
  async set(n, d) { await api("/api/raccolte/" + n, { method: "PUT", json: d }); },
};
const nuovoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const numIt = (v) => { const n = parseFloat(String(v ?? "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
const numDec = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
const kmIt = (n) => (n == null ? "—" : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "."));
const tra = (g) => (g == null ? "" : g === 0 ? "oggi" : g === 1 ? "domani" : g === -1 ? "ieri" : g < 0 ? `${-g} giorni fa` : g < 45 ? `tra ${g} giorni` : g < 365 ? `tra ${Math.round(g / 30)} mesi` : `tra ${dec(g / 365, 1)} anni`);
const statoData = (iso) => { if (!iso) return ""; const g = giorniA(iso); return g < 0 ? "scaduta" : g <= 7 ? "urgente" : g <= 30 ? "vicina" : "ok"; };
const piuMesi = (iso, n) => { const [a, m, g] = iso.split("-").map(Number); const d = new Date(Date.UTC(a, m - 1 + n, 1)); const ult = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(g, ult)); return d.toISOString().slice(0, 10); };
const meseDi = (iso) => iso.slice(0, 7);
const nomeMese = (ym) => { const [a, m] = ym.split("-").map(Number); return `${MESI_L[m - 1]} ${a}`; };
const avvisiChips = (sel, id = "v-avviso") => `<div class="campo"><span>Avviso sul Calendario</span><div class="ap-chips" id="${id}">${AVVISI_GIORNO.map(([m, t]) => `<button type="button" class="chip ${m === (sel ?? null) ? "on" : ""}" data-av="${m ?? ""}">${t}</button>`).join("")}</div></div>`;
function leggiAvvisi(v, id = "v-avviso") {
  let val = null; const box = $("#" + id, v);
  const on = box.querySelector(".on"); if (on) val = on.dataset.av === "" ? null : +on.dataset.av;
  box.onclick = (e) => { const b = e.target.closest("[data-av]"); if (!b) return; $$("[data-av]", box).forEach((x) => x.classList.toggle("on", x === b)); val = b.dataset.av === "" ? null : +b.dataset.av; };
  return () => val;
}

/* Collega un elemento a un appuntamento del Calendario di LifeApp (ref.app = id).
   dati = null lo toglie. Restituisce l'appuntamento se è nuovo o cambiato (da aprire per l'iPhone). */
async function collegaCalendario(ref, dati) {
  const tutti = await api("/api/appuntamenti?tutti=true", { fresco: true });
  const vecchio = ref.app ? tutti.find((a) => a.id === ref.app) : null;
  if (!dati) { if (vecchio) await api(`/api/appuntamenti/${vecchio.id}`, { method: "DELETE" }); delete ref.app; return null; }
  const d = { categoria: "personale", icona: "📌", tutto_il_giorno: true, luogo: "", note: "", avviso: null, ...dati };
  if (d.tutto_il_giorno) { d.inizio = d.inizio.slice(0, 10); d.fine = (d.fine || d.inizio).slice(0, 10); }
  if (vecchio) {
    const cambiato = vecchio.inizio !== d.inizio || vecchio.fine !== d.fine || vecchio.titolo !== d.titolo || (vecchio.avviso ?? null) !== (d.avviso ?? null);
    await api(`/api/appuntamenti/${vecchio.id}`, { method: "PUT", json: { ...vecchio, ...d } });
    return cambiato ? { ...vecchio, ...d } : null;
  }
  const a = await api("/api/appuntamenti", { method: "POST", json: d });
  ref.app = a.id; return a;
}
const versoIphone = (lista) => { lista = lista.filter(Boolean); if (lista.length && fileCalAuto()) setTimeout(() => apriIcs(lista.length === 1 ? lista[0] : lista), 450); };

const testa = (titolo, sotto, indietro = "#/vita") => `<div class="top"><a class="iconbtn" href="${indietro}" aria-label="Indietro">‹</a><h1>${titolo}<small>${sotto}</small></h1></div>`;
const fabVita = (etichetta, fn) => { const b = document.createElement("button"); b.className = "fab"; b.innerHTML = "<span>＋</span>"; b.setAttribute("aria-label", etichetta); b.onclick = fn; app.appendChild(b); };

/* ------------------------------------------------------------------ hub "La tua vita" */
const SEZIONI_VITA = [
  ["abitudini", "fiamma", "Abitudini", "Le tue routine di ogni giorno"],
  ["studio", "timer", "Studio", "Timer e ore per ogni esame"],
  ["spese", "euro", "Spese", "Budget del mese e abbonamenti"],
  ["auto", "auto", "Auto", "Scadenze, tagliando e rifornimenti"],
  ["salute", "cuore", "Salute", "Farmaci, visite e vaccini"],
  ["prestiti", "scambio", "Prestiti", "Chi ti deve cosa, e viceversa"],
  ["viaggi", "aereo", "Viaggi", "Programmati, sognati e fatti"],
];
async function vistaVita(arg) {
  const [sez, sotto] = String(arg || "").split("/");
  if (sez === "abitudini") return vistaAbitudini();
  if (sez === "studio") return vistaStudio();
  if (sez === "spese") return vistaSpese(sotto);
  if (sez === "auto") return sotto ? vistaVeicolo(sotto) : vistaAuto();
  if (sez === "salute") return vistaSalute();
  if (sez === "prestiti") return vistaPrestiti(sotto);
  if (sez === "viaggi") return sotto ? vistaViaggio(sotto) : vistaViaggi();
  const [ab, sp, au, st, pr, sa, vi] = await Promise.all(["abitudini", "spese", "auto", "studio", "prestiti", "salute", "viaggi"].map((n) => Rac.get(n)));
  const oggi = oggiIso();
  const sub = {
    abitudini: (() => { const l = abitudiniDiOggi(ab); return l.length ? `${l.filter((x) => x.fatta).length} di ${l.length} fatte oggi` : "Le tue routine di ogni giorno"; })(),
    studio: (() => { const m = minutiStudio(st, oggi, oggi); return studioInCorso() ? "Timer acceso" : m ? `Oggi ${durata(m)}` : "Timer e ore per ogni esame"; })(),
    spese: (() => { const t = totaleMese(sp, au, meseDi(oggi)); return t ? `${euro(t)} a ${MESI_L[new Date().getMonth()]}` : "Budget del mese e abbonamenti"; })(),
    auto: (() => { const s = prossimeScadenzeAuto(au)[0]; return s ? `${s.nome}: ${tra(giorniA(s.data))}` : "Scadenze, tagliando e rifornimenti"; })(),
    salute: (() => { const f = (sa.farmaci || []).filter(farmacoAttivo); return f.length ? `${f.length} farmac${f.length === 1 ? "o" : "i"} in corso` : "Farmaci, visite e vaccini"; })(),
    prestiti: (() => { const t = totaliPrestiti(pr); return t.mi + t.devo ? [t.mi ? `ti devono ${euro(t.mi)}` : "", t.devo ? `devi ${euro(t.devo)}` : ""].filter(Boolean).join(" · ") : (pr.voci || []).some((x) => !x.reso) ? "Prestiti aperti" : "Chi ti deve cosa, e viceversa"; })(),
    viaggi: (() => { const p = (vi.viaggi || []).filter((x) => x.dal && x.dal >= oggi).sort((a, b) => a.dal.localeCompare(b.dal))[0]; return p ? `${p.dove} ${tra(giorniA(p.dal))}` : "Programmati, sognati e fatti"; })(),
  };
  app.innerHTML = `${testa("La tua vita", "Tutto quello che conta, in un posto", "#/diario")}
    <div class="vita-griglia">${SEZIONI_VITA.map(([k, ico, nome]) => `<a class="vita-tile" href="#/vita/${k}"><span class="vt-ico">${svg(ico)}</span><b>${nome}</b><small>${esc(sub[k])}</small></a>`).join("")}</div>`;
}
/* riquadro nel Diario */
function htmlVitaDiario() {
  return `<div class="sezione"><h2>La tua vita</h2><a href="#/vita">Apri</a></div>
    <div class="vita-righe">${SEZIONI_VITA.map(([k, ico, nome]) => `<a class="vita-mini" href="#/vita/${k}"><span class="vt-ico">${svg(ico)}</span><span>${nome}</span></a>`).join("")}</div>`;
}

/* ================================================================== ABITUDINI */
const GIORNI_C = ["D", "L", "M", "M", "G", "V", "S"];
const COLORI_AB = ["#3f6f6a", "#8a7444", "#5c6f91", "#9c4a4a", "#7a5c91", "#b0643c", "#4f7d4a"];
const abitudineOggi = (a, g = oggiIso()) => !a.giorni?.length || a.giorni.includes(new Date(g + "T12:00").getDay());
const fattaIl = (ab, id, g) => (ab.fatti?.[g] || []).includes(id);
function abitudiniDiOggi(ab, g = oggiIso()) { return (ab.lista || []).filter((a) => !a.archiviata && abitudineOggi(a, g)).map((a) => ({ ...a, fatta: fattaIl(ab, a.id, g) })); }
function serieAbitudine(ab, a) {
  // giorni di fila (solo quelli previsti); oggi non ancora fatto non interrompe la serie
  let g = oggiIso(), n = 0, migliore = 0, cur = 0;
  if (!fattaIl(ab, a.id, g)) g = piuGiorni(g, -1);
  for (let i = 0; i < 730; i++, g = piuGiorni(g, -1)) {
    if (!abitudineOggi(a, g)) continue;
    if (fattaIl(ab, a.id, g)) n++; else break;
  }
  // record
  const date = Object.keys(ab.fatti || {}).sort();
  if (date.length) for (let d = date[0]; d <= oggiIso(); d = piuGiorni(d, 1)) {
    if (!abitudineOggi(a, d)) continue;
    if (fattaIl(ab, a.id, d)) { cur++; migliore = Math.max(migliore, cur); } else if (d !== oggiIso()) cur = 0;
  }
  return { n, migliore: Math.max(migliore, n) };
}
async function segnaAbitudine(id, g = oggiIso()) {
  const ab = await Rac.get("abitudini"); ab.fatti = ab.fatti || {};
  const l = new Set(ab.fatti[g] || []); const ora = !l.has(id);
  ora ? l.add(id) : l.delete(id);
  ab.fatti[g] = [...l]; if (!ab.fatti[g].length) delete ab.fatti[g];
  await Rac.set("abitudini", ab); return { ab, ora };
}
function htmlAbitudiniOggi(ab) {
  const l = abitudiniDiOggi(ab); if (!l.length) return "";
  const fatte = l.filter((x) => x.fatta).length;
  return `<div class="ab-oggi">${l.map((a) => { const s = serieAbitudine(ab, a); return `<button type="button" class="ab-pill ${a.fatta ? "on" : ""}" data-ab="${a.id}" style="--c:${a.col || COLORI_AB[0]}" aria-pressed="${a.fatta}">
      <span class="ab-check">${a.fatta ? svg("spunta") : ""}</span><span class="ab-nome">${esc(a.nome)}</span>${s.n > 1 ? `<span class="ab-serie">${svg("fiamma")}${s.n}</span>` : ""}</button>`; }).join("")}</div>
    <div class="ab-barra" role="img" aria-label="${fatte} di ${l.length} fatte"><i style="width:${Math.round((fatte / l.length) * 100)}%"></i></div>`;
}
/* in Home: le abitudini di oggi (e il timer di studio se è acceso) */
async function disegnaVitaHome(el) {
  if (!el) return;
  const ab = await Rac.get("abitudini"), corso = studioInCorso();
  const l = abitudiniDiOggi(ab);
  el.innerHTML = `${corso ? `<a class="studio-pill" href="#/vita/studio">${svg("timer")}<span>Stai studiando${corso.materia ? ` ${esc(corso.materia)}` : ""}</span><b data-timer-home>${orologio(secondiStudio(corso))}</b></a>` : ""}
    ${l.length ? `<div class="sezione"><h2>Abitudini di oggi</h2><a href="#/vita/abitudini">Tutte</a></div>${htmlAbitudiniOggi(ab)}` : ""}`;
  el.onclick = async (e) => {
    const b = e.target.closest("[data-ab]"); if (!b) return;
    const { ab: nuovo, ora } = await segnaAbitudine(b.dataset.ab);
    if (ora && navigator.vibrate) navigator.vibrate(12);
    const tutte = abitudiniDiOggi(nuovo); if (ora && tutte.every((x) => x.fatta)) toast("Tutte fatte oggi. Grande!");
    disegnaVitaHome(el);
  };
  if (corso) { clearInterval(disegnaVitaHome.t); disegnaVitaHome.t = setInterval(() => { const x = $("[data-timer-home]"); if (!x) return clearInterval(disegnaVitaHome.t); x.textContent = orologio(secondiStudio(studioInCorso() || corso)); }, 1000); }
}
async function vistaAbitudini() {
  const ab = await Rac.get("abitudini"); ab.lista = ab.lista || [];
  const attive = ab.lista.filter((a) => !a.archiviata), oggi = oggiIso();
  const giorni = Array.from({ length: 7 }, (_, i) => piuGiorni(oggi, i - 6));
  app.innerHTML = `${testa("Abitudini", attive.length ? "Un passo al giorno" : "Costruisci le tue routine")}
    ${attive.length ? `<section class="ab-hero"><div class="hm">Oggi</div>${htmlAbitudiniOggi(ab) || `<p class="muted">Oggi niente in programma.</p>`}</section>
    <div class="sezione"><h2>Le tue abitudini</h2></div>
    <div class="lista ab-lista">${attive.map((a) => { const s = serieAbitudine(ab, a); return `<div class="voce ab-voce" data-mod="${a.id}" style="--c:${a.col || COLORI_AB[0]}">
      <div class="corpo"><div class="tit">${esc(a.nome)}</div><div class="sub">${a.giorni?.length && a.giorni.length < 7 ? a.giorni.slice().sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7)).map((d) => GIORNI[d].slice(0, 3)).join(" ") : "Ogni giorno"}${s.migliore ? ` · record ${s.migliore}` : ""}</div>
        <div class="ab-sett">${giorni.map((g) => `<button type="button" class="ab-g ${fattaIl(ab, a.id, g) ? "on" : ""} ${abitudineOggi(a, g) ? "" : "off"}" data-ab="${a.id}" data-g="${g}" aria-label="${dataIt(g)}"><small>${GIORNI_C[new Date(g + "T12:00").getDay()]}</small></button>`).join("")}</div></div>
      <div class="ab-num"><b>${s.n}</b><small>${s.n === 1 ? "giorno" : "giorni"}<br>di fila</small></div></div>`; }).join("")}</div>
    <p class="small muted" style="margin:10px 4px">Tocca un giorno della settimana per segnarlo o toglierlo. Tocca il nome per modificarla.</p>`
    : `<div class="vuoto-bello">${svg("fiamma", "ico big")}<h3>Le piccole cose, ogni giorno</h3><p>Bere 2 litri d'acqua, studiare un'ora, leggere 10 pagine, andare a letto presto: segnale qui e guarda crescere la serie di giorni di fila.</p>
      <div class="ab-esempi">${["Bere 2 litri d'acqua", "Studiare 1 ora", "Leggere 10 pagine", "Palestra", "A letto entro mezzanotte", "10 minuti di stretching"].map((t) => `<button type="button" class="chip" data-es="${esc(t)}">${esc(t)}</button>`).join("")}</div></div>`}`;
  app.onclick = async (e) => {
    const es = e.target.closest("[data-es]"); if (es) return modificaAbitudine({ nome: es.dataset.es }, vistaAbitudini);
    const b = e.target.closest("[data-ab]");
    if (b) { if (b.classList.contains("off") && !b.classList.contains("on")) return; await segnaAbitudine(b.dataset.ab, b.dataset.g || oggi); return vistaAbitudini(); }
    const m = e.target.closest("[data-mod]"); if (m) return modificaAbitudine(ab.lista.find((a) => a.id === m.dataset.mod), vistaAbitudini);
  };
  fabVita("Nuova abitudine", () => modificaAbitudine({}, vistaAbitudini));
}
function modificaAbitudine(a, dopo) {
  const nuovo = !a.id; let giorni = a.giorni?.length ? [...a.giorni] : [0, 1, 2, 3, 4, 5, 6], col = a.col || COLORI_AB[Math.floor(Math.random() * COLORI_AB.length)];
  const v = foglio(`<h3>${nuovo ? "Nuova abitudine" : "Abitudine"} ${xBtn}</h3><form id="fab">
    <label class="campo"><span>Cosa vuoi fare</span><input type="text" name="nome" value="${esc(a.nome || "")}" placeholder="Es. Bere 2 litri d'acqua" required autocomplete="off"></label>
    <div class="campo"><span>In quali giorni</span><div class="ab-giorni" id="ab-gg">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" data-d="${d}">${GIORNI[d].slice(0, 3)}</button>`).join("")}</div>
      <div class="ap-chips" style="margin-top:8px"><button type="button" class="chip" data-tutti="1">Tutti i giorni</button><button type="button" class="chip" data-feriali="1">Lun–Ven</button></div></div>
    <div class="campo"><span>Colore</span><div class="ab-colori" id="ab-col">${COLORI_AB.map((c) => `<button type="button" data-c="${c}" style="--c:${c}" aria-label="Colore"></button>`).join("")}</div></div>
    <button class="btn block">Salva</button>
    ${nuovo ? "" : `<button type="button" class="btn danger block" id="ab-del" style="margin-top:8px">Elimina abitudine</button>`}</form>`);
  const disegna = () => { $$("#ab-gg [data-d]", v).forEach((b) => b.classList.toggle("on", giorni.includes(+b.dataset.d))); $$("#ab-col [data-c]", v).forEach((b) => b.classList.toggle("on", b.dataset.c === col)); };
  v.onclick = (e) => {
    const d = e.target.closest("[data-d]"); if (d) { const n = +d.dataset.d; giorni = giorni.includes(n) ? giorni.filter((x) => x !== n) : [...giorni, n]; }
    if (e.target.closest("[data-tutti]")) giorni = [0, 1, 2, 3, 4, 5, 6];
    if (e.target.closest("[data-feriali]")) giorni = [1, 2, 3, 4, 5];
    const c = e.target.closest("[data-c]"); if (c) col = c.dataset.c;
    disegna();
  };
  disegna();
  $("#fab", v).onsubmit = async (e) => {
    e.preventDefault(); const nome = e.target.nome.value.trim(); if (!nome) return;
    if (!giorni.length) return toast("Scegli almeno un giorno");
    const ab = await Rac.get("abitudini"); ab.lista = ab.lista || [];
    const x = { ...a, nome, giorni: giorni.length === 7 ? [] : giorni.sort(), col };
    if (nuovo) { x.id = nuovoId(); x.creata = oggiIso(); ab.lista.push(x); } else ab.lista = ab.lista.map((y) => (y.id === a.id ? x : y));
    await Rac.set("abitudini", ab); v.chiudi(); toast("Salvata"); dopo && dopo();
  };
  $("#ab-del", v) && ($("#ab-del", v).onclick = async () => {
    if (!(await conferma(`Eliminare “${a.nome}”?`, "Elimina", "Si cancella anche lo storico dei giorni fatti."))) return;
    const ab = await Rac.get("abitudini"); ab.lista = (ab.lista || []).filter((y) => y.id !== a.id);
    for (const g of Object.keys(ab.fatti || {})) { ab.fatti[g] = ab.fatti[g].filter((id) => id !== a.id); if (!ab.fatti[g].length) delete ab.fatti[g]; }
    await Rac.set("abitudini", ab); v.chiudi(); toast("Eliminata"); dopo && dopo();
  });
}

/* ================================================================== STUDIO */
const studioInCorso = () => { try { return JSON.parse(memo.get("studio-timer") || "null"); } catch { return null; } };
const secondiStudio = (c) => Math.max(0, Math.round(((c.pausa || Date.now()) - c.inizio) / 1000 - (c.pausaTot || 0)));
const orologio = (s) => `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ":" : ""}${String(Math.floor((s % 3600) / 60)).padStart(Math.floor(s / 3600) ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;
const durata = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);
const minutiStudio = (st, da, a, esame) => (st.sessioni || []).filter((s) => s.data >= da && s.data <= a && (esame == null || s.esame === esame)).reduce((t, s) => t + s.minuti, 0);
let timerStudio = null;
async function vistaStudio() {
  const [st, esami] = await Promise.all([Rac.get("studio"), api("/api/diario?tipo=esame")]);
  const oggi = oggiIso(), lun = lunedi(oggi), corso = studioInCorso();
  const aperti = esami.map((x) => ({ x, quando: prossimoAppello(x), c: esameCalcolato(x.extra) })).filter((e) => !e.c.completo && e.c.esito !== "non idoneo")
    .sort((a, b) => (a.quando || "9999").localeCompare(b.quando || "9999"));
  const prossimo = aperti.find((e) => e.quando);
  const obiettivo = st.obiettivo || 120, oggiMin = minutiStudio(st, oggi, oggi);
  const settimana = Array.from({ length: 7 }, (_, i) => { const g = piuGiorni(lun, i); return { g, m: minutiStudio(st, g, g) }; });
  const maxS = Math.max(60, ...settimana.map((x) => x.m));
  const perEsame = aperti.map((e) => ({ ...e, min: minutiStudio(st, "0000", "9999", e.x.id) }));
  app.innerHTML = `${testa("Studio", prossimo ? `${prossimo.x.titolo} ${tra(giorniA(prossimo.quando))}` : "Il timer per studiare")}
    <section class="hero studio-hero">
      <div class="sh-materia"><label>${svg("laurea")}<select id="st-esame" aria-label="Cosa studi"><option value="">Studio libero</option>${aperti.map((e) => `<option value="${e.x.id}" ${(corso?.esame ?? prossimo?.x.id) === e.x.id ? "selected" : ""}>${esc(e.x.titolo)}</option>`).join("")}</select></label></div>
      <div class="sh-orologio" id="st-orologio" aria-live="off">${corso ? orologio(secondiStudio(corso)) : "0:00"}</div>
      <div class="sh-modo">${corso ? (corso.pausa ? "In pausa" : corso.durata ? `Sessione da ${corso.durata} minuti` : "Sto contando") : ""}</div>
      <div class="sh-tasti">${corso
        ? `<button type="button" class="btn sec" id="st-pausa">${corso.pausa ? "Riprendi" : "Pausa"}</button><button type="button" class="btn" id="st-stop">Fine: salva</button>`
        : `<button type="button" class="btn" id="st-via" data-d="0">${svg("avvia")} Inizia</button><button type="button" class="btn sec" data-d="25">25 min</button><button type="button" class="btn sec" data-d="50">50 min</button>`}</div>
      ${corso ? `<button type="button" class="link-btn sh-annulla" id="st-annulla">Annulla senza salvare</button>` : ""}
    </section>
    <div class="studio-numeri">
      <button type="button" id="st-obiettivo" class="sn-oggi"><small>Oggi</small><b>${durata(oggiMin)}</b><span class="sn-barra"><i style="width:${Math.min(100, Math.round((oggiMin / obiettivo) * 100))}%"></i></span><em>obiettivo ${durata(obiettivo)}</em></button>
      <div><small>Settimana</small><b>${durata(settimana.reduce((t, x) => t + x.m, 0))}</b></div>
    </div>
    <div class="studio-sett" role="img" aria-label="Minuti di studio questa settimana">${settimana.map((x) => `<div class="${x.g === oggi ? "oggi" : ""}"><i style="height:${Math.round((x.m / maxS) * 100)}%"></i><small>${GIORNI_C[new Date(x.g + "T12:00").getDay()]}</small></div>`).join("")}</div>
    ${perEsame.length ? `<div class="sezione"><h2>Per esame</h2><a href="#/diario/esame">Esami</a></div>
      <div class="lista">${perEsame.map((e) => `<div class="voce"><div class="corpo"><div class="tit">${esc(e.x.titolo)}</div><div class="sub">${e.quando ? `${dataIt(e.quando)} · ${tra(giorniA(e.quando))}` : "Data da fissare"}</div></div><div class="dx-num"><b>${durata(e.min)}</b><small>studiate</small></div></div>`).join("")}</div>` : ""}
    <div class="sezione"><h2>Ultime sessioni</h2><button type="button" class="link-btn" id="st-man">＋ Aggiungi a mano</button></div>
    ${(st.sessioni || []).length ? `<div class="lista">${st.sessioni.slice().sort((a, b) => b.data.localeCompare(a.data) || (b.ora || "").localeCompare(a.ora || "")).slice(0, 12).map((s) => `<div class="voce" data-sess="${s.id}"><div class="corpo"><div class="tit">${esc(s.materia || "Studio libero")}</div><div class="sub">${dataIt(s.data)}${s.ora ? ` · ${s.ora}` : ""}</div></div><div class="dx-num"><b>${durata(s.minuti)}</b></div></div>`).join("")}</div>`
      : `<div class="vuoto">Premi <b>Inizia</b> quando ti metti a studiare: il tempo si salva da solo, anche se chiudi l'app.</div>`}`;
  const scelta = () => { const id = +$("#st-esame").value || null; return { esame: id, materia: id ? aperti.find((e) => e.x.id === id)?.x.titolo : "" }; };
  const salvaT = (c) => memo.set("studio-timer", c ? JSON.stringify(c) : null);
  clearInterval(timerStudio);
  if (corso) timerStudio = setInterval(() => {
    const c = studioInCorso(), el = $("#st-orologio"); if (!c || !el) return clearInterval(timerStudio);
    const s = secondiStudio(c); el.textContent = c.durata ? orologio(Math.max(0, c.durata * 60 - s)) : orologio(s);
    if (c.durata && s >= c.durata * 60 && !c.avvisato) { c.avvisato = true; salvaT(c); toast(`${c.durata} minuti fatti: fai una pausa!`, 6000); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
  }, 1000);
  $(".sh-tasti").onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.d != null) { salvaT({ inizio: Date.now(), durata: +b.dataset.d || 0, ...scelta() }); return vistaStudio(); }
    if (b.id === "st-pausa") { const c = studioInCorso(); if (c.pausa) { c.pausaTot = (c.pausaTot || 0) + (Date.now() - c.pausa) / 1000; delete c.pausa; } else c.pausa = Date.now(); salvaT(c); return vistaStudio(); }
    if (b.id === "st-stop") {
      const c = studioInCorso(), min = Math.round(secondiStudio(c) / 60);
      salvaT(null);
      if (min < 1) { toast("Meno di un minuto: non lo salvo"); return vistaStudio(); }
      const s = await Rac.get("studio"); s.sessioni = s.sessioni || [];
      const d = new Date(c.inizio), data = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      s.sessioni.push({ id: nuovoId(), data, ora: d.toTimeString().slice(0, 5), minuti: min, esame: c.esame || null, materia: c.materia || "" });
      await Rac.set("studio", s); toast(`Salvato: ${durata(min)} di studio`); vistaStudio();
    }
  };
  $("#st-esame").onchange = () => { const c = studioInCorso(); if (c) { Object.assign(c, scelta()); salvaT(c); } };
  $("#st-annulla") && ($("#st-annulla").onclick = async () => { if (await conferma("Annullare la sessione?", "Annulla sessione", "Il tempo contato non viene salvato.")) { salvaT(null); vistaStudio(); } });
  $("#st-obiettivo").onclick = async () => { const n = await chiedi("Obiettivo di studio al giorno (minuti)", String(obiettivo), { tipo: "number" }); if (n && +n > 0) { const s = await Rac.get("studio"); s.obiettivo = Math.round(+n); await Rac.set("studio", s); vistaStudio(); } };
  $("#st-man").onclick = () => sessioneManuale(aperti, null);
  app.onclick = (e) => { const r = e.target.closest("[data-sess]"); if (r) sessioneManuale(aperti, (st.sessioni || []).find((s) => s.id === r.dataset.sess)); };
}
function sessioneManuale(aperti, s) {
  const v = foglio(`<h3>${s ? "Sessione di studio" : "Aggiungi studio"} ${xBtn}</h3><form id="fsm">
    <label class="campo"><span>Cosa</span><select name="esame"><option value="">Studio libero</option>${aperti.map((e) => `<option value="${e.x.id}" ${s?.esame === e.x.id ? "selected" : ""}>${esc(e.x.titolo)}</option>`).join("")}</select></label>
    <div class="riga"><label class="campo"><span>Giorno</span><input type="date" name="data" value="${esc(s?.data || oggiIso())}"></label><label class="campo"><span>Minuti</span><input type="number" name="minuti" inputmode="numeric" min="1" max="900" value="${s?.minuti || 60}"></label></div>
    <button class="btn block">Salva</button>${s ? `<button type="button" class="btn danger block" id="sm-del" style="margin-top:8px">Elimina</button>` : ""}</form>`);
  $("#fsm", v).onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, st = await Rac.get("studio"); st.sessioni = st.sessioni || [];
    const id = +f.esame.value || null, x = { id: s?.id || nuovoId(), data: f.data.value || oggiIso(), ora: s?.ora || "", minuti: Math.max(1, Math.round(+f.minuti.value || 0)), esame: id, materia: id ? aperti.find((a) => a.x.id === id)?.x.titolo || "" : "" };
    st.sessioni = s ? st.sessioni.map((y) => (y.id === s.id ? x : y)) : [...st.sessioni, x];
    await Rac.set("studio", st); v.chiudi(); toast("Salvato"); vistaStudio();
  };
  $("#sm-del", v) && ($("#sm-del", v).onclick = async () => { const st = await Rac.get("studio"); st.sessioni = (st.sessioni || []).filter((y) => y.id !== s.id); await Rac.set("studio", st); v.chiudi(); vistaStudio(); });
}

/* ================================================================== SPESE E ABBONAMENTI */
const CAT_SPESE = [["casa", "Casa", "#5c6f91"], ["spesa", "Spesa", "#4f7d4a"], ["mangiare", "Mangiare fuori", "#b0643c"], ["auto", "Auto e trasporti", "#3f6f6a"],
  ["svago", "Svago", "#7a5c91"], ["vestiti", "Vestiti", "#9c4a4a"], ["studio", "Studio", "#8a7444"], ["salute", "Salute", "#c0504d"], ["abbonamenti", "Abbonamenti", "#4a6d8c"], ["regali", "Regali", "#a0527a"], ["altro", "Altro", "#7c828c"]];
const catSpesa = (k) => CAT_SPESE.find((c) => c[0] === k) || CAT_SPESE[CAT_SPESE.length - 1];
/* tutte le spese di un mese: le voci + i rifornimenti dell'auto */
function speseMese(sp, au, ym) {
  const l = (sp.voci || []).filter((x) => meseDi(x.data) === ym);
  for (const ve of au.veicoli || []) for (const r of ve.rifornimenti || []) if (meseDi(r.data) === ym && r.euro) l.push({ id: "r-" + r.id, data: r.data, importo: r.euro, cat: "auto", nota: `Rifornimento ${ve.nome}`, auto: ve.id });
  return l.sort((a, b) => b.data.localeCompare(a.data));
}
const totaleMese = (sp, au, ym) => speseMese(sp, au, ym).reduce((t, x) => t + x.importo, 0);
const costoMese = (a) => (a.ogni === "anno" ? a.importo / 12 : a.ogni === "settimana" ? (a.importo * 52) / 12 : a.importo);
const passoAbb = (a, d) => (a.ogni === "anno" ? piuMesi(d, 12) : a.ogni === "settimana" ? piuGiorni(d, 7) : piuMesi(d, 1));
/* rinnovi passati: avanzo la data, segno la spesa e aggiorno il calendario */
async function aggiornaAbbonamenti() {
  const sp = await Rac.get("spese"); let cambiato = false; const oggi = oggiIso();
  for (const a of sp.abbonamenti || []) {
    let giri = 0;
    while (a.attivo !== false && a.prossimo && a.prossimo < oggi && giri++ < 60) {
      if (a.segna !== false) { sp.voci = sp.voci || []; sp.voci.push({ id: nuovoId(), data: a.prossimo, importo: a.importo, cat: "abbonamenti", nota: a.nome, abb: a.id }); }
      a.prossimo = passoAbb(a, a.prossimo); cambiato = true;
    }
    if (cambiato && a.app) await collegaCalendario(a, datiRinnovo(a));
  }
  if (cambiato) await Rac.set("spese", sp);
  return sp;
}
const datiRinnovo = (a) => ({ titolo: `Rinnovo ${a.nome} · ${euro(a.importo)}`, inizio: a.prossimo, categoria: "personale", icona: "🔁", avviso: a.avviso ?? null });
async function vistaSpese(ymScelto) {
  const [sp, au] = await Promise.all([aggiornaAbbonamenti(), Rac.get("auto")]);
  const ym = /^\d{4}-\d{2}$/.test(ymScelto || "") ? ymScelto : meseDi(oggiIso()), corrente = ym === meseDi(oggiIso());
  const l = speseMese(sp, au, ym), tot = l.reduce((t, x) => t + x.importo, 0), budget = sp.budget || 0;
  const giorniMese = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate(), oggiG = corrente ? new Date().getDate() : giorniMese;
  const perCat = CAT_SPESE.map(([k, n, c]) => ({ k, n, c, t: l.filter((x) => x.cat === k).reduce((s, x) => s + x.importo, 0) })).filter((x) => x.t).sort((a, b) => b.t - a.t);
  const abb = (sp.abbonamenti || []).filter((a) => a.attivo !== false).sort((a, b) => (a.prossimo || "9").localeCompare(b.prossimo || "9"));
  const mensili = abb.reduce((t, a) => t + costoMese(a), 0);
  const perGiorno = {}; for (const x of l) (perGiorno[x.data] = perGiorno[x.data] || []).push(x);
  const perc = budget ? Math.min(100, Math.round((tot / budget) * 100)) : 0;
  const prima = meseDi(piuMesi(ym + "-15", -1)), dopo = meseDi(piuMesi(ym + "-15", 1));
  app.innerHTML = `${testa("Spese", "Quanto spendi, senza sorprese")}
    <section class="hero spese-hero">
      <div class="sp-mese"><a href="#/vita/spese/${prima}" class="iconbtn" aria-label="Mese prima">‹</a><b>${nomeMese(ym)}</b>${corrente ? `<span class="iconbtn vuoto-b"></span>` : `<a href="#/vita/spese/${dopo}" class="iconbtn" aria-label="Mese dopo">›</a>`}</div>
      <div class="sp-tot">${euro(tot)}</div>
      ${budget ? `<div class="sp-budget"><span class="sp-traccia ${tot > budget ? "oltre" : perc > 80 ? "quasi" : ""}"><i style="width:${perc}%"></i></span>
        <div class="sp-righe"><span>${tot > budget ? `Oltre di ${euro(tot - budget)}` : `Restano ${euro(budget - tot)}`}</span><button type="button" class="link-btn" id="sp-budget">Budget ${euro(budget)}</button></div>
        ${corrente && tot <= budget ? `<p class="sp-consiglio">Puoi spendere circa <b>${euro((budget - tot) / Math.max(1, giorniMese - oggiG + 1))}</b> al giorno fino a fine mese.</p>` : ""}</div>`
        : `<button type="button" class="link-btn sp-budget-nuovo" id="sp-budget">Imposta un budget mensile</button>`}
    </section>
    <form class="sp-veloce" id="sp-veloce"><input type="text" name="importo" inputmode="decimal" placeholder="€ 0,00" aria-label="Importo" autocomplete="off"><input type="text" name="nota" placeholder="Per cosa? Es. benzina" aria-label="Per cosa" autocomplete="off"><button class="btn" aria-label="Aggiungi">${svg("piu")}</button>
      <div class="sp-cats" id="sp-cats">${CAT_SPESE.map(([k, n, c], i) => `<button type="button" class="chip ${i === 0 && !memo.get("ult-cat-spesa") || memo.get("ult-cat-spesa") === k ? "on" : ""}" data-cat="${k}" style="--c:${c}">${n}</button>`).join("")}</div></form>
    ${perCat.length ? `<div class="sp-categorie">${perCat.map((x) => `<div class="sp-cat"><span><i style="background:${x.c}"></i>${x.n}</span><b>${euro(x.t)}</b><span class="sp-cat-barra"><i style="width:${Math.round((x.t / perCat[0].t) * 100)}%;background:${x.c}"></i></span></div>`).join("")}</div>` : ""}
    <div class="sezione"><h2>Abbonamenti</h2><button type="button" class="link-btn" id="sp-abb-nuovo">＋ Aggiungi</button></div>
    ${abb.length ? `<div class="abb-tot"><span>Ti costano <b>${euro(mensili)}</b> al mese</span><span><b>${euro(mensili * 12)}</b> all'anno</span></div>
      <div class="lista">${abb.map((a) => `<div class="voce" data-abb="${a.id}"><div class="thumb ic">${svg("ripeti")}</div><div class="corpo"><div class="tit">${esc(a.nome)}</div><div class="sub">${euro(a.importo)} ${a.ogni === "anno" ? "all'anno" : a.ogni === "settimana" ? "a settimana" : "al mese"}${a.prossimo ? ` · rinnovo ${tra(giorniA(a.prossimo))}` : ""}</div></div><div class="dx">›</div></div>`).join("")}</div>`
      : `<p class="small muted" style="margin:0 4px 14px">Netflix, Spotify, palestra, telefono, cloud… Aggiungili: ti dico quanto spendi in un anno e ti ricordo i rinnovi.</p>`}
    <div class="sezione"><h2>Movimenti</h2></div>
    ${l.length ? Object.entries(perGiorno).map(([g, xs]) => `<div class="sp-giorno"><div class="sp-gtit"><span>${giorniA(g) === 0 ? "Oggi" : giorniA(g) === -1 ? "Ieri" : dataIt(g).replace(/ \d{4}$/, "")}</span><b>${euro(xs.reduce((t, x) => t + x.importo, 0))}</b></div>
      <div class="lista">${xs.map((x) => `<div class="voce" data-sp="${x.id}"><span class="sp-pallino" style="background:${catSpesa(x.cat)[2]}"></span><div class="corpo"><div class="tit">${esc(x.nota || catSpesa(x.cat)[1])}</div><div class="sub">${catSpesa(x.cat)[1]}${x.auto ? " · dall'Auto" : x.abb ? " · rinnovo automatico" : ""}</div></div><div class="dx-num"><b>${euro(x.importo)}</b></div></div>`).join("")}</div></div>`).join("")
      : `<div class="vuoto">Nessuna spesa ${corrente ? "questo mese" : "in questo mese"}. Scrivi l'importo qui sopra e premi ＋.</div>`}`;
  let cat = memo.get("ult-cat-spesa") || "casa";
  $("#sp-cats").onclick = (e) => { const b = e.target.closest("[data-cat]"); if (!b) return; cat = b.dataset.cat; $$("#sp-cats .chip").forEach((x) => x.classList.toggle("on", x === b)); };
  $("#sp-veloce").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, imp = numDec(f.importo.value);
    if (!imp || imp <= 0) { toast("Scrivi quanto hai speso"); f.importo.focus(); return; }
    const s = await Rac.get("spese"); s.voci = s.voci || [];
    s.voci.push({ id: nuovoId(), data: corrente ? oggiIso() : ym + "-01", importo: Math.round(imp * 100) / 100, cat, nota: f.nota.value.trim() });
    memo.set("ult-cat-spesa", cat); await Rac.set("spese", s); toast(`Segnato: ${euro(imp)}`); vistaSpese(ym);
  };
  $("#sp-budget").onclick = async () => { const n = await chiedi("Budget mensile (€)", budget ? String(budget) : "", { tipo: "number", aiuto: "Lascia vuoto per toglierlo." }); if (n === null) return; const s = await Rac.get("spese"); s.budget = numDec(n) || 0; await Rac.set("spese", s); vistaSpese(ym); };
  $("#sp-abb-nuovo").onclick = () => modificaAbbonamento({}, () => vistaSpese(ym));
  app.onclick = (e) => {
    const a = e.target.closest("[data-abb]"); if (a) return modificaAbbonamento(abb.find((x) => x.id === a.dataset.abb), () => vistaSpese(ym));
    const r = e.target.closest("[data-sp]"); if (!r) return;
    const x = l.find((y) => y.id === r.dataset.sp); if (x.auto) { location.hash = "#/vita/auto/" + x.auto; return; }
    modificaSpesa(x, () => vistaSpese(ym));
  };
}
function modificaSpesa(x, dopo) {
  const v = foglio(`<h3>Spesa ${xBtn}</h3><form id="fsp">
    <div class="riga"><label class="campo"><span>Importo (€)</span><input type="text" name="importo" inputmode="decimal" value="${String(x.importo).replace(".", ",")}"></label><label class="campo"><span>Giorno</span><input type="date" name="data" value="${esc(x.data)}"></label></div>
    <label class="campo"><span>Per cosa</span><input type="text" name="nota" value="${esc(x.nota || "")}"></label>
    <label class="campo"><span>Categoria</span><select name="cat">${CAT_SPESE.map(([k, n]) => `<option value="${k}" ${k === x.cat ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <button class="btn block">Salva</button><button type="button" class="btn danger block" id="sp-del" style="margin-top:8px">Elimina</button></form>`);
  $("#fsp", v).onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, imp = numDec(f.importo.value); if (!imp) return toast("Importo non valido");
    const s = await Rac.get("spese"); s.voci = (s.voci || []).map((y) => (y.id === x.id ? { ...y, importo: Math.round(imp * 100) / 100, data: f.data.value || y.data, nota: f.nota.value.trim(), cat: f.cat.value } : y));
    await Rac.set("spese", s); v.chiudi(); dopo();
  };
  $("#sp-del", v).onclick = async () => { const s = await Rac.get("spese"); s.voci = (s.voci || []).filter((y) => y.id !== x.id); await Rac.set("spese", s); v.chiudi(); toast("Eliminata"); dopo(); };
}
function modificaAbbonamento(a, dopo) {
  const nuovo = !a.id;
  const v = foglio(`<h3>${nuovo ? "Nuovo abbonamento" : esc(a.nome)} ${xBtn}</h3><form id="fabb">
    <label class="campo"><span>Nome</span><input type="text" name="nome" value="${esc(a.nome || "")}" placeholder="Es. Netflix" required autocomplete="off"></label>
    ${nuovo ? `<div class="ap-chips" id="abb-es">${["Netflix", "Spotify", "Disney+", "Amazon Prime", "Palestra", "Telefono", "iCloud", "Internet casa"].map((t) => `<button type="button" class="chip" data-n="${t}">${t}</button>`).join("")}</div>` : ""}
    <div class="riga"><label class="campo"><span>Costo (€)</span><input type="text" name="importo" inputmode="decimal" value="${a.importo != null ? String(a.importo).replace(".", ",") : ""}" placeholder="12,99" required></label>
      <label class="campo"><span>Ogni</span><select name="ogni"><option value="mese">Mese</option><option value="anno" ${a.ogni === "anno" ? "selected" : ""}>Anno</option><option value="settimana" ${a.ogni === "settimana" ? "selected" : ""}>Settimana</option></select></label></div>
    <label class="campo"><span>Prossimo rinnovo</span><input type="date" name="prossimo" value="${esc(a.prossimo || "")}"></label>
    <label class="voce switch-voce" style="padding:4px 0 12px"><div class="corpo"><div class="tit">Segna la spesa da solo a ogni rinnovo</div></div><span class="switch"><input type="checkbox" name="segna" ${a.segna === false ? "" : "checked"}></span></label>
    <label class="voce switch-voce" style="padding:4px 0 12px"><div class="corpo"><div class="tit">Metti il rinnovo nel Calendario</div></div><span class="switch"><input type="checkbox" name="cal" ${a.app ? "checked" : ""}></span></label>
    <div id="abb-av" ${a.app ? "" : "hidden"}>${avvisiChips(a.avviso)}</div>
    <button class="btn block">Salva</button>${nuovo ? "" : `<button type="button" class="btn danger block" id="abb-del" style="margin-top:8px">Elimina abbonamento</button>`}</form>`);
  const avv = leggiAvvisi(v), f = $("#fabb", v);
  f.cal.onchange = () => { $("#abb-av", v).hidden = !f.cal.checked; };
  $("#abb-es", v) && ($("#abb-es", v).onclick = (e) => { const b = e.target.closest("[data-n]"); if (b) { f.nome.value = b.dataset.n; f.importo.focus(); } });
  f.onsubmit = async (e) => {
    e.preventDefault(); const imp = numDec(f.importo.value); if (!f.nome.value.trim() || !imp) return toast("Nome e costo");
    const s = await Rac.get("spese"); s.abbonamenti = s.abbonamenti || [];
    const x = { ...a, id: a.id || nuovoId(), nome: f.nome.value.trim(), importo: Math.round(imp * 100) / 100, ogni: f.ogni.value, prossimo: f.prossimo.value || null, segna: f.segna.checked, avviso: avv(), attivo: true };
    const ev = await collegaCalendario(x, f.cal.checked && x.prossimo ? datiRinnovo(x) : null);
    s.abbonamenti = nuovo ? [...s.abbonamenti, x] : s.abbonamenti.map((y) => (y.id === a.id ? x : y));
    await Rac.set("spese", s); v.chiudi(); toast("Salvato"); versoIphone([ev]); dopo();
  };
  $("#abb-del", v) && ($("#abb-del", v).onclick = async () => {
    if (!(await conferma(`Eliminare ${a.nome}?`, "Elimina", "Le spese già segnate restano."))) return;
    await collegaCalendario(a, null);
    const s = await Rac.get("spese"); s.abbonamenti = (s.abbonamenti || []).filter((y) => y.id !== a.id); await Rac.set("spese", s); v.chiudi(); dopo();
  });
}

/* ================================================================== AUTO */
const SCAD_AUTO = [["revisione", "Revisione"], ["bollo", "Bollo"], ["assicurazione", "Assicurazione"]];
function prossimeScadenzeAuto(au) {
  const out = [];
  for (const ve of au.veicoli || []) {
    for (const [k, n] of SCAD_AUTO) if (ve.scadenze?.[k]?.data) out.push({ nome: `${n} ${ve.nome}`, data: ve.scadenze[k].data, ve });
    const t = statoTagliando(ve); if (t?.data) out.push({ nome: `Tagliando ${ve.nome}`, data: t.data, ve });
  }
  return out.sort((a, b) => a.data.localeCompare(b.data));
}
function statoTagliando(ve) {
  const t = ve.tagliando; if (!t || (!t.ogniKm && !t.ogniMesi)) return null;
  const kmMancano = t.ogniKm && t.ultimoKm != null && ve.km != null ? t.ultimoKm + t.ogniKm - ve.km : null;
  const data = t.ogniMesi && t.ultimaData ? piuMesi(t.ultimaData, t.ogniMesi) : null;
  return { kmMancano, data };
}
function consumi(ve) {
  // km/l tra un pieno e l'altro
  const r = (ve.rifornimenti || []).filter((x) => x.km).sort((a, b) => a.km - b.km);
  const tratti = []; let ult = null, litri = 0;
  for (const x of r) { if (ult) litri += x.litri || 0; if (x.pieno) { if (ult && litri) tratti.push({ km: x.km - ult.km, litri, kml: (x.km - ult.km) / litri }); ult = x; litri = 0; } }
  const tutti = ve.rifornimenti || [], anno = String(new Date().getFullYear());
  const eurL = tutti.filter((x) => x.euro && x.litri).map((x) => x.euro / x.litri);
  return { kml: tratti.length ? tratti.reduce((t, x) => t + x.km, 0) / tratti.reduce((t, x) => t + x.litri, 0) : null, ultimo: tratti[tratti.length - 1]?.kml ?? null,
    prezzo: eurL.length ? eurL[eurL.length - 1] : null, anno: tutti.filter((x) => x.data.startsWith(anno)).reduce((t, x) => t + (x.euro || 0), 0) };
}
async function vistaAuto() {
  const au = await Rac.get("auto"); const l = au.veicoli || [];
  if (l.length === 1 && !sessionStorage.getItem("auto-lista")) { location.replace("#/vita/auto/" + l[0].id); return; }
  app.innerHTML = `${testa("Auto", l.length ? "I tuoi veicoli" : "Scadenze, tagliando e consumi")}
    ${l.length ? `<div class="lista">${l.map((ve) => { const s = prossimeScadenzeAuto({ veicoli: [ve] })[0]; return `<a class="voce" href="#/vita/auto/${ve.id}"><div class="thumb ic">${svg("auto")}</div><div class="corpo"><div class="tit">${esc(ve.nome)}</div><div class="sub">${[ve.targa ? esc(ve.targa) : "", ve.km != null ? `${kmIt(ve.km)} km` : "", s ? `${s.nome.split(" ")[0]} ${tra(giorniA(s.data))}` : ""].filter(Boolean).join(" · ")}</div></div><div class="dx">›</div></a>`; }).join("")}</div>`
      : `<div class="vuoto-bello">${svg("auto", "ico big")}<h3>La tua auto, sotto controllo</h3><p>Revisione, bollo e assicurazione con l'avviso nel Calendario, il tagliando calcolato sui km, i rifornimenti con consumi e spesa dell'anno.</p><button type="button" class="btn" id="au-primo">Aggiungi la tua auto</button></div>`}`;
  $("#au-primo") && ($("#au-primo").onclick = () => modificaVeicolo({}));
  fabVita("Aggiungi un veicolo", () => modificaVeicolo({}));
}
function modificaVeicolo(ve) {
  const nuovo = !ve.id;
  const v = foglio(`<h3>${nuovo ? "Nuovo veicolo" : esc(ve.nome)} ${xBtn}</h3><form id="fve">
    <label class="campo"><span>Nome</span><input type="text" name="nome" value="${esc(ve.nome || "")}" placeholder="Es. Panda" required autocomplete="off"></label>
    <div class="riga"><label class="campo"><span>Targa</span><input type="text" name="targa" value="${esc(ve.targa || "")}" placeholder="AB123CD" autocapitalize="characters" autocomplete="off"></label>
      <label class="campo"><span>Km attuali</span><input type="text" name="km" inputmode="numeric" value="${ve.km != null ? ve.km : ""}" placeholder="85000"></label></div>
    <button class="btn block">Salva</button>${nuovo ? "" : `<button type="button" class="btn danger block" id="ve-del" style="margin-top:8px">Elimina veicolo</button>`}</form>`);
  $("#fve", v).onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; if (!f.nome.value.trim()) return;
    const au = await Rac.get("auto"); au.veicoli = au.veicoli || [];
    const x = { scadenze: {}, rifornimenti: [], ...ve, id: ve.id || nuovoId(), nome: f.nome.value.trim(), targa: f.targa.value.trim().toUpperCase(), km: numIt(f.km.value) };
    au.veicoli = nuovo ? [...au.veicoli, x] : au.veicoli.map((y) => (y.id === ve.id ? x : y));
    await Rac.set("auto", au); v.chiudi(); location.hash = "#/vita/auto/" + x.id; if (!nuovo) vistaVeicolo(x.id);
  };
  $("#ve-del", v) && ($("#ve-del", v).onclick = async () => {
    if (!(await conferma(`Eliminare ${ve.nome}?`, "Elimina", "Si cancellano anche rifornimenti e scadenze (e i loro appuntamenti)."))) return;
    for (const [k] of SCAD_AUTO) if (ve.scadenze?.[k]) await collegaCalendario(ve.scadenze[k], null);
    if (ve.tagliando) await collegaCalendario(ve.tagliando, null);
    const au = await Rac.get("auto"); au.veicoli = (au.veicoli || []).filter((y) => y.id !== ve.id); await Rac.set("auto", au); v.chiudi(); sessionStorage.setItem("auto-lista", "1"); location.hash = "#/vita/auto";
  });
}
async function salvaVeicolo(ve) { const au = await Rac.get("auto"); au.veicoli = (au.veicoli || []).map((y) => (y.id === ve.id ? ve : y)); await Rac.set("auto", au); }
async function vistaVeicolo(id) {
  const au = await Rac.get("auto"), ve = (au.veicoli || []).find((x) => x.id === id);
  if (!ve) { location.hash = "#/vita/auto"; return; }
  ve.scadenze = ve.scadenze || {}; ve.rifornimenti = ve.rifornimenti || [];
  const t = statoTagliando(ve), c = consumi(ve);
  const riga = (k, n) => { const s = ve.scadenze[k]; const st = statoData(s?.data); return `<button type="button" class="voce sc-auto ${st}" data-sc="${k}"><div class="corpo"><div class="tit">${n}</div><div class="sub">${s?.data ? `${dataIt(s.data)} · ${tra(giorniA(s.data))}` : "Tocca per mettere la data"}</div></div>${s?.data ? `<span class="pill-st ${st}">${st === "scaduta" ? "Scaduta" : st === "urgente" ? "Urgente" : st === "vicina" ? "Tra poco" : "OK"}</span>` : `<div class="dx">›</div>`}</button>`; };
  app.innerHTML = `${testa(esc(ve.nome), [ve.targa, ve.km != null ? `${kmIt(ve.km)} km` : ""].filter(Boolean).join(" · ") || "Il tuo veicolo", "#/vita/auto")}
    <section class="hero auto-hero"><div class="ah-km"><small>Contachilometri</small><b>${ve.km != null ? kmIt(ve.km) : "—"}</b><span>km</span></div>
      <div class="ah-tasti"><button type="button" class="btn sec" id="ve-km">Aggiorna km</button><button type="button" class="btn" id="ve-rif">${svg("piu")} Rifornimento</button></div></section>
    <div class="sezione"><h2>Scadenze</h2><button type="button" class="link-btn" id="ve-mod">Modifica auto</button></div>
    <div class="lista">${SCAD_AUTO.map(([k, n]) => riga(k, n)).join("")}
      <button type="button" class="voce sc-auto ${t?.data ? statoData(t.data) : t?.kmMancano != null && t.kmMancano < 1000 ? "urgente" : ""}" data-tagl="1"><div class="corpo"><div class="tit">Tagliando</div><div class="sub">${t ? [t.kmMancano != null ? (t.kmMancano < 0 ? `superato di ${kmIt(-t.kmMancano)} km` : `tra ${kmIt(t.kmMancano)} km`) : "", t.data ? `entro ${dataIt(t.data)}` : ""].filter(Boolean).join(" · ") || "Imposta ogni quanti km o mesi" : "Imposta ogni quanti km o mesi"}</div></div><div class="dx">›</div></button></div>
    <div class="sezione"><h2>Consumi e spese</h2></div>
    <div class="auto-numeri"><div><small>Media</small><b>${c.kml ? dec(c.kml, 1) : "—"}</b><span>km/l</span></div><div><small>Ultimo pieno</small><b>${c.ultimo ? dec(c.ultimo, 1) : "—"}</b><span>km/l</span></div><div><small>Prezzo</small><b>${c.prezzo ? dec(c.prezzo, 3) : "—"}</b><span>€/l</span></div><div><small>Nel ${new Date().getFullYear()}</small><b>${euro(c.anno)}</b><span>carburante</span></div></div>
    <p class="small muted" style="margin:6px 4px 12px">Per i consumi segna il <b>pieno</b> e i km a ogni rifornimento. I rifornimenti finiscono anche nelle Spese.</p>
    ${ve.rifornimenti.length ? `<div class="lista">${ve.rifornimenti.slice().sort((a, b) => b.data.localeCompare(a.data) || (b.km || 0) - (a.km || 0)).slice(0, 15).map((r) => `<div class="voce" data-rif="${r.id}"><div class="corpo"><div class="tit">${r.euro ? euro(r.euro) : "Rifornimento"}${r.litri ? ` · ${dec(r.litri, 1)} l` : ""}${r.pieno ? ` <span class="tag">pieno</span>` : ""}</div><div class="sub">${dataIt(r.data)}${r.km ? ` · ${kmIt(r.km)} km` : ""}</div></div><div class="dx">›</div></div>`).join("")}</div>` : ""}
    <div class="ap-chips" style="margin:16px 0"><a class="chip" href="#/raccolta/assicura">Documenti assicurazione</a><a class="chip" href="#/raccolta/bollo">Bolli</a><a class="chip" href="#/raccolta/revision">Revisioni</a>${(au.veicoli || []).length > 1 ? `<a class="chip" href="#/vita/auto" onclick="sessionStorage.setItem('auto-lista','1')">Altri veicoli</a>` : `<button type="button" class="chip" id="ve-altro">＋ Altro veicolo</button>`}</div>`;
  $("#ve-mod").onclick = () => modificaVeicolo(ve);
  $("#ve-altro") && ($("#ve-altro").onclick = () => modificaVeicolo({}));
  $("#ve-km").onclick = async () => { const n = await chiedi("Km attuali", ve.km != null ? String(ve.km) : "", { tipo: "number" }); if (n === null) return; ve.km = numIt(n); await salvaVeicolo(ve); vistaVeicolo(id); };
  $("#ve-rif").onclick = () => modificaRifornimento(ve, {});
  app.onclick = (e) => {
    const s = e.target.closest("[data-sc]"); if (s) return modificaScadenzaAuto(ve, s.dataset.sc);
    if (e.target.closest("[data-tagl]")) return modificaTagliando(ve);
    const r = e.target.closest("[data-rif]"); if (r) return modificaRifornimento(ve, ve.rifornimenti.find((x) => x.id === r.dataset.rif));
  };
}
function modificaScadenzaAuto(ve, k) {
  const n = SCAD_AUTO.find((x) => x[0] === k)[1], s = ve.scadenze[k] || {};
  const v = foglio(`<h3>${n} · ${esc(ve.nome)} ${xBtn}</h3><form id="fsa">
    <label class="campo"><span>Scade il</span><input type="date" name="data" value="${esc(s.data || "")}"></label>
    <div class="ap-chips" id="sa-rapidi">${s.data ? `<button type="button" class="chip" data-rinn="${k === "revisione" ? 24 : 12}">Fatta: rinnova di ${k === "revisione" ? "2 anni" : "1 anno"}</button>` : ""}</div>
    ${avvisiChips(s.avviso)}
    <p class="small muted">La metto nel Calendario${calAutomatico() ? " e ti apro l'evento per l'iPhone" : ""}.</p>
    <button class="btn block">Salva</button>${s.data ? `<button type="button" class="btn danger block" id="sa-del" style="margin-top:8px">Togli la data</button>` : ""}</form>`);
  const avv = leggiAvvisi(v), f = $("#fsa", v);
  $("#sa-rapidi", v).onclick = (e) => { const b = e.target.closest("[data-rinn]"); if (b) f.data.value = piuMesi(s.data, +b.dataset.rinn); };
  const salva = async (data) => {
    const x = { ...s, data: data || null, avviso: avv() };
    const ev = await collegaCalendario(x, data ? { titolo: `${n} ${ve.nome}${ve.targa ? ` (${ve.targa})` : ""}`, inizio: data, categoria: "veicoli", icona: "🚗", avviso: x.avviso } : null);
    ve.scadenze[k] = x; await salvaVeicolo(ve); v.chiudi(); toast("Salvato"); versoIphone([ev]); vistaVeicolo(ve.id);
  };
  f.onsubmit = (e) => { e.preventDefault(); salva(f.data.value); };
  $("#sa-del", v) && ($("#sa-del", v).onclick = () => salva(null));
}
function modificaTagliando(ve) {
  const t = ve.tagliando || {};
  const v = foglio(`<h3>Tagliando · ${esc(ve.nome)} ${xBtn}</h3><form id="fta">
    <div class="riga"><label class="campo"><span>Ogni quanti km</span><input type="text" name="ogniKm" inputmode="numeric" value="${t.ogniKm || ""}" placeholder="15000"></label><label class="campo"><span>O ogni quanti mesi</span><input type="number" name="ogniMesi" inputmode="numeric" value="${t.ogniMesi || ""}" placeholder="12"></label></div>
    <div class="riga"><label class="campo"><span>Ultimo fatto a (km)</span><input type="text" name="ultimoKm" inputmode="numeric" value="${t.ultimoKm ?? ""}"></label><label class="campo"><span>Il giorno</span><input type="date" name="ultimaData" value="${esc(t.ultimaData || "")}"></label></div>
    <button type="button" class="chip" id="ta-oggi">Fatto oggi a ${ve.km != null ? kmIt(ve.km) + " km" : "questi km"}</button>
    <div style="height:10px"></div>${avvisiChips(t.avviso)}
    <button class="btn block">Salva</button></form>`);
  const avv = leggiAvvisi(v), f = $("#fta", v);
  $("#ta-oggi", v).onclick = () => { f.ultimaData.value = oggiIso(); if (ve.km != null) f.ultimoKm.value = ve.km; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const x = { ...t, ogniKm: numIt(f.ogniKm.value), ogniMesi: +f.ogniMesi.value || null, ultimoKm: numIt(f.ultimoKm.value), ultimaData: f.ultimaData.value || null, avviso: avv() };
    ve.tagliando = x; const st = statoTagliando(ve);
    const ev = await collegaCalendario(x, st?.data ? { titolo: `Tagliando ${ve.nome}`, inizio: st.data, categoria: "veicoli", icona: "🔧", avviso: x.avviso } : null);
    await salvaVeicolo(ve); v.chiudi(); toast("Salvato"); versoIphone([ev]); vistaVeicolo(ve.id);
  };
}
function modificaRifornimento(ve, r) {
  const nuovo = !r.id;
  const v = foglio(`<h3>${nuovo ? "Rifornimento" : "Modifica rifornimento"} ${xBtn}</h3><form id="frf">
    <div class="riga"><label class="campo"><span>Euro</span><input type="text" name="euro" inputmode="decimal" value="${r.euro != null ? String(r.euro).replace(".", ",") : ""}" placeholder="60,00"></label><label class="campo"><span>Litri</span><input type="text" name="litri" inputmode="decimal" value="${r.litri != null ? String(r.litri).replace(".", ",") : ""}" placeholder="35,2"></label></div>
    <div class="riga"><label class="campo"><span>Km</span><input type="text" name="km" inputmode="numeric" value="${r.km ?? ve.km ?? ""}"></label><label class="campo"><span>Giorno</span><input type="date" name="data" value="${esc(r.data || oggiIso())}"></label></div>
    <label class="voce switch-voce" style="padding:4px 0 12px"><div class="corpo"><div class="tit">Ho fatto il pieno</div><div class="sub">Serve per calcolare i consumi</div></div><span class="switch"><input type="checkbox" name="pieno" ${r.pieno !== false ? "checked" : ""}></span></label>
    <button class="btn block">Salva</button>${nuovo ? "" : `<button type="button" class="btn danger block" id="rf-del" style="margin-top:8px">Elimina</button>`}</form>`);
  $("#frf", v).onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, eu = numDec(f.euro.value), li = numDec(f.litri.value), km = numIt(f.km.value);
    if (!eu && !li) return toast("Scrivi almeno euro o litri");
    const x = { id: r.id || nuovoId(), data: f.data.value || oggiIso(), euro: eu ? Math.round(eu * 100) / 100 : null, litri: li, km, pieno: f.pieno.checked };
    ve.rifornimenti = nuovo ? [...ve.rifornimenti, x] : ve.rifornimenti.map((y) => (y.id === r.id ? x : y));
    if (km && (ve.km == null || km > ve.km)) ve.km = km;
    await salvaVeicolo(ve); v.chiudi(); toast("Rifornimento salvato"); vistaVeicolo(ve.id);
  };
  $("#rf-del", v) && ($("#rf-del", v).onclick = async () => { ve.rifornimenti = ve.rifornimenti.filter((y) => y.id !== r.id); await salvaVeicolo(ve); v.chiudi(); vistaVeicolo(ve.id); });
}

/* ================================================================== PRESTITI */
function totaliPrestiti(pr) {
  const aperti = (pr.voci || []).filter((x) => !x.reso);
  return { mi: aperti.filter((x) => x.verso === "dato").reduce((t, x) => t + (x.importo || 0), 0), devo: aperti.filter((x) => x.verso === "ricevuto").reduce((t, x) => t + (x.importo || 0), 0) };
}
async function vistaPrestiti(filtro) {
  const pr = await Rac.get("prestiti"), voci = pr.voci || [], chiusi = filtro === "chiusi";
  const t = totaliPrestiti(pr), lista = voci.filter((x) => !!x.reso === chiusi).sort((a, b) => (chiusi ? (b.reso || "").localeCompare(a.reso || "") : (a.entro || "9").localeCompare(b.entro || "9") || b.data.localeCompare(a.data)));
  const persone = {}; for (const x of lista) (persone[x.chi] = persone[x.chi] || []).push(x);
  app.innerHTML = `${testa("Prestiti", "Soldi e oggetti prestati")}
    <div class="pr-tot"><div class="mi"><small>Ti devono</small><b>${euro(t.mi)}</b><span>${voci.filter((x) => !x.reso && x.verso === "dato" && !x.importo).length ? "+ oggetti" : ""}</span></div><div class="devo"><small>Devi</small><b>${euro(t.devo)}</b><span>${voci.filter((x) => !x.reso && x.verso === "ricevuto" && !x.importo).length ? "+ oggetti" : ""}</span></div></div>
    <div class="segmento" style="margin:12px 0"><a href="#/vita/prestiti" class="${chiusi ? "" : "on"}">Aperti</a><a href="#/vita/prestiti/chiusi" class="${chiusi ? "on" : ""}">Restituiti</a></div>
    ${lista.length ? Object.entries(persone).map(([chi, xs]) => `<div class="sezione"><h2>${esc(chi)}</h2></div><div class="lista">${xs.map((x) => `<div class="voce" data-pr="${x.id}"><div class="thumb ic ${x.verso === "dato" ? "pr-dato" : "pr-ricevuto"}">${svg("scambio")}</div>
      <div class="corpo"><div class="tit">${x.importo ? euro(x.importo) : esc(x.cosa)}${x.importo && x.cosa ? ` · ${esc(x.cosa)}` : ""}</div><div class="sub">${x.verso === "dato" ? "Gliel'hai prestato" : "Te l'ha prestato"} ${dataIt(x.data)}${x.reso ? ` · restituito ${dataIt(x.reso)}` : x.entro ? ` · entro ${dataIt(x.entro)}${giorniA(x.entro) < 0 ? " (in ritardo)" : ""}` : ""}</div></div>
      ${x.reso ? "" : `<button type="button" class="chip" data-reso="${x.id}">Restituito</button>`}</div>`).join("")}</div>`).join("")
      : `<div class="vuoto">${chiusi ? "Ancora niente di restituito." : "Nessun prestito aperto. Tocca ＋ quando presti (o ti prestano) soldi o qualcosa."}</div>`}`;
  app.onclick = async (e) => {
    const r = e.target.closest("[data-reso]");
    if (r) { e.stopPropagation(); const p = await Rac.get("prestiti"); const x = p.voci.find((y) => y.id === r.dataset.reso); x.reso = oggiIso(); await collegaCalendario(x, null); await Rac.set("prestiti", p); toast("Segnato come restituito"); return vistaPrestiti(filtro); }
    const v = e.target.closest("[data-pr]"); if (v) modificaPrestito(voci.find((x) => x.id === v.dataset.pr), () => vistaPrestiti(filtro));
  };
  fabVita("Nuovo prestito", () => modificaPrestito({ verso: "dato" }, () => vistaPrestiti(filtro)));
}
function modificaPrestito(x, dopo) {
  const nuovo = !x.id; let verso = x.verso || "dato";
  const v = foglio(`<h3>${nuovo ? "Nuovo prestito" : "Prestito"} ${xBtn}</h3><form id="fpr">
    <div class="segmento" id="pr-verso"><button type="button" data-v="dato">Ho prestato io</button><button type="button" data-v="ricevuto">Mi hanno prestato</button></div>
    <label class="campo" style="margin-top:12px"><span id="pr-chi">A chi</span><input type="text" name="chi" value="${esc(x.chi || "")}" placeholder="Es. Marco" required autocomplete="off"></label>
    <div class="riga"><label class="campo"><span>Soldi (€)</span><input type="text" name="importo" inputmode="decimal" value="${x.importo != null ? String(x.importo).replace(".", ",") : ""}" placeholder="Facoltativo"></label><label class="campo"><span>Oppure cosa</span><input type="text" name="cosa" value="${esc(x.cosa || "")}" placeholder="Es. il trapano"></label></div>
    <div class="riga"><label class="campo"><span>Quando</span><input type="date" name="data" value="${esc(x.data || oggiIso())}"></label><label class="campo"><span>Da restituire entro</span><input type="date" name="entro" value="${esc(x.entro || "")}"></label></div>
    <div id="pr-av" ${x.entro ? "" : "hidden"}>${avvisiChips(x.avviso)}</div>
    <label class="campo"><span>Note</span><input type="text" name="nota" value="${esc(x.nota || "")}"></label>
    <button class="btn block">Salva</button>${nuovo ? "" : `${x.reso ? `<button type="button" class="btn sec block" id="pr-riapri" style="margin-top:8px">Non ancora restituito</button>` : ""}<button type="button" class="btn danger block" id="pr-del" style="margin-top:8px">Elimina</button>`}</form>`);
  const f = $("#fpr", v), avv = leggiAvvisi(v);
  const disegna = () => { $$("#pr-verso [data-v]", v).forEach((b) => b.classList.toggle("on", b.dataset.v === verso)); $("#pr-chi", v).textContent = verso === "dato" ? "A chi" : "Chi te l'ha prestato"; };
  $("#pr-verso", v).onclick = (e) => { const b = e.target.closest("[data-v]"); if (b) { verso = b.dataset.v; disegna(); } };
  f.entro.oninput = () => { $("#pr-av", v).hidden = !f.entro.value; };
  disegna();
  const salvaX = async (y) => { const p = await Rac.get("prestiti"); p.voci = p.voci || []; p.voci = nuovo ? [...p.voci, y] : p.voci.map((z) => (z.id === x.id ? y : z)); await Rac.set("prestiti", p); };
  f.onsubmit = async (e) => {
    e.preventDefault(); const imp = numDec(f.importo.value);
    if (!f.chi.value.trim() || (!imp && !f.cosa.value.trim())) return toast("Scrivi chi e quanto (o cosa)");
    const y = { ...x, id: x.id || nuovoId(), verso, chi: f.chi.value.trim(), importo: imp ? Math.round(imp * 100) / 100 : null, cosa: f.cosa.value.trim(), data: f.data.value || oggiIso(), entro: f.entro.value || null, nota: f.nota.value.trim(), avviso: avv() };
    const cosa = y.importo ? euro(y.importo) : y.cosa;
    const ev = await collegaCalendario(y, y.entro && !y.reso ? { titolo: verso === "dato" ? `${y.chi} deve restituirti ${cosa}` : `Restituire ${cosa} a ${y.chi}`, inizio: y.entro, avviso: y.avviso } : null);
    await salvaX(y); v.chiudi(); toast("Salvato"); versoIphone([ev]); dopo();
  };
  $("#pr-riapri", v) && ($("#pr-riapri", v).onclick = async () => { await salvaX({ ...x, reso: null }); v.chiudi(); dopo(); });
  $("#pr-del", v) && ($("#pr-del", v).onclick = async () => { await collegaCalendario(x, null); const p = await Rac.get("prestiti"); p.voci = (p.voci || []).filter((z) => z.id !== x.id); await Rac.set("prestiti", p); v.chiudi(); dopo(); });
}

/* ================================================================== SALUTE */
const farmacoAttivo = (f) => (!f.dal || f.dal <= oggiIso()) && (!f.al || f.al >= oggiIso());
async function vistaSalute() {
  const [sa, appTutti] = await Promise.all([Rac.get("salute"), api("/api/appuntamenti?tutti=true")]);
  const oggi = oggiIso(), farmaci = sa.farmaci || [], attivi = farmaci.filter(farmacoAttivo), presi = sa.presi?.[oggi] || [];
  const visite = appTutti.filter((a) => gruppoDi(a.categoria) === "salute");
  const future = visite.filter((a) => a.inizio.slice(0, 10) >= oggi).sort((a, b) => a.inizio.localeCompare(b.inizio));
  const passate = visite.filter((a) => a.inizio.slice(0, 10) < oggi).sort((a, b) => b.inizio.localeCompare(a.inizio)).slice(0, 5);
  const info = sa.info || {}, vaccini = (sa.vaccini || []).slice().sort((a, b) => (b.data || "").localeCompare(a.data || ""));
  const dosiOggi = attivi.flatMap((f) => (f.orari?.length ? f.orari : [""]).map((o) => ({ f, o, k: `${f.id}@${o}` }))).sort((a, b) => (a.o || "99").localeCompare(b.o || "99"));
  app.innerHTML = `${testa("Salute", "Farmaci, visite, vaccini e dati utili")}
    ${dosiOggi.length ? `<section class="ab-hero"><div class="hm">Farmaci di oggi</div><div class="ab-oggi">${dosiOggi.map((d) => `<button type="button" class="ab-pill ${presi.includes(d.k) ? "on" : ""}" data-preso="${esc(d.k)}" style="--c:#9c4a4a"><span class="ab-check">${presi.includes(d.k) ? svg("spunta") : ""}</span><span class="ab-nome">${d.o ? `<b>${d.o}</b> ` : ""}${esc(d.f.nome)}${d.f.dose ? ` · ${esc(d.f.dose)}` : ""}</span></button>`).join("")}</div></section>` : ""}
    <div class="sezione"><h2>Farmaci</h2><button type="button" class="link-btn" id="sa-farmaco">＋ Aggiungi</button></div>
    ${farmaci.length ? `<div class="lista">${farmaci.map((f) => `<div class="voce ${farmacoAttivo(f) ? "" : "spento"}" data-farm="${f.id}"><div class="thumb ic">${svg("pillola")}</div><div class="corpo"><div class="tit">${esc(f.nome)}${f.dose ? ` · ${esc(f.dose)}` : ""}</div><div class="sub">${[f.orari?.length ? f.orari.join(", ") : "", f.al ? `fino al ${dataIt(f.al)}` : "senza fine", farmacoAttivo(f) ? "" : "finito"].filter(Boolean).join(" · ")}</div></div><div class="dx">›</div></div>`).join("")}</div>`
      : `<p class="small muted" style="margin:0 4px 14px">Aggiungi un farmaco con gli orari: ogni giorno lo spunti qui, e con un tocco metti il promemoria che suona sull'iPhone.</p>`}
    <div class="sezione"><h2>Visite</h2><button type="button" class="link-btn" id="sa-visita">＋ Prenota</button></div>
    ${future.length + passate.length ? `<div class="lista">${[...future, ...passate].map((a) => `<div class="voce ${a.inizio.slice(0, 10) < oggi ? "spento" : ""}" data-app="${a.id}"><div class="thumb ic">${svg("cuore")}</div><div class="corpo"><div class="tit">${esc(a.titolo)}</div><div class="sub">${dataIt(a.inizio)}${a.tutto_il_giorno ? "" : ` · ${a.inizio.slice(11, 16)}`}${a.luogo ? ` · ${esc(a.luogo)}` : ""}</div></div><div class="dx">›</div></div>`).join("")}</div>`
      : `<p class="small muted" style="margin:0 4px 14px">Le visite sono gli appuntamenti di tipo “Visite” del Calendario.</p>`}
    <div class="ap-chips" style="margin:6px 0 4px"><a class="chip" href="#/raccolta/salute">Referti e documenti di salute</a></div>
    <div class="sezione"><h2>Vaccini</h2><button type="button" class="link-btn" id="sa-vaccino">＋ Aggiungi</button></div>
    ${vaccini.length ? `<div class="lista">${vaccini.map((x) => `<div class="voce" data-vacc="${x.id}"><div class="corpo"><div class="tit">${esc(x.nome)}</div><div class="sub">${x.data ? `fatto ${dataIt(x.data)}` : ""}${x.richiamo ? ` · richiamo ${dataIt(x.richiamo)} (${tra(giorniA(x.richiamo))})` : ""}</div></div><div class="dx">›</div></div>`).join("")}</div>` : `<p class="small muted" style="margin:0 4px 14px">Antitetanica, antinfluenzale…: con la data del richiamo nel Calendario.</p>`}
    <div class="sezione"><h2>Scheda di emergenza</h2><button type="button" class="link-btn" id="sa-info">Modifica</button></div>
    <div class="sa-scheda">${[["Gruppo sanguigno", info.gruppo], ["Allergie", info.allergie], ["Malattie o condizioni", info.condizioni], ["Medico di base", [info.medico, info.telMedico].filter(Boolean).join(" · ")], ["In caso di emergenza", [info.contatto, info.telContatto].filter(Boolean).join(" · ")]].map(([k, val]) => `<div><small>${k}</small><b>${val ? esc(val) : "—"}</b></div>`).join("")}</div>`;
  app.onclick = async (e) => {
    const p = e.target.closest("[data-preso]");
    if (p) { const s = await Rac.get("salute"); s.presi = s.presi || {}; const l = new Set(s.presi[oggi] || []); l.has(p.dataset.preso) ? l.delete(p.dataset.preso) : l.add(p.dataset.preso); s.presi[oggi] = [...l];
      for (const g of Object.keys(s.presi)) if (g < piuGiorni(oggi, -60)) delete s.presi[g]; await Rac.set("salute", s); return vistaSalute(); }
    const f = e.target.closest("[data-farm]"); if (f) return modificaFarmaco(farmaci.find((x) => x.id === f.dataset.farm));
    const a = e.target.closest("[data-app]"); if (a) return schedaAppuntamento(visite.find((x) => x.id === +a.dataset.app), vistaSalute);
    const vc = e.target.closest("[data-vacc]"); if (vc) return modificaVaccino(vaccini.find((x) => x.id === vc.dataset.vacc));
  };
  $("#sa-farmaco").onclick = () => modificaFarmaco({});
  $("#sa-visita").onclick = () => schedaAppuntamento({ categoria: "salute", inizio: oggiIso() }, vistaSalute);
  $("#sa-vaccino").onclick = () => modificaVaccino({});
  $("#sa-info").onclick = () => modificaSchedaSalute(info);
}
function modificaFarmaco(f) {
  const nuovo = !f.id;
  const v = foglio(`<h3>${nuovo ? "Nuovo farmaco" : esc(f.nome)} ${xBtn}</h3><form id="ffa">
    <div class="riga"><label class="campo" style="flex:2"><span>Farmaco</span><input type="text" name="nome" value="${esc(f.nome || "")}" required autocomplete="off" placeholder="Es. Tachipirina"></label><label class="campo"><span>Dose</span><input type="text" name="dose" value="${esc(f.dose || "")}" placeholder="1 cp"></label></div>
    <label class="campo"><span>Orari (separati da virgola)</span><input type="text" name="orari" value="${esc((f.orari || []).join(", "))}" placeholder="08:00, 20:00" inputmode="numeric"></label>
    <div class="riga"><label class="campo"><span>Dal</span><input type="date" name="dal" value="${esc(f.dal || oggiIso())}"></label><label class="campo"><span>Al (facoltativo)</span><input type="date" name="al" value="${esc(f.al || "")}"></label></div>
    <label class="campo"><span>Note</span><input type="text" name="note" value="${esc(f.note || "")}" placeholder="Es. dopo i pasti"></label>
    <button class="btn block">Salva</button>
    <button type="button" class="btn sec block" id="fa-iphone" style="margin-top:8px">Promemoria sull'iPhone (suona agli orari)</button>
    ${nuovo ? "" : `<button type="button" class="btn danger block" id="fa-del" style="margin-top:8px">Elimina</button>`}</form>`);
  const f0 = $("#ffa", v);
  const leggi = () => ({ ...f, id: f.id || nuovoId(), nome: f0.nome.value.trim(), dose: f0.dose.value.trim(), note: f0.note.value.trim(), dal: f0.dal.value || oggiIso(), al: f0.al.value || null,
    orari: f0.orari.value.split(/[,;\s]+/).map((o) => o.replace(".", ":")).map((o) => (/^\d{1,2}$/.test(o) ? o + ":00" : o)).filter((o) => /^\d{1,2}:\d{2}$/.test(o)).map((o) => o.padStart(5, "0")).sort() });
  const salva = async () => { const x = leggi(); if (!x.nome) { toast("Scrivi il nome"); return null; } const s = await Rac.get("salute"); s.farmaci = s.farmaci || []; s.farmaci = nuovo && !s.farmaci.some((y) => y.id === x.id) ? [...s.farmaci, x] : s.farmaci.map((y) => (y.id === x.id ? x : y)); await Rac.set("salute", s); f = x; return x; };
  f0.onsubmit = async (e) => { e.preventDefault(); if (await salva()) { v.chiudi(); toast("Salvato"); vistaSalute(); } };
  $("#fa-iphone", v).onclick = async () => { const x = await salva(); if (!x) return; if (!x.orari.length) return toast("Metti almeno un orario"); v.chiudi(); await vistaSalute(); icsFarmaco(x); };
  $("#fa-del", v) && ($("#fa-del", v).onclick = async () => { const s = await Rac.get("salute"); s.farmaci = (s.farmaci || []).filter((y) => y.id !== f.id); await Rac.set("salute", s); v.chiudi(); vistaSalute(); });
}
/* un evento che si ripete ogni giorno a ogni orario, con l'avviso all'ora giusta */
function icsFarmaco(f) {
  const e = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  const r = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LifeApp//IT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  for (const o of f.orari) {
    const ini = `${f.dal.replace(/-/g, "")}T${o.replace(":", "")}00`, fineM = (+o.slice(0, 2) * 60 + +o.slice(3)) + 5;
    const fine = `${f.dal.replace(/-/g, "")}T${String(Math.floor(fineM / 60) % 24).padStart(2, "0")}${String(fineM % 60).padStart(2, "0")}00`;
    r.push("BEGIN:VEVENT", `UID:farmaco-${f.id}-${o.replace(":", "")}@lifeapp`, `DTSTAMP:${stamp}`, `SUMMARY:${e(`💊 ${f.nome}${f.dose ? " · " + f.dose : ""}`)}`, `DTSTART:${ini}`, `DTEND:${fine}`,
      `RRULE:FREQ=DAILY${f.al ? `;UNTIL=${f.al.replace(/-/g, "")}T235959` : ""}`, ...(f.note ? [`DESCRIPTION:${e(f.note)}`] : []),
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${e(f.nome)}`, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT");
  }
  r.push("END:VCALENDAR");
  location.href = URL.createObjectURL(new Blob([r.join("\r\n") + "\r\n"], { type: "text/calendar" }));
}
function modificaVaccino(x) {
  const nuovo = !x.id;
  const v = foglio(`<h3>${nuovo ? "Nuovo vaccino" : esc(x.nome)} ${xBtn}</h3><form id="fva">
    <label class="campo"><span>Vaccino</span><input type="text" name="nome" value="${esc(x.nome || "")}" required placeholder="Es. Antitetanica" autocomplete="off"></label>
    <div class="riga"><label class="campo"><span>Fatto il</span><input type="date" name="data" value="${esc(x.data || "")}"></label><label class="campo"><span>Richiamo</span><input type="date" name="richiamo" value="${esc(x.richiamo || "")}"></label></div>
    <div class="ap-chips" id="va-r"><button type="button" class="chip" data-anni="1">Richiamo tra 1 anno</button><button type="button" class="chip" data-anni="10">Tra 10 anni</button></div>
    <div style="height:8px"></div>${avvisiChips(x.avviso)}
    <button class="btn block">Salva</button>${nuovo ? "" : `<button type="button" class="btn danger block" id="va-del" style="margin-top:8px">Elimina</button>`}</form>`);
  const f = $("#fva", v), avv = leggiAvvisi(v);
  $("#va-r", v).onclick = (e) => { const b = e.target.closest("[data-anni]"); if (b) f.richiamo.value = piuMesi(f.data.value || oggiIso(), 12 * +b.dataset.anni); };
  f.onsubmit = async (e) => {
    e.preventDefault(); if (!f.nome.value.trim()) return;
    const y = { ...x, id: x.id || nuovoId(), nome: f.nome.value.trim(), data: f.data.value || null, richiamo: f.richiamo.value || null, avviso: avv() };
    const ev = await collegaCalendario(y, y.richiamo ? { titolo: `Richiamo ${y.nome}`, inizio: y.richiamo, categoria: "salute", icona: "💉", avviso: y.avviso } : null);
    const s = await Rac.get("salute"); s.vaccini = s.vaccini || []; s.vaccini = nuovo ? [...s.vaccini, y] : s.vaccini.map((z) => (z.id === x.id ? y : z));
    await Rac.set("salute", s); v.chiudi(); toast("Salvato"); versoIphone([ev]); vistaSalute();
  };
  $("#va-del", v) && ($("#va-del", v).onclick = async () => { await collegaCalendario(x, null); const s = await Rac.get("salute"); s.vaccini = (s.vaccini || []).filter((z) => z.id !== x.id); await Rac.set("salute", s); v.chiudi(); vistaSalute(); });
}
function modificaSchedaSalute(info) {
  const c = (n, k, ph = "", t = "text") => `<label class="campo"><span>${n}</span><input type="${t}" name="${k}" value="${esc(info[k] || "")}" placeholder="${ph}" autocomplete="off"></label>`;
  const v = foglio(`<h3>Scheda di emergenza ${xBtn}</h3><form id="fsi">
    <label class="campo"><span>Gruppo sanguigno</span><select name="gruppo"><option value="">Non so</option>${["0+", "0−", "A+", "A−", "B+", "B−", "AB+", "AB−"].map((g) => `<option ${info.gruppo === g ? "selected" : ""}>${g}</option>`).join("")}</select></label>
    ${c("Allergie", "allergie", "Es. penicillina")}${c("Malattie o condizioni", "condizioni", "")}
    <div class="riga">${c("Medico di base", "medico", "Dott.")}${c("Telefono", "telMedico", "", "tel")}</div>
    <div class="riga">${c("Contatto di emergenza", "contatto", "Es. mamma")}${c("Telefono", "telContatto", "", "tel")}</div>
    <button class="btn block">Salva</button></form>`);
  $("#fsi", v).onsubmit = async (e) => { e.preventDefault(); const s = await Rac.get("salute"); s.info = Object.fromEntries(new FormData(e.target)); await Rac.set("salute", s); v.chiudi(); toast("Salvata"); vistaSalute(); };
}

/* ================================================================== VIAGGI */
const VALIGIA_BASE = ["Carta d'identità / passaporto", "Tessera sanitaria", "Caricabatterie", "Power bank", "Spazzolino e dentifricio", "Deodorante", "Medicine", "Occhiali da sole", "Costume", "Pigiama", "Biancheria", "Calze", "Magliette", "Pantaloni", "Felpa", "Scarpe comode", "Biglietti", "Prenotazione alloggio", "Contanti"];
async function vistaViaggi() {
  const vi = await Rac.get("viaggi"), l = vi.viaggi || [], oggi = oggiIso();
  const prossimi = l.filter((x) => x.dal && (x.al || x.dal) >= oggi).sort((a, b) => a.dal.localeCompare(b.dal));
  const sogni = l.filter((x) => !x.dal), fatti = l.filter((x) => x.dal && (x.al || x.dal) < oggi).sort((a, b) => b.dal.localeCompare(a.dal));
  const posti = new Set(fatti.map((x) => x.dove.trim().toLowerCase())), paesi = new Set(fatti.map((x) => (x.paese || "").trim().toLowerCase()).filter(Boolean));
  const card = (x) => `<a class="voce vg-card" href="#/vita/viaggi/${x.id}"><div class="vg-data">${x.dal ? `<small>${MESI[+x.dal.slice(5, 7) - 1]}</small><b>${+x.dal.slice(8)}</b>` : svg("aereo")}</div><div class="corpo"><div class="tit">${esc(x.dove)}</div><div class="sub">${[x.paese ? esc(x.paese) : "", x.dal ? (x.al && x.al !== x.dal ? `${dataIt(x.dal).replace(/ \d{4}$/, "")} – ${dataIt(x.al)}` : dataIt(x.dal)) : "Un giorno…", x.dal && x.dal >= oggi ? tra(giorniA(x.dal)) : ""].filter(Boolean).join(" · ")}</div>
    ${x.valigia?.length && x.dal >= oggi ? `<div class="pe-barra"><i style="width:${Math.round((x.valigia.filter((v) => v.ok).length / x.valigia.length) * 100)}%"></i></div>` : ""}</div><div class="dx">›</div></a>`;
  app.innerHTML = `${testa("Viaggi", "Dove vai, dove sogni di andare, dove sei stato")}
    ${prossimi[0] ? `<a class="hero vg-hero" href="#/vita/viaggi/${prossimi[0].id}"><div class="hm">Prossimo viaggio</div><b>${esc(prossimi[0].dove)}</b><span>${giorniA(prossimi[0].dal) > 0 ? `tra <em>${giorniA(prossimi[0].dal)}</em> giorni` : "Sei in viaggio!"}</span></a>` : ""}
    <div class="vg-numeri"><div><b>${fatti.length}</b><small>viaggi fatti</small></div><div><b>${posti.size}</b><small>posti visti</small></div><div><b>${paesi.size}</b><small>paesi</small></div></div>
    ${prossimi.length ? `<div class="sezione"><h2>In programma</h2></div><div class="lista">${prossimi.map(card).join("")}</div>` : ""}
    <div class="sezione"><h2>Da sogno</h2><button type="button" class="link-btn" id="vg-sogno">＋ Aggiungi</button></div>
    ${sogni.length ? `<div class="lista">${sogni.map(card).join("")}</div>` : `<p class="small muted" style="margin:0 4px 14px">I posti che vuoi vedere prima o poi.</p>`}
    ${fatti.length ? `<div class="sezione"><h2>Dove sei stato</h2></div><div class="lista">${fatti.map(card).join("")}</div>` : ""}`;
  $("#vg-sogno").onclick = () => modificaViaggio({ sogno: true });
  fabVita("Nuovo viaggio", () => modificaViaggio({}));
}
function modificaViaggio(x) {
  const nuovo = !x.id;
  const v = foglio(`<h3>${nuovo ? (x.sogno ? "Un posto da sogno" : "Nuovo viaggio") : esc(x.dove)} ${xBtn}</h3><form id="fvg">
    <div class="riga"><label class="campo" style="flex:2"><span>Dove</span><input type="text" name="dove" value="${esc(x.dove || "")}" placeholder="Es. Lisbona" required autocomplete="off"></label><label class="campo"><span>Paese</span><input type="text" name="paese" value="${esc(x.paese || "")}" placeholder="Portogallo" autocomplete="off"></label></div>
    ${x.sogno && nuovo ? "" : `<div class="riga"><label class="campo"><span>Partenza</span><input type="date" name="dal" value="${esc(x.dal || "")}"></label><label class="campo"><span>Ritorno</span><input type="date" name="al" value="${esc(x.al || "")}"></label></div>
    <p class="small muted" style="margin:-4px 4px 10px">Con le date lo metto nel Calendario${calAutomatico() ? " (e sull'iPhone)" : ""}. Senza date resta tra i sogni.</p>`}
    <label class="campo"><span>Note</span><textarea name="note" placeholder="Con chi, dove dormi, cosa vuoi vedere…">${esc(x.note || "")}</textarea></label>
    <button class="btn block">Salva</button>${nuovo ? "" : `<button type="button" class="btn danger block" id="vg-del" style="margin-top:8px">Elimina viaggio</button>`}</form>`);
  const f = $("#fvg", v);
  f.onsubmit = async (e) => {
    e.preventDefault(); if (!f.dove.value.trim()) return;
    const dal = f.dal?.value || null, al = f.al?.value && dal && f.al.value >= dal ? f.al.value : dal;
    const y = { valigia: [], ...x, id: x.id || nuovoId(), dove: f.dove.value.trim(), paese: f.paese.value.trim(), dal, al, note: f.note.value.trim() }; delete y.sogno;
    // con le date (future) va nel Calendario; senza date esce; un viaggio già fatto resta com'è
    const ev = dal && dal >= oggiIso() ? await collegaCalendario(y, { titolo: `Viaggio a ${y.dove}`, inizio: dal, fine: al, icona: "✈️", note: y.note }) : !dal ? await collegaCalendario(y, null) : null;
    const vi = await Rac.get("viaggi"); vi.viaggi = vi.viaggi || []; vi.viaggi = nuovo ? [...vi.viaggi, y] : vi.viaggi.map((z) => (z.id === x.id ? y : z));
    await Rac.set("viaggi", vi); v.chiudi(); toast("Salvato"); versoIphone([ev]); nuovo ? (location.hash = "#/vita/viaggi/" + y.id) : vistaViaggio(y.id);
  };
  $("#vg-del", v) && ($("#vg-del", v).onclick = async () => {
    if (!(await conferma(`Eliminare ${x.dove}?`, "Elimina"))) return;
    if (x.dal && x.dal >= oggiIso()) await collegaCalendario(x, null);
    const vi = await Rac.get("viaggi"); vi.viaggi = (vi.viaggi || []).filter((z) => z.id !== x.id); await Rac.set("viaggi", vi); v.chiudi(); location.hash = "#/vita/viaggi";
  });
}
async function vistaViaggio(id) {
  const vi = await Rac.get("viaggi"), x = (vi.viaggi || []).find((y) => y.id === id);
  if (!x) { location.hash = "#/vita/viaggi"; return; }
  x.valigia = x.valigia || [];
  const fatti = x.valigia.filter((y) => y.ok).length, g = x.dal ? giorniA(x.dal) : null;
  app.innerHTML = `${testa(esc(x.dove), [x.paese, x.dal ? (x.al && x.al !== x.dal ? `${dataIt(x.dal)} – ${dataIt(x.al)}` : dataIt(x.dal)) : "Da sogno"].filter(Boolean).join(" · "), "#/vita/viaggi")}
    <section class="hero vg-hero"><div class="hm">${g == null ? "Un giorno ci andrai" : g > 0 ? "Partenza" : (x.al || x.dal) >= oggiIso() ? "In viaggio" : "Ci sei stato"}</div><b>${esc(x.dove)}</b><span>${g == null ? "Metti le date quando lo prenoti" : g > 0 ? `tra <em>${g}</em> giorni` : g === 0 ? "Si parte oggi!" : dataIt(x.dal)}</span>
      <button type="button" class="btn sec" id="vg-mod" style="margin-top:12px">Modifica</button></section>
    ${x.note ? `<div class="card" style="white-space:pre-wrap">${esc(x.note)}</div>` : ""}
    <div class="sezione"><h2>Valigia${x.valigia.length ? ` · ${fatti}/${x.valigia.length}` : ""}</h2>${x.valigia.length ? `<button type="button" class="link-btn" id="vg-reset">Svuota spunte</button>` : ""}</div>
    ${x.valigia.length ? `<div class="pe-barra" style="margin:0 4px 10px"><i style="width:${Math.round((fatti / x.valigia.length) * 100)}%"></i></div>` : ""}
    <form class="df-agg" id="vg-agg"><input type="text" id="vg-cosa" placeholder="Aggiungi alla valigia…" autocomplete="off" enterkeyhint="done"><button class="btn" aria-label="Aggiungi">${svg("piu")}</button></form>
    ${x.valigia.length ? `<div class="lista valigia">${x.valigia.map((y, i) => `<div class="voce df-voce ${y.ok ? "fatta" : ""}"><button type="button" class="df-spunta" data-ok="${i}" aria-pressed="${!!y.ok}">${svg("spunta")}</button><div class="corpo"><div class="tit">${esc(y.t)}</div></div><button type="button" class="mod-x" data-via="${i}" aria-label="Togli">✕</button></div>`).join("")}</div>`
      : `<button type="button" class="btn sec block" id="vg-base">Parti dalla lista base (${VALIGIA_BASE.length} cose)</button>`}`;
  const salva = async () => { const v2 = await Rac.get("viaggi"); v2.viaggi = (v2.viaggi || []).map((z) => (z.id === x.id ? x : z)); await Rac.set("viaggi", v2); vistaViaggio(id); };
  $("#vg-mod").onclick = () => modificaViaggio(x);
  $("#vg-agg").onsubmit = (e) => { e.preventDefault(); const t = $("#vg-cosa").value.trim(); if (!t) return; x.valigia.push({ t, ok: false }); salva().then(() => $("#vg-cosa")?.focus()); };
  $("#vg-base") && ($("#vg-base").onclick = () => { x.valigia = VALIGIA_BASE.map((t) => ({ t, ok: false })); salva(); });
  $("#vg-reset") && ($("#vg-reset").onclick = () => { x.valigia.forEach((y) => (y.ok = false)); salva(); });
  app.onclick = (e) => {
    const o = e.target.closest("[data-ok]"); if (o) { const y = x.valigia[+o.dataset.ok]; y.ok = !y.ok; return salva(); }
    const d = e.target.closest("[data-via]"); if (d) { x.valigia.splice(+d.dataset.via, 1); return salva(); }
  };
}
