import { supabaseSongService } from './supabaseService';
import { HOME_SONGS_LIMIT, mergeSongDescriptions } from './songColumns';
import { checkConnection } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { localStorageService } from '@/lib/localStorage';

const devLog = (...args) => {
  if (import.meta.env?.DEV && import.meta.env?.VITE_VERBOSE_LOGS === 'true') {
    logger.debug(...args);
  }
};

// Logs de debug supprimés

let currentStorageMode = 'supabase';

// ===== FORCER L'UTILISATION DE SUPABASE =====
let useSupabase = true; // Forcer Supabase
let staticSongsCache = null;

// ⚠️ Le catalogue statique `content/songs.json` est un filet de secours PARTIEL :
// il ne contient ni `lrc_content`, ni `karaoke_published`, ni `timing_data`. Toute
// vue qui dépend du karaokê (ex. /karaoke) verra donc 0 chanson éligible avec ces
// données. Le drapeau `__staticFallback` permet à ces vues de distinguer
// « vraiment aucun karaokê publié » d'une simple panne de chargement Supabase.
const normalizeStaticSong = (song, index) => ({
  __staticFallback: true,
  id: song.id ?? `static-${index + 1}`,
  slug: song.slug || null,
  title: song.name || song.title || 'Sans titre',
  artist: song.byArtist?.name || song.artist || 'A Música da Segunda',
  description: song.description || '',
  lyrics: song.lyrics || '',
  release_date: song.datePublished || song.release_date || null,
  status: 'published',
  cover_image: song.image || null,
  youtube_music_url: song.youtube_music_url || null,
  youtube_url: song.youtube_url || song.audioUrl || null,
  spotify_url: song.audioUrl?.includes('spotify.com') ? song.audioUrl : null,
  subtitle: song.subtitle || null,
  category: song.category || null,
  hashtags: Array.isArray(song.hashtags) ? song.hashtags : [],
  created_at: song.datePublished || null,
});

async function loadStaticPublishedSongs() {
  if (staticSongsCache) return staticSongsCache;

  const response = await fetch('/content/songs.json', { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Impossible de charger content/songs.json (${response.status})`);
  }

  const payload = await response.json();
  staticSongsCache = Array.isArray(payload)
    ? payload.map((song, index) => normalizeStaticSong(song, index))
    : [];

  return staticSongsCache;
}

function sortSongs(songs, orderBy = '-release_date') {
  const descending = String(orderBy || '').startsWith('-');
  const key = String(orderBy || '-release_date').replace(/^[-+]/, '') || 'release_date';
  const factor = descending ? -1 : 1;

  return [...songs].sort((left, right) => {
    const a = left?.[key] ?? '';
    const b = right?.[key] ?? '';
    return String(a).localeCompare(String(b)) * factor;
  });
}

const detectStorageMode = async () => {
  try {
    devLog('🔄 Test de connexion Supabase...');
    
    // Vérifier la connexion
    const isConnected = await checkConnection();
    
    if (isConnected) {
      devLog('✅ Mode de stockage: Supabase ☁️ (connecté)');
      useSupabase = true;
      currentStorageMode = 'supabase';
      return true;
    } else {
      devLog('⚠️ Connexion Supabase échouée, mais on force quand même Supabase');
      useSupabase = true; // FORCER SUPABASE même si la connexion échoue
      currentStorageMode = 'supabase';
      return true;
    }
  } catch (error) {
    devLog('⚠️ Erreur détection mode stockage, mais on force Supabase:', error);
    useSupabase = true; // FORCER SUPABASE même en cas d'erreur
    currentStorageMode = 'supabase';
    return true;
  }
};

// Pas de détection au démarrage : `detectStorageMode()` force Supabase quel que soit
// le résultat de `checkConnection()`, qui n'était donc qu'une requête de plus (et sa
// pré-vérification CORS) en concurrence avec le premier écran. Une panne Supabase est
// déjà gérée par chaque lecture (repli sur `content/songs.json`).

// ── Résumés de l'accueil ────────────────────────────────────────────────────────────
// `__summary` marque une chanson chargée sans ses colonnes lourdes : `Song.getFull` la
// complète à la demande, `isKaraokePublished` lit alors `karaoke_synced_at`.
const asSummary = (song) => (song ? { ...song, __summary: true } : song);

// Colonne absente (schéma plus ancien que `songColumns.js`) : la lecture `*` marche
// encore. Toute autre erreur (réseau, délai) va droit au catalogue statique — la
// rejouer en `*` doublerait l'attente hors ligne.
const isMissingColumnError = (error) =>
  error?.code === '42703' || error?.code === 'PGRST204' || /column .* does not exist/i.test(error?.message || '');

async function staticSongs(orderBy, limit) {
  try {
    const ordered = sortSongs(await loadStaticPublishedSongs(), orderBy);
    return limit ? ordered.slice(0, limit) : ordered;
  } catch (staticError) {
    logger.error('❌ Fallback statique indisponible:', staticError);
    return [];
  }
}

// Sans internet : letra et descrição du catalogue gardé sur l'appareil. En ligne, une
// panne reste une erreur (l'appelant propose de réessayer).
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

async function offlineFullSong(song) {
  if (!isOffline()) return null;
  const saved = (await staticSongs('-release_date')).find((item) => item.slug && item.slug === song.slug);
  if (!saved?.lyrics) return null;
  return { ...song, lyrics: saved.lyrics, description: song.description || saved.description, __summary: false };
}

async function getCurrentSongLite() {
  try {
    const song = await supabaseSongService.getCurrentLite();
    if (song) return asSummary(song);
  } catch (error) {
    if (isMissingColumnError(error)) return Song._getCurrentUncached();
    logger.error('Erro ao carregar música atual (resumo):', error);
  }
  return (await staticSongs('-release_date', 1))[0] || null;
}

async function listHomeFeedSongs(limit) {
  try {
    const songs = await supabaseSongService.listHomeFeed(limit);
    if (songs.length > 0) return songs.map(asSummary);
  } catch (error) {
    if (isMissingColumnError(error)) return Song._listUncached('-release_date', limit);
    logger.error('Erro ao carregar o catálogo (resumo):', error);
  }
  return staticSongs('-release_date', limit);
}

async function listHomeDescriptionRows(limit) {
  try {
    return await supabaseSongService.listHomeDescriptions(limit);
  } catch (error) {
    // Sans descriptions, seul le bouton « História » manque : jamais bloquant.
    logger.error('Erro ao carregar as descrições:', error);
    return [];
  }
}

// Catalogue /karaoke. `fromSupabase` distingue « aucun karaokê publié » (Supabase a
// répondu, liste vide) d'une panne (repli statique, sans LRC).
async function listKaraokeCatalogueSongs() {
  try {
    const songs = await supabaseSongService.listKaraokeCatalogue();
    return { songs: songs.map(asSummary), fromSupabase: true };
  } catch (error) {
    if (isMissingColumnError(error)) {
      const songs = await Song._listUncached('-release_date', null);
      return { songs, fromSupabase: songs.some((song) => song && !song.__staticFallback) };
    }
    logger.error('Erro ao carregar o catálogo de karaokê:', error);
  }
  return { songs: await staticSongs('-release_date', null), fromSupabase: false };
}

// Interface grand écran : résumés de tout le catalogue. `__duet` remplace la lecture du
// LRC (absent du résumé) pour savoir si une chanson se chante à deux voix.
async function listBigScreenSongs() {
  try {
    const [songs, duetIds, contexts, weekDescription] = await Promise.all([
      supabaseSongService.listBigScreen(),
      // Sans cette réponse, les chansons sont proposées en solo : jamais bloquant.
      supabaseSongService.listDuetIds().catch((error) => {
        logger.error('Erro ao carregar as músicas em dueto:', error);
        return [];
      }),
      // Contexte court (colonne facultative) : sans elle, le début de la description sert.
      supabaseSongService.listContextShort().catch(() => []),
      // Description de la música da semana seulement (≈ 1 Ko) : le premier écran affiche
      // son contexte. Celles des autres chansons arrivent à part, sans bloquer.
      supabaseSongService.listHomeDescriptions(1).catch(() => []),
    ]);
    if (songs.length > 0) {
      const duets = new Set(duetIds);
      const shortById = new Map(contexts.map((row) => [row.id, row.context_short]));
      const summaries = songs.map((song) => ({
        ...song, __summary: true, __duet: duets.has(song.id), context_short: shortById.get(song.id) || null,
      }));
      return mergeSongDescriptions(summaries, weekDescription);
    }
  } catch (error) {
    if (isMissingColumnError(error)) return Song._listUncached('-release_date', null);
    logger.error('Erro ao carregar o catálogo (tela grande):', error);
  }
  return staticSongs('-release_date', null);
}

async function listLyricsTextRows() {
  try {
    return await supabaseSongService.listLyricsText();
  } catch (error) {
    // Sans paroles, la recherche porte encore sur les titres : jamais bloquant.
    logger.error('Erro ao carregar as letras para a busca:', error);
    return isOffline() ? staticSongs('-release_date') : [];
  }
}

// Chansons complètes déjà demandées dans la session (letra, karaokê), par id.
const fullSongs = new Map();

// Requêtes identiques EN COURS partagées (aucun cache après la réponse, donc jamais
// de données périmées) : Layout rend chaque page deux fois (coquilles mobile et
// desktop), et l'accueil téléchargeait deux fois la liste des chansons (2 × ≈ 210 Ko).
const inFlight = new Map();
function shareInFlight(key, load) {
  if (!inFlight.has(key)) {
    const promise = load().finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
  }
  // Chaque appelant reçoit son propre tableau (un tri sur place ne touche pas l'autre).
  return inFlight.get(key).then((result) => (Array.isArray(result) ? result.slice() : result));
}

// ===== ENTITÉS AVEC FALLBACK AUTOMATIQUE =====
export const Song = {
  list: (orderBy = '-release_date', limit = null) =>
    shareInFlight(`list:${orderBy}:${limit}`, () => listSongs(orderBy, limit)),

  getCurrent: () => shareInFlight('getCurrent', getCurrentSong),

  // Accueil : résumés sans colonnes lourdes (voir songColumns.js).
  getCurrentLite: () => shareInFlight('getCurrentLite', getCurrentSongLite),
  listHomeFeed: (limit = HOME_SONGS_LIMIT) =>
    shareInFlight(`homeFeed:${limit}`, () => listHomeFeedSongs(limit)),
  listHomeDescriptions: (limit = HOME_SONGS_LIMIT) =>
    shareInFlight(`homeDescriptions:${limit}`, () => listHomeDescriptionRows(limit)),

  // Catalogue entier en résumé + descriptions (Catálogo) ; karaokê ; paroles (recherche).
  listCatalogue: () =>
    shareInFlight('catalogue', async () => {
      const [songs, descriptions] = await Promise.all([listHomeFeedSongs(null), listHomeDescriptionRows(null)]);
      return mergeSongDescriptions(songs, descriptions);
    }),
  listKaraokeCatalogue: () => shareInFlight('karaokeCatalogue', listKaraokeCatalogueSongs),
  // Interface grand écran (TV + ordinateur) : tout le catalogue en résumé.
  listBigScreen: () => shareInFlight('bigScreen', listBigScreenSongs),
  listLyricsText: () => shareInFlight('lyricsText', listLyricsTextRows),

  /**
   * La chanson complète (letra, karaokê) d'un résumé, chargée une fois par session.
   * Une chanson déjà complète — ou issue du catalogue statique — est rendue telle
   * quelle. En cas d'échec, la promesse est REJETÉE (l'appelant affiche une erreur et
   * propose de réessayer) et la prochaine demande refait la requête.
   */
  getFull: (song) => {
    if (!song?.__summary || song.id == null) return Promise.resolve(song || null);
    const key = String(song.id);
    if (!fullSongs.has(key)) {
      const request = supabaseSongService
        .get(song.id)
        .then((full) => {
          if (!full) throw new Error('song-not-found');
          return full;
        })
        .catch(async (error) => {
          fullSongs.delete(key);
          const saved = await offlineFullSong(song);
          if (saved) return saved;
          logger.error('Erro ao carregar a música completa:', error);
          throw error;
        });
      fullSongs.set(key, request);
    }
    return fullSongs.get(key);
  },

  _listUncached: async (orderBy = '-release_date', limit = null) => {
    const numericLimit = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Number(limit) : null;
    try {
      // Forcer l'utilisation de Supabase
      devLog('☁️ Chargement depuis Supabase...');
      const songs = await supabaseSongService.list(orderBy, numericLimit);
      if (songs && songs.length > 0) {
        devLog('✅ Chansons chargées depuis Supabase:', songs.length);
        return songs;
      } else {
        devLog('⚠️ Aucune chanson trouvée dans Supabase');
        const staticSongs = await loadStaticPublishedSongs();
        const orderedStaticSongs = sortSongs(staticSongs, orderBy);
        return numericLimit ? orderedStaticSongs.slice(0, numericLimit) : orderedStaticSongs;
      }
    } catch (error) {
      logger.error('Erro ao carregar músicas desde Supabase:', error);
      // Supabase-only: pas de fallback local
      try {
        const staticSongs = await loadStaticPublishedSongs();
        const orderedStaticSongs = sortSongs(staticSongs, orderBy);
        return numericLimit ? orderedStaticSongs.slice(0, numericLimit) : orderedStaticSongs;
      } catch (staticError) {
        logger.error('❌ Fallback statique indisponible:', staticError);
        return [];
      }
    }
  },

  get: async (id) => {
    try {
      if (useSupabase) {
        return await supabaseSongService.get(id);
      }
    } catch (error) {
      logger.error('Erro ao carregar música:', error);
      try {
        const staticSongs = await loadStaticPublishedSongs();
        return staticSongs.find((song) => String(song.id) === String(id)) || null;
      } catch (staticError) {
        logger.error('Fallback statique indisponible:', staticError);
        return null;
      }
    }
  },

  _getCurrentUncached: async () => {
    try {
      // Forcer l'utilisation de Supabase si disponible
      if (useSupabase) {
        const supabaseSong = await supabaseSongService.getCurrent();
        
        if (supabaseSong) {
          return supabaseSong;
        }
      }
      
      // Supabase-only: pas de fallback local
      devLog('⚠️ Supabase indisponible ou sans données');
      const staticSongs = await loadStaticPublishedSongs();
      return sortSongs(staticSongs, '-release_date')[0] || null;
      
    } catch (error) {
      logger.error('Erro ao carregar música atual:', error);
      try {
        const staticSongs = await loadStaticPublishedSongs();
        return sortSongs(staticSongs, '-release_date')[0] || null;
      } catch (staticError) {
        logger.error('Fallback statique indisponible:', staticError);
        return null;
      }
    }
  },

  getByYouTubeUrl: async (youtubeUrl) => {
    try {
      return await supabaseSongService.getByYouTubeUrl(youtubeUrl);
    } catch (error) {
      logger.error('❌ Erreur recherche par youtube_url:', error);
      return null;
    }
  },

  create: async (songData) => {
    try {
      // Forcer l'utilisation de Supabase
      devLog('☁️ Création via Supabase...');
      const result = await supabaseSongService.create(songData);
      devLog('✅ Création Supabase réussie:', result);
      return result;
    } catch (error) {
      logger.error('❌ ERREUR CRÉATION SUPABASE:', error);
      logger.error('❌ Message:', error.message);
      logger.error('❌ Code:', error.code);
      logger.error('❌ Details:', error.details);
      logger.error('❌ Hint:', error.hint);
      if (error.existingSong) {
        logger.error('❌ Chanson existante:', error.existingSong);
      }
      throw error;
    }
  },

  update: async (id, updates) => {
    try {
      // Forcer l'utilisation de Supabase
      devLog('☁️ Mise à jour via Supabase...');
      devLog('📋 Données à mettre à jour:', { id, updates });
      devLog('🔍 Type de l\'ID:', typeof id);
      devLog('🔍 Valeur de l\'ID:', id);
      
      devLog('🔄 Appel de supabaseSongService.update...');
      
      // Pas de fallback : si Supabase renvoie une erreur, on la laisse remonter
      const result = await supabaseSongService.update(id, updates);
      devLog('✅ Résultat de la mise à jour Supabase:', result);
      
      // Synchronisation localStorage supprimée - on utilise uniquement Supabase
      devLog('✅ Mise à jour Supabase réussie - pas de synchronisation localStorage nécessaire');
      
      return result;
    } catch (error) {
      logger.error('❌ ERREUR SUPABASE DÉTAILLÉE:', error);
      logger.error('❌ Message d\'erreur:', error.message);
      logger.error('❌ Code d\'erreur:', error.code);
      logger.error('❌ Détails de l\'erreur:', error.details);
      logger.error('❌ Hint:', error.hint);
      logger.error('❌ Stack trace:', error.stack);
      logger.error('❌ Erreur complète:', JSON.stringify(error, null, 2));
      
      // NE PAS faire de fallback localStorage - forcer l'erreur
      logger.error('❌ ÉCHEC DE LA MISE À JOUR SUPABASE - PAS DE FALLBACK');
      throw error; // Laisser l'erreur remonter sans la transformer
    }
  },

  delete: async (id) => {
    try {
      // Forcer l'utilisation de Supabase - PAS DE FALLBACK
      devLog('☁️ Suppression via Supabase...');
      const result = await supabaseSongService.delete(id);
      devLog('✅ Suppression Supabase réussie:', result);
      return result;
    } catch (error) {
      logger.error('❌ ERREUR SUPPRESSION SUPABASE:', error);
      logger.error('❌ Message:', error.message);
      logger.error('❌ Code:', error.code);
      // NE PAS faire de fallback localStorage - forcer l'erreur
      throw error;
    }
  },

  search: async (query) => {
    try {
      if (useSupabase) {
        return await supabaseSongService.search(query);
      }
    } catch (error) {
      logger.error('Erro ao pesquisar músicas:', error);
      return [];
    }
  },

  getByStatus: async (status) => {
    try {
      if (useSupabase) {
        return await supabaseSongService.getByStatus(status);
      }
    } catch (error) {
      logger.error('Erro ao carregar músicas por status:', error);
      return [];
    }
  },

  getByMonth: async (year, month) => {
    try {
      if (useSupabase) {
        return await supabaseSongService.getByMonth(year, month);
      }
    } catch (error) {
      logger.error('Erro ao carregar músicas por mês:', error);
      return [];
    }
  },

  getBySlug: async (slug) => {
    try {
      if (useSupabase) {
        // ✅ OPTIMISÉ : Requête directe par slug au lieu de charger toute la table
        const song = await supabaseSongService.getBySlug(slug);
        if (song) {
          return song;
        }
      }
      const staticSongs = await loadStaticPublishedSongs();
      return staticSongs.find((song) => song.slug === slug) || null;
    } catch (error) {
      logger.error('Erro ao carregar música por slug:', error);
      try {
        const staticSongs = await loadStaticPublishedSongs();
        return staticSongs.find((song) => song.slug === slug) || null;
      } catch (staticError) {
        logger.error('Fallback statique indisponible:', staticError);
        throw error;
      }
    }
  }
};

export const AdventSong = {
  list: async (orderBy = '-release_date', limit = 25) => {
    try {
      if (useSupabase) {
        // Récupérer les chansons de décembre ou publiées
        const currentYear = new Date().getFullYear();
        let decemberSongs = await supabaseSongService.getByMonth(currentYear, 12);
        if (!Array.isArray(decemberSongs) || decemberSongs.length === 0) {
          decemberSongs = await supabaseSongService.getByMonth(currentYear - 1, 12);
        }
        const publishedSongs = (decemberSongs || []).filter(song => song?.status === 'published');
        const sortedSongs = publishedSongs.sort((a, b) => new Date(b.release_date) - new Date(a.release_date));
        return limit ? sortedSongs.slice(0, limit) : sortedSongs;
      } else {
        // Fallback localStorage
        const songs = localStorageService.songs.getAll();
        const adventSongs = songs.filter(song => {
          const releaseDate = new Date(song.release_date);
          const month = releaseDate.getMonth();
                  return month === 11 || song.status === 'published';
        });
        
        const sortedSongs = adventSongs.sort((a, b) => new Date(b.release_date) - new Date(a.release_date));
        return limit ? sortedSongs.slice(0, limit) : sortedSongs;
      }
    } catch (error) {
      logger.error('Erro ao carregar músicas do calendário do advento:', error);
      // Fallback localStorage
      const songs = localStorageService.songs.getAll();
      const adventSongs = songs.filter(song => {
        const releaseDate = new Date(song.release_date);
        const month = releaseDate.getMonth();
        return month === 11 || song.status === 'published';
      });
      
      const sortedSongs = adventSongs.sort((a, b) => new Date(b.release_date) - new Date(a.release_date));
      return limit ? sortedSongs.slice(0, limit) : sortedSongs;
    }
  }
};

export const User = null;

// ===== FONCTIONS UTILITAIRES =====
export const switchToSupabase = async () => {
  const success = await detectStorageMode();
  if (success) {
    devLog('✅ Passage en mode Supabase activé');
  } else {
          devLog('❌ Impossible de passer en mode Supabase');
  }
  return success;
};

export const switchToLocalStorage = () => {
  useSupabase = false;
      devLog('📱 Passage en mode localStorage activé');
  return true;
};

export const getCurrentStorageMode = () => currentStorageMode;

export const isSupabaseAvailable = () => {
  return useSupabase;
};

// Implémentations réelles, derrière le partage des requêtes en cours.
function listSongs(orderBy, limit) {
  return Song._listUncached(orderBy, limit);
}
function getCurrentSong() {
  return Song._getCurrentUncached();
}
