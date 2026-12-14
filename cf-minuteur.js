/* Campus Flex — minuteur avec alertes (10, 5, 1 minute) */
(function () {
  var CF = window.CFMinuteur = {};
  var courant = null;

  var CSS = ".cf-min{position:fixed;top:0;left:0;right:0;z-index:9000;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;color:#fff;background:#1e8449;font-weight:800;box-shadow:0 2px 8px rgba(0,0,0,.3);transition:background .4s}" +
    ".cf-min.orange{background:#d35400}.cf-min.rouge{background:#c0392b}.cf-min.rouge .cf-min-temps{animation:cfpulse 1s infinite}" +
    ".cf-min-temps{font-size:1.5rem;font-variant-numeric:tabular-nums;letter-spacing:1px}.cf-min-texte{font-size:.95rem;text-align:right}" +
    ".cf-min-alerte{position:fixed;left:12px;right:12px;top:70px;z-index:9001;padding:16px;border-radius:10px;background:#fff;color:#c0392b;border:3px solid #c0392b;font-size:1.2rem;font-weight:800;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.35)}" +
    "@keyframes cfpulse{50%{opacity:.45}}";

  function css() {
    if (document.getElementById("cf-min-css")) return;
    var s = document.createElement("style"); s.id = "cf-min-css"; s.textContent = CSS; document.head.appendChild(s);
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function clef(c) { return "cf_min_" + c; }

  CF.enCours = function (cle) {
    try { return parseInt(localStorage.getItem(clef(cle)), 10) > Date.now(); } catch (e) { return false; }
  };

  CF.effacer = function (cle) { try { localStorage.removeItem(clef(cle)); } catch (e) {} };
  CF.arreter = function () { if (courant) courant.arreter(); };

  CF.demarrer = function (o) {
    css();
    if (courant) courant.arreter();
    var total = o.secondes, alertes = o.alertes || [10, 5, 1], fin = Date.now() + total * 1000;
    if (o.cle) {
      try {
        var s = parseInt(localStorage.getItem(clef(o.cle)), 10);
        if (s > Date.now() || (s && o.strict)) fin = s; else localStorage.setItem(clef(o.cle), String(fin));
      } catch (e) {}
    }
    var declenchees = {};
    var reste0 = Math.round((fin - Date.now()) / 1000);
    alertes.forEach(function (m) { if (m * 60 >= reste0) declenchees[m] = true; });

    var ctx = null;
    try { var AC = window.AudioContext || window.webkitAudioContext; if (AC) ctx = new AC(); } catch (e) {}
    var reveil = function () { if (ctx && ctx.state === "suspended") ctx.resume(); };
    document.addEventListener("pointerdown", reveil);
    function bip(n) {
      try {
        if (!ctx) return;
        for (var i = 0; i < n; i++) {
          var osc = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.35;
          osc.frequency.value = 880; g.gain.value = 0.25;
          osc.connect(g); g.connect(ctx.destination); osc.start(t); osc.stop(t + 0.2);
        }
      } catch (e) {}
      try { if (navigator.vibrate) navigator.vibrate([250, 120, 250]); } catch (e) {}
    }

    var barre = document.createElement("div");
    barre.className = "cf-min"; barre.setAttribute("role", "timer");
    barre.innerHTML = "<span class='cf-min-temps'></span><span class='cf-min-texte'></span>";
    document.body.appendChild(barre);
    document.body.style.paddingTop = barre.offsetHeight + "px";
    document.documentElement.style.setProperty("--cf-min-h", barre.offsetHeight + "px");
    var elT = barre.querySelector(".cf-min-temps"), elX = barre.querySelector(".cf-min-texte");
    var banniere = null, finie = false;

    function dire(msg, n) {
      if (banniere) banniere.remove();
      banniere = document.createElement("div");
      banniere.className = "cf-min-alerte"; banniere.setAttribute("role", "alert"); banniere.textContent = msg;
      document.body.appendChild(banniere);
      bip(n);
      var b = banniere; setTimeout(function () { if (b.parentNode) b.remove(); }, 8000);
    }

    function tic() {
      var reste = Math.max(0, Math.round((fin - Date.now()) / 1000));
      elT.textContent = pad(Math.floor(reste / 60)) + ":" + pad(reste % 60);
      var min = Math.ceil(reste / 60);
      elX.textContent = reste <= 60 ? "Il reste " + reste + " seconde" + (reste > 1 ? "s" : "")
        : "Il reste " + min + " minute" + (min > 1 ? "s" : "");
      barre.className = "cf-min" + (reste <= 300 || reste <= total * 0.15 ? " rouge" : (reste <= 600 || reste <= total * 0.3 ? " orange" : ""));
      var plus = null;
      alertes.slice().sort(function (a, b) { return a - b; }).forEach(function (m) {
        if (!declenchees[m] && reste <= m * 60) { declenchees[m] = true; plus = m; }
      });
      if (plus !== null && reste > 0) dire("⏰ Attention : il reste " + plus + " minute" + (plus > 1 ? "s" : "") + " !", 2);
      if (reste <= 0 && !finie) {
        finie = true; clearInterval(h);
        dire("⏰ Le temps est écoulé !", 3);
        if (o.cle && !o.strict) { try { localStorage.removeItem(clef(o.cle)); } catch (e) {} }
        if (o.onFin) o.onFin();
      }
    }
    var h = setInterval(tic, 500); tic();

    courant = {
      arreter: function () {
        clearInterval(h); barre.remove(); if (banniere && !finie) banniere.remove();
        document.body.style.paddingTop = ""; document.documentElement.style.removeProperty("--cf-min-h"); document.removeEventListener("pointerdown", reveil);
        courant = null;
      },
      restant: function () { return Math.max(0, Math.round((fin - Date.now()) / 1000)); }
    };
    return courant;
  };
})();
