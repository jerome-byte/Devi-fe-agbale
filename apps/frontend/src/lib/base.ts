// Accès à la base de Cherif (Supabase) et au backend FastAPI.
//
// - Connexion : Supabase Auth (e-mail et mot de passe). Le rôle vient de la table profiles.
// - Lecture : directement dans Supabase, avec la session de l'utilisateur. Les règles de
//   sécurité de la base (sql/06_securite_roles.sql) ne montrent que ce que son rôle permet.
// - Écriture : toujours par le backend, via la route serveur /api/backend, qui vérifie la
//   session avant de relayer (le jeton du backend ne quitte jamais le serveur Next).
//
// L'application fonctionne toujours avec Supabase : sans NEXT_PUBLIC_SUPABASE_URL et
// NEXT_PUBLIC_SUPABASE_ANON_KEY, elle affiche une erreur de configuration (pas de données fictives).

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { TOUTES_DOSES } from "./pev";
import type { AlerteBase, AlerteProtection, CentreId, CroissanceBase, Enfant, Langue, MessageEnvoye, Reponse, Role, Session, Sexe, Signalement } from "./types";
import { CENTRES } from "./voix";

const URL_SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const CLE_SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Faux si les variables Supabase manquent (.env.local absent) : l'application ne peut pas démarrer. */
export const CONFIG_SUPABASE_OK = Boolean(URL_SUPABASE && CLE_SUPABASE);

let client: SupabaseClient | null = null;
function supabase() {
  if (!client) {
    client = createClient(URL_SUPABASE!, CLE_SUPABASE!, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "devi-fe-agbale-auth" },
    });
  }
  return client;
}

/** Client Supabase (session de l'utilisateur connecté), partagé avec le tableau de bord de pilotage. */
export const clientSupabase = () => supabase();

// ---------- Connexion ----------

/** Comptes de démonstration créés dans Supabase (Authentication > Users). Le mot de passe est donné au jury à part. */
export const EMAILS_DEMO: Record<Role, string> = {
  agent: "agent@example.com",
  educatrice: "educatrice@example.com",
  pilotage: "pilotage@example.com",
  relais: "relais@example.com",
};

const FONCTIONS: Record<Role, string> = {
  agent: "Agent de santé",
  educatrice: "Éducatrice",
  pilotage: "District sanitaire du Golfe",
  relais: "Mère relais du quartier",
};

type LigneProfil = {
  full_name: string | null;
  active?: boolean;
  district_id?: number | null;
  zone_id?: number | null;
  role: Role | "admin";
  health_centers: { name: string } | null;
  daycares: { name: string } | null;
};

async function profilDe(userId: string, email: string | undefined): Promise<Session> {
  const { data, error } = await supabase()
    .from("profiles")
    .select("*, health_centers(name), daycares(name)")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`Lecture du profil : ${error.message}`);
  const p = data as unknown as LigneProfil | null;
  if (!p) throw new Error("Ce compte n'a pas encore de rôle. Demandez à l'administrateur de l'activer.");
  if (p.active === false) throw new Error("Ce compte est désactivé. Contactez le pilotage du district.");
  // Un administrateur (national) utilise l'interface de pilotage, sur tous les districts.
  const admin = p.role === "admin";
  const role: Role = p.role === "admin" ? "pilotage" : p.role;
  // District du compte de pilotage (sql/20_districts.sql). Avant ce script : pas de district.
  let district: string | null = null;
  if (p.district_id) {
    const d = await supabase().from("districts").select("name").eq("id", p.district_id).maybeSingle();
    district = (d.data as { name: string } | null)?.name ?? null;
  }
  // Mère relais : son quartier (sql/24_mere_relais.sql).
  let quartier: string | null = null;
  if (p.role === "relais" && p.zone_id) {
    const z = await supabase().from("zones").select("name").eq("id", p.zone_id).maybeSingle();
    quartier = (z.data as { name: string } | null)?.name ?? null;
  }
  // Le lieu sert de périmètre : pour une éducatrice c'est sa garderie, jamais son centre.
  const lieu =
    role === "educatrice"
      ? (p.daycares?.name ?? p.health_centers?.name ?? "Grand Lomé")
      : (p.health_centers?.name ?? p.daycares?.name ?? "Grand Lomé");
  return {
    role,
    nom: p.full_name || email || "Utilisateur",
    fonction: admin ? "Administration nationale" : role === "pilotage" && district ? `District sanitaire du ${district}` : FONCTIONS[role],
    lieu: admin ? "Tous les districts" : role === "pilotage" && district ? `District du ${district}` : role === "relais" ? (quartier ?? "Quartier") : lieu,
    admin,
    district,
  };
}

/**
 * Connexion par e-mail et mot de passe. Renvoie la session de l'application (rôle, nom, lieu).
 * Elle passe par le serveur de l'application (/api/connexion), qui bloque la connexion après
 * plusieurs essais ratés, puis ouvre la session Supabase avec les jetons reçus.
 */
export async function seConnecter(email: string, motDePasse: string): Promise<Session> {
  let r: Response;
  try {
    r = await fetch("/api/connexion", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: email.trim(), motDePasse }),
    });
  } catch {
    throw new ErreurReseau();
  }
  const corps = (await r.json().catch(() => ({}))) as { detail?: string; access_token?: string; refresh_token?: string };
  if (!r.ok || !corps.access_token || !corps.refresh_token) {
    throw new Error(corps.detail || "E-mail ou mot de passe incorrect.");
  }
  const { data, error } = await supabase().auth.setSession({ access_token: corps.access_token, refresh_token: corps.refresh_token });
  if (error || !data.user) throw new Error("E-mail ou mot de passe incorrect.");
  try {
    return await profilDe(data.user.id, data.user.email);
  } catch (e) {
    await supabase().auth.signOut();
    throw e;
  }
}

/** Pas de réseau (ou backend endormi) : l'action peut être rejouée plus tard. */
export class ErreurReseau extends Error {
  constructor(message = "Pas de connexion au réseau.") {
    super(message);
    this.name = "ErreurReseau";
  }
}

export function estErreurReseau(e: unknown): boolean {
  if (e instanceof ErreurReseau || e instanceof TypeError) return true;
  const m = e instanceof Error ? e.message : String(e);
  return /failed to fetch|networkerror|load failed|fetch failed|injoignable/i.test(m);
}

const horsLigne = () => typeof navigator !== "undefined" && navigator.onLine === false;

/**
 * Session Supabase encore valide au chargement de la page (null sinon).
 * Lève ErreurReseau sans réseau : l'application garde alors la session déjà ouverte.
 */
export async function sessionActuelle(): Promise<Session | null> {
  const { data, error } = await supabase().auth.getSession();
  const u = data.session?.user;
  if (!u) {
    if (horsLigne() || (error && estErreurReseau(error))) throw new ErreurReseau();
    return null;
  }
  try {
    return await profilDe(u.id, u.email);
  } catch (e) {
    if (horsLigne() || estErreurReseau(e)) throw new ErreurReseau();
    return null;
  }
}

export async function seDeconnecter() {
  // « local » : ne ferme que la session de ce navigateur. Par défaut, Supabase ferme toutes
  // les sessions du compte sur tous les appareils, or les comptes de démonstration sont partagés
  // (jury, équipe) : une déconnexion déconnectait tout le monde.
  await supabase().auth.signOut({ scope: "local" });
}

/** Événement envoyé quand le serveur refuse la session : l'application renvoie vers la connexion. */
export const SESSION_EXPIREE = "devi:session-expiree";

// ---------- Correspondances base <-> application ----------

// Codes de la base -> id du catalogue audio (voix/README_voix.md)
const CODES_BASE: Record<string, string> = {
  WELCOME: "bienvenue",
  "J-2": "rappel_j2",
  "J-1": "rappel_veille",
  J0: "rappel_jour_j",
  MISSED_3: "manque_3j",
  BIRTH_CERT: "acte_naissance",
  PESEE: "pesee",
  CROISSANCE: "croissance",
  VITAMINE_A: "annonce_vitamine_a",
  // Conseil nutrition de la semaine (règle R13) : vocal 6-23 mois en attendant ceux de chaque tranche.
  NUTRITION_6_8: "nutrition_1",
  NUTRITION_9_11: "nutrition_1",
  NUTRITION_12_23: "nutrition_1",
  NUTRITION_0_5: "nutrition_0_5",
  NUTRITION_24_59: "nutrition_24_59",
  NUTRITION_SUIVI: "nutrition_suivi",
  // Activité d'éveil de la semaine (règle R15) : vocal avant 1 an, courte vidéo ensuite.
  EVEIL_0_5: "eveil_0_5",
  EVEIL_6_11: "eveil_6_11",
  EVEIL_12_23: "eveil_12_23",
  EVEIL_24_35: "eveil_24_35",
  EVEIL_36_71: "eveil_36_71",
};

const LANGUES: Record<string, Langue> = { ewe: "ewe", mina: "mina", kabiye: "kabiye", fr: "francais" };

const numeroDose = (dose: string) => (dose === "unique" ? 1 : Number(dose));

/** « PENTA_1 » -> { code: "PENTA", dose: 1 } (BCG « unique » = dose 1 dans la base). */
export function doseVersBase(doseId: string) {
  const d = TOUTES_DOSES.find((x) => x.id === doseId);
  if (!d) throw new Error(`Dose inconnue : ${doseId}`);
  return { code: d.code, dose: numeroDose(doseId.slice(d.code.length + 1)) };
}

function doseDepuisBase(code: string, dose: number): string | undefined {
  return TOUTES_DOSES.find((d) => d.code === code && numeroDose(d.id.slice(d.code.length + 1)) === dose)?.id;
}

const normaliser = (t: string) =>
  t.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** « Centre de santé de Bè-Kpota » -> « be_kpota ». Les centres sans audio enregistré sont ignorés. */
function centreDepuisNom(nom: string | undefined): CentreId | null {
  if (!nom) return null;
  const n = normaliser(nom);
  return (Object.keys(CENTRES) as CentreId[]).find((c) => n.includes(normaliser(CENTRES[c]))) ?? null;
}

// ---------- Lecture ----------

type LigneEnfant = {
  id: string;
  first_name: string;
  birth_date: string;
  sex: Sexe;
  created_at: string;
  is_demo: boolean;
  health_centers: { name: string } | null;
  zones: { name: string } | null;
  daycares: { name: string } | null;
  guardians: { name: string | null; phone: string; language: string; is_primary: boolean }[];
  appointments: { status: string; done_at: string | null; vaccine_schedule: { vaccine_code: string; dose: number } | null }[];
  weigh_ins: {
    measured_at: string;
    weight_kg: number;
    height_cm: number | null;
    status?: CroissanceBase["statut"];
    trend?: CroissanceBase["tendance"];
    status_indicator?: CroissanceBase["indicateur"];
  }[];
};

type LigneAlerte = { id: string; child_id: string; type: string; status: AlerteBase["statut"]; created_at: string };

type LigneMessage = {
  id: string;
  child_id: string;
  template_code: string;
  status: string;
  sent_at: string | null;
  response_key: number | null;
  responded_at: string | null;
};

type LigneProtection = {
  id: string;
  category: AlerteProtection["categorie"];
  note: string | null;
  called_1011: boolean;
  child_first_name?: string | null;
  parent_phone?: string | null;
  daycare_name?: string | null;
  created_at: string;
  seen_at?: string | null;
};

type LigneSignalement = {
  id: string;
  child_id: string;
  kind: Signalement["type"];
  note: string | null;
  life_threatening: boolean;
  emergency_called_at: string | null;
  parents_contacted_at: string | null;
  parents_channel: Signalement["canalParents"];
  parents_answer: Signalement["reponseParents"];
  parents_answered_at: string | null;
  unicef_alerted_at?: string | null;
  unicef_seen_at?: string | null;
  child_first_name: string | null;
  parent_phone: string | null;
  closed_at: string | null;
  created_at: string;
  daycares: { name: string } | null;
};

/**
 * Lecture d'une table de la garderie (sql/10_garderie.sql). Tant que le script n'a pas été
 * exécuté sur Supabase, la table manque : on renvoie une liste vide au lieu de bloquer l'application.
 */
async function lireGarderie<T>(requete: PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>, nom: string): Promise<T[]> {
  const { data, error } = await requete;
  if (!error) return (data ?? []) as T[];
  if (error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message)) return [];
  throw new Error(`Lecture des ${nom} : ${error.message}`);
}

/**
 * Actes de naissance lisibles par l'utilisateur. Depuis sql/10_garderie.sql, la colonne n'est plus
 * lisible dans children : l'agent passe par la vue v_actes_naissance. Avant ce script, la vue
 * n'existe pas encore : on lit alors l'ancienne colonne, pour que l'application marche dans les deux cas.
 */
async function lireActes(sb: SupabaseClient): Promise<{ child_id: string; has_birth_certificate: boolean }[]> {
  const vue = await sb.from("v_actes_naissance").select("child_id, has_birth_certificate");
  if (!vue.error) return (vue.data ?? []) as { child_id: string; has_birth_certificate: boolean }[];
  const ancienne = await sb.from("children").select("id, has_birth_certificate");
  if (ancienne.error) return [];
  return ((ancienne.data ?? []) as { id: string; has_birth_certificate: boolean }[]).map((l) => ({
    child_id: l.id,
    has_birth_certificate: l.has_birth_certificate,
  }));
}

type LigneDepistage = { child_id: string; age_months: number; result: Enfant["depistages"][string]; specialiste_vu_le?: string | null };

/** Dépistages, avec le passage chez le spécialiste (sql/21_specialiste.sql) quand la colonne existe. */
async function lireDepistages(sb: SupabaseClient): Promise<LigneDepistage[]> {
  const avec = await sb.from("screenings").select("child_id, age_months, result, specialiste_vu_le");
  if (!avec.error) return (avec.data ?? []) as LigneDepistage[];
  return lireGarderie<LigneDepistage>(sb.from("screenings").select("child_id, age_months, result"), "dépistages");
}

/** Date-heure locale sans fuseau (format utilisé par les écrans). */
function dateLocale(horodatage: string) {
  const d = new Date(horodatage);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export async function chargerDepuisBase(): Promise<{
  enfants: Enfant[];
  messages: MessageEnvoye[];
  signalements: Signalement[];
  protections: AlerteProtection[];
}> {
  const sb = supabase();
  // Présences des 120 derniers jours : assez pour l'écran du jour et l'historique récent.
  const depuis = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
  const [enf, msg, presences, depistages, signalements, protections, alertes, risques, fusionnes] = await Promise.all([
    sb
      .from("children")
      .select(
        `id, first_name, birth_date, sex, created_at, is_demo,
         health_centers(name), zones(name), daycares(name),
         guardians(name, phone, language, is_primary),
         appointments(status, done_at, vaccine_schedule(vaccine_code, dose)),
         weigh_ins(measured_at, weight_kg, height_cm, status, trend, status_indicator)`,
      )
      .order("created_at", { ascending: false }),
    sb
      .from("messages")
      .select("id, child_id, template_code, status, sent_at, response_key, responded_at")
      .in("status", ["sent", "delivered", "listened"])
      .order("sent_at", { ascending: false })
      .limit(1000),
    lireGarderie<{ child_id: string; day: string }>(sb.from("attendances").select("child_id, day").gte("day", depuis), "présences"),
    lireDepistages(sb),
    lireGarderie<LigneSignalement>(
      sb.from("daycare_incidents").select("*, daycares(name)").order("created_at", { ascending: false }).limit(200),
      "signalements",
    ),
    // Enfants en danger : seul le pilotage (UNICEF) les lit ; les autres rôles reçoivent une liste vide.
    lireGarderie<LigneProtection>(
      sb.from("child_protection_reports").select("*").order("created_at", { ascending: false }).limit(200),
      "signalements d'enfants en danger",
    ),
    // Alertes de la base, filtrées par rôle et par centre (sql/17_alertes_risque.sql) : l'application
    // ne les recalcule plus.
    lireGarderie<LigneAlerte>(
      sb.from("alerts").select("id, child_id, type, status, created_at").in("status", ["open", "acknowledged"]).limit(5000),
      "alertes",
    ),
    // Score de risque d'abandon : réservé à l'agent (son centre). Liste vide pour les autres rôles.
    lireGarderie<{ child_id: string; risk_score: number }>(sb.from("v_risque_enfants").select("child_id, risk_score"), "scores de risque"),
    // Dossiers réunis (anti-doublon, sql/18_doublons.sql) : l'ancienne carte QR mène au dossier gardé.
    lireGarderie<{ ancien_id: string; nouveau_id: string }>(sb.from("enfants_fusionnes").select("ancien_id, nouveau_id"), "dossiers réunis"),
  ]);
  if (enf.error) throw new Error(`Lecture des enfants : ${enf.error.message}`);
  if (msg.error) throw new Error(`Lecture des messages : ${msg.error.message}`);

  const lignesMessages = (msg.data ?? []) as LigneMessage[];
  const messages: MessageEnvoye[] = lignesMessages
    .filter((m) => m.sent_at)
    .map((m) => ({
      id: m.id,
      messageId: CODES_BASE[m.template_code] ?? m.template_code,
      enfantId: m.child_id,
      date: dateLocale(m.sent_at!),
      statut: m.response_key ? "repondu" : m.status === "listened" ? "ecoute" : "envoye",
      ...(m.response_key === 1 || m.response_key === 2 ? { reponse: String(m.response_key) as "1" | "2" } : {}),
      origine: "systeme",
    }));

  const reponsesParEnfant = new Map<string, Reponse[]>();
  for (const m of lignesMessages) {
    if (m.template_code !== "MISSED_3" || !m.response_key || !m.responded_at) continue;
    const liste = reponsesParEnfant.get(m.child_id) ?? [];
    liste.push({ date: dateLocale(m.responded_at).slice(0, 10), choix: m.response_key === 1 ? "vient" : "empechement" });
    reponsesParEnfant.set(m.child_id, liste);
  }

  // Acte de naissance : vue réservée à l'agent (sql/10_garderie.sql) ; l'éducatrice n'y a pas accès.
  const actes = new Map((await lireActes(sb)).map((a) => [a.child_id, a.has_birth_certificate]));

  const presencesParEnfant = new Map<string, string[]>();
  for (const p of presences) presencesParEnfant.set(p.child_id, [...(presencesParEnfant.get(p.child_id) ?? []), p.day]);
  const depistagesParEnfant = new Map<string, Enfant["depistages"]>();
  const specialistesParEnfant = new Map<string, Record<string, string | null>>();
  for (const d of depistages) {
    depistagesParEnfant.set(d.child_id, { ...depistagesParEnfant.get(d.child_id), [String(d.age_months)]: d.result });
    if (d.result === "a_orienter") {
      specialistesParEnfant.set(d.child_id, { ...specialistesParEnfant.get(d.child_id), [String(d.age_months)]: d.specialiste_vu_le ?? null });
    }
  }

  const alertesParEnfant = new Map<string, AlerteBase[]>();
  for (const a of alertes) {
    alertesParEnfant.set(a.child_id, [...(alertesParEnfant.get(a.child_id) ?? []), { id: a.id, type: a.type, statut: a.status, creeLe: a.created_at }]);
  }
  const risqueParEnfant = new Map(risques.map((r) => [r.child_id, Number(r.risk_score)]));
  const anciensParEnfant = new Map<string, string[]>();
  for (const f of fusionnes) anciensParEnfant.set(f.nouveau_id, [...(anciensParEnfant.get(f.nouveau_id) ?? []), f.ancien_id]);

  const enfants: Enfant[] = [];
  for (const l of (enf.data ?? []) as unknown as LigneEnfant[]) {
    // Les centres créés par le pilotage n'ont pas encore d'audio : on garde leur nom pour l'affichage.
    const centreConnu = centreDepuisNom(l.health_centers?.name);
    const centre: CentreId = centreConnu ?? "be_kpota";
    const tuteur = l.guardians.find((g) => g.is_primary) ?? l.guardians[0];
    const vaccins: Record<string, string> = {};
    for (const a of l.appointments) {
      if (a.status !== "done" || !a.done_at || !a.vaccine_schedule) continue;
      const id = doseDepuisBase(a.vaccine_schedule.vaccine_code, a.vaccine_schedule.dose);
      if (id) vaccins[id] = a.done_at;
    }
    const derniere = [...l.weigh_ins].sort((a, b) => b.measured_at.localeCompare(a.measured_at))[0];
    enfants.push({
      id: l.id,
      prenom: l.first_name,
      nom: "",
      sexe: l.sex,
      naissance: l.birth_date,
      mere: { nom: tuteur?.name ?? "", telephone: tuteur?.phone ?? "" },
      langue: LANGUES[tuteur?.language ?? "ewe"] ?? "ewe",
      centre,
      centreNom: l.health_centers?.name ?? "",
      quartier: l.zones?.name ?? "",
      garderie: l.daycares?.name ?? null,
      acteNaissance: actes.get(l.id) ?? false,
      inscritLe: l.created_at.slice(0, 10),
      vaccins,
      pesees: l.weigh_ins
        .map((p) => ({
          date: p.measured_at,
          poidsKg: Number(p.weight_kg),
          ...(p.height_cm ? { tailleCm: Number(p.height_cm) } : {}),
          lieu: "centre" as const,
        }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      reponses: (reponsesParEnfant.get(l.id) ?? []).sort((a, b) => a.date.localeCompare(b.date)),
      presences: (presencesParEnfant.get(l.id) ?? []).sort((a, b) => b.localeCompare(a)),
      depistages: depistagesParEnfant.get(l.id) ?? {},
      specialistes: specialistesParEnfant.get(l.id) ?? {},
      demo: !l.is_demo, // enfants inscrits pendant la démo, pas ceux du seed
      alertesBase: alertesParEnfant.get(l.id) ?? [],
      risque: risqueParEnfant.get(l.id) ?? null,
      anciensIds: anciensParEnfant.get(l.id) ?? [],
      croissanceBase: derniere
        ? { statut: derniere.status ?? null, indicateur: derniere.status_indicator ?? null, tendance: derniere.trend ?? null, date: derniere.measured_at }
        : null,
    });
  }

  const ids = new Set(enfants.map((e) => e.id));
  return {
    enfants,
    messages: messages.filter((m) => m.enfantId && ids.has(m.enfantId)),
    signalements: signalements.map((s) => ({
      id: s.id,
      enfantId: s.child_id,
      garderie: s.daycares?.name ?? null,
      type: s.kind,
      note: s.note,
      dangerVital: s.life_threatening,
      secoursAppelesLe: s.emergency_called_at && dateLocale(s.emergency_called_at),
      parentsPrevenusLe: s.parents_contacted_at && dateLocale(s.parents_contacted_at),
      canalParents: s.parents_channel,
      reponseParents: s.parents_answer,
      reponseLe: s.parents_answered_at && dateLocale(s.parents_answered_at),
      unicefAlerteLe: s.unicef_alerted_at ? dateLocale(s.unicef_alerted_at) : null,
      unicefVuLe: s.unicef_seen_at ? dateLocale(s.unicef_seen_at) : null,
      prenomEnfant: s.child_first_name,
      telephoneParents: s.parent_phone,
      closLe: s.closed_at && dateLocale(s.closed_at),
      creeLe: dateLocale(s.created_at),
    })),
    protections: protections.map((p) => ({
      id: p.id,
      categorie: p.category,
      note: p.note,
      appel1011: p.called_1011,
      prenomEnfant: p.child_first_name ?? null,
      telephoneParents: p.parent_phone ?? null,
      garderie: p.daycare_name ?? null,
      creeLe: dateLocale(p.created_at),
      vuLe: p.seen_at ? dateLocale(p.seen_at) : null,
    })),
  };
}

/**
 * Garde ce que la base ne stocke pas encore (nom de famille, empêchements traités) quand on
 * recharge depuis la base. Présences et dépistages viennent de la base depuis le 2 décembre.
 */
export function fusionnerLocal(base: Enfant[], avant: Enfant[]): Enfant[] {
  const parId = new Map(avant.map((e) => [e.id, e]));
  return base.map((e) => {
    const a = parId.get(e.id);
    if (!a) return e;
    const traitees = new Set(a.reponses.filter((r) => r.traitee).map((r) => `${r.date}|${r.choix}`));
    return {
      ...e,
      nom: e.nom || a.nom,
      quartier: e.quartier || a.quartier,
      garderie: e.garderie ?? a.garderie,
      reponses: e.reponses.map((r) => (traitees.has(`${r.date}|${r.choix}`) ? { ...r, traitee: true } : r)),
    };
  });
}

// ---------- Journal des actions (sql/16_journal_actions.sql) ----------

export type LigneJournal = {
  id: number;
  at: string;
  acteur_nom: string | null;
  acteur_role: string | null;
  action: string;
  details: Record<string, unknown> | null;
};

/** Historique d'un dossier : qui a inscrit, vacciné, pesé ou consulté, et quand (agent de son centre). */
export async function lireJournal(enfantId: string, anciensIds: string[] = []): Promise<LigneJournal[]> {
  // Dossiers réunis (anti-doublon) : leur historique suit le dossier gardé.
  const { data, error } = await supabase()
    .from("journal_actions")
    .select("id, at, acteur_nom, acteur_role, action, details")
    .in("child_id", [enfantId, ...anciensIds])
    .order("at", { ascending: false })
    .limit(200);
  if (error) {
    // Script 16 pas encore exécuté : pas d'historique, sans bloquer le dossier.
    if (error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message)) return [];
    throw new Error(`Lecture de l'historique : ${error.message}`);
  }
  return (data ?? []) as LigneJournal[];
}

// ---------- Écriture (backend) ----------

export async function backend<T = unknown>(chemin: string, methode: "GET" | "POST" | "PATCH" = "GET", corps?: unknown): Promise<T> {
  // La route serveur vérifie la session : on lui passe le jeton de l'utilisateur connecté.
  const envoyer = (jeton: string) =>
    fetch(`/api/backend/${chemin}`, {
      method: methode,
      headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
      body: corps === undefined ? undefined : JSON.stringify(corps),
    });
  const expiree = () => {
    window.dispatchEvent(new Event(SESSION_EXPIREE));
    return new Error("Session expirée : reconnectez-vous.");
  };
  // Sans réseau, on ne déconnecte pas l'utilisateur : l'action sera rejouée au retour du réseau.
  if (horsLigne()) throw new ErreurReseau();
  const { data, error } = await supabase().auth.getSession();
  const jeton = data.session?.access_token;
  if (!jeton) throw error && estErreurReseau(error) ? new ErreurReseau() : expiree();
  const tenter = async (j: string) => {
    try {
      return await envoyer(j);
    } catch {
      throw new ErreurReseau();
    }
  };
  let r = await tenter(jeton);
  if (r.status === 401) {
    // Jeton refusé (expiré ou session fermée ailleurs) : on tente un renouvellement, une fois.
    const { data: neuf, error: e2 } = await supabase().auth.refreshSession();
    if (!neuf.session) throw e2 && estErreurReseau(e2) ? new ErreurReseau() : expiree();
    r = await tenter(neuf.session.access_token);
    if (r.status === 401) throw expiree();
  }
  const json = await r.json().catch(() => ({}));
  // Render (offre gratuite) endort le backend : le relais répond 502 « backend injoignable ».
  if (r.status === 502) throw new ErreurReseau("Le serveur ne répond pas pour l'instant.");
  if (!r.ok) {
    const detail = typeof json.detail === "string" ? json.detail : JSON.stringify(json.detail ?? json);
    throw new Error(`Backend (${r.status}) : ${detail}`);
  }
  return json as T;
}
