/**
 * Petites copies des images de chansons, pour l'app sans internet (lancé après vite build).
 *
 * Les images du site viennent de YouTube : elles disparaissent hors ligne. Ce script en
 * range une version légère dans dist/offline/posters/<id>.webp. Le service worker
 * (public/sw.js) ne les sert QUE sans réseau : rien ne change en ligne.
 *
 * Rien ici ne doit bloquer une mise en ligne : une image absente est signalée, puis ignorée.
 */
const fs = require('fs');
const path = require('path');

const VIDEO_ID = /(?:youtu\.be\/|\/shorts\/|\/embed\/|[?&]v=)([\w-]{11})/;
const videoId = (url) => VIDEO_ID.exec(String(url || ''))?.[1] || null;
const PARALLEL = 6;
const GIVE_UP_AFTER = 6; // échecs sans aucune réussite : YouTube est injoignable d'ici

function listPosters(songs) {
  const posters = new Map();
  for (const song of songs) {
    const short = /\/shorts\//.test(song.youtube_music_url || '') ? videoId(song.youtube_music_url) : null;
    const full = videoId(song.youtube_url) || (short ? null : videoId(song.youtube_music_url));
    // `oar2` : miniature verticale du Short.
    if (short) posters.set(short, { id: short, sources: ['oar2', 'hqdefault'], width: 360 });
    if (full && !posters.has(full)) posters.set(full, { id: full, sources: ['mqdefault'], width: 320 });
  }
  return [...posters.values()];
}

async function download({ id, sources, width }, { outDir, fetchImpl, sharp }) {
  for (const source of sources) {
    const response = await fetchImpl(`https://i.ytimg.com/vi/${id}/${source}.jpg`, { signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!response?.ok) continue;
    try {
      const image = sharp(Buffer.from(await response.arrayBuffer()));
      // YouTube répond parfois 200 avec une vignette grise de 120 px.
      if (((await image.metadata()).width || 0) < 200) continue;
      await image.resize({ width, withoutEnlargement: true }).webp({ quality: 55 }).toFile(path.join(outDir, `${id}.webp`));
      return true;
    } catch { /* image illisible : on essaie la suivante */ }
  }
  return false;
}

async function generateOfflinePosters({ distDir, songs, fetchImpl = fetch, sharp = require('sharp') }) {
  const outDir = path.join(distDir, 'offline', 'posters');
  fs.mkdirSync(outDir, { recursive: true });
  const queue = listPosters(songs);
  const total = queue.length;
  let done = 0;
  let failed = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (queue.length && !(done === 0 && failed >= GIVE_UP_AFTER)) {
      if (await download(queue.shift(), { outDir, fetchImpl, sharp })) done += 1;
      else failed += 1;
    }
  }));
  return { done, total };
}

module.exports = { generateOfflinePosters, listPosters };

if (require.main === module) {
  const root = path.join(__dirname, '..');
  Promise.resolve()
    .then(() => generateOfflinePosters({
      distDir: path.join(root, 'dist'),
      songs: JSON.parse(fs.readFileSync(path.join(root, 'content', 'songs.json'), 'utf8')),
    }))
    .then(({ done, total }) => {
      if (done < total) console.log(`::warning::Images hors ligne : ${done} sur ${total} (YouTube injoignable pour les autres).`);
      else console.log(`✅ Images hors ligne : ${done}.`);
    })
    .catch((error) => console.log(`::warning::Images hors ligne non générées : ${error.message}`));
}
