import { useState } from 'react';
import { ICONES_MATERIEL, MATERIEL_PAR_CLE, lieuDe, lignesMateriel, type LigneMateriel, type MaterielCatalogue } from '../lib/materiel.ts';
import type { Maison } from '../lib/useMaison.ts';
import { Feuille } from './Feuille.tsx';
import { Illus } from './Illus.tsx';
import type { Message } from './Bandeau.tsx';

/** « C'est où chez vous ? » : une pièce en 1 tap, ou quelques mots. Toujours facultatif. */
export function LieuChoix({
  maison,
  courant,
  onChoisi,
  onPasser,
}: {
  maison: Maison;
  courant?: string | null;
  onChoisi: (lieu: string) => void;
  onPasser: () => void;
}) {
  const [libre, setLibre] = useState(false);
  const [texte, setTexte] = useState(courant && !maison.pieces.some((p) => p.nom === courant) ? courant : '');
  return (
    <div className="lieu-choix">
      <p className="etiquette-champ">C’est où chez vous ?</p>
      <div className="puces">
        {maison.pieces.map((p) => (
          <button key={p.id} className={`puce ${courant === p.nom ? 'active' : ''}`} onClick={() => onChoisi(p.nom)}>
            {p.nom}
          </button>
        ))}
        <button className={`puce ${libre ? 'active' : ''}`} onClick={() => setLibre(true)}>
          Ailleurs…
        </button>
      </div>
      {libre && (
        <div className="lieu-libre">
          <input
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            placeholder="Sous l’évier, placard de l’entrée…"
            maxLength={60}
            autoFocus
            aria-label="Où c’est rangé"
          />
          <button className="bouton-secondaire" disabled={!texte.trim()} onClick={() => onChoisi(texte)}>
            OK
          </button>
        </div>
      )}
      <button className="lien lien-petit" onClick={onPasser}>
        Plus tard
      </button>
    </div>
  );
}

/** Un matériel dans « À prendre » : son nom et où il est rangé, ou un tap pour le dire. */
export function LigneMaterielFiche({ materiel, maison }: { materiel: MaterielCatalogue; maison: Maison }) {
  const [ouvert, setOuvert] = useState(false);
  const lieu = lieuDe(materiel.cle, maison.materiel);
  return (
    <li className="besoin neutre">
      <Illus nom={materiel.icone} taille={36} />
      <span className="besoin-texte">
        <strong>{materiel.nom}</strong>
        {lieu && <span className="discret petit">Rangé : {lieu}</span>}
        {ouvert && (
          <LieuChoix
            maison={maison}
            courant={lieu}
            onChoisi={(l) => {
              maison.definirLieuMateriel(materiel, l);
              setOuvert(false);
            }}
            onPasser={() => setOuvert(false)}
          />
        )}
      </span>
      {!ouvert && (
        <button className="bouton-etat" onClick={() => setOuvert(true)}>
          {lieu ? 'Changer' : 'Où c’est ?'}
        </button>
      )}
    </li>
  );
}

/** Section Matériel du placard : ce qu'on a pour faire le ménage, et où c'est rangé. */
export function SectionMateriel({ maison, informer }: { maison: Maison; informer: (m: Message) => void }) {
  const [edition, setEdition] = useState<LigneMateriel | 'nouveau' | null>(null);
  const lignes = lignesMateriel(maison.materiel);

  return (
    <section className="bloc">
      <h2 className="titre-section">Matériel</h2>
      {!maison.baseMateriel && <p className="discret petit">La base n’a pas encore la table du matériel : le lieu ne sera pas enregistré.</p>}
      <ul className="liste-placard">
        {lignes.map((l) => (
          <li key={l.cle ?? l.id ?? l.nom} className="ligne-placard">
            <button className="ligne-placard-corps" onClick={() => setEdition(l)}>
              <Illus nom={l.icone} taille={36} />
              <span>
                <strong>{l.nom}</strong>
                <span className="discret petit">{l.lieu ? `Rangé : ${l.lieu}` : 'On ne sait pas encore où'}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button className="bouton-secondaire large" onClick={() => setEdition('nouveau')}>
        + Ajouter un matériel
      </button>
      {edition && <FeuilleMateriel maison={maison} ligne={edition === 'nouveau' ? null : edition} onFermer={() => setEdition(null)} informer={informer} />}
    </section>
  );
}

function FeuilleMateriel({
  maison,
  ligne,
  onFermer,
  informer,
}: {
  maison: Maison;
  ligne: LigneMateriel | null;
  onFermer: () => void;
  informer: (m: Message) => void;
}) {
  const [nom, setNom] = useState('');
  const [icone, setIcone] = useState('toolbox');

  if (!ligne) {
    return (
      <Feuille titre="Nouveau matériel" onFermer={onFermer}>
        <label className="champ">
          <span>Nom</span>
          <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Escabeau, vapeur…" maxLength={40} autoFocus />
        </label>
        <div className="bloc">
          <p className="etiquette-champ">Illustration</p>
          <div className="defilant">
            {ICONES_MATERIEL.map((i) => (
              <button key={i} className={`choix-icone ${i === icone ? 'active' : ''}`} onClick={() => setIcone(i)} aria-label={i}>
                <Illus nom={i} taille={32} />
              </button>
            ))}
          </div>
        </div>
        <button
          className="bouton-principal"
          disabled={!nom.trim()}
          onClick={() => {
            maison.ajouterMateriel({ nom: nom.trim(), icone });
            informer({ texte: `${nom.trim()} ajouté au matériel` });
            onFermer();
          }}
        >
          Ajouter
        </button>
      </Feuille>
    );
  }

  const enBase = ligne.id ? maison.materiel.find((m) => m.id === ligne.id) : undefined;
  const lieu = enBase?.lieu ?? ligne.lieu;
  return (
    <Feuille titre={ligne.nom} onFermer={onFermer}>
      <div className="fiche-tete">
        <Illus nom={ligne.icone} taille={52} />
        <span className="discret">{lieu ? `Rangé : ${lieu}` : 'On ne sait pas encore où il est rangé.'}</span>
      </div>
      <LieuChoix
        maison={maison}
        courant={lieu}
        onChoisi={(l) => {
          maison.definirLieuMateriel({ id: ligne.id, cle: ligne.cle, nom: ligne.nom, icone: ligne.icone }, l);
          onFermer();
        }}
        onPasser={onFermer}
      />
      {lieu && (
        <button
          className="lien"
          onClick={() => {
            maison.definirLieuMateriel({ id: ligne.id, cle: ligne.cle, nom: ligne.nom, icone: ligne.icone }, '');
            onFermer();
          }}
        >
          Effacer le lieu
        </button>
      )}
      {enBase && !(ligne.cle && MATERIEL_PAR_CLE[ligne.cle]) && (
        <button
          className="bouton-danger"
          onClick={() => {
            const annuler = maison.supprimerMateriel(enBase);
            informer({ texte: `${enBase.nom} retiré du matériel`, action: { libelle: 'Annuler', faire: annuler } });
            onFermer();
          }}
        >
          Retirer du matériel
        </button>
      )}
    </Feuille>
  );
}
