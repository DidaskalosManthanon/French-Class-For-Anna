/**
 * Google Apps Script pour recevoir les demandes d'Anna sans bot en marche.
 *
 * Mise en place :
 *   1. Créer un Google Sheet (par exemple « Demandes Anna »).
 *   2. Extensions > Apps Script, effacer le contenu et coller ce fichier.
 *   3. Remplacer SHEET_ID par l'identifiant du Google Sheet
 *      (la longue chaîne entre /d/ et /edit dans son URL).
 *   4. Facultatif : mettre l'adresse e-mail de papa dans NOTIFY_EMAIL.
 *   5. Facultatif : définir SHARED_SECRET et reporter la même valeur dans
 *      REQUESTS_SECRET dans index.html.
 *   6. Déployer > Nouveau déploiement > Application Web :
 *        - Exécuter en tant que : Moi
 *        - Qui a accès : Tout le monde
 *      Copier l'URL qui finit par /exec et la coller dans REQUESTS_ENDPOINT
 *      dans index.html.
 */

const SHEET_ID = "COLLEZ_ICI_L_ID_DU_GOOGLE_SHEET";
const SHEET_NAME = "Demandes";
const NOTIFY_EMAIL = ""; // exemple : "papa@example.com"
const SHARED_SECRET = ""; // doit correspondre à REQUESTS_SECRET dans index.html

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || "{}";
    const data = JSON.parse(raw);

    if (SHARED_SECRET && data.secret !== SHARED_SECRET) {
      return json({ ok: false, error: "unauthorized" });
    }

    const text = String(data.text || "").trim().slice(0, 2000);
    if (!text) return json({ ok: false, error: "empty" });

    const name = String(data.name || "Anna").trim().slice(0, 80);
    const source = String(data.source || "application").slice(0, 80);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    let sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME);
      sheet.appendRow(["Date", "Nom", "Message", "Source"]);
    }
    sheet.appendRow([new Date(), name, text, source]);

    if (NOTIFY_EMAIL) {
      MailApp.sendEmail(
        NOTIFY_EMAIL,
        "Nouvelle demande d'Anna",
        "De : " + name + "\n\n" + text
      );
    }

    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function doGet() {
  return json({ ok: true, service: "anna-requests" });
}

function json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
