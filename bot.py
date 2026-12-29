"""Bot Telegram de l'application « Une lettre pour Anna ».

Rôle du bot :
  - ouvrir l'application (Mini App Telegram) avec un bouton ;
  - recueillir les demandes d'Anna (texte ou message vocal, en russe),
    les enregistrer dans requests.json et les transmettre à ADMIN_CHAT_ID ;
  - permettre au papa de répondre directement au message transféré
    (sa réponse est renvoyée à Anna) ;
  - recevoir les résultats du quiz et des cartes-mots envoyés par l'application.

Python 3.8+, aucune bibliothèque à installer.

Variables d'environnement :
  BOT_TOKEN       token donné par @BotFather (à garder secret)
  WEBAPP_URL      adresse HTTPS de index.html
  ADMIN_CHAT_ID   votre identifiant Telegram (envoyez /id au bot pour le connaître)
  WEBAPP_VERSION  facultatif : numéro de version ajouté à l'URL (?v=...) pour forcer
                  Telegram à recharger l'application après une mise à jour
"""
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

TOKEN = os.environ["BOT_TOKEN"]
URL = os.environ["WEBAPP_URL"]
ADMIN = os.environ.get("ADMIN_CHAT_ID")
# À incrémenter à chaque mise à jour importante de index.html :
APP_VERSION = "2"

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
REQUESTS_FILE = os.path.join(BASE_DIR, "requests.json")
STATE_FILE = os.path.join(BASE_DIR, "state.json")

WELCOME = (
    "Привет, Анна! 👋\n"
    "Bonjour Anna ! Je suis le bot de papa.\n\n"
    "📖 Нажми на кнопку внизу, чтобы открыть наше приложение и прочитать письмо.\n"
    "Touche le bouton « Ouvrir l'application » pour lire la lettre.\n\n"
    "✍️ Ты можешь писать мне сообщения по-русски или записывать голосовые сообщения — "
    "я передам их папе, и он переведёт их на французский.\n"
    "Tu peux m'écrire ou m'envoyer un message vocal en russe : je le transmettrai à papa."
)

ACK_TEXT = (
    "✉️ Merci {name} ! J'ai bien reçu ton message et je l'ai transmis à ton papa. 💙\n"
    "Спасибо! Я получил твоё сообщение и передал его папе."
)
ACK_VOICE = (
    "🎤 Merci {name} ! J'ai bien reçu ton message vocal et je l'ai transmis à ton papa. 💙\n"
    "Спасибо! Я получил твоё голосовое сообщение и передал его папе."
)
ACK_MEDIA = (
    "📷 Merci {name} ! J'ai bien reçu ton message et je l'ai transmis à ton papa. 💙\n"
    "Спасибо! Я получил твоё сообщение и передал его папе."
)


# --------------------------------------------------------------------------
# Stockage local (JSON)
# --------------------------------------------------------------------------

def load_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return default


def save_json(path, value):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(value, handle, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def store_request(entry):
    requests = load_json(REQUESTS_FILE, [])
    entry["id"] = len(requests) + 1
    entry["date"] = now_iso()
    entry["statut"] = "en_attente"
    requests.append(entry)
    save_json(REQUESTS_FILE, requests)
    return entry


def remember_forward(admin_message_id, chat_id, name):
    """Associe un message transféré chez le papa au chat d'Anna."""
    state = load_json(STATE_FILE, {})
    state[str(admin_message_id)] = {"chat_id": chat_id, "name": name}
    # On garde seulement les 500 dernières associations.
    if len(state) > 500:
        for key in sorted(state, key=lambda k: int(k) if k.isdigit() else 0)[:-500]:
            state.pop(key, None)
    save_json(STATE_FILE, state)


# --------------------------------------------------------------------------
# API Telegram
# --------------------------------------------------------------------------

def api(method, **params):
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{TOKEN}/{method}",
        data=json.dumps(params).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return json.load(res)["result"]
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")
        raise RuntimeError(f"Telegram {method} : HTTP {error.code} {detail}") from error


def send(chat_id, text, **extra):
    return api("sendMessage", chat_id=chat_id, text=text, **extra)


def send_to_admin(text, **extra):
    if ADMIN:
        try:
            return send(ADMIN, text, **extra)
        except Exception as error:
            print("Envoi au papa impossible :", error)
    return None


def webapp_url():
    """Ajoute un paramètre de version pour contourner le cache des WebViews Telegram."""
    parts = urllib.parse.urlsplit(URL)
    query = dict(urllib.parse.parse_qsl(parts.query))
    query["v"] = os.environ.get("WEBAPP_VERSION", APP_VERSION)
    return urllib.parse.urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urllib.parse.urlencode(query), parts.fragment)
    )


def welcome_keyboard():
    return {
        "keyboard": [[{"text": "📖 Ouvrir l'application", "web_app": {"url": webapp_url()}}]],
        "resize_keyboard": True,
        "is_persistent": True,
    }


# --------------------------------------------------------------------------
# Messages reçus de l'application (Telegram.WebApp.sendData)
# --------------------------------------------------------------------------

def handle_web_app_data(chat_id, name, message):
    try:
        data = json.loads(message["web_app_data"]["data"])
        if not isinstance(data, dict):
            raise ValueError
    except (ValueError, KeyError, TypeError):
        send(chat_id, "Le message reçu est illisible. Réessaie depuis l'application.")
        return

    kind = data.get("type")

    if kind == "demande":
        text = str(data.get("text", "")).strip()[:2000]
        if not text:
            return
        store_request({"user_id": chat_id, "nom": name, "type": "texte", "contenu": text})
        sent = send_to_admin(f"✉️ Demande envoyée depuis l'application par {name} :\n\n{text}")
        if sent:
            remember_forward(sent["message_id"], chat_id, name)
        send(chat_id, ACK_TEXT.format(name=name))
        return

    # Résultats du quiz et des cartes-mots
    quiz = data.get("quiz") if isinstance(data.get("quiz"), dict) else {}
    cards = data.get("cards") if isinstance(data.get("cards"), dict) else {}
    lesson = str(data.get("lesson", "lettre-papa-2027"))
    lines = [f"📊 Bilan de {name} — {lesson}"]
    if quiz:
        lines.append(f"QCM : {int(quiz.get('score', 0))}/{int(quiz.get('total', 0))}")
    if cards:
        lines.append(f"Cartes-mots : {int(cards.get('known', 0))}/{int(cards.get('total', 0))}")
    # Compatibilité avec l'ancien format scoreFR / scoreEN
    if "scoreFR" in data or "scoreEN" in data:
        lines.append(f"Français : {data.get('scoreFR', 0)}/4")
        lines.append(f"Anglais : {data.get('scoreEN', 0)}/4")
    if len(lines) == 1:
        send(chat_id, "Le bilan reçu est vide. Réessaie depuis l'application.")
        return

    text = "\n".join(lines)
    if data.get("demandes"):
        extra = str(data["demandes"]).strip()[:2000]
        if extra:
            text += f"\n\n✉️ Demande d'Anna :\n{extra}"
            store_request({"user_id": chat_id, "nom": name, "type": "texte", "contenu": extra})

    send(chat_id, f"Bilan reçu, bravo {name} ! 🎉\n{text}\n\nСпасибо! Ты молодец! 💙")
    send_to_admin(text)


# --------------------------------------------------------------------------
# Réponse du papa à un message transféré
# --------------------------------------------------------------------------

def handle_admin_reply(message):
    reply = message.get("reply_to_message")
    if not reply:
        return False
    state = load_json(STATE_FILE, {})
    target = state.get(str(reply.get("message_id")))
    if not target:
        return False
    try:
        api(
            "copyMessage",
            chat_id=target["chat_id"],
            from_chat_id=message["chat"]["id"],
            message_id=message["message_id"],
        )
    except Exception as error:
        send(message["chat"]["id"], f"❌ Impossible d'envoyer la réponse à Anna : {error}")
        return True
    send(message["chat"]["id"], f"✅ Réponse envoyée à {target.get('name', 'Anna')}.")
    return True


def handle_admin_commands(chat_id, text):
    if text.startswith("/demandes"):
        requests = load_json(REQUESTS_FILE, [])
        if not requests:
            send(chat_id, "Aucune demande enregistrée pour le moment.")
            return
        lines = ["📋 Dernières demandes d'Anna :"]
        for item in requests[-10:]:
            extrait = str(item.get("contenu", ""))
            if extrait.startswith("file_id:"):
                extrait = "(message vocal / média)"
            if len(extrait) > 120:
                extrait = extrait[:117] + "..."
            lines.append(f"#{item.get('id')} • {item.get('date', '')[:16]} • {item.get('type')}\n{extrait}")
        send(chat_id, "\n\n".join(lines))
        return True
    if text.startswith("/start") or text.startswith("/aide") or text.startswith("/help"):
        send(
            chat_id,
            "Commandes du papa :\n"
            "/demandes — voir les dernières demandes d'Anna\n"
            "/id — afficher ton identifiant\n\n"
            "Réponds directement à un message transféré d'Anna pour lui envoyer ta réponse.",
        )
        return True
    return False


# --------------------------------------------------------------------------
# Traitement des messages
# --------------------------------------------------------------------------

def message_kind(message):
    if "voice" in message:
        return "vocal", message["voice"].get("file_id", "")
    if "audio" in message:
        return "audio", message["audio"].get("file_id", "")
    if "video_note" in message:
        return "video_note", message["video_note"].get("file_id", "")
    if "photo" in message:
        return "photo", message["photo"][-1].get("file_id", "")
    if message.get("text"):
        return "texte", message["text"]
    return None, None


def handle(message):
    if message.get("chat", {}).get("type") != "private":
        return
    chat_id = message["chat"]["id"]
    sender = message.get("from", {})
    name = sender.get("first_name") or "Anna"
    text = message.get("text", "") or ""
    is_admin = ADMIN is not None and str(chat_id) == str(ADMIN)

    if "web_app_data" in message:
        handle_web_app_data(chat_id, name, message)
        return

    if text.startswith("/id"):
        send(chat_id, f"Ваш идентификатор / Votre identifiant : {chat_id}")
        return

    if text.startswith("/start"):
        send(chat_id, WELCOME, reply_markup=welcome_keyboard())
        return

    if is_admin:
        if handle_admin_reply(message):
            return
        if handle_admin_commands(chat_id, text):
            return
        send(
            chat_id,
            "Pour répondre à Anna, réponds directement (avec « Répondre ») au message "
            "transféré qu'elle t'a envoyé. Tape /demandes pour revoir ses demandes.",
        )
        return

    if text.startswith("/"):
        send(chat_id, "Напиши мне сообщение или запиши голосовое сообщение 💙")
        return

    kind, content = message_kind(message)
    if not kind:
        send(chat_id, "Je peux recevoir du texte, des photos ou des messages vocaux. 💙")
        return

    # 1. Enregistrement local de la demande
    entry = {
        "user_id": chat_id,
        "nom": name,
        "type": kind,
        "contenu": content if kind == "texte" else f"file_id:{content}",
        "message_id": message.get("message_id"),
    }
    if message.get("caption"):
        entry["legende"] = message["caption"]
    store_request(entry)

    # 2. Transmission au papa (en conservant le vocal, la photo, etc.)
    try:
        copied = api(
            "copyMessage",
            chat_id=ADMIN,
            from_chat_id=chat_id,
            message_id=message["message_id"],
        ) if ADMIN else None
    except Exception as error:
        print("Transmission au papa impossible :", error)
        copied = None

    if copied:
        remember_forward(copied["message_id"], chat_id, name)
        entete = {
            "vocal": "🎤 Message vocal",
            "audio": "🎧 Audio",
            "video_note": "🎥 Vidéo",
            "photo": "📷 Photo",
            "texte": "✉️ Message",
        }.get(kind, "✉️ Message")
        try:
            note = send(
                ADMIN,
                f"{entete} de {name} (#{entry['id']}).\n"
                "Réponds directement à ce message pour envoyer ta réponse à Anna.",
                reply_to_message_id=copied["message_id"],
            )
            # Le papa peut répondre soit au message transféré, soit à cette note.
            if note and note.get("message_id"):
                remember_forward(note["message_id"], chat_id, name)
        except Exception as error:
            print("Note au papa impossible :", error)

    # 3. Confirmation à Anna
    if kind in ("vocal", "audio", "video_note"):
        send(chat_id, ACK_VOICE.format(name=name))
    elif kind == "photo":
        send(chat_id, ACK_MEDIA.format(name=name))
    else:
        send(chat_id, ACK_TEXT.format(name=name))


def configure_menu_button():
    """Pointe le bouton de menu du chat (« OPEN ») vers l'URL versionnée."""
    try:
        api(
            "setChatMenuButton",
            menu_button={
                "type": "web_app",
                "text": "Ouvrir l'application",
                "web_app": {"url": webapp_url()},
            },
        )
        print("Bouton de menu mis à jour :", webapp_url())
    except Exception as error:
        print("Mise à jour du bouton de menu impossible :", error)


def main():
    offset = 0
    print("Bot démarré.")
    configure_menu_button()
    while True:
        try:
            updates = api("getUpdates", offset=offset, timeout=50)
            for update in updates:
                offset = update["update_id"] + 1
                message = update.get("message") or update.get("edited_message")
                if not message:
                    continue
                try:
                    handle(message)
                except Exception as error:
                    print("Message non traité :", error)
        except Exception as error:
            print("Erreur réseau :", error)
            time.sleep(5)


if __name__ == "__main__":
    main()
