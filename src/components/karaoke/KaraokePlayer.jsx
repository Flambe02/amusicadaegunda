import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense, Fragment } from 'react';
import { isPointerMode } from '@/tv/lib/pointerModeState';
import { createPortal } from 'react-dom';
import { audioConstraints, loadMicPrefs } from '@/lib/micPrefs';
import { listenPhoneMic, PHONE_LATENCY_SEC } from '@/lib/phoneMic';
import { voiceMidi } from '@/lib/karaokePitch';
import KaraokeGameHud from './game/KaraokeGameHud';
import KaraokeGameResults from './game/KaraokeGameResults';
import ShareScoreButton from './ShareScoreButton';
import { isTV } from '@/tv/platform';
import { lineOwners, TEAM } from '@/lib/karaokeGame';
import { addRecords, topForSong } from '@/lib/karaokeRecords';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, Play, Pause, Music, Loader2, Settings2, Mic,
  SkipBack, SkipForward, Square, RotateCcw, X,
  SlidersHorizontal, Repeat, Check, Sparkles, BookOpen, PartyPopper,
} from 'lucide-react';
import { useYouTubeIframeApi } from '@/hooks/useYouTubeIframeApi';
import { extractYouTubeId, getYouTubeThumbnailUrl } from '@/lib/utils';
import { resolveSyncVideo } from '@/lib/syncVideoSource';
import { hasDuetTags } from '@/lib/lrc';
import { resolveSongTiming } from '@/lib/timingModel';
import { distributeWords } from '@/lib/wordDistribution';
import { loadKaraokeOptions, saveKaraokeOptions } from '@/lib/karaokeOptions';
import {
  buildLearningMoments, buildLearnIndex, deriveSongSlug, hasLearnContent, loadLearnContent, lookupExpression, lookupFr,
} from '@/lib/learnContent';
import { addEntry as addVocabEntry } from '@/lib/vocabNotebook';
import { LEARN_LEVELS } from '@/lib/learnLevel';
import { trackEvent } from '@/lib/analytics';
import KaraokeWipeLine from '@/components/karaoke/KaraokeWipeLine';
import KaraokeWordLine from '@/components/karaoke/KaraokeWordLine';
import KaraokeMixerSheet from '@/components/karaoke/KaraokeMixerSheet';
import KaraokePitchGuide from '@/components/karaoke/pitch/KaraokePitchGuide';
import PitchStatusPill from '@/components/karaoke/pitch/PitchStatusPill';
import MicrophonePermissionDialog from '@/components/karaoke/pitch/MicrophonePermissionDialog';
import { statusMeta } from '@/components/karaoke/pitch/pitchStatusMeta';
import { usePitchReference } from '@/hooks/usePitchReference';
import { usePitchGuide } from '@/hooks/usePitchGuide';
import TileImage from '@/components/mobile/search/TileImage';
import TvKaraokeLyricsWindow from '@/tv/components/TvKaraokeLyricsWindow';
import TvDuetLyricsView from '@/tv/components/TvDuetLyricsView';
import { formatTvTime } from '@/tv/lib/tvLyricsWindow';
import { SING_THRESHOLD, LOUDNESS_TARGET, gradeFor } from '@/lib/energyGrade';
import { holdTabletViewport } from '@/lib/tabletViewport';
import '@/styles/karaoke.css';

// Panneau d'options TV (D-pad) — lazy → chargé seulement en tvMode, hors bundle mobile.
const KaraokeTvOptions = lazy(() => import('@/tv/KaraokeTvOptions'));
// Caderno de vocabulário (Modo Aprender, bêta) — lazy pour la même raison que ci-dessus :
// KaraokePlayer.jsx est atteint de façon EAGER via l'import statique de Home.jsx (pas
// derrière un lazy() de route), donc tout import statique ici finirait dans le bundle
// principal, chargé sur CHAQUE page (§9 de la spec). lazy() garde son code dans son
// propre chunk, chargé seulement quand un utilisateur ouvre effectivement le carnet.
const VocabNotebookSheet = lazy(() => import('@/components/learn/VocabNotebookSheet'));
// Zone basse « J'apprends » (Modo Aprender simplifié, v2) — même raison de lazy() :
// jamais téléchargée pour les 57 autres chansons ni pour le karaokê brésilien normal
// (learningMode=false partout ailleurs). LearningMomentSheet (micro-carte popup, v1)
// n'est plus câblée dans ce flux principal depuis le passage à cette zone persistante
// — le fichier reste dans le repo, techniquement réutilisable ailleurs, simplement
// plus importé ici (§10 de la mission).
const LearningZone = lazy(() => import('@/components/karaoke/LearningZone'));

const FALLBACK_LINE_DURATION_SEC = 4;
// Couleurs des parties en modo dueto (P1 / P2).
const DUET_COLORS = ['#38bdf8', '#f472b6'];
const YELLOW = '#FDE047';
// Modo Aprender simplifié : emoji des 3 niveaux (sélecteur intro + badge live + écran de fin).
const LEVEL_META = {
  beginner: { emoji: '🟢', label: 'Iniciante' },
  intermediate: { emoji: '🟡', label: 'Intermediário' },
  advanced: { emoji: '🔴', label: 'Avançado' },
};
// SING_THRESHOLD/LOUDNESS_TARGET/gradeFor : voir src/lib/energyGrade.js (formule
// partagée avec le médiateur d'énergie à distance du Modo Festa — la TV n'a pas de
// micro, cf. src/components/festa/FestaEnergyMic.jsx).

// Traduction sans clé API, avec repli. L'endpoint Google (non officiel) est souvent
// bloqué par les bloqueurs de pub / la protection anti-pistage / des limites de débit
// (échec silencieux) → si indisponible, on bascule sur MyMemory (CORS ouvert, gratuit).
async function translateViaGoogle(text, target) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=pt&tl=${target}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('google translate failed');
  const data = await res.json();
  const out = (data?.[0] || []).map((seg) => seg?.[0] || '').join('');
  if (!out) throw new Error('google translate empty');
  return out;
}
async function translateViaMyMemory(text, target) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=pt|${target}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('mymemory failed');
  const data = await res.json();
  const out = data?.responseData?.translatedText;
  if (!out || data?.responseStatus === 403) throw new Error('mymemory empty');
  return out;
}
async function translateText(text, target) {
  try {
    return await translateViaGoogle(text, target);
  } catch {
    return translateViaMyMemory(text, target); // repli fiable (CORS *)
  }
}

/**
 * Lecteur karaoké public — overlay plein écran (TV / mobile / desktop).
 *
 * Props :
 *  - song      : { title, artist, youtube_url, youtube_music_url, lrc_content, cover_image }
 *  - onClose   : () => void
 *  - queueInfo     : { index, total, nextTitle, label? } | null   (modo festa ; `label`
 *                    remplace « Fila i/total » quand la fila interne n'est pas la vraie)
 *  - onNext        : () => void   (passer à la chanson suivante de la fila)
 *  - onEnded       : () => void   (la chanson s'est terminée naturellement)
 *  - handoff       : bool         (afficher « passa o micro » sur l'intro, pour un relais de fila)
 *  - game          : { mode, players:[{name,color}] } | null (grand écran : jeu « cantar no
 *                                  tempo » — piste, scores, résultats ; exige le micro)
 *  - autoStart     : bool         (grand écran, après « Antes de cantar » : démarre dès que le
 *                                  lecteur est prêt, sans l'écran « Começar » — 2026-11-16)
 *  - applauseScore : number|null  (fila por telefone : aplausos reçus pour la chanson QUI VIENT
 *                                  DE FINIR — snapshot pris au moment du relais, affiché sur l'intro)
 *  - tomatoScore   : number|null  (idem, "tomates" — réaction négative/moquerie)
 *  - remoteEnergyLevel : number|null  (0..1, LIVE — la TV n'a pas de micro, un téléphone
 *                                       peut lui envoyer un niveau d'énergie mesuré localement
 *                                       via Realtime broadcast, cf. FestaEnergyMic.jsx)
 *  - remoteEnergyGrade : {score,grade,emoji}|null  (nota finale équivalente, pour la chanson
 *                                                    QUI VIENT DE FINIR, affichée sur l'intro)
 *  - learningMode       : bool   Modo Aprender simplifié (« chanson + karaokê + 3
 *                                découvertes »), activé UNIQUEMENT par l'écran
 *                                `/apprendre/:slug` — jamais par défaut, jamais en
 *                                tvMode. Force la traduction (`translationLanguage`)
 *                                SANS écrire dans les préférences globales du
 *                                karaokê (`karaoke-opts-v1`), change ce que fait la
 *                                pastille d'expression (ouvre une micro-carte plutôt
 *                                que de collecter silencieusement) et remplace l'écran
 *                                de fin par un résumé « Boa! » à la place de la nota
 *                                d'énergie / de la fermeture silencieuse. Tout le reste
 *                                du lecteur (play/pause/seek/mixer/dueto/pitch/etc.)
 *                                est strictement inchangé.
 *  - translationLanguage : string|null  langue forcée en `learningMode` (ex. 'fr').
 *  - learningLevel        : 'beginner'|'intermediate'|'advanced'  quel jeu de
 *                            `learning_moments` proposer (cf. `buildLearningMoments`
 *                            dans learnContent.js) — pas un cursus, juste un filtre de
 *                            contenu. Changeable seulement sur l'écran d'intro (avant
 *                            « Começar ») ; affiché en lecture seule pendant le chant.
 *  - mobileShell : bool  écran de lecture de l'onglet Karaokê mobile (< 768 px, passé
 *                  UNIQUEMENT par la copie mobile de /karaoke, « O Palco » ; sans effet
 *                  en tvMode et en learningMode). Restyle de l'étape 7, dans l'esprit
 *                  d'O Palco : la barre du bas reste visible (le calque s'arrête
 *                  au-dessus, `--app-nav-h`), miniature du Short, fond sombre, un seul
 *                  jaune (Começar, puis pause) ; lignes chantées à 30 %, suivante à
 *                  72 % ; barre de contrôle = ligne précédente, pause, Aprender
 *                  (seulement avec fiche). Desktop et TV : strictement inchangés.
 *  - onLearningLevelChange : (level) => void  remonté par l'écran d'intro quand
 *                            l'utilisateur change de niveau — la persistance
 *                            (`localStorage`, `learnLevel.js`) est de la responsabilité
 *                            de l'appelant, KaraokePlayer reste un composant contrôlé.
 *
 * Continuité : le texte ne disparaît JAMAIS. La ligne « affichée » est toujours la
 * dernière ligne démarrée ; le balayage se complète (100%) à la fin captée et la ligne
 * reste visible jusqu'à la suivante.
 */
export default function KaraokePlayer({
  song, onClose, queueInfo = null, onNext, onEnded, handoff = false, autoStart = false, game = null, tvMode = false, backInterceptorRef = null,
  applauseScore = null, tomatoScore = null, remoteEnergyLevel = null, remoteEnergyGrade = null,
  initialSessionOptions = null, learningMode = false, translationLanguage = null,
  learningLevel = 'beginner', onLearningLevelChange = null, mobileShell = false,
}) {
  const { YT, ready: apiReady, error: apiError } = useYouTubeIframeApi();

  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const pollRef = useRef(null);
  const syncRef = useRef({ t: 0, wall: 0, playing: false, rate: 1 });
  const displayIdxRef = useRef(-1);
  const wipeApiRef = useRef(null);
  const wordApiRef = useRef(null); // ref alternative quand la ligne active a un timing par mot (Stage 2)
  // onEnded via ref : ne doit PAS entrer dans les deps du player (sinon recréation à chaque render).
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  // Modo Aprender simplifié : mêmes raisons que onEndedRef ci-dessus — lus dans
  // l'effet de fin naturelle de la chanson (deps figées à [apiReady, YT, videoId, tvMode]).
  const learningModeRef = useRef(learningMode);
  learningModeRef.current = learningMode;
  const learningLevelRef = useRef(learningLevel);
  learningLevelRef.current = learningLevel;

  const [playerReady, setPlayerReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [displayIdx, setDisplayIdx] = useState(-1);
  const [phase, setPhase] = useState('intro'); // 'intro' | 'live'
  const [countdown, setCountdown] = useState(null);
  // Écran de fin simplifié du Modo Aprender (« Boa! ») — remplace la nota d'énergie
  // et la fermeture silencieuse UNIQUEMENT quand learningMode est actif.
  const [showLearningEnd, setShowLearningEnd] = useState(false);

  // Override de session (ex. Dueto choisi depuis la landing karaokê TV) : fusionné
  // aux préférences sauvegardées UNE SEULE FOIS au montage, sans jamais écraser la
  // préférence globale de l'utilisateur — seul un changement EXPLICITE via le panneau
  // d'options (après ce 1er rendu) déclenche une vraie sauvegarde. Aucun caller
  // existant (mobile/desktop/TV solo) ne passe cette prop → comportement inchangé.
  const [opts, setOpts] = useState(() => (
    initialSessionOptions ? { ...loadKaraokeOptions(), ...initialSessionOptions } : loadKaraokeOptions()
  ));
  const [showOpts, setShowOpts] = useState(false);
  const showOptsRef = useRef(showOpts); showOptsRef.current = showOpts;
  // Modo Aprender (bêta) : caderno de vocabulário, indépendant du mixer.
  const [showNotebook, setShowNotebook] = useState(false);
  const skipNextSaveRef = useRef(Boolean(initialSessionOptions));
  // Tablette : tourner l'écran pendant la chanson ne change pas d'interface.
  useEffect(() => holdTabletViewport(), []);
  useEffect(() => {
    if (skipNextSaveRef.current) { skipNextSaveRef.current = false; return; }
    saveKaraokeOptions(opts);
  }, [opts]);

  // ── Couche de contrôle TV (LOT A) : commandes révélées sur interaction, masquage
  // auto après ~3,5 s en lecture, visibles indéfiniment en pause ──
  const [controlsVisible, setControlsVisible] = useState(false);
  const hideControlsTimerRef = useRef(null);
  const lastOkPressRef = useRef(0);
  const restartLockRef = useRef(false);
  const restartTimeoutRef = useRef(null);
  const revealControls = useCallback(() => {
    setControlsVisible(true);
  }, []);
  useEffect(() => () => {
    if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
    if (restartTimeoutRef.current) clearTimeout(restartTimeoutRef.current);
  }, []);

  // Refs miroir pour lire opts/queue à jour DANS l'effet de création du player
  // (dont les deps sont volontairement figées → sinon recréation du player).
  const optsRef = useRef(opts); optsRef.current = opts;
  const queueInfoRef = useRef(queueInfo); queueInfoRef.current = queueInfo;
  const finishAndScoreRef = useRef(null);

  // Langue de traduction EFFECTIVEMENT affichée. En `learningMode`, la traduction
  // est forcée (`translationLanguage`) SANS jamais passer par `setOpts` : `opts` est
  // persisté globalement (`saveKaraokeOptions`, clé partagée par TOUT le karaokê,
  // TV comprise) — y écrire depuis l'univers Aprender ferait fuiter le français vers
  // le karaokê brésilien normal au lancement suivant. `opts.translate` reste donc
  // fidèle à la préférence de l'utilisateur en dehors du Modo Aprender.
  const effectiveTranslate = (learningMode && !tvMode) ? (translationLanguage || 'fr') : opts.translate;

  // Compensação de exibição das letras (Ajuste das letras) — em segundos. Aplicada
  // SÓ no render (tempo efetivo = tempo da mídia + offset) ; nunca modifica os dados
  // de sincronização guardados (§15). Via ref para leitura no poll/rAF sem recriar.
  const offsetSecRef = useRef((opts.lyricsOffsetMs || 0) / 1000);
  offsetSecRef.current = (opts.lyricsOffsetMs || 0) / 1000;

  // Confirmação « Finalizar » (evita toque acidental) — só móvel/web.
  const [confirmFinish, setConfirmFinish] = useState(false);

  // Medidor de energia → note finale : stats accumulées pendant le chant.
  const energyStatsRef = useRef({ active: 0, sung: 0, sum: 0, count: 0 });
  const [scoreResult, setScoreResult] = useState(null); // { score, grade, emoji } | null
  // Sonde micro TV (Modo Festa / karaokê TV) : certaines Android TV / soundbars /
  // micros USB exposent une entrée audio, la plupart non. Quand le toggle « Medidor
  // de energia » est activé sur TV, on TENTE getUserMedia ; si ça échoue, on le
  // désactive et on l'affiche clairement (avant, ça se désactivait en silence →
  // « ne fonctionne pas »). Le micro du celular reste le chemin fiable en Festa.
  const [energyMicUnavailable, setEnergyMicUnavailable] = useState(false);

  // Traduction (bandeau bas) : texte courant + cache par (langue|texte).
  const [translation, setTranslation] = useState('');
  // 'learn' = fiche curatée Modo Aprender (bêta) | 'api' = traduction à la volée.
  // Distingue visuellement les deux (§6.3 : la fiche est prioritaire ligne par ligne).
  const [translationSource, setTranslationSource] = useState(null);
  const transCacheRef = useRef(new Map());
  const [collectedIds, setCollectedIds] = useState(() => new Set());
  const [collectAck, setCollectAck] = useState(false);

  // ── Guia de tom · Beta (só móvel/web ; nunca em TV) ──
  // Melodia de referência opcional (pitch-map) + orquestrador do microfone.
  const pitchRef = usePitchReference(song);
  const pitchAvailable = !tvMode && pitchRef.available;
  const getMediaTimeMs = useCallback(
    () => (playerRef.current?.getCurrentTime?.() || 0) * 1000,
    [],
  );
  const pitch = usePitchGuide({
    enabled: !tvMode && opts.pitchGuide,
    notes: pitchAvailable ? pitchRef.notes : null,
    getMediaTimeMs,
    isPlaying,
  });
  const [micDialog, setMicDialog] = useState(null); // null | 'privacy' | 'error'
  const [micBusy, setMicBusy] = useState(false);

  // Pede a ativação do microfone (gesto explícito). Mostra a explicação de
  // privacidade na 1ª vez (§13/§33), depois ativa diretamente.
  const pitchActivate = pitch.activate;
  const pitchDeactivate = pitch.deactivate;
  const requestPitchActivation = useCallback(async () => {
    setMicBusy(true);
    setOpts((o) => (o.pitchGuideSeen ? o : { ...o, pitchGuideSeen: true }));
    const ok = await pitchActivate();
    setMicBusy(false);
    setMicDialog(ok ? null : 'error');
  }, [pitchActivate]);

  const promptPitchActivation = useCallback(() => {
    if (opts.pitchGuideSeen) requestPitchActivation();
    else setMicDialog('privacy');
  }, [opts.pitchGuideSeen, requestPitchActivation]);

  // Toggle vindo do mixer : liga/desliga a preferência e arranca/para o micro.
  const handleTogglePitchGuide = useCallback((next) => {
    if (next) {
      setOpts((o) => ({ ...o, pitchGuide: true }));
      setShowOpts(false); // fecha o mixer para mostrar o diálogo por cima do leitor
      promptPitchActivation();
    } else {
      setOpts((o) => ({ ...o, pitchGuide: false }));
      pitchDeactivate();
      setMicDialog(null);
    }
  }, [promptPitchActivation, pitchDeactivate]);

  // Liberta o microfone quando saímos do modo « live » ou ao mostrar a nota final
  // (§32: sem uso do micro em segundo plano / fora do karaokê ativo).
  useEffect(() => {
    if ((phase !== 'live' || scoreResult) && pitch.active) pitchDeactivate();
  }, [phase, scoreResult, pitch.active, pitchDeactivate]);

  // Horloge = la chanson COMPLÈTE (même règle que l'éditeur : resolveSyncVideo écarte le
  // Short et lit les playlists YouTube Music). Le Short ne sert qu'en tout dernier
  // recours : sinon un `youtube_url` en playlist faisait jouer le Short avec des
  // timings calés sur la chanson complète (2026-11-15).
  const videoId = useMemo(
    () => resolveSyncVideo(song).videoId || extractYouTubeId(song?.youtube_music_url),
    [song?.youtube_url, song?.youtube_music_url]
  );
  // Timing : préfère timing_data structuré (ligne+mot) quand valide, sinon lrc_content
  // — comportement historique inchangé pour toute chanson sans timing structuré.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- volontairement scopé à lrc_content/timing_data (comme videoId ci-dessus)
  const { lines: baseLines, timingSource } = useMemo(() => resolveSongTiming(song), [song?.lrc_content, song?.timing_data]);
  // Boule « clássica » (mobile/desktop uniquement) : les lignes SANS timing par mot
  // reçoivent une distribution déterministe des mots (wordDistribution) pour que la
  // boule puisse rebondir de mot en mot comme dans le studio admin. Les temps de
  // ligne (time/endTime) sont INCHANGÉS ; la TV garde les lignes d'origine.
  const lines = useMemo(() => {
    if (tvMode) return baseLines;
    return baseLines.map((l, i) => {
      if (l.time == null || (Array.isArray(l.words) && l.words.length > 0)) return l;
      const text = (l.text || '').trim();
      if (!text) return l;
      const end = l.endTime ?? baseLines[i + 1]?.time ?? l.time + FALLBACK_LINE_DURATION_SEC;
      if (!(end > l.time)) return l;
      const words = distributeWords(text, l.time, end);
      return words.length > 0 ? { ...l, words } : l;
    });
  }, [baseLines, tvMode]);
  const artwork = song?.cover_image
    || getYouTubeThumbnailUrl(song?.youtube_url || song?.youtube_music_url, 'hqdefault');
  // Écran de lecture de l'onglet Karaokê mobile (étape 7) — voir la prop `mobileShell`.
  const mShell = mobileShell && !tvMode && !learningMode;

  // ── Modo Aprender · fiche de traduction curatée (bêta, 2 chansons) ──
  // Le slug est DÉRIVÉ DU TITRE (pas `song.slug`) : voir `deriveSongSlug` dans
  // learnContent.js — reproduit l'algorithme du build, indépendant de l'état de la
  // colonne `slug` en base. Import dynamique : aucune des 57 autres chansons ne
  // télécharge de fiche (§9 de la spec).
  const learnSlug = useMemo(() => deriveSongSlug(song), [song]);
  // Miroir ref pour l'effet de fin naturelle de la chanson (deps figées, cf. learningModeRef).
  const learnSlugRef = useRef(learnSlug);
  learnSlugRef.current = learnSlug;
  const [learnEntry, setLearnEntry] = useState(null);
  // Slug pour lequel `learnEntry` est à jour (fiche chargée, OU confirmée absente).
  // Comparé à `learnSlug` à CHAQUE RENDU (pas via un `useState` séparé qui pourrait
  // rester périmé un rendu de trop) : ça garantit que le statut « en cours de
  // résolution » est vrai dès le tout premier rendu qui suit un changement de
  // chanson, avant même que l'effet ci-dessous n'ait eu la chance de s'exécuter.
  const [learnEntrySlug, setLearnEntrySlug] = useState(null);
  // Tant que le statut n'est pas 'ready', les deux effets de traduction plus bas
  // n'appellent PAS l'API : sans cette garde, l'import dynamique de la fiche est plus
  // lent qu'une boucle de préchargement qui tourne déjà — elle aurait le temps
  // d'appeler l'API sur des dizaines de lignes avant que la fiche arrive et ne prenne
  // le relais (constaté en test : ~60 appels réseau gaspillés au montage sur une
  // chanson pourtant 100% couverte). Une chanson sans fiche (`hasLearnContent` faux,
  // synchrone) est 'ready' dès le premier rendu — aucun délai pour les 57 autres.
  const learnStatus = learnEntrySlug === learnSlug ? 'ready' : (hasLearnContent(learnSlug) ? 'loading' : 'ready');
  useEffect(() => {
    let cancelled = false;
    if (!hasLearnContent(learnSlug)) { setLearnEntry(null); setLearnEntrySlug(learnSlug); return undefined; }
    loadLearnContent(learnSlug).then((data) => {
      if (cancelled) return;
      setLearnEntry(data);
      setLearnEntrySlug(learnSlug);
    });
    return () => { cancelled = true; };
  }, [learnSlug]);
  // null si pas de fiche, fiche illisible, désalignée des paroles actuelles
  // (resynchronisation depuis sa rédaction), OU pas encore résolue — fail-closed,
  // jamais de traduction décalée ni d'expression affichée pendant un changement de
  // chanson en cours de résolution.
  const learnIndex = useMemo(
    () => (learnStatus === 'ready' ? buildLearnIndex(learnEntry, baseLines) : null),
    [learnStatus, learnEntry, baseLines],
  );

  // Couleur d'une ligne selon le mode (dueto → part color, sinon jaune).
  // Jeu grand écran : chaque ligne prend la couleur de la personne qui doit la chanter
  // (plus de bandeau « Agora: … », demande du 2026-11-16).
  const gameLineOwners = useMemo(
    () => (tvMode && game?.players?.length && opts.energy ? lineOwners(lines, game.mode, game.players.length) : null),
    [tvMode, game, opts.energy, lines],
  );
  const lineColor = useCallback((i) => {
    if (gameLineOwners) {
      const owner = gameLineOwners[i];
      return owner == null || owner === TEAM ? YELLOW : (game.players[owner]?.color || YELLOW);
    }
    return opts.dueto ? DUET_COLORS[i % 2] : YELLOW;
  }, [opts.dueto, gameLineOwners, game]);

  // Duet View (LOT B) : disponible seulement si la chanson a des tags {A}/{B} réels
  // — que ce soit via le LRC historique ou via `singer` dans le timing structuré.
  // Toggle discret sur l'écran de lancement (tvMode) — non activé par défaut, ne
  // touche PAS la préférence globale « Modo dueto (P1/P2) » du panneau d'options
  // (qui reste le comportement historique en alternance par index pour les
  // chansons SANS tags).
  const duetTaggedAvailable = useMemo(
    () => tvMode && (timingSource === 'structured' ? lines.some((l) => l.singer === 'A' || l.singer === 'B') : hasDuetTags(song?.lrc_content)),
    [tvMode, timingSource, lines, song?.lrc_content],
  );
  const [duetToggleOn, setDuetToggleOn] = useState(false);

  // ── Scroll lock ──
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  // ── Wake lock ──
  useEffect(() => {
    let lock = null;
    const acquire = async () => { try { lock = await navigator.wakeLock?.request?.('screen'); } catch { /* ignore */ } };
    acquire();
    const onVis = () => { if (document.visibilityState === 'visible') acquire(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); try { lock?.release?.(); } catch { /* ignore */ } };
  }, []);

  // ── Player ──
  useEffect(() => {
    if (!apiReady || !YT || !videoId || !hostRef.current) return undefined;
    let destroyed = false;
    const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
    const player = new YT.Player(hostRef.current, {
      videoId,
      host: 'https://www.youtube-nocookie.com',
      playerVars: { rel: 0, modestbranding: 1, playsinline: 1, controls: 1, ...(origin ? { origin } : {}) },
      events: {
        onReady: () => { if (!destroyed) setPlayerReady(true); },
        onStateChange: (e) => {
          if (destroyed) return;
          if (e.data === 1) setIsPlaying(true);
          else if (e.data === 2) setIsPlaying(false);
          else if (e.data === 0) {
            setIsPlaying(false);
            // Panneau Opções ouvert au moment de la fin naturelle : le fermer avant
            // d'afficher l'écran de fin, jamais les deux superposés.
            if (showOptsRef.current) setShowOpts(false);
            // Modo Aprender simplifié : écran de fin dédié (« Boa! »), prioritaire sur
            // la nota d'énergie et sur la fermeture silencieuse — jamais en tvMode
            // (learningModeRef ne peut de toute façon pas être vrai là, cf. prop).
            if (learningModeRef.current) {
              setShowLearningEnd(true);
              trackEvent('learning_song_completed', { song_slug: learnSlugRef.current, level: learningLevelRef.current });
            } else if (gameOnRef.current && gameScorerRef.current) finishGameRef.current?.();
            else if (optsRef.current.energy && !queueInfoRef.current && !tvMode) finishAndScoreRef.current?.();
            else onEndedRef.current?.();
          }
        },
      },
    });
    playerRef.current = player;
    return () => {
      destroyed = true;
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      try { player.destroy(); } catch { /* ignore */ }
      playerRef.current = null;
    };
  }, [apiReady, YT, videoId, tvMode]);

  useEffect(() => {
    if (!playerReady) return;
    try { playerRef.current?.setPlaybackRate?.(opts.rate); } catch { /* ignore */ }
  }, [playerReady, opts.rate]);

  // Volume da música (« Música » no mixer) — único áudio disponível (YouTube).
  useEffect(() => {
    if (!playerReady) return;
    try { playerRef.current?.setVolume?.(Math.max(0, Math.min(100, opts.musicVolume ?? 100))); } catch { /* ignore */ }
  }, [playerReady, opts.musicVolume]);

  // Auto-masquage des commandes révélées : ~3,5 s en lecture, indéfini en pause.
  useEffect(() => {
    if (!tvMode || !controlsVisible) return undefined;
    if (hideControlsTimerRef.current) { clearTimeout(hideControlsTimerRef.current); hideControlsTimerRef.current = null; }
    if (isPlaying) {
      hideControlsTimerRef.current = setTimeout(() => setControlsVisible(false), 3500);
    }
    return () => { if (hideControlsTimerRef.current) { clearTimeout(hideControlsTimerRef.current); hideControlsTimerRef.current = null; } };
  }, [tvMode, isPlaying, controlsVisible]);

  // ── Poll : temps + ligne affichée (continuité) ──
  useEffect(() => {
    if (!playerReady) return undefined;
    pollRef.current = setInterval(() => {
      const p = playerRef.current;
      if (!p || typeof p.getCurrentTime !== 'function') return;
      // Tempo efetivo das letras = tempo da mídia + offset (Ajuste das letras).
      const t = p.getCurrentTime() + offsetSecRef.current;
      syncRef.current = { t, wall: performance.now(), playing: p.getPlayerState?.() === 1, rate: p.getPlaybackRate?.() ?? 1 };

      // Ligne AFFICHÉE = dernière ligne démarrée (jamais -1 une fois commencé → continuité).
      let di = -1;
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].time != null && lines[i].time <= t) di = i; else break;
      }
      displayIdxRef.current = di;
      setDisplayIdx((prev) => (prev === di ? prev : di));
    }, 120);
    return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
  }, [playerReady, lines]);

  // ── Balayage (rAF, sans re-render) ──
  // Priorité mot > frase pour la ligne active (Stage 2) : si `line.words` existe et est
  // valide, on pilote le rendu mot-par-mot (wordApiRef) ; sinon le wipe de ligne classique
  // (wipeApiRef) — comportement 100% inchangé pour toute chanson sans timing par mot.
  useEffect(() => {
    if (!playerReady) return undefined;
    let raf;
    const tick = () => {
      const s = syncRef.current;
      const t = s.playing ? s.t + ((performance.now() - s.wall) / 1000) * s.rate : s.t;
      const idx = displayIdxRef.current;
      const line = idx >= 0 ? lines[idx] : null;
      if (line) {
        const words = Array.isArray(line.words) && line.words.length > 0 ? line.words : null;
        if (words) {
          let wi = -1;
          for (let k = 0; k < words.length; k += 1) { if (words[k].start <= t) wi = k; else break; }
          if (wi === -1) wi = 0;
          const w = words[wi];
          const wEnd = Number.isFinite(w.end) ? w.end : (words[wi + 1]?.start ?? line.endTime ?? w.start + FALLBACK_LINE_DURATION_SEC);
          const wDur = Math.max(0.05, wEnd - w.start);
          // 3e arg (durée en s) : utilisé par la boule « clássica » pour amortir les
          // sauts très courts (arcAmplitude) — ignoré par le mode historique/TV.
          wordApiRef.current?.setActive(wi, (t - w.start) / wDur, wDur);
        } else {
          const end = line.endTime ?? lines[idx + 1]?.time ?? line.time + FALLBACK_LINE_DURATION_SEC;
          const dur = Math.max(0.2, end - line.time);
          wipeApiRef.current?.setProgress((t - line.time) / dur); // clamp 0..1 → reste 100% dans le gap
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playerReady, lines]);

  // Le toggle repart « disponible » à chaque changement d'état (ré-essai propre) —
  // sinon la note « micro indisponível » resterait collée après une désactivation.
  useEffect(() => { if (!opts.energy) setEnergyMicUnavailable(false); }, [opts.energy]);

  // ── Energy meter (micro) ──
  const energyBarRef = useRef(null);
  // ── Jeu grand écran : niveau du micro partagé avec la piste (KaraokeGameHud). ──
  const voiceRmsRef = useRef(0);
  // Hauteur de la voix (MIDI ou null) pour la piste des notes (K5) — mesurée seulement
  // quand la chanson a une melodia (YIN coûte cher sur une TV).
  const voicePitchRef = useRef(null);
  const gamePitchNotes = tvMode && game && pitchRef.available ? pitchRef.notes : null;
  const wantPitchRef = useRef(false);
  wantPitchRef.current = Boolean(gamePitchNotes);
  const gameScorerRef = useRef(null);
  const [gameRound, setGameRound] = useState(0);
  const [gameResults, setGameResults] = useState(null);
  const gameOn = Boolean(tvMode && game && game.players?.length && opts.energy);
  const gameOnRef = useRef(gameOn);
  gameOnRef.current = gameOn;
  const getLyricsTime = useCallback(() => {
    const s = syncRef.current;
    return s.playing ? s.t + ((performance.now() - s.wall) / 1000) * s.rate : s.t;
  }, []);
  // Celular como microfone (K3) : les niveaux arrivent par le réseau, avec un retard
  // compensé dans le score.
  const phoneMicCode = tvMode && opts.energy ? (loadMicPrefs()?.source === 'phone' ? loadMicPrefs().code : null) : null;
  useEffect(() => {
    if (!opts.energy || phase !== 'live') return undefined;
    if (phoneMicCode) {
      setEnergyMicUnavailable(false);
      const stopListening = listenPhoneMic(phoneMicCode, voiceRmsRef, { pitchRef: voicePitchRef });
      let barRaf;
      const bar = () => {
        if (energyBarRef.current) energyBarRef.current.style.height = `${Math.min(100, voiceRmsRef.current * 260)}%`;
        barRaf = requestAnimationFrame(bar);
      };
      barRaf = requestAnimationFrame(bar);
      return () => { cancelAnimationFrame(barRaf); stopListening(); voiceRmsRef.current = 0; };
    }
    let raf; let ctx; let stream; let stopped = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('getUserMedia indisponível');
        // Grand écran : le micro choisi dans « Configurar microfone » (K1) ; sinon, comme avant.
        const micPrefs = loadMicPrefs();
        stream = await navigator.mediaDevices.getUserMedia({ audio: micPrefs?.source === 'device' ? audioConstraints(micPrefs) : true });
        setEnergyMicUnavailable(false); // sonde réussie (micro TV présent)
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        // Créé après un `await` : Chrome peut le laisser suspendu → jauge et note figées.
        if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        // Grand écran : fenêtre assez longue pour la hauteur des voix graves (K5).
        analyser.fftSize = tvMode ? 2048 : 512;
        src.connect(analyser);
        let lastPitchAt = 0;
        const buf = new Uint8Array(analyser.fftSize);
        // Mesure fine en flottant quand elle existe : en 8 bits, une voix posée sur un
        // micro sans gain automatique tombe dans l'arrondi.
        const fbuf = typeof analyser.getFloatTimeDomainData === 'function' ? new Float32Array(analyser.fftSize) : null;
        const loop = () => {
          if (stopped) return;
          let sum = 0;
          if (fbuf) {
            analyser.getFloatTimeDomainData(fbuf);
            for (let i = 0; i < fbuf.length; i += 1) sum += fbuf[i] * fbuf[i];
          } else {
            analyser.getByteTimeDomainData(buf);
            for (let i = 0; i < buf.length; i += 1) { const v = (buf[i] - 128) / 128; sum += v * v; }
          }
          const rms = Math.sqrt(sum / buf.length); // 0..~1
          const pct = Math.min(100, rms * 260);
          voiceRmsRef.current = rms;
          if (fbuf && wantPitchRef.current) {
            const now = performance.now();
            if (now - lastPitchAt >= 45) { lastPitchAt = now; voicePitchRef.current = voiceMidi(fbuf, ctx.sampleRate); }
          }
          if (energyBarRef.current) energyBarRef.current.style.height = `${pct}%`;
          // Stats pour la note finale : seulement en lecture. « active » = une ligne est
          // en cours (on est censé chanter) ; « sung » = le micro dépasse le seuil.
          if (syncRef.current.playing) {
            const st = energyStatsRef.current;
            st.sum += rms; st.count += 1;
            if (displayIdxRef.current >= 0) {
              st.active += 1;
              if (rms > SING_THRESHOLD) st.sung += 1;
            }
          }
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch {
        // Permission refusée OU aucune entrée audio (cas fréquent sur TV) → on
        // désactive le toggle et, en tvMode, on le signale (note dans le panneau).
        setOpts((o) => ({ ...o, energy: false }));
        if (tvMode) setEnergyMicUnavailable(true);
      }
    })();
    return () => {
      stopped = true;
      voiceRmsRef.current = 0;
      voicePitchRef.current = null;
      if (raf) cancelAnimationFrame(raf);
      try { stream?.getTracks().forEach((tr) => tr.stop()); } catch { /* ignore */ }
      try { ctx?.close(); } catch { /* ignore */ }
    };
  }, [opts.energy, phase, tvMode, phoneMicCode]);

  // ── Barre de progression + temps (mise à jour légère, mutation directe, sans re-render) ──
  // Mêmes refs pour TV et mobile : une seule des deux séries de nœuds est montée à la
  // fois (branche tvMode vs non-tvMode), l'autre reste null → mise à jour no-op.
  const tvProgressRef = useRef(null);
  const tvTimeCurrentRef = useRef(null);
  const tvTimeTotalRef = useRef(null);
  const mProgressRef = useRef(null);
  const mTrackRef = useRef(null); // curseur (role slider) : valeur lue par les lecteurs d'écran
  const mTimeCurRef = useRef(null);
  const mTimeTotalRef = useRef(null);
  const durationRef = useRef(0); // durée réelle (média) — pour le seek de la barre mobile
  useEffect(() => {
    if (!playerReady) return undefined;
    const id = setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const d = p.getDuration?.() || 0;
        const t = p.getCurrentTime?.() || 0;
        durationRef.current = d;
        const pct = d > 0 ? `${Math.min(100, (t / d) * 100)}%` : '0%';
        if (tvProgressRef.current) tvProgressRef.current.style.width = pct;
        if (tvTimeCurrentRef.current) tvTimeCurrentRef.current.textContent = formatTvTime(t);
        if (tvTimeTotalRef.current) tvTimeTotalRef.current.textContent = d > 0 ? formatTvTime(d) : '--:--';
        if (mProgressRef.current) mProgressRef.current.style.width = pct;
        if (mTimeCurRef.current) mTimeCurRef.current.textContent = formatTvTime(t);
        if (mTimeTotalRef.current) mTimeTotalRef.current.textContent = d > 0 ? formatTvTime(d) : '--:--';
        if (mTrackRef.current) {
          mTrackRef.current.setAttribute('aria-valuenow', String(d > 0 ? Math.round(Math.min(100, (t / d) * 100)) : 0));
          mTrackRef.current.setAttribute('aria-valuetext', `${formatTvTime(t)} de ${d > 0 ? formatTvTime(d) : '--:--'}`);
        }
      } catch { /* ignore */ }
    }, 250);
    return () => clearInterval(id);
  }, [playerReady]);

  // ── Contrôles ──
  const seekTo = useCallback((t) => {
    try { playerRef.current?.seekTo?.(Math.max(0, t), true); } catch { /* ignore */ }
  }, []);
  // Avance/recul relatif (±secondes) — utilisé par le D-pad en mode TV.
  const seekBy = useCallback((delta) => {
    const p = playerRef.current;
    const cur = (typeof p?.getCurrentTime === 'function' ? p.getCurrentTime() : syncRef.current.t) || 0;
    seekTo(cur + delta);
  }, [seekTo]);
  const togglePlay = useCallback(() => {
    const p = playerRef.current;
    if (!p) return;
    if (isPlaying) p.pauseVideo(); else p.playVideo();
  }, [isPlaying]);

  // Seek vers le TEMPS D'UNE LIGNE (domaine paroles) → converti en temps média en
  // retirant l'offset d'affichage, pour que la ligne visée redevienne active après
  // application de l'offset. `pre` = petit recul additionnel (ex. Repetir : 0.4s).
  const seekToLine = useCallback((lineTime, pre = 0) => {
    seekTo(lineTime - offsetSecRef.current - pre);
  }, [seekTo]);

  // Seek par fraction 0..1 de la durée (barre de progression mobile).
  const seekToFraction = useCallback((frac) => {
    const d = durationRef.current || playerRef.current?.getDuration?.() || 0;
    if (d > 0) seekTo(Math.max(0, Math.min(1, frac)) * d);
  }, [seekTo]);

  const handleStart = useCallback(() => {
    // Le toggle Dueto (écran de lancement) tranche pour CETTE chanson uniquement,
    // sans écraser la préférence globale « Modo dueto (P1/P2) » du panneau d'options.
    if (duetTaggedAvailable) {
      skipNextSaveRef.current = true;
      setOpts((o) => ({ ...o, dueto: duetToggleOn }));
    }
    energyStatsRef.current = { active: 0, sung: 0, sum: 0, count: 0 }; // repart à zéro
    setScoreResult(null);
    if (learningMode) {
      setLastLearningMoment(null);
      setLearningResetTick((t) => t + 1);
      trackEvent('learning_song_started', { song_slug: learnSlug, level: learningLevel });
    }
    try { playerRef.current?.playVideo?.(); } catch { /* ignore */ }
    setPhase('live');
    setCountdown(3);
  }, [duetTaggedAvailable, duetToggleOn, learningMode, learnSlug, learningLevel]);

  // « Cantar » de l'écran « Antes de cantar » vaut le geste de lancement : on démarre
  // dès que le lecteur est prêt. Si le navigateur refuse la lecture automatique avec le
  // son (la vidéo ne part pas), on revient à l'écran « Começar » au lieu d'un écran figé.
  const autoStartedRef = useRef(false);
  const handleStartRef = useRef(handleStart);
  handleStartRef.current = handleStart;
  useEffect(() => {
    if (!autoStart || !playerReady || autoStartedRef.current) return undefined;
    autoStartedRef.current = true;
    handleStartRef.current();
    const check = setTimeout(() => {
      const state = playerRef.current?.getPlayerState?.();
      if (state !== 1 && state !== 3) { setCountdown(null); setPhase('intro'); }
    }, 3500);
    return () => clearTimeout(check);
  }, [autoStart, playerReady]);

  // Calcule et affiche la note d'énergie. coverage = part du temps « à chanter » où le
  // micro a capté du son ; loudness = volume moyen normalisé. Pondération 70/30.
  const finishAndScore = useCallback(() => {
    try { playerRef.current?.pauseVideo?.(); } catch { /* ignore */ }
    const s = energyStatsRef.current;
    const coverage = s.active > 0 ? s.sung / s.active : 0;
    const loudness = s.count > 0 ? Math.min(1, (s.sum / s.count) / LOUDNESS_TARGET) : 0;
    const score = Math.round(Math.min(100, (0.7 * coverage + 0.3 * loudness) * 100));
    setScoreResult({ score, ...gradeFor(score) });
  }, []);
  finishAndScoreRef.current = finishAndScore;

  // Fin d'une partie (grand écran) : classement, recordes de l'appareil, écran de résultats.
  const finishGame = useCallback(() => {
    const scorer = gameScorerRef.current;
    if (!scorer || !game) return;
    const results = scorer.finish();
    const rows = results.map((r) => {
      const team = r.id === TEAM;
      const player = team ? null : game.players[r.id];
      return {
        ...r,
        name: team ? game.players.map((p) => p.name).join(' · ') : (player?.name || 'Cantor'),
        color: team ? '#F5C542' : (player?.color || '#F5C542'),
      };
    });
    const saved = addRecords(song?.id, song?.title, rows.map((r) => ({ name: r.name, score: r.score, stars: r.stars, mode: game.mode })));
    const withRank = rows.map((r) => {
      const rec = saved.find((s) => s.name === r.name && s.score === r.score);
      return { ...r, rank: rec?.rank ?? null, personalBest: Boolean(rec?.personalBest) };
    });
    setGameResults({ rows: withRank, top: topForSong(song?.id, 5) });
  }, [game, song?.id, song?.title]);
  const finishGameRef = useRef(finishGame);
  finishGameRef.current = finishGame;

  const restartGame = useCallback(() => {
    setGameResults(null);
    setGameRound((n) => n + 1);
    try { playerRef.current?.seekTo?.(0, true); } catch { /* ignore */ }
    try { playerRef.current?.playVideo?.(); } catch { /* ignore */ }
    setPhase('live');
    setCountdown(3);
  }, []);

  // Rejouer depuis la note (recommence proprement au début).
  const restartFromScore = useCallback(() => {
    setScoreResult(null);
    energyStatsRef.current = { active: 0, sung: 0, sum: 0, count: 0 };
    try { playerRef.current?.seekTo?.(0, true); } catch { /* ignore */ }
    try { playerRef.current?.playVideo?.(); } catch { /* ignore */ }
    setPhase('live');
    setCountdown(3);
  }, []);

  useEffect(() => {
    if (countdown == null) return undefined;
    const timer = setTimeout(() => setCountdown((c) => (c > 0 ? c - 1 : null)), countdown > 0 ? 700 : 600);
    return () => clearTimeout(timer);
  }, [countdown]);

  // Reverse = revenir au début de la ligne précédente (ou celle en cours si on est dedans).
  const handleReverse = useCallback(() => {
    const di = displayIdxRef.current;
    const t = syncRef.current.t;
    const cur = di >= 0 ? lines[di] : null;
    // Si on est >1.5s dans la ligne courante, on la reprend ; sinon on va à la précédente.
    if (cur && t - cur.time > 1.5) { seekToLine(cur.time); return; }
    const prev = di > 0 ? lines[di - 1] : cur;
    if (prev) seekToLine(prev.time);
  }, [lines, seekToLine]);

  // Repetir = rejoga a FRASE ativa (seek para o início da frase − 0,4s). Não reinicia
  // a música inteira nem modifica os tempos de sincronização (§10). Funciona em pausa
  // ou em reprodução. Sem frase ativa → repete a última frase começada, senão recua 5s.
  const handleRepeatPhrase = useCallback(() => {
    const di = displayIdxRef.current;
    const cur = di >= 0 ? lines[di] : null;
    if (cur?.time != null) {
      seekToLine(cur.time, 0.4);
    } else {
      const lastStarted = [...lines].reverse().find((l) => l.time != null && l.time <= syncRef.current.t);
      if (lastStarted?.time != null) seekToLine(lastStarted.time, 0.4);
      else seekBy(-5);
    }
    try { playerRef.current?.playVideo?.(); } catch { /* ignore */ }
  }, [lines, seekToLine, seekBy]);

  // Linha anterior (barre de contrôle mobile, étape 7) : revient au début de la ligne
  // qui précède la ligne active (la première ligne si on est dessus, le début de la
  // chanson avant la première). Même chemin que Repetir (seekToLine), puis lecture.
  const handlePrevLine = useCallback(() => {
    const di = displayIdxRef.current;
    const target = di > 0 ? lines[di - 1] : lines[0];
    if (di >= 0 && target?.time != null) seekToLine(target.time, 0.2);
    else seekTo(0);
    try { playerRef.current?.playVideo?.(); } catch { /* ignore */ }
  }, [lines, seekToLine, seekTo]);

  // Recomeçar (barre de commandes TV + panneau Opções) : pause, seekTo(0), reset de
  // la ligne LRC active et des stats d'énergie de LA TENTATIVE en cours (aucune
  // donnée persistée de session/fila touchée), puis reprise automatique. Verrou
  // simple contre un double déclenchement (double appui rapproché).
  const handleRestartControl = useCallback(() => {
    if (restartLockRef.current) return;
    restartLockRef.current = true;
    try { playerRef.current?.pauseVideo?.(); } catch { /* ignore */ }
    seekTo(0);
    displayIdxRef.current = -1;
    setDisplayIdx(-1);
    energyStatsRef.current = { active: 0, sung: 0, sum: 0, count: 0 };
    setScoreResult(null);
    revealControls();
    if (restartTimeoutRef.current) clearTimeout(restartTimeoutRef.current);
    restartTimeoutRef.current = setTimeout(() => {
      try { playerRef.current?.playVideo?.(); } catch { /* ignore */ }
      restartLockRef.current = false;
    }, 300);
  }, [seekTo, revealControls]);

  // Stop = pause + retour à l'écran d'ouverture. Si le medidor de energia est actif et
  // qu'on a assez de données, on montre la note (« terminar e ver a nota ») au lieu de
  // revenir directement à l'intro.
  const handleStop = useCallback(() => {
    if (optsRef.current.energy && energyStatsRef.current.count > 30 && !tvMode) {
      finishAndScore();
      return;
    }
    try { playerRef.current?.pauseVideo?.(); playerRef.current?.seekTo?.(0, true); } catch { /* ignore */ }
    setCountdown(null);
    setPhase('intro');
  }, [finishAndScore, tvMode]);

  const handleClose = useCallback(() => {
    try { playerRef.current?.pauseVideo?.(); } catch { /* ignore */ }
    onClose?.();
  }, [onClose]);

  // ── Clavier / D-pad ──
  useEffect(() => {
    const onKey = (e) => {
      // Panneau d'options ouvert (TV) : la nav spatiale gère les touches → on n'intercepte rien.
      if (tvMode && showOpts) return;
      // En mode TV, le Retour (Escape/back matériel) est géré par TvApp (adaptateur) →
      // on ne double PAS la fermeture ici. En mobile/web, Escape ferme comme avant.
      if (e.key === 'Escape') { if (!tvMode) { e.preventDefault(); handleClose(); } }
      else if (e.key === ' ' || e.key === 'k' || e.key === 'Enter') {
        if (e.key === 'Enter' && e.target?.tagName === 'BUTTON') return;
        e.preventDefault();
        if (phase === 'intro') { if (playerReady) handleStart(); } else if (tvMode) {
          // Débounce : ignore un second OK trop rapproché (évite une double bascule).
          const now = Date.now();
          if (now - lastOkPressRef.current < 300) return;
          lastOkPressRef.current = now;
          togglePlay();
          revealControls();
        } else togglePlay();
      } else if (tvMode && phase === 'live' && e.key === 'ArrowUp') {
        e.preventDefault();
        setControlsVisible(false); // le panneau masque les commandes révélées
        setShowOpts(true); // ▲ ouvre directement le panneau d'options (un seul appui)
      } else if (phase === 'live' && e.key === 'ArrowLeft') {
        e.preventDefault();
        if (tvMode) { seekBy(-10); revealControls(); } else handleReverse();
      } else if (phase === 'live' && e.key === 'ArrowRight') {
        e.preventDefault();
        if (tvMode) { seekBy(10); revealControls(); } else if (queueInfo && onNext) onNext();
      } else if (tvMode && phase === 'live' && e.key === 'ArrowDown') {
        e.preventDefault();
        revealControls(); // révèle sans action de lecture (déplacement de focus non implémenté — cf. limites connues)
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleClose, togglePlay, phase, playerReady, handleStart, handleReverse, queueInfo, onNext, tvMode, seekBy, showOpts, revealControls]);

  // Intercepteur de Back (TV) — cascade stricte : panneau ouvert → le fermer ;
  // sinon commandes révélées → les masquer ; sinon laisse TvApp fermer le karaoké.
  useEffect(() => {
    if (!tvMode || !backInterceptorRef) return undefined;
    backInterceptorRef.current = () => {
      if (showOpts) { setShowOpts(false); return true; }
      if (controlsVisible) {
        setControlsVisible(false);
        if (hideControlsTimerRef.current) { clearTimeout(hideControlsTimerRef.current); hideControlsTimerRef.current = null; }
        return true;
      }
      return false;
    };
    return () => { if (backInterceptorRef) backInterceptorRef.current = null; };
  }, [tvMode, backInterceptorRef, showOpts, controlsVisible]);

  // ── Auto-scroll (mobile/desktop uniquement — la fenêtre TV utilise des ancres fixes) ──
  // Positionne la ligne active à ~44% de la hauteur visible (plus haut que le centre)
  // pour réduire l'espace vide et garder les lignes futures lisibles (§7).
  const activeLineRef = useRef(null);
  const lyricsBoxRef = useRef(null);
  useEffect(() => {
    if (tvMode) return;
    const box = lyricsBoxRef.current;
    const el = activeLineRef.current;
    if (!box || !el) return;
    const reduce = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const target = Math.max(0, el.offsetTop - box.clientHeight * 0.44 + el.clientHeight / 2);
    // Garde : Element.scrollTo absent sur de vieux WebViews (et jsdom) → fallback scrollTop.
    if (typeof box.scrollTo === 'function') box.scrollTo({ top: target, behavior: reduce ? 'auto' : 'smooth' });
    else box.scrollTop = target;
  }, [displayIdx, tvMode]);

  // ── Traduction de la ligne courante (bandeau bas), avec cache ──
  // Modo Aprender (bêta) : quand la fiche curative couvre la ligne active ET que la
  // langue choisie est le français, sa traduction est PRIORITAIRE — jamais d'appel API
  // pour une ligne déjà couverte. Hors couverture (langue ≠ fr, ligne non couverte,
  // fiche absente/désalignée sur les 57 autres chansons), comportement API inchangé.
  useEffect(() => {
    const lang = effectiveTranslate;
    if (lang === 'off') { setTranslation(''); setTranslationSource(null); return undefined; }
    // Tant que le statut de la fiche n'est pas résolu ('loading'), on ne sait pas
    // encore si cette ligne sera couverte : ne rien faire plutôt que d'appeler l'API
    // puis de l'écraser une fois la fiche arrivée (flash + appel réseau gaspillé).
    if (learnStatus === 'loading') return undefined;
    if (lang === 'fr') {
      const curated = lookupFr(learnIndex, displayIdx);
      if (curated != null) { setTranslation(curated); setTranslationSource('learn'); return undefined; }
    }
    const line = displayIdx >= 0 ? lines[displayIdx] : null;
    const text = line?.text?.trim();
    if (!text) { setTranslation(''); setTranslationSource(null); return undefined; }
    const key = `${lang}|${text}`;
    const cached = transCacheRef.current.get(key);
    if (cached != null) { setTranslation(cached); setTranslationSource('api'); return undefined; }
    let cancelled = false;
    translateText(text, lang)
      .then((out) => { if (!cancelled) { transCacheRef.current.set(key, out); setTranslation(out); setTranslationSource('api'); } })
      .catch(() => { if (!cancelled) { setTranslation(''); setTranslationSource(null); } });
    return () => { cancelled = true; };
  }, [displayIdx, effectiveTranslate, lines, learnIndex, learnStatus]);

  // ── Préchargement des traductions (supprime le délai) ──
  // Dès qu'une langue est choisie, on traduit TOUTES les lignes en tâche de fond
  // (séquentiel → pas de rate-limit), en commençant par la ligne courante. Quand une
  // ligne devient active, sa traduction est déjà en cache → affichage instantané.
  // Les lignes couvertes par la fiche Modo Aprender (lang='fr') sont SAUTÉES : leur
  // traduction est déjà connue, ça ne fait qu'économiser des appels API inutiles.
  useEffect(() => {
    const lang = effectiveTranslate;
    if (lang === 'off' || lines.length === 0) return undefined;
    // Même garde que l'effet ci-dessus : sans elle, cette boucle a le temps de taper
    // l'API sur des dizaines de lignes avant que la fiche (import dynamique) arrive.
    if (learnStatus === 'loading') return undefined;
    let cancelled = false;
    (async () => {
      const start = Math.max(0, displayIdxRef.current);
      const order = [];
      for (let i = start; i < lines.length; i += 1) order.push(i);
      for (let i = 0; i < start; i += 1) order.push(i);
      for (let j = 0; j < order.length; j += 1) {
        if (cancelled) return;
        const i = order[j];
        if (lang === 'fr' && lookupFr(learnIndex, i) != null) continue;
        const text = lines[i]?.text?.trim();
        if (!text) continue;
        const key = `${lang}|${text}`;
        if (transCacheRef.current.has(key)) continue;
        try {
          const out = await translateText(text, lang);
          if (cancelled) return;
          transCacheRef.current.set(key, out);
          if (displayIdxRef.current === i) { setTranslation(out); setTranslationSource('api'); }
        } catch { /* ligne ignorée, on continue */ }
      }
    })();
    return () => { cancelled = true; };
  }, [effectiveTranslate, lines, learnIndex, learnStatus]);

  // ── Collecte d'expression Modo Aprender (bêta) — tap sur la pastille de traduction
  // quand la ligne active porte une expression. Écrit dans le carnet (§6.4) ;
  // l'écran liste/révision arrive dans une étape séparée, mais l'écriture doit déjà
  // fonctionner pendant qu'on chante. Accusé visuel bref, pas de modal (§6.3).
  const activeExpression = lookupExpression(learnIndex, displayIdx);
  const collectAckTimerRef = useRef(null);
  useEffect(() => () => { if (collectAckTimerRef.current) clearTimeout(collectAckTimerRef.current); }, []);
  const collectActiveExpression = useCallback(() => {
    if (!activeExpression || !learnSlug) return;
    const wrote = addVocabEntry({
      expressionId: activeExpression.id,
      term: activeExpression.term,
      meaningFr: activeExpression.meaning_fr,
      register: activeExpression.register,
      songSlug: learnSlug,
      songTitle: song?.title,
    });
    if (wrote) {
      setCollectedIds((prev) => new Set(prev).add(activeExpression.id));
      trackEvent('expression_saved', { expression_id: activeExpression.id, song_slug: learnSlug });
    }
    setCollectAck(true);
    if (collectAckTimerRef.current) clearTimeout(collectAckTimerRef.current);
    collectAckTimerRef.current = setTimeout(() => setCollectAck(false), 1400);
  }, [activeExpression, learnSlug, song?.title]);

  // ── Modo Aprender simplifié (v2) : « 3 découvertes » PAR NIVEAU, vivant directement
  // dans la zone basse de l'écran (pas une pastille + popup). Détection DÉCOUPLÉE de
  // `activeExpression`/`lookupExpression` ci-dessus (qui reste le mécanisme historique
  // du karaokê normal, inchangé) : une découverte référence directement une plage de
  // lignes LRC (`lineFrom`/`lineTo`), donc plusieurs découvertes de niveaux différents
  // peuvent couvrir la MÊME ligne sans conflit (cf. docstring de buildLearningMoments).
  const learningMoments = useMemo(
    () => (learningMode ? buildLearningMoments(learnEntry, learningLevel) : []),
    [learningMode, learnEntry, learningLevel],
  );
  const activeLearningMoment = learningMode
    ? (learningMoments.find((m) => displayIdx >= m.lineFrom && displayIdx <= m.lineTo) || null)
    : null;

  // Zone basse « sticky » : une fois une découverte rencontrée, elle reste affichée
  // (dans un style plus discret une fois quittée, cf. rendu) jusqu'à la suivante —
  // §13 de la mission, continuité visuelle sans deuxième timeline ni minuteur.
  //
  // `learningResetTick` : handleStart/restartLearningSong ont besoin de forcer une
  // resynchronisation immédiate de `lastLearningMoment` avec `activeLearningMoment`
  // MÊME QUAND cette dernière n'a pas changé de référence (ex. la ligne 0 est déjà
  // active dès l'écran d'intro si le lecteur est prêt avant le clic sur « Começar »).
  // Sans ce jeton dans les dépendances de l'effet, un `setLastLearningMoment(null)`
  // fait depuis l'EXTÉRIEUR de cet effet ne le déclenche pas (activeLearningMoment
  // inchangé = pas de re-render de l'effet) et la zone basse restait bloquée sur
  // « Continua a escutar… » malgré une découverte déjà active — bug réel constaté.
  const [lastLearningMoment, setLastLearningMoment] = useState(null);
  const [learningResetTick, setLearningResetTick] = useState(0);
  useEffect(() => {
    if (!activeLearningMoment) return;
    setLastLearningMoment((prev) => {
      if (prev?.id === activeLearningMoment.id) return prev;
      trackEvent('learning_moment_seen', { song_slug: learnSlug, expression_id: activeLearningMoment.id, level: activeLearningMoment.level });
      // Rencontrée = automatiquement rangée dans le carnet (plus de geste de tap
      // séparé requis — §10/§11 : la découverte principale ne dépend plus d'un tap).
      addVocabEntry({
        expressionId: activeLearningMoment.id,
        term: activeLearningMoment.term,
        meaningFr: activeLearningMoment.translation,
        register: activeLearningMoment.level,
        songSlug: learnSlug,
        songTitle: song?.title,
      });
      return activeLearningMoment;
    });
  }, [activeLearningMoment, learningResetTick, learnSlug, song?.title]);

  // 🔊 Réécouter cette découverte : réutilise seekToLine (même primitive que le
  // bouton « Repetir » du footer normal) plutôt qu'un nouveau mécanisme de segment
  // start/end — §14 de la mission : ne pas fragiliser le player pour ça.
  const replayLearningMoment = useCallback((moment) => {
    const line = lines[moment.lineFrom];
    if (line?.time == null) return;
    seekToLine(line.time, 0.4);
    try { playerRef.current?.playVideo?.(); } catch { /* ignore */ }
  }, [lines, seekToLine]);

  const handleLearningInteractionComplete = useCallback((moment) => {
    trackEvent('learning_interaction_completed', { song_slug: learnSlug, expression_id: moment.id, level: moment.level });
  }, [learnSlug]);

  const [notebookInitialTab, setNotebookInitialTab] = useState('lista');
  const restartLearningSong = useCallback(() => {
    setShowLearningEnd(false);
    setLastLearningMoment(null);
    setLearningResetTick((t) => t + 1);
    try { playerRef.current?.seekTo?.(0, true); playerRef.current?.playVideo?.(); } catch { /* ignore */ }
  }, []);
  const openLearningReview = useCallback(() => {
    setNotebookInitialTab('revisao');
    setShowNotebook(true);
    trackEvent('learning_review_opened', { song_slug: learnSlug });
  }, [learnSlug]);

  const hasLines = lines.length > 0;
  const scale = opts.fontScale;
  const hasNext = queueInfo && queueInfo.index < queueInfo.total - 1;

  return createPortal(
    <div
      className={`karaoke-overlay fixed inset-0 flex flex-col bg-[#050505] text-white ${mShell ? 'km-m z-[150]' : 'z-[9999]'}`}
      // Mobile : la barre du bas reste visible sous le lecteur (sa hauteur, safe area
      // comprise) ; les panneaux Buscar et Menu (z-200) s'ouvrent par-dessus.
      style={mShell ? { bottom: 'var(--app-nav-h, 0px)' } : undefined}
      data-karaoke-shell={mShell ? 'mobile' : undefined}
      // Interface grand écran sur ordinateur : la souris révèle la barre de contrôle,
      // comme les flèches de la télécommande. Jamais sur la box TV (pas de mode pointeur).
      onMouseMove={tvMode && isPointerMode() && !controlsVisible ? revealControls : undefined}
    >
      {/* Player YT invisible — toujours monté */}
      <div className="pointer-events-none absolute left-0 top-0 h-px w-px overflow-hidden opacity-0">
        <div ref={hostRef} />
      </div>

      {/* Fundo limpo (só móvel/web) : brilho amarelo subtil + gradiente — sem imagem/capa. */}
      {!tvMode && !mShell && <div className="karaoke-clean-bg" aria-hidden="true" />}
      {/* Mobile (étape 7) : la miniature du Short, très floue et assombrie — fond sombre,
          sans jaune, dans l'esprit du halo d'O Palco. */}
      {mShell && (
        <div className="km-m-backdrop" aria-hidden="true">
          <TileImage song={song} eager />
        </div>
      )}

      {/* Barre supérieure — padding haut = safe-area (sinon passe sous l'encoche/barre d'état) */}
      <header className="relative z-30 flex items-center gap-3 px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] md:px-6 md:pb-4 md:pt-[max(env(safe-area-inset-top),1rem)]">
        {tvMode ? (
          /* Grand écran : « Voltar » toujours visible (souris sur ordinateur, repère sur la
             box — la télécommande garde sa touche Retour). */
          <button type="button" className="tv-kbar-btn" onClick={handleClose} aria-label="Voltar">
            <ArrowLeft className="h-5 w-5" /> Voltar
          </button>
        ) : (
          <button type="button" onClick={handleClose}
            className="karaoke-focusable flex h-11 items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 text-sm font-semibold text-white/85 transition hover:bg-white/10"
            aria-label={learningMode ? 'Voltar para Aprender' : 'Voltar'}>
            <ArrowLeft className="h-5 w-5" /><span className="hidden sm:inline">{learningMode ? 'Aprender' : 'Voltar'}</span>
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-white md:text-base">{song?.title}</p>
          <p className="truncate text-xs text-white/50">
            {song?.artist || 'A Música da Segunda'}
            {queueInfo && <span className="ml-2 text-app-yellow/70">· {queueInfo.label || `Fila ${queueInfo.index + 1}/${queueInfo.total}`}</span>}
          </p>
        </div>
        {/* Modo Aprender simplifié : niveau visible discrètement pendant le chant (§17
            de la mission) — pas de changement de niveau ici, seulement à l'écran
            d'intro, pour ne pas ajouter de complexité pendant la lecture. */}
        {learningMode && (
          <span className="flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-white/70">
            {LEVEL_META[learningLevel]?.emoji} <span className="hidden sm:inline">{LEVEL_META[learningLevel]?.label}</span>
          </span>
        )}
        {tvMode && phase === 'live' && !showOpts && (
          <button type="button" className="tv-kbar-btn" onClick={() => { togglePlay(); revealControls(); }}
            aria-label={isPlaying ? 'Pausar a música' : 'Continuar a música'}>
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />}
            {isPlaying ? 'Pausar' : 'Continuar'}
          </button>
        )}
        {tvMode && phase === 'live' && !showOpts && (
          <button type="button"
            onClick={() => { setControlsVisible(false); setShowOpts(true); }}
            aria-label="Abrir opções do karaokê"
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/70 transition hover:bg-white/10">
            <Settings2 className="h-4 w-4" /> ▲ Opções
          </button>
        )}
        {/* Modo Aprender (bêta) : accès au caderno de vocabulário — seulement sur les
            chansons pourvues d'une fiche (§9 : pas d'entrée qui ne mène nulle part
            sur les 57 autres chansons). */}
        {phase === 'live' && !tvMode && hasLearnContent(learnSlug) && (
          <button type="button" onClick={() => { setNotebookInitialTab('lista'); setShowNotebook(true); }}
            className="karaoke-focusable flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/85 transition hover:bg-white/10"
            aria-label="Abrir caderno de vocabulário">
            <BookOpen className="h-5 w-5" />
          </button>
        )}
        {phase === 'live' && !tvMode && (
          <button type="button" onClick={() => setShowOpts(true)}
            className={`karaoke-focusable flex h-11 w-11 items-center justify-center rounded-full border transition ${
              showOpts ? 'border-app-yellow/50 bg-app-yellow/15 text-app-yellow' : 'border-white/15 bg-white/5 text-white/85 hover:bg-white/10'}`}
            aria-label="Abrir mixer">
            <SlidersHorizontal className="h-5 w-5" />
          </button>
        )}
      </header>

      {/* Barra de progressão móvel — tempo decorrido / faixa / duração (§6). Seek por toque. */}
      {phase === 'live' && !tvMode && (
        <div className="km-progress">
          <span ref={mTimeCurRef} className="km-progress-time">0:00</span>
          <div
            ref={mTrackRef}
            className="km-progress-track"
            role="slider"
            tabIndex={0}
            aria-label="Progresso da música"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={0}
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              seekToFraction((e.clientX - rect.left) / rect.width);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') { e.preventDefault(); seekBy(-5); }
              else if (e.key === 'ArrowRight') { e.preventDefault(); seekBy(5); }
            }}
          >
            <div ref={mProgressRef} className="km-progress-fill" style={{ width: '0%' }} />
          </div>
          <span ref={mTimeTotalRef} className="km-progress-time km-progress-time--total">--:--</span>
        </div>
      )}

      {/* Guia de tom · Beta — timeline compacto entre a barra e a letra (§6/§10).
          Só quando a preferência está ligada E a música tem melodia de referência.
          Não empurra a letra demasiado (altura limitada por CSS). */}
      {phase === 'live' && pitchAvailable && opts.pitchGuide && (
        <div className="km-pitch-slot">
          <KaraokePitchGuide
            status={pitch.status}
            guideRef={pitch.guideRef}
            notes={pitchRef.notes}
            getMediaTimeMs={getMediaTimeMs}
            isPlaying={isPlaying}
            active={pitch.active}
          />
          {!pitch.active && (
            <button type="button" className="km-pitch-activate" onClick={promptPitchActivation} disabled={micBusy}>
              <Mic className="h-4 w-4" /> Ativar microfone
            </button>
          )}
        </div>
      )}

      {phase === 'intro' ? (
        <div className={`relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6 text-center ${mShell ? 'z-10 min-h-0 gap-3' : 'gap-5'}`}>
          {!mShell && <div className="karaoke-spotlights" aria-hidden="true" />}
          {apiError ? (
            <>
              <Music className="h-10 w-10 text-white/30" />
              <p className="max-w-sm text-sm text-white/70">Não foi possível carregar o leitor. Tenta recarregar a página.</p>
            </>
          ) : (
            <>
              {handoff && (
                <p className="karaoke-focusable relative inline-flex items-center gap-2 rounded-full border border-app-yellow/30 bg-app-yellow/10 px-4 py-1.5 text-sm font-black text-app-yellow">
                  <Mic className="h-4 w-4" /> Passa o micro! Próxima na fila
                </p>
              )}
              {handoff && ((applauseScore ?? 0) > 0 || (tomatoScore ?? 0) > 0) && (
                <p className="karaoke-focusable relative inline-flex items-center gap-3 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-sm font-bold text-white/80">
                  {(applauseScore ?? 0) > 0 && <span>👏 Aplausos da plateia: {applauseScore}</span>}
                  {(tomatoScore ?? 0) > 0 && <span>🍅 Tomates: {tomatoScore}</span>}
                </p>
              )}
              {handoff && remoteEnergyGrade && (
                <p className="karaoke-focusable relative inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-sm font-bold text-white/80">
                  {remoteEnergyGrade.emoji} {remoteEnergyGrade.grade} <span className="text-white/45">(microfone do celular)</span>
                </p>
              )}
              {mShell ? (
                /* Carte 9:16 d'O Palco : miniature du Short (mêmes replis que la grille),
                   hauteur selon l'écran pour que tout tienne sans défilement. */
                <div
                  data-km-card
                  className="relative aspect-[9/16] shrink-0 overflow-hidden rounded-[22px] border border-white/10 bg-white/5"
                  style={{ height: 'clamp(120px, calc(100% - 15rem), 267px)' }}
                >
                  <TileImage song={song} eager />
                </div>
              ) : artwork && (
                <img src={artwork} alt="" className="relative h-28 w-28 rounded-3xl border border-white/15 object-cover shadow-[0_0_70px_rgba(253,224,71,0.22)] md:h-44 md:w-44" />
              )}
              <h1 className={mShell
                ? 'relative line-clamp-2 max-w-sm text-2xl font-black leading-tight text-white'
                : 'karaoke-neon relative max-w-3xl text-4xl font-black leading-tight md:text-6xl'}>{song?.title}</h1>
              <p className="relative text-sm text-white/55 md:text-base">{song?.artist || 'A Música da Segunda'}</p>

              {/* Modo Aprender simplifié : niveau + aperçu AVANT de lancer (§6 de la
                  mission) — l'utilisateur sait ce qu'il va apprendre avant de jouer.
                  Changer de niveau ici recalcule instantanément les 3 découvertes. */}
              {learningMode && (
                <div className="karaoke-focusable relative w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-white/40">Teu nível</p>
                  <div className="flex items-center justify-center gap-2" role="group" aria-label="Escolher nível">
                    {LEARN_LEVELS.map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onLearningLevelChange?.(lvl)}
                        aria-pressed={learningLevel === lvl}
                        className={`flex-1 rounded-full border px-2 py-2 text-xs font-black transition ${
                          learningLevel === lvl
                            ? 'border-app-yellow/60 bg-app-yellow/15 text-app-yellow'
                            : 'border-white/12 bg-white/[0.03] text-white/60 hover:border-white/24'
                        }`}
                      >
                        {LEVEL_META[lvl].emoji} {LEVEL_META[lvl].label}
                      </button>
                    ))}
                  </div>

                  {learningMoments.length > 0 ? (
                    <div className="mt-3 space-y-1.5 text-left">
                      <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/40">Hoje vais descobrir</p>
                      {learningMoments.map((m) => (
                        <p key={m.id} className="text-sm text-white/80">
                          <span className="font-black text-app-yellow">{m.term.toUpperCase()}</span>
                          <span className="text-white/50"> — {m.translation}</span>
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-white/45">Sem descobertas para este nível nesta música.</p>
                  )}
                </div>
              )}

              <button type="button" onClick={handleStart} disabled={!playerReady}
                className="karaoke-focusable karaoke-start-btn relative mt-2 inline-flex items-center gap-3 rounded-full bg-app-yellow px-9 py-4 text-lg font-black text-black disabled:opacity-50 md:px-12 md:py-5 md:text-xl">
                {playerReady ? (<><Play className="h-6 w-6 fill-current" /> {learningMode ? 'Escutar & aprender' : 'Começar'}</>) : (<><Loader2 className="h-6 w-6 animate-spin" /> Preparando…</>)}
              </button>
              {duetTaggedAvailable && (
                <button type="button"
                  onClick={() => setDuetToggleOn((v) => !v)}
                  aria-pressed={duetToggleOn}
                  aria-label="Cantar em dueto"
                  className={`karaoke-focusable tv-karaoke-duet-chip ${duetToggleOn ? 'is-on' : ''}`}>
                  🎤🎤 Cantar em dueto
                </button>
              )}
              <p className="relative flex items-center gap-1.5 text-xs text-white/40"><Mic className="h-3.5 w-3.5" /> Prepara a voz — 3, 2, 1…</p>
            </>
          )}
        </div>
      ) : (
        <>
        <div className={learningMode ? 'relative z-10 flex-[1.1] min-h-0 overflow-hidden' : 'relative flex-1 overflow-hidden'}>
          {/* Compte à rebours de départ 3-2-1 */}
          {countdown != null && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <span key={countdown} className="karaoke-countdown">{countdown > 0 ? countdown : 'CANTA!'}</span>
            </div>
          )}

          {/* Jeu grand écran : piste rythmique + scores (remplace la petite jauge). */}
          {gameOn && phase === 'live' && (
            <KaraokeGameHud
              key={gameRound}
              lines={lines}
              game={game}
              getTime={getLyricsTime}
              isPlaying={isPlaying}
              voiceRmsRef={voiceRmsRef}
              voicePitchRef={voicePitchRef}
              pitchNotes={gamePitchNotes}
              voiceLatencySec={phoneMicCode ? PHONE_LATENCY_SEC : 0}
              scorerRef={gameScorerRef}
            />
          )}

          {/* Energy meter */}
          {opts.energy && !gameOn && (
            <div className="pointer-events-none absolute right-4 top-1/2 z-20 flex h-40 w-3 -translate-y-1/2 items-end overflow-hidden rounded-full border border-white/10 bg-white/5 md:right-8 md:h-56">
              <div ref={energyBarRef} className="w-full rounded-full bg-gradient-to-t from-orange-500 via-app-yellow to-red-400 transition-[height] duration-75" style={{ height: '0%' }} />
            </div>
          )}

          {/* Energia à distance (téléphone → TV) — jauge à GAUCHE, séparée du medidor
              local (à droite). En Festa, si la TV a AUSSI un micro (opts.energy sondé
              OK), les deux peuvent coexister : micro do celular à gauche, micro da TV à
              droite. Sinon (cas courant, pas de micro TV) seule celle-ci s'affiche. */}
          {remoteEnergyLevel != null && (
            <div className="pointer-events-none absolute left-4 top-1/2 z-20 flex h-40 w-3 -translate-y-1/2 items-end overflow-hidden rounded-full border border-white/10 bg-white/5 md:left-8 md:h-56">
              <div
                className="w-full rounded-full bg-gradient-to-t from-orange-500 via-app-yellow to-red-400 transition-[height] duration-75"
                style={{ height: `${Math.min(100, remoteEnergyLevel * 260)}%` }}
              />
            </div>
          )}

          {/* Indicateur discret de pause (TV) */}
          {tvMode && countdown == null && !isPlaying && (
            <p className="tv-karaoke-paused-badge" aria-hidden="true">PAUSADO</p>
          )}

          {!apiError && (
            tvMode ? (
              opts.dueto && duetTaggedAvailable ? (
                <TvDuetLyricsView
                  lines={lines}
                  displayIdx={displayIdx}
                  wipeApiRef={wipeApiRef}
                  wordApiRef={wordApiRef}
                  fontScale={scale}
                  showBall={opts.showBall}
                  speakerNames={null}
                />
              ) : (
                <TvKaraokeLyricsWindow
                  lines={lines}
                  displayIdx={displayIdx}
                  wipeApiRef={wipeApiRef}
                  wordApiRef={wordApiRef}
                  fontScale={scale}
                  showBall={opts.showBall}
                  dueto={opts.dueto || Boolean(gameLineOwners)}
                  lineColor={lineColor}
                  translating={opts.translate !== 'off'}
                />
              )
            ) : (
              <>
                {/* Etiqueta « Pausado » discreta (não esconde a letra) */}
                {countdown == null && !isPlaying && hasLines && (
                  <div className="km-paused-badge"><span><Pause className="h-3 w-3" /> Pausado</span></div>
                )}

                {/* Scroll do utilizador BLOQUEADO durante a música (overflow-hidden) — só o
                    auto-scroll programático (scrollTo) move a letra. */}
                <div
                  ref={lyricsBoxRef}
                  className={`karaoke-lyrics relative z-10 h-full overflow-hidden px-6 text-center md:px-12 ${
                    learningMode ? 'flex flex-col items-center justify-center gap-1 py-3' : 'pt-[30vh] pb-[46vh]'
                  }`}
                  aria-live="polite"
                >
                  {hasLines ? (
                    lines.map((line, i) => {
                      // Limpa o ecrã : esconde as frases já cantadas, mantendo apenas a
                      // imediatamente anterior à ativa (i >= displayIdx - 1). Mobile
                      // (étape 7) : les deux précédentes, à 30 % de blanc.
                      if (i < displayIdx - (mShell ? 2 : 1)) return null;
                      // Écran d'apprentissage compact (§4) : seulement précédente/active/suivante,
                      // pas de fenêtre longue — le karaokê normal garde tout son comportement.
                      if (learningMode && i > displayIdx + 1) return null;
                      const distance = displayIdx < 0 ? i + 1 : Math.abs(i - displayIdx);
                      const isActive = i === displayIdx;
                      const duetColor = opts.dueto ? DUET_COLORS[i % 2] : null;
                      // Mobile (étape 7) : chantées 30 %, suivante 72 %, plus loin 40 %.
                      const mShellColor = !mShell || isActive ? undefined
                        : i < displayIdx ? 'rgba(255,255,255,0.3)'
                        : i === displayIdx + 1 ? 'rgba(255,255,255,0.72)'
                        : 'rgba(255,255,255,0.4)';
                      return (
                        <Fragment key={`${i}-${line.time}`}>
                          <p ref={isActive ? activeLineRef : null}
                            className={['mx-auto max-w-5xl font-black leading-tight transition-all duration-300 ease-out', isActive || mShell ? '' : distance === 1 ? 'text-white/45' : 'text-white/25'].join(' ')}
                            style={{
                              // learningMode : la ligne + zone d'apprentissage partagent une hauteur
                              // compacte — un min(vw, vh) borne aussi par la hauteur (mobile paysage
                              // court), là où le karaokê normal reste purement en vw (inchangé).
                              fontSize: isActive
                                ? (learningMode ? `calc(clamp(1.4rem, min(7vw, 9vh), 3rem) * ${scale})` : `calc(clamp(1.75rem, 8vw, 3.5rem) * ${scale})`)
                                : distance === 1
                                ? (learningMode ? `calc(clamp(1rem, min(4.5vw, 6vh), 1.75rem) * ${scale})` : `calc(clamp(1.15rem, 5vw, 2rem) * ${scale})`)
                                : (learningMode ? `calc(clamp(0.85rem, min(3.5vw, 5vh), 1.4rem) * ${scale})` : `calc(clamp(1rem, 4vw, 1.6rem) * ${scale})`),
                              marginBlock: isActive ? '0.55em' : '0.42em',
                              opacity: distance > 3 ? 0.12 : undefined,
                              color: !isActive && duetColor ? `${duetColor}66` : mShellColor,
                            }}>
                            {isActive
                              ? (Array.isArray(line.words) && line.words.length > 0
                                ? <KaraokeWordLine ref={wordApiRef} words={line.words} showBall={opts.showBall} arcBall color={lineColor(i)} />
                                : <KaraokeWipeLine ref={wipeApiRef} text={line.text || '♪'} showBall={opts.showBall} color={lineColor(i)} />)
                              : (line.text || '♪')}
                          </p>
                        </Fragment>
                      );
                    })
                  ) : (
                    <p className="mx-auto max-w-3xl text-lg text-white/50">Letra sincronizada indisponível.</p>
                  )}
                </div>
              </>
            )
          )}

          {apiError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-white/70">
              <Music className="h-10 w-10 text-white/30" />
              <p className="text-sm">Não foi possível carregar o leitor. Tenta recarregar a página.</p>
            </div>
          )}
        </div>
        {/* Zone basse « J'apprends » — Modo Aprender simplifié, jamais en TV. Visible
            immédiatement dès qu'une découverte est rencontrée, pas de tap requis. */}
        {learningMode && !tvMode && (
          <Suspense fallback={null}>
            <LearningZone
              moment={lastLearningMoment}
              active={Boolean(activeLearningMoment)}
              currentLine={hasLines && displayIdx >= 0 ? (lines[displayIdx]?.text || null) : null}
              currentTranslation={translation || null}
              onReplay={lastLearningMoment ? () => replayLearningMoment(lastLearningMoment) : null}
              onInteractionComplete={handleLearningInteractionComplete}
            />
          </Suspense>
        )}
        </>
      )}

      {/* Pílula de estado do pitch por baixo da letra (§26) — só quando o micro está
          ativo. Escondida em ecrãs baixos por CSS (o cabeçalho do guia já mostra o
          estado → evita duplicação). */}
      {phase === 'live' && !tvMode && pitchAvailable && opts.pitchGuide && pitch.active && (
        <div className="km-pitch-pill-wrap">
          <PitchStatusPill status={pitch.status} />
        </div>
      )}

      {/* Bandeau de traduction — TV : sous-titre centré ABSOLU au-dessus de la couche
          de contrôle (⚠️ était un enfant flex `shrink-0` en bas → RECOUVERT par
          `.tv-karaoke-bottom` z-30 + barre de progression toujours visible = « la
          traduction ne s'affiche pas », bug TV réel 2026-07-14 ; la traduction ELLE
          fonctionnait, seul le placement la masquait). mobile/web : pastille juste
          au-dessus de la barre de contrôle. */}
      {/* Modo Aprender simplifié : cette pastille+bandeau historique disparaît en
          learningMode — la traduction vit maintenant en ligne sous la lettre active
          (zone haute) et les découvertes dans la zone basse dédiée, plus lisibles et
          plus visibles qu'une pastille en bas à droite (retour direct de test réel). */}
      {phase === 'live' && effectiveTranslate !== 'off' && translation && !learningMode && (
        tvMode ? (
          <div className="tv-karaoke-translation" aria-live="polite">
            <p>{translation}</p>
          </div>
        ) : (
          <div className={`km-translation${translationSource === 'learn' ? ' km-translation--learn' : ''}`} aria-live="polite">
            <p>{translation}</p>
            {activeExpression && (
              <button
                type="button"
                onClick={collectActiveExpression}
                className="km-translation-collect"
                aria-label={
                  collectedIds.has(activeExpression.id)
                    ? `${activeExpression.term} já guardado no caderno`
                    : `Guardar « ${activeExpression.term} » no caderno de vocabulário`
                }
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {collectAck ? 'Guardado!' : activeExpression.term}
              </button>
            )}
          </div>
        )
      )}

      {/* Couche de contrôle TV : barre de commandes révélée + progression/temps (permanents) */}
      {phase === 'live' && tvMode && (
        <div className="tv-karaoke-bottom">
          <div className={`tv-karaoke-controlbar ${controlsVisible ? 'is-visible' : ''}`} aria-hidden={!controlsVisible}>
            <button type="button" className="tv-kctrl-btn" tabIndex={controlsVisible ? 0 : -1}
              onClick={() => { seekBy(-10); revealControls(); }} aria-label="Voltar 10 segundos">
              <SkipBack className="h-6 w-6" /><span>10s</span>
            </button>
            <button type="button" className="tv-kctrl-btn" tabIndex={controlsVisible ? 0 : -1}
              onClick={handleRestartControl} aria-label="Recomeçar a música">
              <RotateCcw className="h-6 w-6" /><span>Recomeçar</span>
            </button>
            <button type="button" className="tv-kctrl-btn tv-kctrl-btn--main" tabIndex={controlsVisible ? 0 : -1}
              onClick={() => { togglePlay(); revealControls(); }}
              aria-label={isPlaying ? 'Pausar a música' : 'Continuar a música'}>
              {isPlaying ? <Pause className="h-7 w-7" /> : <Play className="h-7 w-7 fill-current" />}
              <span>{isPlaying ? 'Pausar' : 'Continuar'}</span>
            </button>
            <button type="button" className="tv-kctrl-btn" tabIndex={controlsVisible ? 0 : -1}
              onClick={() => { seekBy(10); revealControls(); }} aria-label="Avançar 10 segundos">
              <span>10s</span><SkipForward className="h-6 w-6" />
            </button>
            {/* Sair : ferme le karaokê et revient à l'écran précédent (fiche/menu).
                Avant, seul le Retour matériel le permettait — ajouté ici pour un
                accès direct visible dans la barre de commandes (cf. bug TV réel). */}
            <button type="button" className="tv-kctrl-btn tv-kctrl-btn--exit" tabIndex={controlsVisible ? 0 : -1}
              onClick={handleClose} aria-label="Sair do karaokê">
              <Square className="h-6 w-6" /><span>Sair</span>
            </button>
          </div>
          <div className="tv-karaoke-progress">
            <span ref={tvTimeCurrentRef} className="tv-karaoke-time">0:00</span>
            <div className="tv-karaoke-progress-track">
              <div ref={tvProgressRef} className="tv-karaoke-progress-fill" style={{ width: '0%' }} />
            </div>
            <span ref={tvTimeTotalRef} className="tv-karaoke-time">--:--</span>
          </div>
        </div>
      )}

      {/* Contrôles bas mobile (étape 7) : ligne précédente, pause (seul jaune), Aprender
          (seulement pour une chanson avec fiche Modo Aprender, même détection que le
          panneau Letra). Le mixer reste dans l'en-tête ; fermer = Voltar. */}
      {phase === 'live' && mShell && (
        <footer className="km-controls" data-km-controls="mobile">
          <button type="button" className="km-ctrl" onClick={handlePrevLine} aria-label="Voltar uma linha">
            <span className="km-ctrl-icon"><SkipBack className="h-5 w-5" /></span>
            <span className="km-ctrl-label">Linha anterior</span>
          </button>
          <button type="button" className="km-ctrl km-ctrl--main" onClick={togglePlay} disabled={!playerReady}
            aria-label={isPlaying ? 'Pausar música' : 'Continuar música'}>
            <span className="km-ctrl-icon">
              {isPlaying ? <Pause className="h-8 w-8" /> : <Play className="ml-0.5 h-8 w-8 fill-current" />}
            </span>
            <span className="km-ctrl-label">{isPlaying ? 'Pausar' : 'Continuar'}</span>
          </button>
          {hasLearnContent(learnSlug) ? (
            <Link
              to={`/apprendre/${learnSlug}`}
              onClick={() => { try { playerRef.current?.pauseVideo?.(); } catch { /* ignore */ } }}
              className="km-ctrl"
              aria-label={`Aprender com ${song?.title || 'esta música'}`}
            >
              <span className="km-ctrl-icon"><BookOpen className="h-5 w-5" /></span>
              <span className="km-ctrl-label">Aprender</span>
            </Link>
          ) : null}
        </footer>
      )}

      {/* Contrôles bas (live) — masqués en TV (D-pad : OK=play/pause, ←/→=±10s, Retour=sair) */}
      {phase === 'live' && !tvMode && !mShell && (
        <footer className="km-controls">
          <button type="button" className="km-ctrl" onClick={() => seekBy(-10)} aria-label="Voltar 10 segundos">
            <span className="km-ctrl-icon"><SkipBack className="h-5 w-5" /></span>
            <span className="km-ctrl-label">Voltar 10s</span>
          </button>
          <button type="button" className="km-ctrl" onClick={handleRepeatPhrase} aria-label="Repetir frase atual">
            <span className="km-ctrl-icon"><Repeat className="h-5 w-5" /></span>
            <span className="km-ctrl-label">Repetir</span>
          </button>
          <button type="button" className="km-ctrl km-ctrl--main" onClick={togglePlay} disabled={!playerReady}
            aria-label={isPlaying ? 'Pausar música' : 'Continuar música'}>
            <span className="km-ctrl-icon">
              {isPlaying ? <Pause className="h-8 w-8" /> : <Play className="ml-0.5 h-8 w-8 fill-current" />}
            </span>
            <span className="km-ctrl-label">{isPlaying ? 'Pausar' : 'Continuar'}</span>
          </button>
          <button type="button" className="km-ctrl" onClick={() => setShowOpts(true)} aria-label="Abrir mixer">
            <span className="km-ctrl-icon"><SlidersHorizontal className="h-5 w-5" /></span>
            <span className="km-ctrl-label">Mixer</span>
          </button>
          <button type="button" className="km-ctrl km-ctrl--exit" onClick={() => setConfirmFinish(true)} aria-label="Finalizar karaokê">
            <span className="km-ctrl-icon"><Check className="h-5 w-5" /></span>
            <span className="km-ctrl-label">Finalizar</span>
          </button>
        </footer>
      )}

      {/* Mixer (bottom-sheet) — só móvel/web ; a música continua a tocar */}
      {phase === 'live' && !tvMode && showOpts && (
        <KaraokeMixerSheet
          opts={opts}
          setOpts={setOpts}
          onClose={() => setShowOpts(false)}
          pitchAvailable={pitchAvailable}
          pitchActive={pitch.active}
          pitchStatusLabel={pitch.active ? statusMeta(pitch.status).label : null}
          onTogglePitchGuide={handleTogglePitchGuide}
          hideTranslate={learningMode}
        />
      )}

      {/* Caderno de vocabulário (bêta) — só móvel/web ; a música continua a tocar */}
      {showNotebook && (
        <Suspense fallback={null}>
          <VocabNotebookSheet onClose={() => setShowNotebook(false)} initialTab={notebookInitialTab} />
        </Suspense>
      )}

      {/* Diálogo de ativação/erro do microfone (guia de tom) — por cima de tudo */}
      {!tvMode && micDialog && (
        <MicrophonePermissionDialog
          mode={micDialog}
          errorCode={pitch.error?.code}
          busy={micBusy}
          onActivate={requestPitchActivation}
          onDismiss={() => {
            setMicDialog(null);
            // Se o utilizador recusou/cancelou sem ativar, desliga a preferência
            // para não ficar num estado « ligado mas inativo » sem sentido.
            if (!pitch.active) setOpts((o) => ({ ...o, pitchGuide: false }));
          }}
        />
      )}

      {/* Confirmação « Finalizar » (evita toque acidental) */}
      {confirmFinish && !tvMode && (
        <div className="km-confirm-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmFinish(false); }}>
          <div className="km-confirm" role="dialog" aria-modal="true" aria-label="Finalizar karaokê">
            <p className="km-confirm-title">Finalizar o karaokê?</p>
            <p className="km-confirm-body">A música vai parar e voltas ao início.</p>
            <div className="km-confirm-actions">
              <button type="button" className="km-confirm-no" onClick={() => setConfirmFinish(false)}>Cancelar</button>
              <button type="button" className="km-confirm-yes" onClick={() => { setConfirmFinish(false); handleStop(); }}>Finalizar</button>
            </div>
          </div>
        </div>
      )}

      {/* Panneau d'options TV (D-pad) — lazy, hors bundle mobile */}
      {tvMode && showOpts && phase === 'live' && (
        <Suspense fallback={null}>
          <KaraokeTvOptions
            opts={opts}
            setOpts={setOpts}
            micUnavailable={energyMicUnavailable}
            onRestart={handleRestartControl}
            onExit={() => { setShowOpts(false); handleClose(); }}
          />
        </Suspense>
      )}

      {/* Nota final do medidor de energia */}
      {gameResults && (
        <KaraokeGameResults
          song={song}
          mode={game?.mode}
          rows={gameResults.rows}
          top={gameResults.top}
          onReplay={restartGame}
          onClose={handleClose}
        />
      )}

      {scoreResult && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-5 bg-black/88 px-6 text-center backdrop-blur-md">
          <button type="button" onClick={handleClose} aria-label="Sair"
            className="karaoke-focusable absolute right-4 top-[max(env(safe-area-inset-top),1rem)] flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/80 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
          <div className="text-6xl md:text-7xl">{scoreResult.emoji}</div>
          <p className="text-sm font-bold uppercase tracking-widest text-white/50">Sua energia</p>
          <p className="karaoke-neon text-7xl font-black leading-none md:text-8xl">{scoreResult.score}</p>
          <p className="text-xl font-black text-app-yellow md:text-2xl">{scoreResult.grade}</p>
          <p className="max-w-xs text-xs text-white/40">Nota de energia/participação (não avalia a afinação).</p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
            <button type="button" onClick={restartFromScore}
              className="karaoke-focusable inline-flex items-center gap-2 rounded-full bg-app-yellow px-7 py-3 text-base font-black text-black">
              <RotateCcw className="h-5 w-5" /> Cantar de novo
            </button>
            {!isTV() && (
              <ShareScoreButton
                result={{ song, score: scoreResult.score, grade: scoreResult.grade }}
                className="karaoke-focusable inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-6 py-3 text-base font-bold text-white/85 hover:bg-white/10"
              />
            )}
            {hasNext && onNext && (
              <button type="button" onClick={onNext}
                className="karaoke-focusable inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-6 py-3 text-base font-bold text-white/85 hover:bg-white/10">
                <SkipForward className="h-5 w-5" /> Próxima
              </button>
            )}
            <button type="button" onClick={handleClose}
              className="karaoke-focusable rounded-full px-6 py-3 text-base font-semibold text-white/60 hover:text-white">
              Sair
            </button>
          </div>
        </div>
      )}

      {/* Écran de fin — Modo Aprender simplifié (§12 : « pas de gros écran de
          résultats », juste un résumé gratifiant + 2 actions optionnelles). */}
      {showLearningEnd && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-5 bg-black/88 px-6 text-center backdrop-blur-md">
          <button type="button" onClick={handleClose} aria-label="Sair"
            className="karaoke-focusable absolute right-4 top-[max(env(safe-area-inset-top),1rem)] flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/80 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
          <PartyPopper className="h-14 w-14 text-app-yellow" aria-hidden="true" />
          <p className="text-3xl font-black text-white">Boa!</p>
          <p className="max-w-xs text-sm text-white/60">Você acabou de ouvir uma música inteira em português.</p>
          {learningMoments.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {learningMoments.map((m) => (
                <span key={m.id} className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-white/80">
                  {m.term}
                </span>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
            <button type="button" onClick={restartLearningSong}
              className="karaoke-focusable inline-flex items-center gap-2 rounded-full bg-app-yellow px-7 py-3 text-base font-black text-black">
              <Music className="h-5 w-5" /> Ouvir de novo
            </button>
            <button type="button" onClick={openLearningReview}
              className="karaoke-focusable inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-6 py-3 text-base font-bold text-white/85 hover:bg-white/10">
              <BookOpen className="h-5 w-5" /> Revisar 2 min
            </button>
            <button type="button" onClick={handleClose}
              className="karaoke-focusable rounded-full px-6 py-3 text-base font-semibold text-white/60 hover:text-white">
              Sair
            </button>
          </div>
        </div>
      )}
    </div>,
    // En tvMode le portal DOIT rester DANS le canvas TV mis à l'échelle
    // (#tv-portal-root, cf. TvStage.jsx) : un portal vers document.body
    // échapperait au transform scale et redeviendrait 2× trop grand.
    // Lookup inline (pas d'import TvStage) → tv.css jamais tiré dans le bundle mobile.
    (tvMode && document.getElementById('tv-portal-root')) || document.body
  );
}

