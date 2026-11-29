// Chaînage de tâches (F9) : faire une tâche en déclenche une autre
// (« Lancer le lave-vaisselle » → « Vider le lave-vaisselle » environ 2 h plus tard).
// Fonctions pures.
//
// - Le lien vit sur la tâche d'origine : `suivante_id` et `suite_delai_min`.
// - La suite n'a pas de rythme à elle (`suite_seule`) : elle n'existe dans le check
//   que déclenchée (`declenchee_le`), puis reste là, en gris, jusqu'à être cochée ou reportée.
import { normaliser } from './normalise.ts';
import type { Tache } from './types.ts';

/** Un délai qui tombe entre 22 h et 7 h fait apparaître la suite le matin suivant, à 7 h. */
export const NUIT_DEBUT_H = 22;
export const MATIN_H = 7;

export interface Chaine {
  origine: string;
  suite: string;
  delaiMin: number;
}

/** Chaînes du catalogue : posées d'office quand les deux tâches existent (voir `liensCatalogue`). */
export const CHAINES: Chaine[] = [
  { origine: 'Lancer le lave-vaisselle', suite: 'Vider le lave-vaisselle', delaiMin: 120 },
  { origine: 'Lancer une lessive', suite: 'Étendre le linge', delaiMin: 60 },
  { origine: 'Étendre le linge', suite: 'Plier et ranger le linge', delaiMin: 1440 },
  { origine: 'Sortir les poubelles', suite: 'Remettre un sac poubelle', delaiMin: 0 },
  { origine: 'Faire les courses', suite: 'Ranger les courses', delaiMin: 0 },
];

export const DELAIS_SUITE: Array<{ min: number; libelle: string }> = [
  { min: 0, libelle: 'Tout de suite' },
  { min: 30, libelle: '30 min' },
  { min: 60, libelle: '1 h' },
  { min: 120, libelle: '2 h' },
  { min: 240, libelle: '4 h' },
  { min: 1440, libelle: '1 jour' },
];

export function libelleDelai(min: number): string {
  return DELAIS_SUITE.find((d) => d.min === min)?.libelle ?? (min % 60 === 0 ? `${min / 60} h` : `${min} min`);
}

/** Quand la suite apparaît : maintenant + délai ; la nuit, le matin suivant. Un délai nul ne change rien. */
export function momentSuite(depuis: Date, delaiMin: number): Date {
  const d = new Date(depuis.getTime() + Math.max(0, delaiMin) * 60_000);
  if (delaiMin <= 0) return d;
  const h = d.getHours();
  if (h >= NUIT_DEBUT_H) {
    d.setDate(d.getDate() + 1);
    d.setHours(MATIN_H, 0, 0, 0);
  } else if (h < MATIN_H) {
    d.setHours(MATIN_H, 0, 0, 0);
  }
  return d;
}

/** Tâche « suite » : pas de rythme à elle, elle n'existe que déclenchée. */
export function estSuite(t: Pick<Tache, 'suite_seule'>): boolean {
  return t.suite_seule === true;
}

/** La suite est déclenchée et son heure est passée : elle peut apparaître. */
export function suitePrete(t: Pick<Tache, 'declenchee_le'>, maintenant: number = Date.now()): boolean {
  if (!t.declenchee_le) return false;
  const quand = Date.parse(t.declenchee_le);
  return Number.isFinite(quand) && quand <= maintenant;
}

/** Lier `origineId` à `suiteId` ferait-il une boucle (la suite mène déjà à l'origine) ? */
export function creeBoucle(origineId: string, suiteId: string, taches: Array<Pick<Tache, 'id' | 'suivante_id'>>): boolean {
  const suivante = new Map(taches.map((t) => [t.id, t.suivante_id ?? null]));
  const vus = new Set<string>();
  let courant: string | null = suiteId;
  while (courant && !vus.has(courant)) {
    if (courant === origineId) return true;
    vus.add(courant);
    courant = suivante.get(courant) ?? null;
  }
  return false;
}

/** Les tâches qui mènent à celle-ci. */
export function originesDe<T extends Pick<Tache, 'suivante_id'>>(suiteId: string, taches: T[]): T[] {
  return taches.filter((t) => t.suivante_id === suiteId);
}

export interface LienPose {
  origineId: string;
  suiteId: string;
  delaiMin: number;
}

/**
 * Liens du catalogue à poser quand des tâches viennent d'être créées : seulement si une des deux
 * est nouvelle (un lien retiré à la main ne revient donc jamais) et si l'origine n'a pas déjà de suite.
 */
export function liensCatalogue(
  taches: Array<Pick<Tache, 'id' | 'nom' | 'suivante_id'>>,
  nouvelles: ReadonlySet<string>,
): LienPose[] {
  const trouver = (nom: string) => {
    const cle = normaliser(nom);
    const memes = taches.filter((t) => normaliser(t.nom) === cle);
    return memes.find((t) => nouvelles.has(t.id)) ?? memes[0];
  };
  const liens: LienPose[] = [];
  for (const c of CHAINES) {
    const o = trouver(c.origine);
    const s = trouver(c.suite);
    if (!o || !s || o.id === s.id || o.suivante_id) continue;
    if (!nouvelles.has(o.id) && !nouvelles.has(s.id)) continue;
    if (creeBoucle(o.id, s.id, taches)) continue;
    liens.push({ origineId: o.id, suiteId: s.id, delaiMin: c.delaiMin });
  }
  return liens;
}
