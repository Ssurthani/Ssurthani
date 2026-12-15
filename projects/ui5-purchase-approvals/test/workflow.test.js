import test from "node:test";
import assert from "node:assert/strict";
import { sampleRequests, decide } from "../webapp/workflow.js";

test("manager approval routes to finance and preserves the prior state", () => {
  const [request] = sampleRequests();
  const next = decide(request, "jules", "Approve", "  Checked  ", "2026-02-01T12:00:00Z");
  assert.equal(next.stage, "Finance");
  assert.equal(request.stage, "Manager");
  assert.deepEqual(request.history, []);
  assert.deepEqual(next.history[0], {
    actor: "jules", stage: "Manager", action: "Approve", comment: "Checked", timestamp: "2026-02-01T12:00:00Z"
  });
  const approved = decide(next, "dana", "Approve");
  assert.equal(approved.stage, "Approved");
  assert.equal(approved.history.length, 2);
  assert.throws(() => decide(approved, "robin", "Reject", "late"), /closed/);
});

test("a requester with the right role cannot approve or reject their own requisition", () => {
  const request = sampleRequests()[2];
  for (const action of ["Approve", "Reject"]) {
    assert.throws(() => decide(request, "jules", action, "Self review"), /own request/);
  }
});
test("a reviewer holding both roles cannot complete both stages", () => {
  const request = sampleRequests()[1];
  assert.throws(() => decide(request, "robin", "Approve"), /different person/);
  assert.equal(decide(request, "dana", "Approve").stage, "Approved");
});
test("finance cannot skip management and unrecognized accounts cannot decide", () => {
  const [request] = sampleRequests();
  for (const actor of ["dana", "unknown", "constructor"]) {
    assert.throws(() => decide(request, actor, "Approve"), /Manager role/);
  }
});
test("either stage can reject with a required reason, and the rejection is final", () => {
  for (const [request, actor] of [[sampleRequests()[0], "jules"], [sampleRequests()[1], "dana"]]) {
    assert.throws(() => decide(request, actor, "Reject", "  "), /reason/);
    const rejected = decide(request, actor, "Reject", "Missing competitive quote");
    assert.equal(rejected.stage, "Rejected");
    assert.equal(rejected.history.at(-1).comment, "Missing competitive quote");
    assert.throws(() => decide(rejected, "robin", "Approve"), /closed/);
  }
});
test("unknown actions and oversized notes fail before a decision is recorded", () => {
  const [request] = sampleRequests();
  assert.throws(() => decide(request, "jules", "Delete"), /Unsupported action/);
  assert.throws(() => decide(request, "jules", "Approve", "x".repeat(251)), /250/);
  assert.equal(request.history.length, 0);
});
