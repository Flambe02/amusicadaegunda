import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SpatialNavigation } from '@noriginmedia/norigin-spatial-navigation';
import { AlignLeft, Heart, Mic, Play, Share2 } from 'lucide-react';
import { useYouTubeIframeApi } from '@/hooks/useYouTubeIframeApi';
import { extractYouTubeId } from '@/lib/utils';
import { resolveLyricsText } from '@/lib/lrc';
import { toTvSong } from './lib/tvSongRepository';
import { trackTv } from './lib/tvAnalytics';
import { fitTitle, formatLongDate, formatShortDate, getBackdropUrl, getRefrain, getShortContext } from './lib/bsSong';
import { TV_STAGE_WIDTH, useTvStageWidth } from './components/TvStage';
import TvSongVisualPanel from './components/TvSongVisualPanel';
import TvTopNavigation from './components/TvTopNavigation';
import BsPoster from './components/BsPoster';
import BsBackdrop from './components/BsBackdrop';
import { Song } from '@/api/entities';
import { useFullSong } from '@/hooks/useFullSong';
import TvFullLyricsOverlay from './components/TvFullLyricsOverlay';
import TvContextOverlay from './components/TvContextOverlay';
import TvToast from './components/TvToast';
import BsNotaDaSemana from './components/BsNotaDaSemana';
import { favoriteKey, useFavorites } from '@/hooks/useFavorites';
import FocusableButton from './components/FocusableButton';
import FocusRow from './components/FocusRow';
import { useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { SONG_CATEGORY_LABELS, useSongSEO } from '@/hooks/useSongSEO';
import { titleToSlug } from '@/lib/utils';
import { guardWebAutoplay } from './webAutoplay';
import NewsSourceLink from '@/components/NewsSourceLink';
import '@/styles/tv-song-detail.css';
import '@/styles/bs-song.css';

// QR code (painel « abrir no celular » de la box) : chargé à la demande.
const BsQrPanel = lazy(() => import('./components/BsQrPanel'));
const SITE_URL = 'https://www.amusicadasegunda.com';

// Codes d'erreur runtime du player YouTube (embedding désactivé, retirée…).
const YT_BLOCKED_CODES = new Set([2, 5, 100, 101, 150]);

function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}


const slugOf = (item) => item?.slug || titleToSlug(item?.title) || '';

/**
 * Une chanson liée : focalisable au D-pad comme tout le reste. Sur le web c'est un vrai
 * lien `/musica/<slug>/` (pour les robots) ; le clic reste dans l'app.
 */
function RelatedSong({ song, index, web, onOpen, upFocusKey }) {
  const { ref, focused } = useFocusable({
    focusKey: `DETAIL_RELATED_${index}`,
    onEnterPress: () => onOpen(song),
    // ▲ remonte sur le premier bouton d'action (« Cantar agora » quand il existe), pas sur
    // le bouton géométriquement le plus proche (Spotify, sous l'affiche).
    onArrowPress: (direction) => {
      if (direction !== 'up' || !upFocusKey) return true;
      try { SpatialNavigation.setFocus(upFocusKey); } catch { /* ignore */ }
      return false;
    },
  });
  const vm = useMemo(() => toTvSong(song), [song]);
  const className = `bs-related-card bs-focus ${focused ? 'is-focused' : ''}`;
  const content = (
    <>
      <BsPoster song={song} className="bs-related-thumb" />
      <span className="bs-related-text">
        <span className="bs-related-title">{song.title}</span>
        <span className="bs-related-meta">{vm.difficultyLabel} · {formatShortDate(vm.releaseDate)}</span>
      </span>
    </>
  );
  if (web) {
    return (
      <a ref={ref} href={`/musica/${slugOf(song)}/`} className={className} onClick={(event) => { event.preventDefault(); onOpen(song); }}>
        {content}
      </a>
    );
  }
  return (
    <button ref={ref} type="button" className={className} onClick={() => onOpen(song)}>
      {content}
    </button>
  );
}

/**
 * Fiche chanson TV « song-first » — l'écran de DÉCISION. Conheça a música. Entenda a
 * história. Cante do seu jeito. Composition 3 colonnes (affiche+teaser / identité+
 * métadonnées+conceito+contexto+prévia da letra / « Por que cantar? ») + rangée
 * d'actions pleine largeur (Cantar agora prioritaire) + barre d'interaction. Le clip
 * n'est qu'un teaser secondaire, jamais une action primaire. AUCUN autoplay.
 *
 * Le cycle de vie du lecteur YouTube (teaser) est géré ICI (séparation
 * présentation/lecture) et monté seulement à la demande. Textes conceito/contexto/
 * letra non focusables ; seules leurs actions le sont.
 */
export default function TvSongDetailPage({
  song: listedSong, source = 'catalog', getThumb,
  songs = [], web = false, onOpenRelated, playClip = false, openText = false,
  onStartKaraoke, onOpenLobby,
  onGoHome, onOpenCatalog, onOpenFesta, onOpenSettings,
  backInterceptorRef,
}) {
  // La letra de la liste arrive juste après le premier écran. Une fiche ouverte avant
  // (ou si cette requête a échoué) charge sa chanson complète pour sa prévia de letra.
  const { song } = useFullSong(listedSong, listedSong?.lyrics === undefined);
  const vm = useMemo(() => toTvSong(song), [song]);

  // Web : mêmes balises et même JSON-LD que la page /musica/:slug (useSongSEO).
  useSongSEO({ song, slug: slugOf(song), enabled: web });

  // Chansons liées : même catégorie, sans celle-ci, 4 au plus (comme la page chanson).
  const related = useMemo(
    () => (song?.category && onOpenRelated
      ? songs.filter((item) => item.category === song.category && item.id !== song.id).slice(0, 4)
      : []),
    [songs, song, onOpenRelated]
  );
  const categoryLabel = song?.category ? SONG_CATEGORY_LABELS[song.category] || null : null;

  // Ouverture de la fiche = moment où la chanson complète (LRC, timing par mot) devient
  // utile : demandée d'avance pour que « Cantar agora » démarre sans attente. En cas
  // d'échec, l'écran karaokê la redemande et propose de réessayer.
  useEffect(() => {
    if (vm.isSingable) Song.getFull(listedSong).catch(() => { /* redemandée par le karaokê */ });
  }, [listedSong, vm.isSingable]);

  useEffect(() => {
    trackTv('tv_song_detail_opened', { song_id: vm.id, source });
    if (!vm.isSingable) trackTv('tv_song_media_unavailable', { song_id: vm.id, source });
  }, [vm.id, vm.isSingable, source]);

  const teaserThumb = getThumb(song) || song?.cover_image || '';
  const videoId = extractYouTubeId(vm.videoTeaserUrl);
  const hasTeaser = Boolean(videoId);
  const hasContext = Boolean((song?.description || '').replace(/<[^>]*>/g, '').trim());
  const durationLabel = formatDuration(vm.videoTeaserDuration);

  // ── Overlays + toast + lecture teaser ──────────────────────────────────────
  const [overlay, setOverlay] = useState(openText ? 'lyrics' : null); // 'lyrics' | 'context' | 'qr'
  const [playing, setPlaying] = useState(false);
  const [toast, setToast] = useState({ message: '', nonce: 0 });
  // Favoris de l'appareil (même liste que le mobile et /karaoke, audit étape 6).
  const { isFavorite, toggle: toggleFavorite } = useFavorites();
  const canFavorite = Boolean(favoriteKey(song));
  const favorite = canFavorite && isFavorite(song);
  const onFavorite = () => {
    const on = toggleFavorite(song);
    setToast({ message: on ? 'Salva nas suas favoritas (neste aparelho)' : 'Removida das favoritas', nonce: Date.now() });
  };
  // « Nota da semana » : seulement sur la chanson de la semaine (la plus récente).
  const isWeekSong = Boolean(song?.id != null && songs?.[0]?.id === song.id);
  const restoreFocusRef = useRef(openText ? 'DETAIL_LYRICS' : 'DETAIL_CANTAR');

  const onCantar = useCallback(() => {
    trackTv('tv_song_started', { song_id: vm.id, source });
    // Karaokê K1 : l'écran « Antes de cantar » a remplacé la fenêtre de choix du mode.
    if (onOpenLobby) { onOpenLobby(song); return; }
    onStartKaraoke?.(song, null);
  }, [vm.id, source, onStartKaraoke, onOpenLobby, song]);

  const openContext = useCallback(() => {
    trackTv('tv_song_context_opened', { song_id: vm.id });
    restoreFocusRef.current = 'DETAIL_CONTEXT';
    setOverlay('context');
  }, [vm.id]);
  const openLyrics = useCallback(() => {
    trackTv('tv_song_lyrics_opened', { song_id: vm.id });
    restoreFocusRef.current = 'DETAIL_LYRICS';
    setOverlay('lyrics');
  }, [vm.id]);
  const closeOverlay = useCallback(() => {
    setOverlay(null);
    setTimeout(() => { try { SpatialNavigation.setFocus(restoreFocusRef.current); } catch { /* ignore */ } }, 0);
  }, []);

  const startTeaser = useCallback((opener) => {
    trackTv('tv_song_teaser_started', { song_id: vm.id });
    restoreFocusRef.current = opener;
    setBlocked(false);
    setPlaying(true);
  }, [vm.id]);
  const stopTeaser = useCallback(() => {
    setPlaying(false);
    setTimeout(() => { try { SpatialNavigation.setFocus(restoreFocusRef.current); } catch { /* ignore */ } }, 0);
  }, []);

  // ── Lecteur YouTube du teaser (monté seulement pendant la lecture) ─────────
  const { YT, ready, error: apiError } = useYouTubeIframeApi();
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const progressRef = useRef(null);
  const wrapRef = useRef(null); // .tvd-visual-player — reçoit `inert` pendant la lecture
  const focusHolderRef = useRef(null); // puits de focus (jamais l'iframe)
  const [playerReady, setPlayerReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  // L'affiche reste visible jusqu'à ce que la vidéo JOUE (état PLAYING du lecteur).
  const [videoVisible, setVideoVisible] = useState(false);

  // Navigateur seulement : son refusé au démarrage (« Ativar o som »), ou lecture refusée
  // tout court (le lecteur devient touchable). Voir webAutoplay.js.
  const [soundOff, setSoundOff] = useState(false);
  const [touchable, setTouchable] = useState(false);
  const [paused, setPaused] = useState(false);

  // Garde le focus HORS de l'iframe YouTube (sinon D-pad piégé + crash Back sur TV).
  const parkFocus = useCallback(() => {
    try { playerRef.current?.getIframe?.()?.blur?.(); } catch { /* ignore */ }
    try { focusHolderRef.current?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!playing || !ready || !YT || !videoId || !hostRef.current) return undefined;
    let destroyed = false;
    let guard = null;
    const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
    const player = new YT.Player(hostRef.current, {
      videoId,
      host: 'https://www.youtube-nocookie.com',
      playerVars: {
        rel: 0, modestbranding: 1, playsinline: 1, controls: 0, autoplay: 1,
        disablekb: 1, fs: 0, iv_load_policy: 3, ...(origin ? { origin } : {}),
      },
      events: {
        onReady: () => {
          if (destroyed) return;
          setPlayerReady(true);
          try { player.playVideo(); } catch { /* ignore */ }
          if (web) {
            guard = guardWebAutoplay(player, {
              onMuted: () => setSoundOff(true),
              onNeedsTap: () => { setSoundOff(false); setTouchable(true); setPaused(true); setVideoVisible(true); },
            });
          }
          // Rend l'iframe non-focusable et déplace le focus hors d'elle : c'est ce
          // qui empêche le D-pad de rester « coincé dans YouTube » et le Retour
          // matériel de faire planter la WebView (bug TV 2026-07-14).
          try { player.getIframe?.()?.setAttribute('tabindex', '-1'); } catch { /* ignore */ }
          try { wrapRef.current?.setAttribute('inert', ''); } catch { /* ignore */ }
          parkFocus();
        },
        onStateChange: (e) => {
          if (destroyed) return;
          if (e?.data === 1 /* PLAYING */) { guard?.playing(); setVideoVisible(true); }
          if (e?.data === 1 || e?.data === 2) setPaused(e.data === 2);
        },
        onError: (e) => { if (!destroyed && YT_BLOCKED_CODES.has(e?.data)) setBlocked(true); },
      },
    });
    playerRef.current = player;
    try { player.getIframe?.()?.setAttribute('tabindex', '-1'); } catch { /* ignore */ }
    return () => {
      destroyed = true;
      guard?.stop();
      // Sortir le focus de l'iframe AVANT de la détruire (destroy pendant que
      // l'iframe est focalisée = source du crash natif observé au Retour). Le focus
      // final est reposé par stopTeaser (SpatialNavigation.setFocus), pas ici.
      try { player.getIframe?.()?.blur?.(); } catch { /* ignore */ }
      try { player.destroy(); } catch { /* ignore */ }
      playerRef.current = null;
      setPlayerReady(false);
      setVideoVisible(false);
      setSoundOff(false);
      setTouchable(false);
      setPaused(false);
    };
  }, [playing, ready, YT, videoId, parkFocus, web]);

  // Lecteur touchable : `inert` retiré, l'appui atteint le bouton de YouTube.
  useEffect(() => {
    if (touchable) wrapRef.current?.removeAttribute('inert');
  }, [touchable]);

  const togglePause = useCallback(() => {
    const p = playerRef.current;
    try { (p?.getPlayerState?.() === 1 ? p.pauseVideo() : p?.playVideo()); } catch { /* ignore */ }
  }, []);

  // « Ativar o som ». Si le navigateur arrête la vidéo en réponse, le lecteur devient
  // touchable : un appui dessus la relance, avec le son.
  const activateSound = useCallback(() => {
    const p = playerRef.current;
    if (!p) return;
    setSoundOff(false);
    try { p.unMute(); p.setVolume(100); p.playVideo(); } catch { /* ignore */ }
    setTimeout(() => {
      if (playerRef.current !== p) return;
      const state = p.getPlayerState?.();
      if (state !== 1 && state !== 3) setTouchable(true);
    }, 1200);
  }, []);

  useEffect(() => {
    if (!playing || !playerReady) return undefined;
    const id = setInterval(() => {
      const p = playerRef.current;
      if (!p || !progressRef.current) return;
      try {
        const d = p.getDuration?.() || 0;
        const t = p.getCurrentTime?.() || 0;
        // Filet : la vidéo avance sans que l'état PLAYING soit arrivé jusqu'ici.
        if (t > 0.15) setVideoVisible(true);
        progressRef.current.style.width = d > 0 ? `${Math.min(100, (t / d) * 100)}%` : '0%';
      } catch { /* ignore */ }
    }, 250);
    return () => clearInterval(id);
  }, [playing, playerReady]);

  // Lecture automatique refusée (navigateur) : au bout de 6 s sans PLAYING, on montre
  // le lecteur tel quel — comme avant, plutôt qu'une affiche qui attend indéfiniment.
  useEffect(() => {
    if (!playing || !playerReady || videoVisible) return undefined;
    const id = setTimeout(() => setVideoVisible(true), 6000);
    return () => clearTimeout(id);
  }, [playing, playerReady, videoVisible]);

  // Pendant la lecture : nav spatiale en pause + OK/±10s au clavier (comme ailleurs).
  // Escape/Backspace = fermeture (fallback si le Retour matériel n'arrive pas jusqu'à
  // l'intercepteur). Chaque touche re-parque le focus hors de l'iframe (anti-dérive).
  useEffect(() => {
    if (!playing) return undefined;
    SpatialNavigation.pause();
    const CLOSE_KEYS = new Set(['Escape', 'Backspace', 'GoBack', 'BrowserBack']);
    const onKey = (e) => {
      if (CLOSE_KEYS.has(e.key) || e.keyCode === 10009 /* Tizen */ || e.keyCode === 461 /* webOS */) {
        e.preventDefault();
        stopTeaser();
        return;
      }
      const p = playerRef.current;
      if (!p) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'k') {
        e.preventDefault();
        try { (p.getPlayerState?.() === 1 ? p.pauseVideo() : p.playVideo()); } catch { /* ignore */ }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        try { p.seekTo(Math.max(0, (p.getCurrentTime?.() || 0) - 10), true); } catch { /* ignore */ }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        try { p.seekTo((p.getCurrentTime?.() || 0) + 10, true); } catch { /* ignore */ }
      }
      // Après toute touche, garantir que le focus n'a pas glissé dans l'iframe.
      parkFocus();
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); SpatialNavigation.resume(); };
  }, [playing, stopTeaser, parkFocus]);

  // ── Focus initial : CANTAR AGORA si chantable, sinon la 1ʳᵉ action RÉELLEMENT
  // montée (Ver contexto → Prévia → Ver letra), en dernier recours la nav. ──────
  // Bug 2026-07 : on visait « DETAIL_FILA », un bouton RETIRÉ de la rangée d'actions
  // (cf. TvSongActions) → quand une chanson n'a PAS de karaokê, `setFocus` échouait
  // en silence, aucun élément n'était focalisé, et NI « Ver contexto completo » NI
  // « Prévia do clipe » n'étaient atteignables au D-pad (pourtant bien affichés).
  useEffect(() => {
    let target = 'HOME_NAV_INICIO'; // filet de sécurité : toujours focusable
    if (vm.isSingable) target = 'DETAIL_CANTAR';
    else if (hasContext) target = 'DETAIL_CONTEXT';
    else if (hasTeaser) target = 'DETAIL_CLIPE';
    else if (vm.hasFullLyrics) target = 'DETAIL_LYRICS';
    const t = setTimeout(() => { try { SpatialNavigation.setFocus(target); } catch { /* ignore */ } }, 0);
    return () => clearTimeout(t);
  }, [vm.isSingable, vm.hasFullLyrics, hasContext, hasTeaser]);

  // ── Back : teaser → stop ; overlay → close ; sinon → TvApp pop (retour carte) ─
  useEffect(() => {
    if (!backInterceptorRef) return undefined;
    backInterceptorRef.current = () => {
      if (playing) { stopTeaser(); return true; }
      if (overlay) { closeOverlay(); return true; }
      return false;
    };
    return () => { if (backInterceptorRef) backInterceptorRef.current = null; };
  }, [backInterceptorRef, playing, overlay, stopTeaser, closeOverlay]);

  // ── Maquette : contexte en deux lignes, refrain, liens externes ────────────────
  const shortContext = useMemo(() => getShortContext(song), [song]);
  const fullContext = useMemo(() => (song?.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), [song]);
  // Dans le panneau : les paragraphes du texte sont gardés.
  const contextParagraphs = useMemo(() => (song?.description || '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n\n').trim(), [song]);
  const refrain = useMemo(() => getRefrain(song), [song]);
  const hasLyrics = Boolean(resolveLyricsText(song).trim());
  // Quelques chansons ont dans cette colonne un lien d'une autre plateforme : jamais montré.
  const appleMusicUrl = /^https:\/\/music\.apple\.com\//.test(song?.apple_music_url || '') ? song.apple_music_url : null;
  const pageUrl = `${SITE_URL}/musica/${slugOf(song)}/`;
  // Le titre tient dans la colonne de gauche : scène − marges − affiche (380) − écart (64).
  const stageWidth = useTvStageWidth() || TV_STAGE_WIDTH;
  const titleFit = fitTitle(vm.title, stageWidth - 96 * 2 - 380 - 64, { max: 88, boxHeight: 96, minOneLine: 50 });

  // Premier bouton d'action présent — cible de ▲ depuis « Do mesmo tema ».
  const firstActionKey = vm.isSingable ? 'DETAIL_CANTAR' : hasTeaser ? 'DETAIL_CLIPE' : hasLyrics ? 'DETAIL_LYRICS' : hasContext ? 'DETAIL_CONTEXT' : null;

  // « Ver clipe » depuis l'accueil : la fiche s'ouvre et la prévia démarre, une fois.
  const autoPlayedRef = useRef(false);
  useEffect(() => {
    if (!playClip || !hasTeaser || autoPlayedRef.current) return;
    autoPlayedRef.current = true;
    startTeaser('DETAIL_CLIPE');
  }, [playClip, hasTeaser, startTeaser]);

  // Liens externes : sur ordinateur, un nouvel onglet ; sur la box, un QR code à scanner
  // (ouvrir un lien ferait sortir de l'app).
  const [qr, setQr] = useState(null); // { title, url }
  const openExternal = useCallback((title, url, focusKey) => {
    if (!url) return;
    if (web) { window.open(url, '_blank', 'noopener,noreferrer'); return; }
    restoreFocusRef.current = focusKey;
    setQr({ title, url });
    setOverlay('qr');
  }, [web]);
  const share = useCallback(async () => {
    if (!web) { openExternal('Compartilhar a música', pageUrl, 'DETAIL_SHARE'); return; }
    try {
      if (navigator.share) { await navigator.share({ title: `${vm.title} — A Música da Segunda`, url: pageUrl }); return; }
      await navigator.clipboard.writeText(pageUrl);
      setToast({ message: 'Link copiado', nonce: Date.now() });
    } catch { /* partage annulé ou presse-papiers indisponible */ }
  }, [web, openExternal, pageUrl, vm.title]);

  // Vidéo indisponible : la fiche reste telle quelle, avec le message sur l'affiche.
  const clipOpen = playing && !apiError && !blocked;

  return (
    <div className={`bs-screen bs-song ${clipOpen ? 'is-clip-playing' : ''}`}>
      {/* Clip au centre : un clic à côté le ferme (Fechar, Esc et Voltar aussi). */}
      {clipOpen && <div className="bs-song-clip-scrim" onClick={stopTeaser} aria-hidden="true" />}
      {/* Fond : la miniature de l'affiche en 32×18, étirée (aucun filter: blur()). */}
      <BsBackdrop src={getBackdropUrl(song)} className="bs-song-backdrop" />
      <span className="bs-song-veil" aria-hidden="true" />
      {/* Barre de menu : la fiche se quitte aussi par Início, Catálogo, Buscar, Festa. */}
      <TvTopNavigation
        active={source === 'home' ? 'inicio' : 'catalogo'}
        onInicio={onGoHome}
        onCatalogo={onOpenCatalog}
        onFesta={onOpenFesta}
        onOpenSettings={onOpenSettings}
      />

      <div className="bs-scroll bs-song-scroll">
        <div className="bs-song-top">
          <div className="bs-song-main">
            {vm.releaseDate && <p className="bs-song-date">Lançada em {formatLongDate(vm.releaseDate)}</p>}
            <h1 className="bs-song-title" style={{ fontSize: titleFit.fontSize, lineHeight: `${titleFit.lineHeight}px`, WebkitLineClamp: titleFit.lines }}>{vm.title}</h1>
            <p className="bs-song-context">{shortContext}</p>
            <div className="bs-song-context-more">
              {hasContext && (
                <FocusableButton focusKey="DETAIL_CONTEXT" className="bs-link bs-focus" ariaLabel="Ver contexto completo" onPress={openContext}>
                  Ver contexto completo
                </FocusableButton>
              )}
            </div>
            <div className="bs-tags">
              <span className="bs-tag">{vm.difficultyLabel}</span>
              <span className="bs-tag">{vm.recommendedMode}</span>
            </div>
            <FocusRow className="bs-song-actions" focusKey="DETAIL_ACTIONS">
              {vm.isSingable && (
                <FocusableButton focusKey="DETAIL_CANTAR" className="bs-btn bs-btn-primary bs-song-cantar bs-focus" onPress={onCantar}>
                  <Mic size={28} aria-hidden="true" /> Cantar agora
                </FocusableButton>
              )}
              {hasTeaser && (
                <FocusableButton focusKey="DETAIL_CLIPE" className="bs-btn bs-focus" onPress={() => startTeaser('DETAIL_CLIPE')}>
                  <Play size={20} aria-hidden="true" className="bs-icon-fill" /> Ver clipe
                </FocusableButton>
              )}
              {hasLyrics && (
                <FocusableButton focusKey="DETAIL_LYRICS" className="bs-btn bs-focus" onPress={openLyrics}>
                  <AlignLeft size={22} aria-hidden="true" /> {hasContext ? 'Letra e contexto' : 'Letra completa'}
                </FocusableButton>
              )}
            </FocusRow>

            {/* Hauteur fixe : la letra arrive après le résumé, rien ne bouge quand elle arrive. */}
            <div className="bs-refrain">
              {refrain && (
                <>
                  <span className="bs-refrain-label">{refrain.kind === 'refrain' ? 'O refrão' : 'Trecho da letra'}</span>
                  <p className="bs-refrain-text">{refrain.lines.join(' / ')}</p>
                </>
              )}
            </div>
            {isWeekSong && <BsNotaDaSemana song={song} focusKey="DETAIL_NOTA" className="bs-song-nota" />}
          </div>

          <div className="bs-song-side">
            <TvSongVisualPanel
              className="bs-song-visual"
              poster={<BsPoster song={song} className="bs-song-poster" eager />}
              showTeaserStrip={false}
              teaserThumb={teaserThumb}
              durationLabel={durationLabel}
              hasTeaser={hasTeaser}
              playing={playing}
              videoVisible={videoVisible}
              error={Boolean(apiError) || blocked}
              hostRef={hostRef}
              progressRef={progressRef}
              wrapRef={wrapRef}
              focusHolderRef={focusHolderRef}
              onStopTeaser={stopTeaser}
              web={web}
              soundOff={soundOff}
              touchable={touchable}
              paused={paused}
              onActivateSound={activateSound}
              onTogglePause={togglePause}
              onPlayTeaser={() => startTeaser('DETAIL_CLIPE')}
            />
            <FocusRow className={`bs-song-links ${song?.spotify_url && appleMusicUrl && song?.youtube_url ? 'has-three' : ''}`} focusKey="DETAIL_LINKS">
              {song?.spotify_url && (
                <FocusableButton focusKey="DETAIL_SPOTIFY" className="bs-btn bs-btn-small bs-focus" ariaLabel="Ouvir no Spotify" onPress={() => openExternal('Ouvir no Spotify', song.spotify_url, 'DETAIL_SPOTIFY')}>
                  Spotify
                </FocusableButton>
              )}
              {appleMusicUrl && (
                <FocusableButton focusKey="DETAIL_APPLE" className="bs-btn bs-btn-small bs-focus" ariaLabel="Ouvir no Apple Music" onPress={() => openExternal('Ouvir no Apple Music', appleMusicUrl, 'DETAIL_APPLE')}>
                  Apple
                </FocusableButton>
              )}
              {song?.youtube_url && (
                <FocusableButton focusKey="DETAIL_YTMUSIC" className="bs-btn bs-btn-small bs-focus" ariaLabel="Ouvir no YouTube Music" onPress={() => openExternal('Ouvir no YouTube Music', song.youtube_url, 'DETAIL_YTMUSIC')}>
                  YT Music
                </FocusableButton>
              )}
              {/* Favoritar : bouton rond sous l'affiche (la rangée d'actions n'a pas la place). */}
              {canFavorite && (
                <FocusableButton
                  focusKey="DETAIL_FAVORITE"
                  className={`bs-btn bs-btn-small bs-btn-round bs-focus bs-fav-btn ${favorite ? 'is-on' : ''}`}
                  ariaLabel={favorite ? 'Favorita: tirar das favoritas' : 'Favoritar esta música'}
                  ariaPressed={favorite}
                  onPress={onFavorite}
                >
                  <Heart size={22} aria-hidden="true" className={favorite ? 'bs-icon-fill' : ''} />
                </FocusableButton>
              )}
              <FocusableButton focusKey="DETAIL_SHARE" className="bs-btn bs-btn-small bs-btn-round bs-focus" ariaLabel="Compartilhar" onPress={share}>
                <Share2 size={22} aria-hidden="true" />
              </FocusableButton>
            </FocusRow>
          </div>
        </div>

        {related.length > 0 && (
          <section className="bs-related" aria-label="Do mesmo tema">
            <header className="bs-rail-head">
              <h2 className="bs-rail-title bs-related-heading">Do mesmo tema</h2>
              {web && categoryLabel && (
                <a className="bs-link bs-rail-action" href={`/categoria/${song.category}/`}>Mais de {categoryLabel}</a>
              )}
            </header>
            <FocusRow className="bs-related-cards" focusKey="DETAIL_RELATED">
              {related.map((item, index) => (
                <RelatedSong key={item.id} song={item} index={index} web={web} onOpen={onOpenRelated} upFocusKey={firstActionKey} />
              ))}
            </FocusRow>
          </section>
        )}

        {/* Web : la description complète reste dans le DOM (lecteurs d'écran, robots) —
            c'est le texte que « Ver contexto completo » affiche. */}
        {web && fullContext && <p className="bs-visually-hidden">{fullContext}</p>}
      </div>

      <TvToast message={toast.message} nonce={toast.nonce} onDone={() => setToast({ message: '', nonce: 0 })} />

      {overlay === 'context' && (
        <TvContextOverlay title={vm.title} text={fullContext} onClose={closeOverlay} footer={web ? <NewsSourceLink song={song} className="mt-5 !text-[24px]" /> : null} />
      )}
      {overlay === 'lyrics' && (
        <TvFullLyricsOverlay
          title={vm.title}
          lyrics={resolveLyricsText(song)}
          loading={song?.lyrics === undefined}
          context={hasContext ? contextParagraphs : ''}
          contextFooter={web ? <NewsSourceLink song={song} className="mt-5 !text-[24px]" /> : null}
          onClose={closeOverlay}
        />
      )}
      {overlay === 'qr' && qr && (
        <Suspense fallback={null}>
          <BsQrPanel title={qr.title} url={qr.url} onClose={closeOverlay} />
        </Suspense>
      )}
    </div>
  );
}
