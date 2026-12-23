import { renderVerseImage, shareVerseImage, songPageUrl } from './verseImage';
import { getPosterCandidates, getPublicSlug } from '@/components/mobile/feed/feedMedia';

/** Les deux phrases de l'image et le message, à partir du résultat de l'écran final. */
export function buildScoreShare({ song, score, stars = null, name = null, team = false, grade = null }) {
  const title = String(song?.title || '').trim();
  const points = Number(score || 0).toLocaleString('pt-BR');
  const who = team ? 'Nossa equipe fez' : name ? `${name} fez` : 'Fiz';
  const detail = stars != null ? `${'★'.repeat(stars)}${'☆'.repeat(Math.max(0, 5 - stars))}` : grade;
  return {
    verses: [`${who} ${points} pontos no karaokê`, detail, 'Consegue fazer mais?'].filter(Boolean),
    text: `${who} ${points} pontos cantando “${title}” no karaokê. Consegue fazer mais? ${songPageUrl(getPublicSlug(song))}`,
  };
}

/** Dessine l'image du score puis ouvre le partage. Renvoie 'shared', 'downloaded' ou 'cancelled'. */
export async function shareScore(result) {
  const { verses, text } = buildScoreShare(result);
  const blob = await renderVerseImage({
    verses, title: result.song?.title, backgrounds: getPosterCandidates(result.song), quotes: false,
  });
  return shareVerseImage(blob, { fileName: `karaoke-${getPublicSlug(result.song) || 'nota'}.jpg`, text });
}
