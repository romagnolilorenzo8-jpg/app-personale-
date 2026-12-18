/* LifeApp — studio, spese e abbonamenti, prestiti e viaggi (nel Diario); mezzi e salute (nelle loro cartelle).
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

const testa = (titolo, sotto, indietro = "#/diario") => `<div class="top"><a class="iconbtn" href="${indietro}" aria-label="Indietro">‹</a><h1>${titolo}<small>${sotto}</small></h1></div>`;
const fabVita = (etichetta, fn) => { const b = document.createElement("button"); b.className = "fab"; b.innerHTML = "<span>＋</span>"; b.setAttribute("aria-label", etichetta); b.onclick = fn; app.appendChild(b); };

/* ------------------------------------------------------------------ dove stanno le cose
   Studio, Spese e Prestiti: nel Diario (Studio e vita). Viaggi: nel Diario, con le cartoline.
   I mezzi: dentro la loro cartella in "Mezzi di trasporto". Farmaci, vaccini, emergenza: nella cartella "Salute". */
const GIORNI_C = ["D", "L", "M", "M", "G", "V", "S"];
const cartellaMezzi = () => (S.cartelle || []).find((c) => c.padre == null && /^mezzi di trasporto/i.test(c.nome));
const cartellaSalute = () => (S.cartelle || []).find((c) => c.padre == null && /^salute$/i.test(c.nome.trim()));
const eVeicolo = (c) => !!c && !!cartellaMezzi() && c.padre === cartellaMezzi().id;
async function vistaVita(arg) {
  const [sez, sotto] = String(arg || "").split("/");
  if (sez === "studio") return vistaStudio();
  if (sez === "spese") return vistaSpese(sotto);
  if (sez === "prestiti") return vistaPrestiti(sotto);
  if (sez === "viaggi") return sotto ? vistaViaggio(sotto) : vistaViaggi();
  // le vecchie sezioni ora vivono nelle cartelle
  if (sez === "auto" && cartellaMezzi()) return location.replace("#/c/" + cartellaMezzi().id);
  if (sez === "salute" && cartellaSalute()) return location.replace("#/c/" + cartellaSalute().id);
  location.replace("#/diario");
}
/* righe per "Studio e vita" nel Diario */
async function htmlStudioVita() {
  const [st, sp, au, pr, vi] = await Promise.all(["studio", "spese", "auto", "prestiti", "viaggi"].map((n) => Rac.get(n)));
  const oggi = oggiIso(), corso = studioInCorso(), m = minutiStudio(st, oggi, oggi), tot = totaleMese(sp, au, meseDi(oggi)), t = totaliPrestiti(pr);
  const righe = [
    ["studio", "timer", "Studio", corso ? "Timer acceso" : m ? `Oggi ${durata(m)}` : "Timer e ore per ogni esame"],
    ["spese", "euro", "Spese", tot ? `${euro(tot)} a ${MESI_L[new Date().getMonth()]}${sp.budget ? ` su ${euro(sp.budget)}` : ""}` : "Budget del mese e abbonamenti"],
    ["viaggi", "aereo", "Viaggi", (() => { const l = vi.viaggi || [], p = l.filter((x) => ["futuro", "ora"].includes(statoVg(x))).sort((a, b) => a.dal.localeCompare(b.dal))[0], n = l.filter((x) => statoVg(x) === "fatto").length;
      return [p ? `${p.dove} ${statoVg(p) === "ora" ? "adesso" : tra(giorniA(p.dal))}` : "", n ? `${n} fatt${n === 1 ? "o" : "i"}` : ""].filter(Boolean).join(" · ") || "Quelli fatti e quelli da fare"; })()],
    ["prestiti", "scambio", "Prestiti", t.mi + t.devo ? [t.mi ? `ti devono ${euro(t.mi)}` : "", t.devo ? `devi ${euro(t.devo)}` : ""].filter(Boolean).join(" · ") : (pr.voci || []).some((x) => !x.reso) ? "Oggetti prestati" : "Chi ti deve cosa, e viceversa"],
  ];
  return righe.map(([k, ico, nome, sub]) => `<a class="voce dm-tile" href="#/vita/${k}"><div class="thumb">${svg(ico)}</div><div class="corpo"><div class="tit">${nome}</div><div class="sub">${esc(sub)}</div></div><div class="dx">›</div></a>`).join("");
}
/* in Home: il timer di studio se è acceso */
async function disegnaVitaHome(el) {
  if (!el) return;
  const corso = studioInCorso();
  el.innerHTML = corso ? `<a class="studio-pill" href="#/vita/studio">${svg("timer")}<span>Stai studiando${corso.materia ? ` ${esc(corso.materia)}` : ""}</span><b data-timer-home>${orologio(secondiStudio(corso))}</b></a>` : "";
  if (corso) { clearInterval(disegnaVitaHome.t); disegnaVitaHome.t = setInterval(() => { const x = $("[data-timer-home]"); const c = studioInCorso(); if (!x || !c) return clearInterval(disegnaVitaHome.t); x.textContent = orologio(secondiStudio(c)); }, 1000); }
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
    const x = l.find((y) => y.id === r.dataset.sp); if (x.auto) { const ve = (au.veicoli || []).find((y) => y.id === x.auto); location.hash = ve?.cartella ? "#/c/" + ve.cartella : "#/cartelle"; return; }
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

/* ================================================================== MEZZI (dentro la cartella di ogni mezzo) */
const SCAD_AUTO = [["revisione", "Revisione"], ["bollo", "Bollo"], ["assicurazione", "Assicurazione"]];
const SOTTO_MEZZO = [["Bollo", "🧾"], ["Assicurazione", "🛡️"], ["Revisione", "🔧"], ["Libretto", "📘"], ["Manutenzione", "🛠️"]];
const TIPI_MEZZO = [["auto", "Auto", "🚙"], ["moto", "Moto", "🏍️"], ["motorino", "Motorino", "🛵"], ["bici", "Bici", "🚲"], ["altro", "Altro", "🚐"]];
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
/* prezzi medi indicativi (si cambiano nel mezzo); il metano si vende a kg */
const CARBURANTI = [["benzina", "Benzina", 1.75, "l"], ["diesel", "Diesel", 1.68, "l"], ["gpl", "GPL", 0.72, "l"], ["metano", "Metano", 1.45, "kg"], ["elettrico", "Elettrico", 0.45, "kWh"]];
const carburanteDi = (ve) => CARBURANTI.find((c) => c[0] === (ve.carburante || "benzina")) || CARBURANTI[0];
const prezzoDi = (ve) => ve.prezzo || carburanteDi(ve)[2];
const litriDi = (r, ve) => r.litri || (r.euro ? r.euro / (r.prezzo || prezzoDi(ve)) : 0);
/* consumo: i km fatti fino al rifornimento dopo, divisi per quello che avevi messo */
function consumi(ve) {
  const r = (ve.rifornimenti || []).filter((x) => x.km).sort((a, b) => a.km - b.km || a.data.localeCompare(b.data));
  const tratti = [];
  for (let i = 1; i < r.length; i++) { const l = litriDi(r[i - 1], ve), km = r[i].km - r[i - 1].km; if (l > 0 && km > 0) tratti.push({ km, litri: l, euro: r[i - 1].euro || l * prezzoDi(ve), kml: km / l }); }
  const tutti = ve.rifornimenti || [], anno = String(new Date().getFullYear());
  const kml = tratti.length ? tratti.reduce((t, x) => t + x.km, 0) / tratti.reduce((t, x) => t + x.litri, 0) : null;
  const euroKm = tratti.length ? tratti.reduce((t, x) => t + x.euro, 0) / tratti.reduce((t, x) => t + x.km, 0) : null;
  const ult = r[r.length - 1], litriUlt = ult ? litriDi(ult, ve) : 0;
  return { kml, ultimo: tratti[tratti.length - 1]?.kml ?? null, euroKm, anno: tutti.filter((x) => x.data.startsWith(anno)).reduce((t, x) => t + (x.euro || 0), 0),
    // con l'ultimo rifornimento: quanti km puoi fare e fino a che km circa
    autonomia: kml && ult ? { km: Math.round(litriUlt * kml), fino: Math.round(ult.km + litriUlt * kml), euro: ult.euro, litri: litriUlt } : null };
}
/* i dati del mezzo legati alla sua cartella (se manca, lo preparo; un mezzo creato prima senza cartella viene agganciato) */
async function veicoloDi(c) {
  const au = await Rac.get("auto"); au.veicoli = au.veicoli || [];
  let ve = au.veicoli.find((x) => x.cartella === c.id);
  if (!ve) {
    const libero = au.veicoli.filter((x) => !x.cartella);
    ve = libero.find((x) => x.nome.toLowerCase() === c.nome.toLowerCase()) || (libero.length === 1 ? libero[0] : null);
    if (ve) ve.cartella = c.id;
    else { ve = { id: "c" + c.id, cartella: c.id, nome: c.nome, km: null, scadenze: {}, rifornimenti: [] }; au.veicoli.push(ve); }
    await Rac.set("auto", au);
  }
  ve.nome = c.nome; ve.scadenze = ve.scadenze || {}; ve.rifornimenti = ve.rifornimenti || [];
  return ve;
}
async function salvaVeicolo(ve) { const au = await Rac.get("auto"); au.veicoli = (au.veicoli || []).map((y) => (y.id === ve.id ? ve : y)); await Rac.set("auto", au); }
/* nella cartella "Mezzi di trasporto": il pulsante per aggiungerne uno (con le sue sottocartelle) e un riepilogo per mezzo */
async function htmlMezzi(figli) {
  const au = await Rac.get("auto");
  return `<button class="btn block" id="nuovo-mezzo" style="margin-bottom:14px">${svg("auto")} Aggiungi un mezzo</button>
    <div class="lista">${figli.map((f) => { const ve = (au.veicoli || []).find((x) => x.cartella === f.id), s = ve ? prossimeScadenzeAuto({ veicoli: [ve] })[0] : null, st = s ? statoData(s.data) : "";
      return `<a class="voce mezzo-voce" href="#/c/${f.id}"><div class="thumb ic mezzo-ico">${esc(f.icona || "🚗")}</div><div class="corpo"><div class="tit">${esc(f.nome)}</div><div class="sub">${[ve?.targa ? esc(ve.targa) : "", ve?.km != null ? `${kmIt(ve.km)} km` : "", s ? `${s.nome.split(" ")[0]} ${tra(giorniA(s.data))}` : "Tocca per scadenze e km"].filter(Boolean).join(" · ")}</div></div>${st && st !== "ok" ? `<span class="pill-st ${st}">${st === "scaduta" ? "Scaduta" : st === "urgente" ? "Urgente" : "Tra poco"}</span>` : `<div class="dx">›</div>`}</a>`; }).join("")}</div>`;
}
function nuovoMezzo(padre) {
  let tipo = "auto";
  const v = foglio(`<h3>Nuovo mezzo ${xBtn}</h3><form id="fmz">
    <div class="tipi-mezzo" id="mz-tipo">${TIPI_MEZZO.map(([k, n, ic]) => `<button type="button" data-t="${k}"><span>${ic}</span>${n}</button>`).join("")}</div>
    <label class="campo"><span>Nome</span><input type="text" name="nome" required placeholder="Es. Panda, Liberty 125" autocomplete="off"></label>
    <div class="riga"><label class="campo"><span>Targa</span><input type="text" name="targa" placeholder="AB123CD" autocapitalize="characters" autocomplete="off"></label><label class="campo"><span>Km attuali</span><input type="text" name="km" inputmode="numeric" placeholder="Facoltativo"></label></div>
    <div class="campo"><span>Carburante</span><div class="ap-chips" id="mz-carb">${CARBURANTI.map(([k, n], i) => `<button type="button" class="chip ${i === 0 ? "on" : ""}" data-c="${k}">${n}</button>`).join("")}</div></div>
    <p class="small muted" style="margin:-4px 4px 12px">Creo la cartella con dentro Bollo, Assicurazione, Revisione, Libretto e Manutenzione, e la scheda con scadenze, tagliando e rifornimenti.</p>
    <button class="btn block">Crea</button></form>`);
  const disegna = () => $$("#mz-tipo [data-t]", v).forEach((b) => b.classList.toggle("on", b.dataset.t === tipo));
  $("#mz-tipo", v).onclick = (e) => { const b = e.target.closest("[data-t]"); if (b) { tipo = b.dataset.t; disegna(); } };
  let carb = "benzina"; $("#mz-carb", v).onclick = (e) => { const b = e.target.closest("[data-c]"); if (b) { carb = b.dataset.c; $$("#mz-carb .chip", v).forEach((x) => x.classList.toggle("on", x === b)); } };
  disegna();
  $("#fmz", v).onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, nome = f.nome.value.trim(); if (!nome) return;
    const ic = TIPI_MEZZO.find((x) => x[0] === tipo)[2];
    const r = await api("/api/cartelle", { method: "POST", json: { nome, padre, icona: ic } });
    if (tipo !== "bici") for (const [n, i] of SOTTO_MEZZO) await api("/api/cartelle", { method: "POST", json: { nome: n, padre: r.id, icona: i } });
    const au = await Rac.get("auto"); au.veicoli = au.veicoli || [];
    au.veicoli.push({ id: "c" + r.id, cartella: r.id, nome, tipo, carburante: carb, targa: f.targa.value.trim().toUpperCase(), km: numIt(f.km.value), scadenze: {}, rifornimenti: [] });
    await Rac.set("auto", au); await caricaCartelle(); v.chiudi(); toast("Mezzo aggiunto"); location.hash = "#/c/" + r.id;
  };
}
/* la scheda del mezzo, in cima alla sua cartella */
async function disegnaVeicolo(el, c, ricarica) {
  const ve = await veicoloDi(c), t = statoTagliando(ve), cn = consumi(ve), bici = ve.tipo === "bici";
  const riga = (k, n) => { const s = ve.scadenze[k]; const st = statoData(s?.data); return `<button type="button" class="voce sc-auto ${st}" data-sc="${k}"><div class="corpo"><div class="tit">${n}</div><div class="sub">${s?.data ? `${dataIt(s.data)} · ${tra(giorniA(s.data))}` : "Tocca per mettere la data"}</div></div>${s?.data ? `<span class="pill-st ${st}">${st === "scaduta" ? "Scaduta" : st === "urgente" ? "Urgente" : st === "vicina" ? "Tra poco" : "OK"}</span>` : `<div class="dx">›</div>`}</button>`; };
  el.innerHTML = `<section class="hero auto-hero"><div class="ah-km"><small>${ve.targa ? esc(ve.targa) : "Contachilometri"}</small><b>${ve.km != null ? kmIt(ve.km) : "—"}</b><span>km</span></div>
      <div class="ah-tasti"><button type="button" class="btn sec" id="ve-km">Dati</button>${bici ? "" : `<button type="button" class="btn" id="ve-rif">${svg("piu")} Rifornimento</button>`}</div></section>
    ${bici ? "" : `<div class="sezione"><h2>Consumi</h2>${ve.rifornimenti.length ? `<button type="button" class="link-btn" id="ve-rif-tutti">Rifornimenti (${ve.rifornimenti.length})</button>` : ""}</div>
    ${cn.kml ? `<div class="consumo-card"><div class="cc-alto"><div><small>Fai circa</small><b>${dec(cn.kml, 1)}</b><span>km con 1 ${carburanteDi(ve)[3] === "l" ? "litro" : carburanteDi(ve)[3]}</span></div><div><small>Ti costa</small><b>${dec(cn.euroKm * 100, 1)}</b><span>cent al km</span></div></div>
      ${cn.autonomia ? `<p class="cc-stima">Con l'ultimo rifornimento (${euro(cn.autonomia.euro)} di ${carburanteDi(ve)[1]}) fai circa <b>${kmIt(cn.autonomia.km)} km</b>: fino a <b>${kmIt(cn.autonomia.fino)} km</b> sul contachilometri.</p>` : ""}
      <div class="cc-basso"><span>${carburanteDi(ve)[1]} a ${dec(prezzoDi(ve), 3)} €/${carburanteDi(ve)[3]}</span><span>${euro(cn.anno)} nel ${new Date().getFullYear()}</span></div></div>`
    : `<div class="consumo-vuoto"><b>${ve.rifornimenti.length ? "Manca un rifornimento" : "Come funziona"}</b><p>Ogni volta che fai benzina tocca <b>Rifornimento</b> e scrivi quanti euro hai messo e i km che segna adesso. ${ve.rifornimenti.length ? "Al prossimo rifornimento" : "Dal secondo rifornimento"} ti calcolo quanti km fai con un ${carburanteDi(ve)[3] === "l" ? "litro" : carburanteDi(ve)[3]}, quanto ti costa ogni km e fin dove arrivi.</p><small>${carburanteDi(ve)[1]} a ${dec(prezzoDi(ve), 3)} €/${carburanteDi(ve)[3]} · cambia in “Dati”</small></div>`}
    <div class="sezione"><h2>Scadenze</h2></div>
    <div class="lista">${SCAD_AUTO.map(([k, n]) => riga(k, n)).join("")}
      <button type="button" class="voce sc-auto ${t?.data ? statoData(t.data) : t?.kmMancano != null && t.kmMancano < 1000 ? "urgente" : ""}" data-tagl="1"><div class="corpo"><div class="tit">Tagliando</div><div class="sub">${t ? [t.kmMancano != null ? (t.kmMancano < 0 ? `superato di ${kmIt(-t.kmMancano)} km` : `tra ${kmIt(t.kmMancano)} km`) : "", t.data ? `entro ${dataIt(t.data)}` : ""].filter(Boolean).join(" · ") || "Imposta ogni quanti km o mesi" : "Imposta ogni quanti km o mesi"}</div></div><div class="dx">›</div></button></div>`}
    <div class="sezione"><h2>Cartelle e documenti</h2></div>`;
  const ric = () => ricarica();
  $("#ve-km", el).onclick = () => modificaKmTarga(ve, ric);
  $("#ve-rif", el) && ($("#ve-rif", el).onclick = () => modificaRifornimento(ve, {}, ric));
  $("#ve-rif-tutti", el) && ($("#ve-rif-tutti", el).onclick = () => elencoRifornimenti(ve, ric));
  el.onclick = (e) => {
    const s = e.target.closest("[data-sc]"); if (s) return modificaScadenzaAuto(ve, s.dataset.sc, ric);
    if (e.target.closest("[data-tagl]")) return modificaTagliando(ve, ric);
  };
}
function modificaKmTarga(ve, dopo) {
  let carb = ve.carburante || "benzina";
  const v = foglio(`<h3>${esc(ve.nome)} ${xBtn}</h3><form id="fkt">
    <div class="riga"><label class="campo"><span>Km attuali</span><input type="text" name="km" inputmode="numeric" value="${ve.km ?? ""}"></label><label class="campo"><span>Targa</span><input type="text" name="targa" value="${esc(ve.targa || "")}" autocapitalize="characters" autocomplete="off"></label></div>
    <div class="campo"><span>Carburante</span><div class="ap-chips" id="kt-carb">${CARBURANTI.map(([k, n]) => `<button type="button" class="chip ${k === carb ? "on" : ""}" data-c="${k}">${n}</button>`).join("")}</div></div>
    <label class="campo"><span id="kt-et">Prezzo medio (€/${carburanteDi(ve)[3]})</span><input type="text" name="prezzo" inputmode="decimal" value="${dec(prezzoDi(ve), 3)}"></label>
    <p class="small muted" style="margin:-6px 4px 12px">Serve a capire quanti litri metti quando scrivi solo gli euro. Se cambia molto, aggiornalo.</p>
    <button class="btn block">Salva</button></form>`);
  const f = $("#fkt", v);
  $("#kt-carb", v).onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; carb = b.dataset.c; $$("#kt-carb .chip", v).forEach((x) => x.classList.toggle("on", x === b)); const c = CARBURANTI.find((x) => x[0] === carb); f.prezzo.value = dec(c[2], 3); $("#kt-et", v).textContent = `Prezzo medio (€/${c[3]})`; };
  f.onsubmit = async (e) => { e.preventDefault(); ve.km = numIt(f.km.value) ?? ve.km; ve.targa = f.targa.value.trim().toUpperCase(); ve.carburante = carb; ve.prezzo = numDec(f.prezzo.value) || null; await salvaVeicolo(ve); v.chiudi(); toast("Salvato"); dopo(); };
}
function elencoRifornimenti(ve, dopo) {
  const v = foglio(`<h3>Rifornimenti · ${esc(ve.nome)} ${xBtn}</h3>
    <div class="lista">${ve.rifornimenti.slice().sort((a, b) => b.data.localeCompare(a.data) || (b.km || 0) - (a.km || 0)).map((r) => `<div class="voce" data-rif="${r.id}"><div class="corpo"><div class="tit">${r.euro ? euro(r.euro) : "Rifornimento"} · ${dec(litriDi(r, ve), 1)} ${carburanteDi(ve)[3]}${r.litri ? "" : " circa"}</div><div class="sub">${dataIt(r.data)}${r.km ? ` · ${kmIt(r.km)} km` : ""}</div></div><div class="dx">›</div></div>`).join("")}</div>`);
  v.onclick = (e) => { const r = e.target.closest("[data-rif]"); if (r) { v.chiudi(); modificaRifornimento(ve, ve.rifornimenti.find((x) => x.id === r.dataset.rif), dopo); } };
}
function modificaScadenzaAuto(ve, k, dopo) {
  const n = SCAD_AUTO.find((x) => x[0] === k)[1], s = ve.scadenze[k] || {};
  const v = foglio(`<h3>${n} · ${esc(ve.nome)} ${xBtn}</h3><form id="fsa">
    <label class="campo"><span>Scade il</span><input type="date" name="data" value="${esc(s.data || "")}"></label>
    <div class="ap-chips" id="sa-rapidi">${s.data ? `<button type="button" class="chip" data-rinn="${k === "revisione" ? 24 : 12}">Fatta: rinnova di ${k === "revisione" ? "2 anni" : "1 anno"}</button>` : ""}</div>
    ${avvisiChips(s.avviso)}
    <p class="small muted">La metto nel Calendario${calAutomatico() ? " e ti apro l'evento per l'iPhone" : ""}. Le ricevute vanno nella cartella ${esc(n)}.</p>
    <button class="btn block">Salva</button>${s.data ? `<button type="button" class="btn danger block" id="sa-del" style="margin-top:8px">Togli la data</button>` : ""}</form>`);
  const avv = leggiAvvisi(v), f = $("#fsa", v);
  $("#sa-rapidi", v).onclick = (e) => { const b = e.target.closest("[data-rinn]"); if (b) f.data.value = piuMesi(s.data, +b.dataset.rinn); };
  const salva = async (data) => {
    const x = { ...s, data: data || null, avviso: avv() };
    const ev = await collegaCalendario(x, data ? { titolo: `${n} ${ve.nome}${ve.targa ? ` (${ve.targa})` : ""}`, inizio: data, categoria: "veicoli", icona: "🚗", avviso: x.avviso } : null);
    ve.scadenze[k] = x; await salvaVeicolo(ve); v.chiudi(); toast("Salvato"); versoIphone([ev]); dopo();
  };
  f.onsubmit = (e) => { e.preventDefault(); salva(f.data.value); };
  $("#sa-del", v) && ($("#sa-del", v).onclick = () => salva(null));
}
function modificaTagliando(ve, dopo) {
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
    await salvaVeicolo(ve); v.chiudi(); toast("Salvato"); versoIphone([ev]); dopo();
  };
}
function modificaRifornimento(ve, r, dopo) {
  const nuovo = !r.id, cb = carburanteDi(ve), prezzo = r.prezzo || prezzoDi(ve);
  const prec = (ve.rifornimenti || []).filter((x) => x.km && x.id !== r.id).sort((a, b) => b.km - a.km)[0];
  const v = foglio(`<h3>${nuovo ? "Rifornimento" : "Modifica rifornimento"} · ${esc(ve.nome)} ${xBtn}</h3><form id="frf">
    <div class="riga"><label class="campo"><span>Quanti euro</span><input type="text" name="euro" inputmode="decimal" value="${r.euro != null ? String(r.euro).replace(".", ",") : ""}" placeholder="30" required></label>
      <label class="campo"><span>Km che segna adesso</span><input type="text" name="km" inputmode="numeric" value="${r.km ?? ""}" placeholder="${ve.km ?? "es. 12500"}"></label></div>
    <p class="rf-calc" id="rf-calc"></p>
    <details class="rf-altro" ${r.litri ? "open" : ""}><summary>Giorno, litri esatti, prezzo</summary>
      <div class="riga"><label class="campo"><span>Giorno</span><input type="date" name="data" value="${esc(r.data || oggiIso())}"></label><label class="campo"><span>${cb[3] === "l" ? "Litri" : cb[3]} esatti</span><input type="text" name="litri" inputmode="decimal" value="${r.litri != null ? String(r.litri).replace(".", ",") : ""}" placeholder="facoltativo"></label></div>
      <label class="campo"><span>Prezzo (€/${cb[3]})</span><input type="text" name="prezzo" inputmode="decimal" value="${dec(prezzo, 3)}"></label></details>
    <button class="btn block">Salva</button>${nuovo ? "" : `<button type="button" class="btn danger block" id="rf-del" style="margin-top:8px">Elimina</button>`}</form>`);
  const f = $("#frf", v), cn = consumi(ve);
  const calcola = () => {
    const eu = numDec(f.euro.value), pr = numDec(f.prezzo.value) || prezzoDi(ve), li = numDec(f.litri.value) || (eu ? eu / pr : 0), km = numIt(f.km.value);
    const righe = [];
    if (li) righe.push(`Sono circa <b>${dec(li, 1)} ${cb[3]}</b> di ${cb[1]}${cn.kml ? `: ci fai circa <b>${kmIt(li * cn.kml)} km</b>` : ""}.`);
    if (prec && km && km > prec.km) { const fatti = km - prec.km, lp = litriDi(prec, ve); righe.push(`Dall'ultimo rifornimento hai fatto <b>${kmIt(fatti)} km</b>${lp ? ` con ${dec(lp, 1)} ${cb[3]}: <b>${dec(fatti / lp, 1)} km/${cb[3]}</b>` : ""}.`); }
    else if (prec && km && km <= prec.km) righe.push(`L'ultima volta segnava ${kmIt(prec.km)} km: controlla i km.`);
    $("#rf-calc", v).innerHTML = righe.join("<br>");
  };
  f.oninput = calcola; calcola();
  f.onsubmit = async (e) => {
    e.preventDefault(); const eu = numDec(f.euro.value), li = numDec(f.litri.value), km = numIt(f.km.value), pr = numDec(f.prezzo.value);
    if (!eu && !li) return toast("Scrivi quanti euro hai messo");
    const x = { id: r.id || nuovoId(), data: f.data.value || oggiIso(), euro: eu ? Math.round(eu * 100) / 100 : null, litri: li || null, km, prezzo: pr && Math.abs(pr - prezzoDi(ve)) > 0.0005 ? pr : null };
    ve.rifornimenti = nuovo ? [...ve.rifornimenti, x] : ve.rifornimenti.map((y) => (y.id === r.id ? x : y));
    if (km && (ve.km == null || km > ve.km)) ve.km = km;
    if (pr) ve.prezzo = pr;   // l'ultimo prezzo diventa quello medio del mezzo
    await salvaVeicolo(ve); v.chiudi();
    const c2 = consumi(ve); toast(c2.ultimo && km ? `Salvato: ${dec(c2.ultimo, 1)} km/${cb[3]} nell'ultimo tratto` : "Rifornimento salvato", 4000); dopo();
  };
  $("#rf-del", v) && ($("#rf-del", v).onclick = async () => { ve.rifornimenti = ve.rifornimenti.filter((y) => y.id !== r.id); await salvaVeicolo(ve); v.chiudi(); dopo(); });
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

/* ================================================================== SALUTE (in cima alla cartella "Salute") */
const farmacoAttivo = (f) => (!f.dal || f.dal <= oggiIso()) && (!f.al || f.al >= oggiIso());
async function disegnaSalute(el, ricarica) {
  const sa = await Rac.get("salute");
  const oggi = oggiIso(), farmaci = sa.farmaci || [], attivi = farmaci.filter(farmacoAttivo), presi = sa.presi?.[oggi] || [];
  const info = sa.info || {}, vaccini = (sa.vaccini || []).slice().sort((a, b) => (b.data || "").localeCompare(a.data || ""));
  const dosiOggi = attivi.flatMap((f) => (f.orari?.length ? f.orari : [""]).map((o) => ({ f, o, k: `${f.id}@${o}` }))).sort((a, b) => (a.o || "99").localeCompare(b.o || "99"));
  const finiti = farmaci.filter((f) => !farmacoAttivo(f));
  const richiami = vaccini.filter((x) => x.richiamo && x.richiamo >= oggi);
  el.innerHTML = `<div class="salute-box">
    <div class="sezione" style="margin-top:0"><h2>Farmaci${dosiOggi.length ? " di oggi" : ""}</h2><button type="button" class="link-btn" id="sa-farmaco">＋ Aggiungi</button></div>
    ${dosiOggi.length ? `<div class="dosi">${dosiOggi.map((d) => `<button type="button" class="dose ${presi.includes(d.k) ? "on" : ""}" data-preso="${esc(d.k)}"><span class="dose-check">${presi.includes(d.k) ? svg("spunta") : ""}</span><span class="dose-ora">${d.o || "—"}</span><span class="dose-nome"><b>${esc(d.f.nome)}</b>${d.f.dose ? `<small>${esc(d.f.dose)}${d.f.note ? ` · ${esc(d.f.note)}` : ""}</small>` : ""}</span><span class="dose-mod" data-farm="${d.f.id}" aria-label="Modifica">›</span></button>`).join("")}</div>`
      : `<p class="small muted" style="margin:0 4px 12px">Se prendi un farmaco, aggiungilo con gli orari: ogni giorno lo spunti qui e con un tocco metti il promemoria che suona sull'iPhone.</p>`}
    ${finiti.length ? `<details class="sa-finiti"><summary>Farmaci finiti (${finiti.length})</summary><div class="lista">${finiti.map((f) => `<div class="voce spento" data-farm="${f.id}"><div class="corpo"><div class="tit">${esc(f.nome)}</div><div class="sub">${f.al ? `fino al ${dataIt(f.al)}` : ""}</div></div><div class="dx">›</div></div>`).join("")}</div></details>` : ""}
    <div class="sa-due">
      <button type="button" class="sa-card" id="sa-vaccini"><small>Vaccini</small><b>${vaccini.length || "—"}</b><span>${richiami[0] ? `richiamo ${esc(richiami[0].nome)} ${tra(giorniA(richiami[0].richiamo))}` : vaccini.length ? "nessun richiamo in vista" : "segna vaccini e richiami"}</span></button>
      <button type="button" class="sa-card sa-emerg" id="sa-info"><small>Scheda di emergenza</small><b>${esc(info.gruppo || "—")}</b><span>${info.allergie ? `allergie: ${esc(info.allergie)}` : "gruppo, allergie, medico"}</span></button>
    </div></div>`;
  el.onclick = async (e) => {
    const m = e.target.closest("[data-farm]"); if (m) { e.stopPropagation(); return modificaFarmaco(farmaci.find((x) => x.id === m.dataset.farm), ricarica); }
    const p = e.target.closest("[data-preso]");
    if (p) { const s = await Rac.get("salute"); s.presi = s.presi || {}; const l = new Set(s.presi[oggi] || []); l.has(p.dataset.preso) ? l.delete(p.dataset.preso) : l.add(p.dataset.preso); s.presi[oggi] = [...l];
      for (const g of Object.keys(s.presi)) if (g < piuGiorni(oggi, -60)) delete s.presi[g]; await Rac.set("salute", s); return disegnaSalute(el, ricarica); }
  };
  $("#sa-farmaco", el).onclick = () => modificaFarmaco({}, ricarica);
  $("#sa-vaccini", el).onclick = () => elencoVaccini(vaccini, ricarica);
  $("#sa-info", el).onclick = () => modificaSchedaSalute(info, ricarica);
}
function modificaFarmaco(f, dopo) {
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
  const salva = async () => { const x = leggi(); if (!x.nome) { toast("Scrivi il nome"); return null; } const s = await Rac.get("salute"); s.farmaci = s.farmaci || []; s.farmaci = s.farmaci.some((y) => y.id === x.id) ? s.farmaci.map((y) => (y.id === x.id ? x : y)) : [...s.farmaci, x]; await Rac.set("salute", s); f = x; return x; };
  f0.onsubmit = async (e) => { e.preventDefault(); if (await salva()) { v.chiudi(); toast("Salvato"); dopo(); } };
  $("#fa-iphone", v).onclick = async () => { const x = await salva(); if (!x) return; if (!x.orari.length) return toast("Metti almeno un orario"); v.chiudi(); await dopo(); icsFarmaco(x); };
  $("#fa-del", v) && ($("#fa-del", v).onclick = async () => { const s = await Rac.get("salute"); s.farmaci = (s.farmaci || []).filter((y) => y.id !== f.id); await Rac.set("salute", s); v.chiudi(); dopo(); });
}
/* un evento che si ripete ogni giorno a ogni orario, con l'avviso all'ora giusta */
function icsFarmaco(f) {
  const e = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  const r = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LifeApp//IT", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  for (const o of f.orari) {
    const ini = `${f.dal.replace(/-/g, "")}T${o.replace(":", "")}00`, fineM = (+o.slice(0, 2) * 60 + +o.slice(3)) + 5;
    const fine = `${f.dal.replace(/-/g, "")}T${String(Math.floor(fineM / 60) % 24).padStart(2, "0")}${String(fineM % 60).padStart(2, "0")}00`;
    r.push("BEGIN:VEVENT", `UID:farmaco-${f.id}-${o.replace(":", "")}@lifeapp`, `DTSTAMP:${stamp}`, `SUMMARY:${e(`${f.nome}${f.dose ? " · " + f.dose : ""}`)}`, `DTSTART:${ini}`, `DTEND:${fine}`,
      `RRULE:FREQ=DAILY${f.al ? `;UNTIL=${f.al.replace(/-/g, "")}T235959` : ""}`, ...(f.note ? [`DESCRIPTION:${e(f.note)}`] : []),
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${e(f.nome)}`, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT");
  }
  r.push("END:VCALENDAR");
  location.href = URL.createObjectURL(new Blob([r.join("\r\n") + "\r\n"], { type: "text/calendar" }));
}
function elencoVaccini(vaccini, dopo) {
  const v = foglio(`<h3>Vaccini ${xBtn}</h3>
    ${vaccini.length ? `<div class="lista">${vaccini.map((x) => `<div class="voce" data-vacc="${x.id}"><div class="corpo"><div class="tit">${esc(x.nome)}</div><div class="sub">${x.data ? `fatto ${dataIt(x.data)}` : ""}${x.richiamo ? ` · richiamo ${dataIt(x.richiamo)} (${tra(giorniA(x.richiamo))})` : ""}</div></div><div class="dx">›</div></div>`).join("")}</div>` : `<p class="muted">Antitetanica, antinfluenzale…: segna quando l'hai fatto e il richiamo finisce nel Calendario. I certificati vanno nella cartella Vaccini.</p>`}
    <button type="button" class="btn block" id="va-nuovo" style="margin-top:12px">${svg("piu")} Aggiungi un vaccino</button>`);
  v.onclick = (e) => { const r = e.target.closest("[data-vacc]"); if (r) { v.chiudi(); modificaVaccino(vaccini.find((x) => x.id === r.dataset.vacc), dopo); } };
  $("#va-nuovo", v).onclick = () => { v.chiudi(); modificaVaccino({}, dopo); };
}
function modificaVaccino(x, dopo) {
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
    await Rac.set("salute", s); v.chiudi(); toast("Salvato"); versoIphone([ev]); dopo();
  };
  $("#va-del", v) && ($("#va-del", v).onclick = async () => { await collegaCalendario(x, null); const s = await Rac.get("salute"); s.vaccini = (s.vaccini || []).filter((z) => z.id !== x.id); await Rac.set("salute", s); v.chiudi(); dopo(); });
}
function modificaSchedaSalute(info, dopo) {
  const c = (n, k, ph = "", t = "text") => `<label class="campo"><span>${n}</span><input type="${t}" name="${k}" value="${esc(info[k] || "")}" placeholder="${ph}" autocomplete="off"></label>`;
  const v = foglio(`<h3>Scheda di emergenza ${xBtn}</h3><form id="fsi">
    <label class="campo"><span>Gruppo sanguigno</span><select name="gruppo"><option value="">Non so</option>${["0+", "0−", "A+", "A−", "B+", "B−", "AB+", "AB−"].map((g) => `<option ${info.gruppo === g ? "selected" : ""}>${g}</option>`).join("")}</select></label>
    ${c("Allergie", "allergie", "Es. penicillina")}${c("Malattie o condizioni", "condizioni", "")}
    <div class="riga">${c("Medico di base", "medico", "Dott.")}${c("Telefono", "telMedico", "", "tel")}</div>
    <div class="riga">${c("Contatto di emergenza", "contatto", "Es. mamma")}${c("Telefono", "telContatto", "", "tel")}</div>
    <button class="btn block">Salva</button></form>`);
  $("#fsi", v).onsubmit = async (e) => { e.preventDefault(); const s = await Rac.get("salute"); s.info = Object.fromEntries(new FormData(e.target)); await Rac.set("salute", s); v.chiudi(); toast("Salvata"); dopo(); };
}

/* ================================================================== VIAGGI: cartoline */
const VALIGIA_BASE = ["Carta d'identità / passaporto", "Tessera sanitaria", "Caricabatterie", "Power bank", "Spazzolino e dentifricio", "Deodorante", "Medicine", "Occhiali da sole", "Costume", "Pigiama", "Biancheria", "Calze", "Magliette", "Pantaloni", "Felpa", "Scarpe comode", "Biglietti", "Prenotazione alloggio", "Contanti"];
/* ogni meta ha i suoi colori, sempre gli stessi: tramonto, mare, montagna, deserto, notte… */
const TINTE_VG = [["#ff9a5a", "#c2456b", "#3b1f4a"], ["#41b3c8", "#1d6f9b", "#123657"], ["#e6b45a", "#c06a3a", "#5a2a28"], ["#7bc28f", "#2f7a6b", "#173f42"], ["#b39ddb", "#6a5acd", "#2a2560"], ["#f4a259", "#e15a4f", "#7b2e3f"], ["#88c0d0", "#5e81ac", "#2e3440"], ["#e8c07d", "#a3814e", "#3e3326"]];
const tintaVg = (s) => TINTE_VG[[...String(s || "x").toLowerCase()].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTE_VG.length];
const statoVg = (x) => (!x.dal ? "sogno" : (x.al || x.dal) < oggiIso() ? "fatto" : x.dal <= oggiIso() ? "ora" : "futuro");
const dateVg = (x) => (!x.dal ? "Un giorno…" : x.al && x.al !== x.dal ? `${+x.dal.slice(8)} ${MESI[+x.dal.slice(5, 7) - 1]} – ${dataIt(x.al)}` : dataIt(x.dal));
function cartolina(x, cls = "") {
  const [a, b, c] = tintaVg(x.dove), st = statoVg(x), g = x.dal ? giorniA(x.dal) : null;
  const angolo = st === "futuro" ? `<span class="ct-giorni"><b>${g}</b>${g === 1 ? "giorno" : "giorni"}</span>` : st === "ora" ? `<span class="ct-giorni ora"><b>Ora</b>in viaggio</span>` : st === "fatto" ? `<span class="ct-timbro">${x.dal.slice(0, 4)}</span>` : `<span class="ct-giorni sogno">${svg("stella")}</span>`;
  return `<a class="cartolina ${cls} ${st}" href="#/vita/viaggi/${x.id}" style="--a:${a};--b:${b};--c:${c}">
    <span class="ct-sole"></span><span class="ct-onde"></span>${angolo}
    <span class="ct-testo"><small>${esc(x.paese || (st === "sogno" ? "Da sogno" : "Viaggio"))}</small><b>${esc(x.dove)}</b><em>${dateVg(x)}</em></span></a>`;
}
async function vistaViaggi() {
  const vi = await Rac.get("viaggi"), l = vi.viaggi || [];
  const prossimi = l.filter((x) => ["futuro", "ora"].includes(statoVg(x))).sort((a, b) => a.dal.localeCompare(b.dal));
  const sogni = l.filter((x) => statoVg(x) === "sogno"), fatti = l.filter((x) => statoVg(x) === "fatto").sort((a, b) => b.dal.localeCompare(a.dal));
  const paesi = new Set(fatti.map((x) => (x.paese || "").trim().toLowerCase()).filter(Boolean)), posti = new Set(fatti.map((x) => x.dove.trim().toLowerCase()));
  const giorniFuori = fatti.reduce((t, x) => t + (x.al ? Math.round((new Date(x.al) - new Date(x.dal)) / 864e5) + 1 : 1), 0);
  app.innerHTML = `${testa("Viaggi", prossimi[0] ? `Prossima partenza: ${esc(prossimi[0].dove)}` : "Dove vai, dove sogni di andare, dove sei stato")}
    <button type="button" class="btn block vg-aggiungi" id="vg-nuovo">${svg("aereo")} Aggiungi un nuovo viaggio</button>
    ${prossimi[0] ? cartolina(prossimi[0], "grande") : ""}
    ${fatti.length ? `<div class="vg-numeri"><div><b>${fatti.length}</b><small>viagg${fatti.length === 1 ? "io" : "i"}</small></div><div><b>${posti.size}</b><small>posti</small></div><div><b>${paesi.size}</b><small>paes${paesi.size === 1 ? "e" : "i"}</small></div><div><b>${giorniFuori}</b><small>giorni via</small></div></div>` : ""}
    ${prossimi.length > 1 ? `<div class="sezione"><h2>In programma</h2></div><div class="ct-griglia">${prossimi.slice(1).map((x) => cartolina(x)).join("")}</div>` : ""}
    ${fatti.length ? `<div class="sezione"><h2>I viaggi che hai fatto</h2></div><div class="timbri">${fatti.map((x) => { const [a, b] = tintaVg(x.dove); return `<a class="timbro" href="#/vita/viaggi/${x.id}" style="--a:${a};--b:${b}"><span><small>${x.dal.slice(0, 4)}</small><b>${esc(x.dove)}</b>${x.voto ? `<i>${"★".repeat(x.voto)}</i>` : x.paese ? `<i>${esc(x.paese)}</i>` : ""}</span></a>`; }).join("")}</div>` : ""}
    <div class="sezione"><h2>Da sogno</h2><button type="button" class="link-btn" id="vg-sogno">＋ Aggiungi</button></div>
    ${sogni.length ? `<div class="ct-griglia">${sogni.map((x) => cartolina(x)).join("")}</div>` : `<p class="small muted" style="margin:0 4px 14px">I posti che vuoi vedere prima o poi: quando prenoti, metti le date e diventa un viaggio vero.</p>`}`;
  $("#vg-sogno").onclick = () => modificaViaggio({ sogno: true });
  $("#vg-nuovo").onclick = () => modificaViaggio({});
}
function modificaViaggio(x) {
  const nuovo = !x.id;
  const v = foglio(`<h3>${nuovo ? (x.sogno ? "Un posto da sogno" : "Nuovo viaggio") : esc(x.dove)} ${xBtn}</h3><form id="fvg">
    <div class="riga"><label class="campo" style="flex:2"><span>Dove</span><input type="text" name="dove" value="${esc(x.dove || "")}" placeholder="Es. Lisbona" required autocomplete="off"></label><label class="campo"><span>Paese</span><input type="text" name="paese" value="${esc(x.paese || "")}" placeholder="Portogallo" autocomplete="off"></label></div>
    <div class="riga"><label class="campo"><span>Partenza</span><input type="date" name="dal" value="${esc(x.dal || "")}"></label><label class="campo"><span>Ritorno</span><input type="date" name="al" value="${esc(x.al || "")}"></label></div>
    <p class="small muted" style="margin:-4px 4px 10px">Senza date resta tra i sogni. Con le date future va nel Calendario${calAutomatico() ? " e sull'iPhone" : ""}; con date passate tra i viaggi fatti.</p>
    <label class="campo"><span>Note</span><textarea name="note" placeholder="Con chi, dove dormi, cosa vuoi vedere…">${esc(x.note || "")}</textarea></label>
    <button class="btn block">Salva</button>${nuovo ? "" : `<button type="button" class="btn danger block" id="vg-del" style="margin-top:8px">Elimina viaggio</button>`}</form>`);
  const f = $("#fvg", v);
  f.onsubmit = async (e) => {
    e.preventDefault(); if (!f.dove.value.trim()) return;
    const dal = f.dal.value || null, al = f.al.value && dal && f.al.value >= dal ? f.al.value : dal;
    const y = { valigia: [], ...x, id: x.id || nuovoId(), dove: f.dove.value.trim(), paese: f.paese.value.trim(), dal, al, note: f.note.value.trim() }; delete y.sogno;
    // date future: nel Calendario; senza date: fuori; un viaggio già fatto resta com'è
    const ev = dal && (al || dal) >= oggiIso() ? await collegaCalendario(y, { titolo: `Viaggio a ${y.dove}`, inizio: dal, fine: al, icona: "✈️", note: y.note }) : !dal ? await collegaCalendario(y, null) : null;
    const vi = await Rac.get("viaggi"); vi.viaggi = vi.viaggi || []; vi.viaggi = nuovo ? [...vi.viaggi, y] : vi.viaggi.map((z) => (z.id === x.id ? y : z));
    await Rac.set("viaggi", vi); v.chiudi(); toast("Salvato"); versoIphone([ev]);
    if (location.hash === "#/vita/viaggi/" + y.id) vistaViaggio(y.id); else location.hash = "#/vita/viaggi/" + y.id;
  };
  $("#vg-del", v) && ($("#vg-del", v).onclick = async () => {
    if (!(await conferma(`Eliminare ${x.dove}?`, "Elimina"))) return;
    if (statoVg(x) !== "fatto") await collegaCalendario(x, null);
    const vi = await Rac.get("viaggi"); vi.viaggi = (vi.viaggi || []).filter((z) => z.id !== x.id); await Rac.set("viaggi", vi); v.chiudi(); location.hash = "#/vita/viaggi";
  });
}
async function vistaViaggio(id) {
  const vi = await Rac.get("viaggi"), x = (vi.viaggi || []).find((y) => y.id === id);
  if (!x) { location.hash = "#/vita/viaggi"; return; }
  x.valigia = x.valigia || [];
  const st = statoVg(x), fatti = x.valigia.filter((y) => y.ok).length;
  app.innerHTML = `${testa(esc(x.dove), [x.paese, st === "sogno" ? "Da sogno" : dateVg(x)].filter(Boolean).map(esc).join(" · "), "#/vita/viaggi")}
    <div class="ct-hero">${cartolina(x, "grande")}<button type="button" class="ct-mod" id="vg-mod" aria-label="Modifica">${svg("matita")}</button></div>
    ${st === "fatto" ? `<div class="sezione"><h2>Com'è andata</h2></div>
      <div class="card vg-ricordo"><div class="stelle-input" id="vg-stelle">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-s="${n}" class="${n <= (x.voto || 0) ? "on" : ""}" aria-label="${n} stelle">★</button>`).join("")}</div>
        <textarea id="vg-ricordo" placeholder="Il posto più bello, dove avete mangiato, cosa rifaresti…">${esc(x.ricordo || "")}</textarea></div>` : ""}
    ${x.note ? `<div class="sezione"><h2>Note</h2></div><div class="card" style="white-space:pre-wrap">${esc(x.note)}</div>` : ""}
    ${st !== "fatto" ? `<div class="sezione"><h2>Valigia${x.valigia.length ? ` · ${fatti}/${x.valigia.length}` : ""}</h2>${x.valigia.length ? `<button type="button" class="link-btn" id="vg-reset">Svuota spunte</button>` : ""}</div>
    ${x.valigia.length ? `<div class="pe-barra" style="margin:0 4px 10px"><i style="width:${Math.round((fatti / x.valigia.length) * 100)}%"></i></div>` : ""}
    <form class="df-agg" id="vg-agg"><input type="text" id="vg-cosa" placeholder="Aggiungi alla valigia…" autocomplete="off" enterkeyhint="done"><button class="btn" aria-label="Aggiungi">${svg("piu")}</button></form>
    ${x.valigia.length ? `<div class="lista valigia">${x.valigia.map((y, i) => `<div class="voce df-voce ${y.ok ? "fatta" : ""}"><button type="button" class="df-spunta" data-ok="${i}" aria-pressed="${!!y.ok}">${svg("spunta")}</button><div class="corpo"><div class="tit">${esc(y.t)}</div></div><button type="button" class="mod-x" data-via="${i}" aria-label="Togli">✕</button></div>`).join("")}</div>`
      : `<button type="button" class="btn sec block" id="vg-base">Parti dalla lista base (${VALIGIA_BASE.length} cose)</button>`}` : ""}`;
  const salva = async (ridisegna = true) => { const v2 = await Rac.get("viaggi"); v2.viaggi = (v2.viaggi || []).map((z) => (z.id === x.id ? x : z)); await Rac.set("viaggi", v2); if (ridisegna) vistaViaggio(id); };
  $("#vg-mod").onclick = () => modificaViaggio(x);
  $("#vg-agg") && ($("#vg-agg").onsubmit = (e) => { e.preventDefault(); const t = $("#vg-cosa").value.trim(); if (!t) return; x.valigia.push({ t, ok: false }); salva().then(() => $("#vg-cosa")?.focus()); });
  $("#vg-base") && ($("#vg-base").onclick = () => { x.valigia = VALIGIA_BASE.map((t) => ({ t, ok: false })); salva(); });
  $("#vg-reset") && ($("#vg-reset").onclick = () => { x.valigia.forEach((y) => (y.ok = false)); salva(); });
  let tr; $("#vg-ricordo") && ($("#vg-ricordo").oninput = (e) => { clearTimeout(tr); tr = setTimeout(() => { x.ricordo = e.target.value; salva(false); }, 600); });
  $("#vg-stelle") && ($("#vg-stelle").onclick = (e) => { const b = e.target.closest("[data-s]"); if (!b) return; x.voto = x.voto === +b.dataset.s ? 0 : +b.dataset.s; $$("#vg-stelle button").forEach((s) => s.classList.toggle("on", +s.dataset.s <= x.voto)); salva(false); });
  app.onclick = (e) => {
    const o = e.target.closest("[data-ok]"); if (o) { const y = x.valigia[+o.dataset.ok]; y.ok = !y.ok; return salva(); }
    const d = e.target.closest("[data-via]"); if (d) { x.valigia.splice(+d.dataset.via, 1); return salva(); }
  };
}
