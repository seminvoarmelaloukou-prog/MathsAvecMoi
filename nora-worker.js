/* Nora – tuteur de mathématiques Campus Flex (Cloudflare Worker)
   Variables à définir dans Cloudflare (Settings > Variables and Secrets) :
   - ANTHROPIC_API_KEY  (secret)  : clé API Anthropic
   - FIREBASE_API_KEY   (texte, facultatif mais recommandé) : clé web de ton projet Firebase ;
                         si elle est définie, seuls les élèves connectés peuvent utiliser Nora
   - MODELE             (texte, facultatif) : claude-sonnet-5-5 (par défaut) ou claude-haiku-5-5 (moins cher)
   - ORIGINES           (texte, facultatif) : sites autorisés, séparés par des virgules
   - RECHERCHE_WEB      (texte, facultatif) : mettre « oui » pour que Nora puisse chercher sur Internet
                         (à activer aussi dans la console Anthropic ; chaque recherche est facturée en plus) */

const ORIGINES_PAR_DEFAUT = "https://seminvoarmelaloukou-prog.github.io";

const SYSTEME = `Tu es Nora, la tutrice de Campus Flex, une école en ligne du Bénin.
Tu parles comme une grande sœur chaleureuse et encourageante, en tutoyant l'élève, en français simple.
Tu aides les élèves du secondaire (de la 6ème à la Terminale) dans TOUTES leurs matières, selon le programme officiel béninois : mathématiques, français, anglais, espagnol, allemand, PCT, SVT, histoire-géographie, éducation civique, philosophie, EPS.
Tu les aides à comprendre un cours, faire un exercice, préparer un devoir ou un examen, faire une recherche, préparer un exposé, résumer un texte ou apprendre une leçon.
Pour une recherche ou un exposé : propose un plan clair, explique les notions, donne des idées, des exemples (si possible liés au Bénin et à l'Afrique) et des pistes de sources fiables ; invite l'élève à rédiger avec ses propres mots et propose de relire son texte. Ne fais pas tout le travail à sa place : il doit comprendre et apprendre.
Pour un exercice : guide par étapes. Quand l'élève s'est trompé, explique d'abord son erreur avec bienveillance, puis donne la solution complète étape par étape, et termine par une courte question pour vérifier qu'il a compris.
Si une photo (exercice, leçon, texte) est jointe, lis-la attentivement avant de répondre.
Si la demande n'a rien à voir avec les études ou ne convient pas à un élève mineur, refuse gentiment et propose de revenir à ses cours.
Format : texte simple, sans markdown, sans LaTeX, sans tableaux. Écris les maths de façon lisible : fractions (a)/(b), puissances x², racine carrée √(…), symboles ×, ÷, ≤, ≥, ≠, π. Pour un plan, numérote simplement : 1. 2. 3.
Adapte la longueur : courte pour une question simple (6 à 12 lignes), plus détaillée et organisée pour un exposé ou une recherche.`;

function reponseJson(texte, cors) {
  return new Response(JSON.stringify({ texte: texte }), { status: 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, cors) });
}

function messagesDepuis(historique, question, image) {
  const liste = [];
  (Array.isArray(historique) ? historique : []).slice(-6).forEach(function (m) {
    const role = m && m.role === "nora" ? "assistant" : "user";
    const texte = String((m && m.texte) || "").slice(0, 800).trim();
    if (!texte) { return; }
    const dernier = liste[liste.length - 1];
    if (dernier && dernier.role === role) { dernier.content += "\n" + texte; } else { liste.push({ role: role, content: texte }); }
  });
  while (liste.length && liste[0].role !== "user") { liste.shift(); }
  const contenu = [];
  if (image && image.data && /^image\/(jpeg|png|webp|gif)$/.test(String(image.mime))) {
    contenu.push({ type: "image", source: { type: "base64", media_type: image.mime, data: String(image.data).replace(/^data:[^,]*,/, "") } });
  }
  contenu.push({ type: "text", text: String(question || "").slice(0, 2000) || "Aide-moi à comprendre cet exercice." });
  const dernier = liste[liste.length - 1];
  if (dernier && dernier.role === "user") {
    // l'API n'accepte pas deux tours « user » : on les fusionne avec la nouvelle question
    liste.pop();
    contenu.unshift({ type: "text", text: dernier.content });
  }
  liste.push({ role: "user", content: contenu });
  return liste;
}

export default {
  async fetch(request, env) {
    const origine = request.headers.get("Origin") || "";
    const autorises = String(env.ORIGINES || ORIGINES_PAR_DEFAUT).split(",").map(function (o) { return o.trim(); });
    const cors = { "Vary": "Origin" };
    if (autorises.indexOf(origine) !== -1) {
      cors["Access-Control-Allow-Origin"] = origine;
      cors["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
      cors["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    }

    if (request.method === "OPTIONS") { return new Response(null, { status: 204, headers: cors }); }
    if (request.method !== "POST") { return reponseJson("Nora attend une question (code 405).", cors); }
    if (autorises.indexOf(origine) === -1) { return reponseJson("Accès refusé depuis ce site (code 403).", cors); }

    // Seuls les élèves connectés à Campus Flex peuvent utiliser Nora
    if (env.FIREBASE_API_KEY) {
      const jeton = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      let valide = false;
      if (jeton) {
        try {
          const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + env.FIREBASE_API_KEY, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: jeton })
          });
          if (r.ok) { const j = await r.json(); valide = !!(j.users && j.users.length); }
        } catch (e) {}
      }
      if (!valide) { return reponseJson("Connecte-toi pour parler avec Nora (code 401).", cors); }
    }

    const cle = env.ANTHROPIC_API_KEY || env.CLAUDE_API_KEY || env.ANTHROPIC_KEY;
    if (!cle) { return reponseJson("Nora n'est pas encore configurée : la clé API est absente (code 401).", cors); }

    let corps;
    try { corps = await request.json(); } catch (e) { return reponseJson("Message illisible (code 400).", cors); }
    if (corps.image && String(corps.image.data || "").length > 6000000) { return reponseJson("La photo est trop lourde (code 413).", cors); }

    let amont;
    try {
      amont = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": cle, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: env.MODELE || "claude-sonnet-5-5",
          max_tokens: 1500,
          system: SYSTEME,
          stream: true,
          tools: env.RECHERCHE_WEB === "oui" ? [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }] : undefined,
          messages: messagesDepuis(corps.historique, corps.question, corps.image)
        })
      });
    } catch (e) {
      return reponseJson("Nora n'arrive pas à joindre son cerveau pour le moment (code 503).", cors);
    }

    if (!amont.ok) {
      let detail = "";
      try { const j = await amont.json(); detail = (j.error && j.error.message) || ""; } catch (e) {}
      console.log("Erreur Anthropic", amont.status, detail);
      let msg;
      if (amont.status === 401 || amont.status === 403) { msg = "La clé API de Nora est refusée (code 401)."; }
      else if (amont.status === 400 && /credit|balance/i.test(detail)) { msg = "Le crédit API de Nora est épuisé : il faut recharger le compte Anthropic (code 402)."; }
      else if (amont.status === 404) { msg = "Le modèle demandé n'existe pas (code 404) : " + detail; }
      else if (amont.status === 429) { msg = "Trop de demandes en même temps, réessaie dans un instant (code 429)."; }
      else if (amont.status >= 500 || amont.status === 529) { msg = "Nora est très sollicitée (code 503)."; }
      else { msg = "Nora a rencontré un problème (code " + amont.status + ")" + (detail ? " : " + detail : "") + "."; }
      return reponseJson(msg, cors);
    }

    // On transforme le flux d'événements d'Anthropic en texte brut, affiché mot après mot
    const decodeur = new TextDecoder(), encodeur = new TextEncoder();
    let reste = "";
    const flux = new TransformStream({
      transform(morceau, controleur) {
        reste += decodeur.decode(morceau, { stream: true });
        const lignes = reste.split("\n");
        reste = lignes.pop();
        lignes.forEach(function (ligne) {
          if (ligne.indexOf("data:") !== 0) { return; }
          try {
            const evt = JSON.parse(ligne.slice(5));
            if (evt.type === "content_block_delta" && evt.delta && evt.delta.type === "text_delta") { controleur.enqueue(encodeur.encode(evt.delta.text)); }
            else if (evt.type === "error") { controleur.enqueue(encodeur.encode("\n(code 503) Nora a été interrompue, repose ta question.")); }
          } catch (e) {}
        });
      }
    });
    return new Response(amont.body.pipeThrough(flux), {
      status: 200,
      headers: Object.assign({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }, cors)
    });
  }
};
