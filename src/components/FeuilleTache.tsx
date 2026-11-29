import { estQuick } from '../lib/fraicheur.ts';
import { useState } from 'react';
import { BANQUE_ICONES, CATALOGUE, DUREES, RYTHMES, libelleDuree, libelleRythme } from '../lib/catalogue.ts';
import type { Maison } from '../lib/useMaison.ts';
import type { Piece, Produit, Tache } from '../lib/types.ts';
import { nomProche } from '../lib/doublons.ts';
import { CHAINES, DELAIS_SUITE, creeBoucle, libelleDelai } from '../lib/chaine.ts';
import { normaliser } from '../lib/normalise.ts';
import { cleFiche, refsEnIds } from '../lib/fiches.ts';
import { Feuille } from './Feuille.tsx';
import { Illus } from './Illus.tsx';
import type { Message } from './Bandeau.tsx';

/** Ajouter ou modifier une tâche d'une pièce. */
export function FeuilleTache({
  maison,
  piece,
  tache,
  onFermer,
  informer,
}: {
  maison: Maison;
  piece: Piece;
  tache: Tache | null;
  onFermer: () => void;
  informer: (m: Message) => void;
}) {
  const [nom, setNom] = useState(tache?.nom ?? '');
  const [icone, setIcone] = useState(tache?.icone ?? piece.icone);
  const [rythme, setRythme] = useState(tache?.rythme_jours ?? 7);
  const [duree, setDuree] = useState(tache?.duree_min ?? 10);
  // Quick : champ séparé de la durée. Par défaut, une tâche d'1 min en est une ; on peut le changer.
  const [quick, setQuick] = useState<boolean>(tache ? estQuick(tache) : false);
  const [quickChoisi, setQuickChoisi] = useState(false);
  const [depuisCatalogue, setDepuisCatalogue] = useState(false);
  const [note, setNote] = useState(tache?.note ?? '');
  // Les produits d'une tâche sont retenus par leur id (les anciennes clés de catalogue sont converties).
  const [produits, setProduits] = useState<string[]>(() => refsEnIds(tache?.produits ?? [], maison.produits));
  const fiche = cleFiche(nom) ?? tache?.fiche_id ?? tache?.fiche ?? null;
  // « Ensuite » (F9) : la tâche qu'on fait suivre, et au bout de combien de temps.
  const [suivante, setSuivante] = useState<string>(tache?.suivante_id ?? '');
  const [delai, setDelai] = useState<number>(tache?.suite_delai_min ?? 120);
  const candidates = tache
    ? maison.taches
        .filter((x) => x.id !== tache.id && !creeBoucle(tache.id, x.id, maison.taches))
        .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
    : [];
  // Suggestion du catalogue (ex. « Lancer le lave-vaisselle » → « Vider le lave-vaisselle »), seulement si la suite existe déjà.
  const chaine = tache ? CHAINES.find((c) => normaliser(c.origine) === normaliser(tache.nom)) : undefined;
  const suggeree = chaine ? candidates.find((x) => normaliser(x.nom) === normaliser(chaine.suite)) : undefined;
  const basculerProduit = (x: Produit) =>
    setProduits((l) => (l.includes(x.id) ? l.filter((y) => y !== x.id) : [...l, x.id]));

  // Suggestions : les tâches du catalogue pour ce type de pièce, pas encore présentes.
  const presentes = new Set(maison.taches.filter((t) => t.piece_id === piece.id).map((t) => t.nom.toLowerCase()));
  const modele = CATALOGUE.find((p) => p.icone === piece.icone || p.nom.toLowerCase() === piece.nom.toLowerCase());
  const suggestions = tache ? [] : (modele?.taches ?? []).filter((t) => !presentes.has(t.nom.toLowerCase()));

  // Nom proche d'une tâche déjà là (création seulement) : une phrase, jamais un blocage.
  const proche = tache ? null : nomProche(nom, maison.taches.filter((t) => t.piece_id === piece.id).map((t) => t.nom));

  const icones = BANQUE_ICONES.includes(icone) ? BANQUE_ICONES : [icone, ...BANQUE_ICONES];
  const dureesProposees = DUREES.includes(duree) ? DUREES : [...DUREES, duree].sort((a, b) => a - b);
  const rythmes = RYTHMES.some((r) => r.jours === rythme) ? RYTHMES : [...RYTHMES, { jours: rythme, libelle: libelleRythme(rythme) }];

  const enregistrer = () => {
    const n = nom.trim();
    if (!n) return;
    if (tache) {
      maison.modifierTache(tache, {
        nom: n,
        icone,
        rythme_jours: rythme,
        duree_min: duree,
        quick,
        note: note.trim() || null,
        produits: produits.length ? produits : null,
      });
      maison.lierSuite(tache, suivante || null, delai);
    } else {
      maison.ajouterTache(
        piece.id,
        { nom: n, icone, rythme, duree, quick, note: note.trim() || null, produits: produits.length ? produits : null },
        depuisCatalogue ? 'catalogue' : 'libre',
      );
      informer({ texte: `${n} ajoutée à ${piece.nom}` });
    }
    onFermer();
  };

  const supprimer = () => {
    if (!tache) return;
    const annuler = maison.supprimerTache(tache);
    informer({ texte: `${tache.nom} supprimée`, action: { libelle: 'Annuler', faire: annuler } });
    onFermer();
  };

  return (
    <Feuille titre={tache ? 'Modifier la tâche' : `Nouvelle tâche · ${piece.nom}`} onFermer={onFermer}>
      {suggestions.length > 0 && (
        <div className="bloc">
          <p className="etiquette-champ">Suggestions</p>
          <div className="puces">
            {suggestions.map((s) => (
              <button
                key={s.nom}
                className={`puce ${nom === s.nom ? 'active' : ''}`}
                onClick={() => {
                  setNom(s.nom);
                  setIcone(s.icone);
                  setRythme(s.rythme);
                  setDuree(s.duree);
                  setQuick(s.quick);
                  setQuickChoisi(true);
                  setDepuisCatalogue(true);
                }}
              >
                {s.nom}
              </button>
            ))}
          </div>
        </div>
      )}

      <label className="champ">
        <span>Nom</span>
        <input
          value={nom}
          onChange={(e) => {
            setNom(e.target.value);
            setDepuisCatalogue(false);
          }}
          placeholder="Nettoyer le four…"
          maxLength={50}
          autoCapitalize="sentences"
        />
      </label>
      {proche && (
        <p className="discret petit nom-proche" role="status">
          « {proche} » existe déjà dans {piece.nom} : c’est peut-être la même.
        </p>
      )}

      <div className="bloc">
        <p className="etiquette-champ">Illustration</p>
        <div className="defilant" role="radiogroup" aria-label="Illustration">
          {icones.map((i) => (
            <button
              key={i}
              className={`choix-icone ${i === icone ? 'active' : ''}`}
              onClick={() => setIcone(i)}
              role="radio"
              aria-checked={i === icone}
              aria-label={i}
            >
              <Illus nom={i} taille={34} />
            </button>
          ))}
        </div>
      </div>

      <label className="champ">
        <span>Rythme</span>
        <select value={rythme} onChange={(e) => setRythme(Number(e.target.value))}>
          {rythmes.map((r) => (
            <option key={r.jours} value={r.jours}>
              {r.libelle}
            </option>
          ))}
        </select>
      </label>

      <div className="bloc">
        <p className="etiquette-champ">Durée</p>
        <div className="puces">
          {dureesProposees.map((d) => (
            <button
              key={d}
              className={`puce ${d === duree ? 'active' : ''}`}
              onClick={() => {
                setDuree(d);
                if (!quickChoisi) setQuick(d <= 1);
              }}
            >
              {libelleDuree(d)}
            </button>
          ))}
        </div>
        <button
          className={`puce puce-quick ${quick ? 'active' : ''}`}
          aria-pressed={quick}
          onClick={() => {
            setQuick(!quick);
            setQuickChoisi(true);
          }}
        >
          Quick · proposée dans « J’ai 1 min »
        </button>
      </div>

      <label className="champ">
        <span>Mes consignes</span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={fiche ? 'En plus de la fiche : « le produit est sous l’évier »…' : 'Comment vous faites, ce qu’il faut prendre…'}
          rows={3}
          maxLength={500}
        />
      </label>

      {maison.base15 && maison.produits.length > 0 && (
        <div className="bloc">
          <p className="etiquette-champ">Produits</p>
          <p className="discret petit">
            {fiche ? 'Rien de coché : ceux de la fiche. Coche pour choisir les tiens.' : 'Ceux du placard qui servent pour cette tâche.'}
          </p>
          <div className="puces">
            {[...maison.produits]
              .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
              .map((x) => (
                <button
                  key={x.id}
                  className={`puce puce-illus ${produits.includes(x.id) ? 'active' : ''}`}
                  onClick={() => basculerProduit(x)}
                >
                  <Illus nom={x.icone} taille={18} />
                  {x.nom}
                </button>
              ))}
          </div>
        </div>
      )}

      {tache && (
        <div className="bloc">
          <p className="etiquette-champ">Ensuite</p>
          <p className="discret petit">
            Quand tu la fais, une autre tâche apparaît dans Aujourd’hui après le délai (sans notification). Elle n’a pas de rythme à elle.
          </p>
          <label className="champ">
            <span>Faire suivre</span>
            <select value={suivante} onChange={(e) => setSuivante(e.target.value)}>
              <option value="">Aucune suite</option>
              {candidates.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nom} · {maison.pieces.find((p) => p.id === x.piece_id)?.nom ?? ''}
                </option>
              ))}
            </select>
          </label>
          {suggeree && suivante !== suggeree.id && (
            <button
              className="puce"
              onClick={() => {
                setSuivante(suggeree.id);
                setDelai(chaine!.delaiMin);
              }}
            >
              Suggéré : {suggeree.nom} · {libelleDelai(chaine!.delaiMin)} après
            </button>
          )}
          {suivante && (
            <div className="puces" role="group" aria-label="Au bout de combien de temps">
              {DELAIS_SUITE.map((d) => (
                <button key={d.min} className={`puce ${d.min === delai ? 'active' : ''}`} onClick={() => setDelai(d.min)}>
                  {d.libelle}
                </button>
              ))}
            </div>
          )}
          {suivante && delai > 0 && <p className="discret petit">Pas de suite la nuit : si ça tombe entre 22 h et 7 h, elle attend le matin.</p>}
        </div>
      )}

      <button className="bouton-principal" disabled={!nom.trim()} onClick={enregistrer}>
        {tache ? 'Enregistrer' : 'Ajouter'}
      </button>
      {tache && (
        <button className="bouton-danger" onClick={supprimer}>
          Supprimer la tâche
        </button>
      )}
    </Feuille>
  );
}
