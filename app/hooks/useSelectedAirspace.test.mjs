import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as altitude from '../lib/airspaceAltitude.ts';
import * as navigation from '../lib/airspaceSelectionNavigation.ts';
const source=readFileSync(new URL('./useSelectedAirspace.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function harness(){
 let cursor=0;const slots=[];
 const react={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},useRef(initial){const i=cursor++;return slots[i]??=( {current:initial} );},useMemo:fn=>fn(),useCallback:fn=>fn};
 const exports={};new Function('require','exports',js)(id=>id==='react'?react:id==='../lib/airspaceAltitude'?altitude:id==='../lib/airspaceSelectionNavigation'?navigation:(()=>{throw Error(id);})(),exports);
 return()=>{cursor=0;return exports.useSelectedAirspace(null,null);};
}
const spaces=Array.from({length:6},(_,index)=>({airspaceId:`space-${index}`,name:`Espace ${index+1}`,lowerLimit:null,upperLimit:null}));
function check(view,index,count=6){assert.equal(view.selectedIndex,index);assert.equal(view.selectedAirspaces.length,count);assert.equal(view.selectedAirspace?.airspaceId,count?`space-${index}`:undefined);}
test('six overlapping spaces: either arrow works first, cycles correctly and keeps the displayed record in sync',()=>{
 for(const direction of [-1,1]){
  const render=harness();render().selectAirspaces(spaces);check(render(),0);
  let index=0;
  for(let n=0;n<14;n++){
   const view=render();(direction===1?view.selectNext:view.selectPrevious)();index=(index+direction+6)%6;check(render(),index);
  }
 }
});
test('rapid presses, closing and reopening reset the selection without stale indices or duplicates',()=>{
 const render=harness();render().selectAirspaces([...spaces,spaces[0]]);const view=render();
 view.selectNext();view.selectNext();view.selectNext();view.selectPrevious();check(render(),2);
 render().closeSelection();check(render(),0,0);
 render().selectAirspaces(spaces);check(render(),0);render().selectNext();check(render(),1);
 render().selectAirspaces([spaces[0]]);render().selectPrevious();render().selectNext();check(render(),0,1);
 render().selectAirspaces([]);render().selectNext();render().selectPrevious();check(render(),0,0);
});
