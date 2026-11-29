import type { Jour } from './dates.ts';
import type { EtatProduit } from './produits.ts';

export interface Foyer {
  id: string;
  code: string;
  dernier_check: Jour | null;
}

export interface Profil {
  id: string;
  foyer_id: string;
  prenom: string;
  couleur: string;
}

export interface Piece {
  id: string;
  foyer_id: string;
  nom: string;
  icone: string;
  ordre: number;
  /** V1.6 : à l'arrêt depuis ce jour (poêle hors saison), sinon null. */
  en_pause_depuis?: Jour | null;
}

export interface Tache {
  id: string;
  foyer_id: string;
  piece_id: string;
  nom: string;
  icone: string;
  rythme_jours: number;
  duree_min: number;
  derniere_fois: Jour | null;
  derniere_par: string | null;
  reporte_le: Jour | null;
  reporte_jusqu_au: Jour | null;
  reserve_par: string | null;
  reserve_le: Jour | null;
  /** V1.5 (absents tant que la base n'est pas à jour). */
  fiche?: string | null;
  note?: string | null;
  /** Ids de produits du placard (V1.8 : plus de clés de catalogue mélangées aux ids). */
  produits?: string[] | null;
  /** V1.8 : clé stable de la fiche du catalogue ; renommer la tâche ne la casse plus. */
  fiche_id?: string | null;
  /** V1.9 : tâche proposée par « J'ai 1 min » (séparé de la durée). Absent ou null : on se fie à la durée (1 min ou moins). */
  quick?: boolean | null;
  /** V1.9 : dernière fois qu'elle a été refusée via « Autre proposition » (pas reproposée avant 48 h). */
  refusee_le?: string | null;
  /** V1.9 : dernier jour où elle a été proposée comme tâche de fond (rotation). */
  fond_propose_le?: Jour | null;
  /** V1.14 : tâche déclenchée par celle-ci quand on la fait (« Vider » après « Lancer »). */
  suivante_id?: string | null;
  /** V1.14 : délai, en minutes, entre l'origine faite et l'apparition de la suite. */
  suite_delai_min?: number | null;
  /** V1.14 : tâche sans rythme à elle, qui n'existe que déclenchée par une autre. */
  suite_seule?: boolean | null;
  /** V1.14 : à partir de quand la suite apparaît ; posé quand l'origine est faite, effacé quand la suite est faite. */
  declenchee_le?: string | null;
  cree_le?: string;
}

export interface Produit {
  id: string;
  foyer_id: string;
  cle: string | null;
  nom: string;
  icone: string;
  etat: EtatProduit;
  indispensable: boolean;
  courses_le: string | null;
  maj_par: string | null;
  maj_le: string;
  /** V1.14 : où c'est rangé chez nous (renseigné quand ça coince, jamais obligatoire). */
  lieu?: string | null;
}

/** V1.14 : matériel durable (aspirateur, seau…). Une ligne n'existe qu'une fois son lieu dit, ou s'il est créé à la main. */
export interface Materiel {
  id: string;
  foyer_id: string;
  /** Clé du catalogue (materiel.ts), null pour un matériel maison. */
  cle: string | null;
  nom: string;
  icone: string;
  lieu: string | null;
  cree_le?: string;
}

export interface Membre {
  foyer_id: string;
  profil_id: string;
}

/** Ce qu'on peut faire d'une tâche, dans le check ou depuis une pièce. */
export type Action = 'fait' | 'fait_autre' | 'demain' | 'je_prends';
