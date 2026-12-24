import { useEffect, useMemo, useState } from 'react';
import { getPosterCandidates, getShortVideoId, YT_PLACEHOLDER_MAX_WIDTH } from './feedMedia';

// `fetchpriority` en minuscules passé par décomposition : React 18 ne connaît pas
// `fetchPriority` (avertissement console), et eslint --fix réécrit la forme minuscule
// écrite en attribut direct. La décomposition échappe aux deux.
const HIGH_PRIORITY = { fetchpriority: 'high' };

// Images déjà reçues en entier pendant la visite : la diapositive voisine a chargé la
// même, elle s'affiche alors tout de suite, sans image noire au changement de semaine.
const LOADED = new Set();

// Au-delà, la grande image tarde : l'aperçu flou (~3 Ko) occupe l'écran.
const PREVIEW_DELAY_MS = 150;

/**
 * Miniature plein cadre d'une chanson, recadrée « cover », avec sa chaîne de replis
 * (Short vertical → Short 4:3 → image de la chanson complète → Caipivara). Jamais vide.
 *
 * Elle ne s'affiche qu'une fois COMPLÈTE : le navigateur dessine un JPEG de haut en bas à
 * mesure qu'il arrive, et sur réseau lent on voyait l'image coupée, le reste noir.
 *
 * `priority` : la miniature de la chanson affichée au chargement est l'élément LCP.
 * `onSettled` : appelé une fois qu'une image valable a fini de charger (ou que la
 * chaîne est épuisée) — le lecteur YouTube n'est créé qu'après.
 */
export default function FeedPoster({ song, buildArtwork, priority = false, onSettled }) {
  const posters = useMemo(() => getPosterCandidates(song, buildArtwork), [song, buildArtwork]);
  const [index, setIndex] = useState(0);

  // Par contenu, pas par identité : la chanson est remplacée par une copie enrichie
  // (description) après le premier écran, sans que ses miniatures changent.
  const postersKey = posters.join('|');
  useEffect(() => {
    setIndex(0);
  }, [postersKey]);

  const src = posters[index];
  const [loadedSrc, setLoadedSrc] = useState(null);
  const shown = loadedSrc === src || LOADED.has(src);

  // Aperçu : la vignette de YouTube, étirée et floutée, sous l'image attendue.
  const shortId = getShortVideoId(song);
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (shown) return undefined;
    const id = setTimeout(() => setLate(true), PREVIEW_DELAY_MS);
    return () => clearTimeout(id);
  }, [src, shown]);

  const next = () => {
    if (index + 1 < posters.length) setIndex(index + 1);
    else onSettled?.();
  };

  const onLoad = (event) => {
    const width = event.currentTarget.naturalWidth || 0;
    if (width > 0 && width < YT_PLACEHOLDER_MAX_WIDTH && index + 1 < posters.length) {
      next();
      return;
    }
    LOADED.add(src);
    setLoadedSrc(src);
    onSettled?.();
  };

  return (
    <>
      {!shown && late && shortId ? (
        <div aria-hidden="true" data-feed-preview className="absolute inset-0 overflow-hidden">
          <img
            src={`https://i.ytimg.com/vi/${shortId}/default.jpg`}
            alt=""
            className="h-full w-full scale-110 object-cover blur-xl"
          />
        </div>
      ) : null}
      <img
        key={src}
        src={src}
        alt=""
        aria-hidden="true"
        decoding={shown ? 'sync' : 'async'}
        loading="eager"
        {...(priority ? HIGH_PRIORITY : null)}
        onLoad={onLoad}
        onError={next}
        className={`absolute inset-0 h-full w-full object-cover ${shown ? '' : 'invisible'}`}
      />
    </>
  );
}
