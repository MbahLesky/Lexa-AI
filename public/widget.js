/*
 * Lespa's AI assistant: embeddable chat widget.
 * Add to any page:
 *   <script src="https://ai.iamlespa.com/widget.js" data-api="https://ai.iamlespa.com" defer></script>
 * data-api is where the assistant server runs (defaults to where this file is served from).
 */
(function () {
  "use strict";
  var script = document.currentScript;
  var API = ((script && script.getAttribute("data-api")) || new URL(script.src).origin).replace(/\/$/, "");
  var STORE = "lespa-assistant-chat";
  var WHATSAPP = "https://wa.me/237679682626";
  var name = "Lexa";
  var history = [];
  try { history = JSON.parse(sessionStorage.getItem(STORE) || "[]"); } catch (e) { history = []; }

  var css = "\
.la-btn{position:fixed;right:20px;bottom:20px;z-index:2147483000;width:60px;height:60px;border-radius:50%;border:0;cursor:pointer;background:#6ee7b7;color:#0f1720;box-shadow:0 8px 24px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;transition:transform .2s}\
.la-btn:hover{transform:scale(1.06)}.la-btn:focus-visible{outline:3px solid #fff;outline-offset:2px}\
.la-panel{position:fixed;right:20px;bottom:92px;z-index:2147483000;width:min(380px,calc(100vw - 32px));height:min(560px,calc(100vh - 120px));display:none;flex-direction:column;background:#0b1220;color:#e6eef6;border:1px solid rgba(255,255,255,.08);border-radius:16px;overflow:hidden;box-shadow:0 16px 48px rgba(0,0,0,.45);font:14px/1.5 Poppins,system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}\
.la-panel.la-open{display:flex}\
.la-head{display:flex;align-items:center;gap:10px;padding:14px 16px;background:#0f1720;border-bottom:1px solid rgba(255,255,255,.06)}\
.la-avatar{width:34px;height:34px;border-radius:50%;display:block;flex-shrink:0}\
.la-title{font-weight:600}.la-sub{font-size:12px;color:#94a3b8}\
.la-close{margin-left:auto;background:none;border:0;color:#94a3b8;font-size:22px;cursor:pointer;line-height:1}\
.la-log{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px}\
.la-msg{max-width:85%;padding:9px 12px;border-radius:14px;white-space:pre-wrap;word-wrap:break-word}\
.la-bot{align-self:flex-start;background:rgba(255,255,255,.06);border-bottom-left-radius:4px}\
.la-user{align-self:flex-end;background:#6ee7b7;color:#0f1720;border-bottom-right-radius:4px}\
.la-msg a{color:inherit;text-decoration:underline}\
.la-imgs{display:flex;flex-direction:column;gap:6px;max-width:85%;align-self:flex-start}\
.la-imgs a{display:block;border-radius:12px;overflow:hidden;line-height:0}\
.la-imgs img{width:100%;height:auto;display:block}\
.la-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 16px 10px}\
.la-chip{background:none;border:1px solid rgba(110,231,183,.5);color:#6ee7b7;border-radius:999px;padding:5px 11px;font:inherit;font-size:12px;cursor:pointer}\
.la-chip:hover{background:rgba(110,231,183,.1)}\
.la-form{display:flex;gap:8px;padding:12px;border-top:1px solid rgba(255,255,255,.06)}\
.la-input{flex:1;resize:none;border:1px solid rgba(255,255,255,.12);background:#0f1720;color:inherit;border-radius:10px;padding:9px 11px;font:inherit;max-height:96px}\
.la-input:focus{outline:2px solid #6ee7b7;outline-offset:0}\
.la-send{border:0;border-radius:10px;background:#6ee7b7;color:#0f1720;padding:0 14px;font-weight:600;cursor:pointer}\
.la-send:disabled{opacity:.5;cursor:default}\
.la-typing{color:#94a3b8;font-style:italic}\
.la-foot{font-size:11px;color:#94a3b8;text-align:center;padding:0 12px 10px}";

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Render text safely, turning URLs into links.
  function renderText(node, text) {
    var parts = String(text).split(/(https?:\/\/[^\s)]+)/g);
    parts.forEach(function (p, i) {
      if (i % 2 === 1) {
        var a = el("a", null, p);
        a.href = p; a.target = "_blank"; a.rel = "noopener noreferrer";
        node.appendChild(a);
      } else if (p) {
        node.appendChild(document.createTextNode(p));
      }
    });
  }

  function init() {
    var style = el("style"); style.textContent = css; document.head.appendChild(style);

    var btn = el("button", "la-btn");
    btn.setAttribute("aria-label", "Chat with Lespa's assistant");
    btn.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 5h16v11H8l-4 4V5z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

    var panel = el("div", "la-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Chat with " + name);
    var head = el("div", "la-head");
    var avatar = document.createElement("img"); avatar.className = "la-avatar"; avatar.src = API + "/lexa-icon.svg"; avatar.alt = "";
    var titles = el("div");
    var title = el("div", "la-title", name + " for Lespa");
    titles.appendChild(title);
    titles.appendChild(el("div", "la-sub", "AI assistant"));
    var close = el("button", "la-close", "×"); close.setAttribute("aria-label", "Close chat");
    head.appendChild(avatar); head.appendChild(titles); head.appendChild(close);

    var log = el("div", "la-log"); log.setAttribute("aria-live", "polite");
    var chips = el("div", "la-chips");
    ["What does Lespa do?", "Show me projects", "I need a quote", "I'd like to hire Lespa"].forEach(function (q) {
      var c = el("button", "la-chip", q);
      c.type = "button";
      c.addEventListener("click", function () { send(q); });
      chips.appendChild(c);
    });
    var form = el("form", "la-form");
    var input = el("textarea", "la-input"); input.rows = 1; input.placeholder = "Ask me anything about Lespa…"; input.maxLength = 2000;
    input.setAttribute("aria-label", "Your message");
    var sendBtn = el("button", "la-send", "Send"); sendBtn.type = "submit";
    form.appendChild(input); form.appendChild(sendBtn);
    var foot = el("div", "la-foot");
    foot.appendChild(document.createTextNode("AI assistant, it can make mistakes. Prefer a human? "));
    var wa = el("a", null, "WhatsApp Lespa"); wa.href = WHATSAPP; wa.target = "_blank"; wa.rel = "noopener noreferrer"; wa.style.color = "#6ee7b7";
    foot.appendChild(wa);

    panel.appendChild(head); panel.appendChild(log); panel.appendChild(chips); panel.appendChild(form); panel.appendChild(foot);
    document.body.appendChild(panel); document.body.appendChild(btn);

    function add(role, text, images) {
      var m = el("div", "la-msg " + (role === "user" ? "la-user" : "la-bot"));
      if (text) { renderText(m, text); log.appendChild(m); }
      if (images && images.length) {
        var box = el("div", "la-imgs");
        images.forEach(function (img) {
          if (!/^https:\/\//.test(img.url)) return;
          var a = el("a"); a.href = /^https:\/\//.test(img.page) ? img.page : img.url; a.target = "_blank"; a.rel = "noopener noreferrer";
          var i = el("img"); i.src = img.url; i.alt = img.alt || ""; i.loading = "lazy";
          i.onload = function () { log.scrollTop = log.scrollHeight; };
          a.appendChild(i); box.appendChild(a);
        });
        log.appendChild(box);
      }
      log.scrollTop = log.scrollHeight;
      return m;
    }
    function greet() {
      add("assistant", "Hi, I'm " + name + ", Lespa's assistant. I can tell you about Lespa's design and development work, or help you start a project. How can I help?");
    }
    history.forEach(function (m) { add(m.role, m.content, m.images); });
    if (!history.length) greet(); else chips.style.display = "none";

    function toggle(open) {
      panel.classList.toggle("la-open", open);
      if (open) input.focus(); else btn.focus();
    }
    btn.addEventListener("click", function () { toggle(!panel.classList.contains("la-open")); });
    close.addEventListener("click", function () { toggle(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && panel.classList.contains("la-open")) toggle(false); });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener("submit", function (e) { e.preventDefault(); send(input.value); });

    var busy = false;
    function send(text) {
      text = (text || "").trim();
      if (!text || busy) return;
      busy = true; sendBtn.disabled = true; chips.style.display = "none";
      input.value = "";
      add("user", text);
      history.push({ role: "user", content: text });
      var typing = add("assistant", name + " is typing…"); typing.classList.add("la-typing");
      fetch(API + "/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-20).map(function (m) { return { role: m.role, content: m.content }; }) }),
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          typing.remove();
          var text = res.ok ? res.d.reply : (res.d && res.d.error) || "Something went wrong.";
          var imgs = res.ok && Array.isArray(res.d.images) ? res.d.images.slice(0, 3) : [];
          add("assistant", text, imgs);
          if (res.ok) history.push({ role: "assistant", content: text || "(pictures)", images: imgs });
          else history.pop();
          sessionStorage.setItem(STORE, JSON.stringify(history));
        })
        .catch(function () {
          typing.remove(); history.pop();
          add("assistant", "I can't connect right now. You can message Lespa on WhatsApp: " + WHATSAPP);
        })
        .finally(function () { busy = false; sendBtn.disabled = false; input.focus(); });
    }

    // Pick up the configured name from the server.
    fetch(API + "/api/health").then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.name && d.name !== name) {
        name = d.name; title.textContent = name + " for Lespa";
        panel.setAttribute("aria-label", "Chat with " + name);
        if (!history.length) { log.innerHTML = ""; greet(); }
      }
    }).catch(function () {});
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
