import { finalizeRecordedFlight, type RecordedFlight } from "../recordedFlight.ts";
import { RECORDED_FLIGHT_DB_NAME, RECORDED_FLIGHTS_STORE } from "../recordedFlightStorage.ts";
import { scopedIndexedDbName } from "./dataScopeRuntime.ts";
import { openExistingGuestSource, readHistoricalActiveFlight } from "./guestImportManifest.ts";

const databaseName = scopedIndexedDbName("GUEST", RECORDED_FLIGHT_DB_NAME);

export async function readLegacyFlight(factory: IDBFactory): Promise<RecordedFlight | null> {
  if (!factory.databases) throw new Error("SOURCE_DISCOVERY_UNAVAILABLE");
  if (!(await factory.databases()).some(db => db.name === databaseName)) return null;
  const db = await openExistingGuestSource(factory, databaseName);
  try {
    return await readHistoricalActiveFlight(db);
  } finally {
    db.close();
  }
}

// Only finalize the exact trace presented to the pilot. No GPS capture, sync or account writes.
export async function finishLegacyFlight(factory: IDBFactory, original: RecordedFlight): Promise<RecordedFlight> {
  const end = original.points.at(-1)?.timestamp ?? original.startedAt;
  const completed = original.status === "COMPLETED" ? original : finalizeRecordedFlight(original, end);
  const db = await openExistingGuestSource(factory, databaseName);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["activeFlight", RECORDED_FLIGHTS_STORE], "readwrite");
      const active = tx.objectStore("activeFlight");
      const request = active.get("current");
      request.onsuccess = () => {
        if (JSON.stringify(request.result?.flight) !== JSON.stringify(original)) {
          tx.abort();
          return;
        }
        // add() aborts the whole transaction if this identifier already exists.
        tx.objectStore(RECORDED_FLIGHTS_STORE).add(completed);
        active.delete("current");
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("SOURCE_CHANGED"));
    });
    return completed;
  } finally {
    db.close();
  }
}
