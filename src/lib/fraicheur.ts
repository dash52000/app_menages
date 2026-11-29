// Le cœur de l'appli : fraîcheur des tâches, jauge de la maison et choix
// des tâches du check. Fonctions pures, testées dans fraicheur.test.ts.
import { ajouterJours, ecart, type Jour } from './dates.ts';
import type { Piece, Tache } from './types.ts';
import { ficheDe } from './fiches.ts';
import { estSuite, suitePrete } from './chaine.ts';

/** Une tâche entre dans le check quand il lui reste 10 % de fraîcheur ou moins. */
export const SEUIL_DUE = 0.1;
/** Tâches « petites victoires », mises en tête du check. */
export const DUREE_COURTE = 2;
/** Jamais plus de tâches à la fois dans le check. */
export const MAX_CHECK = 5;
/** Tâche « Quick » : une minute ou moins. */
export const QUICK_MAX = 1;
/** « Autre proposition » : au plus trois d'affilée, puis la liste complète. */
export const MAX_AUTRES = 3;

/** Après un refus via « Autre proposition », la tâche n'est pas reproposée pendant 48 h. */
export const PAUSE_REFUS_H = 48;
/** Une tâche de fond : en retard de plus de deux fois son rythme. */
export const SEUIL_FOND = 2;

/** Quick : le champ `quick` quand il existe, sinon la durée (base pas encore à jour). */
export function estQuick(t: Pick<Tache, 'duree_min'> & { quick?: boolean | null }): boolean {
  return typeof t.quick === 'boolean' ? t.quick : t.duree_min <= QUICK_MAX;
}

/** Refusée il y a moins de 48 h : on ne la repropose pas. */
export function refuseeRecemment(t: Pick<Tache, 'refusee_le'>, maintenant: number = Date.now()): boolean {
  if (!t.refusee_le) return false;
  const quand = Date.parse(t.refusee_le);
  return Number.isFinite(quand) && maintenant - quand < PAUSE_REFUS_H * 3600 * 1000;
}

function joursDepuis(t: Tache, jour: Jour): number {
  if (!t.derniere_fois) return t.rythme_jours; // jamais faite : à faire
  return Math.max(0, ecart(t.derniere_fois, jour));
}

/** Reportée avec « Demain » et pas encore revenue. */
export function estReportee(t: Tache, jour: Jour): boolean {
  return Boolean(t.reporte_jusqu_au && t.reporte_jusqu_au > jour);
}

export function estFaiteLe(t: Tache, jour: Jour): boolean {
  return t.derniere_fois === jour;
}

export function estReserveeLe(t: Tache, jour: Jour): boolean {
  return Boolean(t.reserve_par && t.reserve_le === jour);
}

/**
 * Fraîcheur entre 0 et 1 : 1 juste après avoir fait la tâche, 0 à l'échéance
 * de son rythme, puis bloquée à 0 (aucune dette ne s'accumule).
 * Pendant un report (« Demain »), la fraîcheur est figée au jour du report :
 * reporter ne fait pas baisser la jauge.
 */
export function fraicheur(t: Tache, jour: Jour): number {
  let reference = jour;
  if (t.reporte_le && t.reporte_jusqu_au && t.reporte_le <= jour && jour <= t.reporte_jusqu_au) {
    reference = t.reporte_le;
  }
  const f = 1 - joursDepuis(t, reference) / t.rythme_jours;
  return Math.min(1, Math.max(0, f));
}

/** Urgence, sans plafond : 1 = pile à l'échéance, 2 = deux rythmes de retard. */
export function urgence(t: Tache, jour: Jour): number {
  return joursDepuis(t, jour) / t.rythme_jours;
}

/** Tâche de fond : plus de 2× son rythme depuis la dernière fois (jamais une suite, qui n'a pas de rythme). */
export function estDeFond(t: Tache, jour: Jour): boolean {
  return !estSuite(t) && urgence(t, jour) > SEUIL_FOND;
}

export function estDue(t: Tache, jour: Jour, maintenant: number = Date.now()): boolean {
  // Une suite (F9) n'a pas de rythme : elle est due quand son origine l'a déclenchée et que l'heure est passée.
  if (estSuite(t)) return !estReportee(t, jour) && suitePrete(t, maintenant);
  if (estFaiteLe(t, jour) || estReportee(t, jour)) return false;
  return 1 - urgence(t, jour) <= SEUIL_DUE + 1e-9;
}

/**
 * Jauge de la maison, en % : moyenne des fraîcheurs pondérée par la durée,
 * pour qu'oublier les poubelles ne pèse pas autant que les vitres.
 */
export function jauge(toutes: Tache[], jour: Jour): number | null {
  const taches = toutes.filter((t) => !estSuite(t)); // une suite n'a pas de fraîcheur
  const poids = taches.reduce((s, t) => s + t.duree_min, 0);
  if (!poids) return null;
  const somme = taches.reduce((s, t) => s + fraicheur(t, jour) * t.duree_min, 0);
  return Math.round((100 * somme) / poids);
}

/** Ordre du check : les suites déclenchées d'abord (la vaisselle est propre), puis les petites victoires, puis la plus urgente. */
export function trierPourCheck(taches: Tache[], jour: Jour): Tache[] {
  const rang = (t: Tache) => (estSuite(t) ? 0 : t.duree_min <= DUREE_COURTE ? 1 : 2);
  return [...taches].sort((a, b) => {
    const ca = rang(a);
    const cb = rang(b);
    if (ca !== cb) return ca - cb;
    return urgence(b, jour) - urgence(a, jour) || a.nom.localeCompare(b.nom, 'fr');
  });
}

/**
 * Tâches candidates au check : dues, ou réservées pour aujourd'hui et pas encore faites.
 * Une tâche refusée il y a moins de 48 h attend, sauf si quelqu'un l'a prise (« Je prends »).
 */
export function candidatesCheck(taches: Tache[], jour: Jour, maintenant: number = Date.now()): Tache[] {
  return trierPourCheck(
    taches.filter((t) =>
      estReserveeLe(t, jour)
        ? !estFaiteLe(t, jour)
        : estDue(t, jour, maintenant) && !refuseeRecemment(t, maintenant),
    ),
    jour,
  );
}

/**
 * La tâche de fond du check, choisie par rotation : celle proposée il y a le plus
 * longtemps (jamais proposée d'abord), puis la plus en retard.
 */
export function choisirFond(fonds: Tache[], jour: Jour): Tache | null {
  const tries = [...fonds].sort(
    (a, b) =>
      (a.fond_propose_le ?? '').localeCompare(b.fond_propose_le ?? '') ||
      urgence(b, jour) - urgence(a, jour) ||
      a.nom.localeCompare(b.nom, 'fr'),
  );
  return tries[0] ?? null;
}

/**
 * Les tâches du check (au plus `max`) et le nombre restant derrière.
 * Au plus une tâche de fond en retard par check ; les autres attendent leur tour.
 */
export function selectionCheck(
  taches: Tache[],
  jour: Jour,
  max = MAX_CHECK,
  exclure: ReadonlySet<string> = new Set(),
  maintenant: number = Date.now(),
): { liste: Tache[]; reste: number; fond: Tache | null } {
  const candidates = candidatesCheck(taches, jour, maintenant).filter((t) => !exclure.has(t.id));
  const fonds = candidates.filter((t) => estDeFond(t, jour) && !estReserveeLe(t, jour));
  const fond = choisirFond(fonds, jour);
  const c = candidates.filter((t) => !fonds.includes(t) || t === fond);
  let liste = c.slice(0, max);
  // La tâche de fond choisie doit tenir dans le check, même derrière de petites victoires.
  if (fond && !liste.includes(fond)) liste = [...liste.slice(0, Math.max(0, max - 1)), fond];
  return { liste, reste: Math.max(0, c.length - liste.length), fond };
}

/** Faite, reportée ou réservée aujourd'hui : à ne pas reproposer. */
function horsJeu(t: Tache, jour: Jour): boolean {
  return estFaiteLe(t, jour) || estReportee(t, jour) || estReserveeLe(t, jour);
}

/**
 * « Autre proposition » : la prochaine tâche à mettre à la place d'une carte.
 * D'abord les tâches dues pas encore vues, dans l'ordre du check ; s'il n'y en
 * a plus, la plus avancée des autres (sans rien montrer de son retard).
 */
export function propositionSuivante(
  taches: Tache[],
  jour: Jour,
  exclure: ReadonlySet<string>,
  o: { fondPresent?: boolean; maintenant?: number } = {},
): Tache | null {
  const maintenant = o.maintenant ?? Date.now();
  const permise = (t: Tache) => !exclure.has(t.id) && !(o.fondPresent && estDeFond(t, jour));
  const dues = candidatesCheck(taches, jour, maintenant).filter(permise);
  if (dues.length) return dues[0];
  const autres = taches
    .filter((t) => permise(t) && !estSuite(t) && !horsJeu(t, jour) && !refuseeRecemment(t, maintenant))
    .sort((a, b) => urgence(b, jour) - urgence(a, jour) || a.duree_min - b.duree_min || a.nom.localeCompare(b.nom, 'fr'));
  return autres[0] ?? null;
}

/** Les tâches Quick de la liste « J'ai 1 min », la plus en retard d'abord (refusées comprises : on les choisit soi-même). */
export function quicksDuJour(taches: Tache[], jour: Jour): Tache[] {
  return taches
    .filter((t) => estQuick(t) && (!estSuite(t) || suitePrete(t)) && !estFaiteLe(t, jour) && !estReportee(t, jour))
    .sort((a, b) => urgence(b, jour) - urgence(a, jour) || a.nom.localeCompare(b.nom, 'fr'));
}

/** Les Quick qu'on a le droit de proposer : celles refusées il y a moins de 48 h passent leur tour. */
export function quicksProposables(taches: Tache[], jour: Jour, maintenant: number = Date.now()): Tache[] {
  return quicksDuJour(taches, jour).filter((t) => !refuseeRecemment(t, maintenant));
}

/**
 * Date de « dernière fois » estimée pour une tâche créée à la configuration.
 * Les échéances sont étalées pour que chaque jour reste léger, avec environ
 * une tâche sur sept due tout de suite : le premier check n'est jamais vide,
 * et la maison démarre autour de 65 %. Jamais « faite aujourd'hui » : elle reste cochable.
 */
export function derniereFoisInitiale(index: number, rythme: number, jour: Jour): Jour {
  const k = (index * 0.6180339887 + 0.37) % 1;
  const jours = k > 0.86 ? rythme : Math.max(1, Math.round(k * 0.4 * rythme));
  return ajouterJours(jour, -jours);
}

// ---------- Pièces à l'arrêt (poêle hors saison) ----------

/** Jour depuis lequel la tâche est figée (pièce à l'arrêt), sinon null. */
export function figeeDepuis(t: Tache, pieces: Piece[]): Jour | null {
  const p = pieces.find((x) => x.id === t.piece_id);
  if (!p?.en_pause_depuis) return null;
  return ficheDe(t)?.touteAnnee ? null : p.en_pause_depuis;
}

/** Les tâches qui comptent : celles des pièces à l'arrêt sortent du check et de la jauge. */
export function tachesActives(taches: Tache[], pieces: Piece[]): Tache[] {
  if (!pieces.some((p) => p.en_pause_depuis)) return taches;
  return taches.filter((t) => !figeeDepuis(t, pieces));
}

/**
 * Date de référence d'une tâche à la remise en marche : elle avance de la
 * durée de l'arrêt, pour que la fraîcheur figée reparte telle quelle.
 * Faite pendant l'arrêt : elle repart fraîche, au jour de la remise en marche.
 */
export function dateApresReprise(derniere: Jour, arretDepuis: Jour, jour: Jour): Jour {
  const debut = derniere > arretDepuis ? derniere : arretDepuis;
  const nouvelle = ajouterJours(derniere, Math.max(0, ecart(debut, jour)));
  return nouvelle > jour ? jour : nouvelle;
}

/** Fraîcheur affichée : figée au jour de l'arrêt pour une pièce à l'arrêt. */
export function fraicheurAffichee(t: Tache, jour: Jour, pieces: Piece[]): number {
  const fige = figeeDepuis(t, pieces);
  return fraicheur(t, fige && fige < jour ? fige : jour);
}
