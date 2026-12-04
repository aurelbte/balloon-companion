import type {GeographicBounds} from './airspaceTiles.ts';
import type {AirspaceGeometry} from './openaip.ts';

export const AIRSPACE_INDEX_DEPTH = 10;
export const WORLD_BOUNDS: GeographicBounds = {west:-180,east:180,south:-90,north:90};
type XY = readonly number[];
type Ring = XY[];
type Polygon = Ring[];
const intersects=(a:GeographicBounds,b:GeographicBounds)=>a.west<=b.east&&a.east>=b.west&&a.south<=b.north&&a.north>=b.south;
export function splitGeographicBounds(b:GeographicBounds):GeographicBounds[]{
 if(b.east-b.west>=360)return [{...b,west:-180,east:180}];
 const west=((b.west+180)%360+360)%360-180;
 const width=b.west<=b.east?b.east-b.west:360-b.west+b.east;
 return west+width<=180?[{...b,west,east:west+width}]:[{...b,west,east:180},{...b,west:-180,east:west+width-360}];
}
export function spatialChildren(b:GeographicBounds):GeographicBounds[]{
 const x=(b.west+b.east)/2,y=(b.south+b.north)/2;
 return [{west:b.west,east:x,south:b.south,north:y},{west:x,east:b.east,south:b.south,north:y},{west:b.west,east:x,south:y,north:b.north},{west:x,east:b.east,south:y,north:b.north}];
}
function inside(p:XY,ring:Ring){let yes=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes;}return yes;}
function inPolygon(p:XY,poly:Polygon){return inside(p,poly[0])&&!poly.slice(1).some(r=>inside(p,r));}
function segmentHits(a:XY,b:XY,r:GeographicBounds){
 let low=0,high=1;const dx=b[0]-a[0],dy=b[1]-a[1];
 for(const [p,q]of [[-dx,a[0]-r.west],[dx,r.east-a[0]],[-dy,a[1]-r.south],[dy,r.north-a[1]]]){if(p===0){if(q<0)return false;}else{const t=q/p;if(p<0)low=Math.max(low,t);else high=Math.min(high,t);if(low>high)return false;}}return true;
}
function corners(b:GeographicBounds):XY[]{return [[b.west,b.south],[b.east,b.south],[b.east,b.north],[b.west,b.north]];}
function boundaryHits(poly:Polygon,b:GeographicBounds){return poly.some(r=>r.some((p,i)=>i>0&&segmentHits(r[i-1],p,b)));}
function unwrap(r:readonly XY[]):Ring{const out:Ring=[];for(const p of r){let x=p[0];if(out.length){const last=out[out.length-1][0];while(x-last>180)x-=360;while(x-last< -180)x+=360;}out.push([x,p[1]]);}return out;}
export function prepareSpatialGeometry(g:AirspaceGeometry){
 return (g.type==='Polygon'?[g.coordinates]:g.coordinates).map(raw=>{const polygon=raw.map(unwrap);const xy=polygon[0];return {polygon,bounds:{west:Math.min(...xy.map(p=>p[0])),east:Math.max(...xy.map(p=>p[0])),south:Math.min(...xy.map(p=>p[1])),north:Math.max(...xy.map(p=>p[1]))}};});
}
type Prepared=ReturnType<typeof prepareSpatialGeometry>;
function relation(prepared:Prepared,b:GeographicBounds):0|1|2{
 let result:0|1|2=0;
 for(const {polygon,bounds}of prepared)for(const offset of [-360,0,360]){
  const r={...b,west:b.west+offset,east:b.east+offset};if(!intersects(bounds,r))continue;
  const boundary=boundaryHits(polygon,r),contained=corners(r).map(p=>inPolygon(p,polygon));
  if(contained.every(Boolean)&&!boundary)return 2;
  if(boundary||contained.some(Boolean))result=1;
 }
 return result;
}
/** Conservative geometric mask: exact polygon tests, compressed interiors, <=0.352° boundary cells.
 * Cells are search candidates, never evidence of exhaustive aeronautical coverage.
 */
export function buildAirspaceSpatialIndex(geometries:readonly AirspaceGeometry[],depth=AIRSPACE_INDEX_DEPTH):string[]{
 if(!Number.isInteger(depth)||depth<0||depth>AIRSPACE_INDEX_DEPTH)throw Error('INVALID_INDEX_DEPTH');
 const prepared=geometries.map(prepareSpatialGeometry),cells:string[]=[];
 function walk(b:GeographicBounds,candidates:Prepared[],path:string){const hits:Prepared[]=[];for(const g of candidates){const hit=relation(g,b);if(hit===2){cells.push(path);return;}if(hit===1)hits.push(g);}if(!hits.length)return;if(path.length===depth){cells.push(path);return;}spatialChildren(b).forEach((child,i)=>walk(child,hits,path+i));}
 walk(WORLD_BOUNDS,prepared,'');return cells;
}
interface Node {leaf?:boolean;children?:Map<number,Node>}
export class AirspaceSpatialIndex{
 private root:Node={};
 constructor(cells:readonly string[]){for(const cell of cells){if(!/^[0-3]{0,10}$/.test(cell))throw Error('INVALID_SPATIAL_CELL');let n=this.root;for(const c of cell){n.children??=new Map();if(!n.children.has(+c))n.children.set(+c,{});n=n.children.get(+c)!;}n.leaf=true;}}
 intersects(bounds:GeographicBounds){return splitGeographicBounds(bounds).some(region=>{function visit(n:Node,b:GeographicBounds):boolean{if(!intersects(b,region))return false;if(n.leaf)return true;const children=spatialChildren(b);return [...(n.children??[])].some(([i,next])=>visit(next,children[i]));}return visit(this.root,WORLD_BOUNDS);});}
}
export function geometryIntersectsRegions(g:AirspaceGeometry,regions:readonly GeographicBounds[]){const prepared=prepareSpatialGeometry(g);return regions.some(b=>splitGeographicBounds(b).some(r=>relation(prepared,r)>0));}

/** Conservative segment envelopes also detect a crossing when both fixes lie outside. */
export function trackIntersectsAirspaceIndex(
 index: AirspaceSpatialIndex,
 points: readonly { latitude: number; longitude: number }[],
): boolean {
 return points.some((point, i) => {
  const previous = points[i - 1] ?? point;
  let longitude = point.longitude;
  if (longitude - previous.longitude > 180) longitude -= 360;
  if (longitude - previous.longitude < -180) longitude += 360;
  return index.intersects({
   west: Math.min(longitude, previous.longitude), east: Math.max(longitude, previous.longitude),
   south: Math.min(point.latitude, previous.latitude), north: Math.max(point.latitude, previous.latitude),
  });
 });
}
