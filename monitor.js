/* Cyn & Sip error monitoring (Sentry: errors and logs).
   The Sentry code is only downloaded when there is something to report (an error or a failed order save),
   so normal visits on cheap phones pay nothing for it. Recent log lines are kept and sent with the report.
   Customer names, phone numbers, emails and addresses are stripped before anything is sent. */
(function () {
  var DSN = "https://f782758ecc558f19a83483511603ef02@o4512345150455808.ingest.de.sentry.io/4512550978125904";
  var SDK = "https://browser.sentry-cdn.com/11.12.0/bundle.tracing.logs.metrics.min.js";
  var SRI = "sha384-Nx2SnJ4dvbymfKn4X2F+UIBbPyUmElkzLwrk+wv6inW1DUZlpilxNgpGPbZ787KC";
  var RELEASE = "cyn-and-sip@2026-12-05-quality-pass";
  if (!/^https?:$/.test(location.protocol) || /^(localhost|127\.)/.test(location.hostname)) return;

  var queue = [], logs = [], state = 0; // 0 idle, 1 loading, 2 ready
  function need() { if (state === 0) { state = 1; load(); } }
  function early(e) { queue.push(["ex", (e && (e.error || e.reason)) || e]); need(); }
  addEventListener("error", early);
  addEventListener("unhandledrejection", early);

  // Public helper: CynMonitor.capture("Order save failed", {level:"error", tags:{...}, extra:{...}})
  window.CynMonitor = {
    capture: function (msg, ctx) { if (state === 2) send(msg, ctx); else { queue.push(["msg", msg, ctx]); need(); } },
    log: function (level, msg, attrs) {
      if (state === 2 && window.Sentry.logger) window.Sentry.logger[level](msg, attrs || {});
      else { logs.push([level, msg, attrs]); if (logs.length > 30) logs.shift(); }
    }
  };
  function send(msg, ctx) {
    ctx = ctx || {};
    window.Sentry.withScope(function (scope) {
      scope.setLevel(ctx.level || "error");
      if (ctx.tags) scope.setTags(ctx.tags);
      if (ctx.extra) scope.setExtras(ctx.extra);
      window.Sentry.captureMessage(msg);
    });
  }

  var PII = [
    [/(\+?233|0)[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}/g, "[phone]"],
    [/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]"],
    [/maps\.google\.com\/\?q=[-\d.,]+/g, "maps.google.com/?q=[location]"]
  ];
  function scrubText(s) { if (typeof s !== "string") return s; for (var i = 0; i < PII.length; i++) s = s.replace(PII[i][0], PII[i][1]); return s; }
  function scrubDeep(o, depth) {
    if (depth > 6 || o == null) return o;
    if (typeof o === "string") return scrubText(o);
    if (Array.isArray(o)) return o.map(function (x) { return scrubDeep(x, depth + 1); });
    if (typeof o === "object") {
      for (var k in o) {
        if (/^(customer|name|phone|address|notes|email)$/i.test(k)) o[k] = "[removed]";
        else o[k] = scrubDeep(o[k], depth + 1);
      }
    }
    return o;
  }

  function init() {
    var S = window.Sentry; if (!S || !S.init) return;
    var host = location.hostname;
    S.init({
      dsn: DSN,
      release: RELEASE,
      environment: host === "cynthia-fast-foods.vercel.app" ? "production" : "preview",
      tracesSampleRate: 0,                         // no page-load tracing: keeps phones fast
      sendDefaultPii: false,
      ignoreErrors: ["ResizeObserver loop", "Non-Error promise rejection captured", "Load failed", "NetworkError when attempting to fetch resource"],
      denyUrls: [/extensions\//i, /^chrome:\/\//i, /^moz-extension:\/\//i, /^safari-extension:\/\//i],
      beforeBreadcrumb: function (b) {
        if (b.category === "console") return null;           // console output can contain order details
        if (b.data && b.data.url) b.data.url = scrubText(String(b.data.url).split("?")[0]);
        if (b.message) b.message = scrubText(b.message);
        return b;
      },
      beforeSend: function (ev) {
        if (ev.request) { if (ev.request.url) ev.request.url = String(ev.request.url).split("?")[0]; delete ev.request.cookies; delete ev.request.query_string; }
        if (ev.user) ev.user = { id: ev.user.id };
        if (ev.message) ev.message = scrubText(ev.message);
        if (ev.exception && ev.exception.values) ev.exception.values.forEach(function (v) { v.value = scrubText(v.value); });
        if (ev.extra) ev.extra = scrubDeep(ev.extra, 0);
        return ev;
      },
      beforeSendLog: function (log) {
        log.message = scrubText(log.message);
        if (log.attributes) log.attributes = scrubDeep(log.attributes, 0);
        return log;
      }
    });
    S.setTag("page", location.pathname.split("/")[1] || "site");
    removeEventListener("error", early); removeEventListener("unhandledrejection", early);
    state = 2;
    if (S.logger) logs.splice(0).forEach(function (l) { S.logger[l[0]](l[1], l[2] || {}); });
    queue.splice(0).forEach(function (q) {
      if (q[0] === "ex") S.captureException(q[1]);
      else if (q[0] === "msg") send(q[1], q[2]);
    });
  }

  function load() {
    var s = document.createElement("script");
    s.src = SDK; s.integrity = SRI; s.crossOrigin = "anonymous"; s.async = true;
    s.onload = init;
    s.onerror = function () { state = 0; };          // offline: try again on the next error
    document.head.appendChild(s);
  }
})();
