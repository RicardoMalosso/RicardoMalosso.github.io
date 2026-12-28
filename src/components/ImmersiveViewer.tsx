import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import '../styles/immersive.css';

const preference = 'lyrics.videoLast';
const seenKey = 'lyrics.immersiveViewerSeen';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useImmersiveViewer(pt: boolean, title: string | undefined, onClose: () => void) {
  const root = useRef<HTMLElement>(null);
  type Mode = 'preview' | 'immersive' | 'mini';
  const [mode, setMode] = useState<Mode>('preview');
  const [opened, setOpened] = useState(false);
  const open = mode === 'immersive';
  const mini = mode === 'mini';
  const beforeVideo = useRef<DOMRect | undefined>(undefined);
  const changeMode = useCallback((next: Mode) => {
    const shell = root.current?.querySelector('[data-view=preview] .launch-art, .youtube-shell');
    beforeVideo.current = shell?.getBoundingClientRect();
    try {
      if (next === 'immersive') setOpened(true);
      if (next === 'immersive') setReverse(localStorage.getItem(preference) === 'true');
    } catch { /* storage disabled */ }
    setError(false);
    setMode(next);
  }, []);
  const [theater, setTheater] = useState(false);
  const [reverse, setReverse] = useState(false);
  const [language, setLanguage] = useState('both');
  const [pulse, setPulse] = useState(false);
  useLayoutEffect(() => {
    try { setPulse(localStorage.getItem(seenKey) !== 'true'); }
    catch { setPulse(true); }
  }, []);
  const dismissPulse = () => {
    if (!pulse) return;
    setPulse(false);
    try { localStorage.setItem(seenKey, 'true'); } catch { /* storage disabled */ }
  };
  const [scale, setScale] = useState(100);
  const [idle, setIdle] = useState(false);
  const [full, setFull] = useState(false);
  const [error, setError] = useState(false);
  useLayoutEffect(() => {
    const shell = root.current?.querySelector<HTMLElement>('.youtube-shell');
    const before = beforeVideo.current;
    beforeVideo.current = undefined;
    if (mode === 'preview') {
      if (before) root.current?.querySelector<HTMLElement>('.viewer-launch')?.focus({preventScroll:true});
      return;
    }
    if (!shell || !before?.width || reduced()) return;
    const after = shell.getBoundingClientRect();
    if (!after.width || !after.height) return;
    const stage = root.current!;
    stage.dataset.transitioning = '';
    const animation = shell.animate([
      {transformOrigin:'top left', transform:`translate(${before.x-after.x}px,${before.y-after.y}px) scale(${before.width/after.width},${before.height/after.height})`},
      {transformOrigin:'top left', transform:'none'}
    ], {duration:300, easing:'ease-in-out'});
    animation.onfinish = () => { delete stage.dataset.transitioning; };
    return () => {
      animation.cancel();
      delete stage.dataset.transitioning;
    };
  }, [mode]);
  useLayoutEffect(() => {
    if (!mini) return;
    root.current?.querySelector<HTMLElement>('.viewer-launch')?.focus({preventScroll:true});
    const restore = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'f' || e.repeat || e.ctrlKey || e.metaKey || e.altKey ||
          (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input,textarea,select')))) return;
      changeMode('immersive');
    };
    window.addEventListener('keydown', restore);
    return () => window.removeEventListener('keydown', restore);
  }, [mini, changeMode]);
  const previous = useRef<[HTMLElement, DOMRect][]>([]);
  const changeLayout = useCallback((mode: "swap" | "theater") => {
    const stage = root.current;
    if (!stage) return;
    previous.current = Array.from(stage.querySelectorAll<HTMLElement>('.player-layout, .synced-lyrics'),
      panel => [panel, panel.getBoundingClientRect()]);
    if (mode === "theater") setTheater(value => !value);
    else {
      setTheater(false);
      setReverse(value => !value);
    }
  }, []);

  // Change visual order only. Reparenting the iframe restarts YouTube.
  useLayoutEffect(() => {
    for (const [panel, before] of previous.current) {
      panel.getAnimations().forEach(animation => animation.cancel());
      if (!open || reduced()) continue;
      const after = panel.getBoundingClientRect();
      const x = before.left - after.left, y = before.top - after.top;
      if (!after.width || !after.height) continue;
      panel.animate([
        {transform: `translate(${x}px,${y}px) scale(${before.width / after.width},${before.height / after.height})`},
        {transform: 'translate(0,0) scale(1)'}
      ], {duration: 250, easing: 'cubic-bezier(.4,0,.2,1)'});
    }
    previous.current = [];
    if (open) try { localStorage.setItem(preference, String(reverse)); } catch { /* storage disabled */ }
  }, [reverse, theater, open]);

  useLayoutEffect(() => {
    const stage = root.current;
    if (!open || !stage) return;
    const scroll = window.scrollY;
    const ownsFullscreen = () => document.fullscreenElement === document.documentElement;
    const enteredFullscreen = ownsFullscreen();
    const siblings: Element[] = [];
    for (let node: Element = stage; node !== document.body && node.parentElement; node = node.parentElement) {
      for (const el of node.parentElement.children) {
        if (el === node || el.hasAttribute('inert') || el.matches('.post-note-box')) continue;
        el.setAttribute('inert', '');
        siblings.push(el);
      }
    }
    stage.focus({preventScroll:true});
    setFull(ownsFullscreen());
    let timer = 0;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), 2000);
    };
    const key = (e: KeyboardEvent) => {
      wake();
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === 'Escape' && !document.fullscreenElement && !stage.querySelector('.note-open')) changeMode('mini');
      if (e.key.toLowerCase() === 's' && !(e.target instanceof HTMLSelectElement)) changeLayout("swap");
      if (e.key.toLowerCase() === 't' && !(e.target instanceof HTMLSelectElement)) changeLayout("theater");
    };
    const changed = () => setFull(document.fullscreenElement === document.documentElement);
    wake();
    stage.addEventListener('pointermove', wake);
    stage.addEventListener('pointerdown', wake);
    stage.addEventListener('wheel', wake, {passive:true});
    stage.addEventListener('pointerup', wake);
    window.addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', changed);
    return () => {
      clearTimeout(timer);
      stage.removeEventListener('pointermove', wake);
      stage.removeEventListener('pointerdown', wake);
      stage.removeEventListener('wheel', wake);
      stage.removeEventListener('pointerup', wake);
      window.removeEventListener('keydown', key);
      document.removeEventListener('fullscreenchange', changed);
      siblings.forEach(el => el.removeAttribute('inert'));
      if (!enteredFullscreen && ownsFullscreen()) void document.exitFullscreen();
      window.scrollTo({top:scroll, behavior:'instant'});
      stage.querySelector<HTMLElement>('.viewer-launch')?.focus({preventScroll:true});
    };
  }, [open, changeLayout, changeMode]);

  const close = () => {
    onClose();
    changeMode('preview');
  };
  const fullscreen = async () => {
    setError(false);
    try {
      // Keep annotation portals in the fullscreen tree.
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { setError(true); }
  };
  const label = pt ? 'Modo imersivo' : 'Immersive viewer';
  const swapLabel = pt ? 'Trocar lados' : 'Swap sides';
  const theaterLabel = pt ? 'Modo cinema' : 'Theater mode';
  const fullLabel = full ? (pt ? 'Sair da tela cheia' : 'Exit fullscreen') : (pt ? 'Tela cheia' : 'Fullscreen');
  const launcher = <button type="button" className="viewer-launch" data-pulse={pulse} aria-haspopup="dialog"
      onPointerEnter={dismissPulse} onFocus={dismissPulse} onClick={() => {
        dismissPulse();
        changeMode('immersive');
      }}>
        <span className="launch-art" aria-hidden="true"/>
        <span className="launch-info">
          <span className="launch-format">{pt ? 'Vídeo com letra sincronizada' : 'Video with synced lyrics'}</span>
          <strong>{title}</strong>
        </span>
        <span className="launch-action">
          <svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true">
            <path d="M2 8V2h6m4 0h6v6m0 4v6h-6m-4 0H2v-6"/>
          </svg>
          {pt ? 'Abrir player' : 'Open player'}
        </span>
    </button>;
  const controls = <div className="viewer-tools">
    {mini ? <button type="button" className="viewer-launch" aria-haspopup="dialog" aria-keyshortcuts="F"
      onClick={() => changeMode('immersive')}>{pt ? 'Expandir ↗' : 'Expand ↗'}</button> : launcher}
    {open && <>
      <button type="button" className="read-article" aria-label={pt ? 'Ler artigo' : 'Read article'} onClick={() => changeMode('mini')}>
        <svg width="19" height="18" viewBox="0 0 20 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="2" y="1.5" width="16" height="15" rx="2"/><path d="M5 5.5h10M5 9h10M5 12.5h6"/>
        </svg>
        <span>{pt ? 'Ler artigo' : 'Read article'}</span>
      </button>
      <label className="lyric-language">
        <span>{pt ? 'Idioma' : 'Language'}</span>
        <select aria-label={pt ? 'Idioma' : 'Language'} value={language} onChange={e => setLanguage(e.target.value)}>
          <option value="en">EN</option>
          <option value="pt">PT</option>
          <option value="both">{pt ? 'PT + EN' : 'EN + PT'}</option>
        </select>
      </label>
      <button type="button" disabled={scale <= 70} aria-label={pt ? 'Diminuir letra' : 'Smaller lyrics'} onClick={() => setScale(scale-10)}>A−</button>
      <button type="button" disabled={scale >= 140} aria-label={pt ? 'Aumentar letra' : 'Larger lyrics'} onClick={() => setScale(scale+10)}>A+</button>
      {!theater && <button type="button" aria-label={swapLabel} title={swapLabel+' (S)'} aria-keyshortcuts="S" aria-pressed={reverse} onClick={() => changeLayout("swap")}><span className="swap-icon">⇄</span></button>}
      <button type="button" className="theater-toggle" aria-label={theaterLabel} aria-pressed={theater}
        title={theaterLabel+' (T)'} aria-keyshortcuts="T" onClick={() => changeLayout("theater")}>
        <svg width="20" height="18" viewBox="0 0 20 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="1" y="2" width="18" height="10" rx="2"/><path d="M4 16h12"/>
        </svg>
        <span>{pt ? 'Cinema' : 'Theater'}</span>
      </button>
      <button type="button" aria-label={fullLabel} title={fullLabel} onClick={fullscreen}>{full ? '⤡' : '⤢'}</button>
      <button type="button" aria-label={pt ? 'Fechar' : 'Close'} onClick={close}>×</button>
      {error && <span role="status">{pt ? 'Tela cheia indisponível' : 'Fullscreen unavailable'}</span>}
    </>}
  </div>;
  return {root, open, mini, opened, close, theater, reverse, scale, language, idle, launcher, controls, label};
}
