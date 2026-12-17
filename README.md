# Spelbox — site web + serveur

## Prérequis
- Node.js 22.13 ou plus récent (le projet utilise `node:sqlite`).
- Git et un compte GitHub.
- Un hébergement Node.js avec stockage persistant pour `spelbox.db`.

## Lancer en local
```bash
npm start
```
Puis ouvrir http://localhost:3000

## Créer le compte propriétaire
À faire une seule fois, sur le serveur :
```bash
OWNER_EMAIL="ton-adresse@example.com" OWNER_PASSWORD="un-mot-de-passe-long-et-unique" npm run create-owner
```
Ne partage jamais ce mot de passe dans GitHub ou dans une conversation.

## GitHub : mettre le projet dans ton dépôt
1. Décompresse `spelbox-complet.zip`.
2. Ouvre ton dépôt GitHub.
3. Choisis **Add file → Upload files**.
4. Envoie tous les fichiers et dossiers du projet (y compris `public/`), puis clique sur **Commit changes**.
5. Le fichier `.gitignore` empêche d'envoyer la base SQLite et les secrets.

Avec Git :
```bash
git init
git add .
git commit -m "Initial Spelbox website"
git branch -M main
git remote add origin https://github.com/TON-COMPTE/TON-DEPOT.git
git push -u origin main
```

## Déploiement
Héberge sur un service compatible Node.js 22.13+. Commande : `npm start`.
Configure `NODE_ENV=production`, `PORT` si nécessaire et `DB_PATH` vers un volume persistant. Active HTTPS. Crée le propriétaire via la commande ci-dessus.

## Variables d’environnement
Voir `.env.example` (le fichier n’est pas chargé tout seul : saisir les variables chez l’hébergeur). `TMDB_TOKEN` (jeton de lecture v4) active films, séries et documentaires. `TRUST_PROXY=1` seulement derrière un proxy.

## APK Android (application WebView)
1. Déployer le site en HTTPS.
2. GitHub : Settings → Secrets and variables → Actions → Variables → `SPELBOX_URL`.
3. Actions → CI → Run workflow, puis télécharger `spelbox-apk` (APK de test, non signé pour le Play Store).

Envoyer le projet avec `git push` : l’envoi par le navigateur peut omettre le dossier `.github`.

## Terminé
Comptes, sessions, rôles ; favoris, historique, reprise ; filtres, pagination ; ajout, modification, suppression ; sources HLS/MP4 ; utilisateurs, journal ; synchronisation et doublons.

Ajouté ensuite : recherche tolérante aux fautes, saisons/épisodes des vidéos, changement et réinitialisation du mot de passe, commentaires, paramètres, statistiques, import progressif, source MyAnimeList (`MAL_CLIENT_ID`).

## APK signé
`keytool -genkeypair -keystore release.jks -alias spelbox -keyalg RSA -keysize 2048 -validity 10000`, puis secrets GitHub `KEYSTORE_BASE64` (`base64 -w0 release.jks`) et `KEYSTORE_PASSWORD`. Conservez ce fichier hors du dépôt.

Application Android native (catalogue, connexion, favoris, historique, lecteur ; « Site web » pour l’administration). E-mail de récupération via Resend (`RESEND_API_KEY`, `MAIL_FROM`, `PUBLIC_URL`). Titres d’épisodes importables depuis la fiche (administrateur).

## Non vérifié
Compilation de l’APK, interface sur appareil, envoi réel d’e-mails et appels aux API externes.
