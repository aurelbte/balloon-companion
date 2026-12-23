/** Isolated from flight records and the legacy national cache. No cross-database deletion. */
export interface CatalogStored {key:string;asset:string;version:string;raw:string;bytes:number;accessedAt:number;}
export const EUROPE_LAST_CATALOG_KEY = 'europe:last-verified-catalog';
export interface CatalogCache {get(key:string):Promise<CatalogStored|null>;put(record:CatalogStored):Promise<void>;prune(protectedKeys:ReadonlySet<string>,budget:number):Promise<void>;}
export function catalogPruneKeys(records:readonly CatalogStored[],protectedKeys:ReadonlySet<string>,budget:number){
 const newest=new Set<string>();const sorted=records.filter(record=>record.key!==EUROPE_LAST_CATALOG_KEY).sort((a,b)=>b.accessedAt-a.accessedAt||a.key.localeCompare(b.key));let bytes=0;const retained=new Map<string,number>(),remove:string[]=[];
 // Preserve every asset's newest version too: an older tab must not erase a newer tab's data.
 const keep=new Set(protectedKeys);for(const r of sorted)if(!newest.has(r.asset)){newest.add(r.asset);keep.add(r.key);}
 // Current/newest entries survive even when the configured budget is exceeded.
 for(const r of sorted)if(keep.has(r.key)){bytes+=r.bytes;retained.set(r.asset,(retained.get(r.asset)??0)+1);}
 for(const r of sorted)if(!keep.has(r.key)){const versions=retained.get(r.asset)??0;if(versions>=2||bytes+r.bytes>budget)remove.push(r.key);else{bytes+=r.bytes;retained.set(r.asset,versions+1);}}
 return remove;
}
export class MemoryCatalogCache implements CatalogCache{
 records=new Map<string,CatalogStored>();async get(key:string){return this.records.get(key)??null;}async put(r:CatalogStored){this.records.set(r.key,r);}async prune(keys:ReadonlySet<string>,budget:number){for(const key of catalogPruneKeys([...this.records.values()],keys,budget))this.records.delete(key);}
}
export class IndexedDbCatalogCache implements CatalogCache{
 private pending:Promise<IDBDatabase>|null=null;
 private db(){return this.pending??=new Promise<IDBDatabase>((resolve,reject)=>{const q=indexedDB.open('balloon-companion-airspace-catalog',1);q.onupgradeneeded=()=>q.result.createObjectStore('assets',{keyPath:'key'});q.onsuccess=()=>resolve(q.result);q.onerror=()=>{this.pending=null;reject(q.error);};});}
 async get(key:string):Promise<CatalogStored|null>{const db=await this.db();return new Promise((resolve,reject)=>{const q=db.transaction('assets').objectStore('assets').get(key);q.onsuccess=()=>resolve(q.result??null);q.onerror=()=>reject(q.error);});}
 async put(record:CatalogStored){const db=await this.db();return new Promise<void>((resolve,reject)=>{const tx=db.transaction('assets','readwrite');tx.objectStore('assets').put(record);tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(tx.error);});}
 async prune(keys:ReadonlySet<string>,budget:number){const db=await this.db();return new Promise<void>((resolve,reject)=>{const tx=db.transaction('assets','readwrite'),store=tx.objectStore('assets'),records:CatalogStored[]=[],q=store.openCursor();q.onsuccess=()=>{const c=q.result;if(c){const {key,asset,version,bytes,accessedAt}=c.value as CatalogStored;records.push({key,asset,version,bytes,accessedAt,raw:''});c.continue();}else for(const key of catalogPruneKeys(records,keys,budget))store.delete(key);};tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(tx.error);});}
}
