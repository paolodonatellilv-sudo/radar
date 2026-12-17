const feed = document.getElementById("feed");
const vistaSalvate = document.getElementById("salvate");
const bottoneRicarica = document.getElementById("ricarica");
const tabScopri = document.getElementById("tabScopri");
const tabSalvate = document.getElementById("tabSalvate");
const numSalvate = document.getElementById("numSalvate");
const oraAggiornamento = document.getElementById("ora");
const pallino = document.getElementById("pallino");
const avanzTesto = document.getElementById("avanzTesto");
const riempimento = document.getElementById("riempimento");

const ICONA_CUORE =
  '<svg viewBox="0 0 24 24" width="26" height="26" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';

let osservatore = null;
let ultimeRepo = null; // le 10 repo della settimana (null = non ancora avute)
let quandoUltime = null; // quando sono state caricate (data ISO)
let totale = 0; // quante card ci sono in "Scopri"
let tabAttiva = "scopri";
let posizioneScopri = 0; // dove ero rimasto in "Scopri"
let dettaglioId = null; // repo aperta nel dettaglio (in "Salvate")
let ultimoCaricamento = 0; // ultima volta che ho chiesto le repo a GitHub (in millisecondi)

// ---------- Memoria del telefono (localStorage) ----------

const CHIAVE_SALVATE = "radar-salvate";
const CHIAVE_TRADUZIONI = "radar-traduzioni";
const CHIAVE_ULTIME = "radar-ultime";

function leggi(chiave, vuoto) {
  try {
    const v = JSON.parse(localStorage.getItem(chiave));
    return v && typeof v === "object" ? v : vuoto;
  } catch (e) {
    return vuoto;
  }
}

function scrivi(chiave, valore) {
  try {
    localStorage.setItem(chiave, JSON.stringify(valore));
  } catch (e) {
    // memoria piena o bloccata: l'app funziona lo stesso, solo non ricorda
  }
}

// Repo salvate: ognuna con tutti i suoi dati, cosi restano anche se escono dalla top 10.
let salvate = leggi(CHIAVE_SALVATE, []);
salvate = Array.isArray(salvate) ? salvate.filter((r) => r && r.id) : [];
const traduzioni = leggi(CHIAVE_TRADUZIONI, {}); // { testo originale: traduzione }

const inSalvate = (id) => salvate.some((r) => r.id === id);

function aggiornaNumero() {
  numSalvate.textContent = salvate.length;
}

// ---------- Dati da GitHub ----------

// Prende da GitHub le 10 repo create negli ultimi 7 giorni con piu stelle.
async function prendiRepo() {
  const settimanaFa = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const url =
    "https://api.github.com/search/repositories" +
    "?q=created:>" + settimanaFa +
    "&sort=stars&order=desc&per_page=10";

  const risposta = await fetch(url);
  if (!risposta.ok) {
    throw new Error("GitHub ha risposto con errore " + risposta.status);
  }
  const dati = await risposta.json();

  return dati.items.map((repo) => ({
    id: repo.full_name,
    nome: repo.name,
    autore: repo.owner.login,
    avatar: repo.owner.avatar_url,
    stelle: repo.stargazers_count,
    linguaggio: repo.language,
    creata: repo.created_at,
    descrizione: repo.description || "",
    link: repo.html_url,
  }));
}

// ---------- Traduzione (MyMemory, gratis e senza chiavi) ----------

// Testo HTML -> testo semplice (toglie eventuali &#39; ecc.). Non esegue nulla.
function pulisci(testo) {
  return new DOMParser().parseFromString(testo, "text/html").body.textContent;
}

// Ritorna la traduzione in italiano, oppure null se non riesce.
async function traduci(testo) {
  if (traduzioni[testo]) return traduzioni[testo];
  try {
    const url =
      "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(testo) +
      "&langpair=" + encodeURIComponent("Autodetect|it");
    const risposta = await fetch(url);
    if (!risposta.ok) return null;
    const dati = await risposta.json();
    const tradotto = dati.responseData && dati.responseData.translatedText;
    // lo stato puo arrivare come numero (200) o come testo ("403")
    if (Number(dati.responseStatus) !== 200 || dati.quotaFinished || !tradotto) return null;
    const pulito = pulisci(tradotto).trim();
    if (!pulito) return null;
    traduzioni[testo] = pulito;
    scrivi(CHIAVE_TRADUZIONI, traduzioni);
    return pulito;
  } catch (e) {
    return null;
  }
}

// ---------- Formattazione ----------

// 24430 -> "24,4k"
function formatoStelle(n) {
  return n >= 1000 ? (n / 1000).toFixed(1).replace(".", ",") + "k" : String(n);
}

function nataFa(dataIso) {
  const giorni = Math.floor((Date.now() - new Date(dataIso)) / 86400000);
  if (giorni <= 0) return "nata oggi";
  if (giorni === 1) return "nata 1 giorno fa";
  return "nata " + giorni + " giorni fa";
}

function oraDi(dataIso) {
  return new Date(dataIso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
}

// Crea un elemento con classe e testo (il testo e sempre "sicuro": textContent).
function el(tag, classe, testo) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (testo !== undefined) e.textContent = testo;
  return e;
}

function coloreBagliore(i) {
  return (250 + i * 47) % 360;
}

// ---------- La card (usata in "Scopri" e nel dettaglio di "Salvate") ----------

function impostaCuore(bottone, salvata) {
  bottone.classList.toggle("salvata", salvata);
  bottone.setAttribute("aria-pressed", salvata);
  bottone.setAttribute("aria-label", salvata ? "Togli dalle salvate" : "Salva");
}

// dettaglio = false: card di "Scopri" (con #posizione e cuore)
// dettaglio = true:  card del dettaglio (con "Togli dalle salvate")
function creaCard(r, i, dettaglio, alTogli) {
  const card = el("article", "card");

  const testa = el("div", "testa");
  const avatar = el("img", "avatar");
  avatar.src = r.avatar + "&s=96";
  avatar.alt = "";
  avatar.width = 44;
  avatar.height = 44;
  avatar.loading = "lazy";
  testa.append(avatar, el("span", "autore", r.autore));
  if (!dettaglio) testa.append(el("span", "posizione", "#" + (i + 1)));

  const nome = el("h2", "nome", r.nome);

  const info = el("div", "info");
  info.append(el("span", "chip stelle", "★ " + formatoStelle(r.stelle)));
  if (r.linguaggio) info.append(el("span", "chip", r.linguaggio));
  info.append(el("span", "chip chip-muto", nataFa(r.creata)));

  // "Cosa fa": descrizione in italiano, con "vedi originale"
  const cosa = el("div", "cosa");
  const titolo = el("div", "cosa-titolo", "Cosa fa");
  const testo = el("p", "descrizione", r.descrizione || "Nessuna descrizione");
  const vedi = el("button", "vedi", "vedi originale");
  vedi.type = "button";
  vedi.hidden = true;
  cosa.append(titolo, testo, vedi);

  let tradotto = null;
  let originale = false;
  let provata = false;

  const aggiorna = () => {
    testo.textContent = tradotto && !originale ? tradotto : r.descrizione;
    vedi.textContent = originale ? "vedi traduzione" : "vedi originale";
    vedi.hidden = !tradotto;
  };

  vedi.addEventListener("click", () => {
    originale = !originale;
    aggiorna();
  });

  // Va chiamata quando la card compare a schermo (parte una volta sola).
  card.traduci = async () => {
    if (!r.descrizione || provata) return;
    provata = true;
    titolo.textContent = "Cosa fa · traduco…";
    const t = await traduci(r.descrizione);
    titolo.textContent = "Cosa fa";
    // se non e cambiato nulla (gia in italiano) o non ha funzionato: resta l'originale
    if (t && t.trim().toLowerCase() !== r.descrizione.trim().toLowerCase()) {
      tradotto = t;
      aggiorna();
    }
  };

  const azioni = el("div", "azioni");
  const bottone = el("a", "bottone", "Apri su GitHub ↗");
  bottone.href = r.link;
  bottone.target = "_blank";
  bottone.rel = "noopener";

  if (dettaglio) {
    const togli = el("button", "togli", "Togli dalle salvate");
    togli.type = "button";
    togli.addEventListener("click", alTogli);
    azioni.append(bottone, togli);
  } else {
    const cuore = el("button", "cuore");
    cuore.type = "button";
    cuore.dataset.id = r.id;
    cuore.innerHTML = ICONA_CUORE;
    impostaCuore(cuore, inSalvate(r.id));
    cuore.addEventListener("click", () => {
      if (inSalvate(r.id)) {
        salvate = salvate.filter((x) => x.id !== r.id);
      } else {
        salvate.unshift(r); // la nuova salvata va in cima alla lista
      }
      scrivi(CHIAVE_SALVATE, salvate);
      const ora = inSalvate(r.id);
      impostaCuore(cuore, ora);
      aggiornaNumero();
      // piccola animazione solo quando si salva
      cuore.classList.remove("pop");
      if (ora) {
        void cuore.offsetWidth; // fa ripartire l'animazione
        cuore.classList.add("pop");
      }
    });
    const riga = el("div", "azioni-riga");
    riga.append(bottone, cuore);
    azioni.append(riga);
  }

  card.append(testa, nome, info, cosa, azioni);
  return card;
}

// ---------- Scheda "Scopri" ----------

function creaScheda(r, i) {
  const scheda = el("section", "scheda");
  scheda.dataset.i = i;
  scheda.style.setProperty("--h", coloreBagliore(i));
  const card = creaCard(r, i, false);
  scheda.append(card);
  scheda.traduci = card.traduci;
  return scheda;
}

// Barra di avanzamento sottile + "3 di 10".
function segnaAttiva(i) {
  avanzTesto.textContent = i + 1 + " di " + totale;
  riempimento.style.width = ((i + 1) / totale) * 100 + "%";
}

function svuotaFeed() {
  if (osservatore) osservatore.disconnect();
  feed.textContent = "";
  avanzTesto.textContent = "";
  riempimento.style.width = "0";
}

// Messaggio al centro, con (se serve) il bottone "Riprova".
function messaggio(testo, conRiprova) {
  const box = el("div", "stato-vuoto");
  box.append(el("p", null, testo));
  if (conRiprova) {
    const b = el("button", "riprova", "Riprova");
    b.type = "button";
    b.addEventListener("click", carica);
    box.append(b);
  }
  return box;
}

function mostraRepo(repo) {
  svuotaFeed();
  totale = repo.length;
  posizioneScopri = 0;

  repo.forEach((r, i) => feed.append(creaScheda(r, i)));
  segnaAttiva(0);

  // Quando una card e a meta schermo: la faccio entrare, aggiorno "3 di 10", la traduco.
  osservatore = new IntersectionObserver(
    (voci) => {
      voci.forEach((v) => {
        v.target.classList.toggle("visibile", v.isIntersecting);
        if (v.isIntersecting) {
          segnaAttiva(Number(v.target.dataset.i));
          v.target.traduci();
        }
      });
    },
    { root: feed, threshold: 0.6 }
  );
  feed.querySelectorAll(".scheda").forEach((s) => osservatore.observe(s));
  feed.scrollTo(0, 0);
}

// "Live" = appena caricate, "vecchie" = ultime avute (senza internet), altro = mai caricate
function impostaStato(tipo, quando) {
  pallino.classList.toggle("spento", tipo !== "live");
  oraAggiornamento.textContent =
    tipo === "live" ? "Live · " + oraDi(quando)
    : tipo === "vecchie" ? "Aggiornate alle " + oraDi(quando)
    : "Offline";
}

async function carica() {
  ultimoCaricamento = Date.now();
  bottoneRicarica.disabled = true;
  bottoneRicarica.classList.add("gira");
  try {
    ultimeRepo = await prendiRepo();
    quandoUltime = new Date().toISOString();
    scrivi(CHIAVE_ULTIME, { quando: quandoUltime, repo: ultimeRepo });
    impostaStato("live", quandoUltime);
    mostraRepo(ultimeRepo);
  } catch (e) {
    // Niente internet o GitHub non risponde: uso le ultime 10 caricate, se ci sono.
    if (!ultimeRepo) {
      const vecchie = leggi(CHIAVE_ULTIME, null);
      if (vecchie && Array.isArray(vecchie.repo) && vecchie.repo.length) {
        ultimeRepo = vecchie.repo;
        quandoUltime = vecchie.quando;
      }
    }
    if (ultimeRepo) {
      impostaStato("vecchie", quandoUltime);
      if (!feed.querySelector(".scheda")) mostraRepo(ultimeRepo);
    } else {
      impostaStato("offline");
      svuotaFeed();
      feed.append(messaggio("Non riesco a caricare le repo. Controlla internet e riprova.", true));
    }
  } finally {
    bottoneRicarica.disabled = false;
    bottoneRicarica.classList.remove("gira");
  }
}

// ---------- Scheda "Salvate": lista e dettaglio ----------

// Aprire il dettaglio aggiunge un "passo" alla cronologia: cosi il tasto indietro
// di Android torna alla lista invece di chiudere l'app.
function apriDettaglio(id) {
  dettaglioId = id;
  history.pushState({ radar: "dettaglio" }, "");
  disegnaSalvate();
}

// Chiude il dettaglio (chi la chiama poi ridisegna la lista) e toglie quel passo dalla cronologia.
function chiudiDettaglio() {
  dettaglioId = null;
  if (history.state && history.state.radar === "dettaglio") history.back();
}

function disegnaSalvate() {
  vistaSalvate.textContent = "";
  vistaSalvate.scrollTop = 0;

  const aperta = salvate.find((r) => r.id === dettaglioId);
  if (aperta) return disegnaDettaglio(aperta);
  dettaglioId = null;

  if (salvate.length === 0) {
    vistaSalvate.append(messaggio("Tocca il cuore su una repo e la ritrovi qui"));
    return;
  }

  const lista = el("div", "lista");
  salvate.forEach((r) => {
    const riga = el("button", "riga");
    riga.type = "button";

    const avatar = el("img", "avatar");
    avatar.src = r.avatar + "&s=96";
    avatar.alt = "";
    avatar.width = 44;
    avatar.height = 44;
    avatar.loading = "lazy";

    const alto = el("span", "riga-alto");
    alto.append(el("span", "riga-nome", r.nome), el("span", "riga-stelle", "★ " + formatoStelle(r.stelle)));

    // una riga in italiano: dalla memoria se c'e, altrimenti la chiedo e poi la aggiorno
    const desc = el("span", "riga-desc", traduzioni[r.descrizione] || r.descrizione || "Nessuna descrizione");
    if (r.descrizione && !traduzioni[r.descrizione]) {
      traduci(r.descrizione).then((t) => {
        if (t) desc.textContent = t;
      });
    }

    const testo = el("span", "riga-testo");
    testo.append(alto, desc);
    riga.append(avatar, testo);
    riga.addEventListener("click", () => apriDettaglio(r.id));
    lista.append(riga);
  });
  vistaSalvate.append(lista);
}

function disegnaDettaglio(r) {
  const box = el("div", "dettaglio");
  box.style.setProperty("--h", coloreBagliore(salvate.indexOf(r)));

  const indietro = el("button", "indietro", "‹ Salvate");
  indietro.type = "button";
  indietro.addEventListener("click", () => {
    chiudiDettaglio();
    disegnaSalvate();
  });

  const card = creaCard(r, 0, true, () => {
    salvate = salvate.filter((x) => x.id !== r.id);
    scrivi(CHIAVE_SALVATE, salvate);
    aggiornaNumero();
    chiudiDettaglio();
    disegnaSalvate();
  });

  box.append(indietro, card);
  vistaSalvate.append(box);
  card.traduci();
}

// ---------- Le due schede in alto ----------

// Allinea i cuori di "Scopri" a quello che c'e davvero tra le salvate.
function aggiornaCuori() {
  feed.querySelectorAll(".cuore").forEach((c) => impostaCuore(c, inSalvate(c.dataset.id)));
}

function vaiA(tab) {
  if (tabAttiva === "scopri") posizioneScopri = feed.scrollTop;
  if (dettaglioId) chiudiDettaglio();
  tabAttiva = tab;
  document.body.dataset.tab = tab;
  feed.hidden = tab !== "scopri";
  vistaSalvate.hidden = tab !== "salvate";
  tabScopri.setAttribute("aria-selected", tab === "scopri");
  tabSalvate.setAttribute("aria-selected", tab === "salvate");

  if (tab === "salvate") {
    disegnaSalvate(); // toccare "Salvate" porta sempre alla lista
  } else {
    aggiornaCuori();
    feed.scrollTop = posizioneScopri;
  }
}

tabScopri.addEventListener("click", () => vaiA("scopri"));
tabSalvate.addEventListener("click", () => vaiA("salvate"));
bottoneRicarica.addEventListener("click", carica);

document.body.dataset.tab = "scopri";
aggiornaNumero();
carica();

// Tasto "indietro" di Android: dal dettaglio torna alla lista.
history.replaceState(null, "");
window.addEventListener("popstate", () => {
  if (dettaglioId) {
    dettaglioId = null;
    disegnaSalvate();
  }
});

// Quando torni nell'app dopo mezz'ora o piu, ricarica le repo da sola.
const RICARICA_DOPO = 30 * 60 * 1000;
document.addEventListener("visibilitychange", () => {
  if (
    document.visibilityState === "visible" &&
    !bottoneRicarica.disabled &&
    Date.now() - ultimoCaricamento > RICARICA_DOPO
  ) {
    carica();
  }
});

// Fa aprire l'app anche senza internet (vedi sw.js).
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
