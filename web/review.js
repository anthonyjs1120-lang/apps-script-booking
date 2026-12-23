import { post } from "./booking.js";

const ERRORS = {
  invalid: "This link isn't valid. Open it again from the email.",
  notfound: "This request no longer exists. Old requests are deleted automatically.",
  network: "Couldn't reach the booking script. Check your connection and try again.",
  server: "The booking script had an error. Check Executions in Apps Script.",
};

/** Shows one booking request with Confirm and Decline buttons. */
export async function mountReview(root, { endpoint, id, k, ...options }) {
  const call = (action) => post(endpoint, { action, id, k }, options);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text; // never innerHTML: customers wrote this text
    if (cls) node.className = cls;
    return node;
  };

  root.replaceChildren(el("p", "Loading…"));
  const res = await call("get");
  if (!res.ok) {
    root.replaceChildren(el("h1", "Can't open this request"), el("p", ERRORS[res.error] || ERRORS.server));
    return;
  }

  const b = res.booking;
  const list = el("dl");
  for (const [name, value] of [["Name", b.name], ["Phone", b.phone], ["Email", b.email], ["Service", b.service], ["Notes", b.notes], ["Reference", b.id]]) {
    if (value) list.append(el("dt", name), el("dd", value));
  }
  const status = el("p", "", "status");
  status.setAttribute("role", "status");
  root.replaceChildren(el("h1", "Booking request"), el("p", b.when, "when"));

  if (b.status !== "pending") {
    root.append(list, status);
    status.textContent = `You already ${b.status} this request.`;
    return;
  }
  if (b.conflicts) {
    root.append(el("p", `Your calendar already has ${b.conflicts === 1 ? "an event" : b.conflicts + " events"} at this time.`, "warning"));
  }

  const confirm = el("button", "Confirm booking", "primary");
  const decline = el("button", "Decline");
  const actions = el("div", null, "actions");
  actions.append(confirm, decline);
  root.append(list, actions, status);

  const decide = async (action) => {
    confirm.disabled = decline.disabled = true;
    status.textContent = "Saving…";
    const out = await call(action);
    if (!out.ok) {
      confirm.disabled = decline.disabled = false;
      status.textContent = ERRORS[out.error] || ERRORS.server;
      return;
    }
    actions.remove();
    const done = out.status === "confirmed" ? "Confirmed. It's on your calendar" : "Declined";
    status.textContent = out.emailed
      ? `${done}, and ${b.name} has been emailed.`
      : `${done}, but the email to ${b.email} failed. Please contact them yourself.`;
  };
  confirm.addEventListener("click", () => decide("confirm"));
  decline.addEventListener("click", () => decide("decline"));
}
