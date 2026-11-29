import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ajouterJours, aujourdhui, ecart, jourRelatif, type Jour } from '../lib/dates.ts';
import {
  MAX_AUTRES,
  MAX_CHECK,
  candidatesCheck,
  estDeFond,
  estQuick,
  propositionSuivante,
  estDue,
  estFaiteLe,
  estReportee,
  estReserveeLe,
  jauge as calculerJauge,
  selectionCheck,
  tachesActives,
} from '../lib/fraicheur.ts';
import { libelleDuree } from '../lib/catalogue.ts';
import { besoinsVisibles } from '../lib/fiches.ts';
import { evenementFin, evenementSortie } from '../lib/journal.ts';
import { estSuite, originesDe } from '../lib/chaine.ts';
import type { Maison } from '../lib/useMaison.ts';
import type { Action, Profil, Tache } from '../lib/types.ts';
import { Anneau, phraseJauge } from './Jauge.tsx';
import { Illus } from './Illus.tsx';
import { LigneProduit } from './Produits.tsx';
import { FicheTache } from './FicheTache.tsx';
import { AutreFait } from './AutreFait.tsx';
import { UneMinute } from './UneMinute.tsx';
import { Eclairage } from './Eclairage.tsx';
import { SaisieIA } from './SaisieIA.tsx';
import { Motifs } from './Motifs.tsx';
import type { Message } from './Bandeau.tsx';

interface Fait {
  action: Action;
  quand: Jour;
  profilId?: string;
  annuler: (silencieux?: boolean) => void;
}

interface Session {
  jour: Jour;
  ids: string[];
  vus: string[];
  debut: number;
  faits: Record<string, Fait>;
  termine: boolean;
  /** Le journal a déjà reçu la fin (ou la sortie) de cette session. */
  journalise: boolean;
  reprise: boolean;
  /** « Autre proposition » déjà utilisées dans ce check. */
  autres: number;
  /** Cartes arrivées par « Autre proposition » sans être dues. */
  proposees: string[];
  /** Toutes les tâches montrées dans ce check, remplacées par « Autre » comprises (pour le journal). */
  idsProposes: string[];
}

/** Au-delà de 10 minutes hors de l'appli, on repart sur un check neuf. */
const REPRISE_MAX_MS = 10 * 60 * 1000;

function salutation(prenom: string): string {
  const h = new Date().getHours();
  const mot = h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
  return prenom ? `${mot} ${prenom}` : mot;
}

function nouvelleSession(taches: Tache[], jour: Jour, vus: string[] = []): Session {
  const { liste } = selectionCheck(taches, jour, MAX_CHECK, new Set(vus));
  const ids = liste.map((t) => t.id);
  return {
    jour,
    ids,
    vus: [...vus, ...ids],
    debut: Date.now(),
    faits: {},
    termine: false,
    journalise: false,
    reprise: false,
    autres: 0,
    proposees: [],
    idsProposes: ids,
  };
}

export function Aujourdhui({
  maison,
  actif,
  allerPieces,
  informer,
}: {
  maison: Maison;
  actif: boolean;
  allerPieces: () => void;
  informer: (m: Message) => void;
}) {
  const jour = aujourdhui();
  const { taches, pieces, profils, autres, moi, foyer } = maison;
  // Les tâches d'une pièce à l'arrêt (poêle hors saison) ne comptent pas.
  const actives = useMemo(() => tachesActives(taches, pieces), [taches, pieces]);
  const [session, setSession] = useState<Session | null>(null);
  const [choixJour, setChoixJour] = useState<string | null>(null);
  const [ficheOuverte, setFicheOuverte] = useState<string | null>(null);
  const [autreFait, setAutreFait] = useState(false);
  const [uneMinute, setUneMinute] = useState(false);
  // La dernière carte passée avec « Autre » : on propose (sans insister) d'en dire la raison.
  const [refus, setRefus] = useState<Tache | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const videNote = useRef<Jour | null>(null);
  const cache = useRef<{ depuis: number } | null>(null);

  const pret = Boolean(foyer);
  const joursCouverts = foyer?.dernier_check ? ecart(foyer.dernier_check, jour) : 0;
  const rattrapage = joursCouverts >= 2;

  // Le check est figé à son ouverture : les cartes ne sautent pas pendant qu'on coche.
  useEffect(() => {
    if (pret && (!session || session.jour !== jour)) setSession(nouvelleSession(actives, jour));
  }, [pret, session, jour, actives]);

  // La rotation des tâches de fond se souvient de celle qu'on vient de montrer (une écriture par jour au plus).
  useEffect(() => {
    if (!actif || !session || session.termine) return;
    for (const id of session.ids) {
      const t = actives.find((x) => x.id === id);
      if (t && estDeFond(t, jour) && !estReserveeLe(t, jour)) maison.marquerFond(t.id);
    }
  }, [actif, session, actives, jour, maison]);

  const cartes = useMemo(
    () => (session ? session.ids.map((id) => taches.find((t) => t.id === id)).filter((t): t is Tache => Boolean(t)) : []),
    [session, taches],
  );

  /** Faite sur l'autre téléphone, ou notée via « Autre chose de fait ? », pendant le check. */
  const faiteAilleurs = useCallback(
    (t: Tache) =>
      !session?.faits[t.id] &&
      (estFaiteLe(t, jour) ||
        (!session?.proposees.includes(t.id) && !estDue(t, jour) && !estReportee(t, jour) && !estReserveeLe(t, jour))),
    [session, jour],
  );
  const reporteeAilleurs = useCallback((t: Tache) => !session?.faits[t.id] && estReportee(t, jour), [session, jour]);
  const traitee = useCallback(
    (t: Tache) => Boolean(session?.faits[t.id]) || faiteAilleurs(t) || reporteeAilleurs(t),
    [session, faiteAilleurs, reporteeAilleurs],
  );
  const nbTraitees = cartes.filter(traitee).length;
  const complet = cartes.length > 0 && nbTraitees === cartes.length;
  const reste = useMemo(
    () => (session ? candidatesCheck(actives, jour).filter((t) => !session.vus.includes(t.id)).length : 0),
    [session, actives, jour],
  );

  const terminer = useCallback(
    (raison: 'complet' | 'arret') => {
      const s = sessionRef.current;
      if (!s || s.termine) return;
      const compte: Record<Action, number> = { fait: 0, fait_autre: 0, demain: 0, je_prends: 0 };
      for (const f of Object.values(s.faits)) compte[f.action] += 1;
      const ailleurs = cartes.filter((t) => !s.faits[t.id] && faiteAilleurs(t)).length;
      // Toutes les cartes traitées : check_termine. « C'est tout pour aujourd'hui » avec des cartes restantes : check_quitte.
      maison.terminerCheck(
        {
          raison,
          duree_s: Math.round((Date.now() - s.debut) / 1000),
          nb_taches: cartes.length,
          nb_actions: Object.keys(s.faits).length,
          ...compte,
          faites_ailleurs: ailleurs,
          ignorees: cartes.length - cartes.filter(traitee).length,
          jours_couverts: joursCouverts,
          reprise: s.reprise,
          ids: s.idsProposes,
        },
        evenementFin(raison),
      );
      setSession({ ...s, termine: true, journalise: true });
    },
    [cartes, faiteAilleurs, joursCouverts, maison, traitee],
  );

  useEffect(() => {
    if (complet && session && !session.termine) terminer('complet');
  }, [complet, session, terminer]);

  // Rien à faire aujourd'hui : le check compte quand même comme fait.
  useEffect(() => {
    if (actif && session && session.ids.length === 0 && videNote.current !== jour && foyer?.dernier_check !== jour) {
      videNote.current = jour;
      maison.terminerCheck({ vide: true, jours_couverts: joursCouverts });
    }
  }, [actif, session, jour, foyer, joursCouverts, maison]);

  // Quitter l'appli au milieu d'un check (journalisé une fois) : check_vu si rien n'a été fait,
  // check_quitte s'il y a eu au moins une action. Revenir vite reprend le même check, revenir tard en ouvre un neuf.
  useEffect(() => {
    const visibilite = () => {
      const s = sessionRef.current;
      if (document.visibilityState === 'hidden') {
        cache.current = { depuis: Date.now() };
        if (s && !s.termine && !s.journalise && s.ids.length) {
          const nbActions = Object.keys(s.faits).length;
          maison.noter(evenementSortie(nbActions), {
            duree_s: Math.round((Date.now() - s.debut) / 1000),
            nb_actions: nbActions,
            nb_taches: s.ids.length,
            reprise: s.reprise,
            ids: s.idsProposes,
          });
          setSession({ ...s, journalise: true });
        }
      } else if (cache.current) {
        const absent = Date.now() - cache.current.depuis;
        cache.current = null;
        if (!s) return;
        if (absent > REPRISE_MAX_MS) setSession(nouvelleSession(tachesActives(maison.taches, maison.pieces), aujourdhui()));
        else if (!s.termine) setSession({ ...s, debut: Date.now(), journalise: false, reprise: true });
      }
    };
    document.addEventListener('visibilitychange', visibilite);
    return () => document.removeEventListener('visibilitychange', visibilite);
  }, [maison]);

  const nomProfil = (id: string | null) => profils.find((p) => p.id === id)?.prenom ?? '';
  const moiProfil = profils.find((p) => p.id === moi);

  const agir = (t: Tache, action: Action, autre?: Profil) => {
    setRefus(null);
    const annuler = maison.agir(t.id, action, { depuis: 'check', profilId: autre?.id });
    setSession((s) =>
      s ? { ...s, faits: { ...s.faits, [t.id]: { action, quand: jour, profilId: autre?.id, annuler } } } : s,
    );
  };

  const annuler = (t: Tache) => {
    session?.faits[t.id]?.annuler();
    setChoixJour(null);
    setSession((s) => {
      if (!s) return s;
      const faits = { ...s.faits };
      delete faits[t.id];
      return { ...s, faits, termine: false };
    });
  };

  const changerJour = (t: Tache, quand: Jour) => {
    const f = session?.faits[t.id];
    if (!f) return;
    f.annuler(true);
    const annulerNouveau = maison.agir(t.id, f.action, { depuis: 'check', jour: quand, profilId: f.profilId, silencieux: true });
    maison.noter('changement_jour', { action: f.action, decalage_jours: ecart(quand, jour), tache: t.nom }, t.id);
    setSession((s) => (s ? { ...s, faits: { ...s.faits, [t.id]: { ...f, quand, annuler: annulerNouveau } } } : s));
    setChoixJour(null);
  };

  /** Remplace la carte par la tâche suivante ; après trois, ouvre la liste complète. */
  const proposerAutre = (t: Tache) => {
    if (!session) return;
    maison.refuser(t); // pas reproposée avant 48 h
    setRefus(t);
    if (session.autres >= MAX_AUTRES) {
      maison.noter('autre_proposition', { depuis: 'check', tache: t.nom, rang: session.autres + 1, liste: true }, t.id);
      setAutreFait(true);
      return;
    }
    // Au plus une tâche de fond par check : si une autre carte en est une, on n'en remet pas.
    const fondPresent = session.ids.some((id) => {
      const x = id === t.id ? undefined : actives.find((a) => a.id === id);
      return Boolean(x && estDeFond(x, jour));
    });
    const suivante = propositionSuivante(actives, jour, new Set([...session.vus, ...session.ids]), { fondPresent });
    maison.noter(
      'autre_proposition',
      { depuis: 'check', tache: t.nom, remplacee_par: suivante?.nom ?? null, rang: session.autres + 1 },
      t.id,
    );
    if (!suivante) {
      informer({ texte: 'Pas d’autre proposition pour l’instant.' });
      return;
    }
    setSession((s) =>
      s
        ? {
            ...s,
            ids: s.ids.map((id) => (id === t.id ? suivante.id : id)),
            vus: [...s.vus, suivante.id],
            idsProposes: [...s.idsProposes, suivante.id],
            autres: s.autres + 1,
            proposees: estDue(suivante, jour) ? s.proposees : [...s.proposees, suivante.id],
          }
        : s,
    );
  };

  const continuer = () => {
    setSession(nouvelleSession(actives, jour, session?.vus ?? []));
    maison.noter('check_suite', { reste });
  };

  const joursPossibles = useMemo(() => {
    const n = Math.min(6, Math.max(2, joursCouverts));
    return Array.from({ length: n + 1 }, (_, i) => ajouterJours(jour, -i));
  }, [jour, joursCouverts]);

  const pourcent = calculerJauge(actives, jour);

  if (!pret || !session) {
    return (
      <section className="ecran">
        <p className="discret centre">Chargement de la maison…</p>
      </section>
    );
  }

  const nomPiece = (t: Tache) => pieces.find((p) => p.id === t.piece_id)?.nom ?? '';

  return (
    <section className="ecran aujourdhui">
      <header className="entete">
        <h1>{salutation(moiProfil?.prenom ?? '')}</h1>
        {maison.enTest && <span className="etiquette etiquette-test">Session de test</span>}
      </header>

      {pourcent !== null && (
        <button className="carte-jauge" onClick={allerPieces} aria-label={`Maison à ${pourcent} %, voir les pièces`}>
          <Anneau pourcent={pourcent} />
          <span>
            <strong>Maison à {pourcent} %</strong>
            <span className="discret">{phraseJauge(pourcent)}</span>
          </span>
        </button>
      )}

      {taches.length > 0 && (
        <Eclairage pieces={pieces} taches={actives} profils={profils} moi={moi} jour={jour} onPiece={allerPieces} />
      )}

      {taches.length === 0 ? (
        <div className="vide">
          <Illus nom="house" taille={72} />
          <h2>Aucune tâche pour l’instant</h2>
          <button className="bouton-secondaire" onClick={allerPieces}>
            Ajouter des tâches dans les pièces
          </button>
        </div>
      ) : session.ids.length === 0 ? (
        <div className="vide">
          <Illus nom="sun-with-face" taille={72} />
          <h2>Rien qui tire aujourd’hui</h2>
          <p className="discret">Profitez-en.</p>
        </div>
      ) : session.termine ? (
        <div className="vide fin">
          <Illus nom="clapping-hands" taille={72} />
          <h2>Check fait !</h2>
          <p className="discret">{resume(session)}</p>
          {cartes
            .filter((t) => session.faits[t.id]?.action === 'je_prends' && !estFaiteLe(t, jour))
            .map((t) => (
              <div key={t.id} className="pour-moi">
                <Illus nom={t.icone} taille={32} />
                <span>
                  <strong>{t.nom}</strong>
                  <span className="discret">Pour toi aujourd’hui</span>
                </span>
                <button className="bouton-fait petit" onClick={() => agir(t, 'fait')}>
                  ✓ Fait
                </button>
              </div>
            ))}
          {reste > 0 ? (
            <>
              <button className="bouton-secondaire" onClick={continuer}>
                Encore {reste} qui {reste > 1 ? 'tirent' : 'tire'} · on continue ?
              </button>
              <p className="discret petit">Sinon, à demain.</p>
            </>
          ) : (
            <p className="discret petit">À demain.</p>
          )}
        </div>
      ) : (
        <>
          <p className="sous-titre">
            {rattrapage
              ? `Depuis ${jourRelatif(foyer!.dernier_check!, jour)}, qu’est-ce qui a été fait ?`
              : cartes.length === 1
                ? 'Une petite chose aujourd’hui.'
                : `${cartes.length} petites choses aujourd’hui.`}
          </p>

          {refus && <Motifs key={refus.id} maison={maison} tache={refus} depuis="check" onFermer={() => setRefus(null)} informer={informer} />}

          <ul className="cartes">
            {cartes.map((t) => {
              const f = session.faits[t.id];
              if (f && f.action !== 'je_prends') {
                const texte =
                  f.action === 'demain'
                    ? 'Pour demain'
                    : `${f.action === 'fait_autre' ? `Fait par ${nomProfil(f.profilId ?? null)}` : 'Fait'} ${jourRelatif(f.quand, jour)}`;
                return (
                  <li key={t.id} className={`carte compacte ${f.action === 'demain' ? 'reportee' : 'faite'}`}>
                    <span className="pastille-ok" aria-hidden>
                      {f.action === 'demain' ? '→' : '✓'}
                    </span>
                    <div className="carte-texte">
                      <strong>{t.nom}</strong>
                      <span className="discret">{texte}</span>
                      {f.action !== 'demain' && (
                        <button className="lien lien-petit" onClick={() => setChoixJour(choixJour === t.id ? null : t.id)}>
                          {choixJour === t.id ? 'C’était quel jour ?' : 'Changer le jour'}
                        </button>
                      )}
                      {choixJour === t.id && (
                        <div className="puces" role="group" aria-label="Fait quel jour ?">
                          {joursPossibles.map((j) => (
                            <button key={j} className={`puce ${j === f.quand ? 'active' : ''}`} onClick={() => changerJour(t, j)}>
                              {jourRelatif(j, jour)}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button className="lien" onClick={() => annuler(t)}>
                      Annuler
                    </button>
                  </li>
                );
              }

              if (faiteAilleurs(t) || reporteeAilleurs(t)) {
                const reportee = reporteeAilleurs(t);
                return (
                  <li key={t.id} className={`carte compacte ${reportee ? 'reportee' : 'faite'}`}>
                    <span className="pastille-ok" aria-hidden>
                      {reportee ? '→' : '✓'}
                    </span>
                    <div className="carte-texte">
                      <strong>{t.nom}</strong>
                      <span className="discret">
                        {reportee
                          ? 'Pour demain'
                          : `${t.derniere_par === moi ? 'Fait' : `Fait par ${nomProfil(t.derniere_par)}`} ${jourRelatif(t.derniere_fois ?? jour, jour)}`}
                      </span>
                    </div>
                  </li>
                );
              }

              const prisePar = estReserveeLe(t, jour) ? t.reserve_par : null;
              return (
                <li key={t.id} className="carte">
                  <button className="carte-haut" onClick={() => setFicheOuverte(t.id)} aria-label={`${t.nom} : comment faire`}>
                    <Illus nom={t.icone} taille={48} />
                    <span className="carte-texte">
                      <strong>{t.nom}</strong>
                      <span className="discret">
                        {nomPiece(t)} · {libelleDuree(t.duree_min)}
                      </span>
                      {estQuick(t) && <span className="etiquette etiquette-quick">Quick</span>}
                      {estSuite(t) && (
                        <span className="etiquette etiquette-suite">
                          Suite{originesDe(t.id, taches)[0] ? ` · ${originesDe(t.id, taches)[0].nom}` : ''}
                        </span>
                      )}
                      {estDeFond(t, jour) && <span className="etiquette etiquette-fond">Tâche de fond</span>}
                      {besoinsVisibles(t, maison.produits).length > 0 && (
                        <LigneProduit options={besoinsVisibles(t, maison.produits)[0]} maison={maison} />
                      )}
                      {prisePar && (
                        <span className="etiquette">{prisePar === moi ? 'Pour toi aujourd’hui' : `${nomProfil(prisePar)} la prend`}</span>
                      )}
                    </span>
                    <span className="chevron" aria-hidden>
                      ›
                    </span>
                  </button>
                  <div className="carte-actions">
                    <button className="bouton-fait" onClick={() => agir(t, 'fait')}>
                      ✓ Fait
                    </button>
                    {autres.map((p) => (
                      <button
                        key={p.id}
                        className="bouton-fait-autre"
                        style={{ ['--profil' as string]: p.couleur }}
                        onClick={() => agir(t, 'fait_autre', p)}
                      >
                        Fait par {p.prenom}
                      </button>
                    ))}
                  </div>
                  <div className="carte-actions secondaires">
                    <button className="lien-action" onClick={() => agir(t, 'demain')}>
                      Demain
                    </button>
                    {!prisePar && (
                      <button className="lien-action" onClick={() => agir(t, 'je_prends')}>
                        Je prends
                      </button>
                    )}
                    <button className="lien-action" onClick={() => proposerAutre(t)}>
                      {session.autres >= MAX_AUTRES ? 'Voir la liste' : 'Autre'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {nbTraitees > 0 && (
            <button className="lien centre" onClick={() => terminer('arret')}>
              C’est tout pour aujourd’hui
            </button>
          )}
        </>
      )}

      {taches.length > 0 && (
        <div className="boutons-bas">
          <SaisieIA maison={maison} informer={informer} />
          <button
            className="bouton-minute"
            onClick={() => {
              maison.noter('quick_ouvert', {});
              setUneMinute(true);
            }}
          >
            <Illus nom="sparkles" taille={22} />
            J’ai 1 min
          </button>
          <button className="bouton-autre" onClick={() => setAutreFait(true)}>
            <Illus nom="check-mark-button" taille={22} />
            Autre chose de fait ?
          </button>
        </div>
      )}

      {ficheOuverte && taches.some((t) => t.id === ficheOuverte) && (
        <FicheTache
          maison={maison}
          tache={taches.find((t) => t.id === ficheOuverte)!}
          depuis="check"
          onFermer={() => setFicheOuverte(null)}
          onFait={
            session.ids.includes(ficheOuverte) && !session.faits[ficheOuverte]
              ? () => agir(taches.find((t) => t.id === ficheOuverte)!, 'fait')
              : undefined
          }
          informer={informer}
        />
      )}
      {uneMinute && <UneMinute maison={maison} onFermer={() => setUneMinute(false)} informer={informer} />}
      {autreFait && <AutreFait maison={maison} onFermer={() => setAutreFait(false)} informer={informer} />}
    </section>
  );
}

function resume(s: Session): string {
  const f = Object.values(s.faits);
  const faites = f.filter((x) => x.action === 'fait' || x.action === 'fait_autre').length;
  const demain = f.filter((x) => x.action === 'demain').length;
  const prises = f.filter((x) => x.action === 'je_prends').length;
  const parts = [];
  if (faites) parts.push(`${faites} faite${faites > 1 ? 's' : ''}`);
  if (prises) parts.push(`${prises} prise${prises > 1 ? 's' : ''} pour aujourd’hui`);
  if (demain) parts.push(`${demain} pour demain`);
  return parts.length ? `${parts.join(', ')}. Merci !` : 'Merci !';
}
