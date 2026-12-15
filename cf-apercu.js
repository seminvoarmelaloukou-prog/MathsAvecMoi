/* Campus Flex — aperçu de fichiers PDF dans la page (Google Drive ou PDF.js) */
(function () {
  var PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  var chargement = null;
  var CF = window.CFApercu = {};

  function css() {
    if (document.getElementById("cf-apercu-css")) return;
    var s = document.createElement("style"); s.id = "cf-apercu-css";
    s.textContent = ".cf-apercu{width:100%;max-height:72vh;overflow:auto;border:2px solid #9bb;border-radius:6px;background:#f4f4f4;padding:6px;box-sizing:border-box;-webkit-overflow-scrolling:touch}" +
      ".cf-apercu iframe{width:100%;height:70vh;border:0;background:#fff}.cf-apercu-msg{padding:12px;font-weight:700}";
    document.head.appendChild(s);
  }
  function chargerPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (chargement) return chargement;
    chargement = new Promise(function (ok, ko) {
      var s = document.createElement("script"); s.src = PDFJS + "pdf.min.js";
      s.onload = function () { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js"; ok(window.pdfjsLib); };
      s.onerror = function () { chargement = null; ko(new Error("pdfjs")); };
      document.head.appendChild(s);
    });
    return chargement;
  }
  function idDrive(url) {
    var m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]+)/);
    return m ? m[1] : null;
  }
  function echec(el, txt) {
    el.textContent = "";
    var p = document.createElement("p"); p.className = "cf-apercu-msg";
    p.textContent = txt || "L'aperçu n'est pas disponible pour ce fichier. Utilise le bouton ci-dessous pour l'ouvrir.";
    el.appendChild(p);
  }
  function rendre(el, url) {
    el.textContent = "Chargement de l'aperçu…";
    chargerPdfJs().then(function (lib) { return lib.getDocument({ url: url }).promise; }).then(function (pdf) {
      el.textContent = "";
      var largeur = (el.clientWidth || 320) - 14, dpr = Math.min(window.devicePixelRatio || 1, 2), suite = Promise.resolve();
      for (var n = 1; n <= pdf.numPages; n++) {
        (function (num) {
          suite = suite.then(function () {
            return pdf.getPage(num).then(function (page) {
              var echelle = largeur / page.getViewport({ scale: 1 }).width;
              var v = page.getViewport({ scale: echelle * dpr });
              var cv = document.createElement("canvas"); cv.width = v.width; cv.height = v.height;
              cv.style.cssText = "width:100%;height:auto;display:block;margin-bottom:8px;border:1px solid #ccc;background:#fff";
              el.appendChild(cv);
              return page.render({ canvasContext: cv.getContext("2d"), viewport: v }).promise;
            });
          });
        })(n);
      }
      return suite;
    }).catch(function () { echec(el); });
  }
  CF.afficher = function (el, url) {
    css();
    var id = idDrive(url);
    if (id) {
      el.textContent = "";
      var f = document.createElement("iframe"); f.src = "https://drive.google.com/file/d/" + id + "/preview"; f.loading = "lazy";
      el.appendChild(f);
    } else { rendre(el, url); }
  };
  CF.activer = function (racine) {
    css();
    racine.querySelectorAll(".cf-apercu[data-url]").forEach(function (el) {
      if (!el.getAttribute("data-fait")) { el.setAttribute("data-fait", "1"); CF.afficher(el, el.getAttribute("data-url")); }
    });
  };
})();
