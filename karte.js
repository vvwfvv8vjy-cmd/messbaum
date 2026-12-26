"use strict";
// Offline-Karte auf einem Canvas. Alle Orte in Metern (Ost, Nord).
// beiTipp bekommt { art: "spitze" | "baum" | "punkt", ... }.
function erzeugeKarte(canvas, beiTipp) {
  const stift = canvas.getContext("2d");
  const NAH = 4;                                  // ab 4 Pixel je Meter lassen sich Bäume antippen
  let breite = 0, hoehe = 0, dichte = 1, geplant = false;
  let mitteO = 0, mitteN = 0, massstab = 1;       // Kartenmitte und Pixel je Meter
  let paket = null, bild = null, baeume = [], gps = null, auswahl = null;

  const X = o => breite / 2 + (o - mitteO) * massstab;
  const Y = n => hoehe / 2 - (n - mitteN) * massstab;
  const ort = (x, y) => [mitteO + (x - breite / 2) / massstab, mitteN - (y - hoehe / 2) / massstab];

  function ganz() {                               // Maßstab, bei dem alles sichtbar ist
    const [o0, n0, o1, n1] = paket.rahmen;
    return Math.min(breite / (o1 - o0), hoehe / (n1 - n0));
  }
  function begrenze() {
    if (!paket || !breite) return;
    const [o0, n0, o1, n1] = paket.rahmen;
    massstab = Math.min(Math.max(massstab, ganz() * 0.8), 60);
    mitteO = Math.min(Math.max(mitteO, o0), o1);
    mitteN = Math.min(Math.max(mitteN, n0), n1);
  }
  function plane() {
    if (geplant) return;
    geplant = true;
    requestAnimationFrame(() => { geplant = false; male(); });
  }

  function kreis(x, y, r, fuellung, rand, dicke) {
    stift.beginPath(); stift.arc(x, y, r, 0, 2 * Math.PI);
    if (fuellung) { stift.fillStyle = fuellung; stift.fill(); }
    if (rand) { stift.strokeStyle = rand; stift.lineWidth = dicke; stift.stroke(); }
  }
  function doppelt(rand, dicke) {                 // Linie mit weißem Saum, auf jedem Luftbild lesbar
    stift.strokeStyle = "#fff"; stift.lineWidth = dicke + 3; stift.stroke();
    stift.strokeStyle = rand; stift.lineWidth = dicke; stift.stroke();
  }
  function schrift(text, x, y) {
    stift.font = "600 15px -apple-system, 'Segoe UI', sans-serif"; stift.textAlign = "center"; stift.lineJoin = "round";
    stift.strokeStyle = "#fff"; stift.lineWidth = 4; stift.strokeText(text, x, y);
    stift.fillStyle = "#18231d"; stift.fillText(text, x, y);
  }

  function male() {
    if (!breite) return;
    stift.setTransform(dichte, 0, 0, dichte, 0, 0);
    stift.fillStyle = "#d9dccf"; stift.fillRect(0, 0, breite, hoehe);
    if (!paket) return;
    const [o0, n0, o1, n1] = paket.rahmen;
    if (bild) {                                   // nur den sichtbaren Ausschnitt zeichnen
      const [lo, ln] = ort(0, 0), [ro, rn] = ort(breite, hoehe);
      const a = Math.max(lo, o0), b = Math.min(ro, o1), c = Math.min(ln, n1), d = Math.max(rn, n0);
      const px = bild.naturalWidth / (o1 - o0), py = bild.naturalHeight / (n1 - n0);
      if (b > a && c > d) stift.drawImage(bild, (a - o0) * px, (n1 - c) * py, (b - a) * px, (c - d) * py, X(a), Y(c), (b - a) * massstab, (c - d) * massstab);
    }
    for (const g of paket.grenzen) {
      stift.beginPath();
      g.punkte.forEach(([o, n], i) => stift[i ? "lineTo" : "moveTo"](X(o), Y(n)));
      stift.closePath(); stift.lineJoin = "round"; doppelt("#7a1fa2", 2.5);
    }
    for (const k of paket.kreise) {
      stift.beginPath(); stift.arc(X(k.ost), Y(k.nord), k.radius * massstab, 0, 2 * Math.PI); doppelt("#18231d", 2);
      schrift("Kreis " + k.nr, X(k.ost), Y(k.nord) - k.radius * massstab - 8);
    }
    const erfasst = new Set(baeume.map(b => b.spitze));
    const r = massstab < NAH ? 2 : Math.min(7, massstab * 0.9);
    for (const [nr, o, n] of paket.spitzen) {
      const x = X(o), y = Y(n);
      if (x < -9 || y < -9 || x > breite + 9 || y > hoehe + 9 || erfasst.has(nr)) continue;
      kreis(x, y, r, "#f6a13a", massstab < NAH ? null : "#18231d", 1.5);
    }
    for (const b of baeume) {
      kreis(X(b.ost), Y(b.nord), Math.max(r, 5) + 2, "#17573b", "#fff", 2);
      if (massstab >= NAH) schrift(String(b.nr), X(b.ost), Y(b.nord) - r - 8);
    }
    if (auswahl) { stift.beginPath(); stift.arc(X(auswahl.ost), Y(auswahl.nord), Math.max(r, 5) + 8, 0, 2 * Math.PI); doppelt("#c2185b", 3.5); }
    if (gps) {
      kreis(X(gps.ost), Y(gps.nord), Math.max(gps.genau * massstab, 8), "rgba(25,103,210,.18)", "#1967d2", 1.5);
      kreis(X(gps.ost), Y(gps.nord), 7, "#1967d2", "#fff", 2.5);
    }
    // Maßstabsleiste
    const meter = [1, 2, 5, 10, 20, 50, 100, 200, 500].find(m => m * massstab >= 60) || 1000;
    stift.beginPath(); stift.moveTo(14, hoehe - 16); stift.lineTo(14 + meter * massstab, hoehe - 16); doppelt("#18231d", 3);
    schrift(meter + " m", 14 + meter * massstab / 2, hoehe - 24);
  }

  // ---------- Finger: ein Finger schiebt, zwei zoomen, kurzer Tipp wählt ----------
  const finger = new Map();
  let bewegt = false;
  const stelle = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function zoome(faktor, x, y) {
    const [o, n] = ort(x, y);
    massstab *= faktor; begrenze();
    mitteO = o - (x - breite / 2) / massstab; mitteN = n + (y - hoehe / 2) / massstab;
    begrenze(); plane();
  }
  canvas.addEventListener("pointerdown", e => {
    if (!finger.size) bewegt = false;
    finger.set(e.pointerId, { jetzt: stelle(e), start: stelle(e) });
    if (finger.size > 1) bewegt = true;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* Zeiger schon weg */ }
  });
  canvas.addEventListener("pointermove", e => {
    const f = finger.get(e.pointerId);
    if (!f || !paket) return;
    const [x, y] = stelle(e), [ax, ay] = f.jetzt;
    if (!bewegt && Math.hypot(x - f.start[0], y - f.start[1]) < 8) return;
    bewegt = true;
    if (finger.size === 1) {
      mitteO -= (x - ax) / massstab; mitteN += (y - ay) / massstab; begrenze(); plane();
    } else {
      const [bx, by] = [...finger].find(([id]) => id !== e.pointerId)[1].jetzt;
      const vorher = Math.hypot(ax - bx, ay - by), nachher = Math.hypot(x - bx, y - by);
      mitteO -= (x - ax) / 2 / massstab; mitteN += (y - ay) / 2 / massstab;
      if (vorher > 10) zoome(nachher / vorher, (x + bx) / 2, (y + by) / 2);
    }
    f.jetzt = [x, y];
  });
  const hoch = e => {
    const f = finger.get(e.pointerId);
    finger.delete(e.pointerId);
    if (f && e.type === "pointerup" && !finger.size && !bewegt && paket) tippe(...f.start);
  };
  canvas.addEventListener("pointerup", hoch);
  canvas.addEventListener("pointercancel", hoch);
  canvas.addEventListener("wheel", e => { e.preventDefault(); if (paket) zoome(Math.exp(-e.deltaY / 300), ...stelle(e)); }, { passive: false });

  function tippe(x, y) {
    if (massstab < NAH) return zoome(8 / massstab, x, y);      // zu klein zum Treffen: erst heranzoomen
    let beste = null, abstand = 20;                             // höchstens 20 Pixel daneben
    const pruefe = (o, n, ergebnis) => {
      const d = Math.hypot(X(o) - x, Y(n) - y);
      if (d < abstand) { abstand = d; beste = ergebnis; }
    };
    paket.spitzen.forEach(([nr, o, n, h]) => pruefe(o, n, { art: "spitze", spitze: nr, ost: o, nord: n, laserhoehe: h }));
    baeume.filter(b => b.spitze === null).forEach(b => pruefe(b.ost, b.nord, { art: "baum", id: b.id }));
    if (beste) return beiTipp(beste);
    const [o, n] = ort(x, y), [o0, n0, o1, n1] = paket.rahmen;
    if (o > o0 && o < o1 && n > n0 && n < n1) beiTipp({ art: "punkt", ost: o, nord: n });
  }

  return {
    setzePaket(p, neuesBild) { paket = p; bild = neuesBild; [mitteO, mitteN] = [(p.rahmen[0] + p.rahmen[2]) / 2, (p.rahmen[1] + p.rahmen[3]) / 2]; massstab = 0; begrenze(); plane(); },
    setzeBaeume(b) { baeume = b; plane(); },             // [{ id, nr, ost, nord, spitze }]
    setzeGps(g) { gps = g; plane(); },                   // { ost, nord, genau } oder null
    setzeAuswahl(a) { auswahl = a; plane(); },
    gehe(o, n) { mitteO = o; mitteN = n; massstab = Math.max(massstab, 8); begrenze(); plane(); },
    alles() { if (paket) { massstab = 0; [mitteO, mitteN] = [(paket.rahmen[0] + paket.rahmen[2]) / 2, (paket.rahmen[1] + paket.rahmen[3]) / 2]; begrenze(); plane(); } },
    groesse() {
      const r = canvas.getBoundingClientRect();
      if (!r.width) return;
      breite = r.width; hoehe = r.height; dichte = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(breite * dichte); canvas.height = Math.round(hoehe * dichte);
      begrenze(); male();
    },
    pixel: (o, n) => [X(o), Y(n)],                       // für Tests
    massstab: () => massstab,
  };
}
