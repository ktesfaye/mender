const clamp = (x,a=0,b=1) => Math.min(b, Math.max(a, x));
const lerp = (a,b,t) => a + (b-a)*t;
const ease = t => t<.5 ? 4*t*t*t : 1 - Math.pow(-2*t+2,3)/2;
const outBack = t => { const c1=1.70158,c3=c1+1; return 1 + c3*Math.pow(t-1,3) + c1*Math.pow(t-1,2); };
const outCubic = t => 1 - Math.pow(1-t,3);
const seg = (t,a,b) => clamp((t-a)/(b-a));
function keys(t, ks) { // [[time,value],...] eased between
  if (t <= ks[0][0]) return ks[0][1];
  for (let i=1;i<ks.length;i++) if (t <= ks[i][0]) return lerp(ks[i-1][1], ks[i][1], ease(seg(t, ks[i-1][0], ks[i][0])));
  return ks[ks.length-1][1];
}
function run(render, dur) {
  window.render = render;
  if (new URLSearchParams(location.search).has('film')) return;
  const t0 = performance.now();
  const loop = () => { render(((performance.now()-t0)/1000) % dur); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
