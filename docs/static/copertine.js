/* LifeApp — copertine di film, serie e libri.
   Fonti pubbliche e gratuite, senza registrazione:
   - film e serie: Wikidata trova l'OPERA giusta (solo film/serie, con anno e regista), poi si prende
     la locandina della sua pagina Wikipedia; per le serie anche TVMaze.
   - libri: Open Library e Apple Books.
   Viene inviato solo il titolo (e l'autore per i libri). Si può disattivare in Altro. */
(function () {
  "use strict";
  const attesa = (ms) => new Promise((r) => setTimeout(r, ms));
  let fallite = 0;
  async function json(url, opz = {}) {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 9000);
    try { const r = await fetch(url, { ...opz, signal: ctrl.signal }); if (!r.ok) fallite++; return r.ok ? await r.json() : null; }
    catch (e) { fallite++; return null; } finally { clearTimeout(t); }
  }
  const UA = { headers: { "Api-User-Agent": "LifeApp/1.0 (app personale)" } };

  /* "Dune (2021)", "Dune 2021" → { titolo: "Dune", anno: 2021 } */
  function separaAnno(t) {
    const m = String(t).trim().match(/^(.*?)[\s,(\[-]*((?:19|20)\d\d)[)\]]?\s*$/);
    return m && m[1].trim() ? { titolo: m[1].trim(), anno: +m[2] } : { titolo: String(t).trim(), anno: null };
  }
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " e ").replace(/[^a-z0-9]+/g, " ").replace(/\b(the|il|lo|la|i|gli|le|l|un|una|a)\b/g, " ").replace(/\s+/g, " ").trim();

  /* classi Wikidata (P31) */
  const CLASSI = {
    film: ["Q11424", "Q24862", "Q202866", "Q506240", "Q226730", "Q29168811", "Q17517379", "Q24869", "Q93204", "Q20650540", "Q229390", "Q1054574", "Q112158242", "Q130232"],
    serie: ["Q5398426", "Q1259759", "Q581714", "Q526877", "Q63952888", "Q117467246", "Q21191270", "Q3464665", "Q15416", "Q7724161", "Q1366112", "Q24856"],
  };

  /* 1) cerca su Wikidata solo tra i film (o le serie): titoli in tutte le lingue, anche quello italiano */
  async function opereWikidata(tipo, titolo) {
    const filtro = "haswbstatement:" + CLASSI[tipo].map((c) => "P31=" + c).join("|");
    const ids = [];
    const pulito = titolo.replace(/["\\]/g, " ");
    for (const q of [`"${pulito}" ${filtro}`, `${pulito} ${filtro}`]) {
      const d = await json(`https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=12&srnamespace=0&format=json&origin=*`, UA);
      for (const s of d?.query?.search || []) if (!ids.includes(s.title)) ids.push(s.title);
      if (ids.length >= 6) break;
    }
    if (!ids.length) return [];
    const d = await json(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.slice(0, 40).join("|")}&props=claims|sitelinks|labels|aliases|descriptions&languages=it|en&format=json&origin=*`, UA);
    const ok = new Set(CLASSI[tipo]), out = [];
    ids.forEach((id, ordine) => {
      const e = d?.entities?.[id];
      if (!e?.claims) return;
      const classi = (e.claims.P31 || []).map((c) => c.mainsnak?.datavalue?.value?.id);
      if (!classi.some((c) => ok.has(c))) return;
      const date = [...(e.claims.P577 || []), ...(e.claims.P580 || [])].map((c) => c.mainsnak?.datavalue?.value?.time).filter(Boolean);
      const anno = date.length ? Math.min(...date.map((t) => +t.slice(1, 5))) : null;
      const nomi = [e.labels?.it?.value, e.labels?.en?.value, ...(e.aliases?.it || []).map((a) => a.value), ...(e.aliases?.en || []).map((a) => a.value)].filter(Boolean);
      const file = (e.claims.P3383 || e.claims.P18 || [])[0]?.mainsnak?.datavalue?.value || null;   // locandina libera su Commons, se c'è
      out.push({ id, ordine, anno, nomi, nome: e.labels?.it?.value || e.labels?.en?.value || titolo,
        descr: e.descriptions?.it?.value || e.descriptions?.en?.value || "",
        link: Object.keys(e.sitelinks || {}).length, en: e.sitelinks?.enwiki?.title, it: e.sitelinks?.itwiki?.title, file });
    });
    return out;
  }

  /* quanto un'opera corrisponde a quello che ho scritto: titolo esatto, anno, notorietà */
  function punteggio(o, titolo, anno) {
    const q = norm(titolo);
    let p = 0;
    const nomi = o.nomi.map(norm);
    if (nomi.includes(q)) p += 100;
    else if (nomi.some((n) => n.replace(/ \d+$/, "") === q || n.split(" ").slice(0, q.split(" ").length).join(" ") === q)) p += 40;
    if (anno && o.anno) p += o.anno === anno ? 80 : Math.abs(o.anno - anno) <= 1 ? 40 : -60;
    p += Math.min(40, o.link / 2);          // più edizioni di Wikipedia = opera più conosciuta
    p -= o.ordine * 0.5;
    return p;
  }

  /* 2) la locandina: immagine principale della pagina Wikipedia (inglese, poi italiana), poi Commons */
  async function locandine(opere) {
    const per = { en: opere.filter((o) => o.en), it: opere.filter((o) => o.it) };
    const img = {};
    for (const lingua of ["en", "it"]) {
      const l = per[lingua].filter((o) => !img[o.id]);
      if (!l.length) continue;
      const d = await json(`https://${lingua}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(l.map((o) => o[lingua]).join("|"))}&prop=pageimages&piprop=thumbnail&pithumbsize=500&pilicense=any&redirects=1&format=json&origin=*`, UA);
      const mappa = {};
      for (const r of [...(d?.query?.normalized || []), ...(d?.query?.redirects || [])]) mappa[r.to] = r.from;
      for (const p of Object.values(d?.query?.pages || {})) {
        if (!p.thumbnail) continue;
        let t = p.title; while (mappa[t]) t = mappa[t];
        const o = l.find((x) => x[lingua] === t || x[lingua] === p.title);
        // le locandine sono verticali: scarto loghi e fotogrammi orizzontali
        if (o && p.thumbnail.height >= p.thumbnail.width * 1.05) img[o.id] = p.thumbnail.source;
      }
    }
    for (const o of opere) if (!img[o.id] && o.file && /\.(jpe?g|png)$/i.test(o.file))
      img[o.id] = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(o.file)}?width=500`;
    return img;
  }

  async function tvmaze(titolo, anno) {
    const d = await json(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(titolo)}`);
    const q = norm(titolo);
    return (d || []).filter((r) => r.show?.image).map((r, i) => {
      const a = r.show.premiered ? +r.show.premiered.slice(0, 4) : null;
      let p = (norm(r.show.name) === q ? 100 : 0) + (r.score || 0) * 20 - i;
      if (anno && a) p += a === anno ? 80 : -60;
      return { url: r.show.image.original || r.show.image.medium, fonte: `${r.show.name}${a ? " · " + a : ""}`, punti: p };
    });
  }

  async function filmSerie(tipo, testo) {
    const { titolo, anno } = separaAnno(testo);
    const opere = await opereWikidata(tipo, titolo);
    opere.forEach((o) => (o.punti = punteggio(o, titolo, anno)));
    opere.sort((a, b) => b.punti - a.punti);
    const scelte = opere.slice(0, 8), img = await locandine(scelte);
    let out = scelte.filter((o) => img[o.id]).map((o) => ({ url: img[o.id], punti: o.punti,
      fonte: o.descr && (!o.anno || o.descr.includes(String(o.anno))) ? `${o.nome} — ${o.descr}` : `${o.nome}${o.anno ? " · " + o.anno : ""}${o.descr ? " — " + o.descr : ""}` }));
    if (tipo === "serie") out = [...out, ...await tvmaze(titolo, anno)].sort((a, b) => b.punti - a.punti);
    return out;
  }

  async function openLibrary(titolo, autore) {
    const d = await json(`https://openlibrary.org/search.json?title=${encodeURIComponent(titolo)}${autore ? "&author=" + encodeURIComponent(autore) : ""}&limit=6&fields=title,author_name,cover_i`);
    return (d?.docs || []).filter((x) => x.cover_i).map((x) => ({ url: `https://covers.openlibrary.org/b/id/${x.cover_i}-L.jpg`, fonte: `${x.title}${x.author_name ? " — " + x.author_name[0] : ""}` }));
  }
  async function appleLibri(titolo, autore) {
    const d = await json(`https://itunes.apple.com/search?country=it&media=ebook&limit=4&term=${encodeURIComponent(titolo + (autore ? " " + autore : ""))}`);
    return (d?.results || []).filter((x) => x.artworkUrl100).map((x) => ({ url: x.artworkUrl100.replace("100x100", "600x600"), fonte: `${x.trackName} — ${x.artistName || ""}` }));
  }

  /* Restituisce le copertine candidate, la migliore per prima (null = servizi non raggiungibili, riprovare) */
  async function cerca(tipo, titolo, autore) {
    fallite = 0;
    let out = [];
    if (tipo === "libro") out = [...await openLibrary(titolo, autore), ...await appleLibri(titolo, autore)];
    else out = await filmSerie(tipo, titolo);
    const visti = new Set();
    out = out.filter((x) => !visti.has(x.url) && visti.add(x.url));
    return !out.length && fallite ? null : out;
  }
  /* per la ricerca automatica: solo se il titolo corrisponde davvero (meglio nessuna copertina che una sbagliata) */
  async function migliore(tipo, titolo, autore) {
    const c = await cerca(tipo, titolo, autore);
    if (c == null) return null;
    if (tipo === "libro") return c[0] || false;
    if (c[0] && c[0].punti >= 100) return c[0];
    return fallite ? null : false;   // se una fonte non ha risposto riprovo più tardi
  }

  /* Rende piccola una foto scelta dall'utente (data URL JPEG ~300px) */
  function riduci(file, lato = 360) {
    return new Promise((res, rej) => {
      const img = new Image(), u = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, lato / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        res(c.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = rej; img.src = u;
    });
  }
  window.Copertine = { cerca, migliore, riduci, attesa, separaAnno };
})();
