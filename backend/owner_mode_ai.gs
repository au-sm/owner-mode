/**
 * Owner Mode: typed chat with people in the game.
 *
 * A Google Apps Script web app. The game posts what the owner typed and
 * gets back the person's reply. Keys live ONLY in Script Properties
 * (Project Settings > Script Properties), never in this file:
 *   GEMINI_API_KEY   free key from aistudio.google.com (used first)
 *   CLAUDE_API_KEY   optional Anthropic key, used only if Gemini fails
 *   GEMINI_MODEL     optional, overrides the first Gemini model tried
 *   CLAUDE_MODEL     optional, overrides the Claude model
 *   HOURLY_LIMIT     optional, messages per player per hour (default 60)
 *   DAILY_LIMIT      optional, messages for the whole game per day (default 600)
 *
 * Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
 * Paste the /exec URL into src/ai-config.js in the game.
 * Nothing is stored: no Sheet, no logs.
 */

var GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash"];
var CLAUDE_MODEL_DEFAULT = "claude-haiku-5-5";
var REACTIONS = ["nod", "wave", "cheer", "clap", "selfie", "phone", "leave"];

function doGet() {
  return out_({ ok: true, service: "owner-mode-ai" });
}

function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || "{}"); } catch (err) { return out_({ ok: false, error: "bad request" }); }
  if (body.type !== "npc_chat") return out_({ ok: false, error: "unknown request" });

  var message = clip_(body.message, 300).trim();
  if (!message) return out_({ ok: false, error: "Type something first." });

  var limit = checkLimits_(clip_(body.client_id, 64) || "anon");
  if (limit) return out_({ ok: false, error: limit, limited: true });

  var p = body.person || {};
  var c = body.club || {};
  var system = buildSystem_(p, c);

  var contents = [];
  (Array.isArray(body.history) ? body.history.slice(-12) : []).forEach(function (h) {
    var text = clip_(h && h.text, 400).trim();
    if (!text) return;
    contents.push({ role: h.from === "npc" ? "model" : "user", parts: [{ text: text }] });
  });
  // the conversation has to start with the owner and alternate
  while (contents.length && contents[0].role !== "user") contents.shift();
  contents.push({ role: "user", parts: [{ text: message }] });
  contents = mergeTurns_(contents);

  var r = callModel_(system, contents);
  if (!r.ok) return out_({ ok: false, error: r.reason === "no_key" ? "The AI key is not set up yet." : "They didn't catch that. Try again in a moment.", detail: r.detail || "" });

  var parsed = parseReply_(r.text);
  return out_({ ok: true, reply: parsed.reply, reaction: parsed.reaction, model: r.model });
}

function buildSystem_(p, c) {
  var name = clip_(p.name, 60), role = clip_(p.role, 60) || "person";
  var voice = (Array.isArray(p.lines) ? p.lines : []).slice(0, 8).map(function (l) { return "- " + clip_(l, 200); }).join("\n");
  var who = name ? name + ", the " + role.toLowerCase() : "a " + role.toLowerCase() + " at the stadium";
  return [
    "You are " + who + " in Owner Mode, an original soccer club management game. The person talking to you is the club's owner (the player).",
    clip_(p.persona, 400) ? "About you: " + clip_(p.persona, 400) : "",
    "Club facts you can use (do not invent other numbers): club " + clip_(c.club, 60) + "; record " + clip_(c.record, 40) +
      "; cash " + clip_(c.cash, 30) + "; fan mood " + clip_(c.fans, 10) + "/100; last result " + clip_(c.last, 80) +
      "; next is match " + clip_(c.next, 10) + " of season " + clip_(c.season, 10) + "; ticket price " + clip_(c.ticket, 20) + "; food price " + clip_(c.food, 20) + ".",
    voice ? "How you usually talk:\n" + voice : "",
    "Rules: stay in character and talk like a real person in your job. Answer in 1 to 3 short spoken sentences, no lists, no stage directions.",
    "You cannot change anything in the game (prices, players, money); if the owner asks you to, say you will pass it on or point them to the right panel.",
    "Keep it friendly and suitable for a classroom. If asked about something unrelated to the club or your job, answer briefly in character and steer back.",
    "Do not use the names of real clubs, leagues or real players.",
    "After your reply, on a new last line write exactly REACTION: followed by one of " + REACTIONS.join(", ") + " (the gesture you make)."
  ].filter(String).join("\n");
}

function parseReply_(text) {
  var reaction = "nod";
  var m = /\n?\s*REACTION:\s*([a-z]+)\s*$/i.exec(text);
  if (m) {
    if (REACTIONS.indexOf(m[1].toLowerCase()) > -1) reaction = m[1].toLowerCase();
    text = text.slice(0, m.index);
  }
  text = text.replace(/^\s*["']|["']\s*$/g, "").trim();
  return { reply: text.substring(0, 600) || "...", reaction: reaction };
}

function mergeTurns_(contents) {
  var out = [];
  contents.forEach(function (c) {
    var last = out[out.length - 1];
    if (last && last.role === c.role) last.parts[0].text += "\n" + c.parts[0].text;
    else out.push({ role: c.role, parts: [{ text: c.parts[0].text }] });
  });
  return out;
}

function checkLimits_(clientId) {
  var props = PropertiesService.getScriptProperties();
  var hourly = Number(props.getProperty("HOURLY_LIMIT")) || 60;
  var daily = Number(props.getProperty("DAILY_LIMIT")) || 600;
  var cache = CacheService.getScriptCache();
  var hourKey = "h:" + clientId + ":" + Math.floor(Date.now() / 3600000);
  var dayKey = "d:" + Utilities.formatDate(new Date(), "UTC", "yyyyMMdd");
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var h = Number(cache.get(hourKey)) || 0, d = Number(cache.get(dayKey)) || 0;
    if (d >= daily) return "Everyone is busy for today. Try again tomorrow.";
    if (h >= hourly) return "You have talked a lot this hour. Take a break and come back soon.";
    cache.put(hourKey, String(h + 1), 3700);
    cache.put(dayKey, String(d + 1), 21600); // cache entries live at most 6 h
  } finally {
    lock.releaseLock();
  }
  return "";
}

function callModel_(system, contents) {
  var props = PropertiesService.getScriptProperties();
  var errs = [];
  var gkey = props.getProperty("GEMINI_API_KEY");
  if (gkey) {
    var pref = props.getProperty("GEMINI_MODEL");
    var models = pref ? [pref].concat(GEMINI_MODELS.filter(function (m) { return m !== pref; })) : GEMINI_MODELS;
    for (var i = 0; i < models.length; i++) {
      var gen = { maxOutputTokens: 1024 };
      if (models[i].indexOf("2.5-flash") > -1) gen = { temperature: 0.8, maxOutputTokens: 400, thinkingConfig: { thinkingBudget: 0 } };
      var resp = UrlFetchApp.fetch("https://generativelanguage.googleapis.com/v1beta/models/" + models[i] + ":generateContent", {
        method: "post", contentType: "application/json", muteHttpExceptions: true,
        headers: { "x-goog-api-key": gkey },
        payload: JSON.stringify({ system_instruction: { parts: [{ text: system }] }, contents: contents, generationConfig: gen })
      });
      if (resp.getResponseCode() === 200) {
        var data = JSON.parse(resp.getContentText());
        var cand = (data.candidates || [])[0];
        var text = cand && cand.content && (cand.content.parts || []).map(function (p) { return p.text || ""; }).join("").trim();
        if (text) return { ok: true, text: text, model: models[i] };
        errs.push(models[i] + " empty");
      } else {
        errs.push(models[i] + " " + resp.getResponseCode());
      }
    }
  }
  var ckey = props.getProperty("CLAUDE_API_KEY");
  if (ckey) {
    var model = props.getProperty("CLAUDE_MODEL") || CLAUDE_MODEL_DEFAULT;
    var messages = contents.map(function (c) { return { role: c.role === "model" ? "assistant" : "user", content: c.parts[0].text }; });
    var r = UrlFetchApp.fetch("https://api.anthropic.com/v1/messages", {
      method: "post", contentType: "application/json", muteHttpExceptions: true,
      headers: { "x-api-key": ckey, "anthropic-version": "2026-10-21" },
      payload: JSON.stringify({ model: model, max_tokens: 600, system: system, messages: messages, output_config: { effort: "low" } })
    });
    if (r.getResponseCode() === 200) {
      var d = JSON.parse(r.getContentText());
      var t = (d.content || []).filter(function (b) { return b.type === "text"; }).map(function (b) { return b.text; }).join("").trim();
      if (t && d.stop_reason !== "refusal") return { ok: true, text: t, model: model };
      errs.push("claude empty");
    } else {
      errs.push("claude " + r.getResponseCode());
    }
  }
  if (!gkey && !ckey) return { ok: false, reason: "no_key" };
  return { ok: false, reason: "model_error", detail: errs.join(" | ") };
}

// Run once from the editor (select testChat > Run) to check the key works.
function testChat() {
  var r = callModel_(buildSystem_({ name: "Maya Okafor", role: "Executive assistant" }, { club: "Test FC", record: "W1 D0 L0" }),
                     [{ role: "user", parts: [{ text: "Morning Maya, how are we doing?" }] }]);
  Logger.log(r.ok ? "OK via " + r.model + ": " + r.text : "FAILED: " + (r.reason || "") + " " + (r.detail || ""));
}

function clip_(s, n) { return String(s == null ? "" : s).substring(0, n); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
