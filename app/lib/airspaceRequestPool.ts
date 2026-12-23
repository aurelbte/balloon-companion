export const airspaceAbort=()=>new DOMException('Airspace request cancelled','AbortError');
interface Task {key:string;controller:AbortController;work:(signal:AbortSignal)=>Promise<unknown>;promise:Promise<unknown>;resolve:(v:unknown)=>void;reject:(e:unknown)=>void;users:Set<symbol>;started:boolean;finished:boolean;}
/** Bounded shared reads. A consumer cancels only its own subscription. */
export class AirspaceRequestPool{
 private tasks=new Map<string,Task>();private active=0;peakActive=0;
 constructor(privateLimit=2){if(!Number.isInteger(privateLimit)||privateLimit<1)throw Error('INVALID_CONCURRENCY');this.limit=privateLimit;}
 private limit:number;
 // Callers sharing a key must request the same result type.
 read<T>(key:string,work:(signal:AbortSignal)=>Promise<T>,signal?:AbortSignal):Promise<T>{
  if(signal?.aborted)return Promise.reject(airspaceAbort());let task=this.tasks.get(key);
  if(!task){let resolve!:(v:unknown)=>void,reject!:(e:unknown)=>void;const promise=new Promise<unknown>((a,b)=>{resolve=a;reject=b;});task={key,controller:new AbortController(),work,promise,resolve,reject,users:new Set(),started:false,finished:false};this.tasks.set(key,task);}
  const t=task,user=Symbol();t.users.add(user);
  const subscribed=new Promise<T>((resolve,reject)=>{
   let settled=false;
   const release=()=>{signal?.removeEventListener('abort',abort);t.users.delete(user);if(!t.users.size&&!t.finished){t.controller.abort();if(this.tasks.get(key)===t)this.tasks.delete(key);if(!t.started){t.finished=true;t.reject(airspaceAbort());}}};
   const abort=()=>{if(settled)return;settled=true;release();reject(airspaceAbort());};
   signal?.addEventListener('abort',abort,{once:true});
   t.promise.then(v=>{if(!settled){settled=true;release();resolve(v as T);}},e=>{if(!settled){settled=true;release();reject(e);}});
  });this.pump();return subscribed;
 }
 private pump(){for(const t of this.tasks.values()){if(this.active>=this.limit)break;if(t.started||t.finished||!t.users.size)continue;t.started=true;this.active++;this.peakActive=Math.max(this.active,this.peakActive);
  void Promise.resolve().then(()=>t.work(t.controller.signal)).then(v=>{if(t.controller.signal.aborted)throw airspaceAbort();t.finished=true;t.resolve(v);},e=>{t.finished=true;t.reject(e);}).catch(e=>{t.finished=true;t.reject(e);}).finally(()=>{this.active--;if(this.tasks.get(t.key)===t)this.tasks.delete(t.key);this.pump();});
 }}
 getMetrics(){return{active:this.active,queued:[...this.tasks.values()].filter(t=>!t.started).length,peakActive:this.peakActive};}
}
