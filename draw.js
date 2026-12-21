// Кисти для рисунков: контур, тень снизу справа, глаза. Рисунки собираются при загрузке из art1–art4.
window.ART={};
window.D=(()=>{
const I='#1b2a3a';let n=0;
const E=(x,y,a,b=a,rot=0)=>{const t=rot*Math.PI/180,c=+(a*Math.cos(t)).toFixed(1),s=+(a*Math.sin(t)).toFixed(1);return `M${x-c} ${y-s}A${a} ${b} ${rot} 1 1 ${x+c} ${y+s}A${a} ${b} ${rot} 1 1 ${x-c} ${y-s}Z`};
const R=(x,y,w,h,r=8)=>`M${x+r} ${y}H${x+w-r}A${r} ${r} 0 0 1 ${x+w} ${y+r}V${y+h-r}A${r} ${r} 0 0 1 ${x+w-r} ${y+h}H${x+r}A${r} ${r} 0 0 1 ${x} ${y+h-r}V${y+r}A${r} ${r} 0 0 1 ${x+r} ${y}Z`;
const f=(d,c,op=1)=>`<path d="${d}" fill="${c}"${op<1?` opacity="${op}"`:''}/>`;
const s=(d,w=3,c=I,op=1)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${op<1?` opacity="${op}"`:''}/>`;
const b=(d,c,inner='',w=4)=>{const k='c'+(n++);return `<clipPath id="${k}"><path d="${d}"/></clipPath><g clip-path="url(#${k})"><path d="${d}" fill="${c}"/>${inner}<path d="${d}" transform="translate(-5 -5)" fill="none" stroke="${I}" stroke-width="13" opacity=".16"/></g><path d="${d}" fill="none" stroke="${I}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`};
const e=(x,y,a,q,c,inner,rot)=>b(E(x,y,a,q,rot),c,inner);
const r=(x,y,w,h,q,c,inner)=>b(R(x,y,w,h,Math.min(q,w/2,h/2)),c,inner);
const p=(d,c,w=3)=>`<path d="${d}" fill="${c}" stroke="${I}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const l=(d,c,w)=>s(d,w+7)+s(d,w,c);
const o=(x,y,q,c)=>`<circle cx="${x}" cy="${y}" r="${q}" fill="${c}"/>`;
const sp=(t,c)=>t.split(',').map(q=>{const [x,y,z]=q.trim().split(' ');return o(x,y,z,c)}).join('');
const eye=(x,y,q=9,dx=1,dy=1)=>`<circle cx="${x}" cy="${y}" r="${q}" fill="#fff" stroke="${I}" stroke-width="3"/>`+o(x+dx,y+dy,q*.58,I)+o(x+dx-q*.2,y+dy-q*.24,q*.2,'#fff');
const dot=(x,y,q=5)=>o(x,y,q,I)+o(x-q*.3,y-q*.35,q*.33,'#fff');
const g=(t,...a)=>`<g transform="${t}">${a.join('')}</g>`;
const M=(...a)=>{const q=a.join('');return q+g('translate(300 0) scale(-1 1)',q)};
const bl=(x,y,q=7)=>`<ellipse cx="${x}" cy="${y}" rx="${q}" ry="${q*.65}" fill="#ff7d8a" opacity=".55"/>`;
const gl=(d,w=6)=>s(d,w,'#fff',.6);
const wv=(y=195)=>f(`M-57 ${y}q19 -10 38 0t38 0t38 0t38 0t38 0t38 0t38 0t38 0t38 0t38 0t38 0V270H-57Z`,'#4fa9dc')+s(`M-57 ${y}q19 -10 38 0t38 0t38 0t38 0t38 0t38 0t38 0t38 0t38 0t38 0t38 0`,4,'#2b7fb5')+s(`M30 ${y+16}q10 -5 20 0M130 ${y+18}q10 -5 20 0M230 ${y+15}q10 -5 20 0`,3,'#bfe6fb');
const gr=(y=205,c='#7cc05a')=>f(`M-60 ${y+4}Q150 ${y-12} 360 ${y+4}V270H-60Z`,c);
const sh=(x=150,y=212,a=90)=>`<ellipse cx="${x}" cy="${y}" rx="${a}" ry="7" fill="${I}" opacity=".13"/>`;
const wh=(x,y,q,c='#cfd8df')=>o(x,y,q,I)+o(x,y,q*.55,c)+o(x,y,q*.2,I);
// морды, которые встречаются не один раз
const hip=(x,y,k=1,z=1)=>g(`translate(${x} ${y}) scale(${k*z} ${z})`,e(-22,-38,8,10,'#8a84ae'),e(10,-42,8,10,'#8a84ae'),e(-2,-8,38,36,'#a19bc6'),e(18,18,42,27,'#bdb8dc'),p('M4 40h9v9h-9zM28 41h9v8h-9z','#fff'),s('M-16 30Q18 50 52 28'),o(12,8,4,I),o(32,8,4,I),eye(-8,-18,9),eye(16,-20,9));
const fox=(x,y,z=1)=>g(`translate(${x} ${y}) scale(${z})`,b('M-34 -8L-32 -46L-8 -28Z','#e8742a'),b('M34 -8L32 -46L8 -28Z','#e8742a'),f('M-27 -20L-26 -36L-15 -27ZM27 -20L26 -36L15 -27Z',I),b('M0 -32C24 -32 38 -14 36 2C26 10 14 34 0 34C-14 34 -26 10 -36 2C-38 -14 -24 -32 0 -32Z','#f08a3c',f('M-40 0C-20 -4 -6 8 0 22C6 8 20 -4 40 0V40H-40Z','#fff')),dot(-14,-6,5),dot(14,-6,5),e(0,28,6,5,I));
const cat=(x,y,z=1)=>g(`translate(${x} ${y}) scale(${z})`,eye(-22,0,10,1,1),eye(22,0,10,-1,1),p('M-6 13H6L0 20Z','#ff7d8a',2.5),s('M0 20Q-7 30 -14 23M0 20Q7 30 14 23'),s('M-36 14L-58 9M-36 20L-58 22M36 14L58 9M36 20L58 22',2.5),bl(-34,14),bl(34,14));
const roo=(x,y)=>g(`translate(${x} ${y})`,e(-14,-40,9,25,'#b8744a',f(E(-14,-38,4,17,-8),'#f3b9a4'),-8),e(6,-42,9,25,'#c9834f',f(E(6,-40,4,17,8),'#f3b9a4'),8),b('M-26 0C-28 -26 6 -32 18 -14C36 -12 46 -2 42 8C36 18 14 16 2 20C-14 24 -26 16 -26 0Z','#c9834f'),e(39,0,7,6,I),dot(8,-8,5),s('M20 11Q30 13 36 8',2.5));
return {I,E,R,f,s,b,e,r,p,l,o,sp,eye,dot,g,M,bl,gl,wv,gr,sh,wh,hip,fox,cat,roo,j:(...a)=>a.join('')};
})();
