"use strict";
// Messbaum: Erfassung, Speicher, Export. Alle Eingaben bleiben auf diesem Gerät (IndexedDB).
const VERSION = "2.0";                          // muss zu VERSION in sw.js passen

const $ = id => document.getElementById(id);
const zahl = (v, n) => v.toLocaleString("de-DE", { minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: false });
const lies = text => {                          // "31,5" -> 31.5, leer -> null, Unsinn -> NaN
  const t = text.trim().replace(",", ".");
  return t === "" ? null : /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
};
function melde(id, text, fehler = false) { $(id).textContent = text; $(id).classList.toggle("fehler", fehler); }

// ---------- Speicher (gleicher Aufbau wie in Version test-1, damit alte Bäume erhalten bleiben) ----------
let db;
let baeume = [];                                // Kopie im Arbeitsspeicher
let letzterExport = 0;

function oeffneDb() {
  return new Promise((ok, fehler) => {
    const a = indexedDB.open("messbaum", 1);
    a.onupgradeneeded = () => {
      a.result.createObjectStore("baeume", { keyPath: "id", autoIncrement: true });
      a.result.createObjectStore("ablage");     // Kartenpaket und Einstellungen
    };
    a.onsuccess = () => ok(a.result);
    a.onerror = () => fehler(a.error);
  });
}
// Führt eine Aktion aus und meldet erst Erfolg, wenn sie wirklich gespeichert ist
function speicher(name, art, aktion) {
  return new Promise((ok, fehler) => {
    const t = db.transaction(name, art);
    const anfrage = aktion(t.objectStore(name));
    t.oncomplete = () => ok(anfrage.result);
    t.onerror = t.onabort = () => fehler(t.error);
  });
}

// ---------- Bereiche umschalten ----------
function zeige(ziel) {
  document.querySelectorAll(".ansicht").forEach(a => { a.hidden = a.id !== "a-" + ziel; });
  document.querySelectorAll("nav button").forEach(b => { if (b.dataset.ziel === ziel) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  if (ziel === "karte") karte.groesse(); else scrollTo(0, 0);
  if (ziel === "erfassen") zeigeOrt();
}
document.querySelectorAll("[data-ziel]").forEach(b => { b.onclick = () => zeige(b.dataset.ziel); });

// ---------- Karte und Auswahl ----------
let paket = null;
let auswahl = null;                             // { quelle: "spitze" | "karte", ost, nord, spitze, laserhoehe, paket }
let bearbeitet = null;                          // Baum, der gerade geändert wird
const karte = erzeugeKarte($("karte"), getippt);
const aufKarte = b => b.ort && paket && b.ort.paket === paket.name;

function waehle(ort) {
  auswahl = ort;
  karte.setzeAuswahl(ort && paket && ort.paket === paket.name ? ort : null);
}
function getippt(t) {
  const baum = t.art === "baum" ? baeume.find(b => b.id === t.id) :
    t.art === "spitze" ? baeume.find(b => aufKarte(b) && b.ort.spitze === t.spitze) : null;
  $("leiste").hidden = false;
  if (baum && !(bearbeitet && bearbeitet.id === baum.id)) {
    $("leisteText").textContent = `Baum Nr. ${baum.nr}, ${baum.baumart}, schon erfasst`;
    $("leisteKnopf").textContent = "Ändern";
    $("leisteKnopf").onclick = () => bearbeite(baum);
    return;
  }
  // Die Laserhöhe wird gespeichert, aber bewusst nicht angezeigt: Sie würde die Messung beeinflussen.
  waehle({ quelle: t.art === "spitze" ? "spitze" : "karte", ost: t.ost ?? baum.ort.ost, nord: t.nord ?? baum.ort.nord,
           spitze: t.spitze ?? null, laserhoehe: t.laserhoehe ?? null, paket: paket.name });
  $("leisteText").textContent = t.art === "spitze" ? `Baumspitze ${t.spitze}` : "Stelle ohne Baumspitze";
  $("leisteKnopf").textContent = bearbeitet ? "Übernehmen" : "Erfassen";
  $("leisteKnopf").onclick = () => { $("leiste").hidden = true; zeige("erfassen"); };
}
$("alles").onclick = () => karte.alles();
addEventListener("resize", () => { if (!$("a-karte").hidden) karte.groesse(); });

// ---------- Formular ----------
const frischesGps = () => standort && Date.now() - standort.zeit < 30000 ? standort : null;   // höchstens 30 s alt

function zeigeOrt() {
  const g = frischesGps() || (bearbeitet && bearbeitet.gps);
  $("ortText").textContent = auswahl ? (auswahl.quelle === "spitze" ? `Standort: Baumspitze ${auswahl.spitze}` : "Standort: auf der Karte gesetzt") :
    g ? `Standort: nur GPS, ±${Math.round(g.genau)} m` : "Noch kein Standort. Wähle den Baum auf der Karte.";
  $("ortText").classList.toggle("fehler", !auswahl && !g);
  const k = abstandZumKreis();
  $("kreisText").textContent = k ? `${zahl(k.abstand, 1)} m bis zur Kreismitte, ${k.drin ? "innerhalb" : "außerhalb"} des Kreises` : "";
  $("kreisText").classList.toggle("fehler", !!k && !k.drin);
}
function abstandZumKreis() {
  const k = paket && paket.kreise.find(k => String(k.nr) === $("kreis").value);
  if (!k || !auswahl || auswahl.paket !== paket.name) return null;
  const abstand = Math.hypot(auswahl.ost - k.ost, auswahl.nord - k.nord);
  return { abstand, drin: abstand <= k.radius };
}
$("kreis").onchange = zeigeOrt;

function durchmesserAusEingabe() {
  const d = lies($("dicke").value);
  return d === null || Number.isNaN(d) ? d : $("messart").value === "umfang" ? d / Math.PI : d;
}
function zeigeUmrechnung() {
  const umfang = $("messart").value === "umfang", d = durchmesserAusEingabe();
  $("dickeText").textContent = (umfang ? "Umfang" : "Durchmesser") + " in 1,3 m Höhe (cm)";
  $("umrechnung").textContent = umfang && d ? `Entspricht ${zahl(d, 1)} cm Durchmesser` : "";
}
$("messart").onchange = $("dicke").oninput = zeigeUmrechnung;

function leereFormular() {
  const kreis = $("kreis").value, messart = $("messart").value;       // bleiben für den nächsten Baum stehen
  $("formular").reset();
  $("kreis").value = kreis; $("messart").value = messart;
  bearbeitet = null; waehle(null); $("leiste").hidden = true;
  $("nr").value = Math.max(0, ...baeume.map(b => b.nr)) + 1;
  $("formTitel").textContent = "Baum erfassen"; $("speichern").textContent = "Baum speichern";
  zeigeUmrechnung(); zeigeOrt();
}
function fuelleKreise(zusatz) {                 // zusatz: Kreis eines alten Baums, der im Paket fehlt
  const wert = $("kreis").value, nummern = paket ? paket.kreise.map(k => String(k.nr)) : [];
  if (zusatz && !nummern.includes(zusatz)) nummern.push(zusatz);
  $("kreis").replaceChildren(new Option("kein Probekreis", ""), ...nummern.map(n => new Option("Kreis " + n, n)));
  $("kreis").value = nummern.includes(wert) ? wert : "";
}
function bearbeite(b) {
  leereFormular();
  bearbeitet = b;
  fuelleKreise(b.kreis);
  const feld = v => v === null || v === undefined ? "" : String(v).replace(".", ",");
  $("nr").value = b.nr; $("baumart").value = b.baumart; $("messart").value = b.messart; $("dicke").value = feld(b.messwert);
  $("hoehe").value = feld(b.hoehe); $("methode").value = b.methode || ""; $("notiz").value = b.notiz; $("kreis").value = b.kreis || "";
  waehle(b.ort || null);
  $("formTitel").textContent = `Baum Nr. ${b.nr} ändern`; $("speichern").textContent = "Änderung speichern";
  melde("formMeldung", ""); zeigeUmrechnung(); zeige("erfassen");
}
$("verwerfen").onclick = () => { leereFormular(); melde("formMeldung", ""); };

$("formular").onsubmit = async e => {
  e.preventDefault();
  zeigeOrt();
  const nr = lies($("nr").value), durchmesser = durchmesserAusEingabe(), hoehe = lies($("hoehe").value), methode = $("methode").value;
  const andere = baeume.filter(b => !bearbeitet || b.id !== bearbeitet.id);
  const doppelt = auswahl && auswahl.quelle === "spitze" && andere.find(b => b.ort && b.ort.paket === auswahl.paket && b.ort.spitze === auswahl.spitze);
  const fehler =
    !Number.isInteger(nr) || nr < 1 ? "Bitte eine ganze Nummer ab 1 eingeben." :
    andere.some(b => b.nr === nr) ? `Die Nummer ${nr} gibt es schon.` :
    doppelt ? `Diese Baumspitze gehört schon zu Baum Nr. ${doppelt.nr}.` :
    !$("baumart").value ? "Bitte die Baumart wählen." :
    !durchmesser ? "Bitte Durchmesser oder Umfang als Zahl eingeben." :
    durchmesser > 200 ? `${zahl(durchmesser, 0)} cm Durchmesser sind nicht möglich. Bitte prüfen.` :
    Number.isNaN(hoehe) ? "Die Höhe ist keine Zahl." :
    hoehe !== null && (hoehe > 60 || hoehe < 1.3) ? `${zahl(hoehe, 1)} m Höhe sind nicht möglich. Bitte prüfen.` :
    hoehe !== null && !methode ? "Bitte angeben, womit die Höhe bestimmt wurde." :
    hoehe === null && methode ? "Es fehlt die Höhe. Sonst bitte „nicht gemessen“ wählen." : "";
  if (fehler) return melde("formMeldung", fehler, true);
  melde("formMeldung", "");

  const gps = frischesGps() || (bearbeitet ? bearbeitet.gps : null), k = abstandZumKreis(), seltsam = [];
  if (durchmesser < 7 || durchmesser > 90) seltsam.push(`Durchmesser ${zahl(durchmesser, 1)} cm ist ungewöhnlich.`);
  if (hoehe !== null && (hoehe < 3 || hoehe > 45)) seltsam.push(`Höhe ${zahl(hoehe, 1)} m ist ungewöhnlich.`);
  if (hoehe !== null && hoehe * 100 / durchmesser > 150) seltsam.push("Der Baum wäre sehr dünn für seine Höhe.");
  if (k && !k.drin) seltsam.push(`Der Baum steht ${zahl(k.abstand, 1)} m von der Kreismitte, also außerhalb.`);
  if (!auswahl) seltsam.push(gps ? "Der Baum ist keiner Stelle auf der Karte zugeordnet." : "Der Baum hat keinen Standort.");
  if (seltsam.length && !confirm(seltsam.join("\n") + "\n\nTrotzdem speichern?")) return;

  const jetzt = Date.now();
  const baum = { nr, baumart: $("baumart").value, messart: $("messart").value, messwert: lies($("dicke").value), durchmesser, hoehe, methode,
                 kreis: $("kreis").value, notiz: $("notiz").value.trim(), ort: auswahl, gps,
                 erfasst: bearbeitet ? bearbeitet.erfasst : jetzt, geaendert: jetzt };
  if (bearbeitet) baum.id = bearbeitet.id;
  try {
    await speicher("baeume", "readwrite", s => s.put(baum));
  } catch (f) {
    return melde("formMeldung", "Nicht gespeichert: " + f.message, true);
  }
  await ladeBaeume();
  leereFormular();
  melde("formMeldung", `Baum Nr. ${nr} ist gespeichert.`);
  scrollTo(0, 0); $("formTitel").textContent = `Nr. ${nr} gespeichert. Nächster Baum`;
};

// ---------- Liste ----------
async function ladeBaeume() {
  baeume = await speicher("baeume", "readonly", s => s.getAll());
  const offen = baeume.filter(b => (b.geaendert || b.erfasst) > letzterExport).length;
  melde("offeneExporte", !baeume.length ? "" : offen ? `${offen} von ${baeume.length} noch nicht exportiert` : `Alle ${baeume.length} exportiert`, offen > 0);
  $("leer").hidden = baeume.length > 0;
  $("export").disabled = !baeume.length;
  $("liste").replaceChildren(...[...baeume].sort((a, b) => b.nr - a.nr).map(b => {
    const li = document.createElement("li"), text = document.createElement("div"), klein = document.createElement("div"), reihe = document.createElement("div");
    text.textContent = `Nr. ${b.nr}, ${b.baumart}, ${zahl(b.durchmesser, 1)} cm` + (b.hoehe === null ? ", Höhe offen" : `, ${zahl(b.hoehe, 1)} m`);
    klein.className = "leise";
    klein.textContent = [b.kreis && "Kreis " + b.kreis, b.ort ? (b.ort.quelle === "spitze" ? "Baumspitze " + b.ort.spitze : "Karte") : b.gps ? `GPS ±${Math.round(b.gps.genau)} m` : "ohne Standort",
      new Date(b.erfasst).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }), b.notiz].filter(Boolean).join(", ");
    const knopf = (t, klasse, tun) => { const k = document.createElement("button"); k.type = "button"; k.textContent = t; k.className = klasse; k.setAttribute("aria-label", `Baum ${b.nr}: ${t}`); k.onclick = tun; return k; };
    reihe.className = "reihe";
    reihe.append(knopf("Ändern", "", () => bearbeite(b)), knopf("Löschen", "weg", async () => {
      if (!confirm(`Baum Nr. ${b.nr} endgültig löschen?`)) return;
      await speicher("baeume", "readwrite", s => s.delete(b.id));
      await ladeBaeume();
      if (bearbeitet && bearbeitet.id === b.id) leereFormular();
    }));
    li.append(text, klein, reihe);
    return li;
  }));
  karte.setzeBaeume(baeume.filter(aufKarte).map(b => ({ id: b.id, nr: b.nr, ost: b.ort.ost, nord: b.ort.nord, spitze: b.ort.spitze })));
}

// ---------- Export ----------
function alsCsv() {
  const feld = w => { const t = String(w ?? ""); return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const z = (v, n) => v === null || v === undefined ? "" : zahl(v, n);
  const zeit = t => new Date(t).toLocaleString("sv-SE");
  const zeilen = [["nr", "probekreis", "baumart", "messart", "messwert_cm", "durchmesser_cm_berechnet", "hoehe_m", "hoehe_methode",
                   "ort_quelle", "ort_ost_utm32", "ort_nord_utm32", "baumspitze_nr", "laserhoehe_m", "kartenpaket",
                   "gps_breite", "gps_laenge", "gps_ost_utm32", "gps_nord_utm32", "gps_genauigkeit_m", "notiz", "erfasst", "geaendert"]];
  for (const b of [...baeume].sort((a, c) => a.nr - c.nr)) {
    const g = b.gps || {}, o = b.ort || {}, [ost, nord] = b.gps ? nachUtm32(g.breite, g.laenge) : [null, null];
    zeilen.push([b.nr, b.kreis, b.baumart, b.messart, z(b.messwert, 1), z(b.durchmesser, 1), z(b.hoehe, 1), b.methode,
                 o.quelle || (b.gps ? "gps" : ""), z(o.ost, 2), z(o.nord, 2), o.spitze, z(o.laserhoehe, 1), o.paket,
                 z(g.breite, 7), z(g.laenge, 7), z(ost, 1), z(nord, 1), z(g.genau, 1), b.notiz, zeit(b.erfasst), zeit(b.geaendert || b.erfasst)]);
  }
  return "\ufeff" + zeilen.map(r => r.map(feld).join(";")).join("\r\n") + "\r\n";   // \ufeff: Excel erkennt Umlaute
}
$("export").onclick = async () => {
  const jetzt = Date.now(), tag = new Date(jetzt).toLocaleString("sv-SE").replace(/[: ]/g, "-");
  const datei = new File([alsCsv()], `messbaeume-${tag}.csv`, { type: "text/csv" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [datei] })) {
      await navigator.share({ files: [datei] });
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(datei); a.download = datei.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
  } catch (f) {
    return melde("exportMeldung", f.name === "AbortError" ? "Export abgebrochen." : "Export fehlgeschlagen: " + f.message, true);
  }
  letzterExport = jetzt;
  await speicher("ablage", "readwrite", s => s.put(jetzt, "letzterExport"));
  await ladeBaeume();
  melde("exportMeldung", "Übergeben. Prüfe bitte, ob die Datei am Ziel angekommen ist.");
};

// ---------- GPS ----------
let standort = null, beobachter = null, folgen = false;
$("gps").onclick = () => {
  if (beobachter !== null) {
    navigator.geolocation.clearWatch(beobachter);
    beobachter = null; standort = null; karte.setzeGps(null);
    $("gps").setAttribute("aria-pressed", "false"); $("genau").textContent = "GPS ist aus"; $("utm").textContent = "unbekannt";
    return melde("gpsMeldung", "");
  }
  if (!navigator.geolocation) return melde("gpsMeldung", "Dieses Gerät bietet keinen Standort an.", true);
  $("gps").setAttribute("aria-pressed", "true"); folgen = true;
  melde("gpsMeldung", "Suche Standort …");
  beobachter = navigator.geolocation.watchPosition(p => {
    standort = { breite: p.coords.latitude, laenge: p.coords.longitude, genau: p.coords.accuracy, zeit: Date.now() };
    const [ost, nord] = nachUtm32(standort.breite, standort.laenge);
    $("genau").textContent = `±${Math.round(standort.genau)} m`;
    $("utm").textContent = `${zahl(ost, 0)} / ${zahl(nord, 0)}`;
    karte.setzeGps({ ost, nord, genau: standort.genau });
    let ausserhalb = 0;
    if (paket) {
      const [o0, n0, o1, n1] = paket.rahmen;
      ausserhalb = Math.hypot(Math.max(o0 - ost, 0, ost - o1), Math.max(n0 - nord, 0, nord - n1));
      if (folgen && !ausserhalb) karte.gehe(ost, nord);          // nur beim ersten Fund hinspringen
      folgen = false;
    }
    melde("gpsMeldung", ausserhalb ? `Du bist ${ausserhalb < 1000 ? Math.round(ausserhalb) + " m" : zahl(ausserhalb / 1000, 1) + " km"} außerhalb der Karte.` : `GPS ±${Math.round(standort.genau)} m`);
    if (!$("a-erfassen").hidden) zeigeOrt();
  }, f => {
    melde("gpsMeldung", f.code === 1 ? "Standort ist nicht erlaubt. Ändern unter Einstellungen, Datenschutz, Ortungsdienste." :
      "Noch kein Standort. Geh möglichst unter freien Himmel.", true);
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
};

// Breite/Länge (WGS84) nach UTM Zone 32N, Reihenentwicklung nach Krüger
function nachUtm32(breite, laenge) {
  const f = 1 / 298.257222101, n = f / (2 - f), rad = Math.PI / 180;
  const A = 6378137 / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64);
  const alpha = [n / 2 - 2 * n ** 2 / 3 + 5 * n ** 3 / 16, 13 * n ** 2 / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
  const e = 2 * Math.sqrt(n) / (1 + n), s = Math.sin(breite * rad), l = (laenge - 9) * rad;
  const t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
  let ost = eta, nord = xi;
  alpha.forEach((a, i) => {
    const k = 2 * (i + 1);
    ost += a * Math.cos(k * xi) * Math.sinh(k * eta);
    nord += a * Math.sin(k * xi) * Math.cosh(k * eta);
  });
  return [500000 + 0.9996 * A * ost, 0.9996 * A * nord];
}

// ---------- Kartenpaket ----------
let bildUrl = null;
async function nutzePaket(p) {
  if (!p) return;
  if (p.format !== 2) {                         // Paket aus Version test-1: nur ein Bild ohne Koordinaten
    $("leereKarteText").textContent = "Das alte Testpaket passt nicht mehr. Lade bitte das neue.";
    return melde("paketText", "Das alte Testpaket passt nicht mehr. Lade bitte das neue.", true);
  }
  const bild = new Image(), url = URL.createObjectURL(new Blob([p.bild], { type: "image/jpeg" }));
  bild.src = url;
  try { await bild.decode(); } catch { URL.revokeObjectURL(url); throw new Error("Das Bild im Paket lässt sich nicht anzeigen."); }
  if (bildUrl) URL.revokeObjectURL(bildUrl);
  bildUrl = url; paket = p;
  karte.setzePaket(p, bild);
  $("leereKarte").hidden = true;
  fuelleKreise();
  await ladeBaeume();
  leereFormular();
  melde("paketText", `${p.name}: ${p.spitzen.length} Baumspitzen, ${p.kreise.length} Probekreise, ${zahl(p.bild.byteLength / 1e6, 1)} MB. Liegt auf diesem Gerät.`);
  if (!$("a-karte").hidden) karte.groesse();
}
$("paket").onchange = async e => {
  const datei = e.target.files[0];
  if (!datei) return;
  melde("paketText", "Wird geladen …");
  try {
    const p = JSON.parse(await datei.text());
    if (p.typ !== "waldpaket" || !p.bild) throw new Error("Das ist kein Kartenpaket.");
    if (p.format !== 2) throw new Error("Dieses Paket gehört zu einer anderen App-Version.");
    p.bild = Uint8Array.from(atob(p.bild), c => c.charCodeAt(0)).buffer;
    await nutzePaket(p);                        // erst anzeigen, dann speichern: ein kaputtes Paket ersetzt kein gutes
    await speicher("ablage", "readwrite", s => s.put(p, "paket"));
  } catch (f) {
    melde("paketText", "Laden fehlgeschlagen: " + (f instanceof SyntaxError ? "Die Datei ist kein Kartenpaket." : f.message), true);
  }
  e.target.value = "";
};

// ---------- Offline-Betrieb und Updates ----------
async function richteOfflineEin() {
  if (!("serviceWorker" in navigator)) return melde("offline", "nicht möglich", true);
  try {
    const reg = await navigator.serviceWorker.register("sw.js");
    const pruefe = () => { $("neueVersion").hidden = !(reg.waiting && navigator.serviceWorker.controller); };
    reg.addEventListener("updatefound", () => reg.installing.addEventListener("statechange", pruefe));
    pruefe();
    let laedtNeu = false;
    $("aktualisieren").onclick = () => { laedtNeu = true; reg.waiting.postMessage("uebernehmen"); };
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (laedtNeu) location.reload(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
    await navigator.serviceWorker.ready;
    melde("offline", "bereit");
  } catch (f) {
    melde("offline", navigator.serviceWorker.controller ? "bereit" : "Fehler: " + f.message, !navigator.serviceWorker.controller);
  }
}

async function start() {
  $("version").textContent = VERSION;
  $("browserHinweis").hidden = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  richteOfflineEin();
  try {
    db = await oeffneDb();
    letzterExport = await speicher("ablage", "readonly", s => s.get("letzterExport")) || 0;
    fuelleKreise();
    await ladeBaeume();
    leereFormular();
  } catch (f) {
    $("leereKarteText").textContent = "Der Speicher lässt sich nicht öffnen: " + (f && f.message);
    return;
  }
  try { await nutzePaket(await speicher("ablage", "readonly", s => s.get("paket"))); }
  catch (f) { melde("paketText", f.message, true); $("leereKarteText").textContent = f.message; }
  const geschuetzt = navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false;
  $("speicher").textContent = geschuetzt ? "ja" : "nein, oft exportieren";
}
start();
