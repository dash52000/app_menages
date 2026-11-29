// Matériel durable (F10) : ce qu'il faut sous la main pour une tâche, et où c'est rangé.
// Les fiches ne listaient que du texte (« Seau », « Raclette (idéal) »). On reconnaît ici
// ce texte pour y rattacher un lieu de rangement. Une ligne n'existe en base qu'une fois
// son lieu dit (ou si on l'a créée soi-même) : aucune configuration au départ.
import { ficheDe } from './fiches.ts';
import { normaliser } from './normalise.ts';
import type { Materiel, Tache } from './types.ts';

export interface MaterielCatalogue {
  cle: string;
  nom: string;
  icone: string;
  /** Morceaux de texte (normalisés) qui le désignent dans une fiche ; le plus long l'emporte. */
  motifs: string[];
}

export const MATERIEL: MaterielCatalogue[] = [
  { cle: 'aspirateur', nom: 'Aspirateur', icone: 'dashing-away', motifs: ['aspirateur'] },
  { cle: 'aspirateur-cendres', nom: 'Aspirateur à cendres', icone: 'fire', motifs: ['aspirateur a cendre'] },
  { cle: 'balai', nom: 'Balai', icone: 'broom', motifs: ['balai'] },
  { cle: 'pelle', nom: 'Pelle et balayette', icone: 'broom', motifs: ['pelle'] },
  { cle: 'serpilliere', nom: 'Serpillière ou balai à franges', icone: 'bucket', motifs: ['serpilliere', 'balai a frange'] },
  { cle: 'seau', nom: 'Seau', icone: 'bucket', motifs: ['seau'] },
  { cle: 'raclette', nom: 'Raclette', icone: 'window', motifs: ['raclette'] },
  { cle: 'brosse-wc', nom: 'Brosse WC', icone: 'toilet', motifs: ['brosse wc'] },
  { cle: 'brosse-dents', nom: 'Vieille brosse à dents', icone: 'toothbrush', motifs: ['brosse a dent'] },
  { cle: 'grattoir', nom: 'Grattoir vitrocéramique', icone: 'razor', motifs: ['grattoir'] },
  { cle: 'cle-purge', nom: 'Clé de purge', icone: 'hammer-and-wrench', motifs: ['cle de purge'] },
  { cle: 'arrosoir', nom: 'Arrosoir', icone: 'potted-plant', motifs: ['arrosoir'] },
];

export const MATERIEL_PAR_CLE: Record<string, MaterielCatalogue> = Object.fromEntries(MATERIEL.map((m) => [m.cle, m]));

/** Illustrations proposées pour un matériel créé à la main. */
export const ICONES_MATERIEL = ['toolbox', 'hammer-and-wrench', 'gear', 'broom', 'bucket', 'window', 'sponge', 'package', 'dashing-away', 'cyclone'];

/**
 * Sépare les textes « matériel » d'une fiche : ceux qu'on reconnaît (rattachés au catalogue,
 * donc avec un lieu possible) et les autres, qui restent du texte.
 */
export function materielDeTextes(textes: string[]): { connus: MaterielCatalogue[]; autres: string[] } {
  const connus = new Map<string, MaterielCatalogue>();
  const autres: string[] = [];
  for (const texte of textes) {
    const n = normaliser(texte);
    let meilleur: MaterielCatalogue | null = null;
    let longueur = 0;
    for (const m of MATERIEL) {
      for (const motif of m.motifs) {
        if (n.includes(motif) && motif.length > longueur) {
          meilleur = m;
          longueur = motif.length;
        }
      }
    }
    if (meilleur) connus.set(meilleur.cle, meilleur);
    else autres.push(texte);
  }
  return { connus: [...connus.values()], autres };
}

/** Le matériel à prendre pour une tâche, d'après sa fiche. */
export function materielDeTache(t: Pick<Tache, 'nom' | 'fiche_id' | 'fiche'>): { connus: MaterielCatalogue[]; autres: string[] } {
  return materielDeTextes(ficheDe(t)?.materiel ?? []);
}

/** Une ligne de la section Matériel : le catalogue et ce que le foyer a créé, avec le lieu quand on le connaît. */
export interface LigneMateriel {
  cle: string | null;
  nom: string;
  icone: string;
  lieu: string | null;
  /** Ligne en base (null tant que le lieu n'a jamais été dit). */
  id: string | null;
}

export function lignesMateriel(rows: Materiel[]): LigneMateriel[] {
  const catalogue = MATERIEL.map((m) => {
    const r = rows.find((x) => x.cle === m.cle);
    return { cle: m.cle, nom: m.nom, icone: m.icone, lieu: r?.lieu ?? null, id: r?.id ?? null };
  });
  const maison = rows
    .filter((r) => !r.cle || !MATERIEL_PAR_CLE[r.cle])
    .map((r) => ({ cle: r.cle, nom: r.nom, icone: r.icone, lieu: r.lieu, id: r.id }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return [...catalogue, ...maison];
}

/** Le lieu connu d'un matériel du catalogue (vide ou absent : on ne sait pas). */
export function lieuDe(cle: string, rows: Materiel[]): string | null {
  return rows.find((x) => x.cle === cle)?.lieu?.trim() || null;
}
