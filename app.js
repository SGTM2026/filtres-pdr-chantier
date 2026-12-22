/* Filtres & PDR Chantier – application web (Supabase) */
(function () {
"use strict";
const CFG = window.APP_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const today = () => ymd(new Date());
const fD = iso => iso && iso.length >= 10 ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : (iso || "");
const fDT = iso => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }); };
const nb = v => (v === null || v === undefined || v === "") ? "" : (+v).toLocaleString("fr-FR");
const N = v => { const x = parseFloat(v); return isFinite(x) ? x : 0; };
const has = v => v !== null && v !== undefined && v !== "";
const norm = s => String(s ?? "").toLowerCase();
const LIMIT = 300;
const toEmail = id => { id = id.trim().toLowerCase(); return id.includes("@") ? id : id + "@" + (CFG.DOMAINE_IDENTIFIANT || "filtres.example.com"); };
function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; $("#toasts").appendChild(t); setTimeout(() => t.remove(), 6000); }
function errMsg(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e || "");
  if (/row-level security|permission denied/i.test(m)) return "Action refusée : vos droits ne permettent pas cette modification.";
  if (/Invalid login credentials/i.test(m)) return "Identifiant ou mot de passe incorrect.";
  if (/banned|User is banned/i.test(m)) return "Ce compte est désactivé. Contactez l'administrateur.";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Connexion impossible : vérifiez le réseau.";
  return m || "Erreur inconnue.";
}

if (!window.supabase || !CFG.SUPABASE_URL || /VOTRE/.test(CFG.SUPABASE_URL)) {
  document.body.innerHTML = '<div style="max-width:560px;margin:60px auto;padding:20px;font-family:Arial"><h2>Configuration à terminer</h2><p>Ouvrez le fichier <b>config.js</b> et renseignez l\'adresse et la clé publique de votre projet Supabase (voir le guide d\'installation).</p></div>';
  return;
}
const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
const APPNAME = CFG.NOM_APPLICATION || "Filtres & PDR Chantier";
document.title = APPNAME; $("#login-title").textContent = $("#app-title").textContent = APPNAME;

/* ---------- catégories ---------- */
const CATS = {
  FILTRE: { label: "Filtres", one: "filtre", many: "filtres", type: "Type de filtre", ref: "Référence filtre" },
  PDR: { label: "PDR", one: "pièce", many: "pièces (PDR)", type: "Désignation de la pièce", ref: "Référence pièce" },
  CONSOMMABLE: { label: "Consommables", one: "consommable", many: "consommables", type: "Désignation du consommable", ref: "Référence" }
};
const catOf = c => (c === "PDR" || c === "CONSOMMABLE" ? c : "FILTRE");
const catLbl = c => c === "PDR" ? "PDR" : c === "CONSOMMABLE" ? "Consommable" : "Filtre";
const catPill = c => '<span class="pill ' + (c === "PDR" ? "p-acc" : c === "CONSOMMABLE" ? "p-warn" : "p-info") + '">' + catLbl(c) + "</span>";
function catTabs(cur, withAll) {
  const items = (withAll ? [["", "Tout"]] : []).concat([["FILTRE", "Filtres"], ["PDR", "PDR (pièces de rechange)"], ["CONSOMMABLE", "Consommables"]]);
  return '<div class="subtabs" role="tablist">' + items.map(([k, l]) => '<button class="btn" data-cat="' + k + '" aria-pressed="' + (cur === k) + '">' + l + "</button>").join("") + "</div>";
}

/* ---------- état ---------- */
const S = {
  view: "dash", uid: null, me: null, role: "", isAdmin: false, canWrite: false, canDA: false, canCreateDA: false, canNumDA: false, lastSeen: null,
  da: new Map(), daL: new Map(), bc: new Map(), bcl: new Map(), bl: new Map(), bll: new Map(), hEnt: new Map(), hSor: new Map(), hCon: new Map(),
  engins: new Map(), inv: new Map(), depart: new Map(), entrees: new Map(), sorties: new Map(), profiles: new Map(), journal: [],
  params: { nom_chantier: "", types: [], huiles: [], interventions: [], ateliers: [], unites: [], seuil: 1, seuil_pdr: 1 },
  f: { cat: "FILTRE", stockCat: "", depCat: "", stockQ: "", stockSt: "", entQ: "", entSt: "", entFrom: "", entTo: "", sorQ: "", sorFrom: "", sorTo: "", engQ: "", depQ: "", jQ: "", jUser: "", jTab: "", daQ: "", sdaQ: "", sdaFrom: "", sdaTo: "", sbcQ: "", sbcFrom: "", sbcTo: "", sbcSt: "", sdaAll: false, hTab: "", hPer: "annee", hHuile: "", hQ: "", hFrom: "", hTo: "", hLastAt: "" },
  selEngin: "", selRef: "", loaded: false
};
let C = null;

/* ---------- correspondance base <-> application ---------- */
const mapE = r => ({ id: r.id, fourn: r.fournisseur || "", cat: catOf(r.categorie), date: r.date, ref: r.ref, type: r.type || "", marque: r.marque || "", equiv: r.equiv || "", dem: r.qte_bc, liv: r.qte_bl, bc: r.num_bc || "", bl: r.num_bl || "", engin: r.engin || "", obs: r.obs || "", source: r.source, createdAt: r.created_at, createdBy: r.created_by, updatedAt: r.updated_at, updatedBy: r.updated_by });
const mapS = r => ({ id: r.id, cat: catOf(r.categorie), date: r.date, engin: r.engin || "", enginInit: r.engin_initial || "", compteur: r.compteur, intervention: r.intervention || "", ref: r.ref, qte: r.qte, atelier: r.atelier || "", obs: r.obs || "", source: r.source, tr: !!r.transfert, numTr: r.num_transfert || "", dest: r.chantier_dest || "", createdAt: r.created_at, createdBy: r.created_by, updatedAt: r.updated_at, updatedBy: r.updated_by });
const mapG = r => ({ code: String(r.code), designation: r.designation || "", marque: r.marque || "", modele: r.modele || "", serie: r.serie || "", unite: r.unite || "", intervalle: r.intervalle, statut: r.statut || "",
  refs: { huile: r.ref_huile || "", gasoil: r.ref_gasoil || "", separateur: r.ref_separateur || "", airP: r.ref_air_p || "", airS: r.ref_air_s || "", hydraulique: r.ref_hydraulique || "", transmission: r.ref_transmission || "" } });
const mapD = r => ({ id: r.id, cat: catOf(r.categorie), date: r.date_inv || "", engin: r.engin || "", ref: r.ref, type: r.type || "", marque: r.marque || "", equiv: r.equiv || "", qte: r.qte, min: r.stock_min, empl: r.emplacement || "", obs: r.obs || "" });

/* ---------- calcul du stock (mêmes règles que le classeur Excel, par catégorie) ---------- */
const KEY = (cat, ref, eng) => cat + "|" + ref + "|" + (eng || "COMMUN");
function compute() {
  const engMap = S.engins;
  const depart = [...S.depart.values()].sort((a, b) => a.id - b.id);
  const byDate = (a, b) => (a.date || "").localeCompare(b.date || "") || (a.createdAt || "").localeCompare(b.createdAt || "") || a.id - b.id;
  const ent = [...S.entrees.values()].sort(byDate), sor = [...S.sorties.values()].sort(byDate);
  const lines = new Map(), firstDep = new Map(), firstEnt = new Map(), maxMinRef = new Map(), refCat = new Map();
  const get = (cat, ref, eng) => { const key = KEY(cat, ref, eng); let l = lines.get(key); if (!l) { l = { key, cat, ref, engin: eng || "", dep: 0, ent: 0, sor: 0, minSum: 0, hasMin: false, lastE: "", lastS: "", users: new Set() }; lines.set(key, l); } return l; };
  for (const d of depart) { if (!d.ref) continue; const ref = String(d.ref), eng = String(d.engin || ""), ck = d.cat + "|" + ref;
    if (!firstDep.has(ck)) firstDep.set(ck, d); if (!refCat.has(ref)) refCat.set(ref, d.cat);
    const l = get(d.cat, ref, eng); l.dep += N(d.qte);
    if (has(d.min)) { l.hasMin = true; l.minSum += N(d.min); maxMinRef.set(ck, Math.max(maxMinRef.get(ck) ?? -Infinity, N(d.min))); } }
  for (const e of ent) { e.reste = has(e.dem) ? Math.max(0, N(e.dem) - N(e.liv)) : 0; e.livre = N(e.liv) > 0;
    if (!e.ref) continue; const ref = String(e.ref), ck = e.cat + "|" + ref; if (!firstEnt.has(ck)) firstEnt.set(ck, e); if (!refCat.has(ref)) refCat.set(ref, e.cat);
    if (N(e.liv) > 0) { const l = get(e.cat, ref, e.engin); l.ent += N(e.liv); if ((e.date || "") > l.lastE) l.lastE = e.date || ""; } }
  const base = new Set(lines.keys());
  for (const s of sor) { if (!s.ref) continue; const ref = String(s.ref), eng = String(s.engin || ""), c = s.cat; let se;
    if (s.enginInit) se = s.enginInit; else if (base.has(KEY(c, ref, eng))) se = eng; else if (base.has(KEY(c, ref, ""))) se = ""; else se = eng;
    s.stockEng = se; s.key = KEY(c, ref, se); if (!refCat.has(ref)) refCat.set(ref, c);
    s.mvt = !base.has(s.key) ? "sans" : (se === "" ? "commun" : (se === eng ? "propre" : "emprunt"));
    const l = get(c, ref, se); l.sor += N(s.qte); if ((s.date || "") > l.lastS) l.lastS = s.date || ""; if (eng) l.users.add(eng); }
  const info = (ref, cat) => { cat = cat || refCat.get(ref) || "FILTRE"; const ck = cat + "|" + ref, d = firstDep.get(ck) || {}, e = firstEnt.get(ck) || {};
    return { cat, type: (d.type || e.type || "").trim(), marque: (d.marque || e.marque || "").trim(), equiv: (d.equiv || e.equiv || "").trim() }; };
  const label = eng => { if (!eng) return "Stock commun"; const e = engMap.get(String(eng)); return e ? [e.designation, e.marque, e.modele].filter(Boolean).join(" ") : "⚠ Engin inconnu"; };
  const out = [];
  for (const l of lines.values()) { const i = info(l.ref, l.cat); l.type = i.type; l.marque = i.marque; l.equiv = i.equiv; const ck = l.cat + "|" + l.ref;
    const defSeuil = N(l.cat !== "FILTRE" ? (S.params.seuil_pdr ?? S.params.seuil ?? 1) : (S.params.seuil ?? 1));
    l.seuil = l.cat !== "FILTRE" ? 0 : (l.hasMin ? l.minSum : (maxMinRef.has(ck) ? maxMinRef.get(ck) : defSeuil));  // PDR : pas de seuil (RUPTURE ou OK)
    l.stock = l.dep + l.ent - l.sor; l.statut = l.stock <= 0 ? "RUPTURE" : (l.stock <= l.seuil ? "ALERTE" : "OK"); l.label = label(l.engin); out.push(l); }
  out.sort((a, b) => a.cat.localeCompare(b.cat) || (a.engin || "~").localeCompare(b.engin || "~", undefined, { numeric: true }) || a.ref.localeCompare(b.ref));
  for (const s of sor) { s.type = info(String(s.ref), s.cat).type; s.label = label(s.engin); }
  for (const e of ent) { if (!e.type) e.type = info(String(e.ref), e.cat).type; }
  const refs = new Set(); out.forEach(l => refs.add(l.ref)); ent.forEach(e => e.ref && refs.add(String(e.ref)));
  const engDer = new Map([...engMap.values()].map(e => { const vids = sor.filter(s => s.engin === e.code && s.intervention === "Vidange");
    const lastVid = vids.reduce((m, s) => (s.date || "") > m ? s.date : m, ""); const cpt = vids.reduce((m, s) => Math.max(m, N(s.compteur)), 0);
    return [e.code, Object.assign({}, e, { lastVid, cptVid: cpt || null, next: (cpt && e.intervalle) ? cpt + N(e.intervalle) : null })]; }));
  C = { lines: out, lineMap: new Map(out.map(l => [l.key, l])), ent, sor, depart, engMap, engDer, info, label, refs: [...refs].sort(), base, refCat };
}

/* ---------- personnes ---------- */
const COLORS = ["#0f4c5c", "#cf5a14", "#2c7a4b", "#7a3e9d", "#9a6a10", "#b8322a", "#3065a8", "#5a6b74"];
function avatar(id) { const p = S.profiles.get(id) || {}; const n = (p.nom || "?").trim(); const ini = n.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
  let h = 0; for (const c of String(id || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return '<span class="av" style="background:' + COLORS[h % COLORS.length] + '">' + esc(ini) + "</span>"; }
const nameOf = id => id === S.uid ? "Vous" : ((S.profiles.get(id) || {}).nom || "Un utilisateur");
function who(id) { if (!id) return '<span class="muted">Import initial</span>'; return '<span class="who">' + avatar(id) + esc(id === S.uid ? ((S.me && S.me.nom) || "Vous") + " (vous)" : nameOf(id)) + "</span>"; }

/* ---------- navigation ---------- */
const NAV = [
  ["Pilotage", [["dash", "Tableau de bord", true], ["hdash", "Gestion huiles", true], ["journal", "Journal d'activité", true]]],
  ["Gestion engins", [["gengins", "Gestion engins", true], ["gplan", "Planning vidanges"]]],
  ["Levage et manutention", [["grues", "Localisation des grues", true]]],
  ["Magasin", [["stock", "Stock actuel"], ["entrees", "Entrées (BC / BL)"], ["sorties", "Sorties"]]],
  ["Huiles", [["huiles", "Suivi huiles"]]],
  ["Achats", [["da", "Création DA", "da"], ["suivida", "Suivi DA", "da"], ["suivibc", "Suivi BC", "da"]]],
  ["Recherche", [["engin", "Suivi par engin"], ["ref", "Recherche référence"], ["gamme", "Gamme maintenance prv"]]],
  ["Référentiel", [["engins", "Engins", true], ["inventaire", "Inventaire", true], ["depart", "Stock de départ", true], ["params", "Paramètres", true], ["gparam", "Paramètre gamme", true]]],
  ["Administration", [["users", "Utilisateurs", true], ["compte", "Mon compte"]]]
];
let navHtml = "";
const ADMIN_VIEWS = new Set(NAV.flatMap(([, items]) => items.filter(i => i[2] === true).map(i => i[0])));
const canSee = v => !!VIEWS[v] && (!ADMIN_VIEWS.has(v) || S.isAdmin) && (!["da", "suivida", "suivibc"].includes(v) || S.canDA);
function renderNav() {
  const att = C ? C.ent.filter(e => e.reste > 0).length : 0, news = newsList().length, daN = S.canDA ? daPending().length : 0;
  const html = NAV.map(([g, items]) => { const it = items.filter(i => !i[2] || (i[2] === "da" ? S.canDA : S.isAdmin)); if (!it.length) return "";
    return '<div class="nav-g">' + g + "</div>" + it.map(([k, l]) => '<button class="nav-i" data-view="' + k + '"' + (S.view === k ? ' aria-current="page"' : "") + "><span>" + l + "</span>" +
      (k === "entrees" && att ? '<span class="badge" title="Lignes de BC non livrées">' + att + "</span>" : "") + (k === "dash" && news ? '<span class="badge" title="Nouveautés">' + news + "</span>" : "") + (k === "da" && daN ? '<span class="badge" title="DA en attente du N° DA">' + daN + "</span>" : "") + "</button>").join(""); }).join("");
  if (html !== navHtml) { $("#nav").innerHTML = html; navHtml = html; }
}
$("#nav").addEventListener("click", e => { const b = e.target.closest("[data-view]"); if (!b) return; go(b.dataset.view); });
$("#burger").addEventListener("click", () => $("#side").classList.toggle("open"));
document.addEventListener("click", e => { const b = e.target.closest("[data-view-go]"); if (b) go(b.dataset.viewGo); });
function go(v) { if (!canSee(v)) return; S.view = v; try { localStorage.setItem("fc-view", v); } catch (_) {} $("#side").classList.remove("open"); render(true); }
/* onglets de catégorie */
document.addEventListener("click", e => { const b = e.target.closest("[data-cat]"); if (!b || !$("#view-tools").contains(b)) return; const c = b.dataset.cat;
  if (S.view === "stock") S.f.stockCat = c; else if (S.view === "depart") S.f.depCat = c; else S.f.cat = c || "FILTRE"; render(true); });

let lastView = null;
function render(full) {
  if (!C) return;
  renderNav();
  if (!canSee(S.view)) S.view = S.isAdmin ? "dash" : "stock";
  const v = VIEWS[S.view];
  $("#page-title").textContent = typeof v.title === "function" ? v.title() : v.title;
  if (full || lastView !== S.view) { $("#view-tools").innerHTML = v.tools ? v.tools() : ""; lastView = S.view; v.bind && v.bind(); }
  const vb = $("#view-body"), keep = [...vb.querySelectorAll(".tw")].map(t => [t.scrollTop, t.scrollLeft]), same = lastBody === S.view;
  vb.innerHTML = v.body(); lastBody = S.view; fitTables();
  if (same) vb.querySelectorAll(".tw").forEach((t, i) => { if (keep[i]) { t.scrollTop = keep[i][0]; t.scrollLeft = keep[i][1]; } });
}
/* en-tête de page et noms de colonnes fixes : seules les lignes des tableaux défilent */
let lastBody = null;
function fitTables() {
  const top = $(".topbar").offsetHeight;
  document.querySelectorAll("#view-body .tw").forEach(t => {
    const y = t.getBoundingClientRect().top + window.scrollY, foot = t.nextElementSibling && t.nextElementSibling.classList.contains("more") ? 34 : 0;
    t.style.maxHeight = Math.max(280, window.innerHeight - y - foot - 24) + "px"; });
  const all = document.querySelectorAll("#view-body .tw"), last = all[all.length - 1], over = document.documentElement.scrollHeight - window.innerHeight;
  if (last && over > 0 && last.scrollHeight > last.clientHeight) last.style.maxHeight = Math.max(280, last.clientHeight - over) + "px";
}
window.addEventListener("resize", () => { clearTimeout(fitTables.t); fitTables.t = setTimeout(fitTables, 120); });
function table(cols, rows, opts = {}) {
  if (!rows.length) return '<div class="empty">' + esc(opts.empty || "Aucune ligne.") + "</div>";
  const lim = opts.limit || LIMIT; const shown = rows.slice(0, lim);
  return '<div class="tw"><table><thead><tr>' + cols.map(c => "<th" + (c.n ? ' class="n"' : "") + ">" + c.h + "</th>").join("") + "</tr></thead><tbody>" +
    shown.map(r => "<tr" + (opts.rowCls ? ' class="' + opts.rowCls(r) + '"' : "") + ">" + cols.map(c => "<td" + (c.n ? ' class="n"' : "") + ">" + c.f(r) + "</td>").join("") + "</tr>").join("") +
    "</tbody></table></div>" + (rows.length > lim ? '<div class="more">' + rows.length + " lignes, " + lim + " affichées : affinez la recherche.</div>" : "");
}
const pill = st => '<span class="pill p-' + st + '">' + st + "</span>";
const kpi = (label, val, tone) => '<div class="kpi ' + (tone || "") + '"><b>' + val + "</b><span>" + label + "</span></div>";
const mono = v => '<span class="mono">' + esc(v) + "</span>";
const canEditDoc = d => S.isAdmin || (S.canWrite && d.createdBy && d.createdBy === S.uid);
const mvtLabel = s => ({ sans: "⚠ Sans entrée", commun: "Stock commun", propre: "Propre stock", emprunt: "Emprunt (stock de " + s.stockEng + ")" })[s.mvt] || "";
const mvtPill = s => '<span class="pill ' + ({ sans: "p-crit", commun: "p-info", propre: "p-ok", emprunt: "p-acc" })[s.mvt] + '">' + esc(mvtLabel(s)) + "</span>";
const inPeriod = (d, f, t) => (!f || (d || "") >= f) && (!t || (d || "") <= t);
function rowActs(kind, d) { let h = ""; if (kind === "entree" && d.reste > 0 && S.canWrite) h += '<button class="btn small" data-act="recv" data-id="' + d.id + '">Réceptionner</button>';
  if (canEditDoc(d)) h += '<button class="btn small" data-act="edit-' + kind + '" data-id="' + d.id + '">Modifier</button><button class="btn small danger" data-act="del-' + kind + '" data-id="' + d.id + '">Suppr.</button>';
  return '<div class="rowact">' + h + "</div>"; }
const field = (id, label, input) => '<div class="field"><label for="' + id + '">' + label + "</label>" + input + "</div>";
const searchF = (id, val, ph) => field(id, "Rechercher", '<input id="' + id + '" type="search" placeholder="' + esc(ph) + '" value="' + esc(val) + '">');
const sumStock = L => L.reduce((t, l) => t + Math.max(0, l.stock), 0);
const monthStart = () => today().slice(0, 8) + "01";

/* ---------- journal / nouveautés ---------- */
const TABLE_FR = { entrees: "Entrée", sorties: "Sortie", stock_depart: "Stock de départ", engins: "Engin", params: "Paramètres", da: "Demande d'achat", huile_entrees: "Huile – entrée fûts", huile_sorties: "Huile – bon de sortie", huile_conso: "Huile – consommation" };
const ACT_FR = { insert: "a ajouté", update: "a modifié", delete: "a supprimé" };
const jText = j => (ACT_FR[j.action] || j.action) + " · " + (TABLE_FR[j.table_name] || j.table_name) + " : " + (j.resume || "");
function newsList() { if (!S.loaded) return []; const since = S.lastSeen || new Date(Date.now() - 7 * 864e5).toISOString(); return S.journal.filter(j => j.at > since && j.user_id !== S.uid); }
function feed(list) { if (!list.length) return '<div class="empty">Rien pour l\'instant.</div>';
  return '<ul class="feed">' + list.map(j => { const isNew = S.lastSeen && j.at > S.lastSeen && j.user_id !== S.uid;
    return "<li>" + (isNew ? '<i class="new" title="Nouveau"></i>' : "") + avatar(j.user_id) + "<div><b>" + esc(nameOf(j.user_id)) + "</b> " + esc(jText(j)) + '</div><span class="t">' + fDT(j.at) + "</span></li>"; }).join("") + "</ul>"; }

/* lignes de BC (Suivi BC) pas encore livrées : comptées dans « Commandés non livrés » (les BL déjà reçus sont dans les entrées) */
function bcAttente() { if (!S.canDA || !S.bc) return [];
  const out = []; for (const x of S.bcl.values()) { const b = S.bc.get(x.bc); if (!b || b.solde) continue; const liv = livreBcl(x.id), reste = x.qte - liv; if (reste <= 0) continue;
    const l = S.daL.get(x.dal) || {}, d = S.da.get(b.da) || {}, i = (C && l.ref ? C.info(l.ref) : null) || {};
    out.push({ fromBc: b.id, cat: (d.type === "FILTRE" || d.type === "PDR" || d.type === "CONSOMMABLE" ? d.type : i.cat) || "FILTRE", date: b.date || d.date, ref: l.ref || l.designation, type: l.designation, engin: l.engin || "", dem: x.qte, liv, reste, bc: b.num, bl: blsOf(b.id).map(y => y.num).join(", ") }); }
  return out; }
const attActs = x => x.fromBc ? '<div class="rowact"><button class="btn small" data-act="bc-view" data-id="' + x.fromBc + '">Voir BC</button></div>' : rowActs("entree", x);

/* lignes de DA d'un engin encore à commander (DA en attente du N° ou numérotées, non clôturées) */
function daNonTraitees(code) { const out = [];
  for (const l of S.daL.values()) { const d = S.da.get(l.da); if (!d || d.cloture) continue; if (String(l.engin || d.engin || "") !== code) continue;
    const cmd = commandeDal(l.id), reste = Math.max(0, N(l.qte) - cmd); if (reste > 0) out.push({ d, l, cmd, reste }); }
  return out.sort((a, b) => (b.d.date || "").localeCompare(a.d.date || "") || b.d.id - a.d.id || a.l.id - b.l.id); }
/* dernière visite du site : enregistrée à l'ouverture puis toutes les 5 minutes tant que la page est affichée */
let visitT = 0;
function touchVisit() { if (!S.uid || Date.now() - visitT < 60e3) return; visitT = Date.now(); sb.rpc("touch_visit").then(() => {}, () => {}); }
setInterval(() => { if (!document.hidden) { visitT = 0; touchVisit(); } }, 5 * 60e3);
document.addEventListener("visibilitychange", () => { if (!document.hidden) touchVisit(); });

/* ---------- vues ---------- */
const VIEWS = {};
VIEWS.dash = { title: "Tableau de bord", body() {
  const att = C.ent.filter(e => e.reste > 0).concat(bcAttente()), news = newsList(), m0 = monthStart();
  const row = cat => { const L = C.lines.filter(l => l.cat === cat), rup = L.filter(l => l.statut === "RUPTURE").length, al = L.filter(l => l.statut === "ALERTE").length;
    const reste = att.filter(e => e.cat === cat).reduce((t, e) => t + e.reste, 0), mois = C.sor.filter(s => s.cat === cat && !s.tr && (s.date || "") >= m0).reduce((t, s) => t + N(s.qte), 0);
    return '<h3 class="kpi-title">' + catPill(cat) + " " + CATS[cat].label + '</h3><div class="kpis">' + kpi(CATS[cat].label + " en stock", nb(sumStock(L))) + kpi("Lignes de stock", nb(L.length)) + kpi("En rupture", nb(rup), "crit") +
      (cat !== "FILTRE" ? "" : kpi("En alerte", nb(al), "warn")) + kpi("Commandés non livrés", nb(reste), "acc") + kpi("Sortis ce mois", nb(mois)) + "</div>"; };
  const daN = S.canNumDA ? daPending().length : 0;
  let h = (daN ? '<div class="banner crit">🔔 ' + daN + " demande(s) d'achat en attente du N° DA. <button class=\"btn small\" data-view-go=\"da\">Ouvrir « Création DA »</button></div>" : "") + row("FILTRE") + row("PDR");
  h += '<div class="panel"><h3>Nouveautés ' + (S.lastSeen ? "depuis votre dernière visite <small>(" + fDT(S.lastSeen) + ")</small>" : "<small>des 7 derniers jours</small>") + '<button class="btn small" data-act="seen" style="margin-left:auto">Marquer comme lu</button></h3>' +
    (news.length ? '<div class="banner info">' + news.length + " action(s) de l'équipe.</div>" + feed(news.slice(0, 40)) : '<div class="empty">Aucune nouvelle action de l\'équipe.</div>') + "</div>";
  h += '<div class="grid2"><div class="panel"><h3>Activité récente <small>toute l\'équipe</small></h3>' + feed(S.journal.slice(0, 20)) + "</div>";
  h += '<div class="panel"><h3>Commandes en attente <small>' + att.length + " ligne(s) de BC</small></h3>" + table([{ h: "Cat.", f: e => catPill(e.cat) }, { h: "Date", f: e => fD(e.date) }, { h: "Référence", f: e => mono(e.ref) }, { h: "Engin", f: e => esc(e.engin || "Commun") },
    { h: "BC", n: 1, f: e => nb(e.dem) }, { h: "Livré", n: 1, f: e => nb(e.liv || 0) }, { h: "Reste", n: 1, f: e => '<span class="reste">' + nb(e.reste) + "</span>" }, { h: "N° BC", f: e => esc(e.bc) }], att.slice().reverse(), { limit: 15, empty: "Aucune commande en attente." }) + "</div></div>";
  const rup = C.lines.filter(l => l.statut === "RUPTURE");
  h += '<div class="panel"><h3>Ruptures <small>stock ≤ 0, filtres et PDR</small></h3>' + table([{ h: "Cat.", f: l => catPill(l.cat) }, { h: "Affectation", f: l => esc(l.engin || "Commun") }, { h: "Engin", f: l => esc(l.label) }, { h: "Référence", f: l => mono(l.ref) }, { h: "Désignation / type", f: l => esc(l.type) },
    { h: "Stock", n: 1, f: l => nb(l.stock) }, { h: "Dernière sortie", f: l => fD(l.lastS) }], rup, { limit: 40, empty: "Aucune rupture." }) + "</div>";
  return h; } };

VIEWS.journal = { title: "Journal d'activité",
  tools: () => '<div class="tools">' + searchF("j-q", S.f.jQ, "Référence, engin, BC, PDR…") +
    field("j-u", "Utilisateur", '<select id="j-u"><option value="">Tous</option>' + [...S.profiles.values()].map(p => '<option value="' + esc(p.id) + '">' + esc(p.nom || p.identifiant) + "</option>").join("") + "</select>") +
    field("j-t", "Type", '<select id="j-t"><option value="">Tous</option>' + Object.entries(TABLE_FR).map(([k, v]) => '<option value="' + k + '">' + v + "</option>").join("") + "</select>") + "</div>",
  bind() { $("#j-u").value = S.f.jUser; $("#j-t").value = S.f.jTab; $("#j-q").oninput = e => { S.f.jQ = e.target.value; render(); }; $("#j-u").onchange = e => { S.f.jUser = e.target.value; render(); }; $("#j-t").onchange = e => { S.f.jTab = e.target.value; render(); }; },
  body() { const q = norm(S.f.jQ); const r = S.journal.filter(j => (!S.f.jUser || j.user_id === S.f.jUser) && (!S.f.jTab || j.table_name === S.f.jTab) && (!q || norm(j.resume).includes(q)));
    return '<div class="more">' + r.length + " action(s) · 1 000 dernières actions conservées à l'écran</div>" + table([{ h: "Date", f: j => fDT(j.at) }, { h: "Utilisateur", f: j => who(j.user_id) }, { h: "Action", f: j => esc(ACT_FR[j.action] || j.action) },
      { h: "Sur", f: j => esc(TABLE_FR[j.table_name] || j.table_name) }, { h: "Détail", f: j => esc(j.resume) }], r, { limit: 400, empty: "Aucune action." }); } };

VIEWS.stock = { title: () => "Stock actuel" + (S.f.stockCat ? " – " + CATS[S.f.stockCat].label : ""),
  tools: () => catTabs(S.f.stockCat, true) + '<div class="tools">' + searchF("st-q", S.f.stockQ, "Référence, engin, désignation…") + field("st-s", "Statut", '<select id="st-s"><option value="">Tous</option><option>RUPTURE</option><option>ALERTE</option><option>OK</option></select>') + '<span class="grow"></span><button class="btn" data-act="xls-stock">Exporter Excel</button></div>',
  bind() { $("#st-s").value = S.f.stockSt; $("#st-q").oninput = e => { S.f.stockQ = e.target.value; render(); }; $("#st-s").onchange = e => { S.f.stockSt = e.target.value; render(); }; },
  rows() { const q = norm(S.f.stockQ); return C.lines.filter(l => (!S.f.stockCat || l.cat === S.f.stockCat) && (!S.f.stockSt || l.statut === S.f.stockSt) && (!q || norm(l.ref + " " + l.engin + " " + l.label + " " + l.type + " " + l.marque + " " + l.equiv).includes(q))); },
  body() { const r = this.rows(); return '<div class="more">' + r.length + " ligne(s) · " + nb(sumStock(r)) + " article(s) en stock · Stock = stock de départ + entrées livrées (BL) − sorties</div>" + table([
    { h: "Cat.", f: l => catPill(l.cat) }, { h: "Affectation", f: l => mono(l.engin || "Commun") }, { h: "Engin", f: l => esc(l.label) }, { h: "Référence", f: l => mono(l.ref) }, { h: "Désignation / type", f: l => esc(l.type) }, { h: "Marque", f: l => esc(l.marque) },
    { h: "Stock", n: 1, f: l => "<b>" + nb(l.stock) + "</b>" },
    { h: "Statut", f: l => pill(l.statut) }, { h: "Dern. entrée", f: l => fD(l.lastE) }, { h: "Dern. sortie", f: l => fD(l.lastS) }], r, { empty: "Aucune ligne." }); } };

VIEWS.entrees = { title: () => "Entrées – " + CATS[S.f.cat].label,
  tools: () => catTabs(S.f.cat) + '<div class="tools">' + searchF("en-q", S.f.entQ, "Réf., BC, BL, fournisseur, engin…") + field("en-s", "Livraison", '<select id="en-s"><option value="">Toutes</option><option value="att">Non livrées (reste &gt; 0)</option><option value="liv">Livrées</option></select>') +
    field("en-f", "Du", '<input id="en-f" type="date" value="' + esc(S.f.entFrom) + '">') + field("en-t", "Au", '<input id="en-t" type="date" value="' + esc(S.f.entTo) + '">') + '<span class="grow"></span><button class="btn" data-act="xls-ent">Exporter Excel</button>' +
    (S.canWrite ? '<button class="btn" data-act="imp-entrees">Importer Excel</button><button class="btn primary" data-act="new-entree">+ Nouvelle entrée</button>' : "") + "</div>",
  bind() { $("#en-s").value = S.f.entSt; ["en-q", "en-s", "en-f", "en-t"].forEach(id => $("#" + id).addEventListener(id === "en-q" ? "input" : "change", () => { S.f.entQ = $("#en-q").value; S.f.entSt = $("#en-s").value; S.f.entFrom = $("#en-f").value; S.f.entTo = $("#en-t").value; render(); })); },
  rows() { const q = norm(S.f.entQ); return C.ent.filter(e => e.cat === S.f.cat && inPeriod(e.date, S.f.entFrom, S.f.entTo) && (!S.f.entSt || (S.f.entSt === "att" ? e.reste > 0 : e.livre)) && (!q || norm([e.ref, e.type, e.marque, e.bc, e.bl, e.fourn, e.engin, e.obs].join(" ")).includes(q))).reverse(); },
  body() { const r = this.rows(), K = CATS[S.f.cat]; return '<div class="more">' + r.length + " ligne(s) · " + nb(r.reduce((t, e) => t + N(e.liv), 0)) + " " + K.many + " livré(e)s · reste à livrer " + nb(r.reduce((t, e) => t + e.reste, 0)) + ". Seule la quantité livrée (BL) entre dans le stock.</div>" + table([
    { h: "Date", f: e => fD(e.date) }, { h: "Référence", f: e => mono(e.ref) }, { h: K.type, f: e => esc(e.type) }, { h: "Marque", f: e => esc(e.marque) }, { h: "Qté BC", n: 1, f: e => nb(e.dem) }, { h: "Qté BL", n: 1, f: e => nb(e.liv) },
    { h: "Reste", n: 1, f: e => e.reste > 0 ? '<span class="reste">' + nb(e.reste) + "</span>" : "" }, { h: "N° BC", f: e => mono(e.bc) }, { h: "N° BL", f: e => mono(e.bl) }, { h: "Fournisseur", f: e => esc(e.fourn) }, { h: "Engin destinataire", f: e => esc(e.engin || "Stock commun") },
    { h: "Observations", f: e => esc(e.obs) }, { h: "Saisi par", f: e => who(e.createdBy) }, { h: "", f: e => rowActs("entree", e) }], r, { empty: "Aucune entrée de " + K.many + "." }); } };

VIEWS.sorties = { title: () => "Sorties – " + CATS[S.f.cat].label,
  tools: () => catTabs(S.f.cat) + '<div class="chips" style="margin:0 0 8px"><button type="button" class="btn small' + (S.f.sorMode !== "tr" ? " primary" : "") + '" data-act="so-mode" data-id="so">Sorties</button><button type="button" class="btn small' + (S.f.sorMode === "tr" ? " primary" : "") + '" data-act="so-mode" data-id="tr">⇄ Transferts vers autres chantiers</button></div>' +
    '<div class="tools">' + searchF("so-q", S.f.sorQ, S.f.sorMode === "tr" ? "Réf., N° bon, chantier…" : "Réf., engin, intervention…") + field("so-f", "Du", '<input id="so-f" type="date" value="' + esc(S.f.sorFrom) + '">') + field("so-t", "Au", '<input id="so-t" type="date" value="' + esc(S.f.sorTo) + '">') +
    '<span class="grow"></span><button class="btn" data-act="xls-sor">Exporter Excel</button>' + (S.canWrite ? (S.f.sorMode === "tr" ? "" : '<button class="btn" data-act="imp-sorties">Importer Excel</button>') + (S.isAdmin ? '<button class="btn" data-act="so-undo" title="Annuler une saisie, une modification ou une suppression de sortie">↶ Annuler une action</button>' : "") + '<button class="btn" data-act="new-transfert" title="Filtres ou PDR transférés à un autre chantier">⇄ Transfert</button><button class="btn primary" data-act="new-sortie">+ Nouvelle sortie</button>' : "") + "</div>",
  bind() { ["so-q", "so-f", "so-t"].forEach(id => $("#" + id).addEventListener(id === "so-q" ? "input" : "change", () => { S.f.sorQ = $("#so-q").value; S.f.sorFrom = $("#so-f").value; S.f.sorTo = $("#so-t").value; render(); })); },
  rows() { const q = norm(S.f.sorQ), tr = S.f.sorMode === "tr"; return C.sor.filter(s => s.cat === S.f.cat && !!s.tr === tr && inPeriod(s.date, S.f.sorFrom, S.f.sorTo) && (!q || norm([s.ref, s.engin, s.label, s.enginInit, s.intervention, s.atelier, s.obs, s.type, s.numTr, s.dest].join(" ")).includes(q))).reverse(); },
  body() { const r = this.rows(), K = CATS[S.f.cat];
    if (S.f.sorMode === "tr") return '<div class="more">' + r.length + " transfert(s) · " + nb(r.reduce((t, s) => t + N(s.qte), 0)) + " " + K.many + " transféré(e)s vers d'autres chantiers</div>" + table([
      { h: "Catégorie", f: s => catLbl(s.cat) }, { h: "Date", f: s => fD(s.date) }, { h: "N° bon transfert", f: s => mono(s.numTr) }, { h: "Référence", f: s => mono(s.ref) }, { h: "Désignation", f: s => esc(s.type) }, { h: "Qté", n: 1, f: s => "<b>" + nb(s.qte) + "</b>" },
      { h: "Code engin", f: s => s.enginInit ? mono(s.enginInit) : '<span class="muted">stock commun</span>' }, { h: "Chantier destination", f: s => "<b>" + esc(s.dest) + "</b>" }, { h: "Observation", f: s => esc(s.obs) },
      { h: "Saisi par", f: s => who(s.createdBy) }, { h: "", f: s => rowActs("sortie", s) + (S.isAdmin ? ' <button type="button" class="btn small" data-act="so-undo-row" data-id="' + s.id + '" title="Annuler la dernière action sur cette ligne (ajout ou modification)">↶ Annuler</button>' : "") }], r, { empty: "Aucun transfert de " + K.many + " vers un autre chantier." });
    return '<div class="more">' + r.length + " sortie(s) · " + nb(r.reduce((t, s) => t + N(s.qte), 0)) + " " + K.many + " sorti(e)s</div>" + table([
    { h: "Date", f: s => fD(s.date) }, { h: "Monté sur", f: s => mono(s.engin) }, { h: "Engin", f: s => s.engin ? esc(s.label) : "" }, { h: "Référence", f: s => mono(s.ref) }, { h: K.type, f: s => esc(s.type) }, { h: "Qté", n: 1, f: s => nb(s.qte) },
    { h: "Pris sur", f: s => mvtPill(s) }, { h: "Intervention", f: s => esc(s.intervention) }, { h: "Compteur", n: 1, f: s => nb(s.compteur) }, { h: "Atelier", f: s => esc(s.atelier) }, { h: "Observations", f: s => esc(s.obs) },
    { h: "Saisi par", f: s => who(s.createdBy) }, { h: "", f: s => rowActs("sortie", s) + (S.isAdmin ? ' <button type="button" class="btn small" data-act="so-undo-row" data-id="' + s.id + '" title="Annuler la dernière action sur cette ligne (ajout ou modification)">↶ Annuler</button>' : "") }], r, { empty: "Aucune sortie de " + K.many + "." }); } };

VIEWS.engin = { title: "Suivi par engin",
  tools: () => '<div class="tools">' + field("eg-q", "Code engin", '<input id="eg-q" list="dl-engins" placeholder="ex. 50406" value="' + esc(S.selEngin) + '">') + "</div>",
  bind() { $("#eg-q").addEventListener("change", e => { S.selEngin = e.target.value.trim(); render(); }); },
  body() { const code = S.selEngin; if (!code) return '<div class="empty">Choisissez un code engin pour voir son stock affecté (filtres et PDR), ses commandes non livrées, ses entrées et ses sorties.</div>';
    const e = C.engDer.get(code), L = C.lines.filter(l => l.engin === code), att = C.ent.filter(x => x.reste > 0 && String(x.engin || "") === code).concat(bcAttente().filter(x => x.engin === code));
    const so = C.sor.filter(s => s.engin === code || s.stockEng === code).slice().reverse(), en = C.ent.filter(x => String(x.engin || "") === code).slice().reverse(), own = so.filter(s => s.engin === code);
    const sumC = (arr, cat, f) => arr.filter(x => x.cat === cat).reduce((t, x) => t + f(x), 0);
    let h = '<div class="card-head"><span class="code">' + esc(code) + '</span><span class="desc">' + esc(e ? [e.designation, e.marque, e.modele].filter(Boolean).join(" ") : "⚠ Code absent de la liste des engins") + "</span>" + (e && e.serie ? '<span class="muted">N° série ' + esc(e.serie) + "</span>" : "") + "</div>";
    const rF = sumC(att, "FILTRE", x => x.reste), rP = sumC(att, "PDR", x => x.reste);
    h += (rF + rP) > 0 ? '<div class="banner crit">⚠ Commandé non livré pour cet engin : ' + nb(rF) + " filtre(s) · " + nb(rP) + " PDR · " + att.length + " ligne(s) de BC en attente</div>" : '<div class="banner ok">✔ Aucun filtre ni PDR commandé en attente de livraison pour cet engin</div>';
    h += '<div class="kpis">' + kpi("Filtres en stock affectés", nb(sumC(L, "FILTRE", l => l.stock))) + kpi("PDR en stock affectées", nb(sumC(L, "PDR", l => l.stock))) + kpi("Filtres montés (total)", nb(sumC(own, "FILTRE", s => N(s.qte)))) +
      kpi("PDR sorties (total)", nb(sumC(own, "PDR", s => N(s.qte)))) + kpi("Dernière vidange", e && e.lastVid ? fD(e.lastVid) : "–", "txt") + kpi("Prochaine vidange à", e && e.next ? nb(e.next) + " " + esc(e.unite || "") : "non calculée", "txt") + "</div>";
    if (e) { const R = e.refs || {}, names = { huile: "Huile moteur", gasoil: "Gasoil", separateur: "Séparateur d'eau", airP: "Air primaire", airS: "Air secondaire", hydraulique: "Hydraulique", transmission: "Transmission" };
      const chips = Object.keys(names).filter(k => R[k]).map(k => { const o = C.lineMap.get(KEY("FILTRE", R[k], code)), c = C.lineMap.get(KEY("FILTRE", R[k], "")); return '<span class="chip">' + names[k] + " <b>" + esc(R[k]) + "</b> · propre " + (o ? nb(o.stock) : "–") + " · commun " + (c ? nb(c.stock) : "–") + "</span>"; }).join("");
      if (chips) h += '<div class="panel"><h3>Filtres prévus dans la fiche engin</h3><div class="chips">' + chips + "</div></div>"; }
    h += '<div class="panel"><h3>Stock affecté à cet engin <small>filtres et PDR</small></h3>' + table([{ h: "Cat.", f: l => catPill(l.cat) }, { h: "Référence", f: l => mono(l.ref) }, { h: "Désignation / type", f: l => esc(l.type) }, { h: "Marque", f: l => esc(l.marque) }, { h: "Entrées", n: 1, f: l => nb(l.ent) },
      { h: "Sorties", n: 1, f: l => nb(l.sor) }, { h: "Stock", n: 1, f: l => "<b>" + nb(l.stock) + "</b>" }, { h: "Statut", f: l => pill(l.statut) }, { h: "Dern. sortie", f: l => fD(l.lastS) }], L, { empty: "Aucun stock affecté : les articles de cet engin sont pris sur le stock commun." }) + "</div>";
    h += '<div class="panel"><h3>Commandés non livrés <small>toutes dates</small></h3>' + table([{ h: "Cat.", f: x => catPill(x.cat) }, { h: "Date", f: x => fD(x.date) }, { h: "Référence", f: x => mono(x.ref) }, { h: "Désignation / type", f: x => esc(x.type) }, { h: "Qté BC", n: 1, f: x => nb(x.dem) }, { h: "Qté BL", n: 1, f: x => nb(x.liv || 0) },
      { h: "Reste", n: 1, f: x => '<span class="reste">' + nb(x.reste) + "</span>" }, { h: "N° BC", f: x => esc(x.bc) }, { h: "N° BL", f: x => esc(x.bl) || (x.fromBc ? '<span class="muted">en attente</span>' : "") }, { h: "", f: attActs }], att, { empty: "Aucune commande en attente." }) + "</div>";
    if (S.canDA) { const dn = daNonTraitees(code);
      h += '<div class="panel"><h3>DA non traitées <small>demandes d\'achat de cet engin pas encore commandées</small></h3>' + table([{ h: "Date DA", f: x => fD(x.d.date) }, { h: "N° DA", f: x => x.d.numero ? "<b>" + mono(x.d.numero) + "</b>" : '<span class="pill p-warn">En attente du N°</span>' },
        { h: "Type", f: x => daType(x.d) }, { h: "Objet DA", f: x => esc(x.d.objet) || '<span class="muted">–</span>' }, { h: "N° Poste", f: x => esc(x.l.poste) }, { h: "Désignation", f: x => esc(x.l.designation) }, { h: "Référence", f: x => mono(x.l.ref) },
        { h: "Qté DA", n: 1, f: x => nb(x.l.qte) }, { h: "Commandé", n: 1, f: x => nb(x.cmd) }, { h: "Reste à commander", n: 1, f: x => '<span class="reste">' + nb(x.reste) + "</span>" }, { h: "Unité", f: x => esc(x.l.unite) },
        { h: "Statut", f: x => !x.d.numero ? '<span class="pill p-warn">À numéroter</span>' : (x.cmd > 0 ? '<span class="pill p-acc">Partiellement commandée</span>' : '<span class="pill p-warn">À commander</span>') },
        { h: "", f: x => '<div class="rowact"><button class="btn small" data-act="da-view" data-id="' + x.d.id + '">Voir DA</button></div>' }], dn, { empty: "Aucune DA en cours pour cet engin." }) + "</div>"; }
    const mv = s => s.mvt === "sans" ? "Sans entrée en magasin" : (s.engin === code ? (s.stockEng === code ? "Propre stock" : (s.stockEng === "" ? "Stock commun" : "Emprunté au " + s.stockEng)) : "Prêté au " + s.engin);
    h += '<div class="panel"><h3>Sorties liées à cet engin <small>filtres et PDR montés sur lui ou pris sur son stock</small></h3>' + table([{ h: "Cat.", f: s => catPill(s.cat) }, { h: "Date", f: s => fD(s.date) }, { h: "Référence", f: s => mono(s.ref) }, { h: "Désignation / type", f: s => esc(s.type) }, { h: "Qté", n: 1, f: s => nb(s.qte) },
      { h: "Monté sur", f: s => esc(s.engin) }, { h: "Mouvement", f: s => esc(mv(s)) }, { h: "Intervention", f: s => esc(s.intervention) }, { h: "Compteur", n: 1, f: s => nb(s.compteur) }, { h: "Saisi par", f: s => who(s.createdBy) }], so, { limit: 80, empty: "Aucune sortie." }) + "</div>";
    h += '<div class="panel"><h3>Entrées pour cet engin</h3>' + table([{ h: "Cat.", f: x => catPill(x.cat) }, { h: "Date", f: x => fD(x.date) }, { h: "Référence", f: x => mono(x.ref) }, { h: "Désignation / type", f: x => esc(x.type) }, { h: "Qté BC", n: 1, f: x => nb(x.dem) }, { h: "Qté BL", n: 1, f: x => nb(x.liv) },
      { h: "N° BC", f: x => esc(x.bc) }, { h: "N° BL", f: x => esc(x.bl) }, { h: "Saisi par", f: x => who(x.createdBy) }], en, { limit: 60, empty: "Aucune entrée." }) + "</div>";
    const hc = [...S.hCon.values()].filter(c => c.engin === code).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    h += '<div class="panel"><h3>Huiles consommées <small>' + L_(hc.reduce((t, c) => t + c.qte, 0)) + " · " + hc.length + " intervention(s)</small></h3>" + table([{ h: "Date", f: c => fD(c.date) }, { h: "Huile", f: c => esc(c.huile) }, { h: "Entretien", f: c => esc(c.entretien) }, { h: "Qté", n: 1, f: c => L_(c.qte) }, { h: "Atelier", f: c => esc(c.atelier) }, { h: "Compteur", n: 1, f: c => nb(c.compteur) }], hc, { limit: 60, empty: "Aucune consommation d'huile enregistrée." }) + "</div>";
    return h; } };

VIEWS.ref = { title: "Recherche référence",
  tools: () => '<div class="tools">' + field("rf-q", "Référence (filtre ou PDR)", '<input id="rf-q" list="dl-refs" placeholder="ex. P550820" value="' + esc(S.selRef) + '">') + "</div>",
  bind() { $("#rf-q").addEventListener("change", e => { S.selRef = e.target.value.trim(); render(); }); },
  body() { const ref = S.selRef; if (!ref) return '<div class="empty">Choisissez une référence de filtre ou de pièce (PDR) pour voir son stock total, sa répartition par engin et les engins qui l\'ont reçue.</div>';
    const L = C.lines.filter(l => l.ref === ref), tot = L.reduce((t, l) => t + l.stock, 0), seuil = L.reduce((t, l) => t + l.seuil, 0), st = !L.length ? "–" : (tot <= 0 ? "RUPTURE" : (tot <= seuil ? "ALERTE" : "OK")), i = C.info(ref);
    const att = C.ent.filter(x => x.reste > 0 && String(x.ref) === ref).concat(bcAttente().filter(x => String(x.ref) === ref)), reste = att.reduce((t, x) => t + x.reste, 0), so = C.sor.filter(s => String(s.ref) === ref), prev = [...S.engins.values()].filter(e => Object.values(e.refs || {}).includes(ref));
    let h = '<div class="card-head">' + catPill(i.cat) + '<span class="code" style="font-family:var(--f-mono);font-size:26px">' + esc(ref) + '</span><span class="desc">' + esc(i.type || "Désignation non renseignée") + '</span><span class="muted">' + esc([i.marque, i.equiv && ("équiv. " + i.equiv)].filter(Boolean).join(" · ")) + "</span></div>";
    h += reste > 0 ? '<div class="banner crit">⚠ ' + nb(reste) + " article(s) de cette référence commandé(s) non livré(s) · " + att.length + " ligne(s) de BC en attente</div>" : '<div class="banner ok">✔ Aucune commande de cette référence en attente de livraison</div>';
    h += '<div class="kpis">' + kpi("Stock actuel total", nb(tot)) + '<div class="kpi"><b>' + (st === "–" ? "–" : pill(st)) + "</b><span>Statut global</span></div>" + kpi("Lignes d'affectation", nb(L.length)) + kpi("Entrés (livrés)", nb(L.reduce((t, l) => t + l.ent, 0))) +
      kpi("Sortis", nb(so.reduce((t, s) => t + N(s.qte), 0))) + (i.cat === "FILTRE" ? kpi("Engins qui la prévoient", nb(prev.length)) : "") + "</div>";
    h += '<div class="panel"><h3>Affectation du stock</h3>' + table([{ h: "Cat.", f: l => catPill(l.cat) }, { h: "Code engin", f: l => esc(l.engin || "Commun") }, { h: "Engin d'affectation", f: l => esc(l.label) }, { h: "Entrées", n: 1, f: l => nb(l.ent) }, { h: "Sorties", n: 1, f: l => nb(l.sor) },
      { h: "Stock", n: 1, f: l => "<b>" + nb(l.stock) + "</b>" }, { h: "Statut", f: l => pill(l.statut) }, { h: "Dern. entrée", f: l => fD(l.lastE) }, { h: "Dern. sortie", f: l => fD(l.lastS) }], L, { empty: "Cette référence n'a aucune ligne de stock." }) + "</div>";
    h += '<div class="panel"><h3>Commandes non livrées <small>toutes dates</small></h3>' + table([{ h: "Date", f: x => fD(x.date) }, { h: "Engin destinataire", f: x => esc(x.engin ? x.engin + " – " + C.label(x.engin) : "Stock commun") }, { h: "Qté BC", n: 1, f: x => nb(x.dem) }, { h: "Qté BL", n: 1, f: x => nb(x.liv || 0) },
      { h: "Reste", n: 1, f: x => '<span class="reste">' + nb(x.reste) + "</span>" }, { h: "N° BC", f: x => esc(x.bc) }, { h: "N° BL", f: x => esc(x.bl) || (x.fromBc ? '<span class="muted">en attente</span>' : "") }, { h: "", f: attActs }], att, { empty: "Aucune commande en attente." }) + "</div>";
    const by = new Map(); for (const s of so) { const o = by.get(s.engin) || { engin: s.engin, cat: s.cat, qte: 0, n: 0, last: "", emp: 0 }; o.qte += N(s.qte); o.n++; if ((s.date || "") > o.last) o.last = s.date; if (s.mvt === "emprunt") o.emp += N(s.qte); by.set(s.engin, o); }
    h += '<div class="panel"><h3>Engins sur lesquels cette référence a été montée</h3>' + table([{ h: "Code", f: o => esc(o.engin) }, { h: "Engin", f: o => esc(C.label(o.engin)) }, { h: "Qté sortie", n: 1, f: o => nb(o.qte) }, { h: "Nb sorties", n: 1, f: o => nb(o.n) }, { h: "Dernière", f: o => fD(o.last) },
      { h: "dont empruntés", n: 1, f: o => nb(o.emp) }, { h: "Stock propre", n: 1, f: o => { const l = C.lineMap.get(KEY(o.cat, ref, o.engin)); return l ? nb(l.stock) : '<span class="muted">pas de ligne</span>'; } },
      { h: "Prévu dans sa fiche ?", f: o => { const e = C.engMap.get(o.engin); return !e || o.cat !== "FILTRE" ? "" : (Object.values(e.refs || {}).includes(ref) ? "✔ Oui" : "Non"); } }], [...by.values()].sort((a, b) => b.qte - a.qte), { empty: "Jamais sortie." }) + "</div>";
    return h; } };

VIEWS.engins = { title: "Engins",
  tools: () => '<div class="tools">' + searchF("ge-q", S.f.engQ, "Code, désignation, référence…") + '<span class="grow"></span>' + (S.isAdmin ? '<button class="btn primary" data-act="new-engin">+ Nouvel engin</button>' : '<span class="pill p-info">Lecture seule</span>') + "</div>",
  bind() { $("#ge-q").oninput = e => { S.f.engQ = e.target.value; render(); }; },
  body() { const q = norm(S.f.engQ); const r = [...C.engDer.values()].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })).filter(e => !q || norm([e.code, e.designation, e.marque, e.modele, e.serie, ...Object.values(e.refs || {})].join(" ")).includes(q));
    return '<div class="more">' + r.length + " engin(s) dans la nomenclature (tous les engins passés sur le projet) · " + r.filter(e => S.inv.has(e.code)).length + " actuellement sur le chantier (Inventaire)</div>" + table([{ h: "Code", f: e => mono(e.code) }, { h: "Inventaire", f: e => S.inv.has(e.code) ? '<span class="pill p-ok">Sur chantier</span>' : '<span class="pill p-info">Sorti</span>' }, { h: "Désignation", f: e => esc(e.designation) }, { h: "Marque", f: e => esc(e.marque) }, { h: "Modèle", f: e => esc(e.modele) }, { h: "N° série", f: e => esc(e.serie) },
      { h: "Unité", f: e => esc(e.unite) }, { h: "Intervalle", n: 1, f: e => nb(e.intervalle) }, { h: "Huile", f: e => mono(e.refs.huile) }, { h: "Gasoil", f: e => mono(e.refs.gasoil) }, { h: "Air prim.", f: e => mono(e.refs.airP) }, { h: "Hydraul.", f: e => mono(e.refs.hydraulique) },
      { h: "Dern. vidange", f: e => fD(e.lastVid) }, { h: "Proch. vidange", n: 1, f: e => nb(e.next) }, { h: "", f: e => S.isAdmin ? '<div class="rowact"><button class="btn small" data-act="edit-engin" data-id="' + esc(e.code) + '">Modifier</button></div>' : "" }], r, { empty: "Aucun engin." }); } };

VIEWS.depart = { title: () => "Stock de départ" + (S.f.depCat ? " – " + CATS[S.f.depCat].label : ""),
  tools: () => catTabs(S.f.depCat, true) + '<div class="tools">' + searchF("sd-q", S.f.depQ, "Référence, engin, emplacement…") + '<span class="grow"></span>' + (S.isAdmin ? '<button class="btn" data-act="imp-depart">Importer Excel</button><button class="btn primary" data-act="new-dep">+ Ligne de stock</button>' : '<span class="pill p-info">Lecture seule</span>') + "</div>",
  bind() { $("#sd-q").oninput = e => { S.f.depQ = e.target.value; render(); }; },
  body() { const q = norm(S.f.depQ); const r = C.depart.filter(d => (!S.f.depCat || d.cat === S.f.depCat) && (!q || norm([d.ref, d.engin, d.type, d.marque, d.equiv, d.empl, d.obs].join(" ")).includes(q)));
    return '<div class="more">' + r.length + " ligne(s) · " + nb(r.reduce((t, d) => t + N(d.qte), 0)) + " article(s) à l'inventaire</div>" + table([{ h: "Cat.", f: d => catPill(d.cat) }, { h: "Date", f: d => fD(d.date) }, { h: "Code engin", f: d => esc(d.engin || "Commun") }, { h: "Référence", f: d => mono(d.ref) },
      { h: "Désignation / type", f: d => esc(d.type) }, { h: "Marque", f: d => esc(d.marque) }, { h: "Réf. équiv.", f: d => esc(d.equiv) }, { h: "Qté", n: 1, f: d => nb(d.qte) }, { h: "Emplacement", f: d => esc(d.empl) },
      { h: "", f: d => S.isAdmin ? '<div class="rowact"><button class="btn small" data-act="edit-dep" data-id="' + d.id + '">Modifier</button><button class="btn small danger" data-act="del-dep" data-id="' + d.id + '">Suppr.</button></div>' : "" }], r, { empty: "Aucune ligne." }); } };

VIEWS.params = { title: "Paramètres", body() { const P = S.params, ro = S.isAdmin ? "" : " readonly"; if (!P.huiles || !P.huiles.length) P.huiles = huilesList();
  const lst = (k, l) => '<div class="field full"><label for="pa-' + k + '">' + l + ' (une valeur par ligne)</label><textarea id="pa-' + k + '"' + ro + ">" + esc((P[k] || []).join("\n")) + "</textarea></div>";
  return '<div class="panel"><div class="fgrid">' + '<div class="field full"><label for="pa-nom">Nom du chantier</label><input id="pa-nom" value="' + esc(P.nom_chantier) + '"' + ro + "></div>" + lst("types", "Types de filtre") + lst("huiles", "Types d'huile") + lst("interventions", "Types d'intervention") + lst("ateliers", "Ateliers") + lst("unites", "Unités compteur") +
    '<div class="field"><label for="pa-seuil">Seuil d\'alerte par défaut – filtres</label><input id="pa-seuil" type="number" min="0" step="1" value="' + esc(P.seuil ?? 1) + '"' + ro + "></div>" +
    '<div class="field"><label for="pa-seuilh">Seuil d\'alerte huiles (fûts)</label><input id="pa-seuilh" type="number" min="0" step="1" value="' + esc(P.seuil_huile ?? 4) + '"' + ro + "></div>" +
    '<div class="field"><label for="pa-tolt">Tolérance écart totalisateur (%)</label><input id="pa-tolt" type="number" min="0" step="any" value="' + esc(P.tol_totalisateur ?? 2) + '"' + ro + '><div class="hint">Écart accepté entre les litres débités au pistolet et les litres des fûts sortis.</div></div>' +
    '<div class="field"><label for="pa-conth">Contenance des fûts d\'huile (un par ligne : Huile = litres)</label><textarea id="pa-conth" rows="6"' + ro + ">" + esc(huilesList().map(h => h + " = " + nb(hContStd(h)).replace(/[\u202f\u00a0]/g, "")).join("\n")) + '</textarea><div class="hint">Proposée par défaut dans les entrées de fûts, bons de sortie et fûts ouverts.</div></div>' +
    '<div class="field"><label for="pa-seuilsh">Seuils d\'alerte par huile (un par ligne : Huile = fûts)</label><textarea id="pa-seuilsh" rows="4"' + ro + ">" + esc(Object.entries(P.seuils_huile || {}).map(([k, v]) => k + " = " + v).join("\n")) + '</textarea><div class="hint">Les huiles absentes de la liste utilisent le seuil général.</div></div>' +
    '<div class="hint full">Une ligne de filtre passe en ALERTE quand stock ≤ seuil, sauf seuil propre saisi dans le stock de départ. Les PDR n\'ont pas de seuil : RUPTURE quand stock ≤ 0, sinon OK.</div></div>' +
    (S.isAdmin ? '<div class="actions"><button class="btn primary" data-act="save-params">Enregistrer les paramètres</button></div>' : '<p class="hint">Modification réservée aux administrateurs.</p>') + "</div>"; } };

const ROLE_FR = { admin: "Administrateur", gestionnaire: "Gestionnaire", magasinier: "Magasinier", saisie: "Saisie", consultation: "Consultation" };
VIEWS.users = { title: "Utilisateurs",
  tools: () => '<div class="tools"><span class="grow muted">Créez les comptes de l\'équipe : identifiant + mot de passe, et le rôle de chacun.</span><button class="btn primary" data-act="new-user">+ Nouveau compte</button></div>',
  body() { if (!S.isAdmin) return '<div class="empty">Réservé aux administrateurs.</div>';
    const act = new Map(); for (const j of S.journal) { if (!j.user_id) continue; const o = act.get(j.user_id) || { n: 0, last: "" }; o.n++; if (j.at > o.last) o.last = j.at; act.set(j.user_id, o); }
    const r = [...S.profiles.values()].sort((a, b) => (a.nom || "").localeCompare(b.nom || ""));
    return '<div class="panel"><h3>Rôles</h3><p class="muted" style="margin:0"><b>Administrateur</b> : tout (comptes, engins, stock de départ, paramètres, saisies de tous, demandes d\'achat) · <b>Gestionnaire</b> : crée les demandes d\'achat (DA) et consulte le stock · <b>Magasinier</b> : crée les DA, saisit le N° des DA, entrées et sorties · <b>Saisie</b> : entrées et sorties (filtres et PDR), modifie les siennes · <b>Consultation</b> : lecture seule (sans les DA).</p></div>' + table([
      { h: "Nom", f: p => who(p.id) }, { h: "Identifiant", f: p => mono(p.identifiant) }, { h: "Fonction", f: p => esc(p.fonction) }, { h: "Rôle", f: p => '<span class="role ' + (p.role === "admin" ? "admin" : "") + '">' + esc(ROLE_FR[p.role] || p.role) + "</span>" },
      { h: "État", f: p => p.actif ? '<span class="pill p-ok">Actif</span>' : '<span class="pill p-crit">Désactivé</span>' }, { h: "Actions (récentes)", n: 1, f: p => nb((act.get(p.id) || {}).n || 0) }, { h: "Dernière action", f: p => fDT((act.get(p.id) || {}).last) },
      { h: "Dernière entrée", f: p => p.last_visit ? fDT(p.last_visit) + ((Date.now() - Date.parse(p.last_visit)) < 6 * 60e3 ? ' <span class="pill p-ok">en ligne</span>' : "") : '<span class="muted">pas encore d\x27entrée</span>' }, { h: "", f: p => '<div class="rowact"><button class="btn small" data-act="edit-user" data-id="' + esc(p.id) + '">Modifier</button><button class="btn small" data-act="pw-user" data-id="' + esc(p.id) + '">Mot de passe</button></div>' }], r, { empty: "Aucun compte." }); } };

VIEWS.compte = { title: "Mon compte", body() { const m = S.me || {};
  return '<div class="grid2"><div class="panel"><h3>Mes informations</h3><p>' + who(S.uid) + "</p><p>Identifiant : " + mono(m.identifiant) + "<br>Rôle : <b>" + esc(ROLE_FR[m.role] || m.role) + "</b>" + (m.fonction ? "<br>Fonction : " + esc(m.fonction) : "") +
    '</p></div><div class="panel"><h3>Changer mon mot de passe</h3><div class="fgrid">' + field("pw1", "Nouveau mot de passe", '<input id="pw1" type="password" autocomplete="new-password">') + field("pw2", "Confirmer", '<input id="pw2" type="password" autocomplete="new-password">') +
    '</div><div class="err" id="pw-err"></div><div class="actions"><button class="btn primary" data-act="my-pw">Changer le mot de passe</button></div></div></div>' +
    '<div class="actions" style="justify-content:flex-start"><button class="btn danger" data-act="logout">Se déconnecter</button></div>'; } };

/* ---------- formulaires ---------- */
function modal(title, html, onSave, saveLabel, wide) {
  const ov = document.createElement("div"); ov.className = "overlay";
  ov.innerHTML = '<div class="modal' + (wide ? " wide" : "") + '" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><h3>' + esc(title) + '</h3><form id="mf" novalidate>' + html + '<div class="err" id="mf-err"></div><div class="actions"><button type="button" class="btn" id="mf-cancel">Annuler</button><button type="submit" class="btn primary" id="mf-save">' + esc(saveLabel || "Enregistrer") + "</button></div></form></div>";
  document.body.appendChild(ov); const onKey = e => { if (e.key === "Escape") close(); }; const close = () => { ov.remove(); document.removeEventListener("keydown", onKey); }; document.addEventListener("keydown", onKey);
  ov.querySelector("#mf-cancel").onclick = close; ov.addEventListener("mousedown", e => { if (e.target === ov) close(); });
  ov.querySelector("#mf").addEventListener("submit", async e => { e.preventDefault(); const btn = ov.querySelector("#mf-save"); if (btn.disabled) return; btn.disabled = true;
    try { const msg = await onSave(ov); if (msg) { ov.querySelector("#mf-err").textContent = msg; btn.disabled = false; } else close(); } catch (err) { ov.querySelector("#mf-err").textContent = errMsg(err); btn.disabled = false; } });
  const first = ov.querySelector("input:not([readonly]):not([type=file]),select,textarea"); first && first.focus(); return ov;
}
const fv = (ov, id) => { const el = ov.querySelector("#" + id); return el ? el.value.trim() : ""; };
const fnum = (ov, id) => { const v = fv(ov, id); return v === "" ? null : +v.replace(",", "."); };
const F = (id, label, input, cls) => '<div class="field' + (cls ? " " + cls : "") + '"><label for="' + id + '">' + label + "</label>" + input + "</div>";
const opts = (arr, sel) => arr.map(v => "<option" + (v === sel ? " selected" : "") + ">" + esc(v) + "</option>").join("");
const catSel = (id, v) => '<select id="' + id + '">' + Object.keys(CATS).map(k => '<option value="' + k + '"' + (catOf(v) === k ? " selected" : "") + ">" + catLbl(k) + "</option>").join("") + "</select>";
async function must(q) { const { data, error } = await q; if (error) throw error; return data; }

/* Désignation / type : liste imposée (Paramètres → Types de filtre) pour les filtres, saisie libre pour les PDR */
const filtreTypes = () => S.params.types || [];
const typeFieldHtml = (cat, v) => { if (cat !== "FILTRE" || !filtreTypes().length) return '<input id="f-type" list="dl-types" value="' + esc(v || "") + '">';
  return '<input id="f-type" data-strict="1" list="dl-ftypes" value="' + esc(v || "") + '" placeholder="Écrire ou choisir dans la liste" autocomplete="off"><datalist id="dl-ftypes">' + filtreTypes().map(x => '<option value="' + esc(x) + '">').join("") + "</datalist>"; };
const matchFiltreType = v => { const k = nh(v); return k ? filtreTypes().find(x => nh(x) === k) || null : ""; };
/* consommables : référence facultative → la désignation sert de référence ; champs propres aux filtres / PDR masqués */
const fldOf = (ov, id) => { const el = ov.querySelector("#" + id); return el && el.closest(".field"); };
const showF = (ov, ids, on) => ids.forEach(id => { const f = fldOf(ov, id); if (f) f.style.display = on ? "" : "none"; });
const setLbl = (ov, id, t) => { const f = fldOf(ov, id), l = f && f.querySelector("label"); if (l) l.textContent = t; };
/* retrouve la ligne de consommable d'après une désignation (même désignation ou même référence) */
const consoRef = des => { const k = nh(des); if (!k) return ""; const l = C.lines.find(x => x.cat === "CONSOMMABLE" && (nh(x.ref) === k || nh(x.type) === k)); return l ? l.ref : des.trim().toUpperCase(); };
function entreeForm(d, recv) { d = d || { date: today(), cat: S.f.cat }; const isNew = !d.id;
  const html = '<div class="fgrid">' + F("f-cat", "Catégorie", catSel("f-cat", d.cat)) + F("f-date", "Date", '<input id="f-date" type="date" value="' + esc(d.date) + '">') + F("f-ref", "Référence *", '<input id="f-ref" list="dl-refs" value="' + esc(d.ref) + '" autocomplete="off">') +
    F("f-type", "Désignation / type", '<span id="f-type-box">' + typeFieldHtml(d.cat, d.type) + "</span>") + F("f-marque", "Marque", '<input id="f-marque" list="dl-marques" value="' + esc(d.marque) + '">') + F("f-equiv", "Réf. équivalentes", '<input id="f-equiv" value="' + esc(d.equiv) + '">') +
    F("f-engin", "Engin destinataire (vide = stock commun)", '<input id="f-engin" list="dl-engins" value="' + esc(d.engin) + '">') + F("f-dem", "Qté demandée (BC)", '<input id="f-dem" type="number" min="0" step="any" inputmode="decimal" value="' + esc(d.dem ?? "") + '">') +
    F("f-liv", "Qté livrée (BL)", '<input id="f-liv" type="number" min="0" step="any" inputmode="decimal" value="' + esc(d.liv ?? "") + '"><div class="hint">Vide = pas encore livré. Livraison partielle : cumulez ici.</div>') +
    F("f-bc", "N° BC", '<input id="f-bc" value="' + esc(d.bc) + '">') + F("f-bl", "N° BL", '<input id="f-bl" value="' + esc(d.bl) + '">') + F("f-fourn", "Fournisseur", '<input id="f-fourn" list="dl-fourn" value="' + esc(d.fourn) + '">') + F("f-obs", "Observations", '<input id="f-obs" value="' + esc(d.obs) + '">', "full") + '<div class="hint full" id="f-info"></div></div>';
  const ov = modal(isNew ? "Nouvelle entrée" : (recv ? "Réception (BL)" : "Modifier l'entrée"), html, async ov => {
    const cso = fv(ov, "f-cat") === "CONSOMMABLE"; let ref = fv(ov, "f-ref");
    if (cso && !ref) { if (!fv(ov, "f-type")) return "Saisissez la référence ou la désignation du consommable."; ref = consoRef(fv(ov, "f-type")); }
    if (!ref) return "Saisissez la référence."; if (!fv(ov, "f-date")) return "Saisissez la date.";
    const ft = ov.querySelector("#f-type");
    if (fv(ov, "f-cat") === "FILTRE" && ft.dataset.strict) { const v = fv(ov, "f-type"), m = matchFiltreType(v);
      if (!v) return "Saisissez la désignation / type du filtre (choisissez-la dans la liste).";
      if (!m && v !== (d.type || "")) return "Désignation « " + v + " » non valide : choisissez une désignation de la liste (Paramètres → Types de filtre).";
      if (m) ft.value = m; }
    const dem = fnum(ov, "f-dem"), liv = fnum(ov, "f-liv"); if (dem === null && liv === null) return "Saisissez au moins la quantité demandée (BC) ou livrée (BL).";
    if ((dem !== null && dem < 0) || (liv !== null && liv < 0)) return "Les quantités ne peuvent pas être négatives.";
    const eng = cso ? "" : fv(ov, "f-engin"); if (eng && !C.engMap.has(eng)) return "Code engin inconnu : choisissez-le dans la liste (ou laissez vide pour le stock commun).";
    const row = { categorie: fv(ov, "f-cat"), date: fv(ov, "f-date"), ref, type: fv(ov, "f-type") || null, marque: fv(ov, "f-marque") || null, equiv: cso ? null : fv(ov, "f-equiv") || null, qte_bc: dem, qte_bl: liv, num_bc: fv(ov, "f-bc") || null, num_bl: fv(ov, "f-bl") || null, fournisseur: fv(ov, "f-fourn") || null, engin: eng || null, obs: fv(ov, "f-obs") || null };
    if (isNew) { applyRow("entrees", await must(sb.from("entrees").insert(row).select().single())); toast("Entrée enregistrée."); }
    else { const r = await must(sb.from("entrees").update(row).eq("id", d.id).select()); if (!r.length) return "Modification refusée : vos droits ne le permettent pas."; applyRow("entrees", r[0]); toast("Entrée modifiée."); }
  }, recv ? "Enregistrer la réception" : "Enregistrer");
  const upd = () => { const ref = fv(ov, "f-ref"), cat = fv(ov, "f-cat"), i = ref ? C.info(ref, cat) : null, box = ov.querySelector("#f-info");
    if (ref && i && (i.type || i.marque)) { if (!fv(ov, "f-type")) { const ft = ov.querySelector("#f-type"); if (!ft.dataset.strict || matchFiltreType(i.type)) ft.value = ft.dataset.strict ? matchFiltreType(i.type) : i.type; } if (!fv(ov, "f-marque")) ov.querySelector("#f-marque").value = i.marque; if (!fv(ov, "f-equiv")) ov.querySelector("#f-equiv").value = i.equiv; }
    const eng = fv(ov, "f-engin"), l = ref ? C.lineMap.get(KEY(cat, ref, eng)) : null;
    box.textContent = ref ? (l ? "Stock actuel de cette ligne (" + (eng || "commun") + ") : " + nb(l.stock) : "Nouvelle ligne de stock : elle sera créée à la première livraison.") : ""; };
  const eCat = () => { const c = fv(ov, "f-cat") === "CONSOMMABLE"; showF(ov, ["f-equiv", "f-engin"], !c); setLbl(ov, "f-ref", c ? "Référence (facultatif)" : "Référence *"); setLbl(ov, "f-type", c ? "Désignation *" : "Désignation / type"); };
  ov.querySelector("#f-cat").addEventListener("change", () => { const box = ov.querySelector("#f-type-box"), v = fv(ov, "f-type"); box.innerHTML = typeFieldHtml(fv(ov, "f-cat"), v); eCat(); }); eCat();
  ["f-ref", "f-engin", "f-cat"].forEach(id => ov.querySelector("#" + id).addEventListener("change", upd)); upd();
  if (recv) { const el = ov.querySelector("#f-liv"); el.focus(); el.select && el.select(); }
}

function sortieForm(d) { d = d || { date: today(), cat: S.f.cat, intervention: S.f.cat === "PDR" ? (S.params.interventions.find(x => /panne/i.test(x)) || S.params.interventions[0]) : (S.params.interventions[0] || "Vidange"), atelier: S.params.ateliers[0] || "", qte: 1 }; const isNew = !d.id;
  const html = '<div class="fgrid">' + F("s-cat", "Catégorie", catSel("s-cat", d.cat)) + F("s-date", "Date", '<input id="s-date" type="date" value="' + esc(d.date) + '">') + F("s-engin", "Code engin (monté sur) *", '<input id="s-engin" list="dl-engins" value="' + esc(d.engin) + '" autocomplete="off">') +
    F("s-ref", "Référence *", '<input id="s-ref" list="dl-refs" value="' + esc(d.ref) + '" autocomplete="off">') +
    F("s-des", "Désignation", '<input id="s-des" list="dl-conso" value="' + esc(d.cat === "CONSOMMABLE" ? C.info(d.ref || "", "CONSOMMABLE").type || "" : "") + '" autocomplete="off"><datalist id="dl-conso">' + [...new Set(C.lines.filter(l => l.cat === "CONSOMMABLE").map(l => l.type || l.ref).filter(Boolean))].sort().map(x => '<option value="' + esc(x) + '">').join("") + "</datalist>") + F("s-qte", "Quantité *", '<input id="s-qte" type="number" min="0" step="any" inputmode="decimal" value="' + esc(d.qte ?? 1) + '">') +
    F("s-init", "Engin initial (si article emprunté)", '<input id="s-init" list="dl-engins" value="' + esc(d.enginInit) + '"><div class="hint">Vide : propre stock de l\'engin, sinon stock commun.</div>') +
    F("s-cpt", "Compteur (h / km)", '<input id="s-cpt" type="number" min="0" step="1" inputmode="numeric" value="' + esc(d.compteur ?? "") + '">') + F("s-int", "Type d'intervention", '<select id="s-int">' + opts(S.params.interventions, d.intervention) + "</select>") +
    F("s-at", "Atelier", '<select id="s-at"><option value=""></option>' + opts(d.atelier && !S.params.ateliers.includes(d.atelier) ? S.params.ateliers.concat([d.atelier]) : S.params.ateliers, d.atelier) + "</select>") + F("s-obs", "Observations", '<input id="s-obs" value="' + esc(d.obs) + '">', "full") + '<div class="hint full" id="s-info"></div></div>';
  const ov = modal(isNew ? "Nouvelle sortie" : "Modifier la sortie", html, async ov => {
    const cso = fv(ov, "s-cat") === "CONSOMMABLE", eng = fv(ov, "s-engin"), qte = fnum(ov, "s-qte"), init = cso ? "" : fv(ov, "s-init"); let ref = fv(ov, "s-ref");
    if (cso && !ref) { if (!fv(ov, "s-des")) return "Saisissez la référence ou la désignation du consommable."; ref = consoRef(fv(ov, "s-des")); }
    if (cso ? (eng && !C.engMap.has(eng)) : (!eng || !C.engMap.has(eng))) return cso ? "Code engin inconnu : choisissez-le dans la liste ou laissez vide." : "Choisissez le code engin dans la liste."; if (!ref) return "Saisissez la référence."; if (!qte || qte <= 0) return "La quantité doit être supérieure à 0.";
    const row = { categorie: fv(ov, "s-cat"), date: fv(ov, "s-date"), engin: eng || null, engin_initial: init || null, compteur: cso ? null : fnum(ov, "s-cpt"), intervention: cso ? null : fv(ov, "s-int") || null, ref, qte, atelier: fv(ov, "s-at") || null, obs: fv(ov, "s-obs") || null };
    if (isNew) { applyRow("sorties", await must(sb.from("sorties").insert(row).select().single())); toast("Sortie enregistrée."); }
    else { const r = await must(sb.from("sorties").update(row).eq("id", d.id).select()); if (!r.length) return "Modification refusée : vos droits ne le permettent pas."; applyRow("sorties", r[0]); toast("Sortie modifiée."); } });
  const upd = () => { const cat = fv(ov, "s-cat"), cso = cat === "CONSOMMABLE", eng = fv(ov, "s-engin"), ref = fv(ov, "s-ref") || (cso && fv(ov, "s-des") ? consoRef(fv(ov, "s-des")) : ""), init = cso ? "" : fv(ov, "s-init"), box = ov.querySelector("#s-info");
    if (cso && fv(ov, "s-ref") && !fv(ov, "s-des")) ov.querySelector("#s-des").value = C.info(ref, cat).type || "";
    if (!ref || (!eng && !cso)) { box.textContent = ""; box.className = "hint full"; return; }
    let se = null; if (init) se = init; else if (C.base.has(KEY(cat, ref, eng))) se = eng; else if (C.base.has(KEY(cat, ref, ""))) se = "";
    const key = se === null ? null : KEY(cat, ref, se), l = key && C.lineMap.get(key), t = C.info(ref, cat).type;
    if (!key || !C.base.has(key)) { box.className = "hint full crit"; box.textContent = "⚠ Aucune entrée en magasin pour cet article" + (init ? " sur le stock de " + init : "") + " : la sortie sera signalée « sans entrée »."; }
    else { box.className = "hint full ok"; const src = se === "" ? "stock commun" : (se === eng ? "propre stock de " + eng : "stock de " + se); box.textContent = (t ? t + " · " : "") + "Pris sur le " + src + " · disponible : " + nb(l ? l.stock : 0); } };
  const sCat = () => { const c = fv(ov, "s-cat") === "CONSOMMABLE"; showF(ov, ["s-init", "s-cpt", "s-int"], !c); showF(ov, ["s-des"], c); setLbl(ov, "s-engin", c ? "Code engin (facultatif)" : "Code engin (monté sur) *"); setLbl(ov, "s-ref", c ? "Référence (facultatif)" : "Référence *"); };
  ov.querySelector("#s-cat").addEventListener("change", sCat); sCat();
  ["s-engin", "s-ref", "s-init", "s-cat", "s-des"].forEach(id => ov.querySelector("#" + id).addEventListener("change", upd)); upd();
}

/* transfert de filtres / PDR vers un autre chantier : sortie de stock sans engin monté (pris sur le stock d'un engin ou le stock commun) */
function transfertForm(d) { d = d || { date: today(), cat: S.f.cat, qte: 1 }; const isNew = !d.id;
  const dests = [...new Set(C.sor.filter(s => s.tr && s.dest).map(s => s.dest))].sort();
  const html = '<div class="fgrid">' + F("t-cat", "Catégorie", catSel("t-cat", d.cat)) + F("t-date", "Date *", '<input id="t-date" type="date" value="' + esc(d.date) + '">') + F("t-num", "N° bon transfert", '<input id="t-num" value="' + esc(d.numTr) + '">') +
    F("t-ref", "Référence *", '<input id="t-ref" list="dl-refs" value="' + esc(d.ref) + '" autocomplete="off">') + F("t-des", "Désignation", '<input id="t-des" readonly tabindex="-1" placeholder="remplie d\'après la référence">') +
    F("t-qte", "Quantité *", '<input id="t-qte" type="number" min="0" step="any" inputmode="decimal" value="' + esc(d.qte ?? 1) + '">') +
    F("t-eng", "Code engin (facultatif)", '<input id="t-eng" list="dl-engins" value="' + esc(d.enginInit) + '" autocomplete="off"><div class="hint">Stock de l\'engin d\'où sort l\'article. Vide : stock commun.</div>') +
    F("t-dest", "Chantier destination *", '<input id="t-dest" list="dl-tr-dest" value="' + esc(d.dest) + '" autocomplete="off"><datalist id="dl-tr-dest">' + dests.map(x => '<option value="' + esc(x) + '">').join("") + "</datalist>") +
    F("t-obs", "Observation", '<input id="t-obs" value="' + esc(d.obs) + '">', "full") + '<div class="hint full" id="t-info"></div></div>';
  const engOf = ov => fv(ov, "t-eng").split(/\s+[–-]\s+/)[0].trim();
  const ov = modal(isNew ? "Transfert vers un autre chantier" : "Modifier le transfert", html, async ov => {
    const ref = fv(ov, "t-ref"), qte = fnum(ov, "t-qte"), eng = engOf(ov), dest = fv(ov, "t-dest"), date = fv(ov, "t-date");
    if (!date) return "Saisissez la date."; if (!ref) return "Saisissez la référence."; if (!qte || qte <= 0) return "La quantité doit être supérieure à 0."; if (!dest) return "Saisissez le chantier de destination.";
    const row = { categorie: fv(ov, "t-cat"), date, engin: null, engin_initial: eng || null, ref, qte, transfert: true, num_transfert: fv(ov, "t-num") || null, chantier_dest: dest, intervention: "Transfert", compteur: null, atelier: null, obs: fv(ov, "t-obs") || null };
    if (isNew) { applyRow("sorties", await must(sb.from("sorties").insert(row).select().single())); toast("Transfert enregistré : " + nb(qte) + " × " + ref + " vers " + dest + "."); }
    else { const r = await must(sb.from("sorties").update(row).eq("id", d.id).select()); if (!r.length) return "Modification refusée : vos droits ne le permettent pas."; applyRow("sorties", r[0]); toast("Transfert modifié."); }
    S.f.sorMode = "tr"; if (S.view === "sorties") render(true); });
  const upd = () => { const ref = fv(ov, "t-ref"), cat = fv(ov, "t-cat"), eng = engOf(ov), box = ov.querySelector("#t-info");
    ov.querySelector("#t-des").value = ref ? C.info(ref, cat).type || "" : ""; if (!ref) { box.textContent = ""; box.className = "hint full"; return; }
    const l = C.lineMap.get(KEY(cat, ref, eng)), dispo = l ? l.stock + (d.id && d.tr && d.ref === ref && (d.enginInit || "") === eng ? N(d.qte) : 0) : 0, q = fnum(ov, "t-qte") || 0;
    if (!l) { box.className = "hint full crit"; box.textContent = "⚠ Aucun stock de cet article sur le " + (eng ? "stock de l'engin " + eng : "stock commun") + "."; }
    else { box.className = "hint full " + (q > dispo ? "crit" : "ok"); box.textContent = "Pris sur le " + (eng ? "stock de l'engin " + eng : "stock commun") + " · disponible : " + nb(dispo) + (q > dispo ? " ⚠ quantité supérieure au stock" : ""); } };
  ["t-ref", "t-cat", "t-eng", "t-qte"].forEach(id => ov.querySelector("#" + id).addEventListener("change", upd)); ov.querySelector("#t-qte").addEventListener("input", upd); upd();
}
function enginForm(code) { const e = code ? S.engins.get(code) : { refs: {} }; if (!e) return; const R = e.refs || {}, isNew = !code;
  const r = (k, l) => F("g-" + k, l, '<input id="g-' + k + '" list="dl-refs" value="' + esc(R[k]) + '">');
  const html = '<div class="fgrid">' + F("g-code", "Code engin *", '<input id="g-code" value="' + esc(e.code) + '"' + (isNew ? "" : " readonly") + ">") + F("g-des", "Désignation", '<input id="g-des" value="' + esc(e.designation) + '">') +
    F("g-mar", "Marque", '<input id="g-mar" value="' + esc(e.marque) + '">') + F("g-mod", "Modèle", '<input id="g-mod" value="' + esc(e.modele) + '">') + F("g-ser", "N° série / immatriculation", '<input id="g-ser" value="' + esc(e.serie) + '">') +
    F("g-uni", "Unité compteur", '<select id="g-uni"><option value=""></option>' + opts(S.params.unites.length ? S.params.unites : ["h", "km"], e.unite) + "</select>") + F("g-int", "Intervalle vidange", '<input id="g-int" type="number" min="0" value="' + esc(e.intervalle ?? "") + '">') +
    r("huile", "Réf. huile moteur") + r("gasoil", "Réf. gasoil") + r("separateur", "Réf. séparateur d'eau") + r("airP", "Réf. air primaire") + r("airS", "Réf. air secondaire") + r("hydraulique", "Réf. hydraulique") + r("transmission", "Réf. transmission") + "</div>";
  modal(isNew ? "Nouvel engin" : "Modifier l'engin " + code, html, async ov => { const c = fv(ov, "g-code"); if (!c) return "Saisissez le code engin."; if (isNew && S.engins.has(c)) return "Ce code engin existe déjà.";
    const row = { code: c, designation: fv(ov, "g-des") || null, marque: fv(ov, "g-mar") || null, modele: fv(ov, "g-mod") || null, serie: fv(ov, "g-ser") || null, unite: fv(ov, "g-uni") || null, intervalle: fnum(ov, "g-int"),
      ref_huile: fv(ov, "g-huile") || null, ref_gasoil: fv(ov, "g-gasoil") || null, ref_separateur: fv(ov, "g-separateur") || null, ref_air_p: fv(ov, "g-airP") || null, ref_air_s: fv(ov, "g-airS") || null, ref_hydraulique: fv(ov, "g-hydraulique") || null, ref_transmission: fv(ov, "g-transmission") || null };
    applyRow("engins", await must(isNew ? sb.from("engins").insert(row).select().single() : sb.from("engins").update(row).eq("code", c).select().single())); toast("Engin enregistré."); }); }

function depForm(id) { const l = id ? S.depart.get(+id) : { date: today(), cat: S.f.depCat || "FILTRE" }; if (!l) return;
  const html = '<div class="fgrid">' + F("d-cat", "Catégorie", catSel("d-cat", l.cat)) + F("d-date", "Date d'inventaire", '<input id="d-date" type="date" value="' + esc(l.date) + '">') + F("d-eng", "Code engin (vide = stock commun)", '<input id="d-eng" list="dl-engins" value="' + esc(l.engin) + '">') +
    F("d-ref", "Référence *", '<input id="d-ref" list="dl-refs" value="' + esc(l.ref) + '">') + F("d-type", "Désignation / type", '<input id="d-type" list="dl-types" value="' + esc(l.type) + '">') + F("d-mar", "Marque", '<input id="d-mar" list="dl-marques" value="' + esc(l.marque) + '">') +
    F("d-eq", "Réf. équivalentes", '<input id="d-eq" value="' + esc(l.equiv) + '">') + F("d-qte", "Quantité en stock", '<input id="d-qte" type="number" min="0" step="any" value="' + esc(l.qte ?? 0) + '">') + F("d-min", "Stock minimum (seuil, filtres uniquement)", '<input id="d-min" type="number" min="0" step="any" value="' + esc(l.min ?? "") + '">') +
    F("d-emp", "Emplacement magasin", '<input id="d-emp" value="' + esc(l.empl) + '">') + F("d-obs", "Observations", '<input id="d-obs" value="' + esc(l.obs) + '">') + "</div>";
  modal(id ? "Modifier la ligne de stock de départ" : "Nouvelle ligne de stock de départ", html, async ov => { const ref = fv(ov, "d-ref"); if (!ref) return "Saisissez la référence."; const eng = fv(ov, "d-eng");  // un code absent de la liste des engins est accepté
    const row = { categorie: fv(ov, "d-cat"), date_inv: fv(ov, "d-date") || null, engin: eng || null, ref, type: fv(ov, "d-type") || null, marque: fv(ov, "d-mar") || null, equiv: fv(ov, "d-eq") || null, qte: fnum(ov, "d-qte") || 0, stock_min: fnum(ov, "d-min"), emplacement: fv(ov, "d-emp") || null, obs: fv(ov, "d-obs") || null };
    applyRow("stock_depart", await must(id ? sb.from("stock_depart").update(row).eq("id", +id).select().single() : sb.from("stock_depart").insert(row).select().single())); toast("Stock de départ enregistré." + (eng && !C.engMap.has(eng) ? " Le code engin " + eng + " n'est pas dans la liste des engins : pensez à créer sa fiche." : "")); }); }

/* ---------- import Excel ---------- */
const nh = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const IMPORT = {
  entrees: { table: "entrees", title: "Importer des entrées", need: "write",
    cols: [["cat", "Catégorie", ["categorie", "cat", "famille"]], ["date", "Date", ["date", "datereception", "datebl"]], ["ref", "Référence", ["reference", "ref", "referencefiltre", "referencepiece", "refpiece", "refpdr", "codearticle", "article"]],
      ["type", "Désignation / type", ["designation", "type", "typedefiltre", "libelle", "desig", "designationdelapiece"]], ["marque", "Marque", ["marque", "fabricant"]], ["equiv", "Réf. équivalentes", ["refequivalentes", "refequivalente", "equivalence", "equiv", "refequiv"]],
      ["dem", "Qté demandée (BC)", ["qtedemandeebc", "qtedemandee", "qtebc", "quantitedemandee", "qtecommandee", "quantitecommandee"]], ["liv", "Qté livrée (BL)", ["qtelivreebl", "qtelivree", "qtebl", "quantitelivree", "quantite", "qte"]],
      ["bc", "N° BC", ["nbc", "numbc", "numerobc", "bc", "bondecommande", "nbondecommande"]], ["bl", "N° BL", ["nbl", "numbl", "numerobl", "bl", "bondelivraison", "nbondelivraison"]], ["fourn", "Fournisseur", ["fournisseur", "fournisseurs", "frs", "fourn", "nomfournisseur"]],
      ["engin", "Engin destinataire", ["engindestinataireaffectation", "engindestinataire", "codeengin", "engin", "affectation"]], ["obs", "Observations", ["observations", "observation", "obs", "remarque", "remarques", "commentaire"]]],
    example: [["Filtre", "08/10/2026", "P550820", "FILTRE A HUILE", "DONALDSON", "", 5, 5, "4400044415", "BL-1201", "50406", "Exemple – à supprimer"], ["PDR", "08/10/2026", "4130000418", "COURROIE ALTERNATEUR", "SDLG", "", 2, 1, "4400044420", "BL-1202", "44645", "Exemple – à supprimer"]] },
  sorties: { table: "sorties", title: "Importer des sorties", need: "write",
    cols: [["cat", "Catégorie", ["categorie", "cat", "famille"]], ["date", "Date", ["date", "datesortie"]], ["engin", "Code engin (monté sur)", ["codeenginmontesur", "codeengin", "montesur", "engin", "enginmontesur"]],
      ["enginInit", "Engin initial", ["engininitialaffectationdufiltre", "engininitial", "enginpreteur", "engindorigine"]], ["compteur", "Compteur (h / km)", ["compteurhkm", "compteur", "heures", "km", "index"]],
      ["intervention", "Type d'intervention", ["typedintervention", "typeintervention", "intervention", "motif"]], ["ref", "Référence", ["reference", "ref", "referencefiltre", "referencepiece", "refpiece", "refpdr", "codearticle", "article"]],
      ["qte", "Quantité", ["quantite", "qte", "qtesortie"]], ["atelier", "Atelier", ["atelier"]], ["obs", "Observations", ["observations", "observation", "obs", "remarque", "remarques", "commentaire"]]],
    example: [["Filtre", "08/10/2026", "50406", "", 152300, "Vidange", "P550820", 1, "ATELIER FIXE", "Exemple – à supprimer"], ["PDR", "08/10/2026", "44645", "", 8350, "Remplacement sur panne", "4130000418", 1, "ATELIER MOBILE", "Exemple – à supprimer"]] },
  depart: { table: "stock_depart", title: "Importer le stock de départ", need: "admin",
    cols: [["cat", "Catégorie", ["categorie", "cat", "famille"]], ["date", "Date d'inventaire", ["datedinventaire", "dateinventaire", "date"]], ["engin", "Code engin (vide = commun)", ["codeenginaffectation", "codeengin", "engin", "affectation"]],
      ["ref", "Référence", ["reference", "ref", "referencefiltre", "referencepiece", "refpiece", "refpdr", "codearticle", "article"]], ["type", "Désignation / type", ["designation", "type", "typedefiltre", "libelle"]], ["marque", "Marque", ["marque", "fabricant"]],
      ["equiv", "Réf. équivalentes", ["refequivalentes", "refequivalente", "equivalence", "equiv"]], ["qte", "Quantité en stock", ["quantiteenstock", "quantite", "qte", "stock"]], ["min", "Stock minimum (seuil)", ["stockminimumseuil", "stockminimum", "seuil", "stockmin", "min"]],
      ["empl", "Emplacement magasin", ["emplacementmagasin", "emplacement"]], ["obs", "Observations", ["observations", "observation", "obs", "remarque"]]],
    example: [["PDR", "09/10/2026", "", "4130000418", "COURROIE ALTERNATEUR", "SDLG", "", 4, 1, "Rayon B2", "Exemple – à supprimer"]] },
  h_ent: { table: "huile_entrees", title: "Importer des entrées de fûts d'huile", need: "write", oil: true, req: ["huile"],
    cols: [["date", "Date", ["date", "datebl", "datereception"]], ["huile", "Type d'huile", ["typedhuile", "typehuile", "huile", "produit", "designation"]], ["bc", "Fûts demandés (BC)", ["futsdemandesbc", "futsdemandes", "futsbc", "qtebc", "qtedemandee", "nbfutsbc"]],
      ["bl", "Fûts livrés (BL)", ["futslivresbl", "futslivres", "futsbl", "qtebl", "qtelivree", "nbfutsbl", "futs", "nbfuts", "quantite"]], ["cont", "Litres par fût", ["litresparfut", "contenance", "contenancedunfut", "litres", "capacite"]],
      ["nbc", "N° BC", ["nbc", "numbc", "numerobc", "bc", "bondecommande"]], ["nbl", "N° BL", ["nbl", "numbl", "numerobl", "bl", "bondelivraison"]], ["fourn", "Fournisseur", ["fournisseur", "frs"]], ["obs", "Observations", ["observations", "observation", "obs", "remarque"]]],
    example: [["20/10/2026", "AW68", 4, 4, 208, "4400050001", "BL-500", "FOURNISSEUR X", "Exemple – à supprimer"]],
    help: ["1. Une ligne par livraison (ou commande). Gardez la ligne d'en-têtes.", "2. Type d'huile : exactement un type de la liste des Paramètres (ex. LA-3 15W40, AW68, ATF…).", "3. Fûts livrés (BL) vides = commande pas encore livrée. Litres par fût vide = 208.", "4. Supprimez la ligne d'exemple avant l'import."] },
  h_sor: { table: "huile_sorties", title: "Importer des bons de sortie d'huile", need: "write", oil: true, req: ["huile", "futs", "atelier"],
    cols: [["date", "Date", ["date", "datesortie"]], ["nbs", "N° bon de sortie", ["nbondesortie", "bondesortie", "nbs", "numbs", "numerobs", "bs"]], ["huile", "Type d'huile", ["typedhuile", "typehuile", "huile", "produit"]],
      ["atelier", "Atelier", ["atelier", "destination"]], ["futs", "Nombre de fûts", ["nombredefuts", "nbfuts", "futs", "quantite", "qte"]], ["cont", "Litres par fût", ["litresparfut", "contenance", "litres"]], ["tot", "Qté totalisateur", ["qtetotalisateur", "totalisateur", "indextotalisateur", "compteurpistolet", "index"]], ["obs", "Observations", ["observations", "observation", "obs", "remarque"]]],
    example: [["20/10/2026", "BS-0001", "AW68", "ATELIER FIXE", 1, 208, 15230, "Exemple – à supprimer"]],
    help: ["1. Une ligne par bon de sortie (fût(s) sorti(s) du magasin vers un atelier).", "2. Atelier : ATELIER FIXE ou ATELIER MOBILE (liste des Paramètres).", "3. Litres par fût vide = 208. Qté totalisateur : index du pistolet de l'atelier relevé à la mise en place du fût (facultatif).", "4. Supprimez la ligne d'exemple avant l'import."] },
  h_con: { table: "huile_conso", title: "Importer des consommations d'huile", need: "write", oil: true, req: ["engin", "huile", "entretien", "qte", "atelier"],
    cols: [["date", "Date", ["date", "dateintervention"]], ["engin", "Code engin", ["codeengin", "engin", "code"]], ["huile", "Type d'huile", ["typedhuile", "typehuile", "huile", "produit"]],
      ["entretien", "Type d'entretien", ["typedentretien", "typeentretien", "entretien", "intervention", "motif"]], ["qte", "Quantité (litres)", ["quantitelitres", "quantite", "qte", "litres", "qtel"]],
      ["atelier", "Atelier", ["atelier"]], ["equipe", "Équipe (Jour / Nuit)", ["equipe", "equipejournuit", "shift", "poste"]], ["compteur", "Compteur (h / km)", ["compteurhkm", "compteur", "heures", "km", "index"]], ["obs", "Observations", ["observations", "observation", "obs", "remarque"]]],
    example: [["20/10/2026", "31500", "LA-3 15W40", "Vidange", 18, "ATELIER MOBILE G", "Nuit", 1250, "Exemple – à supprimer"]],
    help: ["1. Une ligne par ajout d'huile sur un engin.", "2. Type d'entretien : Vidange, Fuite ou Remise à niveau.", "3. Code engin : celui de la liste des engins. Atelier : ATELIER FIXE, ATELIER MOBILE G ou ATELIER MOBILE P.", "4. Équipe : Jour ou Nuit (vide = Jour).", "5. Supprimez la ligne d'exemple avant l'import."] }
};
const matchHuile = v => { const k = nh(v); if (!k) return ""; return huilesList().find(h => nh(h) === k) || huilesList().find(h => nh(h).replace(/^la3/, "") === k.replace(/^la3/, "")) || null; };
const matchAtelier = v => { const k = nh(v), L = S.params.ateliers || ["ATELIER FIXE", "ATELIER MOBILE G", "ATELIER MOBILE S"]; if (!k) return ""; return L.find(a => nh(a) === k) || L.find(a => nh(a).includes(k) || k.includes(nh(a).replace(/^atelier/, ""))) || null; };
const matchEntretien = v => { const k = nh(v); if (!k) return ""; if (k.startsWith("vid")) return "Vidange"; if (k.startsWith("fui")) return "Fuite"; if (k.includes("niveau") || k.startsWith("appoint") || k.startsWith("remise")) return "Remise à niveau"; return null; };
function buildOilRow(kind, g) {
  const errs = [], warns = [], dt = pDate(g("date")); if (dt.err) errs.push(dt.err); if (dt.warn) warns.push(dt.warn);
  const hu = matchHuile(g("huile")); if (!hu) errs.push(hu === "" ? "type d'huile vide" : "huile « " + pStr(g("huile")) + " » inconnue");
  let row;
  if (kind === "h_ent") { const bc = pNum(g("bc")), bl = pNum(g("bl")), cont = pNum(g("cont"));
    if (Number.isNaN(bc) || Number.isNaN(bl)) errs.push("nombre de fûts non numérique"); else if (bc === null && bl === null) errs.push("aucun nombre de fûts (BC ou BL)"); else if ((bc ?? 0) < 0 || (bl ?? 0) < 0) errs.push("nombre négatif");
    if (Number.isNaN(cont) || (cont !== null && cont <= 0)) errs.push("litres par fût invalide");
    row = { date: dt.v, huile: hu, futs_bc: Number.isNaN(bc) ? null : bc, futs_bl: Number.isNaN(bl) ? null : bl, contenance: cont > 0 ? cont : 208, num_bc: pStr(g("nbc")) || null, num_bl: pStr(g("nbl")) || null, fournisseur: pStr(g("fourn")) || null, obs: pStr(g("obs")) || null };
    if (!errs.length && [...S.hEnt.values()].some(e => e.date === dt.v && e.huile === hu && N(e.bl) === N(bl) && (e.numBl || "") === (row.num_bl || ""))) warns.push("doublon possible (déjà saisi)");
    return { row, errs, warns, ref: hu, info: nb(bc) + " / " + nb(bl) + " fût(s)" }; }
  if (kind === "h_sor") { const n = pNum(g("futs")), cont = pNum(g("cont")), at = matchAtelier(g("atelier"));
    const tot = pNum(g("tot")); if (Number.isNaN(tot) || (tot !== null && tot < 0)) errs.push("qté totalisateur invalide");
    if (n === null || Number.isNaN(n) || n <= 0) errs.push("nombre de fûts invalide"); if (!at) errs.push(at === "" ? "atelier vide" : "atelier « " + pStr(g("atelier")) + " » inconnu"); if (Number.isNaN(cont) || (cont !== null && cont <= 0)) errs.push("litres par fût invalide");
    row = { date: dt.v, huile: hu, atelier: at, futs: n, contenance: cont > 0 ? cont : 208, totalisateur: Number.isNaN(tot) ? null : tot, num_bs: pStr(g("nbs")) || null, obs: pStr(g("obs")) || null };
    if (!errs.length && [...S.hSor.values()].some(x => x.date === dt.v && x.huile === hu && x.futs === n && x.atelier === at && (x.numBs || "") === (row.num_bs || ""))) warns.push("doublon possible (déjà saisi)");
    return { row, errs, warns, ref: hu, info: nb(n) + " fût(s) → " + (at || "?") }; }
  const atRaw = pStr(g("atelier")), nuitAt = /nuit/i.test(atRaw), eng = pStr(g("engin")), q = pNum(g("qte")), en = matchEntretien(g("entretien")), at = nuitAt ? matchAtelier("ATELIER MOBILE G") : matchAtelier(g("atelier")), cpt = pNum(g("compteur"));
  const eqRaw = nh(g("equipe")), equipe = nuitAt || /nuit|^n$/.test(eqRaw) ? "NUIT" : "JOUR";
  if (!eng) errs.push("code engin vide"); else if (!C.engMap.has(eng)) errs.push("engin " + eng + " inconnu");
  if (!en) errs.push(en === "" ? "type d'entretien vide" : "entretien « " + pStr(g("entretien")) + " » inconnu (Vidange, Fuite, Remise à niveau)");
  if (q === null || Number.isNaN(q) || q <= 0) errs.push("quantité invalide"); if (!at) errs.push(at === "" ? "atelier vide" : "atelier « " + pStr(g("atelier")) + " » inconnu"); if (Number.isNaN(cpt)) errs.push("compteur non numérique");
  row = { date: dt.v, engin: eng, huile: hu, entretien: en, qte: q, atelier: at, equipe, compteur: Number.isNaN(cpt) ? null : cpt, obs: pStr(g("obs")) || null };
  if (!errs.length && [...S.hCon.values()].some(c => c.date === dt.v && c.engin === eng && c.huile === hu && c.qte === q && c.entretien === en)) warns.push("doublon possible (déjà saisi)");
  return { row, errs, warns, ref: hu, info: eng + " · " + (en || "?") + " · " + nb(q) + " L" };
}
function matchCols(headers, cols) {
  const map = {}, used = new Set(), hs = headers.map(nh);
  for (const [k, , syn] of cols) { const i = hs.findIndex((h, j) => !used.has(j) && syn.includes(h)); if (i >= 0) { map[k] = i; used.add(i); } }
  for (const [k, , syn] of cols) { if (k in map) continue; const i = hs.findIndex((h, j) => !used.has(j) && h && syn.some(s => s.length >= 4 && h.startsWith(s))); if (i >= 0) { map[k] = i; used.add(i); } }
  return map;
}
function pDate(v) {
  if (v === "" || v === null || v === undefined) return { v: today(), warn: "date vide → aujourd'hui" };
  if (v instanceof Date && !isNaN(v)) return { v: ymd(new Date(v.getTime() + 12 * 3600e3)) };
  if (typeof v === "number" && v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return { v: d.toISOString().slice(0, 10) }; }
  const s = String(v).trim(); let m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; const d = new Date(y, +m[2] - 1, +m[1]); if (d.getMonth() === +m[2] - 1) return { v: ymd(d) }; }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return { v: m[1] + "-" + m[2] + "-" + m[3] };
  return { err: "date illisible (« " + s + " »)" };
}
const pNum = v => { if (v === "" || v === null || v === undefined) return null; if (typeof v === "number") return v; const x = parseFloat(String(v).replace(/\s/g, "").replace(",", ".")); return isFinite(x) ? x : NaN; };
const pStr = v => { if (v === null || v === undefined) return ""; if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v); return String(v).trim(); };
const pCat = (v, def) => { const s = nh(v); if (!s) return def; if (s.startsWith("pdr") || s.startsWith("piece") || s.includes("rechange")) return "PDR"; if (s.startsWith("filt")) return "FILTRE"; if (s.startsWith("conso")) return "CONSOMMABLE"; return null; };
function buildRow(kind, cells, map, defCat) {
  const g = k => (k in map ? cells[map[k]] : ""), errs = [], warns = [];
  if (IMPORT[kind].oil) return buildOilRow(kind, g);
  const cat = pCat(g("cat"), defCat); if (!cat) errs.push("catégorie inconnue (Filtre, PDR ou Consommable)");
  const dt = pDate(g("date")); if (dt.err) errs.push(dt.err); if (dt.warn) warns.push(dt.warn);
  const ref = pStr(g("ref")); if (!ref) errs.push("référence vide");
  const eng = pStr(g("engin"));
  let row;
  if (kind === "entrees") {
    const dem = pNum(g("dem")), liv = pNum(g("liv"));
    if (Number.isNaN(dem) || Number.isNaN(liv)) errs.push("quantité non numérique"); else if (dem === null && liv === null) errs.push("aucune quantité (BC ou BL)"); else if ((dem ?? 0) < 0 || (liv ?? 0) < 0) errs.push("quantité négative");
    if (eng && !C.engMap.has(eng)) errs.push("engin " + eng + " inconnu");
    row = { categorie: cat, date: dt.v, ref, type: pStr(g("type")) || null, marque: pStr(g("marque")) || null, equiv: pStr(g("equiv")) || null, qte_bc: Number.isNaN(dem) ? null : dem, qte_bl: Number.isNaN(liv) ? null : liv, num_bc: pStr(g("bc")) || null, num_bl: pStr(g("bl")) || null, fournisseur: pStr(g("fourn")) || null, engin: eng || null, obs: pStr(g("obs")) || null };
    if (!errs.length && C.ent.some(e => e.cat === cat && e.ref === ref && e.date === dt.v && (e.bl || "") === (row.num_bl || "") && N(e.liv) === N(liv) && N(e.dem) === N(dem))) warns.push("doublon possible (déjà saisi)");
  } else if (kind === "sorties") {
    const qte = pNum(g("qte")), cpt = pNum(g("compteur")), init = pStr(g("enginInit"));
    if (!eng) errs.push("code engin vide"); else if (!C.engMap.has(eng)) errs.push("engin " + eng + " inconnu");
    if (init && !C.engMap.has(init)) warns.push("engin initial " + init + " absent de la liste des engins (accepté)");
    if (qte === null || Number.isNaN(qte) || qte <= 0) errs.push("quantité invalide"); if (Number.isNaN(cpt)) errs.push("compteur non numérique");
    row = { categorie: cat, date: dt.v, engin: eng, engin_initial: init || null, compteur: Number.isNaN(cpt) ? null : cpt, intervention: pStr(g("intervention")) || null, ref, qte, atelier: pStr(g("atelier")) || null, obs: pStr(g("obs")) || null };
    if (!errs.length && C.sor.some(s => s.cat === cat && s.ref === ref && s.date === dt.v && s.engin === eng && N(s.qte) === N(qte))) warns.push("doublon possible (déjà saisi)");
  } else {
    const qte = pNum(g("qte")), min = pNum(g("min"));
    if (eng && !C.engMap.has(eng)) warns.push("engin " + eng + " absent de la liste des engins (accepté)");
    if (qte === null || Number.isNaN(qte) || qte < 0) errs.push("quantité invalide"); if (Number.isNaN(min)) errs.push("seuil non numérique");
    row = { categorie: cat, date_inv: dt.v, engin: eng || null, ref, type: pStr(g("type")) || null, marque: pStr(g("marque")) || null, equiv: pStr(g("equiv")) || null, qte, stock_min: Number.isNaN(min) ? null : min, emplacement: pStr(g("empl")) || null, obs: pStr(g("obs")) || null };
  }
  return { row, errs, warns, cat, ref };
}
const MODELES = { entrees: "modeles/Canevas_import_ENTREES.xlsx", sorties: "modeles/Canevas_import_SORTIES.xlsx" };
function templateXls(kind) { if (MODELES[kind]) { const a = document.createElement("a"); a.href = MODELES[kind]; a.download = MODELES[kind].split("/").pop(); document.body.appendChild(a); a.click(); a.remove(); return; } const K = IMPORT[kind];
  const aoa = [K.cols.map(c => c[1]), ...K.example];
  const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = K.cols.map(c => ({ wch: Math.max(12, c[1].length + 2) }));
  const help = K.help ? XLSX.utils.aoa_to_sheet([["Mode d'emploi"], ...K.help.map(x => [x])]) : XLSX.utils.aoa_to_sheet([["Mode d'emploi"], ["1. Une ligne par mouvement. Gardez la ligne d'en-têtes telle quelle."], ["2. Catégorie : « Filtre » ou « PDR ». Vide = la catégorie choisie dans la fenêtre d'import."],
    ["3. Date au format jj/mm/aaaa. Codes engin : ceux de la liste des engins de l'application."], ["4. Supprimez les lignes d'exemple avant l'import."]]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Import"); XLSX.utils.book_append_sheet(wb, help, "Mode d'emploi"); XLSX.writeFile(wb, "Modele_import_" + ({ h_ent: "huiles_entrees", h_sor: "huiles_bons_sortie", h_con: "huiles_consommation" }[kind] || kind) + ".xlsx"); }
function importDialog(kind) {
  const K = IMPORT[kind]; if (K.need === "admin" ? !S.isAdmin : !S.canWrite) { toast("Vos droits ne permettent pas cet import."); return; }
  const defCat = kind === "depart" ? (S.f.depCat || "FILTRE") : S.f.cat; let parsed = [];
  const html = '<p class="muted" style="margin-top:0">Choisissez un fichier Excel (.xlsx, .xls) ou CSV : la première feuille est lue, la première ligne doit contenir les en-têtes. Les colonnes sont reconnues par leur nom (voir le modèle).</p>' +
    '<div class="tools" style="margin-bottom:8px">' + (K.oil ? '<input type="hidden" id="imp-cat" value="">' : F("imp-cat", "Catégorie par défaut", catSel("imp-cat", defCat))) + F("imp-file", "Fichier", '<input id="imp-file" type="file" accept=".xlsx,.xls,.xlsm,.csv">') +
    '<span class="grow"></span><button type="button" class="btn" id="imp-tpl">Télécharger le modèle</button></div>' +
    '<label class="chk"><input type="checkbox" id="imp-dup" checked> Ignorer les lignes signalées « doublon possible »</label><div id="imp-prev" class="imp-prev"></div>';
  const ov = modal(K.title, html, async ov => {
    if (!parsed.length) return "Choisissez d'abord un fichier.";
    const skipDup = ov.querySelector("#imp-dup").checked;
    const ok = parsed.filter(p => !p.errs.length && !(skipDup && p.warns.some(w => w.startsWith("doublon"))));
    if (!ok.length) return "Aucune ligne importable : corrigez les erreurs dans le fichier.";
    const btn = ov.querySelector("#mf-save"); let done = 0;
    for (let i = 0; i < ok.length; i += 300) { const chunk = ok.slice(i, i + 300).map(p => p.row);
      btn.textContent = "Import… " + done + "/" + ok.length; const rows = await must(sb.from(K.table).insert(chunk).select()); rows.forEach(r => applyRow(K.table, r)); done += rows.length; }
    toast(done + " ligne(s) importée(s) dans « " + TABLE_FR[K.table] + " »."); }, "Importer", true);
  ov.querySelector("#imp-tpl").onclick = () => templateXls(kind);
  const btn = ov.querySelector("#mf-save"); btn.disabled = true;
  const refresh = async () => { const f = ov.querySelector("#imp-file").files[0], box = ov.querySelector("#imp-prev"); parsed = []; btn.disabled = true; btn.textContent = "Importer"; if (!f) { box.innerHTML = ""; return; }
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true }); const ws = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true, blankrows: false });
      const hIdx = aoa.findIndex(r => r.filter(c => String(c).trim()).length >= 2); if (hIdx < 0) { box.innerHTML = '<div class="banner crit">Le fichier ne contient pas de ligne d\'en-têtes.</div>'; return; }
      const headers = aoa[hIdx].map(String), map = matchCols(headers, K.cols), dcat = ov.querySelector("#imp-cat").value;
      const missing = K.oil ? K.cols.filter(c => K.req.includes(c[0]) && !(c[0] in map)).map(c => c[1]) : K.cols.filter(c => ["ref", "qte", "engin"].includes(c[0]) && !(c[0] in map) && !(kind !== "sorties" && c[0] === "engin") && !(kind === "entrees" && c[0] === "qte")).map(c => c[1]);
      if (kind === "h_ent" && !("bc" in map) && !("bl" in map)) missing.push("Fûts demandés (BC) ou Fûts livrés (BL)");
      if (kind === "entrees" && !("dem" in map) && !("liv" in map)) missing.push("Qté demandée (BC) ou Qté livrée (BL)");
      const recon = K.cols.filter(c => c[0] in map).map(c => c[1] + " ← « " + headers[map[c[0]]] + " »");
      parsed = aoa.slice(hIdx + 1).filter(r => r.some(c => String(c).trim() !== "")).map((cells, i) => Object.assign(buildRow(kind, cells, map, dcat), { line: hIdx + 2 + i }));
      if (missing.length) { box.innerHTML = '<div class="banner crit">Colonne(s) obligatoire(s) introuvable(s) : ' + esc(missing.join(", ")) + ". Utilisez le modèle ou renommez les en-têtes.</div>"; parsed = []; return; }
      const skipDup = ov.querySelector("#imp-dup").checked;
      const nErr = parsed.filter(p => p.errs.length).length, nDup = parsed.filter(p => !p.errs.length && p.warns.some(w => w.startsWith("doublon"))).length, nOk = parsed.length - nErr - (skipDup ? nDup : 0);
      const nF = parsed.filter(p => !p.errs.length && p.cat === "FILTRE").length, nP = parsed.filter(p => !p.errs.length && p.cat === "PDR").length, nC = parsed.filter(p => !p.errs.length && p.cat === "CONSOMMABLE").length;
      box.innerHTML = '<div class="banner ' + (nErr ? "crit" : "ok") + '">' + parsed.length + " ligne(s) lue(s) · <b>" + nOk + " à importer</b>" + (K.oil ? "" : " (" + nF + " filtre(s), " + nP + " PDR" + (nC ? ", " + nC + " consommable(s)" : "") + ")") + (nErr ? " · " + nErr + " avec erreur (ignorées)" : "") + (nDup ? " · " + nDup + " doublon(s) possible(s)" : "") + "</div>" +
        '<p class="hint">Colonnes reconnues : ' + esc(recon.join(" · ")) + "</p>" +
        table(K.oil ? [{ h: "Ligne", n: 1, f: p => p.line }, { h: "État", f: p => p.errs.length ? '<span class="pill p-crit">Erreur</span>' : (p.warns.length ? '<span class="pill p-warn">À vérifier</span>' : '<span class="pill p-ok">OK</span>') },
          { h: "Date", f: p => fD(p.row.date) }, { h: "Huile", f: p => esc(p.ref || "") }, { h: "Détail", f: p => esc(p.info) }, { h: "Remarque", f: p => esc(p.errs.concat(p.warns).join(" · ")) }] :
          [{ h: "Ligne", n: 1, f: p => p.line }, { h: "État", f: p => p.errs.length ? '<span class="pill p-crit">Erreur</span>' : (p.warns.length ? '<span class="pill p-warn">À vérifier</span>' : '<span class="pill p-ok">OK</span>') },
          { h: "Cat.", f: p => p.cat ? catPill(p.cat) : "" }, { h: "Date", f: p => fD(p.row.date || p.row.date_inv) }, { h: "Référence", f: p => mono(p.ref) },
          { h: kind === "sorties" ? "Engin" : "Engin / affect.", f: p => esc(p.row.engin || "Commun") }, { h: "Qté", n: 1, f: p => kind === "entrees" ? nb(p.row.qte_bc) + " / " + nb(p.row.qte_bl) : nb(p.row.qte) },
          { h: "Remarque", f: p => esc(p.errs.concat(p.warns).join(" · ")) }], parsed, { limit: 300, rowCls: p => p.errs.length ? "row-err" : "" });
      btn.disabled = nOk === 0; btn.textContent = nOk ? "Importer " + nOk + " ligne(s)" : "Importer";
    } catch (err) { box.innerHTML = '<div class="banner crit">Lecture impossible : ' + esc(err.message || err) + "</div>"; }
  };
  ["imp-file", "imp-cat", "imp-dup"].forEach(id => ov.querySelector("#" + id).addEventListener("change", refresh));
}

async function adminCall(body) { const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) { let m = error.message; try { const j = await error.context.json(); m = j.error || m; } catch (_) {} throw new Error(m); }
  if (data && data.error) throw new Error(data.error); return data; }
const roleSel = (id, v) => '<select id="' + id + '">' + Object.entries(ROLE_FR).map(([k, l]) => '<option value="' + k + '"' + (k === v ? " selected" : "") + ">" + l + "</option>").join("") + "</select>";
function userForm(id) { const p = id ? S.profiles.get(id) : null;
  if (!p) { modal("Nouveau compte", '<div class="fgrid">' + F("u-nom", "Nom et prénom *", '<input id="u-nom">') + F("u-id", "Identifiant de connexion *", '<input id="u-id" placeholder="ex. ahmed.magasin" autocomplete="off"><div class="hint">Lettres, chiffres, point ou tiret. Une adresse e-mail convient aussi.</div>') +
      F("u-pw", "Mot de passe initial * (8 caractères min.)", '<input id="u-pw" type="text" autocomplete="off">') + F("u-role", "Rôle", roleSel("u-role", "saisie")) + F("u-fct", "Fonction", '<input id="u-fct" placeholder="ex. Magasinier, chef d\'atelier">') + "</div>",
      async ov => { const nom = fv(ov, "u-nom"), ident = fv(ov, "u-id"), pw = ov.querySelector("#u-pw").value; if (!nom || !ident) return "Saisissez le nom et l'identifiant."; if (pw.length < 8) return "Le mot de passe doit faire au moins 8 caractères.";
        await adminCall({ action: "create", nom, identifiant: ident, password: pw, role: fv(ov, "u-role"), fonction: fv(ov, "u-fct") }); await loadProfiles(); render(); toast("Compte créé. Transmettez l'identifiant et le mot de passe à la personne."); }, "Créer le compte"); return; }
  modal("Modifier : " + (p.nom || p.identifiant), '<div class="fgrid">' + F("u-nom", "Nom et prénom", '<input id="u-nom" value="' + esc(p.nom) + '">') + F("u-fct", "Fonction", '<input id="u-fct" value="' + esc(p.fonction) + '">') + F("u-role", "Rôle", roleSel("u-role", p.role)) +
    F("u-act", "État du compte", '<select id="u-act"><option value="1"' + (p.actif ? " selected" : "") + '>Actif</option><option value="0"' + (p.actif ? "" : " selected") + ">Désactivé (ne peut plus se connecter)</option></select>") + "</div>",
    async ov => { await adminCall({ action: "update", id: p.id, nom: fv(ov, "u-nom"), fonction: fv(ov, "u-fct"), role: fv(ov, "u-role"), actif: fv(ov, "u-act") === "1" }); await loadProfiles(); render(); toast("Compte mis à jour."); }); }
function pwForm(id) { const p = S.profiles.get(id); if (!p) return;
  modal("Nouveau mot de passe : " + (p.nom || p.identifiant), F("u-pw", "Nouveau mot de passe (8 caractères min.)", '<input id="u-pw" type="text" autocomplete="off">'), async ov => { const pw = ov.querySelector("#u-pw").value; if (pw.length < 8) return "Au moins 8 caractères.";
    await adminCall({ action: "reset_password", id, password: pw }); toast("Mot de passe changé. Transmettez-le à la personne."); }, "Changer le mot de passe"); }
function confirmBox(text, onYes) { modal("Confirmer", "<p>" + esc(text) + "</p>", async () => { await onYes(); }, "Supprimer"); }

/* =====================================================================
   DEMANDES D'ACHAT (DA) : création, numérotation par le magasinier, suivi
   ===================================================================== */
const mapDA = r => ({ id: r.id, date: r.date_da || "", engin: r.engin || "", objet: r.objet || "", statut: r.statut, numero: r.numero_da || "", numAt: r.numero_at, numBy: r.numero_by, createdAt: r.created_at, createdBy: r.created_by, devisPath: r.devis_path || "", devisNom: r.devis_nom || "", type: r.type_da || "", cloture: r.cloture_motif || "", clotAt: r.cloture_at, clotBy: r.cloture_by });
const mapDL = r => ({ id: r.id, da: r.da_id, poste: r.poste || "", designation: r.designation || "", ref: r.ref || "", qte: r.qte, qteBc: r.qte_bc, qteBl: r.qte_bl, equiv: r.equiv || "", marque: r.marque || "", unite: r.unite || "", engin: r.engin || "", obs: r.obs || "" });
const daLines = id => [...S.daL.values()].filter(l => l.da === id).sort((a, b) => a.id - b.id);
const daLabel = d => d.numero ? "DA " + d.numero : "Demande #" + d.id;
const canEditDA = d => d.statut === "en_attente" && (S.isAdmin || (["gestionnaire", "magasinier", "saisie"].includes(S.role) && d.createdBy === S.uid));
const daPending = () => [...S.da.values()].filter(d => d.statut === "en_attente");
const enginTxt = code => { if (!code) return ""; const e = S.engins.get(String(code)); return e ? [e.designation, e.marque, e.modele].filter(Boolean).join(" ") : ""; };
const canViewDevis = d => !!d.devisPath && (S.isAdmin || S.role === "magasinier" || d.createdBy === S.uid);
async function openDevis(d) { const w = window.open("", "_blank");
  const { data, error } = await sb.storage.from("devis").createSignedUrl(d.devisPath, 600); if (error) { if (w) w.close(); throw error; }
  if (w) w.location.href = data.signedUrl; else location.href = data.signedUrl; }
async function uploadDevis(daId, file, oldPath) {
  const path = daId + "/" + Date.now() + "_" + fileSafe(file.name.replace(/\.pdf$/i, "")).slice(-60) + ".pdf";
  const { error } = await sb.storage.from("devis").upload(path, file, { contentType: "application/pdf", upsert: false }); if (error) throw error;
  const r = await must(sb.from("da").update({ devis_path: path, devis_nom: file.name }).eq("id", daId).select().single());
  if (oldPath) sb.storage.from("devis").remove([oldPath]).catch(() => {}); return r; }
const devisCheck = f => !f ? "" : (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") ? "Le devis doit être un fichier PDF." : (f.size > 10 * 1024 * 1024 ? "Le devis dépasse 10 Mo." : "");
const DA_TYPES = { FILTRE: "Filtre", PDR: "PDR", CONSOMMABLE: "Consommable" };
const daTypeTxt = d => DA_TYPES[d.type] || "-";
const daType = d => d.type ? '<span class="pill ' + (d.type === "PDR" ? "p-acc" : d.type === "CONSOMMABLE" ? "p-warn" : "p-info") + '">' + esc(daTypeTxt(d)) + "</span>" : '<span class="muted">–</span>';
const daPill = d => d.statut === "numerotee" ? '<span class="pill p-ok">N° ' + esc(d.numero) + "</span>" : '<span class="pill p-warn">En attente du N° DA</span>';


VIEWS.da = { title: "Création DA",
  tools: () => '<div class="tools">' + searchF("da-q", S.f.daQ, "N°, engin, référence, désignation…") + '<span class="grow"></span>' +
    (("Notification" in window) && Notification.permission === "default" && S.canNumDA ? '<button class="btn" data-act="da-notif">Activer les notifications</button>' : "") +
    (S.canCreateDA ? '<button class="btn" data-act="da-tpl">Télécharger le canevas DA</button><button class="btn" data-act="da-imp">Importer Excel</button><button class="btn primary" data-act="da-new">+ Nouvelle demande d\'achat</button>' : "") + "</div>",
  bind() { $("#da-q").oninput = e => { S.f.daQ = e.target.value; render(); }; },
  body() { if (!S.canDA) return '<div class="empty">Réservé aux administrateurs, gestionnaires, magasiniers et comptes de saisie.</div>';
    const q = norm(S.f.daQ), pend = daPending().filter(d => daMatch(d, q)).sort((a, b) => b.id - a.id);
    let h = "";
    if (S.canNumDA) h += pend.length ? '<div class="banner crit">🔔 ' + pend.length + " demande(s) d'achat en attente de votre numéro de DA. Cliquez « Saisir N° DA » : la demande passe alors dans « Suivi DA ».</div>" : '<div class="banner ok">✔ Aucune demande d\'achat en attente de numéro.</div>';
    else h += '<div class="banner info">Créez la demande (ou importez votre tableau) : le magasinier et l\'administrateur sont notifiés, puis le magasinier saisit le N° de DA et la demande passe dans « Suivi DA ».</div>';
    h += '<div class="panel"><h3>Demandes en attente du N° DA <small>' + pend.length + "</small></h3>" + table(daCols("crea"), pend, { empty: "Aucune demande en attente." }) + "</div>";
    if (S.role === "gestionnaire" || S.role === "saisie") { const mine = [...S.da.values()].filter(d => d.createdBy === S.uid && d.statut === "numerotee").sort((a, b) => (b.numAt || "").localeCompare(a.numAt || "")).slice(0, 10);
      h += '<div class="panel"><h3>Mes dernières demandes numérotées</h3>' + table([{ h: "N° DA", f: d => "<b>" + mono(d.numero) + "</b>" }, { h: "Date DA", f: d => fD(d.date) }, { h: "Engin", f: d => mono(d.engin) }, { h: "Numérotée le", f: d => fDT(d.numAt) }, { h: "", f: d => daActs(d, "suivi") }], mine, { empty: "Aucune pour l'instant." }) + "</div>"; }
    return h; } };

/* =====================================================================
   BC et BL multiples : une DA → plusieurs BC (lignes partielles) ; un BC → plusieurs BL (livraisons partielles)
   ===================================================================== */
const mapBC = r => ({ id: r.id, da: r.da_id, num: r.num_bc || "", fourn: r.fournisseur || "", date: r.date_bc || "", solde: r.solde_motif || "", soldeAt: r.solde_at, soldeBy: r.solde_by, createdAt: r.created_at, createdBy: r.created_by });
const mapBCL = r => ({ id: r.id, bc: r.bc_id, dal: r.dal_id, qte: N(r.qte_bc) });
const mapBL = r => ({ id: r.id, bc: r.bc_id, num: r.num_bl || "", date: r.date_bl || "", createdAt: r.created_at, createdBy: r.created_by });
const mapBLL = r => ({ id: r.id, bl: r.bl_id, bcl: r.bcl_id, qte: N(r.qte_bl), cat: r.categorie || "", equiv: r.equiv || "", marque: r.marque || "", entree: r.entree_id });
const byId = (a, b) => a.id - b.id;
const bcsOf = daId => [...S.bc.values()].filter(b => b.da === daId).sort(byId);
const bclOf = bcId => [...S.bcl.values()].filter(x => x.bc === bcId).sort(byId);
const blsOf = bcId => [...S.bl.values()].filter(x => x.bc === bcId).sort(byId);
const bllOf = blId => [...S.bll.values()].filter(x => x.bl === blId).sort(byId);
const livreBcl = bclId => [...S.bll.values()].reduce((t, x) => t + (x.bcl === bclId ? x.qte : 0), 0);
const bclEffectif = x => { const b = S.bc.get(x.bc); return b && b.solde ? Math.min(x.qte, livreBcl(x.id)) : x.qte; };  // BC soldé : seul le livré reste « commandé »
const commandeDal = (dalId, exceptBc) => [...S.bcl.values()].reduce((t, x) => t + (x.dal === dalId && x.bc !== exceptBc ? bclEffectif(x) : 0), 0);
const resteCmd = (l, exceptBc) => Math.max(0, N(l.qte) - commandeDal(l.id, exceptBc));
const daAcommander = d => d.statut === "numerotee" && !d.cloture && daLines(d.id).some(l => resteCmd(l) > 0);
function daCmdState(d) { if (d.cloture) return ["Clôturée", "p-info"]; const n = bcsOf(d.id).length, reste = daLines(d.id).some(l => resteCmd(l) > 0);
  if (!n) return ["À commander", "p-warn"]; return reste ? ["Partiellement commandée · " + n + " BC", "p-acc"] : ["Commandée · " + n + " BC", "p-ok"]; }
function bcState(b) { if (b.solde) return ["Soldé", "p-info"]; const L = bclOf(b.id); let reste = 0, liv = 0; for (const x of L) { const v = livreBcl(x.id); liv += v; reste += Math.max(0, x.qte - v); }
  if (L.length && reste <= 0) return ["Livré", "p-ok"]; return liv > 0 ? ["Partiellement livré", "p-acc"] : ["Non livré", "p-warn"]; }
const bcOuvert = b => { const s = bcState(b)[0]; return s === "Non livré" || s === "Partiellement livré"; };
const bcEngins = b => [...new Set(bclOf(b.id).map(x => (S.daL.get(x.dal) || {}).engin).filter(Boolean))];
const codesHtml = codes => codes.length ? codes.map(mono).join(" ") : '<span class="muted">–</span>';

/* ---------- Suivi DA ---------- */
function daActs(d, where) {
  let h = '<button class="btn small" data-act="da-view" data-id="' + d.id + '">Voir</button>' + (canViewDevis(d) ? '<button class="btn small" data-act="da-devis" data-id="' + d.id + '" title="' + esc(d.devisNom) + '">📄 Devis</button>' : "");
  if (where === "suivi") h += '<button class="btn small" data-act="da-pdf" data-id="' + d.id + '">PDF</button><button class="btn small" data-act="da-xls" data-id="' + d.id + '">Excel</button>';
  if (S.canNumDA && d.statut === "en_attente") h += '<button class="btn small primary" data-act="da-num" data-id="' + d.id + '">Saisir N° DA</button>';
  if (S.canNumDA && d.statut === "numerotee" && where === "suivi" && !bcsOf(d.id).length && !d.cloture) h += '<button class="btn small" data-act="da-num" data-id="' + d.id + '">Corriger N°</button>';
  if (S.canNumDA && where === "suivi" && !d.cloture && daAcommander(d)) h += '<button class="btn small" data-act="da-clot" data-id="' + d.id + '" title="Les articles restants ne seront pas commandés">Clôturer</button>';
  if (S.canNumDA && where === "suivi" && d.cloture) h += '<button class="btn small" data-act="da-reopen" data-id="' + d.id + '">Rouvrir</button>';
  if (canEditDA(d)) h += '<button class="btn small" data-act="da-edit" data-id="' + d.id + '">Modifier</button><button class="btn small danger" data-act="da-del" data-id="' + d.id + '">Suppr.</button>';
  return '<div class="rowact">' + h + "</div>";
}
function daCols(where) {
  if (where === "suivi") return [{ h: "Date DA", f: d => fD(d.date) }, { h: "N° DA", f: d => "<b>" + mono(d.numero) + "</b>" },
    { h: "Code engin", f: d => { const c = [...new Set(daLines(d.id).map(l => l.engin).filter(Boolean))]; return c.length ? codesHtml(c) : (d.engin ? mono(d.engin) : codesHtml([])); } },
    { h: "Type", f: daType }, { h: "Objet DA", f: d => esc(d.objet) || '<span class="muted">–</span>' }, { h: "Lignes", n: 1, f: d => nb(daLines(d.id).length) }, { h: "Activer BC", f: d => S.canNumDA && daAcommander(d) ? '<button class="btn small primary bc-go" data-act="bc-start" data-id="' + d.id + '" title="Saisir un N° de BC">➜ BC</button>' : '<span class="muted">–</span>' }, { h: "", f: d => daActs(d, where) }];
  return [{ h: "Réf. interne", f: d => mono("#" + d.id) }, { h: "Date DA", f: d => fD(d.date) },
    { h: "Engin", f: d => d.engin ? mono(d.engin) + ' <span class="muted">' + esc(enginTxt(d.engin)) + "</span>" : '<span class="muted">Plusieurs</span>' },
    { h: "Type", f: daType }, { h: "Objet DA", f: d => esc(d.objet) || '<span class="muted">–</span>' }, { h: "Lignes", n: 1, f: d => nb(daLines(d.id).length) }, { h: "Qté totale", n: 1, f: d => nb(daLines(d.id).reduce((t, l) => t + N(l.qte), 0)) },
    { h: "Demandeur", f: d => who(d.createdBy) }, { h: "Créée le", f: d => fDT(d.createdAt) }, { h: "Statut", f: d => daPill(d) }, { h: "", f: d => daActs(d, where) }];
}
const daMatch = (d, q) => !q || norm([d.id, d.numero, d.engin, enginTxt(d.engin), d.objet, nameOf(d.createdBy), ...daLines(d.id).map(l => l.ref + " " + l.designation + " " + l.engin), ...bcsOf(d.id).map(b => b.num + " " + b.fourn)].join(" ")).includes(q);

VIEWS.suivida = { title: "Suivi DA",
  tools: () => '<div class="tools">' + searchF("sda-q", S.f.sdaQ, "N° DA, engin, référence…") + field("sda-f", "Du", '<input id="sda-f" type="date" value="' + esc(S.f.sdaFrom) + '">') + field("sda-t", "Au", '<input id="sda-t" type="date" value="' + esc(S.f.sdaTo) + '">') +
    '<span class="grow"></span><button class="btn" data-act="da-xls-all">Exporter la liste (Excel)</button></div>',
  bind() { ["sda-q", "sda-f", "sda-t"].forEach(id => $("#" + id).addEventListener(id === "sda-q" ? "input" : "change", () => { S.f.sdaQ = $("#sda-q").value; S.f.sdaFrom = $("#sda-f").value; S.f.sdaTo = $("#sda-t").value; render(); })); },
  rows() { const q = norm(S.f.sdaQ); return [...S.da.values()].filter(d => d.statut === "numerotee" && daAcommander(d) && inPeriod(d.date, S.f.sdaFrom, S.f.sdaTo) && daMatch(d, q)).sort((a, b) => (b.numAt || "").localeCompare(a.numAt || "") || b.id - a.id); },
  body() { if (!S.canDA) return '<div class="empty">Réservé aux administrateurs, gestionnaires, magasiniers et comptes de saisie.</div>';
    const r = this.rows(); return '<div class="more">' + r.length + " demande(s) · cliquez « ➜ BC » pour créer un bon de commande (une DA peut en avoir plusieurs). La DA reste ici tant qu'il reste des articles à commander ; « Clôturer » marque les articles restants comme non traités.</div>" + table(daCols("suivi"), r, { empty: "Aucune demande à commander." }); } };

/* ---------- Suivi BC (une ligne par bon de commande) ---------- */
function bcActs(b) { const d = S.da.get(b.da) || {}, hasBl = blsOf(b.id).length > 0;
  let h = '<button class="btn small" data-act="bc-view" data-id="' + b.id + '">Voir</button>' + (d.id && canViewDevis(d) ? '<button class="btn small" data-act="da-devis" data-id="' + d.id + '">📄 Devis</button>' : "") +
    '<button class="btn small" data-act="bc-pdf" data-id="' + b.id + '">PDF</button><button class="btn small" data-act="bc-xls" data-id="' + b.id + '">Excel</button>';
  if (S.canNumDA && !hasBl && !b.solde) h += '<button class="btn small" data-act="bc-edit" data-id="' + b.id + '">Modifier BC</button>';
  if (S.canNumDA && bcOuvert(b)) h += '<button class="btn small" data-act="bc-solde" data-id="' + b.id + '" title="Le reste ne sera pas livré">Solder</button>';
  if (S.canNumDA && !hasBl) h += '<button class="btn small danger" data-act="bc-del" data-id="' + b.id + '">Suppr.</button>';
  return '<div class="rowact">' + h + "</div>"; }
VIEWS.suivibc = { title: "Suivi BC",
  tools: () => '<div class="tools">' + searchF("sbc-q", S.f.sbcQ, "N° BC, N° DA, fournisseur, référence…") + field("sbc-s", "Statut", '<select id="sbc-s"><option value="">Tous</option><option>Non livré</option><option>Partiellement livré</option><option>Livré</option><option>Soldé</option></select>') +
    field("sbc-f", "Du", '<input id="sbc-f" type="date" value="' + esc(S.f.sbcFrom) + '">') + field("sbc-t", "Au", '<input id="sbc-t" type="date" value="' + esc(S.f.sbcTo) + '">') +
    '<span class="grow"></span><button class="btn" data-act="bc-xls-all">Exporter la liste (Excel)</button></div>',
  bind() { $("#sbc-s").value = S.f.sbcSt || ""; ["sbc-q", "sbc-s", "sbc-f", "sbc-t"].forEach(id => $("#" + id).addEventListener(id === "sbc-q" ? "input" : "change", () => { S.f.sbcQ = $("#sbc-q").value; S.f.sbcSt = $("#sbc-s").value; S.f.sbcFrom = $("#sbc-f").value; S.f.sbcTo = $("#sbc-t").value; render(); })); },
  rows() { const q = norm(S.f.sbcQ); return [...S.bc.values()].filter(b => { const d = S.da.get(b.da); if (!d) return false;
      return (!S.f.sbcSt || bcState(b)[0] === S.f.sbcSt) && inPeriod(d.date, S.f.sbcFrom, S.f.sbcTo) && (!q || norm([b.num, b.fourn, d.numero, ...bclOf(b.id).map(x => { const l = S.daL.get(x.dal) || {}; return (l.ref || "") + " " + (l.designation || "") + " " + (l.engin || ""); }), ...blsOf(b.id).map(x => x.num)].join(" ")).includes(q)); })
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "") || b.id - a.id); },
  body() { if (!S.canDA) return '<div class="empty">Réservé aux administrateurs, gestionnaires, magasiniers et comptes de saisie.</div>';
    const r = this.rows(), cnt = s => r.filter(b => bcState(b)[0] === s).length;
    return '<div class="more">' + r.length + " BC · " + cnt("Non livré") + " non livré(s) · " + cnt("Partiellement livré") + " partiellement livré(s) · " + cnt("Livré") + " livré(s) · " + cnt("Soldé") + " soldé(s)</div>" + table([
      { h: "Date DA", f: b => fD((S.da.get(b.da) || {}).date) }, { h: "N° DA", f: b => "<b>" + mono((S.da.get(b.da) || {}).numero) + "</b>" }, { h: "N° BC", f: b => '<b class="mono">' + esc(b.num) + "</b>" }, { h: "Objet DA", f: b => esc((S.da.get(b.da) || {}).objet) || '<span class="muted">–</span>' },
      { h: "Code engin", f: b => codesHtml(bcEngins(b)) }, { h: "Lignes", n: 1, f: b => nb(bclOf(b.id).length) }, { h: "Fournisseur", f: b => esc(b.fourn) || '<span class="muted">–</span>' },
      { h: "Statut", f: b => { const [t, c] = bcState(b); return '<span class="pill ' + c + '"' + (b.solde ? ' title="' + esc(b.solde) + '"' : "") + ">" + t + "</span>"; } },
      { h: "Livrée", f: b => blsOf(b.id).map(x => '<span class="pill p-ok" title="Reçu le ' + esc(fD(x.date)) + '">✔ BL ' + esc(x.num) + "</span>").join(" ") + (S.canNumDA && bcOuvert(b) ? ' <button class="btn small primary bc-go" data-act="bl-start" data-id="' + b.id + '" title="Saisir un N° de BL">➜ BL</button>' : (blsOf(b.id).length ? "" : '<span class="muted">–</span>')) },
      { h: "", f: b => bcActs(b) }], r, { empty: "Aucun BC." }); } };

/* ---------- création / modification d'un BC ---------- */
function bcStart(d) {
  if (!S.canNumDA || !daAcommander(d)) return;
  modal("Saisir le N° de BC – DA " + d.numero, '<div class="fgrid">' + F("bc-num", "N° de BC *", '<input id="bc-num" placeholder="ex. 4400012345" autocomplete="off">') +
    F("bc-f", "Fournisseur", '<input id="bc-f" list="dl-fourn" autocomplete="off">') + "</div>" + (bcsOf(d.id).length ? '<p class="hint">Cette DA a déjà ' + bcsOf(d.id).length + " BC : " + bcsOf(d.id).map(b => esc(b.num)).join(", ") + ". Le nouveau BC portera sur les articles restants.</p>" : ""),
    async ov => { const num = fv(ov, "bc-num"); if (!num) return "Saisissez le N° de BC."; const fo = fv(ov, "bc-f"); setTimeout(() => bcForm(d, null, num, fo), 0); }, "Valider le N° BC");
}
function bcForm(d, b, num, fourn) {
  const edit = !!b, L = daLines(d.id), cur = new Map(edit ? bclOf(b.id).map(x => [x.dal, x.qte]) : []);
  const codes = [...new Set(L.map(l => l.engin).filter(Boolean))];
  const head = '<div class="bc-head">' + codes.map(c => '<div class="chip"><b class="mono">' + esc(c) + "</b> " + esc(enginTxt(c)) + "</div>").join("") + "</div>";
  const html = head + '<div class="fgrid">' + F("bq-num", "N° BC *", '<input id="bq-num" value="' + esc(edit ? b.num : num) + '">') + F("bq-da", "N° DA", '<input id="bq-da" value="' + esc(d.numero) + '" readonly>') +
    F("bq-f", "Fournisseur", '<input id="bq-f" list="dl-fourn" value="' + esc(edit ? b.fourn : fourn) + '">') + "</div>" +
    '<div class="tw le"><table><thead><tr><th>N° Poste</th><th>Désignation Catalogue</th><th>Référence</th><th>Unité</th><th class="n">Qté DA</th><th class="n">Déjà commandé</th><th class="n">Reste</th><th class="n" style="width:110px">Qté BC</th></tr></thead><tbody>' +
    L.map(l => { const deja = commandeDal(l.id, edit ? b.id : null), reste = Math.max(0, N(l.qte) - deja), v = edit ? (cur.get(l.id) || 0) : reste, off = reste <= 0 && !cur.get(l.id);
      return '<tr data-l="' + l.id + '" data-r="' + reste + '"' + (off ? ' class="muted"' : "") + "><td>" + esc(l.poste) + "</td><td>" + esc(l.designation) + "</td><td>" + mono(l.ref) + "</td><td>" + esc(l.unite) + '</td><td class="n"><b>' + nb(l.qte) + '</b></td><td class="n">' + nb(deja) +
        '</td><td class="n">' + (reste > 0 ? '<span class="reste">' + nb(reste) + "</span>" : "0") + '</td><td><input class="bq-q" type="number" min="0" step="any" value="' + esc(v) + '"' + (off ? " disabled" : "") + "></td></tr>"; }).join("") +
    '</tbody></table></div><p class="hint">Mettez <b>0</b> pour un article qui ne fait pas partie de ce BC : il restera « à commander » sur la DA (pour un autre BC, ou à clôturer).</p>';
  const ov = modal((edit ? "Modifier le BC " : "BC ") + (edit ? b.num : num), html, async ov => {
    const n2 = fv(ov, "bq-num"); if (!n2) return "Saisissez le N° de BC.";
    const vals = [...ov.querySelectorAll("tr[data-l]")].map(tr => ({ dal: +tr.dataset.l, reste: +tr.dataset.r, s: tr.querySelector(".bq-q").value.trim(), poste: tr.children[0].textContent || tr.children[2].textContent }));
    for (const v of vals) { const q = v.s === "" ? 0 : +v.s.replace(",", "."); if (!(q >= 0)) return "Quantité BC invalide."; if (q > v.reste + 1e-9) return "Qté BC supérieure au reste à commander (ligne " + (v.poste || "?") + " : reste " + nb(v.reste) + ")."; v.q = q; }
    const lines = vals.filter(v => v.q > 0); if (!lines.length) return "Saisissez au moins une quantité BC.";
    if (!edit) { const r = await must(sb.from("bc").insert({ da_id: d.id, num_bc: n2, fournisseur: fv(ov, "bq-f") || null, date_bc: today() }).select().single());
      try { const ls = await must(sb.from("bc_lignes").insert(lines.map(v => ({ bc_id: r.id, dal_id: v.dal, qte_bc: v.q }))).select()); S.bc.set(r.id, mapBC(r)); ls.forEach(x => S.bcl.set(x.id, mapBCL(x))); }
      catch (e) { await sb.from("bc").delete().eq("id", r.id); throw e; }
      schedule(); toast("BC " + n2 + " créé (" + lines.length + " article(s)) – il est dans « Suivi BC »." + (daAcommander(d) ? " La DA reste dans Suivi DA pour les articles restants." : "")); return; }
    const r = await must(sb.from("bc").update({ num_bc: n2, fournisseur: fv(ov, "bq-f") || null }).eq("id", b.id).select().single());
    await must(sb.from("bc_lignes").delete().eq("bc_id", b.id)); bclOf(b.id).forEach(x => S.bcl.delete(x.id));
    const ls = await must(sb.from("bc_lignes").insert(lines.map(v => ({ bc_id: b.id, dal_id: v.dal, qte_bc: v.q }))).select()); S.bc.set(r.id, mapBC(r)); ls.forEach(x => S.bcl.set(x.id, mapBCL(x))); schedule(); toast("BC " + n2 + " modifié."); }, "Valider", true);
  const f = ov.querySelector(".bq-q:not([disabled])"); if (f) { f.focus(); f.select(); }
}
function daClotForm(d) {
  const L = daLines(d.id).filter(l => resteCmd(l) > 0);
  modal("Clôturer la DA " + d.numero, '<p class="muted" style="margin-top:0">Les articles suivants ne seront pas commandés et la DA quittera « Suivi DA ». Les BC déjà créés ne changent pas.</p>' +
    table([{ h: "N° Poste", f: l => esc(l.poste) }, { h: "Désignation", f: l => esc(l.designation) }, { h: "Référence", f: l => mono(l.ref) }, { h: "Non traité", n: 1, f: l => '<span class="reste">' + nb(resteCmd(l)) + "</span>" }], L) +
    F("cl-m", "Motif *", '<input id="cl-m" list="dl-motifs-da" placeholder="ex. Article non disponible, annulé par le demandeur…"><datalist id="dl-motifs-da"><option value="Article non disponible"><option value="Annulé par le demandeur"><option value="Remplacé par une autre référence"><option value="Déjà en stock"><option value="Hors budget"></datalist>'),
    async ov => { const m = fv(ov, "cl-m"); if (!m) return "Saisissez le motif."; const r = await must(sb.from("da").update({ cloture_motif: m }).eq("id", d.id).select().single()); S.da.set(r.id, mapDA(r)); schedule(); toast("DA " + d.numero + " clôturée : " + m); }, "Clôturer la DA", true);
}

/* ---------- réception : N° BL → quantités livrées → entrées magasin ---------- */
function blStart(b) {
  if (!S.canNumDA || !bcOuvert(b)) return;
  modal("Saisir le N° de BL – BC " + b.num, '<div class="fgrid">' + F("bl-num", "N° de BL *", '<input id="bl-num" autocomplete="off">') + F("bl-f", "Fournisseur", '<input id="bl-f" value="' + esc(b.fourn || "–") + '" readonly>') + "</div>" +
    (blsOf(b.id).length ? '<p class="hint">Déjà reçu sur ce BC : ' + blsOf(b.id).map(x => "BL " + esc(x.num) + " (" + fD(x.date) + ")").join(", ") + ".</p>" : ""),
    async ov => { const num = fv(ov, "bl-num"); if (!num) return "Saisissez le N° de BL."; setTimeout(() => blForm(b, num), 0); }, "Valider le N° BL");
}
function blForm(b, num) {
  const d = S.da.get(b.da) || {}, L = bclOf(b.id).map(x => ({ x, l: S.daL.get(x.dal) || {}, liv: livreBcl(x.id) })), codes = bcEngins(b);
  const head = '<div class="bc-head">' + codes.map(c => '<div class="chip"><b class="mono">' + esc(c) + "</b> " + esc(enginTxt(c)) + "</div>").join("") + '<div class="chip">BC <b>' + esc(b.num) + "</b></div>" + (b.fourn ? '<div class="chip">Fournisseur <b>' + esc(b.fourn) + "</b></div>" : "") + "</div>";
  const info = l => (C && l.ref ? C.info(l.ref) : null) || {};
  const html = head + '<div class="fgrid">' + F("bl-n2", "N° BL *", '<input id="bl-n2" value="' + esc(num) + '">') + F("bl-date", "Date de réception", '<input id="bl-date" type="date" value="' + today() + '">') + "</div>" +
    '<div class="tw le"><table><thead><tr><th style="width:105px">Catégorie</th><th>N° Poste</th><th>Désignation Catalogue</th><th>Référence</th><th style="width:120px">Référence équi.</th><th style="width:110px">Marque</th><th>Unité</th><th class="n">Qté BC</th><th class="n">Déjà livré</th><th class="n">Reste</th><th class="n" style="width:95px">Qté BL</th><th>Code_Engin</th></tr></thead><tbody>' +
    L.map(({ x, l, liv }) => { const i = info(l), reste = Math.max(0, x.qte - liv), off = reste <= 0;
      return '<tr data-x="' + x.id + '" data-r="' + reste + '"' + (off ? ' class="muted"' : "") + '><td><select class="bl-cat"' + (off ? " disabled" : "") + '>' + (cc => Object.keys(CATS).map(k => '<option value="' + k + '"' + (cc === k ? " selected" : "") + ">" + catLbl(k) + "</option>").join(""))(catOf(i.cat || d.type || "FILTRE")) + '</select></td><td>' + esc(l.poste) + "</td><td>" + esc(l.designation) + "</td><td>" + mono(l.ref) +
        '</td><td><input class="bl-eq" value="' + esc(i.equiv || "") + '"' + (off ? " disabled" : "") + '></td><td><input class="bl-ma" list="dl-marques" value="' + esc(i.marque || "") + '"' + (off ? " disabled" : "") + "></td><td>" + esc(l.unite) + '</td><td class="n"><b>' + nb(x.qte) + '</b></td><td class="n">' + nb(liv) +
        '</td><td class="n">' + (reste > 0 ? '<span class="reste">' + nb(reste) + "</span>" : "0") + '</td><td><input class="bl-q" type="number" min="0" step="any" value="' + reste + '"' + (off ? " disabled" : "") + "></td><td>" + mono(l.engin) + "</td></tr>"; }).join("") +
    '</tbody></table></div><p class="hint">Saisissez la quantité réellement livrée (0 si l\'article manque). Chaque ligne livrée est ajoutée dans <b>Entrées (BC / BL)</b>. Le reste reste attendu sur ce BC : un autre BL pourra le recevoir, ou « Solder » le BC s\'il ne sera jamais livré.</p>';
  const ov = modal("BL " + num + " – réception du BC " + b.num, html, async ov => {
    const nbl = fv(ov, "bl-n2"), date = fv(ov, "bl-date") || today(); if (!nbl) return "Saisissez le N° de BL.";
    const vals = [...ov.querySelectorAll("tr[data-x]")].map(tr => ({ x: S.bcl.get(+tr.dataset.x), reste: +tr.dataset.r, cat: tr.querySelector(".bl-cat").value, eq: tr.querySelector(".bl-eq").value.trim(), ma: tr.querySelector(".bl-ma").value.trim(), s: tr.querySelector(".bl-q").value.trim() }));
    for (const v of vals) { const q = v.s === "" ? 0 : +v.s.replace(",", "."); if (!(q >= 0)) return "Quantité BL invalide."; if (q > v.reste + 1e-9) return "Qté BL supérieure au reste à livrer (reste " + nb(v.reste) + ")."; v.q = q; v.l = S.daL.get(v.x.dal) || {}; }
    const lines = vals.filter(v => v.q > 0); if (!lines.length) return "Saisissez au moins une quantité livrée.";
    if (lines.some(v => !v.l.ref && !v.l.designation)) return "Une ligne livrée n'a ni référence ni désignation.";
    const r = await must(sb.from("bl").insert({ bc_id: b.id, num_bl: nbl, date_bl: date }).select().single()); S.bl.set(r.id, mapBL(r)); let n = 0;
    try { for (const v of lines) {
        const e = await must(sb.from("entrees").insert({ categorie: v.cat, date, ref: v.l.ref || v.l.designation, type: v.l.designation || null, marque: v.ma || null, equiv: v.eq || null, qte_bc: v.q, qte_bl: v.q,
          num_bc: b.num, num_bl: nbl, fournisseur: b.fourn || null, engin: v.l.engin && S.engins.has(v.l.engin) ? v.l.engin : null, obs: "DA " + (d.numero || "") }).select().single()); applyRow("entrees", e);
        const y = await must(sb.from("bl_lignes").insert({ bl_id: r.id, bcl_id: v.x.id, qte_bl: v.q, categorie: v.cat, equiv: v.eq || null, marque: v.ma || null, entree_id: e.id }).select().single()); S.bll.set(y.id, mapBLL(y)); n++; } }
    catch (e) { schedule(); throw new Error("Réception interrompue après " + n + " article(s) : " + errMsg(e)); }
    schedule(); const st = bcState(b)[0]; toast("BL " + nbl + " reçu : " + n + " article(s) ajouté(s) dans Entrées. BC " + b.num + " : " + st.toLowerCase() + "."); }, "Valider", true);
  const f = ov.querySelector(".bl-q:not([disabled])"); if (f) { f.focus(); f.select(); }
}
function bcSoldeForm(b) {
  const L = bclOf(b.id).map(x => ({ x, l: S.daL.get(x.dal) || {}, reste: Math.max(0, x.qte - livreBcl(x.id)) })).filter(o => o.reste > 0);
  modal("Solder le BC " + b.num, '<p class="muted" style="margin-top:0">Les quantités restantes ne seront pas livrées : le BC passe en « Soldé ». Les BL déjà reçus et les entrées ne changent pas. Les articles non livrés redeviennent « à commander » sur la DA (dans Suivi DA) : vous pourrez les commander chez un autre fournisseur ou clôturer la DA.</p>' +
    table([{ h: "Désignation", f: o => esc(o.l.designation) }, { h: "Référence", f: o => mono(o.l.ref) }, { h: "Qté BC", n: 1, f: o => nb(o.x.qte) }, { h: "Non livré", n: 1, f: o => '<span class="reste">' + nb(o.reste) + "</span>" }], L) +
    F("so-m", "Motif *", '<input id="so-m" list="dl-motifs-bc" placeholder="ex. Indisponible chez le fournisseur"><datalist id="dl-motifs-bc"><option value="Indisponible chez le fournisseur"><option value="Rupture fournisseur"><option value="Annulé"><option value="Remplacé par un autre BC"></datalist>'),
    async ov => { const m = fv(ov, "so-m"); if (!m) return "Saisissez le motif."; const r = await must(sb.from("bc").update({ solde_motif: m }).eq("id", b.id).select().single()); S.bc.set(r.id, mapBC(r)); schedule(); toast("BC " + b.num + " soldé : " + m); }, "Solder le BC", true);
}
function bcView(b) {
  const d = S.da.get(b.da) || {}, [st] = bcState(b), L = bclOf(b.id).map(x => ({ x, l: S.daL.get(x.dal) || {}, liv: livreBcl(x.id) })), B = blsOf(b.id);
  const html = '<div class="bc-head">' + bcEngins(b).map(c => '<div class="chip"><b class="mono">' + esc(c) + "</b> " + esc(enginTxt(c)) + "</div>").join("") + '<div class="chip">DA <b>' + esc(d.numero) + "</b></div>" + (b.fourn ? '<div class="chip">Fournisseur <b>' + esc(b.fourn) + "</b></div>" : "") + '<div class="chip">Statut <b>' + esc(st) + "</b></div></div>" +
    (b.solde ? '<div class="banner info">BC soldé : ' + esc(b.solde) + " (" + esc(nameOf(b.soldeBy)) + ", " + fDT(b.soldeAt) + ")</div>" : "") +
    table([{ h: "N° Poste", f: o => esc(o.l.poste) }, { h: "Désignation Catalogue", f: o => esc(o.l.designation) }, { h: "Référence", f: o => mono(o.l.ref) }, { h: "Unité", f: o => esc(o.l.unite) }, { h: "Qté BC", n: 1, f: o => "<b>" + nb(o.x.qte) + "</b>" },
      { h: "Livré", n: 1, f: o => nb(o.liv) }, { h: "Reste", n: 1, f: o => { const r = Math.max(0, o.x.qte - o.liv); return r > 0 ? '<span class="' + (b.solde ? "muted" : "reste") + '">' + nb(r) + "</span>" : "0"; } }, { h: "Code_Engin", f: o => mono(o.l.engin) }], L) +
    "<h4>Bons de livraison reçus</h4>" + table([{ h: "N° BL", f: x => mono(x.num) }, { h: "Date", f: x => fD(x.date) }, { h: "Articles", n: 1, f: x => nb(bllOf(x.id).length) }, { h: "Quantité", n: 1, f: x => nb(bllOf(x.id).reduce((t, y) => t + y.qte, 0)) }, { h: "Saisi par", f: x => who(x.createdBy) }], B, { empty: "Aucun BL reçu." }) +
    '<div class="actions" style="justify-content:flex-start"><button type="button" class="btn" data-act="bc-pdf" data-id="' + b.id + '">Télécharger PDF</button><button type="button" class="btn" data-act="bc-xls" data-id="' + b.id + '">Télécharger Excel</button>' +
    (S.canNumDA && bcOuvert(b) ? '<button type="button" class="btn primary" data-act="bl-start" data-id="' + b.id + '">➜ BL</button>' : "") + "</div>";
  const ov = modal("BC " + b.num, html, async () => {}, "Fermer", true); ov.querySelector("#mf-cancel").hidden = true;
  ov.addEventListener("click", e => { if (e.target.closest("[data-act]")) ov.remove(); });
}

/* ---------- exports BC ---------- */
async function bcExcel(list, name) {
  await loadScript("vendor/exceljs.min.js");
  const wb = new ExcelJS.Workbook(); wb.creator = APPNAME; const one = list.length === 1;
  const ws = wb.addWorksheet(fileSafe(one ? "BC " + list[0].num : "Suivi BC").slice(0, 31), { pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 11 }, { width: 13 }, { width: 13 }, { width: 20 }, { width: 10 }, { width: 32 }, { width: 17 }, { width: 9 }, { width: 9 }, { width: 10 }, { width: 9 }, { width: 8 }, { width: 13 }, { width: 18 }];
  const thin = { style: "thin" }, bd = { top: thin, left: thin, bottom: thin, right: thin };
  const hr = ws.addRow(["Date", "DA", "N° BC", "Fournisseur", "N° Poste", "Désignation Catalogue", "Référance", "Qté DA", "Qté BC", "Qté livrée", "Reste", "Unité", "Code_Engin", "Statut BC"]); hr.height = 18.9;
  hr.eachCell(c => { c.font = { name: "Arial", size: 9, bold: true }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } }; c.border = bd; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; });
  const numv = v => /^\d{1,15}$/.test(v || "") ? +v : (v || "");
  for (const b of list) { const d = S.da.get(b.da) || {}, st = bcState(b)[0];
    for (const x of bclOf(b.id)) { const l = S.daL.get(x.dal) || {}, liv = livreBcl(x.id);
      const r = ws.addRow([isoToDate(d.date), numv(d.numero), numv(b.num), b.fourn, numv(l.poste), l.designation, l.ref, N(l.qte), x.qte, liv, Math.max(0, x.qte - liv), l.unite, numv(l.engin), st]);
      r.eachCell({ includeEmpty: true }, (c, col) => { c.font = { name: "Arial", size: 10, bold: [9, 10, 13].includes(col) }; c.border = bd; c.alignment = { horizontal: [4, 6, 7].includes(col) ? "left" : "center", vertical: "middle" }; });
      r.getCell(1).numFmt = "dd/mm/yyyy"; } }
  ws.autoFilter = { from: "A1", to: { row: Math.max(1, ws.rowCount), column: 14 } }; ws.views = [{ state: "frozen", ySplit: 1 }];
  saveBlob(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), name);
}
async function bcPdf(b) {
  await loadScript("vendor/jspdf.umd.min.js"); await loadScript("vendor/jspdf.plugin.autotable.min.js");
  const d = S.da.get(b.da) || {}, { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a4" }), W = 210, [st] = bcState(b), sp = v => nb(v).replace(/[  ]/g, " ");
  doc.setFillColor(15, 76, 92); doc.rect(0, 0, W, 24, "F"); doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.text("BON DE COMMANDE", 14, 11);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(S.params.nom_chantier || "", 14, 18);
  doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.text("N° BC : " + b.num, W - 14, 11, { align: "right" }); doc.setFontSize(10.5); doc.text("N° DA : " + (d.numero || "-"), W - 14, 18.5, { align: "right" });
  doc.setTextColor(30); const codes = bcEngins(b), eg = c => S.engins.get(String(c)) || {};
  const info = [["Date de la DA", fD(d.date)], ["Type de demande", daTypeTxt(d)], ["Objet", d.objet || "-"], ["Fournisseur", b.fourn || "-"], ["Statut", st + (b.solde ? " (" + b.solde + ")" : "")]];
  if (codes.length <= 1) { const c = codes[0] || "", e = eg(c); info.push(["Code engin", c || "-"], ["Désignation", e.designation || "-"], ["Marque", e.marque || "-"], ["Type", e.modele || "-"], ["N° de série", e.serie || "-"]); }
  doc.autoTable({ startY: 30, body: info, theme: "plain", styles: { fontSize: 9.5, cellPadding: 1.2 }, columnStyles: { 0: { fontStyle: "bold", cellWidth: 38, textColor: [15, 76, 92] } }, margin: { left: 14, right: 14 } });
  if (codes.length > 1) doc.autoTable({ startY: doc.lastAutoTable.finalY + 2, head: [["Code engin", "Désignation", "Marque", "Type", "N° de série"]], body: codes.map(c => { const e = eg(c); return [c, e.designation || "-", e.marque || "-", e.modele || "-", e.serie || "-"]; }),
    theme: "grid", margin: { left: 14, right: 14 }, styles: { fontSize: 9, cellPadding: 1.6, lineColor: [160, 160, 160], lineWidth: 0.1, textColor: 20 }, headStyles: { fillColor: [222, 234, 237], textColor: [15, 76, 92], fontStyle: "bold" } });
  doc.autoTable({ startY: doc.lastAutoTable.finalY + 4, head: [["N° Poste", "Désignation Catalogue", "Référence", "Qté BC", "Livré", "Reste", "Unité", "Code_Engin"]],
    body: bclOf(b.id).map(x => { const l = S.daL.get(x.dal) || {}, liv = livreBcl(x.id); return [l.poste, l.designation, l.ref, sp(x.qte), sp(liv), sp(Math.max(0, x.qte - liv)), l.unite, l.engin]; }),
    theme: "grid", margin: { left: 14, right: 14 }, styles: { fontSize: 9.5, cellPadding: 2, lineColor: [120, 120, 120], lineWidth: 0.1, textColor: 20 }, headStyles: { fillColor: [255, 255, 0], textColor: 0, fontStyle: "bold", halign: "center" },
    columnStyles: { 0: { halign: "center", cellWidth: 17 }, 2: { cellWidth: 30 }, 3: { halign: "center", cellWidth: 15, fontStyle: "bold" }, 4: { halign: "center", cellWidth: 14 }, 5: { halign: "center", cellWidth: 14 }, 6: { halign: "center", cellWidth: 14 }, 7: { halign: "center", cellWidth: 25, fontStyle: "bold" } } });
  const B = blsOf(b.id); if (B.length) doc.autoTable({ startY: doc.lastAutoTable.finalY + 6, head: [["Bons de livraison reçus", "Date", "Articles", "Quantité"]], body: B.map(x => ["BL " + x.num, fD(x.date), String(bllOf(x.id).length), sp(bllOf(x.id).reduce((t, y) => t + y.qte, 0))]),
    theme: "grid", margin: { left: 14, right: 14 }, styles: { fontSize: 9, cellPadding: 1.6, lineColor: [160, 160, 160], lineWidth: 0.1, textColor: 20 }, headStyles: { fillColor: [222, 234, 237], textColor: [15, 76, 92], fontStyle: "bold" } });
  const pages = doc.getNumberOfPages(); for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(120); doc.text("page " + p + "/" + pages, W / 2, 290, { align: "center" }); }
  doc.save("BC_" + fileSafe(b.num) + "_DA_" + fileSafe(d.numero || "") + ".pdf");
}
function onBcChange(t, p) {
  const row = p.new, old = p.old, M = { bc: [S.bc, mapBC], bc_lignes: [S.bcl, mapBCL], bl: [S.bl, mapBL], bl_lignes: [S.bll, mapBLL] }[t];
  if (p.eventType === "DELETE") M[0].delete(old.id); else M[0].set(row.id, M[1](row));
  if (p.eventType === "INSERT" && t === "bc" && row.created_by !== S.uid) { const d = S.da.get(row.da_id); if (d && (d.createdBy === S.uid || S.isAdmin)) daNotify("✔ BC créé", "DA " + d.numero + " : BC " + row.num_bc + (row.fournisseur ? " (" + row.fournisseur + ")" : "") + ". Il est dans « Suivi BC »."); }
  if (p.eventType === "INSERT" && t === "bl" && row.created_by !== S.uid) { const b = S.bc.get(row.bc_id), d = b && S.da.get(b.da); if (d && (d.createdBy === S.uid || S.isAdmin)) daNotify("📦 Livraison reçue", "BC " + b.num + " : BL " + row.num_bl + " réceptionné."); }
  schedule();
}

/* ---------- formulaire DA ---------- */
const lineRow = (l, i) => '<tr data-i="' + i + '"><td><input class="dl-poste" value="' + esc(l.poste) + '"></td><td><input class="dl-des" list="dl-types" value="' + esc(l.designation) + '"></td><td><input class="dl-ref" list="dl-refs" value="' + esc(l.ref) + '"></td>' +
  '<td><input class="dl-qte" type="number" min="0" step="any" value="' + esc(l.qte ?? "") + '"></td><td><input class="dl-uni" list="dl-unites" value="' + esc(l.unite) + '"></td><td><input class="dl-eng" list="dl-engins" value="' + esc(l.engin) + '"></td><td><button type="button" class="btn small danger dl-del" title="Retirer la ligne">×</button></td></tr>';
function daForm(d) {
  const isNew = !d; d = d || { date: today(), engin: "", objet: "" };
  const L = isNew ? [] : daLines(d.id); while (L.length < (isNew ? 5 : Math.max(1, L.length))) L.push({ poste: "", designation: "", ref: "", qte: "", unite: "", engin: "" });
  const html = '<div class="fgrid">' + F("d-date", "Date de la DA *", '<input id="d-date" type="date" value="' + esc(d.date) + '">') +
    F("d-type", "Type de demande *", '<select id="d-type"><option value="">– choisir –</option><option value="FILTRE"' + (d.type === "FILTRE" ? " selected" : "") + '>Filtre</option><option value="PDR"' + (d.type === "PDR" ? " selected" : "") + '>PDR (pièces de rechange)</option><option value="CONSOMMABLE"' + (d.type === "CONSOMMABLE" ? " selected" : "") + ">Consommable</option></select>") +
    F("d-objet", "Objet DA *", '<input id="d-objet" value="' + esc(d.objet) + '" maxlength="200" placeholder="ex. Entretien 500 h, réparation freins…">', "full") +
    F("d-devis", "Devis (PDF, facultatif, 10 Mo max)", '<input id="d-devis" type="file" accept="application/pdf,.pdf">' + (d.devisPath ? '<div class="hint">Devis joint : <b>' + esc(d.devisNom) + '</b> · <label class="chk" style="display:inline-flex"><input type="checkbox" id="d-devis-del"> retirer</label> · un nouveau fichier le remplace</div>' : '<div class="hint">Visible par le magasinier et l\'administrateur.</div>'), "full") + "</div>" +
    '<div class="tw le"><table><thead><tr><th style="width:90px">N° Poste</th><th>Désignation Catalogue</th><th style="width:150px">Référence</th><th style="width:90px">Quantité *</th><th style="width:90px">Unité</th><th style="width:110px">Code_Engin</th><th style="width:40px"></th></tr></thead><tbody id="dl-body">' + L.map(lineRow).join("") + "</tbody></table></div>" + '<datalist id="dl-unites">' + ["U", "PCS", "JEU", "KIT", "L", "KG", "M", "PAIRE", "BOITE"].map(u => '<option value="' + u + '">').join("") + "</datalist>" +
    '<div class="actions" style="justify-content:flex-start;margin-top:8px"><button type="button" class="btn small" id="dl-add">+ Ajouter une ligne</button><span class="hint">Une ligne = un article. Les lignes vides sont ignorées.</span></div>';
  const ov = modal(isNew ? "Nouvelle demande d'achat" : "Modifier la demande #" + d.id, html, async ov => {
    const date = fv(ov, "d-date"); if (!date) return "Saisissez la date de la DA."; const typ = fv(ov, "d-type"); if (!typ) return "Choisissez le type de demande (Filtre, PDR ou Consommable)."; const obj = fv(ov, "d-objet"); if (!obj) return "Saisissez l'objet de la DA.";
    const file = ov.querySelector("#d-devis").files[0], fErr = devisCheck(file); if (fErr) return fErr; const delDevis = !!(ov.querySelector("#d-devis-del") || {}).checked;
    const rows = [], errs = [];
    ov.querySelectorAll("#dl-body tr").forEach((tr, k) => { const g = c => tr.querySelector(c).value.trim(); const poste = g(".dl-poste"), des = g(".dl-des"), ref = g(".dl-ref"), qs = g(".dl-qte"), un = g(".dl-uni"), le = g(".dl-eng");
      if (!poste && !des && !ref && !qs && !un && !le) return; const q = +qs.replace(",", ".");
      if (!des && !ref) errs.push("ligne " + (k + 1) + " : désignation ou référence manquante"); if (!(q > 0)) errs.push("ligne " + (k + 1) + " : quantité invalide"); if (le && !S.engins.has(le)) errs.push("ligne " + (k + 1) + " : engin " + le + " inconnu");
      rows.push({ poste: poste || null, designation: des || null, ref: ref || null, qte: q, unite: un || null, engin: le || null }); });
    if (errs.length) return errs.slice(0, 4).join(" · "); if (!rows.length) return "Ajoutez au moins une ligne.";
    const engs = [...new Set(rows.map(x => x.engin).filter(Boolean))], eng = engs.length === 1 ? engs[0] : null;  // engin de la DA = Code_Engin des lignes
    if (isNew) { const r = await must(sb.from("da").insert({ date_da: date, engin: eng, type_da: typ, objet: obj }).select().single());
      try { const ls = await must(sb.from("da_lignes").insert(rows.map(x => Object.assign({ da_id: r.id }, x))).select()); S.da.set(r.id, mapDA(r)); ls.forEach(l => S.daL.set(l.id, mapDL(l))); }
      catch (e) { await sb.from("da").delete().eq("id", r.id); throw e; }
      let msg = "Demande d'achat #" + r.id + " créée (" + rows.length + " ligne(s))" + (file ? " avec devis" : "") + ". Les personnes chargées du N° DA sont notifiées.";
      if (file) { try { S.da.set(r.id, mapDA(await uploadDevis(r.id, file))); } catch (e) { msg = "Demande #" + r.id + " créée, mais le devis n'a pas pu être joint (" + errMsg(e) + "). Utilisez « Modifier » pour réessayer."; } }
      schedule(); toast(msg); return; }
    const r = await must(sb.from("da").update({ date_da: date, engin: eng, type_da: typ, objet: obj }).eq("id", d.id).select().single());
    await must(sb.from("da_lignes").delete().eq("da_id", d.id)); daLines(d.id).forEach(l => S.daL.delete(l.id));
    const ls = await must(sb.from("da_lignes").insert(rows.map(x => Object.assign({ da_id: d.id }, x))).select());
    S.da.set(r.id, mapDA(r)); ls.forEach(l => S.daL.set(l.id, mapDL(l)));
    if (file) S.da.set(d.id, mapDA(await uploadDevis(d.id, file, d.devisPath)));
    else if (delDevis && d.devisPath) { const r2 = await must(sb.from("da").update({ devis_path: null, devis_nom: null }).eq("id", d.id).select().single()); sb.storage.from("devis").remove([d.devisPath]).catch(() => {}); S.da.set(d.id, mapDA(r2)); }
    schedule(); toast("Demande #" + d.id + " modifiée."); }, isNew ? "Créer la demande" : "Enregistrer", true);
  const body = ov.querySelector("#dl-body"); let n = L.length;
  ov.querySelector("#dl-add").onclick = () => { body.insertAdjacentHTML("beforeend", lineRow({ poste: "", designation: "", ref: "", qte: "", unite: "", engin: "" }, n++)); };
  body.addEventListener("click", e => { const b = e.target.closest(".dl-del"); if (b) { if (body.children.length > 1) b.closest("tr").remove(); else b.closest("tr").querySelectorAll("input").forEach(i => i.value = ""); } });
  body.addEventListener("change", e => { if (!e.target.classList.contains("dl-ref")) return; const tr = e.target.closest("tr"), des = tr.querySelector(".dl-des"); if (!des.value.trim() && C) { const i = C.info(e.target.value.trim()); if (i && i.type) des.value = i.type; } });
}

function daNumForm(d) {
  modal((d.numero ? "Corriger le N° de DA – " : "Saisir le N° de DA – ") + "demande #" + d.id, '<p class="muted" style="margin-top:0">' + esc([fD(d.date), d.engin && ("engin " + d.engin), d.objet && ("objet : " + d.objet), daLines(d.id).length + " ligne(s)", "demandeur : " + nameOf(d.createdBy)].filter(Boolean).join(" · ")) + "</p>" +
    F("n-num", "N° de DA *", '<input id="n-num" value="' + esc(d.numero) + '" placeholder="ex. 4500012345" autocomplete="off">') + '<div class="hint">Après validation, la demande passe dans « Suivi DA » et le demandeur est notifié.</div>',
    async ov => { const num = fv(ov, "n-num"); if (!num) return "Saisissez le numéro de DA.";
      const dup = [...S.da.values()].find(x => x.numero === num && x.id !== d.id); if (dup) return "Ce N° de DA est déjà utilisé (demande #" + dup.id + ").";
      const r = await must(sb.from("da").update({ numero_da: num }).eq("id", d.id).select().single()); S.da.set(r.id, mapDA(r)); schedule(); toast("N° DA " + num + " enregistré : la demande est dans « Suivi DA »."); }, "Valider le N° DA");
}

function daView(d) {
  const L = daLines(d.id);
  const html = '<div class="kpis">' + kpi("Statut", d.statut === "numerotee" ? "N° " + esc(d.numero) : "En attente", d.statut === "numerotee" ? "txt" : "warn") + kpi("Date DA", fD(d.date), "txt") + kpi("Type", d.type ? daTypeTxt(d) : "–", "txt") + kpi("Lignes", nb(L.length)) + kpi("Qté totale", nb(L.reduce((t, l) => t + N(l.qte), 0))) + "</div>" +
    '<p class="muted">' + (d.engin ? "Engin principal : <b>" + esc(d.engin) + "</b> " + esc(enginTxt(d.engin)) + " · " : "") + (d.objet ? "Objet : " + esc(d.objet) + " · " : "") + "Demandeur : " + esc(nameOf(d.createdBy)) + " · créée le " + fDT(d.createdAt) + (d.numAt ? " · N° saisi par " + esc(nameOf(d.numBy)) + " le " + fDT(d.numAt) : "") + "</p>" +
    (d.cloture ? '<div class="banner info">DA clôturée : ' + esc(d.cloture) + " (" + esc(nameOf(d.clotBy)) + ", " + fDT(d.clotAt) + ")</div>" : "") +
    (bcsOf(d.id).length ? '<div class="banner ok">Bons de commande : ' + bcsOf(d.id).map(b => "<b>" + esc(b.num) + "</b>" + (b.fourn ? " (" + esc(b.fourn) + ")" : "") + " · " + esc(bcState(b)[0])).join(" ; ") + "</div>" : "") +
    table([{ h: "N° Poste", f: l => esc(l.poste) }, { h: "Désignation Catalogue", f: l => esc(l.designation) }, { h: "Référence", f: l => mono(l.ref) }, { h: "Qté DA", n: 1, f: l => "<b>" + nb(l.qte) + "</b>" }].concat(d.statut === "numerotee" ? [
      { h: "Commandé", n: 1, f: l => nb(commandeDal(l.id)) }, { h: "Reste à commander", n: 1, f: l => { const r = resteCmd(l); return r > 0 ? '<span class="' + (d.cloture ? "muted" : "reste") + '">' + nb(r) + (d.cloture ? " (non traité)" : "") + "</span>" : "0"; } },
      { h: "BC", f: l => [...S.bcl.values()].filter(x => x.dal === l.id).map(x => mono((S.bc.get(x.bc) || {}).num) + " ×" + nb(x.qte)).join("<br>") || '<span class="muted">–</span>' }] : [], [{ h: "Unité", f: l => esc(l.unite) }, { h: "Code_Engin", f: l => mono(l.engin) }]), L, { empty: "Aucune ligne." }) +
    '<div class="actions" style="justify-content:flex-start">' + (canViewDevis(d) ? '<button type="button" class="btn" data-act="da-devis" data-id="' + d.id + '">📄 Voir le devis</button>' : "") + '<button type="button" class="btn" data-act="da-pdf" data-id="' + d.id + '">Télécharger PDF</button><button type="button" class="btn" data-act="da-xls" data-id="' + d.id + '">Télécharger Excel</button>' +
    (S.canNumDA && d.statut === "en_attente" ? '<button type="button" class="btn primary" data-act="da-num" data-id="' + d.id + '">Saisir N° DA</button>' : "") + "</div>";
  const ov = modal(daLabel(d), html, async () => {}, "Fermer", true); ov.querySelector("#mf-cancel").hidden = true;
  ov.addEventListener("click", e => { if (e.target.closest("[data-act]")) ov.remove(); });
}

/* ---------- import d'un tableau de DA (canevas : Date | DA | N° Poste | Désignation Catalogue | Référance | Quantité | Code_Engin) ---------- */
const DA_COLS = [["date", "Date", ["date", "datedemande", "dateda"]], ["num", "DA", ["da", "nda", "numda", "numeroda", "nodemandeachat", "demandeachat"]], ["poste", "N° Poste", ["nposte", "poste", "numeroposte", "noposte", "item"]],
  ["designation", "Désignation Catalogue", ["designationcatalogue", "designation", "libelle", "article", "description"]], ["ref", "Référance", ["referance", "reference", "ref", "codearticle", "refpiece", "referencefiltre"]],
  ["qte", "Quantité", ["quantite", "qte", "qtedemandee", "quantitedemandee"]], ["unite", "Unité", ["unite", "unites", "um", "udm", "uniteqte", "unitedemesure"]], ["engin", "Code_Engin", ["codeengin", "engin", "codeengins", "enginconcerne"]]];
function daImportDialog() {
  if (!S.canCreateDA) { toast("Les comptes Consultation ne créent pas de demandes d'achat."); return; }
  let groups = [];
  const html = '<p class="muted" style="margin-top:0">Choisissez votre tableau de demande d\'achat (.xlsx, .xls ou .csv) au format du canevas : <b>Date · DA · N° Poste · Désignation Catalogue · Référance · Quantité · Unité · Code_Engin</b> (la colonne Unité est facultative). Chaque feuille devient une demande ; si la colonne DA contient plusieurs numéros, une demande est créée par numéro.</p>' +
    '<div class="fgrid">' + F("di-type", "Type de demande *", '<select id="di-type"><option value="">– choisir –</option><option value="FILTRE">Filtre</option><option value="PDR">PDR (pièces de rechange)</option><option value="CONSOMMABLE">Consommable</option></select>') +
    F("di-objet", "Objet DA *", '<input id="di-objet" maxlength="200" placeholder="ex. Entretien 500 h, réparation freins…">') + '</div><p class="hint" style="margin-top:0">Le type et l\'objet s\'appliquent à toutes les demandes créées par cet import.</p>' +
    '<div class="tools" style="margin-bottom:8px">' + F("di-file", "Fichier", '<input id="di-file" type="file" accept=".xlsx,.xls,.xlsm,.csv">') + '<span class="grow"></span><button type="button" class="btn" data-act="da-tpl">Télécharger le canevas DA</button></div><div id="di-prev" class="imp-prev"></div>';
  const ov = modal("Importer un tableau de demande d'achat", html, async ov => {
    const typ = fv(ov, "di-type"), obj = fv(ov, "di-objet"); if (!typ) return "Choisissez le type de demande (Filtre, PDR ou Consommable)."; if (!obj) return "Saisissez l'objet de la DA.";
    const ok = groups.filter(g => g.ok.length && !g.err); if (!ok.length) return "Aucune demande importable : corrigez le fichier.";
    const btn = ov.querySelector("#mf-save"); let n = 0;
    for (const g of ok) { btn.textContent = "Import… " + n + "/" + ok.length;
      const head = { date_da: g.date, engin: g.engin || null, source: "import", type_da: typ, objet: obj }; if (g.num && S.canNumDA) head.numero_da = g.num;
      const r = await must(sb.from("da").insert(head).select().single());
      try { const ls = await must(sb.from("da_lignes").insert(g.ok.map(l => Object.assign({ da_id: r.id }, l))).select()); S.da.set(r.id, mapDA(r)); ls.forEach(l => S.daL.set(l.id, mapDL(l))); }
      catch (e) { await sb.from("da").delete().eq("id", r.id); throw e; } n++; }
    schedule(); toast(n + " demande(s) d'achat importée(s)." + (S.canNumDA ? "" : " Le magasinier et l'administrateur sont notifiés.")); }, "Importer", true);
  const btn = ov.querySelector("#mf-save"); btn.disabled = true;
  ov.querySelector("#di-file").addEventListener("change", async () => { const f = ov.querySelector("#di-file").files[0], box = ov.querySelector("#di-prev"); groups = []; btn.disabled = true; btn.textContent = "Importer"; if (!f) { box.innerHTML = ""; return; }
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true }); const used = new Set([...S.da.values()].map(d => d.numero).filter(Boolean)); const notes = [];
      for (const sn of wb.SheetNames) { const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: "", raw: true, blankrows: false });
        const hIdx = aoa.findIndex(r => r.filter(c => String(c).trim()).length >= 2); if (hIdx < 0) continue;
        const map = matchCols(aoa[hIdx].map(String), DA_COLS); if (!("qte" in map) || (!("ref" in map) && !("designation" in map))) { notes.push("Feuille « " + sn + " » ignorée : colonnes Quantité et Référance / Désignation introuvables."); continue; }
        const sheetEng = S.engins.has(sn.trim()) ? sn.trim() : "", by = new Map();
        aoa.slice(hIdx + 1).forEach((cells, i) => { if (!cells.some(c => String(c).trim() !== "")) return; const g = k => (k in map ? cells[map[k]] : "");
          const num = pStr(g("num")), key = num || "", grp = by.get(key) || { sheet: sn, num, lines: [], dates: [] }; by.set(key, grp);
          const dt = pDate(g("date")); if (!dt.err && !dt.warn) grp.dates.push(dt.v);
          const q = pNum(g("qte")), ref = pStr(g("ref")), des = pStr(g("designation")), eng = pStr(g("engin")) || sheetEng, errs = [];
          if (!ref && !des) errs.push("désignation et référence vides"); if (q === null || Number.isNaN(q) || q <= 0) errs.push("quantité invalide"); if (eng && !S.engins.has(eng)) errs.push("engin " + eng + " inconnu"); if (dt.err) errs.push(dt.err);
          grp.lines.push({ line: hIdx + 2 + i, errs, row: { poste: pStr(g("poste")) || null, designation: des || null, ref: ref || null, qte: q, unite: pStr(g("unite")) || null, engin: eng || null } }); });
        for (const grp of by.values()) { const engs = [...new Set(grp.lines.map(l => l.row.engin).filter(Boolean))];
          grp.engin = engs.length === 1 ? engs[0] : sheetEng; grp.date = grp.dates.sort()[0] || today(); grp.ok = grp.lines.filter(l => !l.errs.length).map(l => l.row);
          if (grp.num && S.canNumDA && used.has(grp.num)) grp.err = "N° DA " + grp.num + " déjà enregistré"; if (grp.num && S.canNumDA) used.add(grp.num);
          groups.push(grp); } }
      if (!S.canNumDA && groups.some(g => g.num)) notes.push("Les N° DA présents dans le fichier sont ignorés : ils seront saisis par le magasinier.");
      const okG = groups.filter(g => g.ok.length && !g.err), bad = groups.flatMap(g => g.lines.filter(l => l.errs.length).map(l => Object.assign({ sheet: g.sheet }, l)));
      box.innerHTML = (groups.length ? '<div class="banner ' + (bad.length || okG.length < groups.length ? "crit" : "ok") + '">' + groups.length + " demande(s) détectée(s) · <b>" + okG.length + " à créer</b> (" + okG.reduce((t, g) => t + g.ok.length, 0) + " ligne(s))" + (bad.length ? " · " + bad.length + " ligne(s) en erreur ignorée(s)" : "") + "</div>" : '<div class="banner crit">Aucune donnée reconnue dans ce fichier.</div>') +
        notes.map(n => '<p class="hint">' + esc(n) + "</p>").join("") +
        table([{ h: "Feuille", f: g => esc(g.sheet) }, { h: "N° DA (fichier)", f: g => esc(g.num || "–") }, { h: "Date", f: g => fD(g.date) }, { h: "Engin", f: g => esc(g.engin || "plusieurs") }, { h: "Lignes OK", n: 1, f: g => nb(g.ok.length) },
          { h: "Qté", n: 1, f: g => nb(g.ok.reduce((t, l) => t + N(l.qte), 0)) }, { h: "État", f: g => g.err ? '<span class="pill p-crit">' + esc(g.err) + "</span>" : (g.ok.length ? '<span class="pill p-ok">OK</span>' : '<span class="pill p-crit">Aucune ligne valide</span>') }], groups) +
        (bad.length ? "<h4>Lignes en erreur</h4>" + table([{ h: "Feuille", f: l => esc(l.sheet) }, { h: "Ligne", n: 1, f: l => l.line }, { h: "Référence", f: l => mono(l.row.ref) }, { h: "Désignation", f: l => esc(l.row.designation) }, { h: "Erreur", f: l => esc(l.errs.join(" · ")) }], bad, { limit: 100, rowCls: () => "row-err" }) : "");
      btn.disabled = !okG.length; btn.textContent = okG.length ? "Créer " + okG.length + " demande(s)" : "Importer";
    } catch (err) { box.innerHTML = '<div class="banner crit">Lecture impossible : ' + esc(err.message || err) + "</div>"; } });
}

/* ---------- exports PDF / Excel ---------- */
const libs = {};
function loadScript(src) { return libs[src] || (libs[src] = new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { delete libs[src]; ko(new Error("Chargement impossible de " + src)); }; document.head.appendChild(s); })); }
const fileSafe = s => String(s).replace(/[^\w.-]+/g, "_");
function saveBlob(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
const isoToDate = iso => { if (!iso) return null; const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };

async function daExcel(list, name) {
  await loadScript("vendor/exceljs.min.js");
  const wb = new ExcelJS.Workbook(); wb.creator = APPNAME;
  const one = list.length === 1, d0 = list[0];
  const ws = wb.addWorksheet(fileSafe(one ? (d0.engin || d0.numero || "DA") : "Suivi DA").slice(0, 31), { pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const bc = false;
  ws.columns = bc ? [{ width: 11 }, { width: 13 }, { width: 13 }, { width: 11 }, { width: 32.45 }, { width: 17.73 }, { width: 8.09 }, { width: 8.09 }, { width: 8 }, { width: 15 }] : [{ width: 11 }, { width: 13 }, { width: 11 }, { width: 32.45 }, { width: 17.73 }, { width: 8.09 }, { width: 8 }, { width: 15 }];
  const thin = { style: "thin" }, bd = { top: thin, left: thin, bottom: thin, right: thin };
  const hr = ws.addRow(bc ? ["Date", "DA", "N° BC", "N° Poste", "Désignation Catalogue", "Référance", "Qté DA", "Qté BC", "Unité", "Code_Engin"] : ["Date", "DA", "N° Poste", "Désignation Catalogue", "Référance", "Quantité", "Unité", "Code_Engin"]); hr.height = 18.9;
  hr.eachCell(c => { c.font = { name: "Arial", size: 9, bold: true }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } }; c.border = bd; c.alignment = { horizontal: "center", vertical: "middle" }; });
  for (const d of list) for (const l of daLines(d.id)) {
    const num = /^\d{1,15}$/.test(d.numero) ? +d.numero : (d.numero || ""), poste = /^\d{1,9}$/.test(l.poste) ? +l.poste : l.poste, eng = /^\d{1,9}$/.test(l.engin) ? +l.engin : l.engin;
    const nbc = "";
    const r = ws.addRow(bc ? [isoToDate(d.date), num, nbc, poste, l.designation, l.ref, N(l.qte), l.qteBc ?? "", l.unite, eng] : [isoToDate(d.date), num, poste, l.designation, l.ref, N(l.qte), l.unite, eng]);
    const left = bc ? [5, 6] : [4, 5], bold = bc ? [7, 8, 10] : [6, 8];
    r.eachCell({ includeEmpty: true }, (c, col) => { c.font = { name: "Arial", size: 10, bold: bold.includes(col) }; c.border = bd; c.alignment = { horizontal: left.includes(col) ? "left" : "center", vertical: "middle" }; });
    r.getCell(1).numFmt = "dd/mm/yyyy"; }
  ws.autoFilter = { from: "A1", to: { row: Math.max(1, ws.rowCount), column: bc ? 10 : 8 } };
  saveBlob(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), name);
}
async function daPdf(d) {
  await loadScript("vendor/jspdf.umd.min.js"); await loadScript("vendor/jspdf.plugin.autotable.min.js");
  const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: "mm", format: "a4" }), W = 210, L = daLines(d.id);
  doc.setFillColor(15, 76, 92); doc.rect(0, 0, W, 24, "F"); doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.text("DEMANDE D'ACHAT", 14, 11);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(S.params.nom_chantier || "", 14, 18);
  doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.text(d.numero ? "N° DA : " + d.numero : "N° DA : en attente", W - 14, 11, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text("Réf. interne #" + d.id, W - 14, 18.5, { align: "right" });
  doc.setTextColor(30);
  // engin(s) : le code saisi dans Code_Engin des lignes → désignation, marque, type (modèle), série de la fiche engin
  const codes = [...new Set(L.map(l => l.engin).filter(Boolean))], eg = c => S.engins.get(String(c)) || {};
  if (codes.length <= 1) { const c = codes[0] || "", e = eg(c);
    doc.autoTable({ startY: 30, body: [["Date de la DA", fD(d.date)], ["Type de demande", daTypeTxt(d)], ["Objet", d.objet || "-"], ["Code engin", c || "-"], ["Désignation", e.designation || "-"], ["Marque", e.marque || "-"], ["Type", e.modele || "-"], ["N° de série", e.serie || "-"]],
      theme: "plain", styles: { fontSize: 9.5, cellPadding: 1.2 }, columnStyles: { 0: { fontStyle: "bold", cellWidth: 38, textColor: [15, 76, 92] } }, margin: { left: 14, right: 14 } });
  } else {
    doc.autoTable({ startY: 30, body: [["Date de la DA", fD(d.date)], ["Type de demande", daTypeTxt(d)], ["Objet", d.objet || "-"]], theme: "plain", styles: { fontSize: 9.5, cellPadding: 1.2 }, columnStyles: { 0: { fontStyle: "bold", cellWidth: 38, textColor: [15, 76, 92] } }, margin: { left: 14, right: 14 } });
    doc.autoTable({ startY: doc.lastAutoTable.finalY + 2, head: [["Code engin", "Désignation", "Marque", "Type", "N° de série"]], body: codes.map(c => { const e = eg(c); return [c, e.designation || "-", e.marque || "-", e.modele || "-", e.serie || "-"]; }),
      theme: "grid", margin: { left: 14, right: 14 }, styles: { fontSize: 9, cellPadding: 1.6, lineColor: [160, 160, 160], lineWidth: 0.1, textColor: 20 }, headStyles: { fillColor: [222, 234, 237], textColor: [15, 76, 92], fontStyle: "bold" } }); }
  const sp = v => nb(v).replace(/[\u202f\u00a0]/g, " ");
  doc.autoTable({ startY: doc.lastAutoTable.finalY + 4, head: [["N° Poste", "Désignation Catalogue", "Référence", "Quantité", "Unité", "Code_Engin"]],
    body: L.map(l => [l.poste, l.designation, l.ref, sp(l.qte), l.unite, l.engin]),
    theme: "grid", margin: { left: 14, right: 14 },
    styles: { fontSize: 9.5, cellPadding: 2, lineColor: [120, 120, 120], lineWidth: 0.1, textColor: 20 }, headStyles: { fillColor: [255, 255, 0], textColor: 0, fontStyle: "bold", halign: "center" },
    columnStyles: { 0: { halign: "center", cellWidth: 20 }, 2: { cellWidth: 36 }, 3: { halign: "center", cellWidth: 20, fontStyle: "bold" }, 4: { halign: "center", cellWidth: 16 }, 5: { halign: "center", cellWidth: 26, fontStyle: "bold" } } });
  const pages = doc.getNumberOfPages(); for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(120); doc.text("page " + p + "/" + pages, W / 2, 290, { align: "center" }); }
  doc.save("DA_" + fileSafe(d.numero || ("interne_" + d.id)) + (d.engin ? "_" + fileSafe(d.engin) : "") + ".pdf");
}

/* ---------- notifications DA ---------- */
function daNotify(title, body) { toast(title + " – " + body);
  try { if ("Notification" in window && Notification.permission === "granted" && document.hidden) new Notification(title, { body }); } catch (_) {} }
function onDaChange(p) {
  const row = p.new, old = p.old;
  if (p.eventType === "DELETE") { S.da.delete(old.id); daLines(old.id).forEach(l => S.daL.delete(l.id)); schedule(); return; }
  const was = S.da.get(row.id); S.da.set(row.id, mapDA(row));
  if (p.eventType === "INSERT" && row.created_by !== S.uid && S.canNumDA && row.statut === "en_attente") daNotify("🔔 Nouvelle demande d'achat", "#" + row.id + " de " + nameOf(row.created_by) + (row.engin ? " · engin " + row.engin : "") + " : à numéroter dans « Création DA ».");
  if (p.eventType === "UPDATE" && row.numero_da && (!was || !was.numero) && row.numero_by !== S.uid && (row.created_by === S.uid || S.isAdmin)) daNotify("✔ DA numérotée", "Demande #" + row.id + " : N° DA " + row.numero_da + " saisi par " + nameOf(row.numero_by) + ". Elle est dans « Suivi DA ».");
  schedule();
}

/* =====================================================================
   GESTION DES HUILES : fûts (BC/BL) → magasin → bon de sortie → atelier → consommation par engin
   ===================================================================== */
const ENTRETIENS = ["Vidange", "Fuite", "Remise à niveau"];
const huilesList = () => (S.params.huiles && S.params.huiles.length ? S.params.huiles : ["LA-3 15W40", "LA-3 10W", "AW68", "AW46", "ATF", "SAE 80W90", "Liquide antigel"]);
const mapHE = r => ({ id: r.id, date: r.date, huile: r.huile, bc: r.futs_bc, bl: r.futs_bl, cont: N(r.contenance) || 208, numBc: r.num_bc || "", numBl: r.num_bl || "", fourn: r.fournisseur || "", obs: r.obs || "", depart: r.source === "depart", createdBy: r.created_by });
const mapHS = r => ({ id: r.id, date: r.date, huile: r.huile, atelier: r.atelier || "", futs: N(r.futs), cont: N(r.contenance) || 208, numBs: r.num_bs || "", obs: r.obs || "", depart: r.source === "depart", litres: N(r.litres), tot: r.totalisateur === null || r.totalisateur === undefined ? null : N(r.totalisateur), createdBy: r.created_by });
const hsLit = s => s.depart ? s.litres * s.futs : s.futs * s.cont;  // litres apportés à l'atelier (fût ouvert avant l'application : litres restants déclarés)
/* contrôle par totalisateur : à chaque bon de sortie, on relève l'index du totalisateur du pistolet (atelier + huile).
   Entre deux relevés : litres débités au pistolet = index actuel − index précédent ; ils doivent égaler les litres des fûts sortis depuis le relevé précédent. */
const hTolTot = () => { const v = S.params.tol_totalisateur; return v === null || v === undefined || v === "" ? 2 : N(v); };
function hTotCtl() {
  const G = new Map(), out = new Map(), last = new Map();
  for (const s of S.hSor.values()) { if (s.depart || isGraisse(s.huile)) continue; const k = (s.atelier || "Non précisé") + "|" + s.huile; if (!G.has(k)) G.set(k, []); G.get(k).push(s); }
  for (const [k, L] of G) { L.sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.id - b.id); let prev = null, attendu = 0, nbs = 0;
    for (const s of L) {
      if (s.tot !== null) {
        if (prev) { const debit = s.tot - prev.tot, ec = debit - attendu, tol = Math.max(1, attendu * hTolTot() / 100);
          out.set(s.id, { prev, debit, attendu, nbs, ec, statut: debit < 0 ? "ERREUR" : (Math.abs(ec) <= tol ? "OK" : (ec > 0 ? "EXCÈS" : "MANQUE")) }); }
        else out.set(s.id, { prev: null, statut: "1ER RELEVÉ" });
        prev = s; attendu = 0; nbs = 0; last.set(k, s); }
      else if (prev) out.set(s.id, { statut: "NON RELEVÉ" });
      if (prev) { attendu += s.futs * s.cont; nbs++; } }
    /* litres sortis depuis le dernier relevé (y compris le BS du relevé) : sert à proposer l'index attendu au prochain bon */
    if (prev) last.set(k, Object.assign({}, prev, { attenduSuiv: attendu })); }
  return { rows: out, last };
}
const totTxt = { "OK": "Conforme", "EXCÈS": "Débit pistolet > fûts sortis", "MANQUE": "Débit pistolet < fûts sortis", "ERREUR": "Index inférieur au précédent", "1ER RELEVÉ": "Premier relevé", "NON RELEVÉ": "Totalisateur non saisi" };
const totPill = st => { const c = st === "OK" ? "ok" : (st === "EXCÈS" || st === "MANQUE" || st === "ERREUR" ? "crit" : "info"); return '<span class="pill p-' + c + '" title="' + esc(totTxt[st] || "") + '">' + esc(st) + "</span>"; };
const mapHC = r => ({ id: r.id, date: r.date, engin: String(r.engin || ""), huile: r.huile, entretien: r.entretien, qte: N(r.qte), atelier: r.atelier || "", equipe: r.equipe === "NUIT" ? "NUIT" : "JOUR", compteur: r.compteur, obs: r.obs || "", createdBy: r.created_by });
const L_ = v => nb(Math.round(N(v) * 10) / 10) + " L";
const hContParam = h => { const c = S.params.contenances_huile; const v = c && typeof c === "object" ? N(c[h]) : 0; return v > 0 ? v : 0; };
const hContStd = h => hContParam(h) || (isGraisse(h) ? 180 : 208);   // contenance d'un fût : Paramètres, sinon 208 L (180 kg pour les graisses)
const lastCont = huile => { if (hContParam(huile)) return hContParam(huile); const e = [...S.hEnt.values()].filter(x => x.huile === huile).sort((a, b) => b.id - a.id)[0]; return e ? e.cont : hContStd(huile); };
const hContCheck = (huile, cont, n) => { const std = hContStd(huile); return cont > std * 1.5 ? "Contenance d'un fût de " + huile + " : " + nb(cont) + " L semble être un total" + (n > 1 ? " (pour " + nb(n) + " fûts : " + nb(Math.round(cont / n)) + " L par fût ?)" : "") + ". La contenance normale est de " + nb(std) + " L (Paramètres)." : ""; };

function hCompute() {
  const H = new Map(); const get = h => { if (!H.has(h)) H.set(h, { huile: h, futsIn: 0, litIn: 0, futsOut: 0, litOut: 0, futsAtt: 0, futsDep: 0, conso: 0, at: new Map(), lastIn: "", lastOut: "" }); return H.get(h); };
  huilesList().forEach(get);
  for (const e of S.hEnt.values()) { const o = get(e.huile), bl = N(e.bl); o.futsIn += bl; o.litIn += bl * e.cont; o.futsAtt += Math.max(0, N(e.bc) - bl); if (e.depart) { o.futsDep += bl; continue; } if (bl > 0 && (e.date || "") > o.lastIn) o.lastIn = e.date; }
  const atOf = (o, a) => { a = a || "Non précisé"; if (!o.at.has(a)) o.at.set(a, { atelier: a, recu: 0, conso: 0, futs: 0 }); return o.at.get(a); };
  for (const s of S.hSor.values()) { const o = get(s.huile), a = atOf(o, s.atelier); a.recu += hsLit(s); a.futs += s.futs; if (s.depart) continue; o.futsOut += s.futs; o.litOut += s.futs * s.cont; if ((s.date || "") > o.lastOut) o.lastOut = s.date; }
  for (const c of S.hCon.values()) { const o = get(c.huile); o.conso += c.qte; atOf(o, c.atelier).conso += c.qte; }
  for (const o of H.values()) { o.futsMag = o.futsIn - o.futsOut; o.litMag = o.futsMag * hContStd(o.huile);  /* litres en stock = fûts en stock × contenance (Paramètres) */ o.reste = [...o.at.values()].reduce((t, a) => t + a.recu, 0) - o.conso; }
  return H;
}
const hSeuilG = () => N(S.params.seuil_huile ?? 4) || 4;
const hSeuils = () => S.params.seuils_huile && typeof S.params.seuils_huile === "object" ? S.params.seuils_huile : {};
const hSeuil = h => { const v = h != null ? hSeuils()[h] : undefined; return v != null && v !== "" ? N(v) : hSeuilG(); };   // seuil propre à l'huile, sinon seuil général
const hSeuilTxt = () => nb(hSeuilG()) + " fûts" + (Object.keys(hSeuils()).length ? " (" + Object.entries(hSeuils()).map(([k, v]) => k + " : " + nb(v)).join(", ") + ")" : "");
const hStatut = o => o.futsMag <= 0 ? "RUPTURE" : (o.futsMag <= hSeuil(o.huile) ? "ALERTE" : "OK");
/* période du tableau de bord : préréglages + dates libres */
const H_PER = [["mois", "Ce mois"], ["moisprec", "Mois précédent"], ["3mois", "3 derniers mois"], ["annee", "Cette année"], ["tout", "Tout l'historique"], ["perso", "Personnalisée"]];
const hFilterPeriod = () => { const p = S.f.hPer || "annee", t = today(), d = new Date();
  if (p === "perso") return [S.f.hDu || "", S.f.hAu || ""];
  if (p === "tout") return ["", ""]; if (p === "mois") return [monthStart(), t];
  if (p === "moisprec") { const a = new Date(d.getFullYear(), d.getMonth() - 1, 1), b = new Date(d.getFullYear(), d.getMonth(), 0); return [ymd(a), ymd(b)]; }
  if (p === "3mois") { d.setMonth(d.getMonth() - 2, 1); return [ymd(d), t]; } return [t.slice(0, 4) + "-01-01", t]; };
const hPerLabel = (f, to) => !f && !to ? "Tout l'historique" : (f && to ? "du " + fD(f) + " au " + fD(to) : (f ? "depuis le " + fD(f) : "jusqu'au " + fD(to)));
const MOIS_FR = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MOIS_LONG = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

/* toutes les données du tableau de bord / du rapport pour une période */
function hDashData(f, to, hu) {
  const inP = d => inPeriod(d, f, to), H = hCompute();
  const cons = [...S.hCon.values()].filter(c => inP(c.date) && (!hu || c.huile === hu)), sors = [...S.hSor.values()].filter(s => !s.depart && inP(s.date) && (!hu || s.huile === hu));
  const ents = [...S.hEnt.values()].filter(e => !e.depart && inP(e.date) && (!hu || e.huile === hu));
  const Hs = [...H.values()].filter(o => !hu || o.huile === hu);
  const tot = cons.reduce((s, c) => s + c.qte, 0);
  const byH = huilesList().filter(x => !hu || x === hu).map(x => { const L = cons.filter(c => c.huile === x); return { huile: x, v: L.reduce((s, c) => s + c.qte, 0), n: L.length }; }).filter(r => r.v > 0).sort((a, b) => b.v - a.v);
  const byE = ENTRETIENS.map(x => { const L = cons.filter(c => c.entretien === x); return { type: x, n: L.length, v: L.reduce((s, c) => s + c.qte, 0) }; });
  const be = new Map(); for (const c of cons) { const o = be.get(c.engin) || { engin: c.engin, v: 0, n: 0, fuites: 0, vid: 0, niv: 0, last: "" }; o.v += c.qte; o.n++; if (c.entretien === "Fuite") o.fuites++; else if (c.entretien === "Vidange") o.vid++; else o.niv++; if ((c.date || "") > o.last) o.last = c.date; be.set(c.engin, o); }
  const top = [...be.values()].sort((a, b) => b.v - a.v), fuites = top.filter(o => o.fuites >= 2).sort((a, b) => b.fuites - a.fuites || b.v - a.v);
  // mois de la période (12 derniers mois si période ouverte, 24 au maximum)
  let start = f, end = to || today(); if (!start) { const dmin = cons.map(c => c.date).filter(Boolean).sort()[0]; const d = new Date(); d.setMonth(d.getMonth() - 11, 1); start = dmin && dmin > ymd(d) ? dmin : ymd(d); }
  const months = []; let y = +start.slice(0, 4), m = +start.slice(5, 7); const ye = +end.slice(0, 4), me = +end.slice(5, 7);
  while ((y < ye || (y === ye && m <= me)) && months.length < 240) { months.push(y + "-" + String(m).padStart(2, "0")); m++; if (m > 12) { m = 1; y++; } }
  const mSlice = months.slice(-24), monthly = mSlice.map(k => ({ k, label: MOIS_FR[+k.slice(5) - 1] + " " + k.slice(2, 4), long: MOIS_LONG[+k.slice(5) - 1] + " " + k.slice(0, 4), v: cons.filter(c => (c.date || "").slice(0, 7) === k).reduce((s, c) => s + c.qte, 0), n: cons.filter(c => (c.date || "").slice(0, 7) === k).length }));
  const mvt = Hs.map(o => ({ huile: o.huile, recus: ents.filter(e => e.huile === o.huile).reduce((s, e) => s + N(e.bl), 0), sortis: sors.filter(s => s.huile === o.huile).reduce((s, x) => s + x.futs, 0), litres: cons.filter(c => c.huile === o.huile).reduce((s, c) => s + c.qte, 0) }));
  const ecarts = Hs.flatMap(o => [...o.at.values()].filter(a => a.recu - a.conso < 0).map(a => ({ huile: o.huile, atelier: a.atelier, ec: a.recu - a.conso })));
  const alertes = Hs.filter(o => hStatut(o) !== "OK");
  return { f, to, hu, cons, sors, ents, Hs, tot, byH, byE, top, fuites, monthly, mvt, ecarts, alertes, engins: new Set(cons.map(c => c.engin)).size, futsSortis: sors.reduce((s, x) => s + x.futs, 0), futsRecus: ents.reduce((s, e) => s + N(e.bl), 0), futsMag: Hs.reduce((s, o) => s + o.futsMag, 0) };
}
function hMonthsBars(monthly) { const max = Math.max(1, ...monthly.map(x => x.v));
  return '<div class="vbars" style="grid-template-columns:repeat(' + Math.max(monthly.length, 1) + ',1fr)">' + monthly.map(x => '<div class="vb" title="' + esc(x.long + " : " + L_(x.v) + " · " + x.n + " interv.") + '"><span class="vb-v">' + (x.v ? esc(nb(Math.round(x.v))) : "") + '</span><span class="vb-t"><i style="height:' + (x.v ? Math.max(2, x.v / max * 100) : 0).toFixed(1) + '%"></i></span><span class="vb-l">' + esc(x.label) + "</span></div>").join("") + "</div>"; }

VIEWS.hdash = { title: "Gestion huiles – tableau de bord",
  tools() { const [f, to] = hFilterPeriod();
    return '<div class="tools">' + field("hd-per", "Période", '<select id="hd-per">' + H_PER.map(([k, l]) => '<option value="' + k + '"' + ((S.f.hPer || "annee") === k ? " selected" : "") + ">" + l + "</option>").join("") + "</select>") +
      field("hd-du", "Du", '<input id="hd-du" type="date" value="' + esc(f) + '">') + field("hd-au", "Au", '<input id="hd-au" type="date" value="' + esc(to) + '">') +
      field("hd-h", "Huile", '<select id="hd-h"><option value="">Toutes les huiles</option>' + huilesList().map(x => "<option" + (x === S.f.hHuile ? " selected" : "") + ">" + esc(x) + "</option>").join("") + "</select>") +
      '<span class="grow"></span><button class="btn" data-act="h-rap-xls">Rapport Excel</button><button class="btn primary" data-act="h-rap-pdf">Rapport PDF</button></div>'; },
  bind() { $("#hd-per").onchange = e => { S.f.hPer = e.target.value; if (S.f.hPer === "perso" && !S.f.hDu) { const [a, b] = [$("#hd-du").value, $("#hd-au").value]; S.f.hDu = a; S.f.hAu = b; } render(true); };
    const dates = () => { S.f.hPer = "perso"; S.f.hDu = $("#hd-du").value; S.f.hAu = $("#hd-au").value; render(true); };
    $("#hd-du").onchange = dates; $("#hd-au").onchange = dates; $("#hd-h").onchange = e => { S.f.hHuile = e.target.value; render(); }; },
  body() { if (!S.isAdmin) return '<div class="empty">Réservé aux administrateurs.</div>';
    const [f, to] = hFilterPeriod(), D = hDashData(f, to, S.f.hHuile), nAl = D.alertes.length;
    let h = '<div class="more">Période : <b>' + esc(hPerLabel(f, to)) + "</b>" + (D.hu ? " · huile : <b>" + esc(D.hu) + "</b>" : "") + " · seuil d'alerte stock : " + esc(hSeuilTxt()) + "</div>";
    h += '<div class="kpis">' + kpi("Litres consommés", esc(nb(Math.round(D.tot)))) + kpi("Interventions", nb(D.cons.length)) + kpi("Engins servis", nb(D.engins)) + kpi("Fûts reçus (BL)", nb(D.futsRecus)) +
      kpi("Fûts sortis vers ateliers", nb(D.futsSortis)) + kpi("Huiles en alerte / rupture", nb(nAl), nAl ? "crit" : "") + "</div>";
    if (nAl) h += '<div class="banner crit">⚠ Stock à réapprovisionner : ' + D.alertes.map(o => esc(o.huile) + " (" + nb(o.futsMag) + " fût" + (Math.abs(o.futsMag) > 1 ? "s" : "") + ")").join(" · ") + "</div>";
    h += '<div class="grid2"><div class="panel"><h3>Litres consommés par type d\'huile</h3>' + hBars(D.byH.map(r => ({ label: r.huile, labelHtml: esc(r.huile), v: r.v, sub: r.n + " interv." })), { fmt: L_ }) +
      '</div><div class="panel"><h3>Nombre d\'entretiens par type</h3>' + hBars(D.byE.filter(r => r.n).map(r => ({ label: r.type, labelHtml: esc(r.type), v: r.n, sub: L_(r.v) })), { fmt: v => nb(v) + " fois" }) + "</div></div>";
    h += hAtelierConsoPanel(f, to);
    h += '<div class="panel"><h3>Engins les plus consommateurs <small>top 10</small></h3>' + hBars(D.top.slice(0, 10).map(o => ({ label: o.engin + " " + C.label(o.engin), labelHtml: mono(o.engin) + ' <span class="muted">' + esc(C.label(o.engin)) + "</span>", v: o.v, sub: o.n + " interv." + (o.fuites ? " · " + o.fuites + " fuite(s)" : "") })), { fmt: L_ }) + "</div>";
    h += '<div class="panel"><h3>Consommation mensuelle <small>' + (D.monthly.length ? esc(D.monthly[0].long + " – " + D.monthly[D.monthly.length - 1].long) : "") + "</small></h3>" + hMonthsBars(D.monthly) + "</div>";
    h += '<div class="grid2"><div class="panel"><h3>Fuites répétées <small>2 fuites ou plus sur la période</small></h3>' + table([{ h: "Code engin", f: o => mono(o.engin) }, { h: "Engin", f: o => esc(C.label(o.engin)) }, { h: "Fuites", n: 1, f: o => '<span class="reste">' + nb(o.fuites) + "</span>" }, { h: "Litres", n: 1, f: o => L_(o.v) }, { h: "Dernière", f: o => fD(o.last) }], D.fuites, { empty: "Aucune fuite répétée : rien à signaler." }) + "</div>";
    h += '<div class="panel"><h3>Stock magasin et contrôle atelier</h3>' + table([{ h: "Huile", f: o => esc(o.huile) }, { h: "Fûts en stock", n: 1, f: o => "<b>" + nb(o.futsMag) + "</b>" }, { h: "Statut", f: o => pill(hStatut(o)) }], D.Hs) +
      (D.ecarts.length ? '<div class="banner crit" style="margin-top:10px">⚠ ' + D.ecarts.length + " écart(s) atelier : " + D.ecarts.map(a => esc(a.atelier + " · " + a.huile + " " + L_(a.ec))).join(" ; ") + "</div>" : '<div class="banner ok" style="margin-top:10px">✔ Consommations couvertes par les fûts sortis du magasin.</div>') + "</div></div>";
    return h; } };

/* consommation par atelier pour un type d'huile, sur la période du tableau de bord */
function hAtelierConsoPanel(f, to) {
  const all = [...S.hCon.values()].filter(c => inPeriod(c.date, f, to) && !isGraisse(c.huile)), hus = huilesConso();
  const hu = S.f.hdAtH !== undefined ? S.f.hdAtH : (S.f.hHuile || ""), L = all.filter(c => !hu || c.huile === hu), tot = L.reduce((t, c) => t + c.qte, 0);
  const ats = [...new Set(hAteliers().concat(L.map(c => c.atelier || "Non précisé")))];
  const rows = ats.map(a => { const X = L.filter(c => (c.atelier || "Non précisé") === a), v = X.reduce((t, c) => t + c.qte, 0), n = t => X.filter(c => c.entretien === t).length;
    return { atelier: a, v, n: X.length, jour: X.filter(c => c.equipe !== "NUIT").reduce((t, c) => t + c.qte, 0), nuit: X.filter(c => c.equipe === "NUIT").reduce((t, c) => t + c.qte, 0), vid: n("Vidange"), fui: n("Fuite"), niv: n("Remise à niveau"), eng: new Set(X.map(c => c.engin)).size }; })
    .filter(r => r.v > 0 || hAteliers().includes(r.atelier)).sort((a, b) => b.v - a.v);
  const sel = '<select id="hd-at-h" style="width:auto;min-width:200px"><option value="">Toutes les huiles</option>' + hus.map(x => "<option" + (x === hu ? " selected" : "") + ">" + esc(x) + "</option>").join("") + "</select>";
  let h = '<div class="panel"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px"><h3 style="margin:0">Consommation par atelier <small>' + (hu ? esc(hu) : "toutes les huiles") + " · " + L_(tot) + '</small></h3><span class="grow"></span><label class="muted" for="hd-at-h" style="font-size:12px;text-transform:uppercase;letter-spacing:.05em">Type d\'huile</label>' + sel + "</div>";
  if (!tot) return h + '<div class="empty">Aucune consommation' + (hu ? " de " + esc(hu) : "") + " sur la période.</div></div>";
  h += '<div style="margin-bottom:14px">' + hBars(rows.filter(r => r.v > 0).map(r => ({ label: r.atelier, labelHtml: esc(r.atelier), v: r.v, sub: r.n + " interv. · " + Math.round(r.v / tot * 100) + " %" })), { fmt: L_ }) + "</div>";
  h += table([{ h: "Atelier", f: r => "<b>" + esc(r.atelier) + "</b>" }, { h: "Litres", n: 1, f: r => "<b>" + L_(r.v) + "</b>" }, { h: "Part", n: 1, f: r => tot ? Math.round(r.v / tot * 100) + " %" : "–" }, { h: "Jour / nuit", n: 1, f: r => r.v ? L_(r.jour) + ' <span class="muted">/</span> ' + L_(r.nuit) : "–" },
    { h: "Interventions", n: 1, f: r => nb(r.n) }, { h: "Vidange", n: 1, f: r => nb(r.vid) }, { h: "Fuite", n: 1, f: r => r.fui ? '<span class="reste">' + nb(r.fui) + "</span>" : "0" }, { h: "Remise à niveau", n: 1, f: r => nb(r.niv) }, { h: "Engins servis", n: 1, f: r => nb(r.eng) }], rows);
  return h + "</div>";
}
document.addEventListener("change", e => { if (e.target.id === "ge-ptm") { S.f.gePtM = e.target.value; render(); } });
document.addEventListener("change", async e => { const el = e.target; if (!el.classList || !el.classList.contains("gp-at")) return; const c = el.dataset.code, o = Object.assign({}, S.params.ge_atelier || {}), x = { code: c, fam: ((GE.eng.find(r => r.code === c)) || {}).famille };
  if (el.value === gpAtFam(x)) delete o[c]; else o[c] = el.value;
  try { const r = await must(sb.from("params").update({ ge_atelier: o }).eq("id", 1).select().single()); S.params = Object.assign(S.params, r, { ge_atelier: (r && r.ge_atelier) || o }); toast("Engin " + c + " → " + GP_AT[el.value]); render(); } catch (err) { toast("Atelier : " + errMsg(err)); } });
document.addEventListener("change", e => { if (e.target.id === "ge-fam") { S.f.geFam = e.target.value; render(); } });
document.addEventListener("change", e => { if (e.target.id === "hd-at-h") { S.f.hdAtH = e.target.value; render(); } });

/* ---------- rapports PDF / Excel ---------- */
const H_PETROL = [15, 76, 92];
const pnb = v => nb(v).replace(/[\u202f\u00a0]/g, " ");
async function hReportPdf() {
  await loadScript("vendor/jspdf.umd.min.js"); await loadScript("vendor/jspdf.plugin.autotable.min.js");
  const [f, to] = hFilterPeriod(), D = hDashData(f, to, S.f.hHuile), { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a4" }), W = 210, M = 14, CW = W - 2 * M;
  const head = () => { doc.setFillColor(...H_PETROL); doc.rect(0, 0, W, 26, "F"); doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.text("RAPPORT – GESTION DES HUILES", M, 11);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.text((S.params.nom_chantier || "") + "   |   Période : " + hPerLabel(f, to) + (D.hu ? "   |   Huile : " + D.hu : ""), M, 19); doc.setTextColor(30); };
  head(); let y = 33;
  // indicateurs
  const K = [["Litres consommés", pnb(Math.round(D.tot))], ["Interventions", pnb(D.cons.length)], ["Engins servis", pnb(D.engins)], ["Fûts reçus (BL)", pnb(D.futsRecus)], ["Fûts sortis", pnb(D.futsSortis)], ["Alertes stock", pnb(D.alertes.length)]];
  const kw = (CW - 5 * 3) / 6; K.forEach(([l, v], i) => { const x = M + i * (kw + 3); doc.setDrawColor(210); doc.setFillColor(244, 248, 249); doc.roundedRect(x, y, kw, 18, 1.5, 1.5, "FD"); doc.setFillColor(...(i === 5 && D.alertes.length ? [184, 50, 42] : H_PETROL)); doc.rect(x, y, kw, 1.2, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(...(i === 5 && D.alertes.length ? [184, 50, 42] : [20, 30, 35])); doc.text(String(v), x + 3, y + 9); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(90); doc.text(l, x + 3, y + 14.5); });
  y += 25; doc.setTextColor(30);
  const section = (t) => { if (y > 262) { doc.addPage(); head(); y = 33; } doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.setTextColor(...H_PETROL); doc.text(t.toUpperCase(), M, y); doc.setDrawColor(...H_PETROL); doc.setLineWidth(0.4); doc.line(M, y + 1.5, M + CW, y + 1.5); doc.setLineWidth(0.2); doc.setTextColor(30); y += 4; };
  const tbl = (headRow, body, opt = {}) => { doc.autoTable(Object.assign({ startY: y, head: [headRow], body, theme: "grid", margin: { left: M, right: M, top: 32 }, styles: { fontSize: 8.6, cellPadding: 1.6, lineColor: [205, 214, 217], lineWidth: 0.1, textColor: 25 },
      headStyles: { fillColor: H_PETROL, textColor: 255, fontStyle: "bold" }, alternateRowStyles: { fillColor: [247, 250, 250] }, didDrawPage: d => { if (d.pageNumber > 1) head(); } }, opt)); y = doc.lastAutoTable.finalY + 8; };
  const barCell = (col, max) => ({ didDrawCell: d => { if (d.section !== "body" || d.column.index !== col) return; const v = d.cell.raw && d.cell.raw.v; if (!v) return; const w = (d.cell.width - 4) * v / max; doc.setFillColor(...H_PETROL); doc.rect(d.cell.x + 2, d.cell.y + d.cell.height / 2 - 1.6, Math.max(0.6, w), 3.2, "F"); } });
  // 1. par huile
  section("1. Consommation par type d'huile");
  const maxH = Math.max(1, ...D.byH.map(r => r.v));
  tbl(["Huile", "Litres", "Interventions", "Part", "Répartition"], D.byH.length ? D.byH.map(r => [r.huile, pnb(Math.round(r.v)) + " L", pnb(r.n), D.tot ? Math.round(r.v / D.tot * 100) + " %" : "", { content: "", v: r.v }]) : [["Aucune consommation sur la période", "", "", "", ""]],
    Object.assign({ columnStyles: { 1: { halign: "right", fontStyle: "bold", cellWidth: 24 }, 2: { halign: "right", cellWidth: 24 }, 3: { halign: "right", cellWidth: 16 }, 4: { cellWidth: 62 } } }, barCell(4, maxH)));
  // 2. par entretien
  section("2. Entretiens réalisés par type");
  tbl(["Type d'entretien", "Nombre", "Litres", "Litres / intervention"], D.byE.map(r => [r.type, pnb(r.n), pnb(Math.round(r.v)) + " L", r.n ? pnb(Math.round(r.v / r.n * 10) / 10) + " L" : "–"]), { columnStyles: { 1: { halign: "right" }, 2: { halign: "right", fontStyle: "bold" }, 3: { halign: "right" } } });
  // 3. top engins
  section("3. Engins les plus consommateurs (top 15)");
  const maxE = Math.max(1, ...D.top.map(o => o.v));
  tbl(["#", "Code", "Engin", "Litres", "Interv.", "Vidanges", "Fuites", ""], D.top.length ? D.top.slice(0, 15).map((o, i) => [i + 1, o.engin, C.label(o.engin), pnb(Math.round(o.v)) + " L", pnb(o.n), pnb(o.vid), o.fuites ? pnb(o.fuites) : "", { content: "", v: o.v }]) : [["", "", "Aucune consommation", "", "", "", "", ""]],
    Object.assign({ columnStyles: { 0: { cellWidth: 7, halign: "center" }, 1: { cellWidth: 16, fontStyle: "bold" }, 3: { halign: "right", fontStyle: "bold", cellWidth: 18 }, 4: { halign: "right", cellWidth: 13 }, 5: { halign: "right", cellWidth: 19 }, 6: { halign: "right", cellWidth: 14, textColor: [184, 50, 42], fontStyle: "bold" }, 7: { cellWidth: 34 } } }, barCell(7, maxE)));
  // 4. mensuel (graphique)
  section("4. Consommation mensuelle");
  if (y > 220) { doc.addPage(); head(); y = 33; section("4. Consommation mensuelle (suite)"); }
  const ch = 46, mx = Math.max(1, ...D.monthly.map(x => x.v)), n = Math.max(1, D.monthly.length), bw = CW / n;
  doc.setDrawColor(200); doc.line(M, y + ch, M + CW, y + ch);
  D.monthly.forEach((x, i) => { const hgt = x.v / mx * (ch - 8), bx = M + i * bw + bw * 0.18; if (x.v) { doc.setFillColor(...H_PETROL); doc.rect(bx, y + ch - hgt, bw * 0.64, hgt, "F"); doc.setFontSize(6.8); doc.setTextColor(60); doc.text(pnb(Math.round(x.v)), bx + bw * 0.32, y + ch - hgt - 1.2, { align: "center" }); }
    doc.setFontSize(6.8); doc.setTextColor(100); doc.text(x.label, bx + bw * 0.32, y + ch + 4, { align: "center" }); });
  y += ch + 11; doc.setTextColor(30);
  // 5. fuites
  section("5. Fuites répétées (2 fuites ou plus)");
  tbl(["Code", "Engin", "Fuites", "Litres (toutes interventions)", "Dernière intervention"], D.fuites.length ? D.fuites.map(o => [o.engin, C.label(o.engin), pnb(o.fuites), pnb(Math.round(o.v)) + " L", fD(o.last)]) : [["", "Aucune fuite répétée sur la période", "", "", ""]], { columnStyles: { 2: { halign: "right", fontStyle: "bold", textColor: [184, 50, 42] }, 3: { halign: "right" } } });
  // 6. stock et mouvements
  section("6. Stock magasin (état actuel) et mouvements de la période");
  tbl(["Huile", "Fûts en stock", "Litres en stock", "Statut", "Fûts reçus", "Fûts sortis", "Litres consommés"], D.Hs.map(o => { const m = D.mvt.find(x => x.huile === o.huile) || {}; return [o.huile, pnb(o.futsMag), pnb(Math.round(o.litMag)) + " L", hStatut(o), pnb(m.recus || 0), pnb(m.sortis || 0), pnb(Math.round(m.litres || 0)) + " L"]; }),
    { columnStyles: { 1: { halign: "right", fontStyle: "bold" }, 2: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } }, didParseCell: d => { if (d.section === "body" && d.column.index === 3) { const v = d.cell.raw; d.cell.styles.fontStyle = "bold"; d.cell.styles.textColor = v === "RUPTURE" ? [184, 50, 42] : v === "ALERTE" ? [176, 110, 0] : [44, 122, 75]; } } });
  // 7. contrôle
  section("7. Contrôle magasin / atelier");
  tbl(["Atelier", "Huile", "Écart (consommé au-delà de l'huile sortie)"], D.ecarts.length ? D.ecarts.map(a => [a.atelier, a.huile, pnb(Math.round(a.ec)) + " L"]) : [["Aucun écart", "", "Les consommations déclarées sont couvertes par les fûts sortis du magasin"]], { columnStyles: { 2: { fontStyle: D.ecarts.length ? "bold" : "normal" } } });
  const pages = doc.getNumberOfPages(); for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(130); doc.text((S.params.nom_chantier || "") + " – Rapport gestion des huiles", M, 290); doc.text("page " + p + "/" + pages, W - M, 290, { align: "right" }); }
  doc.save("Rapport_huiles_" + (f || "debut") + "_" + (to || today()) + ".pdf");
}
async function hReportXls() {
  await loadScript("vendor/exceljs.min.js");
  const [f, to] = hFilterPeriod(), D = hDashData(f, to, S.f.hHuile), wb = new ExcelJS.Workbook(); wb.creator = APPNAME;
  const PET = "FF0F4C5C", thin = { style: "thin", color: { argb: "FFC9D3D6" } }, bd = { top: thin, left: thin, bottom: thin, right: thin };
  const hdr = (ws, r, cols) => { const row = ws.getRow(r); cols.forEach((t, i) => { const c = row.getCell(i + 1); c.value = t; c.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" }, size: 10 }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PET } }; c.alignment = { vertical: "middle", horizontal: "center", wrapText: true }; c.border = bd; }); row.height = 30; };
  const put = (ws, r, vals, fmts = {}) => { const row = ws.getRow(r); vals.forEach((v, i) => { const c = row.getCell(i + 1); c.value = v; c.font = { name: "Arial", size: 10 }; c.border = bd; if (fmts[i]) c.numFmt = fmts[i]; if (typeof v === "number") c.alignment = { horizontal: "right" }; }); };
  const title = (ws, t, span) => { ws.mergeCells(1, 1, 1, span); const c = ws.getCell(1, 1); c.value = t; c.font = { name: "Arial", bold: true, size: 15, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PET } }; c.alignment = { vertical: "middle", indent: 1 }; ws.getRow(1).height = 28;
    ws.mergeCells(2, 1, 2, span); const s = ws.getCell(2, 1); s.value = (S.params.nom_chantier || "") + "  ·  Période : " + hPerLabel(f, to) + (D.hu ? "  ·  Huile : " + D.hu : "") + "  ·  édité le " + new Date().toLocaleDateString("fr-FR"); s.font = { name: "Arial", italic: true, size: 10, color: { argb: "FF5B6B73" } }; };
  const sec = (ws, r, t, span) => { ws.mergeCells(r, 1, r, span); const c = ws.getCell(r, 1); c.value = t.toUpperCase(); c.font = { name: "Arial", bold: true, size: 11, color: { argb: PET } }; c.border = { bottom: { style: "medium", color: { argb: PET } } }; ws.getRow(r).height = 20; };
  const L = "#,##0.0\" L\"", I = "#,##0";
  // --- Synthèse
  const ws = wb.addWorksheet("Synthèse", { views: [{ showGridLines: false }], pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } } });
  ws.columns = [{ width: 24 }, { width: 42 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 16 }, { width: 16 }];
  title(ws, "RAPPORT – GESTION DES HUILES", 7); let r = 4;
  const K = [["Litres consommés", D.tot, L], ["Interventions", D.cons.length, I], ["Engins servis", D.engins, I], ["Fûts reçus (BL)", D.futsRecus, I], ["Fûts sortis vers ateliers", D.futsSortis, I], ["Huiles en alerte / rupture", D.alertes.length, I]];
  sec(ws, r++, "Indicateurs clés", 7); K.forEach(([l, v, fm]) => { const a = ws.getCell(r, 1), b = ws.getCell(r, 3); ws.mergeCells(r, 1, r, 2); a.value = l; a.font = { name: "Arial", size: 10 }; b.value = v; b.numFmt = fm; b.font = { name: "Arial", bold: true, size: 11, color: { argb: PET } }; [a, b].forEach(c => c.border = bd); r++; }); r++;
  sec(ws, r++, "1. Consommation par type d'huile", 7); hdr(ws, r++, ["Huile", "", "Litres", "Interventions", "Part"]); ws.mergeCells(r - 1, 1, r - 1, 2); const r1 = r;
  D.byH.forEach(x => { put(ws, r, [x.huile, "", x.v, x.n, D.tot ? x.v / D.tot : 0], { 2: L, 3: I, 4: "0%" }); ws.mergeCells(r, 1, r, 2); r++; }); if (!D.byH.length) { put(ws, r, ["Aucune consommation sur la période"]); r++; }
  if (D.byH.length) ws.addConditionalFormatting({ ref: "C" + r1 + ":C" + (r - 1), rules: [{ type: "dataBar", cfvo: [{ type: "min" }, { type: "max" }], color: { argb: "FF9CC9D3" }, gradient: false }] }); r++;
  sec(ws, r++, "2. Entretiens réalisés par type", 7); hdr(ws, r++, ["Type d'entretien", "", "Nombre", "Litres", "L / intervention"]); ws.mergeCells(r - 1, 1, r - 1, 2);
  D.byE.forEach(x => { put(ws, r, [x.type, "", x.n, x.v, x.n ? x.v / x.n : 0], { 2: I, 3: L, 4: L }); ws.mergeCells(r, 1, r, 2); r++; }); r++;
  sec(ws, r++, "3. Engins les plus consommateurs (top 15)", 7); hdr(ws, r++, ["Code engin", "Engin", "Litres", "Interventions", "Vidanges", "Fuites", "Remises à niveau"]); const r3 = r;
  D.top.slice(0, 15).forEach(o => { put(ws, r, [o.engin, C.label(o.engin), o.v, o.n, o.vid, o.fuites, o.niv], { 2: L, 3: I, 4: I, 5: I, 6: I }); if (o.fuites >= 2) ws.getCell(r, 6).font = { name: "Arial", bold: true, color: { argb: "FFB8322A" } }; r++; });
  if (D.top.length) ws.addConditionalFormatting({ ref: "C" + r3 + ":C" + (r - 1), rules: [{ type: "dataBar", cfvo: [{ type: "min" }, { type: "max" }], color: { argb: "FF9CC9D3" }, gradient: false }] }); r++;
  sec(ws, r++, "4. Consommation mensuelle", 7); hdr(ws, r++, ["Mois", "", "Litres", "Interventions"]); ws.mergeCells(r - 1, 1, r - 1, 2); const r4 = r;
  D.monthly.forEach(x => { put(ws, r, [x.long, "", x.v, x.n], { 2: L, 3: I }); ws.mergeCells(r, 1, r, 2); r++; });
  if (D.monthly.length) ws.addConditionalFormatting({ ref: "C" + r4 + ":C" + (r - 1), rules: [{ type: "dataBar", cfvo: [{ type: "min" }, { type: "max" }], color: { argb: "FF9CC9D3" }, gradient: false }] }); r++;
  sec(ws, r++, "5. Fuites répétées (2 fuites ou plus)", 7); hdr(ws, r++, ["Code engin", "Engin", "Fuites", "Litres", "Dernière"]);
  if (D.fuites.length) D.fuites.forEach(o => { put(ws, r, [o.engin, C.label(o.engin), o.fuites, o.v, isoToDate(o.last)], { 2: I, 3: L, 4: "dd/mm/yyyy" }); r++; }); else { put(ws, r, ["Aucune fuite répétée"]); r++; } r++;
  sec(ws, r++, "6. Stock magasin (état actuel) – seuil d'alerte " + hSeuilTxt().replace(/[\u202f\u00a0]/g, " "), 7); hdr(ws, r++, ["Huile", "", "Fûts en stock", "Litres en stock", "Statut", "Fûts reçus (période)", "Fûts sortis (période)"]); ws.mergeCells(r - 1, 1, r - 1, 2);
  D.Hs.forEach(o => { const m = D.mvt.find(x => x.huile === o.huile) || {}, st = hStatut(o); put(ws, r, [o.huile, "", o.futsMag, o.litMag, st, m.recus || 0, m.sortis || 0], { 2: I, 3: L, 5: I, 6: I }); ws.mergeCells(r, 1, r, 2);
    const c = ws.getCell(r, 5); c.alignment = { horizontal: "center" }; c.font = { name: "Arial", bold: true, color: { argb: st === "RUPTURE" ? "FFB8322A" : st === "ALERTE" ? "FFB06E00" : "FF2C7A4B" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: st === "RUPTURE" ? "FFFBE3E1" : st === "ALERTE" ? "FFFFF1D6" : "FFE3F2E8" } }; r++; }); r++;
  sec(ws, r++, "7. Contrôle magasin / atelier", 7); hdr(ws, r++, ["Atelier", "Huile", "Écart (L)"]);
  if (D.ecarts.length) D.ecarts.forEach(a => { put(ws, r, [a.atelier, a.huile, a.ec], { 2: L }); ws.getCell(r, 3).font = { name: "Arial", bold: true, color: { argb: "FFB8322A" } }; r++; }); else { put(ws, r, ["Aucun écart", "Consommations couvertes par les fûts sortis"]); r++; }
  // --- feuilles de détail
  const detail = (name, cols, rows, widths) => { const s = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }], pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    s.columns = widths.map(w => ({ width: w })); hdr(s, 1, cols.map(c => c[0])); rows.forEach((v, i) => put(s, i + 2, v, Object.fromEntries(cols.map((c, j) => [j, c[1]]).filter(x => x[1])))); s.autoFilter = { from: "A1", to: { row: Math.max(1, rows.length + 1), column: cols.length } }; };
  detail("Consommation", [["Date", "dd/mm/yyyy"], ["Code engin"], ["Engin"], ["Huile"], ["Entretien"], ["Quantité", L], ["Atelier"], ["Compteur", I], ["Observations"]],
    D.cons.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "")).map(c => [isoToDate(c.date), c.engin, C.label(c.engin), c.huile, c.entretien, c.qte, c.atelier, c.compteur ?? null, c.obs]), [12, 12, 34, 16, 16, 12, 18, 11, 30]);
  detail("Entrées fûts", [["Date", "dd/mm/yyyy"], ["Huile"], ["Fûts BC", I], ["Fûts BL", I], ["L / fût", I], ["Litres livrés", L], ["N° BC"], ["N° BL"], ["Fournisseur"]],
    D.ents.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "")).map(e => [isoToDate(e.date), e.huile, e.bc ?? null, e.bl ?? null, e.cont, N(e.bl) * e.cont, e.numBc, e.numBl, e.fourn]), [12, 16, 10, 10, 9, 14, 16, 16, 22]);
  detail("Bons de sortie", [["Date", "dd/mm/yyyy"], ["N° bon de sortie"], ["Huile"], ["Atelier"], ["Fûts", I], ["Litres", L], ["Observations"]],
    D.sors.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "")).map(s => [isoToDate(s.date), s.numBs, s.huile, s.atelier, s.futs, s.futs * s.cont, s.obs]), [12, 18, 16, 18, 9, 12, 30]);
  saveBlob(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "Rapport_huiles_" + (f || "debut") + "_" + (to || today()) + ".xlsx");
}


/* petites barres horizontales (une seule série, une teinte) */
function hBars(rows, opt) { const max = Math.max(1, ...rows.map(r => r.v));
  if (!rows.length) return '<div class="empty">' + esc(opt.empty || "Aucune donnée sur la période.") + "</div>";
  return '<div class="hbars">' + rows.map(r => '<div class="hb" title="' + esc(r.label + " : " + opt.fmt(r.v) + (r.tip ? " · " + r.tip : "")) + '"><span class="hb-l">' + r.labelHtml + '</span><span class="hb-t"><i style="width:' + Math.max(1.5, r.v / max * 100).toFixed(1) + '%"></i></span><span class="hb-v">' + esc(opt.fmt(r.v)) + (r.sub ? ' <small>' + esc(r.sub) + "</small>" : "") + "</span></div>").join("") + "</div>"; }
function hMonths(cons) { const now = new Date(), ms = []; for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); ms.push(ymd(d).slice(0, 7)); }
  const v = ms.map(m => cons.filter(c => (c.date || "").slice(0, 7) === m).reduce((t, c) => t + c.qte, 0)), max = Math.max(1, ...v);
  const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  return '<div class="vbars">' + ms.map((m, i) => '<div class="vb" title="' + esc(MOIS[+m.slice(5) - 1] + " " + m.slice(0, 4) + " : " + L_(v[i])) + '"><span class="vb-v">' + (v[i] ? esc(nb(Math.round(v[i]))) : "") + '</span><span class="vb-t"><i style="height:' + (v[i] ? Math.max(2, v[i] / max * 100) : 0).toFixed(1) + '%"></i></span><span class="vb-l">' + MOIS[+m.slice(5) - 1] + "</span></div>").join("") + "</div>"; }

const H_TABS = () => [["stock", "Stock"], ["ent", "Entrées fûts (BC / BL)"], ["sor", "Sorties (bon de sortie)"], ["conso", "Consommation engins"], S.isAdmin && ["alim", "Alimentation atelier"]].filter(Boolean);
const hTab = () => { const t = S.f.hTab || "stock"; return H_TABS().some(x => x[0] === t) ? t : "stock"; };
VIEWS.huiles = { title: () => "Suivi huiles – " + (H_TABS().find(t => t[0] === hTab()) || [, ""])[1],
  tools() { const t = hTab();
    let h = '<div class="subtabs">' + H_TABS().map(([k, l]) => '<button class="btn" data-htab="' + k + '" aria-pressed="' + (k === t) + '">' + l + "</button>").join("") + "</div>";
    const hSel = '<select id="h-h"><option value="">Toutes les huiles</option>' + (t === "conso" || t === "alim" ? huilesConso() : huilesList()).map(x => '<option' + (x === S.f.hHuile ? " selected" : "") + ">" + esc(x) + "</option>").join("") + "</select>";
    if (t === "ent") h += '<div class="tools">' + searchF("h-q", S.f.hQ, "BC, BL, fournisseur…") + field("h-h", "Huile", hSel) + '<span class="grow"></span><button class="btn" data-act="h-xls" data-k="ent">Exporter Excel</button>' + (S.canWrite ? '<button class="btn" data-act="imp-h_ent">Importer Excel</button><button class="btn primary" data-act="h-new-ent">+ Entrée de fûts</button>' : "") + "</div>";
    if (t === "sor") h += '<div class="tools">' + searchF("h-q", S.f.hQ, "N° bon de sortie, atelier…") + field("h-h", "Huile", hSel) + '<span class="grow"></span><button class="btn" data-act="h-xls" data-k="sor">Exporter Excel</button>' + (S.canWrite ? '<button class="btn" data-act="imp-h_sor">Importer Excel</button><button class="btn primary" data-act="h-new-sor">+ Bon de sortie</button>' : "") + "</div>";
    if (t === "conso") h += '<div class="tools">' + searchF("h-q", S.f.hQ, "Code engin, entretien…") + field("h-h", "Huile", hSel) + field("h-f", "Du", '<input id="h-f" type="date" value="' + esc(S.f.hFrom) + '">') + field("h-t", "Au", '<input id="h-t" type="date" value="' + esc(S.f.hTo) + '">') +
      '<span class="grow"></span><button class="btn" data-act="h-xls" data-k="conso">Exporter Excel</button>' + (S.canWrite ? '<button class="btn" data-act="imp-h_con">Importer Excel</button><button class="btn primary" data-act="h-new-con">+ Consommation</button>' : "") + "</div>";
    if (t === "alim") h += '<div class="tools">' + field("h-h", "Huile", hSel) +
      '<label class="chk" style="align-self:flex-end;margin-bottom:8px"><input type="checkbox" id="h-vides"' + (S.f.hVides ? " checked" : "") + '> Afficher les fûts vides</label><span class="grow"></span><button class="btn" data-act="h-xls" data-k="alim">Exporter Excel</button><button class="btn primary" data-act="h-new-dep">+ Fût déjà ouvert en atelier</button></div>';
    if (t === "stock") h += '<div class="tools"><span class="grow muted">Magasin : fûts livrés (BL) − fûts sortis (bons de sortie). Atelier : litres reçus − litres consommés.</span><button class="btn" data-act="h-xls" data-k="stock">Exporter Excel</button></div>';
    return h; },
  bind() { const hh = $("#h-h"); if (hh) hh.onchange = e => { S.f.hHuile = e.target.value; render(); };
    const hv = $("#h-vides"); if (hv) hv.onchange = e => { S.f.hVides = e.target.checked; render(); };
    const q = $("#h-q"); if (q) q.oninput = e => { S.f.hQ = e.target.value; render(); };
    ["h-f", "h-t"].forEach(id => { const el = $("#" + id); if (el) el.onchange = () => { S.f.hFrom = $("#h-f").value; S.f.hTo = $("#h-t").value; render(); }; }); },
  rows(k) { const q = norm(S.f.hQ), hu = S.f.hHuile;
    if (k === "ent") return [...S.hEnt.values()].filter(e => !e.depart && (!hu || e.huile === hu) && (!q || norm([e.numBc, e.numBl, e.fourn, e.obs, e.huile].join(" ")).includes(q))).sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id);
    if (k === "sor") return [...S.hSor.values()].filter(s => !s.depart && (!hu || s.huile === hu) && (!q || norm([s.numBs, s.atelier, s.obs, s.huile].join(" ")).includes(q))).sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id);
    return [...S.hCon.values()].filter(c => (!hu || c.huile === hu) && inPeriod(c.date, S.f.hFrom, S.f.hTo) && (!q || norm([c.engin, C.label(c.engin), c.entretien, c.atelier, c.obs, c.huile].join(" ")).includes(q))).sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id); },
  body() { const t = hTab(), H = hCompute();
    const acts = (k, d) => (S.isAdmin || (S.canWrite && d.createdBy === S.uid)) ? '<div class="rowact"><button class="btn small" data-act="h-edit" data-k="' + k + '" data-id="' + d.id + '">Modifier</button><button class="btn small danger" data-act="h-del" data-k="' + k + '" data-id="' + d.id + '">Suppr.</button></div>' : "";
    if (t === "stock") { const rows = [...H.values()];
      let h = '<div class="panel"><h3>Stock magasin <small>par type d\'huile</small></h3>' + table([{ h: "Huile", f: o => "<b>" + esc(o.huile) + "</b>" }, { h: "Stock de départ", n: 1, f: o => nb(o.futsDep) }, { h: "Fûts en stock", n: 1, f: o => '<b class="' + (hStatut(o) !== "OK" ? "reste" : "") + '">' + nb(o.futsMag) + "</b>" }, { h: "Litres en stock", n: 1, f: o => L_(o.litMag) },
        { h: "Statut", f: o => pill(hStatut(o)) }], rows) + '<p class="hint">ALERTE quand il reste ' + esc(hSeuilTxt()) + " ou moins (seuils réglables dans Paramètres), RUPTURE à 0.</p></div>";
      return h; }
    if (t === "alim") return S.isAdmin ? hAlimBody() : "";
    if (t === "ent") { const r = this.rows("ent"); return '<div class="more">' + r.length + " ligne(s) · " + nb(r.reduce((s, e) => s + N(e.bl), 0)) + " fût(s) livré(s). Seuls les fûts livrés (BL) entrent en stock.</div>" + table([{ h: "Date", f: e => fD(e.date) }, { h: "Huile", f: e => "<b>" + esc(e.huile) + "</b>" },
      { h: "Fûts BC", n: 1, f: e => nb(e.bc) }, { h: "Fûts BL", n: 1, f: e => nb(e.bl) }, { h: "Reste", n: 1, f: e => { const x = N(e.bc) - N(e.bl); return x > 0 ? '<span class="reste">' + nb(x) + "</span>" : ""; } }, { h: "L / fût", n: 1, f: e => nb(e.cont) }, { h: "Litres livrés", n: 1, f: e => L_(N(e.bl) * e.cont) },
      { h: "N° BC", f: e => mono(e.numBc) }, { h: "N° BL", f: e => mono(e.numBl) }, { h: "Fournisseur", f: e => esc(e.fourn) }, { h: "Observations", f: e => esc(e.obs) }, { h: "Saisi par", f: e => who(e.createdBy) }, { h: "", f: e => acts("ent", e) }], r, { empty: "Aucune entrée de fûts." }); }
    if (t === "sor") { const r = this.rows("sor"), TC = hTotCtl().rows, ecs = r.filter(s => TC.has(s.id) && ["EXCÈS", "MANQUE", "ERREUR"].includes(TC.get(s.id).statut)), nCtl = r.filter(s => TC.has(s.id) && TC.get(s.id).prev).length;
      const ban = ecs.length ? '<div class="banner crit">⚠ ' + ecs.length + " écart(s) totalisateur : " + ecs.slice(0, 6).map(s => { const c = TC.get(s.id); return esc((s.atelier || "?") + " · " + s.huile + " · " + fD(s.date) + " : " + (c.statut === "ERREUR" ? "index inférieur au précédent" : (c.ec > 0 ? "+" : "") + L_(c.ec))); }).join(" ; ") + (ecs.length > 6 ? " …" : "") + "</div>"
        : (nCtl ? '<div class="banner ok">✔ Totalisateurs conformes : les litres débités aux pistolets correspondent aux fûts sortis (tolérance ' + nb(hTolTot()) + " %).</div>" : "");
      const tc = (s, f) => { const c = TC.get(s.id); return c && c.prev ? f(c) : '<span class="muted">–</span>'; };
      return ban + '<div class="more">' + r.length + " bon(s) de sortie · " + nb(r.reduce((s, x) => s + x.futs, 0)) + " fût(s) sorti(s) vers les ateliers.</div>" + table([{ h: "Date", f: s => fD(s.date) }, { h: "N° bon de sortie", f: s => mono(s.numBs) }, { h: "Huile", f: s => "<b>" + esc(s.huile) + "</b>" },
      { h: "Atelier", f: s => esc(s.atelier) }, { h: "Fûts", n: 1, f: s => "<b>" + nb(s.futs) + "</b>" }, { h: "Litres", n: 1, f: s => L_(s.futs * s.cont) }, { h: "Qté totalisateur", n: 1, f: s => s.tot === null ? '<span class="muted">–</span>' : mono(nb(s.tot)) },
      { h: "Débité pistolet", n: 1, f: s => tc(s, c => L_(c.debit)) }, { h: "Fûts sortis depuis relevé préc.", n: 1, f: s => tc(s, c => L_(c.attendu) + (c.nbs > 1 ? ' <span class="muted">(' + c.nbs + " BS)</span>" : "")) },
      { h: "Écart", n: 1, f: s => tc(s, c => '<b class="' + (c.statut === "OK" ? "" : "reste") + '">' + (c.ec > 0 ? "+" : "") + L_(c.ec) + "</b>") }, { h: "Contrôle", f: s => TC.has(s.id) ? totPill(TC.get(s.id).statut) : '<span class="muted">–</span>' },
      { h: "Observations", f: s => esc(s.obs) }, { h: "Saisi par", f: s => who(s.createdBy) }, { h: "", f: s => acts("sor", s) }], r, { empty: "Aucun bon de sortie." }) +
      '<p class="hint">Contrôle totalisateur (par atelier et par huile) : à chaque bon de sortie, relevez l\'index du totalisateur du pistolet au moment de la mise en place du nouveau fût. Débité pistolet = index − index du relevé précédent ; il doit égaler les litres des fûts sortis depuis ce relevé (fût(s) du bon précédent). Écart toléré : ' + nb(hTolTot()) + " % (Paramètres), minimum 1 L.</p>"; }
    if (t === "conso") { const r = this.rows("conso"); return '<div class="more">' + r.length + " intervention(s) · " + L_(r.reduce((s, c) => s + c.qte, 0)) + " consommé(s)</div>" + table([{ h: "Date", f: c => fD(c.date) }, { h: "Code engin", f: c => mono(c.engin) }, { h: "Engin", f: c => esc(C.label(c.engin)) },
      { h: "Huile", f: c => "<b>" + esc(c.huile) + "</b>" }, { h: "Entretien", f: c => '<span class="pill ' + (c.entretien === "Fuite" ? "p-crit" : c.entretien === "Vidange" ? "p-info" : "p-warn") + '">' + esc(c.entretien) + "</span>" }, { h: "Qté", n: 1, f: c => "<b>" + L_(c.qte) + "</b>" },
      { h: "Atelier", f: c => esc(c.atelier) }, { h: "Équipe", f: c => c.equipe === "NUIT" ? '<span class="pill p-info">Nuit</span>' : '<span class="pill p-ok">Jour</span>' }, { h: "Compteur", n: 1, f: c => nb(c.compteur) }, { h: "Observations", f: c => esc(c.obs) }, { h: "Saisi par", f: c => who(c.createdBy) }, { h: "", f: c => acts("con", c) }], r, { empty: "Aucune consommation." }); }
    return ""; } };
document.addEventListener("change", e => { if (e.target.id === "h-at") { S.f.hAt = e.target.value; render(); } if (e.target.id === "h-eng-h") { S.f.hEngH = e.target.value; render(); } if (e.target.id === "h-eng") { S.f.hEng = e.target.value.trim().split(/\s+[–-]\s+/)[0]; render(); const i = $("#h-eng"); if (i) i.focus(); } });
document.addEventListener("click", e => { const b = e.target.closest("[data-htab]"); if (!b) return; S.f.hTab = b.dataset.htab; S.f.hQ = ""; render(true); });

/* ---------- alimentation atelier : fûts sortis du magasin (ou déjà ouverts) et leur consommation, fût par fût ---------- */
const hAteliers = () => { const L = (S.params.ateliers || []).slice(); for (const s of S.hSor.values()) if (s.atelier && !L.includes(s.atelier)) L.push(s.atelier); return L; };
const daysBetween = (a, b) => a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5)) : 0;
/* chaque bon de sortie de n fûts = n fûts ; la consommation de l'atelier est imputée aux fûts dans l'ordre de mise en service (premier entré, premier consommé) */
function hFuts() {
  const G = new Map(), g = (at, h) => { const k = at + "|" + h; if (!G.has(k)) G.set(k, { atelier: at, huile: h, futs: [], depasse: 0, cons: [] }); return G.get(k); };
  const sors = [...S.hSor.values()].sort((a, b) => (b.depart - a.depart) || (a.date || "").localeCompare(b.date || "") || a.id - b.id);
  for (const s of sors) { if (isGraisse(s.huile)) continue; const o = g(s.atelier || "Non précisé", s.huile), cap1 = s.depart ? s.litres : s.cont; let n = s.futs, i = 0;
    while (n > 1e-9) { const part = Math.min(1, n); i++; o.futs.push({ src: s, atelier: o.atelier, huile: o.huile, date: s.date, cap: cap1 * part, cont: s.cont * part, cons: 0, consJ: 0, consN: 0, engins: new Set(), n: 0, last: "",
      label: s.depart ? "Fût ouvert (avant l'application)" : "BS " + (s.numBs || "#" + s.id) + (s.futs > 1 ? " · fût " + i + "/" + Math.ceil(s.futs) : "") }); n -= part; } }
  const cons = [...S.hCon.values()].sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.id - b.id);
  for (const c of cons) { if (isGraisse(c.huile)) continue; const o = g(c.atelier || "Non précisé", c.huile); o.cons.push(c); let q = c.qte;
    for (const u of o.futs) { if (q <= 1e-9) break; const r = u.cap - u.cons; if (r <= 1e-9) continue; const t = Math.min(r, q); u.cons += t; if (c.equipe === "NUIT") u.consN += t; else u.consJ += t; q -= t; u.engins.add(c.engin); u.n++; if ((c.date || "") > u.last) u.last = c.date; }
    if (q > 1e-9) o.depasse += q; }
  const t = today(), d30 = ymd(new Date(Date.now() - 30 * 864e5)), futs = [];
  for (const o of G.values()) { o.reste = 0; o.actifs = 0; o.pleins = 0; o.vides = 0;
    for (const u of o.futs) { u.grp = o; u.reste = Math.max(0, u.cap - u.cons); u.pct = u.cont ? Math.min(100, u.reste / u.cont * 100) : 0; /* niveau réel : reste ÷ contenance */ u.statut = u.reste <= 0.5 ? "Vide" : (u.cons > 0 || u.src.depart ? "En cours" : "Plein (non entamé)"); /* un fût déjà ouvert est entamé */
      u.jours = daysBetween(u.date, u.statut === "Vide" ? (u.last || t) : t); o.reste += u.reste; if (u.statut === "Vide") o.vides++; else if (u.statut === "En cours") o.actifs++; else o.pleins++; futs.push(u); }
    o.c30 = o.cons.filter(c => (c.date || "") >= d30).reduce((s, c) => s + c.qte, 0); o.moyJ = o.c30 / 30; o.autonomie = o.moyJ > 0 ? o.reste / o.moyJ : null;
    const vid = o.futs.filter(u => u.statut === "Vide" && u.jours > 0); o.dureeMoy = vid.length ? vid.reduce((s, u) => s + u.jours, 0) / vid.length : null; }
  return { groups: [...G.values()].sort((a, b) => a.atelier.localeCompare(b.atelier) || a.huile.localeCompare(b.huile)), futs };
}
const hAlimFilter = u => (!S.f.hAt || u.atelier === S.f.hAt) && (!S.f.hHuile || u.huile === S.f.hHuile) && (S.f.hVides || u.statut !== "Vide");
const hBar = pct => '<span class="fbar" title="' + Math.round(pct) + ' % restant"><i style="width:' + Math.max(0, Math.min(100, pct)).toFixed(0) + "%;background:" + (pct <= 15 ? "var(--crit)" : pct <= 40 ? "var(--warn, #d89614)" : "var(--ok, #2e8b57)") + '"></i></span> ' + Math.round(pct) + " %";
function hAlimBody() {
  const { groups, futs } = hFuts(), Gs = groups.filter(o => !S.f.hHuile || o.huile === S.f.hHuile), U = futs.filter(hAlimFilter);
  const actifs = Gs.reduce((t, o) => t + o.actifs, 0), pleins = Gs.reduce((t, o) => t + o.pleins, 0), reste = Gs.reduce((t, o) => t + o.reste, 0), c30 = Gs.reduce((t, o) => t + o.c30, 0), dep = Gs.filter(o => o.depasse > 0.5);
  let h = '<div class="kpis">' + kpi("Fûts entamés", nb(actifs), "acc") + kpi("Fûts pleins en atelier", nb(pleins)) + kpi("Litres restants en atelier", L_(reste), "txt") + kpi("Consommé (30 derniers jours)", L_(c30), "txt") + kpi("Fûts vidés", nb(Gs.reduce((t, o) => t + o.vides, 0))) + "</div>";
  h += dep.length ? '<div class="banner crit">⚠ Consommation non couverte par des fûts : ' + dep.map(o => esc(o.atelier) + " · " + esc(o.huile) + " : " + L_(o.depasse)).join(" ; ") + ". Il manque un bon de sortie ou un fût ouvert, ou une consommation est mal saisie.</div>"
    : (Gs.length ? '<div class="banner ok">✔ Toute la consommation déclarée est couverte par les fûts sortis vers les ateliers.</div>' : '<div class="banner info">Aucun fût en atelier. Saisissez les fûts déjà ouverts (bouton « + Fût déjà ouvert en atelier »), puis les bons de sortie et les consommations.</div>');
  const low = Gs.filter(o => o.autonomie !== null && o.autonomie < 7 && o.reste > 0); if (low.length) h += '<div class="banner crit">⏱ Bientôt à court (moins de 7 jours au rythme des 30 derniers jours) : ' + low.map(o => esc(o.atelier) + " · " + esc(o.huile) + " (≈ " + nb(Math.round(o.autonomie)) + " j)").join(" ; ") + ". Prévoir un bon de sortie.</div>";
  const atList = hAteliers(); if (S.f.hAt && !atList.includes(S.f.hAt)) S.f.hAt = "";
  const atSel = '<select id="h-at" style="width:auto;min-width:220px"><option value="">Tous les ateliers</option>' + atList.map(x => "<option" + (x === S.f.hAt ? " selected" : "") + ">" + esc(x) + "</option>").join("") + "</select>";
  h += '<div class="panel"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px"><h3 style="margin:0">Fûts en atelier <small>' + U.length + " fût(s) · " + L_(U.reduce((t, u) => t + u.reste, 0)) + ' restant(s)</small></h3><span class="grow"></span><label class="muted" for="h-at" style="font-size:12px;text-transform:uppercase;letter-spacing:.05em">Atelier</label>' + atSel + "</div>" +
    table([].concat(S.f.hAt ? [] : [{ h: "Atelier", f: u => "<b>" + esc(u.atelier) + "</b>" }], [{ h: "Huile", f: u => "<b>" + esc(u.huile) + "</b>" }, { h: "Mis en service", f: u => fD(u.date) },
      { h: "Consommé", n: 1, f: u => L_(u.cons) }, { h: "Consommé jour / nuit", n: 1, f: u => u.cons ? L_(u.consJ) + ' <span class="muted">/</span> ' + L_(u.consN) : '<span class="muted">–</span>' }, { h: "Reste", n: 1, f: u => "<b>" + L_(u.reste) + "</b>" }, { h: "Niveau", f: u => hBar(u.pct) },
      { h: "Engins servis", n: 1, f: u => '<span title="' + esc([...u.engins].join(", ")) + '">' + nb(u.engins.size) + "</span>" },
      { h: "Moyenne / jour", n: 1, f: u => u.grp.moyJ ? L_(u.grp.moyJ) : '<span class="muted">–</span>' }, { h: "Durée moy. d'un fût", n: 1, f: u => u.grp.dureeMoy === null ? '<span class="muted">–</span>' : nb(Math.round(u.grp.dureeMoy)) + " j" }]),
      U.slice().sort((a, b) => a.atelier.localeCompare(b.atelier) || a.huile.localeCompare(b.huile) || (a.date || "").localeCompare(b.date || "")), { empty: "Aucun fût en cours" + (S.f.hAt ? " à l'" + S.f.hAt.toLowerCase() : "") + (S.f.hVides ? "" : " (cochez « Afficher les fûts vides » pour l'historique)") + "." }) + "</div>";
  h += hDepartPanel(futs);
  h += hEnginConsoPanel();
  return h + '<p class="hint">La consommation de chaque atelier est imputée aux fûts dans l\'ordre de mise en service : les fûts déjà ouverts d\'abord, puis les bons de sortie par date. Niveau = reste ÷ contenance du fût. Un fût est vide quand il reste moins de 0,5 L. Les fûts déjà ouverts ne sont pas comptés dans le stock magasin. Moyenne / jour = consommation de cette huile dans l\'atelier sur les 30 derniers jours ÷ 30. Durée moy. d\'un fût = nombre de jours moyen entre la mise en service et la dernière consommation des fûts vidés. Autonomie = litres restants ÷ moyenne / jour.</p>';
}
/* stock de départ : fûts déjà entamés en atelier au démarrage, valeurs modifiables */
function hDepartPanel(futs) {
  const D = futs.filter(u => u.src.depart && (!S.f.hAt || u.atelier === S.f.hAt) && (!S.f.hHuile || u.huile === S.f.hHuile))
    .sort((a, b) => a.atelier.localeCompare(b.atelier) || a.huile.localeCompare(b.huile) || a.src.id - b.src.id);
  const tot = D.reduce((t, u) => t + u.cap, 0);
  return '<div class="panel"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px"><h3 style="margin:0">Stock de départ – fûts entamés <small>' + D.length + " fût(s) · " + L_(tot) + " au départ" + (S.f.hAt ? " · " + esc(S.f.hAt) : "") + '</small></h3><span class="grow"></span><button class="btn small primary" data-act="h-new-dep">+ Fût déjà ouvert</button></div>' +
    table([{ h: "Atelier", f: u => "<b>" + esc(u.atelier) + "</b>" }, { h: "Huile", f: u => "<b>" + esc(u.huile) + "</b>" }, { h: "Date de saisie", f: u => fD(u.date) },
      { h: "Contenance (L)", n: 1, f: u => '<input class="dep-cont" data-id="' + u.src.id + '" type="number" min="1" step="any" value="' + esc(u.src.cont) + '" style="width:85px;text-align:right">' },
      { h: "Quantité au départ (L)", n: 1, f: u => '<input class="dep-l" data-id="' + u.src.id + '" type="number" min="0" step="any" value="' + esc(u.src.litres) + '" style="width:95px;text-align:right">' },
      { h: "Consommé depuis", n: 1, f: u => L_(u.cons) }, { h: "Reste actuel", n: 1, f: u => "<b>" + L_(u.reste) + "</b>" },
      { h: "", f: u => '<div class="rowact"><button class="btn small primary" data-act="dep-save" data-id="' + u.src.id + '">Enregistrer</button><button class="btn small" data-act="h-edit" data-k="dep" data-id="' + u.src.id + '">Modifier</button><button class="btn small danger" data-act="h-del" data-k="dep" data-id="' + u.src.id + '">Suppr.</button></div>' }],
      D, { empty: "Aucun fût entamé saisi au départ." }) + '<p class="hint">Corrigez la contenance ou la quantité au départ puis cliquez « Enregistrer » ; « Modifier » permet aussi de changer l\'atelier, l\'huile ou la date. Le reste et le niveau sont recalculés aussitôt.</p></div>';
}
async function depSave(id) { const s0 = S.hSor.get(id); if (!s0) return;
  const c = +String($('.dep-cont[data-id="' + id + '"]').value).replace(",", "."), l = +String($('.dep-l[data-id="' + id + '"]').value).replace(",", ".");
  if (!(c > 0)) { toast("Contenance invalide."); return; } if (!(l > 0)) { toast("Quantité au départ invalide."); return; } if (l > c) { toast("La quantité au départ dépasse la contenance du fût."); return; }
  const r = await must(sb.from("huile_sorties").update({ contenance: c, litres: l }).eq("id", id).select()); if (!r.length) { toast("Modification refusée."); return; }
  S.hSor.set(id, mapHS(r[0])); schedule(); toast("Fût " + s0.huile + " (" + s0.atelier + ") : " + nb(l) + " L sur " + nb(c) + " L enregistrés."); }
/* consommation d'un engin : totaux par huile, nombre d'interventions par type, historique */
function hEnginConsoPanel() {
  const all = [...S.hCon.values()], codes = [...new Set(all.map(c => c.engin).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
  const sel = '<input id="h-eng" list="dl-h-eng" value="' + esc(S.f.hEng || "") + '" placeholder="Écrire ou choisir le code engin" autocomplete="off" style="width:auto;min-width:260px"><datalist id="dl-h-eng">' + codes.map(c => '<option value="' + esc(c) + '">' + esc(C.label(c) || "") + "</option>").join("") + "</datalist>";
  let h = '<div class="panel"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px"><h3 style="margin:0">Consommation par engin</h3><span class="grow"></span><label class="muted" for="h-eng" style="font-size:12px;text-transform:uppercase;letter-spacing:.05em">Engin</label>' + sel + "</div>";
  if (!codes.length) return h + '<div class="empty">Aucune consommation saisie pour l\'instant.</div></div>';
  if (!S.f.hEng) return h + '<div class="empty">Écrivez ou choisissez un code engin pour voir sa consommation d\'huile et son historique.</div></div>';
  if (!codes.includes(S.f.hEng)) return h + '<div class="empty">' + (C.engMap.has(S.f.hEng) ? "Aucune consommation d'huile saisie pour l'engin " + esc(S.f.hEng) + " (" + esc(C.label(S.f.hEng)) + ")." : "Code engin « " + esc(S.f.hEng) + " » inconnu.") + "</div></div>";
  h = h.replace('<h3 style="margin:0">Consommation par engin</h3>', '<h3 style="margin:0">Consommation par engin <small>' + esc(S.f.hEng + (C.label(S.f.hEng) ? " – " + C.label(S.f.hEng) : "")) + "</small></h3>");
  const L = all.filter(c => c.engin === S.f.hEng).sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id), cnt = t => L.filter(c => c.entretien === t).length;
  h += '<div class="kpis">' + kpi("Total consommé", L_(L.reduce((t, c) => t + c.qte, 0)), "txt") + kpi("Vidanges", nb(cnt("Vidange"))) + kpi("Fuites", nb(cnt("Fuite")), cnt("Fuite") ? "crit" : "") + kpi("Remises à niveau", nb(cnt("Remise à niveau"))) + kpi("Interventions", nb(L.length)) + "</div>";
  const byH = [...new Set(L.map(c => c.huile))].map(hu => { const X = L.filter(c => c.huile === hu), n = t => X.filter(c => c.entretien === t).length; return { huile: hu, tot: X.reduce((t, c) => t + c.qte, 0), vid: n("Vidange"), fui: n("Fuite"), niv: n("Remise à niveau"), last: X[0].date }; }).sort((a, b) => b.tot - a.tot);
  h += "<h4>Total par huile</h4>" + table([{ h: "Huile", f: o => "<b>" + esc(o.huile) + "</b>" }, { h: "Total consommé", n: 1, f: o => "<b>" + L_(o.tot) + "</b>" }, { h: "Vidange", n: 1, f: o => nb(o.vid) }, { h: "Fuite", n: 1, f: o => o.fui ? '<span class="reste">' + nb(o.fui) + "</span>" : "0" }, { h: "Remise à niveau", n: 1, f: o => nb(o.niv) }, { h: "Dernière conso", f: o => fD(o.last) }], byH);
  const hus = [...new Set(L.map(c => c.huile))].sort(); if (S.f.hEngH && !hus.includes(S.f.hEngH)) S.f.hEngH = "";
  const LH = S.f.hEngH ? L.filter(c => c.huile === S.f.hEngH) : L;
  h += '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:14px 0 6px"><h4 style="margin:0">Historique de consommation <small class="muted">' + LH.length + " intervention(s) · " + L_(LH.reduce((t, c) => t + c.qte, 0)) + '</small></h4><span class="grow"></span><label class="muted" for="h-eng-h" style="font-size:12px;text-transform:uppercase;letter-spacing:.05em">Type d\'huile</label><select id="h-eng-h" style="width:auto;min-width:180px"><option value="">Toutes les huiles</option>' +
    hus.map(x => "<option" + (x === S.f.hEngH ? " selected" : "") + ">" + esc(x) + "</option>").join("") + "</select></div>" + table([{ h: "Date", f: c => fD(c.date) }, { h: "Huile", f: c => "<b>" + esc(c.huile) + "</b>" }, { h: "Entretien", f: c => '<span class="pill ' + (c.entretien === "Fuite" ? "p-crit" : c.entretien === "Vidange" ? "p-info" : "p-warn") + '">' + esc(c.entretien) + "</span>" },
    { h: "Quantité", n: 1, f: c => "<b>" + L_(c.qte) + "</b>" }, { h: "Atelier", f: c => esc(c.atelier) || '<span class="muted">–</span>' }, { h: "Équipe", f: c => c.equipe === "NUIT" ? '<span class="pill p-info">Nuit</span>' : '<span class="pill p-ok">Jour</span>' }, { h: "Compteur", n: 1, f: c => nb(c.compteur) }, { h: "Observations", f: c => esc(c.obs) }, { h: "Saisi par", f: c => who(c.createdBy) }], LH, { limit: 500 });
  return h + "</div>";
}
function hDepForm(d) { const isNew = !d; d = d || { date: today(), huile: S.f.hHuile || huilesList()[0], atelier: S.f.hAt || (S.params.ateliers || [])[0], cont: hContStd(S.f.hHuile || huilesList()[0]), litres: "" };
  const ov = modal(isNew ? "Fût déjà ouvert en atelier" : "Modifier le fût ouvert", '<p class="muted" style="margin-top:0">Pour un fût déjà entamé avant l\'utilisation de l\'application. Il n\'est pas déduit du stock magasin ; la consommation des engins sera imputée sur ce fût en premier.</p><div class="fgrid">' +
    F("hd-date", "Date de la saisie", '<input id="hd-date" type="date" value="' + esc(d.date) + '">') + F("hd-at", "Atelier *", atelierSel("hd-at", d.atelier)) + F("hd-h", "Type d'huile *", huileSel("hd-h", d.huile)) +
    F("hd-cont", "Contenance du fût (litres)", '<input id="hd-cont" type="number" min="1" step="any" value="' + esc(d.cont) + '">') + F("hd-l", "Litres restants dans le fût *", '<input id="hd-l" type="number" min="0" step="any" value="' + esc(d.litres || "") + '" placeholder="estimation, ex. 120">') +
    (isNew ? F("hd-n", "Nombre de fûts identiques", '<input id="hd-n" type="number" min="1" step="1" value="1"><div class="hint">Plusieurs fûts de la même huile avec le même reste.</div>') : "") + F("hd-obs", "Observations", '<input id="hd-obs" value="' + esc(d.obs || "") + '">', "full") + "</div>",
    async ov => { const l = fnum(ov, "hd-l"), cont = fnum(ov, "hd-cont") || hContStd(fv(ov, "hd-h")), n = isNew ? Math.round(fnum(ov, "hd-n") || 1) : 1;
      if (!(l > 0)) return "Saisissez les litres restants dans le fût."; if (l > cont) return "Les litres restants dépassent la contenance du fût."; if (!(n >= 1)) return "Nombre de fûts invalide.";
      const row = { date: fv(ov, "hd-date") || today(), atelier: fv(ov, "hd-at"), huile: fv(ov, "hd-h"), futs: 1, contenance: cont, litres: l, source: "depart", obs: fv(ov, "hd-obs") || "Fût ouvert avant l'application" };
      if (!isNew) return hSave("huile_sorties", mapHS, S.hSor, d, row, "Fût ouvert");
      const r = await must(sb.from("huile_sorties").insert(Array.from({ length: n }, () => Object.assign({}, row))).select()); r.forEach(x => S.hSor.set(x.id, mapHS(x))); schedule(); toast(n + " fût(s) ouvert(s) enregistré(s) à l'" + row.atelier.toLowerCase() + "."); }, isNew ? "Enregistrer" : "Enregistrer");
  if (isNew) ov.querySelector("#hd-h").addEventListener("change", e => { ov.querySelector("#hd-cont").value = hContStd(e.target.value); });
}

/* ---------- formulaires huiles ---------- */
const isGraisse = h => /^EP\s*\d/i.test(String(h || "").trim());   // EP0, EP2 : graisses, sans suivi de consommation par engin ni fûts en atelier
const huilesConso = () => huilesList().filter(h => !isGraisse(h));
const huileSel = (id, v, list) => '<select id="' + id + '">' + (list || huilesList()).map(x => "<option" + (x === v ? " selected" : "") + ">" + esc(x) + "</option>").join("") + "</select>";
const atelierSel = (id, v) => { const L = (S.params.ateliers || ["ATELIER FIXE", "ATELIER MOBILE G", "ATELIER MOBILE S"]).slice(); if (v && !L.includes(v)) L.push(v); return '<select id="' + id + '">' + L.map(x => "<option" + (x === v ? " selected" : "") + ">" + esc(x) + "</option>").join("") + "</select>"; };
async function hSave(table, map, store, d, row, label) {
  if (!d.id) { const r = await must(sb.from(table).insert(row).select().single()); store.set(r.id, map(r)); toast(label + " enregistré(e)."); }
  else { const r = await must(sb.from(table).update(row).eq("id", d.id).select()); if (!r.length) return "Modification refusée : vos droits ne le permettent pas."; store.set(r[0].id, map(r[0])); toast(label + " modifié(e)."); }
  schedule(); }
function hEntForm(d) { d = d || { date: today(), huile: S.f.hHuile || huilesList()[0] }; if (!d.id) d.cont = lastCont(d.huile);
  const ov = modal(d.id ? "Modifier l'entrée de fûts" : "Entrée de fûts au magasin", '<div class="fgrid">' + F("he-date", "Date", '<input id="he-date" type="date" value="' + esc(d.date) + '">') + F("he-h", "Type d'huile *", huileSel("he-h", d.huile)) +
    F("he-bc", "Fûts demandés (BC)", '<input id="he-bc" type="number" min="0" step="any" value="' + esc(d.bc ?? "") + '">') + F("he-bl", "Fûts livrés (BL)", '<input id="he-bl" type="number" min="0" step="any" value="' + esc(d.bl ?? "") + '"><div class="hint">Vide = pas encore livré.</div>') +
    F("he-cont", "Contenance d'un fût (litres) *", '<input id="he-cont" type="number" min="1" step="any" value="' + esc(d.cont) + '">') + F("he-nbc", "N° BC", '<input id="he-nbc" value="' + esc(d.numBc) + '">') + F("he-nbl", "N° BL", '<input id="he-nbl" value="' + esc(d.numBl) + '">') +
    F("he-f", "Fournisseur", '<input id="he-f" list="dl-fourn" value="' + esc(d.fourn) + '">') + F("he-obs", "Observations", '<input id="he-obs" value="' + esc(d.obs) + '">', "full") + "</div>",
    async ov => { const bc = fnum(ov, "he-bc"), bl = fnum(ov, "he-bl"), cont = fnum(ov, "he-cont"); if (bc === null && bl === null) return "Saisissez les fûts demandés (BC) ou livrés (BL)."; if ((bc ?? 0) < 0 || (bl ?? 0) < 0) return "Quantités négatives impossibles."; if (!(cont > 0)) return "Saisissez la contenance d'un fût."; { const w = hContCheck(fv(ov, "he-h"), cont, bl || bc); if (w) return w; }
      return hSave("huile_entrees", mapHE, S.hEnt, d, { date: fv(ov, "he-date"), huile: fv(ov, "he-h"), futs_bc: bc, futs_bl: bl, contenance: cont, num_bc: fv(ov, "he-nbc") || null, num_bl: fv(ov, "he-nbl") || null, fournisseur: fv(ov, "he-f") || null, obs: fv(ov, "he-obs") || null }, "Entrée de fûts"); });
  ov.querySelector("#he-h").addEventListener("change", e => { if (!d.id) ov.querySelector("#he-cont").value = lastCont(e.target.value); }); }
function hSorForm(d) { d = d || { date: today(), huile: S.f.hHuile || huilesList()[0], atelier: (S.params.ateliers || [])[0], futs: 1 }; if (!d.id) d.cont = lastCont(d.huile);
  const ov = modal(d.id ? "Modifier le bon de sortie" : "Bon de sortie magasin → atelier", '<div class="fgrid">' + F("hs-date", "Date", '<input id="hs-date" type="date" value="' + esc(d.date) + '">') + F("hs-num", "N° bon de sortie", '<input id="hs-num" value="' + esc(d.numBs) + '">') +
    F("hs-h", "Type d'huile *", huileSel("hs-h", d.huile)) + F("hs-at", "Atelier *", atelierSel("hs-at", d.atelier)) + F("hs-n", "Nombre de fûts *", '<input id="hs-n" type="number" min="0" step="any" value="' + esc(d.futs) + '">') +
    F("hs-cont", "Contenance d'un fût (litres) *", '<input id="hs-cont" type="number" min="1" step="any" value="' + esc(d.cont) + '">') +
    F("hs-tot", "Qté totalisateur (L)", '<input id="hs-tot" type="number" min="0" step="any" value="' + esc(d.tot ?? "") + '" placeholder="index du pistolet"><div class="hint" id="hs-tot-info"></div>') + F("hs-obs", "Observations", '<input id="hs-obs" value="' + esc(d.obs) + '" placeholder="ex. fût précédent vide">', "full") + '<div class="hint full" id="hs-info"></div></div>',
    async ov => { const n = fnum(ov, "hs-n"), cont = fnum(ov, "hs-cont"); if (!(n > 0)) return "Saisissez le nombre de fûts."; if (!(cont > 0)) return "Saisissez la contenance d'un fût."; { const w = hContCheck(fv(ov, "hs-h"), cont, n); if (w) return w; }
      const tot = fnum(ov, "hs-tot"); if (tot !== null && (Number.isNaN(tot) || tot < 0)) return "Qté totalisateur invalide.";
      return hSave("huile_sorties", mapHS, S.hSor, d, { date: fv(ov, "hs-date"), huile: fv(ov, "hs-h"), atelier: fv(ov, "hs-at"), futs: n, contenance: cont, totalisateur: tot, num_bs: fv(ov, "hs-num") || null, obs: fv(ov, "hs-obs") || null }, "Bon de sortie"); });
  const upd = () => { const h = ov.querySelector("#hs-h").value, o = hCompute().get(h) || { futsMag: 0 }, n = N(ov.querySelector("#hs-n").value) - (d.id && d.huile === h ? d.futs : 0);
    ov.querySelector("#hs-info").innerHTML = "Stock magasin " + esc(h) + " : <b>" + nb(o.futsMag) + " fût(s)</b>" + (n > o.futsMag ? ' – <span class="reste">⚠ sortie supérieure au stock (entrée BL manquante ?)</span>' : ""); if (!d.id) ov.querySelector("#hs-cont").value = lastCont(h); updTot(); };
  /* totalisateur : index précédent (même atelier + même huile) et index attendu = précédent + litres sortis depuis */
  const updTot = () => { const h = ov.querySelector("#hs-h").value, a = ov.querySelector("#hs-at").value, dt = ov.querySelector("#hs-date").value, el = ov.querySelector("#hs-tot-info");
    const prev = [...S.hSor.values()].filter(x => !x.depart && x.id !== d.id && x.huile === h && (x.atelier || "") === a && (x.date || "") <= dt && (x.date !== dt || !d.id || x.id < d.id))
      .sort((x, y) => (y.date || "").localeCompare(x.date || "") || y.id - x.id), p = prev.find(x => x.tot !== null);
    if (!p) { el.innerHTML = "Premier relevé pour " + esc(h) + " à l'" + esc(a.toLowerCase()) + "."; return; }
    const att = prev.slice(0, prev.indexOf(p) + 1).reduce((t, x) => t + x.futs * x.cont, 0), exp = p.tot + att, v = fnum(ov, "hs-tot");
    let t = "Relevé précédent : <b>" + nb(p.tot) + "</b> (" + fD(p.date) + ") · attendu ≈ <b>" + nb(Math.round(exp * 10) / 10) + "</b> (+" + L_(att) + " sortis)";
    if (v !== null && !Number.isNaN(v)) { const ec = (v - p.tot) - att; t += v < p.tot ? ' – <span class="reste">⚠ index inférieur au précédent</span>' : (Math.abs(ec) > Math.max(1, att * hTolTot() / 100) ? ' – <span class="reste">⚠ écart ' + (ec > 0 ? "+" : "") + L_(ec) + "</span>" : " – ✔ conforme"); }
    el.innerHTML = t; };
  ["hs-h", "hs-n"].forEach(id => ov.querySelector("#" + id).addEventListener("input", upd)); ov.querySelector("#hs-h").addEventListener("change", upd);
  ["hs-at", "hs-date"].forEach(id => ov.querySelector("#" + id).addEventListener("change", updTot)); ov.querySelector("#hs-tot").addEventListener("input", updTot); upd(); }
function hConForm(d) { d = d || { date: today(), huile: S.f.hHuile || huilesList()[0], entretien: "Vidange", atelier: S.f.hLastAt || (S.params.ateliers || [])[0], equipe: S.f.hLastEq || "JOUR" };
  const ov = modal(d.id ? "Modifier la consommation" : "Consommation d'huile sur un engin", '<div class="fgrid">' + F("hc-date", "Date", '<input id="hc-date" type="date" value="' + esc(d.date) + '">') + F("hc-eng", "Code engin *", '<input id="hc-eng" list="dl-engins" value="' + esc(d.engin) + '">') +
    F("hc-h", "Type d'huile *", huileSel("hc-h", isGraisse(d.huile) ? huilesConso()[0] : d.huile, huilesConso())) + F("hc-e", "Type d'entretien *", '<select id="hc-e">' + ENTRETIENS.map(x => "<option" + (x === d.entretien ? " selected" : "") + ">" + x + "</option>").join("") + "</select>") +
    F("hc-q", "Quantité (litres) *", '<input id="hc-q" type="number" min="0" step="any" value="' + esc(d.qte ?? "") + '">') + F("hc-at", "Atelier *", atelierSel("hc-at", d.atelier)) + F("hc-eq", "Équipe *", '<select id="hc-eq"><option value="JOUR"' + (d.equipe !== "NUIT" ? " selected" : "") + '>Jour</option><option value="NUIT"' + (d.equipe === "NUIT" ? " selected" : "") + ">Nuit</option></select>") + F("hc-cpt", "Compteur (h / km)", '<input id="hc-cpt" type="number" min="0" step="any" value="' + esc(d.compteur ?? "") + '">') +
    F("hc-obs", "Observations", '<input id="hc-obs" value="' + esc(d.obs) + '">', "full") + '<div class="hint full" id="hc-info"></div></div>',
    async ov => { const eng = fv(ov, "hc-eng"), q = fnum(ov, "hc-q"); if (!eng) return "Saisissez le code engin."; if (!C.engMap.has(eng)) return "Code engin inconnu : choisissez-le dans la liste."; if (!(q > 0)) return "Saisissez la quantité en litres.";
      S.f.hLastAt = fv(ov, "hc-at"); S.f.hLastEq = fv(ov, "hc-eq");
      return hSave("huile_conso", mapHC, S.hCon, d, { date: fv(ov, "hc-date"), engin: eng, huile: fv(ov, "hc-h"), entretien: fv(ov, "hc-e"), qte: q, atelier: fv(ov, "hc-at"), equipe: fv(ov, "hc-eq") || "JOUR", compteur: fnum(ov, "hc-cpt"), obs: fv(ov, "hc-obs") || null }, "Consommation"); });
  const upd = () => { const h = ov.querySelector("#hc-h").value, a = ov.querySelector("#hc-at").value, o = hCompute().get(h), x = o && o.at.get(a), eng = ov.querySelector("#hc-eng").value.trim();
    ov.querySelector("#hc-info").innerHTML = (eng && C.engMap.has(eng) ? esc(eng + " – " + C.label(eng)) + " · " : "") + "Reste estimé " + esc(h) + " à l'" + esc(a.toLowerCase()) + " : <b>" + L_(x ? x.recu - x.conso : 0) + "</b>"; };
  ["hc-h", "hc-at", "hc-eng"].forEach(id => ov.querySelector("#" + id).addEventListener("change", upd)); upd(); }
const H_KIND = { dep: ["huile_sorties", () => S.hSor, hDepForm, "ce fût ouvert"], ent: ["huile_entrees", () => S.hEnt, hEntForm, "cette entrée de fûts"], sor: ["huile_sorties", () => S.hSor, hSorForm, "ce bon de sortie"], con: ["huile_conso", () => S.hCon, hConForm, "cette consommation"] };
function hExport(k) { const R = VIEWS.huiles.rows.bind(VIEWS.huiles);
  if (k === "ent") return xls("Huiles_entrees_" + today() + ".xlsx", "Entrées fûts", R("ent").map(e => ({ "Date": fD(e.date), "Huile": e.huile, "Fûts BC": e.bc ?? "", "Fûts BL": e.bl ?? "", "L / fût": e.cont, "Litres livrés": N(e.bl) * e.cont, "N° BC": e.numBc, "N° BL": e.numBl, "Fournisseur": e.fourn, "Observations": e.obs, "Saisi par": nameOf(e.createdBy) })));
  const TCx = k === "sor" ? hTotCtl().rows : null;
  if (k === "sor") return xls("Huiles_bons_sortie_" + today() + ".xlsx", "Bons de sortie", R("sor").map(s => ({ "Date": fD(s.date), "N° bon de sortie": s.numBs, "Huile": s.huile, "Atelier": s.atelier, "Fûts": s.futs, "Litres": s.futs * s.cont, "Qté totalisateur": s.tot ?? "", ...(c => ({ "Débité pistolet (L)": c && c.prev ? c.debit : "", "Fûts sortis depuis relevé préc. (L)": c && c.prev ? c.attendu : "", "Écart (L)": c && c.prev ? Math.round(c.ec * 10) / 10 : "", "Contrôle totalisateur": c ? c.statut : "" }))(TCx.get(s.id)), "Observations": s.obs, "Saisi par": nameOf(s.createdBy) })));
  if (k === "alim") { const F_ = hFuts(); return xls("Huiles_alimentation_ateliers_" + today() + ".xlsx", "Fûts en atelier", F_.futs.filter(hAlimFilter).map(u => ({ "Atelier": u.atelier, "Huile": u.huile, "Fût": u.label, "Mis en service le": fD(u.date), "Contenance (L)": u.cont, "Quantité au départ": u.cap, "Consommé (L)": u.cons, "Consommé jour (L)": u.consJ, "Consommé nuit (L)": u.consN, "Reste (L)": u.reste, "Reste (%)": Math.round(u.pct), "Statut": u.statut, "Engins servis": u.engins.size, "Interventions": u.n, "Dernière conso": fD(u.last), "Durée (jours)": u.jours }))); }
  if (k === "conso") return xls("Huiles_consommation_" + today() + ".xlsx", "Consommation", R("conso").map(c => ({ "Date": fD(c.date), "Code engin": c.engin, "Engin": C.label(c.engin), "Huile": c.huile, "Entretien": c.entretien, "Quantité (L)": c.qte, "Atelier": c.atelier, "Équipe": c.equipe === "NUIT" ? "Nuit" : "Jour", "Compteur": c.compteur ?? "", "Observations": c.obs, "Saisi par": nameOf(c.createdBy) })));
  const H = hCompute(); return xls("Huiles_stock_" + today() + ".xlsx", "Stock huiles", [...H.values()].map(o => ({ "Huile": o.huile, "Fûts en stock magasin": o.futsMag, "Litres en stock magasin": o.litMag, "Fûts commandés non livrés": o.futsAtt, "Litres en atelier (estimé)": o.reste, "Litres consommés (total)": o.conso }))); }

/* =====================================================================
   GAMME DE MAINTENANCE PRÉVENTIVE : filtres à changer par engin et par cycle de vidange
   (gammes.json, issu de « Filtres par gamme – Grand Stade Benslimane »), avec choix du stock à utiliser
   ===================================================================== */
let GAMMES = null, gammesLoading = null;
let loadGammes = function () { return gammesLoading || (gammesLoading = fetch("gammes.json?v=" + (S.params.gammes_v || "1"), { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error("gammes.json introuvable"); return r.json(); })
  .then(j => { GAMMES = j.gammes || []; schedule(); }).catch(e => { gammesLoading = null; toast("Gammes non chargées : " + errMsg(e)); })); };
const nRef = s => String(s || "").toUpperCase().replace(/[\s.,\-/]/g, "");
const gammeOf = code => (GAMMES || []).find(g => g.codes.includes(String(code)));
/* choix du stock pour une ligne de gamme : 1) stock propre de l'engin 2) stock commun 3) engin hors parc (absent de la liste des engins) 4) engin qui a le plus grand stock */
function gammeChoix(l, code, q) {
  const prio = r => r.c && r.c.includes(code) ? 0 : (r.k ? 3 : (r.c ? 2 : 1));
  const cands = l.refs.map((r, i) => ({ r, i, p: prio(r) })).sort((a, b) => a.p - b.p || a.i - b.i);
  const byRef = new Map(); for (const x of C.lines) { if (x.stock <= 0) continue; const k = nRef(x.ref); if (!byRef.has(k)) byRef.set(k, []); byRef.get(k).push(x); }
  const linesOf = c => byRef.get(nRef(c.r.r)) || [];
  const pick = (test, best) => { let found = null;
    for (const c of cands) { const L = linesOf(c).filter(test); if (!L.length) continue; const m = L.reduce((a, b) => b.stock > a.stock ? b : a);
      if (!best) return { c, x: m }; if (!found || m.stock > found.x.stock) found = { c, x: m }; }
    return found; };
  let r = pick(x => x.engin === code && x.stock >= q); if (r) return Object.assign(r, { src: "propre" });
  r = pick(x => x.engin === "" && x.stock >= q); if (r) return Object.assign(r, { src: "commun" });
  r = pick(x => x.engin && !S.engins.has(x.engin) && x.stock >= q, true); if (r) return Object.assign(r, { src: "horsparc" });
  r = pick(x => x.engin && x.engin !== code && x.stock >= q, true); if (r) return Object.assign(r, { src: "emprunt" });
  r = pick(x => true, true); if (r) return Object.assign(r, { src: "insuffisant" });
  return { c: cands[0] || null, x: null, src: "aucun" };
}
function gammeResult() {
  const code = S.f.gmCode, ci = +(S.f.gmCyc || 0); if (!code) return null;
  const g = gammeOf(code); if (!g) return { code, g: null };
  const rows = g.l.map(l => ({ l, q: N(l.q[ci]) })).filter(o => o.q > 0).map(o => Object.assign(o, gammeChoix(o.l, code, o.q)));
  return { code, g, ci, cycle: g.cyc[ci] || "", rows };
}
const GM_SRC = { propre: ["Stock propre de l'engin", "p-ok"], commun: ["Stock commun", "p-ok"], horsparc: ["Engin hors parc", "p-warn"], emprunt: ["Emprunt à un autre engin", "p-warn"], insuffisant: ["Stock insuffisant", "p-crit"], aucun: ["Non disponible", "p-crit"] };
VIEWS.gamme = { title: "Gamme maintenance prv",
  tools() { const g = S.f.gmCode && GAMMES ? gammeOf(S.f.gmCode) : null, cyc = g ? g.cyc : ["500 h", "1000 h", "2000 h"];
    return '<div class="tools">' + field("gm-code", "Code engin", '<input id="gm-code" list="dl-engins" value="' + esc(S.f.gmCodeIn ?? S.f.gmCode ?? "") + '" placeholder="ex. 31549" autocomplete="off">') +
      field("gm-cyc", "Cycle de vidange", '<select id="gm-cyc">' + cyc.map((c, i) => '<option value="' + i + '"' + (i === +(S.f.gmCyc || 0) ? " selected" : "") + ">" + esc(c) + "</option>").join("") + "</select>") +
      '<button class="btn primary" data-act="gm-go" style="align-self:flex-end">Rechercher</button><span class="grow"></span>' + (S.f.gmCode ? '<button class="btn" data-act="gm-pdf">Télécharger la gamme (PDF)</button>' : "") + "</div>"; },
  bind() { const i = $("#gm-code"); i.addEventListener("input", () => { S.f.gmCodeIn = i.value; }); i.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); gammeGo(); } }); },
  body() { if (!GAMMES) { loadGammes(); return '<div class="empty">Chargement des gammes…</div>'; }
    if (!S.f.gmCode) return '<div class="empty">Saisissez un code engin, choisissez le cycle de vidange puis cliquez « Rechercher ».<br><span class="muted">' + GAMMES.length + " gammes · " + GAMMES.reduce((t, g) => t + g.codes.length, 0) + " engins</span></div>";
    const R = gammeResult(), e = S.engins.get(R.code);
    let h = '<div class="card-head"><span class="code">' + esc(R.code) + '</span><span class="desc">' + esc(e ? e.designation || "" : (R.g ? R.g.desc : "⚠ Code absent de la liste des engins")) + "</span></div>";
    const chip = (l, v) => '<span class="chip">' + l + " <b>" + esc(v || "–") + "</b></span>";
    h += '<div class="chips" style="margin-bottom:10px">' + chip("Désignation", (e && e.designation) || (R.g && R.g.desc)) + chip("Marque", e && e.marque) + chip("Type", (e && e.modele) || (R.g && R.g.mod)) + chip("N° de série", e && e.serie) + (R.g ? chip("Cycle de vidange", R.cycle) : "") + "</div>";
    if (!R.g) return h + '<div class="banner crit">Aucune gamme de maintenance trouvée pour l\'engin ' + esc(R.code) + ".</div>";
    h += '<p class="muted" style="margin:4px 0 10px">Gamme : <b>' + esc(R.g.mod) + "</b> – " + esc(R.g.desc) + " (" + esc(R.g.fam) + ") · engins de cette gamme : " + R.g.codes.map(mono).join(" ") + "</p>";
    R.g.notes.forEach(n => { h += '<div class="banner info">' + esc(n) + "</div>"; });
    const emp = R.rows.filter(o => o.src === "horsparc" || o.src === "emprunt"), manq = R.rows.filter(o => o.src === "aucun" || o.src === "insuffisant");
    if (emp.length) h += '<div class="banner crit">↪ ' + emp.length + " filtre(s) à prendre sur le stock d'un autre engin : " + emp.map(o => esc(o.l.f) + " → engin <b>" + esc(o.x.engin) + "</b>").join(" ; ") + ". Saisissez ce code dans « Engin initial (si article emprunté) » de la sortie.</div>";
    if (manq.length) h += '<div class="banner crit">⚠ ' + manq.length + " filtre(s) non disponible(s) ou en quantité insuffisante : " + manq.map(o => esc(o.l.f)).join(", ") + ".</div>";
    if (!emp.length && !manq.length && R.rows.length) h += '<div class="banner ok">✔ Tous les filtres de ce cycle sont disponibles sur le stock de l\'engin ou le stock commun.</div>';
    h += '<div class="panel"><h3>Filtres à changer – ' + esc(R.cycle) + " <small>" + R.rows.length + " filtre(s) · " + nb(R.rows.reduce((t, o) => t + o.q, 0)) + " pièce(s)</small></h3>" + table([
      { h: "Type de filtre", f: o => "<b>" + esc(o.l.f) + "</b>" },
      { h: "Référence", f: o => o.x ? mono(o.x.ref) + (o.c && o.c.r.e ? ' <span class="muted" title="référence équivalente">(équiv.)</span>' : "") + (o.c && o.c.r.v ? ' <span class="pill p-warn" title="stock commun proposé par marque, à vérifier">à vérifier</span>' : "") : (o.c ? mono(o.c.r.r) : '<span class="muted">' + esc(o.l.t || "–") + "</span>") },
      { h: "Qté", n: 1, f: o => "<b>" + nb(o.q) + "</b>" },
      { h: "Stock utilisé", f: o => { const [t, c] = GM_SRC[o.src]; return '<span class="pill ' + c + '">' + t + "</span>"; } },
      { h: "Engin initial (si article emprunté)", f: o => o.x && o.x.engin && o.x.engin !== R.code ? "<b>" + mono(o.x.engin) + "</b>" + (S.engins.has(o.x.engin) ? ' <span class="muted">' + esc(C.label(o.x.engin)) + "</span>" : ' <span class="muted">hors parc</span>') : '<span class="muted">–</span>' },
      { h: "Disponible", n: 1, f: o => o.x ? nb(o.x.stock) : "0" },
      { h: "Autres réf. de la gamme", f: o => '<span class="muted" style="font-size:12px">' + esc(o.l.refs.filter(r => !o.c || r !== o.c.r).map(r => r.r).join(" / ") || "–") + "</span>" }], R.rows, { empty: "Aucun filtre à changer à ce cycle." }) + "</div>";
    return h + '<p class="hint">Choix du stock pour chaque filtre : 1) stock propre de l\'engin, 2) stock commun, 3) stock d\'un engin hors parc (code absent de la liste des engins), 4) engin qui a le plus grand stock. Les quantités et références viennent du fichier des gammes ; « à vérifier » = référence du stock commun proposée par marque.</p>'; } };
function gammeGo() { const i = $("#gm-code"), v = i ? i.value.trim().split(/\s+[–-]\s+/)[0] : ""; if (!v) { toast("Saisissez le code engin."); return; }
  S.f.gmCode = v; S.f.gmCodeIn = v; const s = $("#gm-cyc"); S.f.gmCyc = s ? +s.value : 0; render(true); }
async function gammePdf() {
  const R = gammeResult(); if (!R || !R.g) { toast("Recherchez d'abord un engin qui a une gamme."); return; }
  await loadScript("vendor/jspdf.umd.min.js"); await loadScript("vendor/jspdf.plugin.autotable.min.js");
  const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a4" }), W = 210, M = 14, e = S.engins.get(R.code) || {}, sp = v => nb(v).replace(/[  ]/g, " ");
  doc.setFillColor(15, 76, 92); doc.rect(0, 0, W, 24, "F"); doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.text("GAMME DE MAINTENANCE PRÉVENTIVE", M, 11);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(S.params.nom_chantier || "", M, 18);
  doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.text("Engin " + R.code, W - M, 11, { align: "right" }); doc.setFontSize(10.5); doc.text("Cycle : " + R.cycle.replace(" / ", " – "), W - M, 18.5, { align: "right" });
  doc.setTextColor(30);
  doc.autoTable({ startY: 30, body: [["Code engin", R.code], ["Désignation", e.designation || R.g.desc || "-"], ["Marque", e.marque || "-"], ["Type", e.modele || R.g.mod || "-"], ["N° de série", e.serie || "-"], ["Cycle de vidange", R.cycle.replace(" / ", " – ")]],
    theme: "plain", styles: { fontSize: 9.5, cellPadding: 1.2 }, columnStyles: { 0: { fontStyle: "bold", cellWidth: 38, textColor: [15, 76, 92] } }, margin: { left: M, right: M } });
  doc.autoTable({ startY: doc.lastAutoTable.finalY + 4, head: [["N°", "Type de filtre", "Référence", "Qté", "Observations"]],
    body: R.rows.map((o, i) => [String(i + 1), o.l.f, o.x ? o.x.ref : (o.c ? o.c.r.r : (o.l.t || "-")), sp(o.q), ""]),
    theme: "grid", margin: { left: M, right: M }, styles: { fontSize: 9.5, cellPadding: 2.2, lineColor: [120, 120, 120], lineWidth: 0.1, textColor: 20, minCellHeight: 8 }, headStyles: { fillColor: [255, 255, 0], textColor: 0, fontStyle: "bold", halign: "center" },
    columnStyles: { 0: { halign: "center", cellWidth: 9 }, 1: { cellWidth: 58 }, 2: { cellWidth: 38, fontStyle: "bold" }, 3: { halign: "center", cellWidth: 12, fontStyle: "bold" }, 4: { cellWidth: "auto" } } });
  let y = doc.lastAutoTable.finalY + 8; if (y > 230) { doc.addPage(); y = 20; }
  doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(15, 76, 92); doc.text("Observations", M, y); doc.setDrawColor(150); doc.setLineWidth(0.2); doc.rect(M, y + 2, W - 2 * M, 32);
  doc.setDrawColor(210); for (let k = 1; k < 4; k++) doc.line(M + 2, y + 2 + k * 8, W - M - 2, y + 2 + k * 8);
  y += 42; doc.setTextColor(30); doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
  doc.text("Date : ____ / ____ / ________", M, y); doc.text("Compteur (h / km) : ______________", M + 62, y); doc.text("Visa technicien : ______________", M + 128, y);
  const pages = doc.getNumberOfPages(); for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFontSize(8); doc.setTextColor(120); doc.text("Gamme " + R.g.mod + " · page " + p + "/" + pages, W / 2, 290, { align: "center" }); }
  doc.save("Gamme_" + fileSafe(R.code) + "_" + fileSafe(R.cycle.split(" / ")[0]) + ".pdf");
}

/* ---------- Paramètre gamme (administrateur) : modification des gammes, enregistrées dans la table « gammes » ---------- */
let gmSeeding = false;
const mapGM = r => ({ id: r.id, ordre: r.ordre || 0, fam: r.famille || "", mod: r.modele || "", desc: r.descr || "", codes: (r.codes || []).map(String), cyc: r.cycles && r.cycles.length ? r.cycles : ["500 h", "1000 h", "2000 h"], notes: r.notes || [], l: r.lignes || [] });
const gmRow = g => ({ ordre: g.ordre || 0, famille: g.fam || null, modele: g.mod, descr: g.desc || null, codes: g.codes, cycles: g.cyc, notes: g.notes, lignes: g.l });
/* « P553771 (commun) / LF3970 (61446) / 510675408 (commun – à vérifier) » → liste de références candidates */
function gmParseRefs(txt, flag) { const out = []; const t = String(txt || "").trim(); if (!t || /^(pas en stock|à renseigner|a renseigner|–|-)$/i.test(t)) return out;
  for (let part of t.split(/\s+\/\s+/)) { part = part.trim(); const m = part.match(/^(.*?)\s*\((.*)\)\s*$/); let ref = m ? m[1].trim() : part, ann = m ? m[2] : "";
    if (!ref || /^(pas en stock|à renseigner)$/i.test(ref)) continue; if (ann.startsWith("=")) ann = "";
    const x = { r: ref }, codes = ann.match(/\b\d{4,6}\b/g); if (codes) x.c = codes; if (/commun/i.test(ann)) x.m = 1; if (/vérifier/i.test(ann)) x.v = 1; if (flag) x[flag] = 1; out.push(x); }
  return out; }
function gmBuildRefs(l) { const seen = new Set(), R = []; for (const x of [...gmParseRefs(l.t), ...gmParseRefs(l.re, "e"), ...gmParseRefs(l.rc, "k")]) { const k = nRef(x.r); if (!k || seen.has(k)) continue; seen.add(k); R.push(x); } return R; }
async function loadGammesDb(seedIfEmpty) {
  const rows = await fetchAll("gammes", "ordre");
  if (rows.length) { GAMMES = rows.map(mapGM); gammesLoading = Promise.resolve(); schedule(); return; }
  const j = await (await fetch("gammes.json?v=1", { cache: "no-cache" })).json(), G = j.gammes || [];
  if (seedIfEmpty && S.isAdmin && G.length) { const ins = await must(sb.from("gammes").insert(G.map((g, i) => gmRow(Object.assign({ ordre: i + 1 }, g)))).select()); GAMMES = ins.map(mapGM); toast(ins.length + " gammes chargées dans la base : elles sont maintenant modifiables."); }
  else GAMMES = G.map((g, i) => Object.assign({ id: null, ordre: i + 1 }, g));
  gammesLoading = Promise.resolve(); schedule(); }
loadGammes = function () { return gammesLoading || (gammesLoading = loadGammesDb(false).catch(e => { gammesLoading = null; toast("Gammes non chargées : " + errMsg(e)); })); };
const gmMatch = (g, q) => !q || norm([g.mod, g.desc, g.fam, ...g.codes, ...g.codes.map(c => { const e = S.engins.get(c); return e ? [e.designation, e.marque, e.modele].join(" ") : ""; })].join(" ")).includes(q);
VIEWS.gparam = { title: "Paramètre gamme",
  tools: () => '<div class="tools">' + searchF("gp-q", S.f.gpQ, "Code engin, type (ex. HILUX, PDS 185S), désignation…") + '<span class="grow"></span>' + (S.isAdmin ? '<button class="btn primary" data-act="gp-new">+ Nouvelle gamme</button>' : "") + "</div>",
  bind() { $("#gp-q").oninput = e => { S.f.gpQ = e.target.value; render(); }; },
  body() { if (!S.isAdmin) return '<div class="empty">Réservé aux administrateurs.</div>';
    if (!GAMMES || !GAMMES.some(g => g.id)) { if (!gmSeeding) { gmSeeding = true; gammesLoading = loadGammesDb(true).catch(e => { gammesLoading = null; toast("Gammes : " + errMsg(e)); }).finally(() => { gmSeeding = false; }); } return '<div class="empty">Chargement des gammes…</div>'; }
    const q = norm(S.f.gpQ || ""); if (!q) return '<div class="empty">Écrivez un code engin ou un type d\'engin pour afficher ses gammes.<br><span class="muted">' + GAMMES.length + " gammes · " + GAMMES.reduce((t, g) => t + g.codes.length, 0) + " engins</span></div>";
    const r = GAMMES.filter(g => gmMatch(g, q)).sort((a, b) => a.ordre - b.ordre);
    return '<div class="more">' + r.length + " gamme(s)</div>" + table([{ h: "Famille", f: g => esc(g.fam) }, { h: "Modèle / type", f: g => "<b>" + esc(g.mod) + "</b>" }, { h: "Désignation", f: g => esc(g.desc) },
      { h: "Engins", f: g => g.codes.map(c => (S.f.gpQ && c.includes(S.f.gpQ.trim()) ? "<b>" + mono(c) + "</b>" : mono(c))).join(" ") }, { h: "Filtres", n: 1, f: g => nb(g.l.length) },
      { h: "", f: g => '<div class="rowact"><button class="btn small primary" data-act="gp-edit" data-id="' + g.id + '">Modifier</button><button class="btn small danger" data-act="gp-del" data-id="' + g.id + '">Suppr.</button></div>' }], r, { empty: "Aucune gamme ne correspond." }); } };
const gpLine = (l, cyc) => '<tr><td><input class="gp-f" value="' + esc(l.f || "") + '"></td><td><input class="gp-t" value="' + esc(l.t || "") + '" placeholder="REF / REF (commun) / REF (code)"></td><td><input class="gp-rc" value="' + esc(l.rc || "") + '"></td><td><input class="gp-re" value="' + esc(l.re || "") + '"></td>' +
  cyc.map((c, i) => '<td><input class="gp-q" data-i="' + i + '" type="number" min="0" step="any" value="' + esc(l.q && l.q[i] ? l.q[i] : "") + '" style="width:62px" placeholder="–"></td>').join("") + '<td><button type="button" class="btn small danger gp-del-l" title="Retirer la ligne">×</button></td></tr>';
function gammeForm(g) { const isNew = !g; g = g || { mod: "", desc: "", fam: "", codes: S.f.gpQ && /^\d{4,6}$/.test(S.f.gpQ.trim()) ? [S.f.gpQ.trim()] : [], cyc: ["500 h", "1000 h", "2000 h"], notes: [], l: [] };
  const cyc = g.cyc.slice(0, 3); while (cyc.length < 3) cyc.push(["500 h", "1000 h", "2000 h"][cyc.length]);
  const L = g.l.length ? g.l : [{ f: "", t: "", rc: "", re: "", q: [] }];
  const html = '<div class="fgrid">' + F("gp-mod", "Modèle / type *", '<input id="gp-mod" value="' + esc(g.mod) + '">') + F("gp-desc", "Désignation", '<input id="gp-desc" value="' + esc(g.desc) + '">') + F("gp-fam", "Famille", '<input id="gp-fam" value="' + esc(g.fam) + '" list="dl-gp-fam"><datalist id="dl-gp-fam">' + [...new Set((GAMMES || []).map(x => x.fam).filter(Boolean))].map(f => '<option value="' + esc(f) + '">').join("") + "</datalist>") +
    F("gp-codes", "Codes engins de cette gamme * (séparés par des virgules)", '<input id="gp-codes" value="' + esc(g.codes.join(", ")) + '">', "full") +
    cyc.map((c, i) => F("gp-c" + i, "Cycle " + (i + 1), '<input id="gp-c' + i + '" value="' + esc(c) + '">')).join("") +
    F("gp-notes", "Remarques (une par ligne)", '<textarea id="gp-notes" rows="2">' + esc(g.notes.join("\n")) + "</textarea>", "full") + "</div>" +
    '<div class="tw le"><table><thead><tr><th style="width:190px">Type de filtre</th><th>Références stock</th><th style="width:140px">Réf. constructeur</th><th style="width:140px">Réf. équivalente</th>' + cyc.map((c, i) => '<th class="n gp-ch" data-i="' + i + '">' + esc(c.split(" / ")[0]) + "</th>").join("") + '<th></th></tr></thead><tbody id="gp-body">' + L.map(l => gpLine(l, cyc)).join("") + "</tbody></table></div>" +
    '<div class="actions" style="justify-content:flex-start;margin-top:8px"><button type="button" class="btn small" id="gp-add">+ Ajouter un filtre</button><span class="hint">Références stock : plusieurs séparées par « / » ; « (commun) » = stock commun, « (61446) » = réf. pour cet engin seulement. Quantité vide = pas de remplacement à ce cycle.</span></div>';
  const ov = modal(isNew ? "Nouvelle gamme" : "Modifier la gamme " + g.mod, html, async ov => {
    const mod = fv(ov, "gp-mod"); if (!mod) return "Saisissez le modèle / type.";
    const codes = [...new Set(fv(ov, "gp-codes").split(/[\s,;]+/).map(s => s.trim()).filter(Boolean))]; if (!codes.length) return "Saisissez au moins un code engin.";
    const dup = codes.map(c => [c, (GAMMES || []).find(x => x.id !== g.id && x.codes.includes(c))]).filter(x => x[1]); if (dup.length) return "Code(s) déjà dans une autre gamme : " + dup.map(([c, x]) => c + " (" + x.mod + ")").join(", ") + ". Retirez-les d'abord de cette gamme.";
    const cy = [0, 1, 2].map(i => fv(ov, "gp-c" + i) || ["500 h", "1000 h", "2000 h"][i]);
    const lignes = [...ov.querySelectorAll("#gp-body tr")].map(tr => { const v = c => tr.querySelector(c).value.trim(); const l = { f: v(".gp-f"), t: v(".gp-t") || "Pas en stock", rc: v(".gp-rc"), re: v(".gp-re"), q: [...tr.querySelectorAll(".gp-q")].map(i => N(String(i.value).replace(",", "."))) }; l.refs = gmBuildRefs(l); return l; }).filter(l => l.f);
    if (!lignes.length) return "Ajoutez au moins un filtre.";
    const row = gmRow({ ordre: g.ordre || ((GAMMES || []).reduce((m, x) => Math.max(m, x.ordre), 0) + 1), fam: fv(ov, "gp-fam"), mod, desc: fv(ov, "gp-desc"), codes, cyc: cy, notes: fv(ov, "gp-notes").split("\n").map(s => s.trim()).filter(Boolean), l: lignes });
    const r = isNew ? await must(sb.from("gammes").insert(Object.assign(row, { source: "app" })).select().single()) : (await must(sb.from("gammes").update(Object.assign(row, { updated_at: new Date().toISOString(), updated_by: S.uid })).eq("id", g.id).select()))[0];
    if (!r) return "Modification refusée."; const m = mapGM(r), i = GAMMES.findIndex(x => x.id === m.id); if (i >= 0) GAMMES[i] = m; else GAMMES.push(m); schedule(); toast("Gamme " + mod + " enregistrée (" + lignes.length + " filtre(s))."); }, "Enregistrer", true);
  const body = ov.querySelector("#gp-body");
  ov.querySelector("#gp-add").onclick = () => { body.insertAdjacentHTML("beforeend", gpLine({ f: "", t: "", rc: "", re: "", q: [] }, cyc)); body.lastElementChild.querySelector(".gp-f").focus(); };
  body.addEventListener("click", e => { const b = e.target.closest(".gp-del-l"); if (b) b.closest("tr").remove(); });
  [0, 1, 2].forEach(i => ov.querySelector("#gp-c" + i).addEventListener("input", e => { const th = ov.querySelector('.gp-ch[data-i="' + i + '"]'); if (th) th.textContent = e.target.value.split(" / ")[0]; }));
}

/* =====================================================================
   GESTION ENGINS (administrateur) : reporting mensuel du pointage (canevas « CANEVAS POINTAGE »),
   cumul des mois, taux de disponibilité / exploitation / panne, MTBF, MTTR, vidanges, fiche engin
   ===================================================================== */
const GE = { loaded: false, loading: null, mois: [], eng: [], pan: [], mvt: [], pt: [] };
const MOIS_L = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const moisTxt = m => m ? MOIS_L[+m.slice(5, 7) - 1] + " " + m.slice(0, 4) : "";
const moisCourt = m => m ? MOIS_L[+m.slice(5, 7) - 1].slice(0, 4).replace(/\.$/, "") + ". " + m.slice(2, 4) : "";
const GE_ETATS = { M: ["Marche", "var(--ok)"], AF: ["Arrêt facturé", "var(--petrol)"], ANF: ["Arrêt non facturé", "#8a8f96"], P: ["Panne", "var(--crit)"], TR: ["Transfert / hors chantier", "#d9dde1"] };
function geLoad(force) {
  if (GE.loaded && !force) return Promise.resolve();
  return GE.loading = Promise.all([fetchAll("rep_mois", "mois"), fetchAll("rep_engins", "id"), fetchAll("rep_pannes", "id"), fetchAll("rep_mouvements", "id"), fetchAll("cpt_pointage", "date").catch(() => [])])
    .then(([m, e, p, v, t]) => { GE.mois = m; GE.eng = e; GE.pan = p; GE.mvt = v; GE.pt = t; GE.loaded = true; GE.loading = null; if (S.view === "gengins" || S.view === "gplan") render(true); })
    .catch(err => { GE.loading = null; toast("Reporting : " + errMsg(err)); });
}
/* --------- lecture du fichier « CANEVAS POINTAGE » --------- */
const xlDate = v => { if (v === null || v === undefined || v === "") return null; if (typeof v === "number") { if (v < 20000 || v > 80000) return null; return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10); }
  const s = String(v).trim(), m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/); if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0"); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };
const xlNum = v => { if (v === null || v === undefined || v === "") return null; const n = typeof v === "number" ? v : +String(v).replace(/\s/g, "").replace(",", "."); return Number.isFinite(n) ? n : null; };
const xlCpt = v => { const n = xlNum(v); if (n !== null) return n; const m = String(v ?? "").replace(/\s/g, "").match(/\d+(?:[.,]\d+)?/); return m ? +m[0].replace(",", ".") : null; };   /* « 9570h » → 9570 */
/* relevés de compteur du mois : retire les erreurs de saisie isolées (ex. un code engin tapé à la place du compteur)
   et repère les changements de compteur (le relevé repart d'une valeur basse) */
function geCounter(etats) {
  const pts = etats.map(x => ({ d: x.d, c: x.c !== null && x.c > 0 ? x.c : null })).filter(x => x.c !== null);
  const ok = pts.filter((x, i) => { const a = pts[i - 1], b = pts[i + 1]; if (!a || !b) return true; return !(b.c >= a.c && (x.c > b.c || x.c < a.c)); });
  let hm = 0; const changes = [];
  for (let i = 1; i < ok.length; i++) { const dlt = ok[i].c - ok[i - 1].c;
    if (dlt >= 0) hm += dlt; else if (ok[i].c < ok[i - 1].c * 0.5 || ok[i - 1].c - ok[i].c > 200) changes.push({ date: ok[i].d, avant: ok[i - 1].c, apres: ok[i].c }); }
  return { vals: ok.map(x => x.c), hm, changes, ecartes: pts.length - ok.length }; }
function geParse(wb) {
  const sh = name => { const k = wb.SheetNames.find(n => nh(n) === nh(name)) || wb.SheetNames.find(n => nh(n).includes(nh(name))); return k ? XLSX.utils.sheet_to_json(wb.Sheets[k], { header: 1, raw: true, defval: null }) : null; };
  const R = sh("Reporting"); if (!R) throw new Error("Feuille « Reporting » introuvable dans ce fichier.");
  const hi = R.findIndex(r => r && r.some(c => nh(c) === "code") && r.some(c => nh(c) === "etat")); if (hi < 0) throw new Error("Ligne d'en-tête (Code … Etat) introuvable dans la feuille Reporting.");
  const H = R[hi].map(nh), D = R[hi - 1] || [], col = (...names) => { for (const n of names) { const i = H.indexOf(nh(n)); if (i >= 0) return i; } return -1; };
  /* colonnes de vidange : titre cherché sur la ligne d'en-tête et les 4 lignes au-dessus (cellules fusionnées), orthographe libre
     « Date de réalisation du vidange » = date de la vidange ; « Comp de dernière vidange réalisée » = compteur de cette vidange */
  const colF = (...keys) => { for (let k = hi; k >= Math.max(0, hi - 4); k--) { const row = R[k] || []; for (let i = 0; i < row.length; i++) { const v = nh(row[i]); if (v && keys.every(x => v.includes(x)) && !(keys.includes("dernier") && v.includes("date"))) return i; } } return -1; };
  let dateRef = null; for (let i = 0; i < hi; i++) for (const c of R[i] || []) { const d = xlDate(c); if (d && !dateRef) dateRef = d; }
  const pairs = []; H.forEach((h, i) => { if (h === "etat" && H[i - 1] === "compteur") { const day = xlNum(D[i - 1]) ?? xlNum(D[i]); if (day) pairs.push({ e: i, c: i - 1, day }); } });
  if (!pairs.length) throw new Error("Aucune colonne journalière (Compteur / Etat) trouvée.");
  const C = { code: col("Code"), des: col("Désignation"), fam: col("Libellé_Famille_Engin", "LibelléFamilleEngin"), cat: col("Libellé_Catégorie_Engin"), mar: col("Marque"), typ: col("Type"), ser: col("Serie", "Série"),
    din: col("Date d'entée", "Date d'entrée"), dout: col("Date de sortie"), hm: col("HM CUM"), unite: col("H/KM"), jf: col("JOURS FACTURES"),
    proch: colF("prochain", "vidange"), prog: colF("programm", "vidange"), der: colF("dernier", "vidange"), dvid: colF("realisation", "vidange") >= 0 ? colF("realisation", "vidange") : colF("date", "vidange") };
  return { R, hi, C, pairs, dateRef, decl: sh("Déclaration Standard des Arrets"), mvt: sh("Mouvement des Engins") };
}
function geBuild(P, mois) {
  /* période : du 26 du mois précédent au 25 du mois (d'après les numéros de jour du fichier) */
  const y = +mois.slice(0, 4), m = +mois.slice(5, 7); let cur = new Date(Date.UTC(y, m - 2, 1)), prevDay = 0;
  const dates = P.pairs.map(p => { if (p.day < prevDay) cur = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 1)); prevDay = p.day;
    if (P.pairs[0].day < 15 && p === P.pairs[0]) cur = new Date(Date.UTC(y, m - 1, 1));
    return new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), p.day)).toISOString().slice(0, 10); });
  const debut = dates[0], fin = dates[dates.length - 1], eng = [], seen = new Set(), C = P.C, g = (r, i) => i >= 0 ? r[i] : null, str = v => v === null || v === undefined ? null : String(v).trim() || null;
  for (let i = P.hi + 1; i < P.R.length; i++) { const r = P.R[i]; if (!r) continue; const code = str(g(r, C.code)); if (!code || !/^\d{3,7}$/.test(code) || seen.has(code)) continue; seen.add(code);
    const etats = P.pairs.map((p, k) => { const e = str(r[p.e]); return { d: dates[k], e: e ? e.toUpperCase() : "", c: xlNum(r[p.c]) }; });
    const n = s => etats.filter(x => x.e === s).length, K = geCounter(etats), cpts = K.vals;
    /* heures du mois : si le compteur a été changé, somme des heures avant et après le changement (le « HM CUM » du fichier serait faux) */
    const hmF = xlNum(g(r, C.hm)), hmV = K.changes.length ? K.hm : (hmF !== null && hmF >= 0 ? hmF : K.hm), uf = str(g(r, C.unite)) || "";
    /* compteur en km (véhicules) : indiqué dans H/KM, sinon déduit (plus de 744 « heures » dans un mois = des km) */
    const unite = /km/i.test(uf) ? "km" : (/^h/i.test(uf) ? "h" : (hmV > 744 ? "km" : "h"));
    eng.push({ mois: mois + "-01", code, designation: str(g(r, C.des)), famille: str(g(r, C.fam)) || str(g(r, C.des)) || "Autre", categorie: str(g(r, C.cat)), marque: str(g(r, C.mar)), type: str(g(r, C.typ)), serie: str(g(r, C.ser)),
      date_entree: xlDate(g(r, C.din)), date_sortie: xlDate(g(r, C.dout)), j_panne: n("P"), j_af: n("AF"), j_anf: n("ANF"), j_m: n("M"), j_tr: n("TR"), j_factures: xlNum(g(r, C.jf)) ?? (n("M") + n("AF")),
      hm: hmV, unite, cpt_debut: cpts.length ? cpts[0] : null, cpt_fin: cpts.length ? cpts[cpts.length - 1] : null, cpt_changes: K.changes.length ? K.changes : null,
      proch_vidange: xlCpt(g(r, C.proch)), vidange_prog: xlCpt(g(r, C.prog)), der_vidange: xlCpt(g(r, C.der)), date_vidange: xlDate(g(r, C.dvid)), etats: etats.map(x => [x.e, x.c]) }); }
  const pan = []; if (P.decl) { const hi = P.decl.findIndex(r => r && r.some(c => nh(c).startsWith("codeengin")));
    if (hi >= 0) { const H = P.decl[hi].map(nh), ix = k => H.findIndex(h => h.startsWith(k));
      const ci = ix("codeengin"), di = ix("datedebut"), fi = ix("datefin"), du = ix("duree"), de = ix("description"), da = ix("noda") >= 0 ? ix("noda") : ix("nda");
      for (const r of P.decl.slice(hi + 1)) { if (!r) continue; const code = str(r[ci]); if (!code || !/^\d{3,7}$/.test(code)) continue; const d1 = xlDate(r[di]), d2 = xlDate(r[fi]);
        pan.push({ mois: mois + "-01", code, debut: d1, fin: d2, en_cours: !d2, duree: d2 ? xlNum(r[du]) : (d1 ? Math.max(0, Math.round((Date.parse(fin) - Date.parse(d1)) / 864e5)) : null), description: str(r[de]), num_da: da >= 0 ? str(r[da]) : null }); } } }
  const mvt = []; if (P.mvt) { const hi = P.mvt.findIndex(r => r && r.some(c => nh(c) === "codeengin"));
    if (hi >= 0) { const H = P.mvt[hi].map(nh), ix = k => H.findIndex(h => h.startsWith(k));
      for (const r of P.mvt.slice(hi + 1)) { if (!r) continue; const code = str(r[ix("codeengin")]); if (!code || !/^\d{3,7}$/.test(code)) continue;
        mvt.push({ mois: mois + "-01", code, description: str(r[ix("description")]), depart: str(r[ix("chantierdedepart")]), date_entree: xlDate(r[ix("dateentree")]), date_sortie: xlDate(r[ix("datesortie")]), destination: str(r[ix("chantierdedestination")]) }); } } }
  return { debut, fin, eng, pan, mvt };
}
/* enregistre les lignes d'un mois (engins, pannes, mouvements) en remplaçant les anciennes */
async function geSaveMonth(key, B, extra) {
  await must(sb.from("rep_mois").upsert(Object.assign({ mois: key, debut: B.debut, fin: B.fin, nb_engins: B.eng.length }, extra || {})).select());
  for (const t of ["rep_engins", "rep_pannes", "rep_mouvements"]) await must(sb.from(t).delete().eq("mois", key).select("id"));
  for (let i = 0; i < B.eng.length; i += 200) await must(sb.from("rep_engins").insert(B.eng.slice(i, i + 200)));
  if (B.pan.length) await must(sb.from("rep_pannes").insert(B.pan)); if (B.mvt.length) await must(sb.from("rep_mouvements").insert(B.mvt)); }
/* relit les fichiers conservés (stockage « reporting ») : utile quand le calcul évolue, sans recharger les fichiers */
async function geReread(list) { let ok = 0, ko = [];
  for (const m of list) { try { if (!m.fichier_path) throw new Error("fichier non conservé");
      const { data, error } = await sb.storage.from("reporting").download(m.fichier_path); if (error) throw error;
      const B = geBuild(geParse(XLSX.read(await data.arrayBuffer(), { type: "array" })), m.mois.slice(0, 7)); if (!B.eng.length) throw new Error("aucun engin lu");
      await geSaveMonth(m.mois, B); ok++; } catch (e) { ko.push(moisTxt(m.mois) + " (" + errMsg(e) + ")"); } }
  await geLoad(true); toast(ok + " mois relu(s)" + (ko.length ? " · non relus : " + ko.join(", ") : "") + ".", ko.length ? 9000 : undefined); }
function geImportForm() {
  let P = null, file = null, fileObj = null;
  const ov = modal("Ajouter un reporting mensuel", '<p class="muted" style="margin-top:0">Fichier « CANEVAS POINTAGE » du mois (feuilles Reporting, Déclaration Standard des Arrêts, Mouvement des Engins). Chaque mois ajouté s\'additionne aux précédents ; réimporter un mois le remplace. Une copie du fichier est conservée : il pourra être relu sans le recharger.</p>' +
    '<div class="fgrid">' + F("ge-file", "Fichier Excel *", '<input id="ge-file" type="file" accept=".xlsx,.xlsm,.xls">') + F("ge-mois", "Mois du reporting *", '<input id="ge-mois" type="month">') + '</div><div id="ge-prev"></div>',
    async ov => { if (!P) return "Choisissez le fichier du reporting."; const mois = fv(ov, "ge-mois"); if (!/^\d{4}-\d{2}$/.test(mois)) return "Choisissez le mois.";
      const B = geBuild(P, mois); if (!B.eng.length) return "Aucun engin trouvé dans la feuille Reporting.";
      const key = mois + "-01", exists = GE.mois.some(x => x.mois === key), path = mois + "/" + fileSafe(file || "reporting.xlsx");
      /* copie du fichier conservée pour pouvoir le relire plus tard */
      const up = await sb.storage.from("reporting").upload(path, fileObj, { upsert: true, contentType: fileObj.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      if (up.error) throw new Error("Copie du fichier impossible : " + errMsg(up.error));
      const old = (GE.mois.find(x => x.mois === key) || {}).fichier_path; if (old && old !== path) await sb.storage.from("reporting").remove([old]);
      await geSaveMonth(key, B, { fichier: file, fichier_path: path });
      S.f.geTo = key; if (!S.f.geFrom || S.f.geFrom > key) S.f.geFrom = key; await geLoad(true);
      toast("Reporting de " + moisTxt(mois) + (exists ? " remplacé" : " ajouté") + " : " + B.eng.length + " engins, " + B.pan.length + " panne(s) déclarée(s), " + B.mvt.length + " mouvement(s).");
      const cmp = gePtCompare(key); if (cmp.list.length) setTimeout(() => gePtCmpForm(key), 300); }, "Ajouter le reporting", true);
  const prev = () => { const box = ov.querySelector("#ge-prev"); if (!P) return; try {
      const B = geBuild(P, ov.querySelector("#ge-mois").value || today().slice(0, 7)), t = k => B.eng.reduce((s, x) => s + x[k], 0), ex = GE.mois.some(x => x.mois.slice(0, 7) === ov.querySelector("#ge-mois").value);
      box.innerHTML = '<div class="banner ' + (ex ? "crit" : "ok") + '">' + (ex ? "⚠ Ce mois existe déjà : il sera remplacé. " : "✔ ") + "Lu : <b>" + B.eng.length + "</b> engins · période du " + fD(B.debut) + " au " + fD(B.fin) + " · " + nb(t("j_m")) + " j marche · " + nb(t("j_af") + t("j_anf")) + " j arrêt · " + nb(t("j_panne")) + " j panne · <b>" + B.pan.length + "</b> panne(s) déclarée(s) · " + B.mvt.length + " mouvement(s).</div>"; }
    catch (err) { box.innerHTML = '<div class="banner crit">' + esc(errMsg(err)) + "</div>"; } };
  ov.querySelector("#ge-mois").addEventListener("change", prev);
  ov.querySelector("#ge-file").addEventListener("change", async e => { const f = e.target.files[0], box = ov.querySelector("#ge-prev"); P = null; box.innerHTML = ""; if (!f) return; file = f.name; fileObj = f;
    try { P = geParse(XLSX.read(await f.arrayBuffer(), { type: "array" })); if (P.dateRef) ov.querySelector("#ge-mois").value = P.dateRef.slice(0, 7); prev(); }
    catch (err) { box.innerHTML = '<div class="banner crit">' + esc(errMsg(err)) + "</div>"; } });
}
/* =====================================================================
   SAISIE COMPTEUR : pointage de quelques jours (canevas Excel) en attendant le reporting de fin de mois
   ===================================================================== */
const PT_ETATS = ["M", "AF", "ANF", "P", "TR"];
/* dimanche : pointé ANF (arrêt non facturé) par défaut, sauf état saisi (marche ou panne un dimanche) */
const isDim = iso => new Date(Date.parse(iso)).getUTCDay() === 0;
/* dernier compteur connu d'un engin (reporting, pointage, Suivi huiles) */
function geLastCpt(code) { let best = null; const add = (d, c, src) => { if (N(c) > 0 && d && (!best || d > best.d)) best = { d, c: N(c), src }; };
  for (const r of GE.eng) if (r.code === code) add((GE.mois.find(x => x.mois === r.mois) || {}).fin, r.cpt_fin, "Reporting");
  for (const t of GE.pt) if (t.code === code) add(t.date, t.compteur, "Pointage");
  for (const c of S.hCon.values()) if (c.engin === code) add(c.date, c.compteur, "Suivi huiles");
  return best; }
const geUnite = code => { const r = GE.eng.filter(x => x.code === code).sort((a, b) => b.mois.localeCompare(a.mois))[0]; return r ? r.unite || "h" : "h"; };
async function gePtCanevas(d1, nj) {
  await loadScript("vendor/exceljs.min.js"); const wb = new ExcelJS.Workbook(); wb.creator = APPNAME;
  const ws = wb.addWorksheet("POINTAGE", { pageSetup: { paperSize: 8, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "5:6" } });
  const thin = { style: "thin", color: { argb: "FF8FAADC" } }, bd = { top: thin, left: thin, bottom: thin, right: thin }, fill = c => ({ type: "pattern", pattern: "solid", fgColor: { argb: c } });
  const FIX = 2, last = FIX + nj * 2;
  ws.columns = [12, 32].concat(Array(nj * 2).fill(0).map((_, i) => i % 2 ? 7 : 11)).map(w => ({ width: w }));
  ws.mergeCells(1, 1, 1, last); const t = ws.getCell(1, 1); t.value = "CANEVAS DE POINTAGE DES COMPTEURS ENGINS"; t.font = { bold: true, size: 15, color: { argb: "FFFFFFFF" } }; t.fill = fill("FF1F3864"); t.alignment = { horizontal: "center", vertical: "middle" }; ws.getRow(1).height = 26;
  ws.getCell(2, 1).value = "Chantier :"; ws.getCell(2, 2).value = S.params.nom_chantier || ""; ws.getCell(2, 3).value = "Mois : " + (d1 ? moisTxt(moisPt(d1)) + " (du " + fD(perMois(moisPt(d1)).d1) + " au " + fD(perMois(moisPt(d1)).d2) + ")" : "");
  if (last >= 6) { ws.getCell(2, 5).value = "Pointé par :"; ws.getCell(2, 5).font = { bold: true }; ws.mergeCells(2, 6, 2, Math.min(last, 8)); ws.getCell(2, 6).border = { bottom: thin }; } [1, 3].forEach(c => ws.getCell(2, c).font = { bold: true });
  ws.mergeCells(3, 1, 3, last); const n = ws.getCell(3, 1); n.value = "Saisir la DATE en tête de chaque jour (cases jaunes), puis pour chaque engin le COMPTEUR (heures ou km, voir Unité) et l'ÉTAT : M = Marche · AF = Arrêt facturé · ANF = Arrêt non facturé · P = Panne · TR = Transfert / hors chantier. Unité : heures, ou km pour les véhicules. Ne pas modifier les colonnes Code.";
  n.font = { italic: true, size: 9, color: { argb: "FF555555" } }; n.alignment = { wrapText: true, vertical: "middle" }; ws.getRow(3).height = 26;
  const H = ["Code", "Famille_Engin"];
  H.forEach((h, i) => { ws.mergeCells(5, i + 1, 6, i + 1); const c = ws.getCell(5, i + 1); c.value = h; });
  for (let k = 0; k < nj; k++) { const c0 = FIX + 1 + k * 2; ws.mergeCells(5, c0, 5, c0 + 1); const c = ws.getCell(5, c0); c.value = d1 ? new Date(Date.parse(addJ(d1, k))) : null; c.numFmt = "dd/mm/yyyy";
    c.dataValidation = { type: "date", operator: "greaterThan", allowBlank: true, formulae: [new Date(Date.UTC(2020, 0, 1))], showErrorMessage: true, error: "Saisir une date (jj/mm/aaaa)." };
    ws.getCell(6, c0).value = "Compteur"; ws.getCell(6, c0 + 1).value = d1 && isDim(addJ(d1, k)) ? "Etat (dim.)" : "Etat"; }
  for (const r of [5, 6]) for (let c = 1; c <= last; c++) { const x = ws.getCell(r, c); x.font = { bold: true, color: { argb: c > FIX && r === 5 ? "FF1F3864" : "FFFFFFFF" } }; x.fill = fill(c > FIX && r === 5 ? "FFFFF2CC" : "FF2F5496"); x.border = bd; x.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; }
  ws.getRow(5).height = 22; ws.getRow(6).height = 18;
  const fam = x => (S.inv.get(x) || {}).famille || ((GE.eng.find(r => r.code === x)) || {}).famille || "";
  /* ordre des engins : celui du dernier reporting importé (ordre du fichier), puis les engins absents du reporting par famille */
  const ordre = new Map(); GE.eng.slice().sort((a, b) => b.mois.localeCompare(a.mois) || a.id - b.id).forEach(r => { if (!ordre.has(r.code)) ordre.set(r.code, (r.mois === (GE.eng.reduce((m, x) => x.mois > m ? x.mois : m, "")) ? 0 : 1e6) + ordre.size); });
  const codes = [...S.inv.keys()].sort((a, b) => (ordre.has(a) ? ordre.get(a) : 2e6) - (ordre.has(b) ? ordre.get(b) : 2e6) || fam(a).localeCompare(fam(b)) || a.localeCompare(b));
  codes.forEach((code, i) => { const row = ws.addRow([code, fam(code)]);
    row.eachCell({ includeEmpty: true }, (c, ci) => { if (ci > last) return; c.border = bd; c.alignment = { vertical: "middle", horizontal: ci === 1 ? "center" : "left" };
      if (ci <= FIX) c.fill = fill(i % 2 ? "FFF2F5FA" : "FFFFFFFF"); });
    for (let c = last; c > FIX; c--) { const x = row.getCell(c); x.border = bd; }
    if (d1) for (let k = 0; k < nj; k++) if (isDim(addJ(d1, k))) { const x = row.getCell(FIX + 2 + k * 2); x.value = "ANF"; x.alignment = { horizontal: "center" }; x.fill = fill("FFEDEDED"); row.getCell(FIX + 1 + k * 2).fill = fill("FFEDEDED"); }
    row.getCell(1).font = { bold: true }; });
  const r1 = 7, r2 = 6 + codes.length;
  for (let k = 0; k < nj; k++) { const cc = FIX + 1 + k * 2, L = c => ws.getColumn(c).letter;
    ws.dataValidations.add(L(cc) + r1 + ":" + L(cc) + r2, { type: "decimal", operator: "greaterThanOrEqual", allowBlank: true, formulae: [0], showErrorMessage: true, error: "Compteur : nombre positif (heures ou km)." });
    ws.dataValidations.add(L(cc + 1) + r1 + ":" + L(cc + 1) + r2, { type: "list", allowBlank: true, formulae: ['"' + PT_ETATS.join(",") + '"'], showErrorMessage: true, error: "État : M, AF, ANF, P ou TR." }); }
  ws.views = [{ state: "frozen", xSplit: 2, ySplit: 6 }]; ws.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6, column: FIX } };
  const h = wb.addWorksheet("Mode d'emploi"); h.columns = [{ width: 110 }];
  ["CANEVAS DE POINTAGE – MODE D'EMPLOI", "", "1. Écrire la date de chaque jour pointé dans les cases jaunes (une colonne Compteur + État par jour, jusqu'à " + nj + " jours par fichier).", "2. Pour chaque engin, saisir le compteur lu (heures ou km, voir la colonne Unité) et l'état du jour.",
    "3. Laisser vide un engin non pointé. Ne pas supprimer ni modifier les colonnes Code.", "4. Importer le fichier dans le site : Gestion engins › ⏱ Saisie compteur › Pointage Excel. Les dates sont lues automatiquement.",
    "5. Réimporter un même jour remplace les compteurs déjà saisis pour ce jour.", "6. Dimanche : ANF par défaut (déjà rempli) ; remplacer par M ou P si l'engin a travaillé ou était en panne.", "", "États :", "M = Marche", "AF = Arrêt facturé", "ANF = Arrêt non facturé", "P = Panne", "TR = Transfert / hors chantier", "",
    "Les engins sont classés dans le même ordre que le dernier reporting importé."].forEach((x, i) => { const r = h.addRow([x]); if (i === 0) r.font = { bold: true, size: 13 }; if (x === "États :") r.font = { bold: true }; });
  saveBlob(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "Canevas_pointage_compteurs" + (d1 ? "_" + d1 : "") + ".xlsx"); }
/* lecture d'un canevas de pointage (le nôtre ou l'ancien CANVA POINTAGE) */
function gePtParse(aoa, dDef) {
  const si = aoa.findIndex(r => r && r.filter(c => nh(c) === "compteur").length && r.some(c => nh(c) === "etat")); if (si < 0) throw new Error("Ligne « Compteur / Etat » introuvable dans le fichier.");
  const S2 = aoa[si].map(nh), H1 = aoa[si - 1] || [], hi = [si, si - 1].find(k => (aoa[k] || []).some(c => nh(c) === "code")); if (hi === undefined) throw new Error("Colonne « Code » introuvable.");
  const ci = aoa[hi].findIndex(c => nh(c) === "code");
  let mois = null; for (let k = 0; k < si - 1; k++) for (const c of aoa[k] || []) { const d = xlDate(c); if (d) mois = mois || d.slice(0, 7); const m = String(c || "").match(/(janvier|f.vrier|mars|avril|mai|juin|juillet|ao.t|septembre|octobre|novembre|d.cembre)\s+(\d{4})/i); if (m && !mois) { const i = ["jan", "fev", "mar", "avr", "mai", "juin", "juil", "aou", "sep", "oct", "nov", "dec"].findIndex(x => nh(m[1]).startsWith(x)); if (i >= 0) mois = m[2] + "-" + String(i + 1).padStart(2, "0"); } }
  const pairs = []; S2.forEach((h, i) => { if (h === "compteur" && S2[i + 1] === "etat") { let d = xlDate(H1[i]) || xlDate(H1[i + 1]);
      if (!d) { const m = String(H1[i] ?? "").match(/^\s*(\d{1,2})[\/.-](\d{1,2})\s*$/), dn = typeof H1[i] === "number" && H1[i] >= 1 && H1[i] <= 31 ? H1[i] : null;
        if (m && mois) d = mois.slice(0, 4) + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0"); else if (dn && mois) d = (dn >= 26 ? decMois(mois, -1) : mois) + "-" + String(dn).padStart(2, "0"); }   /* mois de pointage : jours 26-31 = mois précédent */
      pairs.push({ c: i, e: i + 1, d }); } });
  if (!pairs.length) throw new Error("Aucune colonne journalière (Compteur / Etat).");
  const out = [], inconnus = new Set(); let sansDate = 0;
  for (const r of aoa.slice(si + 1)) { if (!r) continue; const code = String(r[ci] ?? "").trim(); if (!/^\d{3,7}$/.test(code)) continue;
    for (const p of pairs) { const c = xlCpt(r[p.c]), e = String(r[p.e] ?? "").trim().toUpperCase(); if (c === null && !e) continue; const d = p.d || dDef; if (!d) { sansDate++; continue; }
      if (S.inv.size && !S.inv.has(code)) inconnus.add(code); out.push({ code, date: d, compteur: c, etat: PT_ETATS.includes(e) ? e : (e || (isDim(d) ? "ANF" : null)) }); } }
  return { rows: out, dates: [...new Set(out.map(x => x.date))].sort(), pairs, sansDate, inconnus: [...inconnus], blocsSansDate: pairs.filter(p => !p.d).length }; }
/* mois « virtuels » : mois de pointage (26 → 25) sans reporting importé, reconstruits à partir des compteurs et états saisis.
   Ils s'ajoutent aux reportings dans les filtres Du mois / Au mois, la fiche engin (pointage jour par jour, mois par mois) et les tableaux de bord ; le planning des vidanges n'utilise que les reportings + compteurs. */
let GE_V = { k: "", m: [], e: [] };
function geVirt() { const k = GE.pt.length + "|" + GE.eng.length + "|" + GE.mois.length + "|" + (GE.pt[GE.pt.length - 1] || {}).id; if (GE_V.k === k) return GE_V;
  const reels = new Set(GE.mois.map(x => x.mois.slice(0, 7))), keys = [...new Set(GE.pt.map(t => moisPt(t.date)))].filter(x => !reels.has(x)).sort(), m = [], e = [];
  for (const key of keys) { const P = perMois(key), mois = key + "-01", pts = GE.pt.filter(t => t.date >= P.d1 && t.date <= P.d2); if (!pts.length) continue;
    m.push({ id: "v" + key, mois, debut: P.d1, fin: P.d2, virt: true });
    const nj = Math.round((Date.parse(P.d2) - Date.parse(P.d1)) / 864e5) + 1, prev = decMois(key, -1);
    for (const code of [...new Set(pts.map(t => t.code))]) { const by = new Map(pts.filter(t => t.code === code).map(t => [t.date, t]));
      const et = Array.from({ length: nj }, (_, i) => { const d = addJ(P.d1, i), t = by.get(d); return { d, e: t && t.etat ? String(t.etat).toUpperCase() : (isDim(d) && d <= today() ? "ANF" : ""), c: t && N(t.compteur) > 0 ? N(t.compteur) : null }; });
      const K = geCounter(et), n = x => et.filter(o => o.e === x).length, r0 = GE.eng.filter(r => r.code === code).sort((a, b) => b.mois.localeCompare(a.mois))[0] || {}, rp = GE.eng.find(r => r.code === code && r.mois.slice(0, 7) === prev), inv = S.inv.get(code) || {};
      const first = K.vals.length ? K.vals[0] : null, gap = rp && N(rp.cpt_fin) > 0 && first !== null && !K.changes.length && first >= N(rp.cpt_fin) && first - N(rp.cpt_fin) < (geUnite(code) === "km" ? 5000 : 300) ? first - N(rp.cpt_fin) : 0;
      e.push({ id: "v" + key + code, virt: true, mois, code, designation: r0.designation || inv.gamme || null, famille: r0.famille || inv.famille || "Autre", categorie: r0.categorie || inv.categorie || null, marque: r0.marque || inv.marque || null, type: r0.type || inv.type || null, serie: r0.serie || null,
        date_entree: null, date_sortie: null, j_panne: n("P"), j_af: n("AF"), j_anf: n("ANF"), j_m: n("M"), j_tr: n("TR"), j_factures: n("M") + n("AF"), hm: Math.max(0, (K.hm || 0) + gap), unite: geUnite(code),
        cpt_debut: rp && N(rp.cpt_fin) > 0 ? N(rp.cpt_fin) : first, cpt_fin: K.vals.length ? K.vals[K.vals.length - 1] : null, cpt_changes: K.changes.length ? K.changes : null, proch_vidange: null, der_vidange: null, date_vidange: null, etats: et.map(o => [o.e, o.c]) }); } }
  return GE_V = { k, m, e }; }
const GM = () => GE.mois.concat(geVirt().m), GEN = () => GE.eng.concat(geVirt().e), geIsVirt = mm => geVirt().m.some(x => x.mois === mm);
/* taux d'indisponibilité = Σ jours d'arrêt (panne) ÷ (nombre d'engins × nombre de jours de la période ; jours à venir exclus) */
const geJours = per => per.reduce((t, p) => { const f = p.fin < today() ? p.fin : today(); return t + Math.max(0, Math.round((Date.parse(f) - Date.parse(p.debut)) / 864e5) + 1); }, 0);
const geIndisp = (P, n, j) => n && j ? N(P) / (n * j) : null;
/* compteurs d'un mois de pointage (26 → 25) à partir des compteurs saisis (Saisie compteur), avant le reporting */
function gePtMois() { const list = [...new Set(GE.pt.map(t => moisPt(t.date)))].sort().reverse(); if (!list.length) return { list, rows: [] };
  const key = list.includes(S.f.gePtM) ? S.f.gePtM : list[0], P = perMois(key), fin = P.d2 < today() ? P.d2 : today(), prev = decMois(key, -1);
  const pts = GE.pt.filter(t => t.date >= P.d1 && t.date <= P.d2), codes = [...new Set(pts.map(t => t.code))];
  const rows = codes.map(code => { const L = pts.filter(t => t.code === code).sort((a, b) => a.date.localeCompare(b.date)), rp = GE.eng.find(r => r.code === code && r.mois.slice(0, 7) === prev), inv = S.inv.get(code) || {};
    const avecC = L.filter(t => N(t.compteur) > 0), dern = avecC[avecC.length - 1] || null, deb = rp && N(rp.cpt_fin) > 0 ? N(rp.cpt_fin) : (avecC[0] ? N(avecC[0].compteur) : null);
    const byD = new Map(L.map(t => [t.date, t])); for (let d = P.d1; d <= fin; d = addJ(d, 1)) if (isDim(d) && !(byD.get(d) || {}).etat) byD.set(d, Object.assign({ code, date: d, compteur: null }, byD.get(d) || {}, { etat: "ANF", auto: true }));
    const et = {}; for (const t of byD.values()) if (t.etat) et[t.etat] = (et[t.etat] || 0) + 1; const delta = dern && deb !== null ? N(dern.compteur) - deb : null;
    const r0 = GE.eng.filter(r => r.code === code).sort((a, b) => b.mois.localeCompare(a.mois))[0] || {};
    return { code, fam: inv.famille || r0.famille || "", eng: inv.gamme || r0.designation || "", u: geUnite(code), deb, debSrc: rp && N(rp.cpt_fin) > 0 ? "fin " + moisTxt(rp.mois) : "1er pointage", dern, delta, chg: delta !== null && delta < 0, nj: L.length, et, byD }; })
    .sort((a, b) => a.fam.localeCompare(b.fam) || a.code.localeCompare(b.code));
  return { list, key, P, fin, rows }; }
function gePtMoisHtml(M) { if (!M.key) return '<div class="empty">Aucun compteur saisi : utilisez « ⏱ Saisie compteur ».</div>';
  const tot = (k) => M.rows.reduce((t, r) => t + (r.et[k] || 0), 0), hTot = M.rows.filter(r => r.u !== "km" && r.delta > 0).reduce((t, r) => t + r.delta, 0), kmTot = M.rows.filter(r => r.u === "km" && r.delta > 0).reduce((t, r) => t + r.delta, 0);
  const jours = M.rows.length ? [...new Set(M.rows.flatMap(r => [...r.byD.keys()]))].sort() : [];   /* dimanches ANF inclus */
  let h = '<div class="tools" style="margin-bottom:8px">' + field("ge-ptm", "Mois de pointage", '<select id="ge-ptm" onchange="void 0">' + M.list.map(k => '<option value="' + k + '"' + (k === M.key ? " selected" : "") + ">" + esc(moisTxt(k)) + "</option>").join("") + "</select>") +
    '<div class="muted" style="align-self:flex-end">du ' + fD(M.P.d1) + " au " + fD(M.P.d2) + " · " + jours.length + " jour(s) pointé(s)" + (jours.length ? " (dernier : " + fD(jours[jours.length - 1]) + ")" : "") + "</div><span class=\"grow\"></span>" +
    '<button type="button" class="btn small' + (S.f.gePtDet ? " primary" : "") + '" data-act="ge-ptdet">' + (S.f.gePtDet ? "Masquer" : "Afficher") + " le détail jour par jour</button></div>";
  h += '<div class="kpis">' + kpi("Engins pointés", nb(M.rows.length), "acc") + kpi("Heures de marche (cumul)", nb(Math.round(hTot)) + " h", "txt") + (kmTot ? kpi("Km parcourus (cumul)", nb(Math.round(kmTot)) + " km", "txt") : "") + kpi("Jours de marche", nb(tot("M"))) + kpi("Jours de panne", nb(tot("P")), tot("P") ? "crit" : "") + "</div>";
  const etC = r => PT_ETATS.filter(k => r.et[k]).map(k => '<span title="' + esc(GE_ETATS[k] ? GE_ETATS[k][0] : k) + '" style="display:inline-block;padding:0 5px;border-radius:4px;margin:1px;font-size:11px;color:#fff;background:' + (GE_ETATS[k] ? GE_ETATS[k][1] : "#888") + '">' + k + " " + r.et[k] + "</span>").join("");
  const cols = [{ h: "Code", f: r => '<a href="#" data-act="ge-code-go" data-id="' + esc(r.code) + '">' + mono(r.code) + "</a>" }, { h: "Engin", f: r => esc(r.eng) }, { h: "Famille", f: r => '<span class="muted">' + esc(r.fam) + "</span>" },
    { h: "Compteur début", n: 1, f: r => r.deb === null ? "–" : nb(r.deb) + " " + r.u + '<br><span class="muted" style="font-size:11px">' + esc(r.debSrc) + "</span>" },
    { h: "Dernier compteur", n: 1, f: r => r.dern ? "<b>" + nb(r.dern.compteur) + " " + r.u + '</b><br><span class="muted" style="font-size:11px">au ' + fD(r.dern.date) + "</span>" : '<span class="muted">–</span>' },
    { h: "Heures / km du mois", n: 1, f: r => r.delta === null ? "–" : r.chg ? '<span class="pill p-warn" title="Compteur plus bas qu\'au début : compteur changé ou erreur de saisie">⟲ ' + nb(r.delta) + "</span>" : "<b>" + nb(r.delta) + " " + r.u + "</b>" },
    { h: "Jours pointés", n: 1, f: r => nb(r.nj) }, { h: "États", f: etC }];
  if (S.f.gePtDet) for (const d of jours) cols.push({ h: d.slice(8, 10) + "/" + d.slice(5, 7), n: 1, f: r => { const t = r.byD.get(d); if (!t) return ""; const c = GE_ETATS[t.etat]; return '<span title="' + esc(fD(d) + (t.etat ? " · " + (c ? c[0] : t.etat) : "")) + '" style="white-space:nowrap;border-bottom:3px solid ' + (c ? c[1] : "transparent") + '">' + (N(t.compteur) > 0 ? nb(t.compteur) : (t.etat || "")) + "</span>"; } });
  return h + table(cols, M.rows, { limit: 500 }) + (S.f.gePtDet ? geLegend() : "") + '<p class="hint">Compteurs saisis avec « ⏱ Saisie compteur », en attendant le reporting du mois. Compteur début = compteur de fin du reporting précédent (sinon 1er pointage du mois). Le reporting, une fois importé, reste la référence ; il est comparé à ces compteurs.</p>'; }
/* comparaison pointage ↔ reporting d'un mois (même jour, même engin) */
function gePtCompare(key) { const m = GE.mois.find(x => x.mois === key), list = []; let n = 0; if (!m) return { list, n };
  const byCode = new Map(GE.eng.filter(r => r.mois === key).map(r => [r.code, r]));
  for (const t of GE.pt) { if (!inPeriod(t.date, m.debut, m.fin)) continue; const r = byCode.get(t.code); if (!r || !r.etats) continue; const i = Math.round((Date.parse(t.date) - Date.parse(m.debut)) / 864e5), e = r.etats[i]; if (!e) continue; n++;
    const cr = N(e[1]) > 0 ? N(e[1]) : null, er = e[0] ? String(e[0]).toUpperCase() : null, dc = t.compteur !== null && cr !== null ? N(t.compteur) - cr : null;
    const pbC = t.compteur !== null && (cr === null || Math.abs(dc) > 0), pbE = t.etat && er && t.etat !== er;
    if (pbC || pbE) list.push({ code: t.code, date: t.date, cp: t.compteur, cr, dc, ep: t.etat, er, des: r.designation, km: geKm(r) }); }
  return { list: list.sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code)), n }; }
function gePtCmpForm(key) { const c = gePtCompare(key), u = x => x.km ? " km" : " h";
  modal("Pointage ↔ reporting – " + moisTxt(key), '<p class="muted" style="margin-top:0">' + c.n + " lecture(s) du pointage comparée(s) au reporting du même jour · <b>" + c.list.length + "</b> écart(s).</p>" +
    table([{ h: "Date", f: x => fD(x.date) }, { h: "Code", f: x => mono(x.code) }, { h: "Engin", f: x => esc(x.des || "") }, { h: "Compteur pointage", n: 1, f: x => x.cp === null ? "–" : nb(x.cp) + u(x) }, { h: "Compteur reporting", n: 1, f: x => x.cr === null ? '<span class="muted">vide</span>' : nb(x.cr) + u(x) },
      { h: "Écart", n: 1, f: x => x.dc === null ? "–" : '<b class="' + (Math.abs(x.dc) > (x.km ? 200 : 10) ? "reste" : "") + '">' + (x.dc > 0 ? "+" : "") + nb(x.dc) + "</b>" }, { h: "État pointage / reporting", f: x => (x.ep || "–") + " / " + (x.er || "–") + (x.ep && x.er && x.ep !== x.er ? ' <span class="pill p-warn">différent</span>' : "") }],
      c.list, { empty: "Aucun écart : le pointage correspond au reporting.", limit: 1000 }) + '<p class="hint">Écart = compteur du pointage − compteur du reporting le même jour. Le reporting reste la référence des calculs ; corrigez le fichier de pointage ou le reporting si besoin.</p>', async () => {}, "Fermer", true); }
function gePtForm() {
  let R = null, aoa = null, file = "";
  const dts = [...new Set(GE.pt.map(t => t.date))].sort().reverse().slice(0, 40);
  const hist = dts.length ? table([{ h: "Date de pointage", f: d => "<b>" + fD(d) + "</b>" }, { h: "Engins pointés", n: 1, f: d => nb(GE.pt.filter(t => t.date === d).length) }, { h: "Fichier", f: d => esc((GE.pt.find(t => t.date === d) || {}).fichier || "") },
      { h: "", f: d => '<button type="button" class="btn small danger" data-ptdel="' + d + '">Supprimer</button>' }], dts, { limit: 40 }) : '<div class="empty">Aucun pointage enregistré.</div>';
  const cmpM = GE.mois.filter(m => GE.pt.some(t => inPeriod(t.date, m.debut, m.fin))).sort((a, b) => b.mois.localeCompare(a.mois));
  const ov = modal("Saisie compteur – pointage journalier", '<p class="muted" style="margin-top:0">Saisissez les compteurs de quelques jours sans attendre le reporting de fin de mois : ils servent au suivi des engins et au planning des vidanges. À l\'import du reporting, les compteurs pointés sont comparés à ceux du reporting du même jour.</p>' +
    '<div class="panel" style="margin:0 0 10px"><h3>1. Exporter le canevas de pointage</h3><div class="fgrid">' + F("pt-d1", "Premier jour (facultatif)", '<input id="pt-d1" type="date">') + F("pt-nj", "Nombre de jours", '<select id="pt-nj">' + [1, 2, 3, 4, 5, 6, 7].map(n => '<option' + (n === 7 ? " selected" : "") + ">" + n + "</option>").join("") + "</select>") +
    '<div style="align-self:flex-end"><button type="button" class="btn" id="pt-exp">⬇ Exporter canevas de pointage</button></div></div><div class="hint">Canevas vide, avec les ' + S.inv.size + " engins de l'inventaire actuel (Code, Engin, Famille). Sans premier jour, les dates sont à écrire dans le fichier.</div></div>" +
    '<div class="panel" style="margin:0 0 10px"><h3>2. Importer le pointage</h3><div class="fgrid">' + F("pt-file", "Pointage Excel *", '<input id="pt-file" type="file" accept=".xlsx,.xlsm,.xls">') + F("pt-dates", "Date(s) de pointage", '<input id="pt-dates" readonly placeholder="lue(s) dans le fichier">') +
    '<div id="pt-dd" style="display:none">' + F("pt-ddef", "Date du pointage *", '<input id="pt-ddef" type="date">') + '</div></div><div id="pt-prev"></div></div>' +
    '<div class="panel" style="margin:0"><h3>Pointages enregistrés</h3>' + hist + (cmpM.length ? '<div style="margin-top:8px">Comparer au reporting : ' + cmpM.map(m => '<button type="button" class="btn small" data-ptcmp="' + m.mois + '">' + esc(moisTxt(m.mois)) + "</button>").join(" ") + "</div>" : "") + "</div>",
    async ov => { if (!aoa) return "Choisissez le fichier de pointage."; const ddef = fv(ov, "pt-ddef"); R = gePtParse(aoa, ddef || null);
      if (R.blocsSansDate && !ddef && R.sansDate) return "Certaines colonnes n'ont pas de date : indiquez la date du pointage.";
      if (!R.rows.length) return "Aucun compteur ni état trouvé dans le fichier.";
      const rows = R.rows.map(x => Object.assign(x, { fichier: file }));
      for (let i = 0; i < rows.length; i += 300) await must(sb.from("cpt_pointage").upsert(rows.slice(i, i + 300), { onConflict: "code,date" }).select("id"));
      await geLoad(true); toast("Pointage enregistré : " + rows.length + " lecture(s) · " + R.dates.map(fD).join(", ") + "."); }, "Enregistrer le pointage", true);
  const prev = () => { const box = ov.querySelector("#pt-prev"); if (!aoa) return; try { const ddef = ov.querySelector("#pt-ddef").value || null; R = gePtParse(aoa, ddef);
      ov.querySelector("#pt-dd").style.display = R.blocsSansDate ? "" : "none"; ov.querySelector("#pt-dates").value = R.dates.map(fD).join(", ");
      const bas = R.rows.filter(x => { if (x.compteur === null) return false; const l = geLastCpt(x.code); return l && l.d <= x.date && x.compteur < l.c; }), ex = R.dates.filter(d => GE.pt.some(t => t.date === d));
      const nE = new Set(R.rows.map(x => x.code)).size, bad = R.rows.filter(x => x.etat && !PT_ETATS.includes(x.etat));
      box.innerHTML = '<div class="banner ' + (R.rows.length ? "ok" : "crit") + '">' + (R.rows.length ? "✔ " : "⚠ ") + "<b>" + R.rows.length + "</b> lecture(s) · <b>" + nE + "</b> engin(s) · " + R.dates.length + " jour(s)" + (R.dates.length ? " : " + R.dates.map(fD).join(", ") : "") + "</div>" +
        (R.blocsSansDate ? '<div class="banner warn">' + R.blocsSansDate + " colonne(s) jour sans date dans le fichier" + (R.sansDate ? " : indiquez la date du pointage ci-dessus (" + R.sansDate + " lecture(s) en attente)." : ".") + "</div>" : "") +
        (ex.length ? '<div class="banner warn">Déjà pointé : ' + ex.map(fD).join(", ") + " — les compteurs de ces jours seront remplacés.</div>" : "") +
        (R.inconnus.length ? '<div class="banner warn">Codes absents de l\'inventaire (enregistrés quand même) : ' + R.inconnus.map(esc).join(", ") + "</div>" : "") +
        (bad.length ? '<div class="banner warn">État non reconnu (M, AF, ANF, P, TR) : ' + bad.slice(0, 10).map(x => esc(x.code + " " + x.etat)).join(", ") + "</div>" : "") +
        (bas.length ? '<div class="banner warn">⚠ Compteur plus bas que le dernier connu (erreur de saisie ou compteur changé) : ' + bas.slice(0, 15).map(x => { const l = geLastCpt(x.code); return esc(x.code) + " " + nb(x.compteur) + " &lt; " + nb(l.c) + " (" + fD(l.d) + ")"; }).join(" · ") + (bas.length > 15 ? " …" : "") + "</div>" : ""); }
    catch (err) { box.innerHTML = '<div class="banner crit">' + esc(errMsg(err)) + "</div>"; } };
  ov.querySelector("#pt-exp").onclick = () => { const d1 = ov.querySelector("#pt-d1").value || null, nj = +ov.querySelector("#pt-nj").value; gePtCanevas(d1, nj).catch(err => toast("Canevas : " + errMsg(err))); };
  ov.querySelector("#pt-ddef").addEventListener("change", prev);
  ov.querySelector("#pt-file").addEventListener("change", async e => { const f = e.target.files[0]; aoa = null; ov.querySelector("#pt-prev").innerHTML = ""; ov.querySelector("#pt-dates").value = ""; if (!f) return; file = f.name;
    try { const wb = XLSX.read(await f.arrayBuffer(), { type: "array" }); const k = wb.SheetNames.find(n => /point/i.test(n)) || wb.SheetNames[0]; aoa = XLSX.utils.sheet_to_json(wb.Sheets[k], { header: 1, raw: true, defval: null }); prev(); }
    catch (err) { ov.querySelector("#pt-prev").innerHTML = '<div class="banner crit">' + esc(errMsg(err)) + "</div>"; } });
  ov.addEventListener("click", e => { const b = e.target.closest("[data-ptdel],[data-ptcmp]"); if (!b) return; e.preventDefault();
    if (b.dataset.ptcmp) return gePtCmpForm(b.dataset.ptcmp);
    const d = b.dataset.ptdel; confirmBox("Supprimer le pointage du " + fD(d) + " (" + GE.pt.filter(t => t.date === d).length + " engin(s)) ?", async () => { await must(sb.from("cpt_pointage").delete().eq("date", d).select("id")); await geLoad(true); ov.remove(); toast("Pointage du " + fD(d) + " supprimé."); gePtForm(); }); });
}
/* --------- calculs --------- */
const geSel = () => { const L = GM().map(x => x.mois).sort(); if (!L.length) return []; let f = S.f.geFrom, t = S.f.geTo; if (!L.includes(t)) t = L[L.length - 1]; if (!L.includes(f)) f = t; if (f > t) [f, t] = [t, f]; return L.filter(m => m >= f && m <= t); };
const geKm = r => r.unite === "km";
function geAgg(rows, pannes) { const s = (k, R) => (R || rows).reduce((t, r) => t + N(r[k]), 0), M = s("j_m"), AF = s("j_af"), ANF = s("j_anf"), P = s("j_panne"), base = M + AF + ANF + P, np = pannes.length;
  const kmCodes = new Set(rows.filter(geKm).map(r => r.code)), hm = s("hm", rows.filter(r => !geKm(r))), km = s("hm", rows.filter(geKm)), npK = pannes.filter(p => kmCodes.has(p.code)).length, npH = np - npK;
  return { M, AF, ANF, P, TR: s("j_tr"), base, hm, km, np, dispo: base ? (base - P) / base : null, expl: base ? M / base : null, panne: base ? P / base : null,
    mtbf: npH ? hm / npH : null, mtbfKm: npK ? km / npK : null, mttr: np ? P / np : null }; }
const geMtbf = a => a.mtbf ? nb(Math.round(a.mtbf)) + " h" : (a.mtbfKm ? nb(Math.round(a.mtbfKm)) + " km" : "–");
/* pannes distinctes (une panne à cheval sur deux mois n'est comptée qu'une fois) */
function gePannes(moisL, code) { const seen = new Map(); for (const p of GE.pan) { if (!moisL.includes(p.mois) || (code && p.code !== code)) continue; const k = p.code + "|" + (p.debut || p.description); const o = seen.get(k); if (!o || p.mois > o.mois) seen.set(k, p); } return [...seen.values()]; }
function geVidanges(moisL, code) { const per = moisL.map(m => GM().find(x => x.mois === m)).filter(Boolean), d1 = per.map(x => x.debut).sort()[0], d2 = per.map(x => x.fin).sort().slice(-1)[0], out = new Map();
  for (const c of S.hCon.values()) if (c.entretien === "Vidange" && inPeriod(c.date, d1, d2) && (!code || c.engin === code)) out.set(c.engin + "|" + c.date, { code: c.engin, date: c.date, src: "Suivi huiles", huile: c.huile, qte: c.qte, cpt: c.compteur });
  for (const r of GEN()) if (moisL.includes(r.mois) && r.date_vidange && inPeriod(r.date_vidange, d1, d2) && (!code || r.code === code)) { const k = r.code + "|" + r.date_vidange; if (!out.has(k)) out.set(k, { code: r.code, date: r.date_vidange, src: "Reporting", cpt: r.der_vidange }); }
  return { list: [...out.values()].sort((a, b) => (b.date || "").localeCompare(a.date || "")), d1, d2 }; }
const pct = v => v === null || v === undefined ? "–" : (Math.round(v * 1000) / 10).toLocaleString("fr-FR") + " %";
const geStack = a => { const b = a.base || 1; return '<span class="gstack" title="Marche ' + a.M + " j · AF " + a.AF + " j · ANF " + a.ANF + " j · Panne " + a.P + ' j">' + [["M", a.M], ["AF", a.AF], ["ANF", a.ANF], ["P", a.P]].map(([k, v]) => v ? '<i style="width:' + (v / b * 100).toFixed(2) + "%;background:" + GE_ETATS[k][1] + '"></i>' : "").join("") + "</span>"; };
const geLegend = () => '<div class="glegend">' + Object.entries(GE_ETATS).map(([k, [t, c]]) => '<span><i style="background:' + c + '"></i>' + k + " = " + t + "</span>").join("") + "</div>";
/* courbe d'évolution mensuelle (SVG) */
function geTrend(moisL) { if (moisL.length < 2) return ""; const W = 640, H = 210, L = 42, Rr = 12, T = 14, B = 30, pts = moisL.map(m => { const rows = GEN().filter(r => r.mois === m); return geAgg(rows, []); });
  const x = i => L + i * (W - L - Rr) / (moisL.length - 1), y = v => T + (1 - v) * (H - T - B), ser = [["dispo", "Disponibilité", "var(--ok)"], ["expl", "Exploitation", "var(--petrol)"], ["panne", "Panne", "var(--crit)"]];
  let s = '<svg viewBox="0 0 ' + W + " " + H + '" class="gtrend" role="img" aria-label="Évolution mensuelle des taux">';
  [0, .25, .5, .75, 1].forEach(v => { s += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="grid"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v * 100 + "%</text>"; });
  moisL.forEach((m, i) => { s += '<text x="' + x(i) + '" y="' + (H - 10) + '" text-anchor="middle">' + esc(moisCourt(m)) + "</text>"; });
  ser.forEach(([k, , c]) => { s += '<polyline fill="none" stroke="' + c + '" stroke-width="2.5" points="' + pts.map((p, i) => x(i) + "," + y(p[k] || 0)).join(" ") + '"/>' + pts.map((p, i) => '<circle cx="' + x(i) + '" cy="' + y(p[k] || 0) + '" r="3.5" fill="' + c + '"><title>' + esc(moisTxt(moisL[i]) + " : " + pct(p[k])) + "</title></circle>").join(""); });
  return s + '</svg><div class="glegend">' + ser.map(([, t, c]) => '<span><i style="background:' + c + '"></i>' + t + "</span>").join("") + "</div>"; }
/* --------- vue --------- */
VIEWS.gengins = { title: "Gestion engins",
  tools() { const L = GM().map(x => x.mois).sort(), sel = geSel(), o = v => L.map(m => '<option value="' + m + '"' + (m === v ? " selected" : "") + ">" + esc(moisTxt(m)) + (geIsVirt(m) ? " (pointage)" : "") + "</option>").join("");
    return '<div class="tools">' + (L.length ? field("ge-from", "Du mois", '<select id="ge-from">' + o(sel[0]) + "</select>") + field("ge-to", "Au mois", '<select id="ge-to">' + o(sel[sel.length - 1]) + "</select>") +
      '<button class="btn small" data-act="ge-cumul" style="align-self:flex-end" title="Tous les mois importés">Cumul (tous les mois)</button>' : "") +
      '<span class="grow"></span><button class="btn" data-act="ge-pt">⏱ Saisie compteur</button><button class="btn" data-act="ge-list">Reportings importés (' + L.length + ")</button><button class=\"btn primary\" data-act=\"ge-add\">+ Ajouter reporting</button></div>"; },
  bind() { ["ge-from", "ge-to"].forEach(id => { const e = $("#" + id); if (e) e.onchange = () => { S.f.geFrom = $("#ge-from").value; S.f.geTo = $("#ge-to").value; render(); }; });
    const c = $("#ge-code"); if (c) c.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); S.f.geCode = c.value.trim().split(/\s+[–-]\s+/)[0]; render(); } }); },
  body() { if (!S.isAdmin) return '<div class="empty">Réservé aux administrateurs.</div>';
    if (!GE.loaded) { if (!GE.loading) geLoad(); return '<div class="empty">Chargement des reportings…</div>'; }
    if (!GM().length) return '<div class="empty">Aucun reporting importé.<br>Cliquez « + Ajouter reporting » et choisissez le fichier CANEVAS POINTAGE du mois.</div>';
    const ml = geSel(), per = ml.map(m => GM().find(x => x.mois === m)), d1 = per[0].debut, d2 = per[per.length - 1].fin, rows = GEN().filter(r => ml.includes(r.mois)), pans = gePannes(ml), A = geAgg(rows, pans), V = geVidanges(ml);
    const codes = new Set(rows.map(r => r.code)), jPer = geJours(per);
    let h = '<div class="more">Période : <b>' + (ml.length > 1 ? moisTxt(ml[0]) + " → " + moisTxt(ml[ml.length - 1]) + " (cumul de " + ml.length + " mois)" : moisTxt(ml[0])) + "</b> · du " + fD(d1) + " au " + fD(d2) + " · " + codes.size + " engins" + (ml.some(geIsVirt) ? ' · <span class="pill p-warn" title="Pas encore de reporting : calcul d\'après les compteurs et états saisis (Saisie compteur), jours non pointés exclus">' + ml.filter(geIsVirt).map(moisTxt).join(", ") + " : d'après les pointages saisis</span>" : "") + "</div>";
    h += '<div class="kpis">' + kpi("Taux de disponibilité", pct(A.dispo), A.dispo !== null && A.dispo < .85 ? "warn" : "") + kpi("Taux d'exploitation", pct(A.expl), "acc") + kpi("Taux de panne", pct(A.panne), A.panne > .1 ? "crit" : "") +
      (Ti => '<span title="Σ jours d\'arrêt (panne) ÷ (nombre d\'engins × nombre de jours de la période) · ' + nb(A.P) + " j ÷ (" + codes.size + " × " + jPer + " j)" + '">' + kpi("Indisponibilité (A) · engins × jours", pct(Ti), Ti > .1 ? "crit" : "") + "</span>")(geIndisp(A.P, codes.size, jPer)) +
      (Tb => '<span title="Σ jours d\'arrêt (panne) ÷ Σ des temps d\'ouverture de tous les engins (jours pointés M + AF + ANF + P, transferts exclus) · ' + nb(A.P) + " j ÷ " + nb(A.base) + ' j">' + kpi("Indisponibilité (B) · Σ temps d'ouverture", pct(Tb), Tb > .1 ? "crit" : "") + "</span>")(A.base ? A.P / A.base : null) +
      kpi("MTBF (engins à heures)", A.mtbf ? nb(Math.round(A.mtbf)) + " h" : "–", "txt") + kpi("MTTR", A.mttr === null ? "–" : nb(Math.round(A.mttr * 10) / 10) + " j", "txt") + kpi("Pannes déclarées", nb(A.np), A.np ? "crit" : "") +
      kpi("Heures de marche", nb(Math.round(A.hm)) + " h", "txt") + (A.km ? kpi("Km parcourus (véhicules)", nb(Math.round(A.km)) + " km", "txt") : "") + kpi("Vidanges réalisées", nb(V.list.length)) + "</div>";
    const PL = gePlanning(), PB = gePreventif(ml), PD = geHuileH(ml, rows), nRet = PL.filter(o => o.etat === "retard").length, n7 = PL.filter(o => o.etat === "j7").length, suiv = PL.filter(o => o.etat !== "inconnu");
    h += '<div class="kpis">' + kpi("Vidanges en retard", nb(nRet), nRet ? "crit" : "") + kpi("Vidanges dans les 7 jours", nb(n7), n7 ? "warn" : "") + kpi("Conformité préventif à ce jour", suiv.length ? pct((suiv.length - nRet) / suiv.length) : "–", "acc") +
      kpi("Réalisation à temps (période)", PB.taux === null ? "–" : pct(PB.taux), PB.taux !== null && PB.taux < .9 ? "warn" : "") + kpi("Huile / 100 h de marche", PD.r === null ? "–" : nb(Math.round(PD.r * 10) / 10) + " L", "txt") + "</div>";
    if (nRet || n7) h += '<div class="banner crit">🛢 ' + (nRet ? "<b>" + nRet + "</b> vidange(s) en retard" : "") + (nRet && n7 ? " · " : "") + (n7 ? "<b>" + n7 + "</b> à faire dans les 7 jours" : "") + ' — <a href="#" data-act="ge-sec-open" data-id="plan">voir le planning</a></div>';
    /* code engin */
    h += '<div class="panel"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><h3 style="margin:0">Recherche par code engin</h3><span class="grow"></span><input id="ge-code" list="dl-ge-codes" value="' + esc(S.f.geCode || "") + '" placeholder="Code engin puis Entrée" autocomplete="off" style="width:auto;min-width:240px"><datalist id="dl-ge-codes">' +
      [...new Set(GEN().map(r => r.code))].sort().map(c => '<option value="' + esc(c) + '">' + esc((GEN().find(r => r.code === c) || {}).designation || "") + "</option>").join("") + '</datalist><button class="btn primary small" data-act="ge-code">Rechercher</button>' + (S.f.geCode ? '<button class="btn small" data-act="ge-code-x">Fermer la fiche</button>' : "") + "</div>" + (S.f.geCode ? geFiche(S.f.geCode, ml) : "") + "</div>";
    /* familles */
    const fams = [...new Set(rows.map(r => r.famille || "Autre"))].map(f => { const R = rows.filter(r => (r.famille || "Autre") === f), cs = new Set(R.map(r => r.code)); const a = geAgg(R, pans.filter(p => cs.has(p.code))); a.fam = f; a.n = cs.size; a.vid = V.list.filter(v => cs.has(v.code)).length; return a; }).sort((a, b) => b.n - a.n || a.fam.localeCompare(b.fam));
    /* recherche par famille */
    const famL = fams.map(a => a.fam).sort((a, b) => a.localeCompare(b)); if (S.f.geFam && !famL.includes(S.f.geFam)) S.f.geFam = "";
    h += '<div class="panel"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><h3 style="margin:0">Recherche par famille engin</h3><span class="grow"></span><select id="ge-fam" style="width:auto;min-width:260px"><option value="">– choisir une famille –</option>' +
      famL.map(f => "<option" + (f === S.f.geFam ? " selected" : "") + ">" + esc(f) + "</option>").join("") + "</select>" + (S.f.geFam ? '<button class="btn small" data-act="ge-fam-x">Fermer</button>' : "") + "</div>" + (S.f.geFam ? geFamille(S.f.geFam, ml, rows, pans, V) : "") + "</div>";
    if (ml.length > 1) h += '<div class="panel"><h3>Évolution mensuelle des taux</h3>' + geTrend(ml) + "</div>";
    /* sections détaillées : masquées par défaut, affichées par les boutons */
    const open = S.f.geOpen || (S.f.geOpen = {}), mvK = new Set(), mv = GE.mvt.filter(v => ml.includes(v.mois)).filter(v => { const k = v.code + "|" + v.date_sortie; if (mvK.has(k)) return false; mvK.add(k); return true; });
    const PTM = gePtMois(); if (open.cpt === undefined && PTM.list.length) open.cpt = true;
    const SEC = [
      ["cpt", "Compteurs du mois (pointage)", PTM.key ? moisTxt(PTM.key) + " · " + PTM.rows.length + " engins" : "aucun pointage", () => gePtMoisHtml(PTM)],
      ["prev", "Réalisation du préventif", PB.taux === null ? "à calculer" : pct(PB.taux), () => gePreventifHtml(PB, PL)],
      ["hh", "Huile par heure de marche", PD.r === null ? "à calculer" : nb(Math.round(PD.r * 10) / 10) + " L/100 h", () => geHuileHtml(PD)],
      ["fam", "Taux par famille d'engins", fams.length + " familles", () => geLegend() + table([{ h: "Famille", f: a => '<a href="#" data-act="ge-fam-go" data-id="' + esc(a.fam) + '"><b>' + esc(a.fam) + "</b></a>" }, { h: "Engins", n: 1, f: a => nb(a.n) }, { h: "Répartition des jours", f: a => geStack(a) },
        { h: "Disponibilité", n: 1, f: a => '<b class="' + (a.dispo !== null && a.dispo < .85 ? "reste" : "") + '">' + pct(a.dispo) + "</b>" }, { h: "Exploitation", n: 1, f: a => pct(a.expl) }, { h: "Panne", n: 1, f: a => a.panne ? '<span class="' + (a.panne > .1 ? "reste" : "") + '">' + pct(a.panne) + "</span>" : "0 %" }, { h: "Indispo. (A)", n: 1, f: a => { const t = geIndisp(a.P, a.n, jPer); return t ? '<span class="' + (t > .1 ? "reste" : "") + '">' + pct(t) + "</span>" : "0 %"; } }, { h: "Indispo. (B)", n: 1, f: a => { const t = a.base ? a.P / a.base : 0; return t ? '<span class="' + (t > .1 ? "reste" : "") + '">' + pct(t) + "</span>" : "0 %"; } },
        { h: "Heures / km", n: 1, f: a => (a.hm ? nb(Math.round(a.hm)) + " h" : "") + (a.hm && a.km ? "<br>" : "") + (a.km ? nb(Math.round(a.km)) + " km" : "") || "0" }, { h: "Pannes", n: 1, f: a => nb(a.np) }, { h: "MTBF", n: 1, f: a => geMtbf(a) === "–" ? '<span class="muted">–</span>' : geMtbf(a) }, { h: "MTTR (j)", n: 1, f: a => a.mttr === null ? '<span class="muted">–</span>' : nb(Math.round(a.mttr * 10) / 10) },
        { h: "Vidanges", n: 1, f: a => nb(a.vid) }], fams, { limit: 200 })],
      ["imm", "Engins les plus immobilisés", "jours de panne · top 10", () => { const topP = [...codes].map(c => { const R = rows.filter(r => r.code === c); return { c, v: R.reduce((t, r) => t + N(r.j_panne), 0), d: (R[0] || {}).designation }; }).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 10);
        return hBars(topP.map(x => ({ label: x.c, labelHtml: mono(x.c) + ' <span class="muted">' + esc(x.d || "") + "</span>", v: x.v })), { fmt: v => nb(v) + " j", empty: "Aucune panne sur la période." }); }],
      ["vfam", "Vidanges réalisées par famille", "", () => hBars(fams.filter(a => a.vid).map(a => ({ label: a.fam, labelHtml: esc(a.fam), v: a.vid })), { fmt: v => nb(v), empty: "Aucune vidange sur la période." })],
      ["vmois", "Vidanges réalisées par mois", "total " + nb(V.list.length), () => hBars(ml.map(m => { const p = GM().find(x => x.mois === m); return { label: m, labelHtml: esc(moisTxt(m)), v: V.list.filter(v => inPeriod(v.date, p.debut, p.fin)).length }; }), { fmt: v => nb(v), empty: "Aucune vidange." })],
      ["vlist", "Liste des vidanges réalisées", nb(V.list.length), () => table([{ h: "Date", f: v => fD(v.date) }, { h: "Code", f: v => mono(v.code) }, { h: "Engin", f: v => esc((GEN().find(r => r.code === v.code) || {}).designation || "") },
        { h: "Compteur", n: 1, f: v => v.cpt ? nb(v.cpt) : '<span class="muted">–</span>' }, { h: "Source", f: v => esc(v.src) + (v.huile ? ' <span class="muted">' + esc(v.huile) + "</span>" : "") }], V.list, { empty: "Aucune vidange sur la période.", limit: 500 })],
      ["pan", "Pannes déclarées", pans.length + " panne(s) · " + nb(pans.filter(p => p.en_cours).length) + " en cours", () => table([{ h: "Code", f: p => mono(p.code) }, { h: "Engin", f: p => esc((GEN().find(r => r.code === p.code) || {}).designation || "") },
        { h: "Début", f: p => fD(p.debut) }, { h: "Fin", f: p => p.en_cours ? '<span class="pill p-crit">en cours</span>' : fD(p.fin) }, { h: "Durée", n: 1, f: p => p.duree === null ? "–" : nb(p.duree) + " j" }, { h: "Motif de la panne", f: p => esc(p.description) }, { h: "N° DA", f: p => mono(p.num_da) }],
        pans.slice().sort((a, b) => (b.en_cours - a.en_cours) || N(b.duree) - N(a.duree)), { empty: "Aucune panne déclarée.", limit: 300 })],
      ["mvt", "Mouvements des engins", mv.length + " transfert(s)", () => table([{ h: "Code", f: v => mono(v.code) }, { h: "Engin", f: v => esc(v.description) }, { h: "Entrée", f: v => fD(v.date_entree) }, { h: "Sortie", f: v => fD(v.date_sortie) }, { h: "Destination", f: v => esc(v.destination) }], mv, { empty: "Aucun mouvement sur la période." })]];
    const nOpen = SEC.filter(x => open[x[0]]).length;
    h += '<div class="panel gsecbar"><span class="muted" style="font-size:12px;text-transform:uppercase;letter-spacing:.05em;margin-right:4px">Afficher :</span>' + SEC.map(([k, t, sm]) => '<button type="button" class="btn small' + (open[k] ? " primary" : "") + '" data-act="ge-sec" data-id="' + k + '" aria-pressed="' + !!open[k] + '">' + (open[k] ? "▾ " : "▸ ") + esc(t) + (sm ? ' <span class="gsec-n">' + esc(sm.split(" · ")[0]) + "</span>" : "") + "</button>").join("") +
      '<span class="grow"></span><button type="button" class="btn small" data-act="ge-sec-all" data-id="' + (nOpen === SEC.length ? "0" : "1") + '">' + (nOpen === SEC.length ? "Tout masquer" : "Tout afficher") + "</button></div>";
    for (const [k, t, sm, fn] of SEC) if (open[k]) h += '<div class="panel" id="ge-sec-' + k + '"><div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0">' + esc(t) + (sm ? " <small>" + esc(sm) + "</small>" : "") + '</h3><span class="grow"></span><button type="button" class="btn small" data-act="ge-sec" data-id="' + k + '">Masquer</button></div><div style="margin-top:10px">' + fn() + "</div></div>";
    return h + '<p class="hint">Base des taux = jours de marche + arrêt facturé + arrêt non facturé + panne (jours de transfert exclus). Disponibilité = (base − panne) ÷ base ; Exploitation = marche ÷ base ; Panne = panne ÷ base. MTBF = heures de marche ÷ nombre de pannes déclarées (en km pour les véhicules : compteur en km, ou plus de 744 unités dans le mois) ; MTTR = jours de panne ÷ nombre de pannes. Vidanges = consommations « Vidange » de Gestion huiles + date de vidange du reporting, sans doublon.</p>'; } };
/* ---------- A. planning des vidanges : date prévue de la prochaine vidange de chaque engin ---------- */
const GE_TOL = 0.10;   /* tolérance de dépassement admise : 10 % de l'intervalle de vidange */
function gePlanning() {
  const out = [], last = new Map(); for (const r of GE.eng) { const o = last.get(r.code); if (!o || r.mois > o.mois) last.set(r.code, r); }
  for (const r of last.values()) {
    if (r.date_sortie) continue; if (S.inv.size && !S.inv.has(r.code)) continue; if (GP_SANS.some(f => gpK(f) === gpK(r.famille))) continue;   /* familles sans vidange */   /* uniquement les engins de l'Inventaire (présents sur le projet) */ const per = GE.mois.find(x => x.mois === r.mois) || {}, prochVal = N(r.proch_vidange) || N(r.vidange_prog);
    /* compteur le plus récent : reporting (fin de mois) ou compteur saisi dans Suivi huiles après le reporting */
    /* un compteur nettement plus bas saisi dans Suivi huiles = changement de compteur après le reporting */
    let cpt = r.cpt_fin, dRef = per.fin, chgH = null, cptSrc = "Reporting " + moisTxt(r.mois);
    const lect = [...S.hCon.values()].filter(c => c.engin === r.code && N(c.compteur) > 0 && c.date > (per.fin || "")).map(c => ({ date: c.date, compteur: c.compteur, id: c.id, src: "Suivi huiles" }))
      .concat(GE.pt.filter(t => t.code === r.code && N(t.compteur) > 0 && t.date > (per.fin || "")).map(t => ({ date: t.date, compteur: t.compteur, id: 1e9 + t.id, src: "Pointage" })));
    for (const c of lect.sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.id - b.id)) {
      const v = N(c.compteur); if (cpt !== null && v < N(cpt) && (v < N(cpt) * 0.5 || N(cpt) - v > 200)) { chgH = { date: c.date, avant: N(cpt), apres: v, src: c.src }; cpt = v; dRef = c.date; cptSrc = c.src; }
      else if (cpt === null || v >= N(cpt)) { cpt = v; dRef = c.date; cptSrc = c.src; } }
    /* rythme = moyenne des 3 derniers mois pointés (heures ou km par jour calendaire) */
    const hist = GE.eng.filter(x => x.code === r.code).sort((a, b) => b.mois.localeCompare(a.mois)).slice(0, 3);
    let hs = 0, js = 0; for (const x of hist) { const pp = GE.mois.find(y => y.mois === x.mois); if (!pp) continue; hs += N(x.hm); js += Math.round((Date.parse(pp.fin) - Date.parse(pp.debut)) / 864e5) + 1; }
    let rate = js ? hs / js : 0, rateSrc = "3 derniers mois"; const km = geKm(r);
    const chg = chgH || GE.eng.filter(x => x.code === r.code && x.cpt_changes && x.cpt_changes.length).flatMap(x => x.cpt_changes).sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
    /* compteur changé : rythme calculé uniquement sur le nouveau compteur (depuis le changement), dès qu'il couvre au moins 3 jours */
    if (chg && chg.date && dRef && cpt !== null) { const jN = Math.round((Date.parse(dRef) - Date.parse(chg.date)) / 864e5);
      if (jN >= 3 && N(cpt) >= N(chg.apres)) { rate = (N(cpt) - N(chg.apres)) / jN; rateSrc = "nouveau compteur, " + jN + " j"; } else rateSrc = "3 derniers mois (nouveau compteur trop récent)"; }
    const o = { chg, rateSrc, cptSrc, code: r.code, des: r.designation, fam: r.famille, km, cpt: cpt === null ? null : N(cpt), dRef, proch: prochVal || null, der: N(r.der_vidange) || null, dDer: r.date_vidange, rate, mois: r.mois };
    /* vidange saisie dans Suivi huiles après le reporting : nouvelle prochaine vidange = compteur de cette vidange + 500 h / 10 000 km */
    const interval = N(r.proch_vidange) && N(r.der_vidange) && N(r.proch_vidange) > N(r.der_vidange) ? N(r.proch_vidange) - N(r.der_vidange) : null;
    const vh = [...S.hCon.values()].filter(c => c.engin === r.code && c.entretien === "Vidange" && c.date > (per.fin || "")).sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
    if (vh) { const cv = N(vh.compteur) > 0 ? N(vh.compteur) : (o.cpt !== null ? Math.round(N(r.cpt_fin) + rate * Math.max(0, (Date.parse(vh.date) - Date.parse(per.fin)) / 864e5)) : null);
      o.dDer = vh.date; o.der = cv; o.src = "Suivi huiles" + (N(vh.compteur) > 0 ? "" : " (compteur estimé)");
      /* vidange faite (Suivi huiles) : prochaine = compteur de la vidange + 500 h (engins à heures) ou + 10 000 km (véhicules) */
      if (cv !== null) o.proch = cv + GE_INTV(km); }
    else if (r.date_vidange) o.src = "Reporting";
    o.intv = vh ? GE_INTV(km) : interval;
    /* « Vidange à » modifiée à la main dans Planning vidanges : valable tant qu'aucun reporting ni vidange plus récents n'est arrivé */
    { const m = (S.params.ge_proch || {})[r.code]; if (m && N(m.v) > 0 && m.date >= (per.fin || "") && m.date >= (o.dDer || "")) { o.manu = { v: N(m.v), date: m.date, calc: o.proch }; o.proch = N(m.v); } }
    if (!o.proch || o.cpt === null) { o.etat = "inconnu"; out.push(o); continue; }
    o.reste = o.proch - o.cpt; o.jours = o.reste <= 0 ? 0 : (rate > 0 ? Math.ceil(o.reste / rate) : null);
    o.date = o.jours === null ? null : new Date(Date.parse(dRef) + o.jours * 864e5).toISOString().slice(0, 10);
    const jAuj = o.date ? Math.round((Date.parse(o.date) - Date.parse(today())) / 864e5) : null; o.jAuj = jAuj;
    o.etat = o.reste <= 0 || (jAuj !== null && jAuj < 0) ? "retard" : (jAuj !== null && jAuj <= 7 ? "j7" : (jAuj !== null && jAuj <= 30 ? "j30" : (rate > 0 ? "plus" : "arret")));
    out.push(o); }
  return out; }
/* =====================================================================
   LEVAGE ET MANUTENTION : localisation des grues sur le plan du stade (administrateur)
   ===================================================================== */
const GR = { loaded: false, loading: null, list: [], hist: [], planUrl: null, planPath: null };
const GR_W = 1000, GR_H = 700;
function grLoad(force) { if (GR.loaded && !force) return Promise.resolve(); if (GR.loading) return GR.loading;
  return GR.loading = Promise.all([fetchAll("grues", "code"), fetchAll("grues_hist", "id")]).then(async ([l, h]) => { GR.list = l; GR.hist = h;
    const p = S.params.plan_stade_path || null; if (p && p !== GR.planPath) { try { const { data, error } = await sb.storage.from("plans").download(p); if (error) throw error; if (GR.planUrl) URL.revokeObjectURL(GR.planUrl); GR.planUrl = URL.createObjectURL(data); GR.planPath = p; } catch (e) { GR.planUrl = null; toast("Plan du stade : " + errMsg(e)); } }
    if (!p) { GR.planUrl = null; GR.planPath = null; }
    GR.loaded = true; GR.loading = null; if (S.view === "grues") render(); }).catch(err => { GR.loading = null; GR.loaded = true; toast("Grues : " + errMsg(err)); }); }
const grCoul = g => /xcmg/i.test(g.marque || "") ? { f: "#f2c200", s: "#7a5d00" } : /zoomlion/i.test(g.marque || "") ? { f: "#2fa84f", s: "#14562a" } : { f: "#8a94a6", s: "#3c4452" };
const grPneu = g => /pneu/i.test(g.engin || "");
/* croquis approximatif d'une grue (chenilles ou pneus), couleur selon la marque */
function grCroquis(g, x, y, sc, sel) { const c = grCoul(g), sw = 1.4;
  let s = '<g class="gr-ico" data-gr="' + esc(g.code) + '" transform="translate(' + x + "," + y + ") scale(" + sc + ')" style="cursor:pointer">';
  s += '<ellipse cx="0" cy="3" rx="34" ry="5" fill="#000" opacity=".18"/>';
  if (grPneu(g)) {
    s += '<rect x="-30" y="-12" width="56" height="10" rx="2" fill="' + c.f + '" stroke="' + c.s + '" stroke-width="' + sw + '"/>';
    for (const wx of [-22, -12, 4, 14]) s += '<circle cx="' + wx + '" cy="0" r="4.2" fill="#222" stroke="#555" stroke-width="1"/>';
    s += '<rect x="18" y="-21" width="10" height="9" rx="1.5" fill="' + c.f + '" stroke="' + c.s + '" stroke-width="' + sw + '"/><rect x="20" y="-19" width="6" height="4" fill="#cfe8ff"/>';
    s += '<rect x="-18" y="-20" width="16" height="8" rx="1.5" fill="' + c.f + '" stroke="' + c.s + '" stroke-width="' + sw + '"/>';
    s += '<line x1="-12" y1="-16" x2="30" y2="-70" stroke="' + c.s + '" stroke-width="7" stroke-linecap="round"/><line x1="-12" y1="-16" x2="30" y2="-70" stroke="' + c.f + '" stroke-width="4.6" stroke-linecap="round"/>';
    s += '<line x1="30" y1="-70" x2="30" y2="-38" stroke="#333" stroke-width="1"/><path d="M27 -38 h6 l-3 5 z" fill="#333"/>';
  } else {
    s += '<rect x="-30" y="-6" width="60" height="9" rx="4.5" fill="#333" stroke="#111" stroke-width="1"/>';
    for (let i = -24; i <= 24; i += 6) s += '<line x1="' + i + '" y1="-5" x2="' + i + '" y2="2" stroke="#666" stroke-width="1"/>';
    s += '<rect x="-20" y="-18" width="34" height="12" rx="2" fill="' + c.f + '" stroke="' + c.s + '" stroke-width="' + sw + '"/>';
    s += '<rect x="6" y="-26" width="10" height="9" rx="1.5" fill="' + c.f + '" stroke="' + c.s + '" stroke-width="' + sw + '"/><rect x="8" y="-24" width="6" height="4" fill="#cfe8ff"/>';
    const bx2 = 26, by2 = -82;   /* flèche en treillis */
    s += '<g stroke="' + c.s + '" stroke-width="1.1" fill="none"><line x1="-10" y1="-18" x2="' + bx2 + '" y2="' + by2 + '"/><line x1="-4" y1="-18" x2="' + (bx2 + 5) + '" y2="' + (by2 + 2) + '"/>';
    for (let t = 0.1; t < 1; t += 0.12) { const ax = -10 + (bx2 + 10) * t, ay = -18 + (by2 + 18) * t, b = -4 + (bx2 + 9) * (t + 0.06), bb = -18 + (by2 + 20) * (t + 0.06); s += '<line x1="' + ax.toFixed(1) + '" y1="' + ay.toFixed(1) + '" x2="' + b.toFixed(1) + '" y2="' + bb.toFixed(1) + '"/>'; }
    s += "</g>";
    s += '<line x1="-10" y1="-18" x2="' + bx2 + '" y2="' + by2 + '" stroke="' + c.f + '" stroke-width="2.4"/><line x1="-4" y1="-18" x2="' + (bx2 + 5) + '" y2="' + (by2 + 2) + '" stroke="' + c.f + '" stroke-width="2.4"/>';
    if (g.volet && !/^-+$/.test(String(g.volet).trim())) s += '<line x1="' + (bx2 + 2) + '" y1="' + by2 + '" x2="' + (bx2 + 26) + '" y2="' + (by2 + 10) + '" stroke="' + c.f + '" stroke-width="2.2"/><line x1="' + (bx2 + 2) + '" y1="' + by2 + '" x2="' + (bx2 + 26) + '" y2="' + (by2 + 10) + '" stroke="' + c.s + '" stroke-width=".8"/>';
    const hx = g.volet && !/^-+$/.test(String(g.volet).trim()) ? bx2 + 26 : bx2 + 2, hy = g.volet ? by2 + 10 : by2;
    s += '<line x1="' + hx + '" y1="' + hy + '" x2="' + hx + '" y2="' + (hy + 30) + '" stroke="#333" stroke-width="1"/><path d="M' + (hx - 3) + " " + (hy + 30) + " h6 l-3 5 z" + '" fill="#333"/>';
  }
  const w = 12 + String(g.code).length * 7.2;
  s += '<rect x="' + (-w / 2) + '" y="9" width="' + w + '" height="15" rx="4" fill="' + (sel ? "#d93025" : "#fff") + '" stroke="' + c.s + '" stroke-width="1.2"/><text x="0" y="20.5" text-anchor="middle" font-size="11" font-weight="700" font-family="system-ui,sans-serif" fill="' + (sel ? "#fff" : "#111") + '">' + esc(g.code) + "</text>";
  return s + "<title>" + esc(g.code + " · " + (g.engin || "") + " " + (g.categorie || "") + " · " + (g.marque || "") + " " + (g.type || "") + " · " + (g.zone || "")) + "</title></g>"; }
/* zones du chantier (cotes « ZONE 1 » à « ZONE 12 » du plan PLAN_GENERAL.dwg), en coordonnées du plan importé (cadrage 870 m × 609 m) */
const GR_Z = {"1":{"p":[[279.2,149.0],[273.6,155.5],[268.3,162.1],[263.1,168.9],[258.2,175.9],[253.5,182.9],[248.9,190.1],[244.6,197.5],[240.5,205.0],[236.7,212.5],[233.1,220.2],[229.7,228.1],[226.5,236.0],[223.6,243.9],[220.9,252.0],[218.4,260.2],[216.2,268.4],[214.2,276.7],[212.5,285.0],[211.0,293.4],[209.8,301.8],[208.9,310.3],[208.1,318.8],[207.7,327.3],[207.5,335.8],[295.6,345.8],[354.3,224.2]],"a":[[279.2,149.0],[273.6,155.5],[268.3,162.1],[263.1,168.9],[258.2,175.9],[253.5,182.9],[248.9,190.1],[244.6,197.5],[240.5,205.0],[236.7,212.5],[233.1,220.2],[229.7,228.1],[226.5,236.0],[223.6,243.9],[220.9,252.0],[218.4,260.2],[216.2,268.4],[214.2,276.7],[212.5,285.0],[211.0,293.4],[209.8,301.8],[208.9,310.3],[208.1,318.8],[207.7,327.3],[207.5,335.8]],"l":[[354.3,224.2,279.2,149.0],[295.6,345.8,207.5,335.8]],"t":[217.1,256.7]},"2":{"p":[[471.7,61.2],[462.9,61.5],[454.1,62.0],[445.3,62.9],[436.5,64.0],[427.8,65.4],[419.2,67.2],[410.6,69.2],[402.0,71.5],[393.6,74.1],[385.2,77.0],[377.0,80.2],[368.9,83.7],[360.9,87.4],[353.0,91.4],[345.3,95.7],[337.7,100.2],[330.2,105.0],[323.0,110.0],[315.9,115.3],[309.0,120.8],[302.3,126.5],[295.8,132.5],[289.4,138.7],[283.4,145.1],[357.0,221.6],[480.9,165.2]],"a":[[471.7,61.2],[462.9,61.5],[454.1,62.0],[445.3,62.9],[436.5,64.0],[427.8,65.4],[419.2,67.2],[410.6,69.2],[402.0,71.5],[393.6,74.1],[385.2,77.0],[377.0,80.2],[368.9,83.7],[360.9,87.4],[353.0,91.4],[345.3,95.7],[337.7,100.2],[330.2,105.0],[323.0,110.0],[315.9,115.3],[309.0,120.8],[302.3,126.5],[295.8,132.5],[289.4,138.7],[283.4,145.1]],"l":[[480.9,165.2,471.7,61.2],[357.0,221.6,283.4,145.1]],"t":[331.4,101.6]},"3":{"p":[[477.3,164.4],[477.5,62.6],[521.1,62.6],[521.0,164.4]],"a":[[477.5,62.6],[521.1,62.6]],"l":[[477.3,164.4,477.5,62.6],[521.0,164.4,521.1,62.6]],"t":[499.3,60.4]},"4":{"p":[[714.3,145.9],[708.3,139.6],[702.0,133.4],[695.5,127.5],[688.8,121.7],[682.0,116.3],[674.9,111.0],[667.7,106.0],[660.3,101.2],[652.8,96.7],[645.1,92.5],[637.2,88.5],[629.2,84.8],[621.2,81.4],[612.9,78.2],[604.6,75.3],[596.2,72.7],[587.8,70.4],[579.2,68.4],[570.6,66.7],[561.9,65.2],[553.2,64.1],[544.4,63.2],[535.7,62.7],[526.9,62.5],[517.5,165.2],[641.0,221.8]],"a":[[714.3,145.9],[708.3,139.6],[702.0,133.4],[695.5,127.5],[688.8,121.7],[682.0,116.3],[674.9,111.0],[667.7,106.0],[660.3,101.2],[652.8,96.7],[645.1,92.5],[637.2,88.5],[629.2,84.8],[621.2,81.4],[612.9,78.2],[604.6,75.3],[596.2,72.7],[587.8,70.4],[579.2,68.4],[570.6,66.7],[561.9,65.2],[553.2,64.1],[544.4,63.2],[535.7,62.7],[526.9,62.5]],"l":[[641.0,221.8,714.3,145.9],[517.5,165.2,526.9,62.5]],"t":[667.6,103.3]},"5":{"p":[[788.8,335.8],[788.6,327.3],[788.1,318.9],[787.4,310.5],[786.5,302.1],[785.3,293.8],[783.8,285.4],[782.1,277.2],[780.1,269.0],[778.0,260.8],[775.5,252.7],[772.8,244.7],[769.9,236.8],[766.8,229.0],[763.4,221.2],[759.8,213.6],[756.0,206.1],[751.9,198.7],[747.7,191.4],[743.2,184.2],[738.5,177.2],[733.6,170.3],[728.5,163.6],[723.2,157.0],[717.7,150.6],[643.7,224.5],[702.1,345.7]],"a":[[788.8,335.8],[788.6,327.3],[788.1,318.9],[787.4,310.5],[786.5,302.1],[785.3,293.8],[783.8,285.4],[782.1,277.2],[780.1,269.0],[778.0,260.8],[775.5,252.7],[772.8,244.7],[769.9,236.8],[766.8,229.0],[763.4,221.2],[759.8,213.6],[756.0,206.1],[751.9,198.7],[747.7,191.4],[743.2,184.2],[738.5,177.2],[733.6,170.3],[728.5,163.6],[723.2,157.0],[717.7,150.6]],"l":[[702.1,345.7,788.8,335.8],[643.7,224.5,717.7,150.6]],"t":[755.3,200.2]},"6":{"p":[[703.4,397.2],[789.6,397.3],[789.6,341.5],[703.4,341.4]],"a":[[789.6,397.3],[789.6,341.5]],"l":[[703.4,397.2,789.6,397.3],[703.4,341.4,789.6,341.5]],"t":[791.8,363.8]},"7":{"p":[[718.7,589.1],[724.2,582.6],[729.5,576.0],[734.6,569.3],[739.5,562.4],[744.3,555.3],[748.8,548.1],[753.0,540.8],[757.1,533.4],[760.9,525.8],[764.6,518.2],[768.0,510.4],[771.1,502.5],[774.0,494.5],[776.7,486.5],[779.2,478.4],[781.4,470.2],[783.3,461.9],[785.0,453.6],[786.5,445.3],[787.7,436.9],[788.7,428.5],[789.4,420.0],[789.8,411.5],[790.1,403.1],[702.1,392.8],[643.4,513.7]],"a":[[718.7,589.1],[724.2,582.6],[729.5,576.0],[734.6,569.3],[739.5,562.4],[744.3,555.3],[748.8,548.1],[753.0,540.8],[757.1,533.4],[760.9,525.8],[764.6,518.2],[768.0,510.4],[771.1,502.5],[774.0,494.5],[776.7,486.5],[779.2,478.4],[781.4,470.2],[783.3,461.9],[785.0,453.6],[786.5,445.3],[787.7,436.9],[788.7,428.5],[789.4,420.0],[789.8,411.5],[790.1,403.1]],"l":[[643.4,513.7,718.7,589.1],[702.1,392.8,790.1,403.1]],"t":[754.9,532.8]},"8":{"p":[[526.9,677.2],[535.7,676.9],[544.5,676.4],[553.3,675.6],[562.0,674.4],[570.7,673.0],[579.4,671.2],[588.0,669.2],[596.5,666.9],[604.9,664.3],[613.2,661.4],[621.5,658.2],[629.6,654.8],[637.6,651.0],[645.4,647.1],[653.1,642.8],[660.7,638.3],[668.1,633.5],[675.4,628.5],[682.5,623.2],[689.4,617.7],[696.1,612.0],[702.6,606.0],[708.9,599.8],[714.9,593.5],[640.7,516.4],[517.4,572.7]],"a":[[526.9,677.2],[535.7,676.9],[544.5,676.4],[553.3,675.6],[562.0,674.4],[570.7,673.0],[579.4,671.2],[588.0,669.2],[596.5,666.9],[604.9,664.3],[613.2,661.4],[621.5,658.2],[629.6,654.8],[637.6,651.0],[645.4,647.1],[653.1,642.8],[660.7,638.3],[668.1,633.5],[675.4,628.5],[682.5,623.2],[689.4,617.7],[696.1,612.0],[702.6,606.0],[708.9,599.8],[714.9,593.5]],"l":[[517.4,572.7,526.9,677.2],[640.7,516.4,714.9,593.5]],"t":[663.3,634.1]},"9":{"p":[[477.3,573.6],[477.5,677.3],[521.1,677.3],[521.0,573.6]],"a":[[477.5,677.3],[521.1,677.3]],"l":[[477.3,573.6,477.5,677.3],[521.0,573.6,521.1,677.3]],"t":[499.3,675.1]},"10":{"p":[[283.2,593.9],[289.3,600.3],[295.7,606.5],[302.2,612.4],[308.9,618.2],[315.8,623.7],[322.9,629.0],[330.2,634.0],[337.6,638.8],[345.2,643.3],[352.9,647.6],[360.8,651.6],[368.8,655.3],[377.0,658.8],[385.2,662.0],[393.6,664.9],[402.0,667.5],[410.5,669.8],[419.1,671.8],[427.8,673.6],[436.5,675.0],[445.3,676.2],[454.1,677.0],[462.9,677.5],[471.7,677.8],[481.0,572.8],[357.3,516.7]],"a":[[283.2,593.9],[289.3,600.3],[295.7,606.5],[302.2,612.4],[308.9,618.2],[315.8,623.7],[322.9,629.0],[330.2,634.0],[337.6,638.8],[345.2,643.3],[352.9,647.6],[360.8,651.6],[368.8,655.3],[377.0,658.8],[385.2,662.0],[393.6,664.9],[402.0,667.5],[410.5,669.8],[419.1,671.8],[427.8,673.6],[436.5,675.0],[445.3,676.2],[454.1,677.0],[462.9,677.5],[471.7,677.8]],"l":[[357.3,516.7,283.2,593.9],[481.0,572.8,471.7,677.8]],"t":[383.3,658.9]},"11":{"p":[[207.7,403.1],[207.9,411.6],[208.3,420.1],[209.0,428.6],[210.0,437.0],[211.2,445.4],[212.7,453.8],[214.4,462.1],[216.4,470.4],[218.6,478.6],[221.0,486.8],[223.7,494.9],[226.7,502.8],[229.8,510.7],[233.2,518.5],[236.9,526.2],[240.7,533.8],[244.8,541.3],[249.1,548.6],[253.6,555.8],[258.3,562.9],[263.3,569.8],[268.4,576.6],[273.8,583.2],[279.3,589.7],[354.6,514.0],[295.6,392.8]],"a":[[207.7,403.1],[207.9,411.6],[208.3,420.1],[209.0,428.6],[210.0,437.0],[211.2,445.4],[212.7,453.8],[214.4,462.1],[216.4,470.4],[218.6,478.6],[221.0,486.8],[223.7,494.9],[226.7,502.8],[229.8,510.7],[233.2,518.5],[236.9,526.2],[240.7,533.8],[244.8,541.3],[249.1,548.6],[253.6,555.8],[258.3,562.9],[263.3,569.8],[268.4,576.6],[273.8,583.2],[279.3,589.7]],"l":[[295.6,392.8,207.7,403.1],[354.6,514.0,279.3,589.7]],"t":[237.5,522.4]},"12":{"p":[[294.3,341.4],[207.3,341.5],[207.3,397.3],[294.3,397.2]],"a":[[207.3,341.5],[207.3,397.3]],"l":[[294.3,341.4,207.3,341.5],[294.3,397.2,207.3,397.3]],"t":[209.5,368.7]}};
/* poutres CR01 à CR33 du plan : angle (°) autour du centre du stade ; la grue est placée à l'extérieur, face à la poutre */
const GR_CR = {1:84.5,2:69.2,3:58.8,4:50.8,5:39.3,6:29.5,7:18.9,8:11.0,9:357.8,10:348.8,11:338.0,12:330.2,13:320.3,14:310.3,15:298.9,16:290.6,17:279.0,18:259.0,19:249.0,20:240.6,21:228.2,22:220.6,23:210.6,24:200.3,25:190.7,26:169.9,27:161.1,28:151.1,29:139.8,30:132.0,31:122.0,32:112.6,33:97.0}, GR_C = [498.9, 369], GR_RV = 247;
const grPoutreN = v => { const m = String(v || "").trim().match(/^c\s*r?\s*0*(\d{1,2})$/i) || String(v || "").trim().match(/^0*(\d{1,2})$/); return m && GR_CR[+m[1]] !== undefined ? +m[1] : null; };
const grPoutreTxt = n => "C" + n;
const grPoutrePos = (n, rv) => { const a = GR_CR[n] * Math.PI / 180, r = rv || GR_RV; return { x: Math.round((GR_C[0] + r * Math.cos(a)) * 10) / 10, y: Math.round((GR_C[1] - r * Math.sin(a)) * 10) / 10 }; };
/* zone d'une position : secteur dont l'arc couvre l'angle (vu du centre) */
function grZoneAt(x, y) { const ang = q => (Math.atan2(GR_C[1] - q[1], q[0] - GR_C[0]) * 180 / Math.PI + 360) % 360, a = ang([x, y]);
  for (const [n, z] of Object.entries(GR_Z)) { let a1 = ang(z.a[0]), a2 = ang(z.a[z.a.length - 1]); let lo = Math.min(a1, a2), hi = Math.max(a1, a2); if (hi - lo > 180) { if (a >= hi || a <= lo) return +n; } else if (a >= lo && a <= hi) return +n; }
  return null; }
function grZonesSvg() { if (!GR.planUrl || S.f.grZ !== true) return "";   /* zones déjà dessinées sur le plan : surcouche seulement sur demande */
  let s = '<g pointer-events="none">';
  for (const [n, z] of Object.entries(GR_Z)) { s += '<polygon points="' + z.p.map(q => q.join(",")).join(" ") + '" fill="#e8590c" opacity=".12"/>';
    s += '<polyline points="' + z.a.map(q => q.join(",")).join(" ") + '" fill="none" stroke="#e8590c" stroke-width="2.6"/>';
    for (const [x1, y1, x2, y2] of z.l) s += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="#e8590c" stroke-width="1.6" stroke-dasharray="7 5" opacity=".85"/>';
    s += '<g transform="translate(' + z.t[0] + "," + z.t[1] + ')"><rect x="-30" y="-10" width="60" height="20" rx="10" fill="#e8590c" opacity=".92"/><text x="0" y="4.5" text-anchor="middle" font-size="12" font-weight="800" font-family="system-ui,sans-serif" fill="#fff">ZONE ' + n + "</text></g>"; }
  return s + "</g>"; }
/* fond : plan importé, sinon schéma du stade */
function grFond() {
  if (GR.planUrl) return '<image href="' + GR.planUrl + '" x="0" y="0" width="' + GR_W + '" height="' + GR_H + '" preserveAspectRatio="xMidYMid meet"/>';
  return '<rect x="0" y="0" width="' + GR_W + '" height="' + GR_H + '" fill="#e9ece4"/>' +
    '<ellipse cx="500" cy="350" rx="340" ry="245" fill="#b9bec6" stroke="#6b7380" stroke-width="3"/><ellipse cx="500" cy="350" rx="300" ry="208" fill="#cfd4da" stroke="#8a929e" stroke-width="1.5"/>' +
    '<ellipse cx="500" cy="350" rx="250" ry="168" fill="#9aa2ad" opacity=".35"/><rect x="345" y="248" width="310" height="204" rx="6" fill="#4f9d52" stroke="#fff" stroke-width="2"/>' +
    '<line x1="500" y1="248" x2="500" y2="452" stroke="#fff" stroke-width="1.6"/><circle cx="500" cy="350" r="26" fill="none" stroke="#fff" stroke-width="1.6"/><rect x="345" y="305" width="34" height="90" fill="none" stroke="#fff" stroke-width="1.4"/><rect x="621" y="305" width="34" height="90" fill="none" stroke="#fff" stroke-width="1.4"/>' +
    '<text x="500" y="40" text-anchor="middle" font-size="15" font-family="system-ui,sans-serif" fill="#555">Schéma du stade (importez le plan réel avec « Plan du stade »)</text>'; }
function grSvg(o) { o = o || {}; const vb = o.vb || [0, 0, GR_W, GR_H];
  return '<svg id="' + (o.id || "gr-svg") + '" viewBox="' + vb.join(" ") + '" preserveAspectRatio="xMidYMid meet" style="width:100%;height:' + (o.h || "68vh") + ';display:block;background:#f4f5f2;border-radius:8px;touch-action:none;user-select:none' + (o.pick ? ";cursor:crosshair" : ";cursor:grab") + '">' + grFond() + grZonesSvg() +
    (o.list || GR.list).filter(g => g.x !== null && g.y !== null).map(g => grCroquis(g, N(g.x), N(g.y), o.sc || 1.15, g.code === o.sel)).join("") + (o.extra || "") + "</svg>"; }
const grSvgPt = (svg, ev) => { const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; const q = p.matrixTransform(svg.getScreenCTM().inverse()); return { x: Math.round(Math.max(0, Math.min(GR_W, q.x))), y: Math.round(Math.max(0, Math.min(GR_H, q.y))) }; };
/* zoom (molette, boutons) et déplacement (glisser) du plan principal */
const grVB = () => S.f.grVB || [0, 0, GR_W, GR_H];
function grZoom(f, cx, cy) { let [x, y, w, h] = grVB(); const nw = Math.min(GR_W, Math.max(GR_W / 25, w * f)), nh = nw * GR_H / GR_W; cx = cx ?? x + w / 2; cy = cy ?? y + h / 2;
  x = cx - (cx - x) * nw / w; y = cy - (cy - y) * nh / h; S.f.grVB = grClamp([x, y, nw, nh]); const s = $("#gr-svg"); if (s) s.setAttribute("viewBox", S.f.grVB.join(" ")); }
const grClamp = ([x, y, w, h]) => [Math.max(0, Math.min(GR_W - w, x)), Math.max(0, Math.min(GR_H - h, y)), w, h];
(() => { let drag = null;
  document.addEventListener("wheel", e => { const s = e.target.closest && e.target.closest("#gr-svg"); if (!s) return; e.preventDefault(); const p = grSvgPt(s, e); grZoom(e.deltaY < 0 ? 0.85 : 1 / 0.85, p.x, p.y); }, { passive: false });
  document.addEventListener("pointerdown", e => { const s = e.target.closest && e.target.closest("#gr-svg"); if (!s || e.target.closest(".gr-ico")) return; drag = { s, x: e.clientX, y: e.clientY, vb: grVB().slice(), r: s.getBoundingClientRect() }; s.style.cursor = "grabbing"; });
  document.addEventListener("pointermove", e => { if (!drag) return; const [x, y, w, h] = drag.vb, k = Math.max(w / drag.r.width, h / drag.r.height); S.f.grVB = grClamp([x - (e.clientX - drag.x) * k, y - (e.clientY - drag.y) * k, w, h]); drag.s.setAttribute("viewBox", S.f.grVB.join(" ")); });
  document.addEventListener("pointerup", () => { if (drag) { drag.s.style.cursor = "grab"; drag = null; } });
  document.addEventListener("click", e => { const i = e.target.closest && e.target.closest("#gr-svg .gr-ico"); if (!i) return; S.f.grSel = S.f.grSel === i.dataset.gr ? null : i.dataset.gr; render(); });
})();
VIEWS.grues = { title: "Localisation des grues",
  tools() { return '<div class="tools"><span class="grow"></span><button class="btn" data-act="gr-plan">🗺 Plan du stade</button><button class="btn" data-act="gr-hist-xls">⬇ Historique Excel</button><button class="btn primary" data-act="gr-add">+ Ajouter une grue</button></div>'; },
  body() { if (!S.isAdmin) return '<div class="empty">Réservé aux administrateurs.</div>';
    if (!GR.loaded) { if (!GR.loading) grLoad(); return '<div class="empty">Chargement des grues…</div>'; }
    const L = GR.list, sel = S.f.grSel, nb2 = m => L.filter(g => new RegExp(m, "i").test(g.marque || "")).length;
    let h = '<div class="kpis">' + kpi("Grues suivies", nb(L.length), "acc") + kpi("Zoomlion", nb(nb2("zoomlion")), "txt") + kpi("XCMG", nb(nb2("xcmg")), "txt") + kpi("Déplacements enregistrés", nb(GR.hist.filter(x => x.action !== "INSTALLATION").length)) + "</div>";
    h += '<div class="grid2" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);align-items:start">';
    h += '<div class="panel" style="margin:0"><h3>Plan du stade <small>molette ou + / − pour zoomer · glisser pour déplacer · clic sur une grue pour la sélectionner</small></h3>' +
      '<div class="chips" style="margin-bottom:6px"><button type="button" class="btn small" data-act="gr-zoom" data-id="in">＋</button><button type="button" class="btn small" data-act="gr-zoom" data-id="out">－</button><button type="button" class="btn small" data-act="gr-zoom" data-id="reset">Vue entière</button>' + (GR.planUrl ? '<button type="button" class="btn small' + (S.f.grZ === true ? " primary" : "") + '" data-act="gr-zones" title="Surligner les limites des zones (utile si le plan importé ne les montre pas)">Surligner les zones</button>' : "") + '' +
      '<span class="muted" style="margin-left:10px;align-self:center"><span style="display:inline-block;width:12px;height:12px;background:#2fa84f;border-radius:3px;vertical-align:middle"></span> Zoomlion &nbsp; <span style="display:inline-block;width:12px;height:12px;background:#f2c200;border-radius:3px;vertical-align:middle"></span> XCMG</span></div>' +
      grSvg({ vb: grVB(), sel }) + "</div>";
    h += '<div class="panel" style="margin:0"><h3>Grues <small>' + L.length + "</small></h3>" + table([
      { h: "Code", f: g => '<a href="#" data-act="gr-sel" data-id="' + esc(g.code) + '">' + mono(g.code) + "</a>" + (g.code === sel ? ' <span class="pill p-crit">sélection</span>' : "") },
      { h: "Grue", f: g => '<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + grCoul(g).f + '"></span> <b>' + esc(g.categorie || "") + "</b> " + esc(/pneu/i.test(g.engin || "") ? "sur pneus" : /chenille/i.test(g.engin || "") ? "sur chenille" : (g.engin || "")) + '<br><span class="muted" style="font-size:11px">' + esc([g.marque, g.type].filter(Boolean).join(" ")) + "</span>" },
      { h: "Flèche / volet", f: g => esc(g.fleche || "–") + " / " + esc(g.volet || "–") },
      { h: "Zone actuelle", f: g => "<b>" + esc(g.zone || "–") + "</b>" + (g.poutre ? ' · <span class="pill p-acc">' + esc(g.poutre) + "</span>" : "") + (g.date_install ? '<br><span class="muted" style="font-size:11px">depuis le ' + fD(g.date_install) + "</span>" : "") },
      { h: "", f: g => '<div style="display:flex;gap:4px;flex-wrap:wrap"><button type="button" class="btn small primary" data-act="gr-move" data-id="' + esc(g.code) + '">⇄ Déplacer</button><button type="button" class="btn small" data-act="gr-edit" data-id="' + esc(g.code) + '">Modifier</button></div>' }], L, { empty: "Aucune grue : cliquez « + Ajouter une grue ».", limit: 200 }) + "</div></div>";
    const H = GR.hist.filter(x => !sel || x.code === sel).slice().sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id);
    h += '<div class="panel"><h3>Historique des localisations ' + (sel ? "– grue " + esc(sel) + ' <a href="#" data-act="gr-sel" data-id="' + esc(sel) + '" class="muted" style="font-size:12px">(voir toutes)</a>' : "") + " <small>" + H.length + "</small></h3>" + table([
      { h: "Date", f: x => "<b>" + fD(x.date) + "</b>" }, { h: "Code", f: x => mono(x.code) }, { h: "Grue", f: x => { const g = L.find(y => y.code === x.code) || {}; return esc([g.engin, g.categorie, g.marque].filter(Boolean).join(" · ") || "(grue retirée)"); } },
      { h: "Mouvement", f: x => '<span class="pill ' + (x.action === "INSTALLATION" ? "p-acc" : x.action === "RETRAIT" ? "p-crit" : "p-warn") + '">' + esc({ INSTALLATION: "Installation", DEPLACEMENT: "Déplacement", RETRAIT: "Retrait" }[x.action] || x.action) + "</span>" },
      { h: "De", f: x => esc(x.zone_avant || "–") + (x.poutre_avant ? " · " + esc(x.poutre_avant) : "") }, { h: "Vers", f: x => "<b>" + esc(x.zone || "–") + "</b>" + (x.poutre ? " · <b>" + esc(x.poutre) + "</b>" : "") }, { h: "Observation", f: x => esc(x.obs || "") }, { h: "Saisi par", f: x => who(x.created_by) },
      { h: "", f: x => '<button type="button" class="btn small danger" data-act="gr-hdel" data-id="' + x.id + '" title="Supprimer cette ligne d\'historique">✕</button>' }], H, { empty: "Aucun mouvement enregistré.", limit: 500 }) + "</div>";
    return h; } };
/* mini-plan cliquable dans les fenêtres : choisir la position */
function grPickHtml(g, pos) { return '<div class="field full"><label>Position sur le plan <span class="muted">(cliquez à l\'emplacement de la grue)</span></label><div id="gr-pick">' + grSvg({ id: "gr-pick-svg", h: "320px", pick: true, list: GR.list.filter(x => !g || x.code !== g.code), sc: 0.9, extra: grPickMark(g, pos) }) + '</div><div class="hint" id="gr-pos">' + (pos && pos.x !== null ? "Position : " + pos.x + " × " + pos.y : "Aucune position : cliquez sur le plan.") + "</div></div>"; }
const grPickMark = (g, pos) => pos && pos.x !== null && pos.x !== undefined ? grCroquis(Object.assign({ code: (g && g.code) || "NOUVELLE" }, g || {}), pos.x, pos.y, 0.9, true) : "";
function grPickBind(ov, g, pos, getG) { const box = ov.querySelector("#gr-pick"); box.addEventListener("click", e => { const s = box.querySelector("svg"); if (!s) return; const p = grSvgPt(s, e); pos.x = p.x; pos.y = p.y;
    box.innerHTML = grSvg({ id: "gr-pick-svg", h: "320px", pick: true, list: GR.list.filter(x => !g || x.code !== g.code), sc: 0.9, extra: grPickMark(getG ? getG() : g, pos) }); ov.querySelector("#gr-pos").textContent = "Position : " + pos.x + " × " + pos.y; }); }
const grZones = () => [...new Set(GR.list.map(g => g.zone).concat(GR.hist.map(x => x.zone)).concat(Object.keys(GR_Z).map(n => "ZONE " + n)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
function grForm(g) { const isNew = !g; g = g || {}; const pos = { x: g.x ?? null, y: g.y ?? null };
  const html = '<div class="fgrid"><div class="full muted" style="font-weight:600">Informations fixes</div>' + F("gr-code", "Code *", '<input id="gr-code" value="' + esc(g.code) + '"' + (isNew ? "" : " readonly") + ">") + F("gr-eng", "Engin *", '<select id="gr-eng">' + opts(["GRUE MOBILE SUR CHENILLE", "GRUE MOBILE SUR PNEUS", "GRUE A TOUR", "AUTRE"], g.engin || "GRUE MOBILE SUR CHENILLE") + "</select>") +
    F("gr-cat", "Catégorie", '<input id="gr-cat" value="' + esc(g.categorie) + '" placeholder="ex. 800 T">') + F("gr-mar", "Marque", '<input id="gr-mar" list="dl-gr-mar" value="' + esc(g.marque) + '"><datalist id="dl-gr-mar"><option value="ZOOMLION"><option value="XCMG"><option value="LIEBHERR"><option value="SANY"></datalist>') +
    F("gr-typ", "Type", '<input id="gr-typ" value="' + esc(g.type) + '">') + F("gr-fl", "Longueur flèche principale", '<input id="gr-fl" value="' + esc(g.fleche) + '" placeholder="ex. 84 m">') + F("gr-vo", "Longueur volet", '<input id="gr-vo" value="' + esc(g.volet) + '" placeholder="ex. 24 m ou ---">') +
    (isNew ? '<div class="full muted" style="font-weight:600;margin-top:6px">Information variable</div>' + F("gr-zone", "Zone *", '<input id="gr-zone" list="dl-gr-zone" placeholder="ex. ZONE 8 / INFRAMET"><datalist id="dl-gr-zone">' + grZones().map(z => '<option value="' + esc(z) + '">').join("") + "</datalist>") + F("gr-pou", "N° de poutre (C1 à C33)", '<input id="gr-pou" list="dl-gr-pou" placeholder="ex. C20" autocomplete="off">' + grPouDl()) + F("gr-date", "Date d'installation *", '<input id="gr-date" type="date" value="' + today() + '">') + grPickHtml(null, pos) : "") + "</div>";
  const read = ov => ({ code: fv(ov, "gr-code"), engin: fv(ov, "gr-eng"), categorie: fv(ov, "gr-cat") || null, marque: fv(ov, "gr-mar").toUpperCase() || null, type: fv(ov, "gr-typ") || null, fleche: fv(ov, "gr-fl") || null, volet: fv(ov, "gr-vo") || null });
  const ov = modal(isNew ? "Ajouter une grue" : "Modifier la grue " + g.code, html, async ov => { const r = read(ov); if (!r.code) return "Saisissez le code.";
    if (isNew) { if (GR.list.some(x => x.code === r.code)) return "Ce code existe déjà."; const zone = fv(ov, "gr-zone"), date = fv(ov, "gr-date"); if (!zone) return "Saisissez la zone."; if (!date) return "Saisissez la date d'installation."; if (pos.x === null) return "Cliquez sur le plan pour placer la grue.";
      const pn = grPoutreN(fv(ov, "gr-pou")), poutre = pn ? grPoutreTxt(pn) : null; if (fv(ov, "gr-pou") && !pn) return "N° de poutre inconnu : C1 à C33.";
      await must(sb.from("grues").insert(Object.assign(r, { zone, poutre, x: pos.x, y: pos.y, date_install: date })).select("code"));
      await must(sb.from("grues_hist").insert({ code: r.code, date, zone_avant: null, zone, poutre, x: pos.x, y: pos.y, action: "INSTALLATION", obs: "Installation" }).select("id")); toast("Grue " + r.code + " ajoutée."); }
    else { await must(sb.from("grues").update(r).eq("code", g.code).select("code")); toast("Grue " + g.code + " modifiée."); }
    await grLoad(true); render(); }, isNew ? "Ajouter" : "Enregistrer", true);
  if (isNew) { const gg = () => Object.assign(read(ov), { code: fv(ov, "gr-code") || "NOUVELLE" }); grPickBind(ov, null, pos, gg); grPouBind(ov, null, pos, "gr-pou", "gr-zone", gg); }
  if (!isNew) ov.querySelector(".actions").insertAdjacentHTML("afterbegin", '<button type="button" class="btn danger" id="gr-del" style="margin-right:auto">Retirer la grue</button>');
  const d = ov.querySelector("#gr-del"); if (d) d.onclick = () => confirmBox("Retirer la grue " + g.code + " du suivi (sortie du chantier) ? Son historique est conservé.", async () => {
    await must(sb.from("grues_hist").insert({ code: g.code, date: today(), zone_avant: g.zone, zone: "Sortie du chantier", x: null, y: null, action: "RETRAIT", obs: "Grue retirée du suivi" }).select("id"));
    await must(sb.from("grues").delete().eq("code", g.code).select("code")); ov.remove(); if (S.f.grSel === g.code) S.f.grSel = null; await grLoad(true); render(); toast("Grue " + g.code + " retirée."); }); }
function grMoveForm(g) { const pos = { x: g.x ?? null, y: g.y ?? null };
  const ov = modal("Déplacer la grue " + g.code, '<p class="muted" style="margin-top:0">' + esc([g.engin, g.categorie, g.marque, g.type].filter(Boolean).join(" · ")) + " · zone actuelle : <b>" + esc(g.zone || "–") + "</b></p><div class=\"fgrid\">" +
    F("gm-zone", "Nouvelle zone *", '<input id="gm-zone" list="dl-gm-zone" value="' + esc(g.zone) + '"><datalist id="dl-gm-zone">' + grZones().map(z => '<option value="' + esc(z) + '">').join("") + "</datalist>") +
    F("gm-pou", "N° de poutre (C1 à C33)", '<input id="gm-pou" list="dl-gr-pou" value="' + esc(g.poutre) + '" placeholder="ex. C20" autocomplete="off">' + grPouDl() + '<div class="hint">La grue est placée sur le plan face à cette poutre, à l\'extérieur du stade.</div>') +
    F("gm-date", "Date du déplacement *", '<input id="gm-date" type="date" value="' + today() + '">') +
    F("gm-obs", "Observation", '<input id="gm-obs" placeholder="ex. montage charpente tribune Est">', "full") + grPickHtml(g, pos) + "</div>", async ov => {
      const zone = fv(ov, "gm-zone"), date = fv(ov, "gm-date"), pv = fv(ov, "gm-pou"), pn = grPoutreN(pv), poutre = pn ? grPoutreTxt(pn) : null; if (!zone) return "Saisissez la nouvelle zone."; if (!date) return "Saisissez la date du déplacement.";
      if (pv && !pn) return "N° de poutre inconnu : C1 à C33."; if (pos.x === null) return "Saisissez la poutre ou cliquez sur le plan pour placer la grue.";
      if (zone === g.zone && pos.x === N(g.x) && pos.y === N(g.y) && poutre === (g.poutre || null)) return "Ni la zone, ni la poutre, ni la position n'ont changé.";
      await must(sb.from("grues_hist").insert({ code: g.code, date, zone_avant: g.zone, zone, poutre_avant: g.poutre || null, poutre, x: pos.x, y: pos.y, action: "DEPLACEMENT", obs: fv(ov, "gm-obs") || null }).select("id"));
      await must(sb.from("grues").update({ zone, poutre, x: pos.x, y: pos.y, date_install: date }).eq("code", g.code).select("code"));
      await grLoad(true); S.f.grSel = g.code; render(); toast("Grue " + g.code + " déplacée vers " + zone + "."); }, "Enregistrer le déplacement", true);
  grPickBind(ov, g, pos); grPouBind(ov, g, pos, "gm-pou", "gm-zone"); }
/* poutre saisie → position sur le plan (et zone proposée) */
const grPouDl = () => document.getElementById("dl-gr-pou") ? "" : '<datalist id="dl-gr-pou">' + Object.keys(GR_CR).map(n => '<option value="C' + n + '">').join("") + "</datalist>";
function grPouBind(ov, g, pos, idP, idZ, getG) { const inp = ov.querySelector("#" + idP); if (!inp) return;
  const go = () => { const n = grPoutreN(inp.value); if (!n) return; const p = grPoutrePos(n); pos.x = p.x; pos.y = p.y;
    const box = ov.querySelector("#gr-pick"); box.innerHTML = grSvg({ id: "gr-pick-svg", h: "320px", pick: true, list: GR.list.filter(x => !g || x.code !== g.code), sc: 0.9, extra: grPickMark(getG ? getG() : g, pos) });
    ov.querySelector("#gr-pos").textContent = "Position : face à la poutre C" + n + " (" + pos.x + " × " + pos.y + ") — cliquez sur le plan pour l'ajuster.";
    const zn = grZoneAt(pos.x, pos.y), zi = ov.querySelector("#" + idZ); if (zn && zi && !new RegExp("^\\s*ZONE\\s*" + zn + "(\\D|$)", "i").test(zi.value)) zi.value = "ZONE " + zn; };
  inp.addEventListener("change", go); inp.addEventListener("input", () => { if (grPoutreN(inp.value)) go(); }); }
function grPlanForm() { const ov = modal("Plan du stade", '<p class="muted" style="margin-top:0">Importez le plan du stade (image PNG ou JPG). Les grues gardent leur position relative sur le plan ; après l\'import, vérifiez et ajustez leur emplacement avec « ⇄ Déplacer ».</p>' +
    F("gp-file", "Image du plan *", '<input id="gp-file" type="file" accept="image/png,image/jpeg,image/webp">') + (S.params.plan_stade_path ? '<label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="gp-rm" style="width:auto"> Revenir au schéma du stade (retirer le plan importé)</label>' : ""), async ov => {
      const rm = ov.querySelector("#gp-rm"); if (rm && rm.checked) { await must(sb.from("params").update({ plan_stade_path: null }).eq("id", 1).select("id")); S.params.plan_stade_path = null; await grLoad(true); render(); return; }
      const f = ov.querySelector("#gp-file").files[0]; if (!f) return "Choisissez l'image du plan."; if (f.size > 25e6) return "Image trop lourde (25 Mo maximum).";
      const path = "stade/plan_" + Date.now() + "." + (f.name.split(".").pop() || "png").toLowerCase(); const { error } = await sb.storage.from("plans").upload(path, f, { contentType: f.type, upsert: true }); if (error) throw error;
      await must(sb.from("params").update({ plan_stade_path: path }).eq("id", 1).select("id")); S.params.plan_stade_path = path; S.f.grVB = null; await grLoad(true); render(); toast("Plan du stade importé."); }, "Importer", false); }
/* =====================================================================
   PLANNING VIDANGES : vidanges prévues sur un jour, une semaine ou un mois (+ téléchargement PDF / Excel)
   ===================================================================== */
const addJ = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
/* mois de pointage : du 26 du mois précédent au 25 du mois (ex. novembre = 26/10 → 25/11) */
const moisPt = iso => { const y = +iso.slice(0, 4), m = +iso.slice(5, 7); return +iso.slice(8, 10) >= 26 ? new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7) : iso.slice(0, 7); };
const perMois = key => { const y = +key.slice(0, 4), m = +key.slice(5, 7); return { d1: new Date(Date.UTC(y, m - 2, 26)).toISOString().slice(0, 10), d2: key + "-25" }; };
const decMois = (key, n) => new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
function gpPeriode() { const t = S.f.gpType || "semaine", d = S.f.gpDate || today();
  if (t === "jour") return { t, d1: d, d2: d, txt: "Journée du " + fD(d) };
  if (t === "mois") { const key = moisPt(d), P = perMois(key); return { t, key, d1: P.d1, d2: P.d2, txt: "Mois de " + moisTxt(key) + " (du " + fD(P.d1) + " au " + fD(P.d2) + ")" }; }
  const wd = (new Date(Date.parse(d)).getUTCDay() + 6) % 7, d1 = addJ(d, -wd), d2 = addJ(d1, 6); return { t, d1, d2, txt: "Semaine du " + fD(d1) + " au " + fD(d2) }; }
/* occurrences de vidange dans la période : 1re = date prévue (ou aujourd'hui si en retard), puis tous les « intervalle ÷ rythme » jours */
function gpListe(P, per) { const out = [], auj = today();
  for (const o of P) { if (o.etat === "inconnu" || o.etat === "arret") continue;
    /* période future : une vidange prévue aujourd'hui ou avant, pas encore faite, passe « à rattraper » */ const enRet = o.etat === "retard" || (per.d1 > auj && o.date && o.date <= auj); let d = enRet ? auj : o.date, cpt = o.proch, k = 1; if (!d) continue;
    const pas = o.intv && o.rate > 0 ? Math.max(1, Math.round(o.intv / o.rate)) : null;
    if (enRet && per.d2 >= auj && per.d1 <= auj) out.push({ ...o, dPrev: d, cptPrev: cpt, k, ret: true });
    else if (!enRet && d >= per.d1 && d <= per.d2) out.push({ ...o, dPrev: d, cptPrev: cpt, k, ret: false });
    if (enRet && per.d1 > auj) { /* période future : l'engin en retard reste à rattraper */ out.push({ ...o, dPrev: per.d1, cptPrev: cpt, k, ret: true }); }
    while (pas && k < 40) { d = addJ(d, pas); cpt = cpt + o.intv; k++; if (d > per.d2) break; if (d >= per.d1 && !(enRet && per.d1 > auj)) out.push({ ...o, dPrev: d, cptPrev: cpt, k, ret: false }); } }
  return out.sort((a, b) => b.ret - a.ret || a.dPrev.localeCompare(b.dPrev) || a.code.localeCompare(b.code)); }
/* cycle de vidange : point de cycle le plus proche AVANT le compteur de vidange (ex. 4800 h → 4500 → cycle 500 h ; 5100 → 5000 → 1000 h ; 6100 → 6000 → 2000 h) */
function gpCycle(code, cpt, km) { const g = typeof gammeOf === "function" ? gammeOf(code) : null, cyc = g ? g.cyc : ["500 h", "1000 h", "2000 h"];
  const val = c => { const p = String(c).split("/").map(x => x.trim()), t = p.find(x => km ? /km/i.test(x) : /\bh\b|h$/i.test(x)); return t ? +t.replace(/[^\d]/g, "") : null; };
  const L = cyc.map((c, i) => ({ i, v: val(c), c })).filter(o => o.v > 0); if (!L.length || !(cpt > 0)) return { ci: 0, txt: "" };
  const base = Math.min(...L.map(o => o.v)), P = Math.floor(cpt / base) * base, pick = P > 0 ? L.filter(o => P % o.v === 0).sort((a, b) => b.v - a.v)[0] : null, o = pick || L.find(o => o.v === base);
  return { ci: o.i, txt: nb(o.v) + (km ? " km" : " h") }; }
const gpCat = x => { const v = S.inv.get(x.code) || {}; return v.categorie || x.des || ""; };
const gpTyp = x => { const v = S.inv.get(x.code) || {}, e = S.engins.get(x.code) || {}; return v.type || e.modele || ""; };
const gpGam = x => (S.inv.get(x.code) || {}).gamme || "";
const gpEtat = x => x.ret ? "En retard – à rattraper" : (x.k > 1 ? "Prévue (" + x.k + "e vidange)" : "Prévue");
/* répartition des vidanges par atelier (planning journalier et hebdomadaire) : par famille d'engins, modifiable engin par engin (params.ge_atelier) */
const GP_AT = { FIXE: "Atelier fixe", MOBILE: "Atelier mobile", ST: "Par sous-traitant", NA: "Non affecté" };
const GP_FAM = { FIXE: ["PETIT DUMPER", "DUMPER", "MINI CHARGEUSE", "CHARGEUSE", "TRACTOPELLE", "NIVELEUSE", "BUS", "MINI BUS", "PICK UP", "AMBULANCE", "CAMION SERVITUDE", "CAMION AMPLIROLL", "CAMION CITERNE A GASOIL", "CAMION D'ENTRETIEN", "CAMION CITERNE A EAU", "CAMION BENNE", "CAMION MALAXEUR", "ELEVATEUR CHARIOT TELESCOPIQUE", "CHARIOT ELEVATEUR FRONTAL", "CAMION POMPE A BETON"],
  MOBILE: ["COMPRESSEUR THERMIQUE", "MINI PELLE", "BULLDOZER", "TOUR D'ECLAIRAGE", "GRUE MOBILE SUR PNEUS", "GRUE MOBILE SUR CHENILLE", "NACELLE ARTICULE DIESEL", "NACELLE CISEAUX DIESEL", "COMPACTEUR A BILLE", "GERATOIR", "POMPE A BETON STATIONNAIRE", "GROUPE ELECTROGENE", "PELLE HYDRAULIQUE"],
  ST: ["PELLE SUR CHENILLE", "PELLE SUR PNEU"] };
/* familles sans vidange : jamais dans le planning des vidanges */
const GP_SANS = ["BALAYEUSE", "BRISE ROCHE HYDRAULIQUE", "CENTRALE A BETON", "GROUPE DE REFROIDISSEMENT", "GRUE A TOUR"];
const gpK = f => nh(f || "").replace(/[^a-z0-9]/g, "");
const GP_FAMK = new Map(Object.entries(GP_FAM).flatMap(([a, L]) => L.map(f => [gpK(f), a])));
const gpAtFam = x => GP_FAMK.get(gpK(x.fam)) || GP_FAMK.get(gpK((S.inv.get(x.code) || {}).famille)) || "NA";
const gpAt = x => { const o = S.params.ge_atelier || {}; return GP_AT[o[x.code]] ? o[x.code] : gpAtFam(x); };
const GE_INTV = km => km ? 10000 : 500;
/* vidange lancée déjà réalisée : une vidange de cet engin est saisie dans Suivi huiles depuis le lancement */
const vlFaite = v => [...S.hCon.values()].some(c => c.engin === v.code && c.entretien === "Vidange" && (c.date || "") >= String(v.lance_at || v.date_prevue).slice(0, 10));
/* vidanges lancées par l'administrateur : visibles par tous les comptes (feuille Planning vidanges) */
const VL = { loaded: false, loading: null, list: [] };
const vlLoad = force => { if (VL.loaded && !force) return Promise.resolve(); return VL.loading = fetchAll("vid_lances", "date_prevue").then(r => { VL.list = r; VL.loaded = true; VL.loading = null; if (S.view === "gplan") render(); }).catch(err => { VL.loading = null; VL.loaded = true; toast("Vidanges lancées : " + errMsg(err)); }); };
const vlKey = (code, d) => code + "|" + d, vlGet = (code, d) => VL.list.find(v => v.code === code && v.date_prevue === d);
let GP_ROWS = new Map();
const gpPdfBtn = (code, ci) => '<button type="button" class="btn small" data-act="gp-gpdf" data-id="' + esc(code) + '" data-cyc="' + (ci || 0) + '" title="Télécharger la gamme de vidange de ce cycle (PDF)">Gamme PDF</button>' +
  '<button type="button" class="btn small" data-act="ge-gamme" data-id="' + esc(code) + '" data-cyc="' + (ci || 0) + '" title="Ouvrir la feuille Gamme maintenance prv de cette vidange">Gamme</button>';
function gplanAutres() { if (!VL.loaded) { if (!VL.loading) vlLoad(); return '<div class="empty">Chargement des vidanges lancées…</div>'; }
  const per = gpPeriode(), L = VL.list.filter(v => v.date_prevue >= per.d1 && v.date_prevue <= per.d2 && !vlFaite(v)).sort((a, b) => a.date_prevue.localeCompare(b.date_prevue) || a.code.localeCompare(b.code));
  const cols = [{ h: "Date prévue", f: v => "<b>" + fD(v.date_prevue) + "</b>" }, { h: "Code", f: v => mono(v.code) }, { h: "Engin", f: v => esc(v.engin || "") || '<span class="muted">–</span>' }, { h: "Catégorie", f: v => esc(v.categorie || "") }, { h: "Type", f: v => esc(v.type || "") },
    { h: "Dérn Compteur", n: 1, f: v => v.cpt_dern === null ? "–" : nb(v.cpt_dern) + " " + esc(v.unite || "h") + (v.date_dern ? '<br><span class="muted" style="font-size:11px">au ' + fD(v.date_dern) + "</span>" : "") },
    { h: "Vidange à", n: 1, f: v => v.cpt_prevu === null ? "–" : "<b>" + nb(v.cpt_prevu) + " " + esc(v.unite || "h") + "</b>" }, { h: "Cycle vidange", f: v => "<b>" + esc(v.cycle || "–") + "</b>" },
    { h: "État", f: v => '<span class="pill ' + (/retard/i.test(v.etat || "") ? "p-crit" : v.date_prevue <= addJ(today(), 2) ? "p-warn" : "p-acc") + '">' + esc(v.etat || "Prévue") + "</span>" }, { h: "", f: v => gpPdfBtn(v.code, v.cycle_i) }];
  let h = '<div class="more">Période : <b>' + esc(per.txt) + "</b> · " + nb(L.length) + " vidange(s) lancée(s)</div>";
  const nR = L.filter(v => /retard/i.test(v.etat || "")).length;
  h += '<div class="kpis">' + kpi("Vidanges à faire", nb(L.length), "acc") + kpi("Prévues sur la période", nb(L.length - nR)) + kpi("En retard à rattraper", nb(nR), nR ? "crit" : "") + "</div>";
  h += '<div class="kpis">' + Object.entries(GP_AT).map(([k, t]) => { const n = L.filter(v => (v.atelier || "NA") === k).length; return k === "NA" && !n ? "" : kpi(t, nb(n), k === "NA" ? "warn" : "txt"); }).join("") + "</div>";
  for (const k of Object.keys(GP_AT)) { const l = L.filter(v => (v.atelier || "NA") === k); if (!l.length) continue; h += '<div class="panel"><h3>🔧 ' + GP_AT[k] + " <small>" + l.length + " vidange(s)</small></h3>" + table(cols, l, { limit: 1000 }) + "</div>"; }
  if (!L.length) h += '<div class="empty">Aucune vidange lancée sur cette période.</div>';
  return h + '<p class="hint">Vidanges lancées par le Responsable Matériel. Le bouton « Gamme PDF » télécharge la liste des filtres à changer pour le cycle indiqué.</p>'; }
VIEWS.gplan = { title: "Planning vidanges",
  tools() { const t = S.f.gpType || "semaine", b = (k, l) => '<button type="button" class="btn small' + (t === k ? " primary" : "") + '" data-act="gp-type" data-id="' + k + '">' + l + "</button>";
    return '<div class="tools"><div class="chips" style="align-self:flex-end">' + b("jour", "Jour") + b("semaine", "Semaine") + b("mois", "Mois") + "</div>" +
      field("gp-date", t === "mois" ? "Mois" : t === "semaine" ? "Semaine contenant le" : "Jour", t === "mois" ? '<input type="month" id="gp-date" value="' + moisPt(S.f.gpDate || today()) + '">' : '<input type="date" id="gp-date" value="' + (S.f.gpDate || today()) + '">') +
      '<div class="chips" style="align-self:flex-end"><button type="button" class="btn small" data-act="gp-nav" data-id="-1" title="Période précédente">◀</button><button type="button" class="btn small" data-act="gp-nav" data-id="0">Aujourd\'hui</button><button type="button" class="btn small" data-act="gp-nav" data-id="1" title="Période suivante">▶</button></div>' +
      '<span class="grow"></span>' + (S.isAdmin ? '<button class="btn" data-act="gp-xls">⬇ Excel</button><button class="btn primary" data-act="gp-pdf">⬇ PDF</button>' : "") + "</div>"; },
  bind() {
    const e = $("#gp-date"); if (e) e.onchange = () => { if (e.value) { S.f.gpDate = e.type === "month" ? e.value + "-15" : e.value; render(); } }; },
  body() { if (!S.isAdmin) return gplanAutres();
    if (!GE.loaded) { if (!GE.loading) geLoad(); return '<div class="empty">Chargement des reportings…</div>'; }
    if (!VL.loaded && !VL.loading) vlLoad();
    if (!GE.mois.length) return '<div class="empty">Aucun reporting importé : ajoutez les reportings dans « Gestion engins ».</div>';
    const P = gePlanning(), per = gpPeriode(), L = gpListe(P, per), nR = L.filter(x => x.ret).length; GP_ROWS = new Map(L.map(x => [vlKey(x.code, x.dPrev), x]));
    let h = '<div class="more">Période : <b>' + esc(per.txt) + "</b> · " + nb(L.length) + " vidange(s) à faire</div>";
    h += '<div class="kpis">' + kpi("Vidanges à faire", nb(L.length), "acc") + kpi("Prévues sur la période", nb(L.length - nR)) + kpi("En retard à rattraper", nb(nR), nR ? "crit" : "") + kpi("Engins suivis", nb(P.filter(o => o.etat !== "inconnu").length), "txt") + "</div>";
    const cols = [{ h: "Date prévue", f: x => "<b>" + fD(x.dPrev) + "</b>" }, { h: "Code", f: x => '<a href="#" data-act="ge-code-go" data-id="' + esc(x.code) + '">' + mono(x.code) + "</a>" }, { h: "Engin", f: x => esc(gpGam(x)) || '<span class="muted">–</span>' }, { h: "Catégorie", f: x => esc(gpCat(x)) }, { h: "Type", f: x => esc(gpTyp(x)) },
      { h: "Dérn Compteur", n: 1, f: x => x.cpt === null ? "–" : nb(x.cpt) + (x.km ? " km" : " h") + '<br><span class="muted" style="font-size:11px">au ' + fD(x.dRef) + "</span>" + (x.chg ? '<br><span class="pill p-warn">⟲ compteur changé</span>' : "") },
      { h: "Vidange à", n: 1, f: x => nb(x.cptPrev) + (x.km ? " km" : " h") + (x.k === 1 ? (S.isAdmin ? ' <button type="button" class="btn small" data-act="gp-proch" data-id="' + esc(x.code) + '" title="Modifier le compteur de la prochaine vidange" style="padding:0 6px">✎</button>' : "") + (x.manu ? '<br><span class="pill p-warn" title="Saisie manuelle du ' + fD(x.manu.date) + (x.manu.calc ? " · valeur calculée : " + esc(nb(x.manu.calc)) : "") + '">✎ modifiée</span>' : "") : "") }, { h: "Cycle vidange", f: x => "<b>" + esc(gpCycle(x.code, x.cptPrev, x.km).txt || "–") + "</b>" }, { h: "Rythme", n: 1, f: x => nb(Math.round(x.rate * 10) / 10) + (x.km ? " km" : " h") + "/j" },
      { h: "État", f: x => '<span class="pill ' + (x.ret ? "p-crit" : x.dPrev <= addJ(today(), 7) ? "p-warn" : "p-acc") + '">' + esc(gpEtat(x)) + "</span>" + (x.ret && x.reste <= 0 ? '<br><span class="muted" style="font-size:11px">dépassée de ' + nb(-x.reste) + "</span>" : "") },
      { h: "Atelier", f: x => '<select class="gp-at" data-code="' + esc(x.code) + '" title="Atelier qui fait la vidange (par défaut selon la famille)" style="width:auto;padding:2px 4px;font-size:12px">' + Object.entries(GP_AT).map(([k, t]) => '<option value="' + k + '"' + (gpAt(x) === k ? " selected" : "") + ">" + t + (gpAtFam(x) === k ? " (défaut)" : "") + "</option>").join("") + "</select>" },
      { h: "", f: x => { const ci = gpCycle(x.code, x.cptPrev, x.km).ci, v = vlGet(x.code, x.dPrev);
        return '<div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">' + gpPdfBtn(x.code, ci) + (v ? '<span class="pill p-ok" title="Lancée le ' + fDT(v.lance_at) + ' : visible par les autres comptes">✔ Lancée</span><button type="button" class="btn small" data-act="gp-unl" data-id="' + v.id + '" title="Annuler le lancement">✕</button>'
          : '<button type="button" class="btn small primary" data-act="gp-lancer" data-id="' + esc(vlKey(x.code, x.dPrev)) + '" title="Lancer la vidange : elle s\'affiche dans le Planning vidanges des autres comptes">Lancer</button>') + "</div>"; } }];
    const bloc = (L, ttl) => { if (per.t === "jour") return '<div class="panel"><h3>' + ttl + " – vidanges du " + fD(per.d1) + " <small>" + L.length + "</small></h3>" + table(cols, L, { empty: "Aucune vidange prévue ce jour.", limit: 500 }) + "</div>";
      { const nR = L.filter(x => x.ret).length; return '<div class="panel"><h3>' + ttl + " <small>" + L.length + " vidange(s)" + (nR ? " · " + nR + " en retard" : "") + "</small></h3>" + table(cols, L, { empty: "Aucune vidange prévue sur la période.", limit: 1000 }) + "</div>"; }
      const days = []; for (let d = per.d1; d <= per.d2; d = addJ(d, 1)) days.push(d); const ret = L.filter(x => x.ret), parJ = days.map(d => [d, L.filter(x => !x.ret && x.dPrev === d)]).filter(([, l]) => l.length);
      return '<div class="panel"><h3>' + ttl + " <small>" + L.length + " vidange(s)" + (ret.length ? " · " + ret.length + " en retard" : "") + "</small></h3>" + (ret.length ? '<h4 class="reste">En retard – à rattraper (' + ret.length + ")</h4>" + table(cols, ret, { limit: 500 }) : "") +
        (parJ.length ? parJ.map(([d, l]) => "<h4>" + esc(new Date(Date.parse(d)).toLocaleDateString("fr-FR", { weekday: "long", timeZone: "UTC" })) + " " + fD(d) + ' <small class="muted">' + l.length + " vidange(s)</small></h4>" + table(cols, l, { limit: 500 })).join("") : (ret.length ? "" : '<div class="empty">Aucune vidange prévue sur la période.</div>')) + "</div>"; };
    { h += '<div class="kpis">' + Object.entries(GP_AT).map(([k, t]) => { const n = L.filter(x => gpAt(x) === k).length; return k === "NA" && !n ? "" : kpi(t, nb(n), k === "NA" ? "warn" : "txt"); }).join("") + "</div>";
      for (const k of Object.keys(GP_AT)) { const l = L.filter(x => gpAt(x) === k); if (k === "NA" && !l.length) continue; h += bloc(l, "🔧 " + GP_AT[k]); } }
    h += '<div class="panel"><h3>Planning complet des engins</h3>' + gePlanningHtml(P) + "</div>";
    return h + '<p class="hint">Date prévue calculée à partir du compteur actuel, de la prochaine vidange et du rythme d\'utilisation de chaque engin (voir explication sous le planning complet). Sur une semaine ou un mois, un engin très utilisé peut avoir plusieurs vidanges (tous les « intervalle ÷ rythme » jours). Les engins en retard figurent dans « à rattraper ».</p>'; } };
async function gpExport(kind) { if (!GE.loaded) return toast("Reportings en cours de chargement…");
  if (!VL.loaded) await vlLoad();
  /* jour / semaine : seulement les vidanges lancées */
  const per = gpPeriode(), L0 = gpListe(gePlanning(), per).filter(x => per.t === "mois" || vlGet(x.code, x.dPrev)), AK = Object.keys(GP_AT), L = per.t === "mois" ? L0 : L0.map((x, i) => [x, i]).sort((a, b) => AK.indexOf(gpAt(a[0])) - AK.indexOf(gpAt(b[0])) || a[1] - b[1]).map(a => a[0]), u = x => x.km ? " km" : " h", nom = "Planning_vidanges_" + per.t + "_" + per.d1 + (per.d2 !== per.d1 ? "_" + per.d2 : "");
  const rows = L.map(x => [fD(x.dPrev), x.code, gpGam(x), gpCat(x), gpTyp(x), x.cpt === null ? "" : nb(x.cpt) + u(x), nb(x.cptPrev) + u(x), gpCycle(x.code, x.cptPrev, x.km).txt, ""]);
  const head = ["Date prévue", "Code", "Engin", "Catégorie", "Type", "Dérn Compteur", "Vidange à", "Cycle vidange", "Réalisée (date / compteur / visa)"];
  if (!L.length) toast(per.t === "mois" ? "Aucune vidange sur la période : le fichier sera vide." : "Aucune vidange lancée sur la période : le fichier sera vide (cliquez « Lancer » sur les vidanges à faire).");
  if (kind === "pdf" && per.t === "mois") return gpPdfMois(per, L, nom);
  if (kind === "xls") { await loadScript("vendor/exceljs.min.js"); const wb = new ExcelJS.Workbook(); wb.creator = APPNAME; const ws = wb.addWorksheet("Planning vidanges", { pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.columns = [12, 10, 26, 22, 18, 16, 14, 13, 34].map(w => ({ width: w })); const thin = { style: "thin" }, bd = { top: thin, left: thin, bottom: thin, right: thin };
    ws.addRow(["PLANNING DES VIDANGES – " + per.txt]).font = { bold: true, size: 13 }; ws.addRow([(S.params.nom_chantier || "") + " · édité le " + fD(today())]).font = { size: 9, color: { argb: "FF666666" } }; ws.addRow([]);
    const hdr = () => { const hr = ws.addRow(head); hr.eachCell(c => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F4C5C" } }; c.border = bd; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; }); };
    if (!L.length) hdr();
    L.forEach((x, i) => { if (i === 0 || gpAt(L[i - 1]) !== gpAt(x)) { if (i) ws.addRow([]); const k = gpAt(x), g = ws.addRow([GP_AT[k].toUpperCase() + " – " + L.filter(y => gpAt(y) === k).length + " vidange(s)"]); ws.mergeCells(g.number, 1, g.number, head.length);
        g.getCell(1).font = { bold: true, color: { argb: "FFFFFFFF" } }; g.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3864" } }; g.height = 18; hdr(); }
      const r = ws.addRow(rows[i]); r.eachCell({ includeEmpty: true }, c => { c.border = bd; c.alignment = { vertical: "middle", wrapText: true }; }); r.getCell(7).font = r.getCell(8).font = { bold: true }; if (x.ret) r.getCell(1).font = { bold: true, color: { argb: "FFB42318" } }; }); saveBlob(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), nom + ".xlsx"); return; }
  await loadScript("vendor/jspdf.umd.min.js"); await loadScript("vendor/jspdf.plugin.autotable.min.js");
  const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" }), W = 297, sp = v => String(v).replace(/[\u00a0\u202f]/g, " ");
  doc.setFillColor(15, 76, 92); doc.rect(0, 0, W, 22, "F"); doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.text("PLANNING DES VIDANGES", 14, 10);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(sp(S.params.nom_chantier || ""), 14, 17); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text(sp(per.txt), W - 14, 10, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text(sp(L.length + " vidange(s) · " + L.filter(x => x.ret).length + " en retard · édité le " + fD(today())), W - 14, 17, { align: "right" });
  /* un bandeau par atelier, suivi de la ligne des noms de colonnes */
  const body = [], idx = []; L.forEach((x, i) => { if (i === 0 || gpAt(L[i - 1]) !== gpAt(x)) { const k = gpAt(x); body.push([{ content: sp(GP_AT[k].toUpperCase() + " – " + L.filter(y => gpAt(y) === k).length + " vidange(s)"), colSpan: head.length }]); idx.push(-1); body.push(head.slice()); idx.push(-2); } body.push(rows[i].map(sp)); idx.push(i); });
  if (!L.length) { body.push(head.slice()); idx.push(-2); }
  doc.autoTable({ startY: 27, body, theme: "grid", showHead: "never", styles: { fontSize: 8, cellPadding: 1.6, valign: "middle" }, headStyles: { fillColor: [15, 76, 92], textColor: 255, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 21 }, 1: { cellWidth: 15, fontStyle: "bold" }, 5: { halign: "right" }, 6: { halign: "right", fontStyle: "bold" }, 7: { halign: "center", fontStyle: "bold" }, 8: { cellWidth: 55 } }, margin: { left: 10, right: 10 },
    didParseCell: d => { const t = idx[d.row.index]; if (t === -1) { d.cell.styles.fillColor = [31, 56, 100]; d.cell.styles.textColor = 255; d.cell.styles.fontStyle = "bold"; d.cell.styles.fontSize = 9.5; return; }
      if (t === -2) { d.cell.styles.fillColor = [15, 76, 92]; d.cell.styles.textColor = 255; d.cell.styles.fontStyle = "bold"; d.cell.styles.halign = "center"; return; }
      if (d.column.index === 0 && L[t] && L[t].ret) { d.cell.styles.textColor = [180, 35, 24]; d.cell.styles.fontStyle = "bold"; } },
    didDrawPage: () => { doc.setFontSize(7.5); doc.setTextColor(120); doc.text("Page " + doc.getNumberOfPages(), W - 14, 205, { align: "right" }); } });
  doc.save(nom + ".pdf"); }
/* ---------- rapport mensuel PDF (A3 paysage) : calendrier du mois + planning détaillé par semaine ---------- */
const JOURS_L = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const isoWeek = iso => { const d = new Date(Date.parse(iso)), t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 3 - (d.getUTCDay() + 6) % 7)), w1 = new Date(Date.UTC(t.getUTCFullYear(), 0, 4)); return 1 + Math.round(((t - w1) / 864e5 - 3 + (w1.getUTCDay() + 6) % 7) / 7); };
const lundiDe = iso => addJ(iso, -((new Date(Date.parse(iso)).getUTCDay() + 6) % 7));
const titreCase = s => String(s || "").toLowerCase().replace(/(^|[\s\-\/(])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
function gpPrio(x) { const auj = today(), rs = x.cptPrev - (x.cpt || 0), u = x.km ? " km" : " h";
  if (x.ret) return { t: rs <= 0 ? "URGENT – dépassé de " + nb(-rs).replace(/[\u00a0\u202f]/g, " ") + u : "URGENT – date dépassée", c: "urg" };
  if (x.k === 1 && Math.round((Date.parse(x.dPrev) - Date.parse(auj)) / 864e5) <= 2) return { t: "Prioritaire (2 j max)", c: "prio" };
  return { t: "Planifiée", c: "" }; }
function gpObs(x) { const o = [], u = x.km ? " km" : " h"; if (x.chg) o.push("Compteur changé le " + fD(x.chg.date)); if (x.k > 1) o.push(x.k + "e vidange du mois");
  if (x.rate > 0 && x.rate < 1 && !x.km) o.push("Utilisation faible (<1 h/jour)"); if (x.src && /estim/.test(x.src)) o.push("Dernier compteur estimé"); return o.join(" · "); }
async function gpPdfMois(per, L, nom) {
  await loadScript("vendor/jspdf.umd.min.js"); await loadScript("vendor/jspdf.plugin.autotable.min.js");
  const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a3", orientation: "landscape" }), W = 420, H = 297, M = 12, sp = v => String(v ?? "").replace(/[\u00a0\u202f]/g, " "), auj = today();
  const NAVY = [31, 56, 100], BLUE = [47, 84, 150], LBLUE = [217, 225, 242], YEL = [255, 252, 235], GREY = [217, 217, 217], LGREY = [236, 236, 236], RED = [255, 199, 206], ORA = [255, 229, 153];
  const MOIS = moisTxt(per.key || per.d1.slice(0, 7)).toUpperCase(), chantier = S.params.nom_chantier || "";
  const bar = (txt, y, h, fs) => { doc.setFillColor(...NAVY); doc.rect(M, y, W - 2 * M, h, "F"); doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(fs); doc.text(sp(txt), W / 2, y + h / 2 + fs * 0.13, { align: "center" }); };
  const draw = (L, lab, first) => {
  /* ===== page 1 : calendrier ===== */
  if (!first) doc.addPage("a3", "landscape"); bar("CALENDRIER DES VIDANGES – " + MOIS + (lab ? " – " + lab : ""), M, 12, 17);
  const cw = (W - 2 * M) / 7; let y = M + 17;
  doc.setDrawColor(143, 170, 220); doc.setLineWidth(0.25);
  JOURS_L.forEach((j, i) => { doc.setFillColor(...BLUE); doc.rect(M + i * cw, y, cw, 8, "FD"); doc.setTextColor(255); doc.setFontSize(11); doc.setFont("helvetica", "bold"); doc.text(j, M + i * cw + cw / 2, y + 5.5, { align: "center" }); });
  y += 8;
  const parJ = {}; for (const x of L) (parJ[x.dPrev] = parJ[x.dPrev] || []).push(x);
  const weeks = []; for (let d = lundiDe(per.d1); d <= per.d2; d = addJ(d, 7)) weeks.push(d);
  doc.setFontSize(8.5); const lh = 3.6;
  const lignes = d => (parJ[d] || []).flatMap(x => doc.splitTextToSize(sp("• " + x.code + " – " + titreCase(x.fam || gpCat(x)) + (x.ret ? " (RETARD)" : "")), cw - 1.5));
  let rowsH = weeks.map(w => Math.max(16, ...[0, 1, 2, 3, 4, 5, 6].map(i => lignes(addJ(w, i)).length * lh + 3)));
  const avail = H - M - 8 - y - weeks.length * 7, tot = rowsH.reduce((a, b) => a + b, 0); if (tot > avail) rowsH = rowsH.map(h => h * avail / tot); else if (tot < avail * 0.75) rowsH = rowsH.map(h => Math.min(h * 1.4, h + 15));
  weeks.forEach((w, wi) => {
    for (let i = 0; i < 7; i++) { const d = addJ(w, i), x0 = M + i * cw, inM = d >= per.d1 && d <= per.d2, n = (parJ[d] || []).length, past = d < auj;
      if (!inM) { doc.setFillColor(255, 255, 255); doc.rect(x0, y, cw, 7 + rowsH[wi], "S"); continue; }
      doc.setFillColor(...(n ? NAVY : past ? GREY : LBLUE)); doc.rect(x0, y, cw, 7, "FD");
      doc.setTextColor(...(n ? [255, 255, 255] : [60, 60, 60])); doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
      doc.text(sp(d.slice(8, 10) + "/" + d.slice(5, 7) + (n ? "   ·   " + n + " vidange(s)" : "")), x0 + cw / 2, y + 4.8, { align: "center" });
      doc.setFillColor(...(n ? YEL : past ? LGREY : [255, 255, 255])); doc.rect(x0, y + 7, cw, rowsH[wi], "FD");
      doc.setTextColor(30); doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
      if (past && !n) doc.text("(passé)", x0 + 1, y + 10.5);
      let yy = y + 10.5; for (const x of parJ[d] || []) { const t = doc.splitTextToSize(sp("• " + x.code + " – " + titreCase(x.fam || gpCat(x)) + (x.ret ? " (RETARD)" : "")), cw - 1.5); if (x.ret) doc.setTextColor(180, 35, 24); doc.text(t, x0 + 0.8, yy); doc.setTextColor(30); yy += t.length * lh * (rowsH[wi] < 16 ? 0.85 : 1); } }
    y += 7 + rowsH[wi]; });
  /* ===== page 2 : planning détaillé ===== */
  doc.addPage("a3", "landscape"); bar("PLANNING MENSUEL DES VIDANGES – " + MOIS + (lab ? " – " + lab : ""), M, 11, 15);
  doc.setFillColor(...LBLUE); doc.rect(M, M + 11, W - 2 * M, 6, "F"); doc.setTextColor(40); doc.setFont("helvetica", "italic"); doc.setFontSize(9); doc.text(sp("Chantier : " + chantier), W / 2, M + 15.2, { align: "center" });
  const sem = []; for (const x of L) { const lu = lundiDe(x.dPrev); let s = sem.find(o => o.lu === lu); if (!s) sem.push(s = { lu, L: [] }); s.L.push(x); } sem.sort((a, b) => a.lu.localeCompare(b.lu));
  const clip = lu => { const a = lu < per.d1 ? per.d1 : lu, b = addJ(lu, 6) > per.d2 ? per.d2 : addJ(lu, 6); return [a, b]; }, dm = d => d.slice(8, 10) + "/" + d.slice(5, 7);
  /* encadré des totaux par semaine */
  let bx = M + 60; const by = M + 24, bw = 42;
  for (const s of sem) { const [a, b] = clip(s.lu); doc.setDrawColor(191, 144, 0); doc.setFillColor(255, 230, 153); doc.rect(bx, by, bw, 7, "FD"); doc.setFillColor(255, 242, 204); doc.rect(bx, by + 7, bw, 9, "FD");
    doc.setTextColor(60); doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.text(sp("Semaine " + isoWeek(s.lu) + " (" + a.slice(8, 10) + "–" + dm(b) + ")"), bx + bw / 2, by + 4.6, { align: "center" });
    doc.setFontSize(14); doc.setTextColor(...NAVY); doc.text(String(s.L.length), bx + bw / 2, by + 13.5, { align: "center" }); bx += bw; }
  doc.setDrawColor(143, 170, 220); doc.setFillColor(...LBLUE); doc.rect(W - M - 110, by, 100, 8, "FD"); doc.rect(W - M - 110, by + 8, 100, 8, "FD");
  doc.setTextColor(...NAVY); doc.setFontSize(11.5); doc.text(sp("TOTAL " + MOIS.split(" ")[0] + (lab ? " – " + lab : "")), W - M - 60, by + 5.7, { align: "center" }); doc.setFontSize(15); doc.text(String(L.length), W - M - 60, by + 14, { align: "center" });
  const head = [["N°", "Jour", "Date prévue", "Code", "Engin", "Désignation", "Famille", "Marque / Type", "Unité", "Dérn Compteur", "Prochaine vidange", "Cycle vidange", "Reste", "Moy. / jour", "Priorité", "Date réalisée", "Compteur réalisé", "Visa / Observations"]];
  const body = [], meta = []; let n = 0;
  for (const s of sem) { const [a, b] = clip(s.lu), jA = JOURS_L[(new Date(Date.parse(a)).getUTCDay() + 6) % 7].toLowerCase(), jB = JOURS_L[(new Date(Date.parse(b)).getUTCDay() + 6) % 7].toLowerCase();
    body.push([{ content: sp("SEMAINE " + isoWeek(s.lu) + " – du " + jA + " " + dm(a) + " au " + jB + " " + dm(b) + (s.L.some(x => x.ret) ? " (retards inclus)" : "") + "   ·   " + s.L.length + " vidange(s)"), colSpan: 18 }]); meta.push(null);
    for (const x of s.L.sort((p, q) => q.ret - p.ret || p.dPrev.localeCompare(q.dPrev) || p.code.localeCompare(q.code))) { const v = S.inv.get(x.code) || {}, e = S.engins.get(x.code) || {}, pr = gpPrio(x), cy = gpCycle(x.code, x.cptPrev, x.km);
      body.push([++n, JOURS_L[(new Date(Date.parse(x.dPrev)).getUTCDay() + 6) % 7], fD(x.dPrev), x.code, gpGam(x), gpCat(x), x.fam || "", [v.marque || e.marque, v.type || e.modele].filter(Boolean).join(" / "), x.km ? "km" : "h", x.cpt === null ? "" : nb(x.cpt), nb(x.cptPrev), cy.txt, nb(x.cptPrev - (x.cpt || 0)), nb(Math.round(x.rate * 10) / 10), pr.t, "", "", gpObs(x)].map(sp)); meta.push(pr.c); } }
  if (!L.length) { body.push([{ content: "Aucune vidange prévue sur le mois.", colSpan: 18 }]); meta.push(null); }
  doc.autoTable({ startY: by + 22, head, body, theme: "grid", margin: { left: M, right: M, top: M, bottom: 14 },
    styles: { fontSize: 7.5, cellPadding: 1.3, valign: "middle", lineColor: [143, 170, 220], lineWidth: 0.2, textColor: 30 },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: "bold", halign: "center", fontSize: 7.5 },
    columnStyles: { 0: { cellWidth: 9, halign: "center" }, 1: { cellWidth: 18, halign: "center" }, 2: { cellWidth: 20, halign: "center" }, 3: { cellWidth: 16, halign: "center", fontStyle: "bold", fontSize: 8.5 }, 4: { cellWidth: 30 }, 5: { cellWidth: 30 }, 6: { cellWidth: 34 }, 7: { cellWidth: 30 },
      8: { cellWidth: 10, halign: "center" }, 9: { cellWidth: 18, halign: "center" }, 10: { cellWidth: 18, halign: "center" }, 11: { cellWidth: 16, halign: "center", fontStyle: "bold" }, 12: { cellWidth: 14, halign: "center" }, 13: { cellWidth: 13, halign: "center" },
      14: { cellWidth: 32, halign: "center" }, 15: { cellWidth: 18 }, 16: { cellWidth: 18 }, 17: { cellWidth: "auto", fontSize: 6.8, textColor: [192, 0, 0], fontStyle: "italic" } },
    didParseCell: d => { if (d.section !== "body") return; const m = meta[d.row.index];
      if (d.row.raw.length === 1) { d.cell.styles.fillColor = NAVY; d.cell.styles.textColor = 255; d.cell.styles.fontStyle = "bold"; d.cell.styles.fontSize = 8.5; d.cell.styles.halign = "left"; return; }
      if (d.column.index >= 15) d.cell.styles.fillColor = YEL;
      if (m === "urg") { if (d.column.index < 15) d.cell.styles.fillColor = RED; if (d.column.index < 15) { d.cell.styles.textColor = [156, 0, 6]; d.cell.styles.fontStyle = "bold"; } }
      else if (m === "prio" && d.column.index === 14) { d.cell.styles.fillColor = ORA; d.cell.styles.textColor = [127, 96, 0]; d.cell.styles.fontStyle = "bold"; } } });
  };
  const AK = Object.keys(GP_AT), grp = AK.map(k => [k, L.filter(x => gpAt(x) === k)]).filter(([k, l]) => l.length || k !== "NA");
  grp.forEach(([k, l], gi) => draw(l, GP_AT[k].toUpperCase(), gi === 0));
  const np = doc.getNumberOfPages(); for (let i = 1; i <= np; i++) { doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(110); doc.text("SGTM – Service Matériel", M, H - 6); doc.text(sp("Édité le " + fD(auj)), W / 2, H - 6, { align: "center" }); doc.text("Page " + i + " / " + np, W - M, H - 6, { align: "right" }); }
  doc.save(nom + ".pdf"); }
const GE_PL = { retard: ["En retard", "p-crit"], j7: ["Dans les 7 jours", "p-warn"], j30: ["Dans le mois", "p-acc"], plus: ["Plus tard", "p-ok"], arret: ["Engin à l'arrêt", "p-info"], inconnu: ["Données manquantes", "p-info"] };
function gePlanningHtml(P) {
  const ord = { retard: 0, j7: 1, j30: 2, plus: 3, arret: 4, inconnu: 5 }, f = S.f.gePl || "", L = P.filter(o => !f || o.etat === f).sort((a, b) => ord[a.etat] - ord[b.etat] || (a.date || "9").localeCompare(b.date || "9") || N(a.reste) - N(b.reste));
  const cnt = k => P.filter(o => o.etat === k).length;
  return '<div class="chips" style="margin-bottom:8px">' + Object.entries(GE_PL).map(([k, [t, c]]) => '<button type="button" class="btn small' + (f === k ? " primary" : "") + '" data-act="ge-pl-f" data-id="' + (f === k ? "" : k) + '"><span class="pill ' + c + '">' + nb(cnt(k)) + "</span> " + t + "</button>").join("") + "</div>" +
    table([{ h: "Code", f: o => '<a href="#" data-act="ge-code-go" data-id="' + esc(o.code) + '">' + mono(o.code) + "</a>" }, { h: "Engin", f: o => esc(o.des) }, { h: "Famille", f: o => '<span class="muted">' + esc(o.fam) + "</span>" },
      { h: "Dérn Compteur", n: 1, f: o => o.cpt === null ? "–" : nb(o.cpt) + (o.km ? " km" : " h") + '<br><span class="muted" style="font-size:11px">au ' + fD(o.dRef) + "</span>" + (o.chg ? '<br><span class="pill p-warn" title="Ancien compteur ' + esc(nb(o.chg.avant)) + " → nouveau " + esc(nb(o.chg.apres)) + '">⟲ compteur changé le ' + fD(o.chg.date) + "</span>" : "") },
      { h: "Prochaine vidange", n: 1, f: o => (o.proch ? nb(o.proch) : '<span class="muted">–</span>') + (S.isAdmin ? ' <button type="button" class="btn small" data-act="gp-proch" data-id="' + esc(o.code) + '" title="Modifier le compteur de la prochaine vidange" style="padding:0 6px">✎</button>' : "") + (o.manu ? '<br><span class="pill p-warn" title="Saisie manuelle du ' + fD(o.manu.date) + (o.manu.calc ? " · valeur calculée : " + esc(nb(o.manu.calc)) : "") + '">✎ modifiée</span>' : "") }, { h: "Reste", n: 1, f: o => o.reste === undefined ? "–" : (o.reste <= 0 ? '<b class="reste">dépassée de ' + nb(-o.reste) + "</b>" : nb(o.reste)) },
      { h: "Rythme", n: 1, f: o => (o.rate ? nb(Math.round(o.rate * 10) / 10) + (o.km ? " km" : " h") + "/j" : '<span class="muted">0</span>') + (o.chg ? '<br><span class="muted" style="font-size:11px">' + esc(o.rateSrc) + "</span>" : "") },
      { h: "Date prévue", f: o => o.date ? "<b>" + fD(o.date) + "</b>" + (o.jAuj !== null ? '<br><span class="muted" style="font-size:11px">' + (o.jAuj < 0 ? "il y a " + -o.jAuj + " j" : "dans " + o.jAuj + " j") + "</span>" : "") : '<span class="muted">–</span>' },
      { h: "État", f: o => { const [t, c] = GE_PL[o.etat]; return '<span class="pill ' + c + '">' + t + "</span>"; } },
      { h: "Dernière vidange", f: o => o.dDer ? fD(o.dDer) + '<br><span class="muted" style="font-size:11px">' + (o.der ? "à " + nb(o.der) + " · " : "") + esc(o.src || "") + "</span>" : '<span class="muted">' + esc(o.note || "–") + "</span>" },
      { h: "", f: o => '<button type="button" class="btn small" data-act="ge-gamme" data-id="' + esc(o.code) + '" title="Filtres à préparer">Gamme</button>' }], L, { empty: "Aucun engin dans cette catégorie.", limit: 400 }) +
    '<p class="hint">Date prévue = date du dernier compteur + (prochaine vidange − compteur) ÷ rythme moyen des 3 derniers mois pointés (après un changement de compteur : rythme mesuré sur le nouveau compteur seul, depuis la date du changement). Compteur actuel = fin du dernier reporting, ou compteur plus récent saisi dans Suivi huiles. Une vidange saisie dans Suivi huiles après le dernier reporting remplace la « dernière vidange » : prochaine vidange = son compteur + 500 h (engins à heures) ou + 10 000 km (véhicules), et la vidange sort du planning. « Données manquantes » = pas de compteur de prochaine vidange dans le reporting. Seuls les engins présents dans l\'Inventaire (actuellement sur le projet) sont listés. ⟲ = compteur changé : le planning utilise le nouveau compteur (dernier relevé du mois, et non le plus grand) et la « prochaine vidange » du reporting, qui doit être exprimée sur ce nouveau compteur.</p>'; }
/* ---------- B. réalisation du préventif ----------
   due : le compteur de l'engin a atteint la « prochaine vidange » connue au mois précédent ;
   à temps : une vidange enregistrée dans le mois au plus tard à prochaine vidange + 10 % de l'intervalle */
function gePreventif(ml) {
  const all = GM().map(x => x.mois).sort(), V = geVidanges(all).list, res = [];
  for (const m of ml) { const i = all.indexOf(m); if (i < 1) continue; const prev = all[i - 1], per = GM().find(x => x.mois === m);
    for (const r of GEN().filter(x => x.mois === m)) { const p = GEN().find(x => x.mois === prev && x.code === r.code); if (!p) continue; const due = N(p.proch_vidange) || N(p.vidange_prog); if (!due || r.cpt_fin === null) continue;
      const vid = V.filter(v => v.code === r.code && inPeriod(v.date, per.debut, per.fin)), interval = p.der_vidange ? due - N(p.der_vidange) : 0, lim = due + Math.max(interval * GE_TOL, 0);
      if (N(r.cpt_fin) < due && !vid.length) continue;   /* pas encore due et rien fait */
      const v = vid.sort((a, b) => (a.date || "").localeCompare(b.date || ""))[0], cptV = v ? (N(v.cpt) || N(r.der_vidange)) : null;
      const etat = !v ? "non" : (cptV && cptV > lim ? "tard" : "ok"); res.push({ mois: m, code: r.code, des: r.designation, fam: r.famille, due, cptFin: N(r.cpt_fin), date: v && v.date, cptV, retard: cptV ? cptV - due : null, etat }); } }
  const n = res.length, ok = res.filter(x => x.etat === "ok").length, tard = res.filter(x => x.etat === "tard").length, rets = res.filter(x => x.retard !== null && x.retard > 0).map(x => x.retard);
  return { res, n, ok, tard, non: n - ok - tard, taux: n ? ok / n : null, tauxFait: n ? (ok + tard) / n : null, retardMoy: rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : null, possible: ml.some(m => all.indexOf(m) > 0) }; }
function gePreventifHtml(B, P) {
  const suivis = P.filter(o => o.etat !== "inconnu"), ajour = suivis.filter(o => o.etat !== "retard").length;
  let h = '<div class="kpis">' + kpi("Taux de réalisation à temps", B.taux === null ? "–" : pct(B.taux), B.taux !== null && B.taux < .9 ? "warn" : "") + kpi("Vidanges dues", nb(B.n)) + kpi("Faites à temps", nb(B.ok)) + kpi("Faites en retard", nb(B.tard), B.tard ? "warn" : "") + kpi("Non faites", nb(B.non), B.non ? "crit" : "") +
    kpi("Retard moyen", B.retardMoy === null ? "–" : nb(Math.round(B.retardMoy)) + " h", "txt") + kpi("Conformité à ce jour", suivis.length ? pct(ajour / suivis.length) : "–", "acc") + "</div>";
  if (!B.possible) h += '<div class="banner info">Le taux de réalisation compare chaque mois à la « prochaine vidange » du mois précédent : choisissez une période d\'au moins deux mois, dont le premier a ses colonnes de vidange (réimportez les anciens mois si besoin). La « conformité à ce jour » (engins non en retard ÷ engins suivis) est déjà calculée.</div>';
  return h + table([{ h: "Mois", f: x => esc(moisTxt(x.mois)) }, { h: "Code", f: x => '<a href="#" data-act="ge-code-go" data-id="' + esc(x.code) + '">' + mono(x.code) + "</a>" }, { h: "Engin", f: x => esc(x.des) }, { h: "Vidange due à", n: 1, f: x => nb(x.due) },
    { h: "Compteur fin de mois", n: 1, f: x => nb(x.cptFin) }, { h: "Réalisée le", f: x => x.date ? fD(x.date) : '<span class="muted">–</span>' }, { h: "à", n: 1, f: x => x.cptV ? nb(x.cptV) : "–" },
    { h: "Écart", n: 1, f: x => x.retard === null ? "–" : (x.retard > 0 ? '<span class="' + (x.etat === "tard" ? "reste" : "") + '">+' + nb(x.retard) + "</span>" : nb(x.retard)) },
    { h: "Résultat", f: x => x.etat === "ok" ? '<span class="pill p-ok">À temps</span>' : x.etat === "tard" ? '<span class="pill p-warn">En retard</span>' : '<span class="pill p-crit">Non faite</span>' }],
    B.res.slice().sort((a, b) => ({ non: 0, tard: 1, ok: 2 }[a.etat] - { non: 0, tard: 1, ok: 2 }[b.etat]) || a.code.localeCompare(b.code)), { empty: "Aucune vidange due sur la période.", limit: 400 }) +
    '<p class="hint">Vidange due = le compteur a atteint la « prochaine vidange » indiquée le mois précédent. À temps = vidange faite au plus tard à cette valeur + 10 % de l\'intervalle de vidange. Taux de réalisation = faites à temps ÷ dues (objectif ≥ 90 %).</p>'; }
/* ---------- D. consommation d'huile par heure de marche (Suivi huiles ÷ reporting) ---------- */
function geHuileH(ml, rows) {
  const per = ml.map(m => GM().find(x => x.mois === m)), by = new Map();
  for (const r of rows) { if (geKm(r)) continue; const o = by.get(r.code) || { code: r.code, des: r.designation, fam: r.famille, h: 0, l: 0, n: 0 }; o.h += N(r.hm); by.set(r.code, o); }
  let lTot = 0; for (const c of S.hCon.values()) { const p = per.find(x => inPeriod(c.date, x.debut, x.fin)); if (!p) continue; const o = by.get(c.engin); lTot += c.qte; if (!o) continue; o.l += c.qte; o.n++; }
  const L = [...by.values()].filter(o => o.l > 0), H = L.reduce((t, o) => t + o.h, 0), Lh = L.reduce((t, o) => t + o.l, 0);
  L.forEach(o => { o.r = o.h > 0 ? o.l / o.h * 100 : null; });
  const fams = new Map(); for (const o of L) { const f = fams.get(o.fam) || { fam: o.fam, h: 0, l: 0, n: 0, list: [] }; f.h += o.h; f.l += o.l; f.n++; f.list.push(o); fams.set(o.fam, f); }
  for (const f of fams.values()) { f.r = f.h > 0 ? f.l / f.h * 100 : null; const rs = f.list.map(o => o.r).filter(v => v !== null).sort((a, b) => a - b); f.med = rs.length ? rs[Math.floor(rs.length / 2)] : null; }
  for (const o of L) { const f = fams.get(o.fam); o.ecart = o.r !== null && f.med ? o.r / f.med : null; }
  return { L, fams: [...fams.values()], r: H > 0 ? Lh / H * 100 : null, lTot, any: lTot > 0 }; }
function geHuileHtml(D) {
  if (!D.any) return '<div class="banner info">Aucune consommation d\'huile saisie (Suivi huiles → Consommation engins) pendant la période des reportings choisis. Vos consommations commencent fin octobre 2026 : <b>ajoutez les reportings d\'octobre et de novembre 2026</b> pour calculer ce ratio.</div>';
  return '<div class="kpis">' + kpi("Huile par 100 h de marche", D.r === null ? "–" : nb(Math.round(D.r * 10) / 10) + " L", "txt") + kpi("Engins suivis", nb(D.L.length)) + kpi("Engins anormaux (> 2× la médiane)", nb(D.L.filter(o => o.ecart && o.ecart > 2).length), D.L.some(o => o.ecart > 2) ? "crit" : "") + "</div>" +
    "<h4>Par famille</h4>" + table([{ h: "Famille", f: f => "<b>" + esc(f.fam) + "</b>" }, { h: "Engins", n: 1, f: f => nb(f.n) }, { h: "Huile", n: 1, f: f => L_(f.l) }, { h: "Heures", n: 1, f: f => nb(Math.round(f.h)) + " h" }, { h: "L / 100 h", n: 1, f: f => f.r === null ? "–" : "<b>" + nb(Math.round(f.r * 10) / 10) + "</b>" }, { h: "Médiane engins", n: 1, f: f => f.med === null ? "–" : nb(Math.round(f.med * 10) / 10) }], D.fams.sort((a, b) => N(b.r) - N(a.r))) +
    "<h4>Par engin</h4>" + table([{ h: "Code", f: o => '<a href="#" data-act="ge-code-go" data-id="' + esc(o.code) + '">' + mono(o.code) + "</a>" }, { h: "Engin", f: o => esc(o.des) }, { h: "Famille", f: o => '<span class="muted">' + esc(o.fam) + "</span>" }, { h: "Huile", n: 1, f: o => L_(o.l) + ' <span class="muted">(' + o.n + ")</span>" }, { h: "Heures", n: 1, f: o => nb(Math.round(o.h)) + " h" },
      { h: "L / 100 h", n: 1, f: o => o.r === null ? '<span class="muted">0 h pointée</span>' : "<b>" + nb(Math.round(o.r * 10) / 10) + "</b>" }, { h: "vs famille", f: o => o.ecart === null ? "–" : (o.ecart > 2 ? '<span class="pill p-crit">× ' + nb(Math.round(o.ecart * 10) / 10) + " – à contrôler</span>" : o.ecart > 1.5 ? '<span class="pill p-warn">× ' + nb(Math.round(o.ecart * 10) / 10) + "</span>" : '<span class="pill p-ok">normal</span>') }],
      D.L.sort((a, b) => N(b.ecart) - N(a.ecart)), { limit: 400 }) +
    '<p class="hint">L / 100 h = litres saisis dans Suivi huiles (toutes huiles, vidanges + remises à niveau + fuites) ÷ heures de marche du reporting, sur les mêmes dates. Un engin à plus de 2 fois la médiane de sa famille est signalé : fuite, usure ou erreur de saisie à vérifier. Véhicules (compteur en km) exclus.</p>'; }
/* fiche d'une famille d'engins sur la période */
function geFamille(fam, ml, rowsAll, pansAll, Vall) {
  const R = rowsAll.filter(r => (r.famille || "Autre") === fam), cs = new Set(R.map(r => r.code)), pans = pansAll.filter(p => cs.has(p.code)), A = geAgg(R, pans), vid = Vall.list.filter(v => cs.has(v.code)), d1 = Vall.d1, d2 = Vall.d2;
  const oil = [...S.hCon.values()].filter(c => cs.has(c.engin) && inPeriod(c.date, d1, d2)), oilAll = [...S.hCon.values()].filter(c => cs.has(c.engin));
  const eng = [...cs].map(c => { const X = R.filter(r => r.code === c), a = geAgg(X, pans.filter(p => p.code === c)), l = X[X.length - 1] || {}; a.code = c; a.des = l.designation; a.marque = l.marque; a.type = l.type; a.km = geKm(l); a.vid = vid.filter(v => v.code === c).length; a.oil = oil.filter(o => o.engin === c).reduce((t, o) => t + o.qte, 0); return a; })
    .sort((a, b) => (b.P - a.P) || a.code.localeCompare(b.code));
  let h = '<div style="margin-top:12px"><div class="card-head"><span class="code" style="font-size:24px">' + esc(fam) + '</span><span class="desc">' + cs.size + " engin(s)</span></div>";
  h += '<div class="kpis">' + kpi("Disponibilité", pct(A.dispo), A.dispo !== null && A.dispo < .85 ? "warn" : "") + kpi("Exploitation", pct(A.expl), "acc") + kpi("Taux de panne", pct(A.panne), A.panne > .1 ? "crit" : "") + kpi("MTBF", geMtbf(A), "txt") + kpi("MTTR", A.mttr === null ? "–" : nb(Math.round(A.mttr * 10) / 10) + " j", "txt") +
    kpi("Pannes déclarées", nb(A.np), A.np ? "crit" : "") + kpi("Jours en panne", nb(A.P), A.P ? "crit" : "") + (A.hm ? kpi("Heures de marche", nb(Math.round(A.hm)) + " h", "txt") : "") + (A.km ? kpi("Km parcourus", nb(Math.round(A.km)) + " km", "txt") : "") +
    kpi("Vidanges réalisées", nb(vid.length)) + kpi("Huile consommée (période)", L_(oil.reduce((t, c) => t + c.qte, 0)), "txt") + kpi("Huile consommée (toutes dates)", L_(oilAll.reduce((t, c) => t + c.qte, 0)), "txt") + "</div>";
  h += geLegend() + '<div style="margin-bottom:12px">' + geStack(A) + "</div>";
  if (ml.length > 1) { const pts = ml.map(m => { const a = geAgg(R.filter(r => r.mois === m), []); return { label: m, labelHtml: esc(moisTxt(m)), v: a.dispo === null ? 0 : Math.round(a.dispo * 1000) / 10 }; });
    h += "<h4>Disponibilité mois par mois</h4>" + hBars(pts, { fmt: v => nb(v) + " %" }); }
  h += "<h4>Engins de la famille</h4>" + table([{ h: "Code", f: a => '<a href="#" data-act="ge-code-go" data-id="' + esc(a.code) + '">' + mono(a.code) + "</a>" }, { h: "Désignation", f: a => esc(a.des) }, { h: "Marque / type", f: a => esc([a.marque, a.type].filter(Boolean).join(" ")) }, { h: "Répartition", f: a => geStack(a) },
    { h: "Marche", n: 1, f: a => nb(a.M) }, { h: "Panne", n: 1, f: a => a.P ? '<span class="reste">' + nb(a.P) + "</span>" : "0" }, { h: "Dispo.", n: 1, f: a => pct(a.dispo) }, { h: "Exploit.", n: 1, f: a => pct(a.expl) },
    { h: "Heures / km", n: 1, f: a => a.km ? nb(Math.round(a.km)) + " km" : nb(Math.round(a.hm)) + " h" }, { h: "Pannes", n: 1, f: a => nb(a.np) }, { h: "Vidanges", n: 1, f: a => nb(a.vid) }, { h: "Huile (L)", n: 1, f: a => a.oil ? nb(a.oil) : '<span class="muted">–</span>' }], eng, { limit: 300 });
  h += "<h4>Pannes de la famille</h4>" + table([{ h: "Code", f: p => mono(p.code) }, { h: "Début", f: p => fD(p.debut) }, { h: "Fin", f: p => p.en_cours ? '<span class="pill p-crit">en cours</span>' : fD(p.fin) }, { h: "Durée", n: 1, f: p => p.duree === null ? "–" : nb(p.duree) + " j" }, { h: "Motif", f: p => esc(p.description) }, { h: "N° DA", f: p => mono(p.num_da) }],
    pans.slice().sort((a, b) => (b.en_cours - a.en_cours) || N(b.duree) - N(a.duree)), { empty: "Aucune panne déclarée." });
  return h + "</div>";
}
function geFiche(code, ml) {
  const all = GEN().filter(r => r.code === code).sort((a, b) => a.mois.localeCompare(b.mois)); if (!all.length) return '<div class="banner crit" style="margin-top:10px">Code « ' + esc(code) + " » absent des reportings importés.</div>";
  const R = all.filter(r => ml.includes(r.mois)), last = all[all.length - 1], e = S.engins.get(code) || {}, pans = gePannes(ml, code), A = geAgg(R, pans), V = geVidanges(ml, code), d1 = V.d1, d2 = V.d2;
  /* huiles : consommations saisies dans Suivi huiles → Consommation engins (période du reporting + total toutes dates) */
  const oilAll = [...S.hCon.values()].filter(c => c.engin === code), oil = oilAll.filter(c => inPeriod(c.date, d1, d2)), sq = (L, hu) => L.filter(c => c.huile === hu).reduce((t, c) => t + c.qte, 0);
  const byH = [...new Set(oilAll.map(c => c.huile))].map(hu => ({ hu, q: sq(oil, hu), n: oil.filter(c => c.huile === hu).length, qa: sq(oilAll, hu), na: oilAll.filter(c => c.huile === hu).length, last: oilAll.filter(c => c.huile === hu).map(c => c.date).sort().slice(-1)[0] })).sort((a, b) => b.qa - a.qa);
  const sor = [...S.sorties.values()].filter(s => s.engin === code && inPeriod(s.date, d1, d2)), daN = S.canDA && typeof daNonTraitees === "function" ? daNonTraitees(code).length : 0;
  const chip = (l, v) => '<span class="chip">' + l + " <b>" + esc(v || "–") + "</b></span>";
  let h = '<div style="margin-top:12px"><div class="card-head"><span class="code">' + esc(code) + '</span><span class="desc">' + esc(last.designation || e.designation || "") + "</span></div>";
  h += '<div class="chips" style="margin-bottom:10px">' + chip("Famille", last.famille) + chip("Catégorie", last.categorie) + chip("Marque", last.marque || e.marque) + chip("Type", last.type || e.modele) + chip("N° de série", last.serie || e.serie) + chip("Entrée chantier", fD(last.date_entree)) + (last.date_sortie ? chip("Sortie", fD(last.date_sortie)) : "") + "</div>";
  h += '<div class="kpis">' + (geKm(last) ? kpi("Km parcourus", nb(Math.round(A.km)) + " km", "txt") : kpi("Heures travaillées", nb(Math.round(A.hm)) + " h", "txt")) + kpi("Jours de marche", nb(A.M)) + kpi("Jours en panne", nb(A.P), A.P ? "crit" : "") + kpi("Disponibilité", pct(A.dispo)) + kpi("Exploitation", pct(A.expl), "acc") + kpi("Taux de panne", pct(A.panne), A.panne > .1 ? "crit" : "") +
    kpi("MTBF", geMtbf(A), "txt") + kpi("MTTR", A.mttr === null ? "–" : nb(Math.round(A.mttr * 10) / 10) + " j", "txt") + kpi("Vidanges réalisées", nb(V.list.length)) + kpi("Huile consommée (période)", L_(oil.reduce((t, c) => t + c.qte, 0)), "txt") + kpi("Huile consommée (toutes dates)", L_(oilAll.reduce((t, c) => t + c.qte, 0)), "txt") + kpi("Filtres / PDR sortis", nb(sor.reduce((t, s) => t + N(s.qte), 0))) + (S.canDA ? kpi("Articles DA en attente", nb(daN), daN ? "warn" : "") : "") + "</div>";
  const PO = typeof gePlanning === "function" ? gePlanning().find(o => o.code === last.code) : null;
  if (PO && PO.cpt !== null && PO.proch) { const u = PO.km ? " km" : " h", reste = PO.proch - PO.cpt;
    h += '<div class="banner ' + (reste <= 50 ? "crit" : "info") + '">Dernier compteur saisi : <b>' + nb(PO.cpt) + u + "</b> le " + fD(PO.dRef) + ' <span class="muted">(' + esc(PO.cptSrc || "") + ")</span> · prochaine vidange à <b>" + nb(PO.proch) + u + "</b>" + (PO.manu ? " (✎ modifiée)" : "") + ' <button type="button" class="btn small" data-act="gp-proch" data-id="' + esc(PO.code) + '" title="Modifier le compteur de la prochaine vidange" style="padding:0 6px">✎ Modifier</button>' + " → " + (reste <= 0 ? "<b>dépassée de " + nb(-reste) + "</b>" : "reste " + nb(reste)) +
      (PO.dDer ? " · dernière vidange le " + fD(PO.dDer) + (PO.der ? " à " + nb(PO.der) : "") : "") + (PO.chg ? ' <span class="pill p-warn">⟲ compteur changé</span>' : "") + "</div>"; }
  else if (last.proch_vidange && last.cpt_fin !== null) { const reste = last.proch_vidange - last.cpt_fin; h += '<div class="banner ' + (reste <= 0 ? "crit" : reste <= 50 ? "crit" : "info") + '">Compteur fin ' + esc(moisTxt(last.mois)) + " : <b>" + nb(last.cpt_fin) + "</b> · prochaine vidange à <b>" + nb(last.proch_vidange) + "</b> → " + (reste <= 0 ? "<b>dépassée de " + nb(-reste) + "</b>" : "reste " + nb(reste)) + (last.date_vidange ? " · dernière vidange le " + fD(last.date_vidange) + (last.der_vidange ? " à " + nb(last.der_vidange) : "") : "") + "</div>"; }
  { const pl = gePlanning().find(o => o.code === code), hh = geHuileH(ml, GEN().filter(x => ml.includes(x.mois))).L.find(o => o.code === code);
    if (pl && pl.etat !== "inconnu") { const [t, c] = GE_PL[pl.etat]; h += '<div class="banner ' + (pl.etat === "retard" ? "crit" : pl.etat === "j7" ? "crit" : "info") + '">🛢 Prochaine vidange : <span class="pill ' + c + '">' + t + "</span> " + (pl.date ? "prévue le <b>" + fD(pl.date) + "</b>" : "") + " (compteur " + nb(pl.cpt) + " au " + fD(pl.dRef) + ", rythme " + nb(Math.round(pl.rate * 10) / 10) + (pl.km ? " km" : " h") + '/j) · <a href="#" data-act="ge-gamme" data-id="' + esc(code) + '">voir la gamme</a></div>'; }
    if (hh && hh.r !== null) h += '<div class="banner ' + (hh.ecart > 2 ? "crit" : "info") + '">Huile : <b>' + nb(Math.round(hh.r * 10) / 10) + " L / 100 h</b> de marche sur la période" + (hh.ecart ? " (× " + nb(Math.round(hh.ecart * 10) / 10) + " la médiane de la famille" + (hh.ecart > 2 ? " – à contrôler" : "") + ")" : "") + "</div>"; }
  { const ch = all.filter(r => r.cpt_changes && r.cpt_changes.length).flatMap(r => r.cpt_changes);
    if (ch.length) h += '<div class="banner info">⟲ Changement de compteur : ' + ch.map(c => "le <b>" + fD(c.date) + "</b> (ancien " + nb(c.avant) + " → nouveau " + nb(c.apres) + ")").join(" ; ") + ". Les heures du mois additionnent l'ancien et le nouveau compteur ; le suivi de vidange repart sur le nouveau compteur.</div>"; }
  /* calendrier des états jour par jour */
  h += "<h4>Pointage jour par jour</h4>" + geLegend() + R.map(r => { const per = GM().find(x => x.mois === r.mois) || {}; let d = per.debut ? new Date(per.debut + "T00:00:00Z") : null;
    return '<div class="gcal"><span class="gcal-m">' + esc(moisTxt(r.mois)) + "</span>" + (r.etats || []).map(([s, c]) => { const ds = d ? d.toISOString().slice(0, 10) : ""; if (d) d = new Date(d.getTime() + 864e5); const k = s === "p" ? "P" : s;
      return '<i title="' + esc(fD(ds) + " : " + (GE_ETATS[k] ? GE_ETATS[k][0] : (s || "non pointé")) + (c ? " · compteur " + nb(c) : "")) + '" style="background:' + (GE_ETATS[k] ? GE_ETATS[k][1] : "transparent") + '">' + (+ds.slice(8) || "") + "</i>"; }).join("") + "</div>"; }).join("");
  h += "<h4>Mois par mois</h4>" + table([{ h: "Mois", f: r => esc(moisTxt(r.mois)) }, { h: "Marche", n: 1, f: r => nb(r.j_m) }, { h: "Arrêt fact.", n: 1, f: r => nb(r.j_af) }, { h: "Arrêt non fact.", n: 1, f: r => nb(r.j_anf) }, { h: "Panne", n: 1, f: r => r.j_panne ? '<span class="reste">' + nb(r.j_panne) + "</span>" : "0" }, { h: "Transfert", n: 1, f: r => nb(r.j_tr) },
    { h: "Jours facturés", n: 1, f: r => nb(r.j_factures) }, { h: geKm(last) ? "Km" : "Heures marche", n: 1, f: r => nb(r.hm) }, { h: "Compteur", n: 1, f: r => r.cpt_fin === null ? "–" : nb(r.cpt_fin) }, { h: "Disponibilité", n: 1, f: r => pct(geAgg([r], []).dispo) }, { h: "Exploitation", n: 1, f: r => pct(geAgg([r], []).expl) }], R);
  h += '<div class="grid2"><div class="panel"><h3>Pannes et motifs <small>' + pans.length + "</small></h3>" + table([{ h: "Début", f: p => fD(p.debut) }, { h: "Fin", f: p => p.en_cours ? '<span class="pill p-crit">en cours</span>' : fD(p.fin) }, { h: "Durée", n: 1, f: p => p.duree === null ? "–" : nb(p.duree) + " j" }, { h: "Motif", f: p => esc(p.description) }, { h: "N° DA", f: p => mono(p.num_da) }], pans, { empty: "Aucune panne déclarée." }) + "</div>";
  h += '<div class="panel"><h3>Huiles consommées <small>Suivi huiles → Consommation engins</small></h3>' + table([{ h: "Huile", f: o => "<b>" + esc(o.hu) + "</b>" }, { h: "Période " + fD(d1).slice(0, 5) + " → " + fD(d2).slice(0, 5), n: 1, f: o => o.q ? L_(o.q) + ' <span class="muted">(' + o.n + ")</span>" : '<span class="muted">–</span>' },
    { h: "Toutes dates", n: 1, f: o => "<b>" + L_(o.qa) + '</b> <span class="muted">(' + o.na + ")</span>" }, { h: "Dernière conso", f: o => fD(o.last) }], byH, { empty: "Aucune consommation saisie pour cet engin dans Suivi huiles." }) +
    '<p class="hint" style="margin:6px 0 0">Entre parenthèses : nombre d\'interventions. La période est celle des reportings choisis.</p>' +
    "<h4>Vidanges</h4>" + table([{ h: "Date", f: v => fD(v.date) }, { h: "Source", f: v => esc(v.src) }, { h: "Détail", f: v => v.huile ? esc(v.huile) + " · " + L_(v.qte) : (v.cpt ? "compteur " + nb(v.cpt) : "") }], V.list, { empty: "Aucune vidange sur la période." }) + "</div></div>";
  if (sor.length) h += "<h4>Filtres et PDR sortis du magasin</h4>" + table([{ h: "Date", f: s => fD(s.date) }, { h: "Catégorie", f: s => esc(catLbl(s.cat)) }, { h: "Référence", f: s => mono(s.ref) }, { h: "Qté", n: 1, f: s => nb(s.qte) }, { h: "Intervention", f: s => esc(s.intervention) }, { h: "Engin initial", f: s => mono(s.enginInit) }], sor.sort((a, b) => (b.date || "").localeCompare(a.date || "")));
  return h + "</div>";
}
function geListForm() { const L = GE.mois.slice().sort((a, b) => b.mois.localeCompare(a.mois));
  const ov = modal("Reportings importés", table([{ h: "Mois", f: m => "<b>" + esc(moisTxt(m.mois)) + "</b>" }, { h: "Période", f: m => fD(m.debut) + " → " + fD(m.fin) }, { h: "Engins", n: 1, f: m => nb(m.nb_engins) }, { h: "Pannes", n: 1, f: m => nb(GE.pan.filter(p => p.mois === m.mois).length) }, { h: "Fichier", f: m => '<span class="muted">' + esc(m.fichier || "") + "</span>" }, { h: "Copie conservée", f: m => m.fichier_path ? '<span class="pill p-ok">oui</span>' : '<span class="pill p-warn" title="Réimportez ce mois une fois pour conserver le fichier">non</span>' },
    { h: "Vidanges lues", n: 1, f: m => nb(GE.eng.filter(r => r.mois === m.mois && r.date_vidange).length) }, { h: "Importé le", f: m => fDT(m.created_at) },
    { h: "", f: m => '<div class="rowact">' + (m.fichier_path ? '<button type="button" class="btn small" data-ge-re="' + m.mois + '">Relire</button><button type="button" class="btn small" data-ge-dl="' + m.mois + '">Fichier</button>' : "") + '<button type="button" class="btn small danger" data-ge-del="' + m.mois + '">Supprimer</button></div>' }], L, { empty: "Aucun reporting." }) +
    '<div class="actions" style="justify-content:flex-start;margin-top:10px"><button type="button" class="btn primary" data-ge-re="*"' + (L.some(m => m.fichier_path) ? "" : " disabled") + '>Relire tous les fichiers conservés</button><span class="hint">Recalcule les mois à partir des fichiers gardés, sans les recharger. Les mois sans copie doivent être réimportés une fois.</span></div>', async () => {}, "Fermer", true);
  ov.querySelector("#mf-cancel").hidden = true;
  ov.addEventListener("click", async e => {
    const r = e.target.closest("[data-ge-re]"); if (r) { const k = r.dataset.geRe, list = k === "*" ? L.filter(m => m.fichier_path) : L.filter(m => m.mois === k); ov.remove(); toast("Relecture de " + list.length + " fichier(s)…"); return geReread(list); }
    const d = e.target.closest("[data-ge-dl]"); if (d) { const m = L.find(x => x.mois === d.dataset.geDl); const { data, error } = await sb.storage.from("reporting").download(m.fichier_path); if (error) return toast(errMsg(error)); return saveBlob(data, m.fichier || "reporting.xlsx"); }
    const b = e.target.closest("[data-ge-del]"); if (!b) return; const m = b.dataset.geDel; ov.remove();
    confirmBox("Supprimer le reporting de " + moisTxt(m) + " (engins, pannes, mouvements et copie du fichier) ?", async () => { const x = L.find(y => y.mois === m); if (x && x.fichier_path) await sb.storage.from("reporting").remove([x.fichier_path]); await must(sb.from("rep_mois").delete().eq("mois", m)); await geLoad(true); toast("Reporting de " + moisTxt(m) + " supprimé."); }); }); }

/* ---------- Inventaire : engins actuellement sur le chantier (la feuille Engins garde la nomenclature de tous les engins passés sur le projet) ---------- */
const mapINV = r => ({ code: String(r.code), chantier: r.chantier || "", famille: r.famille || "", gamme: r.gamme || "", categorie: r.categorie || "", marque: r.marque || "", type: r.type || "", serie: r.serie || "", dateEntree: r.date_entree, obs: r.obs || "" });
const invRow = o => ({ code: o.code, chantier: o.chantier || S.params.nom_chantier || null, famille: o.famille || null, gamme: o.gamme || null, categorie: o.categorie || null, marque: o.marque || null, type: o.type || null, serie: o.serie || null, date_entree: o.dateEntree || null, obs: o.obs || null });
const invMatch = (o, q) => !q || norm([o.code, o.famille, o.gamme, o.categorie, o.marque, o.type, o.serie].join(" ")).includes(q);
const INV_TABLE = r => table([{ h: "Code", f: o => mono(o.code) }, { h: "Famille", f: o => esc(o.famille) }, { h: "Gamme", f: o => esc(o.gamme) }, { h: "Catégorie", f: o => esc(o.categorie) }, { h: "Marque", f: o => esc(o.marque) }, { h: "Type", f: o => esc(o.type) }, { h: "N° série", f: o => '<span style="font-size:12px">' + esc(o.serie) + "</span>" },
      { h: "Date d'entrée", f: o => fD(o.dateEntree) }, { h: "", f: o => S.isAdmin ? '<div class="rowact"><button class="btn small" data-act="inv-edit" data-id="' + esc(o.code) + '">Modifier</button><button class="btn small danger" data-act="inv-del" data-id="' + esc(o.code) + '" title="L\'engin a quitté le chantier : il reste dans la nomenclature Engins">Sortir</button></div>' : "" }], r, { empty: "Aucun engin.", limit: 500 });
VIEWS.inventaire = { title: "Inventaire",
  tools: () => '<div class="tools">' + searchF("inv-q", S.f.invQ, "Code, famille, marque, type, série…") + field("inv-fam", "Famille", '<select id="inv-fam"><option value="">Toutes</option>' + [...new Set([...S.inv.values()].map(o => o.famille).filter(Boolean))].sort().map(f => "<option" + (f === S.f.invFam ? " selected" : "") + ">" + esc(f) + "</option>").join("") + "</select>") +
    '<span class="grow"></span><button class="btn" data-act="inv-xls">Exporter Excel</button>' + (S.isAdmin ? '<button class="btn" data-act="inv-imp">Importer l\'inventaire (Excel)</button><button class="btn primary" data-act="inv-new">+ Ajouter un engin</button>' : "") + "</div>",
  bind() { $("#inv-q").oninput = e => { S.f.invQ = e.target.value; render(); }; $("#inv-fam").onchange = e => { S.f.invFam = e.target.value; render(); }; },
  rows() { const q = norm(S.f.invQ || ""); return [...S.inv.values()].filter(o => (!S.f.invFam || o.famille === S.f.invFam) && invMatch(o, q)).sort((a, b) => a.famille.localeCompare(b.famille) || a.code.localeCompare(b.code, undefined, { numeric: true })); },
  body() { const r = this.rows(), all = [...S.inv.values()], fams = [...new Set(all.map(o => o.famille || "Autre"))].map(f => ({ label: f, labelHtml: esc(f), v: all.filter(o => (o.famille || "Autre") === f).length })).sort((a, b) => b.v - a.v);
    const sansFiche = all.filter(o => !S.engins.has(o.code)).length;
    let h = '<div class="kpis">' + kpi("Engins sur le chantier", nb(all.length), "acc") + kpi("Familles", nb(fams.length)) + kpi("Entrés ce mois-ci", nb(all.filter(o => (o.dateEntree || "").slice(0, 7) === today().slice(0, 7)).length)) + kpi("Engins passés sur le projet (nomenclature)", nb(S.engins.size), "txt") + "</div>";
    if (sansFiche) h += '<div class="banner crit">' + sansFiche + " engin(s) de l'inventaire n'ont pas de fiche dans Engins.</div>";
    h += '<div class="panel"><h3>Liste <small>' + r.length + " engin(s)</small></h3>" + INV_TABLE(r) + "</div>";
    h += '<div class="panel"><h3>Engins par famille</h3>' + hBars(fams, { fmt: v => nb(v) }) + "</div>";

    return h; } };
function invForm(o) { const isNew = !o; o = o || { code: "", famille: "", gamme: "", categorie: "", marque: "", type: "", serie: "", dateEntree: today(), obs: "" };
  const fams = [...new Set([...S.inv.values()].map(x => x.famille).filter(Boolean))].sort(), gams = [...new Set([...S.inv.values()].map(x => x.gamme).filter(Boolean))].sort();
  modal(isNew ? "Ajouter un engin à l'inventaire" : "Modifier – engin " + o.code, '<div class="fgrid">' + F("iv-code", "Code engin *", '<input id="iv-code" value="' + esc(o.code) + '"' + (isNew ? "" : " readonly") + ' list="dl-engins">') + F("iv-date", "Date d'entrée", '<input id="iv-date" type="date" value="' + esc(o.dateEntree || "") + '">') +
    F("iv-fam", "Famille", '<input id="iv-fam" list="dl-iv-fam" value="' + esc(o.famille) + '"><datalist id="dl-iv-fam">' + fams.map(f => '<option value="' + esc(f) + '">').join("") + "</datalist>") + F("iv-gam", "Gamme", '<input id="iv-gam" list="dl-iv-gam" value="' + esc(o.gamme) + '"><datalist id="dl-iv-gam">' + gams.map(f => '<option value="' + esc(f) + '">').join("") + "</datalist>") +
    F("iv-cat", "Catégorie", '<input id="iv-cat" value="' + esc(o.categorie) + '">') + F("iv-mar", "Marque", '<input id="iv-mar" value="' + esc(o.marque) + '">') + F("iv-typ", "Type", '<input id="iv-typ" value="' + esc(o.type) + '">') + F("iv-ser", "N° de série", '<input id="iv-ser" value="' + esc(o.serie) + '">') + "</div>" +
    (isNew ? '<p class="hint">Si le code n\'existe pas dans Engins, sa fiche y est créée automatiquement (nomenclature).</p>' : ""),
    async ov => { const code = fv(ov, "iv-code"); if (!/^\d{3,7}$/.test(code)) return "Code engin invalide."; if (isNew && S.inv.has(code)) return "Cet engin est déjà dans l'inventaire.";
      const x = { code, famille: fv(ov, "iv-fam"), gamme: fv(ov, "iv-gam"), categorie: fv(ov, "iv-cat"), marque: fv(ov, "iv-mar"), type: fv(ov, "iv-typ"), serie: fv(ov, "iv-ser"), dateEntree: fv(ov, "iv-date") || null, chantier: o.chantier };
      const r = isNew ? await must(sb.from("inventaire").insert(invRow(x)).select().single()) : (await must(sb.from("inventaire").update(Object.assign(invRow(x), { updated_at: new Date().toISOString(), updated_by: S.uid })).eq("code", code).select()))[0];
      S.inv.set(code, mapINV(r)); await invEnsureEngins([x]); schedule(); toast("Engin " + code + (isNew ? " ajouté à l'inventaire." : " modifié.")); }, "Enregistrer"); }
/* chaque engin de l'inventaire doit exister dans la nomenclature Engins */
async function invEnsureEngins(list) { const miss = list.filter(x => !S.engins.has(x.code)); if (!miss.length) return 0;
  const rows = await must(sb.from("engins").insert(miss.map(x => ({ code: x.code, designation: x.famille || x.gamme || null, marque: x.marque || null, modele: x.type || null, serie: x.serie || null }))).select());
  rows.forEach(r => S.engins.set(String(r.code), mapG(r))); return rows.length; }
function invImportForm() {
  let L = null;
  const ov = modal("Importer l'inventaire (Excel)", '<p class="muted" style="margin-top:0">Fichier avec les colonnes CODE, FAMILLE_ENGIN, GAMME_ENGIN, CATEGORIE, MARQUE, TYPE, SERIE, DATE ENTREE. L\'inventaire actuel est <b>remplacé</b> par ce fichier : les engins absents du fichier quittent l\'inventaire mais restent dans la nomenclature Engins.</p>' +
    F("iv-file", "Fichier Excel *", '<input id="iv-file" type="file" accept=".xlsx,.xls">') + '<div id="iv-prev"></div>',
    async () => { if (!L || !L.length) return "Choisissez un fichier valide.";
      const old = [...S.inv.keys()].filter(c => !L.some(x => x.code === c));
      if (old.length) for (let i = 0; i < old.length; i += 100) await must(sb.from("inventaire").delete().in("code", old.slice(i, i + 100)).select("code"));
      const up = await must(sb.from("inventaire").upsert(L.map(invRow)).select()); S.inv = new Map(up.map(r => [String(r.code), mapINV(r)]));
      const nE = await invEnsureEngins(L); schedule(); toast("Inventaire importé : " + up.length + " engin(s)" + (old.length ? ", " + old.length + " sorti(s) de l'inventaire" : "") + (nE ? ", " + nE + " fiche(s) créée(s) dans Engins" : "") + "."); }, "Remplacer l'inventaire", true);
  ov.querySelector("#iv-file").addEventListener("change", async e => { const f = e.target.files[0], box = ov.querySelector("#iv-prev"); L = null; box.innerHTML = ""; if (!f) return;
    try { const wb = XLSX.read(await f.arrayBuffer(), { type: "array" }), R = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
      const hi = R.findIndex(r => r && r.some(c => nh(c) === "code")); if (hi < 0) throw new Error("Colonne CODE introuvable.");
      const H = R[hi].map(nh), c = (...k) => { for (const x of k) { const i = H.findIndex(h => h === nh(x) || h.startsWith(nh(x))); if (i >= 0) return i; } return -1; }, s = v => v === null || v === undefined ? "" : String(v).trim();
      const ix = { code: c("code"), fam: c("famille_engin", "famille"), gam: c("gamme_engin", "gamme"), cat: c("categorie"), mar: c("marque"), typ: c("type"), ser: c("serie", "série"), dat: c("date entree", "dateentree", "date"), ch: c("chantier") };
      const seen = new Set(); L = [];
      for (const r of R.slice(hi + 1)) { if (!r) continue; const code = s(r[ix.code]); if (!/^\d{3,7}$/.test(code) || seen.has(code)) continue; seen.add(code);
        L.push({ code, chantier: s(r[ix.ch]) || null, famille: s(r[ix.fam]), gamme: s(r[ix.gam]), categorie: s(r[ix.cat]), marque: s(r[ix.mar]), type: s(r[ix.typ]), serie: s(r[ix.ser]), dateEntree: xlDate(r[ix.dat]) }); }
      const neu = L.filter(x => !S.inv.has(x.code)).length, out = [...S.inv.keys()].filter(k => !seen.has(k)).length, noE = L.filter(x => !S.engins.has(x.code)).length;
      box.innerHTML = '<div class="banner ok">Lu : <b>' + L.length + "</b> engins · " + neu + " nouveau(x) · " + out + " sortiront de l'inventaire · " + noE + " fiche(s) à créer dans Engins.</div>"; }
    catch (err) { box.innerHTML = '<div class="banner crit">' + esc(errMsg(err)) + "</div>"; } }); }

/* ---------- actions ---------- */
document.addEventListener("click", async e => { const b = e.target.closest("[data-act]"); if (!b) return; const a = b.dataset.act, id = b.dataset.id;
  try {
    if (a === "new-entree") return entreeForm();
    if (a === "da-new") return daForm(null);
    if (a === "h-new-ent") return hEntForm(null);
    if (a === "h-new-sor") return hSorForm(null);
    if (a === "h-new-con") return hConForm(null);
    if (a === "gm-go") return gammeGo();
    if (a === "inv-new") return S.isAdmin && invForm(null);
    if (a === "inv-edit") return S.isAdmin && invForm(S.inv.get(id));
    if (a === "inv-imp") return S.isAdmin && invImportForm();
    if (a === "inv-del") { const o = S.inv.get(id); if (!S.isAdmin || !o) return; return confirmBox("Sortir l'engin " + id + " de l'inventaire (il a quitté le chantier) ? Sa fiche reste dans Engins.", async () => { await must(sb.from("inventaire").delete().eq("code", id).select("code")); S.inv.delete(id); schedule(); toast("Engin " + id + " sorti de l'inventaire."); }); }
    if (a === "inv-xls") return xls("Inventaire_" + today() + ".xlsx", "Inventaire", VIEWS.inventaire.rows().map(o => ({ "Code": o.code, "Famille": o.famille, "Gamme": o.gamme, "Catégorie": o.categorie, "Marque": o.marque, "Type": o.type, "N° série": o.serie, "Date d'entrée": fD(o.dateEntree) })));
    if (a === "ge-add") return S.isAdmin && geImportForm();
    if (a === "ge-pt") return S.isAdmin && gePtForm();
    if (a === "ge-list") return S.isAdmin && geListForm();
    if (a === "ge-cumul") { const L = GM().map(x => x.mois).sort(); S.f.geFrom = L[0]; S.f.geTo = L[L.length - 1]; return render(); }
    if (a === "ge-code") { const c = $("#ge-code"); S.f.geCode = c ? c.value.trim().split(/\s+[–-]\s+/)[0] : ""; return render(); }
    if (a === "ge-code-x") { S.f.geCode = ""; return render(); }
    if (a === "ge-ptdet") { S.f.gePtDet = !S.f.gePtDet; return render(); }
    if (a === "ge-sec") { const o = S.f.geOpen || (S.f.geOpen = {}); o[id] = !o[id]; render(); if (o[id]) { const el = $("#ge-sec-" + id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); } return; }
    if (a === "ge-sec-all") { const o = S.f.geOpen || (S.f.geOpen = {}); for (const k of ["cpt", "plan", "prev", "hh", "fam", "imm", "vfam", "vmois", "vlist", "pan", "mvt"]) o[k] = id === "1"; return render(); }
    if (a === "ge-fam-x") { S.f.geFam = ""; return render(); }
    if (a === "ge-sec-open" && id === "plan") { e.preventDefault(); return go("gplan"); }
    if (a === "ge-sec-open") { e.preventDefault(); (S.f.geOpen || (S.f.geOpen = {}))[id] = true; render(); const el = $("#ge-sec-" + id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (a === "gp-proch") { const o = gePlanning().find(x => x.code === id); if (!o) return; const u = o.km ? "km" : "h";
      modal("Vidange à – engin " + id, '<div class="more">' + esc(o.des || "") + " · compteur actuel <b>" + (o.cpt === null ? "–" : nb(o.cpt) + " " + u) + "</b> au " + fD(o.dRef) + (o.manu ? "<br>Valeur calculée (reporting / Suivi huiles) : <b>" + (o.manu.calc ? nb(o.manu.calc) + " " + u : "–") + "</b>" : "") + "</div>" +
        F("gp-pv", "Compteur de la prochaine vidange (" + u + ") *", '<input id="gp-pv" type="number" min="1" step="1" value="' + esc(o.proch || "") + '">') +
        (o.manu ? '<label style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="gp-pv-x" style="width:auto"> Revenir à la valeur calculée</label>' : "") +
        '<p class="hint">La valeur saisie remplace celle du reporting jusqu\'au prochain reporting importé ou à la prochaine vidange saisie dans Suivi huiles.</p>', async ov => {
          const map = Object.assign({}, S.params.ge_proch || {}), x = ov.querySelector("#gp-pv-x");
          if (x && x.checked) delete map[id]; else { const v = N(fv(ov, "gp-pv")); if (!(v > 0)) return "Saisissez un compteur valide."; if (o.cpt !== null && v < o.cpt - (o.km ? 50000 : 2000)) return "Valeur trop basse par rapport au compteur actuel."; map[id] = { v, date: today() }; }
          const r = await must(sb.from("params").update({ ge_proch: map }).eq("id", 1).select().single()); S.params = Object.assign(S.params, r, { ge_proch: (r && r.ge_proch) || map }); toast("Vidange à enregistrée pour " + id + "."); render(); }, "Enregistrer"); return; }
    if (a === "gp-lancer") { const x = GP_ROWS.get(id); if (!x) return; const cy = gpCycle(x.code, x.cptPrev, x.km);
      const row = { code: x.code, date_prevue: x.dPrev, cpt_prevu: x.cptPrev, cycle: cy.txt, cycle_i: cy.ci, atelier: gpAt(x), engin: gpGam(x), categorie: gpCat(x), type: gpTyp(x), famille: x.fam || null, cpt_dern: x.cpt, date_dern: x.dRef || null, unite: x.km ? "km" : "h", etat: gpEtat(x), lance_at: new Date().toISOString() };
      try { b.disabled = true; await must(sb.from("vid_lances").upsert(row, { onConflict: "code,date_prevue" }).select("id")); await vlLoad(true); toast("Vidange " + x.code + " du " + fD(x.dPrev) + " lancée."); render(); } catch (err) { b.disabled = false; toast("Lancer : " + errMsg(err)); } return; }
    if (a === "gp-unl") { const v = VL.list.find(v => String(v.id) === id); if (!v) return; return confirmBox("Annuler le lancement de la vidange " + v.code + " du " + fD(v.date_prevue) + " ? Elle ne sera plus visible par les autres comptes.", async () => { await must(sb.from("vid_lances").delete().eq("id", v.id).select("id")); await vlLoad(true); toast("Lancement annulé."); render(); }); }
    if (a === "gp-gpdf") { try { await loadGammes(); if (!GAMMES) throw new Error("gammes non chargées"); if (!gammeOf(id)) return toast("Aucune gamme de maintenance pour l'engin " + id + ".");
        const k = [S.f.gmCode, S.f.gmCyc]; S.f.gmCode = id; S.f.gmCyc = +(b.dataset.cyc || 0); try { await gammePdf(); } finally { [S.f.gmCode, S.f.gmCyc] = k; } } catch (err) { toast("Gamme PDF : " + errMsg(err)); } return; }
    if (a === "gp-type") { S.f.gpType = id; return render(true); }
    if (a === "gp-nav") { const t = S.f.gpType || "semaine", d = S.f.gpDate || today(); if (id === "0") S.f.gpDate = today(); else if (t === "mois") { S.f.gpDate = decMois(moisPt(d), +id) + "-15"; } else S.f.gpDate = addJ(d, (t === "jour" ? 1 : 7) * +id); return render(true); }
    if (a === "gp-pdf" || a === "gp-xls") { gpExport(a === "gp-pdf" ? "pdf" : "xls").catch(err => toast("Téléchargement : " + errMsg(err))); return; }
    if (a === "ge-pl-f") { S.f.gePl = id || ""; return render(); }
    if (a === "ge-gamme") { S.f.gmCode = id; S.f.gmCodeIn = id; S.f.gmCyc = +(b.dataset.cyc || 0); go("gamme"); return; }
    if (a === "ge-fam-go") { e.preventDefault(); S.f.geFam = id; render(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (a === "ge-code-go") { e.preventDefault(); S.f.geCode = id; if (S.view !== "gengins") return go("gengins"); render(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (a === "gp-new") return S.isAdmin && gammeForm(null);
    if (a === "gp-edit") { const g = (GAMMES || []).find(x => x.id === +id); return S.isAdmin && g && gammeForm(JSON.parse(JSON.stringify(g))); }
    if (a === "gp-del") { const g = (GAMMES || []).find(x => x.id === +id); if (!S.isAdmin || !g) return;
      return confirmBox("Supprimer la gamme " + g.mod + " (" + g.codes.length + " engin(s), " + g.l.length + " filtre(s)) ?", async () => { const r = await must(sb.from("gammes").delete().eq("id", g.id).select()); if (!r.length) throw new Error("permission denied"); GAMMES = GAMMES.filter(x => x.id !== g.id); schedule(); toast("Gamme supprimée."); }); }
    if (a === "gm-pdf") return await gammePdf();
    if (a === "h-new-dep") return S.isAdmin && hDepForm(null);
    if (a === "dep-save") return S.isAdmin && await depSave(+id);
    if (a === "h-xls") return hExport(b.dataset.k);
    if (a === "h-rap-pdf") { toast("Préparation du rapport PDF…"); return await hReportPdf(); }
    if (a === "h-rap-xls") return await hReportXls();
    if (a === "imp-h_ent" || a === "imp-h_sor" || a === "imp-h_con") return importDialog(a.slice(4));
    if (a === "h-edit" || a === "h-del") { const K = H_KIND[b.dataset.k], d = K && K[1]().get(+id); if (!d) return;
      if (a === "h-edit") return K[2](Object.assign({}, d));
      return confirmBox("Supprimer " + K[3] + " du " + fD(d.date) + " ?", async () => { const r = await must(sb.from(K[0]).delete().eq("id", d.id).select()); if (!r.length) throw new Error("permission denied"); K[1]().delete(d.id); schedule(); toast("Ligne supprimée."); }); }
    if (a === "da-imp") return daImportDialog();
    if (a === "da-tpl") { const l = document.createElement("a"); l.href = "modeles/Canevas_DA.xlsx"; l.download = "Canevas_DA.xlsx"; document.body.appendChild(l); l.click(); l.remove(); return; }
    if (a === "da-notif") { await Notification.requestPermission(); render(true); return; }
    if (a === "bc-xls-all") { const r = VIEWS.suivibc.rows(); if (!r.length) { toast("Aucun BC à exporter."); return; } return await bcExcel(r, "Suivi_BC_" + today() + ".xlsx"); }
    if (["bc-view", "bc-pdf", "bc-xls", "bc-edit", "bc-solde", "bc-del", "bl-start"].includes(a)) { const b = S.bc.get(+id); if (!b) return; const d = S.da.get(b.da) || {};
      if (a === "bc-view") return bcView(b);
      if (a === "bc-pdf") return await bcPdf(b);
      if (a === "bc-xls") return await bcExcel([b], "BC_" + fileSafe(b.num) + "_DA_" + fileSafe(d.numero || "") + ".xlsx");
      if (!S.canNumDA) return;
      if (a === "bl-start") return blStart(b);
      if (a === "bc-edit") return blsOf(b.id).length ? toast("Ce BC a déjà des livraisons : il ne peut plus être modifié.") : bcForm(d, b);
      if (a === "bc-solde") return bcSoldeForm(b);
      if (a === "bc-del") { if (blsOf(b.id).length) { toast("Ce BC a déjà des livraisons : il ne peut pas être supprimé."); return; }
        return confirmBox("Supprimer le BC " + b.num + " ? Les articles redeviennent « à commander » sur la DA " + (d.numero || "") + ".", async () => {
          const r = await must(sb.from("bc").delete().eq("id", b.id).select()); if (!r.length) throw new Error("permission denied"); bclOf(b.id).forEach(x => S.bcl.delete(x.id)); S.bc.delete(b.id); schedule(); toast("BC " + b.num + " supprimé."); }); } }
    if ((a.startsWith("da-") || a === "bc-start") && a !== "da-xls-all") { const d = S.da.get(+id); if (!d) return;
      if (a === "da-view") return daView(d);
      if (a === "bc-start") return bcStart(d);
      if (a === "da-clot") return S.canNumDA && daClotForm(d);
      if (a === "da-reopen") return S.canNumDA && modal("Rouvrir la DA " + d.numero, "<p>Les articles non commandés redeviennent « à commander » et la DA revient dans « Suivi DA ».</p>", async () => {
        const r = await must(sb.from("da").update({ cloture_motif: null }).eq("id", d.id).select().single()); S.da.set(r.id, mapDA(r)); schedule(); toast("DA " + d.numero + " rouverte."); }, "Rouvrir");
      if (a === "da-devis") return canViewDevis(d) && await openDevis(d);
      if (a === "da-edit") return canEditDA(d) && daForm(d);
      if (a === "da-num") return S.canNumDA && daNumForm(d);
      if (a === "da-del") return confirmBox("Supprimer la demande d'achat #" + d.id + " (" + daLines(d.id).length + " ligne(s)) ?", async () => { const r = await must(sb.from("da").delete().eq("id", d.id).select()); if (!r.length) throw new Error("permission denied"); if (d.devisPath) sb.storage.from("devis").remove([d.devisPath]).catch(() => {}); S.da.delete(d.id); daLines(d.id).forEach(l => S.daL.delete(l.id)); schedule(); toast("Demande supprimée."); });
      if (a === "da-pdf") { toast("Préparation du PDF…"); return await daPdf(d); }
      if (a === "da-xls") return await daExcel([d], "DA_" + fileSafe(d.numero || ("interne_" + d.id)) + (d.engin ? "_" + fileSafe(d.engin) : "") + ".xlsx"); }
    if (a === "da-xls-all") { const r = VIEWS.suivida.rows(); if (!r.length) { toast("Aucune DA à exporter."); return; } return await daExcel(r, "Suivi_DA_" + today() + ".xlsx"); }
    if (a === "new-sortie") return sortieForm();
    if (a === "new-transfert") return transfertForm();
    if (a === "gr-add") return grForm();
    if (a === "gr-plan") return grPlanForm();
    if (a === "gr-zones") { S.f.grZ = S.f.grZ !== true; return render(); }
    if (a === "gr-zoom") { if (id === "reset") { S.f.grVB = null; const s = $("#gr-svg"); if (s) s.setAttribute("viewBox", "0 0 " + GR_W + " " + GR_H); } else grZoom(id === "in" ? 0.75 : 1 / 0.75); return; }
    if (a === "gr-sel") { e.preventDefault(); S.f.grSel = S.f.grSel === id ? null : id; return render(); }
    if (a === "gr-move" || a === "gr-edit") { const g = GR.list.find(x => x.code === id); if (!g) return; return a === "gr-move" ? grMoveForm(g) : grForm(g); }
    if (a === "gr-hdel") { const x = GR.hist.find(y => String(y.id) === id); if (!x) return; return confirmBox("Supprimer la ligne d'historique du " + fD(x.date) + " (" + x.code + " → " + (x.zone || "") + ") ? La position actuelle de la grue ne change pas.", async () => { await must(sb.from("grues_hist").delete().eq("id", x.id).select("id")); await grLoad(true); render(); }); }
    if (a === "gr-hist-xls") return xls("Historique_grues_" + today() + ".xlsx", "Historique grues", GR.hist.slice().sort((p, q) => (p.date || "").localeCompare(q.date || "") || p.id - q.id).map(x => { const g = GR.list.find(y => y.code === x.code) || {}; return { "Date": fD(x.date), "Code": x.code, "Engin": g.engin || "", "Catégorie": g.categorie || "", "Marque": g.marque || "", "Type": g.type || "", "Mouvement": x.action, "De": x.zone_avant || "", "Poutre départ": x.poutre_avant || "", "Vers": x.zone || "", "Poutre arrivée": x.poutre || "", "Observation": x.obs || "", "Saisi par": x.created_by ? nameOf(x.created_by) : "" }; }));
    if (a === "so-undo-row") { if (!S.isAdmin) return; return (async () => { const J = await must(sb.from("journal").select("id,action,resume,avant,annule_at").eq("table_name", "sorties").eq("record_id", id).is("annule_at", null).order("id", { ascending: false }).limit(1));
        const j = J[0]; if (!j) return toast("Aucune action à annuler sur cette ligne.");
        if (j.action === "update" && !j.avant) return toast("Modification trop ancienne : elle ne peut pas être annulée.");
        const T = { insert: "l'ajout", update: "la dernière modification", delete: "la suppression" }[j.action] || j.action;
        confirmBox("Annuler " + T + " : « " + j.resume + " » ?" + (j.action === "insert" ? " La sortie sera supprimée et le stock reviendra." : " Les valeurs d'avant seront remises."), async () => {
          await must(sb.rpc("annuler_sortie", { jid: j.id })); const n = +id;
          if (j.action === "insert") { S.sorties.delete(n); schedule(); } else { const r = await must(sb.from("sorties").select("*").eq("id", n).maybeSingle()); if (r) applyRow("sorties", r); else { S.sorties.delete(n); schedule(); } }
          toast("Action annulée : " + j.resume); }); })().catch(err => toast("Annuler : " + errMsg(err))); }
    if (a === "so-undo") return soUndoForm().catch(err => toast("Annuler : " + errMsg(err)));
    if (a === "so-mode") { S.f.sorMode = id; return render(true); }
    if (a === "imp-entrees") return importDialog("entrees");
    if (a === "imp-sorties") return importDialog("sorties");
    if (a === "imp-depart") return importDialog("depart");
    if (a === "recv" || a === "edit-entree") { const d = S.entrees.get(+id); return d && entreeForm(Object.assign({}, d), a === "recv"); }
    if (a === "edit-sortie") { const d = S.sorties.get(+id); return d && (d.tr ? transfertForm(Object.assign({}, d)) : sortieForm(Object.assign({}, d))); }
    if (a === "del-entree") { const d = S.entrees.get(+id); return d && confirmBox("Supprimer l'entrée " + d.ref + " du " + fD(d.date) + " ? Le stock sera recalculé.", async () => { const r = await must(sb.from("entrees").delete().eq("id", d.id).select()); if (!r.length) throw new Error("permission denied"); S.entrees.delete(d.id); schedule(); toast("Entrée supprimée."); }); }
    if (a === "del-sortie") { const d = S.sorties.get(+id); return d && confirmBox(d.tr ? "Supprimer le transfert de " + d.ref + " vers " + d.dest + " du " + fD(d.date) + " ?" : "Supprimer la sortie " + d.ref + " sur " + d.engin + " du " + fD(d.date) + " ?", async () => { const r = await must(sb.from("sorties").delete().eq("id", d.id).select()); if (!r.length) throw new Error("permission denied"); S.sorties.delete(d.id); schedule(); toast("Sortie supprimée."); }); }
    if (a === "new-engin") return enginForm(null);
    if (a === "edit-engin") return enginForm(id);
    if (a === "new-dep") return depForm(null);
    if (a === "edit-dep") return depForm(id);
    if (a === "del-dep") { const l = S.depart.get(+id); return l && confirmBox("Supprimer la ligne de stock de départ " + l.ref + " (" + (l.engin || "commun") + ", " + nb(l.qte) + ") ?", async () => { await must(sb.from("stock_depart").delete().eq("id", l.id)); S.depart.delete(l.id); schedule(); toast("Ligne supprimée."); }); }
    if (a === "save-params") { const P = { nom_chantier: $("#pa-nom").value.trim() }; ["types", "huiles", "interventions", "ateliers", "unites"].forEach(k => P[k] = $("#pa-" + k).value.split("\n").map(s => s.trim()).filter(Boolean)); P.seuil = N($("#pa-seuil").value); P.seuil_huile = N($("#pa-seuilh").value); P.tol_totalisateur = N($("#pa-tolt").value); P.contenances_huile = {}; for (const ln of $("#pa-conth").value.split("\n")) { const m = ln.match(/^(.+?)\s*[=:]\s*(\d+(?:[.,]\d+)?)\s*(?:l|kg)?\s*$/i); if (m && +m[2].replace(",", ".") > 0) P.contenances_huile[m[1].trim()] = +m[2].replace(",", "."); } P.seuils_huile = {}; for (const ln of $("#pa-seuilsh").value.split("\n")) { const m = ln.match(/^(.+?)\s*[=:]\s*(\d+(?:[.,]\d+)?)\s*$/); if (m) P.seuils_huile[m[1].trim()] = +m[2].replace(",", "."); }
      const r = await must(sb.from("params").update(P).eq("id", 1).select().single()); S.params = Object.assign(S.params, r); schedule(true); applyHeader(); toast("Paramètres enregistrés."); return; }
    if (a === "seen") { await sb.rpc("set_last_seen"); S.lastSeen = new Date().toISOString(); render(); toast("Nouveautés marquées comme lues."); return; }
    if (a === "new-user") return userForm(null);
    if (a === "edit-user") return userForm(id);
    if (a === "pw-user") return pwForm(id);
    if (a === "my-pw") { const p1 = $("#pw1").value, p2 = $("#pw2").value; if (p1.length < 8) { $("#pw-err").textContent = "Au moins 8 caractères."; return; } if (p1 !== p2) { $("#pw-err").textContent = "Les deux mots de passe ne sont pas identiques."; return; }
      const { error } = await sb.auth.updateUser({ password: p1 }); if (error) { $("#pw-err").textContent = errMsg(error); return; } $("#pw1").value = $("#pw2").value = ""; $("#pw-err").textContent = ""; toast("Mot de passe changé."); return; }
    if (a === "logout") { await sb.auth.signOut(); location.reload(); return; }
    const catName = catLbl;
    if (a === "xls-stock") return xls("Stock_" + (S.f.stockCat || "filtres_PDR") + "_" + today() + ".xlsx", "Stock actuel", VIEWS.stock.rows().map(l => ({ "Catégorie": catName(l.cat), "Affectation": l.engin || "Commun", "Engin": l.label, "Référence": l.ref, "Désignation / type": l.type, "Marque": l.marque, "Réf. équiv.": l.equiv, "Départ": l.dep, "Entrées": l.ent, "Sorties": l.sor, "Stock": l.stock, "Seuil": l.seuil, "Statut": l.statut, "Dernière entrée": fD(l.lastE), "Dernière sortie": fD(l.lastS) })));
    if (a === "xls-ent") return xls("Entrees_" + S.f.cat + "_" + today() + ".xlsx", "Entrées", VIEWS.entrees.rows().map(x => ({ "Catégorie": catName(x.cat), "Date": fD(x.date), "Référence": x.ref, "Désignation / type": x.type, "Marque": x.marque, "Réf. équivalentes": x.equiv, "Qté demandée (BC)": x.dem ?? "", "Qté livrée (BL)": x.liv ?? "", "Reste à livrer": x.reste || "", "N° BC": x.bc, "N° BL": x.bl, "Fournisseur": x.fourn, "Engin destinataire": x.engin || "", "Observations": x.obs, "Saisi par": x.createdBy ? nameOf(x.createdBy) : "Import" })));
    if (a === "xls-sor" && S.f.sorMode === "tr") return xls("Transferts_" + S.f.cat + "_" + today() + ".xlsx", "Transferts", VIEWS.sorties.rows().map(s => ({ "Catégorie": catName(s.cat), "Date": fD(s.date), "N° bon transfert": s.numTr, "Référence": s.ref, "Désignation": s.type, "Quantité": s.qte, "Code engin": s.enginInit, "Chantier destination": s.dest, "Observation": s.obs, "Saisi par": s.createdBy ? nameOf(s.createdBy) : "" })));
    if (a === "xls-sor") return xls("Sorties_" + S.f.cat + "_" + today() + ".xlsx", "Sorties", VIEWS.sorties.rows().map(s => ({ "Catégorie": catName(s.cat), "Date": fD(s.date), "Code engin (monté sur)": s.engin, "Engin": s.label, "Engin initial": s.enginInit, "Compteur (h / km)": s.compteur ?? "", "Type d'intervention": s.intervention, "Référence": s.ref, "Désignation / type": s.type, "Quantité": s.qte, "Pris sur": mvtLabel(s), "Atelier": s.atelier, "Observations": s.obs, "Saisi par": s.createdBy ? nameOf(s.createdBy) : "Import" })));
  } catch (err) { toast(errMsg(err)); }
});
function xls(name, sheet, rows) { if (!window.XLSX) { toast("Export indisponible."); return; } const ws = XLSX.utils.json_to_sheet(rows); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, sheet); XLSX.writeFile(wb, name); }

/* ---------- chargement et temps réel ---------- */
async function fetchAll(table, order) { const out = []; for (let from = 0; ; from += 1000) { const data = await must(sb.from(table).select("*").order(order, { ascending: true }).range(from, from + 999)); out.push(...data); if (data.length < 1000) break; } return out; }
async function loadProfiles() { const r = await fetchAll("profiles", "created_at"); S.profiles = new Map(r.map(p => [p.id, p])); if (S.uid && S.profiles.get(S.uid)) S.me = S.profiles.get(S.uid); }
/* annulation d'actions sur les sorties (administrateur) : à partir du journal */
async function soUndoForm() { if (!S.isAdmin) return;
  const J = await must(sb.from("journal").select("id,at,user_id,action,record_id,resume,avant,annule_at,annule_by").eq("table_name", "sorties").order("id", { ascending: false }).limit(80));
  const ACT = { insert: "Ajout", update: "Modification", delete: "Suppression" }, last = new Map(); for (const j of J) if (!j.annule_at && !last.has(j.record_id)) last.set(j.record_id, j.id);
  const etat = j => { if (j.annule_at) return '<span class="pill p-ok" title="par ' + esc(nameOf(j.annule_by)) + '">annulée le ' + fDT(j.annule_at) + "</span>";
    if (j.action === "insert" && !S.sorties.has(+j.record_id)) return '<span class="muted">ligne déjà supprimée</span>';
    if (j.action !== "insert" && !j.avant) return '<span class="muted" title="action enregistrée avant la mise en place de l\'annulation">non annulable</span>';
    if (j.action !== "insert" && last.get(j.record_id) !== j.id) return '<span class="muted" title="annulez d\'abord l\'action plus récente sur cette sortie">action plus récente</span>';
    return '<button type="button" class="btn small danger" data-undo="' + j.id + '">↶ Annuler</button>'; };
  const ov = modal("Annuler une action sur les sorties", '<p class="muted" style="margin-top:0">80 dernières actions sur les sorties et transferts. Annuler un <b>ajout</b> supprime la sortie (le stock revient) ; annuler une <b>modification</b> remet les valeurs d\'avant ; annuler une <b>suppression</b> recrée la sortie.</p>' +
    table([{ h: "Date", f: j => fDT(j.at) }, { h: "Par", f: j => esc(nameOf(j.user_id)) }, { h: "Action", f: j => '<span class="pill ' + (j.action === "delete" ? "p-crit" : j.action === "update" ? "p-warn" : "p-acc") + '">' + (ACT[j.action] || j.action) + "</span>" }, { h: "Détail", f: j => esc(j.resume) }, { h: "", f: etat }], J, { empty: "Aucune action sur les sorties.", limit: 80 }),
    async () => {}, "Fermer", true);
  ov.addEventListener("click", e => { const b = e.target.closest("[data-undo]"); if (!b) return; e.preventDefault(); const j = J.find(x => String(x.id) === b.dataset.undo); if (!j) return;
    confirmBox("Annuler cette action : « " + (ACT[j.action] || j.action) + " — " + j.resume + " » ?", async () => {
      await must(sb.rpc("annuler_sortie", { jid: j.id })); const id = +j.record_id;
      if (j.action === "insert") { S.sorties.delete(id); schedule(); } else { const r = await must(sb.from("sorties").select("*").eq("id", id).maybeSingle()); if (r) applyRow("sorties", r); else { S.sorties.delete(id); schedule(); } }
      toast("Action annulée : " + j.resume); ov.remove(); soUndoForm(); }); }); }
function applyRow(table, row) {
  if (table === "entrees") S.entrees.set(row.id, mapE(row)); else if (table === "sorties") S.sorties.set(row.id, mapS(row));
  else if (table === "stock_depart") S.depart.set(row.id, mapD(row)); else if (table === "engins") S.engins.set(String(row.code), mapG(row));
  else if (table === "huile_entrees") S.hEnt.set(row.id, mapHE(row)); else if (table === "huile_sorties") S.hSor.set(row.id, mapHS(row)); else if (table === "huile_conso") S.hCon.set(row.id, mapHC(row));
  schedule(table === "engins");
}
function applyHeader() { $("#app-chantier").textContent = S.params.nom_chantier || ""; }
let tmr = null, pFull = false;
function schedule(full) { pFull = pFull || !!full; if (tmr) return; tmr = setTimeout(() => { tmr = null; const f = pFull; pFull = false; if (!S.loaded) return; compute(); fillLists(); render(f); }, 120); }
function fillLists() {
  $("#dl-refs").innerHTML = C.refs.map(r => { const i = C.info(r); return '<option value="' + esc(r) + '">' + esc((i.cat === "PDR" ? "PDR · " : i.cat === "CONSOMMABLE" ? "Consommable · " : "") + i.type) + "</option>"; }).join("");
  $("#dl-engins").innerHTML = [...S.engins.values()].map(e => '<option value="' + esc(e.code) + '">' + esc([e.designation, e.marque, e.modele].filter(Boolean).join(" ")) + "</option>").join("");
  const t = new Set(S.params.types || []); C.lines.forEach(l => l.type && t.add(l.type)); $("#dl-types").innerHTML = [...t].map(x => '<option value="' + esc(x) + '">').join("");
  const fo = new Set(); C.ent.forEach(e => e.fourn && fo.add(e.fourn)); $("#dl-fourn").innerHTML = [...fo].sort().map(x => '<option value="' + esc(x) + '">').join("");
  const m = new Set(); C.lines.forEach(l => l.marque && m.add(l.marque)); $("#dl-marques").innerHTML = [...m].map(x => '<option value="' + esc(x) + '">').join("");
}
function setSync(ok, txt) { $("#sync-dot").classList.toggle("on", ok); $("#sync-txt").textContent = txt; }
/* notifications groupées (un import de 200 lignes = un seul message) */
const pend = new Map(); let pendT = null;
function notifyInsert(row) { const k = row.user_id + "|" + row.table_name; const o = pend.get(k) || { n: 0, last: row }; o.n++; o.last = row; pend.set(k, o);
  clearTimeout(pendT); pendT = setTimeout(() => { for (const o of pend.values()) { const r = o.last, what = r.table_name === "entrees" ? "entrée" : "sortie";
    toast(nameOf(r.user_id) + (o.n > 1 ? " a ajouté " + o.n + " " + what + "s (import)" : " a ajouté une " + what + " : " + r.resume)); } pend.clear(); }, 1500); }

async function startApp() {
  $("#login").hidden = true; $("#app").hidden = false; setSync(false, "Chargement…");
  await loadProfiles(); const me = S.me;
  if (!me || !me.actif) { await sb.auth.signOut(); showLogin("Ce compte n'est pas actif. Contactez l'administrateur."); return; }
  S.role = me.role; S.isAdmin = me.role === "admin"; S.canWrite = S.isAdmin || me.role === "saisie" || me.role === "magasinier";
  S.canDA = ["admin", "gestionnaire", "magasinier", "saisie"].includes(me.role); S.canCreateDA = S.canDA; S.canNumDA = ["admin", "magasinier"].includes(me.role); S.lastSeen = me.last_seen || null; touchVisit();
  $("#me-box").innerHTML = '<span class="who">' + avatar(S.uid) + '<span class="nm">' + esc(me.nom || me.identifiant) + "</span></span>" + '<span class="role ' + (S.isAdmin ? "admin" : "") + '">' + esc(ROLE_FR[me.role]) + '</span><button class="btn small" data-act="logout">Déconnexion</button>';
  try { const v = localStorage.getItem("fc-view"); if (v && canSee(v)) S.view = v; else if (!S.isAdmin) S.view = "stock"; const c = localStorage.getItem("fc-cat"); if (CATS[c]) S.f.cat = c; } catch (_) {}
  const [eng, dep, ent, sor, par, jr] = await Promise.all([fetchAll("engins", "code"), fetchAll("stock_depart", "id"), fetchAll("entrees", "id"), fetchAll("sorties", "id"),
    must(sb.from("params").select("*").eq("id", 1).maybeSingle()), must(sb.from("journal").select("*").order("at", { ascending: false }).limit(1000))]);
  S.engins = new Map(eng.map(r => [String(r.code), mapG(r)])); S.depart = new Map(dep.map(r => [r.id, mapD(r)])); S.entrees = new Map(ent.map(r => [r.id, mapE(r)])); S.sorties = new Map(sor.map(r => [r.id, mapS(r)]));
  if (par) S.params = Object.assign(S.params, par); S.journal = jr; applyHeader();
  { const [he, hs, hc] = await Promise.all([fetchAll("huile_entrees", "id"), fetchAll("huile_sorties", "id"), fetchAll("huile_conso", "id")]);
    S.inv = new Map((await fetchAll("inventaire", "code").catch(() => [])).map(r => [String(r.code), mapINV(r)]));
    S.hEnt = new Map(he.map(r => [r.id, mapHE(r)])); S.hSor = new Map(hs.map(r => [r.id, mapHS(r)])); S.hCon = new Map(hc.map(r => [r.id, mapHC(r)])); }
  if (S.canDA) { const [da, dl] = await Promise.all([fetchAll("da", "id"), fetchAll("da_lignes", "id")]); S.da = new Map(da.map(r => [r.id, mapDA(r)])); S.daL = new Map(dl.map(r => [r.id, mapDL(r)]));
    const [bc, bcl, bl, bll] = await Promise.all(["bc", "bc_lignes", "bl", "bl_lignes"].map(t => fetchAll(t, "id")));
    S.bc = new Map(bc.map(r => [r.id, mapBC(r)])); S.bcl = new Map(bcl.map(r => [r.id, mapBCL(r)])); S.bl = new Map(bl.map(r => [r.id, mapBL(r)])); S.bll = new Map(bll.map(r => [r.id, mapBLL(r)])); }
  S.loaded = true; compute(); fillLists(); render(true);
  sb.channel("filtres").on("postgres_changes", { event: "*", schema: "public" }, p => {
    const t = p.table, row = p.new, old = p.old;
    if (t === "journal") { if (p.eventType === "INSERT") { S.journal.unshift(row); if (S.journal.length > 1500) S.journal.length = 1500; if (row.user_id !== S.uid && (row.table_name === "entrees" || row.table_name === "sorties") && row.action === "insert") notifyInsert(row); renderNav(); if (S.view === "dash" || S.view === "journal") schedule(); } return; }
    if (t === "profiles") { loadProfiles().then(() => schedule()); return; }
    if (t === "da") { if (S.canDA) onDaChange(p); return; }
    if (["bc", "bc_lignes", "bl", "bl_lignes"].includes(t)) { if (S.canDA) onBcChange(t, p); return; }
    if (t === "da_lignes") { if (S.canDA) { if (p.eventType === "DELETE") S.daL.delete(old.id); else S.daL.set(row.id, mapDL(row)); schedule(); } return; }
    if (t === "params") { if (row) { S.params = Object.assign(S.params, row); applyHeader(); schedule(true); } return; }
    const maps = { entrees: [S.entrees, mapE], sorties: [S.sorties, mapS], stock_depart: [S.depart, mapD], huile_entrees: [S.hEnt, mapHE], huile_sorties: [S.hSor, mapHS], huile_conso: [S.hCon, mapHC] };
    if (t === "engins") { if (p.eventType === "DELETE") S.engins.delete(String(old.code)); else S.engins.set(String(row.code), mapG(row)); schedule(true); return; }
    const mm = maps[t]; if (!mm) return;
    if (p.eventType === "DELETE") mm[0].delete(old.id); else mm[0].set(row.id, mm[1](row)); schedule();
  }).subscribe(st => setSync(st === "SUBSCRIBED", st === "SUBSCRIBED" ? "Synchronisé en direct" : "Reconnexion…"));
}
/* mémoriser la catégorie choisie */
document.addEventListener("click", e => { if (e.target.closest("[data-cat]")) { try { localStorage.setItem("fc-cat", S.f.cat); } catch (_) {} } });

function showLogin(msg) { $("#app").hidden = true; $("#login").hidden = false; $("#lg-err").textContent = msg || ""; }
$("#login-form").addEventListener("submit", async e => { e.preventDefault(); const id = $("#lg-id").value, pw = $("#lg-pw").value; if (!id || !pw) { $("#lg-err").textContent = "Saisissez l'identifiant et le mot de passe."; return; }
  $("#lg-btn").disabled = true; $("#lg-err").textContent = "";
  const { data, error } = await sb.auth.signInWithPassword({ email: toEmail(id), password: pw }); $("#lg-btn").disabled = false;
  if (error) { $("#lg-err").textContent = errMsg(error); return; } S.uid = data.user.id; startApp().catch(err => showLogin(errMsg(err))); });

(async () => { const { data } = await sb.auth.getSession(); if (data && data.session) { S.uid = data.session.user.id; startApp().catch(err => showLogin(errMsg(err))); } else showLogin(); })();
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") showLogin(); });
})();
