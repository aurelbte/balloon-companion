"use client";

import {useEffect,useId,useRef,useState,type ReactNode,type CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {mapLayerInformationLayout} from '../lib/mapLayerInformationLayout.ts';

const safeAreaStyle={"--map-info-safe-top":"env(safe-area-inset-top, 0px)","--map-info-safe-bottom":"env(safe-area-inset-bottom, 0px)","--map-info-safe-left":"env(safe-area-inset-left, 0px)","--map-info-safe-right":"env(safe-area-inset-right, 0px)"} as CSSProperties;

/** Shared layer information UI. No layer activation, fetching or map interaction. */
export function MapLayerInformation({label,title,children,above=false,warning=false}:{label:string;title:string;children:ReactNode;above?:boolean;warning?:boolean}){
 const details=useRef<HTMLDetailsElement>(null),summary=useRef<HTMLElement>(null),panel=useRef<HTMLDivElement>(null),id=useId();
 const [open,setOpen]=useState(false),[position,setPosition]=useState<ReturnType<typeof mapLayerInformationLayout>|null>(null);
 useEffect(()=>{
  if(!open)return;
  const close=(restore=false)=>{if(details.current)details.current.open=false;setOpen(false);setPosition(null);if(restore)summary.current?.focus({preventScroll:true});};
  const update=()=>{if(!summary.current)return;const v=window.visualViewport,css=window.getComputedStyle(summary.current);const inset=(side:string)=>parseFloat(css.getPropertyValue(`--map-info-safe-${side}`))||0;const next=mapLayerInformationLayout(summary.current.getBoundingClientRect(),{left:v?.offsetLeft??0,top:v?.offsetTop??0,width:v?.width??window.innerWidth,height:v?.height??window.innerHeight,safeTop:inset('top'),safeBottom:inset('bottom'),safeLeft:inset('left'),safeRight:inset('right')},above);setPosition(old=>old&&Object.keys(next).every(k=>old[k as keyof typeof next]===next[k as keyof typeof next])?old:next);};
  const outside=(e:Event)=>{const target=e.target as Node;if(!details.current?.contains(target)&&!panel.current?.contains(target))close();};
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);}};
  update();const frame=window.requestAnimationFrame(()=>panel.current?.focus({preventScroll:true}));
  document.addEventListener('focusin',outside);document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape,true);
  window.addEventListener('resize',update);window.addEventListener('scroll',update,true);window.visualViewport?.addEventListener('resize',update);window.visualViewport?.addEventListener('scroll',update);
  return()=>{window.cancelAnimationFrame(frame);document.removeEventListener('focusin',outside);document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true);window.removeEventListener('resize',update);window.removeEventListener('scroll',update,true);window.visualViewport?.removeEventListener('resize',update);window.visualViewport?.removeEventListener('scroll',update);};
 },[open,above]);
 return <details style={safeAreaStyle} ref={details} onToggle={event=>{const next=event.currentTarget.open;if(!next)setPosition(null);setOpen(next);}} className="relative inline-block shrink-0 text-left">
  <summary ref={summary} aria-label={label} title={label} aria-controls={id} aria-expanded={open} className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-lg text-sm" style={{color:warning?'#d97706':'inherit'}}><span aria-hidden="true">ⓘ{warning?' !':''}</span></summary>
  {open&&createPortal(<div ref={panel} id={id} role="region" aria-label={title} tabIndex={-1} data-map-layer-information={label}
   className="rounded-xl border border-slate-300 bg-white text-slate-900 shadow-xl"
   style={{position:'fixed',zIndex:140,padding:16,boxSizing:'border-box',fontSize:14,lineHeight:1.55,overflowY:'auto',overflowX:'hidden',overflowWrap:'anywhere',overscrollBehavior:'contain',WebkitOverflowScrolling:'touch',outlineOffset:2,visibility:position?'visible':'hidden',...position}}>
   <p className="mb-3 mt-0 font-semibold">{title}</p>{children}
  </div>,document.body)}
 </details>;
}
