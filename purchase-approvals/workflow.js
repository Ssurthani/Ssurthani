// This module has no UI or network dependencies. All amounts are integer USD cents.
export const people = {
  jules: { name: "Jules Chen", roles: ["Manager"] },
  dana: { name: "Dana Ali", roles: ["Finance"] },
  robin: { name: "Robin Park", roles: ["Manager", "Finance"] },
  amira: { name: "Amira Roy", roles: ["Requester"] }
};

export function blockedReason(request, actor) {
  if (!["Manager", "Finance"].includes(request.stage)) return "This request is closed.";
  if (request.requester === actor) return "You cannot review your own request.";
  if (request.history.some(event => event.actor === actor)) {
    return "A different person must perform the second review.";
  }
  if (!Object.hasOwn(people, actor) || !people[actor].roles.includes(request.stage)) {
    return "Choose a reviewer with the " + request.stage + " role.";
  }
  return "";
}

export function decide(request, actor, action, note = "", timestamp = new Date().toISOString()) {
  const reason = blockedReason(request, actor);
  if (reason) throw new Error(reason);
  if (!["Approve", "Reject"].includes(action)) throw new Error("Unsupported action.");
  const comment = note.trim();
  if (action === "Reject" && !comment) throw new Error("Enter a reason to reject this request.");
  if (comment.length > 250) throw new Error("Use 250 characters or fewer.");
  const stage = action === "Reject" ? "Rejected" : request.stage === "Manager" ? "Finance" : "Approved";
  const event = { actor, action, stage: request.stage, comment, timestamp };
  return { ...request, stage, history: [...request.history, event] };
}

export function sampleRequests() {
  const create = (id, title, requester, costCenter, amount, purpose) =>
    ({ id, title, requester, costCenter, amount, purpose, stage: "Manager", history: [] });
  const requests = [
    create("PR-1042", "Warehouse barcode scanners", "amira", "Operations · 4100", 684000,
      "Replace six unreliable handheld scanners at the outbound packing stations."),
    create("PR-1043", "Annual design licenses", "amira", "Product · 2300", 312000,
      "Renew twelve design seats for the product team for one year."),
    create("PR-1044", "Conference room display", "jules", "Facilities · 3200", 189950,
      "Replace a failed screen in the training room before the next onboarding session."),
    create("PR-1045", "Cycle count labels", "amira", "Operations · 4100", 46500,
      "Restock weatherproof bin labels for the next inventory count.")
  ];
  requests[1] = decide(requests[1], "robin", "Approve", "Confirmed seat count with the team.", "2026-01-12T14:00:00Z");
  requests[3] = decide(requests[3], "jules", "Reject", "Please attach a revised vendor quote.", "2026-01-12T15:00:00Z");
  return requests;
}
