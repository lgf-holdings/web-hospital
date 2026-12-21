const inbox = document.getElementById("tickets");
const errorEl = document.getElementById("error");

function addText(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.appendChild(element);
  return element;
}

async function loadTickets() {
  errorEl.textContent = "";
  try {
    const response = await fetch("/api/admin/tickets", { cache: "no-store" });
    if (!response.ok) throw new Error(response.status === 401 ? "Staff sign-in required." : "Could not load cases.");
    const data = await response.json();
    inbox.replaceChildren();
    if (!data.tickets.length) {
      addText(inbox, "p", "No active cases.", "muted");
      return;
    }
    for (const ticket of data.tickets) {
      const card = document.createElement("article");
      card.className = "ticket";
      const head = document.createElement("div");
      head.className = "ticket-head";
      const title = document.createElement("div");
      addText(title, "h2", `${ticket.urgency.toUpperCase()} · ${ticket.issue}`);
      addText(title, "p", `Ticket ${ticket.id} · ${ticket.created_at} · ${ticket.email}`, "muted");
      const status = document.createElement("select");
      status.setAttribute("aria-label", `Status for ticket ${ticket.id}`);
      for (const [value, label] of [["open","Open"],["in_progress","In progress"],["resolved","Resolved"]]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        option.selected = ticket.status === value || (value === "open" && ticket.status === "needs_human");
        status.appendChild(option);
      }
      status.addEventListener("change", () => updateStatus(ticket.id, status.value));
      head.append(title, status);
      card.appendChild(head);
      addText(card, "h3", "Client report");
      addText(card, "pre", ticket.details);
      addText(card, "h3", "Safe immediate guidance");
      addText(card, "p", ticket.guidance);
      addText(card, "h3", "Specialist notes (AI-generated; verify before use)");
      let notes = [];
      try {
        notes = JSON.parse(ticket.specialist_notes);
      } catch {
        notes = [];
      }
      if (notes.length) {
        for (const note of notes) addText(card, "p", `${note.role}: ${note.note}`);
      } else {
        addText(card, "p", ticket.analysis_available ? "No specialist notes available." : "AI analysis was unavailable; manual review is required.");
      }
      inbox.appendChild(card);
    }
  } catch (error) {
    errorEl.textContent = error.message;
  }
}

async function updateStatus(ticketId, status) {
  errorEl.textContent = "";
  try {
    const response = await fetch(`/api/admin/tickets/${encodeURIComponent(ticketId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
    if (!response.ok) throw new Error("Could not update case status.");
    await loadTickets();
  } catch (error) {
    errorEl.textContent = error.message;
  }
}

document.getElementById("refresh").addEventListener("click", loadTickets);
loadTickets();
window.setInterval(loadTickets, 30000);
