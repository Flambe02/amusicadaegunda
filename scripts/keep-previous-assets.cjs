/**
 * Garde en ligne les fichiers JS/CSS de la version précédente (lancé par la CI après le build).
 *
 * GitHub Pages remplace tout le site d'un coup, mais les navigateurs gardent la page HTML
 * 10 minutes (max-age=600). Pendant ce temps, l'ancienne page réclamait des fichiers
 * supprimés : écran noir sur téléphone et dans l'app installée (constaté le 2026-12-23).
 *
 * assets-list.json ne liste que les fichiers de CE build : une seule version est gardée.
 * Rien ici ne doit bloquer une mise en ligne : tout échec est signalé, puis ignoré.
 */
const fs = require('fs');
const path = require('path');

const SITE = 'https://www.amusicadasegunda.com';
const ASSET = /^\/assets\/[\w.-]+\.(?:js|css)$/;

async function keepPreviousAssets({ distDir, site = SITE, fetchImpl = fetch }) {
  const assetsDir = path.join(distDir, 'assets');
  const own = fs.readdirSync(assetsDir).map((name) => `/assets/${name}`).filter((url) => ASSET.test(url)).sort();
  fs.writeFileSync(path.join(distDir, 'assets-list.json'), JSON.stringify({ assets: own }), 'utf8');

  const get = (url) => fetchImpl(`${site}${url}`, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
  let previous = null;
  // sw-assets.json : la version en ligne avant ce script n'a pas encore d'assets-list.json.
  for (const list of ['/assets-list.json', '/sw-assets.json']) {
    const response = await get(list).catch(() => null);
    if (!response?.ok) continue;
    previous = (await response.json().catch(() => null))?.assets;
    if (Array.isArray(previous)) break;
  }
  if (!Array.isArray(previous)) return { kept: 0, failed: 0, listed: false };

  const missing = previous.filter((url) => ASSET.test(url) && !own.includes(url));
  const results = await Promise.all(missing.map(async (url) => {
    try {
      const response = await get(url);
      if (!response.ok) return false;
      fs.writeFileSync(path.join(distDir, url), Buffer.from(await response.arrayBuffer()));
      return true;
    } catch {
      return false;
    }
  }));
  const kept = results.filter(Boolean).length;
  return { kept, failed: results.length - kept, listed: true };
}

module.exports = { keepPreviousAssets };

if (require.main === module) {
  keepPreviousAssets({ distDir: path.join(__dirname, '..', 'dist') })
    .then(({ kept, failed, listed }) => {
      if (!listed) console.log('::warning::Liste des fichiers en ligne introuvable : version précédente non gardée.');
      else console.log(`✅ Version précédente : ${kept} fichier(s) gardé(s) en ligne, ${failed} échec(s).`);
    })
    .catch((error) => console.log(`::warning::Version précédente non gardée : ${error.message}`));
}
