import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useOnline } from '@/hooks/useOnline';
import { ChevronLeft, ChevronRight, Tv } from 'lucide-react';
import { Song } from '@/api/entities';
import TileImage from '@/components/mobile/search/TileImage';
import { publishedNewestFirst } from '@/components/mobile/search/searchCatalog';
import { getPublicSlug, monthYearLabel } from '@/components/mobile/feed/feedMedia';
import { TEXT_SHADOW } from '@/components/mobile/feed/feedStyles';
import { HeartFilled, MicFilled } from '@/components/mobile/icons/FilledIcons';
import { useFavorites } from '@/hooks/useFavorites';
import {
  CARD_MAX_H,
  CARD_MIN_H,
  EDGE_GUARD_PX,
  NEUTRAL_TINT,
  SLIDE_MS,
  SWIPE_THRESHOLD_PX,
  cardLayout,
  firstVerse,
  palcoLayout,
  sampleTint,
} from './palco';
import '@/styles/karaoke-palco.css';

function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * Karaokê mobile « O Palco » (< 768 px ; remplace l'étape 6 et la §4.2 de la spec).
 * Pas de liste : une scène. Un carrousel 3D des chansons au karaokê publié (de la plus
 * récente à la plus ancienne), un projecteur sur la carte centrale, un halo de la
 * couleur de sa miniature, son premier vers qui se remplit de jaune, et un gros bouton
 * micro (seul jaune plein de l'écran) qui ouvre la lecture karaokê.
 *
 * `songs` : chansons au karaokê publié (isKaraokePublished). `unavailable` : données
 * karaokê indisponibles (panne, repli songs.json sans LRC) → état dégradé : la chanson
 * de la semaine seule au centre, « O karaokê volta já » à la place du micro. Jamais
 * d'écran vide.
 *
 * « Todas / ♥ Favoritas » : seulement si une chanson du karaokê est favorite sur
 * l'appareil ; filtre le carrousel. Plus aucune favorite : message et retour à « Todas ».
 */
export default function KaraokePalco({ songs = [], isLoading = false, unavailable = false, onSing }) {
  const reduceMotion = prefersReducedMotion();
  const navigate = useNavigate();
  const online = useOnline();
  const ordered = useMemo(() => publishedNewestFirst(songs), [songs]);
  const [weekSong, setWeekSong] = useState(null);
  const degraded = !isLoading && (unavailable || ordered.length === 0);

  // État dégradé : la chanson de la semaine (Song.list retombe sur songs.json).
  useEffect(() => {
    if (!degraded || weekSong) return undefined;
    let alive = true;
    Song.getCurrentLite()
      .then((song) => { if (alive && song) setWeekSong(song); })
      .catch(() => {});
    return () => { alive = false; };
  }, [degraded, weekSong]);

  const { isFavorite } = useFavorites();
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const favoriteItems = useMemo(() => ordered.filter((song) => isFavorite(song)), [ordered, isFavorite]);
  const showFavoritesToggle = !degraded && (favoriteItems.length > 0 || onlyFavorites);
  const favoritesEmpty = !degraded && onlyFavorites && favoriteItems.length === 0;
  const items = degraded ? (weekSong ? [weekSong] : []) : onlyFavorites ? favoriteItems : ordered;
  const [index, setIndex] = useState(0);
  const safeIndex = Math.min(index, Math.max(items.length - 1, 0));
  const current = items[safeIndex] || null;
  const [announce, setAnnounce] = useState('');
  const chooseFilter = (favoritesOnly) => {
    if (favoritesOnly === onlyFavorites) return;
    setOnlyFavorites(favoritesOnly);
    setIndex(0); // le carrousel repart de la plus récente de la liste choisie
    setAnnounce(favoritesOnly ? 'Mostrando só as favoritas' : 'Mostrando todas as músicas');
  };

  const go = (target) => {
    if (target < 0 || target >= items.length || target === safeIndex) return;
    setIndex(target);
    setAnnounce(`${items[target].title}${monthYearLabel(items[target]) ? `, ${monthYearLabel(items[target])}` : ''}`);
  };

  // ── Halo : couleur dominante de la miniature centrale, en fondu ────────────────
  // Image réellement affichée par chaque carte (une voisine déjà chargée ne recharge
  // rien en devenant centrale : on garde sa source).
  const [sources, setSources] = useState({});
  const keyOf = (song) => String(song?.id ?? song?.slug ?? song?.title);
  const rememberSource = (song) => (src) =>
    setSources((known) => (known[keyOf(song)] === src ? known : { ...known, [keyOf(song)]: src }));
  const centerSource = current ? sources[keyOf(current)] || null : null;
  const [tint, setTint] = useState(NEUTRAL_TINT);
  useEffect(() => {
    if (!centerSource) return undefined; // on garde la teinte précédente en attendant
    let alive = true;
    sampleTint(centerSource).then((rgb) => { if (alive) setTint(rgb); });
    return () => { alive = false; };
  }, [centerSource]);

  // ── Glissement horizontal (jamais depuis le bord gauche : geste retour d'iOS) ──
  const gestureRef = useRef(null);
  const suppressClickRef = useRef(false);
  const onPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.clientX < EDGE_GUARD_PX) return;
    gestureRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, done: false };
  };
  const onPointerMove = (event) => {
    const g = gestureRef.current;
    if (!g || g.id !== event.pointerId || g.done) return;
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
      gestureRef.current = null; // défilement vertical : on laisse faire
      return;
    }
    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX) {
      g.done = true;
      suppressClickRef.current = true;
      setTimeout(() => { suppressClickRef.current = false; }, 400);
      go(safeIndex + (dx < 0 ? 1 : -1));
    }
  };
  const onPointerEnd = () => { gestureRef.current = null; };

  const onKeyDown = (event) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); go(safeIndex + 1); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(safeIndex - 1); }
  };

  const onCardClick = (i) => {
    if (suppressClickRef.current) return;
    if (i === safeIndex) {
      // État dégradé : la carte mène au Short de la chanson (le feed sur elle).
      if (degraded) navigate(`/?musica=${encodeURIComponent(getPublicSlug(current))}`);
      else onSing?.(current);
      return;
    }
    go(i);
  };

  // Premier vers : masqué d'abord si la hauteur manque (la carte reste à 150 px tant
  // que possible) ; le micro, lui, reste toujours visible.
  const areaRef = useRef(null);
  const [layoutMode, setLayoutMode] = useState('full');
  const layoutModeRef = useRef('full');
  useEffect(() => {
    const area = areaRef.current;
    if (!area || typeof ResizeObserver === 'undefined') return undefined;
    const check = () => {
      const next = palcoLayout(area.clientHeight, layoutModeRef.current);
      if (next !== layoutModeRef.current) {
        layoutModeRef.current = next;
        setLayoutMode(next);
      }
    };
    const observer = new ResizeObserver(check);
    observer.observe(area);
    check();
    return () => observer.disconnect();
  }, []);
  const compact = layoutMode === 'compact';
  const verse = degraded || layoutMode !== 'full' ? null : firstVerse(current);
  const period = current ? monthYearLabel(current) : null;
  const tintColor = `rgb(${tint[0]}, ${tint[1]}, ${tint[2]})`;
  // Hauteur de la carte = hauteur de la zone du carrousel, bornée entre 213 et 267 px
  // (120 à 150 px de large, 9:16) : grande quand il y a la place, plus petite sinon.
  const cardSize = { height: `clamp(${CARD_MIN_H}px, 100%, ${CARD_MAX_H}px)`, aspectRatio: '9 / 16' };

  return (
    <div
      data-palco
      // Une seule page, verrouillée à la hauteur de la zone de contenu : aucun défilement
      // (comme le feed), barres de Safari affichées comprises.
      className="relative isolate flex h-full w-full flex-col overflow-hidden bg-app-black text-white"
    >
      {/* Halo diffus de la couleur de la miniature centrale, en fondu entre les chansons. */}
      <div
        aria-hidden="true"
        data-palco-tint={tint.join(',')}
        className="pointer-events-none absolute left-1/2 top-[30%] -z-10 h-[70%] w-[130%] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-50 blur-[80px] transition-[background-color] duration-700 ease-out motion-reduce:transition-none"
        style={{ backgroundColor: tintColor }}
      />

      {/* En-tête : « Karaokê », « O palco é seu », télé → Festa. */}
      <header className="flex flex-shrink-0 items-start justify-between px-4 pt-3">
        <div>
          <h1 className="text-[30px] font-black leading-none tracking-tight">Karaokê</h1>
          {compact ? null : (
            <p className="mt-1.5 text-[11px] font-medium uppercase tracking-[0.28em] text-white/70">O palco é seu</p>
          )}
        </div>
        <Link
          to="/festa"
          aria-label="Festa na TV"
          className="-mr-1 flex h-11 w-11 touch-manipulation items-center justify-center rounded-full text-white active:opacity-70"
        >
          <Tv className="h-6 w-6" aria-hidden="true" />
        </Link>
      </header>

      {/* Filtre « Todas / ♥ Favoritas » (seulement avec au moins une favorite). */}
      {showFavoritesToggle ? (
        <div
          role="group"
          aria-label="Filtrar músicas"
          data-palco-filter={onlyFavorites ? 'favoritas' : 'todas'}
          className="mt-2 flex flex-shrink-0 gap-2 px-4"
        >
          <button
            type="button"
            onClick={() => chooseFilter(false)}
            aria-pressed={!onlyFavorites}
            className={`inline-flex h-8 touch-manipulation items-center rounded-full border px-3 text-xs font-bold active:opacity-70 ${
              onlyFavorites ? 'border-white/25 text-white' : 'border-white bg-white text-black'
            }`}
          >
            Todas
          </button>
          <button
            type="button"
            onClick={() => chooseFilter(true)}
            aria-pressed={onlyFavorites}
            className={`inline-flex h-8 touch-manipulation items-center gap-1.5 rounded-full border px-3 text-xs font-bold active:opacity-70 ${
              onlyFavorites ? 'border-white bg-white text-black' : 'border-white/25 text-white'
            }`}
          >
            <HeartFilled className="h-3.5 w-3.5 text-red-500" />
            Favoritas
          </button>
        </div>
      ) : null}

      {/* Carrousel 3D. */}
      <div
        ref={areaRef}
        data-palco-area
        data-layout={layoutMode}
        className={`relative flex min-h-0 flex-1 items-center justify-center ${compact ? 'mt-1' : 'mt-2'}`}
      >
        {favoritesEmpty ? (
          <div data-palco-empty className="absolute inset-0 z-20 flex flex-col items-center justify-center px-8 text-center">
            <p className="text-lg font-extrabold">Nenhuma favorita por aqui</p>
            <p className="mt-1 text-sm text-white/70">Toque no coração de uma música para guardá-la.</p>
            <button
              type="button"
              onClick={() => chooseFilter(false)}
              className="mt-4 inline-flex h-11 touch-manipulation items-center rounded-full border border-white/30 px-5 text-sm font-bold text-white active:bg-white/10"
            >
              Ver todas
            </button>
          </div>
        ) : null}

        {/* Projecteur : cône jaune sur la carte centrale. */}
        {current ? (
          // Centré par ses bords, pas par une translation : l'animation d'oscillation
          // (transform: rotate) remplacerait la translation et décalerait le cône.
          <div aria-hidden="true" className="palco-spotlight pointer-events-none absolute -top-16 left-[15%] right-[15%] z-0 h-[115%]" />
        ) : null}

        <div
          data-palco-carousel
          role="region"
          aria-roledescription="carrossel"
          aria-label="Músicas com karaokê"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          className="relative z-10 flex h-full w-full items-center justify-center [touch-action:pan-y]"
          style={{ perspective: reduceMotion ? 'none' : '1000px' }}
        >
          <ul className="relative [transform-style:preserve-3d]" style={cardSize}>
            {items.length === 0 ? (
              <li aria-hidden="true" className="absolute inset-0 rounded-[22px] border border-white/10 bg-white/5" />
            ) : (
              items.map((song, i) => {
                const layout = cardLayout(i - safeIndex, reduceMotion);
                const center = i === safeIndex;
                return (
                  <li
                    key={song.id ?? song.slug ?? song.title}
                    className="absolute inset-0"
                    style={{
                      transform: layout.transform,
                      opacity: layout.opacity,
                      zIndex: layout.zIndex,
                      visibility: layout.visible ? 'visible' : 'hidden',
                      transition: reduceMotion ? 'none' : `transform ${SLIDE_MS}ms ${EASE}, opacity ${SLIDE_MS}ms ${EASE}`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onCardClick(i)}
                      tabIndex={layout.visible ? 0 : -1}
                      aria-current={center ? 'true' : undefined}
                      aria-label={center ? (degraded ? `Ver o clipe de ${song.title}` : `Cantar ${song.title}`) : song.title}
                      className="relative block h-full w-full touch-manipulation overflow-hidden rounded-[22px] border border-white/10 bg-[#1b1c22] shadow-app-float"
                    >
                      {layout.visible ? (
                        <TileImage song={song} eager={Math.abs(i - safeIndex) <= 1} onSource={rememberSource(song)} />
                      ) : null}
                      <span className={`absolute inset-x-0 bottom-0 line-clamp-3 px-3 pb-3 text-left text-[15px] font-black leading-tight text-white ${TEXT_SHADOW}`}>
                        {song.title}
                      </span>
                      {center && !degraded ? <Equalizer /> : null}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      </div>

      {/* Chanson centrale : mois et année, titre, premier vers. */}
      <div className={`relative z-10 w-full flex-shrink-0 px-6 text-center ${compact ? 'mt-1' : 'mt-3'}`}>
        {period && !compact ? (
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-white/70">{period}</p>
        ) : null}
        {current ? (
          <h2 className="mt-1 line-clamp-2 text-2xl font-black leading-tight tracking-tight">{current.title}</h2>
        ) : null}
        {verse ? (
          <p data-palco-verse className="palco-verse mx-auto mt-1.5 max-w-[20rem] truncate text-base font-bold">
            {verse}
          </p>
        ) : null}
      </div>

      {/* Bas : précédent, micro (seul jaune plein de l'écran), suivant. */}
      <div className={`relative z-10 flex flex-shrink-0 items-center justify-center gap-8 px-6 ${compact ? 'pb-2 pt-1.5' : 'pb-3 pt-3'}`}>
        {degraded ? (
          <p className="flex min-h-[76px] items-center justify-center px-6 text-center text-lg font-extrabold">{online ? 'O karaokê volta já' : 'Sem internet: o karaokê precisa de conexão'}</p>
        ) : (
          <>
            <button
              type="button"
              onClick={() => go(safeIndex - 1)}
              disabled={safeIndex === 0}
              aria-label="Música anterior"
              className="flex h-11 w-11 touch-manipulation items-center justify-center rounded-full border border-white/20 text-white active:bg-white/10 disabled:opacity-30"
            >
              <ChevronLeft className="h-6 w-6" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => current && onSing?.(current)}
              disabled={!current}
              aria-label={current ? `Cantar ${current.title}` : 'Cantar'}
              className="relative flex h-[76px] w-[76px] touch-manipulation items-center justify-center rounded-full bg-app-yellow text-[#171505] active:scale-95 disabled:opacity-40"
            >
              <span aria-hidden="true" className="palco-mic-wave absolute inset-0 rounded-full border-2 border-[#FDE047]" />
              <MicFilled className="relative h-9 w-9" />
            </button>
            <button
              type="button"
              onClick={() => go(safeIndex + 1)}
              disabled={safeIndex >= items.length - 1}
              aria-label="Próxima música"
              className="flex h-11 w-11 touch-manipulation items-center justify-center rounded-full border border-white/20 text-white active:bg-white/10 disabled:opacity-30"
            >
              <ChevronRight className="h-6 w-6" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      <p className="sr-only" aria-live="polite">{announce}</p>
    </div>
  );
}

/** Petit égaliseur animé de la carte centrale (masqué en mouvement réduit). */
function Equalizer() {
  return (
    <span aria-hidden="true" className="palco-eq absolute right-3 top-3 flex h-4 items-end gap-[3px]">
      {[0, 1, 2, 3].map((bar) => (
        <span key={bar} className="palco-eq-bar block h-full w-[3px] rounded-full bg-white" />
      ))}
    </span>
  );
}
