"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { isThreadDisabled, setThreadDisabled } = require("../JIBRIL/command-control");
const { isThreadDisabled, setThreadDisabled } = require("../JIBRIL/command-control");

const DATA_DIR = path.resolve(process.env.JIBRIL_DATA_DIR || path.join(__dirname, "../..", "jibril-data"));
const SESSION_ID = /^[12]$/.test(String(process.env.JIBRIL_SESSION_ID || "1")) ? String(process.env.JIBRIL_SESSION_ID || "1") : "1";
const SUFFIX = SESSION_ID === "1" ? "" : SESSION_ID;
const STATE_FILE = path.join(DATA_DIR, `messenger-state-${SESSION_ID}.json`);
const FLOW_FILE = path.join(DATA_DIR, `admin-flow-${SESSION_ID}.json`);
const MENU = [
  "『 جبريل 』",
  "[ نظام الإدارة الآلي ]",
  "----------",
  "[ النظام : يعمل ]",
  "[ اختر العملية ]",
  "----------",
  "[ 1 ] حالة النظام",
  "[ 2 ] قاعدة بيانات المجموعات",
  "[ 3 ] قاعدة بيانات المحادثات الخاصة",
  "[ 4 ] طلبات المراسلة",
  "[ 5 ] فاحص المعرّفات",
  "[ 6 ] التحكم بالأوامر",
  "----------",
  "أرسل رقم الخيار",
  "[ 0 ] BACK TO MAIN MENU",
  "----------"
].join("\n");

function readJson(file, fallback = {}) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
  try { fs.chmodSync(file, 0o600); } catch {}
}
function normalizeFacebookId(value) {
  const text = String(value || "").trim();
  const match = text.match(/(?:https?:\/\/)?(?:www\.)?facebook\.com\/profile\.php\?[^\s#]*?\bid=(\d{5,30})/i);
  return match ? match[1] : text;
}
function validId(value) { return /^\d{5,30}$/.test(normalizeFacebookId(value)); }
function isDeveloper(senderID, access = {}) {
  if (access.isDeveloper === true || access.isDev === true) return true;
  const config = global.GoatBot?.config || {};
  return (config.adminBot || []).map(String).includes(String(senderID || ""));
}
function send(api, text, threadID, replyTo) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value || null);
    };
    const timer = setTimeout(() => done(new Error("انتهت مهلة إرسال رسالة الإدارة")), 20000);
    try {
      const result = api.sendMessage(String(text), String(threadID), done, replyTo);
      if (result && typeof result.then === "function") result.then(value => done(null, value), done);
    } catch (error) { done(error); }
  });
}
function apiCall(api, method, args, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    if (typeof api?.[method] !== "function") return reject(new Error("واجهة ماسنجر لا تدعم " + method));
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => finish(new Error("انتهت مهلة طلب Messenger")), timeoutMs);
    try {
      const result = api[method](...args, (error, value) => finish(error, value));
      if (result && typeof result.then === "function") result.then(value => finish(null, value), finish);
    } catch (error) { finish(error); }
  });
}
function getFlow() { return readJson(FLOW_FILE, {}); }
function saveFlow(flow) { writeJson(FLOW_FILE, flow); }
function flowKey(threadID, senderID) { return `${threadID}:${senderID}`; }
function setFlow(threadID, senderID, value) {
  const flow = getFlow();
  const key = flowKey(threadID, senderID);
  if (value) flow[key] = { ...value, updatedAt: Date.now() };
  else delete flow[key];
  saveFlow(flow);
}
function getState() { return readJson(STATE_FILE, { threads: [], groups: [], privateThreads: [], requests: [], disabledThreads: [] }); }
function isManaged(state, threadID) {
  return !isThreadDisabled(state, threadID);
}
function formatTime(value) {
  if (!value) return "غير معروف";
  const numeric = Number(value);
  const date = new Date(Number.isFinite(numeric) && numeric > 0 ? (numeric < 1e12 ? numeric * 1000 : numeric) : value);
  return Number.isNaN(date.getTime()) ? "غير معروف" : date.toISOString().replace("T", " ").slice(0, 16);
}
function statusText(api) {
  const state = getState();
  const status = readJson(path.join(DATA_DIR, `bot-status${SUFFIX}.json`), {});
  const memory = process.memoryUsage();
  const cpu = require("node:os").loadavg().map(value => value.toFixed(2)).join(" / ");
  let botID = "غير متاح";
  try { botID = String(api.getCurrentUserID()); } catch {}
  return [
    "----------", "[ حالة النظام ]", "----------",
    `الجلسة : ${SESSION_ID}`, `معرّف البوت : ${botID}`,
    `SESSION STATE : ${status.online === true ? "ONLINE" : "غير معروف"}`,
    `اتصال ماسنجر : ${state.connected === true ? "متصل" : "غير متصل"}`,
    `آخر مزامنة : ${state.updatedAt ? formatTime(state.updatedAt) : "لم تتم"}`,
    `المجموعات : ${Array.isArray(state.groups) ? state.groups.length : 0}`,
    `المحادثات الخاصة : ${Array.isArray(state.privateThreads) ? state.privateThreads.length : 0}`,
    `طلبات المراسلة : ${Array.isArray(state.requests) ? state.requests.length : 0}`,
    `المجموعات المفعّلة : ${(Array.isArray(state.groups) ? state.groups : []).filter(item => !isThreadDisabled(state, item.threadID)).length}`,
    `مدة التشغيل : ${Math.floor(process.uptime())} ثانية`,
    `استهلاك الذاكرة : ${Math.round(memory.rss / 1048576)} ميجابايت`,
    `الذاكرة المستخدمة : ${Math.round(memory.heapUsed / 1048576)} ميجابايت`,
    `حمل المعالج : ${cpu}`,
    ...(state.error ? [`خطأ المزامنة : ${String(state.error).slice(0, 130)}`] : []),
    "----------", "أرسل 0 للعودة"
  ].join("\n");
}
function getItems(state, kind) {
  if (kind === "groups") return Array.isArray(state.groups) ? state.groups : [];
  if (kind === "private") return Array.isArray(state.privateThreads) ? state.privateThreads : [];
  return Array.isArray(state.requests) ? state.requests : [];
}
function filteredItems(items, query) {
  const q = normalizeFacebookId(query).toLocaleLowerCase();
  if (!q) return items;
  return items.filter(item => [item.name, item.threadID, item.snippet, ...(item.participantIDs || [])].some(value => String(value || "").toLocaleLowerCase().includes(q)));
}
function listText(title, items, state, kind, page = 0, query = "") {
  const list = filteredItems(Array.isArray(items) ? items : [], query);
  const size = 8, pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const lines = ["----------", "[ " + title + " ]", "----------", "الإجمالي : " + list.length, "PAGE : " + (current + 1) + " / " + pages];
  if (query) lines.push("البحث : " + String(query).slice(0, 60));
  if (!list.length) lines.push("لا توجد نتائج");
  for (const [index, item] of list.slice(current * size, current * size + size).entries()) {
    const id = String(item.threadID || "");
    const count = Number(item.participantIDs?.length || item.participantCount || 0);
    lines.push("", "[" + (index + 1) + "] " + String(item.name || "محادثة بلا اسم").slice(0, 60),
      "المعرّف : " + id, ...(kind === "groups" ? ["الأعضاء : " + (count || "غير معروف")] : []),
      "غير المقروء : " + Number(item.unreadCount || 0), "COMMANDS : " + (isManaged(state, id) ? "ENABLED" : "DISABLED"));
  }
  lines.push("", "[ N ] التالي  [ P ] السابق", "[ S ] SEARCH  [ R ] RESET SEARCH",
    "أرسل رقم العنصر لفتحه", "أرسل 0 للقائمة الرئيسية", "----------");
  return lines.join("\n");
}
function detailText(item, state, kind) {
  const id = String(item.threadID || "");
  const participants = Array.isArray(item.participantIDs) ? item.participantIDs : [];
  return ["----------", "[ تفاصيل المحادثة ]", "----------",
    "الاسم : " + String(item.name || "غير معروف").slice(0, 90), "المعرّف : " + id,
    "النوع : " + (kind === "groups" ? "مجموعة" : kind === "private" ? "محادثة خاصة" : "طلب مراسلة"),
    "الأعضاء : " + (participants.length || item.participantCount || "غير معروف"),
    "غير المقروء : " + Number(item.unreadCount || 0), "آخر رسالة : " + String(item.snippet || "لا توجد معاينة").replace(/[\\r\\n]+/g, " ").slice(0, 150),
    "COMMANDS : " + (isManaged(state, id) ? "ENABLED" : "DISABLED"), "----------",
    "[ 1 ] TOGGLE COMMANDS", "[ 2 ] SCAN THREAD / HISTORY", ...(kind === "groups" ? ["[ 3 ] عرض معرّفات الأعضاء"] : []), "[ 0 ] العودة إلى القائمة", "----------"].join("\n");
}
function membersText(item, page = 0) {
  const ids = Array.isArray(item.participantIDs) ? item.participantIDs.map(String) : [];
  const size = 15;
  const pages = Math.max(1, Math.ceil(ids.length / size));
  const current = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const lines = [
    "----------", "[ معرّفات أعضاء المجموعة ]", "----------",
    "المجموعة : " + String(item.name || "غير معروف").slice(0, 70),
    "معرّف المجموعة : " + String(item.threadID || ""),
    "إجمالي الأعضاء : " + ids.length,
    "PAGE : " + (current + 1) + " / " + pages,
    "----------"
  ];
  if (!ids.length) lines.push("لا توجد معرّفات أعضاء محفوظة.");
  else ids.slice(current * size, current * size + size).forEach((id, i) => {
    lines.push((current * size + i + 1) + ". " + id);
  });
  lines.push("----------", "[ N ] التالي  [ P ] السابق", "[ 0 ] العودة إلى تفاصيل المجموعة", "----------");
  return lines.join("\n");
}
function showList(api, event, senderID, kind, page = 0, query = "") {
  const state = getState(), items = getItems(state, kind);
  const title = kind === "groups" ? "GROUP DATABASE" : kind === "private" ? "PRIVATE DATABASE" : "MESSAGE REQUESTS";
  setFlow(event.threadID, senderID, { step: "list", kind, page, query });
  return send(api, listText(title, items, state, kind, page, query), event.threadID, event.messageID);
}
async function scanText(api, threadID, targetID) {
  let info;
  try { info = await apiCall(api, "getThreadInfo", [targetID], 25000); }
  catch (error) { return [ "----------", "[ فاحص المعرّفات ]", `ID : ${targetID}`, "الحالة : فشل البحث", `الخطأ : ${String(error.message || error).slice(0, 180)}`, "أرسل 0 للعودة", "----------" ].join("\n"); }
  let messages = [];
  try { messages = await apiCall(api, "getThreadHistory", [targetID, 12, null], 30000); } catch {}
  const participants = Array.isArray(info?.participantIDs) ? info.participantIDs.map(String) : [];
  const isGroup = typeof info?.isGroup === "boolean" ? info.isGroup : participants.length > 2;
  const name = String(info?.threadName || info?.name || (isGroup ? "مجموعة" : "محادثة خاصة"));
  const lines = [
    "----------", "[ فاحص المعرّفات ]", `الاسم : ${name.slice(0, 90)}`,
    `ID : ${targetID}`, `TYPE : ${isGroup ? "مجموعة" : "خاص / مستخدم"}`,
    `عدد المشاركين : ${participants.length}`,
    ...participants.slice(0, 15).map((id, index) => `  ${index + 1}. ${id}`),
    `الرسائل الأخيرة : ${Array.isArray(messages) ? messages.length : 0}`
  ];
  for (const item of (Array.isArray(messages) ? messages : []).slice(-5)) {
    const sender = String(item?.senderID || item?.senderId || "unknown");
    const body = String(item?.body || item?.message || item?.text || "[بدون نص]").replace(/[\r\n]+/g, " ").slice(0, 140);
    lines.push(`- ${sender}: ${body}`);
  }
  lines.push("أرسل 0 للعودة", "----------");
  return lines.join("\n");
}
async function handleChoice(api, event, senderID, choice) {
  const threadID = String(event.threadID);
  if (choice === "0") { setFlow(threadID, senderID, { step: "menu" }); return send(api, MENU, threadID, event.messageID); }
  if (choice === "1") { setFlow(threadID, senderID, { step: "menu" }); return send(api, statusText(api), threadID, event.messageID); }
  if (choice === "2") return showList(api, event, senderID, "groups");
  if (choice === "3") return showList(api, event, senderID, "private");
  if (choice === "4") return showList(api, event, senderID, "requests");
  if (choice === "5") { setFlow(threadID, senderID, { step: "scan_id" }); return send(api, ["----------", "[ فاحص المعرّفات ]", "أرسل معرّف مستخدم أو مجموعة أو محادثة", "أرقام فقط : من 5 إلى 30 رقماً", "أرسل 0 للعودة", "----------"].join("\n"), threadID, event.messageID); }
  if (choice === "6") { setFlow(threadID, senderID, { step: "control_id" }); return send(api, ["----------", "[ التحكم بالأوامر ]", "أرسل معرّف المحادثة المستهدفة", "أرسل 0 للعودة", "----------"].join("\n"), threadID, event.messageID); }
  return send(api, MENU, threadID, event.messageID);
}
async function handleChat({ api, event, access = {} }) {
  const senderID = String(event?.senderID || event?.userID || event?.author || "");
  const threadID = String(event?.threadID || "");
  if (!threadID || !isDeveloper(senderID, access)) return;
  if (/^[^\p{L}\p{N}]{0,4}(?:admin|إدارة|ادارة)(?:\s|$)/iu.test(String(event?.body || "").trim())) return;
  const flow = getFlow();
  const key = flowKey(threadID, senderID);
  const current = flow[key];
  if (!current) return;
  const body = String(event?.body || "").trim();
  const lower = body.toLocaleLowerCase();
  if (["cancel", "الغاء", "إلغاء", "خروج", "إيقاف", "ايقاف", "stop", "off"].includes(lower)) { setFlow(threadID, senderID, null); return send(api, "تم إغلاق جلسة الإدارة.", threadID, event.messageID); }
  if (body === "0") {
    if (current.step === "members") {
      const state = getState();
      const item = getItems(state, current.kind).find(value => String(value.threadID) === String(current.targetID));
      if (item) {
        setFlow(threadID, senderID, { step: "detail", kind: current.kind, page: current.page || 0, query: current.query || "", targetID: current.targetID });
        return send(api, detailText(item, state, current.kind), threadID, event.messageID);
      }
    }
    if (current.step === "detail" || current.step === "search") return showList(api, event, senderID, current.kind, current.page || 0, current.query || "");
    return handleChoice(api, event, senderID, "0");
  }
  if (Date.now() - Number(current.updatedAt || 0) > 15 * 60 * 1000) { setFlow(threadID, senderID, null); return send(api, "انتهت جلسة الإدارة. أرسل إدارة لفتحها مجدداً.", threadID, event.messageID); }
  if (current.step === "menu") {
    if (/^[1-6]$/.test(body)) return handleChoice(api, event, senderID, body);
    return send(api, "أرسل رقماً من 1 إلى 6 أو 0. أرسل إلغاء لإغلاق الجلسة.", threadID, event.messageID);
  }
  if (current.step === "list") {
    const state = getState(), all = filteredItems(getItems(state, current.kind), current.query);
    const pages = Math.max(1, Math.ceil(all.length / 8));
    if (["n", "next", "التالي"].includes(lower)) return showList(api, event, senderID, current.kind, Math.min(pages - 1, (current.page || 0) + 1), current.query);
    if (["p", "prev", "السابق"].includes(lower)) return showList(api, event, senderID, current.kind, Math.max(0, (current.page || 0) - 1), current.query);
    if (["s", "search", "بحث"].includes(lower)) { setFlow(threadID, senderID, { step: "search", kind: current.kind, page: 0, query: "" }); return send(api, "أرسل الاسم أو المعرّف للبحث.", threadID, event.messageID); }
    if (["r", "reset", "مسح"].includes(lower)) return showList(api, event, senderID, current.kind, 0, "");
    if (/^\d+$/.test(body)) {
      const item = all.slice((current.page || 0) * 8, (current.page || 0) * 8 + 8)[Number(body) - 1];
      if (!item) return send(api, "رقم العنصر غير صحيح. اختر من 1 إلى 8.", threadID, event.messageID);
      setFlow(threadID, senderID, { step: "detail", kind: current.kind, page: current.page || 0, query: current.query || "", targetID: String(item.threadID || "") });
      return send(api, detailText(item, state, current.kind), threadID, event.messageID);
    }
    return send(api, "استخدم N أو P أو S أو R أو أرسل رقم العنصر.", threadID, event.messageID);
  }
  if (current.step === "search") {
    if (!body) return send(api, "لا يمكن ترك نص البحث فارغاً.", threadID, event.messageID);
    return showList(api, event, senderID, current.kind, 0, body);
  }
  if (current.step === "detail") {
    const state = getState(), item = getItems(state, current.kind).find(value => String(value.threadID) === String(current.targetID));
    if (!item) return showList(api, event, senderID, current.kind, current.page || 0, current.query || "");
    if (body === "1") {
      const managed = new Set((Array.isArray(state.managedThreads) ? state.managedThreads : []).map(String));
      const enabled = !managed.has(String(current.targetID));
      if (enabled) managed.add(String(current.targetID)); else managed.delete(String(current.targetID));
      state.managedThreads = [...managed].slice(-1000); writeJson(STATE_FILE, state);
      setFlow(threadID, senderID, current);
      return send(api, detailText(item, getState(), current.kind) + "\\nSTATUS UPDATED : " + (enabled ? "مفعّل" : "معطّل"), threadID, event.messageID);
    }
    if (body === "2") { setFlow(threadID, senderID, { step: "menu" }); return send(api, await scanText(api, current.targetID), threadID, event.messageID); }
    if (body === "3" && current.kind === "groups") {
      setFlow(threadID, senderID, { step: "members", kind: current.kind, page: 0, targetID: current.targetID, query: current.query || "" });
      return send(api, membersText(item, 0), threadID, event.messageID);
    }
    return send(api, "أرسل 1 للتبديل أو 2 للفحص أو 0 للعودة.", threadID, event.messageID);
  }
  if (current.step === "members") {
    const state = getState();
    const item = getItems(state, current.kind).find(value => String(value.threadID) === String(current.targetID));
    if (!item) return showList(api, event, senderID, current.kind, current.page || 0, current.query || "");
    const ids = Array.isArray(item.participantIDs) ? item.participantIDs : [];
    const pages = Math.max(1, Math.ceil(ids.length / 15));
    let page = Number(current.page) || 0;
    if (["n", "next", "التالي"].includes(lower)) page = Math.min(pages - 1, page + 1);
    else if (["p", "prev", "السابق"].includes(lower)) page = Math.max(0, page - 1);
    else return send(api, "استخدم N للتالي أو P للسابق أو 0 للعودة إلى التفاصيل.", threadID, event.messageID);
    setFlow(threadID, senderID, { ...current, page });
    return send(api, membersText(item, page), threadID, event.messageID);
  }
  if (current.step === "scan_id") {
    const targetID = normalizeFacebookId(body);
    if (!validId(targetID)) return send(api, "المعرّف غير صحيح. أرسل رابط Facebook أو من 5 إلى 30 رقماً.", threadID, event.messageID);
    setFlow(threadID, senderID, { step: "menu" });
    return send(api, await scanText(api, threadID, targetID), threadID, event.messageID);
  }
  if (current.step === "control_id") {
    const targetID = normalizeFacebookId(body);
    if (!validId(targetID)) return send(api, "المعرّف غير صحيح. أرسل رابط Facebook أو من 5 إلى 30 رقماً.", threadID, event.messageID);
    try {
      const info = await apiCall(api, "getThreadInfo", [targetID], 20000);
      const name = String(info?.threadName || info?.name || "غير معروف").slice(0, 80);
      setFlow(threadID, senderID, { step: "control_action", targetID });
      return send(api, ["----------", "[ التحكم بالأوامر ]", "الهدف : " + name, "معرّف الهدف : " + targetID,
        "[ 1 ] تفعيل أوامر جبريل", "[ 2 ] تعطيل أوامر جبريل", "أرسل 0 للعودة", "----------"].join("\n"), threadID, event.messageID);
    } catch (error) {
      return send(api, "فشل العثور على المحادثة: " + String(error.message || error).slice(0, 140), threadID, event.messageID);
    }
  }
  if (current.step === "control_action") {
    if (body !== "1" && body !== "2") return send(api, "أرسل 1 للتفعيل أو 2 للتعطيل أو 0 للعودة.", threadID, event.messageID);
    const state = getState();
    const managed = new Set((Array.isArray(state.managedThreads) ? state.managedThreads : []).map(String));
    const enabled = body === "1";
    if (enabled) managed.add(String(current.targetID)); else managed.delete(String(current.targetID));
    state.managedThreads = [...managed].slice(-500);
    writeJson(STATE_FILE, state);
    setFlow(threadID, senderID, { step: "menu" });
    return send(api, [
      "----------", "[ تم تحديث التحكم بالأوامر ]",
      `معرّف الهدف : ${current.targetID}`,
      `COMMANDS : ${enabled ? "مفعّل" : "معطّل"}`,
      "أرسل 0 للعودة", "----------"
    ].join("\n"), threadID, event.messageID);
  }
}
module.exports = async function (api, event, args, startTime, loadData, saveData, timers, config, host, sent, botID, builtins, customs, commands, access = {}) {
  const senderID = String(event?.senderID || event?.userID || event?.author || "");
  const threadID = String(event?.threadID || "");
  if (!threadID || !isDeveloper(senderID, access)) return;
  const action = String(args?.[1] || "").trim().toLocaleLowerCase();
  if (["إيقاف", "ايقاف", "stop", "off", "cancel", "إلغاء", "الغاء"].includes(action)) {
    setFlow(threadID, senderID, null);
    return send(api, "تم إيقاف جلسة الإدارة.", threadID, event?.messageID);
  }
  setFlow(threadID, senderID, { step: "menu" });
  return send(api, MENU, threadID, event?.messageID);
};
module.exports.handleChat = handleChat;
module.exports.buildMenu = () => MENU;
module.exports.validId = validId;
module.exports.listText = listText;
module.exports.detailText = detailText;
