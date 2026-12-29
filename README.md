# Une lettre pour Anna — Français ↔ Русский

Application pour apprendre le français, couplée à un bot Telegram qui recueille les demandes
d'Anna (écrites ou vocales, en russe) et les transmet à son papa.

## Contenu

- `index.html` — l'application (Mini App Telegram, fonctionne aussi dans un navigateur) :
  1. **La lettre de papa** : 16 phrases numérotées, défilement lent automatique phrase par phrase
     (boutons Pause / précédent / suivant / vitesse / tout afficher + navigation par numéros),
     traduction russe sous chaque phrase, décor de Noël animé.
  2. **Le quiz de compréhension** : 12 questions en français, traduites en russe, avec correction
     et explications bilingues.
  3. **Les cartes-mots** : 15 flashcards avec emoji, traduction russe et phrase d'exemple
     (recto/verso, « À revoir » / « Je connais », mélange, progression).
  4. **Mes demandes** : zone de texte pour écrire une demande en russe et l'envoyer à papa.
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
