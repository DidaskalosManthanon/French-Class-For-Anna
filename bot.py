"""Bot de la leçon « Vive le vent ». Python 3.8+, aucune bibliothèque à installer.

Variables d'environnement :
  BOT_TOKEN      token donné par @BotFather (à garder secret)
  WEBAPP_URL     adresse HTTPS de index.html
  ADMIN_CHAT_ID  facultatif : votre identifiant (commande /id) pour recevoir les scores
"""
import json
import os
import time
import urllib.request

TOKEN = os.environ["BOT_TOKEN"]
URL = os.environ["WEBAPP_URL"]
ADMIN = os.environ.get("ADMIN_CHAT_ID")


def api(method, **params):
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{TOKEN}/{method}",
        data=json.dumps(params).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.load(res)["result"]


def send(chat_id, text, **extra):
    api("sendMessage", chat_id=chat_id, text=text, **extra)


def handle(message):
    if message["chat"]["type"] != "private":
        return
    chat_id = message["chat"]["id"]

    if "web_app_data" in message:
        try:
            data = json.loads(message["web_app_data"]["data"])
            fr, en = int(data["scoreFR"]), int(data["scoreEN"])
            if not (0 <= fr <= 4 and 0 <= en <= 4):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            send(chat_id, "Le bilan reçu est illisible. Réessayez.")
            return
        bilan = f"Français : {fr}/4\nAnglais : {en}/4\nTotal : {fr + en}/8"
        send(chat_id, f"Bilan reçu, bravo !\n{bilan}")
        if ADMIN:
            name = message["from"].get("first_name", "Élève")
            send(ADMIN, f"Bilan de {name} :\n{bilan}")
    elif message.get("text", "").startswith("/id"):
        send(chat_id, f"Votre identifiant : {chat_id}")
    elif message.get("text", "").startswith("/start"):
        keyboard = {
            "keyboard": [[{"text": "Ouvrir la leçon", "web_app": {"url": URL}}]],
            "resize_keyboard": True,
        }
        send(chat_id, "Bienvenue ! Touchez le bouton sous la zone de saisie.",
             reply_markup=keyboard)


def main():
    offset = 0
    print("Bot démarré.")
    while True:
        try:
            for update in api("getUpdates", offset=offset, timeout=50):
                offset = update["update_id"] + 1
                if "message" in update:
                    try:
                        handle(update["message"])
                    except Exception as error:
                        print("Message non traité :", error)
        except Exception as error:
            print("Erreur réseau :", error)
            time.sleep(5)


if __name__ == "__main__":
    main()