"use strict";
// Messbaum Mini-Test. Alle Eingaben bleiben im Speicher dieses Geräts (IndexedDB).
const VERSION = "test-1";                       // muss zu VERSION in sw.js passen

const $ = id => document.getElementById(id);
const zahl = (v, n) => v.toLocaleString("de-DE", { minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: false });
const lies = text => {                          // "31,5" -> 31.5, leer -> null, Unsinn -> NaN
  const t = text.trim().replace(",", ".");
  return t === "" ? null : /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
};
function melde(id, text, fehler = false) { $(id).textContent = text; $(id).classList.toggle("fehler", fehler); }

// ---------- Speicher ----------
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

// ---------- Bäume ----------
async function ladeBaeume() {
  baeume = await speicher("baeume", "readonly", s => s.getAll());
  const offen = baeume.filter(b => b.erfasst > letzterExport).length;
  $("offeneExporte").textContent = offen === 1 ? "1 Baum" : offen + " Bäume";
  $("leer").hidden = baeume.length > 0;
  $("export").disabled = !baeume.length;
  $("nr").value = Math.max(0, ...baeume.map(b => b.nr)) + 1;
  $("liste").replaceChildren(...[...baeume].reverse().map(b => {
    const li = document.createElement("li"), text = document.createElement("div"), weg = document.createElement("button");
    text.textContent = `Nr. ${b.nr}, ${b.baumart}, ${zahl(b.durchmesser, 1)} cm` +
      (b.hoehe === null ? "" : `, ${zahl(b.hoehe, 1)} m`) + (b.notiz ? `, ${b.notiz}` : "");
    const zeit = document.createElement("div");
    zeit.className = "leise";
    zeit.textContent = new Date(b.erfasst).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) +
      (b.gps ? `, GPS ±${Math.round(b.gps.genau)} m` : ", ohne GPS");
    text.append(zeit);
    weg.type = "button"; weg.textContent = "Löschen";
    weg.onclick = async () => {
      if (!confirm(`Baum Nr. ${b.nr} endgültig löschen?`)) return;
      await speicher("baeume", "readwrite", s => s.delete(b.id));
      await ladeBaeume();
    };
    li.append(text, weg);
    return li;
  }));
}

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

$("formular").onsubmit = async e => {
  e.preventDefault();
  const nr = lies($("nr").value), durchmesser = durchmesserAusEingabe(), hoehe = lies($("hoehe").value);
  const fehler =
    !Number.isInteger(nr) || nr < 1 ? "Bitte eine ganze Nummer ab 1 eingeben." :
    baeume.some(b => b.nr === nr) ? `Die Nummer ${nr} gibt es schon.` :
    !$("baumart").value ? "Bitte die Baumart wählen." :
    !durchmesser ? "Bitte Durchmesser oder Umfang als Zahl eingeben." :
    Number.isNaN(hoehe) ? "Die Höhe ist keine Zahl." : "";
  if (fehler) return melde("formMeldung", fehler, true);
  const seltsam = [];
  if (durchmesser < 7 || durchmesser > 100) seltsam.push(`Durchmesser ${zahl(durchmesser, 1)} cm`);
  if (hoehe !== null && (hoehe < 3 || hoehe > 50)) seltsam.push(`Höhe ${zahl(hoehe, 1)} m`);
  if (seltsam.length && !confirm(`Ungewöhnlich: ${seltsam.join(" und ")}. Trotzdem speichern?`)) return;
  const frisch = standort && Date.now() - standort.zeit < 30000;    // GPS höchstens 30 s alt
  try {
    await speicher("baeume", "readwrite", s => s.add({
      nr, baumart: $("baumart").value, messart: $("messart").value, messwert: lies($("dicke").value),
      durchmesser, hoehe, notiz: $("notiz").value.trim(), gps: frisch ? standort : null, erfasst: Date.now() }));
  } catch (f) {
    return melde("formMeldung", "Nicht gespeichert: " + f.message, true);
  }
  $("formular").reset(); zeigeUmrechnung();
  await ladeBaeume();
  melde("formMeldung", `Baum Nr. ${nr} ist gespeichert.`);
};

// ---------- Export ----------
function alsCsv() {
  const feld = w => { const t = String(w ?? ""); return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const z = (v, n) => v === null || v === undefined ? "" : zahl(v, n);
  const zeilen = [["nr", "baumart", "messart", "messwert_cm", "durchmesser_cm_berechnet", "hoehe_m", "gps_breite", "gps_laenge",
                   "gps_ost_utm32", "gps_nord_utm32", "gps_genauigkeit_m", "notiz", "erfasst"]];
  for (const b of baeume) {
    const g = b.gps || {}, [ost, nord] = b.gps ? nachUtm32(g.breite, g.laenge) : [null, null];
    zeilen.push([b.nr, b.baumart, b.messart, z(b.messwert, 1), z(b.durchmesser, 1), z(b.hoehe, 1), z(g.breite, 7), z(g.laenge, 7),
                 z(ost, 1), z(nord, 1), z(g.genau, 1), b.notiz, new Date(b.erfasst).toLocaleString("sv-SE")]);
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
let standort = null, beobachter = null;
$("gps").onclick = () => {
  if (beobachter !== null) {
    navigator.geolocation.clearWatch(beobachter);
    beobachter = null; standort = null; $("gpsWerte").hidden = true; $("gps").textContent = "GPS einschalten";
    return melde("gpsMeldung", "");
  }
  if (!navigator.geolocation) return melde("gpsMeldung", "Dieses Gerät bietet keinen Standort an.", true);
  $("gps").textContent = "GPS ausschalten";
  melde("gpsMeldung", "Suche Standort …");
  beobachter = navigator.geolocation.watchPosition(p => {
    standort = { breite: p.coords.latitude, laenge: p.coords.longitude, genau: p.coords.accuracy, zeit: Date.now() };
    const [ost, nord] = nachUtm32(standort.breite, standort.laenge);
    $("genau").textContent = `±${Math.round(standort.genau)} m`;
    $("wgs").textContent = `${zahl(standort.breite, 5)}, ${zahl(standort.laenge, 5)}`;
    $("utm").textContent = `${zahl(ost, 0)} / ${zahl(nord, 0)}`;
    $("gpsWerte").hidden = false; melde("gpsMeldung", "");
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
function zeigePaket(p) {
  if (!p) return;
  if (bildUrl) URL.revokeObjectURL(bildUrl);
  bildUrl = URL.createObjectURL(new Blob([p.bild], { type: "image/jpeg" }));
  $("bild").onerror = () => melde("paketText", "Das Bild im Paket lässt sich nicht anzeigen.", true);
  $("bild").src = bildUrl;
  melde("paketText", `${p.name}, ${zahl(p.bild.byteLength / 1e6, 1)} MB, liegt auf diesem Gerät.`);
  $("bildRahmen").hidden = $("zoom").hidden = false;
}
$("paket").onchange = async e => {
  const datei = e.target.files[0];
  if (!datei) return;
  melde("paketText", "Wird geladen …");
  try {
    const p = JSON.parse(await datei.text());
    if (p.typ !== "waldpaket" || !p.bild) throw new Error("Das ist kein Kartenpaket.");
    const bild = Uint8Array.from(atob(p.bild), c => c.charCodeAt(0)).buffer;
    const paket = { name: String(p.name), bild };
    await speicher("ablage", "readwrite", s => s.put(paket, "paket"));
    zeigePaket(paket);
  } catch (f) {
    melde("paketText", "Laden fehlgeschlagen: " + (f instanceof SyntaxError ? "Die Datei ist kein Kartenpaket." : f.message), true);
  }
  e.target.value = "";
};
$("zoom").onclick = () => { $("zoom").textContent = $("bild").classList.toggle("gross") ? "Verkleinern" : "Vergrößern"; };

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
  const alsApp = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  $("browserHinweis").hidden = alsApp;
  richteOfflineEin();
  try {
    db = await oeffneDb();
    letzterExport = await speicher("ablage", "readonly", s => s.get("letzterExport")) || 0;
    await ladeBaeume();
    zeigePaket(await speicher("ablage", "readonly", s => s.get("paket")));
  } catch (f) {
    melde("formMeldung", "Der Speicher lässt sich nicht öffnen: " + (f && f.message), true);
  }
  const geschuetzt = navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false;
  $("speicher").textContent = geschuetzt ? "ja" : "nein, oft exportieren";
}
start();
