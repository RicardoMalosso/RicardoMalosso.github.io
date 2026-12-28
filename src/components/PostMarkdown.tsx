import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { prepareNotes } from '../postNotes';

export function Note({label,text,onOpenChange,immersive=false}: {immersive?:boolean;label:React.ReactNode;text:string;onOpenChange?: (open:boolean)=>void}) {
  const id = useId(); const [open,setOpen] = useState(false);
  // Keep hover callbacks current without restarting the effect on each video time update.
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  useEffect(() => {
    if (!open) return;
    onOpenChangeRef.current?.(true);
    return () => onOpenChangeRef.current?.(false);
  }, [open]);
  const [mounted, setMounted] = useState(false);
  // Keep the same text nodes under the browser's selection across player ticks.
  const body = useMemo(() => (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{p:({children})=><span className="note-paragraph">{children}</span>,ul:({children})=><span role="list" className="note-list">{children}</span>,ol:({children})=><span role="list" className="note-list">{children}</span>,li:({children})=><span role="listitem" className="note-list-item">{children}</span>,h1:({children})=><span className="note-heading">{children}</span>,h2:({children})=><span className="note-heading">{children}</span>,h3:({children})=><span className="note-heading">{children}</span>}}>{text}</ReactMarkdown>
  ), [text]);
  const dragY = useRef<number | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = () => { clearTimeout(closeTimer.current); setOpen(true); };
  const hide = () => {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      const selection = window.getSelection();
      if (immersive && (dragY.current !== null ||
          (selection && !selection.isCollapsed && box.current?.contains(selection.anchorNode)))) return;
      setOpen(false);
    }, immersive ? 220 : 120);
  };
  useEffect(() => { setMounted(true); return () => clearTimeout(closeTimer.current); }, []);
  const anchor = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const trigger = anchor.current, tooltip = box.current;
    if (!trigger || !tooltip || (immersive && !open)) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.contains(target) && !tooltip.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
    };
    // Beyond the popup, native selection can jump into the lyrics behind it.
    const trackPointer = (event: PointerEvent) => {
      if (dragY.current !== null && event.pointerType === 'mouse') dragY.current = event.clientY;
    };
    const extendToEdge = () => {
      if (dragY.current === null) return;
      const pointerY = dragY.current;
      const {top, bottom} = tooltip.getBoundingClientRect();
      if (pointerY >= top && pointerY <= bottom) return;
      const selection = window.getSelection();
      if (!selection || !tooltip.contains(selection.anchorNode)) return;
      const above = pointerY < top;
      // Allow native scrolling until the end of a long explanation is visible.
      if (above ? tooltip.scrollTop > 0 : tooltip.scrollTop + tooltip.clientHeight < tooltip.scrollHeight - 1) return;
      const edge = above ? 0 : tooltip.childNodes.length;
      if (selection.focusNode !== tooltip || selection.focusOffset !== edge) selection.extend(tooltip, edge);
    };
    const finishSelection = () => {
      if (dragY.current === null) return;
      extendToEdge();
      dragY.current = null;
      if (!tooltip.matches(':hover') && !trigger.matches(':hover')) hide();
    };
    if (immersive) {
      window.addEventListener('pointermove', trackPointer, true);
      document.addEventListener('selectionchange', extendToEdge);
      window.addEventListener('pointerup', finishSelection, true);
      window.addEventListener('pointercancel', finishSelection, true);
      window.addEventListener('blur', finishSelection);
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', escape, true);
    }
    const position = () => {
      const rect = trigger.getBoundingClientRect();
      const viewport = window.visualViewport;
      const margin = 12, gap = immersive ? 10 : 6;
      const left = (viewport?.offsetLeft ?? 0) + margin;
      const top = (viewport?.offsetTop ?? 0) + margin;
      const right = left + (viewport?.width ?? document.documentElement.clientWidth) - margin * 2;
      const bottom = top + (viewport?.height ?? document.documentElement.clientHeight) - margin * 2;
      if (immersive) {
        const above = rect.top - gap - top;
        const below = bottom - rect.bottom - gap;
        tooltip.style.maxWidth = `${right - left}px`;
        tooltip.style.maxHeight = `${Math.min(bottom - top, Math.max(96, above, below))}px`;
        const {width, height} = tooltip.getBoundingClientRect();
        const y = height <= above || above >= below ? rect.top - gap - height : rect.bottom + gap;
        tooltip.style.left = `${Math.max(left, Math.min(rect.left + (rect.width - width) / 2, right - width))}px`;
        tooltip.style.top = `${Math.max(top, Math.min(y, bottom - height))}px`;
        return;
      }
      const {width, height} = tooltip.getBoundingClientRect();
      // Clamp against the visible viewport, including when the page is only partly scrolled.
      // If a box is larger than the viewport, keep its beginning accessible.
      tooltip.style.left = `${Math.max(left, Math.min(rect.left, right - width))}px`;
      tooltip.style.top = `${Math.max(top, Math.min(rect.bottom + gap, bottom - height))}px`;
    };
    position();
    trigger.addEventListener('mouseenter', position);
    trigger.addEventListener('focusin', position);
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    window.visualViewport?.addEventListener('resize', position);
    window.visualViewport?.addEventListener('scroll', position);
    const observer = new ResizeObserver(position);
    observer.observe(tooltip);
    return () => {
      trigger.removeEventListener('mouseenter', position);
      trigger.removeEventListener('focusin', position);
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
      window.visualViewport?.removeEventListener('resize', position);
      window.visualViewport?.removeEventListener('scroll', position);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
      dragY.current = null;
      window.removeEventListener('pointermove', trackPointer, true);
      document.removeEventListener('selectionchange', extendToEdge);
      window.removeEventListener('pointerup', finishSelection, true);
      window.removeEventListener('pointercancel', finishSelection, true);
      window.removeEventListener('blur', finishSelection);
      observer.disconnect();
    };
  }, [text, mounted, open, immersive]);
  // Scrolling a line under a stationary pointer can fire pointerenter again.
  const hover: React.HTMLAttributes<HTMLSpanElement> = immersive ? {
    onPointerMove: e => {
      if (e.pointerType === 'mouse' && !e.buttons && (e.movementX || e.movementY)) show();
    },
    onPointerLeave: e => { if (e.pointerType === 'mouse') hide(); },
  } : { onMouseEnter: show, onMouseLeave: hide };
  return <span ref={anchor} {...hover} onFocus={e => { if (!immersive || e.target.matches(':focus-visible')) show(); }}
      className={`post-note ${open ? 'note-open' : ''}`}
      onKeyDown={e=>{if(e.key==='Escape')setOpen(false);}}>
    <button type="button" aria-describedby={id} aria-expanded={open}
      onClick={immersive ? show : ()=>setOpen(x=>!x)}
      onBlur={event => { if (dragY.current === null && !box.current?.contains(event.relatedTarget)) setOpen(false); }}>{label}</button>
    {mounted && createPortal(
      <span {...hover}
      onPointerDown={immersive ? e => {
        if (e.button !== 0 || e.pointerType !== 'mouse') return;
        clearTimeout(closeTimer.current);
        dragY.current = e.clientY;
      } : undefined}
      onKeyDown={e => {if(e.key === 'Escape')setOpen(false);}}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onWheel={immersive ? e => e.stopPropagation() : undefined} onTouchMove={immersive ? e => e.stopPropagation() : undefined}
      ref={box} data-open={immersive ? open : undefined} id={id}
      className={immersive ? 'post-note-box immersive-note' : 'post-note-box'} role="tooltip"
      style={{position:'fixed', bottom:'auto', transform:'none', zIndex:1000, opacity:open ? 1 : 0, visibility:open ? 'visible' : 'hidden', textAlign:'left'}}>
        {body}
      </span>, document.body)}
  </span>;
}
function Markdown({text,notes={}}: {text:string;notes?:Record<string,string>}) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{a:({href,title,children})=>href && notes[href] ? <Note label={children} text={notes[href]}/> : href === '#note' && title ? <Note label={children} text={title}/> : <a href={href} title={title}>{children}</a>}}>{text}</ReactMarkdown>;
}
function Panel({title,body,notes,defaultOpen=true}: {title:string;body:string;notes:Record<string,string>;defaultOpen?:boolean}) {
  const {t}=useTranslation(); const [open,setOpen]=useState(defaultOpen); const [large,setLarge]=useState(false);
  const id=useId(); const trigger=useRef<HTMLButtonElement>(null); const dialog=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!large)return;
    const previous=document.body.style.overflow; document.body.style.overflow='hidden';
    const frame=requestAnimationFrame(()=>dialog.current?.querySelector<HTMLButtonElement>('button')?.focus());
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();setLarge(false);}
      if(e.key==='Tab'){
        const elements=[...dialog.current?.querySelectorAll<HTMLElement>('button,a[href],input,textarea,select,[tabindex="0"]')||[]];
        const first=elements[0],last=elements[elements.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
      }
    };
    document.addEventListener('keydown',key);
    return ()=>{cancelAnimationFrame(frame);document.body.style.overflow=previous;document.removeEventListener('keydown',key);trigger.current?.focus();};
  },[large]);
  return <section className="post-panel"><header><button className="panel-summary" onClick={()=>setOpen(x=>!x)} aria-expanded={open} aria-controls={id}><span aria-hidden="true">{open?'−':'+'}</span> {title}</button><button ref={trigger} type="button" className="panel-expand" onClick={()=>setLarge(true)} aria-label={`${t('maximizeSection')}: ${title}`}>⤢ {t('maximizeSection')}</button></header><div id={id} className="panel-body" hidden={!open}><Markdown text={body} notes={notes}/></div>{large&&createPortal(<div className="panel-backdrop" onClick={e=>{if(e.target===e.currentTarget)setLarge(false);}}><div ref={dialog} className="panel-dialog" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button onClick={()=>setLarge(false)}>{t('restoreSection')} ×</button></header><div className="prose"><Markdown text={body} notes={notes}/></div></div></div>,document.body)}</section>;
}
/** Panels are delimited by :::panel Title and ::: on their own lines. */
export default function PostMarkdown({children}: {children:string}) {
  const prepared=prepareNotes(children); const notes=prepared.notes;
  const lines=prepared.text.split('\n'); const blocks:React.ReactNode[]=[]; let normal:string[]=[]; let fence='';
  const flush=()=>{if(normal.length){blocks.push(<Markdown key={blocks.length} text={normal.join('\n')} notes={notes}/>);normal=[];}};
  for(let i=0;i<lines.length;i++){
    const code=lines[i].match(/^\s*(`{3,}|~{3,})/);
    if(code){if(!fence)fence=code[1][0];else if(fence===code[1][0])fence='';}
    const match=!fence&&lines[i].match(/^:::panel(-collapsed)?\s+(.+)$/);
    if(match){const end=lines.findIndex((line,index)=>index>i&&line.trim()===':::');if(end>=0){flush();blocks.push(<Panel key={blocks.length} title={match[2]} defaultOpen={!match[1]} notes={notes} body={lines.slice(i+1,end).join('\n')}/>);i=end;continue;}}
    if(!fence&&lines[i].trim()===':::sources'){const end=lines.findIndex((line,index)=>index>i&&line.trim()===':::');if(end>=0){flush();blocks.push(<aside key={blocks.length} className="post-sources"><Markdown text={lines.slice(i+1,end).join('\n')} notes={notes}/></aside>);i=end;continue;}}
    normal.push(lines[i]);
  }
  flush();return <>{blocks}</>;
}
