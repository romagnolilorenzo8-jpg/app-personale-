"""Test: python -m pytest tests/   (dalla cartella principale)"""
import os
import sys
import tempfile
from datetime import date
from pathlib import Path

os.environ["SCRIGNO_DATA"] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from fastapi.testclient import TestClient  # noqa: E402

from app import app  # noqa: E402
from nlp_it import analizza  # noqa: E402

OGGI = date(2026, 11, 22)  # domenica


def test_esempio_dentista():
    r = analizza("il 16 dicembre avrò il controllo dal dentista dalle 10 alle 11", OGGI)
    assert (r.titolo, r.data, r.ora_inizio, r.ora_fine) == ("Controllo dal dentista", "2026-12-16", "10:00", "11:00")
    assert r.categoria == "salute"


def test_data_passata_va_al_prossimo_anno():
    assert analizza("il 16 novembre dentista", OGGI).data == "2027-11-16"


def test_espressioni_varie():
    r = analizza("domani alle 15:30 analisi del sangue presso Ospedale San Marco", OGGI)
    assert (r.data, r.ora_inizio, r.ora_fine, r.luogo) == ("2026-11-23", "15:30", "16:30", "Ospedale San Marco")
    r = analizza("tra 3 giorni dermatologo alle 4 del pomeriggio", OGGI)
    assert (r.data, r.ora_inizio) == ("2026-11-25", "16:00")
    r = analizza("16/12 revisione motorino dalle 8.30 alle 9", OGGI)
    assert (r.titolo, r.ora_inizio, r.ora_fine, r.categoria) == ("Revisione motorino", "08:30", "09:00", "veicoli")
    r = analizza("il 3 dicembre igiene dentale", OGGI)
    assert r.tutto_il_giorno and r.data == "2026-12-03"
    r = analizza("venerdì 5 dicembre visita cardiologica dalle 14 alle 15 e 30", OGGI)
    assert (r.data, r.ora_fine, r.titolo) == ("2026-12-05", "15:30", "Visita cardiologica")


def test_flusso_completo():
    c = TestClient(app)
    assert c.post("/api/configura", json={"password": "segreta1"}).status_code == 200
    tok = c.get("/api/impostazioni").json()["token_api"]
    # invio dal Comando Rapido
    anon = TestClient(app)
    assert anon.get("/api/cartelle").status_code == 401
    r = anon.post("/api/documenti", headers={"X-Token": tok}, files={"file": ("polizza.pdf", b"%PDF", "application/pdf")})
    assert r.status_code == 200
    assert len(c.get("/api/documenti?da_smistare=true").json()) == 1
    # cassaforte cifrata
    c.post("/api/cassaforte", json={"titolo": "Banca", "segreto": "1234"})
    assert c.get("/api/cassaforte").json()[0]["segreto"] == "1234"
    c.post("/api/impostazioni/password", json={"attuale": "segreta1", "nuova": "segreta2"})
    assert c.get("/api/cassaforte").json()[0]["segreto"] == "1234"
    # appuntamento e calendario
    ev = anon.post("/api/appuntamenti/rapido", headers={"X-Token": tok},
                   json={"testo": "il 16 dicembre dentista dalle 10 alle 11"}).json()
    assert ev["inizio_iphone"].endswith("10:00")
    cal = c.get("/api/impostazioni").json()["token_calendario"]
    ics = anon.get(f"/calendario/{cal}.ics").text
    assert "BEGIN:VEVENT" in ics and "Dentista" in ics
    # ora col fuso di Roma (l'anteprima dell'iPhone non deve mostrare GMT) e nessun avviso se non lo scelgo
    assert "T100000" in ics and "TZID=Europe/Rome" in ics and "VALARM" not in ics
    a = c.post("/api/appuntamenti", json={"titolo": "Revisione auto", "inizio": "2026-12-20T06:00", "fine": "2026-12-20T07:00", "avviso": 1440}).json()
    assert a["avviso"] == 1440
    uno = c.get(f"/api/appuntamenti/{a['id']}.ics").text
    assert "DTSTART;TZID=Europe/Rome:20261220T060000" in uno and uno.count("BEGIN:VALARM") == 1 and "TRIGGER:-PT1440M" in uno
    assert anon.get("/calendario/sbagliato.ics").status_code == 404
    # palestra: piu serie con pesi diversi nello stesso allenamento
    x = c.post("/api/diario", json={"tipo": "allenamento", "titolo": "Adductor machine", "data": "2026-11-20",
                                    "extra": {"set": [{"kg": 20, "reps": 12}, {"kg": 30, "reps": 10}, {"kg": 40, "reps": 8}]}}).json()
    assert x["extra"] == {"kg": 40, "reps": 8, "serie": 3, "set": [{"kg": 20, "reps": 12}, {"kg": 30, "reps": 10}, {"kg": 40, "reps": 8}]}
    assert c.post("/api/diario", json={"tipo": "allenamento", "titolo": "X", "extra": {"set": [{"kg": 20, "reps": 0}]}}).status_code == 400
    # carte fedelta: si salvano tutte insieme, i campi strani vengono puliti
    assert c.get("/api/carte").json() == []
    c.put("/api/carte", json=[{"id": "a1", "nome": "Coop", "negozio": "coop", "numero": " 2501234567890 ", "formato": "auto", "colore": "rosso", "foto": "http://x"},
                               {"nome": "Vuota", "numero": ""}])
    carte = c.get("/api/carte").json()
    assert len(carte) == 1 and carte[0]["numero"] == "2501234567890" and carte[0]["colore"] is None and carte[0]["foto"] is None and carte[0]["negozio"] == "coop"
    # pagamenti: cartella con le categorie e dati puliti
    cart = c.get("/api/cartelle").json()["cartelle"]
    radice = next(x for x in cart if x["nome"] == "Pagamenti" and x["padre"] is None)
    assert radice["tipo"] == "pagamenti" and {"Università", "Multe"} <= {x["nome"] for x in cart if x["padre"] == radice["id"]}
    c.put("/api/pagamenti", json=[{"id": "p1", "titolo": "2a rata tasse", "importo": "156.5", "scadenza": "2026-12-15", "codice": "302000000000000000", "pagato": False},
                                  {"titolo": "Multa", "importo": 42, "codice": "123", "scadenza": "ieri"}, {"titolo": ""}])
    pg = c.get("/api/pagamenti").json()
    assert len(pg) == 2 and pg[0]["importo"] == 156.5 and pg[0]["codice"] == "302000000000000000" and pg[1]["codice"] is None and pg[1]["scadenza"] is None
    # corsa: il passo medio lo calcola il server
    x = c.post("/api/diario", json={"tipo": "corsa", "titolo": "Corsa", "extra": {"km": 5, "secondi": 1680}}).json()
    assert x["extra"] == {"km": 5, "secondi": 1680, "passo": 336, "luogo": None}
    x = c.post("/api/diario", json={"tipo": "corsa", "titolo": "Corsa", "extra": {"km": 10, "secondi": 3480, "luogo": " Cus Camerino "}}).json()
    assert x["extra"]["luogo"] == "Cus Camerino"
    assert c.post("/api/diario", json={"tipo": "corsa", "titolo": "Corsa", "extra": {"km": 5}}).status_code == 400


def test_condivisione_testo_link_e_backup():
    import io
    import zipfile
    c = TestClient(app)
    c.post("/api/accedi", json={"password": "segreta2"})
    tok = c.get("/api/impostazioni").json()["token_api"]
    anon = TestClient(app)
    r = anon.post("/api/documenti", headers={"X-Token": tok}, data={"file": "https://www.agenziaentrate.gov.it"})
    assert r.status_code == 200
    r = anon.post("/api/documenti", headers={"X-Token": tok}, data={"file": "Codice cancello: 4512"})
    assert r.status_code == 200
    nomi = [d["nome"] for d in c.get("/api/documenti?da_smistare=true").json()]
    print(nomi)
    assert any(n.endswith(".url") for n in nomi) and any(n.endswith(".txt") for n in nomi)
    z = zipfile.ZipFile(io.BytesIO(c.get("/api/backup").content))
    assert "dati/scrigno.db" in z.namelist() and any(n.startswith("dati/file/") for n in z.namelist())
    assert TestClient(app).get("/api/backup").status_code == 401


def test_import_backup_iphone():
    """Importa nel server un backup creato dalla modalità iPhone (se il test e2e l'ha prodotto)."""
    import glob
    zips = glob.glob("/tmp/claude-0/**/backup-iphone.zip", recursive=True)
    if not zips:
        import pytest
        pytest.skip("backup di prova non disponibile")
    c = TestClient(app)
    c.post("/api/accedi", json={"password": "segreta2"})
    with open(zips[0], "rb") as f:
        dati = f.read()
    r = c.post("/api/importa", files={"file": ("b.zip", dati, "application/zip")}, data={"password": "sbagliata"})
    assert r.status_code == 401
    r = c.post("/api/importa", files={"file": ("b.zip", dati, "application/zip")}, data={"password": "segreta123"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["ok"] and j["documenti"] == 2 and j["password"] == 1 and j["appuntamenti"] >= 1
    # la scadenza del documento ha il suo appuntamento, collegato al documento giusto sul server
    docs = {d["id"]: d for d in c.get("/api/documenti").json()}
    scad = [a for a in c.get("/api/appuntamenti?tutti=true").json() if a.get("doc") in docs and docs[a["doc"]].get("scadenza")]
    assert scad and all(a["inizio"] == docs[a["doc"]]["scadenza"] and a["titolo"].startswith("Scadenza") for a in scad)
    assert any(v["titolo"] == "Poste" for v in c.get("/api/cassaforte").json())
    bolli = c.get("/api/documenti?raccolta=bollo").json()
    assert bolli and bolli[0]["scadenza"] == "2026-12-10"


def test_corse_note_diventano_luogo():
    """Le vecchie corse avevano il luogo scritto nelle note: all'avvio passa nel campo Luogo e le note restano vuote."""
    import app as A
    c = TestClient(app)
    assert c.post("/api/accedi", json={"password": "segreta2"}).status_code == 200
    ids = [c.post("/api/diario", json={"tipo": "corsa", "titolo": "Corsa", "commento": nota, "extra": {"km": 5, "secondi": 1700}}).json()["id"]
           for nota in ("Cus Camerino", "cus camerino", "")]
    with A.db() as con:
        con.execute("DELETE FROM impostazioni WHERE chiave='corse_luogo_v1'")
    A.init_db()
    corse = {x["id"]: x for x in c.get("/api/diario?tipo=corsa").json()}
    assert [corse[i]["extra"].get("luogo") for i in ids] == ["Cus Camerino", "Cus Camerino", None]
    assert all(corse[i]["commento"] == "" for i in ids)


def test_scadenze_nel_calendario_e_completati():
    """Un documento con scadenza crea l'appuntamento "Scadenza …" di tutto il giorno; si sposta, si toglie, si completa."""
    c = TestClient(app)
    assert c.post("/api/accedi", json={"password": "segreta2"}).status_code == 200
    r = c.post("/api/documenti", files={"file": ("bollo motorino 2027.pdf", b"%PDF", "application/pdf")}, data={"scadenza": "2027-03-10"}).json()
    did = r["ids"][0]
    legati = lambda: [a for a in c.get("/api/appuntamenti?tutti=true").json() if a.get("doc") == did]
    a = legati()
    assert len(a) == 1 and a[0]["titolo"] == "Scadenza bollo motorino 2027" and a[0]["tutto_il_giorno"] and a[0]["inizio"] == "2027-03-10" and a[0]["categoria"] == "scadenza"
    c.patch(f"/api/documenti/{did}", json={"scadenza": "2027-04-01"})
    assert [x["inizio"] for x in legati()] == ["2027-04-01"]
    x = legati()[0]
    c.put(f"/api/appuntamenti/{x['id']}", json={**x, "completato": True})
    assert legati()[0]["completato"] is True
    c.patch(f"/api/documenti/{did}", json={"togli_scadenza": True})
    assert legati() == []
    c.patch(f"/api/documenti/{did}", json={"scadenza": "2027-05-05"})
    assert len(legati()) == 1
    c.delete(f"/api/documenti/{did}")
    assert legati() == []


def test_biglietti_solo_nell_appuntamento():
    """Gli allegati di un appuntamento (es. biglietti) non finiscono tra i documenti e spariscono con l'appuntamento."""
    c = TestClient(app)
    assert c.post("/api/accedi", json={"password": "segreta2"}).status_code == 200
    a = c.post("/api/appuntamenti", json={"titolo": "Concerto", "inizio": "2027-06-20T21:00", "fine": "2027-06-20T23:30"}).json()
    prima = c.get("/api/cartelle").json()["da_smistare"]
    r = c.post("/api/documenti", files=[("file", ("biglietto concerto.pdf", b"%PDF", "application/pdf")),
                                        ("file", ("posto.jpg", b"\xff\xd8\xff", "image/jpeg"))],
               data={"appuntamento": str(a["id"]), "cartella": "1", "scadenza": "2027-06-20"}).json()
    ids = r["ids"]
    assert len(ids) == 2
    allegati = c.get(f"/api/documenti?app={a['id']}").json()
    assert [d["id"] for d in allegati] == ids and all(d["cartella"] is None for d in allegati)
    # non sono nei documenti, né in Da smistare, né nella ricerca, né nelle scadenze
    assert not {d["id"] for d in c.get("/api/documenti").json()} & set(ids)
    assert not c.get("/api/documenti?da_smistare=true&cerca=biglietto").json()
    assert not c.get("/api/documenti?cerca=concerto").json()
    assert c.get("/api/cartelle").json()["da_smistare"] == prima
    assert not [s for s in c.get("/api/scadenze").json() if s["id"] in ids]
    app_l = [x for x in c.get("/api/appuntamenti?tutti=true").json() if x["id"] == a["id"]]
    assert app_l[0]["allegati"] == 2 and not [x for x in c.get("/api/appuntamenti?tutti=true").json() if x.get("doc") in ids]
    assert c.get(f"/api/documenti/{ids[0]}/file").content == b"%PDF"
    # modificare l'appuntamento non tocca gli allegati
    c.put(f"/api/appuntamenti/{a['id']}", json={**app_l[0], "titolo": "Concerto Vasco"})
    assert len(c.get(f"/api/documenti?app={a['id']}").json()) == 2
    c.delete(f"/api/documenti/{ids[1]}")
    assert len(c.get(f"/api/documenti?app={a['id']}").json()) == 1
    # eliminando l'appuntamento se ne vanno anche i biglietti
    c.delete(f"/api/appuntamenti/{a['id']}")
    assert c.get(f"/api/documenti/{ids[0]}/file").status_code == 404
    # appuntamento inesistente
    assert c.post("/api/documenti", files={"file": ("x.pdf", b"%PDF", "application/pdf")}, data={"appuntamento": "999999"}).status_code == 404


def test_import_biglietti_iphone():
    """Un backup dell'iPhone con un biglietto allegato: sul server resta legato all'appuntamento giusto."""
    import io
    import json
    import uuid
    import zipfile
    c = TestClient(app)
    assert c.post("/api/accedi", json={"password": "segreta2"}).status_code == 200
    uid = f"{uuid.uuid4()}@scrigno"
    man = {"formato": "scrigno-backup", "versione": 1, "cartelle": [],
           "documenti": [{"id": 7, "nome": "biglietto treno.pdf", "mime": "application/pdf", "cartella": None, "app": 3,
                          "creato": "2026-12-01T10:00:00", "file": "file/7-biglietto.pdf"}],
           "appuntamenti": [{"id": 3, "uid": uid, "titolo": "Treno per Roma", "inizio": "2027-01-15T08:00", "fine": "2027-01-15T11:00"}],
           "diario": []}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("scrigno.json", json.dumps(man))
        z.writestr("file/7-biglietto.pdf", b"%PDF-treno")
    r = c.post("/api/importa", files={"file": ("b.zip", buf.getvalue(), "application/zip")})
    assert r.status_code == 200, r.text
    a = [x for x in c.get("/api/appuntamenti?tutti=true").json() if x["uid"] == uid][0]
    assert a["allegati"] == 1
    d = c.get(f"/api/documenti?app={a['id']}").json()[0]
    assert d["nome"] == "biglietto treno.pdf" and c.get(f"/api/documenti/{d['id']}/file").content == b"%PDF-treno"
    assert not c.get("/api/documenti?cerca=treno").json()


def test_misure_del_corpo():
    """Peso, girovita e massa grassa: basta una delle tre, valori fuori scala rifiutati."""
    c = TestClient(app)
    assert c.post("/api/accedi", json={"password": "segreta2"}).status_code == 200
    r = c.post("/api/diario", json={"tipo": "peso", "titolo": "Peso", "extra": {"peso": "79.4", "vita": 84, "grasso": 17.5}})
    assert r.status_code == 200
    r2 = c.post("/api/diario", json={"tipo": "peso", "titolo": "Peso", "extra": {"vita": 83}})
    assert r2.status_code == 200
    misure = {x["id"]: x["extra"] for x in c.get("/api/diario?tipo=peso").json()}
    assert misure[r.json()["id"]] == {"peso": 79.4, "vita": 84, "grasso": 17.5}
    assert misure[r2.json()["id"]] == {"vita": 83}
    assert c.post("/api/diario", json={"tipo": "peso", "titolo": "Peso", "extra": {}}).status_code == 400
    assert c.post("/api/diario", json={"tipo": "peso", "titolo": "Peso", "extra": {"grasso": 95}}).status_code == 400


def test_esami_a_parti_e_da_fare():
    """Moduli divisi in parti, voto 0 = ancora da fare, voto del modulo calcolato dalle parti."""
    c = TestClient(app)
    assert c.post("/api/accedi", json={"password": "segreta2"}).status_code == 200
    r = c.post("/api/diario", json={"tipo": "esame", "titolo": "Fisica", "extra": {"moduli": [
        {"nome": "Meccanica", "cfu": 6, "voto": 27},
        {"nome": "Elettromagnetismo", "parti": [{"cfu": 2, "voto": 30, "lode": True}, {"cfu": 2, "voto": 0}, {"cfu": 2}]}]}})
    assert r.status_code == 200
    e = r.json()["extra"]
    # esame da fare con ora, aula e appuntamento collegato: i campi restano
    x = c.post("/api/diario", json={"tipo": "esame", "titolo": "Analisi 2", "data": "2027-01-20",
                                    "extra": {"voto": 0, "cfu": 9, "ora": "09:30", "aula": "Aula 3", "app": 7}}).json()["extra"]
    assert x["ora"] == "09:30" and x["aula"] == "Aula 3" and x["app"] == 7 and x["voto"] is None
    y = c.post("/api/diario", json={"tipo": "esame", "titolo": "Chimica", "extra": {"moduli": [
        {"nome": "M1", "cfu": 6, "data": "2027-01-10", "ora": "09:00", "app": 3},
        {"nome": "M2", "parti": [{"cfu": 2, "data": "2027-02-01", "ora": "14:30", "app": 4}, {"cfu": 4}]}]}}).json()["extra"]
    assert y["moduli"][0]["ora"] == "09:00" and y["moduli"][0]["app"] == 3
    assert y["moduli"][1]["parti"][0]["ora"] == "14:30" and y["moduli"][1]["parti"][0]["app"] == 4
    # serie in corso: stagione, puntata e minuto
    z = c.post("/api/diario", json={"tipo": "serie", "titolo": "Dark", "stato": "in corso", "extra": {"punto": {"stagione": 2, "episodio": 5, "minuto": 23, "x": 1}}}).json()["extra"]
    assert z["punto"] == {"stagione": 2, "episodio": 5, "minuto": 23}
    # raccolte di "La tua vita": un oggetto JSON ciascuna
    assert c.get("/api/raccolte/spese").json() == {}
    d = {"voci": [{"id": "a", "data": "2026-12-18", "importo": 12.5, "cat": "auto"}], "budget": 600}
    assert c.put("/api/raccolte/spese", json=d).status_code == 200
    assert c.get("/api/raccolte/spese").json() == d
    assert c.get("/api/raccolte/segreti").status_code == 404
    assert c.put("/api/raccolte/auto", json=[1, 2]).status_code == 400
    assert e["cfu"] == 12 and e["moduli"][1]["cfu"] == 6 and e["moduli"][1]["voto"] is None
    assert [q["voto"] for q in e["moduli"][1]["parti"]] == [30, None, None]
    m = e["moduli"]
    m[1]["parti"][1]["voto"], m[1]["parti"][2]["voto"] = 24, 27
    r2 = c.put(f"/api/diario/{r.json()['id']}", json={**r.json(), "extra": {"moduli": m}})
    assert r2.status_code == 200 and r2.json()["extra"]["moduli"][1]["voto"] == 27
    da_fare = c.post("/api/diario", json={"tipo": "esame", "titolo": "Chimica", "extra": {"voto": 0, "cfu": 9}})
    assert da_fare.status_code == 200 and da_fare.json()["extra"] == {"voto": None, "lode": False, "cfu": 9}
    assert c.post("/api/diario", json={"tipo": "esame", "titolo": "Inglese", "extra": {"esito": "da fare", "cfu": 3}}).status_code == 200
    assert c.post("/api/diario", json={"tipo": "esame", "titolo": "X", "extra": {"voto": 12}}).status_code == 400

    # le cose da fare stanno nel diario: si aggiungono e si spuntano
    r = c.post("/api/diario", json={"tipo": "dafare", "titolo": "Imparare lo spagnolo", "data": "2027-03-31"})
    assert r.status_code == 200
    assert c.put(f"/api/diario/{r.json()['id']}", json={**r.json(), "stato": "fatto"}).status_code == 200
    assert [y["stato"] for y in c.get("/api/diario?tipo=dafare").json()] == ["fatto"]

