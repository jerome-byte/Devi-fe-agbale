/**
 * Questionnaire de dépistage aux âges clés (9, 18, 24, 36 et 48 mois).
 *
 * Questions, âges et règle de résultat validés par le référent médical, Gerson Akagbe, le
 * 2 décembre 2026 (docs/Validation_Gerson_garderie.docx), avec ses corrections :
 * - 9 mois : « passer un objet d'une main à l'autre » relève de la préhension ;
 * - « Relation aux autres » devient « Sociabilité » ;
 * - la marche : avec appui entre 12 et 14 mois, autonome entre 14 et 24 mois (questions de
 *   18 et 24 mois réécrites) ;
 * - « à orienter » : on propose aux parents d'aller consulter, ou on les oriente vers un
 *   pédiatre pour un suivi (plus de vocal d'orientation automatique).
 * Le résultat n'est jamais un diagnostic : « rien à signaler », « à surveiller » ou « à orienter ».
 */

export type Domaine = "motricite" | "prehension" | "langage" | "audition" | "vision" | "social";

export type Question = {
  id: string;
  domaine: Domaine;
  texte: string;
  /** Réponse attendue chez un enfant qui se développe bien. */
  attendu: boolean;
  /** Une réponse inattendue ici suffit pour orienter (perte d'acquis). */
  alerte?: boolean;
};

export const LIBELLE_DOMAINE: Record<Domaine, string> = {
  motricite: "Motricité",
  prehension: "Préhension",
  langage: "Langage",
  audition: "Audition",
  vision: "Vision",
  social: "Sociabilité",
};

/** Question posée à tous les âges : un retour en arrière est toujours un signe d'alerte. */
const PERTE_ACQUIS = (age: number): Question => ({
  id: `q${age}_perte`,
  domaine: "social",
  texte: "A-t-il perdu quelque chose qu'il savait faire avant (des mots, la marche, des jeux) ?",
  attendu: false,
  alerte: true,
});

export const QUESTIONNAIRES: Record<number, Question[]> = {
  9: [
    { id: "q9_assis", domaine: "motricite", texte: "Tient-il assis tout seul, sans appui ?", attendu: true },
    { id: "q9_mains", domaine: "prehension", texte: "Prend-il un petit objet et le passe-t-il d'une main à l'autre ?", attendu: true },
    { id: "q9_sons", domaine: "langage", texte: "Fait-il des sons répétés comme « ba-ba » ou « da-da » ?", attendu: true },
    { id: "q9_bruit", domaine: "audition", texte: "Tourne-t-il la tête vers une voix ou un bruit qui vient de côté ?", attendu: true },
    { id: "q9_suit", domaine: "vision", texte: "Suit-il des yeux un objet qu'on déplace devant lui ?", attendu: true },
    { id: "q9_prenom", domaine: "social", texte: "Réagit-il quand on l'appelle par son prénom ?", attendu: true },
    PERTE_ACQUIS(9),
  ],
  18: [
    // Gerson : marche avec appui entre 12 et 14 mois, marche autonome entre 14 et 24 mois.
    { id: "q18_marche", domaine: "motricite", texte: "Marche-t-il, au moins en se tenant (à une main ou à un meuble) ?", attendu: true },
    { id: "q18_mots", domaine: "langage", texte: "Dit-il au moins trois mots, en plus de « maman » et « papa » ?", attendu: true },
    { id: "q18_consigne", domaine: "audition", texte: "Comprend-il une consigne simple sans geste (« donne-moi la balle ») ?", attendu: true },
    { id: "q18_pointe", domaine: "social", texte: "Montre-t-il du doigt ce qu'il veut ou ce qui l'intéresse ?", attendu: true },
    { id: "q18_regard", domaine: "social", texte: "Regarde-t-il dans les yeux quand on lui parle ?", attendu: true },
    { id: "q18_imite", domaine: "social", texte: "Imite-t-il des gestes (dire au revoir, applaudir) ?", attendu: true },
    PERTE_ACQUIS(18),
  ],
  24: [
    { id: "q24_marche", domaine: "motricite", texte: "Marche-t-il tout seul, sans appui ?", attendu: true },
    { id: "q24_deux_mots", domaine: "langage", texte: "Met-il deux mots ensemble (« donne eau », « maman partie ») ?", attendu: true },
    { id: "q24_corps", domaine: "langage", texte: "Montre-t-il une partie du corps quand on la nomme ?", attendu: true },
    { id: "q24_appel", domaine: "audition", texte: "Entend-il quand on l'appelle de loin, sans le voir ?", attendu: true },
    { id: "q24_petits", domaine: "vision", texte: "Voit-il et ramasse-t-il les petits objets tombés par terre ?", attendu: true },
    { id: "q24_semblant", domaine: "social", texte: "Joue-t-il à faire semblant (nourrir une poupée, téléphoner) ?", attendu: true },
    PERTE_ACQUIS(24),
  ],
  36: [
    { id: "q36_marches", domaine: "motricite", texte: "Monte-t-il les marches en alternant les pieds ?", attendu: true },
    { id: "q36_phrases", domaine: "langage", texte: "Fait-il de petites phrases de trois mots ?", attendu: true },
    { id: "q36_compris", domaine: "langage", texte: "Les adultes hors de la famille comprennent-ils la plupart de ce qu'il dit ?", attendu: true },
    { id: "q36_questions", domaine: "audition", texte: "Répond-il à des questions simples (« où ? », « qui ? ») ?", attendu: true },
    { id: "q36_rond", domaine: "vision", texte: "Copie-t-il un rond tracé devant lui ?", attendu: true },
    { id: "q36_jeux", domaine: "social", texte: "Joue-t-il avec d'autres enfants ?", attendu: true },
    PERTE_ACQUIS(36),
  ],
  48: [
    { id: "q48_saute", domaine: "motricite", texte: "Saute-t-il à pieds joints ?", attendu: true },
    { id: "q48_raconte", domaine: "langage", texte: "Raconte-t-il ce qu'il a fait dans la journée ?", attendu: true },
    { id: "q48_dessus", domaine: "audition", texte: "Comprend-il « dessus », « dessous », « dedans » ?", attendu: true },
    { id: "q48_loin", domaine: "vision", texte: "Reconnaît-il quelqu'un de loin, de l'autre côté de la cour ?", attendu: true },
    { id: "q48_bonhomme", domaine: "vision", texte: "Dessine-t-il un bonhomme avec au moins une tête et des jambes ?", attendu: true },
    { id: "q48_tour", domaine: "social", texte: "Joue-t-il avec d'autres enfants en attendant son tour ?", attendu: true },
    PERTE_ACQUIS(48),
  ],
};

export type ResultatDepistage = "ok" | "a_surveiller" | "a_orienter";

export const LIBELLE_RESULTAT: Record<ResultatDepistage, string> = {
  ok: "Rien à signaler",
  a_surveiller: "À surveiller",
  a_orienter: "À orienter",
};

/**
 * Règle validée par Gerson (2 décembre) :
 * - une perte d'acquis, ou au moins deux réponses inattendues : à orienter (proposer aux
 *   parents d'aller consulter, ou les orienter vers un pédiatre) ;
 * - une seule réponse inattendue : à surveiller (on refait les questions au prochain mois) ;
 * - sinon : rien à signaler.
 */
export function resultatSuggere(questions: Question[], reponses: Record<string, boolean>): { resultat: ResultatDepistage; inattendues: Question[] } {
  const inattendues = questions.filter((q) => q.id in reponses && reponses[q.id] !== q.attendu);
  const resultat: ResultatDepistage =
    inattendues.some((q) => q.alerte) || inattendues.length >= 2 ? "a_orienter" : inattendues.length === 1 ? "a_surveiller" : "ok";
  return { resultat, inattendues };
}
