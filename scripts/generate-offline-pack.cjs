/**
 * dist/offline-pack.json : tout ce que le service worker garde pour l'app sans internet
 * (public/sw.js, `prepareOffline`). Lancé après le build et generate-offline-posters.
 *
 *   files   le code et les styles de l'app, sans l'admin (une dizaine de pages) ;
 *   images  la mascote et le logo ;
 *   posters les petites copies des images de chansons.
 */
const fs = require('fs');
const path = require('path');

// L'admin n'a pas d'usage hors ligne et pèse près d'un quart du code.
const ADMIN_ONLY = /^(?:ProtectedAdmin|Login|YoutubeTest|YoutubeSimple)-/;
const IMAGES = [
  '/images/caipivara-3d-480.webp',
  '/images/caipivara-3d-960.webp',
  '/images/caipivara-3d-head-128.webp',
  '/images/caipivara-3d-head-256.webp',
  '/images/caipivara-square-96.webp',
  '/images/caipivara-square-192.webp',
  '/images/caipivara-square-384.webp',
  '/images/2026-logo-192.webp',
  '/images/2026-logo-384.webp',
  '/videos/caipivara/caipivara-idle-poster.webp',
  '/mascot/catalog.json',
];

const list = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);

function buildOfflinePack(distDir) {
  return {
    files: list(path.join(distDir, 'assets'))
      .filter((name) => /\.(?:js|css|woff2)$/.test(name) && !ADMIN_ONLY.test(name))
      .map((name) => `/assets/${name}`),
    images: IMAGES.filter((url) => fs.existsSync(path.join(distDir, url))),
    posters: list(path.join(distDir, 'offline', 'posters')).map((name) => `/offline/posters/${name}`),
  };
}

module.exports = { buildOfflinePack };

if (require.main === module) {
  const distDir = path.join(__dirname, '..', 'dist');
  const pack = buildOfflinePack(distDir);
  fs.writeFileSync(path.join(distDir, 'offline-pack.json'), JSON.stringify(pack), 'utf8');
  console.log(`✅ offline-pack.json : ${pack.files.length} fichiers, ${pack.posters.length} images de chansons.`);
}
