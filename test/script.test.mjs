import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createGoogle, formatDate, loadScript, parseDate, readConfig } from "../dev/google-mock.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const code = read("../apps-script/Code.gs");
const baseConfig = readConfig(read("../apps-script/Config.gs"));
const hmac = (text, key) => [...createHmac("sha256", key).update(text).digest()];
const quiet = { log() {}, error() {} };
const inDays = (n) => formatDate(new Date(Date.now() + n * 86400000), baseConfig.timeZone, "yyyy-MM-dd");

function setup(config = {}) {
  const google = createGoogle({ hmac });
  return { ...google, ...loadScript(code, { ...baseConfig, ...config }, google, quiet) };
}
let n = 0;
const booking = (over = {}) => ({
  type: "booking", id: `BK-TEST${++n}`, _t: 9000, _gotcha: "", name: "Sam Rivera", phone: "(555) 010-0142",
  email: "sam@example.com", service: "Consultation", date: inDays(3), time: "10:00", notes: "", ...over,
});
function link(app) {
  const url = new URL(app.mail[0].text.match(/https:\S+/)[0]);
  return { id: url.searchParams.get("id"), k: url.searchParams.get("k") };
}

test("a request emails only the owner and leaves the calendar alone", () => {
  const app = setup();
  const b = booking();
  assert.deepEqual(app.post(b), { ok: true, id: b.id });
  assert.deepEqual(app.mail.map((m) => m.to), ["owner@example.com"]);
  assert.equal(app.mail[0].replyTo, "sam@example.com");
  assert.equal(app.events.length, 0);
});

test("confirming books it once and emails the customer once", () => {
  const app = setup();
  app.post(booking());
  const key = link(app);
  assert.equal(app.post({ action: "get", ...key }).booking.status, "pending");
  assert.deepEqual(app.post({ action: "confirm", ...key }), { ok: true, status: "confirmed", emailed: true });
  assert.equal(app.post({ action: "confirm", ...key }).status, "confirmed");
  assert.equal(app.post({ action: "decline", ...key }).status, "confirmed");
  assert.equal(app.events.length, 1);
  assert.equal(app.events[0].end - app.events[0].start, 60 * 60000);
  assert.equal(app.mail.length, 2);
  assert.equal(app.mail[1].to, "sam@example.com");
  assert.equal(app.mail[1].attachments[0].name, "appointment.ics");
});

test("declining emails the customer and books nothing", () => {
  const app = setup();
  app.post(booking());
  assert.equal(app.post({ action: "decline", ...link(app) }).status, "declined");
  assert.equal(app.events.length, 0);
  assert.equal(app.mail[1].to, "sam@example.com");
});

test("a review link can't be forged or used for another booking", () => {
  const app = setup();
  app.post(booking());
  const second = booking();
  app.post(second);
  const { id, k } = link(app);
  for (const bad of [{ id }, { id, k: "" }, { id, k: k.slice(1) }, { id, k: "A".repeat(k.length) }, { id: second.id, k }, { id, k: { length: k.length } }]) {
    assert.deepEqual(app.post({ action: "confirm", ...bad }), { ok: false, error: "invalid" });
  }
  assert.equal(app.events.length, 0);
});

test("a retry with the same id is not stored or emailed twice", () => {
  const app = setup();
  const b = booking();
  app.post(b);
  assert.equal(app.post({ ...b, name: "Someone Else" }).ok, true);
  assert.equal(app.mail.length, 1);
  assert.equal(app.post({ action: "get", ...link(app) }).booking.name, "Sam Rivera");
});

test("bots get a normal answer and are dropped", () => {
  const app = setup();
  assert.equal(app.post(booking({ _gotcha: "spam" })).ok, true);
  assert.equal(app.post(booking({ _t: 500 })).ok, true);
  assert.equal(app.post(booking({ _t: undefined })).ok, true);
  assert.equal(app.mail.length, 0);
});

test("bad input is rejected and names the field", () => {
  const app = setup();
  const cases = {
    id: ["", "a b", "x"], name: ["", "S"], phone: ["", "12"], email: ["", "nope", "a@b.com,c@d.com"],
    date: ["", "2020-01-01", "2030-02-31", inDays(400)],
  };
  for (const [field, values] of Object.entries(cases)) {
    for (const value of values) assert.deepEqual(app.post(booking({ [field]: value })), { ok: false, error: "invalid", field }, `${field}=${value}`);
  }
  assert.equal(app.post(booking({ time: "25:00" })).field, "date");
  const farAhead = setup({ maxDaysAhead: 100000 });
  assert.equal(farAhead.post(booking({ date: "2050-02-31" })).field, "date");
  assert.equal(farAhead.post(booking({ date: "2050-03-03" })).ok, true);
  for (const raw of ["", "{", "null", '"x"', "x".repeat(20001)]) assert.equal(app.post(raw).ok, false);
  assert.equal(app.mail.length, 0);
});

test("hourly limits say busy, never a false success", () => {
  const perPhone = setup({ maxPerPhonePerHour: 2 });
  assert.deepEqual([1, 2, 3].map(() => perPhone.post(booking()).ok), [true, true, false]);
  const site = setup({ maxRequestsPerHour: 2 });
  assert.deepEqual([1, 2, 3].map((i) => site.post(booking({ phone: `555010020${i}` })).ok), [true, true, false]);
});

test("if the owner's email fails, the customer is told and can retry", () => {
  const app = setup();
  const b = booking();
  app.state.failMail = true;
  assert.deepEqual(app.post(b), { ok: false, error: "server" });
  app.state.failMail = false;
  assert.equal(app.post(b).ok, true);
  assert.equal(app.mail.length, 1);
});

test("if the customer's email fails, the owner is told and nothing is booked twice", () => {
  const app = setup();
  app.post(booking());
  app.state.failMail = true;
  assert.deepEqual(app.post({ action: "confirm", ...link(app) }), { ok: true, status: "confirmed", emailed: false });
  assert.equal(app.post({ action: "confirm", ...link(app) }).emailed, false);
  assert.equal(app.events.length, 1);
});

test("the review shows calendar conflicts", () => {
  const app = setup();
  app.post(booking());
  app.post(booking());
  const first = link(app);
  const second = new URL(app.mail[1].text.match(/https:\S+/)[0]).searchParams;
  app.post({ action: "confirm", ...first });
  assert.equal(app.post({ action: "get", id: second.get("id"), k: second.get("k") }).booking.conflicts, 1);
});

test("service lengths can differ", () => {
  const app = setup({ serviceMinutes: { Consultation: 30 } });
  app.post(booking());
  app.post({ action: "confirm", ...link(app) });
  assert.equal(app.events[0].end - app.events[0].start, 30 * 60000);
});

test("customer text can't add HTML to an email or a line to a subject", () => {
  const app = setup();
  app.post(booking({ name: "<img src=x>\r\nBcc: a@b.com", notes: "<script>alert(1)</script>" }));
  assert.doesNotMatch(app.mail[0].htmlBody, /<img|<script/);
  assert.doesNotMatch(app.mail[0].subject, /[\r\n]/);
});

test("the calendar file is valid: UTC times, escaped text, short lines", () => {
  const app = setup({ timeZone: "America/New_York" });
  const date = inDays(3);
  app.post(booking({ date, service: "Cut, color; " + "é".repeat(80) }));
  app.post({ action: "confirm", ...link(app) });
  const ics = app.mail[1].attachments[0].data;
  const start = parseDate(`${date} 10:00`, "America/New_York").toISOString().replace(/[-:]|\.\d+/g, "");
  assert.match(ics, new RegExp(`DTSTART:${start}\r\n`));
  for (const l of ics.split("\r\n")) assert.ok(Buffer.byteLength(l) <= 75, l);
  assert.match(ics.replace(/\r\n /g, ""), /Cut\\, color\\; é/);
});

test("old requests are cleared, but not ones still to come", () => {
  const app = setup();
  const old = new Date(Date.now() - 90 * 86400000).toISOString();
  app.props.set("bk:PAST", JSON.stringify({ received: old, date: inDays(-80), time: "10:00" }));
  app.props.set("bk:AHEAD", JSON.stringify({ received: old, date: inDays(5), time: "10:00" }));
  app.post(booking());
  assert.equal(app.props.has("bk:PAST"), false);
  assert.equal(app.props.has("bk:AHEAD"), true);
});

test("contact messages go straight to the owner", () => {
  const app = setup();
  const msg = { type: "contact", _t: 9000, name: "Sam Rivera", email: "sam@example.com", message: "Hello" };
  assert.equal(app.post(msg).ok, true);
  assert.equal(app.mail[0].replyTo, "sam@example.com");
  assert.equal(app.post({ ...msg, message: " " }).field, "message");
});

test("testSetup sends a sample request", () => {
  const app = setup();
  app.testSetup();
  assert.equal(app.mail.length, 1);
});
