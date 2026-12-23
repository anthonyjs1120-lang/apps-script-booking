import { attachForm } from "../web/booking.js";
import { mountReview } from "../web/review.js";
import { createGoogle, formatDate, loadScript, readConfig } from "../dev/google-mock.js";

const $ = (selector) => document.querySelector(selector);
const scrollBehavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
const read = async (path) => (await fetch(new URL(path, import.meta.url))).text();
const [code, configSource] = await Promise.all([read("../apps-script/Code.gs"), read("../apps-script/Config.gs")]);

// Not a real signature. The deployed script uses Google's HMAC-SHA-256; nothing here needs protecting.
const fakeHmac = (text, key) => {
  let h = 2166136261;
  return Array.from({ length: 32 }, (_, i) => {
    for (const ch of key + text + i) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h & 255;
  });
};

const config = { ...readConfig(configSource), minFillSeconds: 0, maxPerPhonePerHour: 100, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
const google = createGoogle({ hmac: fakeHmac, email: "you@example.com" });
const script = loadScript(code, config, google);
const fakeFetch = async (_url, { body }) => {
  await new Promise((done) => setTimeout(done, 350));
  return new Response(JSON.stringify(script.post(body)));
};

const form = $("#booking");
const setDate = () => {
  form.elements.date.value = formatDate(new Date(Date.now() + 3 * 86400000), config.timeZone, "yyyy-MM-dd");
};
setDate();

attachForm(form, {
  endpoint: "demo",
  fetch: fakeFetch,
  onSent() {
    setDate();
    $("#customer-mail").replaceChildren();
    $("#review").hidden = true;
    showMail($("#owner-mail"));
    $("#owner").scrollIntoView({ block: "nearest", behavior: scrollBehavior });
  },
});

function showMail(box) {
  const mail = google.mail.at(-1);
  const card = document.createElement("div");
  card.className = "message";
  const subject = document.createElement("p");
  subject.textContent = mail.subject;
  const to = document.createElement("span");
  to.textContent = "To " + mail.to;
  subject.append(to);
  const frame = document.createElement("iframe");
  frame.title = "Email: " + mail.subject;
  frame.sandbox = "allow-same-origin allow-popups";
  frame.srcdoc = mail.htmlBody;
  frame.addEventListener("load", () => {
    const doc = frame.contentDocument;
    doc.documentElement.style.overflow = "hidden";
    const fit = () => { frame.style.height = doc.documentElement.offsetHeight + "px"; };
    fit();
    new ResizeObserver(fit).observe(doc.body);
    doc.addEventListener("click", (event) => {
      const link = event.target.closest("a");
      if (!link) return;
      event.preventDefault();
      if (link.href.startsWith(config.reviewUrl)) openReview(new URL(link.href));
      else if (link.href.startsWith(config.bookingUrl)) form.elements.name.focus();
      else window.open(link.href, "_blank", "noopener");
    });
  });
  card.append(subject, frame);
  box.replaceChildren(card);
}

async function openReview(url) {
  const root = $("#review");
  const seen = google.mail.length;
  root.hidden = false;
  await mountReview(root, {
    endpoint: "demo",
    id: url.searchParams.get("id"),
    k: url.searchParams.get("k"),
    fetch: async (...args) => {
      const res = await fakeFetch(...args);
      if (google.mail.length > seen) decided();
      return res;
    },
  });
  root.scrollIntoView({ block: "nearest", behavior: scrollBehavior });
}

function decided() {
  showMail($("#customer-mail"));
  $("#calendar").hidden = google.events.length === 0;
  $("#calendar ul").replaceChildren(...google.events.map((ev) => {
    const li = document.createElement("li");
    li.textContent = `${formatDate(ev.start, config.timeZone, "EEE MMM d, h:mm a")}: ${ev.title}`;
    return li;
  }));
}
