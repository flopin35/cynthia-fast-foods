/* Cyn & Sip error monitoring (Sentry: errors, tracing, logs).
   Loads after the page so it never slows ordering. Errors that happen before it loads are queued.
   Customer names, phone numbers, emails and addresses are stripped before anything is sent. */
(function () {
  var DSN = "https://f782758ecc558f19a83483511603ef02@o4512345150455808.ingest.de.sentry.io/4512550978125904";
  var SDK = "https://browser.sentry-cdn.com/11.12.0/bundle.tracing.logs.metrics.min.js";
  var SRI = "sha384-Nx2SnJ4dvbymfKn4X2F+UIBbPyUmElkzLwrk+wv6inW1DUZlpilxNgpGPbZ787KC";
  var RELEASE = "cyn-and-sip@2026-12-05-quality-pass";
  if (!/^https?:$/.test(location.protocol) || /^(localhost|127\.)/.test(location.hostname)) return;

  var queue = [];
  function early(e) { queue.push(["ex", (e && (e.error || e.reason)) || e]); }
  addEventListener("error", early);
  addEventListener("unhandledrejection", early);

  // Public helper: CynMonitor.capture("Order save failed", {level:"error", tags:{...}, extra:{...}})
  window.CynMonitor = {
    capture: function (msg, ctx) { window.Sentry && window.Sentry.captureMessage ? send(msg, ctx) : queue.push(["msg", msg, ctx]); },
    log: function (level, msg, attrs) { window.Sentry && window.Sentry.logger ? window.Sentry.logger[level](msg, attrs || {}) : queue.push(["log", level, msg, attrs]); }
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
      integrations: [S.browserTracingIntegration()],
      tracesSampleRate: 0.2,
      tracePropagationTargets: [/^\/api\//],       // never add trace headers to Firebase or other hosts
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
    queue.splice(0).forEach(function (q) {
      if (q[0] === "ex") S.captureException(q[1]);
      else if (q[0] === "msg") send(q[1], q[2]);
      else if (q[0] === "log" && S.logger) S.logger[q[1]](q[2], q[3] || {});
    });
  }

  function load() {
    var s = document.createElement("script");
    s.src = SDK; s.integrity = SRI; s.crossOrigin = "anonymous"; s.async = true;
    s.onload = init;
    document.head.appendChild(s);
  }
  function later() { (window.requestIdleCallback || function (f) { setTimeout(f, 1200); })(load, { timeout: 4000 }); }
  if (document.readyState === "complete") later(); else addEventListener("load", later, { once: true });
})();
