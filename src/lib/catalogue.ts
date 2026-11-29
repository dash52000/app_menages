// Catalogue de départ : les pièces courantes et leurs tâches classiques,
// avec un rythme et une durée par défaut. Le foyer coche ce qui le concerne
// à la configuration, puis ajuste à l'usage.
// Les tâches d'une minute ou moins sont des « Quick » (bouton « J'ai 1 min »).
// Les icônes sont des noms d'illustrations (dossier public/illus, généré par
// scripts/gen-illustrations.ts à partir de Fluent Emoji, licence MIT).

import { normaliser } from './normalise.ts';

export interface TacheCatalogue {
  nom: string;
  icone: string;
  rythme: number; // jours
  duree: number; // minutes
  /** Cochée par défaut à la configuration. */
  coche: boolean;
  /** Proposée par « J'ai 1 min » (30 s à 1 min). Champ séparé de la durée. */
  quick: boolean;
}

export interface PieceCatalogue {
  cle: string;
  nom: string;
  icone: string;
  /** Proposée par défaut à la configuration. */
  coche: boolean;
  taches: TacheCatalogue[];
}

const t = (nom: string, icone: string, rythme: number, duree: number, coche = true, quick = duree <= 1): TacheCatalogue => ({
  nom,
  icone,
  rythme,
  duree,
  coche,
  quick,
});

export const CATALOGUE: PieceCatalogue[] = [
  {
    cle: 'partout',
    nom: 'Partout',
    icone: 'house',
    coche: true,
    taches: [
      t('Sortir les poubelles', 'wastebasket', 21, 2),
      // Suite de « Sortir les poubelles » (chaînage F9, voir chaine.ts) : proposée mais pas cochée d'office.
      t('Remettre un sac poubelle', 'wastebasket', 21, 1, false, false),
      t('Sortir le tri', 'recycling-symbol', 10, 2),
      t('Vitres', 'window', 90, 45),
      t('Lancer une lessive', 't-shirt', 3, 5, false),
      t('Interrupteurs et poignées', 'light-bulb', 30, 10, false),
      t('Bouches de VMC', 'dashing-away', 180, 15, false),
      t('Purger les radiateurs', 'thermometer', 365, 20, false),
      t('Faire les courses', 'shopping-cart', 7, 60, false),
      t('Ranger les courses', 'package', 7, 10, false),
    ],
  },
  {
    cle: 'cuisine',
    nom: 'Cuisine',
    icone: 'cooking',
    coche: true,
    taches: [
      t('Lancer le lave-vaisselle', 'bubbles', 2, 2, false),
      t('Vider le lave-vaisselle', 'fork-and-knife-with-plate', 4, 2),
      t('Nettoyer le plan de travail', 'sponge', 2, 5),
      t('Essuyer la façade du frigo', 'ice', 14, 1),
      t("Nettoyer l'évier", 'potable-water', 7, 5),
      t('Nettoyer les plaques', 'fire', 7, 5),
      t('Laver le sol', 'bucket', 7, 15),
      t('Micro-ondes', 'timer-clock', 30, 5),
      t('Nettoyer le frigo', 'ice', 30, 20),
      t('Détartrer la bouilloire', 'hot-beverage', 30, 10, false),
      t('Nettoyer le four', 'bread', 60, 30, false),
      t('Hotte et filtre', 'cyclone', 90, 20, false),
      t('Dégivrer le congélateur', 'snowflake', 180, 45, false),
    ],
  },
  {
    cle: 'salle-de-bain',
    nom: 'Salle de bain',
    icone: 'bathtub',
    coche: true,
    taches: [
      t('Lavabo et miroir', 'mirror', 7, 10),
      t('Douche ou baignoire', 'shower', 7, 15),
      t('Laver le sol', 'bucket', 14, 10),
      t('Changer les serviettes', 'soap', 7, 2),
      t('Essuyer le robinet', 'droplet', 3, 1),
      t('Coup de chiffon sur le miroir', 'mirror', 30, 1),
      t('Détartrer robinets et pommeau', 'droplet', 30, 15, false),
      t('Vider la poubelle', 'wastebasket', 14, 2, false),
    ],
  },
  {
    cle: 'wc',
    nom: 'WC',
    icone: 'toilet',
    coche: true,
    taches: [
      t('Nettoyer les toilettes', 'toilet', 7, 10),
      t('Coup de brosse', 'toilet', 3, 1),
      t('Laver le sol', 'bucket', 14, 5),
      t('Recharger le papier', 'roll-of-paper', 7, 2, false),
    ],
  },
  {
    cle: 'salon',
    nom: 'Salon',
    icone: 'couch-and-lamp',
    coche: true,
    taches: [
      t('Aspirateur', 'broom', 7, 20),
      t('Poussière', 'feather', 14, 15),
      t('Ranger la table basse', 'package', 3, 1),
      t('Taper les coussins', 'couch-and-lamp', 4, 1),
      t('Ranger', 'package', 3, 5, false),
      t('Laver le sol', 'bucket', 14, 15, false),
      t('Aspirer le canapé', 'couch-and-lamp', 30, 10, false),
      t('Arroser les plantes', 'potted-plant', 7, 5, false),
    ],
  },
  {
    cle: 'chambre',
    nom: 'Chambre',
    icone: 'bed',
    coche: true,
    taches: [
      t('Changer les draps', 'bed', 14, 15),
      t('Faire le lit', 'bed', 3, 1),
      t('Aérer la chambre', 'window', 2, 1),
      t('Aspirateur', 'broom', 7, 15),
      t('Poussière', 'feather', 14, 10),
      t('Retourner le matelas', 'zzz', 90, 10, false),
      t('Laver couette et oreillers', 'cloud', 180, 15, false),
    ],
  },
  {
    cle: 'entree',
    nom: 'Entrée',
    icone: 'door',
    coche: true,
    taches: [
      t('Aspirateur', 'broom', 7, 5),
      t('Secouer le paillasson', 'door', 14, 2),
      t('Vider le vide-poche', 'key', 7, 1),
      t('Ranger les chaussures', 'running-shoe', 7, 5, false),
    ],
  },
  {
    cle: 'bureau',
    nom: 'Bureau',
    icone: 'desktop-computer',
    coche: false,
    taches: [
      t('Ranger le bureau', 'card-file-box', 7, 10),
      t('Poussière et écran', 'feather', 14, 10),
      t('Aspirateur', 'broom', 7, 10),
    ],
  },
  {
    cle: 'buanderie',
    nom: 'Buanderie',
    icone: 'basket',
    coche: false,
    taches: [
      t('Lancer une lessive', 't-shirt', 3, 5),
      t('Étendre le linge', 't-shirt', 3, 10, false),
      t('Plier et ranger le linge', 'basket', 3, 15),
      t('Filtre du sèche-linge', 'dashing-away', 7, 2, false),
      t('Nettoyer le lave-linge', 'bubbles', 30, 15, false),
    ],
  },
  {
    cle: 'balcon',
    nom: 'Balcon',
    icone: 'potted-plant',
    coche: false,
    taches: [
      t('Arroser les plantes', 'droplet', 3, 5),
      t('Balayer', 'broom', 30, 10),
      t('Nettoyer le mobilier', 'chair', 90, 20, false),
    ],
  },
  {
    cle: 'poele',
    nom: 'Poêle à granulés',
    icone: 'fire',
    coche: false,
    taches: [
      t('Vider le creuset', 'bucket', 7, 2),
      t('Cendrier et aspiration', 'dashing-away', 7, 15),
      t('Nettoyer la vitre', 'window', 7, 5),
      t('Entretien annuel par un pro', 'toolbox', 365, 10),
    ],
  },
];

/** Une pièce qui a un interrupteur En marche / À l'arrêt bien visible (le poêle). */
export function estSaisonniere(piece: { nom: string; icone: string }): boolean {
  const n = piece.nom
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return piece.icone === 'fire' || /poele|chauffage|cheminee|insert/.test(n);
}

/** Banque d'illustrations proposées pour une pièce ou une tâche ajoutée à la main. */
export const BANQUE_ICONES = [
  'sparkles', 'broom', 'sponge', 'bucket', 'soap', 'bubbles', 'feather', 'droplet',
  'wastebasket', 'recycling-symbol', 'window', 'mirror', 'shower', 'bathtub', 'toilet', 'bed',
  'couch-and-lamp', 'door', 'cooking', 'fork-and-knife-with-plate', 'ice', 'fire', 'hot-beverage',
  'potted-plant', 'seedling', 't-shirt', 'basket', 'package', 'card-file-box', 'desktop-computer',
  'light-bulb', 'thermometer', 'dashing-away', 'running-shoe', 'teddy-bear', 'books', 'key',
  'hammer-and-wrench', 'house', 'chair',
];

/** Illustrations utilisées par l'interface elle-même. */
export const ICONES_INTERFACE = [
  'sparkles', 'house', 'check-mark-button', 'clapping-hands', 'sun-with-face', 'waving-hand',
  'lotion-bottle', 'warning', 'light-bulb', 'memo', 'shopping-cart', 'hammer-and-wrench',
];

export const RYTHMES: Array<{ jours: number; libelle: string }> = [
  { jours: 1, libelle: 'Chaque jour' },
  { jours: 2, libelle: 'Tous les 2 jours' },
  { jours: 3, libelle: 'Tous les 3 jours' },
  { jours: 4, libelle: 'Tous les 4 jours' },
  { jours: 7, libelle: 'Chaque semaine' },
  { jours: 10, libelle: 'Tous les 10 jours' },
  { jours: 14, libelle: 'Toutes les 2 semaines' },
  { jours: 21, libelle: 'Toutes les 3 semaines' },
  { jours: 30, libelle: 'Chaque mois' },
  { jours: 60, libelle: 'Tous les 2 mois' },
  { jours: 90, libelle: 'Chaque trimestre' },
  { jours: 180, libelle: 'Tous les 6 mois' },
  { jours: 365, libelle: 'Chaque année' },
];

export const DUREES = [1, 2, 5, 10, 15, 20, 30, 45, 60];

export function libelleRythme(jours: number): string {
  return RYTHMES.find((r) => r.jours === jours)?.libelle ?? `Tous les ${jours} jours`;
}

/** Version courte pour les listes : « tous les 2 j », « chaque sem. ». */
export function rythmeCourt(jours: number): string {
  if (jours === 1) return 'chaque jour';
  if (jours === 7) return 'chaque sem.';
  if (jours === 30) return 'chaque mois';
  if (jours === 90) return 'chaque trim.';
  if (jours === 365) return 'chaque année';
  if (jours % 30 === 0) return `tous les ${jours / 30} mois`;
  if (jours % 7 === 0) return `toutes les ${jours / 7} sem.`;
  return `tous les ${jours} j`;
}

export function libelleDuree(min: number): string {
  return min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? String(min % 60).padStart(2, '0') : ''}` : `${min} min`;
}

/**
 * Les tâches Quick du catalogue qui manquent à un foyer déjà configuré, rangées
 * dans ses pièces (reconnues par leur nom ou leur illustration).
 */
export function quicksAAjouter(
  pieces: Array<{ id: string; nom: string; icone: string }>,
  taches: Array<{ piece_id: string; nom: string }>,
): Array<{ pieceId: string; tache: TacheCatalogue }> {
  const res: Array<{ pieceId: string; tache: TacheCatalogue }> = [];
  for (const c of CATALOGUE) {
    const piece =
      pieces.find((p) => normaliser(p.nom) === normaliser(c.nom)) ?? (c.cle === 'partout' ? undefined : pieces.find((p) => p.icone === c.icone));
    if (!piece) continue;
    const deja = new Set(taches.filter((t) => t.piece_id === piece.id).map((t) => normaliser(t.nom)));
    for (const t of c.taches) if (t.quick && !deja.has(normaliser(t.nom))) res.push({ pieceId: piece.id, tache: t });
  }
  return res;
}
