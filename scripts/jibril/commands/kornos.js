 "use strict";

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function apiCall(api, method, args, timeout = 25000) {
  return new Promise((resolve, reject) => {
    if (typeof api?.[method] !== "function")
      return reject(new Error("Messenger API غير متاحة: " + method));

    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value);
    };

    const timer = setTimeout(
      () => finish(new Error("انتهت مهلة Messenger API: " + method)),
      timeout
    );

    try {
      const result = api[method](...args, (error, value) => {
        if (error instanceof Error) return finish(error);
        if (error) return finish(new Error(String(error)));
        finish(null, value ?? error);
      });
      if (result && typeof result.then === "function")
        result.then(value => finish(null, value), finish);
    } catch (error) {
      finish(error);
    }
  });
}

async function pendingGroups(api) {
  const [other, pending] = await Promise.all([
    apiCall(api, "getThreadList", [100, null, ["OTHER"]]),
    apiCall(api, "getThreadList", [100, null, ["PENDING"]])
  ]);

  const seen = new Set();
  return [...(other || []), ...(pending || [])].filter(t => {
    const id = String(t?.threadID || "");
    if (!id || !t.isGroup || seen.has(id)) return false;
    seen.add(id);
    return true;
  }).map(t => ({
    threadID: String(t.threadID),
    name: String(t.name || t.threadName || "بدون اسم")
  }));
}

async function groupInfo(api, threadID) {
  const t = await apiCall(api, "getThreadInfo", [String(threadID)]);
  return (
`📛 الاسم: ${t.threadName || t.name || "بدون اسم"}
🆔 الأيدي: ${threadID}
👥 الأعضاء: ${t.participantIDs?.length ?? "؟"}
👑 المشرفين: ${t.adminIDs?.length ?? "؟"}
💬 الرسائل: ${t.messageCount ?? "؟"}
😀 الإيموجي: ${t.emoji || "الافتراضي"}
🔐 موافقة الإضافة: ${t.approvalMode ? "مفعلة" : "متوقفة"}`
  );
}



async function send(api, text, threadID, replyTo) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value ?? null);
    };
    const timer = setTimeout(() => finish(new Error("انتهت مهلة إرسال رسالة كورنوس")), 15000);
    try {
      const result = api.sendMessage(text, String(threadID), finish, replyTo);
      if (result && typeof result.then === "function") {
        result.then(value => finish(null, value), finish);
      }
    } catch (error) {
      finish(error);
    }
  });
}

async function accept(api, threadID) {
  await apiCall(api, "handleMessageRequest", [String(threadID), true]);

  const prefix = global.utils?.getPrefix?.(threadID) || ".";
  const info = await groupInfo(api, threadID)
    .catch(() => `🆔 الأيدي: ${threadID}`);

  await send(api,
`✅ تم قبول طلب المجموعة وتفعيل البوت
━━━━━━━━━━━━
${info}
━━━━━━━━━━━━
💡 اكتب ${prefix}help لعرض الأوامر`,
    threadID
  );
}

async function command(api, event, args, startTime, loadData, saveData,
  timers, config, host, sent, botID, builtins, customs, commands, access = {}) {
  if (access.isDeveloper !== true) return;

  try {
    const sub = String(args?.[0] || "").trim();

    if (sub === "ايدي")
      return await send(api, await groupInfo(api, event.threadID), event.threadID, event.messageID);

    if (sub === "معلومات" && args?.[1])
      return await send(api, await groupInfo(api, args[1]), event.threadID, event.messageID);

    const list = await pendingGroups(api);
    if (!list.length)
      return await send(api, "📭 ما في طلبات مراسلة من قروبات", event.threadID, event.messageID);

    const text = list.map((t, i) =>
      `${i + 1}. ${t.name}\n   🆔 ${t.threadID}`
    ).join("\n");

    const result = await send(api,
`📨 طلبات المراسلة (${list.length})
━━━━━━━━━━━━
${text}
━━━━━━━━━━━━
رد على هذه الرسالة بـ:
• 1 2 3 ← قبول
• الكل ← قبول الجميع
• رفض 2 ← رفض الطلب
• معلومات 1 ← تفاصيل`,
      event.threadID, event.messageID
    );

    const messageID = result?.messageID || result?.messageId;
    if (!messageID) throw new Error("لم أستطع تسجيل رسالة قائمة الطلبات.");

    global.GoatBot.onReply.set(String(messageID), {
      commandName: "kornos",
      author: String(event.senderID),
      threadID: String(event.threadID),
      list
    });
  } catch (error) {
    console.error("[KORNOS]", error);
    await send(api, "❌ خطأ: " + String(error.message || error).slice(0, 180),
      event.threadID, event.messageID).catch(() => {});
  }
}

command.onReply = async function ({ api, event, message, Reply }) {
  if (!Reply || String(event.senderID) !== String(Reply.author)) return;
  if (String(event.threadID) !== String(Reply.threadID)) return;

  const words = String(event.body || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return;

  const action = ["رفض", "معلومات"].includes(words[0])
    ? words.shift()
    : "قبول";

  const nums = words[0] === "الكل" && action === "قبول"
    ? Reply.list.map((_, i) => i + 1)
    : [...new Set(words.map(Number))];

  if (!nums.length || nums.some(n =>
    !Number.isInteger(n) || n < 1 || !Reply.list[n - 1]
  )) {
    return send(api, "⚠️ رقم غير صحيح", event.threadID, event.messageID);
  }

  let done = 0;
  const failed = [];

  for (const n of nums) {
    const { threadID } = Reply.list[n - 1];
    try {
      if (action === "معلومات") {
        await send(api, await groupInfo(api, threadID),
          event.threadID, event.messageID);
      } else if (action === "رفض") {
        await apiCall(api, "handleMessageRequest", [
          String(threadID), false
        ]);
      } else {
        await accept(api, threadID);
      }
      done++;
    } catch (error) {
      console.error("[KORNOS]", error);
      failed.push(n);
    }
    if (n !== nums[nums.length - 1]) await sleep(3000);
  }

  if (action !== "معلومات") {
    await send(api,
      `✅ تم ${action} ${done} قروب` +
      (failed.length ? `\n❌ فشل: ${failed.join("، ")}` : ""),
      event.threadID, event.messageID);
  }
};

module.exports = command;
module.exports.onReply = command.onReply;
module.exports.aliases = ["كورنوس", "kornos"];
