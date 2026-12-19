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
  const [help, setHelp] = useState<number | null>(null);
  // The smallest possible weight step on this integer grid is 1/800.
  const fixed = u.map(value => Math.max(0,value).toFixed(5));
  const titles = pt
    ? ['A · vetores dos lados', 'adj(A) · matriz adjunta', 'A⁻¹ · matriz inversa', 'Quanto de vermelho?', 'Quanto de verde?', 'Quanto de azul?', 'De onde vem o determinante?']
    : ['A · edge vectors', 'adj(A) · adjugate', 'A⁻¹ · inverse', 'How much red?', 'How much green?', 'How much blue?', 'Where does the determinant come from?'];
  const whyDivide = pt
    ? 'Ao multiplicar A pela adjunta, obtemos −160000 na diagonal e zero nas outras posições. Dividir pelo determinante transforma os dois valores da diagonal em 1. Assim, a inversa desfaz a transformação de A.'
    : 'Multiply A by its adjugate and you get −160000 on the diagonal and zero elsewhere. Dividing by the determinant turns both diagonal entries into 1. That makes the inverse undo exactly what A did.';
  const explanations = pt ? [
    'Comece no vértice azul. Para chegar ao vermelho, ande 200 unidades para a esquerda e 400 para cima. Para chegar ao verde, ande 400 para a esquerda. As colunas de A representam esses dois deslocamentos.',
    'Troque os números da diagonal principal e inverta o sinal dos outros dois. A primeira linha fica [0, 400].',
    'Multiplique cada linha da inversa pelo deslocamento P − B e some os produtos de cada linha. A primeira dá o peso do vermelho e a segunda, o do verde. O azul completa a soma até 1.',
    'A base verde–azul fica em y = 400. A linha tracejada mede quanto falta para chegar até ela. Mova o ponto na horizontal e o vermelho permanece igual.',
    'No lado vermelho–azul, o verde vale zero. A linha tracejada mede a distância até esse lado em ângulo reto. Ela cresce à medida que você se aproxima do vértice verde pela perpendicular.',
    'No lado vermelho–verde, o azul vale zero. A linha tracejada mede a distância perpendicular até esse lado. No vértice azul, ela atinge o comprimento máximo.',
    'Para uma matriz [[a, b], [c, d]], calcule ad − bc. O módulo é o dobro da área do triângulo. Trocar a ordem das colunas inverte o sinal.'
  ] : [
    'Start at blue. To reach red, go 200 units left and 400 up. To reach green, go 400 units left. The columns of A describe these two moves.',
    'Swap the two entries on the main diagonal and flip the signs of the other two. The first row becomes [0, 400].',
    'Multiply each entry in a row by the matching coordinate of P − B and add the products. The first row gives the red weight and the second gives green. Blue gets whatever is left to reach 1.',
    'The green–blue edge lies at y = 400. The dashed line measures how far down it is from the pixel. Move sideways and red stays constant.',
    'Green is zero along the red–blue edge. The dashed line meets that edge at a right angle. Follow the perpendicular toward the green corner and the line gets longer.',
    'Blue is zero along the red–green edge. The dashed line measures the perpendicular distance to that edge. It reaches its full length at the blue corner.',
    'For a matrix [[a, b], [c, d]], calculate ad − bc. The magnitude is twice the triangle’s area. Swapping the columns reverses the sign.'
  ];
  // Project P onto each opposite edge using its inward normal.
  const corners = [[200,0],[0,400],[400,400]];
  const selected = help !== null && help >= 3 && help <= 5 ? help-3 : null;
  function geometry(k: number) {
    const [cx,cy] = corners[k];
    const [nx,ny,offset] = [[0,-1,400],[-2,1,400],[2,1,-400]][k];
    const numerator = nx*x + ny*y + offset;
    const max = nx*cx + ny*cy + offset;
    const norm2 = nx*nx + ny*ny;
    const scale = numerator/norm2;
    const formula = [`400 − ${y}`, `400 − 2 × ${x} + ${y}`, `2 × ${x} + ${y} − 400`][k];
    return { footX:x-scale*nx, footY:y-scale*ny, numerator, max,
      distance:numerator/Math.sqrt(norm2), height:max/Math.sqrt(norm2),
      corner:Math.hypot(x-cx,y-cy), formula };
  }
  const g = selected === null ? null : geometry(selected);
  function question(i: number) {
    return <button type="button" className="bary-question" data-tone={channels[i-3]} aria-label={titles[i]}
      aria-pressed={help === i} aria-controls="bary-explanation"
      onClick={() => setHelp(help === i ? null : i)}>?</button>;
  }
  const explanation = help !== null && <>
    <strong>{titles[help]}</strong>
    <p>{explanations[help]}</p>
    {g && selected !== null && <>
      <p>{pt?'Divida a distância até o lado oposto pela altura total a partir desse vértice.':'Divide the distance to the opposite edge by the full height from this corner.'}</p>
      <code>{pt?'Distância':'Distance'} = {selected===0 ? g.formula : '('+g.formula+') / √5'} ≈ {g.distance.toFixed(2)}</code>
      <code>{pt?'Altura':'Height'} = {selected===0 ? '400' : '800 / √5 ≈ '+g.height.toFixed(2)}</code>
      <code>{pt?'Peso':'Weight'} = {g.numerator} / {g.max} = {fixed[selected]}</code>
      <code>{channels[selected]} = {pt?'arred':'round'}(255 × {fixed[selected]}) = {rgb[selected]}</code>
      {selected !== 0 && <p>{pt?'O lado inclinado avança 1 unidade na horizontal para cada 2 na vertical. A perpendicular tem direção de comprimento √(2² + 1²) = √5. Dividimos por esse comprimento para medir a distância. O fator √5 se cancela na razão.':'The sloping edge runs 1 unit across for every 2 down. A perpendicular step goes 2 across and 1 vertically, so its length is √(2² + 1²) = √5. Dividing by this length converts the formula to distance. Both distances include the same factor, so it cancels.'}</p>}
      <p>{pt?'Para comparar, a distância direta até o vértice é':'For comparison, the straight-line distance to the corner is'} √(({x} − {corners[selected][0]})² + ({y} − {corners[selected][1]})²) ≈ {g.corner.toFixed(2)}. {pt?'Ela não entra no cálculo da cor.':'It does not determine the colour.'}</p>
    </>}
    {(help===1 || help===2 || help===6) && <>
      <code>det(A) = (−200 × 0) − (−400 × −400) = {number(det)}</code>
      <p>{whyDivide}</p>
      <code>[0, 400] / {number(det)} = [0, −0.0025]</code>
    </>}
  </>;
  const dx = number(x-size), dy = number(y-size);
  const formulas = [
    '0 × ('+dx+') − 0.0025 × ('+dy+')',
    '−0.0025 × ('+dx+') + 0.00125 × ('+dy+')',
    '1 − '+fixed[0]+' − '+fixed[1]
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

  return <section id="barycentric" className="lyrics-experiment bary" onKeyDown={e => { if (e.key === 'Escape') setHelp(null); }}>
    <p className="eyebrow">{pt?'COMPUTAÇÃO GRÁFICA / ÁLGEBRA LINEAR':'GRAPHICS / LINEAR ALGEBRA'}</p>
    <h2>{pt?'interpolação baricêntrica':'barycentric interpolation'}</h2>
    <p>{pt?'Cada vértice contribui com uma cor. Mova o cursor, toque ou use as setas para ver a mistura. Clique para fixar.':'Each vertex contributes one colour. Hover, tap or use the arrow keys to explore the mix. Click to freeze.'}</p>
    <div className="bary-grid">
      <div className="bary-left">
        <div className="bary-plot">
          <span>R (200, 0) {question(3)}</span>
          <div className="bary-plane">
            <canvas width={401} height={401} ref={canvas} tabIndex={0}
              aria-label={pt?'Triângulo RGB. Use as setas para mover o ponto.':'RGB triangle. Use arrow keys to move the point.'}
              onPointerMove={sample} onPointerDown={sample} onKeyDown={keyboard}
              onClick={e => { const rect = e.currentTarget.getBoundingClientRect();
                const horizontal = Math.abs(2*(e.clientX-rect.left)/rect.width-1);
                if ((e.nativeEvent as PointerEvent).pointerType === 'mouse' && horizontal <= (e.clientY-rect.top)/rect.height + 0.005) lock(!locked); }}/>
            {g && <svg key={selected} className="bary-distance" viewBox="0 0 400 400" aria-hidden="true">
              <line x1={x} y1={y} x2={g.footX} y2={g.footY} stroke="white" strokeWidth="2.5" strokeDasharray="6 4"/>
              <circle cx={g.footX} cy={g.footY} r="4" fill="white"/>
            </svg>}
            <i style={{left:x/4+'%',top:y/4+'%'}}/>
          </div>
          <div><span>G (0, 400) {question(4)}</span><span>B (400, 400) {question(5)}</span></div>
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
            {['A','adj(A)','A⁻¹'][i]} {question(i)}
            <div>{values.map((v,j)=><span key={j} className={i===2?(j<2?'br':'bg'):''}>{number(v)}</span>)}</div>
          </div>)}
        </div>
        <div>A = [R − B, G − B]</div>
        <div>det(A) = (−200 × 0) − (−400 × −400) = {number(det)} {question(6)}</div>
        <div>A⁻¹ = adj(A) / det(A)</div>
        <h3>{pt?'pesos do pixel':'pixel weights'}</h3>
        <div>P − B = ({x} − 400, {y} − 400) = ({dx}, {dy})</div>
        <div>[u₁, u₂]ᵀ = A⁻¹ (P − B)</div>
        <div id="bary-explanation" data-tone={selected === null ? undefined : channels[selected]}>
          <div className="bary-help" key={help ?? 'overview'} tabIndex={0} role="region"
            aria-label={help === null ? (pt?'Visão geral':'Overview') : titles[help]}>
            {explanation ?? <>
              <strong>{pt?'Como a posição vira cor?':'How does position become colour?'}</strong>
              <p>{pt?'As duas linhas da inversa dão os pesos de R e G. O que falta para somar 1 é o peso de B.':'The two rows of the inverse give the red and green weights. Blue gets the remainder so all three add up to 1.'}</p>
              <p>{pt?'Selecione um ? nos vértices, nas matrizes ou no determinante para explorar cada cálculo.':'Select a ? beside a corner, matrix or determinant to explore the calculation.'}</p>
            </>}
          </div>
        </div>
      </div>
    </div>
    {channels.map((ch,i)=><div className={'bary-row b'+ch.toLowerCase()} key={ch}>
      <strong>{ch} {rgb[i]}</strong>
      <span>{pt?'arred':'round'}(255 × {fixed[i]})</span>
      <i/>
      <div><b>{['u₁','u₂','u₃'][i]}</b> = {formulas[i]} = <b>{fixed[i]}</b></div>
    </div>)}
    <details><summary>{pt?'Como se constrói a inversa?':'How do you build the inverse?'}</summary>
      <p>{pt?'Use B como origem. As colunas de A são os vetores de B até R e de B até G. Para A = [[a, b], [c, d]], o determinante é ad − bc. Troque a e d de posição e inverta os sinais de b e c para obter a adjunta. Divida cada elemento pelo determinante. Se ele for zero, os vértices estão alinhados e a inversa não existe.':'Use B as the origin. The columns of A point from B to R and from B to G. For A = [[a, b], [c, d]], the determinant is ad − bc. Swap a and d and negate b and c to get the adjugate. Divide every entry by the determinant. If it is zero, the vertices lie on one line and there is no inverse.'}</p>
    </details>
  </section>;
}
