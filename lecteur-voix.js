/* Campus Flex – Lecteur à voix haute des leçons
   Un bouton « Écouter » apparaît tout seul sur les pages de cours ; il lit la
   leçon ouverte phrase après phrase (les longs textes ne s'arrêtent plus).

   Placement : à la racine du dépôt, à côté de campus-menu.js et traducteur.js.
   Chargement : une seule fois, dans campus-menu.js (comme traducteur.js) :
     le script s'active alors tout seul sur les pages des dossiers de matières
     (maths, francais, anglais, pct, svt, histoire-geographie, philosophie,
     eps, espagnol, allemand). Sans campus-menu.js, une page peut l'appeler :
     <script src="../../lecteur-voix.js" defer></script>
   Réglages facultatifs (avant le script) :
     window.CF_LECTEUR_ZONE = "#ma-zone";   zone à lire (sinon main / article / page)
     window.CF_LECTEUR_LANGUE = "en";       voix de départ : fr, en, es ou de
     window.CF_LECTEUR = true | false;      forcer l'affichage / le désactiver

   Couleurs : reprend les variables du thème (--ink, --btn-bg, --paper, --line...),
   donc suit la couleur choisie par l'élève et le mode sombre. */
(function () {
  "use strict";
  if (window.__cfLecteur || window.CF_LECTEUR === false) { return; }
  var synth = window.speechSynthesis;
  if (!synth || !window.SpeechSynthesisUtterance) { return; }

  var MATIERES = /\/(maths|francais|anglais|pct|svt|histoire-geographie|philosophie|eps|espagnol|allemand)\/[^\/]+/i;
  var VOIX = {
    fr: { code: "fr", voix: "fr-FR", nom: "Français" },
    en: { code: "en", voix: "en-GB", nom: "Anglais" },
    es: { code: "es", voix: "es-ES", nom: "Espagnol" },
    de: { code: "de", voix: "de-DE", nom: "Allemand" }
  };
  var PAR_DOSSIER = { anglais: "en", espagnol: "es", allemand: "de" };
  var VITESSES = [{ r: 0.8, nom: "Lent" }, { r: 0.95, nom: "Normal" }, { r: 1.15, nom: "Rapide" }];
  var MORCEAU = 170;       // taille d'un morceau lu d'un seul souffle

  var m = window.location.pathname.match(MATIERES);
  if (!m && window.CF_LECTEUR !== true) { return; }
  var dossier = m ? m[1].toLowerCase() : "";
  var coursLangue = PAR_DOSSIER[dossier] ? VOIX[PAR_DOSSIER[dossier]] : null;   // anglais / espagnol / allemand
  var forcee = window.CF_LECTEUR_LANGUE ? String(window.CF_LECTEUR_LANGUE).toLowerCase() : "";
  var langue = VOIX[forcee] || VOIX.fr;
  window.__cfLecteur = true;

  /* ------------------------------------------------------------------ */
  /* LECTURE                                                             */
  /* ------------------------------------------------------------------ */
  var morceaux = [], i = 0, etat = "stop", jeton = 0, vitesse = 1;
  var garde = null, auto = true, relectures = 0, cacheVis = null;
  try { var v0 = parseInt(localStorage.getItem("cf_lect_vit"), 10); if (v0 >= 0 && v0 < VITESSES.length) { vitesse = v0; } } catch (e) {}

  var EXCLU = "script,style,noscript,nav,header,footer,button,select,textarea,input,svg,canvas,iframe,.cft,.cfl,annotation,annotation-xml,.katex-html,mjx-math";
  var BLOCS = "p,li,h1,h2,h3,h4,h5,h6,div,tr,td,th,blockquote,dt,dd,section,article,summary,figcaption";

  function zoneDeLecture() {
    var cand = [window.CF_LECTEUR_ZONE, "#contenu-lecon", "[data-lecon]", ".lecon", "main", "article"];
    for (var k = 0; k < cand.length; k++) {
      if (!cand[k]) { continue; }
      try { var z = document.querySelector(cand[k]); if (z) { return z; } } catch (e) {}
    }
    return document.body;
  }

  // Un élément est masqué s'il est caché, replié (hauteur nulle) ou dans un <details> fermé.
  // On vérifie chaque parent (résultat mémorisé) : une leçon non ouverte n'est jamais lue.
  function masque(a) {
    if (a.hidden) { return true; }
    var cs = window.getComputedStyle(a);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse" || cs.contentVisibility === "hidden") { return true; }
    if (a.matches && a.matches(".katex-mathml,mjx-assistive-mml")) { return false; }   // formules : texte prévu pour être lu
    if (cs.maxHeight === "0px") { return true; }
    if ((cs.overflowY !== "visible" || cs.overflowX !== "visible") && a.getBoundingClientRect().height < 2) { return true; }
    return false;
  }
  function visible(el) {
    var chaine = [], a = el, res = true;
    while (a && a.nodeType === 1) {
      if (cacheVis.has(a)) { res = cacheVis.get(a); break; }
      chaine.push(a);
      if (masque(a)) { res = false; break; }
      a = a.parentElement;
    }
    chaine.forEach(function (x) { cacheVis.set(x, res); });
    return res;
  }
  function dansDetailsFerme(p) {
    var d = p.closest("details");
    while (d) {
      if (!d.open) {
        var sm = d.querySelector(":scope > summary");
        if (!(sm && sm.contains(p))) { return true; }
      }
      d = d.parentElement ? d.parentElement.closest("details") : null;
    }
    return false;
  }

  // Texte de la zone, dans l'ordre, sans ce qui est masqué ou replié
  function texteVisible(racine) {
    cacheVis = new Map();
    var w = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT, null, false);
    var out = [], dernier = null, n;
    while ((n = w.nextNode())) {
      var t = n.nodeValue.replace(/\s+/g, " ");
      if (!t.trim()) { continue; }
      var p = n.parentElement;
      if (!p || p.closest(EXCLU) || !visible(p) || dansDetailsFerme(p)) { continue; }
      var ah = p.closest("[aria-hidden='true']");
      if (ah && ah.textContent.trim().length <= 3) { continue; }
      var b = p.closest(BLOCS);
      if (out.length && b !== dernier) { out.push("\n"); }
      dernier = b;
      out.push(t);
    }
    return out.join("").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{2,}/g, "\n").trim();
  }

  function texteDeLaLecon() {
    var z = zoneDeLecture();
    var t = texteVisible(z);
    if (t.length < 20 && z !== document.body) { t = texteVisible(document.body); }
    return t;
  }

  // Phrases courtes : une longue voix s'arrête d'elle-même sur Android
  function decouper(texte) {
    var res = [];
    texte.split(/\r?\n/).forEach(function (ligne) {
      ligne = ligne.trim();
      if (!ligne) { return; }
      var phrases = ligne.match(/[^.!?…;:]+[.!?…;:]*\s*/g) || [ligne], cur = "";
      phrases.forEach(function (ph) {
        if (cur && (cur + ph).length > MORCEAU) { res.push(cur.trim()); cur = ""; }
        if (ph.length > MORCEAU) {
          var t = "";
          ph.split(/(\s+)/).forEach(function (mot) {
            if (t && (t + mot).length > MORCEAU) { res.push(t.trim()); t = ""; }
            t += mot;
          });
          cur = t;
        } else { cur += ph; }
      });
      if (cur.trim()) { res.push(cur.trim()); }
    });
    return res.filter(Boolean);
  }

  function choisirVoix(code) {
    var liste = synth.getVoices ? synth.getVoices() : [];
    var court = code.slice(0, 2).toLowerCase(), proche = null;
    for (var k = 0; k < liste.length; k++) {
      var l = (liste[k].lang || "").replace("_", "-").toLowerCase();
      if (l === code.toLowerCase()) { return liste[k]; }
      if (!proche && l.indexOf(court) === 0) { proche = liste[k]; }
    }
    return proche;
  }

  function suivant(j) {
    if (j !== jeton || etat !== "lecture") { return; }
    if (i >= morceaux.length) {
      // Fin atteinte : si la leçon s'est allongée entre-temps (contenu chargé au défilement), on continue
      if (auto && relectures < 6) {
        relectures++;
        var plus = decouper(texteDeLaLecon()), deja = {}, communs = 0;
        morceaux.forEach(function (m) { deja[m] = true; });
        plus.forEach(function (m) { if (deja[m]) { communs++; } });
        var nouveaux = plus.filter(function (m) { return !deja[m]; });
        if (nouveaux.length && communs >= morceaux.length / 2) {      // même leçon, plus de contenu ouvert
          morceaux = morceaux.concat(nouveaux); majUI(); suivant(j); return;
        }
      }
      arreter();
      return;
    }
    var u = new SpeechSynthesisUtterance(morceaux[i]);
    u.lang = langue.voix;
    u.rate = VITESSES[vitesse].r;
    var vx = choisirVoix(langue.voix);
    if (vx) { u.voice = vx; }
    var st = { fait: false };
    function avancer() {
      if (st.fait || j !== jeton) { return; }
      st.fait = true; clearTimeout(garde);
      i++; majUI(); suivant(j);
    }
    u.onend = avancer;
    u.onerror = function (e) {
      if (st.fait || j !== jeton) { return; }
      var er = e && e.error;
      if (er === "canceled" || er === "interrupted") { return; }
      if (er === "language-unavailable" || er === "voice-unavailable" || er === "synthesis-unavailable" || er === "not-allowed") {
        arreter();
        info("La voix de cette langue n’est pas disponible sur ton appareil.");
        return;
      }
      avancer();
    };
    synth.speak(u);
    // Garde-fou : si le téléphone « oublie » de signaler la fin d'une phrase, on passe à la suivante
    clearTimeout(garde);
    garde = setTimeout(function () {
      if (st.fait || j !== jeton || etat !== "lecture") { return; }
      try { synth.cancel(); } catch (e) {}
      avancer();
    }, 6000 + morceaux[i].length * 150 / VITESSES[vitesse].r);
  }

  function relancer() {              // repart du morceau en cours (pause, vitesse, langue)
    jeton++;
    clearTimeout(garde);
    try { synth.cancel(); } catch (e) {}
    var j = jeton;
    setTimeout(function () { suivant(j); }, 60);
  }

  function demarrer(texte) {
    auto = texte === undefined;
    var t = auto ? texteDeLaLecon() : String(texte);
    morceaux = decouper(t);
    if (!morceaux.length) { info("Rien à lire ici : ouvre d’abord une leçon."); return; }
    i = 0; relectures = 0; etat = "lecture";
    majUI();
    relancer();
  }

  function pause() { if (etat !== "lecture") { return; } etat = "pause"; jeton++; clearTimeout(garde); try { synth.cancel(); } catch (e) {} majUI(); }
  function reprendre() { if (etat !== "pause") { return; } etat = "lecture"; majUI(); relancer(); }
  function arreter() {
    etat = "stop"; jeton++; i = 0; morceaux = [];
    clearTimeout(garde);
    try { synth.cancel(); } catch (e) {}
    majUI();
  }

  /* ------------------------------------------------------------------ */
  /* STYLE (variables du thème du site)                                  */
  /* ------------------------------------------------------------------ */
  var CSS = [
    ".cfl *{box-sizing:border-box}",
    ".cfl-fab{position:fixed;right:14px;bottom:calc(110px + env(safe-area-inset-bottom,0px));z-index:900;display:inline-flex;align-items:center;gap:8px;min-height:48px;padding:10px 18px;border:2px solid var(--ink,#2c3e8c);border-radius:999px;background:var(--card,#fff);color:var(--ink,#2c3e8c);font:inherit;font-weight:800;font-size:.95rem;line-height:1;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.18);-webkit-tap-highlight-color:transparent}",
    ".cfl-fab.on{background:var(--btn-bg,#2c3e8c);border-color:var(--btn-bg,#2c3e8c);color:var(--btn-fg,#fff)}",
    ".cfl-barre{position:fixed;right:14px;width:min(420px,calc(100vw - 28px));bottom:calc(170px + env(safe-area-inset-bottom,0px));z-index:900;display:none;flex-wrap:wrap;align-items:center;gap:8px;padding:12px;border:2px dashed var(--ink,#2c3e8c);border-radius:14px;background:var(--paper,#f1f3fb);color:var(--text,#1b2540);box-shadow:0 2px 8px rgba(0,0,0,.18)}",
    ".cfl-barre.ouvert{display:flex}",
    ".cfl-lab{flex:1 1 100%;margin:0;font-family:Caveat,\"Segoe Print\",\"Bradley Hand\",cursive;font-weight:600;font-size:1.5rem;line-height:1.1;color:var(--ink,#2c3e8c)}",
    ".cfl-sec{min-height:44px;padding:8px 14px;border:2px solid var(--line,#b9c1e3);border-radius:999px;background:transparent;color:var(--text,#1b2540);font:inherit;font-weight:700;font-size:.9rem;cursor:pointer;-webkit-tap-highlight-color:transparent}",
    ".cfl-sec[hidden]{display:none}",
    ".cfl-prog{margin-left:auto;font-size:.8rem;color:var(--muted,#666)}",
    ".cfl-info{flex:1 1 100%;margin:0;font-size:.9rem;font-weight:700;color:var(--text,#1b2540)}",
    ".cfl-info[hidden]{display:none}",
    ".cfl-fab:focus-visible,.cfl-sec:focus-visible{outline:3px solid var(--ink,#2c3e8c);outline-offset:2px}",
    "@media print{.cfl{display:none!important}}"
  ].join("\n");

  /* ------------------------------------------------------------------ */
  /* INTERFACE                                                           */
  /* ------------------------------------------------------------------ */
  function el(tag, cls, texte) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (texte != null) { e.textContent = texte; }
    return e;
  }

  var fab, fabIco, fabTxt, barre, lab, btnPause, btnVit, btnLang, prog, infoP, minuteurInfo = null;

  function info(texte) {
    if (!barre) { return; }
    infoP.textContent = texte;
    infoP.hidden = false;
    barre.classList.add("ouvert");
    [btnPause, btnVit, btnLang, prog].forEach(function (b) { if (b) { b.style.display = "none"; } });
    clearTimeout(minuteurInfo);
    minuteurInfo = setTimeout(function () { majUI(); }, 4000);
  }

  function majUI() {
    if (!barre) { return; }
    clearTimeout(minuteurInfo);
    infoP.hidden = true;
    [btnPause, btnVit, btnLang, prog].forEach(function (b) { if (b) { b.style.display = ""; } });
    var actif = etat !== "stop";
    fab.classList.toggle("on", actif);
    fabIco.textContent = actif ? "⏹" : "🔊";
    fabTxt.textContent = actif ? "Arrêter" : "Écouter";
    barre.classList.toggle("ouvert", actif);
    btnPause.textContent = etat === "pause" ? "▶ Reprendre" : "⏸ Pause";
    btnVit.textContent = VITESSES[vitesse].nom;
    if (btnLang) { btnLang.textContent = "Voix : " + langue.nom; }
    prog.textContent = actif && morceaux.length ? Math.min(i + 1, morceaux.length) + " / " + morceaux.length : "";
  }

  function construire() {
    if (document.getElementById("cf-lecteur")) { return; }
    var style = document.createElement("style");
    style.id = "cfl-style";
    style.textContent = CSS;
    document.head.appendChild(style);

    var racine = el("div", "cfl notranslate");
    racine.id = "cf-lecteur";
    racine.setAttribute("translate", "no");

    fab = el("button", "cfl-fab");
    fab.type = "button";
    fab.setAttribute("aria-label", "Écouter la leçon à voix haute");
    fabIco = el("span", "", "🔊");
    fabTxt = el("span", "", "Écouter");
    fab.appendChild(fabIco);
    fab.appendChild(fabTxt);

    barre = el("div", "cfl-barre");
    barre.setAttribute("role", "region");
    barre.setAttribute("aria-label", "Lecture à voix haute");
    lab = el("p", "cfl-lab", "Lecture de la leçon");
    btnPause = el("button", "cfl-sec", "⏸ Pause");
    btnPause.type = "button";
    btnVit = el("button", "cfl-sec", "");
    btnVit.type = "button";
    btnVit.setAttribute("aria-label", "Changer la vitesse de lecture");
    prog = el("span", "cfl-prog", "");
    infoP = el("p", "cfl-info");
    infoP.setAttribute("role", "status");
    infoP.setAttribute("aria-live", "polite");
    infoP.hidden = true;
    barre.appendChild(lab);
    barre.appendChild(btnPause);
    barre.appendChild(btnVit);
    if (coursLangue) {
      btnLang = el("button", "cfl-sec", "");
      btnLang.type = "button";
      btnLang.setAttribute("aria-label", "Changer la langue de la voix");
      barre.appendChild(btnLang);
    }
    barre.appendChild(prog);
    barre.appendChild(infoP);
    racine.appendChild(fab);
    racine.appendChild(barre);
    document.body.appendChild(racine);

    fab.addEventListener("click", function () { if (etat === "stop") { demarrer(); } else { arreter(); } });
    btnPause.addEventListener("click", function () { if (etat === "pause") { reprendre(); } else { pause(); } });
    btnVit.addEventListener("click", function () {
      vitesse = (vitesse + 1) % VITESSES.length;
      try { localStorage.setItem("cf_lect_vit", String(vitesse)); } catch (e) {}
      majUI();
      if (etat === "lecture") { relancer(); }
    });
    if (btnLang) {
      btnLang.addEventListener("click", function () {
        langue = langue === VOIX.fr ? coursLangue : VOIX.fr;
        majUI();
        if (etat === "lecture") { relancer(); }
      });
    }
    window.addEventListener("pagehide", function () { try { synth.cancel(); } catch (e) {} });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && etat !== "stop") { arreter(); } });
    majUI();
  }

  // Pour un bouton « Écouter » placé ailleurs : CFLecteur.lire("texte", "en")
  window.CFLecteur = {
    lire: function (texte, lang) {
      if (lang && VOIX[String(lang).slice(0, 2).toLowerCase()]) { langue = VOIX[String(lang).slice(0, 2).toLowerCase()]; }
      demarrer(texte === undefined ? undefined : String(texte));
    },
    pause: pause,
    reprendre: reprendre,
    arreter: arreter
  };

  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", construire); }
  else { construire(); }
})();
