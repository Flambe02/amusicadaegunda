/**
 * SEO JSON-LD helpers for Música da Segunda
 * Provides structured data for songs and navigation
 */

import seoConfig from '../../scripts/seo.config.json';
import { extractYouTubeId as extractYouTubeIdFromUtils } from '@/lib/utils';

const CANONICAL_HOST = 'https://www.amusicadasegunda.com';

/** Identifiant de l'entité « A Música da Segunda » (le même que dans le HTML statique). */
export const ENTITY_ID = `${seoConfig.siteUrl}/#organization`;
const SONG_GENRE = seoConfig.brand.genre;

/**
 * Generate MusicRecording JSON-LD schema for individual songs
 * @param {Object} params
 * @param {string} params.title - Song title
 * @param {string} params.slug - Song slug
 * @param {string} [params.datePublished] - Publication date (ISO format)
 * @param {string} [params.image] - Song image URL
 * @param {string} [params.byArtist] - Artist name
 * @param {string} [params.description] - Song description
 * @param {string[]} [params.streamingUrls] - Array of URLs for streaming platforms
 * @returns {Object} JSON-LD schema object
 */
export function musicRecordingJsonLd({
  title,
  slug,
  datePublished,
  image,
  byArtist = 'A Música da Segunda',
  description,
  keywords,
  about,
  newsUrl,
  streamingUrls = []
}) {
  const url = `${CANONICAL_HOST}/musica/${slug}/`;

  const schema = {
    "@context": "https://schema.org",
    "@type": "MusicRecording",
    "name": title || slug,
    // La même entité que dans les pages statiques (scripts/seo-entity.cjs).
    "byArtist": { "@type": "MusicGroup", "@id": ENTITY_ID, "name": byArtist, "url": `${CANONICAL_HOST}/` },
    "datePublished": datePublished || new Date().toISOString().slice(0, 10),
    "inLanguage": "pt-BR",
    "url": url,
    "genre": SONG_GENRE,
    ...(image ? { "image": image } : {}),
    ...(description ? { "description": description } : {}),
    ...(Array.isArray(keywords) && keywords.length > 0 ? { "keywords": keywords } : {}),
    ...(about ? { "about": about } : {}),
    // L'actualité dont parle la chanson.
    ...(newsUrl ? { "citation": newsUrl } : {})
  };

  // Ajoute les liens sameAs s'ils existent
  const validUrls = streamingUrls.filter(u => u && typeof u === 'string');
  if (validUrls.length > 0) {
    schema.sameAs = validUrls;
  }

  // ✅ Ajoute potentialAction avec ListenAction pour chaque plateforme de streaming
  if (validUrls.length > 0) {
    schema.potentialAction = validUrls.map(streamUrl => ({
      "@type": "ListenAction",
      "target": {
        "@type": "EntryPoint",
        "urlTemplate": streamUrl,
        "actionPlatform": [
          "http://schema.org/DesktopWebPlatform",
          "http://schema.org/MobileWebPlatform",
          "http://schema.org/IOSPlatform",
          "http://schema.org/AndroidPlatform"
        ]
      },
      "expectsAcceptanceOf": {
        "@type": "Offer",
        "category": "free",
        "availabilityStarts": datePublished || new Date().toISOString().slice(0, 10)
      }
    }));
  }

  return schema;
}

/**
 * Generate BreadcrumbList JSON-LD schema for song pages
 * @param {Object} params
 * @param {string} [params.title] - Song title (optional, will use slug normalization if missing)
 * @param {string} params.slug - Song slug (required)
 * @returns {Object} JSON-LD schema object
 */
export function breadcrumbsJsonLd({ title, slug }) {
  // ✅ Normaliser le slug en nom lisible (ex: "mon-slug-test" → "Mon Slug Test")
  const normalizeSlugToName = (slug) => {
    if (!slug || typeof slug !== 'string') return 'Música';
    return slug
      .split('-')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  };

  // ✅ Fallback robuste : title → slug normalisé → "Música" par défaut
  // Garantit que "name" n'est JAMAIS vide ou undefined
  const itemName = title || normalizeSlugToName(slug) || 'Música';

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { 
        "@type": "ListItem", 
        "position": 1, 
        "name": "Início", 
        "item": `${CANONICAL_HOST}/` 
      },
      { 
        "@type": "ListItem", 
        "position": 2, 
        "name": "Músicas",
        "item": `${CANONICAL_HOST}/musica/`
      },
      {
        "@type": "ListItem", 
        "position": 3, 
        "name": itemName,
        "item": `${CANONICAL_HOST}/musica/${slug}/`
      }
    ]
  };
}

/**
 * Generate MusicPlaylist JSON-LD schema for playlist pages
 * @param {Object} params
 * @param {Array} params.tracks - Array of track objects {title, slug, artist, datePublished}
 * @param {string} [params.playlistName] - Name of the playlist
 * @param {string} [params.description] - Playlist description
 * @returns {Object} JSON-LD schema object
 */
export function musicPlaylistJsonLd({ 
  tracks = [],
  playlistName = 'A Música da Segunda - Todas as Músicas',
  description = 'Playlist completa com todas as paródias musicais de A Música da Segunda. Nova música toda segunda-feira.'
}) {
  const url = `${CANONICAL_HOST}/musica/`;
  
  return {
    "@context": "https://schema.org",
    "@type": "MusicPlaylist",
    "name": playlistName,
    "description": description,
    "url": url,
    "author": {
      "@type": "MusicGroup",
      "name": "A Música da Segunda",
      "url": CANONICAL_HOST
    },
    "genre": SONG_GENRE,
    "inLanguage": "pt-BR",
    "numTracks": tracks.length,
    "track": tracks.map((track, index) => ({
      "@type": "MusicRecording",
      "position": index + 1,
      "name": track.title,
      "url": `${CANONICAL_HOST}/musica/${track.slug}/`,
      "byArtist": {
        "@type": "MusicGroup",
        "name": track.artist || "A Música da Segunda"
      },
      ...(track.datePublished ? { "datePublished": track.datePublished } : {})
    }))
  };
}

// VideoObject is reserved for dedicated watch pages with a single canonical video.
/**
 * Generate VideoObject JSON-LD schema for watch pages
 * @param {Object} params
 * @param {string} params.title - Video title
 * @param {string} [params.description] - Video description
 * @param {string} [params.uploadDate] - Upload/publication date (YYYY-MM-DD)
 * @param {string} [params.duration] - ISO 8601 duration (e.g. PT3M)
 * @param {string} params.videoId - YouTube video ID
 * @param {string} [params.pageUrl] - Canonical watch page URL
 * @param {string} [params.thumbnailUrl] - Optional override thumbnail URL
 * @returns {Object|null} JSON-LD schema object
 */
export function videoObjectJsonLd({
  title,
  description,
  uploadDate,
  duration,
  videoId,
  pageUrl,
  thumbnailUrl
}) {
  const youtubeUrls = buildYouTubeUrls(videoId);
  if (!youtubeUrls) return null;

  const schema = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    "name": title || videoId,
    "description": description || title || 'Video musical',
    "thumbnailUrl": [thumbnailUrl || youtubeUrls.thumbnailUrl],
    "uploadDate": uploadDate || new Date().toISOString().slice(0, 10),
    "embedUrl": youtubeUrls.embedUrl,
    "contentUrl": youtubeUrls.contentUrl,
    "inLanguage": "pt-BR",
    "isFamilyFriendly": true
  };

  if (duration && /^P(T.*|.*)$/.test(duration)) {
    schema.duration = duration;
  }

  if (pageUrl) {
    schema.mainEntityOfPage = pageUrl;
  }

  return schema;
}

export const extractYouTubeId = extractYouTubeIdFromUtils;

/**
 * Build YouTube URLs from video ID
 * @param {string} videoId - YouTube video ID
 * @returns {Object|null} - Object with contentUrl, embedUrl, thumbnailUrl or null if invalid
 */
export function buildYouTubeUrls(videoId) {
  if (!videoId || typeof videoId !== 'string') return null;
  
  // Validate video ID format (11 characters)
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  
  return {
    contentUrl: `https://www.youtube.com/watch?v=${videoId}`, // Direct URL (required by Google)
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`, // Embed URL
    thumbnailUrl: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg` // HD thumbnail
  };
}

/**
 * Retire du <head> les blocs JSON-LD STATIQUES (écrits dans le HTML de la page, donc
 * sans id) du type donné. Les blocs posés par React portent un id et ne sont pas touchés.
 * @param {string} type - @type schema.org (ex. 'MusicRecording', 'FAQPage')
 */
export function removeStaticJsonLd(type) {
  if (typeof document === 'undefined' || !type) return;
  document.head.querySelectorAll('script[type="application/ld+json"]:not([id])').forEach((script) => {
    try {
      const parsed = JSON.parse(script.textContent || 'null');
      if (parsed && [].concat(parsed['@type']).includes(type)) script.remove();
    } catch { /* bloc illisible : on n'y touche pas */ }
  });
}

/**
 * Helper to inject JSON-LD script tags into document head
 * @param {Object} schema - JSON-LD schema object
 * @param {string} [id] - Optional script ID for removal
 */
export function injectJsonLd(schema, id = null) {
  if (typeof document === 'undefined') return;
  
  try {
    // Remove existing script with same ID if provided
    if (id) {
      const existing = document.getElementById(id);
      if (existing) existing.remove();
    }
    
    // Le HTML statique de la page porte déjà un bloc du même type (sans id) : on le
    // retire, sinon la page décrit deux fois la même chose après l'hydratation.
    removeStaticJsonLd(schema['@type']);
    
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(schema, null, 2);
    if (id) script.id = id;
    
    document.head.appendChild(script);
  } catch (error) {
    console.error('Error injecting JSON-LD:', error);
  }
}

/**
 * Remove JSON-LD script by ID
 * @param {string} id - Script ID to remove
 */
export function removeJsonLd(id) {
  if (typeof document === 'undefined') return;
  
  try {
    const script = document.getElementById(id);
    if (script) script.remove();
  } catch (error) {
    console.error('Error removing JSON-LD:', error);
  }
}
