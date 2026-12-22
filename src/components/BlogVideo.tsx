import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { base } from '../data';
import { activeRow, alignLyrics, lyricTime } from '../lyrics';
import { parseLrc } from '../lrclib';
import type { Entry, Locale } from '../types';
import { youtubeApi, type Player } from '../youtube';

type Props = {
  config: NonNullable<Entry['player']>;
  locale: Locale;
  subtitleText?: Record<Locale, string>;
};

export default function BlogVideo({ config, locale, subtitleText }: Props) {
  const { t } = useTranslation();
  const mount = useRef<HTMLDivElement>(null);
  const [both, setBoth] = useState(false);
  const [error, setError] = useState(false);
  const [trackError, setTrackError] = useState(false);
  const [fallback, setFallback] = useState<Props['subtitleText']>();
  const [time, setTime] = useState(0);
  const { youtubeId, subtitles, offsetMs = 0 } = config;
  const tracks = subtitleText ?? fallback;
  const pt = tracks?.['pt-br'] ?? '';
  const en = tracks?.en ?? '';
  const rows = useMemo(() => alignLyrics(parseLrc(pt, true), parseLrc(en, true)), [pt, en]);

  useEffect(() => {
    if (subtitleText) return;
    const controller = new AbortController();
    const read = async (lang: Locale) => {
      const response = await fetch(base + subtitles[lang], { signal: controller.signal });
      if (!response.ok) throw Error('Subtitle unavailable');
      return response.text();
    };
    Promise.all([read('en'), read('pt-br')]).then(([en, pt]) => {
      if (!controller.signal.aborted) setFallback({ en, 'pt-br': pt });
    }).catch(() => { if (!controller.signal.aborted) setTrackError(true); });
    return () => controller.abort();
  }, [subtitleText, subtitles.en, subtitles['pt-br']]);

  useEffect(() => {
    let disposed = false;
    let started = false;
    let player: Player | undefined;
    let timer: number | undefined;
    const fail = () => { if (!disposed) setError(true); };
    youtubeApi().then(YT => {
      if (disposed || !mount.current) return;
      const node = document.createElement('div');
      mount.current.replaceChildren(node);
      player = new YT.Player(node, {
        videoId: youtubeId,
        playerVars: { playsinline: 1, origin: window.location.origin },
        events: {
          onError: fail,
          onStateChange: ({ data }: { data: number }) => {
            if (disposed || started || data !== 1) return;
            started = true;
            const figure = mount.current?.parentElement;
            if (figure && figure.getBoundingClientRect().bottom > window.innerHeight) {
              figure.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
            }
          },
          onReady: () => {
            if (disposed) return;
            timer = window.setInterval(() => {
              const seconds = player?.getCurrentTime();
              if (typeof seconds === 'number' && Number.isFinite(seconds)) setTime(seconds);
            }, 100);
          },
        },
      });
    }).catch(fail);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      player?.destroy();
    };
  }, [youtubeId]);

  const cue = rows[activeRow(rows, lyricTime(time, offsetMs))];
  const english = locale === 'en';
  const other = english ? 'Português' : 'English';
  return <figure className="blog-video">
    <div className="blog-frame" ref={mount}/>
    <figcaption>
      <div className="blog-captions">
        <span lang={locale}>{english ? cue?.en?.text : cue?.pt?.text}</span>
        {both && <span lang={english ? 'pt-br' : 'en'}>{english ? cue?.pt?.text : cue?.en?.text}</span>}
      </div>
      <button type="button" aria-pressed={both} onClick={() => setBoth(value => !value)}>
        {both ? '−' : '+'} {other}
      </button>
    </figcaption>
    {trackError && !tracks && <p role="status">{english ? 'Subtitles unavailable.' : 'Legendas indisponíveis.'}</p>}
    {error && <a href={'https://youtu.be/' + youtubeId}>{t('watchOnYoutube')} ↗</a>}
    <noscript><a href={'https://youtu.be/' + youtubeId}>{t('watchOnYoutube')} ↗</a></noscript>
  </figure>;
}
