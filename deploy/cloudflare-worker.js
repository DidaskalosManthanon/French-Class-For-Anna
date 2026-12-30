/**
 * Cloudflare Worker pour le bot Telegram « Une lettre pour Anna ».
 *
 * Permet de faire tourner le bot sans ordinateur allumé, via un webhook Telegram.
 * Le Worker reçoit les messages et les données envoyées par la Mini App
 * (Telegram.WebApp.sendData), puis répond à Anna et transfère à papa.
 *
 * Variables / secrets à configurer dans Cloudflare (Settings > Variables and Secrets) :
 *   BOT_TOKEN        (secret) token @BotFather
 *   ADMIN_CHAT_ID    identifiant Telegram de papa
 *   WEBAPP_URL       URL HTTPS publique de index.html
 *   WEBAPP_VERSION   facultatif (par défaut "3")
 *   WEBHOOK_SECRET   (secret) chaîne aléatoire, à reporter dans setWebhook
 *   REQUEST_SECRET   facultatif : doit correspondre à REQUESTS_SECRET dans index.html
 *
 * Bindings facultatifs (Settings > Bindings) :
 *   ANNA_KV          KV Namespace : stocke l'historique des demandes et les associations
 *                    message -> chat d'Anna. Sans KV, le bot fonctionne quand même : les
 *                    réponses de papa sont associées grâce au marqueur [chat:...].
 *   AI               Workers AI : traduction automatique russe <-> français.
 *                    Sans AI, le bot transfère les messages sans traduction.
 *
 * Endpoints :
 *   POST /webhook    webhook Telegram
 *   POST /request    envoi direct depuis index.html (REQUESTS_ENDPOINT)
 *   GET  /           vérification que le Worker répond
 */

const APP_VERSION = "3";

const WELCOME =
  "Привет, Анна! 👋\n" +
  "Bonjour Anna ! Je suis le bot de papa.\n\n" +
  "📖 Нажми на кнопку внизу, чтобы открыть наше приложение и прочитать письмо.\n" +
  "Touche le bouton « Ouvrir l'application » pour lire la lettre.\n\n" +
  "✍️ Ты можешь писать мне сообщения по-русски или по-французски : " +
  "я передам их папе и пришлю тебе перевод на другой язык.\n" +
  "Tu peux m'écrire en russe ou en français : je transmets ton message à papa " +
  "et je joins la traduction automatique dans l'autre langue.";

const ACK_TEXT =
  "✉️ Merci {name} ! J'ai bien reçu ton message et je l'ai transmis à ton papa. 💙\n" +
  "Спасибо! Я получил твоё сообщение и передал его папе.";
const ACK_VOICE =
  "🎤 Merci {name} ! J'ai bien reçu ton message vocal et je l'ai transmis à ton papa. 💙\n" +
  "Спасибо! Я получил твоё голосовое сообщение и передал его папе.";
const ACK_MEDIA =
  "📷 Merci {name} ! J'ai bien reçu ton message et je l'ai transmis à ton papa. 💙\n" +
  "Спасибо! Я получил твоё сообщение и передал его папе.";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (request.method === "GET") {
      return json({ ok: true, service: "anna-bot", webhook: url.origin + "/webhook" });
    }

    if (url.pathname === "/request" && request.method === "POST") {
      return handleDirectRequest(request, env);
    }

    if (url.pathname === "/webhook" && request.method === "POST") {
      const secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
      if (env.WEBHOOK_SECRET && secret !== env.WEBHOOK_SECRET) {
        return new Response("Unauthorized", { status: 401 });
      }
      let update;
      try {
        update = await request.json();
      } catch (e) {
        return new Response("Bad request", { status: 400 });
      }
      try {
        const message = update.message || update.edited_message;
        if (message) await handleMessage(env, message);
      } catch (error) {
        console.error("Erreur traitement update:", error);
      }
      return new Response("ok");
    }

    return new Response("Not found", { status: 404 });
  }
};

// --------------------------------------------------------------------------
// Helpers
// --------------------------------------------------------------------------

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  };
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders()
    }
  });
}

function requireToken(env) {
  if (!env.BOT_TOKEN) throw new Error("BOT_TOKEN n'est pas configuré dans le Worker.");
}

async function api(env, method, params) {
  requireToken(env);
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) {
    throw new Error(`Telegram ${method} : ${data.description || res.status}`);
  }
  return data.result;
}

async function send(env, chatId, text, extra = {}) {
  return api(env, "sendMessage", { chat_id: chatId, text, ...extra });
}

async function sendToAdmin(env, text, extra = {}) {
  if (!env.ADMIN_CHAT_ID) return null;
  try {
    return await send(env, env.ADMIN_CHAT_ID, text, extra);
  } catch (error) {
    console.error("Envoi au papa impossible :", error);
    return null;
  }
}

function webappUrl(env) {
  if (!env.WEBAPP_URL) throw new Error("WEBAPP_URL n'est pas configuré dans le Worker.");
  const url = new URL(env.WEBAPP_URL);
  url.searchParams.set("v", env.WEBAPP_VERSION || APP_VERSION);
  return url.toString();
}

function welcomeKeyboard(env) {
  return {
    keyboard: [[{ text: "📖 Ouvrir l'application", web_app: { url: webappUrl(env) } }]],
    resize_keyboard: true,
    is_persistent: true
  };
}

async function configureMenuButton(env) {
  if (!env.WEBAPP_URL) return;
  try {
    await api(env, "setChatMenuButton", {
      menu_button: {
        type: "web_app",
        text: "Ouvrir l'application",
        web_app: { url: webappUrl(env) }
      }
    });
  } catch (error) {
    console.error("Bouton de menu :", error);
  }
}

// --------------------------------------------------------------------------
// Stockage KV
// --------------------------------------------------------------------------

async function getRequests(env) {
  if (!env.ANNA_KV) return [];
  try {
    const raw = await env.ANNA_KV.get("requests");
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (error) {
    console.error("Lecture KV impossible :", error);
    return [];
  }
}

async function storeRequest(env, entry) {
  const list = await getRequests(env);
  const nextId = list.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
  entry.id = nextId;
  entry.date = new Date().toISOString();
  entry.statut = "en_attente";
  list.push(entry);
  const trimmed = list.slice(-200);
  if (env.ANNA_KV) {
    try {
      await env.ANNA_KV.put("requests", JSON.stringify(trimmed));
    } catch (error) {
      console.error("Écriture KV impossible :", error);
    }
  }
  return entry;
}

async function remember(env, adminMessageId, target) {
  if (!env.ANNA_KV || !adminMessageId) return;
  try {
    await env.ANNA_KV.put(
      `msg:${adminMessageId}`,
      JSON.stringify(target),
      { expirationTtl: 60 * 60 * 24 * 30 }
    );
  } catch (error) {
    console.error("Mémorisation KV impossible :", error);
  }
}

async function lookup(env, adminMessageId) {
  if (!env.ANNA_KV || !adminMessageId) return null;
  try {
    const raw = await env.ANNA_KV.get(`msg:${adminMessageId}`);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

// --------------------------------------------------------------------------
// Traduction automatique russe <-> français (Workers AI, binding facultatif AI)
// --------------------------------------------------------------------------

function detectLanguage(text) {
  const cyrillic = (text.match(/[А-Яа-яЁё]/g) || []).length;
  const latin = (text.match(/[A-Za-zÀ-ÿ]/g) || []).length;
  if (cyrillic > latin) return "ru";
  if (latin > 0) return "fr";
  return null;
}

function translationLabel(target) {
  return target === "fr"
    ? "🇫🇷 Traduction en français / Перевод на французский"
    : "🇷🇺 Traduction en russe / Перевод на русский";
}

async function autoTranslate(env, text) {
  const clean = String(text || "").trim();
  if (!clean || !env.AI) return null;
  const source = detectLanguage(clean);
  if (!source) return null;
  const target = source === "ru" ? "fr" : "ru";
  try {
    const result = await env.AI.run("@cf/meta/m2m100-1.2b", {
      text: clean.slice(0, 1000),
      source_lang: source === "ru" ? "russian" : "french",
      target_lang: target === "fr" ? "french" : "russian"
    });
    const translated = String((result && result.translated_text) || "").trim();
    if (!translated) return null;
    return { source, target, translated };
  } catch (error) {
    console.error("Traduction automatique impossible :", error);
    return null;
  }
}

function translationSuffix(translation) {
  if (!translation) return "";
  return `\n\n${translationLabel(translation.target)} :\n${translation.translated}`;
}

// --------------------------------------------------------------------------
// Messages Telegram
// --------------------------------------------------------------------------

function messageKind(message) {
  if (message.voice) return { kind: "vocal", content: message.voice.file_id || "" };
  if (message.audio) return { kind: "audio", content: message.audio.file_id || "" };
  if (message.video_note) return { kind: "video_note", content: message.video_note.file_id || "" };
  if (message.photo) return { kind: "photo", content: message.photo[message.photo.length - 1].file_id || "" };
  if (message.text) return { kind: "texte", content: message.text };
  return { kind: null, content: null };
}

async function handleWebAppData(env, chatId, name, message) {
  let data;
  try {
    data = JSON.parse(message.web_app_data.data);
    if (!data || typeof data !== "object") throw new Error("format");
  } catch (error) {
    await send(env, chatId, "Le message reçu est illisible. Réessaie depuis l'application.");
    return;
  }

  if (data.type === "demande") {
    const text = String(data.text || "").trim().slice(0, 2000);
    if (!text) return;
    const translation = await autoTranslate(env, text);
    const entry = await storeRequest(env, {
      user_id: chatId,
      nom: name,
      type: "texte",
      contenu: text,
      ...(translation ? { traduction: translation.translated, langue_traduction: translation.target } : {})
    });
    const sent = await sendToAdmin(
      env,
      `✉️ Demande envoyée depuis l'application par ${name} [chat:${chatId}] :\n\n${text}` +
        translationSuffix(translation)
    );
    if (sent && sent.message_id) {
      await remember(env, sent.message_id, { chat_id: chatId, name });
    }
    await send(env, chatId, ACK_TEXT.replace("{name}", name) + translationSuffix(translation));
    return;
  }

  const quiz = data.quiz && typeof data.quiz === "object" ? data.quiz : {};
  const cards = data.cards && typeof data.cards === "object" ? data.cards : {};
  const lesson = String(data.lesson || "lettre-papa-2027");
  const lines = [`📊 Bilan de ${name} — ${lesson}`];
  if (Object.keys(quiz).length) {
    lines.push(`QCM : ${Number(quiz.score || 0)}/${Number(quiz.total || 0)}`);
  }
  if (Object.keys(cards).length) {
    lines.push(`Cartes-mots : ${Number(cards.known || 0)}/${Number(cards.total || 0)}`);
  }
  if ("scoreFR" in data || "scoreEN" in data) {
    lines.push(`Français : ${data.scoreFR || 0}/4`);
    lines.push(`Anglais : ${data.scoreEN || 0}/4`);
  }
  if (lines.length === 1) {
    await send(env, chatId, "Le bilan reçu est vide. Réessaie depuis l'application.");
    return;
  }

  let text = lines.join("\n");
  if (data.demandes) {
    const extra = String(data.demandes).trim().slice(0, 2000);
    if (extra) {
      text += `\n\n✉️ Demande d'Anna :\n${extra}`;
      await storeRequest(env, { user_id: chatId, nom: name, type: "texte", contenu: extra });
    }
  }

  await send(env, chatId, `Bilan reçu, bravo ${name} ! 🎉\n${text}\n\nСпасибо! Ты молодец! 💙`);
  await sendToAdmin(env, `${text}\n\n[chat:${chatId}]`);
}

async function handleAdminReply(env, message, chatId) {
  const reply = message.reply_to_message;
  if (!reply) return false;
  let target = await lookup(env, reply.message_id);
  if (!target) {
    const haystack = `${reply.text || ""}\n${reply.caption || ""}`;
    const match = haystack.match(/\[chat:(-?\d+)\]/);
    if (match) target = { chat_id: match[1], name: "Anna" };
  }
  if (!target) return false;
  try {
    const copied = await api(env, "copyMessage", {
      chat_id: target.chat_id,
      from_chat_id: chatId,
      message_id: message.message_id
    });
    const sourceText = (message.text || message.caption || "").trim();
    const translation = await autoTranslate(env, sourceText);
    if (translation) {
      try {
        await send(
          env,
          target.chat_id,
          `${translationLabel(translation.target)} :\n${translation.translated}`,
          copied && copied.message_id ? { reply_to_message_id: copied.message_id } : {}
        );
      } catch (error) {
        console.error("Envoi de la traduction à Anna impossible :", error);
      }
    }
    await send(
      env,
      chatId,
      `✅ Réponse envoyée à ${target.name || "Anna"}.` +
        (translation ? `\n\n${translationLabel(translation.target)} :\n${translation.translated}` : "")
    );
  } catch (error) {
    await send(env, chatId, `❌ Impossible d'envoyer la réponse à Anna : ${error.message}`);
  }
  return true;
}

async function handleAdminCommands(env, chatId, text) {
  if (text.startsWith("/demandes")) {
    const requests = await getRequests(env);
    if (!requests.length) {
      await send(env, chatId, "Aucune demande enregistrée pour le moment.");
      return true;
    }
    const lines = ["📋 Dernières demandes d'Anna :"];
    for (const item of requests.slice(-10)) {
      let extrait = String(item.contenu || "");
      if (extrait.startsWith("file_id:")) extrait = "(message vocal / média)";
      if (extrait.length > 120) extrait = extrait.slice(0, 117) + "...";
      lines.push(`#${item.id} • ${String(item.date || "").slice(0, 16)} • ${item.type}\n${extrait}`);
    }
    await send(env, chatId, lines.join("\n\n"));
    return true;
  }
  return false;
}

async function handleMessage(env, message) {
  if (!message.chat || message.chat.type !== "private") return;
  const chatId = message.chat.id;
  const name = (message.from && message.from.first_name) || "Anna";
  const text = message.text || "";
  const isAdmin = env.ADMIN_CHAT_ID && String(chatId) === String(env.ADMIN_CHAT_ID);

  if (message.web_app_data) {
    await handleWebAppData(env, chatId, name, message);
    return;
  }

  if (text.startsWith("/id")) {
    await send(env, chatId, `Ваш идентификатор / Votre identifiant : ${chatId}`);
    return;
  }

  if (text.startsWith("/start")) {
    try {
      await send(env, chatId, WELCOME, { reply_markup: welcomeKeyboard(env) });
      await configureMenuButton(env);
    } catch (error) {
      await send(env, chatId, `Configuration incomplète : ${error.message}`);
    }
    return;
  }

  if (isAdmin) {
    if (await handleAdminReply(env, message, chatId)) return;
    if (await handleAdminCommands(env, chatId, text)) return;
    await send(
      env,
      chatId,
      "Pour répondre à Anna, réponds directement (avec « Répondre ») au message " +
      "transféré qu'elle t'a envoyé. Tape /demandes pour revoir ses demandes."
    );
    return;
  }

  if (text.startsWith("/")) {
    await send(env, chatId, "Напиши мне сообщение или запиши голосовое сообщение 💙");
    return;
  }

  const { kind, content } = messageKind(message);
  if (!kind) {
    await send(env, chatId, "Je peux recevoir du texte, des photos ou des messages vocaux. 💙");
    return;
  }

  const sourceText = kind === "texte" ? content : (message.caption || "");
  const translation = sourceText ? await autoTranslate(env, sourceText) : null;

  const entry = await storeRequest(env, {
    user_id: chatId,
    nom: name,
    type: kind,
    contenu: kind === "texte" ? content : `file_id:${content}`,
    message_id: message.message_id,
    ...(message.caption ? { legende: message.caption } : {}),
    ...(translation ? { traduction: translation.translated, langue_traduction: translation.target } : {})
  });

  if (kind === "texte") {
    const sent = await sendToAdmin(
      env,
      `✉️ Message de ${name} [chat:${chatId}] :\n\n${content}` + translationSuffix(translation)
    );
    if (sent && sent.message_id) {
      await remember(env, sent.message_id, { chat_id: chatId, name });
    }
  } else {
    let copied = null;
    if (env.ADMIN_CHAT_ID) {
      try {
        copied = await api(env, "copyMessage", {
          chat_id: env.ADMIN_CHAT_ID,
          from_chat_id: chatId,
          message_id: message.message_id
        });
      } catch (error) {
        console.error("Transmission au papa impossible :", error);
      }
    }

    if (copied) {
      await remember(env, copied.message_id, { chat_id: chatId, name });
      const entete = {
        vocal: "🎤 Message vocal",
        audio: "🎧 Audio",
        video_note: "🎥 Vidéo",
        photo: "📷 Photo"
      }[kind] || "✉️ Message";
      try {
        const note = await send(
          env,
          env.ADMIN_CHAT_ID,
          `${entete} de ${name} (#${entry.id}) [chat:${chatId}].\nRéponds directement à CE message pour envoyer ta réponse à Anna.` +
            (message.caption ? `\n\nLégende : ${message.caption}` : "") +
            (kind === "photo" && translation ? translationSuffix(translation) : "")
        );
        if (note && note.message_id) {
          await remember(env, note.message_id, { chat_id: chatId, name });
        }
      } catch (error) {
        console.error("Note au papa impossible :", error);
      }
    }
  }

  const ack = kind === "vocal" || kind === "audio" || kind === "video_note"
    ? ACK_VOICE
    : kind === "photo" ? ACK_MEDIA : ACK_TEXT;
  await send(
    env,
    chatId,
    ack.replace("{name}", name) + (kind === "texte" ? translationSuffix(translation) : "")
  );
}

// --------------------------------------------------------------------------
// Envoi direct depuis index.html (sans passer par Telegram.WebApp.sendData)
// --------------------------------------------------------------------------

async function handleDirectRequest(request, env) {
  let data;
  try {
    data = JSON.parse(await request.text());
  } catch (error) {
    return json({ ok: false, error: "bad json" }, 400);
  }
  if (env.REQUEST_SECRET && data.secret !== env.REQUEST_SECRET) {
    return json({ ok: false, error: "unauthorized" }, 403);
  }
  const text = String(data.text || "").trim().slice(0, 2000);
  if (!text) return json({ ok: false, error: "empty" }, 400);
  const name = String(data.name || "Anna").trim().slice(0, 80);
  const chatId = data.chat_id != null && /^-?\d+$/.test(String(data.chat_id))
    ? String(data.chat_id)
    : null;

  const translation = await autoTranslate(env, text);
  const entry = await storeRequest(env, {
    user_id: chatId || "web",
    nom: name,
    type: "texte",
    contenu: text,
    ...(translation ? { traduction: translation.translated, langue_traduction: translation.target } : {})
  });
  const marker = chatId ? ` [chat:${chatId}]` : "";
  const sent = await sendToAdmin(
    env,
    `✉️ Demande envoyée depuis l'application par ${name}${marker} :\n\n${text}` +
      translationSuffix(translation)
  );
  if (sent && sent.message_id && chatId) {
    await remember(env, sent.message_id, { chat_id: chatId, name });
  }
  if (translation && chatId) {
    try {
      await send(env, chatId, `${translationLabel(translation.target)} :\n${translation.translated}`);
    } catch (error) {
      console.error("Envoi de la traduction à Anna impossible :", error);
    }
  }
  return json({
    ok: true,
    id: entry.id,
    ...(translation ? { traduction: translation.translated, langue: translation.target } : {})
  });
}
