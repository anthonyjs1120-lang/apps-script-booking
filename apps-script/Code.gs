/**
 * apps-script-booking: booking requests that you approve before they are booked.
 * Settings are in Config.gs. Setup steps are in docs/setup.md.
 *
 * Customer sends a request -> you get an email with a "Review" button.
 * You confirm             -> it goes on your calendar and the customer is emailed.
 * You decline             -> the customer is asked to pick another time.
 */

/* ---------- Web app entry points ---------- */

function doGet() {
  return json_({ ok: true, service: "apps-script-booking" });
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || "";
    if (!raw || raw.length > 20000) return json_({ ok: false, error: "invalid" });
    let p;
    try {
      p = JSON.parse(raw);
    } catch (err) {
      return json_({ ok: false, error: "invalid" });
    }
    if (!p || typeof p !== "object") return json_({ ok: false, error: "invalid" });
    if (p.action) return json_(reviewAction_(p));

    // Bots get a normal-looking answer, so they learn nothing.
    if (p._gotcha || typeof p._t !== "number" || p._t < CONFIG.minFillSeconds * 1000) return json_({ ok: true });

    if (p.type === "booking") return json_(receiveBooking_(p));
    if (p.type === "contact") return json_(receiveContact_(p));
    return json_({ ok: false, error: "invalid", field: "type" });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: "server" });
  }
}

/* ---------- Incoming requests ---------- */

function receiveBooking_(p) {
  const b = {
    id: line_(p.id, 40),
    status: "pending",
    received: new Date().toISOString(),
    name: line_(p.name, 80),
    phone: line_(p.phone, 30),
    email: line_(p.email, 120),
    service: line_(p.service, 100),
    notes: clean_(p.notes, 1500),
    date: line_(p.date, 10),
    time: line_(p.time, 5),
  };
  const bad = (field) => ({ ok: false, error: "invalid", field });
  if (!/^[A-Za-z0-9-]{6,40}$/.test(b.id)) return bad("id");
  if (b.name.length < 2) return bad("name");
  if (digits_(b.phone).length < 7) return bad("phone");
  if (!validEmail_(b.email)) return bad("email");
  const start = startOf_(b);
  if (!start) return bad("date");
  const now = Date.now();
  if (start.getTime() <= now || start.getTime() > now + CONFIG.maxDaysAhead * 86400000) return bad("date");

  return withLock_(() => {
    // The browser retries with the same id after a timeout. Don't store or email it twice.
    if (loadBooking_(b.id)) return { ok: true, id: b.id };
    if (!underLimits_(b.phone)) return { ok: false, error: "busy" };
    pruneOld_();
    saveBooking_(b);
    try {
      const url = CONFIG.reviewUrl + "?id=" + encodeURIComponent(b.id) + "&k=" + encodeURIComponent(keyFor_(b.id));
      send_({
        to: ownerEmail_(),
        subject: "Booking request: " + b.name + ", " + whenShort_(b),
        replyTo: b.email,
        text: ownerText_(b) + "\n\nReview: " + url,
        html: ownerHtml_(b, url),
      });
    } catch (err) {
      // You never heard about it, so the customer must not be told it was sent.
      deleteBooking_(b.id);
      throw err;
    }
    return { ok: true, id: b.id };
  });
}

function receiveContact_(p) {
  const name = line_(p.name, 80);
  const email = line_(p.email, 120);
  const phone = line_(p.phone, 30);
  const message = clean_(p.message, 4000);
  if (name.length < 2) return { ok: false, error: "invalid", field: "name" };
  if (!validEmail_(email)) return { ok: false, error: "invalid", field: "email" };
  if (!message) return { ok: false, error: "invalid", field: "message" };
  if (!withLock_(() => underLimits_(phone || email))) return { ok: false, error: "busy" };

  const rows = [["Name", name], ["Email", email], ["Phone", phone || "-"], ["Message", message]];
  send_({
    to: ownerEmail_(),
    subject: "Message from " + name,
    replyTo: email,
    text: rowsText_(rows),
    html: layout_("New message", heading_("New message") + table_(rows)),
  });
  return { ok: true };
}

/* ---------- Your decision, from review.html ---------- */

function reviewAction_(p) {
  const id = line_(p.id, 40);
  if (!validKey_(id, p.k)) return { ok: false, error: "invalid" };
  if (p.action === "get") {
    const b = loadBooking_(id);
    if (!b) return { ok: false, error: "notfound" };
    return { ok: true, booking: publicBooking_(b) };
  }
  if (p.action !== "confirm" && p.action !== "decline") return { ok: false, error: "invalid" };

  return withLock_(() => {
    const b = loadBooking_(id);
    if (!b) return { ok: false, error: "notfound" };
    // Pressing the button twice, or in two tabs, must not book or email twice.
    if (b.status !== "pending") return { ok: true, status: b.status, emailed: b.emailed !== false };
    const confirmed = p.action === "confirm";
    if (confirmed) addToCalendar_(b);
    // Save before emailing: if the email fails, a retry must not add a second event.
    b.status = confirmed ? "confirmed" : "declined";
    saveBooking_(b);
    try {
      if (confirmed) emailConfirmed_(b);
      else emailDeclined_(b);
      b.emailed = true;
    } catch (err) {
      console.error(err);
      b.emailed = false;
    }
    saveBooking_(b);
    return { ok: true, status: b.status, emailed: b.emailed };
  });
}

function publicBooking_(b) {
  const out = {
    id: b.id, status: b.status, name: b.name, phone: b.phone, email: b.email,
    service: b.service, notes: b.notes, when: whenLong_(b), conflicts: 0,
  };
  if (b.status === "pending") {
    out.conflicts = calendar_().getEvents(startOf_(b), endOf_(b)).filter((ev) => !ev.isAllDayEvent()).length;
  }
  return out;
}

function calendar_() {
  if (!CONFIG.calendarId) return CalendarApp.getDefaultCalendar();
  const cal = CalendarApp.getCalendarById(CONFIG.calendarId);
  if (!cal) throw new Error("No access to the calendar in CONFIG.calendarId");
  return cal;
}

function addToCalendar_(b) {
  const ev = calendar_().createEvent(b.name + (b.service ? ": " + b.service : ""), startOf_(b), endOf_(b), {
    location: CONFIG.business.address,
    description: ownerText_(b),
  });
  ev.addPopupReminder(60);
}

/* ---------- Emails ---------- */

function send_(m) {
  const opts = { htmlBody: m.html, name: CONFIG.business.name, replyTo: m.replyTo };
  if (m.attachments) opts.attachments = m.attachments;
  MailApp.sendEmail(m.to, m.subject, m.text, opts);
}

function ownerRows_(b) {
  return [
    ["Name", b.name], ["Phone", b.phone], ["Email", b.email],
    ["Service", b.service || "-"], ["Notes", b.notes || "-"], ["Reference", b.id],
  ];
}

function ownerText_(b) {
  return rowsText_([["When", whenLong_(b)]].concat(ownerRows_(b)));
}

function ownerHtml_(b, url) {
  return layout_(
    b.name + ", " + whenLong_(b),
    heading_("Booking request") + whenBlock_(b) + table_(ownerRows_(b)) +
      para_(button_(url, "Review request")) +
      para_("Nothing is on your calendar yet, and the customer has not been emailed.")
  );
}

function emailConfirmed_(b) {
  const biz = CONFIG.business;
  const rows = [["Service", b.service || "Appointment"], ["Where", biz.address], ["Reference", b.id]];
  const google = googleCalendarUrl_(b);
  send_({
    to: b.email,
    subject: "Confirmed: " + whenShort_(b) + " at " + biz.name,
    replyTo: ownerEmail_(),
    text:
      "Your appointment at " + biz.name + " is confirmed.\n\nWhen: " + whenLong_(b) + "\n" + rowsText_(rows) +
      "\n\nAdd to Google Calendar: " + google + "\nApple Calendar or Outlook: open the attached appointment.ics file." +
      "\n\nNeed to change it? Call " + biz.phone + " or reply to this email.",
    html: layout_(
      "Confirmed: " + whenLong_(b),
      heading_("You're booked, " + firstName_(b)) + whenBlock_(b) + table_(rows) +
        para_(button_(google, "Add to Google Calendar") + (biz.mapsUrl ? " " + button_(biz.mapsUrl, "Directions", true) : "")) +
        para_("For Apple Calendar or Outlook, open the attached appointment.ics file.") +
        para_("Need to change it? Call " + phoneLink_() + " or reply to this email.")
    ),
    attachments: [Utilities.newBlob(ics_(b), "text/calendar", "appointment.ics")],
  });
}

function emailDeclined_(b) {
  const biz = CONFIG.business;
  send_({
    to: b.email,
    subject: "About your request for " + whenShort_(b),
    replyTo: ownerEmail_(),
    text:
      "Hi " + firstName_(b) + ", thanks for your request. We can't take you on " + whenLong_(b) + ".\n\n" +
      "Pick another time: " + CONFIG.bookingUrl + "\nOr call " + biz.phone + ".",
    html: layout_(
      "That time isn't available",
      heading_("Let's find another time") +
        para_("Hi " + esc_(firstName_(b)) + ", thanks for your request. We can't take you on " + esc_(whenLong_(b)) + ".") +
        para_(button_(CONFIG.bookingUrl, "Pick another time")) +
        para_("Or call " + phoneLink_() + " and we'll find a time that works.")
    ),
  });
}

const FONT_ = "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;";

function layout_(preview, inner) {
  const c = CONFIG.colors, biz = CONFIG.business;
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;background:' + c.page + '"><div style="display:none;max-height:0;overflow:hidden">' + esc_(preview) + "</div>" +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + c.page + '"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px">' +
    '<tr><td style="padding:32px 28px 12px;' + FONT_ + "font-size:16px;line-height:1.6;color:" + c.dark + '">' + inner + "</td></tr>" +
    '<tr><td style="padding:20px 28px;border-top:1px solid #e4e2dc;' + FONT_ + 'font-size:13px;line-height:1.6;color:#5d5b56">' +
    "<strong>" + esc_(biz.name) + "</strong><br>" + esc_(biz.address) + "<br>" + phoneLink_() + " &middot; " + esc_(biz.hours) +
    "</td></tr></table></td></tr></table></body></html>"
  );
}

function heading_(text) {
  return '<h1 style="margin:0 0 20px;font-size:28px;line-height:1.15;letter-spacing:-0.5px">' + esc_(text) + "</h1>";
}
function para_(html) {
  return '<p style="margin:0 0 20px">' + html + "</p>";
}
function button_(url, text, plain) {
  const c = CONFIG.colors;
  return (
    '<a href="' + esc_(url) + '" style="display:inline-block;margin:0 6px 8px 0;padding:13px 22px;border-radius:999px;font-weight:bold;text-decoration:none;border:1px solid ' +
    (plain ? c.dark : c.accent) + ";background:" + (plain ? "#ffffff" : c.accent) + ";color:" + c.dark + '">' + esc_(text) + "</a>"
  );
}
function phoneLink_() {
  const phone = CONFIG.business.phone;
  return '<a href="tel:' + phone.replace(/[^\d+]/g, "") + '" style="color:inherit">' + esc_(phone) + "</a>";
}
function whenBlock_(b) {
  const c = CONFIG.colors;
  return (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:' + c.dark + ';border-radius:12px"><tr>' +
    '<td style="padding:18px 20px;' + FONT_ + 'font-size:20px;line-height:1.35;font-weight:bold;color:#ffffff">' + esc_(whenLong_(b)) + "</td></tr></table>"
  );
}
function table_(rows) {
  return (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px">' +
    rows.map((r) =>
      '<tr><td style="padding:10px 12px 10px 0;width:90px;vertical-align:top;border-bottom:1px solid #e4e2dc;' + FONT_ + 'font-size:14px;color:#5d5b56">' + esc_(r[0]) + "</td>" +
      '<td style="padding:10px 0;border-bottom:1px solid #e4e2dc;' + FONT_ + 'font-size:15px;white-space:pre-wrap;word-break:break-word">' + esc_(r[1]) + "</td></tr>"
    ).join("") + "</table>"
  );
}
function rowsText_(rows) {
  return rows.map((r) => r[0] + ": " + r[1]).join("\n");
}
function firstName_(b) {
  return b.name.split(" ")[0];
}

/* ---------- Calendar links ---------- */

function googleCalendarUrl_(b) {
  const biz = CONFIG.business;
  return (
    "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(eventTitle_(b)) +
    "&dates=" + utc_(startOf_(b)) + "/" + utc_(endOf_(b)) +
    "&location=" + encodeURIComponent(biz.address) +
    "&details=" + encodeURIComponent("Reference " + b.id + "\nChanges: " + biz.phone)
  );
}

function ics_(b) {
  const biz = CONFIG.business;
  const e = (s) => String(s).replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//apps-script-booking//EN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    "UID:" + b.id + "@apps-script-booking",
    "DTSTAMP:" + utc_(new Date()), "DTSTART:" + utc_(startOf_(b)), "DTEND:" + utc_(endOf_(b)),
    "SUMMARY:" + e(eventTitle_(b)), "LOCATION:" + e(biz.address),
    "DESCRIPTION:" + e("Reference " + b.id + "\nChanges: " + biz.phone),
    "BEGIN:VALARM", "TRIGGER:-PT1H", "ACTION:DISPLAY", "DESCRIPTION:" + e(eventTitle_(b)), "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].map(foldIcs_).join("\r\n") + "\r\n";
}

/** The iCalendar format limits a line to 75 bytes. */
function foldIcs_(text) {
  let out = "", size = 0;
  for (const ch of text) {
    const bytes = encodeURIComponent(ch).replace(/%../g, "x").length;
    if (size + bytes > 74) {
      out += "\r\n ";
      size = 1;
    }
    out += ch;
    size += bytes;
  }
  return out;
}

function eventTitle_(b) {
  return CONFIG.business.name + ": " + (b.service || "Appointment");
}

/* ---------- Dates ---------- */

/** The start time, or null if the date or time isn't a real one. */
function startOf_(b) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !/^\d{2}:\d{2}$/.test(b.time)) return null;
  const text = b.date + " " + b.time;
  const d = Utilities.parseDate(text, CONFIG.timeZone, "yyyy-MM-dd HH:mm");
  // parseDate turns February 31 into March 3. Reject it instead.
  return Utilities.formatDate(d, CONFIG.timeZone, "yyyy-MM-dd HH:mm") === text ? d : null;
}
function endOf_(b) {
  const own = Object.prototype.hasOwnProperty.call(CONFIG.serviceMinutes, b.service);
  const minutes = own ? CONFIG.serviceMinutes[b.service] : CONFIG.appointmentMinutes;
  return new Date(startOf_(b).getTime() + minutes * 60000);
}
function whenLong_(b) {
  return Utilities.formatDate(startOf_(b), CONFIG.timeZone, "EEEE, MMMM d 'at' h:mm a");
}
function whenShort_(b) {
  return Utilities.formatDate(startOf_(b), CONFIG.timeZone, "EEE MMM d, h:mm a");
}
function utc_(d) {
  return Utilities.formatDate(d, "UTC", "yyyyMMdd'T'HHmmss'Z'");
}

/* ---------- Storage and signed links ---------- */

function props_() {
  return PropertiesService.getScriptProperties();
}
function saveBooking_(b) {
  props_().setProperty("bk:" + b.id, JSON.stringify(b));
}
function loadBooking_(id) {
  const raw = props_().getProperty("bk:" + id);
  return raw ? JSON.parse(raw) : null;
}
function deleteBooking_(id) {
  props_().deleteProperty("bk:" + id);
}
function pruneOld_() {
  const cutoff = Date.now() - CONFIG.keepDays * 86400000;
  const all = props_().getProperties();
  Object.keys(all).forEach((key) => {
    if (key.indexOf("bk:") !== 0) return;
    // Keep anything that hasn't happened yet, however long ago it was requested.
    const b = JSON.parse(all[key]);
    const start = startOf_(b);
    if (new Date(b.received).getTime() < cutoff && (!start || start.getTime() < Date.now())) props_().deleteProperty(key);
  });
}

function secret_() {
  let s = props_().getProperty("secret");
  if (!s) {
    s = Utilities.getUuid() + Utilities.getUuid();
    props_().setProperty("secret", s);
  }
  return s;
}
function keyFor_(id) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(String(id), secret_())).replace(/=+$/, "");
}
function validKey_(id, key) {
  if (!id || typeof key !== "string") return false;
  const want = keyFor_(id);
  if (want.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ key.charCodeAt(i);
  return diff === 0;
}

/* ---------- Helpers ---------- */

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}
function underLimits_(contact) {
  const hour = Utilities.formatDate(new Date(), "UTC", "yyyyMMddHH");
  const who = digits_(contact).slice(-10) || String(contact).toLowerCase();
  return count_("contact-" + who + "-" + hour) <= CONFIG.maxPerPhonePerHour && count_("all-" + hour) <= CONFIG.maxRequestsPerHour;
}
function count_(key) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(n), 3700);
  return n;
}
function ownerEmail_() {
  return CONFIG.ownerEmail || Session.getEffectiveUser().getEmail();
}
function validEmail_(v) {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(v);
}
function digits_(v) {
  return String(v).replace(/\D/g, "");
}
/** One line of text: line breaks can't reach an email subject. */
function line_(v, max) {
  return clean_(v, max).replace(/\s+/g, " ");
}
function clean_(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}
function esc_(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Run this once from the Apps Script editor. It asks for permissions and emails you a
 * sample request with you as the customer, so confirming it shows you both emails.
 */
function testSetup() {
  const result = receiveBooking_({
    id: "TEST-" + Date.now(),
    name: "Setup Test",
    phone: "555" + String(Date.now()).slice(-7),
    email: Session.getEffectiveUser().getEmail(),
    service: "Setup test",
    notes: "Sample request. Safe to decline or delete.",
    date: Utilities.formatDate(new Date(Date.now() + 86400000), CONFIG.timeZone, "yyyy-MM-dd"),
    time: "12:00",
  });
  if (!result.ok) throw new Error("Setup test failed: " + JSON.stringify(result));
  console.log("Sample request sent to " + ownerEmail_());
}
