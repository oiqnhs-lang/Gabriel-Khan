"use strict";

function isThreadDisabled(state, threadID) {
  const id = String(threadID || "");
  if (!id) return false;
  return (Array.isArray(state?.disabledThreads) ? state.disabledThreads : [])
    .map(String).includes(id);
}

function setThreadDisabled(state, threadID, disabled) {
  const id = String(threadID || "");
  if (!id) throw new Error("معرّف المجموعة غير صالح");

  const values = new Set(
    (Array.isArray(state.disabledThreads) ? state.disabledThreads : []).map(String)
  );

  if (disabled) values.add(id);
  else values.delete(id);

  state.disabledThreads = [...values].slice(-1000);
  return state;
}

module.exports = { isThreadDisabled, setThreadDisabled };
