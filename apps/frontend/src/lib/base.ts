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
import type {
  AlerteBase,
  AppelRelance,
  CroissanceBase,
  Demande,
  Enfant,
  Langue,
  MessageEnvoye,
  Reponse,
  Retour,
  Role,
  Session,
  Sexe,
  Signalement,
} from "./types";
import { centreDepuisNom } from "./voix";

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
};

const FONCTIONS: Record<Role, string> = {
  agent: "Agent de santé",
  educatrice: "Éducatrice",
  pilotage: "Pilotage national (UNICEF)",
};

type LigneProfil = {
  full_name: string | null;
  active?: boolean;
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
  if (!p) throw new Error("Ce compte n'a pas encore de rôle. Demandez au pilotage de l'activer.");
  if (p.active === false) throw new Error("Ce compte est désactivé. Contactez le pilotage national.");
  // Un ancien compte « admin » est traité comme un compte de pilotage global.
  const role: Role = p.role === "admin" ? "pilotage" : p.role;
  // Le lieu sert de périmètre : pour une éducatrice c'est sa garderie, jamais son centre.
  const lieu =
    role === "educatrice"
      ? (p.daycares?.name ?? p.health_centers?.name ?? "Grand Lomé")
      : (p.health_centers?.name ?? p.daycares?.name ?? "Grand Lomé");
  return {
    role,
    nom: p.full_name || email || "Utilisateur",
    fonction: FONCTIONS[role],
    lieu: role === "pilotage" ? "Tous les districts" : lieu,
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

/**
 * Étapes à finir avant d'ouvrir l'application (sql/30_premier_acces_double_auth.sql), dans cet ordre :
 * le code de l'application d'authentification si le compte en a une, le choix d'un mot de passe
 * personnel à la place du provisoire, puis l'ajout d'une application d'authentification si la
 * double authentification est exigée pour ce rôle.
 */
export type EtapesConnexion = {
  /** Identifiant du facteur TOTP dont il faut saisir le code ; null si la session est déjà au niveau aal2. */
  code: string | null;
  motDePasse: boolean;
  enrolement: boolean;
};

type EtatSession = { doit_changer_mot_de_passe: boolean; double_auth_requise: boolean; autorisee?: boolean };

export async function etapesConnexion(): Promise<EtapesConnexion> {
  const sb = supabase();
  const [niveau, facteurs, etat] = await Promise.all([
    sb.auth.mfa.getAuthenticatorAssuranceLevel(),
    sb.auth.mfa.listFactors(),
    sb.rpc("etat_session"),
  ]);
  if (niveau.error) throw new Error(niveau.error.message);
  // Seuls les facteurs vérifiés comptent : un essai d'enrolement abandonné ne doit pas
  // empêcher de choisir le code par e-mail.
  const totp = (facteurs.data?.totp ?? []).filter((f) => f.status === "verified");
  const e = etat.error ? null : (etat.data as EtatSession | null); // avant sql/30 : aucune étape
  // Une session déjà autorisée par la base (code e-mail validé, sql/35) n'a pas à repasser par
  // l'application d'authentification, même si le compte en a une.
  const code =
    !e?.autorisee && niveau.data.nextLevel === "aal2" && niveau.data.currentLevel !== "aal2" ? (totp[0]?.id ?? null) : null;
  return {
    code,
    motDePasse: !!e?.doit_changer_mot_de_passe,
    enrolement: !!e?.double_auth_requise && !e?.autorisee && totp.length === 0,
  };
}

export const etapesFinies = (e: EtapesConnexion) => !e.code && !e.motDePasse && !e.enrolement;

/** Code à 6 chiffres de l'application d'authentification : la session passe au niveau aal2. */
export async function verifierCode(facteurId: string, code: string) {
  const { error } = await supabase().auth.mfa.challengeAndVerify({ factorId: facteurId, code });
  if (error) throw new Error(/invalid|expired/i.test(error.message) ? "Code incorrect ou expiré." : error.message);
}

/** Envoie un code à 6 chiffres sur l'adresse e-mail du profil, pour cette session. */
export async function envoyerCodeEmail(): Promise<void> {
  await appelCodeEmail("envoyer");
}

/** Valide le code reçu par e-mail ; la session est ensuite reconnue par la base. */
export async function verifierCodeEmail(code: string): Promise<void> {
  await appelCodeEmail("verifier", code);
}

async function appelCodeEmail(action: "envoyer" | "verifier", code?: string): Promise<void> {
  const { data } = await supabase().auth.getSession();
  const jeton = data.session?.access_token;
  if (!jeton) throw new Error("Session expirée : reconnectez-vous.");
  let r: Response;
  try {
    r = await fetch("/api/code-email", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ action, code }),
    });
  } catch {
    throw new ErreurReseau();
  }
  if (!r.ok) {
    const texte = await r.text().catch(() => "");
    let detail: string | undefined;
    try {
      detail = (JSON.parse(texte) as { detail?: string }).detail;
    } catch {
      detail = undefined;
    }
    throw new Error(detail || `La vérification par e-mail a échoué (HTTP ${r.status}).`);
  }
}

/** Nouvelle application d'authentification : renvoie le lien à scanner (QR code) et la clé à saisir à la main. */
export async function commencerEnrolement(): Promise<{ facteurId: string; uri: string; cle: string }> {
  const sb = supabase();
  // Un essai abandonné laisse un facteur non vérifié qui bloquerait le suivant.
  const { data: liste } = await sb.auth.mfa.listFactors();
  for (const f of liste?.all ?? []) {
    if (f.status === "unverified") await sb.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: `ɖevi ƒe agbalẽ ${new Date().toISOString().slice(0, 10)}` });
  if (error || !data) throw new Error(error?.message ?? "Double authentification indisponible.");
  return { facteurId: data.id, uri: data.totp.uri, cle: data.totp.secret };
}

/** Premier accès : remplace le mot de passe provisoire (route serveur /api/mot-de-passe). */
export async function changerMotDePasse(motDePasse: string) {
  const { data } = await supabase().auth.getSession();
  const jeton = data.session?.access_token;
  if (!jeton) throw new Error("Session expirée : reconnectez-vous.");
  let r: Response;
  try {
    r = await fetch("/api/mot-de-passe", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
      body: JSON.stringify({ motDePasse }),
    });
  } catch {
    throw new ErreurReseau();
  }
  if (!r.ok) {
    const corps = (await r.json().catch(() => ({}))) as { detail?: string };
    throw new Error(corps.detail || "Le mot de passe n'a pas pu être changé.");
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
    const session = await profilDe(u.id, u.email);
    // Connexion interrompue avant la fin (code, mot de passe, double authentification) : on la reprend
    // depuis le début plutôt que d'ouvrir une application dont la base refuserait tout.
    if (!etapesFinies(await etapesConnexion())) {
      await seDeconnecter();
      return null;
    }
    return session;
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
  VITAMINE_A: "rappel_vitamine_a",
  DEPARASITAGE: "rappel_deparasitage",
  // Conseil nutrition de la semaine (règle R13) : un vocal par tranche d'âge (audios du 4 déc.).
  NUTRITION_0_5: "nutrition_0_5",
  NUTRITION_6_8: "nutrition_6_8",
  NUTRITION_9_11: "nutrition_9_11",
  NUTRITION_12_23: "nutrition_12_23",
  NUTRITION_24_59: "nutrition_24_59",
  NUTRITION_SUIVI: "nutrition_suivi",
};

const LANGUES: Record<string, Langue> = { ewe: "ewe", mina: "mina", kabiye: "kabiye", fr: "francais" };

const numeroDose = (dose: string) => (dose === "unique" ? 1 : Number(dose));

/** « PENTA_1 » -> { code: "PENTA", dose: 1 } (BCG « unique » = dose 1 dans la base). */
export function doseVersBase(doseId: string) {
  const d = TOUTES_DOSES.find((x) => x.id === doseId);
  if (!d) throw new Error(`Dose inconnue : ${doseId}`);
  return { code: d.code, dose: numeroDose(doseId.slice(d.code.length + 1)) };
}

export function doseDepuisBase(code: string, dose: number): string | undefined {
  return TOUTES_DOSES.find((d) => d.code === code && numeroDose(d.id.slice(d.code.length + 1)) === dose)?.id;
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
  feedback: Retour | null;
  call_status: string | null;
};

const APPELS: Record<string, AppelRelance> = {
  initiated: "en_cours",
  ringing: "en_cours",
  accepted: "en_cours",
  completed: "decroche",
  unanswered: "sans_reponse",
  rejected: "refuse",
  failed: "echec",
};

type LigneDemande = {
  id: string;
  child_id: string;
  kind: Demande["type"];
  created_at: string;
  handled_at: string | null;
};

type LigneSignalement = {
  id: string;
  child_id: string;
  kind: Signalement["type"];
  note: string | null;
  life_threatening: boolean;
  emergency_called_at: string | null;
  parents_contacted_at: string | null;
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
}> {
  const sb = supabase();
  // Présences des 120 derniers jours : assez pour l'écran du jour et l'historique récent.
  const depuis = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);
  const [enf, msg, demandes, presences, depistages, signalements, alertes, risques, fusionnes, horsCentre] = await Promise.all([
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
      .select("id, child_id, template_code, status, sent_at, response_key, responded_at, feedback, call_status")
      .in("status", ["sent", "delivered", "listened"])
      .order("sent_at", { ascending: false })
      .limit(1000),
    // Demandes ouvertes, et celles traitées dans les 30 derniers jours (historique du carnet).
    // Lisibles par l'agent du centre seulement (sql/28_retours_familles.sql) : liste vide sinon.
    lireGarderie<LigneDemande>(
      sb
        .from("family_requests")
        .select("id, child_id, kind, created_at, handled_at")
        .or(`handled_at.is.null,handled_at.gte.${new Date(Date.now() - 30 * 86_400_000).toISOString()}`)
        .order("created_at", { ascending: true })
        .limit(1000),
      "demandes des familles",
    ),
    lireGarderie<{ child_id: string; day: string }>(sb.from("attendances").select("child_id, day").gte("day", depuis), "présences"),
    lireDepistages(sb),
    lireGarderie<LigneSignalement>(
      sb.from("daycare_incidents").select("*, daycares(name)").order("created_at", { ascending: false }).limit(200),
      "signalements",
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
    // Carnets d'autres centres ouverts par le scan de leur carte (sql/31_acces_hors_centre.sql).
    lireGarderie<{ child_id: string; expire_le: string }>(
      sb.from("acces_hors_centre").select("child_id, expire_le").gt("expire_le", new Date().toISOString()),
      "accès hors centre",
    ),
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
      statut: m.response_key || m.feedback ? "repondu" : m.status === "listened" ? "ecoute" : "envoye",
      ...(m.response_key === 1 || m.response_key === 2 ? { reponse: String(m.response_key) as "1" | "2" } : {}),
      ...(m.feedback ? { retour: m.feedback } : {}),
      ...(m.call_status && APPELS[m.call_status] ? { appel: APPELS[m.call_status] } : {}),
      origine: "systeme",
    }));

  const reponsesParEnfant = new Map<string, Reponse[]>();
  for (const m of lignesMessages) {
    if (m.template_code !== "MISSED_3" || !m.response_key || !m.responded_at) continue;
    const liste = reponsesParEnfant.get(m.child_id) ?? [];
    liste.push({ date: dateLocale(m.responded_at).slice(0, 10), choix: m.response_key === 1 ? "vient" : "empechement" });
    reponsesParEnfant.set(m.child_id, liste);
  }

  const demandesParEnfant = new Map<string, Demande[]>();
  for (const d of demandes) {
    const liste = demandesParEnfant.get(d.child_id) ?? [];
    liste.push({ id: d.id, type: d.kind, date: dateLocale(d.created_at), ...(d.handled_at ? { traitee: true } : {}) });
    demandesParEnfant.set(d.child_id, liste);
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
  const horsCentreParEnfant = new Map<string, string>();
  for (const a of horsCentre) {
    if ((horsCentreParEnfant.get(a.child_id) ?? "") < a.expire_le) horsCentreParEnfant.set(a.child_id, a.expire_le);
  }

  const enfants: Enfant[] = [];
  for (const l of (enf.data ?? []) as unknown as LigneEnfant[]) {
    // Un centre créé par le pilotage n'a pas d'audio : centre null (jamais l'audio d'un autre
    // centre), et son nom reste affiché grâce à centreNom.
    const centre = centreDepuisNom(l.health_centers?.name);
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
      demandes: demandesParEnfant.get(l.id) ?? [],
      presences: (presencesParEnfant.get(l.id) ?? []).sort((a, b) => b.localeCompare(a)),
      depistages: depistagesParEnfant.get(l.id) ?? {},
      specialistes: specialistesParEnfant.get(l.id) ?? {},
      demo: !l.is_demo, // enfants inscrits pendant la démo, pas ceux du seed
      alertesBase: alertesParEnfant.get(l.id) ?? [],
      risque: risqueParEnfant.get(l.id) ?? null,
      anciensIds: anciensParEnfant.get(l.id) ?? [],
      ...(horsCentreParEnfant.has(l.id) ? { accesHorsCentre: horsCentreParEnfant.get(l.id) } : {}),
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
      reponseParents: s.parents_answer,
      reponseLe: s.parents_answered_at && dateLocale(s.parents_answered_at),
      unicefAlerteLe: s.unicef_alerted_at ? dateLocale(s.unicef_alerted_at) : null,
      unicefVuLe: s.unicef_seen_at ? dateLocale(s.unicef_seen_at) : null,
      prenomEnfant: s.child_first_name,
      telephoneParents: s.parent_phone,
      closLe: s.closed_at && dateLocale(s.closed_at),
      creeLe: dateLocale(s.created_at),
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

async function appelBackend(chemin: string, methode: "GET" | "POST" | "PATCH", corps?: unknown): Promise<Response> {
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
  // Render (offre gratuite) endort le backend : le relais répond 502 « backend injoignable ».
  if (r.status === 502) throw new ErreurReseau("Le serveur ne répond pas pour l'instant.");
  if (!r.ok) {
    const json = await r.json().catch(() => ({}));
    const detail = typeof json.detail === "string" ? json.detail : JSON.stringify(json.detail ?? json);
    throw new Error(`Backend (${r.status}) : ${detail}`);
  }
  return r;
}

export async function backend<T = unknown>(chemin: string, methode: "GET" | "POST" | "PATCH" = "GET", corps?: unknown): Promise<T> {
  const r = await appelBackend(chemin, methode, corps);
  return (await r.json().catch(() => ({}))) as T;
}

/** Fichier renvoyé par le backend (vocal d'une annonce enregistrée). */
export async function backendFichier(chemin: string): Promise<Blob> {
  return (await appelBackend(chemin, "GET")).blob();
}
