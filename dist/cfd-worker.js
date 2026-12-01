import { solveCFDGenerator } from "./cfd-core.js";
import { traceLines } from "./flow-lines.js";
let currentField = null, currentKey = "", currentConfig = null;
let resumeState = null, generation = 0, paused = false, active = null, timer = null;
// 0.9.7: chunks run for about 40 ms and the next one is queued through a MessageChannel, because a nested zero
// timeout waits at least 4 ms each time and can be throttled further.
// Where MessageChannel is missing (some test sandboxes), a zero timeout is the fallback.
const channel = typeof MessageChannel === "function" ? new MessageChannel() : null;
if (channel) {
  channel.port1.onmessage = () => { const task = timer; timer = null; if (task) runChunk(task); };
  // Outside a browser (the Node checks load this file directly) an open port would keep the process alive.
  channel.port1.unref?.();
}
const schedule = task => {
  timer = task;
  if (channel) channel.port2.postMessage(0);
  else setTimeout(() => { const next = timer; timer = null; if (next) runChunk(next); }, 0);
};
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function runChunk(task) {
  timer = null;
  if (task.generation !== generation || paused) return;
  try {
    const deadline = now() + 40;
    let step = task.iterator.next();
    while (!step.done && now() < deadline) step = task.iterator.next();
    if (!step.done) {
      self.postMessage({ type: "progress", key: task.key, ...step.value });
      schedule(task);
    } else {
      const field = step.value;
      resumeState = field._resume; delete field._resume;
      currentField = field; currentKey = task.key; currentConfig = task.config; active = null;
      self.postMessage({ type: "result", key: task.key, field });
    }
  } catch (error) {
    active = null; resumeState = null;
    self.postMessage({ type: "error", key: task.key, message: error.message });
  }
}

self.onmessage = ({ data }) => {
  const { key, config, type, trace } = data;
  if (type === "pause") { paused = true; timer = null; return; }
  if (type === "resume") { if (paused) { paused = false; if (active) schedule(active); } return; }
  if (type === "cancel") { generation++; timer = null; active = null; return; }
  if (type === "trace") {
    try {
      if (currentField && key === currentKey && trace) self.postMessage({ type: "lines", key, traceKey: trace.key, lines: traceLines(currentField, currentConfig, trace.count, trace.layer) });
    } catch (error) { self.postMessage({ type: "error", key, message: error.message }); }
    return;
  }
  const resume = type === "continue" && key === currentKey ? resumeState : null;
  generation++; timer = null;
  if (!resume) { resumeState = null; currentField = null; currentKey = ""; }
  active = { generation, key, config, iterator: solveCFDGenerator(config, null, resume) };
  if (!paused) runChunk(active);
};
