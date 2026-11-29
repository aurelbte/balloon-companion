export interface InformationViewport {left:number;top:number;width:number;height:number;safeTop?:number;safeBottom?:number;safeLeft?:number;safeRight?:number;}
export interface InformationAnchor {right:number;top:number;bottom:number;}
/** Keep the trigger reachable and the scrollable panel inside the visual viewport. */
export function mapLayerInformationLayout(anchor:InformationAnchor,view:InformationViewport,preferAbove=false){
 const margin=16,gap=8,minLeft=view.left+margin+(view.safeLeft??0),maxRight=view.left+view.width-margin-(view.safeRight??0);
 const width=Math.min(352,Math.max(1,maxRight-minLeft));
 const minTop=view.top+margin+(view.safeTop??0),maxBottom=view.top+view.height-margin-(view.safeBottom??0);
 const below=Math.max(0,maxBottom-anchor.bottom-gap),above=Math.max(0,anchor.top-gap-minTop);
 const upward=preferAbove?above>=Math.min(200,below):below<200&&above>below;
 const maxHeight=Math.min(420,Math.max(0,maxBottom-minTop),upward?above:below);
 const left=Math.max(minLeft,Math.min(anchor.right-width,maxRight-width));
 const candidateTop=upward?anchor.top-gap-maxHeight:anchor.bottom+gap;
 const top=Math.max(minTop,Math.min(candidateTop,maxBottom-maxHeight));
 return{left,top,width,maxHeight};
}
