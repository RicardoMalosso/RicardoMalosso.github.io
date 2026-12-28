import { useImmersiveViewer } from './ImmersiveViewer';
import { Note } from './PostMarkdown';
import type { LyricNote } from '../types';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { base } from '../data';
import { withInstrumentalBreaks, selectedRow, alignLyrics, formatTime, nearbyRow, lyricTime, videoTimeForLyric } from '../lyrics';
import type { Cue, LyricRow } from '../lyrics';
import { parseLrc } from '../lrclib';

const motionMs = 370;
const ease = (t: number) => t * t * (3 - 2 * t);

type Player = { getCurrentTime(): number; getDuration(): number; getPlayerState(): number; playVideo(): void; pauseVideo(): void; seekTo(seconds: number, allowSeekAhead: boolean): void; setVolume(value: number): void; getVolume(): number; mute(): void; unMute(): void; isMuted(): boolean; destroy(): void };
type YTNamespace = { Player: new (element: HTMLElement, options: object) => Player };
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }
let apiPromise: Promise<YTNamespace> | undefined;
function youtubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); if (window.YT?.Player) resolve(window.YT); else reject(Error('YouTube API unavailable')); };
    const script = document.createElement('script'); script.src = 'https://www.youtube.com/iframe_api'; script.onerror = () => reject(Error('YouTube API unavailable')); document.head.appendChild(script);
  }).catch(error => { apiPromise = undefined; throw error; });
  return apiPromise!;
}
export type MusicPlayerConfig = { youtubeId: string; subtitles?: { en: string; 'pt-br': string }; subtitleText?: { en: string; 'pt-br': string }; lrc?: string; lyricLabel?: string; offsetMs?: number };
export default function LyricsPlayer({ title, videoPost = false, config, onDuration, lyricNotes = [], originalLanguage = 'pt-BR' }: { title?: string; videoPost?: boolean; lyricNotes?: LyricNote[]; originalLanguage?: string; config: MusicPlayerConfig; onDuration?: (duration: number) => void }) {
  const annotated = (text: string, start: number, language: 'en' | 'pt-br') => {
    const notes = lyricNotes.filter(n => n.language === language && Math.abs(n.time.split(':').reduce((a, v) => a * 60 + Number(v), 0) - start) < 0.005);
    const parts: React.ReactNode[] = []; let cursor = 0;
    for (const note of notes) {
      const at = text.indexOf(note.text, cursor);
      if (at < 0) continue;
      parts.push(text.slice(cursor, at), <span key={at} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}><Note key={immersive ? viewer.language : "inline"} immersive={immersive} label={note.text} text={note.explanation} onOpenChange={onLyricNoteOpenChange}/></span>);
      cursor = at + note.text.length;
    }
    parts.push(text.slice(cursor)); return parts;
  };
  const { t, i18n } = useTranslation();
  const videoShell = useRef<HTMLDivElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const ptLocale = i18n.language.toLowerCase().startsWith('pt');
  const musicPost = Boolean(title && !videoPost);
  const viewer = useImmersiveViewer(ptLocale, title, () => { notePlayback.current.resume = false; player.current?.pauseVideo?.(); });
  const loadVideo = !musicPost || viewer.opened;
  const immersive = viewer.open;
  const fullscreenLabel = fullscreen ? (ptLocale ? 'Sair da tela cheia' : 'Exit fullscreen') : videoPost
    ? (ptLocale ? 'Tela cheia' : 'Fullscreen')
    : (ptLocale ? 'Tela cheia com letras' : 'Fullscreen with lyrics');
  useEffect(() => {
    const changed = () => {
      const active = document.fullscreenElement === videoShell.current;
      setFullscreen(active);
      if (!active && !videoShell.current?.closest(".immersive")) fullscreenButton.current?.focus({preventScroll: true});
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const toggleFullscreen = async () => {
    setFullscreenError(false);
    try {
      if (document.fullscreenElement === videoShell.current) await document.exitFullscreen();
      else if (videoShell.current?.requestFullscreen) await videoShell.current.requestFullscreen();
      else setFullscreenError(true);
    } catch { setFullscreenError(true); }
  };
  const mount = useRef<HTMLDivElement>(null); const player = useRef<Player | null>(null); const lyricsRef = useRef<HTMLDivElement>(null); const lyricsHeader = useRef<HTMLDivElement>(null); const started = useRef(false); const volumeLockUntil = useRef(0);
  // Only resume playback when the first hovered explanation actually paused a playing video.
  // Count open explanations so moving between overlapping tooltips does not resume prematurely.
  const notePlayback = useRef({open: 0, resume: false});
  const [pauseOnLyricHover, setPauseOnLyricHover] = useState(false);
  const [readingNote, setReadingNote] = useState(false);
  const catchUp = useRef(false);
  const onLyricNoteOpenChange = (open: boolean) => {
    const state = notePlayback.current;
    const video = player.current;
    if (open) {
      if (state.open++ > 0) return;
      setReadingNote(true);
      state.resume = false;
      if (!pauseOnLyricHover || !video) return;
      try {
        if (video.getPlayerState() === 1) {
          state.resume = true;
          video.pauseVideo();
        }
      } catch { state.resume = false; }
      return;
    }
    if (state.open === 0 || --state.open > 0) return;
    setReadingNote(false);
    const shouldResume = state.resume;
    state.resume = false;
    if (shouldResume && video) {
      try { if (video.getPlayerState() === 2) video.playVideo(); } catch { /* player no longer ready */ }
    }
  };
  const changePauseOnLyricHover = (enabled: boolean) => {
    setPauseOnLyricHover(enabled);
    const state = notePlayback.current;
    const video = player.current;
    if (!enabled) {
      // Switching the option off cancels auto-pause and restores only playback we paused.
      const shouldResume = state.resume;
      state.resume = false;
      if (shouldResume && video) {
        try { if (video.getPlayerState() === 2) video.playVideo(); } catch { /* player no longer ready */ }
      }
    } else if (state.open > 0 && video) {
      // Turning it on with an explanation already open applies the same rule.
      try {
        if (video.getPlayerState() === 1) {
          state.resume = true;
          video.pauseVideo();
        }
      } catch { state.resume = false; }
    }
  };
  const [lyrics, setRows] = useState<LyricRow[]>(() => config.subtitleText ? alignLyrics(parseLrc(config.subtitleText['pt-br'], videoPost), parseLrc(config.subtitleText.en, videoPost)) : []); const [loadError, setLoadError] = useState('');
  const [playerError, setPlayerError] = useState(false); const [ready, setReady] = useState(false);
  const [time, setTime] = useState(0); const [duration, setDuration] = useState(0); const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(100); const [muted, setMuted] = useState(false);
  const [highlight, setHighlight] = useState<{top: number; height: number} | null>(null);
  const [articleExpanded, setExpanded] = useState(true); const [following, setFollowing] = useState(true);
  const preview = musicPost && !immersive && !viewer.mini;
  const expanded = immersive || viewer.mini || articleExpanded;
  const [browsing, setBrowsing] = useState(false);
  const resumeTimer = useRef(0);
  useEffect(() => {
    setBrowsing(false);
    return () => clearTimeout(resumeTimer.current);
  }, [immersive]);
  const [scrubbing, setScrubbing] = useState(false); const [scrubTime, setScrubTime] = useState(0);
  const [scriptMessage, setScriptMessage] = useState(false);
  const defaultOffsetMs = config.offsetMs ?? 0;
  const [offsetMs, setOffsetMs] = useState(defaultOffsetMs);
  useEffect(() => { setOffsetMs(defaultOffsetMs); }, [defaultOffsetMs, config.youtubeId]);

  useEffect(() => {
    const controller = new AbortController(); setRows([]); setLoadError('');
    if (config.lrc !== undefined) { setRows(parseLrc(config.lrc).map(cue => ({ start: cue.start, end: cue.end, pt: cue }))); return () => controller.abort(); }
    if (config.subtitleText) {
      const pt = parseLrc(config.subtitleText['pt-br'], videoPost); const en = parseLrc(config.subtitleText.en, videoPost);
      setRows(alignLyrics(pt, en));
      if (!pt.length || !en.length) setLoadError('lyricsLoadError');
      return () => controller.abort();
    }
    if (!config.subtitles) return () => controller.abort();
    const subtitles = config.subtitles;
    const read = async (path: string): Promise<Cue[]> => {
      const result = await fetch(`${base}${path}`, { signal: controller.signal });
      if (!result.ok) throw Error('subtitle unavailable');
      const cues = parseLrc(await result.text(), videoPost);
      if (!cues.length) throw Error('no timed lyrics');
      return cues;
    };
    Promise.allSettled([read(subtitles['pt-br']), read(subtitles.en)]).then(results => {
      if (controller.signal.aborted) return;
      const pt = results[0].status === 'fulfilled' ? results[0].value : [];
      const en = results[1].status === 'fulfilled' ? results[1].value : [];
      setRows(alignLyrics(pt, en));
      if (results.some(r => r.status === 'rejected') || !pt.length || !en.length) setLoadError('lyricsLoadError');
    });
    return () => controller.abort();
  }, [config.subtitles?.en, config.subtitles?.['pt-br'], config.subtitleText?.en, config.subtitleText?.['pt-br'], config.lrc, videoPost]);

  useEffect(() => {
    if (!loadVideo) return;
    let cancelled = false; let instance: Player | null = null; setPlayerError(false); setReady(false);
    youtubeApi().then(YT => {
      if (cancelled || !mount.current) return;
      const node = document.createElement('div'); mount.current.replaceChildren(node);
      instance = new YT.Player(node, {
        videoId: config.youtubeId, playerVars: { playsinline: 1, fs: 0, origin: window.location.origin },
        events: {
          onReady: () => { if (!cancelled) setReady(true); },
          onStateChange: (event: { data: number }) => {
            if (cancelled) return;
            setPlaying(event.data === 1);
            // An explicit play while a note is open overrides its pending auto-resume.
            if (event.data === 1 && notePlayback.current.open > 0) notePlayback.current.resume = false;
            if (!musicPost && event.data === 1 && !started.current) {
              started.current = true;
              if (document.fullscreenElement === videoShell.current) return;
              (videoPost ? videoShell : lyricsHeader).current?.scrollIntoView({
                behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                block: 'start'
              });
            }
          },
          onError: () => { if (!cancelled) setPlayerError(true); },
        },
      });
      player.current = instance;
    }).catch(() => { if (!cancelled) setPlayerError(true); });
    return () => { cancelled = true; instance?.destroy(); if (player.current === instance) player.current = null; };
  }, [config.youtubeId, videoPost, musicPost, loadVideo]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const p = player.current; if (!p || !ready) return;
      try { const current = p.getCurrentTime(); const length = p.getDuration(); if (Number.isFinite(current)) setTime(current); if (Number.isFinite(length)) { setDuration(length); if (length > 0) onDuration?.(length); } if (Date.now() >= volumeLockUntil.current) { const v = p.getVolume(); if (Number.isFinite(v)) setVolume(v); setMuted(p.isMuted()); } } catch { /* player is loading */ }
    }, 150);
    return () => window.clearInterval(timer);
  }, [ready, onDuration]);
  const shownTime = scrubbing ? scrubTime : time;
  const adjustedTime = lyricTime(shownTime, offsetMs);
  const showBreaks = immersive || viewer.mini;
  const rows = useMemo(() => showBreaks ? withInstrumentalBreaks(lyrics, offsetMs) : lyrics,
    [showBreaks, lyrics, offsetMs]);
  const current = useMemo(() => {
    // A synthetic break takes precedence over the preceding open-ended LRC line.
    const marker = showBreaks ? rows.findIndex(row => row.instrumental && adjustedTime >= row.start && adjustedTime < row.end) : -1;
    return marker >= 0 ? marker : selectedRow(rows, adjustedTime);
  }, [rows, adjustedTime, showBreaks]);
  const center = current >= 0 ? current : nearbyRow(rows, adjustedTime);
  const displayed = expanded ? rows.map((row, index) => ({row, index})) : rows.map((row, index) => ({row, index})).filter(({index}) => index >= center - 1 && index <= center + 1);
  const seek = (seconds: number) => { const p = player.current; if (!p || !ready) return; const next = Math.max(0, Math.min(duration || Number.MAX_SAFE_INTEGER, seconds)); p.seekTo(next, true); setTime(next); };
  const toggle = () => { const p = player.current; if (!p || !ready) return; if (notePlayback.current.open > 0) notePlayback.current.resume = false; if (p.getPlayerState() === 1) p.pauseVideo(); else p.playVideo(); };
  const seekRef = useRef(seek), toggleRef = useRef(toggle); seekRef.current = seek; toggleRef.current = toggle;
  useEffect(() => {
    if (preview) return;
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || target?.isContentEditable || ['INPUT','TEXTAREA','SELECT','BUTTON'].includes(target?.tagName || '')) return;
      const k = e.key.toLowerCase();
      if (![' ', 'arrowleft', 'arrowright', 'h', 'j', 'k', 'l'].includes(k)) return;
      e.preventDefault();
      if (k === ' ' || k === 'k') toggleRef.current();
      else { const p = player.current; if (!p) return; const delta = k === 'j' ? -10 : k === 'l' ? 10 : k === 'h' || k === 'arrowleft' ? -5 : 5; seekRef.current(p.getCurrentTime() + delta); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [preview]);
  const anchorLyrics = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const container = lyricsRef.current;
    if (!container || !immersive) {
      container?.style.removeProperty('--size');
      return;
    }
    // Start from the rendered size so another click can reverse an unfinished zoom.
    const from = Number(container.style.getPropertyValue('--size'));
    const to = viewer.scale / 100;
    if (!from || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      container.style.setProperty('--size', String(to));
      anchorLyrics.current?.();
      return;
    }
    const began = performance.now();
    let frame = 0;
    const zoom = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - began) / motionMs));
      container.style.setProperty('--size', String(from + (to - from) * ease(t)));
      // Correct reflow before paint, even if only earlier rows changed height.
      anchorLyrics.current?.();
      if (t < 1) frame = requestAnimationFrame(zoom);
    };
    frame = requestAnimationFrame(zoom);
    return () => cancelAnimationFrame(frame);
  }, [immersive, viewer.scale]);
  useLayoutEffect(() => {
    const container = lyricsRef.current;
    if (immersive && readingNote) {
      catchUp.current = true;
      return;
    }
    const resuming = catchUp.current;
    catchUp.current = false;
    if (!container || viewer.mini || preview || !expanded || (immersive ? browsing : !following)) return;
    const row = container.querySelector<HTMLElement>('[data-current="true"]') ??
      (immersive ? container.querySelector<HTMLElement>('.sync-row') : null);
    if (!row) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!immersive) {
      container.scrollTo({top: row.offsetTop - (container.clientHeight - row.clientHeight) / 2, behavior: reduced ? 'instant' : 'smooth'});
      return;
    }

    // Ease between cues, leaving time to read even in fast passages.
    const next = rows[current + 1];
    const gap = current >= 0 && next ? next.start - rows[current].start : Infinity;
    const durationMs = Math.min(motionMs, gap * 1000 * .7);
    let frame = 0;
    let target = NaN;
    let remaining = 0;
    const follow = () => {
      const height = container.clientHeight;
      const inset = Math.max(height * .1, height * .43 - row.clientHeight / 2);
      const top = Math.round(row.offsetTop - inset);

      // Reflow moves every preceding row. Keep the active cue anchored while
      // preserving any line change already in progress.
      if (Number.isFinite(target)) {
        target = top;
        container.scrollTop = target - remaining;
        return;
      }
      target = top;
      const start = container.scrollTop;
      const distance = top - start;
      // Jump directly on distant seeks instead of racing through intervening lyrics.
      if (reduced || durationMs <= 0 || (!resuming && Math.abs(distance) > height) || Math.abs(distance) < 1) {
        container.scrollTop = top;
        return;
      }
      remaining = distance;
      const began = performance.now();
      const step = (now: number) => {
        const t = Math.max(0, Math.min(1, (now - began) / durationMs));
        remaining = distance * (1 - ease(t));
        container.scrollTop = target - remaining;
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };
    follow();
    anchorLyrics.current = follow;
    const resize = new ResizeObserver(follow);
    resize.observe(container);
    resize.observe(row);
    return () => {
      cancelAnimationFrame(frame);
      anchorLyrics.current = null;
      resize.disconnect();
    };
  }, [current, rows, expanded, following, immersive, browsing, readingNote, viewer.language, viewer.mini, preview]);
  useLayoutEffect(() => {
    const container = lyricsRef.current;
    if (!container || immersive || viewer.mini || preview) return;
    const update = () => {
      const row = container.querySelector<HTMLElement>('[data-current="true"]');
      setHighlight(row ? { top: row.offsetTop, height: row.offsetHeight } : null);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    for (const row of container.querySelectorAll('.sync-row')) observer.observe(row);
    return () => observer.disconnect();
  }, [current, center, expanded, rows, immersive, viewer.mini, preview]);
  const returnButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const pane = lyricsRef.current;
    const button = returnButton.current;
    if (!immersive || !browsing || !pane || !button) return;
    const row = pane.querySelector<HTMLElement>('[data-current="true"]') ??
      pane.querySelector<HTMLElement>('.sync-row');
    if (!row) return;
    const update = () => {
      // Use layout coordinates so the swap animation cannot skew the final position.
      const height = pane.clientHeight;
      const top = row.offsetTop - pane.scrollTop;
      // Compare with the same reading position used by automatic following.
      const anchor = Math.max(height * .1, height * .43 - row.clientHeight / 2);
      const above = top < anchor;
      button.hidden = Math.abs(top - anchor) < Math.min(72, height * .14);
      button.dataset.direction = above ? 'up' : 'down';
      const stage = pane.parentElement!;
      const video = stage.querySelector<HTMLElement>('.player-layout');
      let x = pane.offsetLeft + pane.clientWidth / 2;
      if (video && getComputedStyle(stage).flexDirection === 'row') {
        const textLeft = pane.offsetLeft + row.offsetLeft;
        const textRight = textLeft + row.offsetWidth;
        x = video.offsetLeft < textLeft
          ? (video.offsetLeft + video.offsetWidth + textLeft) / 2
          : (textRight + video.offsetLeft) / 2;
      }
      button.style.left = x + 'px';
      button.style.top = (pane.offsetTop + (above ? 32 : height - 32)) + 'px';
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(pane);
    resize.observe(row);
    pane.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      resize.disconnect();
      pane.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [immersive, browsing, current, rows, viewer.reverse, viewer.theater, viewer.language]);
  const returnToCurrent = () => {
    const selection = window.getSelection();
    if (selection && lyricsRef.current?.contains(selection.anchorNode)) selection.removeAllRanges();
    clearTimeout(resumeTimer.current);
    catchUp.current = true;
    setBrowsing(false);
    lyricsRef.current?.focus({preventScroll:true});
  };
  const resumeLater = () => {
    clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => setBrowsing(false), 3500);
  };
  const stopFollowing = () => {
    if (!immersive) { if (expanded) setFollowing(false); return; }
    setBrowsing(true);
    resumeLater();
  };
  const draggingLyrics = useRef(false);
  // Keep the native selection (including its direction) as new lines enter the pane.
  useEffect(() => {
    const pane = lyricsRef.current;
    if (!pane || !immersive) return;
    let start: MouseEvent | null = null;
    let pointer: MouseEvent | null = null;
    let frame = 0, previous = 0, position = 0;
    const selectedRange = () => {
      const selection = window.getSelection();
      return selection && !selection.isCollapsed && pane.contains(selection.anchorNode)
        ? selection.getRangeAt(0) : null;
    };
    let hadSelection = false;
    const finish = () => {
      if (!start) return;
      start = pointer = null;
      cancelAnimationFrame(frame);
      frame = 0;
      delete pane.dataset.selecting;
      if (draggingLyrics.current && !selectedRange()) resumeLater();
    };
    const scroll = (now: number) => {
      frame = 0;
      if (!pointer || !selectedRange()) return;
      if (!pane.hasAttribute('data-selecting')) {
        pane.dataset.selecting = '';
        draggingLyrics.current = true;
        clearTimeout(resumeTimer.current);
        setBrowsing(true);
      }
      const box = pane.getBoundingClientRect();
      const edge = Math.min(80, box.height * .18);
      const y = pointer.clientY;
      const depth = Math.min(1, Math.max(box.top + edge - y, y - box.bottom + edge) / edge);
      if (depth <= 0) return;
      const elapsed = Math.min(40, now - previous);
      previous = now;
      // Integrate from our last target so native drag scrolling cannot compound the speed.
      const direction = y < box.top + edge ? -1 : 1;
      position = Math.min(pane.scrollHeight - pane.clientHeight,
        Math.max(0, position + direction * elapsed * .48 * depth ** 2));
      pane.scrollTop = position;

      const selection = window.getSelection();
      if (selection && pane.contains(selection.anchorNode)) {
        const x = Math.max(box.left + 1, Math.min(box.right - 1, pointer.clientX));
        const hitY = Math.max(box.top + 1, Math.min(box.bottom - 1, y));
        const caret = document.caretPositionFromPoint?.(x, hitY);
        const range = caret ? null : document.caretRangeFromPoint?.(x, hitY);
        const node = caret?.offsetNode ?? range?.startContainer;
        const offset = caret?.offset ?? range?.startOffset;
        if (node && offset !== undefined && pane.contains(node) &&
            (selection.focusNode !== node || selection.focusOffset !== offset)) {
          selection.extend(node, offset);
        }
      }
      frame = requestAnimationFrame(scroll);
    };
    const down = (event: MouseEvent) => {
      if (event.button === 0 && event.target instanceof Element && event.target.closest('.sync-en,.sync-pt')) start = event;
    };
    const move = (event: MouseEvent) => {
      if (!start) return;
      if (!(event.buttons & 1)) return finish();
      if (!pointer && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 4) return;
      pointer = event;
      schedule();
    };
    const schedule = () => {
      if (pointer && !frame) {
        position = pane.scrollTop;
        previous = performance.now();
        frame = requestAnimationFrame(scroll);
      }
    };
    const highlight = () => {
      const range = selectedRange();
      if (range) schedule();
      else if (hadSelection && !pointer) resumeLater();
      hadSelection = !!range;
      for (const row of pane.querySelectorAll('.sync-row')) {
        row.toggleAttribute('data-selected', !!range?.intersectsNode(row));
      }
    };
    pane.addEventListener('mousedown', down);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', finish);
    window.addEventListener('dragstart', finish, true);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', finish);
    document.addEventListener('selectionchange', highlight);
    return () => {
      cancelAnimationFrame(frame);
      delete pane.dataset.selecting;
      pane.removeEventListener('mousedown', down);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', finish);
      window.removeEventListener('dragstart', finish, true);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', finish);
      document.removeEventListener('selectionchange', highlight);
      pane.querySelectorAll('[data-selected]').forEach(row => row.removeAttribute('data-selected'));
    };
  }, [immersive]);
  const startLyricSelection = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return;
    draggingLyrics.current = false;
    const column = event.target.closest('.sync-en, .sync-pt');
    const lyrics = event.currentTarget;
    if (column && lyrics.contains(column)) {
      lyrics.dataset.selectionColumn = column.classList.contains('sync-en') ? 'en' : 'pt';
    } else {
      delete lyrics.dataset.selectionColumn;
    }
  };
  const copyLyrics = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const lyrics = event.currentTarget;
    const selection = window.getSelection();
    const column = lyrics.dataset.selectionColumn;
    if (!column || !selection || selection.isCollapsed || !lyrics.contains(selection.anchorNode)) return;

    const selected = selection.getRangeAt(0);
    const lines = [];
    for (const cell of lyrics.querySelectorAll(`.sync-${column}`)) {
      if (!selected.intersectsNode(cell)) continue;
      const line = document.createRange();
      line.selectNodeContents(cell);
      if (line.compareBoundaryPoints(Range.START_TO_START, selected) < 0) {
        line.setStart(selected.startContainer, selected.startOffset);
      }
      if (line.compareBoundaryPoints(Range.END_TO_END, selected) > 0) {
        line.setEnd(selected.endContainer, selected.endOffset);
      }
      const text = line.toString();
      if (text) lines.push(text);
    }
    event.clipboardData.setData('text/plain', lines.join('\n'));
    event.preventDefault();
  };
  const changeVolume = (value: number) => { const p = player.current; if (!p || !ready) return; volumeLockUntil.current = Date.now() + 1000; p.setVolume(value); if (value > 0 && p.isMuted()) p.unMute(); setVolume(value); setMuted(value === 0); };
  const toggleMute = () => { const p = player.current; if (!p || !ready) return; volumeLockUntil.current = Date.now() + 1000; if (p.isMuted() || p.getVolume() === 0) { if (p.getVolume() === 0) { p.setVolume(50); setVolume(50); } p.unMute(); setMuted(false); } else { p.mute(); setMuted(true); } };
  const [track, setTrack] = useState<'pt' | 'en' | 'off'>(ptLocale ? 'pt' : 'en');
  useEffect(() => { setTrack(ptLocale ? 'pt' : 'en'); }, [ptLocale]);
  const cue = track === 'off' ? undefined : rows[current]?.[track];
  const captionBox = useRef<HTMLDivElement>(null);
  const [pairs, setPairs] = useState<Map<number, [string, string]>>(new Map());
  useLayoutEffect(() => {
    const box = captionBox.current;
    if (!videoPost || !box || track === 'off') return;
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    // Pair adjacent cues only in the overlay. Seeking and transcript timing stay exact.
    let lastLayout = '';
    const layout = () => {
      const style = getComputedStyle(box);
      const width = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        - parseFloat(style.fontSize) * .7;
      const font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      if (lastLayout === width + font) return;
      lastLayout = width + font;
      ctx.font = font;
      const next = new Map<number, [string, string]>();
      for (let i = 0; i + 1 < rows.length; i++) {
        const a = rows[i][track], b = rows[i + 1][track];
        if (!a || !b || a.end !== b.start || b.end - a.start > 7) continue;
        if (/[.!?…]["'”’]?$/.test(a.text.trimEnd())) continue;
        if (a.text.startsWith('[') || b.text.startsWith('[')) continue;
        if (ctx.measureText(a.text).width > width || ctx.measureText(b.text).width > width) continue;
        const lines: [string, string] = [a.text, b.text];
        next.set(i, lines);
        next.set(i + 1, lines);
        i++;
      }
      setPairs(next);
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(box);
    return () => observer.disconnect();
  }, [rows, track, videoPost]);
  const caption = cue && adjustedTime >= cue.start && adjustedTime < cue.end
    ? pairs.get(current) ?? [cue.text] : null;
  const art = musicPost ? {'--art': `url("https://i.ytimg.com/vi/${encodeURIComponent(config.youtubeId)}/hqdefault.jpg")`} as React.CSSProperties : undefined;
  return <>
  <section ref={viewer.root} tabIndex={immersive ? -1 : undefined}
    role={immersive ? 'dialog' : undefined} aria-modal={immersive || undefined}
    className={immersive ? 'music-player immersive' : 'music-player'}
    data-view={musicPost ? (immersive ? 'immersive' : viewer.mini ? 'mini' : 'preview') : undefined}
    data-ready={ready && !playerError}
    data-theater={viewer.theater} data-browsing={browsing} data-reverse={!viewer.theater && viewer.reverse} data-idle={viewer.idle} data-language={viewer.language}
    style={art}
    aria-label={immersive ? viewer.label : t(videoPost ? 'subtitles' : 'lyricsPlayer')}>
    {musicPost && viewer.controls}
    {viewer.mini && <button type="button" className="mini-close" aria-label={ptLocale ? 'Fechar' : 'Close'}
      onClick={viewer.close}>×</button>}
    <div className="player-layout">
      <div ref={videoShell} className="youtube-shell"><div ref={mount} className="youtube-mount"/>
        <button ref={fullscreenButton} className="lyrics-fullscreen-button" type="button" onClick={toggleFullscreen} aria-label={fullscreenLabel} aria-pressed={fullscreen}>{fullscreen ? '⤡' : '⤢'} {fullscreenLabel}</button>
        {fullscreenError && <p className="fullscreen-error" role="status">{ptLocale ? 'Tela cheia indisponível neste navegador.' : 'Fullscreen is unavailable in this browser.'}</p>}
        {videoPost && <>
          <select className="video-track" aria-label={t('subtitles')}
            value={track} onChange={event => setTrack(event.target.value as typeof track)}>
            <option value="en">English</option>
            <option value="pt">Português</option>
            <option value="off">{ptLocale ? 'Sem legendas' : 'Off'}</option>
          </select>
          {track !== 'off' && <div ref={captionBox} className="video-caption" lang={track === 'en' ? 'en' : originalLanguage}>
            {caption && <span>{caption[0]}</span>}
            {caption?.[1] && <><br/><span>{caption[1]}</span></>}
          </div>}
        </>}
        {fullscreen && !videoPost && <div className="fullscreen-lyrics" aria-label={t(videoPost ? 'subtitles' : 'lyricsPlayer')}>
          {rows.slice(Math.max(0, center - 1), center + 2).map((row) => <div key={row.start} className={rows[current] === row ? 'fullscreen-lyric is-current' : 'fullscreen-lyric'}>
            {config.lrc === undefined && <span lang="en">{row.en?.text || ''}</span>}
            <span lang={config.lrc === undefined ? originalLanguage : undefined}>{row.pt?.text || ''}</span>
          </div>)}
          {loadError && <p role="status">{t(videoPost ? 'captionError' : loadError)}</p>}
        </div>}<noscript><a href={`https://www.youtube.com/watch?v=${config.youtubeId}`}>{t('watchOnYoutube')} ↗</a></noscript>{playerError && <p className="player-error">{t('videoError')} <a href={`https://www.youtube.com/watch?v=${config.youtubeId}`}>{t('watchOnYoutube')} ↗</a></p>}</div>
      {!videoPost && <div className="music-controls"><div className="control-top"><button className="play-control" onClick={toggle} disabled={!ready || playerError} aria-label={t(playing ? 'pauseAudio' : 'playAudio')}>{playing ? 'Ⅱ' : '▶'}</button><div><strong>{immersive ? title : t('videoPlayback')}</strong><p>{t('keyboardHelp')}</p></div></div><label className="sr-only" htmlFor="music-seek">{t('seek')}</label><input id="music-seek" className="music-seek" type="range" min={0} max={duration || 0} step="0.1" disabled={!ready || !duration} value={Math.min(shownTime, duration || 0)} onPointerDown={() => {setScrubTime(time);setScrubbing(true);}} onChange={e => { const value = Number(e.target.value); setScrubTime(value); if (!scrubbing) seek(value); }} onPointerUp={e => { seek(Number(e.currentTarget.value));setScrubbing(false); }} onPointerCancel={() => setScrubbing(false)}/><div className="player-times mono"><span>{formatTime(shownTime)}</span><span>{formatTime(duration)}</span></div><div className="volume-controls"><button type="button" className="volume-mute" onClick={toggleMute} disabled={!ready || playerError} aria-label={t(muted || volume === 0 ? 'unmute' : 'mute')} aria-pressed={muted || volume === 0}>{muted || volume === 0 ? '🔇' : '🔊'}</button><label htmlFor="music-volume">{t('volume')}</label><input id="music-volume" type="range" min={0} max={100} step={1} value={muted ? 0 : volume} disabled={!ready || playerError} onChange={e => changeVolume(Number(e.target.value))}/><span className="mono">{muted ? 0 : volume}%</span></div>
        <label className="pause-on-hover-toggle"><input type="checkbox" checked={pauseOnLyricHover} onChange={e => changePauseOnLyricHover(e.target.checked)}/>{t('pauseOnLyricHover')}</label>
        {!ready && !playerError && <p className="player-status">{t('loadingPlayer')}</p>}</div>}
    </div>
    <div ref={lyricsHeader} className="lyric-controls"><div className="lyric-column-headings"><span>{t('timestamp')}</span>{config.lrc !== undefined ? <><span></span><span>{config.lyricLabel || t(videoPost ? 'subtitles' : 'lyricsPlayer')}</span></> : <><span>🇨🇦 English</span>{originalLanguage === 'es-PR' ? <span className="mixed-lyrics-heading">🇵🇷/🇧🇷 Español/Portuguese</span> : <span>🇧🇷 Português</span>}</>}</div>{expanded && !following && <button onClick={() => setFollowing(true)}>{t(videoPost ? 'followCaption' : 'followLine')}</button>}</div>
    {loadError && <p className="notice" role="status">{t(videoPost ? 'captionError' : loadError)}</p>}
    <div ref={lyricsRef} className={`synced-lyrics ${expanded ? 'is-expanded' : 'is-compact'}`} onMouseDown={startLyricSelection} onMouseMove={e => {
      const selection = window.getSelection();
      if (e.buttons === 1 && selection && !selection.isCollapsed && e.currentTarget.contains(selection.anchorNode)) {
        draggingLyrics.current = true;
      }
    }} onCopy={copyLyrics} onWheel={stopFollowing} onTouchMove={stopFollowing} onKeyDown={e => {if (['PageUp','PageDown','Home','End'].includes(e.key)) stopFollowing();}} tabIndex={expanded ? 0 : undefined} aria-label={t(videoPost ? 'subtitles' : 'lyricsPlayer')}>
      <span aria-hidden="true" className="lyric-highlight" style={highlight ? { transform: `translateY(${highlight.top}px)`, height: highlight.height, opacity: 1 } : { opacity: 0 }}/>{displayed.map(({row, index}) => row.instrumental ?
        <button type="button" key={`break-${row.start}`} className={`sync-row lyric-break ${current === index ? 'is-current' : ''}`}
          data-current={current === index} aria-current={current === index ? 'time' : undefined}
          aria-label={`${ptLocale ? 'Ir para o instrumental' : 'Jump to instrumental'} · ${formatTime(videoTimeForLyric(row.start, offsetMs))}`}
          onClick={e => {
            if (e.detail && draggingLyrics.current) return;
            seek(videoTimeForLyric(row.start, offsetMs));
            setBrowsing(false);
            setFollowing(true);
          }}>
          <span aria-hidden="true">
            {[0, 1, 2].map(dot => <i key={dot} style={{opacity: current !== index || row.end - adjustedTime <= 3 - dot ? 1 : .6}}/>)}
          </span>
        </button> : <div role="button" tabIndex={0} onKeyDown={e => {if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {e.preventDefault(); e.stopPropagation(); seek(videoTimeForLyric(row.start, offsetMs));setBrowsing(false); setFollowing(true);}}} className={`sync-row ${current === index ? 'is-current' : ''}`} data-distance={immersive ? Math.min(3, Math.abs(index - center)) : undefined} data-current={current === index} key={`${row.start}-${index}`} onClick={e => {
        if (e.detail && draggingLyrics.current) return;
        seek(videoTimeForLyric(row.start, offsetMs));
        setBrowsing(false); setFollowing(true);
      }} aria-label={`${formatTime(videoTimeForLyric(row.start, offsetMs))} ${row.en?.text || ''} ${row.pt?.text || ''}`}><span className="sync-time mono">{formatTime(videoTimeForLyric(row.start, offsetMs))}</span><span className="sync-en" lang="en">{annotated(row.en?.text || '', row.en?.start ?? row.start, 'en')}</span><span className={originalLanguage === 'es-PR' ? 'sync-pt mixed-lyrics-text' : 'sync-pt'} lang={config.lrc === undefined ? originalLanguage : undefined}>{annotated(row.pt?.text || '', row.pt?.start ?? row.start, 'pt-br')}</span></div>)}
      {!rows.length && !loadError && <p className="player-status">{t(videoPost ? 'loadingCaptions' : config.lrc !== undefined ? 'chooseSyncedLyrics' : 'loadingLyrics')}</p>}
    </div>
    {immersive && browsing && <button ref={returnButton} className="return-to-lyric" type="button" hidden
      title={ptLocale ? 'Voltar ao verso atual' : 'Back to current lyric'}
      aria-label={ptLocale ? 'Voltar ao verso atual' : 'Back to current lyric'}
      onClick={returnToCurrent}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 20V4m-7 7 7-7 7 7"/>
      </svg>
    </button>}
    <div className="lyrics-sync" role="group" aria-label={t(videoPost ? 'videoSync' : 'syncPrompt')}>
      <span>{t(videoPost ? 'videoSync' : 'syncPrompt')}</span>
      <button type="button" onClick={() => setOffsetMs(value => value + 100)}>{t(videoPost ? 'videoEarly' : 'lyricsEarly')}</button>
      <button type="button" onClick={() => setOffsetMs(value => value - 100)}>{t(videoPost ? 'videoLate' : 'lyricsLate')}</button>
      <output className="mono" aria-label={t(videoPost ? 'videoOffset' : 'syncOffset')} aria-live="polite">{offsetMs > 0 ? '+' : ''}{offsetMs} ms</output>
      {offsetMs !== defaultOffsetMs && <button type="button" onClick={() => setOffsetMs(defaultOffsetMs)}>{t('syncReset')}</button>}
    </div>
    <div className="player-footer">
      <div className="player-caption">
        <p>{t('keyboardHelp')} <button type="button" className="inline-button" onClick={() => setScriptMessage(x => !x)} aria-expanded={scriptMessage}>{t('keyboardDetails')}</button></p>
        {scriptMessage && <p className="player-caption">{t('keyboardExplanation')}</p>}
      </div>
      {(!musicPost || !ready || playerError) && <button type="button" className="lyrics-view-toggle" onClick={() => { setExpanded(x => !x); setFollowing(true); }} aria-expanded={expanded}>
        {t(videoPost ? (expanded ? 'threeLines' : 'showTranscript') : (expanded ? 'compactLyrics' : 'expandLyrics'))}
      </button>}
    </div>
  </section>
  {viewer.mini && <div className="music-player" data-view="preview" style={art}>
    <div className="viewer-tools">{viewer.launcher}</div>
  </div>}
  </>;
}
