/**
 * apps-script-booking, browser side. No dependencies, no build step.
 *
 *   import { attachForm } from "./booking.js";
 *   attachForm(document.querySelector("#booking"), { endpoint: "https://script.google.com/macros/s/.../exec" });
 */
const TIMEOUT_MS = 12000;

/**
 * Sends JSON to the Apps Script web app. Never throws.
 * Only an explicit { ok: true } from the script counts as delivered.
 */
export async function post(endpoint, body, { fetch: send = globalThis.fetch.bind(globalThis), timeoutMs = TIMEOUT_MS } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await send(endpoint, {
      method: "POST",
      // Apps Script can't answer a CORS preflight, and text/plain doesn't trigger one.
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
      redirect: "follow",
      signal: ctrl.signal,
    });
    const data = await res.json();
    return data && data.ok === true ? data : { ok: false, error: (data && data.error) || "server", field: data && data.field };
  } catch {
    return { ok: false, error: "network" };
  } finally {
    clearTimeout(timer);
  }
}

export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return "BK-" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

const MESSAGES = {
  sending: "Sending…",
  sent: "Request received. We'll email you once it's confirmed.",
  contactSent: "Message sent. We'll get back to you soon.",
  invalid: "Please check this field and try again.",
  failed: "We couldn't send your request. Please try again, or contact us directly.",
};

/**
 * Wires up a form. Field names are sent as they are: name, phone, email, service, date, time, notes
 * for a booking, or name, email, phone, message with data-type="contact".
 *
 * The form needs an element with data-status for messages. An element with data-fallback
 * (your phone number or email link) is shown only when sending fails.
 */
export function attachForm(form, { endpoint, messages = {}, onSent, ...options }) {
  const text = { ...MESSAGES, ...messages };
  const status = form.querySelector("[data-status]");
  const fallback = form.querySelector("[data-fallback]");
  const button = form.querySelector('[type="submit"]');
  const opened = performance.now();
  const trap = addHoneypot(form);
  let id = newId();
  let busy = false;
  if (status) status.setAttribute("role", "status");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    button.disabled = true;
    if (fallback) fallback.hidden = true;
    say("sending", text.sending);
    form.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));

    const type = form.dataset.type || "booking";
    const fields = Object.fromEntries(new FormData(form));
    delete fields[trap.name];
    const body = { ...fields, type, id, _gotcha: trap.value, _t: Math.round(performance.now() - opened) };
    const result = await post(endpoint, body, options);

    busy = false;
    button.disabled = false;
    if (result.ok) {
      say("sent", type === "contact" ? text.contactSent : text.sent);
      form.reset();
      id = newId(); // kept until now, so retrying after a timeout can't book twice
      if (onSent) onSent(body);
      return;
    }
    const field = result.error === "invalid" && result.field ? form.elements[result.field] : null;
    if (field) {
      field.setAttribute("aria-invalid", "true");
      field.focus();
      say("failed", text.invalid);
      return;
    }
    say("failed", text.failed);
    if (fallback) fallback.hidden = false;
  });

  function say(state, message) {
    form.dataset.state = state;
    if (status) status.textContent = message;
  }
}

/** A field people can't see or reach. Bots tend to fill it in, and the script then drops the request. */
function addHoneypot(form) {
  const wrap = document.createElement("div");
  wrap.setAttribute("aria-hidden", "true");
  wrap.style.cssText = "position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden";
  const input = document.createElement("input");
  Object.assign(input, { type: "text", name: "hp_website", tabIndex: -1, autocomplete: "off" });
  wrap.append(input);
  form.append(wrap);
  return input;
}
