// Backup route for website orders.
// The website first saves an order straight to Firestore from the customer's phone.
// If that fails (weak network, blocked Google address, browser quirk), the site sends the
// same order here and this function saves it to Firestore from Vercel's servers instead.
// Orders keep their CFF- reference as the document id, so sending twice never makes duplicates.
// POST /api/order          {order}            → saves the order
// POST /api/order?log=1    {stage, status...} → only writes a line to the Vercel logs (no personal data)

const PROJECT = "cynthia-a3d2b";
const API_KEY = "AIzaSyCeOcDkhFAhu4bIVTLS-WybJuFh_nkETbI"; // public web key, same one the website uses
const KEYS = ["ref", "items", "discounts", "subtotal", "discount", "promo", "fee", "total", "mode", "pay",
  "customer", "phone", "address", "notes", "source", "status", "ts", "savedAt"];

const toFs = (v) => v === null || v === undefined ? { nullValue: null }
  : Array.isArray(v) ? { arrayValue: v.length ? { values: v.map(toFs) } : {} }
  : typeof v === "object" ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)])) } }
  : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "boolean" ? { booleanValue: v } : { stringValue: String(v) };

const str = (v, n) => String(v ?? "").slice(0, n);
const num = (v) => { const x = Number(v); return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0; };

function clean(o) {
  if (!o || typeof o !== "object") return null;
  const ref = str(o.ref, 12).toUpperCase();
  if (!/^CFF-[A-Z0-9]{4,8}$/.test(ref)) return null;
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 60).map((i) => ({
    id: str(i.id, 80), name: str(i.name, 120), cat: str(i.cat, 20), price: num(i.price), q: Math.max(1, Math.min(99, Math.round(num(i.q)) || 1)),
  }));
  if (!items.length) return null;
  return {
    ref, items,
    discounts: (Array.isArray(o.discounts) ? o.discounts : []).slice(0, 6).map((d) => ({ label: str(d.label, 80), amount: num(d.amount) })),
    subtotal: num(o.subtotal), discount: num(o.discount), promo: str(o.promo, 20), fee: num(o.fee), total: num(o.total),
    mode: o.mode === "pickup" ? "pickup" : "delivery", pay: str(o.pay, 30),
    customer: str(o.customer, 60), phone: str(o.phone, 30), address: str(o.address, 160), notes: str(o.notes, 300),
    source: "website", status: "new", ts: Math.round(num(o.ts)) || Date.now(), savedAt: Date.now(),
  };
}

async function save(order) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/orders?documentId=${order.ref}&key=${API_KEY}`;
  let last = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: toFs(Object.fromEntries(KEYS.map((k) => [k, order[k]]))).mapValue.fields }),
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok || r.status === 409) return { ok: true, status: r.status };
      last = `${r.status} ${(await r.text()).slice(0, 160).replace(/\s+/g, " ")}`;
      if (r.status === 400 || r.status === 403) break; // retrying won't change the answer
    } catch (e) { last = String(e && e.message || e).slice(0, 120); }
    await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
  }
  return { ok: false, error: last };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== "object") return res.status(400).json({ ok: false });

  if ("log" in (req.query || {})) {
    // Diagnostic line only: why the phone couldn't save directly. Never names, phones or addresses.
    console.warn("ORDER_CLIENT_FAIL", JSON.stringify({
      ref: str(body.ref, 12), stage: str(body.stage, 30), status: str(body.status, 10), error: str(body.error, 200),
      online: !!body.online, ua: str(req.headers["user-agent"], 160),
    }));
    return res.status(200).json({ ok: true });
  }

  const order = clean(body.order);
  if (!order) return res.status(400).json({ ok: false, error: "bad order" });
  const out = await save(order);
  console[out.ok ? "log" : "error"](out.ok ? "ORDER_RELAY_OK" : "ORDER_RELAY_FAIL", order.ref, order.total, out.ok ? out.status : out.error);
  return res.status(out.ok ? 200 : 502).json(out);
}
