// « Sugira uma notícia » : table news_suggestions (supabase/migrations/20261223120000).
import { supabase } from '@/lib/supabase';

export async function sendSuggestion({ message, link }) {
  // Sans .select() : le visiteur a le droit d'écrire, pas de lire.
  const { error } = await supabase.from('news_suggestions').insert({ message: message.trim(), link: link?.trim() || null });
  if (error) throw error;
}

export async function listSuggestions() {
  const { data, error } = await supabase
    .from('news_suggestions').select('id,message,link,created_at').order('created_at', { ascending: false }).limit(200);
  if (error) throw error;
  return data || [];
}

export async function deleteSuggestion(id) {
  const { error } = await supabase.from('news_suggestions').delete().eq('id', id);
  if (error) throw error;
}
