import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const source=readFileSync(new URL('./FlightControls.tsx',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const exports={};
new Function('require','exports',js)(id=>id==='../../design-system'?{Button:'button',FloatingAction:'button'}:id==='../../lib/flightMapPresentation'?{FLIGHT_BOTTOM_LAYOUT:{controlsBottomOffset:194}}:require(id),exports);
function controls(isTracking=false){
 const calls=[];
 const props={isTracking,followPosition:true,mapOptionsOpen:false,mapDisplayCustomized:false,liveSharingOpen:false,liveRecipientCount:0,liveConnectionState:'DISCONNECTED',withNavigation:true};
 for(const key of ['onRecenterMap','onFitProjection','onToggleMapOptions','onToggleLiveSharing','onStartTracking','onStopTracking'])props[key]=()=>calls.push(key);
 const tree=exports.default(props);
 return{tree,calls};
}
test('transparent cluster does not intercept airspace arrows; visible control surface remains interactive',()=>{
 const {tree,calls}=controls();
 assert.equal(tree.props.style.pointerEvents,'none');
 const [surface,action]=tree.props.children;
 assert.equal(surface.props.style.pointerEvents,'auto');
 assert.equal(action.props.style.pointerEvents,'auto');
 const buttons=surface.props.children;
 assert.equal(buttons.length,4);
 for(const button of buttons)button.props.onClick();
 assert.deepEqual(calls,['onRecenterMap','onFitProjection','onToggleLiveSharing','onToggleMapOptions']);
});
test('start and stop keep their original independent handlers and hit targets',()=>{
 for(const [tracking,label,handler]of [[false,"Démarrer l'enregistrement du vol",'onStartTracking'],[true,"Arrêter l'enregistrement du vol",'onStopTracking']]){
  const {tree,calls}=controls(tracking),action=tree.props.children[1];
  assert.equal(action.props['aria-label'],label);
  assert.equal(action.props.style.pointerEvents,'auto');
  action.props.onClick();assert.deepEqual(calls,[handler]);
 }
});
