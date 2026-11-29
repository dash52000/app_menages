import { describe, expect, it } from 'vitest';
import { creeBoucle, liensCatalogue, momentSuite, suitePrete } from './chaine.ts';
import { estDue, selectionCheck } from './fraicheur.ts';
import { materielDeTextes } from './materiel.ts';
import type { Tache } from './types.ts';

const tache = (id: string, nom: string, o: Partial<Tache> = {}): Tache => ({
  id, foyer_id: 'f', piece_id: 'p', nom, icone: 'sparkles', rythme_jours: 4, duree_min: 2,
  derniere_fois: '2026-11-29', derniere_par: null, reporte_le: null, reporte_jusqu_au: null, reserve_par: null, reserve_le: null,
  ...o,
});

describe('chaînage (F9)', () => {
  it('le délai de la nuit renvoie la suite au matin suivant', () => {
    const lancee = new Date(2026, 10, 29, 22, 0); // 22 h : +2 h tombe à minuit
    const quand = momentSuite(lancee, 120);
    expect([quand.getDate(), quand.getHours(), quand.getMinutes()]).toEqual([30, 7, 0]);
    const apresMidi = momentSuite(new Date(2026, 10, 29, 14, 0), 120);
    expect([apresMidi.getDate(), apresMidi.getHours()]).toEqual([29, 16]);
    const toutDeSuite = momentSuite(new Date(2026, 10, 29, 23, 0), 0);
    expect(toutDeSuite.getHours()).toBe(23); // un délai nul ne change rien
  });

  it('une suite n’apparaît que déclenchée, une fois l’heure passée, sans rythme à elle', () => {
    const maintenant = Date.parse('2026-11-29T16:00:00Z');
    const attente = tache('s', 'Vider', { suite_seule: true, derniere_fois: '2026-01-01', declenchee_le: '2026-11-29T18:00:00Z' });
    const prete = tache('s', 'Vider', { suite_seule: true, derniere_fois: '2026-01-01', declenchee_le: '2026-11-29T15:00:00Z' });
    const jamais = tache('s', 'Vider', { suite_seule: true, derniere_fois: '2026-01-01' });
    expect(suitePrete(attente, maintenant)).toBe(false);
    expect(estDue(attente, '2026-11-29', maintenant)).toBe(false);
    expect(estDue(prete, '2026-11-29', maintenant)).toBe(true);
    expect(estDue(jamais, '2026-11-29', maintenant)).toBe(false); // très en retard, mais jamais « due » par son rythme
    const { liste } = selectionCheck([attente, jamais], '2026-11-29', 5, new Set(), maintenant);
    expect(liste).toEqual([]);
    expect(selectionCheck([prete], '2026-11-29', 5, new Set(), maintenant).liste.map((t) => t.id)).toEqual(['s']);
  });

  it('pas de boucle', () => {
    const a = tache('a', 'A', { suivante_id: 'b' });
    const b = tache('b', 'B', { suivante_id: 'c' });
    const c = tache('c', 'C');
    expect(creeBoucle('c', 'a', [a, b, c])).toBe(true);
    expect(creeBoucle('a', 'c', [a, b, c])).toBe(false);
  });

  it('les chaînes du catalogue se posent à la création, jamais sur un lien retiré à la main', () => {
    const lancer = tache('l', 'Lancer le lave-vaisselle');
    const vider = tache('v', 'Vider le lave-vaisselle');
    expect(liensCatalogue([lancer, vider], new Set(['l']))).toEqual([{ origineId: 'l', suiteId: 'v', delaiMin: 120 }]);
    expect(liensCatalogue([lancer, vider], new Set())).toEqual([]); // rien de neuf : on ne touche à rien
    expect(liensCatalogue([{ ...lancer, suivante_id: 'autre' }, vider], new Set(['v']))).toEqual([]);
  });
});

describe('matériel (F10)', () => {
  it('reconnaît le matériel d’une fiche, le plus précis d’abord, et laisse le reste en texte', () => {
    const { connus, autres } = materielDeTextes(['Serpillière ou balai à franges', 'Seau', 'Aspirateur à cendres (pas l’aspirateur de la maison)', 'Embout fin pour les coins']);
    expect(connus.map((m) => m.cle)).toEqual(['serpilliere', 'seau', 'aspirateur-cendres']);
    expect(autres).toEqual(['Embout fin pour les coins']);
  });
});
