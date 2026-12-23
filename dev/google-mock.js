/**
 * In-memory stand-ins for the Google services Code.gs uses, so the real script
 * runs unchanged in tests and in the browser demo.
 */
export function createGoogle({ hmac, email = "owner@example.com" }) {
  const props = new Map();
  const cache = new Map();
  const mail = [];
  const events = [];
  const state = { failMail: false };

  const calendar = {
    createEvent(title, start, end, options) {
      const ev = { title, start, end, ...options, isAllDayEvent: () => false, addPopupReminder() {} };
      events.push(ev);
      return ev;
    },
    getEvents: (start, end) => events.filter((ev) => ev.start < end && ev.end > start),
  };

  const services = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => props.get(k) ?? null,
        setProperty: (k, v) => void props.set(k, String(v)),
        deleteProperty: (k) => void props.delete(k),
        getProperties: () => Object.fromEntries(props),
      }),
    },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => void cache.set(k, v) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => email }) },
    CalendarApp: { getDefaultCalendar: () => calendar, getCalendarById: () => calendar },
    MailApp: {
      sendEmail(to, subject, text, options) {
        if (state.failMail) throw new Error("Mail quota reached");
        mail.push({ to, subject, text, ...options });
      },
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (body) => ({ body, setMimeType() { return this; } }),
    },
    Utilities: {
      formatDate,
      parseDate,
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: hmac,
      base64EncodeWebSafe: (bytes) => btoa(String.fromCharCode(...bytes.map((b) => b & 255))).replace(/\+/g, "-").replace(/\//g, "_"),
      newBlob: (data, type, name) => ({ data, type, name }),
    },
  };
  return { services, props, cache, mail, events, state };
}

/** Runs Code.gs with the given settings and returns its entry points. */
export function loadScript(source, config, google, log = console) {
  const names = Object.keys(google.services);
  const run = new Function("CONFIG", "console", ...names, `${source}\nreturn { doGet, doPost, testSetup };`);
  const script = run(config, log, ...Object.values(google.services));
  const post = (body) => JSON.parse(script.doPost({ postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } }).body);
  return { ...script, post };
}

/** Reads the CONFIG object out of Config.gs. */
export const readConfig = (source) => new Function(`${source}\nreturn CONFIG;`)();

function parts(date, timeZone) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const month = Number(new Intl.DateTimeFormat("en-US", { timeZone, month: "numeric" }).format(date));
  return { ...p, monthNumber: month, hour: Number(p.hour) };
}

/** The subset of Java's SimpleDateFormat that Code.gs uses. */
export function formatDate(date, timeZone, pattern) {
  const p = parts(date, timeZone);
  const pad = (v) => String(v).padStart(2, "0");
  const tokens = {
    yyyy: p.year, MMMM: p.month, MMM: p.month.slice(0, 3), MM: pad(p.monthNumber), dd: pad(p.day), d: String(Number(p.day)),
    EEEE: p.weekday, EEE: p.weekday.slice(0, 3), HH: pad(p.hour), h: String(p.hour % 12 || 12), mm: pad(p.minute), ss: pad(p.second),
    a: p.hour < 12 ? "AM" : "PM",
  };
  return pattern.replace(/'([^']*)'|([A-Za-z])\2*/g, (match, literal) => {
    if (literal !== undefined) return literal;
    if (!(match in tokens)) throw new Error("Unsupported date pattern: " + match);
    return tokens[match];
  });
}

/** Lenient, like Apps Script: February 31 becomes March 3. */
export function parseDate(text, timeZone) {
  const [y, mo, d, h, mi] = text.match(/\d+/g).map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offset = (t) => {
    const p = parts(new Date(t), timeZone);
    return Date.UTC(p.year, p.monthNumber - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
  };
  let t = wall - offset(wall);
  t = wall - offset(t);
  return new Date(t);
}
