# Activer le rappel du lundi (et les suggestions, et le lien de l'actualité)

Le code est prêt. Tant que ces étapes ne sont pas faites, l'invite reste cachée et rien ne casse.

1. **SQL.** Supabase → SQL Editor : coller et exécuter `supabase/migrations/20261223120000_push_news_suggestions.sql`. Cette étape seule active aussi les suggestions et le lien de l'actualité.
2. **Clés.** Sur ton ordinateur : `npx web-push generate-vapid-keys`. Ne jamais réutiliser l'ancienne paire : sa clé privée a été exposée dans l'historique git. Ne jamais mettre la clé privée dans le dépôt ni dans un chat.
3. **Secrets.** Supabase → Edge Functions → Secrets : `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY`.
4. **Fonction.** Supabase → Edge Functions → nouvelle fonction nommée `push`, avec le contenu de `supabase/functions/push/index.ts`. Désactiver la vérification JWT (« Verify JWT ») : sinon chaque inscription est refusée.
5. **Contrôle.** `https://efnzmpzkzeuktqkghwfa.functions.supabase.co/push/config` doit répondre `"ready":true`.
6. **Essai.** Ouvrir l'app installée sur iPhone (iOS 16.4 ou plus) et sur Android, accepter l'invite, puis publier une chanson dans l'admin. L'admin affiche le nombre d'appareils prévenus.

L'avis part quand une chanson passe à « publicada » dans l'admin. Une publication programmée part seulement si l'admin est ouvert à ce moment-là.

Changer les clés plus tard : refaire l'étape 3. Aucun nouveau build. Les appareils déjà autorisés se réinscrivent à leur prochaine ouverture de l'app.

## Pourquoi ça échouait avant

- La table n'existait pas en ligne.
- Même créée, l'inscription aurait échoué : l'app relisait la ligne après l'avoir écrite, sans règle de lecture.
- La fonction n'était pas en ligne, et sa vérification JWT par défaut aurait refusé les visiteurs.
- L'admin ignorait les erreurs d'envoi.
