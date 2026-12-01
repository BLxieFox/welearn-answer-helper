(() => {
  "use strict";

  if (window.__WL_ANSWER_BRIDGE__) return;
  window.__WL_ANSWER_BRIDGE__ = true;
  const markBridge = () => document.documentElement?.setAttribute("data-wl-bridge", "1");
  markBridge();
  document.addEventListener("DOMContentLoaded", markBridge, { once: true });

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (event.source !== window || !data || data.__wlBridgeRequest !== 1 || data.type !== "ai.chat") return;

    const reply = (result, error) => {
      window.postMessage({
        __wlBridgeResponse: 1,
        id: data.id,
        result,
        error: error ? String(error) : "",
      }, event.origin || location.origin);
    };

    try {
      chrome.runtime.sendMessage({ type: "WL_AI_CHAT", payload: data.payload }, (response) => {
        if (chrome.runtime.lastError) {
          reply(null, chrome.runtime.lastError.message || "扩展后台不可用");
          return;
        }
        reply(response || { ok: false, status: 0, text: "扩展后台没有响应" });
      });
    } catch (error) {
      reply(null, error.message || error);
    }
  });
})();
