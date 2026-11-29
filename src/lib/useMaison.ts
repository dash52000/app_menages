// Données de la maison : chargement, temps réel, cache hors ligne,
// file d'attente des écritures et journal d'utilisation.
//
// Toute modification est appliquée tout de suite à l'écran, puis envoyée
// à Supabase dans l'ordre. Sans réseau, elle attend dans une file gardée
// sur le téléphone et part au retour de la connexion.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { estErreurReseau, supabase } from './supabase.ts';
import { CLES, ecrire, lire } from './stockage.ts';
import { ajouterJours, aujourdhui, ecart, type Jour } from './dates.ts';
import { dateApresReprise, derniereFoisInitiale } from './fraicheur.ts';
import { cleFiche, ficheDe } from './fiches.ts';
import { liensCatalogue, momentSuite, type LienPose } from './chaine.ts';
import { detailsMarques } from './journal.ts';
import { normaliser } from './normalise.ts';
import { PRODUITS, emojiPour, type EtatProduit } from './produits.ts';
import type { Action, Foyer, Materiel, Membre, Piece, Produit, Profil, Tache } from './types.ts';

export type Statut = 'chargement' | 'ok' | 'hors-ligne' | 'introuvable';

type Table =
  | 'menage_foyers'
  | 'menage_profils'
  | 'menage_pieces'
  | 'menage_taches'
  | 'menage_historique'
  | 'menage_journal'
  | 'menage_produits'
  | 'menage_materiel';

type Ligne = Record<string, unknown>;

interface Operation {
  table: Table;
  type: 'insert' | 'update' | 'delete';
  id?: string;
  valeurs?: Ligne | Ligne[];
}

interface Etat {
  foyer: Foyer | null;
  profils: Profil[];
  pieces: Piece[];
  taches: Tache[];
  produits: Produit[];
  materiel: Materiel[];
}

interface Cache extends Etat {
  foyerId: string;
  base15?: boolean;
  base16?: boolean;
  baseRecente?: boolean;
}

/** Une session de test s'éteint d'elle-même au bout de ce nombre d'heures. */
export const DUREE_TEST_H = 3;

const VIDE: Etat = { foyer: null, profils: [], pieces: [], taches: [], produits: [], materiel: [] };

const LISTES = {
  menage_profils: 'profils',
  menage_pieces: 'pieces',
  menage_taches: 'taches',
  menage_produits: 'produits',
  menage_materiel: 'materiel',
} as const;

/** Colonnes ajoutées en V1.5 : retirées des envois tant que la base n'est pas à jour. */
const COLONNES_15 = ['fiche', 'note', 'produits'] as const;

/** La table n'existe pas encore (schema.sql pas encore relancé). */
function tableAbsente(e: { code?: string; message?: string } | null, nom = 'menage_produits'): boolean {
  return Boolean(e && (e.code === 'PGRST205' || e.code === '42P01' || (e.message ?? '').includes(nom)));
}

/**
 * Colonnes de `menage_taches` ajoutées depuis la V1.7 (schema.sql à recoller) :
 * retirées des envois tant que la base n'est pas à jour.
 */
export const COLONNES_RECENTES = ['fiche_id', 'quick', 'refusee_le', 'fond_propose_le'] as const;

/** Colonne ajoutée en V1.6 (interrupteur En marche / À l'arrêt d'une pièce). */
const COLONNES_16 = ['en_pause_depuis'] as const;

function sansColonnes(v: Ligne | Ligne[] | undefined, colonnes: readonly string[]): Ligne | Ligne[] | undefined {
  const retirer = (l: Ligne) => Object.fromEntries(Object.entries(l).filter(([k]) => !colonnes.includes(k)));
  return Array.isArray(v) ? v.map(retirer) : v ? retirer(v) : v;
}

function sansColonnes15(v: Ligne | Ligne[] | undefined): Ligne | Ligne[] | undefined {
  return sansColonnes(v, COLONNES_15);
}

/** Champs d'une tâche qui bougent quand on la fait, la reporte ou la réserve. */
const CHAMPS_ETAT = ['derniere_fois', 'derniere_par', 'reporte_le', 'reporte_jusqu_au', 'reserve_par', 'reserve_le', 'declenchee_le'] as const;

export interface NouvelleTache {
  nom: string;
  icone: string;
  rythme: number;
  duree: number;
  note?: string | null;
  produits?: string[] | null;
  /** Proposée par « J'ai 1 min » ; absent = on se fie à la durée. */
  quick?: boolean | null;
}

export interface NouvellePiece {
  nom: string;
  icone: string;
  taches: NouvelleTache[];
}

function uuid(): string {
  return crypto.randomUUID();
}

function enListe<T>(v: T | T[] | undefined): T[] {
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}

function fusionner<T extends { id: string }>(liste: T[], lignes: T[]): T[] {
  const copie = liste.slice();
  for (const l of lignes) {
    const i = copie.findIndex((x) => x.id === l.id);
    if (i === -1) copie.push(l);
    else copie[i] = { ...copie[i], ...l };
  }
  return copie;
}

function appliquer(e: Etat, op: Operation): Etat {
  if (op.table === 'menage_foyers') {
    return op.type === 'update' && e.foyer && e.foyer.id === op.id
      ? { ...e, foyer: { ...e.foyer, ...(op.valeurs as Partial<Foyer>) } }
      : e;
  }
  const cle = LISTES[op.table as keyof typeof LISTES];
  if (!cle) return e; // historique et journal : pas gardés à l'écran
  const liste = e[cle] as Array<{ id: string }>;
  if (op.type === 'insert') {
    return { ...e, [cle]: fusionner(liste, enListe(op.valeurs) as Array<{ id: string }>) };
  }
  if (op.type === 'update') {
    return { ...e, [cle]: liste.map((x) => (x.id === op.id ? { ...x, ...(op.valeurs as Ligne) } : x)) };
  }
  const suite = { ...e, [cle]: liste.filter((x) => x.id !== op.id) };
  if (op.table === 'menage_pieces') suite.taches = suite.taches.filter((t) => t.piece_id !== op.id);
  // Une tâche supprimée ne peut plus être la suite d'une autre (la base fait pareil : on delete set null).
  if (op.table === 'menage_taches') suite.taches = suite.taches.map((t) => (t.suivante_id === op.id ? { ...t, suivante_id: null } : t));
  return suite;
}

const sansValeur = (v: Ligne | Ligne[] | undefined) => !Array.isArray(v) && (!v || !Object.keys(v).length);

async function envoyer(
  op: Operation,
  base15: boolean,
  base16: boolean,
  baseRecente: boolean,
): Promise<'ok' | 'reseau' | 'refus' | 'colonne'> {
  const essai = async (valeurs: Ligne | Ligne[] | undefined) => {
    const q = supabase.from(op.table);
    return op.type === 'insert'
      ? await q.insert(valeurs as Ligne[])
      : op.type === 'update'
        ? await q.update(valeurs as Ligne).eq('id', op.id as string)
        : await q.delete().eq('id', op.id as string);
  };
  try {
    const tache = op.table === 'menage_taches';
    const piece = op.table === 'menage_pieces';
    let valeurs = op.valeurs;
    if (tache && !base15) valeurs = sansColonnes15(valeurs);
    if (tache && !baseRecente) valeurs = sansColonnes(valeurs, COLONNES_RECENTES);
    if (piece && !base16) valeurs = sansColonnes(valeurs, COLONNES_16);
    if (op.type === 'update' && valeurs && !Array.isArray(valeurs) && !Object.keys(valeurs).length) return 'ok';
    let r = await essai(valeurs);
    // Colonne inconnue : la base n'est pas à jour, on renvoie sans les champs récents,
    // puis (si ça ne suffit pas) sans ceux de la V1.5.
    if (r.error?.code === 'PGRST204' && tache) {
      const sansRecentes = sansColonnes(op.valeurs, COLONNES_RECENTES);
      if (op.type === 'update' && sansValeur(sansRecentes)) return 'ok';
      r = await essai(sansRecentes);
      if (r.error?.code === 'PGRST204') {
        const reste = sansColonnes(op.valeurs, [...COLONNES_RECENTES, ...COLONNES_15]);
        if (op.type === 'update' && sansValeur(reste)) return 'ok';
        r = await essai(reste);
      }
    }
    if (r.error?.code === 'PGRST204' && piece) {
      const reste = sansColonnes(op.valeurs, COLONNES_16);
      // Rien d'autre à enregistrer (mise à l'arrêt) : la base n'est pas à jour, on le signale.
      if (op.type === 'update' && reste && !Array.isArray(reste) && !Object.keys(reste).length) return 'colonne';
      r = await essai(reste);
      if (!r.error) return 'colonne';
    }
    if (!r.error) return 'ok';
    if (r.error.code === '23505') return 'ok'; // déjà enregistrée lors d'un envoi précédent
    if (estErreurReseau(r.error)) return 'reseau';
    console.warn('Écriture refusée par la base', op, r.error);
    return 'refus';
  } catch (e) {
    return estErreurReseau(e) ? 'reseau' : 'refus';
  }
}

/** Profil de Panier ('damien' | 'laeti') correspondant à un prénom, sinon null. */
function profilPanier(prenom: string | undefined): string | null {
  const n = normaliser(prenom ?? '');
  if (n === 'damien') return 'damien';
  if (n.startsWith('laeti')) return 'laeti';
  return null;
}

/**
 * Ajoute un produit à la liste de courses de Panier (même base Supabase),
 * avec la même logique que Panier : produit retrouvé par son nom normalisé,
 * créé s'il n'existe pas, et pas de doublon s'il est déjà sur la liste.
 */
async function ajouterDansPanier(nom: string, emoji: string, ajoutePar: string | null): Promise<'ajoute' | 'deja'> {
  const cle = normaliser(nom);
  const chercher = async () => {
    const r = await supabase.from('produits').select('id, nom, icone, masque').eq('nom_normalise', cle).maybeSingle();
    if (r.error) throw r.error;
    return r.data as { id: string; nom: string; icone: string | null; masque: boolean } | null;
  };
  let produit = await chercher();
  if (!produit) {
    const r = await supabase.from('produits').insert({ id: uuid(), nom, nom_normalise: cle, icone: emoji }).select('id, nom, icone, masque').single();
    if (r.error && r.error.code !== '23505') throw r.error;
    produit = (r.data as typeof produit) ?? (await chercher());
    if (!produit) throw new Error('Produit introuvable dans Panier');
  } else if (produit.masque) {
    await supabase.from('produits').update({ masque: false }).eq('id', produit.id);
  }
  const deja = await supabase.from('articles_liste').select('id').eq('produit_id', produit.id).eq('coche', false).limit(1);
  if (deja.error) throw deja.error;
  if (deja.data && deja.data.length) return 'deja';
  const r = await supabase.from('articles_liste').insert({
    id: uuid(),
    produit_id: produit.id,
    nom: produit.nom,
    icone: produit.icone ?? emoji,
    quantite: null,
    unite: null,
    note: null,
    ajoute_par: ajoutePar,
    coche: false,
    coche_par: null,
    coche_le: null,
  });
  if (r.error) throw r.error;
  return 'ajoute';
}

/** Lit toutes les lignes d'une table du foyer, par pages de 1000. */
export async function lireTout(table: Table, foyerId: string, tri: string): Promise<Ligne[]> {
  const toutes: Ligne[] = [];
  for (let debut = 0; ; debut += 1000) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('foyer_id', foyerId)
      .order(tri, { ascending: true })
      .range(debut, debut + 999);
    if (error) throw error;
    toutes.push(...(data as Ligne[]));
    if (!data || data.length < 1000) return toutes;
  }
}

export function useMaison(membre: Membre, onRefus?: () => void) {
  const foyerId = membre.foyer_id;
  const moi = membre.profil_id;

  const [etat, setEtat] = useState<Etat>(() => {
    const c = lire<Cache | null>(CLES.cache, null);
    return c && c.foyerId === foyerId
      ? { foyer: c.foyer, profils: c.profils, pieces: c.pieces, taches: c.taches, produits: c.produits ?? [], materiel: c.materiel ?? [] }
      : VIDE;
  });
  // La base a-t-elle les ajouts de la V1.5 (placard, fiches) ?
  const [base15, setBase15] = useState<boolean>(() => lire<Cache | null>(CLES.cache, null)?.base15 ?? true);
  const [detailBase, setDetailBase] = useState<string | null>(null);
  // La base a-t-elle la table du matériel (V1.14) ?
  const [baseMateriel, setBaseMateriel] = useState(true);
  // La base a-t-elle la colonne de la V1.6 (pièce à l'arrêt) ?
  const [base16, setBase16] = useState<boolean>(() => lire<Cache | null>(CLES.cache, null)?.base16 ?? true);
  const base16Ref = useRef(base16);
  base16Ref.current = base16;
  const base15Ref = useRef(base15);
  base15Ref.current = base15;
  // La base a-t-elle les colonnes ajoutées depuis la V1.7 (clé de fiche stable…) ?
  const [baseRecente, setBaseRecente] = useState<boolean>(() => lire<Cache | null>(CLES.cache, null)?.baseRecente ?? true);
  const baseRecenteRef = useRef(baseRecente);
  baseRecenteRef.current = baseRecente;
  // « Session de test » : les événements du journal sont marqués (details.test) pour être écartés des mesures.
  const finTest = useRef<number>(lire<number | null>(CLES.test, null) ?? 0);
  const [enTest, setEnTest] = useState(() => finTest.current > Date.now());
  const [statut, setStatut] = useState<Statut>('chargement');
  const [enAttente, setEnAttente] = useState(() => lire<Operation[]>(CLES.fileAttente, []).length);

  const etatRef = useRef(etat);
  etatRef.current = etat;
  const statutRef = useRef(statut);
  statutRef.current = statut;
  const file = useRef<Operation[]>(lire<Operation[]>(CLES.fileAttente, []));
  const envoiEnCours = useRef<Promise<boolean> | null>(null);
  const aRecharger = useRef(false);
  const chargerRef = useRef<(() => Promise<void>) | null>(null);
  const onRefusRef = useRef(onRefus);
  onRefusRef.current = onRefus;

  // Cache : l'appli s'ouvre sur le dernier état connu, même sans réseau.
  useEffect(() => {
    if (etat.foyer) ecrire(CLES.cache, { ...etat, foyerId, base15, base16, baseRecente } satisfies Cache);
  }, [etat, foyerId, base15, base16, baseRecente]);

  // La session de test s'éteint toute seule : on ne l'oublie pas allumée.
  useEffect(() => {
    if (!enTest) return;
    const id = window.setTimeout(() => setEnTest(false), Math.max(0, finTest.current - Date.now()));
    return () => window.clearTimeout(id);
  }, [enTest]);

  const sauverFile = () => {
    ecrire(CLES.fileAttente, file.current.length ? file.current : null);
    setEnAttente(file.current.length);
  };

  /**
   * Envoie la file dans l'ordre ; s'arrête au premier souci de réseau.
   * Un seul envoi à la fois : un second appel attend le même envoi.
   */
  const vider = useCallback((): Promise<boolean> => {
    if (envoiEnCours.current) return envoiEnCours.current;
    // Démarre au prochain tour : la référence est posée avant que l'envoi ne se termine.
    const envoi = Promise.resolve().then(async () => {
      try {
        while (file.current.length) {
          const r = await envoyer(file.current[0], base15Ref.current, base16Ref.current, baseRecenteRef.current);
          if (r === 'reseau') {
            setStatut('hors-ligne');
            return false;
          }
          if (r === 'refus') onRefusRef.current?.();
          if (r === 'colonne') {
            // Base pas encore en V1.6 : on le retient, on prévient, et on recharge l'état réel.
            setBase16(false);
            base16Ref.current = false;
            onRefusRef.current?.();
            aRecharger.current = true;
          }
          file.current.shift();
          sauverFile();
        }
        if (aRecharger.current) {
          aRecharger.current = false;
          window.setTimeout(() => void chargerRef.current?.(), 0);
        }
        return true;
      } finally {
        envoiEnCours.current = null;
      }
    });
    envoiEnCours.current = envoi;
    return envoi;
  }, []);

  const executer = useCallback(
    (op: Operation) => {
      setEtat((e) => appliquer(e, op));
      file.current.push(op);
      sauverFile();
      void vider();
    },
    [vider],
  );

  const charger = useCallback(async () => {
    if (!(await vider())) return; // pas de réseau : on garde l'écran tel quel
    const [f, p, pi, t, pr, colonne16, colonneRecente, ma] = await Promise.all([
      supabase.from('menage_foyers').select('*').eq('id', foyerId).maybeSingle(),
      supabase.from('menage_profils').select('*').eq('foyer_id', foyerId).order('cree_le', { ascending: true }),
      supabase.from('menage_pieces').select('*').eq('foyer_id', foyerId).order('ordre', { ascending: true }),
      supabase.from('menage_taches').select('*').eq('foyer_id', foyerId),
      supabase.from('menage_produits').select('*').eq('foyer_id', foyerId).order('cree_le', { ascending: true }),
      // Sonde de la colonne V1.6, même sans aucune pièce.
      supabase.from('menage_pieces').select('id, en_pause_depuis').eq('foyer_id', foyerId).limit(1),
      // Sonde des colonnes récentes de menage_taches (schema.sql V1.8 et suivants).
      supabase.from('menage_taches').select(['id', ...COLONNES_RECENTES].join(', ')).eq('foyer_id', foyerId).limit(1),
      supabase.from('menage_materiel').select('*').eq('foyer_id', foyerId).order('cree_le', { ascending: true }),
    ]);
    const produitsAbsents = tableAbsente(pr.error);
    const materielAbsent = tableAbsente(ma.error, 'menage_materiel');
    if (f.error || p.error || pi.error || t.error || (pr.error && !produitsAbsents) || (ma.error && !materielAbsent)) {
      setStatut('hors-ligne');
      return;
    }
    setBase15(!produitsAbsents);
    setBaseMateriel(!materielAbsent);
    const e16 = colonne16.error as { code?: string; message?: string } | null;
    const sans16 = Boolean(e16 && (e16.code === '42703' || e16.code === 'PGRST204' || /en_pause_depuis/.test(e16.message ?? '')));
    setBase16(!sans16);
    base16Ref.current = !sans16;
    const eRecente = colonneRecente.error as { code?: string; message?: string } | null;
    const sansRecente = Boolean(
      eRecente && (eRecente.code === '42703' || eRecente.code === 'PGRST204' || COLONNES_RECENTES.some((c) => (eRecente.message ?? '').includes(c))),
    );
    setBaseRecente(!sansRecente);
    baseRecenteRef.current = !sansRecente;
    setDetailBase(produitsAbsents ? `${pr.error?.code ?? ''} ${pr.error?.message ?? ''}`.trim() : null);
    if (!f.data) {
      setStatut('introuvable');
      return;
    }
    // Les modifications faites pendant le chargement (pas encore envoyées) restent visibles.
    let e: Etat = {
      foyer: f.data as Foyer,
      profils: p.data as Profil[],
      pieces: pi.data as Piece[],
      taches: t.data as Tache[],
      produits: produitsAbsents ? [] : (pr.data as Produit[]),
      materiel: materielAbsent ? [] : (ma.data as Materiel[]),
    };
    for (const op of file.current) e = appliquer(e, op);
    setEtat(e);
    setStatut('ok');
  }, [foyerId, vider]);
  chargerRef.current = charger;

  // Chargement, temps réel, rechargement au retour sur l'appli ou du réseau.
  useEffect(() => {
    void charger();

    const distant = (table: keyof typeof LISTES | 'menage_foyers') => (ev: { eventType: string; new: Ligne; old: Ligne }) => {
      if (ev.eventType === 'DELETE') {
        const id = ev.old?.id as string | undefined;
        if (id) setEtat((e) => appliquer(e, { table, type: 'delete', id }));
      } else if (table === 'menage_foyers') {
        setEtat((e) => appliquer(e, { table, type: 'update', id: ev.new.id as string, valeurs: ev.new }));
      } else {
        setEtat((e) => appliquer(e, { table, type: 'insert', valeurs: ev.new }));
      }
    };

    let canal = supabase.channel(`maison-${foyerId}`);
    for (const table of ['menage_profils', 'menage_pieces', 'menage_taches'] as const) {
      const filtre = `foyer_id=eq.${foyerId}`;
      canal = canal
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter: filtre }, distant(table))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter: filtre }, distant(table))
        // Les suppressions ne se filtrent pas côté Supabase : on ignore celles des autres foyers (id inconnus).
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table }, distant(table));
    }
    canal = canal.on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'menage_foyers', filter: `id=eq.${foyerId}` },
      distant('menage_foyers'),
    );
    canal.subscribe((s: string) => {
      if (s === 'SUBSCRIBED') void charger();
    });

    // Placard : canal à part, ouvert seulement quand la table existe (V1.5).
    const canalProduits = base15
      ? supabase
          .channel(`placard-${foyerId}`)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'menage_produits', filter: `foyer_id=eq.${foyerId}` }, distant('menage_produits'))
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'menage_produits', filter: `foyer_id=eq.${foyerId}` }, distant('menage_produits'))
          .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'menage_produits' }, distant('menage_produits'))
          .subscribe()
      : null;

    const auRetour = () => {
      if (document.visibilityState === 'visible') void charger();
    };
    const relance = () => void charger();
    document.addEventListener('visibilitychange', auRetour);
    window.addEventListener('online', relance);
    // Tant que tout n'est pas envoyé ou chargé, on réessaie régulièrement.
    const minuteur = window.setInterval(() => {
      if (file.current.length || statutRef.current !== 'ok') void charger();
    }, 30_000);

    return () => {
      document.removeEventListener('visibilitychange', auRetour);
      window.removeEventListener('online', relance);
      window.clearInterval(minuteur);
      void supabase.removeChannel(canal);
      if (canalProduits) void supabase.removeChannel(canalProduits);
    };
  }, [foyerId, charger, base15]);

  // ---------- Journal d'utilisation ----------------------------------------

  const noter = useCallback(
    (evenement: string, details: Ligne = {}, tacheId: string | null = null) => {
      executer({
        table: 'menage_journal',
        type: 'insert',
        valeurs: {
          foyer_id: foyerId,
          profil_id: moi,
          evenement,
          tache_id: tacheId,
          details: detailsMarques(details, finTest.current > Date.now()),
          cree_le: new Date().toISOString(), // heure réelle, même si l'envoi attend le réseau
        },
      });
    },
    [executer, foyerId, moi],
  );

  /** Allume ou éteint la session de test de ce téléphone (éteinte d'office après quelques heures). */
  const basculerTest = useCallback(
    (actif: boolean) => {
      if (actif) {
        finTest.current = Date.now() + DUREE_TEST_H * 3_600_000;
        ecrire(CLES.test, finTest.current);
        setEnTest(true);
        noter('session_test', { actif: true });
      } else {
        noter('session_test', { actif: false }); // marqué test lui aussi : c'est la fin de la session
        finTest.current = 0;
        ecrire(CLES.test, null);
        setEnTest(false);
      }
    },
    [noter],
  );

  // ---------- Actions sur les tâches ------------------------------------------

  const tacheActuelle = (id: string) => etatRef.current.taches.find((x) => x.id === id);

  const majTache = useCallback(
    (id: string, champs: Partial<Tache>) => executer({ table: 'menage_taches', type: 'update', id, valeurs: champs }),
    [executer],
  );

  /**
   * Fait, fait par l'autre, demain ou « je prends ».
   * Renvoie une fonction d'annulation (bouton « Annuler » pendant quelques secondes).
   */
  const agir = useCallback(
    (
      tacheId: string,
      action: Action,
      o: { depuis: 'check' | 'piece' | 'autre' | 'quick' | 'ia'; jour?: Jour; profilId?: string; silencieux?: boolean },
    ): ((silencieux?: boolean) => void) => {
      const t = tacheActuelle(tacheId);
      if (!t) return () => {};
      const jour = aujourdhui();
      const avant = Object.fromEntries(CHAMPS_ETAT.map((c) => [c, t[c]])) as Partial<Tache>;
      let historiqueId: string | null = null;
      let annulerSuite: (() => void) | null = null;

      if (action === 'fait' || action === 'fait_autre') {
        const quand = o.jour ?? jour;
        const par = action === 'fait' ? moi : (o.profilId ?? moi);
        const plusRecent = !t.derniere_fois || quand >= t.derniere_fois;
        majTache(t.id, {
          derniere_fois: plusRecent ? quand : t.derniere_fois,
          derniere_par: plusRecent ? par : t.derniere_par,
          reporte_le: null,
          reporte_jusqu_au: null,
          reserve_par: null,
          reserve_le: null,
        });
        historiqueId = uuid();
        executer({
          table: 'menage_historique',
          type: 'insert',
          valeurs: {
            id: historiqueId,
            foyer_id: foyerId,
            tache_id: t.id,
            tache_nom: t.nom,
            piece_nom: etatRef.current.pieces.find((p) => p.id === t.piece_id)?.nom ?? null,
            profil_id: par,
            fait_le: quand,
            cree_le: new Date().toISOString(),
          },
        });
        // Chaînage (F9) : une suite faite n'attend plus ; une origine faite aujourd'hui déclenche la sienne.
        if (t.declenchee_le) majTache(t.id, { declenchee_le: null });
        const suivante = t.suivante_id && quand === jour ? etatRef.current.taches.find((x) => x.id === t.suivante_id) : undefined;
        if (suivante) {
          const apparait = momentSuite(new Date(), t.suite_delai_min ?? 0);
          const avantSuite = suivante.declenchee_le ?? null;
          majTache(suivante.id, { declenchee_le: apparait.toISOString() });
          annulerSuite = () => majTache(suivante.id, { declenchee_le: avantSuite });
          noter('suite_declenchee', { origine: t.nom, suite: suivante.nom, delai_min: t.suite_delai_min ?? 0, apparait_le: apparait.toISOString() }, suivante.id);
        }
      } else if (action === 'demain') {
        majTache(t.id, { reporte_le: jour, reporte_jusqu_au: ajouterJours(jour, 1), reserve_par: null, reserve_le: null });
      } else {
        majTache(t.id, { reserve_par: moi, reserve_le: jour });
      }

      if (!o.silencieux) {
        noter(
          'bouton_tache',
          { action, depuis: o.depuis, tache: t.nom, decalage_jours: o.jour ? ecart(o.jour, jour) : 0, rythme: t.rythme_jours },
          t.id,
        );
      }

      return (silencieux = false) => {
        majTache(t.id, avant);
        annulerSuite?.();
        if (historiqueId) executer({ table: 'menage_historique', type: 'delete', id: historiqueId });
        if (!silencieux) noter('annulation', { action, depuis: o.depuis, tache: t.nom }, t.id);
      };
    },
    [executer, foyerId, majTache, moi, noter],
  );

  /**
   * « Autre proposition » : la tâche passe son tour 48 h (partout, sur les deux téléphones).
   * Rien d'autre ne change : ni report, ni fraîcheur.
   */
  const refuser = useCallback(
    (t: Tache) => {
      majTache(t.id, { refusee_le: new Date().toISOString() });
    },
    [majTache],
  );

  /** Tâche de fond proposée dans un check : la rotation s'en souvient (une écriture par jour au plus). */
  const marquerFond = useCallback(
    (tacheId: string) => {
      const jour = aujourdhui();
      const t = etatRef.current.taches.find((x) => x.id === tacheId);
      if (!t || t.fond_propose_le === jour) return;
      majTache(tacheId, { fond_propose_le: jour });
    },
    [majTache],
  );

  /**
   * Fin d'un check : mémorise le jour (rattrapage et futur rappel) et le journalise.
   * Sans détails (une Quick faite avec « J'ai 1 min »), le jour est validé sans journal.
   */
  const terminerCheck = useCallback(
    (details?: Ligne, evenement: 'check_termine' | 'check_quitte' = 'check_termine') => {
      const jour = aujourdhui();
      if (etatRef.current.foyer?.dernier_check !== jour) {
        executer({ table: 'menage_foyers', type: 'update', id: foyerId, valeurs: { dernier_check: jour } });
      }
      if (details) noter(details.vide ? 'check_vide' : evenement, details);
    },
    [executer, foyerId, noter],
  );

  // ---------- Chaînage (F9) ------------------------------------------------------

  /** Pose des liens origine → suite (catalogue ou réglage) : l'origine garde la suite et son délai, la suite perd son rythme. */
  const poserLiens = useCallback(
    (liens: LienPose[], depuis: 'catalogue' | 'reglage') => {
      for (const l of liens) {
        executer({ table: 'menage_taches', type: 'update', id: l.origineId, valeurs: { suivante_id: l.suiteId, suite_delai_min: l.delaiMin } });
        executer({ table: 'menage_taches', type: 'update', id: l.suiteId, valeurs: { suite_seule: true } });
        noter('suite_reglee', { suite: true, delai_min: l.delaiMin, depuis }, l.origineId);
      }
    },
    [executer, noter],
  );

  /** Règle (ou retire, avec `null`) la suite d'une tâche. Une suite sans plus aucune origine redevient une tâche normale. */
  const lierSuite = useCallback(
    (origine: Tache, suiteId: string | null, delaiMin: number) => {
      const taches = etatRef.current.taches;
      const ancienne = origine.suivante_id ?? null;
      if (ancienne === suiteId && (suiteId === null || (origine.suite_delai_min ?? 0) === delaiMin)) return;
      if (suiteId) {
        poserLiens([{ origineId: origine.id, suiteId, delaiMin }], 'reglage');
      } else {
        executer({ table: 'menage_taches', type: 'update', id: origine.id, valeurs: { suivante_id: null, suite_delai_min: null } });
        noter('suite_reglee', { suite: false }, origine.id);
      }
      if (ancienne && ancienne !== suiteId && !taches.some((x) => x.id !== origine.id && x.suivante_id === ancienne)) {
        executer({ table: 'menage_taches', type: 'update', id: ancienne, valeurs: { suite_seule: false, declenchee_le: null } });
      }
    },
    [executer, noter, poserLiens],
  );

  // ---------- Pièces et tâches ---------------------------------------------------

  const creerPieces = useCallback(
    (nouvelles: NouvellePiece[]) => {
      const jour = aujourdhui();
      const e = etatRef.current;
      let index = e.taches.length;
      const ordre0 = e.pieces.reduce((m, p) => Math.max(m, p.ordre + 1), 0);
      const pieces = nouvelles.map((p, i) => ({ id: uuid(), foyer_id: foyerId, nom: p.nom, icone: p.icone, ordre: ordre0 + i }));
      const taches = nouvelles.flatMap((p, i) =>
        p.taches.map((t) => ({
          id: uuid(),
          foyer_id: foyerId,
          piece_id: pieces[i].id,
          nom: t.nom,
          icone: t.icone,
          rythme_jours: t.rythme,
          duree_min: t.duree,
          fiche: cleFiche(t.nom),
          fiche_id: cleFiche(t.nom),
          quick: t.quick ?? null,
          note: t.note ?? null,
          produits: t.produits ?? null,
          derniere_fois: derniereFoisInitiale(index++, t.rythme, jour),
          derniere_par: null,
          reporte_le: null,
          reporte_jusqu_au: null,
          reserve_par: null,
          reserve_le: null,
        })),
      );
      if (pieces.length) executer({ table: 'menage_pieces', type: 'insert', valeurs: pieces });
      if (taches.length) {
        executer({ table: 'menage_taches', type: 'insert', valeurs: taches });
        poserLiens(
          liensCatalogue([...e.taches, ...taches.map((x) => ({ id: x.id, nom: x.nom, suivante_id: null }))], new Set(taches.map((x) => x.id))),
          'catalogue',
        );
      }
      return pieces.map((p) => p.id);
    },
    [executer, foyerId, poserLiens],
  );

  const modifierPiece = useCallback(
    (p: Piece, champs: Partial<Pick<Piece, 'nom' | 'icone'>>) => {
      executer({ table: 'menage_pieces', type: 'update', id: p.id, valeurs: champs });
      noter('piece_modifiee', { avant: { nom: p.nom, icone: p.icone }, apres: champs });
    },
    [executer, noter],
  );

  const supprimerPiece = useCallback(
    (p: Piece) => {
      const taches = etatRef.current.taches.filter((t) => t.piece_id === p.id);
      executer({ table: 'menage_pieces', type: 'delete', id: p.id });
      noter('piece_supprimee', { piece: p.nom, nb_taches: taches.length });
      return () => {
        executer({ table: 'menage_pieces', type: 'insert', valeurs: { ...p } });
        if (taches.length) executer({ table: 'menage_taches', type: 'insert', valeurs: taches.map((t) => ({ ...t })) });
        noter('annulation', { action: 'piece_supprimee', piece: p.nom });
      };
    },
    [executer, noter],
  );

  const ajouterTache = useCallback(
    (pieceId: string, n: NouvelleTache, depuis: 'catalogue' | 'libre' | 'ia') => {
      const id = uuid();
      executer({
        table: 'menage_taches',
        type: 'insert',
        valeurs: {
          id,
          foyer_id: foyerId,
          piece_id: pieceId,
          nom: n.nom,
          icone: n.icone,
          rythme_jours: n.rythme,
          duree_min: n.duree,
          fiche: cleFiche(n.nom),
          fiche_id: cleFiche(n.nom),
          quick: n.quick ?? null,
          note: n.note ?? null,
          produits: n.produits ?? null,
          derniere_fois: derniereFoisInitiale(etatRef.current.taches.length, n.rythme, aujourdhui()),
          derniere_par: null,
          reporte_le: null,
          reporte_jusqu_au: null,
          reserve_par: null,
          reserve_le: null,
        },
      });
      noter('tache_creee', { tache: n.nom, rythme: n.rythme, duree: n.duree, depuis }, id);
      poserLiens(liensCatalogue([...etatRef.current.taches, { id, nom: n.nom, suivante_id: null }], new Set([id])), 'catalogue');
      return id;
    },
    [executer, foyerId, noter, poserLiens],
  );

  const modifierTache = useCallback(
    (t: Tache, champs: Partial<Pick<Tache, 'nom' | 'icone' | 'rythme_jours' | 'duree_min' | 'note' | 'produits' | 'quick'>>) => {
      const pareil = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
      const changes = Object.fromEntries(
        Object.entries(champs).filter(([k, v]) => !pareil(t[k as keyof Tache], v)),
      ) as Partial<Tache>;
      // La fiche suit la tâche même si on la renomme.
      if (changes.nom && !t.fiche_id && !t.fiche) {
        const f = cleFiche(t.nom);
        if (f) {
          changes.fiche_id = f;
          changes.fiche = f;
        }
      }
      if (!Object.keys(changes).length) return;
      executer({ table: 'menage_taches', type: 'update', id: t.id, valeurs: changes });
      const avantChamps = Object.fromEntries(Object.keys(changes).map((k) => [k, t[k as keyof Tache]]));
      noter('tache_modifiee', { tache: t.nom, avant: avantChamps, apres: changes }, t.id);
    },
    [executer, noter],
  );

  const supprimerTache = useCallback(
    (t: Tache) => {
      const copie = { ...t };
      // Sa suite, si plus aucune autre tâche ne l'attend, redevient une tâche normale.
      const taches = etatRef.current.taches;
      const suite = t.suivante_id ? taches.find((x) => x.id === t.suivante_id) : undefined;
      const orpheline = Boolean(suite && !taches.some((x) => x.id !== t.id && x.suivante_id === suite.id));
      executer({ table: 'menage_taches', type: 'delete', id: t.id });
      if (suite && orpheline) executer({ table: 'menage_taches', type: 'update', id: suite.id, valeurs: { suite_seule: false, declenchee_le: null } });
      noter('tache_supprimee', { tache: t.nom, rythme: t.rythme_jours, duree: t.duree_min }, t.id);
      return () => {
        executer({ table: 'menage_taches', type: 'insert', valeurs: copie });
        if (suite && orpheline) executer({ table: 'menage_taches', type: 'update', id: suite.id, valeurs: { suite_seule: true, declenchee_le: suite.declenchee_le ?? null } });
        noter('annulation', { action: 'tache_supprimee', tache: t.nom }, t.id);
      };
    },
    [executer, noter],
  );

  // ---------- Placard -------------------------------------------------------

  /** Première configuration : les produits cochés en stock, les indispensables manquants à racheter. */
  const configurerPlacard = useCallback(
    (enStock: Set<string>) => {
      const deja = new Set(etatRef.current.produits.map((x) => x.cle));
      const maintenant = new Date().toISOString();
      const lignes = PRODUITS.filter((x) => !deja.has(x.cle) && (x.indispensable || enStock.has(x.cle))).map((x) => ({
        id: uuid(),
        foyer_id: foyerId,
        cle: x.cle,
        nom: x.nom,
        icone: x.icone,
        etat: (enStock.has(x.cle) ? 'ok' : 'vide') as EtatProduit,
        indispensable: x.indispensable,
        courses_le: null,
        maj_par: moi,
        maj_le: maintenant,
      }));
      if (lignes.length) executer({ table: 'menage_produits', type: 'insert', valeurs: lignes });
      noter('placard_configure', {
        en_stock: lignes.filter((l) => l.etat === 'ok').length,
        manquants: lignes.filter((l) => l.etat === 'vide').map((l) => l.nom),
      });
    },
    [executer, foyerId, moi, noter],
  );

  const changerEtatProduit = useCallback(
    (x: Produit, etat: EtatProduit, depuis: 'placard' | 'fiche') => {
      if (x.etat === etat) return;
      executer({
        table: 'menage_produits',
        type: 'update',
        id: x.id,
        valeurs: { etat, maj_par: moi, maj_le: new Date().toISOString(), ...(etat === 'ok' ? { courses_le: null } : {}) },
      });
      noter('produit_etat', { produit: x.nom, avant: x.etat, apres: etat, depuis });
    },
    [executer, moi, noter],
  );

  /** « Je viens de vérifier » : l'état est bon, on en garde la date (rien d'autre ne change). */
  const verifierProduit = useCallback(
    (x: Produit) => {
      executer({ table: 'menage_produits', type: 'update', id: x.id, valeurs: { maj_par: moi, maj_le: new Date().toISOString() } });
      noter('produit_verifie', { produit: x.nom, etat: x.etat });
    },
    [executer, moi, noter],
  );

  /** Ajoute un produit au placard (du catalogue par sa clé, ou un produit maison). */
  const ajouterProduit = useCallback(
    (n: { cle?: string | null; nom: string; icone: string; etat?: EtatProduit }, depuis: string): Produit => {
      const existant = n.cle ? etatRef.current.produits.find((x) => x.cle === n.cle) : undefined;
      if (existant) return existant;
      const ligne: Produit = {
        id: uuid(),
        foyer_id: foyerId,
        cle: n.cle ?? null,
        nom: n.nom,
        icone: n.icone,
        etat: n.etat ?? 'ok',
        indispensable: Boolean(n.cle && PRODUITS.find((x) => x.cle === n.cle)?.indispensable),
        courses_le: null,
        maj_par: moi,
        maj_le: new Date().toISOString(),
      };
      executer({ table: 'menage_produits', type: 'insert', valeurs: ligne as unknown as Ligne });
      noter('produit_cree', { produit: n.nom, catalogue: Boolean(n.cle), famille: PRODUITS.find((x) => x.cle === n.cle)?.famille ?? null, etat: ligne.etat, depuis });
      return ligne;
    },
    [executer, foyerId, moi, noter],
  );

  const modifierProduit = useCallback(
    (x: Produit, champs: Partial<Pick<Produit, 'nom' | 'icone'>>) => {
      executer({ table: 'menage_produits', type: 'update', id: x.id, valeurs: champs });
      noter('produit_modifie', { avant: { nom: x.nom }, apres: champs });
    },
    [executer, noter],
  );

  const supprimerProduit = useCallback(
    (x: Produit) => {
      executer({ table: 'menage_produits', type: 'delete', id: x.id });
      noter('produit_supprime', { produit: x.nom });
      return () => {
        executer({ table: 'menage_produits', type: 'insert', valeurs: { ...x } as unknown as Ligne });
        noter('annulation', { action: 'produit_supprime', produit: x.nom });
      };
    },
    [executer, noter],
  );

  /**
   * Met le produit sur la liste de courses de Panier. Il entre au placard
   * s'il n'y était pas (comme « Fini »), et garde la date de l'ajout.
   */
  const ajouterAuxCourses = useCallback(
    async (ref: { cle?: string | null; nom: string; icone: string }, depuis: string): Promise<'ajoute' | 'deja' | 'erreur'> => {
      const prenom = etatRef.current.profils.find((x) => x.id === moi)?.prenom;
      let resultat: 'ajoute' | 'deja' | 'erreur';
      try {
        resultat = await ajouterDansPanier(ref.nom, emojiPour(ref.cle ?? null), profilPanier(prenom));
      } catch (e) {
        console.warn('Ajout à Panier impossible', e);
        resultat = 'erreur';
      }
      if (resultat !== 'erreur' && base15Ref.current) {
        const x =
          etatRef.current.produits.find((y) => (ref.cle ? y.cle === ref.cle : y.nom === ref.nom)) ??
          ajouterProduit({ cle: ref.cle, nom: ref.nom, icone: ref.icone, etat: 'vide' }, 'courses');
        executer({ table: 'menage_produits', type: 'update', id: x.id, valeurs: { courses_le: new Date().toISOString() } });
      }
      noter('ajout_courses', { produit: ref.nom, resultat, depuis });
      return resultat;
    },
    [ajouterProduit, executer, moi, noter],
  );

  // ---------- Matériel et lieux de rangement (F10, F11) ---------------------------

  /** Dit où est rangé un produit du placard (vide : on ne sait pas). */
  const definirLieuProduit = useCallback(
    (x: Produit, lieu: string) => {
      const l = lieu.trim() || null;
      executer({ table: 'menage_produits', type: 'update', id: x.id, valeurs: { lieu: l } });
      noter('lieu_defini', { sorte: 'produit', nom: x.nom, a_lieu: Boolean(l) });
    },
    [executer, noter],
  );

  /** Dit où est rangé un matériel. La ligne n'est créée en base qu'à ce moment-là (catalogue) ou à sa création (matériel maison). */
  const definirLieuMateriel = useCallback(
    (ref: { id?: string | null; cle?: string | null; nom: string; icone: string }, lieu: string) => {
      const l = lieu.trim() || null;
      const liste = etatRef.current.materiel;
      const existant = (ref.id ? liste.find((x) => x.id === ref.id) : undefined) ?? (ref.cle ? liste.find((x) => x.cle === ref.cle) : undefined);
      if (existant) {
        executer({ table: 'menage_materiel', type: 'update', id: existant.id, valeurs: { lieu: l } });
      } else {
        executer({
          table: 'menage_materiel',
          type: 'insert',
          valeurs: { id: uuid(), foyer_id: foyerId, cle: ref.cle ?? null, nom: ref.nom, icone: ref.icone, lieu: l, cree_le: new Date().toISOString() },
        });
      }
      noter('lieu_defini', { sorte: 'materiel', nom: ref.nom, a_lieu: Boolean(l), catalogue: Boolean(ref.cle) });
    },
    [executer, foyerId, noter],
  );

  const ajouterMateriel = useCallback(
    (n: { nom: string; icone: string; lieu?: string }) => {
      const lieu = n.lieu?.trim() || null;
      executer({
        table: 'menage_materiel',
        type: 'insert',
        valeurs: { id: uuid(), foyer_id: foyerId, cle: null, nom: n.nom, icone: n.icone, lieu, cree_le: new Date().toISOString() },
      });
      noter('materiel_cree', { nom: n.nom, a_lieu: Boolean(lieu) });
    },
    [executer, foyerId, noter],
  );

  /** Retire un matériel (une ligne du catalogue repasse simplement « lieu inconnu »). */
  const supprimerMateriel = useCallback(
    (m: Materiel) => {
      executer({ table: 'menage_materiel', type: 'delete', id: m.id });
      noter('materiel_supprime', { nom: m.nom });
      return () => {
        executer({ table: 'menage_materiel', type: 'insert', valeurs: { ...m } as unknown as Ligne });
        noter('annulation', { action: 'materiel_supprime', nom: m.nom });
      };
    },
    [executer, noter],
  );

  // ---------- Pièce à l'arrêt (poêle hors saison) ----------------------------

  /** À l'arrêt : les tâches de la pièce sortent du check et de la jauge, leur fraîcheur est figée. */
  const mettreALArret = useCallback(
    (piece: Piece): boolean => {
      if (!base16Ref.current) return false;
      executer({ table: 'menage_pieces', type: 'update', id: piece.id, valeurs: { en_pause_depuis: aujourdhui() } });
      noter('piece_pause', { piece: piece.nom, action: 'arret' });
      return true;
    },
    [executer, noter],
  );

  /**
   * Remise en marche : chaque tâche reprend où elle en était. Sa date de
   * référence avance de la durée de l'arrêt (ou au jour même si elle a été
   * faite pendant l'arrêt), pour que la fraîcheur figée reparte telle quelle.
   */
  const remettreEnMarche = useCallback(
    (piece: Piece) => {
      const depuis = piece.en_pause_depuis;
      if (!depuis) return;
      const jour = aujourdhui();
      for (const t of etatRef.current.taches.filter((x) => x.piece_id === piece.id && !ficheDe(x)?.touteAnnee)) {
        if (!t.derniere_fois) continue;
        const nouvelle = dateApresReprise(t.derniere_fois, depuis, jour);
        if (nouvelle === t.derniere_fois) continue;
        executer({
          table: 'menage_taches',
          type: 'update',
          id: t.id,
          valeurs: { derniere_fois: nouvelle, reporte_le: null, reporte_jusqu_au: null },
        });
      }
      executer({ table: 'menage_pieces', type: 'update', id: piece.id, valeurs: { en_pause_depuis: null } });
      noter('piece_pause', { piece: piece.nom, action: 'marche', jours_arret: Math.max(0, ecart(depuis, jour)) });
    },
    [executer, noter],
  );

  const autres = useMemo(() => etat.profils.filter((p) => p.id !== moi), [etat.profils, moi]);

  return {
    ...etat,
    base15,
    base16,
    baseRecente,
    baseMateriel,
    detailBase,
    statut,
    enAttente,
    moi,
    autres,
    charger,
    noter,
    enTest,
    basculerTest,
    agir,
    refuser,
    marquerFond,
    terminerCheck,
    creerPieces,
    modifierPiece,
    supprimerPiece,
    ajouterTache,
    modifierTache,
    supprimerTache,
    configurerPlacard,
    changerEtatProduit,
    verifierProduit,
    ajouterProduit,
    modifierProduit,
    supprimerProduit,
    ajouterAuxCourses,
    lierSuite,
    definirLieuProduit,
    definirLieuMateriel,
    ajouterMateriel,
    supprimerMateriel,
    mettreALArret,
    remettreEnMarche,
  };
}

export type Maison = ReturnType<typeof useMaison>;
