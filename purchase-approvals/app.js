import { people, sampleRequests, blockedReason, decide } from "./workflow.js";

if (!window.sap?.ui) {
  document.getElementById("summary").textContent =
    "Could not load SAPUI5. Check your internet connection and reload.";
} else {
  sap.ui.getCore().attachInit(() => sap.ui.require([
    "sap/m/VBox", "sap/m/HBox", "sap/m/Text", "sap/m/Title", "sap/m/List",
    "sap/m/CustomListItem", "sap/m/ObjectStatus", "sap/m/ObjectNumber",
    "sap/m/Select", "sap/ui/core/Item", "sap/m/Button", "sap/m/TextArea",
    "sap/m/Label", "sap/m/MessageStrip", "sap/m/MessageToast"
  ], start));
}

function start(VBox, HBox, Text, Title, List, CustomListItem, ObjectStatus, ObjectNumber,
               Select, Item, Button, TextArea, Label, MessageStrip, MessageToast) {
  const money = cents => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const label = r => ["Finance", "Manager"].includes(r.stage) ? r.stage + " review" : r.stage;
  const status = r => new ObjectStatus({
    text: label(r),
    state: { Manager: "Information", Finance: "Warning", Approved: "Success", Rejected: "Error" }[r.stage]
  });
  const row = items => new HBox({ items, justifyContent: "SpaceBetween", wrap: "Wrap", alignItems: "Center" });
  // Setter keeps user-entered text literal even if it resembles a UI5 binding.
  const line = text => new Text({ wrapping: true }).setText(text);
  const requests = sampleRequests();
  let index = 0;
  const actor = new Select({
    width: "min(18rem, 85vw)", selectedKey: "jules",
    items: Object.entries(people).map(([key, person]) =>
      new Item({ key, text: person.name + " · " + person.roles.join(" + ") })),
    change: render
  });
  new VBox({ items: [new Label({ text: "Acting as", labelFor: actor }), actor] }).placeAt("person");
  const queue = new List({ headerText: "All requisitions", showSeparators: "Inner" }).placeAt("queue");
  const detail = new VBox({ width: "100%" }).placeAt("detail");

  function render() {
    const who = actor.getSelectedKey();
    const pending = requests.filter(r => ["Finance", "Manager"].includes(r.stage));
    const mine = pending.filter(r => !blockedReason(r, who));
    document.getElementById("summary").textContent =
      pending.length + " pending  ·  " + money(pending.reduce((sum, r) => sum + r.amount, 0)) +
      " requested  ·  " + mine.length + " ready for your review";
    queue.destroyItems();
    requests.forEach((r, i) => {
      const item = new CustomListItem({
        type: "Active", press: () => { index = i; render(); },
        content: [new VBox({ width: "100%", items: [
          row([line(r.id), status(r)]), line(r.title),
          new ObjectNumber({ number: money(r.amount) })
        ] })]
      });
      if (i === index) item.addStyleClass("chosen");
      queue.addItem(item);
    });

    const current = requests[index];
    detail.destroyItems();
    detail.addItem(row([line(current.id + " · " + current.costCenter), status(current)]));
    detail.addItem(new Title({ text: current.title, level: "H2", wrapping: true }));
    detail.addItem(line("Requested by " + people[current.requester].name));
    detail.addItem(new ObjectNumber({ number: money(current.amount) }));
    detail.addItem(line(current.purpose));
    const blocked = blockedReason(current, who);
    if (blocked) {
      detail.addItem(new MessageStrip({ text: blocked, type: "Information", showIcon: true }));
    } else {
      const note = new TextArea({ rows: 2, maxLength: 250, width: "100%" });
      detail.addItem(new Label({ text: "Note (required for rejection)", labelFor: note }));
      detail.addItem(note);
      const submit = action => {
        try {
          const next = decide(current, who, action, note.getValue());
          requests[index] = next;
          render();
          MessageToast.show(current.id + " · " + label(next));
        } catch (error) {
          note.setValueState("Error").setValueStateText(error.message).focus();
        }
      };
      detail.addItem(row([
        new Button({ text: current.stage === "Manager" ? "Approve for finance" : "Approve request",
          type: "Emphasized", press: () => submit("Approve") }),
        new Button({ text: "Reject", type: "Reject", press: () => submit("Reject") })
      ]));
    }

    const history = new VBox({ items: [new Title({ text: "Decision history", level: "H3" })] })
      .addStyleClass("history");
    if (!current.history.length) history.addItem(line("Waiting for the first review."));
    current.history.forEach(e => {
      history.addItem(line(e.stage + " · " + people[e.actor].name + " · " +
        (e.action === "Approve" ? "Approved" : "Rejected") + " · " + new Date(e.timestamp).toLocaleString()));
      if (e.comment) history.addItem(line(e.comment));
    });
    detail.addItem(history);
  }
  render();
}

