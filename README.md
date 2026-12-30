# Une lettre pour Anna — Français ↔ Русский

Application pour apprendre le français, couplée à un bot Telegram qui recueille les demandes
d'Anna (écrites ou vocales, en russe) et les transmet à son papa.

## Contenu

- `index.html` — l'application (Mini App Telegram, fonctionne aussi dans un navigateur) :
  1. **La lettre de papa** : 20 phrases numérotées, défilement lent phrase par phrase au choix
     (boutons Lecture lente / précédent / suivant / vitesse / tout afficher + navigation par numéros),
     traduction russe sous chaque phrase, décor de Noël animé. Aucun audio ne démarre automatiquement :
     il faut cliquer sur « 🔊 Écouter ».
  2. **La famille paternelle** : six diaporamas (Papi Cricri, Mamie Jojo, Tatie Elsa,
     Papa Laurent, Cousin Thomas et Anna) avec légendes bilingues.
  3. **Les photos** : deux diaporamas (Marseille et la Martinique) avec légendes bilingues,
     navigation ◀ ▶, balayage tactile et lecture automatique au choix.
  4. **Le quiz de compréhension** : 15 questions en français, traduites en russe, avec correction
     et explications bilingues.
  5. **Les cartes-mots** : 15 flashcards avec emoji, traduction russe et phrase d'exemple
     (recto/verso, « À revoir » / « Je connais », mélange, progression).
  6. **Mes demandes** : zone de texte pour écrire une demande en russe et l'envoyer à papa.
- `bot.py` — bot Telegram (Python 3.8+, aucune dépendance externe) :
  - bouton « 📖 Ouvrir l'application » ;
  - reçoit les messages texte, vocaux, photos d'Anna et les transmet à son papa ;
  - le papa peut **répondre directement** au message transféré : sa réponse est renvoyée à Anna ;
  - enregistre les demandes dans `requests.json` et les associations dans `state.json` ;
  - reçoit les résultats du quiz et des cartes-mots envoyés par l'application ;
  - commandes : `/start`, `/id`, `/demandes` (pour le papa).

## Utiliser l'application sans serveur Python

`index.html` est une page 100 % statique et autonome (CSS et JavaScript inclus dans le fichier).
Le serveur Python local ne sert qu'à l'ouvrir via `http://127.0.0.1:…` ; **aucune fonctionnalité de
l'application n'en dépend**.

- **En local** : ouvrir directement `index.html` dans Opera (double-clic, ou glisser le fichier
  dans le navigateur). Tout fonctionne hors ligne : lettre, traduction, quiz, cartes-mots,
  progression sauvegardée, brouillon de demande, bouton « Copier ».
- **Pour Anna, à distance et dans Telegram** : déposer le dossier sur un hébergement statique HTTPS
  gratuit (GitHub Pages, Netlify, Cloudflare Pages…). Aucun serveur à maintenir ; il suffit de
  pointer `WEBAPP_URL` vers l'adresse obtenue.

Ce qui nécessite encore le bot en marche (et donc `bot.py` ou un équivalent) :

| Fonctionnalité | Sans serveur Python (fichier local) | Avec Telegram + bot en marche |
| --- | --- | --- |
| Lettre animée, audio navigateur, quiz, cartes-mots, progression | ✅ | ✅ |
| Photos et audios ajoutés dans `photos/` et `audio/` (fichiers à côté de `index.html`) | ✅ | ✅ |
| Thème Telegram, bouton « Envoyer mes résultats » | ❌ | ✅ |
| Envoi direct des demandes depuis l'application | ❌ (le bouton « Copier » reste disponible) | ✅ |
| Réception des demandes d'Anna (texte/vocal), transfert au papa et réponses | ❌ | ✅ |

## Lancer le bot

1. Créer un bot avec [@BotFather](https://t.me/BotFather) et récupérer le token.
2. Héberger `index.html` en HTTPS (GitHub Pages, Netlify, etc.).
3. Définir les variables d'environnement :
   ```bash
   export BOT_TOKEN="123456:ABC..."
   export WEBAPP_URL="https://votre-adresse/index.html"
   export ADMIN_CHAT_ID="votre_identifiant"   # envoyez /id au bot pour le connaître
   python3 bot.py
   ```
4. Dans Telegram, ouvrir le bot, envoyer `/start`, puis toucher « 📖 Ouvrir l'application ».

> `requests.json` et `state.json` sont créés automatiquement à côté de `bot.py`.

## Recevoir les demandes sans laisser son ordinateur allumé

Deux options sont prêtes dans le dossier `deploy/` :

- **Google Apps Script** (`deploy/apps-script.gs`) : le formulaire « Mes demandes » envoie le texte
  vers un Google Sheet (et éventuellement un e-mail). Fonctionne sans bot, mais pour le texte
  uniquement. Coller l'URL `/exec` dans `REQUESTS_ENDPOINT` dans `index.html`.
- **Cloudflare Worker + webhook Telegram** (`deploy/cloudflare-worker.js`) : le bot tourne en
  permanence chez Cloudflare (messages, vocaux, photos, demandes et réponses de papa). Configurer
  les variables `BOT_TOKEN`, `ADMIN_CHAT_ID`, `WEBAPP_URL`, `WEBHOOK_SECRET`, puis déclarer le
  webhook Telegram. Le binding KV `ANNA_KV` est facultatif (historique et réponses au message
  transféré) : sans lui, les réponses de papa fonctionnent via les notifications du bot.
  Le binding Workers AI `AI` est facultatif : il ajoute la traduction automatique russe ↔ français
  des textes (message d'Anna, demande depuis l'application, réponse de papa). Sans lui, le bot
  transfère les messages sans traduction. Ne pas laisser `bot.py` tourner en même temps.

## Mettre à jour le bot et forcer le rechargement dans Telegram

Telegram garde en cache les pages des Mini Apps (et le clavier du bot garde l'ancienne URL).
Après une mise à jour de `index.html` sur GitHub Pages :

1. Déployer / redémarrer `bot.py` avec le nouveau code (un seul processus doit tourner).
2. Le bot ajoute automatiquement `?v=APP_VERSION` à l'URL du bouton
   (`APP_VERSION = "2"` en haut de `bot.py`) : **incrémenter ce numéro** à chaque mise à jour
   importante de l'application (ou définir la variable d'environnement `WEBAPP_VERSION`).
3. Dans le chat Telegram avec le bot, envoyer à nouveau `/start` : le clavier est remplacé par
   le bouton pointant vers la nouvelle URL.
4. **Bouton de menu « OPEN »** : au démarrage, `bot.py` appelle `setChatMenuButton` pour le pointer
   vers l'URL versionnée. Sinon : @BotFather → `/mybots` → votre bot → *Bot Settings* →
   *Menu Button* → *Configure menu button* → saisir l'URL avec `?v=…`.
5. **Mini App « French Class For Anna »** : son URL se règle séparément dans @BotFather
   (`/myapps` → l'application → *Edit Mini App URL*, ou *Bot Settings* → *Configure Mini App*).
   Y mettre la même URL versionnée `https://…/French-Class-For-Anna/?v=2` (et non une ancienne
   adresse d'hébergement). Un bouton Telegram dont l'URL ne change pas peut rester bloqué sur une
   version en cache de la WebView.
6. Fermer complètement l'ancienne Mini App (la balayer hors de l'écran) puis rouvrir avec le bouton.

Si l'accueil du bot est encore l'ancien texte (« Ouvrir la leçon »), c'est que l'ancien processus
`bot.py` tourne toujours ou que le service n'a pas été redéployé.

## Photos des diaporamas

Les diaporamas de la famille, de Marseille et de la Martinique utilisent les photos de `photos/`
via leurs versions optimisées pour le web dans `photos/web/` (moins lourdes pour Telegram). Pour
ajouter une photo, la placer dans `photos/`, créer sa version optimisée dans `photos/web/` puis
l'ajouter au tableau `FAMILY_ALBUMS` (famille) ou `ALBUMS` (villes) en haut du `<script>` de
`index.html` avec ses légendes française et russe.

## Ajouter les photos et la voix de papa

Tout se passe dans `index.html`, en haut du `<script>` :

- **Photos** : dans l'objet `PEOPLE`, remplacer `photo: null` par le chemin de l'image, par exemple
  ```js
  papa:  { emoji: "👨", label: "Papa", photo: "photos/papa.jpg" },
  maman: { emoji: "👩", label: "Maman", photo: "photos/maman.jpg" },
  mamie: { emoji: "👵", label: "Mamie Jojo", photo: "photos/mamie-jojo.jpg" },
  tante: { emoji: "👩‍🦰", label: "Tante Elsa", photo: "photos/tante-elsa.jpg" },
  cousin:{ emoji: "👦", label: "Cousin Thomas", photo: "photos/cousin-thomas.jpg" },
  ```
  Les images vont dans le dossier `photos/`.

- **Audio** : dans le tableau `SENTENCES`, remplacer `audio: null` par le fichier audio de la phrase
  (numérotée dans l'ordre : phrase 1 = `audio/phrase-01.mp3`, etc.) :
  ```js
  { fr: "Bonjour Anna, …", ru: "Привет, Анна! …", person: "papa", audio: "audio/phrase-01.mp3" }
  ```
  Les fichiers vont dans le dossier `audio/`. En attendant, le bouton « 🔊 Écouter » utilise la voix
  française du navigateur. Si un fichier audio est absent ou illisible, la voix du navigateur prend
  automatiquement le relais.
