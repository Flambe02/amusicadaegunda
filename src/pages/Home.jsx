import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, RefreshCw } from 'lucide-react';
import MobileFeed from '@/components/mobile/feed/MobileFeed';
import LyricsDialog from '../components/LyricsDialog';
import { useShell } from '@/components/mobile/ShellContext';
import { useSEO } from '../hooks/useSEO';
import { CURRENT_SONG_ARTWORK } from '@/generated/currentSongArtwork';
import { useHomeSongs } from '@/hooks/useHomeSongs';
import { markFirstScreenSettled } from '@/lib/firstScreen';
import { removeBootPoster } from '@/lib/bootPoster';
import { getInterface } from '@/lib/interface';
import { HOME_SEO, HOME_SEO_IMAGE } from '@/config/homeSeo';
import { useSongSEO } from '@/hooks/useSongSEO';
import { Song } from '@/api/entities';
import { resolveLyricsText } from '@/lib/lrc';
import { getPublicSlug } from '@/components/mobile/feed/feedMedia';
import { deriveSongSlug } from '@/lib/learnContent';
import { SONG_ENTRY_STATE } from '@/lib/songEntry';
import { displaySubtitle } from '@/lib/seoText';

const MOBILE_QUERY = '(max-width: 767px)';

// La même règle que celle d'index.html (qui peint la miniature du feed avant React).
function matchesMobile() {
  return getInterface().kind === 'mobile';
}

// Accueil desktop : hors du JavaScript initial. Sur un écran desktop, son
// téléchargement part dès l'évaluation de ce module, en parallèle des données.
const loadHomeDesktop = () => import('./home/HomeDesktop');
const HomeDesktop = lazy(loadHomeDesktop);
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && !matchesMobile()) {
  loadHomeDesktop().catch(() => {});
}

// VideoObject JSON-LD removed from all pages (GSC: "Video isn't on a watch page")
// No page in this app is a dedicated watch page for a single video.

function DesktopSkeleton() {
  return (
    <div className="hidden md:block space-y-8 animate-pulse">
      <div className="glass-panel desktop-shell-gradient relative overflow-hidden rounded-[36px] p-6 xl:p-8 min-h-[460px] xl:min-h-[500px]">
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_minmax(0,260px)] xl:grid-cols-[1fr_minmax(0,330px)] 2xl:grid-cols-[1fr_minmax(0,410px)]">
          {/* Left column skeleton */}
          <div className="flex flex-col justify-between gap-6 min-h-[408px] xl:min-h-[444px]">
            <div className="space-y-5">
              <div className="h-5 w-32 rounded-full bg-white/10" />
              <div className="space-y-3">
                <div className="h-10 w-3/4 rounded-2xl bg-white/12" />
                <div className="h-10 w-1/2 rounded-2xl bg-white/12" />
              </div>
              <div className="h-5 w-40 rounded-full bg-white/10" />
              <div className="space-y-2">
                <div className="h-4 w-full rounded bg-white/8" />
                <div className="h-4 w-5/6 rounded bg-white/8" />
                <div className="h-4 w-2/3 rounded bg-white/8" />
              </div>
              <div className="space-y-1 pt-1">
                <div className="h-3 w-24 rounded bg-white/8" />
                <div className="h-5 w-44 rounded bg-white/10" />
              </div>
            </div>
            <div className="flex gap-3">
              <div className="h-11 w-24 rounded-full bg-white/12" />
              <div className="h-11 w-24 rounded-full bg-white/10" />
              <div className="h-11 w-28 rounded-full bg-white/10" />
            </div>
          </div>
          {/* Right column skeleton — aspect ratio mirrors real video */}
          <div className="rounded-[34px] bg-white/6 aspect-video" />
        </div>
      </div>
    </div>
  );
}

/**
 * Texte de la chanson pour les lecteurs d'écran et les moteurs de recherche : à l'écran,
 * le même contenu s'ouvre par « História » et « Letra ».
 */
function SongEntryText({ song, isWeekSong }) {
  // Le titre de la première diapositive du feed est déjà le h1 de la page.
  const TitleTag = isWeekSong ? 'h2' : 'h1';
  const lyrics = resolveLyricsText(song).trim();
  return (
    <article className="sr-only" data-song-entry>
      <TitleTag>{song.title}</TitleTag>
      {song.subtitle ? <p>{displaySubtitle(song)}</p> : null}
      {song.description ? <><h2>História</h2><p>{song.description}</p></> : null}
      {lyrics ? <><h2>Letra</h2><p>{lyrics}</p></> : null}
    </article>
  );
}

/**
 * Accueil. Layout monte une seule coquille (celle de l'interface de l'appareil) et la
 * page y rend son arbre :
 *
 *   coquille mobile  → le feed (MobileFeed) ;
 *   coquille desktop → l'arbre desktop (HomeDesktop, chargé à part) ;
 *   hors Layout (tests) → les deux, comme avant.
 *
 * `entrySlug` (SongRoute) : arrivée directe sur `/musica/<slug>/` depuis un téléphone. Le
 * feed s'ouvre sur cette chanson et la page garde l'adresse, les balises et le texte de
 * la chanson.
 */
export default function Home({ entrySlug = null, onEntryMissing }) {
  const shell = useShell();
  const [isMobileViewport, setIsMobileViewport] = useState(matchesMobile);
  const [lyricsSong, setLyricsSong] = useState(null);
  const [showLyricsDialog, setShowLyricsDialog] = useState(false);

  const { currentSong, allSongs, catalogReady, isLoading, error, reload } = useHomeSongs({
    deferDescriptions: isMobileViewport,
  });

  useEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_QUERY);
    const updateViewport = () => setIsMobileViewport(matchesMobile());
    updateViewport();
    mediaQuery.addEventListener?.('change', updateViewport);
    return () => mediaQuery.removeEventListener?.('change', updateViewport);
  }, []);

  // Sans feed à l'écran (erreur de chargement, écran devenu large), la miniature peinte
  // par index.html n'a plus de raison d'être.
  const noFeed = !isMobileViewport || Boolean(error && !currentSong);
  useEffect(() => {
    if (noFeed) removeBootPoster();
  }, [noFeed]);

  // « Ouvir » depuis Catálogo : /?musica=<slug> ouvre le feed sur cette chanson.
  const [searchParams, setSearchParams] = useSearchParams();
  const startSlug = entrySlug || searchParams.get('musica');
  // Feed mobile : la chanson de la semaine d'abord, puis le reste du catalogue du plus
  // récent au plus ancien (allSongs est déjà trié par release_date décroissante).
  const mobileFeedSongs = useMemo(() => {
    if (!currentSong) return allSongs;
    const sameSong = (song) =>
      (song?.id != null && song.id === currentSong.id) || (song?.slug && song.slug === currentSong.slug);
    return [currentSong, ...allSongs.filter((song) => !sameSong(song))];
  }, [currentSong, allSongs]);

  const showMobile = isMobileViewport && shell !== 'desktop';
  const showDesktop = shell == null || (shell === 'desktop' && !isMobileViewport);

  // Arrivée directe : la chanson demandée, puis sa version complète (contexte, letra).
  const entrySong = useMemo(
    () => (entrySlug
      ? mobileFeedSongs.find((song) => getPublicSlug(song) === entrySlug || deriveSongSlug(song) === entrySlug) || null
      : null),
    [entrySlug, mobileFeedSongs]
  );
  const [fullEntrySong, setFullEntrySong] = useState(null);
  const entryId = entrySong?.id ?? null;
  useEffect(() => {
    if (entryId == null) return undefined;
    let active = true;
    Song.getFull(entrySong).then((full) => { if (active) setFullEntrySong(full); }).catch(() => {});
    return () => { active = false; };
  }, [entryId]); // eslint-disable-line react-hooks/exhaustive-deps
  const entryMissing = Boolean(entrySlug && catalogReady && !entrySong && !(error && !currentSong));
  useEffect(() => {
    if (entryMissing) onEntryMissing?.();
  }, [entryMissing]); // eslint-disable-line react-hooks/exhaustive-deps

  useSEO({ ...HOME_SEO, image: currentSong?.cover_image || HOME_SEO_IMAGE, enabled: !entrySlug });
  useSongSEO({ song: fullEntrySong || entrySong, slug: entrySlug, enabled: Boolean(entrySlug) });

  // VideoObject JSON-LD intentionally removed from homepage.
  // Google expects a dedicated watch page with a single canonical video.
  // Song pages are the appropriate pages for video context.
  // Les pages /musica/{slug} sont les vraies "watch pages" avec VideoObject.

  const waitingEntry = Boolean(entrySlug && !entrySong && !(error && !currentSong));
  if (isLoading || waitingEntry) {
    return (
      <>
        {/* Mobile skeleton. `key` : React ne doit pas réutiliser ce bloc (128 px de marge)
            pour le feed qui le remplace — sinon le feed se pose une image dans la marge
            puis saute en plein écran (CLS 0,14 mesuré). */}
        <div key="home-skeleton-mobile" className="md:hidden flex items-center justify-center py-32">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-white/60" />
        </div>

        {/* Desktop skeleton — mirrors the real hero layout */}
        <DesktopSkeleton />
      </>
    );
  }

  if (error && !currentSong) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="glass-panel rounded-[30px] p-8 text-center max-w-sm">
          <AlertCircle className="mx-auto mb-4 h-12 w-12 text-red-400" />
          <h3 className="text-lg font-bold text-white mb-2">Erro ao carregar</h3>
          <p className="text-sm text-white/58 mb-6">{error}</p>
          <button
            onClick={reload}
            className="inline-flex items-center gap-2 rounded-full bg-white/10 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20"
          >
            <RefreshCw className="h-4 w-4" />
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto h-full max-w-md md:max-w-2xl lg:max-w-none lg:p-5">
      {entrySong ? <SongEntryText song={fullEntrySong || entrySong} isWeekSong={entrySong === mobileFeedSongs[0]} /> : null}

      {/* Desktop app shell: hero + grid + player */}
      {showDesktop ? (
        <Suspense fallback={<DesktopSkeleton />}>
          <HomeDesktop currentSong={currentSong} allSongs={allSongs} isMobileViewport={isMobileViewport} />
        </Suspense>
      ) : null}

      {/* ===== MOBILE (< 768 px) : feed plein écran autour du Short de la semaine =====
          Monté UNIQUEMENT quand le viewport est mobile (pas seulement masqué en CSS) :
          l'arbre desktop ne doit jamais coexister avec une iframe YouTube du feed. On
          passe la chanson de la SEMAINE (currentSong), pas celle affichée par
          l'historique desktop. */}
      <div className="md:hidden h-full">
        {showMobile ? (
          <MobileFeed
            songs={mobileFeedSongs}
            startSlug={startSlug}
            // Calque « Ouvir » : /?ouvir=<slug>, une entrée d'historique (Retour le ferme).
            ouvirSlug={searchParams.get('ouvir')}
            onOpenOuvir={(slug) => setSearchParams({ ouvir: slug }, entrySlug ? { state: SONG_ENTRY_STATE } : undefined)}
            onStartApplied={() =>
              // Arrivée directe : l'adresse de la chanson reste telle quelle.
              !entrySlug && setSearchParams(
                (params) => {
                  params.delete('musica');
                  return params;
                },
                { replace: true }
              )
            }
            buildArtwork={CURRENT_SONG_ARTWORK}
            onFirstScreenSettled={markFirstScreenSettled}
            onShowLyrics={(song) => {
              // Spec §4.1 : « Letra » ouvre le LyricsDialog existant (avec le mode
              // Aprender pour les chansons qui ont une fiche), pas le drawer.
              setLyricsSong(song);
              setShowLyricsDialog(true);
            }}
          />
        ) : null}
      </div>

      {/* ===== DIALOG LETRAS (feed mobile) — la letra elle-même arrive à l'ouverture ===== */}
      <LyricsDialog
        open={showLyricsDialog}
        onOpenChange={setShowLyricsDialog}
        song={lyricsSong}
        title="Letras da Música"
        showIcon={false}
        asSheet
      />
    </div>
  );
}
