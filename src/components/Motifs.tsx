import { useState } from 'react';
import { besoinsVisibles, resoudreBesoin, trouverProduit } from '../lib/fiches.ts';
import { lieuDe, materielDeTache } from '../lib/materiel.ts';
import { produitDuBesoin } from '../lib/placard.ts';
import type { Maison } from '../lib/useMaison.ts';
import type { Tache } from '../lib/types.ts';
import { Feuille } from './Feuille.tsx';
import { Illus } from './Illus.tsx';
import { LieuChoix } from './Materiel.tsx';
import { infoProduit } from './Produits.tsx';
import type { Message } from './Bandeau.tsx';

/** Pourquoi on passe son tour : facultatif, un tap, ça part dans le journal (F11). */
export const MOTIFS = [
  { cle: 'pas_envie', libelle: 'Pas envie' },
  { cle: 'manque', libelle: 'Il manque un truc' },
  { cle: 'pas_le_moment', libelle: 'Pas le moment' },
  { cle: 'trop_long', libelle: 'Trop long ou flou' },
] as const;

/** Bandeau sous « Autre » : jamais bloquant, on peut l'ignorer. « Il manque un truc » ouvre la liste de ce qu'il faut prendre. */
export function Motifs({
  maison,
  tache,
  depuis,
  onFermer,
  informer,
}: {
  maison: Maison;
  tache: Tache;
  depuis: 'check' | 'quick';
  onFermer: () => void;
  informer: (m: Message) => void;
}) {
  const [manque, setManque] = useState(false);

  if (manque) {
    return (
      <Manque
        maison={maison}
        tache={tache}
        informer={informer}
        onFermer={() => {
          setManque(false);
          onFermer();
        }}
      />
    );
  }

  return (
    <div className="motifs" role="group" aria-label="Pourquoi pas celle-là ?">
      <span className="discret petit">Pourquoi pas « {tache.nom} » ? (si tu veux)</span>
      <div className="puces">
        {MOTIFS.map((m) => (
          <button
            key={m.cle}
            className="puce"
            onClick={() => {
              maison.noter('refus_motif', { motif: m.cle, tache: tache.nom, depuis }, tache.id);
              if (m.cle === 'manque') setManque(true);
              else onFermer();
            }}
          >
            {m.libelle}
          </button>
        ))}
        <button className="lien lien-petit" onClick={onFermer}>
          Ignorer
        </button>
      </div>
    </div>
  );
}

/** « Il manque un truc » : un tap sur ce qui manque. Un produit passe à « fini » (courses proposées), un matériel demande où il est. */
function Manque({ maison, tache, onFermer, informer }: { maison: Maison; tache: Tache; onFermer: () => void; informer: (m: Message) => void }) {
  const [ouvert, setOuvert] = useState<string | null>(null);
  const besoins = besoinsVisibles(tache, maison.produits)
    .map((options) => resoudreBesoin(options, maison.produits))
    .filter((b): b is NonNullable<typeof b> => b !== null);
  const { connus } = materielDeTache(tache);

  const plusDe = (ref: string) => {
    const info = infoProduit(ref, maison);
    let x = trouverProduit(ref, maison.produits);
    if (x) maison.changerEtatProduit(x, 'vide', 'fiche');
    else x = maison.ajouterProduit({ cle: info.cle, nom: info.nom, icone: info.icone, etat: 'vide' }, 'manque');
    const produit = x;
    maison.noter('manque_pointe', { sorte: 'produit', nom: info.nom, tache: tache.nom }, tache.id);
    informer({
      texte: `${info.nom} : fini`,
      action: produit.courses_le ? undefined : { libelle: 'Aux courses', faire: () => void maison.ajouterAuxCourses(produit, 'manque') },
    });
    onFermer();
  };

  return (
    <Feuille titre="Qu’est-ce qui manque ?" onFermer={onFermer}>
      <p className="discret">Un tap sur ce qui manque pour « {tache.nom} ». Rien d’obligatoire.</p>
      <ul className="besoins">
        {besoins.map((b) => {
          const enMain = produitDuBesoin(b, maison.produits);
          const info = infoProduit(b.choisi ?? b.ideal, maison);
          const cle = `p-${b.ideal}`;
          return (
            <li key={cle} className="besoin neutre">
              <Illus nom={info.icone} taille={36} />
              <span className="besoin-texte">
                <strong>{info.nom}</strong>
                {enMain?.lieu && <span className="discret petit">Rangé : {enMain.lieu}</span>}
                {ouvert === cle && enMain && (
                  <LieuChoix
                    maison={maison}
                    courant={enMain.lieu}
                    onChoisi={(l) => {
                      maison.definirLieuProduit(enMain, l);
                      maison.noter('manque_pointe', { sorte: 'produit', nom: info.nom, tache: tache.nom, ailleurs: true }, tache.id);
                      onFermer();
                    }}
                    onPasser={() => setOuvert(null)}
                  />
                )}
              </span>
              {ouvert !== cle && (
                <span className="actions-manque">
                  <button className="bouton-etat" onClick={() => plusDe(b.choisi ?? b.ideal)}>
                    Il n’y en a plus
                  </button>
                  {enMain && (
                    <button className="bouton-etat" onClick={() => setOuvert(cle)}>
                      Rangé ailleurs
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
        {connus.map((m) => {
          const lieu = lieuDe(m.cle, maison.materiel);
          return (
            <li key={m.cle} className="besoin neutre">
              <Illus nom={m.icone} taille={36} />
              <span className="besoin-texte">
                <strong>{m.nom}</strong>
                {lieu && <span className="discret petit">Rangé : {lieu}</span>}
                {ouvert === m.cle && (
                  <LieuChoix
                    maison={maison}
                    courant={lieu}
                    onChoisi={(l) => {
                      maison.definirLieuMateriel(m, l);
                      maison.noter('manque_pointe', { sorte: 'materiel', nom: m.nom, tache: tache.nom }, tache.id);
                      onFermer();
                    }}
                    onPasser={() => setOuvert(null)}
                  />
                )}
              </span>
              {ouvert !== m.cle && (
                <button className="bouton-etat" onClick={() => setOuvert(m.cle)}>
                  Je ne le trouve pas
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {besoins.length === 0 && connus.length === 0 && <p className="discret">Rien de listé pour cette tâche : le motif est noté, c’est déjà ça.</p>}
      <button className="lien" onClick={onFermer}>
        Fermer
      </button>
    </Feuille>
  );
}
