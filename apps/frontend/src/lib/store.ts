"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { ajouterJours, ecartJours, iso } from "./dates";
import { backend, chargerDepuisBase, doseVersBase, estErreurReseau, fusionnerLocal, seDeconnecter, sessionActuelle } from "./base";
import { prochainRdv } from "./pev";
import type { Enfant, MessageEnvoye, Pesee, Retour, Role, Session, Signalement, TypeProbleme } from "./types";

/** Libellés des comptes de démonstration (créés dans Supabase), affichés sur la page de connexion. */
export const COMPTES_DEMO: Record<Role, Pick<Session, "role" | "nom" | "fonction">> = {
  agent: { role: "agent", nom: "Akouvi Lawson", fonction: "Infirmière, agente de santé" },
  educatrice: { role: "educatrice", nom: "Delali Agbo", fonction: "Éducatrice" },
  pilotage: { role: "pilotage", nom: "Équipe de pilotage", fonction: "Pilotage national (UNICEF)" },
};

export type EtapeSimulation = "j2" | "veille" | "jour_j" | "manque_3j" | "manque_7j";

export type NouvelEnfant = Omit<Enfant, "id" | "inscritLe" | "vaccins" | "pesees" | "reponses" | "demandes" | "presences" | "depistages"> & {
  /** Doses déjà faites, avec leur date (carnet papier ou vaccins du jour). */
  vaccinsFaits: Record<string, string>;
  poidsNaissance?: number;
  /** La mère a écouté le vocal et donné son accord avant l'inscription. */
  consentement: boolean;
};

const EVENEMENTS_BASE: Record<EtapeSimulation, string> = {
  j2: "J-2",
  veille: "J-1",
  jour_j: "J0",
  manque_3j: "MISSED_3",
  manque_7j: "MISSED_7",
};

type Etat = {
  hydrate: boolean;
  session: Session | null;
  enfants: Enfant[];
  messages: MessageEnvoye[];
  decalageJours: number;
  dernierInscrit: string | null;
  /** Enfants avancés dans le temps pendant la démo (remis à zéro ensemble). */
  simules: string[];
  /** Problèmes signalés par la garderie (l'éducatrice voit les siens, l'agent ceux transmis à son centre). */
  signalements: Signalement[];
  /** Enfants dont la mère a répondu « 0 » dans le téléphone simulé (affichage de la démo). */
  desabonnes: string[];
  /** Dernière erreur de lecture ou d'écriture dans la base (affichée en bandeau). */
  erreur: string | null;
  /** Pas de réseau au dernier essai : l'écran montre les données du dernier chargement. */
  horsLigne: boolean;
  /** Actions de la garderie faites sans réseau, envoyées dès le retour du réseau (dans l'ordre). */
  enAttente: ActionEnAttente[];
};

export type ActionEnAttente = {
  id: string;
  chemin: string;
  methode: "POST" | "PATCH";
  corps: unknown;
  /** Pour l'utilisateur : « Arrivée de Kossi », « Pesée d'Ama »... */
  libelle: string;
  creeLe: string;
};

export type MotifHorsCentre = "vaccination" | "pesee" | "consultation" | "autre";

export type OuvertureHorsCentre = { id: string; prenom: string; centre: string | null; deja_suivi: boolean };

export type ResultatInscription = {
  id: string;
  /** Vrai si l'enfant était déjà inscrit (garderie ou centre) : son dossier a été complété. */
  complete: boolean;
  lieu?: string;
};

export type SuiteSignalement =
  | { action: "grave" }
  | { action: "secours" }
  | { action: "parents" }
  | { action: "reponse"; reponse: NonNullable<Signalement["reponseParents"]> }
  | { action: "clore" };

type Actions = {
  /** Session ouverte par la page de connexion (Supabase Auth). */
  ouvrirSession: (session: Session) => void;
  deconnecter: () => void;
  /** Inscrit l'enfant, ou complète son dossier s'il était déjà inscrit (anti-doublon). */
  inscrire: (data: NouvelEnfant, doublon?: { doublonDe?: string; pasDoublonDe?: string[] }) => Promise<ResultatInscription>;
  vacciner: (id: string, doses: string[]) => void;
  peser: (id: string, poidsKg: number, lieu: Pesee["lieu"], tailleCm?: number) => void;
  basculerActe: (id: string, valeur: boolean) => void;
  simuler: (id: string, etape: EtapeSimulation) => void;
  repondre: (messageId: string, choix: "1" | "2") => void;
  retourner: (messageId: string, retour: Retour) => void;
  traiterDemande: (enfantId: string, demandeId: string) => void;
  /** Agent : ouvre pour la journée le carnet d'un enfant suivi dans un autre centre (scan de sa carte). */
  ouvrirHorsCentre: (code: string, motif: MotifHorsCentre) => Promise<OuvertureHorsCentre>;
  /** Agent : la famille s'installe, le suivi passe dans son centre. */
  transferer: (enfantId: string) => Promise<void>;
  ecouter: (messageId: string) => void;
  traiterEmpechement: (id: string) => void;
  /** Dépistage « à orienter » : l'agent note le passage chez le spécialiste. */
  noterSpecialiste: (id: string, age: number, vuLe: string, note?: string) => void;
  /** Alerte de la base : prise en charge ou résolue (agent de son centre). */
  traiterAlerte: (enfantId: string, alerteId: string, action: "prise_en_charge" | "resolue") => void;
  pointer: (id: string) => void;
  depister: (id: string, age: number, resultat: Enfant["depistages"][string], reponses?: Record<string, boolean>) => void;
  /** Crée un signalement et renvoie son identifiant. */
  signaler: (id: string, probleme: { type: TypeProbleme; note?: string; dangerVital: boolean }) => Promise<string>;
  suivreSignalement: (signalementId: string, suite: SuiteSignalement) => Promise<void>;
  /** Pilotage (UNICEF) : urgence vitale prise en charge. */
  marquerPrisEnCharge: (id: string) => Promise<void>;
  /** Téléphone simulé : la mère répond « 0 » et ne reçoit plus les annonces de masse. */
  desabonner: (enfantId: string) => void;
  revenirAujourdhui: () => void;
  reinitialiser: () => void;
  rafraichir: () => Promise<void>;
  effacerErreur: () => void;
  /** Envoie les actions en attente ; s'arrête au premier échec de réseau. */
  synchroniser: () => Promise<void>;
};

export function maintenant(decalageJours: number) {
  const d = new Date();
  d.setDate(d.getDate() + decalageJours);
  return d;
}

export function auJourDe(decalageJours: number) {
  return iso(maintenant(decalageJours));
}

function horodatage(decalageJours: number, minutes = 0) {
  const d = maintenant(decalageJours);
  d.setMinutes(d.getMinutes() + minutes);
  return `${iso(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

let compteur = 0;
const idMessage = () => `n${Date.now().toString(36)}${(compteur++).toString(36)}`;

export const useStore = create<Etat & Actions>()(
  persist(
    (set, get) => {
      const majEnfant = (id: string, f: (e: Enfant) => Enfant) =>
        set((s) => ({ enfants: s.enfants.map((e) => (e.id === id ? f(e) : e)) }));

      /**
       * Écrit par le backend, ou met l'action en attente s'il n'y a pas de réseau. L'écran a déjà
       * été mis à jour. Une action passe toujours après celles qui attendent déjà (ordre gardé).
       */
      const ecrireOuAttendre = (a: Omit<ActionEnAttente, "id" | "creeLe">) => {
        const action: ActionEnAttente = { ...a, id: idMessage(), creeLe: horodatage(0) };
        if (get().enAttente.length) {
          set((s) => ({ enAttente: [...s.enAttente, action] }));
          void get().synchroniser();
          return;
        }
        backend(action.chemin, action.methode, action.corps)
          .then(() => get().rafraichir())
          .catch((e: Error) => {
            if (estErreurReseau(e)) {
              set((s) => ({ enAttente: [...s.enAttente, action], horsLigne: true }));
              return;
            }
            set({ erreur: `${action.libelle} : ${e.message}` });
            void get().rafraichir();
          });
      };
      let synchronisationEnCours = false;

      /** Écrit par le backend puis recharge. L'écran a déjà été mis à jour. */
      const ecrire = (action: () => Promise<unknown>) => {
        action()
          .then(() => get().rafraichir())
          .catch((e: Error) => {
            set({ erreur: e.message });
            void get().rafraichir();
          });
      };

      return {
        hydrate: false,
        session: null,
        enfants: [],
        messages: [],
        decalageJours: 0,
        dernierInscrit: null,
        simules: [],
        signalements: [],
        desabonnes: [],
        erreur: null,
        horsLigne: false,
        enAttente: [],

        ouvrirSession: (session) => {
          set({ session, enfants: [], messages: [], signalements: [], erreur: null });
          void get().rafraichir();
        },
        deconnecter: () => {
          // On revient toujours au jour réel : l'avance rapide ne doit pas survivre à une
          // déconnexion, sinon la démo se rouvre plusieurs jours dans le futur.
          // On efface les données gardées dans le navigateur, sauf `dernierInscrit` :
          // c'est un identifiant de démonstration, et le parcours de démonstration s'en
          // sert pour rejoindre l'enfant après un changement de rôle (étapes 2 et 3).
          // Les actions en attente appartiennent au compte qui les a faites : elles ne doivent pas
          // partir avec la session d'un autre compte. Le bandeau prévient avant de se déconnecter.
          set({ session: null, enfants: [], messages: [], signalements: [], decalageJours: 0, enAttente: [], horsLigne: false });
          void seDeconnecter();
        },

        inscrire: async (data, doublon) => {
          const { vaccinsFaits, poidsNaissance } = data;
          // La base crée le calendrier ; le backend envoie le message de bienvenue.
          const r = await backend<ResultatInscription>("app/enfants", "POST", {
            prenom: data.prenom,
            sexe: data.sexe,
            naissance: data.naissance,
            centre: data.centre,
            tuteur_nom: data.mere.nom,
            telephone: data.mere.telephone,
            langue: data.langue,
            acte_naissance: data.acteNaissance,
            vaccins_faits: Object.entries(vaccinsFaits).map(([dose, date]) => ({ ...doseVersBase(dose), date })),
            poids_kg: poidsNaissance,
            consentement: data.consentement,
            ...(doublon?.doublonDe ? { doublon_de: doublon.doublonDe } : {}),
            ...(doublon?.pasDoublonDe?.length ? { pas_doublon_de: doublon.pasDoublonDe } : {}),
          });
          const id = r.id;
          await get().rafraichir();
          // Ce que la base ne stocke pas encore (nom de famille, garderie choisie) reste dans l'application.
          // (Dossier complété : on ne remplace pas la garderie déjà connue.)
          majEnfant(id, (e) => ({ ...e, nom: data.nom || e.nom, quartier: data.quartier || e.quartier, garderie: data.garderie ?? e.garderie }));
          set({ dernierInscrit: id });
          return { id, complete: !!r.complete, lieu: r.lieu };
        },

        vacciner: (id, doses) => {
          const auJour = auJourDe(get().decalageJours);
          majEnfant(id, (e) => {
            const vaccins = { ...e.vaccins };
            for (const d of doses) vaccins[d] = auJour;
            // La base ferme les alertes « vaccin manqué » et « empêchement » du contact (déclencheur).
            const alertesBase = (e.alertesBase ?? []).filter((a) => a.type !== "missed_7d" && a.type !== "reply_unavailable");
            return { ...e, vaccins, alertesBase, reponses: e.reponses.map((r) => ({ ...r, traitee: true })) };
          });
          ecrire(() => backend(`app/enfants/${id}/vaccins`, "POST", { doses: doses.map(doseVersBase), date: auJour }));
        },

        peser: (id, poidsKg, lieu, tailleCm) => {
          const auJour = auJourDe(get().decalageJours);
          majEnfant(id, (e) => ({
            ...e,
            pesees: [...e.pesees.filter((p) => p.date !== auJour), { date: auJour, poidsKg, lieu, ...(tailleCm ? { tailleCm } : {}) }].sort((a, b) =>
              a.date.localeCompare(b.date),
            ),
          }));
          const prenom = get().enfants.find((e) => e.id === id)?.prenom ?? "l'enfant";
          ecrireOuAttendre({
            chemin: `app/enfants/${id}/pesees`,
            methode: "POST",
            corps: { date: auJour, poids_kg: poidsKg, taille_cm: tailleCm ?? null },
            libelle: `Mesure de ${prenom}`,
          });
        },

        basculerActe: (id, valeur) => {
          majEnfant(id, (e) => ({
            ...e,
            acteNaissance: valeur,
            alertesBase: valeur ? (e.alertesBase ?? []).filter((a) => a.type !== "birth_cert_missing") : e.alertesBase,
          }));
          ecrire(() => backend(`app/enfants/${id}/acte`, "PATCH", { valeur }));
        },

        simuler: (id, etape) => {
          const e = get().enfants.find((x) => x.id === id);
          if (!e) return;
          const rdv = prochainRdv(e, auJourDe(get().decalageJours)) ?? prochainRdv(e, e.naissance);
          if (!rdv) return;
          const reel = iso(new Date());
          const cible = {
            j2: ajouterJours(rdv.date, -2),
            veille: ajouterJours(rdv.date, -1),
            jour_j: rdv.date,
            manque_3j: ajouterJours(rdv.date, 3),
            manque_7j: ajouterJours(rdv.date, 7),
          }[etape];
          const decalage = ecartJours(reel, cible);
          set((s) => ({ decalageJours: decalage, simules: s.simules.includes(id) ? s.simules : [...s.simules, id] }));
          // La base décide des messages, le backend les envoie vraiment sur WhatsApp.
          ecrire(() => backend(`admin/demo/${id}/${EVENEMENTS_BASE[etape]}`, "POST"));
        },

        repondre: (messageId, choix) => {
          const m = get().messages.find((x) => x.id === messageId);
          if (!m || !m.enfantId) return;
          set((s) => ({
            messages: s.messages.map((x) => (x.id === messageId ? { ...x, statut: "repondu", reponse: choix } : x)),
          }));
          // Comme si la maman touchait le bouton sur son téléphone.
          const tel = get().enfants.find((e) => e.id === m.enfantId)?.mere.telephone ?? "";
          ecrire(() => backend("simulation/reponse", "POST", { telephone: tel, cle: Number(choix) }));
        },

        retourner: (messageId, retour) => {
          const m = get().messages.find((x) => x.id === messageId);
          if (!m || !m.enfantId || m.retour) return;
          const enfantId = m.enfantId;
          set((s) => ({
            messages: s.messages.map((x) => (x.id === messageId ? { ...x, statut: "repondu", retour } : x)),
          }));
          // Comme si la maman touchait le bouton : le backend crée la demande pour l'agent.
          const tel = get().enfants.find((e) => e.id === enfantId)?.mere.telephone ?? "";
          ecrire(() => backend("simulation/retour", "POST", { telephone: tel, retour }));
        },

        ouvrirHorsCentre: async (code, motif) => {
          const r = await backend<OuvertureHorsCentre>("app/hors-centre", "POST", { code, motif });
          await get().rafraichir();
          return r;
        },

        transferer: async (enfantId) => {
          await backend(`app/enfants/${enfantId}/transfert`, "POST");
          await get().rafraichir();
        },

        traiterDemande: (enfantId, demandeId) => {
          majEnfant(enfantId, (e) => ({
            ...e,
            demandes: e.demandes.map((d) => (d.id === demandeId ? { ...d, traitee: true } : d)),
          }));
          ecrire(() => backend(`app/demandes/${demandeId}/traitee`, "POST"));
        },

        ecouter: (messageId) => {
          const m = get().messages.find((x) => x.id === messageId);
          if (!m || m.statut !== "envoye") return;
          set((s) => ({
            messages: s.messages.map((x) => (x.id === messageId ? { ...x, statut: "ecoute" } : x)),
          }));
          if (messageId.startsWith("n")) return;
          // Avec le vrai WhatsApp, le backend refuse (409) : l'écoute vient des accusés de lecture.
          // L'agent qui écoute l'aperçu ne compte pas, on reprend simplement le statut de la base.
          backend(`app/messages/${messageId}/ecoute`, "POST")
            .catch(() => undefined)
            .finally(() => void get().rafraichir());
        },

        traiterEmpechement: (id) => {
          majEnfant(id, (e) => ({ ...e, reponses: e.reponses.map((r) => ({ ...r, traitee: true })) }));
          // Les empêchements sont des alertes de la base : on les résout.
          const e = get().enfants.find((x) => x.id === id);
          for (const a of e?.alertesBase ?? []) if (a.type === "reply_unavailable") get().traiterAlerte(id, a.id, "resolue");
        },

        noterSpecialiste: (id, age, vuLe, note) => {
          majEnfant(id, (e) => ({
            ...e,
            specialistes: { ...e.specialistes, [String(age)]: vuLe },
            alertesBase: (e.alertesBase ?? []).filter((a) => a.type !== "referral"),
          }));
          ecrire(() => backend(`app/enfants/${id}/specialiste`, "POST", { age_mois: age, vu_le: vuLe, note: note || null }));
        },

        traiterAlerte: (enfantId, alerteId, action) => {
          majEnfant(enfantId, (e) => ({
            ...e,
            alertesBase:
              action === "resolue"
                ? (e.alertesBase ?? []).filter((a) => a.id !== alerteId)
                : (e.alertesBase ?? []).map((a) => (a.id === alerteId ? { ...a, statut: "acknowledged" as const } : a)),
          }));
          ecrire(() => backend(`app/alertes/${alerteId}`, "POST", { action }));
        },

        pointer: (id) => {
          const auJour = auJourDe(get().decalageJours);
          const e = get().enfants.find((x) => x.id === id);
          if (!e) return;
          const present = !e.presences.includes(auJour);
          majEnfant(id, (x) => ({
            ...x,
            presences: present ? [auJour, ...x.presences] : x.presences.filter((p) => p !== auJour),
          }));
          // Enregistré dans la base : l'arrivée reste après une déconnexion et se voit sur tous les appareils.
          ecrireOuAttendre({
            chemin: `app/enfants/${id}/presences`,
            methode: "POST",
            corps: { date: auJour, present },
            libelle: `${present ? "Arrivée" : "Annulation de l'arrivée"} de ${e.prenom}`,
          });
        },

        depister: (id, age, resultat, reponses) => {
          const cle = String(age);
          majEnfant(id, (e) => ({ ...e, depistages: { ...e.depistages, [cle]: resultat } }));
          // Le résultat est enregistré dans la base (« à orienter » : l'éducatrice propose aux parents
          // d'aller consulter, rien n'est envoyé). Sans réseau, il attend le retour du réseau. Si la base le
          // refuse, le rechargement efface la marque : l'écran n'affiche pas un résultat non enregistré.
          const prenom = get().enfants.find((e) => e.id === id)?.prenom ?? "l'enfant";
          ecrireOuAttendre({
            chemin: `app/enfants/${id}/depistages`,
            methode: "POST",
            corps: { age_mois: age, resultat, reponses, date: auJourDe(get().decalageJours) },
            libelle: `Dépistage de ${prenom} (${age} mois)`,
          });
        },

        signaler: async (id, probleme) => {
          try {
            const { id: signalementId } = await backend<{ id: string }>(`app/enfants/${id}/signalements`, "POST", {
              type: probleme.type,
              note: probleme.note,
              danger_vital: probleme.dangerVital,
            });
            await get().rafraichir();
            return signalementId;
          } catch (e) {
            set(estErreurReseau(e) ? { horsLigne: true } : { erreur: (e as Error).message });
            throw e;
          }
        },

        suivreSignalement: async (signalementId, suite) => {
          try {
            await backend(`app/signalements/${signalementId}`, "PATCH", suite);
            await get().rafraichir();
          } catch (e) {
            set(estErreurReseau(e) ? { horsLigne: true } : { erreur: (e as Error).message });
            throw e;
          }
        },

        marquerPrisEnCharge: async (id) => {
          try {
            await backend(`app/signalements/${id}/vu`, "POST", {});
            await get().rafraichir();
          } catch (e) {
            set(estErreurReseau(e) ? { horsLigne: true } : { erreur: (e as Error).message });
          }
        },

        desabonner: (enfantId) => {
          // Comme si la maman répondait « 0 » sur son téléphone : plus d'annonces de masse.
          const tel = get().enfants.find((e) => e.id === enfantId)?.mere.telephone ?? "";
          set({ desabonnes: [...new Set([...get().desabonnes, enfantId])] });
          ecrire(() => backend("simulation/reponse", "POST", { telephone: tel, cle: 0 }));
        },

        revenirAujourdhui: () => set({ decalageJours: 0 }),

        reinitialiser: () => {
          // Remise à zéro dans la base (sql/06b_demo_envoi.sql) des enfants avancés dans le temps :
          // messages et alertes effacés, rendez-vous manqués repassés à « prévu », vaccins faits gardés.
          const ids = get().simules;
          set({ decalageJours: 0, dernierInscrit: null, simules: [] });
          ecrire(() => Promise.all(ids.map((id) => backend(`admin/demo/${id}/reset`, "POST"))));
        },

        rafraichir: async () => {
          // Sans session, la clé publique ne peut rien lire (RLS) : inutile d'appeler
          // la base, et cela évitait des 401 dans la console après une déconnexion.
          if (!get().session) return;
          // D'abord les actions en attente : sinon la base, qui ne les a pas encore, les effacerait de l'écran.
          if (get().enAttente.length) {
            await get().synchroniser();
            if (get().enAttente.length) return;
          }
          try {
            const base = await chargerDepuisBase();
            set((s) => ({
              enfants: fusionnerLocal(base.enfants, s.enfants),
              signalements: base.signalements,
              // Les annonces restent locales (id commençant par « n »).
              messages: [...base.messages, ...s.messages.filter((m) => m.id.startsWith("n"))].sort((a, b) =>
                b.date.localeCompare(a.date),
              ),
            }));
            set({ horsLigne: false });
          } catch (e) {
            set(estErreurReseau(e) ? { horsLigne: true } : { erreur: (e as Error).message });
          }
        },

        effacerErreur: () => set({ erreur: null }),

        synchroniser: async () => {
          if (synchronisationEnCours) return;
          synchronisationEnCours = true;
          try {
            while (get().enAttente.length) {
              const a = get().enAttente[0];
              try {
                await backend(a.chemin, a.methode, a.corps);
              } catch (e) {
                if (estErreurReseau(e)) {
                  set({ horsLigne: true });
                  return;
                }
                // Refus de la base (compte désactivé, enfant transféré...) : on l'affiche et on passe à la suite.
                set({ erreur: `${a.libelle} : ${(e as Error).message}` });
              }
              set((s) => ({ enAttente: s.enAttente.filter((x) => x.id !== a.id) }));
            }
            set({ horsLigne: false });
          } finally {
            synchronisationEnCours = false;
          }
        },
      };
    },
    {
      name: "devi-fe-agbale-base-v1",
      storage: createJSONStorage(() => localStorage),
      // v1 : demandes des familles sur chaque enfant.
      version: 1,
      migrate: (etat, version) => {
        const s = etat as Etat;
        if (version < 1) s.enfants = (s.enfants ?? []).map((e) => ({ ...e, demandes: e.demandes ?? [] }));
        return s;
      },
      skipHydration: true,
      partialize: (s) => {
        const { hydrate, erreur, horsLigne, ...reste } = s;
        void hydrate;
        void erreur;
        void horsLigne;
        return reste;
      },
      onRehydrateStorage: () => () => {
        // À chaque ouverture de l'application, on repart du jour réel. L'avance rapide
        // ne doit jamais survivre à un rechargement ni à une déconnexion : sinon la démo
        // se rouvre plusieurs jours dans le futur.
        useStore.setState({ decalageJours: 0 });
        // La session gardée dans le navigateur ne suffit pas : on vérifie celle de Supabase.
        void (async () => {
          let session: Session | null = null;
          try {
            session = await sessionActuelle();
          } catch {
            // Sans réseau : on garde la session et les données du dernier chargement (et les actions
            // en attente). Elles seront vérifiées et envoyées au retour du réseau.
            const avant = useStore.getState().session;
            if (avant) {
              useStore.setState({ horsLigne: true, hydrate: true });
              return;
            }
          }
          if (session) {
            useStore.setState({ session });
            await useStore.getState().rafraichir();
          } else {
            useStore.setState({ session: null, enfants: [], messages: [], signalements: [] });
          }
          useStore.setState({ hydrate: true });
        })();
      },
    },
  ),
);

/** Date du jour dans la démo (tient compte de l'avance rapide). */
export function useAuJour() {
  const d = useStore((s) => s.decalageJours);
  return auJourDe(d);
}

export function useEnfant(id: string) {
  return useStore((s) => s.enfants.find((e) => e.id === id));
}
