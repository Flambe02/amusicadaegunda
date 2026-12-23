const escape = (s = '') => {
  if (!s) return '';
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const json = (obj) => JSON.stringify(obj, null, 2);
const { SITE_URL, ENTITY_ID, entityJsonLd, websiteEntityJsonLd, verificationMetaTags } = require('./seo-entity.cjs');
const SONG_GENRE = require('./seo.config.json').brand.genre;

/**
 * Liens vers les pages principales, au bas de chaque page statique. Sans eux, /karaoke/,
 * /tv/ et /apprendre/ n'étaient liées que par des menus qui ont besoin de JavaScript.
 */
const SITE_NAV = [
  ['/musica/', 'Todas as músicas'],
  ['/karaoke/', 'Karaokê'],
  ['/roda/', 'Roda'],
  ['/tv/', 'Karaokê na TV'],
  ['/apprendre/', 'Aprender português'],
  ['/guia/', 'O que é paródia musical'],
  ['/sobre/', 'Sobre'],
  ['/sugerir/', 'Sugira uma notícia'],
  ['/privacy/', 'Privacidade'],
];
function siteNavHtml() {
  const links = SITE_NAV.map(([href, label]) => `<a href="https://www.amusicadasegunda.com${href}" style="color: #2563eb;">${label}</a>`).join(' · ');
  return `\n<nav aria-label="Páginas do site" style="max-width: 1200px; margin: 0 auto; padding: 0 1rem 2rem; font-family: sans-serif; font-size: 0.9rem;">${links}</nav>\n`;
}

function baseHtml({ lang = 'pt-BR', title, desc, url, image, imageWidth = null, imageHeight = null, ogType = 'website', robots = 'index, follow', body = '', jsonld = [], scripts = { js: '', css: '', pwa: '' }, publishedTime = null, articleSection = null }) {
  const ga4Block = `
<!-- Google tag (GA4) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-SKRKX4N8XS"></script>
<script>
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'G-SKRKX4N8XS', { send_page_view: false });
</script>
<!-- Google Tag Manager -->
<link rel="preconnect" href="https://www.googletagmanager.com">
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-PQTFJ3C3');</script>
<!-- End Google Tag Manager -->
<!-- Metricool -->
<script>function loadScript(a){var b=document.getElementsByTagName("head")[0],c=document.createElement("script");c.type="text/javascript",c.src="https://tracker.metricool.com/resources/be.js",c.onreadystatechange=a,c.onload=a,b.appendChild(c)}loadScript(function(){beTracker.t({hash:"986e8ab34d58c474dc4a0a3d51de41d6"})});</script>`;

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escape(title)}</title>
<meta name="description" content="${escape(desc)}"/>
<link rel="canonical" href="${url}"/>
<meta name="robots" content="${escape(robots)}" />
${verificationMetaTags()}
${ga4Block}
<!-- Open Graph -->
<meta property="og:title" content="${escape(title)}"/>
<meta property="og:description" content="${escape(desc)}"/>
<meta property="og:type" content="${ogType}"/>
<meta property="og:url" content="${url}"/>
${image ? `<meta property="og:image" content="${image}"/>${imageWidth && imageHeight ? `\n<meta property="og:image:width" content="${imageWidth}"/>\n<meta property="og:image:height" content="${imageHeight}"/>` : ''}` : ''}
${publishedTime ? `<meta property="article:published_time" content="${publishedTime}"/>` : ''}
${articleSection ? `<meta property="article:section" content="${escape(articleSection)}"/>` : ''}

<!-- Twitter -->
<meta name="twitter:card" content="summary_large_image"/>
<meta name="twitter:title" content="${escape(title)}"/>
<meta name="twitter:description" content="${escape(desc)}"/>
${image ? `<meta name="twitter:image" content="${image}"/>` : ''}

<!-- RSS -->
<link rel="alternate" type="application/rss+xml" title="A Música da Segunda — Paródias Musicais" href="https://www.amusicadasegunda.com/feed.xml"/>

${jsonld.map(obj => `<script type="application/ld+json">\n${json(obj)}\n</script>`).join('\n')}

${scripts.css ? scripts.css : ''}
${scripts.js ? scripts.js : ''}
</head>
<body>
<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-PQTFJ3C3"
height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->
<div id="root">${body ? `${body}${siteNavHtml()}` : ''}</div>
<noscript>Este site requer JavaScript para interação total.</noscript>
${scripts.pwa ? scripts.pwa : ''}
</body>
</html>`;
}

// JSON-LD factories
// L'entité (MusicGroup) et le site : une seule définition, dans seo-entity.cjs. Les
// anciens arguments sont ignorés — toutes les pages décrivent la même entité.
function orgJsonLd() {
  return entityJsonLd();
}

function websiteJsonLd({ url, search } = {}) {
  const obj = websiteEntityJsonLd();
  if (search?.enabled) {
    obj.potentialAction = {
      "@type": "SearchAction",
      "target": `${url}${search.target}?${search.param}={search_term_string}`,
      "query-input": "required name=search_term_string"
    };
  }
  return obj;
}

function playlistJsonLd({ name, url, image, tracks = [] }) {
  const schema = {
    "@context": "https://schema.org",
    "@type": "MusicPlaylist",
    "name": name,
    "url": url,
    "description": "Playlist completa com todas as paródias musicais inteligentes sobre as notícias do Brasil.",
    "author": { "@type": "MusicGroup", "@id": ENTITY_ID, "name": "A Música da Segunda", "url": `${SITE_URL}/` },
    "genre": SONG_GENRE,
    "inLanguage": "pt-BR",
    "numTracks": tracks.length
  };
  
  if (image) schema.image = image;
  
  if (tracks.length > 0) {
    schema.track = tracks.map(track => ({
      "@type": "MusicRecording",
      "name": track.name,
      "url": track.url,
      "byArtist": { "@type": "MusicGroup", "@id": ENTITY_ID, "name": "A Música da Segunda" }
    }));
  }
  
  return schema;
}

// Pas de `duration` : la durée réelle des chansons n'est pas connue (l'ancienne valeur
// « PT3M » était une valeur par défaut, fausse pour presque toutes).
function musicRecordingJsonLd({ name, url, datePublished, audioUrl, image, inLanguage, description, keywords, about, newsUrl, sameAs = [] }) {
  const obj = {
    "@context": "https://schema.org",
    "@type": "MusicRecording",
    "name": name,
    "url": url,
    "genre": SONG_GENRE,
    "inLanguage": inLanguage || "pt-BR",
    // La même entité que sur l'accueil et la page Sobre.
    "byArtist": { "@type": "MusicGroup", "@id": ENTITY_ID, "name": "A Música da Segunda", "url": `${SITE_URL}/` }
  };

  if (datePublished) obj.datePublished = datePublished;
  if (description) obj.description = description;
  if (image) obj.image = image;
  if (Array.isArray(keywords) && keywords.length > 0) obj.keywords = keywords;
  if (about) obj.about = about;
  // L'actualité dont parle la chanson.
  if (newsUrl) obj.citation = newsUrl;
  // La même chanson sur Spotify, Apple Music et YouTube.
  if (Array.isArray(sameAs) && sameAs.length > 0) obj.sameAs = sameAs;
  
  // ✅ potentialAction avec ListenAction pour Spotify/YouTube
  if (audioUrl) {
    obj.audio = audioUrl;
    obj.potentialAction = {
      "@type": "ListenAction",
      "target": {
        "@type": "EntryPoint",
        "urlTemplate": audioUrl,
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
    };
  }
  
  return obj;
}

function videoObjectJsonLd({ name, description, uploadDate, duration, videoId, pageUrl, thumbnailUrl }) {
  const youtubeUrls = buildYouTubeUrls(videoId);
  if (!youtubeUrls) return null;

  const obj = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    "name": name || videoId,
    "description": description || name || 'Video musical',
    "thumbnailUrl": [thumbnailUrl || youtubeUrls.thumbnailUrl],
    "uploadDate": uploadDate || new Date().toISOString().slice(0, 10),
    "embedUrl": youtubeUrls.embedUrl,
    "contentUrl": youtubeUrls.contentUrl,
    "inLanguage": "pt-BR",
    "isFamilyFriendly": true
  };

  if (duration) obj.duration = duration;
  if (pageUrl) obj.mainEntityOfPage = pageUrl;

  return obj;
}

function breadcrumbsJsonLd({ songName, songUrl }) {
  // ✅ Normaliser le slug en nom lisible si songName est manquant
  // Extrait le slug depuis l'URL si nécessaire
  const normalizeSlugToName = (url) => {
    if (!url) return 'Música';
    const slugMatch = url.match(/\/musica\/([^\/]+)/);
    if (slugMatch) {
      const slug = slugMatch[1].replace(/\/$/, ''); // Enlever trailing slash
      return slug
        .split('-')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(' ');
    }
    return 'Música';
  };

  // ✅ Fallback robuste : songName → slug normalisé depuis URL → "Música" par défaut
  // Garantit que "name" n'est JAMAIS vide ou undefined
  const itemName = songName || normalizeSlugToName(songUrl) || 'Música';

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Início",
        "item": "https://www.amusicadasegunda.com/"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "Músicas",
        "item": "https://www.amusicadasegunda.com/musica/"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": itemName,
        "item": songUrl
      }
    ]
  };
}

/**
 * Extract YouTube video ID from various URL formats
 * @param {string} url - YouTube URL or video ID
 * @returns {string|null} - YouTube video ID or null if not found
 */
function extractYouTubeId(url) {
  if (!url || typeof url !== 'string') return null;
  
  try {
    // YouTube Shorts
    const shortsMatch = url.match(/(?:youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/);
    if (shortsMatch) return shortsMatch[1];
    
    // YouTube watch, embed, v/, youtu.be
    const videoMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (videoMatch) return videoMatch[1];
    
    // music.youtube.com/watch?v=
    const musicMatch = url.match(/music\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})/);
    if (musicMatch) return musicMatch[1];
    
    // Playlist URL with video ID (list=...&v=VIDEO_ID)
    const playlistVideoMatch = url.match(/[?&]v=([A-Za-z0-9_-]{11})/);
    if (playlistVideoMatch) return playlistVideoMatch[1];
    
    // Raw video ID (11 characters)
    if (/^[A-Za-z0-9_-]{11}$/.test(url.trim())) return url.trim();
    
    return null;
  } catch {
    return null;
  }
}

/**
 * Build YouTube URLs from video ID
 * @param {string} videoId - YouTube video ID
 * @returns {Object|null} - Object with contentUrl, embedUrl, thumbnailUrl or null if invalid
 */
function buildYouTubeUrls(videoId) {
  if (!videoId || typeof videoId !== 'string') return null;
  
  // Validate video ID format (11 characters)
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  
  return {
    contentUrl: `https://www.youtube.com/watch?v=${videoId}`, // Direct URL (required by Google)
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`, // Embed URL
    thumbnailUrl: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg` // HD thumbnail
  };
}


module.exports = {
  baseHtml,
  orgJsonLd,
  websiteJsonLd,
  playlistJsonLd,
  musicRecordingJsonLd,
  videoObjectJsonLd,
  breadcrumbsJsonLd,
  extractYouTubeId,
  buildYouTubeUrls
};

