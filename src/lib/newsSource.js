// Lien de l'actualité d'une chanson (colonne facultative `songs.news_url`).
// Sans import : lu aussi par scripts/generate-stubs.cjs.
/** { url, label } avec le nom de domaine comme libellé ; null si le lien n'est pas http(s). */
export function newsSource(song) {
  try {
    const url = new URL(String(song?.news_url || '').trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return { url: url.href, label: url.hostname.replace(/^www\./, '') };
  } catch {
    return null;
  }
}
