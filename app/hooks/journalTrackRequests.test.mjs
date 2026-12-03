import assert from "node:assert/strict";
import test from "node:test";
import { requestJournalTrack } from "./journalTrackRequests.ts";

test("200 vols : seuls les lecteurs visibles démarrent, deux transports maximum et identifiants dédupliqués", async () => {
  const visible = new Set([0, 1, 2, 3, 4, 5]);
  const starts = [];
  let active = 0;
  let peak = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const queue = (id) => requestJournalTrack(`200-flights:${id}`, () => visible.has(id), async () => {
    starts.push(id);
    peak = Math.max(peak, ++active);
    await gate;
    active--;
  }, true);
  const initial = [0, 1, 2, 3, 4, 5].map(queue);
  const duplicate = queue(1);
  assert.equal(duplicate, initial[1]);
  assert.deepEqual(starts, [0, 1]);
  visible.clear();
  visible.add(199);
  const afterScroll = queue(199);
  release();
  await Promise.all([...initial, afterScroll, duplicate]);
  assert.deepEqual(starts, [0, 1, 199]);
  assert.equal(peak, 2);
});

test("une miniature ne redemande pas un objet indisponible pendant le délai de reprise", async () => {
  let calls = 0;
  const load = async () => { calls++; throw new Error("REMOTE_TRACK_NOT_AVAILABLE"); };
  for (let attempt = 0; attempt < 3; attempt++) {
    await assert.rejects(requestJournalTrack("missing-track", () => true, load, true), /REMOTE_TRACK_NOT_AVAILABLE/);
  }
  assert.equal(calls, 1);
});
