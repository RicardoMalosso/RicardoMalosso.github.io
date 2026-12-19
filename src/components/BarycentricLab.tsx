import { useEffect, useRef, useState } from 'react';
import type { Locale } from '../types';
import '../styles/barycentric.css';

// Screen coordinates, with blue as the origin of the two edge vectors.
const size = 400;
const A = [-200, -400, -400, 0];
const [a,b,c,d] = A;
const det = a*d - b*c;
const adj = [d,-b,-c,a];
const inverse = adj.map(n => n / det);
const channels = ['R','G','B'];
const number = (n: number) => String(+n.toFixed(6)).replace('-', '−');

function weights(x: number, y: number) {
  const dx = x - size, dy = y - size;
  const r = (adj[0]*dx + adj[1]*dy) / det;
  const g = (adj[2]*dx + adj[3]*dy) / det;
  return [r, g, 1-r-g];
}

function byte(weight: number) {
  // Restore exact half-byte ties after floating-point subtraction.
  return Math.round(weight * 255 + 1e-10);
}

function paint(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size+1,size+1);
  for (let y=0; y<=size; y++) {
    for (let x=Math.ceil((size-y)/2); x<=(size+y)/2; x++) {
      const offset = 4*(y*(size+1)+x);
      const [r,g,b] = weights(x,y);
      image.data.set([byte(r),byte(g),byte(b),255],offset);
    }
  }
  ctx.putImageData(image,0,0);
}

export default function BarycentricLab({ locale }: { locale: Locale }) {
  const pt = locale === 'pt-br';
  const canvas = useRef<HTMLCanvasElement>(null);
  const [[x,y], setPoint] = useState([168,160]);
  const [locked, lock] = useState(false);
  useEffect(() => { paint(canvas.current!); }, []);
  const u = weights(x,y);
  const rgb = u.map(byte);
  const hex = '#' + rgb.map(n => n.toString(16).padStart(2,'0')).join('').toUpperCase();
  const dx = number(x-size), dy = number(y-size);
  const formulas = [
    '0 × ('+dx+') − 0.0025 × ('+dy+')',
    '−0.0025 × ('+dx+') + 0.00125 × ('+dy+')',
    '1 − '+number(u[0])+' − '+number(u[1])
  ];

  function sample(e: React.PointerEvent<HTMLCanvasElement>) {
    if (locked || (e.pointerType === 'touch' && e.type === 'pointermove' && !e.buttons)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = Math.round(size*(e.clientX-rect.left)/rect.width);
    const py = Math.round(size*(e.clientY-rect.top)/rect.height);
    if (py < 0 || py > size || Math.abs(2*px-size) > py+2) return;
    const edge = Math.ceil((size-py)/2);
    setPoint([Math.min(size-edge,Math.max(edge,px)),py]);
  }

  function keyboard(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { lock(false); return; }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); lock(!locked); return; }
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const py = Math.max(0,Math.min(size,y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)));
    const px = x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0);
    const edge = Math.ceil((size-py)/2);
    setPoint([Math.min(size-edge,Math.max(edge,px)),py]);
  }

  return <section id="barycentric" className="lyrics-experiment bary">
    <p className="eyebrow">{pt?'COMPUTAÇÃO GRÁFICA / ÁLGEBRA LINEAR':'GRAPHICS / LINEAR ALGEBRA'}</p>
    <h2>{pt?'interpolação baricêntrica':'barycentric interpolation'}</h2>
    <p>{pt?'Cada vértice contribui com uma cor. Mova o cursor, toque ou use as setas para ver a mistura. Clique para fixar.':'Each vertex contributes one colour. Hover, tap or use the arrow keys to explore the mix. Click to freeze.'}</p>
    <div className="bary-grid">
      <div className="bary-left">
        <div className="bary-plot">
          <span>R (200, 0)</span>
          <div className="bary-plane">
            <canvas width={401} height={401} ref={canvas} tabIndex={0}
              aria-label={pt?'Triângulo RGB. Use as setas para mover o ponto.':'RGB triangle. Use arrow keys to move the point.'}
              onPointerMove={sample} onPointerDown={sample} onKeyDown={keyboard}
              onClick={e => { const rect = e.currentTarget.getBoundingClientRect();
                const horizontal = Math.abs(2*(e.clientX-rect.left)/rect.width-1);
                if ((e.nativeEvent as PointerEvent).pointerType === 'mouse' && horizontal <= (e.clientY-rect.top)/rect.height + 0.005) lock(!locked); }}/>
            <i style={{left:x/4+'%',top:y/4+'%'}}/>
          </div>
          <div><span>G (0, 400)</span><span>B (400, 400)</span></div>
        </div>
        <div className="bary-compact">{channels.map((ch,i) =>
          <strong key={ch} className={'b'+ch.toLowerCase()}>{ch} {rgb[i]}</strong>
        )}</div>
        <div className="bary-read"><b style={{background:hex}}/>{hex}
          <strong>P ({x}, {y})</strong>
          <button onClick={()=>lock(!locked)}>{locked?(pt?'soltar':'resume'):(pt?'fixar':'freeze')}</button>
        </div>
      </div>
      <div className="bary-math">
        <h3>{pt?'matrizes fixas':'fixed matrices'}</h3>
        <div className="bary-matrices">
          {[A,adj,inverse].map((values,i)=><div key={i}>
            {['A','adj(A)','A⁻¹'][i]}
            <div>{values.map((v,j)=><span key={j} className={i===2?(j<2?'br':'bg'):''}>{number(v)}</span>)}</div>
          </div>)}
        </div>
        <div>A = [R − B, G − B]</div>
        <div>det(A) = (−200 × 0) − (−400 × −400) = {number(det)}</div>
        <div>A⁻¹ = adj(A) / det(A)</div>
        <h3>{pt?'pesos do pixel':'pixel weights'}</h3>
        <div>P − B = ({x} − 400, {y} − 400) = ({dx}, {dy})</div>
        <div>[u₁, u₂]ᵀ = A⁻¹ (P − B)</div>
        <p>{pt?'As duas linhas da inversa dão os pesos de R e G. O que falta para somar 1 é o peso de B.':'The two rows of the inverse give the red and green weights. Blue gets the remainder so all three add up to 1.'}</p>
      </div>
    </div>
    {channels.map((ch,i)=><div className={'bary-row b'+ch.toLowerCase()} key={ch}>
      <strong>{ch} {rgb[i]}</strong>
      <span>{pt?'arred':'round'}(255 × {number(u[i])})</span>
      <i/>
      <div><b>{['u₁','u₂','u₃'][i]}</b> = {formulas[i]} = <b>{number(u[i])}</b></div>
    </div>)}
    <details><summary>{pt?'Como se constrói a inversa?':'How do you build the inverse?'}</summary>
      <p>{pt?'Use B como origem. As colunas de A são os vetores de B até R e de B até G. Para A = [[a, b], [c, d]], o determinante é ad − bc. Troque a e d de posição e inverta os sinais de b e c para obter a adjunta. Divida cada elemento pelo determinante. Se ele for zero, os vértices estão alinhados e a inversa não existe.':'Use B as the origin. The columns of A point from B to R and from B to G. For A = [[a, b], [c, d]], the determinant is ad − bc. Swap a and d and negate b and c to get the adjugate. Divide every entry by the determinant. If it is zero, the vertices lie on one line and there is no inverse.'}</p>
    </details>
  </section>;
}
