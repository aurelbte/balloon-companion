export const RECORDED_FLIGHT_DB_NAME = "balloon-companion-flights";
export const RECORDED_FLIGHT_DB_VERSION = 2;
export const RECORDED_FLIGHTS_STORE = "flights";
export const ACTIVE_FLIGHT_STORE = "activeFlight";
export const GPS_JOURNAL_STORE = "gpsJournal";

export function openRecordedFlightDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, RECORDED_FLIGHT_DB_VERSION);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Mise à niveau du stockage bloquée par un autre onglet"));
    };
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDED_FLIGHTS_STORE)) db.createObjectStore(RECORDED_FLIGHTS_STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(ACTIVE_FLIGHT_STORE)) db.createObjectStore(ACTIVE_FLIGHT_STORE, { keyPath: "key" });
      if (!db.objectStoreNames.contains(GPS_JOURNAL_STORE)) {
        const journal = db.createObjectStore(GPS_JOURNAL_STORE, { keyPath: "key" });
        journal.createIndex("flightId", "flightId");
        journal.createIndex("owner", "owner");
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
}
