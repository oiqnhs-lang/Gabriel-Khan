"use strict";

const DETAILS = [
  ["commands", "اوامر", "عرض قائمة الأوامر"],
  ["prefix", "بادئة", "تغيير بادئة الأوامر"],
  ["nik", "كنيات", "إدارة كنيات أعضاء المجموعة"],
  ["nm", "اسم", "حماية اسم المجموعة"],
  ["info", "hero", "بطاقة Hero السماوية ومعلومات النظام ومدة التشغيل"],
  ["unsend", "delete", "حذف رسالة البوت بالرد عليها"],
  ["song", "اغنية", "إرسال أغنية mp3 من يوتيوب"],
  ["addlok", "addlock", "حفظ الحسابات وإضافة حساب واحد عند مغادرة عضو"],
  ["devil", "ديفل", "نظام الرسائل والمؤقت دون مغادرة المجموعة"],
  ["angel", "ملاك", "نظام الملاك وإدارة أحداثه"],
  ["admin", "إدارة", "لوحة إدارة جبريل التفاعلية"],
  ["kornos", "كورنوس", "إدارة طلبات المراسلة والمجموعات"],
];

module.exports = async (api, event, args, startTime, loadData, saveData, timers, config, host, sent, botID, builtins, customs, commands, access = {}) => {
  if (access.isDeveloper !== true) return;
  const threadID = String(event?.threadID || "");
  if (!threadID) return;
  const data = await loadData();
  const prefix = String(data?.prefix || "/");
  const lines = ["╭━━〔 🕊️ أوامر جبريل 〕━━╮", ""];
  for (const [name, alias, description] of DETAILS) {
    if (name !== "commands" && typeof commands?.[name] !== "function") continue;
    const displayName = name === "addlok" ? "addlock" : name === "info" ? "hero" : name;
    const displayAlias = name === "addlok" ? "addlock" : name === "info" ? "info" : alias;
    lines.push(`• ${prefix}${displayName}  (${prefix}${displayAlias})`, `  ${description}`);
  }
  lines.push("", `ℹ️ البادئة الحالية: ${prefix}`, "🔒 جميع الأوامر للمطور المسجل فقط.");
  return api.sendMessage(lines.join("\n"), threadID, (err) => { if (err) console.error("[جبريل COMMANDS]", err.message || err); }, event?.messageID);
};
module.exports.aliases = ["help", "اوامر", "الأوامر", "الاوامر", "مساعدة"];
