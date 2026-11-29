import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import ts from 'typescript';
import {mapLayerInformationLayout} from '../lib/mapLayerInformationLayout.ts';
import * as legal from '../lib/airspaceLegalNotice.ts';
const require=createRequire(import.meta.url);
function load(file,mocks={}){const exports={},js=ts.transpileModule(readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;new Function('require','exports',js)(id=>mocks[id]??require(id),exports);return exports;}
function elements(node){if(Array.isArray(node))return node.flatMap(elements);return node?.props?[node,...elements(node.props.children)]:[];}
function text(node){if(typeof node==='string')return node;if(Array.isArray(node))return node.map(text).join('');return node?.props?text(node.props.children):'';}
test('390/440px: anchored panels remain in visual viewport with 16px margins, including above and scrolled anchors',()=>{
 for(const width of [390,440])for(const height of [844,956,400])for(const preferAbove of [false,true])for(const y of [-50,90,300,height-70,height+40]){
  const view={left:0,top:0,width,height},anchor={right:width-28,top:y,bottom:y+44},p=mapLayerInformationLayout(anchor,view,preferAbove);assert.ok(p.left>=16);assert.ok(p.left+p.width<=width-16);assert.ok(p.top>=16);assert.ok(p.top+p.maxHeight<=height-16);assert.ok(p.width>=width-100);assert.ok(p.maxHeight<=420);
 }
 const safe=mapLayerInformationLayout({right:370,top:400,bottom:444},{left:0,top:0,width:390,height:844,safeTop:47,safeBottom:34});assert.ok(safe.top>=63);assert.ok(safe.top+safe.maxHeight<=794);
 const p=mapLayerInformationLayout({right:400,top:340,bottom:384},{left:20,top:60,width:390,height:600});assert.ok(p.left>=36);assert.ok(p.top>=76);assert.ok(p.top+p.maxHeight<=644);
});
test('shared information trigger is a native keyboard-accessible 44px control, closed by default',()=>{
 const {MapLayerInformation}=load('./MapLayerInformation.tsx'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
 const html=renderToStaticMarkup(React.createElement(MapLayerInformation,{label:'Informations espaces aériens',title:'OpenAIP'},'only when opened'));
 assert.match(html,/<details/);assert.match(html,/min-h-11 min-w-11/);assert.match(html,/aria-expanded="false"/);assert.doesNotMatch(html,/only when opened/);
});
test('OpenAIP disclosure alone preserves attribution, transformations, all warnings and public links without network dependency',()=>{
 const {AirspaceInformation}=load('./AirspaceInformation.tsx',{'./MapLayerInformation':{MapLayerInformation:'layer-information'},'../lib/airspaceLegalNotice.ts':legal});const node=AirspaceInformation({above:true}),body=text(node);assert.equal(node.props.above,true);assert.equal(node.props.label,'Informations espaces aériens');
 for(const value of [legal.OPENAIP_DATA_LICENSE.attribution,legal.OPENAIP_DATA_WARNING,legal.OPENAIP_TRANSFORMATIONS,'AIRAC','sans restriction supplémentaire','hors ligne','code de Balloon Companion'])assert.ok(body.includes(value),value);assert.doesNotMatch(body,/Geofabrik|Lignes électriques|tension/);
 const links=elements(node).filter(n=>n.type==='a').map(n=>n.props.href);assert.ok(links.includes(legal.OPENAIP_SOURCE_URL));assert.ok(links.includes(legal.OPENAIP_LICENSE_URL));assert.equal(links.filter(h=>h.endsWith('_asp.geojson')).length,4);
});
