import { useEffect, useRef, useState } from 'react';
import type { Locale } from '../types';
import '../styles/barycentric.css';

// Screen coordinates, with blue as the origin of the two edge vectors.
const size = 400;
const margin = 24;
const extent = size + 2*margin;
const clamp = (v: number) => Math.max(-margin, Math.min(size+margin,v));
const A = [-200, -400, -400, 0];
const [a,b,c,d] = A;
const det = a*d - b*c;
const adj = [d,-b,-c,a];
const inverse = adj.map(n => n / det);
const channels = ['R','G','B'];
const number = (n: number) => String(+n.toFixed(6)).replace('-', '−');

function weights(x: number, y: number) {
  const dx = x - size, dy = y - size;
  const r = inverse[0]*dx + inverse[1]*dy;
  const g = inverse[2]*dx + inverse[3]*dy;
  // Remove floating point noise at edges. Grid steps are at least 1/800.
  return [r, g, 1-r-g].map(w => Math.abs(w)<1e-10 ? 0 : w);
}

function covers(values: number[]) {
  return values.every(w => w >= 0);
}

function byte(weight: number) {
  // Restore exact half-byte ties after floating-point subtraction.
  return Math.round(weight * 255 + 1e-10);
}

function paint(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(extent+1,extent+1);
  for (let y=-margin; y<=size+margin; y++) {
    for (let x=-margin; x<=size+margin; x++) {
      const values = weights(x,y);
      if (!covers(values)) continue;
      const offset = 4*((y+margin)*(extent+1)+x+margin);
      const [r,g,b] = values;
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
  const inside = covers(u);
  const onEdge = inside && u.includes(0);
  const rejected = u.map((_,i) => i).filter(i => u[i]<0);
  const rgb = inside ? u.map(byte) : [];
  const hex = '#' + rgb.map(n => n.toString(16).padStart(2,'0')).join('').toUpperCase();
  const [help, setHelp] = useState<number | null>(null);
  // The smallest possible weight step on this integer grid is 1/800.
  const fixed = u.map(value => value.toFixed(5));
  const dx = number(x-size), dy = number(y-size);
  const weightNames = pt ? ['Peso vermelho','Peso verde','Peso azul'] : ['Red weight','Green weight','Blue weight'];
  const titles = pt
    ? ['A · dos pesos à posição', 'adj(A) · como separar os pesos', 'Por que inverter a matriz?', 'Quanto de vermelho?', 'Quanto de verde?', 'Quanto de azul?', 'De onde vem o determinante?']
    : ['A · from weights to position', 'adj(A) · separating the weights', 'Why do we need the inverse?', 'How much red?', 'How much green?', 'How much blue?', 'Where does the determinant come from?'];
  const whyDivide = pt
    ? 'Ao multiplicar A pela adjunta, obtemos −160000 na diagonal e zero nas outras posições. Dividir pelo determinante transforma os dois valores da diagonal em 1. Assim, a inversa desfaz a transformação de A.'
    : 'Multiply A by its adjugate and you get −160000 on the diagonal and zero elsewhere. Dividing by the determinant turns both diagonal entries into 1. That makes the inverse undo exactly what A did.';
  const explanations = pt ? [
    'Parta do canto azul. A primeira coluna indica o caminho até o vermelho e a segunda, até o verde. Se você conhece os pesos, multiplique cada coluna pelo seu peso e some os deslocamentos. Veja como voltamos ao pixel selecionado.',
    'O movimento horizontal mistura as contribuições de vermelho e verde. A adjunta separa essas contribuições, mas os pesos ainda estão multiplicados pelo determinante. Para montar a adjunta, troque os dois números da diagonal principal e inverta os sinais dos outros dois.',
    'O cursor fornece a posição. Queremos saber quanto de cada cor usar. A inversa desfaz a operação de A. A primeira linha recupera o peso vermelho e a segunda, o verde. O azul completa a soma até 1. Calculamos a inversa uma vez e a reutilizamos em todos os pixels.',
    'A base verde–azul fica em y = 400. A linha tracejada mede quanto falta para chegar até ela. Mova o ponto na horizontal e o vermelho permanece igual.',
    'No lado vermelho–azul, o verde vale zero. A linha tracejada mede a distância até esse lado em ângulo reto. Ela cresce à medida que você se aproxima do vértice verde pela perpendicular.',
    'No lado vermelho–verde, o azul vale zero. A linha tracejada mede a distância perpendicular até esse lado. No vértice azul, ela atinge o comprimento máximo.',
    'Imagine o triângulo com base e altura iguais a 1. O determinante seria −1. Ampliar cada direção 400 vezes multiplica o determinante por 400 duas vezes. Trocar a ordem das colunas daria +160000.'
  ] : [
    'Start at the blue corner. The first column is the trip to red and the second is the trip to green. If you know the weights, take that fraction of each trip and add the two movements. Watch how this takes you back to the selected pixel.',
    'Horizontal movement mixes contributions from red and green. The adjugate separates them, but each weight is still multiplied by the determinant. To build it, swap the two entries on the main diagonal and reverse the signs of the other two.',
    'The cursor gives us a position. We need the mix of colours that produced it. The inverse reverses the calculation made by A. Its first row recovers the red weight and its second recovers green. Blue fills the remainder up to 1. We calculate the inverse once and reuse it for every pixel.',
    'The green–blue edge lies at y = 400. The dashed line measures how far down it is from the pixel. Move sideways and red stays constant.',
    'Green is zero along the red–blue edge. The dashed line meets that edge at a right angle. Follow the perpendicular toward the green corner and the line gets longer.',
    'Blue is zero along the red–green edge. The dashed line measures the perpendicular distance to that edge. It reaches its full length at the blue corner.',
    'Imagine shrinking this triangle to a base and height of 1. Its determinant would be −1. Making each direction 400 times larger multiplies the determinant by 400 twice. Swapping the two columns would give +160000 instead.'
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
  const distances = channels.map((_,i) => geometry(i));
  const guide = selected ?? rejected[0];
  const g = guide === undefined ? null : distances[guide];
  const verdict = !inside ? (pt?'Fora · ignorar':'Outside · skip') : onEdge ? (pt?'Borda · desenhar':'Edge · draw') : (pt?'Dentro · desenhar':'Inside · draw');
  const reason = rejected.map(i => channels[i]+' '+fixed[i]+' < 0').join(' · ');
  const signed = (v: string) => v.startsWith('-') ? '('+v+')' : v;
  const percent = fixed.map(value => (Number(value)*100).toFixed(3) + '%');
  const colours = pt ? ['Vermelho','Verde','Azul'] : ['Red','Green','Blue'];
  const edges = pt ? ['verde–azul','vermelho–azul','vermelho–verde'] : ['green–blue','red–blue','red–green'];
  const pixels = (n: number) => n.toFixed(2);

  function question(i: number) {
    return <button type="button" className="bary-question" data-tone={channels[i-3]} aria-label={titles[i]}
      aria-pressed={help === i} aria-controls="bary-explanation"
      onClick={() => setHelp(help === i ? null : i)}>?</button>;
  }
  const formulas = [
    '0 × ('+dx+') − 0.0025 × ('+dy+')',
    '−0.0025 × ('+dx+') + 0.00125 × ('+dy+')',
    '1 − '+signed(fixed[0])+' − '+signed(fixed[1])
  ];

  const explanation = help !== null && <>
    <strong>{titles[help]}</strong>
    <p>{explanations[help]}</p>
    {g && selected !== null && <>
      <p>{pt?'Divida a distância até o lado oposto pela altura total a partir desse vértice.':'Divide the distance to the opposite edge by the full height from this corner.'}</p>
      <code>{pt?'Distância orientada':'Signed distance'} = {selected===0 ? g.formula : '('+g.formula+') / √5'} ≈ {g.distance.toFixed(2)}</code>
      <code>{pt?'Altura':'Height'} = {selected===0 ? '400' : '800 / √5 ≈ '+g.height.toFixed(2)}</code>
      <code>{pt?'Peso':'Weight'} = {g.numerator} / {g.max} = {fixed[selected]} = {percent[selected]}</code>
      {inside ? <code>{channels[selected]} = {pt?'arred':'round'}(255 × {fixed[selected]}) = {rgb[selected]}</code> : <code>{reason} → {verdict}</code>}
      {selected !== 0 && <p>{pt?'O lado inclinado avança 1 unidade na horizontal para cada 2 na vertical. A perpendicular tem direção de comprimento √(2² + 1²) = √5. Dividimos por esse comprimento para medir a distância. O fator √5 se cancela na razão.':'The sloping edge runs 1 unit across for every 2 down. A perpendicular step goes 2 across and 1 vertically, so its length is √(2² + 1²) = √5. Dividing by this length converts the formula to distance. Both distances include the same factor, so it cancels.'}</p>}
      <p>{pt?'Para comparar, a distância direta até o vértice é':'For comparison, the straight-line distance to the corner is'} √(({x} − {corners[selected][0]})² + ({y} − {corners[selected][1]})²) ≈ {g.corner.toFixed(2)}. {pt?'Ela não entra no cálculo da cor.':'It does not determine the colour.'}</p>
    </>}
    {help===0 && <>
      <code>x = 400 − 200 × {fixed[0]} − 400 × {fixed[1]} = {x}</code>
      <code>y = 400 − 400 × {fixed[0]} + 0 × {fixed[1]} = {y}</code>
    </>}
    {help===1 && <>
      <code>adj(A) × ({dx}, {dy}) → ({number(adj[0]*(x-size)+adj[1]*(y-size))}, {number(adj[2]*(x-size)+adj[3]*(y-size))})</code>
      <code>÷ {number(det)} → ({fixed[0]}, {fixed[1]})</code>
    </>}
    {help===2 && <>
      <p>{pt?'Por exemplo, 50% de vermelho, 25% de verde e 25% de azul levam ao pixel (200, 200). A inversa recupera essa mistura a partir da posição.':'For example, 50% red, 25% green and 25% blue lead to pixel (200, 200). The inverse recovers that mix from the position.'}</p>
      <code>{weightNames[0]} = {formulas[0]} = {fixed[0]}</code>
      <code>{weightNames[1]} = {formulas[1]} = {fixed[1]}</code>
      <code>{weightNames[2]} = {formulas[2]} = {fixed[2]}</code>
    </>}
    {(help===1 || help===6) && <>
      <code>−1 × 400 × 400 = {number(det)}</code>
      <code>det(A) = (−200 × 0) − (−400 × −400) = {number(det)}</code>
      <p>{whyDivide}</p>
      <code>[0, 400] / {number(det)} = [0, −0.0025]</code>
    </>}
  </>;
  function sample(e: React.PointerEvent<HTMLCanvasElement>) {
    if (locked || (e.pointerType === 'touch' && e.type === 'pointermove' && !e.buttons)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = Math.round((extent+1)*(e.clientX-rect.left)/rect.width - margin - 0.5);
    const py = Math.round((extent+1)*(e.clientY-rect.top)/rect.height - margin - 0.5);
    setPoint([clamp(px),clamp(py)]);
  }

  function keyboard(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { lock(false); return; }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); lock(!locked); return; }
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const py = clamp(y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0));
    const px = x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0);
    setPoint([clamp(px),py]);
  }

  return <section id="barycentric" className="lyrics-experiment bary" onKeyDown={e => { if (e.key === 'Escape') setHelp(null); }}>
    <p className="eyebrow">{pt?'COMPUTAÇÃO GRÁFICA / ÁLGEBRA LINEAR':'GRAPHICS / LINEAR ALGEBRA'}</p>
    <h2>{pt?'interpolação baricêntrica':'barycentric interpolation'}</h2>
    <p>{pt?'Mova o cursor, toque ou use as setas para atravessar uma borda e ver quais pixels são desenhados. Clique para fixar.':'Hover, tap or use the arrow keys to cross an edge and see which pixels get drawn. Click to freeze.'}</p>
    <div className="bary-grid">
      <div className="bary-left">
        <div className="bary-plot">
          <span>R (200, 0) {question(3)}</span>
          <div className="bary-plane">
            <canvas width={extent+1} height={extent+1} ref={canvas} tabIndex={0}
              aria-label={pt?'Triângulo RGB. Use as setas para mover o ponto.':'RGB triangle. Use arrow keys to move the point.'}
              onPointerMove={sample} onPointerDown={sample} onKeyDown={keyboard}
              onClick={e => { if ((e.nativeEvent as PointerEvent).pointerType === 'mouse') lock(!locked); }}/>
            <svg className="bary-distance" viewBox={`-${margin+.5} -${margin+.5} ${extent+1} ${extent+1}`} aria-hidden="true">
              {rejected.map(i => {
                const [ax,ay] = corners[(i+1)%3], [bx,by] = corners[(i+2)%3];
                return <line key={i} x1={ax} y1={ay} x2={bx} y2={by} stroke="var(--accent)" strokeWidth="4"/>;
              })}
              {g && <g key={guide}>
                <line x1={x} y1={y} x2={g.footX} y2={g.footY} stroke="white" strokeWidth="2.5" strokeDasharray="6 4"/>
                <circle cx={g.footX} cy={g.footY} r="4" fill="white"/>
              </g>}
            </svg>
            <i className={inside?'':'bary-outside'} style={{left:(x+margin+.5)*100/(extent+1)+'%',top:(y+margin+.5)*100/(extent+1)+'%'}}/>
          </div>
          <div><span>G (0, 400) {question(4)}</span><span>B (400, 400) {question(5)}</span></div>
        </div>
        <div className="bary-read"><b style={{background:inside?hex:'transparent'}}/><span>{inside?hex:'—'}</span>
          <strong>Pixel (<span>{x}</span>, <span>{y}</span>)</strong>
          <button onClick={()=>lock(!locked)}>{locked?(pt?'soltar':'resume'):(pt?'fixar':'freeze')}</button>
        </div>
        <div className="bary-verdict" data-skip={!inside}>
          <strong>{verdict}</strong>
          <span>{inside ? (pt?'Todos os pesos ≥ 0':'All weights ≥ 0') : reason}</span>
        </div>
        <div className="bary-mix">
          {distances.map(({distance,height},i) =>
            <div className={'bary-meter b'+channels[i].toLowerCase()} key={channels[i]}>
              <div><strong>{colours[i]}</strong><b>{percent[i]}</b><span>{inside ? rgb[i]+' / 255' : '—'}</span></div>
              <div className="bary-track"><i style={{width:inside ? percent[i] : '0%'}}/></div>
              <small><span>{pixels(Math.abs(distance))}</span><span>{pt?'px do lado':'px from the'} {edges[i]}{pt?'':' edge'} · {pt?'altura':'height'} {pixels(height)} px</span></small>
            </div>)}
        </div>
      </div>
      <div className="bary-math">
        <h3>{pt?'matrizes fixas':'fixed matrices'}</h3>
        <div className="bary-matrices">
          {[A,adj,inverse].map((values,i)=><div key={i}>
            {['A','adj(A)','A⁻¹'][i]} {question(i)}
            <small>{(pt ? ['pesos → posição','separa os pesos','posição → pesos'] : ['weights → position','separate weights','position → weights'])[i]}</small>
            <div>{values.map((v,j)=><span key={j} className={i===2?(j<2?'br':'bg'):''}>{number(v)}</span>)}</div>
          </div>)}
        </div>
        <div>det(A) = (−200 × 0) − (−400 × −400) = {number(det)} {question(6)}</div>
        <p>{pt?'Base × altura = 400 × 400 = 160000 px². Isso equivale ao dobro da área do triângulo. A ordem das colunas dá o sinal negativo.':'Base × height = 400 × 400 = 160000 px², twice the triangle’s area. The column order gives the negative sign.'}</p>
        <div>A⁻¹ = adj(A) / det(A)</div>
        <h3>{pt?'pesos do pixel':'pixel weights'}</h3>
        <p>{pt?'A partir do canto azul':'From the blue corner'} · {Math.abs(size-x)} {x<=size?(pt?'px à esquerda':'px left'):(pt?'px à direita':'px right')} · {Math.abs(size-y)} {y<=size?(pt?'px acima':'px up'):(pt?'px abaixo':'px down')}</p>
        <div className="bary-offset">
          <span>Δx = {x} − 400 = <b>{dx} px</b></span>
          <span>Δy = {y} − 400 = <b>{dy} px</b></span>
        </div>
        <div className="bary-weights">{channels.map((ch,i) =>
          <div key={ch} className={'b'+ch.toLowerCase()} data-negative={u[i]<0}>
            <strong>{colours[i]}</strong><span>{fixed[i]}</span><b>{percent[i]}</b>
          </div>)}</div>
        <p>{pt?'A inversa calcula vermelho e verde. O azul completa 100%.':'The inverse gives red and green. Blue brings the total to 100%.'}</p>
        <div className="bary-remainder">{colours[2]} = 100% − {signed(percent[0])} − {signed(percent[1])} = <b>{percent[2]}</b></div>
        <div id="bary-explanation" data-tone={selected === null ? undefined : channels[selected]}>
          <div className="bary-help" key={help ?? 'overview'} tabIndex={0} role="region"
            aria-label={help === null ? (pt?'Visão geral':'Overview') : titles[help]}>
            {explanation || <>
              <strong>{pt?'Este pixel será desenhado?':'Will this pixel be drawn?'}</strong>
              <p>{pt?'Cada peso vale zero no lado oposto ao vértice daquela cor. Ao cruzar esse lado, o peso fica negativo. Basta um peso negativo para o triângulo deixar o pixel intacto.':'Each weight is zero on the edge opposite its corner. Cross that edge and the weight turns negative. One negative weight is enough for the triangle to leave the pixel untouched.'}</p>
              <code>{fixed.map((v,i)=>channels[i]+' '+v+(u[i]<0?' < 0':' ≥ 0')).join(' · ')}</code>
              <p>{inside ? (onEdge ? (pt?'Zero conta. Esta demonstração inclui os pixels da borda.':'Zero counts. This demo includes pixels on the edge.') : (pt?'Os três pesos são positivos. O pixel recebe a cor da mistura.':'All three weights are positive. The pixel gets the mixed colour.')) :
                (pt?'Você passou do lado ':'You crossed the ')+rejected.map(i=>edges[i]).join(' / ')+(pt?'. Nenhum valor RGB é gravado.': ' edge. No RGB value is written.')}</p>
            </>}
          </div>
        </div>
      </div>
    </div>
    {channels.map((ch,i)=><div className={'bary-row b'+ch.toLowerCase()} key={ch}>
      <strong>{ch} {inside?rgb[i]:'—'}</strong>
      <span>{inside ? (pt?'arred':'round')+'(255 × '+fixed[i]+')' : (pt?'sem cor':'no colour')}</span>
      <i/>
      <div><b>{weightNames[i]}</b> = {formulas[i]} = <b>{fixed[i]}</b></div>
    </div>)}
    <details><summary>{pt?'Como se constrói a inversa?':'How do you build the inverse?'}</summary>
      <p>{pt?'Use o canto azul como origem. As colunas de A são os vetores de B até R e de B até G. Para A = [[a, b], [c, d]], o determinante é ad − bc. Troque a e d de posição e inverta os sinais de b e c para obter a adjunta. Divida cada elemento pelo determinante. Se ele for zero, os vértices estão alinhados e a inversa não existe.':'Use the blue corner as the origin. The columns of A point toward red and green. For A = [[a, b], [c, d]], the determinant is ad − bc. Swap a and d and negate b and c to get the adjugate. Divide every entry by the determinant. If it is zero, the vertices lie on one line and there is no inverse.'}</p>
    </details>
  </section>;
}
