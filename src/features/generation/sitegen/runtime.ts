// runtime — machinery emitted by CODE, not generated. Injected into every
// page's <head> before Mercury's script. window.SG owns: scroll engine,
// reveals, parallax, marquee, count-up, tilt, scramble, pinned chapters,
// cursor, grain, progress rail, three.js import + postFX + points helpers.
// Mercury's authored script consumes SG.* and data-* attrs — it never
// re-derives boot/wiring/scroll math.

export const RUNTIME_CDNS = `<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/gsap.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/ScrollTrigger.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/SplitText.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/DrawSVGPlugin.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/MorphSVGPlugin.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/CustomEase.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/Flip.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/MotionPathPlugin.min.js"></script>
<script type="module">import * as _lm from 'https://cdn.jsdelivr.net/npm/lenis@1.1.14/+esm';window.Lenis=_lm.default</script>
<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/","gsap":"https://cdn.jsdelivr.net/npm/gsap@3.13.0/+esm","lenis":"https://cdn.jsdelivr.net/npm/lenis@1.1.14/+esm"}}</script>`

export const RUNTIME_CSS = `<style id="sg-base">
/* Lenis owns scrolling — CSS scroll-behavior:smooth (scroll-smooth class)
   double-smooths and makes every scroll feel laggy/rubbery */
html{scroll-behavior:auto !important}
/* hand-written pages carry no Tailwind preflight: a raw <img> in a 1fr grid
   track sized the column to its intrinsic ~1900px and crushed the text */
:where(img,video){max-width:100%;height:auto}
/* class="card list-item": a page's own entry-animation class is Tailwind's display:list-item, and every job card
   wore a browser bullet (breadth run 133) */
.list-item:not(li){list-style:none}
/* the runtime performs a draw and owns whether it shows: a dashboard's own svg[data-sg-m="draw"]{visibility:hidden} waited for
   a .drawn class no script adds, and its Growth Projection card read empty (breadth run 134; 3 saved pages hide a draw) */
[data-sg-m=draw]{visibility:visible!important;opacity:1!important}
html.has-motion[data-sg-motion=skill] [data-text],html.has-motion[data-sg-motion=skill] [data-reveal],html.has-motion[data-sg-motion=skill] [data-reveal-item],html.has-motion[data-sg-motion=skill] [data-image-reveal]{visibility:hidden}
.word-mask,.line-mask{display:inline-block;overflow:hidden;vertical-align:top}.word,.line{display:inline-block;will-change:transform,opacity,filter}
/* masks are the runtime's own wrappers and never tween: a page start state on them (span[class^=word]{opacity:.3}) left a café's hero copy grey for good (breadth run 49) */
.word-mask,.line-mask{opacity:1!important;filter:none!important}
html:not([data-sg-motion=skill]) [data-reveal]{opacity:0;transform:translateY(28px);transition:opacity .9s cubic-bezier(.16,1,.3,1),transform .9s cubic-bezier(.16,1,.3,1)}
html:not([data-sg-motion=skill]) [data-reveal].sg-on{opacity:1;transform:none}
#sg-cur,#sg-cur-r{position:fixed;top:0;left:0;pointer-events:none;z-index:9999;border-radius:50%}
#sg-cur{width:6px;height:6px;background:var(--acc,#fff);transform:translate(-50%,-50%)}
#sg-cur-r{width:34px;height:34px;border:1px solid var(--acc,rgba(255,255,255,.5));transform:translate(-50%,-50%);transition:width .3s,height .3s,border-color .3s}
#sg-cur-r.sg-big{width:60px;height:60px;border-color:var(--acc,#fff)}
#sg-grain{position:fixed;inset:0;pointer-events:none;z-index:9000;opacity:.05;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence baseFrequency='.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)'/%3E%3C/svg%3E")}
#sg-rail{position:fixed;top:0;left:0;height:2px;width:0;background:var(--acc,#fff);z-index:9998}
@media(pointer:coarse){#sg-cur,#sg-cur-r{display:none}}
@media(prefers-reduced-motion:reduce){[data-reveal]{opacity:1;transform:none;transition:none}}
</style>`

export const RUNTIME = `<script>
// getElementById('#x') is a common slip for querySelector('#x') (job board: every listener bound to null); no real id starts with '#'
// body{background:var(--color-bg)} is Tailwind v4's token, but the page ran the v3 CDN, which never defines --color-*:
// a dark dashboard rendered its light ink on a white body (breadth run 125). Each tailwind.config colour the page left
// undefined becomes that token
addEventListener('DOMContentLoaded',()=>{const t=window.tailwind&&tailwind.config&&tailwind.config.theme;if(!t)return;const r=document.documentElement,cs=getComputedStyle(r),
 put=(k,v)=>{if(typeof v==='string'){if(!cs.getPropertyValue('--color-'+k).trim())r.style.setProperty('--color-'+k,v)}else if(v&&typeof v==='object')for(const[j,w]of Object.entries(v))put(j==='DEFAULT'?k:k+'-'+j,w)};
 for(const[k,v]of Object.entries({...(t.colors||{}),...((t.extend||{}).colors||{})}))put(k,v)});
// class="hidden" style="…display:flex": the inline display beat .hidden and the conference's cart overlay sat open over
// every section (breadth run 127). The class closes it; the inline display is what it opens to once hidden comes off
addEventListener('DOMContentLoaded',()=>{let n=0;document.querySelectorAll('.hidden[style*="display"]').forEach(e=>{const d=e.style.display;if(!d||d==='none')return;e.style.removeProperty('display');
 if(getComputedStyle(e).display!=='none'){e.style.display=d;return}e.style.setProperty('--sg-d',d);e.classList.add('sg-d');n++});
 if(n)document.head.appendChild(Object.assign(document.createElement('style'),{textContent:'.sg-d:not(.hidden){display:var(--sg-d)}'}))});
// a card given its own avatar's class: <article class="speaker-initials"><div class="speaker-initials">AM</div>… made each
// speaker card an 84px blob, and the names, roles and bios of the lineup piled over each other (conference, breadth run 128).
// A box sharing its first child's class, holding more than it, narrow and overflowing, sheds the class
addEventListener('DOMContentLoaded',()=>document.querySelectorAll('body [class]').forEach(p=>{const c=p.firstElementChild,k=p.getAttribute('class');if(!c||p.children.length<2||c.getAttribute('class')!==k||p.closest('svg'))return;
 if(p.getBoundingClientRect().width<=160&&p.scrollHeight>p.clientHeight+20)p.removeAttribute('class')}));
// createSVGElement is no DOM method: svg.createSVGElement('path') threw on a render's first line and left a dashboard's
// chart and products table empty (breadth run 125). It is the SVG-namespace createElement the call means
Node.prototype.createSVGElement||(Node.prototype.createSVGElement=function(t){return document.createElementNS('http://www.w3.org/2000/svg',t)});
// The app rubric keys rows by data-id, and the model carries it over to its own hooks: data-id="kpis" looked up by id left
// a dashboard's KPI row, retention ring and date at 0 (breadth run 122). A miss falls back to the one element with that data-id
// — and a class or attribute selector handed to an id helper ($('.area-path') beside $('svg-path'): run 128's dashboard
// stopped at $0 on null.setAttribute) is that selector: no id starts with '.' or '['
{const g=Document.prototype.getElementById;Document.prototype.getElementById=function(i){const k=typeof i==='string'&&i[0]==='#'?i.slice(1):i,e=g.call(this,k);if(e||typeof k!=='string'||!k)return e;if(/^[.[]/.test(k))try{return this.querySelector(k)}catch(x){return null}const m=this.querySelectorAll('[data-id="'+CSS.escape(k)+'"]');return m.length===1?m[0]:null}}
// classList.toggle('bg-brand-500 text-white', on) throws InvalidCharacterError and aborted the job board's init (run 27):
// a class string with spaces is several tokens
{const T=DOMTokenList.prototype,sp=a=>a.flatMap(x=>typeof x==='string'?x.split(/\\s+/).filter(Boolean):[x]);
 for(const k of ['add','remove']){const o=T[k];T[k]=function(...a){return o.apply(this,sp(a))}}
 const tg=T.toggle;T.toggle=function(t,...f){const ts=typeof t==='string'?t.split(/\\s+/).filter(Boolean):[t];return ts.length>1?ts.map(x=>tg.call(this,x,...f)).pop():tg.call(this,ts[0]??t,...f)}}(()=>{const $=window.$=s=>document.getElementById(s)||document.querySelector(s),$$=window.$$=s=>[...document.querySelectorAll(s)];
gsap.registerPlugin(ScrollTrigger);
// GSAP 3.13 made every previously-Club plugin free (SplitText, DrawSVG,
// MorphSVG, CustomEase, Flip, MotionPath). Each is registered defensively:
// the primitives below check for the plugin and no-op rather than throw, so a
// blocked CDN degrades the moment instead of breaking the page.
for(const p of ['SplitText','DrawSVGPlugin','MorphSVGPlugin','CustomEase','Flip','MotionPathPlugin'])
  if(window[p])try{gsap.registerPlugin(window[p])}catch(e){}
// story-driver guard — when the page has a pinned chapter story the runtime
// owns ALL scroll. Models still emit hand-rolled drivers (scroll listeners,
// rAF loops, bespoke ScrollTriggers) that double-pin and fight the crossfade;
// drop them. Our own listeners register under sgInit during boot.
// skill mode (cinematic writer): the page's own GSAP owns ALL motion — the
// runtime only provides the libraries and smooth scroll, so no guard, graft,
// reveal or overlay of ours may touch the page.
const SKILL=document.documentElement.dataset.sgMotion==='skill';
const storyDom=()=>!SKILL&&(document.querySelector('[data-chapters]')||document.querySelectorAll('[class*=chapter],[class*=beat],[data-beat]').length>=3);
const storySrc=f=>f&&/chapter|beat|#story|data-chapters|subject|scrollY|scrollTop|getBoundingClientRect/.test(String(f));
let sgInit=false;
const _ae=EventTarget.prototype.addEventListener;
// model drivers often register inside their own DOMContentLoaded handler —
// which runs AFTER boot sets sgInit — so the sgInit gate alone leaks them.
// Post-boot, a scroll listener is only suspicious when it reads story state.
EventTarget.prototype.addEventListener=function(t,f,o){if(storyDom()&&(t==='scroll'?(!sgInit||storySrc(f)):(t==='resize'&&storySrc(f))))return;return _ae.call(this,t,f,o)};
const _raf=window.requestAnimationFrame;
window.requestAnimationFrame=f=>!sgInit&&storyDom()&&storySrc(f)?0:_raf.call(window,f);
// IntersectionObserver chapter drivers fight the pinned crossfade too — a
// stacked chapter cluster is always "intersecting", so the observer strips
// .active from the chapter the runtime just lit. Swallow observes on
// story-chapter elements until boot completes.
const _io=window.IntersectionObserver&&IntersectionObserver.prototype.observe;
if(_io)IntersectionObserver.prototype.observe=function(t){if(!sgInit&&storyDom()&&t&&t.closest&&(t.closest('[data-chapters]')||/chapter|beat/i.test(t.className||'')))return;return _io.call(this,t)};
// lenis loads as a module (its classic bundle leaks top-level w/k/_ bindings
// that kill any emitted script redeclaring them) — deferred, so it exists by
// DOMContentLoaded but NOT at parse time. Init inside boot.
let lenis=null;
if(!SKILL)document.documentElement.insertAdjacentHTML('beforeend','<div id="sg-grain"></div><div id="sg-rail"></div><div id="sg-cur"></div><div id="sg-cur-r"></div>');
// progress rail + cursor
let mx=innerWidth/2,my=innerHeight/2,cx=mx,cy=my;
addEventListener('mousemove',e=>{mx=e.clientX;my=e.clientY;const c=$('#sg-cur');if(c)c.style.transform=\`translate(\${mx-3}px,\${my-3}px)\`});
gsap.ticker.add(()=>{cx+=(mx-cx)*.14;cy+=(my-cy)*.14;const r=$('#sg-cur-r');if(r)r.style.transform=\`translate(\${cx-17}px,\${cy-17}px)\`;
 const rl=$('#sg-rail');if(rl)rl.style.width=(scrollY/(document.documentElement.scrollHeight-innerHeight||1)*100)+'%'});
document.addEventListener('mouseover',e=>{const t=e.target.closest('a,button,[data-hover]');$('#sg-cur-r')?.classList.toggle('sg-big',!!t)});
// declarative behaviors
 const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('sg-on');io.unobserve(e.target)}}),{threshold:.01,rootMargin:'0px 0px -60px 0px'});
// cinematic engine (skill mode): animates the craft's markers so pages carry
// markup only — copying this engine into every page cost ~3k output tokens.
if(SKILL&&window.gsap&&window.ScrollTrigger)document.documentElement.classList.add('has-motion');
// skill pages that still write the story vocabulary: a subject parked absolute in a tall [data-chapters] track sits beside one
// chapter while the rest scroll past as copy on an empty stage (3D product, run 19). A zero-height sticky layer keeps it
// centred beside every chapter and lets it scroll away with the track. Taking no flow space lets it overhang the track's end,
// so the track clips y (clip, unlike hidden, is no scroll container and keeps sticky working). Re-run at load: Tailwind CDN
// may not have styled it yet. Stage-sized only: course pages tag small "subject" badges too. Chapters stacked absolute in one
// box wait for a crossfade driver skill mode never runs, so every chapter painted over the others (3D product, run 20): they
// go back into flow, a screen each
const parked=()=>document.querySelectorAll('[data-chapters]').forEach(tr=>{const s=tr.querySelector('#subject,[id*=subject],[class*=subject]');
 const cs=[...tr.querySelectorAll('.chapter,[data-beat]')].filter(c=>getComputedStyle(c).position==='absolute');
 if(cs.length>1&&cs.every(c=>c.parentElement===cs[0].parentElement&&c.offsetTop===cs[0].offsetTop)){
  // the page's own driver may still crossfade them by opacity, so every screen but the active one was blank (3D product, run 98):
  // a screen each means each is shown (a stylesheet !important beats the driver's inline tweens)
  cs.forEach(c=>{Object.assign(c.style,{position:'relative',top:'auto',left:'auto',height:'auto',minHeight:'100vh'});c.dataset.sgFlow='1'});Object.assign(tr.style,{height:'auto',overflow:'visible'});
  if(!document.getElementById('sg-flow'))document.head.appendChild(Object.assign(document.createElement('style'),{id:'sg-flow',textContent:'[data-sg-flow]{opacity:1!important;visibility:visible!important;transform:none!important}'}));
  // in a row flex box, flow put all seven side by side, one word per line (3D product, breadth run 59): a column of screens
  const p=cs[0].parentElement,pc=getComputedStyle(p);if(pc.display.includes('flex')&&!pc.flexDirection.startsWith('column'))Object.assign(p.style,{flexDirection:'column',alignItems:'stretch'})}
 if(!s||s.closest('.chapter,[data-beat]')||getComputedStyle(s).position!=='absolute'||tr.offsetHeight<innerHeight*1.6)return;
 const r=s.getBoundingClientRect();if(r.width<innerWidth*.15||r.height<innerHeight*.2)return;
 // a zero-height layer collapses a child sized height:100% (an svg lamp drew 0px tall, 3D product, run 98): children keep their size
 [...s.children].forEach(k=>{const h=k.getBoundingClientRect().height;if(h>0)k.style.height=h+'px'});Object.assign(s.style,{position:'sticky',top:Math.max(0,(innerHeight-r.height)/2)+'px',left:'auto',height:'0',overflow:'visible',
  marginLeft:(r.left-tr.getBoundingClientRect().left)+'px',transform:'none',translate:'none'});tr.style.overflowY='clip';tr.prepend(s)});
const cine=()=>{
 const RM=matchMedia('(prefers-reduced-motion: reduce)').matches,FINE=!matchMedia('(pointer: coarse)').matches,A=s=>gsap.utils.toArray(s);
 gsap.registerPlugin(ScrollTrigger);gsap.defaults({ease:'power3.out',duration:.85});
 const show=s=>gsap.set(s,{autoAlpha:1,clearProps:'all'});
 // a dropped '>' can leave the preloader open around the whole page; removing it would blank the site. Check every match:
 // a <body data-preloader> came first and hid the real one, which then never left (one-word bakery, run 21)
 let pl=null;A('[data-preloader]').forEach(p=>{if(p.querySelector('main,section,header,nav,footer,h1')){p.removeAttribute('data-preloader');if(/preload/i.test(p.className))p.removeAttribute('class')}else pl=pl||p});
 // a preloader with no CSS sat in flow above the hero and its removal after load shrank the page under the reader (hotel,
 // church, fitness: capture height check, run 21): it is an overlay
 if(pl&&!/fixed|absolute/.test(getComputedStyle(pl).position)){const b=[document.body,document.documentElement].map(e=>getComputedStyle(e).backgroundColor).find(c=>!/rgba\\(0, 0, 0, 0\\)|transparent/.test(c));
  Object.assign(pl.style,{position:'fixed',inset:'0',zIndex:'9999',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',background:b||'#fff'})}
 // every word of a line dimmed by the stylesheet (.intro-line span{opacity:.2}) waited for a scroll-lit effect the page never
 // wrote: "Build better frontends — fast." stayed at a fifth of its ink (conference, breadth run 143). A text block in flow whose
 // children are all text spans (three or more), each at .35 or under with no inline opacity and no transition, is shown; one
 // dimmed span in a heading is authored emphasis, and a hidden or marquee ghost line is texture
 A('p,h1,h2,h3,h4,h5,h6,blockquote,li').forEach(b=>{const k=[...b.children];if(k.length<3||b.closest('[aria-hidden="true"],[data-marquee]')||!/static|relative/.test(getComputedStyle(b).position)||k.some(c=>c.tagName!=='SPAN'||!c.textContent.trim()||c.style.opacity)||[...b.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))return;
  if(k.every(c=>{const cs=getComputedStyle(c);return parseFloat(cs.opacity)<=.35&&cs.transitionDuration.split(',').every(x=>!parseFloat(x))}))b.dataset.sgLit='1',k.forEach(c=>c.style.opacity='1')});
 if(RM){show('[data-text],[data-reveal],[data-reveal-item],[data-image-reveal]');pl&&pl.remove();return}
 // a line the page pre-split into glued <span class=word> (no whitespace between) reads as one unbreakable word that runs off the
 // edge (university, run 18): rebuild its text from those spans, spaced
 const splitWords=el=>{if(el.dataset.split||el.querySelector('a,button'))return;const ws=[...el.childNodes],pre=ws.some(n=>n.classList?.contains('word'))&&ws.every(n=>n.nodeType===3?!n.textContent.trim():n.classList?.contains('word'));
  const t=pre?ws.filter(n=>n.nodeType===1).map(n=>n.textContent.trim()).join(' ').replace(/ (?=[.,)%”…])/g,''):el.textContent; // a span holding only "." read "choice ." (portfolio, run 57); French spaces before !?;: and inside « », so those stay
  // a flex or grid box makes each masked word its own item: hero copy styled display:flex;flex-direction:column stacked one
  // word per line (crypto wallet, breadth run 79). Its words stay in one span, the single item its text was
  const box=e=>/flex|grid/.test(getComputedStyle(e).display);
  const mk=(p,hide)=>{const m=document.createElement('span'),w=document.createElement('span');m.className='word-mask';hide&&m.setAttribute('aria-hidden','true');w.className='word';w.textContent=p;m.append(w);return m};
  // markup inside (a <br>, an <em>, a highlight span, even the heading a wrapper holds): textContent flattened it all, and a
  // portfolio hero read "Motion design withsoul" without its <h1> (breadth run 65). Words are wrapped in place, text node by
  // text node, and stay readable where they are
  // (a whole section marked up this way is shown as it is: its every word in a .055s stagger would take a minute)
  if(!pre&&el.children.length){if(t.trim().split(/\\s+/).length>60)return;const tw=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),ns=[];for(let n;(n=tw.nextNode());)if(n.data.trim()&&!n.parentElement.closest('svg,script,style'))ns.push(n);
   ns.forEach(n=>{const f=document.createDocumentFragment();n.data.split(/(\\s+)/).forEach(p=>p&&f.append(p.trim()?mk(p):p));n.replaceWith(box(n.parentElement)?(s=>(s.append(f),s))(document.createElement('span')):f)});el.dataset.split='1';return}
  el.textContent='';el.setAttribute('aria-label',t.trim());const to=box(el)?el.appendChild(document.createElement('span')):el;
  t.split(/(\\s+)/).forEach(p=>{if(!p.trim())return to.append(p);to.append(mk(p,1))});el.dataset.split='1'};
 const reveal=(t,trig,from,o={})=>gsap.fromTo(t,from,{y:0,yPercent:0,x:0,scale:1,autoAlpha:1,filter:'blur(0px)',duration:.95,ease:'power4.out',...o,scrollTrigger:{trigger:trig,start:'top 82%',once:true}});
 const P={'fade-up':{y:32,autoAlpha:0},'blur-in':{y:18,autoAlpha:0,filter:'blur(10px)'},'scale':{scale:.96,autoAlpha:0},'slide-left':{x:48,autoAlpha:0},'slide-right':{x:-48,autoAlpha:0}};
 // a words element the model already broke into line masks (.line-mask > .line parked by its own CSS) reveals by line: the
 // word stagger ran inside lines that stayed 68px down their masks and a Hindi intro read as a blank band (run 90)
 A("[data-text='words']").forEach(el=>{const ln=el.querySelectorAll('.line');if(ln.length){gsap.set(el,{autoAlpha:1});return reveal(ln,el,{yPercent:100,autoAlpha:0,filter:'blur(8px)'},{stagger:.11,duration:1})}splitWords(el);gsap.set(el,{autoAlpha:1});const w=el.querySelectorAll('.word');w.length&&reveal(w,el,{yPercent:110,autoAlpha:0,filter:'blur(8px)'},{stagger:.055,duration:.9})});
 A("[data-text='lines']").forEach(el=>{gsap.set(el,{autoAlpha:1});const l=el.querySelectorAll('.line');reveal(l.length?l:el,el,{yPercent:100,autoAlpha:0,filter:'blur(8px)'},{stagger:.11,duration:1})});
 // the runtime reveals a group's [data-reveal-item]s and nothing else: a page's own [data-reveal-group] > *{opacity:0} hid the
 // group's .container (heading and feature grid) and the capture read a 436px void until the in-view backstop (3D product,
 // breadth run 141). A group's other in-flow child that a stylesheet zeroes with no transition to fade it
 // back (a speaker grid's .in-view > * fade keeps its entrance) and no inline state of its own is content
 A('[data-reveal-group]').forEach(g=>{gsap.set(g,{autoAlpha:1});[...g.children].forEach(c=>{const cs=getComputedStyle(c);if(!c.hasAttribute('data-reveal-item')&&!c.style.opacity&&cs.opacity==='0'&&/static|relative/.test(cs.position)&&cs.pointerEvents!=='none'&&cs.transitionDuration.split(',').every(x=>!parseFloat(x)))c.style.opacity='1'});const i=g.querySelectorAll('[data-reveal-item]');i.length&&reveal(i,g,{y:36,autoAlpha:0,filter:'blur(8px)'},{stagger:.075})});
 A('[data-reveal-item]').forEach(el=>{if(!el.closest('[data-reveal-group]')){gsap.set(el,{autoAlpha:1});reveal(el,el,{y:36,autoAlpha:0,filter:'blur(8px)'})}});
 A('[data-reveal]').forEach(el=>{gsap.set(el,{autoAlpha:1});reveal(el,el,P[el.dataset.reveal]||P['fade-up'],{duration:.9})});
 // the page's own CSS can also close the photo (img{clip-path:inset(0 0 100% 0)}) until an .is-revealed nothing adds: the hero
 // stayed an empty frame (law firm, breadth run 39) — this reveal owns the photo, so a fully closed inset opens
 A('[data-image-reveal]').forEach(f=>{gsap.set(f,{autoAlpha:1});const tl=gsap.timeline({scrollTrigger:{trigger:f,start:'top 82%',once:true}}).fromTo(f,{clipPath:'inset(0 0 100% 0)'},{clipPath:'inset(0 0 0% 0)',duration:1.1,ease:'power4.out'});const im=f.querySelector('img');if(im&&/inset\\([^)]*100%/.test(getComputedStyle(im).clipPath))im.style.clipPath='none';im&&tl.fromTo(im,{scale:1.08},{scale:1,autoAlpha:1,filter:'blur(0px)',duration:1.2,ease:'power4.out'},0)});
 // the frame that clips the layer can sit above a plain wrapper: an <img> in a <figure> inside an overflow:hidden card
 // took the full shift and opened a 70px band of the card's own background at load (portfolio, breadth run 57). The
 // nearest clipping ancestor within three levels that hugs the layer is its frame; a taller clipping section is not
 // a photo nothing clips rode its full shift out of its figure and over the heading above (band gallery, run 93): a photo
 // whose wrapper hugs it stays put (clipping it and zooming 1.2 cut off the photo's own border and radius, university hero)
 A('[data-parallax]').forEach(l=>gsap.to(l,{y:()=>{const v=innerHeight*Number(l.dataset.speed||-.16);let p=l.parentElement;for(let i=0;p&&i<2&&getComputedStyle(p).overflow==='visible';i++)p=p.parentElement;if(!p||getComputedStyle(p).overflow==='visible'){const f=l.parentElement;if(/^(?:IMG|PICTURE|VIDEO)$/.test(l.tagName)&&f&&f.offsetHeight<=l.offsetHeight*1.15&&getComputedStyle(l).position!=='absolute')return 0;
  // a framed card (border, shadow or fill) holds its photo: the drift stops at the frame, or the photo rises out of the
  // card onto the section heading (fitness run 96: a -0.12 card photo covered "Coaches get superpowers")
  const fc=f&&getComputedStyle(f);if(fc&&getComputedStyle(l).position!=='absolute'&&(parseFloat(fc.borderTopWidth)>0||fc.boxShadow!=='none'||!/rgba\\(0, 0, 0, 0\\)|transparent/.test(fc.backgroundColor))){const fr=f.getBoundingClientRect(),lr=l.getBoundingClientRect(),y0=Number(gsap.getProperty(l,'y'))||0,room=v<0?lr.top-y0-fr.top-parseFloat(fc.borderTopWidth):fr.bottom-parseFloat(fc.borderBottomWidth)-lr.bottom+y0;return Math.sign(v)*Math.min(Math.abs(v),Math.max(0,room))}
  return v}if(p!==l.parentElement&&p.clientHeight>l.offsetHeight*1.15)return v;return -Math.min(Math.abs(v),Math.max(0,l.offsetHeight-p.clientHeight))},ease:'none',scrollTrigger:{trigger:l.closest('[data-parallax-section]')||l,start:'top bottom',end:'bottom top',scrub:1.2,invalidateOnRefresh:true}}));
 // a stack card beside its siblings (one card of a grid row, church run 17) has nothing to stack on: sticky, it slides down its row
 // onto the content below. A column of cards stacks by sticky alone and is kept. offset* ignore the reveal transforms
 A('[data-stack-card]').forEach(card=>{if([...card.parentElement.children].some(o=>o!==card&&Math.abs(o.offsetTop-card.offsetTop)<card.offsetHeight/2&&o.offsetLeft!==card.offsetLeft)){card.style.position='relative';card.style.top='auto'}});
 // a stack written without its markers: .stack-card{position:sticky;top:12vh} on three priced key options slid "Team /
 // multisig" over the Pro card's description (crypto wallet, breadth run 120). Two or more sticky siblings outside a
 // [data-stack], one of them priced, lie in flow like a marked priced stack
 {const g=new Map();A('article,div,li').forEach(e=>{if(e.closest('[data-stack]')||getComputedStyle(e).position!=='sticky')return;const p=e.parentElement;g.set(p,[...(g.get(p)||[]),e])});
  g.forEach(c=>{if(c.length>=2&&c.some(card=>/\\p{Sc}\\s?\\d|\\d\\s?(?:\\p{Sc}|kr|zł)|\\/\\s?(?:mo|month|yr|year)\\b/iu.test(card.textContent)))c.forEach((card,i)=>{card.style.position='relative';card.style.top='auto';if(i&&parseFloat(getComputedStyle(card).marginTop)<0)card.style.marginTop='1.5rem'})})}
 A('[data-stack]').forEach(s=>{const c=A(s.querySelectorAll('[data-stack-card]'));if(c.some(card=>/\\p{Sc}\\s?\\d|\\d\\s?(?:\\p{Sc}|kr|zł)|\\/\\s?(?:mo|month|yr|year)\\b/iu.test(card.textContent))){c.forEach(card=>{card.style.position='relative';card.style.top='auto'});
  // the overlap the stack was written with stays once the cards lie in flow: "[data-stack-card] + [data-stack-card]
  // { margin-top: -40vh }" laid each merch card over the one before it and hid its price (band, breadth run 118)
  c.forEach((card,i)=>{if(i&&parseFloat(getComputedStyle(card).marginTop)<0)card.style.marginTop='1.5rem'});
  // un-stuck, priced cards narrower than their column are a list down half the page: three 640px looks beside a 576px void
  // (luxury fashion, breadth run 115). Two or more such cards alone in a block row up as a grid
  const p=c[0].parentElement;if(c.length>=2&&getComputedStyle(p).display==='block'&&[...p.children].every(x=>c.includes(x)||/absolute|fixed/.test(getComputedStyle(x).position))&&Math.max(...c.map(x=>x.offsetWidth))<p.clientWidth*.6){Object.assign(p.style,{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,260px),1fr))',gap:'1.5rem'});c.forEach(x=>x.style.marginTop='0')}
  // a wrapper sized for cards that overlap (.stack-wrap{height:720px}) held three 500px cards once they lay in flow: the last
  // ran 800px out of its dark section, under the next section's photo (hotel, breadth run 116). What they overrun grows to them
  for(let x=p;x&&s.contains(x);x=x.parentElement)if(x.scrollHeight>x.clientHeight+1&&getComputedStyle(x).overflowY==='visible')x.style.height='auto';return}c.forEach((card,i)=>{if(i&&getComputedStyle(card).position==='sticky')card.style.top='calc(12vh + '+i*44+'px)'});
  // a card far taller than what it holds is a void: three batch cards of 380px held 168px each (coaching, breadth run 99).
  // A card whose in-flow content fills under 55% of it shrinks to that content and its padding
  c.forEach(card=>{const cs=getComputedStyle(card),k=[...card.children].filter(e=>/static|relative|sticky/.test(getComputedStyle(e).position)&&e.offsetHeight);if(!k.length||cs.backgroundImage!=='none')return;
   const used=Math.max(...k.map(e=>e.offsetTop+e.offsetHeight))-(card.offsetParent===k[0].offsetParent?card.offsetTop:0)+parseFloat(cs.paddingBottom);if(used<card.offsetHeight*.55)Object.assign(card.style,{minHeight:Math.ceil(used)+'px',height:'auto'})});
  // a see-through card stacks text on text: .stack-card had no background, so "On time, every time." slid over "Cold chain
  // you can prove." and both read at once (long brief, breadth run 63). A sticky card with no paint of its own takes the
  // colour of the first opaque layer behind it — the same look, now covering the card it arrives on
  const al=c=>{const v=(c.match(/[\\d.]+/g)||[]).map(Number);return v.length<3?0:v.length>3?v[3]:1};
  // A translucent card is as see-through: #ffffffd9 let "Plug-in physical key" read through "Real-time assets" (crypto
  // wallet, breadth run 65), so its own colour is laid over that layer, opaque
  c.forEach(card=>{const cs=getComputedStyle(card),bc=cs.backgroundColor,a=al(bc);if(cs.position!=='sticky'||cs.backgroundImage!=='none'||a>=.97||a>=.5&&!/^rgba?\\(/.test(bc))return;
   let g=null;for(let p=card.parentElement;p;p=p.parentElement){const b=getComputedStyle(p).backgroundColor;if(al(b)>=.9){g=b;break}}
   const v=bc.match(/[\\d.]+/g).map(Number),w=g&&/^rgba?\\(/.test(g)?g.match(/[\\d.]+/g).map(Number):[255,255,255];
   card.style.backgroundColor=/^rgba?\\(/.test(bc)?'rgb('+[0,1,2].map(i=>Math.round(a*v[i]+(1-a)*w[i])).join(',')+')':g||'#fff'});c.forEach((card,i)=>c[i+1]&&gsap.to(card,{scale:.92+i*.015,y:-24,ease:'none',scrollTrigger:{trigger:c[i+1],start:'top 78%',end:'top 24%',scrub:true,invalidateOnRefresh:true}}))});
 // a pinned section shorter than the screen fills the screen it holds, content centred, instead of a void below it
 const fill=s=>{if(s.offsetHeight>=innerHeight*.9)return;const cs=getComputedStyle(s);s.style.minHeight='100vh';
  if(cs.display==='block')Object.assign(s.style,{display:'flex',flexDirection:'column',justifyContent:'center'});else if(cs.display.includes('grid'))s.style.alignContent='center';else if(cs.display.includes('flex')&&cs.flexDirection.startsWith('row'))s.style.alignItems='center'};
 if(innerWidth>760){
  // a track that is its own scroll box (overflow-x:auto) is scrubbed by scrollLeft: translating it slides the clip window off-screen;
  // a visible-overflow track travels until its end sits inside the viewport, whatever the section's width
  // RTL tracks overflow to the left: travel +x / negative scrollLeft, or the cards slide out and leave a blank pinned screen (perfume, run 16)
  // a card sized only by min-width took its photo's intrinsic 1880x1441: a gallery of screen-filling crops (Hindi coaching,
  // breadth run 36) — an oversized card becomes a card, its photo a cover crop
  // a track styled through a class it never got (.track) laid its five photos out as a column: one 560px card and 60% of
  // the pinned screen empty (slang, breadth run 43) — a column track of three or more cards becomes a row of cards
  // the track marker on the first card instead of their wrapper: card one slid alone and the next cards sat on it
  // (church sermons, breadth run 58), or on every card (11 of 31 saved galleries checked). A marked element with two or more
  // same-class siblings is a card: its run of cards gets a wrapper that takes the marker
  // a marker that already holds three or more look-alike children is the track itself: its .container siblings (the heading
  // above, a footnote below) were wrapped in as cards and the heading slid off-screen with the results (Hindi coaching, run 74)
  // the setup runs at DOMContentLoaded, and a card sized by its photo (aspect-ratio, img width:100%) is 320px until the
  // photo arrives: three cards fit the screen, nothing was pinned, then each grew to 1,912px and the gallery scrolled by as
  // a dark void (luxury, breadth run 111). A track whose photos are still loading is set up once they have
  A('[data-hgallery]').forEach(function hg(s){let t=s.querySelector('[data-htrack]');if(!t)return;
  if(document.readyState!=='complete'&&[...t.querySelectorAll('img')].some(i=>!i.complete&&i.loading!=='lazy')){addEventListener('load',()=>{hg(s);ScrollTrigger.refresh()},{once:true});return}
  // a display:contents track has no box: its zero rect read as a full screen of travel, and two photos that fit were pinned
  // mid-way down an empty screen (perfume, breadth run 96). The box it lays its items into is the track
  if(getComputedStyle(t).display==='contents'){if(t.parentElement!==s&&s.contains(t.parentElement))t=t.parentElement;else t.style.display='flex'}
  {const cls=t.getAttribute('class'),cards=cls?[...t.parentElement.children].filter(c=>c.getAttribute('class')===cls):[],own=[...t.children],sig=c=>c.tagName+'.'+c.getAttribute('class');if(cards.length>=3&&!(own.length>=3&&own.filter(c=>sig(c)===sig(own[0])).length>=own.length*.6)&&t.parentElement!==document.body){const w=document.createElement('div');w.setAttribute('data-htrack','');t.before(w);cards.forEach(c=>{c.removeAttribute('data-htrack');w.append(c)});t=w}}
  const tc=getComputedStyle(t);if(t.children.length>=3&&(/^(block|flow-root)$/.test(tc.display)||tc.display.includes('flex')&&tc.flexDirection.startsWith('column'))){Object.assign(t.style,{display:'flex',flexDirection:'row',flexWrap:'nowrap',gap:tc.gap==='normal'?'1.2rem':tc.gap});[...t.children].forEach(c=>Object.assign(c.style,{flex:'0 0 auto',width:'min(560px,70vw)'}))}[...t.children].forEach(c=>{if(c.offsetWidth<=innerWidth*.8&&c.offsetHeight<=innerHeight*.85)return;Object.assign(c.style,{flex:'0 0 auto',width:'min(560px,70vw)'});c.querySelectorAll('img,video').forEach(m=>Object.assign(m.style,{width:'100%',height:'min(62vh,420px)',objectFit:'cover'}))});if(getComputedStyle(t).overflowX==='clip')t.style.overflowX='hidden';const sc=getComputedStyle(t).overflowX!=='visible',rtl=getComputedStyle(t).direction==='rtl',l=()=>{const r=t.getBoundingClientRect(),x=Number(gsap.getProperty(t,'x'));return Math.max(0,rtl?innerWidth-(r.right-x):r.left-x)},go=()=>sc?Math.max(0,t.scrollWidth-t.clientWidth):Math.max(0,l()+t.scrollWidth-innerWidth+Math.min(l(),64));if(go()<40)return;
  // a short overrun is no gallery: four 280px text cards overrunning their row by 64px pinned a full screen of bare cream
  // to scroll the last card in (luxury fashion, breadth run 116). A track of cards with no media, overrunning by under a
  // quarter of its width, shares the row among its cards and stays in flow
  if(go()<t.clientWidth*.25&&![...t.children].some(c=>c.querySelector('img,video,picture,canvas'))){const u=[...t.children].map(c=>[c,c.style.cssText]);u.forEach(([c])=>Object.assign(c.style,{flex:'1 1 0',minWidth:'0'}));if(go()<40)return;u.forEach(([c,x])=>c.style.cssText=x)}
  // a travelling row of thumbnails: 120px photo cards pinned in a full screen held it two-thirds empty, the judge's "void
  // around the gallery" (crypto wallet, breadth run 74; runs 63-72). A track under 45% of the screen whose cards all hold a
  // photo takes the gallery card size; a card whose photo is laid absolute takes the height itself
  if(t.offsetHeight<innerHeight*.45&&t.children.length>=3&&[...t.children].every(c=>c.querySelector('img,video')))[...t.children].forEach(c=>{const m=[...c.querySelectorAll('img,video')].sort((a,b)=>b.offsetWidth*b.offsetHeight-a.offsetWidth*a.offsetHeight)[0];Object.assign(c.style,{flex:'0 0 auto',width:'min(560px,70vw)',maxWidth:'none'});
   if(/absolute|fixed/.test(getComputedStyle(m).position))c.style.height='min(56vh,420px)';else{Object.assign(m.style,{width:'100%',height:'min(56vh,420px)',objectFit:'cover',aspectRatio:'auto'});c.style.height='auto'}});if(sc){t.style.scrollSnapType='none';t.style.scrollBehavior='auto'}fill(s);const bg=getComputedStyle(s).backgroundColor;if(bg==='transparent'||bg.endsWith(', 0)'))s.style.backgroundColor=getComputedStyle(document.body).backgroundColor;gsap.to(t,{...(sc?{scrollLeft:()=>rtl?-go():go()}:{x:()=>rtl?go():-go()}),ease:'none',scrollTrigger:{trigger:s,start:'top top',end:()=>'+='+go(),scrub:1,pin:true,anticipatePin:1,invalidateOnRefresh:true}})});
  // the copy lands as the scene enters, so the held frame is never a lone photo; a short scene fills the screen it pins
  // a scene spans its parent: pinning a column that shares a row (crypto CTA) slid its sibling photo over the copy
  // an empty scene (bare "runtime markers" after the footer, slang run 37) pinned 1,920px of blank page: a scene needs content
  // a short media-less scene inside a section (a stat row between its heading and the next block, charity run 91) held a
  // full screen of space around four numbers: it reveals its copy in place, unpinned
  A('[data-scene]').forEach(s=>{if(s.offsetHeight>innerHeight||(p=>{const c=getComputedStyle(p);return s.offsetWidth<(p.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight))*.9})(s.parentElement)||!s.querySelector('[data-scene-media],[data-scene-copy]')||!s.textContent.trim()&&!s.querySelector('img,video,canvas,svg,picture')&&![s,...s.querySelectorAll('*')].some(e=>getComputedStyle(e).backgroundImage!=='none'))return;
   if(!s.querySelector('[data-scene-media],img,video,canvas,picture')&&s.parentElement.closest('section,article')&&s.offsetHeight<innerHeight*.5){const c=s.querySelectorAll('[data-scene-copy]');c.length&&gsap.fromTo(c,{autoAlpha:0,y:40},{autoAlpha:1,y:0,stagger:.12,duration:.9,ease:'power3.out',scrollTrigger:{trigger:s,start:'top 85%',once:true}});return}
   fill(s);const tl=gsap.timeline({scrollTrigger:{trigger:s,start:'top top',end:'+=140%',scrub:1.1,pin:true,anticipatePin:1}});const m=s.querySelector('[data-scene-media]'),c=s.querySelectorAll('[data-scene-copy]');m&&tl.fromTo(m,{scale:1.08},{scale:1,ease:'none'});tl.to({},{duration:1.2});c.length&&gsap.fromTo(c,{autoAlpha:0,y:40},{autoAlpha:1,y:0,stagger:.12,duration:.9,ease:'power3.out',scrollTrigger:{trigger:s,start:'top 75%',once:true}})});
 }
 const ft=$('[data-footer]');ft&&gsap.fromTo(ft,{yPercent:-12,autoAlpha:.85},{yPercent:0,autoAlpha:1,ease:'none',scrollTrigger:{trigger:ft,start:'top bottom',end:'top 45%',scrub:1}});
 if(pl){const bar=pl.querySelector('[data-preloader-bar]');const tl=gsap.timeline({onComplete:()=>{pl.remove();backstop()}});bar&&tl.fromTo(bar,{scaleX:0,transformOrigin:'left'},{scaleX:1,duration:.6});tl.to(pl,{yPercent:-100,duration:.7,ease:'power4.inOut'},'+=0.1')}
 if(FINE){
  A('[data-magnetic]').forEach(el=>{const k=Number(el.dataset.magnetic||.18),x=gsap.quickTo(el,'x',{duration:.45}),y=gsap.quickTo(el,'y',{duration:.45});
   el.addEventListener('pointermove',e=>{const r=el.getBoundingClientRect();x((e.clientX-r.left-r.width/2)*k);y((e.clientY-r.top-r.height/2)*k)});el.addEventListener('pointerleave',()=>{x(0);y(0)})});
  const cur=$('[data-cursor]');if(cur){const cx=gsap.quickTo(cur,'x',{duration:.35}),cy=gsap.quickTo(cur,'y',{duration:.35}),lab=cur.querySelector('[data-cursor-text]');
   addEventListener('pointermove',e=>{cx(e.clientX);cy(e.clientY)});A('[data-cursor-label]').forEach(t=>{t.addEventListener('pointerenter',()=>{if(lab)lab.textContent=t.dataset.cursorLabel;gsap.to(cur,{scale:1.75,duration:.35})});t.addEventListener('pointerleave',()=>{if(lab)lab.textContent='';gsap.to(cur,{scale:1,duration:.35})})})}
  A('[data-mouse]').forEach(s=>{const L=[...s.querySelectorAll('[data-depth]')].map(l=>({d:Number(l.dataset.depth||.04),x:gsap.quickTo(l,'x',{duration:.8}),y:gsap.quickTo(l,'y',{duration:.8})}));
   s.addEventListener('pointermove',e=>{const r=s.getBoundingClientRect(),X=e.clientX-r.left-r.width/2,Y=e.clientY-r.top-r.height/2;L.forEach(l=>{l.x(X*l.d);l.y(Y*l.d)})});s.addEventListener('pointerleave',()=>L.forEach(l=>{l.x(0);l.y(0)}))})
 }
 // refresh runs in creation order: a page pin made after this runtime's gallery pin, but above it, left the gallery
 // starting 1120px early, on top of the section before it (brutalist agency, breadth run 29) — sort by start first
 const rf=()=>{ScrollTrigger.sort();ScrollTrigger.refresh()};addEventListener('load',rf);document.fonts&&document.fonts.ready.then(rf);
};
const boot=()=>{sgInit=true;
 // html, body {height:100%; overflow-x:hidden}: overflow on both made body its own 600px scroll box, the document never
 // scrolled, so every scroll trigger and the capture stood still (slang, breadth run 63; dashboard run 56). When the
 // document cannot scroll but body holds the page in its own box, the document takes the scroll back
 {const d=document.documentElement,b=document.body,cs=b&&getComputedStyle(b);if(b&&/auto|scroll/.test(cs.overflowY)&&d.scrollHeight<=innerHeight+2&&b.scrollHeight>innerHeight*1.5)
  for(const e of [d,b])e.style.setProperty('height','auto','important'),e.style.setProperty('overflow-x','clip','important'),e.style.setProperty('overflow-y','visible','important')}
 // reduced-motion users get native scroll, never a smooth-scroll layer
 lenis=window.Lenis&&!matchMedia('(prefers-reduced-motion: reduce)').matches?new window.Lenis({lerp:.09}):null;
 if(lenis){lenis.on('scroll',ScrollTrigger.update);gsap.ticker.add(t=>lenis.raf(t*1000));gsap.ticker.lagSmoothing(0)}
 if(SKILL){try{cine()}catch(e){document.documentElement.classList.remove('has-motion');console.error('[sg] cine',e)}parked();addEventListener('load',parked);sgInit=false;return}
 // pinned chapter stories — declarative: data-chapters on the 100svh stage
 // owns pin + crossfade + rail. SG.storyTl is exposed so the page may append
 // per-beat subject/environment tweens at integer positions — it never needs
 // to construct the driver itself. Graft: models write chapter panels under
 // many class names — find the largest same-parent cluster of chapter-ish
 // elements, tag them data-beat, and claim the stage (nearest ancestor that
 // also holds non-chapter siblings like subject/rail) as data-chapters.
 // Runs BEFORE the generic passes so story children are excluded from
 // data-speed parallax / data-reveal — a fixed or stacked chapter is always
 // "intersecting", so generic passes would pin or light every chapter at once.
 if(!$('[data-chapters]')){
  const pat='[class*=chapter],[class*=beat],[data-beat]';
  const groups=new Map();
  document.querySelectorAll(pat).forEach(el=>{
   if(el.parentElement&&el.parentElement.closest(pat))return; // nested inside a chapter
   const p=el.parentElement;if(!p)return;groups.set(p,(groups.get(p)||[]).concat(el));
  });
  let grp=null;groups.forEach(g=>{if(g.length>=3&&(!grp||g.length>grp.length))grp=g});
  if(grp){
   grp.forEach(el=>{if(!el.hasAttribute('data-beat'))el.setAttribute('data-beat','')});
   // climb while the node holds ONLY chapter children; stop at the first
   // ancestor that also carries subject/rail siblings. MAIN needs a
   // story-ish name and no footer (a footer inside the pin is trapped).
   const storyish=/story|hero|scene|stage|pin|chapter|journey|experience/i;
   const ok=n=>n.tagName!=='MAIN'||storyish.test(n.id+' '+n.className);
   let t=grp[0].parentElement;
   while(t&&t!==document.body&&t!==document.documentElement){
    if([...t.children].some(c=>!grp.includes(c)&&!c.contains(grp[0]))&&ok(t)&&!t.querySelector(':scope > footer'))break;
    const p=t.parentElement;if(!p)break;t=p;
   }
   if(!t||t===document.body||t===document.documentElement||!ok(t))t=grp[0].parentElement;
   if(t)t.setAttribute('data-chapters','');
  }
 }
 // motion budget — decided at generation time, enforced here. The model
 // both under-annotates (no movement at all) and mis-annotates (reveal
 // gates on whole viewport-tall sections); this floor guarantees the
 // budget's movement without ever overriding an authored attribute.
 const BUD=document.documentElement.dataset.sgMotion||'standard';
 const inChapters=e=>e.closest('[data-chapters]');
 if(BUD!=='restrained'){
  let injected=0;
  $$('section').forEach(s=>{if(injected>=24||inChapters(s)||s.closest('nav,footer')||s.querySelector('[data-reveal]'))return;
   [...s.children].forEach(k=>{if(injected>=24||/^(NAV|FOOTER|SCRIPT|STYLE)$/.test(k.tagName))return;k.setAttribute('data-reveal','');injected++})});
  if(BUD==='cinematic'&&$$('[data-speed]').length<3){
   const speeds=['.3','.7','1.4'];
   [...document.querySelectorAll('img,figure,video,canvas')]
    .filter(el=>!inChapters(el)&&!el.closest('[data-reveal],[data-speed]')&&!el.closest('nav,footer')&&(el=>{const r=el.getBoundingClientRect();return r.height>160&&r.height<innerHeight*.8})(el))
    .slice(0,6).forEach((el,i)=>el.setAttribute('data-speed',speeds[i%3]));
  }
 }
 // above-the-fold content paints on load — a reveal gate on it just blanks
 // the hero; only elements still below the fold go through the observer
 const revealInView=()=>$$('[data-reveal]').forEach(e=>{if(e.classList.contains('sg-on'))return;const r=e.getBoundingClientRect();if(r.top<innerHeight*.96&&r.bottom>0)e.classList.add('sg-on')});
 revealInView();
 $$('[data-reveal]').forEach(e=>{if(!e.classList.contains('sg-on')&&!inChapters(e))io.observe(e)});
 // sweep — a dead gate must never leave a permanent void: any element in
 // view but not revealed (IO missed it, CSS hid it, driver died) lights up
 setInterval(()=>$$('[data-reveal]').forEach(e=>{if(!e.classList.contains('sg-on')){const r=e.getBoundingClientRect();if(r.top<innerHeight&&r.bottom>0)e.classList.add('sg-on')}}),1200);
 // hero choreography — the model never authors entrance timelines, so the
 // runtime plays one: media settles, headline rises (SplitText line masks
 // under cinematic), supporting copy staggers in. Skipped when the model
 // wrote its own gsap motion, for story-stage heroes, under reduced motion.
 const authored=[...document.querySelectorAll('script:not([src])')]
  .some(s=>!/window\.SG=SG|sgInit/.test(s.textContent||'')&&/gsap\.(to|from|fromTo|timeline)/.test(s.textContent||''));
 const heroChoreo=()=>{
  const inFold=el=>{const r=el.getBoundingClientRect();return r.top<innerHeight*.9&&r.bottom>0};
  const hero=(()=>{const c=document.querySelector('[class*=hero i],[id*=hero i]');if(c&&inFold(c)&&!inChapters(c))return c;
   const s=document.querySelector('main>section,body>section,main>div');return s&&inFold(s)&&!inChapters(s)?s:null})();
  if(!hero)return;
  const media=hero.querySelector('img,video,canvas');
  const head=hero.querySelector('h1,h2');
  const rest=[...hero.querySelectorAll('p,a,button,span,small')]
   .filter(el=>el!==head&&!(head&&head.contains(el))&&!(media&&(media.contains(el)||el.contains(media)))&&!(head&&el.contains(head))&&el.offsetParent&&el.getBoundingClientRect().top<innerHeight).slice(0,8);
  const targets=[media,head,...rest].filter(Boolean);
  if(!targets.length)return;
  gsap.set(targets,{transition:'none'});
  // fromTo with explicit visible end states — gsap.from() animates back to
  // the element's CURRENT computed style, so a model gate (opacity:0) would
  // animate 0→0 and the hero would stay blank
  const tl=gsap.timeline({defaults:{ease:'power3.out'}});
  if(media)tl.fromTo(media,{scale:1.12,autoAlpha:1},{scale:1,duration:BUD==='cinematic'?1.6:1.1},0);
  if(head){
   let lines=null;
   if(BUD==='cinematic'&&window.SplitText){try{lines=new SplitText(head,{type:'lines',mask:'lines'}).lines}catch(e){}}
   if(lines&&lines.length>1)tl.fromTo(lines,{yPercent:110,autoAlpha:0},{yPercent:0,autoAlpha:1,duration:1,stagger:.09},.12);
   else tl.fromTo(head,{y:40,autoAlpha:0},{y:0,autoAlpha:1,duration:1},.12);
  }
  if(rest.length)tl.fromTo(rest,{y:24,autoAlpha:0},{y:0,autoAlpha:1,duration:.8,stagger:.07},.4);
 };
 if((BUD==='standard'||BUD==='cinematic')&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&!authored)document.fonts?document.fonts.ready.then(heroChoreo).catch(()=>{}):heroChoreo();
 // ── model-authored motion primitives ───────────────────────────────────────
 // The generator never writes GSAP. It marks an element data-sg-m="<verb>" and
 // this performs it. That split is the whole point: the model keeps authorship
 // of WHICH moment, WHERE, and over WHAT content (so sites stay bespoke), while
 // the runtime owns whether it renders — which is where every page-breaking
 // bug we have hit so far actually lived.
 const REDUCED=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const PRIM={};
 // $$ is document-scoped and single-arg; primitives must stay inside their element
 const sc=(s,r)=>[...(r||document).querySelectorAll(s)];
 const vis=els=>{for(const e of els)if(e)gsap.set(e,{clearProps:'opacity,transform,visibility',opacity:1})};
 const calm=els=>{for(const e of els)if(e&&e.style)e.style.transition='none'};
 const secs=v=>{const n=parseFloat(v);return isNaN(n)?1.2:Math.min(6,Math.max(.15,n))};
 // run now if already in view, else when it scrolls in
 const when=(el,fn,start)=>{const r=el.getBoundingClientRect();
  if(r.top<innerHeight&&r.bottom>0)fn();else ScrollTrigger.create({trigger:el,start:start||'top 82%',once:true,onEnter:fn})};
 // a scrub ends inside the page (clamp): a latency line in a dashboard's last section never reached 'bottom 60%' and stayed
 // a tiny arc (breadth run 109); the start stays free so a scrubbed hero is not blank at load
 PRIM.draw=el=>{const P=sc('path,line,polyline,circle,rect',el).filter(n=>n.closest('svg'));
  if(!P.length)return;calm(P);
  const d=secs(el.dataset.sgDur);
  if(REDUCED)return vis(P);
  if(!window.DrawSVGPlugin)return vis(P);
  when(el,()=>{try{gsap.fromTo(P,{drawSVG:'0%'},{drawSVG:'100%',duration:d,
   stagger:+(el.dataset.sgStagger||.08),ease:el.dataset.sgEase||'power2.inOut',
   scrollTrigger:el.dataset.sgScrub?{trigger:el,scrub:true,start:'top 85%',end:'clamp(bottom 60%)'}:undefined})}
   catch(e){vis(P)}})};
 PRIM.morph=el=>{const from=sc('[data-sg-morph-to]',el);if(from.length<1)return;
  const a=from[0],b=from[1];if(!b)return;calm([a,b]);
  if(REDUCED||!window.MorphSVGPlugin)return vis([a,b]);
  when(el,()=>{try{gsap.to(a,{morphSVG:b,duration:secs(el.dataset.sgDur),ease:'power2.inOut',
   scrollTrigger:el.dataset.sgScrub?{trigger:el,scrub:true,start:'top 85%',end:'clamp(bottom 60%)'}:undefined})}
   catch(e){vis([a,b])}})};
 // SplitText mask reveal — the Webflow-signature line/word/char mask
 PRIM.mask=el=>{if(REDUCED||!window.SplitText)return vis([el]);
  const type=el.dataset.sgMask||'lines';let parts=null;
  try{parts=new SplitText(el,{type,mask:type,linesClass:'sg-ln'}).lines||new SplitText(el,{type}).lines}catch(e){}
  const P=parts&&parts.length?(type==='chars'?parts:parts):null;
  if(!P||!P.length)return;
  calm(P);
  when(el,()=>{try{gsap.fromTo(P,{yPercent:105,autoAlpha:0},{yPercent:0,autoAlpha:1,
   duration:secs(el.dataset.sgDur),stagger:+(el.dataset.sgStagger||.06),
   ease:el.dataset.sgEase||'expo.out',
   scrollTrigger:el.dataset.sgScrub?{trigger:el,scrub:true,start:'top 90%',end:'clamp(top 45%)'}:undefined})}
   catch(e){vis(P)}})};
 PRIM.path=el=>{const p=el.dataset.sgPath&&document.querySelector(el.dataset.sgPath);
  if(!p||REDUCED||!window.MotionPathPlugin)return;
  when(el,()=>{try{gsap.fromTo(el,{autoAlpha:1},{motionPath:{path:p,align:p,alignOrigin:[.5,.5],autoRotate:el.dataset.sgRotate!=='false'},
   duration:secs(el.dataset.sgDur),ease:'power1.inOut'})}catch(e){vis([el])}})};
 // staggered reveal of a container's children — the generic workhorse
 PRIM.sweep=el=>{const K=[...el.children];if(!K.length)return;calm(K);
  if(REDUCED)return vis(K);
  when(el,()=>{try{gsap.fromTo(K,{y:+(el.dataset.sgY||26),autoAlpha:0},
   {y:0,autoAlpha:1,duration:secs(el.dataset.sgDur),stagger:+(el.dataset.sgStagger||.07),
    ease:el.dataset.sgEase||'power3.out'})}catch(e){vis(K)}})};
 // the target under another name: data-sg-m="count" data-sg-val="1240" stayed at its 0 placeholder above a full job list
 // (job board, breadth run 80). Without data-sg-count, the first other numeric data-sg-* that is not an option counts, to
 // the decimals it is written with: 37.55 counted to 38 (dashboard, run 77)
 PRIM.count=el=>{const raw=String(el.dataset.sgCount??(Object.entries(el.dataset).find(([k,v])=>/^sg/.test(k)&&!/^sg(?:M|Dur|Fmt|Ease|Stagger|Scrub|Delay|X|Y)$/.test(k)&&isFinite(parseFloat(v)))||[])[1]),end=parseFloat(raw);if(isNaN(end))return;
  const dp=el.dataset.sgFmt==='f'?1:el.dataset.sgCount===undefined?(raw.trim().split('.')[1]||'').length:0;
  if(REDUCED)return el.textContent=String(end);
  const o={v:0};when(el,()=>gsap.to(o,{v:end,duration:secs(el.dataset.sgDur||1.6),ease:'power2.out',
   onUpdate:()=>el.textContent=dp?o.v.toFixed(dp):Math.round(o.v).toLocaleString?.()??o.v}),'top 85%')};
 $$('[data-sg-m]').forEach(el=>{const fn=PRIM[el.dataset.sgM];if(fn)try{fn(el)}catch(e){}});
 $$('[data-count]').forEach(el=>{const end=parseFloat(el.dataset.count);if(!isFinite(end))return; /* data-count="val" tweened "$124,500" to NaN (breadth run 54) */ ScrollTrigger.create({trigger:el,start:'top 85%',once:true,onEnter:()=>{const o={v:0};gsap.to(o,{v:end,duration:1.6,ease:'power2.out',onUpdate:()=>el.textContent=(el.dataset.fmt==='f'?o.v.toFixed(1):Math.round(o.v)).toLocaleString?.()??o.v})}})});
 $$('[data-speed]').forEach(el=>{if(inChapters(el))return;const sp=parseFloat(el.dataset.speed||'.5');const r=el.getBoundingClientRect();
  if(r.height>innerHeight*.85)return; // a shifted viewport-tall slab exposes the void behind it — never parallax full-height sections
  const above=r.top<innerHeight*.9; // already at the fold on load: anchor to its own top so nothing is displaced at scroll 0
  gsap.to(el,{y:()=>(1-sp)*innerHeight*.5,ease:'none',scrollTrigger:{trigger:el.closest('section,div')||el,start:above?'top top':'top bottom',end:'bottom top',scrub:.5}})});
 $$('[data-marquee]').forEach(el=>{const dir=el.dataset.marquee==='r'?1:-1;gsap.to(el,{xPercent:dir*30,ease:'none',scrollTrigger:{trigger:el.parentElement,start:'top bottom',end:'bottom top',scrub:.6}})});
 $$('[data-tilt]').forEach(el=>{el.addEventListener('mousemove',e=>{const r=el.getBoundingClientRect();gsap.to(el,{rotateX:-((e.clientY-r.top)/r.height-.5)*10,rotateY:((e.clientX-r.left)/r.width-.5)*10,transformPerspective:900,duration:.4})});el.addEventListener('mouseleave',()=>gsap.to(el,{rotateX:0,rotateY:0,duration:.8}))});
 $$('[data-scramble]').forEach(el=>{const orig=el.textContent;let iv;el.addEventListener('mouseenter',()=>{let i=0;clearInterval(iv);iv=setInterval(()=>{el.textContent=orig.split('').map((c,j)=>j<i?c:'░▒▓<>#@%&'[Math.random()*7|0]).join('');if(i++>orig.length){clearInterval(iv);el.textContent=orig}},24)})});
 $$('[data-chapters]').forEach(track=>{
  // nav/indicator siblings (chapter-nav, beat-dots…) match the chapter-ish
  // patterns and get grafted data-beat — they are chrome, not beats. Media
  // elements with grafted/emitted data-beat (subject img swallowed a sibling
  // tag's attrs) aren't chapters either.
  const chs=[...track.querySelectorAll('.chapter,.beat,[data-beat]')]
   .filter(c=>!/nav|dot|rail|indicator|progress|hud/i.test(c.className||'')&&!/^(IMG|SVG|VIDEO|CANVAS|PICTURE)$/.test(c.tagName));
  if(!chs.length)return;
  // model CSS often gives .chapter a slow transition:opacity ~1s for its
  // own driver — every scrubbed gsap autoAlpha re-triggers it, leaving copy
  // seconds behind the beat. The runtime drives chapter opacity; kill the
  // transition on chapter roots (descendant reveal transitions unaffected).
  gsap.set(chs,{transition:'none'});
  const dots=[...document.querySelectorAll('[data-rail]>*,[class*=rail]>*,[id*=rail]>*')];
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){chs.forEach(c=>{c.style.position='relative';c.style.opacity='1';c.style.transform='none';c.style.visibility='visible'});return}
  // .active is the near-universal gate class models wire their chapter CSS to
  // (.chapter-content{opacity:0} .active{opacity:1}) — toggle it alongside
  // sg-on so a grafted story still lights its copy when the driver's dead.
  // chapter counters ("Chapter 1/7") were meant for the model's dead driver —
  // mark() owns them now.
  const counter=[...track.querySelectorAll('div,span')].find(e=>/^\\s*chapter\\s*\\d+\\s*\\/\\s*\\d+\\s*$/i.test(e.textContent||''));
  const mark=i=>{chs.forEach((c,j)=>{const on=j===i;c.classList.toggle('sg-on',on);c.classList.toggle('active',on);
    [...c.children].forEach(k=>{k.classList.toggle('sg-on',on);k.classList.toggle('active',on)})});
   if(counter)counter.textContent=counter.textContent.replace(/\\d+(?=\\s*\\/)/,String(i+1));
   dots.forEach((d,j)=>{d.classList.toggle('sg-on',j===i);d.classList.toggle('active',j===i);d.classList.toggle('sg-done',j<i)})};
  // layout probe first — chapters inside a sticky/fixed container mean the
  // model built a scrolly idiom; the sticky element is the real stage.
  const stickyEl=(()=>{for(let p=chs[0].parentElement;p&&p!==track;p=p.parentElement){const pos=getComputedStyle(p).position;if(pos==='sticky'||pos==='fixed')return p}
   // graft may tag the sticky stage itself as the track — check it too
   const tp=getComputedStyle(track).position;return tp==='sticky'||tp==='fixed'?track:null})();
  // subject: #subject first, then a non-chapter stage child, then the largest
  // svg/img under the stage not inside a chapter (models name it freely —
  // glyph-float, heroLight, lampHead…).
  const scope=stickyEl||track;
  const subj=scope.querySelector('#subject,[id*=subject],[class*=subject]')
   ||[...scope.children].find(el=>!chs.includes(el)&&!el.contains(chs[0])&&!/rail|chapter|beat/i.test(el.className||'')&&el.tagName!=='ARTICLE')
   ||[...scope.querySelectorAll('svg,img')].filter(el=>!chs.some(c=>c.contains(el))&&!el.closest('[class*=rail],[id*=rail],[class*=nav],nav'))
     .sort((a,b)=>b.getBoundingClientRect().width*b.getBoundingClientRect().height-a.getBoundingClientRect().width*a.getBoundingClientRect().height)[0]||null;
  // glow vocabulary — models hide light layers many ways (opacity-0 class,
  // SVG opacity attr, wrapper). Target matches AND their descendants so the
  // declared value actually reaches the painted element.
  const glowSet=new Set();
  track.querySelectorAll('[id*=glow],[class*=glow],[id*=beam],[class*=beam],[id*=light],[class*=light],[id*=bulb],[class*=bulb],[id*=cone],[class*=cone],[id*=halo],[class*=halo],[id*=ray],[class*=ray],[id*=flare],[class*=flare]').forEach(g=>{glowSet.add(g);g.querySelectorAll('*').forEach(k=>glowSet.add(k))});
  const glows=[...glowSet];
  // same lag fix as chapters — authored CSS transitions on subject/glow
  // (.hero-obj{transition:transform .6s}, .glow{transition:opacity .6s})
  // re-trigger on every scrubbed tween and drag seconds behind.
  if(subj)gsap.set(subj,{transition:'none'});
  if(glows.length)gsap.set(glows,{transition:'none'});
  // stage luminance — drives warm ambient swell on dark stages
  const _bgm=getComputedStyle(track).backgroundColor.match(/[\d.]+/g);
  const stageLum=_bgm?(+_bgm[0]*.299+ +_bgm[1]*.587+ +_bgm[2]*.114)/255:1;
  // a hand-authored img subject has hard photo edges — feather it into the
  // stage. (no blend here: multiply on a dark stage sinks dark products)
  const subjImg=subj&&(subj.tagName==='IMG'?subj:subj.querySelector&&subj.querySelector('img'));
  if(subjImg&&!subjImg.style.maskImage){const m='radial-gradient(ellipse 82% 82% at 50% 50%,black 52%,transparent 76%)';subjImg.style.maskImage=subjImg.style.webkitMaskImage=m}
  // per-beat direction — two vocabularies: data-beat-bg/-subject/-glow and
  // the model-invented data-beat="glow:.4,pose:-10,scale:1.05,bg:#222".
  const kv=s=>Object.fromEntries(s.split('|').map(p=>p.split(':')).map(([k,v])=>[k.trim(),isNaN(+v)?v.trim():+v]));
  const fx=(c,go)=>{const d=c.dataset||{};
   if(d.beatBg)go(track,{backgroundColor:d.beatBg});
   if(subj&&d.beatSubject)go(subj,kv(d.beatSubject));
   if(d.beatGlow&&glows.length)go(glows,{opacity:+d.beatGlow});
   if(d.beat&&d.beat.includes(':'))d.beat.split(',').forEach(pair=>{const[k,v]=pair.split(':').map(x=>x&&x.trim());if(!k||v==null)return;
    if(k==='glow'){if(glows.length)go(glows,{opacity:+v})}
    else if(k==='pose'){if(subj)go(subj,{rotate:+v})}
    else if(k==='bg')go(track,{backgroundColor:v});
    else if(subj)go(subj,{[k]:isNaN(+v)?v:+v})});
  };
  const declared=chs.some(c=>{const d=c.dataset||{};return d.beatBg||d.beatSubject||d.beatGlow||(d.beat||'').includes(':')});
  const poses=[{rotate:-6,xPercent:-6,scale:1.04},{rotate:5,xPercent:6,scale:1},{rotate:0,yPercent:-6,scale:1.1},{rotate:-3,xPercent:0,scale:1},{rotate:6,yPercent:4,scale:1.06},{rotate:0,yPercent:-4,scale:1.12}];
  // STICKY-STAGE layout — chapters live inside a sticky/fixed container that
  // a tall flowed ancestor scrolls past (the classic scrolly idiom). The
  // sticky is the stage; the tall ancestor is the scrub track. Chapters
  // never transit the viewport so per-chapter triggers would never fire —
  // stack them in the stage and drive one scrubbed timeline instead.
  const tallA=el=>{for(let p=el;p&&p!==document.body;p=p.parentElement)if(p.scrollHeight>innerHeight*1.5)return p;return null};
  // FIXED-OVERLAY idiom — the story section itself is position:fixed, covering
  // the viewport with chapters stacked inside. It never scrolls, so pinning
  // is meaningless: the model's plan was "story owns the opening scroll, then
  // lifts". Drive beats over ~100vh each, then hide the overlay so the real
  // page beneath flows on. Scroll back restores it.
  if(getComputedStyle(track).position==='fixed'){
   gsap.set(track,{inset:0,width:'100%',height:'100svh',overflow:'hidden'});
   // fixed overlays remove themselves from flow — if the page has no scroll
   // room left, inject it so the scrub window is real.
   if(document.documentElement.scrollHeight<chs.length*innerHeight){
    const sp=document.createElement('div');sp.setAttribute('aria-hidden','true');
    sp.style.height=((chs.length+1)*100)+'svh';document.body.appendChild(sp);
   }
   chs.forEach(c=>{gsap.set(c,{position:'absolute',top:0,left:0,right:0,bottom:0});
    for(let p=c.parentElement;p&&p!==track;p=p.parentElement)
     if(getComputedStyle(p).position!=='static')gsap.set(p,{position:'absolute',top:0,left:0,right:0,bottom:0})});
   gsap.set(chs[0],{autoAlpha:1});chs.forEach((c,i)=>{if(i)gsap.set(c,{autoAlpha:0,y:40})});
   const tl=gsap.timeline({onUpdate:()=>mark(Math.min(chs.length-1,Math.round(tl.time()))),scrollTrigger:{start:0,end:'+='+chs.length*innerHeight,scrub:1,
    onLeave:()=>gsap.set(track,{autoAlpha:0,pointerEvents:'none'}),
    onEnterBack:()=>gsap.set(track,{autoAlpha:1,pointerEvents:''})}});
   chs.forEach((c,i)=>{if(!i)return;tl.to(chs[i-1],{autoAlpha:0,y:-40,duration:.22,ease:'power1.in'},i-.72).to(c,{autoAlpha:1,y:0,duration:.32,ease:'power1.out'},i-.55)});
   chs.forEach((c,i)=>fx(c,(t,p)=>i?tl.to(t,{...p,duration:.9},i):gsap.set(t,p)));
   if(!declared)chs.forEach((c,i)=>{if(!i)return;
    if(subj)tl.to(subj,{...poses[(i-1)%poses.length],duration:.9},i);
    if(glows.length)tl.to(glows,{opacity:i%2?.45:.9,duration:.9},i)});
   mark(0);
   if(window.SG){window.SG.storyTl=tl;window.SG.storyBeats=chs;try{window.SG.story?.(tl)}catch(e){}}
   return;
  }
  const scrollEl=stickyEl&&tallA(stickyEl.parentElement);
  if(scrollEl){
   // ScrollTrigger pins the stage over the tall wrapper — model sticky math
   // (e.g. top-1/2 of a 400vh parent) is unreliable across viewports.
   gsap.set(stickyEl,{position:'relative',top:0,y:0,yPercent:0,height:'100svh',width:'100%',overflow:'hidden'});
   chs.forEach(c=>{gsap.set(c,{position:'absolute',top:0,left:0,right:0,bottom:0});
    for(let p=c.parentElement;p&&p!==stickyEl;p=p.parentElement)
     if(getComputedStyle(p).position!=='static')gsap.set(p,{position:'absolute',top:0,left:0,right:0,bottom:0})});
   gsap.set(chs[0],{autoAlpha:1});chs.forEach((c,i)=>{if(i)gsap.set(c,{autoAlpha:0,y:40})});
   const tl=gsap.timeline({onUpdate:()=>mark(Math.min(chs.length-1,Math.round(tl.time()))),scrollTrigger:{trigger:scrollEl,start:'top top',end:'bottom bottom',pin:stickyEl,pinSpacing:false,scrub:1}});
   // pinSpacing:false + the element's DOM position at the wrapper top means
   // release snaps it offscreen — no ghost, no fade needed.
   chs.forEach((c,i)=>{if(!i)return;tl.to(chs[i-1],{autoAlpha:0,y:-40,duration:.22,ease:'power1.in'},i-.72).to(c,{autoAlpha:1,y:0,duration:.32,ease:'power1.out'},i-.55)});
   chs.forEach((c,i)=>fx(c,(t,p)=>i?tl.to(t,{...p,duration:.9},i):gsap.set(t,p)));
   if(!declared)chs.forEach((c,i)=>{if(!i)return;
    if(subj)tl.to(subj,{...poses[(i-1)%poses.length],duration:.9},i);
    if(glows.length)tl.to(glows,{opacity:i%2?.45:.9,duration:.9},i)});
   mark(0);
   if(window.SG){window.SG.storyTl=tl;window.SG.storyBeats=chs;try{window.SG.story?.(tl)}catch(e){}}
   return;
  }
  // FLOWED layout — the model built a tall scrolly where chapters are in
  // NORMAL FLOW inside a >1.5 viewport container (they transit the viewport
  // as you scroll). Honor it: no pin, no restack — per-chapter triggers
  // light copy + apply beat direction. Absolute/fixed chapters are stacked
  // by design → pinned mode regardless of container height.
  const inFlow=chs.every(c=>{const p=getComputedStyle(c).position;return p==='static'||p==='relative'});
  const flowed=inFlow&&(track.scrollHeight>innerHeight*1.6||chs.some(c=>{for(let p=c.parentElement;p&&p!==track;p=p.parentElement){if(p.scrollHeight>innerHeight*1.6)return true}return false}));
  if(flowed){
   // models use position:fixed for the subject/rail layer — but fixed never
   // releases, so the lamp floats over the spec sheet and footer. Scope it:
   // hidden until the story enters, hidden again once it leaves.
   [...track.querySelectorAll('*')].forEach(el=>{
    if(el===track||chs.includes(el)||chs.some(c=>c.contains(el)))return;
    if(getComputedStyle(el).position!=='fixed')return;
    gsap.set(el,{autoAlpha:0});
    ScrollTrigger.create({trigger:track,start:'top bottom',end:'bottom top',
     onToggle:s=>gsap.to(el,{autoAlpha:s.isActive?1:0,duration:.4,overwrite:'auto'})});
   });
  const go=(t,p)=>gsap.to(t,{...p,duration:.8,overwrite:'auto'});
  // flowed chapter roots transit the viewport — hiding one (model CSS,
  // Tailwind opacity-0 utility) blanks a whole screen and class toggles
  // can't beat utilities in the cascade. Roots stay visible inline; the
  // copy inside still animates through mark()'s gate classes + fx.
  chs.forEach(c=>gsap.set(c,{opacity:1,visibility:'visible',clearProps:'transform'}));
  // authored inner gates (.chapter-content{opacity:0} etc.) were meant for
  // the model's own scroll driver, which the story guard swallowed — light
  // them once; data-reveal children keep their observer-owned entrance
  chs.forEach(c=>[...c.querySelectorAll('*')].forEach(k=>{
   if(k.hasAttribute('data-reveal')||k.closest('[data-reveal]'))return;
   if(getComputedStyle(k).position!=='static')return;
   if(getComputedStyle(k).opacity==='0')gsap.set(k,{opacity:1,visibility:'visible'})}));
  chs.forEach((c,i)=>ScrollTrigger.create({trigger:c,start:'top 62%',end:'bottom 38%',
    onEnter:()=>{mark(i);fx(c,go);if(!declared){if(subj)go(subj,poses[i%poses.length]);if(glows.length)go(glows,{opacity:i%2?.45:.9})}},
    onEnterBack:()=>{mark(i);fx(c,go);if(!declared){if(subj)go(subj,poses[i%poses.length]);if(glows.length)go(glows,{opacity:i%2?.45:.9})}}}));
   mark(0);fx(chs[0],(t,p)=>gsap.set(t,p));
   return;
  }
  gsap.set(track,{position:'relative',height:'100svh',overflow:'hidden'});
  // absolute-stacked panels; the ACTIVE chapter stays clickable (autoAlpha
  // hides the rest) so in-chapter CTAs still work. Chapters nested in a
  // flowed wrapper collapse it to zero height and land below the fold —
  // flatten every positioned ancestor up to the track so panels fill the
  // stage they pin against.
  chs.forEach(c=>{gsap.set(c,{position:'absolute',top:0,left:0,right:0,bottom:0});
   for(let p=c.parentElement;p&&p!==track;p=p.parentElement)
    if(getComputedStyle(p).position!=='static')gsap.set(p,{position:'absolute',top:0,left:0,right:0,bottom:0})});
  gsap.set(chs[0],{autoAlpha:1});chs.forEach((c,i)=>{if(i)gsap.set(c,{autoAlpha:0,y:40})});
  const tl=gsap.timeline({onUpdate:()=>mark(Math.min(chs.length-1,Math.round(tl.time()))),scrollTrigger:{trigger:track,start:'top top',end:'+='+chs.length*120+'%',pin:true,scrub:1}});
  // fast transition at each beat boundary, then HOLD at full opacity — a
  // duration-1 fade means the chapter never sits readable before exiting.
  chs.forEach((c,i)=>{if(!i)return;tl.to(chs[i-1],{autoAlpha:0,y:-40,duration:.22,ease:'power1.in'},i-.72).to(c,{autoAlpha:1,y:0,duration:.32,ease:'power1.out'},i-.55)});
  // per-beat direction on the scrubbed timeline + drawn callouts
  chs.forEach((c,i)=>{
   fx(c,(t,p)=>i?tl.to(t,{...p,duration:.9},i):gsap.set(t,p));
   [...c.querySelectorAll('[data-draw],[class*=callout] path,[class*=callout] line,[class*=callout] polyline,[class*=marker] path')].forEach(el=>{
    const t=el.matches&&el.matches('path,line,polyline,circle,polygon,rect')?el:el.querySelector('path,line,polyline,circle');
    if(!t||!t.getTotalLength)return;const L=t.getTotalLength();
    gsap.set(t,{strokeDasharray:L,strokeDashoffset:L});tl.to(t,{strokeDashoffset:0,duration:.8,ease:'none'},i+.15);
   });
  });
  // default art direction — when no beat attrs exist at all, the scene still
  // shifts every beat: alternating subject poses + light breathing + (on dark
  // stages) a warm ambient swell that replays the lighting shifts of a
  // directed story. Keeps an undirected emission from sitting frozen.
  if(!declared){
   let amb=null;
   if(stageLum<.5){amb=document.createElement('div');
    amb.style.cssText='position:absolute;inset:0;pointer-events:none;mix-blend-mode:screen;background:radial-gradient(60% 60% at 60% 45%,rgba(255,170,80,.55),transparent 70%)';
    track.prepend(amb);gsap.set(amb,{opacity:.15})}
   chs.forEach((c,i)=>{if(!i)return;
    if(subj)tl.to(subj,{...poses[(i-1)%poses.length],duration:.9},i);
    if(glows.length)tl.to(glows,{opacity:i%2?.45:.9,duration:.9},i);
    if(amb)tl.to(amb,{opacity:i%2?.15:.55,xPercent:i%2?-12:12,duration:.9},i)});
  }
  // continuous drift only when nothing else poses the subject.
  const posed=!declared||chs.some(c=>{const d=c.dataset||{};return d.beatSubject||(d.beat||'').includes('pose:')});
  if(subj&&!posed)tl.to(subj,{yPercent:-3,rotate:1.5,duration:chs.length,ease:'none'},0);
  // the runtime owns this pin — a page script that still registers its own
  // ScrollTrigger on the same track double-pins and fights the crossfade.
  // load fires after every page script: kill any foreign driver on this track.
  const sweep=()=>ScrollTrigger.getAll().forEach(st=>{if(st!==tl.scrollTrigger&&(st.trigger===track||st.vars?.trigger===track||st.vars?.trigger==='#'+track.id))st.kill()});
  setTimeout(sweep);addEventListener('load',sweep);
  mark(0);
  if(window.SG){window.SG.storyTl=tl;window.SG.storyBeats=chs;try{window.SG.story?.(tl)}catch(e){}}
 });
 sgInit=false;
};
document.readyState==='loading'?addEventListener('DOMContentLoaded',boot):boot();
// three.js — lazy module imports; scene authored by the page, plumbing here
const SG={
 gsap,ScrollTrigger,$,$$,
 get lenis(){return lenis},
 three:()=>import('three'),
 addon:p=>import('three/addons/'+p),
 postFX:async(renderer,scene,camera,{strength=.55,radius=.4,threshold=.25}={})=>{
   const [{EffectComposer},{RenderPass},{UnrealBloomPass},{OutputPass}]=await Promise.all([
     import('three/addons/postprocessing/EffectComposer.js'),import('three/addons/postprocessing/RenderPass.js'),
     import('three/addons/postprocessing/UnrealBloomPass.js'),import('three/addons/postprocessing/OutputPass.js')]);
   const dpr=Math.min(devicePixelRatio,2),rt=new (await import('three')).WebGLRenderTarget(innerWidth*dpr,innerHeight*dpr,{samples:4});
   const composer=new EffectComposer(renderer,rt);composer.setPixelRatio(dpr);composer.setSize(innerWidth,innerHeight);
   composer.addPass(new RenderPass(scene,camera));composer.addPass(new UnrealBloomPass(new (await import('three')).Vector2(innerWidth,innerHeight),strength,radius,threshold));composer.addPass(new OutputPass());
   return composer;},
 points:async({count=8000,size=.025,palette=['#ffffff'],spread=[80,50,40],clump=8}={})=>{
   const THREE=await import('three');
   const pos=new Float32Array(count*3),col=new Float32Array(count*3),vel=new Float32Array(count);
   const C=palette.map(h=>new THREE.Color(h));
   for(let i=0;i<count;i++){const k=i%clump,cl=(i/clump|0)%clump;
    pos[i*3]=Math.sin(cl*2.4)*spread[0]*.4+(Math.random()-.5)*spread[0]*.55;
    pos[i*3+1]=(Math.random()-.5)*spread[1];
    pos[i*3+2]=Math.cos(cl*2.4)*spread[2]*.4+(Math.random()-.5)*spread[2]*.55;
    const c=Math.random()<.82?new THREE.Color(1,1,1).multiplyScalar(.4+Math.random()*.6):C[k%C.length];
    col.set([c.r,c.g,c.b],i*3);vel[i]=.2+Math.random()*.9;}
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('color',new THREE.BufferAttribute(col,3));
   const cv=document.createElement('canvas');cv.width=cv.height=64;const cx2=cv.getContext('2d');
   const gr=cx2.createRadialGradient(32,32,0,32,32,32);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.4,'rgba(255,255,255,.4)');gr.addColorStop(1,'rgba(255,255,255,0)');
   cx2.fillStyle=gr;cx2.fillRect(0,0,64,64);
   const m=new THREE.PointsMaterial({size,vertexColors:true,map:new THREE.CanvasTexture(cv),transparent:true,opacity:.9,blending:THREE.AdditiveBlending,depthWrite:false});
   return {points:new THREE.Points(g,m),vel,geo:g};},
};
// a slipped unit (1rem 1.2fr for 1fr 1.2fr) collapses a copy column to a sliver: one word per line, the heading spills under its
// neighbour (portfolio contact, run 16). Narrow marker/icon tracks hold no headings or paragraphs, so they are left alone.
// The opposite: 1fr is minmax(auto,1fr), so a wide min-content child blows the tracks past the grid (3 × 608px in a 1200px
// container, sneakers run 18): the last column is clipped off-screen and the next section paints over the taller rows.
// Deliberate horizontal scrollers (overflow-x, tracks, marquees) are left alone.
// Runs at DOMContentLoaded too: on a slow-loading page the load-time backstop reflowed it hundreds of px after first paint
// A button-styled link left display:inline paints its vertical padding and shadow over the line above without taking
// the space (conference CTA covering its lede, run 23): painted, padded inline links and buttons become inline-block
const sliver=()=>{let hit=false;document.querySelectorAll('a,button').forEach(a=>{const cs=getComputedStyle(a);
  if(cs.display!=='inline'||parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom)<=8)return;
  if(!/rgba\\(0, 0, 0, 0\\)|transparent/.test(cs.backgroundColor)||cs.backgroundImage!=='none'||parseFloat(cs.borderTopWidth)>0){a.style.display='inline-block';hit=true}});
 if(innerWidth>760)document.querySelectorAll('body *').forEach(g=>{const cs=getComputedStyle(g);if(cs.display!=='grid'||g.getBoundingClientRect().width<400)return;
  // auto-fit reports its collapsed empty tracks as 0px: they and their gutters take no space
  const tr=cs.gridTemplateColumns.split(' ').map(parseFloat),live=tr.filter(x=>x>0),inner=g.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
  const blown=live.length>1&&live.reduce((a,b)=>a+b,0)+(parseFloat(cs.columnGap)||0)*(live.length-1)>inner+4&&!/auto|scroll/.test(cs.overflowX+getComputedStyle(g.parentElement).overflowX)&&!g.closest('[data-htrack],[data-hgallery],[data-marquee]');
  if(blown||[...g.children].some(k=>k.getBoundingClientRect().width<48&&k.querySelector('h1,h2,h3,p')&&(k.textContent||'').trim().length>40)){g.style.gridTemplateColumns='repeat('+tr.length+',minmax(0,1fr))';hit=true}});
 // a measure written in the wrong unit: max-width:20px for 20ch stacked a 3.5rem manifesto one word per line down three
 // screens (charity, breadth run 69). A copy block narrower than three of its own letters' heights reads the number as ch
 document.querySelectorAll('p,h1,h2,h3,h4,h5,h6,blockquote,li').forEach(e=>{const cs=getComputedStyle(e),m=/^[\\d.]+px$/.test(cs.maxWidth)?parseFloat(cs.maxWidth):0;
  if(!m||m>=parseFloat(cs.fontSize)*3||!/^horizontal/.test(cs.writingMode)||(e.textContent||'').trim().split(/\\s+/).length<4)return;e.style.maxWidth=m+'ch';hit=true});return hit};
document.readyState==='loading'?addEventListener('DOMContentLoaded',sliver):sliver();
// a listing that reads "Showing 0" with nothing filtered: the first render skipped the filter pass (job board init()
// called render() before applyFilters(), run 24). A neutral input event on the empty search fields runs that pass.
// Gated on a zero count (2 of 364 saved pages, both broken job boards); selects are left alone, their change may navigate
// or a headed table with no body rows: a typed search seeded with the category sentinel ('all') matched no product name
// (dashboard, breadth run 39)
// …or a board opening on its own empty state beside a clear button: the seed state filtered by "Engineering", a tag no
// job carried, and the page read "No jobs found matching your criteria" (job board, breadth run 72) — pressed once. Only a clear/reset of
// filters, search or all: a form's "Clear draft" is never pressed
const zero=()=>{if(/\\bno\\s+(?:\\w+\\s+){0,3}(?:found|match)/i.test(document.body.innerText)){const c=[...document.querySelectorAll('button,a')].find(b=>b.offsetParent&&/^\\s*(?:clear|reset)(?:\\s+all)?(?:\\s+(?:filters?|search|selections?))?\\s*$/i.test(b.textContent||''));if(c){c.click();return}}
 if(!/\\b[Ss]howing\\s+0\\b|(^|\\s)0\\s+(results?|jobs?|listings?|roles?|properties|homes|matches)\\b/.test(document.body.innerText)&&![...document.querySelectorAll('table')].some(t=>t.querySelector('thead th')&&t.tBodies.length&&![...t.tBodies].some(b=>b.rows.length)))return;
 document.querySelectorAll('input[type=search],input[type=text],input:not([type])').forEach(e=>{if(!e.value)e.dispatchEvent(new Event('input',{bubbles:true}))})};
// a minimum filter parked at its top: "Min Salary (k)" opened at 200 of 0–200, every role paid less and the board listed
// none under "Open Roles 0" (job board, breadth run 84). A range labelled min at its max, or max at its min, moves to its
// open end and fires input and change, so the page's own handler renders with it. The label is a claim, the code decides: a
// board labelled its slider "Min" and filtered salary <= value, and 269 elements fell to 80 (job board, run 57). A move that
// leaves the page with fewer elements goes back
const pin=()=>document.querySelectorAll('input[type=range]').forEach(e=>{const t=[e.id,e.name,e.getAttribute('aria-label'),...[...(e.labels||[])].map(l=>l.textContent),e.previousElementSibling&&e.previousElementSibling.textContent].join(' '),
  lo=e.min===''?0:+e.min,hi=e.max===''?100:+e.max,v=+e.value,is=w=>new RegExp('(?:^|[^a-zA-Z])['+w[0]+w[0].toUpperCase()+']'+w.slice(1)+'(?:imum)?(?![a-z])|[a-z]'+w[0].toUpperCase()+w.slice(1)+'(?![a-z])').test(t);
  const to=!(hi>lo)?null:is('min')&&v>=hi?lo:is('max')&&v<=lo?hi:null;if(to===null)return;
  const n=()=>document.body.getElementsByTagName('*').length,set=x=>{e.value=String(x);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))},n0=n();
  set(to);setTimeout(()=>{if(n()<n0)set(v)},60)});
document.readyState==='loading'?addEventListener('DOMContentLoaded',()=>setTimeout(()=>{pin();zero()})):setTimeout(()=>{pin();zero()});
// a render that read a field its data lacks printed "undefined%" into cells (cohort triangle, dashboard run 25): a dash
// reads as no data. Whole text nodes only, so copy that mentions the word is untouched. A '-' placeholder given a
// percent sign, "-%", is the same empty cell (dashboard, breadth run 73). With a magnitude: formatNum('160k') divided the
// string by 1000 and every salary read "NaNk" (job board, breadth run 83)
const blank=()=>{const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);for(let n;n=w.nextNode();)if(/^\\s*(?:[$€£₹]?(undefined|NaN|null)\\s*(?:%|[kKmMB])?|-\\s*%)\\s*$/.test(n.nodeValue))n.nodeValue='—'};
document.readyState==='loading'?addEventListener('DOMContentLoaded',()=>setTimeout(blank)):setTimeout(blank);addEventListener('load',()=>setTimeout(blank));
// a reveal mask clips its line: one word wider than the column read "NEIGHBOURHC" (church, breadth run 31). A block line keeps
// the column width and its text overflows (scrollWidth). The measure is often in em, so shrinking alone narrows the column too:
// lift the heading's max-width first, then shrink to what still overflows
// a mask clips what spills from its line: Arabic marks over a 1.2 line-height (perfume hero, run 97) were cut along the top of
// the black block the line paints. A line in a script with stacked marks (Arabic, Indic, Thai, combining accents) whose glyphs need
// more height than its box is padded by the overflow, top and bottom; Latin lines overflow by font metrics, not ink (37 of 52 pages)
// a heading sat flush on the framed card under it, its descenders on the card's border ("Hiring CDL-A drivers", long brief,
// run 98): a heading 0-6px above a box (layout offsets: a fade-up card sits lower until revealed) with its own border, shadow or fill gets breathing room; a deliberate overlap stays
const hgap=()=>document.querySelectorAll('h1,h2,h3,h4').forEach(h=>{const n=h.nextElementSibling;if(!n||!h.offsetHeight||!n.offsetHeight||h.dataset.sgGap||n.offsetParent!==h.offsetParent)return;const g=n.offsetTop-h.offsetTop-h.offsetHeight,c=getComputedStyle(n),bg=c.backgroundColor;if(g<-1||g>6||!(parseFloat(c.borderTopWidth)>0||c.boxShadow!=='none'||bg!==getComputedStyle(h.parentElement).backgroundColor&&!/rgba\\(.*,\\s*0\\)|transparent/.test(bg)))return;h.dataset.sgGap='1';h.style.marginBottom=Math.max(12,parseFloat(getComputedStyle(h).fontSize)*.6)-Math.max(0,g)+parseFloat(getComputedStyle(h).marginBottom)+'px'});
// a product grid wrapped as the only child of another three-column grid sat in its first column: six sneakers in the left
// 368px of a 1,152px row, the rest of the screen empty (breadth run 104); a church's .container alone in a four-column section
// grid read as a 302px strip (run 107). A grid's only in-flow child with no column of its own spans every column
// a full-width hero row whose only child is its photo: <header class=hero-photo style=display:flex> left the figure at its
// content width, half the first screen empty (real estate, breadth run 110). A wide flex row's only in-flow child, a bare
// photo or a captionless figure under 70% of the row, fills it — only a cropped photo (object-fit cover/contain): a fixed-height
// one would stretch
const fnest=()=>document.querySelectorAll('body *').forEach(g=>{const k=g.children;if(k.length!==1||g.dataset.sgNest)return;const c=getComputedStyle(g),m=k[0];if(!c.display.includes('flex')||c.flexDirection.startsWith('column')||g.clientWidth<innerWidth*.9||/absolute|fixed/.test(getComputedStyle(m).position))return;if(!(/^(?:IMG|PICTURE)$/.test(m.tagName)||m.tagName==='FIGURE'&&m.querySelector('img')&&!m.textContent.trim())||m.offsetWidth>=g.clientWidth*.7||!/cover|contain/.test(getComputedStyle(m.tagName==='IMG'?m:m.querySelector('img')).objectFit))return;g.dataset.sgNest='1';Object.assign(m.style,{flex:'1 1 100%',alignSelf:'stretch'})});
const gnest=()=>document.querySelectorAll('body *').forEach(g=>{const k=g.children;if(k.length!==1||g.dataset.sgNest)return;const c=getComputedStyle(g),kc=getComputedStyle(k[0]);if(!/grid/.test(c.display)||c.gridTemplateColumns.split(' ').length<2||/absolute|fixed/.test(kc.position)||!['auto','auto / auto'].includes(kc.gridColumn))return;g.dataset.sgNest='1';k[0].style.gridColumn='1 / -1'});
const mclip=()=>document.querySelectorAll('.line-mask,.word-mask').forEach(m=>{const c=m.firstElementChild;if(!c||c.dataset.sgClip)return;const d=c.scrollHeight-c.clientHeight;if(d<=2||!/[\\p{M}\\u0600-\\u06ff\\u0750-\\u077f\\u0900-\\u0dff\\u0e00-\\u0e7f]/u.test(c.textContent))return;const cs=getComputedStyle(c);c.dataset.sgClip='1';c.style.paddingTop=parseFloat(cs.paddingTop)+d+'px';c.style.paddingBottom=parseFloat(cs.paddingBottom)+d+'px'});
const fitK=h=>{let k=1;h.querySelectorAll('.line-mask,.word-mask').forEach(m=>{const c=m.firstElementChild,w=c&&Math.max(c.offsetWidth,c.scrollWidth);if(w&&m.clientWidth>0&&w>m.clientWidth+1)k=Math.min(k,m.clientWidth/w)});return k};
// (again once the display font lands: it is wider than the fallback); never below 60% of the authored size
const fitMasks=()=>document.querySelectorAll('h1,h2,h3').forEach(h=>{if(fitK(h)>=1)return;if(!h.dataset.sgFit){h.dataset.sgFit=getComputedStyle(h).fontSize;h.style.maxWidth='none'}const k=fitK(h);
 if(k<1)h.style.fontSize=Math.max(.6*parseFloat(h.dataset.sgFit),k*.97*parseFloat(getComputedStyle(h).fontSize))+'px'});
// "hidden" by parking it far below the page ("position:absolute; top:9999px"): the page ran 5,600px of blank past its
// footer (bakery, breadth run 32). Anything absolute that starts below all in-flow content is parked above the page instead
const sunk=()=>{const kids=[...document.body.children].filter(e=>!/absolute|fixed/.test(getComputedStyle(e).position)),end=Math.max(0,...kids.map(e=>e.getBoundingClientRect().bottom+scrollY));
 if(document.documentElement.scrollHeight<end+200)return;document.querySelectorAll('body *').forEach(e=>{if(getComputedStyle(e).position==='absolute'&&e.getBoundingClientRect().top+scrollY>end+200)e.style.setProperty('top','-9999px','important')})};
document.readyState==='loading'?addEventListener('DOMContentLoaded',sunk):sunk();
// data bars sized by an inline % but never filled: the model computed each bar's colour and dropped it from the class,
// so a revenue chart read as an empty grid (dashboard, breadth run 33). Four or more empty, borderless, transparent
// siblings sized that way (an absolutely placed hover tooltip inside still counts as empty) are bars: they take the page accent
// a bar sized by an inline height:% inside a wrapper of auto height resolves to 0px: eight bars, each in a label column,
// drew an empty revenue chart (dashboard, breadth run 39). Four or more such zero bars: their wrappers take the chart's height
// the same bars sized by a Tailwind class (h-[40%]) instead of a style: a revenue trend of 30 bars stayed empty (dashboard, run 51)
const tall=()=>{const z=[...document.querySelectorAll('[style*="height"],[class*="h-["]')].filter(e=>(/(?:^|;)\\s*height\\s*:\\s*[1-9][\\d.]*%/.test(e.getAttribute('style')||'')||/(?:^|\\s)h-\\[[1-9][\\d.]*%\\]/.test(e.getAttribute('class')||''))&&e.offsetHeight===0&&e.offsetWidth>0);if(z.length<4)return;
 // two levels deep (bar pair in a wrapper in a day column of auto height) the first wrapper alone stayed 0px (dashboard, breadth
 // run 48): climb until the bar has a height, a column-flex parent sharing its space by flex, and undo it all if none does
 new Set(z.map(e=>e.parentElement)).forEach(w=>{if(!w||w===document.body)return;const b=z.find(e=>e.parentElement===w),cs=getComputedStyle(w),undo=[];
  // flex-1 in a column flex of auto height: basis 0% outranks the box's own h-48, so the chart was 0px (dashboard, run 50)
  const pw=w.parentElement&&getComputedStyle(w.parentElement);if(pw&&pw.display.includes('flex')&&pw.flexDirection.startsWith('column')&&cs.flexBasis!=='auto'){undo.push([w,w.style.cssText]);w.style.flexBasis='auto';if(b.offsetHeight>0)return}
  for(let x=w,i=0;x&&x.parentElement&&x!==document.body&&i<4;x=x.parentElement,i++){const pcs=getComputedStyle(x.parentElement);undo.push([x,x.style.cssText]);
   // a grid whose rows hug their content (h-64 grid content-end) ignores height:100% on its item: six cohort bars of 60%…15%
   // stayed 0px in 19px columns (dashboard, breadth run 113). The grid's rows stretch and the column fills its row
   if(x!==w&&pcs.display.includes('flex')&&pcs.flexDirection.startsWith('column')){x.style.flex='1 1 0';x.style.minHeight='0'}else if(pcs.display.includes('grid')){undo.push([x.parentElement,x.parentElement.style.cssText]);x.parentElement.style.alignContent='stretch';x.style.alignSelf='stretch'}else x.style.height='100%';
   if(b.offsetHeight>0){if(cs.display.includes('flex')&&cs.flexDirection.startsWith('column'))w.style.justifyContent='flex-end';
   // a block column holding only its bar hung the bar from the top: six hiring-trend tracks read as grey slabs with their
   // fills pinned to the ceiling (job board, breadth run 137). The column stands the bar on its floor
   else if(cs.display==='block'&&b.parentElement===w&&[...w.children].every(x=>x===b||/absolute|fixed/.test(getComputedStyle(x).position)))Object.assign(w.style,{display:'flex',flexDirection:'column',justifyContent:'flex-end'});return}}
  undo.reverse().forEach(([x,c])=>x.style.cssText=c)})};
// bars that carry their values in data-* and never get a height: twelve revenue bars, data-val="40" … "100", drew nothing in
// their h-64 row (dashboard, breadth run 137), and a job board's six drew as one flat height (same run). Four or more siblings
// in a flex row, one shared numeric data attribute, no inline height and one rendered height between them take value/max
const vals=()=>document.querySelectorAll('body *').forEach(p=>{const k=[...p.children];if(k.length<4||p.clientHeight<40)return;const pc=getComputedStyle(p);
 if(!pc.display.includes('flex')||pc.flexDirection.startsWith('column')||k.some(e=>e.style.height)||new Set(k.map(e=>e.offsetHeight)).size>1)return;
 const a=Object.keys(k[0].dataset).find(n=>k.every(e=>/^\\s*[\\d.]+\\s*%?\\s*$/.test(e.dataset[n]||'')));if(!a)return;
 const v=k.map(e=>parseFloat(e.dataset[a])),mx=Math.max(...v);if(!(mx>0)||new Set(v).size<2)return;k.forEach((e,i)=>e.style.height=v[i]/mx*100+'%')});
const bars=()=>{const acc=[...document.querySelectorAll('a,button')].map(b=>getComputedStyle(b).backgroundColor).find(c=>{const v=(c.match(/[\\d.]+/g)||[]).map(Number);return v.length>=3&&(v[3]===undefined||v[3]>.9)&&Math.max(v[0],v[1],v[2])-Math.min(v[0],v[1],v[2])>40})||'currentColor';
 const groups=new Map();document.querySelectorAll('[style*="height"],[style*="width"]').forEach(e=>{if(!/(?:height|width)\\s*:\\s*[\\d.]+%/.test(e.getAttribute('style')||'')||[...e.childNodes].some(n=>n.nodeType===3?n.textContent.trim():n.nodeType===1&&!/absolute|fixed/.test(getComputedStyle(n).position))||!e.parentElement)return;const k=e.parentElement;groups.set(k,[...(groups.get(k)||[]),e])});
 // data written straight in as percent: height:150% of a twelve-month revenue climbed out of its card and over the table
 // above (dashboard, breadth run 67). A group whose largest bar passes 100% scales to that bar
 groups.forEach(g=>{if(g.length<4)return;for(const p of ['height','width']){const v=g.map(e=>/%$/.test(e.style[p])?parseFloat(e.style[p]):null);
  if(v.every(x=>x!==null)){const mx=Math.max(...v);if(mx>100)g.forEach((e,i)=>e.style[p]=v[i]/mx*100+'%')}}
  // bars given a height and no width in a flex row are 0px wide: twelve revenue bars drew axes and nothing (dashboard, run 97).
  // In a flex column, full-width bands whose % heights sum past 100 are a series meant as horizontal bars, not a stacked
  // composition: ten retention values stacked into one flat block (same page). The height becomes the bar's length
  const pa=g[0].parentElement,pc=getComputedStyle(pa),row=pc.display.includes('flex')&&!pc.flexDirection.startsWith('column'),hs=g.map(e=>/%$/.test(e.style.height)?parseFloat(e.style.height):null);
  if(hs.every(x=>x!==null)){if(row&&g.every(e=>e.offsetWidth===0&&e.offsetHeight>0))g.forEach(e=>Object.assign(e.style,{flex:'1 1 0',minWidth:'4px'}));
   else if(!row&&pc.display.includes('flex')&&hs.reduce((a,b)=>a+b,0)>110&&g.every(e=>!e.style.width&&e.offsetWidth>=pa.clientWidth*.95))g.forEach(e=>{const h=e.style.height;Object.assign(e.style,{height:'',width:h,flex:'1 1 0',minHeight:'0',margin:'2px 0'})})}
  // a fill the card swallows is as bare: bg-panel/50 bars on a near-black card read as "faint gridlines, no plotted data"
  // (dashboard, breadth run 112). A bar whose colour, laid over the card behind it, is within 1.25:1 of that card is unpainted
  const ch=c=>(c.match(/[\\d.]+/g)||[]).map(Number),L=v=>v.slice(0,3).map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4}).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0),
   faint=e=>{const v=ch(getComputedStyle(e).backgroundColor);if(v.length<3)return false;let w=null;for(let p=e.parentElement;p;p=p.parentElement){const u=ch(getComputedStyle(p).backgroundColor);if(u.length>=3&&(u[3]===undefined||u[3]>=.9)){w=u;break}}
    w=w||[255,255,255];const a=v[3]===undefined?1:v[3],c=[0,1,2].map(i=>a*v[i]+(1-a)*w[i]),x=L(c),y=L(w);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)<1.25};
  const bare=g.filter(e=>{const cs=getComputedStyle(e);return e.offsetWidth>0&&e.offsetHeight>0&&cs.backgroundImage==='none'&&(rgb0(cs.backgroundColor)&&!parseFloat(cs.borderTopWidth)&&!parseFloat(cs.borderLeftWidth)||faint(e))});if(bare.length===g.length)bare.forEach(e=>e.style.backgroundColor=acc)})};
const rgb0=c=>/^rgba\\(\\d+, \\d+, \\d+, 0\\)$|^transparent$/.test(c);
// bars that meet edge to edge read as one block: four w-full week columns in a gapless justify-between row drew the
// revenue chart as a single slab (dashboard, breadth run 115). Three or more same-colour bars sized by a % height, side by
// side in a flex or grid row with no gap, each touching the next: the row takes a gap of a fifth of a bar, undone if it overflows
const abut=()=>{const rows=new Map();document.querySelectorAll('[style*="height"],[class*="h-["]').forEach(e=>{if(!(/(?:^|;)\\s*height\\s*:\\s*[1-9][\\d.]*%/.test(e.getAttribute('style')||'')||/(?:^|\\s)h-\\[[1-9][\\d.]*%\\]/.test(e.getAttribute('class')||''))||e.offsetWidth<8||!e.offsetHeight)return;
 for(let x=e,i=0;x.parentElement&&x.parentElement!==document.body&&i<3;x=x.parentElement,i++){const pc=getComputedStyle(x.parentElement);if(pc.display.includes('grid')||pc.display.includes('flex')&&!pc.flexDirection.startsWith('column')){rows.set(x.parentElement,[...(rows.get(x.parentElement)||[]),e]);return}}});
 rows.forEach((g,r)=>{if(g.length<3||parseFloat(getComputedStyle(r).columnGap)>0)return;const bg=getComputedStyle(g[0]).backgroundColor;if(rgb0(bg)||g.some(e=>getComputedStyle(e).backgroundColor!==bg))return;
  const b=g.map(e=>e.getBoundingClientRect()).sort((p,q)=>p.left-q.left);if(!b.every((x,i)=>!i||Math.abs(x.left-b[i-1].right)<1))return;
  const w=b.reduce((a,x)=>a+x.width,0)/b.length,c=r.style.cssText;r.style.columnGap=Math.max(3,Math.min(24,Math.round(w*.2)))+'px';if(r.scrollWidth>r.clientWidth+1)r.style.cssText=c})};
// a fixed top bar over the page's first lines: <main class="p-4 lg:p-8 pt-24"> under a 64px fixed nav, and lg:p-8 beat
// pt-24 at desktop width, so the H1 "Merchant Overview" sat half under the bar (dashboard, breadth run 124). Text the bar
// covers at load pushes its top-level block down past the bar
const under=()=>{if(scrollY>2)return;const n=[...document.querySelectorAll('body nav,body header')].find(e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect();return c.position==='fixed'&&r.top<=1&&r.width>=innerWidth*.9&&r.height>=24&&r.height<160&&c.visibility!=='hidden'});if(!n)return;
 const nb=n.getBoundingClientRect().bottom,t=[...document.querySelectorAll('h1,h2,h3,p')].filter(e=>!n.contains(e)&&e.offsetWidth&&getComputedStyle(e).position!=='fixed'&&!e.closest('[data-preloader],[data-sg-modal],dialog,[style*="fixed"]')).filter(e=>{const r=e.getBoundingClientRect();return r.top<nb-2&&r.bottom>2});if(!t.length)return;
 let b=t[0];while(b.parentElement&&b.parentElement!==document.body&&!b.parentElement.contains(n))b=b.parentElement;if(b.contains(n))return;const d=Math.ceil(nb-Math.min(...t.map(e=>e.getBoundingClientRect().top)))+12;b.style.paddingTop=parseFloat(getComputedStyle(b).paddingTop)+d+'px'};
// a responsive chart with maintainAspectRatio:false drawn straight into its card: the card took the canvas's height and
// the canvas the card's, 1696px then 4738px, and the cohort card beside it stretched into a void (dashboard, breadth run
// 129). A Chart.js canvas taller than the screen gets the dedicated, sized (320px), relative box Chart.js measures against
// a thumbnail box holding only the word img: a dashboard's product rows each showed a grey square reading "img" (breadth run
// 136; 5 saved dashboards). A box that small labels its row, so it shows the initials of what the row names
// a logo box holding the company's whole name in caps: CLIMATEACTION ran 45px past its 64px tile into the job title beside
// it (job board, breadth run 139). One word wider than a small box (160px at most) shrinks to fit it, to 8px at least; an
// icon font's ligature name is not a word to fit, and a turned label measures its own way
const fitw=()=>document.querySelectorAll('body span,body div,body p,body strong,body b').forEach(e=>{const p=e.parentElement,t=e.textContent.trim();
 if(!p||!t||t.length>24||/\\s/.test(t)||e.children.length>1||e.querySelector('img,svg,i')||/icon|symbol/i.test((e.className||'')+'')||e.closest('svg'))return;
 const es=getComputedStyle(e),ps=getComputedStyle(p);if(/icon|symbol/i.test(es.fontFamily)||es.transform!=='none'||!es.writingMode.startsWith('horizontal')||ps.overflow!=='visible')return;
 const pw=p.clientWidth-parseFloat(ps.paddingLeft)-parseFloat(ps.paddingRight),w=Math.max(e.scrollWidth,e.getBoundingClientRect().width);if(pw<=0||pw>160||w<=pw+2)return;
 e.style.fontSize=Math.max(8,parseFloat(es.fontSize)*pw/w)+'px'});
const thumbs=()=>{fitw();document.querySelectorAll('body div,body span').forEach(b=>{if(b.children.length||!/^\\s*(?:img|image|photo|pic|thumb(?:nail)?|logo|avatar)\\s*$/i.test(b.textContent))return;
 const r=b.getBoundingClientRect(),row=b.parentElement;if(!r.width||r.width>72||r.height>72||!row)return;
 const w=row.textContent.replace(b.textContent,' ').split(/\\s+/).filter(x=>/^\\p{L}/u.test(x));if(w.length)b.textContent=(w[0][0]+(w[1]?w[1][0]:'')).toUpperCase()})};
addEventListener('input',()=>setTimeout(thumbs,80));
const chartBox=()=>{const C=window.Chart;if(!C||!C.getChart)return;document.querySelectorAll('canvas').forEach(c=>{const ch=C.getChart(c);if(!ch||c.getBoundingClientRect().height<=Math.max(600,innerHeight))return;
 const b=document.createElement('div');b.style.cssText='position:relative;width:100%;height:320px';c.parentNode.insertBefore(b,c);b.appendChild(c);ch.resize()})};
// a listing card set its name and price in a gapless justify-between row: a long name filled the row and ran into the
// price, "Falésia Cliff Residence€625 000" (real estate, breadth run 122). A row whose text children touch takes a gap
const kiss=()=>document.querySelectorAll('body *').forEach(r=>{if(r.children.length<2||r.children.length>4)return;const cs=getComputedStyle(r);if(!cs.display.endsWith('flex')||!cs.flexDirection.startsWith('row')||cs.justifyContent!=='space-between'||parseFloat(cs.columnGap)>0)return;
 const b=[...r.children].filter(e=>e.offsetWidth&&e.textContent.trim()).map(e=>e.getBoundingClientRect());if(b.some((x,i)=>i&&Math.abs(x.left-b[i-1].right)<2&&x.top<b[i-1].bottom&&b[i-1].top<x.bottom))r.style.columnGap='.75rem'});
// a chart group drawn with clip-path="inset(0 0 100% 0)" for a reveal nothing ever plays: the revenue chart stayed
// empty (dashboard, breadth run 41). The attribute is the closed start state; a CSS or GSAP reveal clips through style
const shut=()=>document.querySelectorAll('svg [clip-path*="inset"]').forEach(e=>{if(/100%/.test(e.getAttribute('clip-path')))e.removeAttribute('clip-path')});
// a chart line drawn with no stroke colour: .chart-line{fill:none;stroke-width:2} with class text-acc left the revenue path
// invisible in an empty card (dashboard, breadth run 144, judge 5). A shape painting neither fill nor stroke that was given a
// stroke width draws in its colour; defs, clip paths, masks, markers, small svgs and pages that reference shapes by id are left
const stk=()=>document.querySelectorAll('svg path,svg polyline,svg line').forEach(e=>{if(e.closest('defs,clipPath,mask,pattern,marker,symbol')||e.id&&document.querySelector('textPath,mpath,use'))return;
 const cs=getComputedStyle(e),sw=parseFloat(cs.strokeWidth);if(e.tagName!=='line'&&cs.fill!=='none'||cs.stroke!=='none'||!sw||sw===1)return;const r=e.ownerSVGElement&&e.ownerSVGElement.getBoundingClientRect();if(!r||r.width<100||r.height<40)return;e.style.stroke='currentColor';e.dataset.sgStk='1'});
// preserveAspectRatio="none" asks to stretch, but with no viewBox a chart drawn in 100×200 units stayed a 100×200px
// scribble in the corner of its card (dashboard, breadth run 52): the drawing's own extent becomes the viewBox. Only a drawing
// under 40% of its box's width: a line drawn in pixels against its own axis labels (run 40) is left where its values are
// A dot on the peak overhangs the drawing by its radius (cy=0, r=4): that dashboard line stayed in its corner (run 134). An overhang
// within a tenth of the extent joins the viewBox; drawings that start well off-origin are still left alone
// gridlines drawn x2="100%" span the box in pixels and read as a drawing wider than 40%: a revenue line in 0–100 units stayed
// in the left tenth of its card (dashboard, breadth run 142). A shape sized in % spans any viewBox, so the extent is the
// union of the others (the whole bbox when a transform moves any of them)
const vbox=()=>document.querySelectorAll('svg[preserveAspectRatio="none"]:not([viewBox])').forEach(s=>{const r=s.getBoundingClientRect();if(r.width<200||r.height<100)return;let b;try{b=s.getBBox()}catch(e){return}
 const pc=e=>['x','y','x1','x2','y1','y2','width','height','cx','cy','r'].some(a=>/%/.test(e.getAttribute(a)||'')),sh=[...s.querySelectorAll('path,polyline,polygon,line,rect,circle,ellipse')].filter(e=>!e.closest('defs,clipPath,mask,pattern,marker'));
 if(sh.some(pc)&&!s.querySelector('[transform]')){let x0=1/0,y0=1/0,x1=-1/0,y1=-1/0;sh.filter(e=>!pc(e)).forEach(e=>{let q;try{q=e.getBBox()}catch(_){return}if(!q.width&&!q.height)return;x0=Math.min(x0,q.x);y0=Math.min(y0,q.y);x1=Math.max(x1,q.x+q.width);y1=Math.max(y1,q.y+q.height)});if(x0===1/0)return;b={x:x0,y:y0,width:x1-x0,height:y1-y0}}
 const W=Math.ceil(b.x+b.width),H=Math.ceil(b.y+b.height),X=Math.floor(Math.min(0,b.x)),Y=Math.floor(Math.min(0,b.y));if(X<-W*.1||Y<-H*.1||W<1||H<1||W>r.width*.4)return;s.setAttribute('viewBox',X+' '+Y+' '+(W-X)+' '+(H-Y));
 // stretched twelve times across and twice down, its 2-unit line drew 6px thick and its peak dot a 96×24 lozenge (run 134): strokes
 // keep their width, and a dot becomes a zero-length round-capped stroke, which stays round
 s.querySelectorAll('path,polyline,line,polygon,rect,ellipse').forEach(e=>e.setAttribute('vector-effect','non-scaling-stroke'));
 s.querySelectorAll('circle').forEach(c=>{const R=+c.getAttribute('r');if(!(R>0))return;const f=c.getAttribute('fill'),p=document.createElementNS(c.namespaceURI,'path');
  p.setAttribute('d','M'+(+c.getAttribute('cx')||0)+' '+(+c.getAttribute('cy')||0)+'h0');p.setAttribute('stroke',f&&f!=='none'?f:c.getAttribute('stroke')||'currentColor');
  p.setAttribute('stroke-width',2*R);p.setAttribute('stroke-linecap','round');p.setAttribute('vector-effect','non-scaling-stroke');c.replaceWith(p)})});
// a product row's thumbnail written as a grey tile reading "IMG" (dashboard, breadth run 53, no_placeholders fail): a small
// square, childless, non-control tile whose whole text is an upper-case placeholder word takes the row's initial instead
const mono=()=>document.querySelectorAll('body *').forEach(e=>{if(e.children.length||/^(A|BUTTON|LABEL|OPTION|TEXTAREA)$/.test(e.tagName)||!/^(IMG|IMAGE|PHOTO|PIC|THUMB|LOGO)$/.test(e.textContent.trim()))return;const q=e.getBoundingClientRect();if(q.width<16||q.height<16||q.width>120||q.height>120||Math.abs(q.width-q.height)>Math.max(q.width,q.height)*.35)return;
 const row=e.parentElement&&e.parentElement.parentElement||e.parentElement,t=(row?row.textContent:'').replace(e.textContent,''),m=t.match(/[\\p{L}\\p{N}]/u);e.textContent=m?m[0].toUpperCase():''});
// a value computed and never formatted: "Avg. Salary $172.89580253474412k" (job board, breadth run 58). Eight or more
// decimals are float noise, never a figure anyone writes (coordinates show four to six): three significant digits stay
const flo=()=>{const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);for(let n;(n=w.nextNode());)if(/\\d\\.\\d{8}/.test(n.data)&&!n.parentElement.closest('script,style,textarea,code,pre'))n.data=n.data.replace(/\\d+\\.\\d{8,}/g,x=>String(+(+x).toPrecision(3)))};
// a hero headline the page's own photo covers: .hero__media sat absolute at 55% width and "LIBERAL ARTS," ran under it
// (university, breadth run 62; crypto run 9, portfolio run 53). A first-screen h1 whose line end runs into a photo box
// (120px+ tall, starting 80px+ right of the text, so a full-bleed backdrop never counts) is narrowed to end 16px before
// it and its lines wrap; a word still too wide shrinks the type (never below 60%), and a headline still crossing is left
// as it was. Boxes, not hit tests: at load the photo's reveal clip hides it from elementFromPoint, and the fix must land
// before anything measures the page. Text nodes only — a full-width line mask is not text; shrinking alone let two
// inline-block lines join on one row. The headline's lead paragraph is held the same way: a centred 648px column ran its
// lead 200px under an absolute photo (Hindi coaching, breadth run 75)
const hcov=()=>{const txt=h=>{const rg=document.createRange(),ls=[],tw=document.createTreeWalker(h,NodeFilter.SHOW_TEXT);for(let t;(t=tw.nextNode());)if(t.data.trim()){rg.selectNodeContents(t);ls.push(...[...rg.getClientRects()].filter(r=>r.width>4))}return ls};
 const ph=[...document.querySelectorAll('img,picture,video,canvas')].map(m=>[m,m.getBoundingClientRect()]).filter(([m,r])=>r.height>=120&&r.width>=120&&getComputedStyle(m).visibility!=='hidden');
 for(const h of document.querySelectorAll('h1,h1~p')){const b=h.getBoundingClientRect();if(!b.width||b.top+scrollY>innerHeight)continue;const ls=txt(h);if(!ls.length)continue;
  const L=Math.min(...ls.map(r=>r.left));let edge=Infinity;
  for(const r of ls){const y=Math.min(Math.max(r.top+r.height/2,b.top),b.bottom);for(const [m,mr] of ph)if(!m.contains(h)&&mr.left>L+80&&mr.left<r.right-6&&mr.top<y&&mr.bottom>y)edge=Math.min(edge,mr.left)}
  if(edge===Infinity)continue;const st=h.getAttribute('style'),R=()=>Math.max(...txt(h).map(r=>r.right)),fit=edge-16;
  const p=h.parentElement,pr=p.getBoundingClientRect(),pst=p.getAttribute('style');h.style.setProperty('max-width',fit-b.left+'px','important');
  // a centring parent re-centres the narrowed box, and a shrink-to-fit column re-centres itself (the lead slid 107px right,
  // still under the photo): the column keeps its width and the box its left edge
  if(Math.abs(p.getBoundingClientRect().left-pr.left)>1)Object.assign(p.style,{boxSizing:'border-box',width:pr.width+'px'});
  if(Math.abs(h.getBoundingClientRect().left-b.left)>1){const pc=getComputedStyle(p);h.style.setProperty('margin-left',b.left-pr.left-parseFloat(pc.borderLeftWidth)-parseFloat(pc.paddingLeft)+'px','important');h.style.setProperty('margin-right','auto','important')}
  const r1=R();
  if(r1>fit){const k=(fit-L)/(r1-L);if(k>=.6)h.style.setProperty('font-size',parseFloat(getComputedStyle(h).fontSize)*k+'px','important')}
  if(R()>fit+2){st===null?h.removeAttribute('style'):h.setAttribute('style',st);pst===null?p.removeAttribute('style'):p.setAttribute('style',pst)}}};
// a word split that kept its space inside the word: span.textContent = w + ' ' on .word{display:inline-block} — the
// space at the end of an inline block collapses, and the intro read "Aboutiquehotelwherethecity'soldsoul…" (hotel,
// breadth run 63; a manifesto line, university run 18). An inline block whose own text ends in a space, followed by an
// element with no text between, gets that space back as a text node after it. The space can be the whole last text
// node: the word split wrapped "Precision" in a mask and left " " after it, "Precisionfades, immaculatehottowel" (barber, run 77)
// — never before closing punctuation: a lone "," span would read "progress , not"
const wsp=()=>{for(const e of document.querySelectorAll('body span,body a,body em,body strong,body b,body i')){const t=e.lastChild,n=e.nextSibling;
 if(!t||t.nodeType!==3||!/\\s$/.test(t.data)||!e.textContent.trim()||!n||n.nodeType!==1)continue;const cs=getComputedStyle(e);
 if(/inline-(block|flex)/.test(cs.display)&&!/pre/.test(cs.whiteSpace)&&!/flex|grid/.test(getComputedStyle(e.parentElement).display)&&!/^\\s*[,.;:!?)\\]}%…”’]/.test(n.textContent))e.after(' ')}};
// a caption inside its own rounded clip: the doodle touch's hand-drawn radius (…/15px 225px 15px 255px) on an
// overflow:hidden figure cut the first letter off every gallery caption, "irov, sunset" (luxury fashion, breadth run 64).
// Each caption line is padded clear of the corner ellipse at its own height
const capc=()=>{const clips=o=>{const cs=getComputedStyle(o);return cs.overflow.replace(/visible/g,'').trim()&&cs.borderRadius!=='0px'};
 for(const c of document.querySelectorAll('figcaption,[class*=caption]')){if(c.querySelector('img,video,picture,canvas'))continue;
  let o=c.parentElement;for(let i=0;o&&o!==document.body&&i<4&&!clips(o);i++)o=o.parentElement;if(!o||o===document.body||!clips(o))continue;
  // a badge parked over the corner (absolute, top:-14px) is cut by design, not by its own line's padding
  const cs=getComputedStyle(o),b=o.getBoundingClientRect(),W=b.width,H=b.height,cr=c.getBoundingClientRect();
  if(!W||!H||/absolute|fixed/.test(getComputedStyle(c).position)||cr.left<b.left-1||cr.right>b.right+1||cr.top<b.top-1||cr.bottom>b.bottom+1)continue;
  const rad=k=>{const p=cs[k].split(' '),n=(x,s)=>x.endsWith('%')?parseFloat(x)*s/100:parseFloat(x)||0;return[n(p[0],W),n(p[1]||p[0],H)]};
  const tl=rad('borderTopLeftRadius'),tr=rad('borderTopRightRadius'),bl=rad('borderBottomLeftRadius'),br=rad('borderBottomRightRadius');
  const s=Math.min(1,W/(tl[0]+tr[0]||1),W/(bl[0]+br[0]||1),H/(tl[1]+bl[1]||1),H/(tr[1]+br[1]||1));
  const ins=(t,u,y)=>{y=Math.min(H,Math.max(0,y));const a=t[0]*s,e=t[1]*s,f=u[0]*s,g=u[1]*s;
   return y<e?a*(1-Math.sqrt(Math.max(0,1-((e-y)/e)**2))):y>H-g?f*(1-Math.sqrt(Math.max(0,1-((y-H+g)/g)**2))):0};
  let L=0,R=0;const w=document.createTreeWalker(c,NodeFilter.SHOW_TEXT);
  for(let t;(t=w.nextNode());){if(!t.data.trim())continue;const r=document.createRange();r.selectNodeContents(t);
   for(const q of r.getClientRects()){if(!q.width)continue;for(const y of [q.top-b.top,q.bottom-b.top])
    L=Math.max(L,ins(tl,bl,y)-(q.left-b.left)),R=Math.max(R,ins(tr,br,y)-(b.right-q.right))}}
  const ps=getComputedStyle(c);if(L>.5)c.style.paddingLeft=parseFloat(ps.paddingLeft)+L+2+'px';if(R>.5)c.style.paddingRight=parseFloat(ps.paddingRight)+R+2+'px'}};
// a box sized wider than the column it sits in: .container{width:min(1180px,92vw)} inside a 760px intro section ran the
// manifesto 210px past the screen's right edge, cut mid-word (food blog, breadth run 74). A block of copy that starts inside
// its parent but ends past both the parent and the screen is capped at the parent's width. A bleed starts outside its
// parent, and tracks, marquees and pinned galleries overflow by design
const wide=()=>{for(const e of document.querySelectorAll('body div,body p,body section,body article,body ul')){const p=e.parentElement;if(!p||p===document.body||e.closest('[data-htrack],[data-marquee],[data-hgallery],.pin-spacer'))continue;
 const r=e.getBoundingClientRect(),q=p.getBoundingClientRect();if(r.right<=innerWidth+1||r.right<=q.right+1||r.left<q.left-1)continue;const cs=getComputedStyle(e),pc=getComputedStyle(p);
 if(/^(block|flex|grid)$/.test(cs.display)&&/^(static|relative)$/.test(cs.position)&&cs.transform==='none'&&pc.overflowX==='visible'&&/^(block|flow-root)$/.test(pc.display)&&/\\p{L}/u.test(e.textContent))e.style.maxWidth='100%'}};
// an initials disc holding a title and a name: "डॉ. ए" at 3rem in a 70px circle spilled over the card beside it (Hindi
// coaching, breadth run 65). A filled disc of bare text (near-square, radius ≥30% of its width) whose text runs past it
// shrinks its font until the text fits. Only discs: word spans, counters and cards read glyph overhang and mid-reveal
// transforms as overflow, and icon fonts measure their ligature names before they load. A big “ in a quote disc overflows
// as a glyph box, not as ink: text with no letter or digit stays
const bfit=()=>{for(const e of document.querySelectorAll('body div,body span')){if(e.children.length||!/[\\p{L}\\p{N}]/u.test(e.textContent)||e.closest('.word-mask,.line-mask,[data-sg-count],[data-count],svg'))continue;
 const cs=getComputedStyle(e),b=e.getBoundingClientRect();if(cs.display==='inline'||cs.overflow!=='visible'||/icon|symbol|awesome/i.test(cs.fontFamily))continue;
 if(b.width<24||b.width>160||Math.abs(b.width-b.height)>b.width*.2||parseFloat(cs.borderTopLeftRadius)<b.width*.3||cs.backgroundColor==='rgba(0, 0, 0, 0)'&&cs.backgroundImage==='none')continue;
 // one line, inside the round: a wrapped title and name stacked taller than the disc, and a line as wide as the box still
 // touched the circle's edge
 let nw=0;for(let i=0;i<3;i++){const g=document.createRange();g.selectNodeContents(e);const t=g.getBoundingClientRect(),w=e.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),h=e.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom);
  const k=Math.min(w*.8/t.width,h/t.height);if(!(k<.9)||!(k>0))break;if(!nw){nw=1;e.style.whiteSpace='nowrap';i--;continue}const f=parseFloat(getComputedStyle(e).fontSize)*k*.95;if(f<9)break;e.style.setProperty('font-size',f+'px','important')}}};
// a line drawn from a dash offset nothing ever plays: .svg-line{stroke-dasharray:1000;stroke-dashoffset:1000} waited for
// an .active rule the page never wrote, and the revenue chart stayed empty (dashboard, breadth run 66). A stroke still
// fully offset just after it comes into view, with no animation on it and no inline offset (GSAP and page scripts write
// one, scrubbed draws included), is drawn, as a draw: a page draw that starts later
// looks the same. Only line-draw dashes (≥50): a static "4 4" pattern is a dashed line
const dash=()=>{const io=new IntersectionObserver(es=>es.forEach(en=>{if(!en.isIntersecting)return;const e=en.target;io.unobserve(e);
 setTimeout(()=>{const cs=getComputedStyle(e),o=Math.abs(parseFloat(cs.strokeDashoffset)||0),d=(cs.strokeDasharray.match(/[\\d.]+/g)||[]).map(Number);
  if(!o||!d.length||Math.max(...d)<50||e.style.strokeDashoffset||e.getAnimations().length)return;let L=Infinity;try{L=e.getTotalLength()||L}catch(x){}
  if(o>=Math.min(L,Math.max(...d))*.9){e.style.transition='stroke-dashoffset 1s cubic-bezier(.16,1,.3,1)';e.style.setProperty('stroke-dashoffset','0','important')}},150)}));
 document.querySelectorAll('svg path,svg line,svg polyline,svg polygon,svg circle,svg rect,svg ellipse').forEach(e=>{const cs=getComputedStyle(e);if(parseFloat(cs.strokeDashoffset)&&cs.stroke!=='none')io.observe(e)});
 // a page script that hid its strokes and then threw: drawAnim set every path's inline offset to its length and died on an
 // undefined variable before drawing one, so a dashboard's charts and icons were a void (breadth run 109). An inline offset still
 // hiding the stroke (one dash as long as it: a "4 4" pattern is a dashed line) and unchanged 1.5s after it came into view is drawn; a script that draws later moves it first, and the
 // runtime's own motion ([data-sg-m]) is left to GSAP
 const io2=new IntersectionObserver(es=>es.forEach(en=>{if(!en.isIntersecting)return;const e=en.target,v=e.style.strokeDashoffset;io2.unobserve(e);
  setTimeout(()=>{if(e.style.strokeDashoffset!==v||e.getAnimations().length)return;const cs=getComputedStyle(e),o=Math.abs(parseFloat(cs.strokeDashoffset)||0),d=parseFloat(cs.strokeDasharray)||0;let L=0;try{L=e.getTotalLength()}catch(x){}
   if(L&&d>=L*.9&&o>=L*.9){e.style.transition='stroke-dashoffset 1s cubic-bezier(.16,1,.3,1)';e.style.strokeDashoffset='0'}},1500)}));
 setTimeout(()=>document.querySelectorAll('svg path,svg line,svg polyline,svg polygon,svg circle,svg rect,svg ellipse').forEach(e=>{if(parseFloat(e.style.strokeDashoffset)&&!e.closest('[data-sg-m]'))io2.observe(e)}),800)};
// table rows written as grids into a grid with the same columns: each whole row landed in one cell — the first in the 100px
// label track — and five cohorts' percentages piled into one unreadable line (dashboard, breadth run 69). When every child
// is a grid with its parent's track count and one of them overflows its cell, the parent stacks them as rows
// The flat form: a cohort triangle written straight into one grid, each row's label then its values and every row one
// shorter, pushed every label after the first off column one (dashboard, breadth run 70). When the first child's kind (tag
// and class) recurs as under half the children, each one lettered, and strays from column one, each of those labels
// starts its own row; colour-coded value cells ("bg-up" on every value over 70%) carry no letters and stay put
const rows=()=>document.querySelectorAll('body *').forEach(g=>{const cs=getComputedStyle(g);if(cs.display!=='grid')return;const n=cs.gridTemplateColumns.split(' ').length,k=[...g.children];
 const sig=c=>c.tagName+'.'+c.className,lab=k.filter(c=>sig(c)===sig(k[0])),x0=k.length&&k[0].getBoundingClientRect().left;
 if(n>=4&&lab.length>=3&&lab.length<k.length/2&&lab.every(c=>/\\p{L}/u.test(c.textContent||''))&&lab.some(c=>Math.abs(c.getBoundingClientRect().left-x0)>4))lab.forEach(c=>c.style.gridColumnStart='1');
 if(n<3||k.length<2||!k.every(c=>{const s=getComputedStyle(c);return s.display==='grid'&&s.gridTemplateColumns.split(' ').length===n}))return;
 if(k.some(c=>{const s=getComputedStyle(c),w=s.gridTemplateColumns.split(' ').reduce((a,b)=>a+parseFloat(b),0)+(parseFloat(s.columnGap)||0)*(n-1);return w>c.clientWidth+4}))g.style.display='block'});
// a scroll cue whose line pulsed its height forever re-centred its "SCROLL" label every frame; the browser anchored the
// scroll to that label and the page drifted ±8px under the reader for good (brutalist agency, breadth run 70: the capture
// never held a frame). A looping animation of a layout property takes its box and siblings out of scroll anchoring
const anch=()=>document.getAnimations().forEach(a=>{const e=a.effect,t=e&&e.target;if(!t||!t.style||e.getComputedTiming().iterations!==Infinity)return;
 if(e.getKeyframes().some(k=>Object.keys(k).some(p=>/^(height|width|min[HW]|max[HW]|margin|padding|top|bottom|left|right|inset|fontSize|lineHeight)/.test(p))))(t.parentElement||t).style.overflowAnchor='none'});
// a gallery's first figure written empty showed as a bare beige tile beside five photos (luxury fashion, breadth run 70).
// An element with no content and no painted image, among two or more same-kind siblings that each hold a photo, leaves
const gaps=()=>document.querySelectorAll('body *').forEach(e=>{if(e.children.length||(e.textContent||'').trim()||getComputedStyle(e).backgroundImage!=='none'||!e.parentElement)return;
 const sib=[...e.parentElement.children].filter(c=>c!==e&&c.tagName===e.tagName&&c.className===e.className);if(sib.length>=2&&sib.every(c=>c.querySelector('img,picture,video')))e.remove()});
// a roll-over copy left in flow: .line::before{display:inline-block;content:attr(data-text)} with no absolute placement
// printed each hero line twice side by side, "BUILDBUILD / THE WEBTHE WEB" (conference, breadth run 72). An inline pseudo
// element in flow that repeats its own element's text is not drawn; a block one (a hover roll clipped below) is left
const dup=()=>{const hit=new Set(),sq=x=>(x||'').replace(/\\s+/g,' ').trim();document.querySelectorAll('body *').forEach(e=>{const t=sq(e.textContent);if(!t||t.length>80)return;
 for(const pe of ['::before','::after']){const s=getComputedStyle(e,pe);if(s.content==='none'||s.content==='normal'||!/^inline/.test(s.display)||/absolute|fixed/.test(s.position)||s.opacity==='0'||s.visibility==='hidden')continue;
  const m=/^attr\\(([\\w-]+)\\)$/.exec(s.content),v=m?e.getAttribute(m[1]):s.content.replace(/^"|"$/g,'');if(sq(v)===t){e.setAttribute('data-sg-dup'+pe.slice(2),'');hit.add(pe)}}});
 if(hit.size){const st=document.createElement('style');st.textContent=[...hit].map(pe=>'[data-sg-dup'+pe.slice(2)+']'+pe+'{content:none!important}').join('');document.head.append(st)}};
// a veil over the whole page: an empty click-through fixed layer painted .95 → .9 of the ground dimmed every screen to dark
// on dark (dashboard, breadth run 80). An empty fixed layer that lets clicks through, on screen over the whole viewport and
// at least .6 opaque by its weakest stop, is not drawn; grain (a url), blend layers and vignettes (a clear stop) stay
const veil=()=>document.querySelectorAll('body *').forEach(e=>{const s=getComputedStyle(e);if(s.position!=='fixed'||s.pointerEvents!=='none'||e.children.length||e.textContent.trim()||s.mixBlendMode!=='normal'||s.backgroundImage.includes('url('))return;
 const q=e.getBoundingClientRect();if(q.left>innerWidth*.05||q.top>innerHeight*.05||q.right<innerWidth*.95||q.bottom<innerHeight*.95)return;
 const al=c=>{const v=(/rgba?\\(([^)]*)\\)/.exec(c)||[])[1];if(!v)return 0;const n=v.split(/[\\s,\\/]+/).filter(Boolean);return n.length>3?parseFloat(n[3])*(n[3].endsWith('%')?.01:1):1};
 const st=[...s.backgroundImage.matchAll(/rgba?\\([^)]*\\)/g)].map(m=>al(m[0]));if(Math.max(al(s.backgroundColor),st.length?Math.min(...st):0)*+s.opacity>=.6)e.style.setProperty('display','none','important')});
// a chart anchored to the page: the revenue line's <svg class="absolute inset-0"> sat in an h-64 row with no positioned
// ancestor, so it was drawn over the logo and the card stayed empty (dashboard, breadth run 84). An absolute svg or canvas
// that nothing positioned holds takes its parent as the box it was written for
const seat=()=>document.querySelectorAll('body svg,body canvas').forEach(e=>{if(getComputedStyle(e).position!=='absolute'||e.parentElement.closest('svg'))return;
 for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement)if(getComputedStyle(p).position!=='static'||getComputedStyle(p).transform!=='none')return;
 const p=e.parentElement;if(p&&p!==document.body)p.style.position='relative'});
// the copy laid over a hero photo the same way: .hero__content{position:absolute;bottom:0} in a .hero with no position sat at
// the bottom of the first screen, 278px below the hero and over the next section's intro (university, breadth run 112).
// An absolute block that nothing positioned holds, beside a photo in its parent, takes that parent as its box
const seat2=()=>document.querySelectorAll('body div,body figure,body figcaption').forEach(e=>{if(getComputedStyle(e).position!=='absolute')return;const p=e.parentElement;
 if(!p||p===document.body||!p.querySelector(':scope>img,:scope>picture,:scope>video,:scope>figure'))return;
 for(let a=p;a&&a!==document.body;a=a.parentElement)if(getComputedStyle(a).position!=='static'||getComputedStyle(a).transform!=='none')return;p.style.position='relative'});
// load waits on every photo: the page's own DOMContentLoaded render is already in place one task later
document.readyState==='loading'?addEventListener('DOMContentLoaded',()=>setTimeout(()=>{seat();seat2();rows();gaps();dup()})):setTimeout(()=>{seat();seat2();rows();gaps();dup()});
// a link the page never coloured keeps the browser's #0000ee: a pill CTA beside the hero button read as a blue underlined
// link on a dark photo (barber, breadth run 139). It takes its parent's ink, and one drawn as a box drops the underline
const uaLink=()=>document.querySelectorAll('a[href]').forEach(a=>{const cs=getComputedStyle(a);if(!/^rgb\\((?:0, 0, 238|85, 26, 139)\\)$/.test(cs.color))return;
 a.style.color='inherit';if(parseFloat(cs.paddingLeft)>2||parseFloat(cs.borderTopWidth)>0||cs.backgroundColor!=='rgba(0, 0, 0, 0)')a.style.textDecoration='none'});
addEventListener('load',()=>{uaLink();veil();mclip();hgap();gnest();fnest();wide();tall();vals();bars();abut();kiss();under();chartBox();setTimeout(chartBox,1200);thumbs();setTimeout(thumbs,1200);shut();vbox();setTimeout(vbox,1200);stk();mono();flo();wsp();hcov();capc();bfit();dash();rows();anch();dup();setTimeout(()=>{veil();mclip();hgap();gnest();fnest();wide();tall();vals();bars();abut();kiss();under();chartBox();setTimeout(chartBox,1200);thumbs();setTimeout(thumbs,1200);shut();vbox();setTimeout(vbox,1200);stk();mono();flo();wsp();hcov();capc();bfit();rows();anch()},1200)});
// a reveal whose trigger never fires: the script observed [data-sg-reveal] while the markup carried class="data-sg-reveal",
// so every KPI card, chart and table stayed at opacity 0 (dashboard, breadth run 42). In-flow content still at exactly 0
// after .4s in view, with no transition, animation or tween pending, is shown — overlays (fixed/absolute) and hover-gated bits keep their states
// (hover-gated: a hover variant that sets opacity or visibility; job cards with hover:shadow-md stayed at 0 under a fadeUp the
// Tailwind CDN never emitted — keyframes with no animation entry, breadth run 62). Pointer events off as well is hidden on
// purpose: a back-to-top button waiting for scroll (job board, run 60)
// Inside a fixed layer that lets clicks through is a closed dialog: an order summary card at opacity 0 until .is-open was
// shown over every screen (perfume, breadth run 80)
// A fade that names keyframes no stylesheet defines never plays, so it waits for nothing: table rows at opacity 0 under
// animation:fade-up with no @keyframes fade-up are shown at load, in view or not (they read blank to a capture shot 300ms
// after the scroll, before the scroll backstop; dashboard, breadth run 94)
const ghost=()=>{const seen=q=>q.width>0&&q.height>0&&q.top<innerHeight&&q.bottom>0,shut0=e=>{const cs=getComputedStyle(e);return cs.opacity==='0'&&cs.pointerEvents!=='none'&&/static|relative/.test(cs.position)&&!/hover:\\S*(?:opacity|visible)/.test(e.getAttribute('class')||'')&&!e.getAnimations().some(a=>a.playState==='running')&&!(window.gsap&&gsap.getTweensOf(e).length)};
 const kf=new Set(),walk=rs=>[...rs].forEach(r=>{if(r.type===7)kf.add(r.name);else if(r.cssRules)walk(r.cssRules)});[...document.styleSheets].forEach(sh=>{try{walk(sh.cssRules)}catch(e){}});
 const dead=e=>{const n=getComputedStyle(e).animationName;return n!=='none'&&n.split(',').every(x=>!kf.has(x.trim()))};
 const z=[...document.querySelectorAll('body *')].filter(e=>shut0(e)&&(seen(e.getBoundingClientRect())||dead(e))&&(e.textContent.trim()||e.querySelector('img,svg,canvas,video'))&&!(p=>{for(;p&&p!==document.body;p=p.parentElement){const ps=getComputedStyle(p);if(ps.opacity==='0'||ps.position==='fixed'&&ps.pointerEvents==='none')return true}})(e.parentElement));
 // a stuck card's same-class siblings wait on the same dead reveal: job cards under a .fade-enter whose .fade-enter-active nothing
 // adds were shown only as each scrolled into view, so a capture just after the scroll met a 700px void (job board, run 99)
 const on=e=>{e.style.setProperty('opacity','1','important');e.style.setProperty('transform','none','important')};
 if(z.length)setTimeout(()=>z.forEach(e=>{if(shut0(e)&&(seen(e.getBoundingClientRect())||dead(e))){on(e);const c=e.getAttribute('class');if(c&&e.parentElement)[...e.parentElement.children].forEach(s=>{if(s!==e&&s.getAttribute('class')===c&&shut0(s))on(s)})}}),400)};
// a cart drawer with no closed state: .cart-drawer was a fixed panel and only .open was ever toggled, so the cart covered a
// third of every screen (perfume, breadth run 44). A fixed drawer on screen at load stays shut until its class list changes
// a lookup one plural off its markup: the filters asked for levelsFilter while the markup said levelFilter, so
// null.appendChild aborted the init and the job board listed nothing (breadth run 45). A miss takes the one element
// whose id matches once a word-final s is dropped and case ignored; an exact hit and a real miss are unchanged.
// A word said twice is said once: renderFilters('role','filter') built filterFilters for id="filters", the throw left the
// category and company filters both empty (job board, breadth run 71)
const gid=document.getElementById.bind(document),idk=x=>x.replace(/s(?=[A-Z_-]|$)/g,'').split(/(?=[A-Z])|[-_]/).map(w=>w.toLowerCase()).filter((w,i,a)=>w&&w!==a[i-1]).join('');
document.getElementById=id=>{const e=gid(id);if(e||typeof id!=='string'||!id)return e;const k=idk(id),m=[...document.querySelectorAll('[id]')].filter(x=>idk(x.id)===k);return m.length===1?m[0]:null};
// a polyline fed path syntax ("M0,300 L34,280 …") rejects the whole points list and draws nothing: the revenue line of a
// dashboard stayed empty (breadth run 49). Its M/L letters are only separators there
[window.SVGPolylineElement,window.SVGPolygonElement].forEach(C=>{if(C)C.prototype.setAttribute=function(n,v){return Element.prototype.setAttribute.call(this,n,n==='points'&&/[MLml]/.test(v)?String(v).replace(/[MLml]/g,' ').trim():v)}});
// a chart drawn with canvas 2D into <svg id="revenue-chart" />: svg.getContext threw and the revenue card stayed an empty
// void (dashboard, breadth run 72). An svg asked for a drawing context lends one from a canvas laid over its own box; the
// svg stays in place, so the page's svg.clientWidth still measures the chart
if(window.SVGSVGElement&&!SVGSVGElement.prototype.getContext)SVGSVGElement.prototype.getContext=function(k,o){const p=this.parentElement;let c=this.__sgCanvas;
 if(!c){c=this.__sgCanvas=document.createElement('canvas');c.style.position='absolute';c.style.pointerEvents='none';if(p){if(getComputedStyle(p).position==='static')p.style.position='relative';p.append(c)}}
 const r=this.getBoundingClientRect(),q=p?p.getBoundingClientRect():r;Object.assign(c.style,{left:r.left-q.left-(p?p.clientLeft:0)+'px',top:r.top-q.top-(p?p.clientTop:0)+'px',width:r.width+'px',height:r.height+'px'});
 c.width=Math.round(r.width)||300;c.height=Math.round(r.height)||150;return c.getContext(k,o)};
// a selector built from a Tailwind class ('#jobModal .bg-slate-900/50') is not valid CSS: querySelector threw and the
// listing never rendered (job board, breadth run 59; 2 of 2,985 saved pages). Only after the browser rejects one, retry
// with Tailwind's characters escaped — '/', '%', a decimal point, an arbitrary-value bracket
{const esc=q=>q.replace(/(\\d)\\.(\\d)/g,'$1\\\\.$2').replace(/-\\[([^\\]\\s]*)\\]/g,(m,x)=>'-\\\\['+x+'\\\\]').replace(/(^|[^\\\\])([\\/%])/g,'$1\\\\$2');
 [Document.prototype,Element.prototype,DocumentFragment.prototype].forEach(P=>['querySelector','querySelectorAll','matches','closest'].forEach(k=>{const f=P[k];if(f)P[k]=function(q,...a){try{return f.call(this,q,...a)}catch(e){const r=typeof q==='string'&&e instanceof DOMException?esc(q):q;if(r===q)throw e;return f.call(this,r,...a)}}}))}
const drawer=()=>{const d=document.querySelector('[data-cart-drawer],.cart-drawer,#cart-drawer,aside.cart');if(!d)return;const cs=getComputedStyle(d),q=d.getBoundingClientRect();
 if(cs.position!=='fixed'||cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<.1||q.width<160||q.height<innerHeight*.5||q.right<=0||q.left>=innerWidth)return;
 const x=q.left+q.width/2<innerWidth/2?-105:105,init=d.className,set=()=>{if(d.className===init){d.style.setProperty('transform','translateX('+x+'%)','important');d.style.visibility='hidden'}else{d.style.removeProperty('transform');d.style.visibility=''}};
 d.style.transition='transform .35s ease,visibility .35s';set();new MutationObserver(set).observe(d,{attributes:true,attributeFilter:['class']})};
// a modal with no closed state: #modal was a full-screen fixed overlay with pointer-events:none and an #modal.open rule, but
// nothing hid it, so "Job Title / Company Name / Description..." sat over the whole job board (breadth run 112). A full-screen
// fixed overlay holding a button that ignores the pointer, or whose own .open/.active/.show state the page styles, stays
// hidden until its class list changes; a grain or cursor layer holds no button, a pinned section sits in a pin-spacer
const modal=()=>document.querySelectorAll('body *').forEach(d=>{const cs=getComputedStyle(d);if(cs.position!=='fixed'||d.dataset.sgModal||d.parentElement.classList.contains('pin-spacer'))return;const q=d.getBoundingClientRect();
 if(q.width<innerWidth*.8||q.height<innerHeight*.8||cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<.1||!d.querySelector('button'))return;
 // the page itself is no modal: a dashboard wrapped whole in "fixed inset-0 pointer-events-none z-50" (nav, main, h1) was
 // hidden as one and judged an empty dark screen (breadth run 121). An overlay holding the page's main, nav or h1, or most
 // of its elements, stays and takes the pointer back so its buttons and scrolling work
 if(d.querySelector('main,nav,h1')||d.querySelectorAll('*').length>document.body.querySelectorAll('*').length*.5){if(cs.pointerEvents==='none')d.style.pointerEvents='auto';return}
 const keys=[d.id&&'#'+d.id,...[...d.classList].map(c=>'.'+c)].filter(Boolean),states=['open','active','show','is-open','is-active','visible'];
 if(cs.pointerEvents!=='none'&&![...document.styleSheets].some(sh=>{try{return [...sh.cssRules].some(r=>r.selectorText&&keys.some(k=>states.some(c=>r.selectorText.includes(k+'.'+c))))}catch(e){return false}}))return;
 d.dataset.sgModal='1';const init=d.className,set=()=>{const shut=d.className===init;d.style.visibility=shut?'hidden':'';d.style.opacity=shut?'0':''};set();new MutationObserver(set).observe(d,{attributes:true,attributeFilter:['class']})});
addEventListener('load',drawer);addEventListener('load',modal);
let gT=0;addEventListener('load',ghost);addEventListener('scroll',()=>{clearTimeout(gT);gT=setTimeout(ghost,300)},{passive:true,capture:true});
document.readyState==='loading'?addEventListener('DOMContentLoaded',fitMasks):fitMasks();document.fonts&&document.fonts.ready.then(fitMasks);addEventListener('load',fitMasks);
// RENDERED-PAGE BACKSTOPS — authored custom CSS is invisible to the source
// contrast repair (cream label on a cream button; a global p{color} beating a
// dark footer's light ink), and auto-fit grids strand the last card alone.
const backstop=()=>{
 // color-mix() computes to color(srgb r g b / a) with 0-1 channels: unread, the walk skipped a cream card and judged its
// white copy against the dark section behind it (luxury fashion, run 27)
const rgb=c=>{const s=c&&c.startsWith('color(srgb ');if(!c||!(s||c.startsWith('rgb')))return null;const v=c.slice(c.indexOf(s?' ':'(')+1,-1).replace(/[,/]/g,' ').trim().split(/ +/).map(Number);
 return v.some(isNaN)||v.length<3?null:s?[v[0]*255,v[1]*255,v[2]*255,...v.slice(3)]:v};
 const L=v=>{const f=x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4};return .2126*f(v[0])+.7152*f(v[1])+.0722*f(v[2])};
 const ratio=(a,b)=>{const x=L(a),y=L(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
 // how much a layer hides what is under it: its fill or strongest gradient stop (a faint tint is no scrim)
 const cover=(es,weak)=>{const v=rgb(es.backgroundColor);let a=v?(v[3]===undefined?1:v[3]):0;const bi=es.backgroundImage;if(bi==='none')return a;if(bi.includes('url(')||!/rgba?\\(/.test(bi))return 1;
  // weak: a gradient scrim covers by its weakest stop (a bottom-only .9 → 0 fade left mid-hero copy bare, café run 12);
  // otherwise its strongest, so the recolour walk never guesses under a gradient
  let g=weak?1:0;for(const m of bi.matchAll(/rgba?\\(([^)]*)\\)/g)){const p=m[1].replace(/[,/]/g,' ').trim().split(/ +/),x=p.length>3?Number(p[3]):1;g=weak?Math.min(g,x):Math.max(g,x)}return Math.max(a,g)};
 // a vertical linear gradient's alpha at viewport y (null for any other gradient): a bottom-only .45 → transparent fade
 // "backed" white copy sitting where it is already clear, over a white wall (luxury fashion hero, breadth run 41)
 const gAt=(e,y)=>{const bi=getComputedStyle(e).backgroundImage,d=/^linear-gradient\\((?:(to top, |0deg, )|to bottom, |180deg, )?rgba?\\(/.exec(bi);if(!d||/\\),\\s*[\\w-]*gradient/.test(bi))return null;
  const st=[...bi.matchAll(/rgba?\\(([^)]*)\\)\\s*([\\d.]+%)?/g)].map(m=>{const p=m[1].replace(/[,/]/g,' ').trim().split(/ +/);return [p.length>3?Number(p[3]):1,m[2]?parseFloat(m[2])/100:null]});
  st.forEach((x,i)=>{if(x[1]===null)x[1]=st.length>1?i/(st.length-1):0});const q=e.getBoundingClientRect();let t=(y-q.top)/q.height;if(d[1])t=1-t;
  if(t<=st[0][1])return st[0][0];for(let i=1;i<st.length;i++)if(t<=st[i][1]){const u=st[i-1],w=st[i];return u[0]+(w[0]-u[0])*(t-u[1])/((w[1]-u[1])||1)}return st[st.length-1][0]};
 let moved=false;
 // an unsized portrait photo in normal flow renders a screen tall or more; one drawn off its own ratio is sized by its
 // frame (a 4/5 cover frame, luxury fashion run 138) and squaring it to 4/3 left the frame's caption floating in a void
 document.querySelectorAll('img').forEach(im=>{const r=im.getBoundingClientRect(),is=getComputedStyle(im);
  if(is.position==='absolute'||is.position==='fixed'||r.height<innerHeight*.9||r.height<r.width*1.2)return;
  if(im.naturalWidth&&Math.abs(r.height-r.width*im.naturalHeight/im.naturalWidth)>8)return;
  im.style.cssText+=';aspect-ratio:4/3;height:auto;object-fit:cover';moved=true});
 // a cover photo with height:100% inside a min-height-only frame resolves to auto and leaves the frame half empty
 document.querySelectorAll('img').forEach(im=>{const p=im.parentElement,is=getComputedStyle(im);if(!p||p.children.length!==1||is.objectFit!=='cover'||is.position==='absolute'||is.position==='fixed')return;
  const r=im.getBoundingClientRect();if(r.width<p.clientWidth*.9||p.clientHeight-r.height<40)return;
  p.style.height=getComputedStyle(p).height;im.style.height='100%';moved=true});
 // an inline height:100% on a card's photo beats the card's own img rule: the photo filled the grid-stretched card and pushed
 // its heading out the bottom onto the next section (food blog, breadth run 138) — a photo sharing its box with text drops it
 document.querySelectorAll('img').forEach(im=>{const p=im.parentElement;if(!p||im.style.height!=='100%'||p.scrollHeight<=p.clientHeight+8||![...p.children].some(x=>x!==im&&x.textContent.trim()))return;
  const h=im.offsetHeight;im.style.removeProperty('height');if(im.offsetHeight>=h)im.style.height='100%';else moved=true});
 if(innerWidth>760)document.querySelectorAll('body *').forEach(g=>{const cs=getComputedStyle(g);if(cs.display!=='grid'||cs.gridTemplateAreas!=='none')return;
  const kids=[...g.children].filter(k=>{const ks=getComputedStyle(k);return ks.display!=='none'&&ks.position!=='absolute'&&ks.position!=='fixed'});
  const n=kids.length,cols=cs.gridTemplateColumns.split(' ').length;
  if(n<4||cols<3||n%cols===0||n%cols>cols/2||kids.some(k=>{const ks=getComputedStyle(k);return ks.gridColumnStart!=='auto'||ks.gridColumnEnd!=='auto'}))return;
  for(let k=cols-1;k>=2;k--)if(n%k===0){g.style.gridTemplateColumns='repeat('+k+',minmax(0,1fr))';moved=true;return}});
 if(sliver())moved=true;
 // display:contents only lifts children into a flex/grid parent; under a block parent it just erases the element's own box.
 // [data-reveal-group]{display:contents} dropped a <section class=container>'s width and gutter: captions at x=0 (luxury, run 85)
 document.querySelectorAll('section,article,main,header,footer,aside,div,ul,ol,figure').forEach(e=>{const cs=getComputedStyle(e),p=e.parentElement;
  if(cs.display!=='contents'||!p||/flex|grid/.test(getComputedStyle(p).display))return;
  if(parseFloat(cs.paddingLeft)>0||parseFloat(cs.paddingTop)>0||parseFloat(cs.borderTopWidth)>0||cs.backgroundImage!=='none'||!/rgba\\(0, 0, 0, 0\\)|transparent/.test(cs.backgroundColor)){e.style.display='block';moved=true}});
 // a chart script's bar heights landed on the page shell: $$('.h-full').forEach((b,i)=>b.style.height=…+'%') caught the
 // h-full wrapper of header+main and the dashboard shrank to 40% of the screen over a void (run 89). main and its
 // ancestors never keep a percentage height under 100% set on their style
 for(let e=document.querySelector('main');e&&e!==document.body;e=e.parentElement){const v=e.style.height;if(v.endsWith('%')&&parseFloat(v)<100){e.style.height='';moved=true}}
 // a sidebar shell laid out as a column: <body class="flex flex-col h-screen"> put the w-64 aside above main, a 900px void
 // beside the four nav links (dashboard, breadth run 95). A flex column whose first child is a narrow sidebar (an aside, or
 // a sidebar/nav box of three or more links) followed by a wide sibling is a row; the wide sibling takes the rest
 innerWidth>760&&[document.body,...document.querySelectorAll('body div')].forEach(c=>{const cs=getComputedStyle(c);if(!cs.display.includes('flex')||!cs.flexDirection.startsWith('column'))return;
  const k=[...c.children].filter(x=>x.offsetHeight>0&&!/fixed|absolute/.test(getComputedStyle(x).position)),a=k[0],m=k[1];if(!a||!m)return;
  if(!(a.tagName==='ASIDE'||/sidebar|side-nav|sidenav/i.test(a.className+' '+a.id)&&a.querySelectorAll('a,button').length>=3))return;
  const W=c.clientWidth;if(a.offsetWidth>W*.3||m.offsetWidth<W*.6)return;
  c.style.flexDirection='row';Object.assign(m.style,{flex:'1 1 0%',minWidth:'0'});moved=true});
 // a full-width bar with no side padding: .nav{position:fixed;width:100%;padding-block:20px} put the brand at x=0 and its
 // backing pill ran off the screen (luxury, run 87). The bar whose ink (text, images, icons; not a full-width inner box)
 // touches a viewport edge takes a gutter there
 document.querySelectorAll('nav,header,[class*=nav],[class*=header]').forEach(b=>{const r=b.getBoundingClientRect(),cs=getComputedStyle(b);
  if(r.width<innerWidth*.9||!r.height||r.height>200||b.closest('[data-htrack],[data-marquee]'))return;let L=Infinity,R=-Infinity;const take=q=>{if(q.width&&q.height){L=Math.min(L,q.left);R=Math.max(R,q.right)}};
  const w=document.createTreeWalker(b,NodeFilter.SHOW_TEXT);for(let n;n=w.nextNode();)if(n.nodeValue.trim()){const tr=document.createRange();tr.selectNodeContents(n);take(tr.getBoundingClientRect())}
  b.querySelectorAll('img,svg').forEach(e=>{if(!e.parentElement.closest('svg'))take(e.getBoundingClientRect())});if(L===Infinity)return;
  if(L<4&&L>-40&&parseFloat(cs.paddingLeft)<8){b.style.paddingLeft='max(20px,3vw)';moved=true}if(R>innerWidth-4&&R<innerWidth+40&&parseFloat(cs.paddingRight)<8){b.style.paddingRight='max(20px,3vw)';moved=true}});
 // wrapping copy that runs flush to the viewport edge: its section lacks a gutter
 document.querySelectorAll('p,h1,h2,h3,h4,li,blockquote').forEach(el=>{const hb=el.closest('header');if(el.closest('[data-htrack],[data-marquee],nav')||hb&&!(hb.offsetHeight>=innerHeight*.3&&hb.offsetWidth>=innerWidth*.9))return;const r=el.getBoundingClientRect(),cs=getComputedStyle(el);
  // a header is skipped unless it is a full-width hero: a third of pages build the hero as <header class=hero> ("Quiet power."
  // at x=0, luxury, run 35); card headers stay skipped — a gallery card's header past the viewport padded the pinned track
  // the text, not the box: a full-width heading's own padding can inset it, or nothing does ("inside the bakery" at x=0, run 32)
  if(!r.width||cs.whiteSpace==='nowrap')return;const tr=document.createRange();tr.selectNodeContents(el);const t=tr.getBoundingClientRect();if(!t.width||(t.left>2&&t.right<innerWidth-2))return;const s=el.closest('section,header,footer,main>div,body>div');
  if(!s)return;const ss=getComputedStyle(s);if(parseFloat(ss.paddingLeft)<16||parseFloat(ss.paddingRight)<16){s.style.paddingInline='max(24px,4vw)';moved=true}});
 // a framed card's rows ran edge to edge: .c-row{padding:.75rem 0} in a bordered card with no padding put "Mercury Watch Gen3"
 // on its left border and the stock column's 400 on its right (dashboard, breadth run 144, judge 4). Text within 2px of the inner
 // edge of a box bordered on all four sides pads every in-flow child touching that edge, so the rows line up; a bleed lies further
 // out. When one of those children is a control, link, field or picture (a form's submit button) the card is left as written —
 // padding a button moves its label, not the button, and the labels above it went in alone (brutalist agency r143 probe)
 document.querySelectorAll('div,section,article,aside,li').forEach(c=>{const cs=getComputedStyle(c);if(['Top','Right','Bottom','Left'].some(k=>parseFloat(cs['border'+k+'Width'])<1||cs['border'+k+'Style']==='none'))return;const r=c.getBoundingClientRect();if(r.width<200||r.height<60||c.closest('nav,header,[data-htrack],[data-marquee]'))return;
  const L=r.left+parseFloat(cs.borderLeftWidth),R=r.right-parseFloat(cs.borderRightWidth),w=document.createTreeWalker(c,NodeFilter.SHOW_TEXT);let l=false,rt=false;
  for(let n;n=w.nextNode();){if(!n.nodeValue.trim()||n.parentElement===c)continue;const tr=document.createRange();tr.selectNodeContents(n);const t=tr.getBoundingClientRect();if(!t.width)continue;l=l||Math.abs(t.left-L)<2;rt=rt||Math.abs(t.right-R)<2}
  const kids=[...c.children].filter(k=>k.offsetHeight&&!/absolute|fixed/.test(getComputedStyle(k).position));
  [[l,'Left',k=>Math.abs(k.getBoundingClientRect().left-L)<2],[rt,'Right',k=>Math.abs(k.getBoundingClientRect().right-R)<2]].forEach(([on,side,touch])=>{if(!on)return;const t=kids.filter(touch);
   if(!t.length||t.some(k=>/^(?:A|BUTTON|INPUT|SELECT|TEXTAREA|IMG|PICTURE|VIDEO|SVG|CANVAS|IFRAME|LABEL)$/i.test(k.tagName)||getComputedStyle(k).display.startsWith('inline')))return;
   t.forEach(k=>{if(parseFloat(getComputedStyle(k)['padding'+side])<8){k.style['padding'+side]='1.5rem';k.dataset.sgPad='1';moved=true}})})});
 // .container{padding:0 24px} outranks section{padding-block:64px}: every <section class=container> lost its vertical rhythm and
 // ran into the next (Hindi coaching, run 15). Restore the bare section rule's padding where a class shorthand zeroed it
 const allRules=[...document.styleSheets].flatMap(sh=>{try{return[...sh.cssRules]}catch(e){return[]}}).filter(r=>r.selectorText),secRules=allRules.filter(r=>r.selectorText.trim()==='section');
 // a positioned svg the page never sized takes the width of its box from the viewBox ratio: a 300x120 flourish pinned
 // bottom-4 right-4 spread to 1264x506 across the dashboard's chart and table (run 88). A small drawing (viewBox at most 600
 // wide) that nothing sizes or stretches (no width/height/inset, nor left with right, by attribute, class, style or rule) takes its
 // viewBox size; a lone left only places it (a dashed doodle circle at left:-1rem ringed the kids hero text, run 93)
 document.querySelectorAll('svg[viewBox]').forEach(v=>{const cs=getComputedStyle(v),vb=(v.getAttribute('viewBox')||'').trim().split(/[\\s,]+/).map(Number);
  if(!/fixed|absolute/.test(cs.position)||v.hasAttribute('width')||v.hasAttribute('height')||v.parentElement.closest('svg')||!(vb[2]>0&&vb[3]>0)||vb[2]>600)return;
  if(v.getBoundingClientRect().width<innerWidth*.6||(c=>/(?:^|[\\s:])(?:w|h|size|inset|inset-x)-/.test(c)||/(?:^|[\\s:])left-/.test(c)&&/(?:^|[\\s:])right-/.test(c))(v.getAttribute('class')||'')||(s=>/width|height|inset/.test(s)||/left/.test(s)&&/right/.test(s))(v.getAttribute('style')||''))return;
  if(allRules.some(r=>{try{return v.matches(r.selectorText)&&(t=>/(?:^|;)\\s*(?:width|height|inset)/.test(t)||/(?:^|;)\\s*left/.test(t)&&/(?:^|;)\\s*right/.test(t))(r.style.cssText)}catch(e){return false}}))return;
  v.setAttribute('width',vb[2]);v.setAttribute('height',vb[3]);moved=true});
 // an svg is not stretched by its insets: #map-bg{position:absolute;inset:0} with viewBox 0 0 100 100 rendered 1280 wide
 // and 1280 tall, and the document scrolled 480px past the job board's app shell into empty grid (run 94). A positioned
 // svg with preserveAspectRatio="none" (asked to fill its box), inset on all four sides and sized nowhere fills that box
 document.querySelectorAll('svg[viewBox][preserveAspectRatio="none"]').forEach(v=>{const cs=getComputedStyle(v),k=v.getAttribute('class')||'',st=v.getAttribute('style')||'';
  if(!/fixed|absolute/.test(cs.position)||v.hasAttribute('width')||v.hasAttribute('height')||v.parentElement.closest('svg')||/(?:^|[\\s:])(?:w|h|size)-/.test(k)||/width|height/.test(st))return;
  const all=t=>/(?:^|;)\\s*inset\\s*:/.test(t)||['top','bottom','left','right'].every(x=>new RegExp('(?:^|;)\\\\s*'+x+'\\\\s*:').test(t)),rs=allRules.filter(r=>{try{return v.matches(r.selectorText)}catch(e){return false}}).map(r=>r.style.cssText);
  if(rs.some(t=>/(?:^|;)\\s*(?:width|height)\\s*:/.test(t))||!(/(?:^|[\\s:])inset-0(?:\\s|$)/.test(k)||all(st)||rs.some(all)))return;
  v.style.width='calc(100% - '+cs.left+' - '+cs.right+')';v.style.height='calc(100% - '+cs.top+' - '+cs.bottom+')';moved=true});
 // only a shorthand's side effect is undone: a rule that names padding-block/top/bottom (.hero{padding-block:0}) meant it
 if(secRules.length)document.querySelectorAll('section').forEach(s=>{const cs=getComputedStyle(s);if(s.offsetHeight>=innerHeight*.9)return;
  if(/padding-(?:block|top|bottom)/.test(s.style.cssText)||allRules.some(r=>{try{return r.selectorText.trim()!=='section'&&s.matches(r.selectorText)&&/padding-(?:block|top|bottom)/.test(r.style.cssText)}catch(e){return false}}))return;
  // padding-block lands in the logical longhands, not paddingTop/Bottom
  [['paddingTop','paddingBlockStart'],['paddingBottom','paddingBlockEnd']].forEach(([p,q])=>{const r0=secRules.filter(r=>r.style[p]||r.style[q]).pop(),want=r0&&(r0.style[p]||r0.style[q]);if(want&&!/^0(px)?$/.test(want)&&parseFloat(cs[p])===0&&!s.style[p]){s.style[p]=want;s.dataset.sgPad='1';moved=true}})});
 // an RTL drawer anchored left:0 but hidden with the LTR translateX(100%) parks mid-screen (perfume, runs 14-15, all 3 samples):
 // anchor it to the edge its transform pushes toward. left/right only, so the page's open-state transform still slides it in
 document.querySelectorAll('body *').forEach(d=>{const cs=getComputedStyle(d);if(cs.position!=='fixed'||cs.transform==='none')return;const r=d.getBoundingClientRect(),tx=new DOMMatrix(cs.transform).m41,base=r.left-tx;
  if(r.width<200||r.width>innerWidth*.95||Math.abs(tx)<r.width*.9||r.left>innerWidth-40||r.right<40)return;
  if(tx>0&&Math.abs(base)<4)Object.assign(d.style,{left:'auto',right:'0'});else if(tx<0&&Math.abs(base+r.width-innerWidth)<4)Object.assign(d.style,{right:'auto',left:'0'})});
 // a closed drawer parked off-screen still casts its shadow as a grey band on the viewport edge
 document.querySelectorAll('body *').forEach(d=>{const cs=getComputedStyle(d);if(cs.position!=='fixed'||cs.boxShadow==='none')return;const r=d.getBoundingClientRect();
  if(r.left>=innerWidth-1||r.right<=1||r.top>=innerHeight-1||r.bottom<=1)d.style.boxShadow='none'});
 if(moved&&window.ScrollTrigger){ScrollTrigger.sort();ScrollTrigger.refresh()}
 // a photo painted as a sibling layer's background-image is a photo too: unseen, the walk read the cream page beneath the
 // conference hero and turned its paper copy to #111 on a dark crowd shot (breadth run 47). data: textures and faint
 // overlays (grain) are not photos
 const media=[...document.querySelectorAll('img,video,canvas,picture'),...[...document.querySelectorAll('body *')].filter(e=>{const cs=getComputedStyle(e),bi=cs.backgroundImage,q=e.getBoundingClientRect();return bi.includes('url(')&&!bi.includes('data:')&&+cs.opacity>=.5&&q.width>120&&q.height>120})],plated=new Set(),
  // a plate's corners follow the page: a brief for "no rounded corners" got its hero lines in rounded glass pills (brutalist
  // agency, breadth run 125). Rounded only when the page rounds its own buttons, cards, inputs or images
  round=[...document.querySelectorAll('button,input,img,[class*="card"],[class*="btn"]')].some(e=>parseFloat(getComputedStyle(e).borderTopLeftRadius)>=2);
 // a section painted as its own photo (a gradient scrim over a url() background) is no ground the walk can read, so it stopped
 // there: a cream .9 → .2 fade to the right left the headline's end and the lede over the busy faces of a consultation photo
 // (law firm, breadth run 142, judge 4). A scrim the page authored for its ink (4.5:1 on its strongest stop) that is under .6
 // at either edge of the copy along its axis is firmed to .75 there by one more layer of that colour; every background list
 // gains a matching entry, so the photo keeps its size and place. A scrim blended into its photo (background-blend-mode:
 // overlay) covers nothing: that page's cream fade only tinted the faces, so it counts as 0 and the added layer paints normally
 const firm=(e,es,fg,r)=>{if(e.dataset.sgFirm)return;const pre=es.backgroundImage.split('url(')[0];if((pre.match(/gradient\\(/g)||[]).length!==1)return;
  const st=[...pre.matchAll(/rgba?\\(([^)]*)\\)\\s*([\\d.]+%)?/g)].map(m=>{const p=m[1].replace(/[,/]/g,' ').trim().split(/ +/).map(Number);return [p,p.length>3?p[3]:1,m[2]?parseFloat(m[2])/100:null]});if(st.length<2)return;
  st.forEach((x,i)=>{if(x[2]===null)x[2]=i/(st.length-1)});const k=st.reduce((s,v)=>v[1]>s[1]?v:s)[0];if(ratio(fg,k)<4.5)return;
  const d=(/^linear-gradient\\((to (?:right|left|top|bottom)|-?\\d+deg)?/.exec(pre)||[])[1]||'to bottom',h=/right|left|^90deg|^270deg/.test(d),rev=/left|top|^270deg|^0deg/.test(d),q=e.getBoundingClientRect();
  const at=t=>{t=Math.min(1,Math.max(0,rev?1-t:t));if(t<=st[0][2])return st[0][1];for(let i=1;i<st.length;i++)if(t<=st[i][2]){const u=st[i-1],w=st[i];return u[1]+(w[1]-u[1])*(t-u[2])/((w[2]-u[2])||1)}return st[st.length-1][1]};
  const w0=h?Math.min(at((r.left-q.left)/q.width),at((r.right-q.left)/q.width)):Math.min(at((r.top-q.top)/q.height),at((r.bottom-q.top)/q.height)),w=es.backgroundBlendMode.split(',')[0].trim()==='normal'?w0:0;if(w>=.6)return;
  e.dataset.sgFirm='1';const c='rgba('+k.slice(0,3).map(Math.round).join(',')+','+(1-.25/(1-w)).toFixed(2)+')',P={backgroundSize:'auto',backgroundPosition:'0% 0%',backgroundRepeat:'no-repeat',backgroundAttachment:'scroll',backgroundOrigin:'padding-box',backgroundClip:'border-box',backgroundBlendMode:'normal'},v={};
  for(const p in P)v[p]=es[p];const bi=es.backgroundImage;e.style.backgroundImage='linear-gradient('+c+','+c+'), '+bi;for(const p in P)e.style[p]=P[p]+', '+v[p]};
 document.querySelectorAll('body *').forEach(el=>{
  if(el.closest('script,style,svg,noscript')||![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))return;
  const cs=getComputedStyle(el),fg=rgb(cs.color);
  // visibility:hidden at load is usually a pending text reveal, not hidden copy
  if(!fg||fg[3]===0||(cs.webkitTextFillColor&&cs.webkitTextFillColor!==cs.color))return;
  const r=el.getBoundingClientRect();if(!r.width||!r.height)return;
  let bg=null,box=null,boxEl=null,grad=null,gE=null,tl=null,own=null;
  // blended ink (mix-blend-mode:difference nav) is legible by design; a recolor inverts it
  // under a gradient the walk never recolours, but a photo beneath it still gets the photo branch (band hero, run 14).
  // Over a photo difference ink is a patchwork of inverted pixels (hero headline, luxury fashion run 20): normal ink, photo branch
  // and any other blend over a photo is ink too: a header at mix-blend-mode:luminosity kept its near-black links near-black on
  // a dark rooftop photo, and the Kyoto café's nav read as nothing (breadth run 135)
  const overPh=()=>media.some(m=>{if(m.contains(el)||el.contains(m))return false;const q=m.getBoundingClientRect();return q.width>120&&q.height>120&&q.left<r.right&&q.right>r.left&&q.top<r.bottom&&q.bottom>r.top});
  // an out-of-flow box lies over whatever is painted beneath it, not over its parent: a transparent absolute header's cream
  // nav links were measured against the cream body and turned #111 on the dark hero under them (church, breadth run 81).
  // Past an absolute or fixed box the walk goes on from what is under the text
  // (only on screen, and only to what the hit stack paints below the box's own subtree, so two overlapping boxes never trade places)
  const under=e=>{const x=r.left+r.width/2,y=r.top+r.height/2;if(x<0||y<0||x>=innerWidth||y>=innerHeight)return e.parentElement;const st=document.elementsFromPoint(x,y),i=st.findLastIndex(u=>e.contains(u));return i<0?e.parentElement:st.slice(i+1).find(u=>!u.contains(e))||e.parentElement};
  for(let e=el,es,n=0;e&&n++<80;e=/absolute|fixed/.test(es.position)?under(e):e.parentElement){es=getComputedStyle(e);if(es.mixBlendMode!=='normal'){if(!overPh())return;e.style.mixBlendMode='normal'}
   if(es.backgroundImage.includes('url(')){firm(e,es,fg,r);return}const v=rgb(es.backgroundColor);
   if(v&&(v[3]===undefined||v[3]>.9)){bg=v;box=e.getBoundingClientRect();boxEl=e;break}
   // a section painted by its own ::before (inset:0, dark ink) read as the cream page beneath: its cream heading was
   // recolored to near-black on charcoal (waitlist CTA, breadth run 33) — a covering pseudo layer is the section's ground
   // measured against the rendered box: an inline link's clientWidth is 0, so its 0x2px underline ::after "covered" it and the
   // nav links went white on cream (real estate, breadth run 38)
   // a hover fill waiting at scaleX(0) is not the ground: the buttons' .btn::before (ink, scaleX 0) turned "Full collection" white
   // on cream, and the light button's paper fill turned the hero's buttons ink on a dark plate (luxury fashion, breadth run 75)
   const er=e.getBoundingClientRect();for(const pe of ['::before','::after']){const ps=getComputedStyle(e,pe);if(ps.content==='none'||!/absolute|fixed/.test(ps.position)||!(er.width>0&&er.height>0&&parseFloat(ps.width)>=er.width*.9&&parseFloat(ps.height)>=er.height*.9)||ps.opacity==='0'||ps.visibility==='hidden'||(m=>m&&(Math.hypot(+m[1],+m[2])<.05||Math.hypot(+m[3],+m[4])<.05))(/^matrix\\(([^,]+),([^,]+),([^,]+),([^,)]+)/.exec(ps.transform)))continue;
    if(ps.backgroundImage.includes('url('))return;const pv=rgb(ps.backgroundColor);if(pv&&(pv[3]===undefined||pv[3]>.9)){bg=pv;box=e.getBoundingClientRect();boxEl=e;break}}if(bg)break;
   if(v&&v[3]>=.5&&es.backgroundImage==='none'&&/fixed|sticky/.test(es.position)){tl=tl||v;continue}if(!own&&v&&v[3]>=.15&&es.backgroundImage==='none')own=[e,v];if(cover(es)>=.4){grad=es;gE=e;break}}
  bg=bg||rgb(getComputedStyle(document.documentElement).backgroundColor)||[255,255,255];
  if(bg.length>3&&bg[3]<.9)bg=[255,255,255];
  // a flat .9 fixed nav bar counted as a scrim, and a scrim with no photo behind it skipped the check: a black logo on
  // rgba(15,18,24,.9) shipped (dashboard, breadth run 32) — composite the first such layer over what lies beneath
  if(tl)bg=[0,1,2].map(i=>tl[3]*tl[i]+(1-tl[3])*bg[i]);
  // over a photo the pixels are unknown: a halo matched to the ink, never a recolor
  // body's background paints on the canvas, so a z-index:-1 photo sits above it even though body hit-tests first
  const ph=media.find(m=>{if(m.contains(el)||el.contains(m))return false;const q=m.getBoundingClientRect();return q.width>120&&q.height>120&&(!boxEl||boxEl.contains(m)||box.width*box.height>=q.width*q.height)&&q.left<r.right&&q.right>r.left&&q.top<r.bottom&&q.bottom>r.top});
  // a plate is tinted for the ink that asked for it; a sibling lede in another ink must read on that tint (band, run 14)
  const pa=[...plated].find(p=>p.contains(el));if(pa&&!(boxEl&&pa.contains(boxEl))){const t=rgb(getComputedStyle(pa).backgroundColor);if(t&&ratio(fg,t)<3){el.style.setProperty('color',L(t)>.18?'#111111':'#ffffff','important');el.style.textShadow='none'}return}
  if(tl&&ph)return;
  // ink that already reads on every solid stop of the gradient (white copy on a dark fade) is the authored design
  // …but only where the gradient is still there: copy on the clear end of a fade takes the photo branch
  // …and a fade with no photo behind it lies over solid ground: copy reads against the fade's strongest ink at its own
  // height, composited over that ground. A hero figure left in flow above its overlay copy put white copy on a .7 →
  // transparent fade over the cream page, its per-word reveal spans spread down the fade (long brief, run 64)
  const fs=grad&&!ph?[...grad.backgroundImage.matchAll(/rgba?\\([^)]*\\)/g)].map(m=>rgb(m[0])).filter(Boolean):[],ga=fs.some(v=>v[3]!==undefined&&v[3]<.3)?gAt(gE,(r.top+r.bottom)/2):null;
  if(ga!==null){let g0=[255,255,255];for(let e=gE.parentElement;e;e=e.parentElement){const v=rgb(getComputedStyle(e).backgroundColor);if(v&&(v[3]===undefined||v[3]>.9)){g0=v;break}}
   const k=fs.reduce((s,v)=>(v[3]??1)>(s[3]??1)?v:s);bg=[0,1,2].map(i=>ga*k[i]+(1-ga)*g0[i])}
  // a gradient on the photo's own ancestor paints beneath the photo: a tan section fill behind a campus shot passed dark
  // copy that sat on the photo itself (university, breadth run 68) — unless hit-testing puts the photo under that fill: a
  // z-index:-1 photo inside a hero that is no stacking context hides behind its gradient (long brief, run 62)
  else if(grad&&!(ph&&gE.contains(ph)&&(hs=>hs.indexOf(gE)<0||hs.indexOf(ph)<0||hs.indexOf(ph)<hs.indexOf(gE))(document.elementsFromPoint(Math.min(Math.max((r.left+r.right)/2,1),innerWidth-1),Math.min(Math.max((r.top+r.bottom)/2,1),innerHeight-1))))&&!(ph&&(g=>g!==null&&g<.3)(gAt(gE,(r.top+r.bottom)/2)))){if(!ph)return;const gc=[...grad.backgroundImage.matchAll(/rgba?\\([^)]*\\)/g)].map(m=>rgb(m[0])).filter(v=>v&&(v[3]===undefined||v[3]>=.4));if(!gc.length||gc.every(v=>ratio(fg,v)>=3))return}
  // a line mid-reveal is translated off its spot: hit-test its untransformed mask, which holds the resting position
  if(ph){let hp=el;while(hp.parentElement&&hp.parentElement!==document.body&&getComputedStyle(hp).transform!=='none')hp=hp.parentElement;const hr=hp.getBoundingClientRect(),st=document.elementsFromPoint(hr.left+hr.width/2,hr.top+hr.height/2),k=st.indexOf(ph);if(k>0&&boxEl&&boxEl!==document.body&&st.slice(0,k).includes(boxEl))return;
   const light=L(fg)>.3;el.style.textShadow=light?'0 1px 2px rgba(0,0,0,.55),0 2px 18px rgba(0,0,0,.6)':'0 0 2px rgba(255,255,255,.7),0 0 16px rgba(255,255,255,.85)';
   // halo and plate take the side the ink reads against: slate-400 axis labels (L .36) got cream plates and read 2.4:1
   // (dashboard, breadth run 45). The dark plate is half opaque, the cream one .8, so the split sits above the .18 of solid
   // grounds: tan eyebrows (L .25) read alike on either and keep cream
   // nothing painted between photo and copy (no scrim layer): frost the copy's own block, sized to the copy, never the photo
   if(k<0)return;
   // a scrim lies between the copy and the photo: a drawer covering the copy is not one (perfume cart over the hero, run 14)
   // and it lies under the copy itself: the headline's own plate, hit from a mid-reveal lede's container, left that lede grey on a
   // white wall (luxury fashion, breadth run 35)
   const ti=st.findIndex(e=>hp.contains(e)),sc=st.slice(ti+1,k).find(e=>!(e===el||e.contains(el)||el.contains(e))&&cover(getComputedStyle(e),true)>=.4&&(q=>q.left<=r.left+4&&q.right>=r.right-4&&q.top<=(r.top+r.bottom)/2&&q.bottom>=(r.top+r.bottom)/2)(e.getBoundingClientRect()));
   // a scrim only helps ink that contrasts with it: dark nav ink over a dark hero scrim read as nothing (law firm, run 13)
   // every solid stop must fail: white copy over a cream→dark fade is authored, not unreadable (perfume, run 14)
   if(sc){const ss=getComputedStyle(sc),cs0=[rgb(ss.backgroundColor),...[...ss.backgroundImage.matchAll(/rgba?\\([^)]*\\)/g)].map(m=>rgb(m[0]))].filter(v=>v&&(v[3]===undefined||v[3]>=.4));
    if(cs0.length&&cs0.every(v=>ratio(fg,v)<3)){const dark=cs0.reduce((s,v)=>s+L(v),0)/cs0.length>.18;el.style.setProperty('color',dark?'#111111':'#ffffff','important');el.style.textShadow=dark?'0 0 2px rgba(255,255,255,.7),0 0 16px rgba(255,255,255,.85)':'0 1px 2px rgba(0,0,0,.55),0 2px 18px rgba(0,0,0,.6)'}return}
   // start from the block, not the per-word/per-line reveal spans, or every word gets its own plate
   const qa=ph.getBoundingClientRect(),area=qa.width*qa.height;let c=el;while(c.parentElement&&c.parentElement!==document.body&&!c.parentElement.contains(ph)&&getComputedStyle(c).display.startsWith('inline'))c=c.parentElement;
   // a split headline is one plate, not one per line: only the first line-mask of "Autumn / Winter 26" was plated, a pale box
   // over the photo while the second line stayed dark on dark (luxury fashion, breadth run 132)
   while(c.matches('.line-mask,.word-mask')&&c.parentElement&&c.parentElement!==document.body&&!c.parentElement.contains(ph))c=c.parentElement;
   while(c.parentElement&&c.parentElement!==document.body&&!c.parentElement.contains(ph)){const pr=c.parentElement.getBoundingClientRect(),cr=c.getBoundingClientRect();if(pr.width*pr.height>area*.45||pr.width*pr.height>cr.width*cr.height*3)break;c=c.parentElement}
   if(!plated.has(c)){plated.add(c);const cs2=getComputedStyle(c),tint=light?'rgba(10,10,10,.5)':'rgba(250,248,244,.8)';Object.assign(c.style,{backgroundColor:tint,backdropFilter:'blur(8px)',webkitBackdropFilter:'blur(8px)'});
    // a block headline's box spans the column: its plate read as a dark bar across the photo (luxury fashion, breadth run 41).
    // Left-aligned copy keeps its place and its line breaks at fit-content width
    if(cs2.display==='block'&&/start|left/.test(cs2.textAlign)){const rg=document.createRange();rg.selectNodeContents(c);if(rg.getBoundingClientRect().width<c.getBoundingClientRect().width*.8)c.style.width='fit-content'}
    // breathing room as a spread shadow, not padding: this runs after scroll, and padding would shift the layout under the reader.
    // In px, capped: .6em of a display headline spread ~60px of dark tint over the eyebrow plate above it (band, run 25)
    if(parseFloat(cs2.paddingLeft)<8)c.style.boxShadow='0 0 0 '+Math.min(12,.6*parseFloat(cs2.fontSize))+'px '+tint;if(round&&parseFloat(cs2.borderTopLeftRadius)<1)c.style.borderRadius='8px'}
   return}
  const a=fg[3]===undefined?1:fg[3],seen=fg.slice(0,3).map((x,i)=>a*x+(1-a)*bg[i]);
  // copy on its own see-through plate is the authored contrast: white on rgba(0,0,0,.3) straddling a hero's dark band and
  // the cream page was measured against the cream alone and turned #111, dark on the band (conference, breadth run 115).
  // A plate whose colour the ink reads on firms up instead
  if(ratio(seen,bg)<2.5&&own&&ratio(fg,own[1])>=4.5){own[0].style.backgroundColor='rgba('+own[1].slice(0,3).map(Math.round).join(',')+',.82)';return}
  if(ratio(seen,bg)<2.5)el.style.setProperty('color',L(bg)>.18?'#111111':'#ffffff','important')});
};
// again once entrance reveals settle: masked headline lines hit-test as whatever lies beneath them at load (every rule is idempotent)
// the photo plate hit-tests, which only sees the viewport: re-check whatever scrolls into view
// stock is mood only: a stock photo inside a priced card would pose as that named item (spec: exact-entity
// assets only), so it becomes a typographic tile — same img element, so layout, classes and page scripts hold
// a product section names its cards too, priced or not: a toy library's unpriced "wooden rainbow stacker" showed a dark
// staircase (pastel kids, breadth run 110)
const NAMED_WORK=/(?:^|[\\s_-])(?:work|case|cases|case-stud\\w*|projects?|portfolio|products|shop|catalog(?:ue)?|collections?|bestsellers?|favou?rites|toys|recipes?)(?:[\\s_-]|$)/i,NAMED_PEOPLE=/(?:^|[\\s_-])(?:team|faculty|staff|attorneys?|lawyers?|members?|people|authors?|teachers?|mentors?|founders?|instructors?|doctors?|coaches|trainers?|speakers?)(?:[\\s_-]|$)/i,
 // a label numbered or dashed ("— selected studies", "01 / selected work") is read from its first word: the brutalist
 // gallery's two named studies kept desk stock as "Neon Grid" (breadth run 140)
 // a section's own heading names it when no id/class does ("Selected case studies", portfolio run 61); "work" needs its
 // qualifier and people the heading's start, so "Work smarter" or "Built for teams" over feature cards never match
 HEAD_WORK=/^(?:(?:selected|recent|featured|latest|our|my) work(?! [a-z])|(?:selected|recent|featured) stud(?:y|ies)|(?:selected |recent |featured |our |my )?(?:case stud(?:y|ies)|projects|portfolio))\\b/i,
 // a section's label may be an overline or eyebrow rather than a heading ("selected work", portfolio run 63), or sit just
 // before the section in a heading block of its own ("selected case studies" above a [data-stack])
 LBL='h1,h2,[class*=overline],[class*=eyebrow],[class*=kicker],[class*=section-label]',
 HEAD_PEOPLE=/^(?:meet (?:the|our) |our |the )?(?:team|faculty|attorneys|lawyers|people|instructors|teachers|mentors|speakers|founders|doctors|trainers|coaches|authors|crew|staff)\\b/i,
 // a product heading anywhere in the line ("this month's favorites"); plural only, so "your favorite tools" is no shop
 // a recipe names its dish (user decision 2026-11-01): "Gochujang salmon" over a stock pan of raw beef, a flour bag as
 // green-onion jeon (food blog, breadth runs 117 and 120)
 // a section labelled only "This week's staple" or "From the archive" still holds a recipe when its own parts say so — a
 // .featured-recipe-name, a "Get the recipe" link — and its stock of two people cooking stood in for the Kimchi Jjigae
 // (food blog, breadth run 133). Singular links only: a hero's "Browse recipes" is no dish
 RECIPE_IN=e=>[...e.querySelectorAll('[class*=recipe],a,button')].some(x=>x.matches('a,button')?/^\\s*(?:(?:get|read|view|see|open|print|cook|make|full|jump to)(?: (?:the|this))? recipe|recipe)\\s*(?:→|›|»|->)?\\s*$/i.test(x.textContent):/(?:^|[\\s_-])recipes?(?:[\\s_-]|$)/i.test(typeof x.className==='string'?x.className:'')),
 HEAD_ITEM=/\\b(?:favou?rites|bestsellers|best[- ]sellers|new arrivals|recipes|recipe (?:archive|index|box|of the (?:week|day))|(?:featured|latest|new|weekly) recipe)\\b/i;
// any currency sign, not a list: ₺ 42 on a Turkish bakery's cards read as price-less and kept stock ovens as the loaves (run 98)
const PRICE=/\\p{Sc}\\s?[0-9٠-٩]|[0-9٠-٩][0-9٠-٩.,]*\\s?(?:\\p{Sc}|zł|kr|USD|EUR|SAR|AED|INR|ر\\.س|د\\.إ|ريال|درهم)|(?:USD|EUR|SAR|AED|INR|Rs\\.?)\\s?[0-9]/u;
// a price the page marks but leaves bare: <span class="product-price">6.50</span> under six bakery loaves read as price-less, and
// stock café counters stood in for the Sourdough Loaf (one-word bakery, breadth run 134)
const PRICED=c=>[...c.querySelectorAll('[class*=price]')].some(p=>/^\\s*[0-9][0-9.,]*\\s*$/.test(p.textContent));
// a credit for a photo the page no longer shows: a stock photo turned name tile still credited its photographer under a
// page with no photo (sneakers, breadth run 106). A credit line whose photo path is nowhere in the page — markup, styles
// or scripts, past the credit and the image policy — leaves; an empty credit strip goes
const uncredit=()=>{const box=document.querySelector('[data-stock-media-attribution]');if(!box)return;const html=document.documentElement.outerHTML.replace(box.outerHTML,'').replace(/<meta[^>]*Content-Security-Policy[^>]*>/i,'');box.querySelectorAll('[data-sg-src]').forEach(s=>{let p;try{p=new URL(s.dataset.sgSrc).pathname}catch(e){return}if(!html.includes(p))s.remove()});const left=box.querySelectorAll('[data-sg-src]');if(!left.length)box.remove();else{const f=left[0].firstChild;if(f&&f.nodeType===3&&f.textContent===' · ')f.remove()}};
const tiles=()=>{
 const rgb=c=>{const v=(c||'').match(/[\\d.]+/g);return v&&v.length>=3?v.map(Number):null},esc=s=>s.replace(/[&<>"]/g,ch=>'&#'+ch.charCodeAt(0)+';');
 let acc=null;for(const b of document.querySelectorAll('a,button')){const v=rgb(getComputedStyle(b).backgroundColor);if(v&&(v[3]===undefined||v[3]>.9)&&Math.max(v[0],v[1],v[2])-Math.min(v[0],v[1],v[2])>40){acc=v;break}}
 // no saturated button: the colour the page writes most in (a teal place name, orange icons), then its darkest solid button;
 // the first heading's colour was white hero copy, and six white tiles read as "grey placeholder boxes" (real estate, run 91)
 // (the browser's default link blue is nobody's brand: unstyled photo-credit links turned one-word bakery tiles 0,0,238)
 const chroma=v=>Math.max(v[0],v[1],v[2])-Math.min(v[0],v[1],v[2]);
 if(!acc){const k={};for(const e of [...document.querySelectorAll('a,span,p,small,em,strong,h1,h2,h3,h4,label,i,svg')].slice(0,600)){if(!e.offsetWidth||e.closest('[style*="2147483647"]'))continue;const v=rgb(getComputedStyle(e).color);if(v&&chroma(v)>40&&!/^(0,0,238|85,26,139|0,0,255)$/.test(v.slice(0,3).join(','))){const s=v.slice(0,3).join(',');k[s]=(k[s]||0)+1}}const top=Object.entries(k).sort((a,b)=>b[1]-a[1])[0];if(top)acc=top[0].split(',').map(Number)}
 if(!acc){const d=[...document.querySelectorAll('a,button')].map(b=>rgb(getComputedStyle(b).backgroundColor)).filter(v=>v&&(v[3]===undefined||v[3]>.9)).sort((a,b)=>a[0]+a[1]+a[2]-b[0]-b[1]-b[2])[0];if(d&&d[0]+d[1]+d[2]<600)acc=d}
 acc=acc||[34,34,34];
 // ink is whichever of near-black / near-white contrasts more with the accent (a fixed luminance cut left white on peach);
 // near a tie light wins: black on a saturated red ties white at 4.2:1 by WCAG but reads as mud (sneakers, run 14)
 const lin=x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4},ya=.2126*lin(acc[0])+.7152*lin(acc[1])+.0722*lin(acc[2]);
 const ink=1.4*.99/(ya+.05)>(ya+.05)/.058?'#fbf8f3':'#161616',fill='rgb('+acc.slice(0,3).join(',')+')',area=innerWidth*innerHeight;let n=document.querySelectorAll('[data-sg-tile]').length;
 // a model that honours "no photo for a named item" can leave the slot an empty box instead (real estate, breadth run 30): it gets the tile as its background
 // or a box holding one small stand-in icon: six product cards each showed a beige box with a 20px glyph (luxury fashion, run 97)
 const icon=el=>el.children.length===1&&/^(?:svg|i)$/i.test(el.firstElementChild.tagName)&&(r=>r.width*r.height<=el.offsetWidth*el.offsetHeight*.12)(el.firstElementChild.getBoundingClientRect());
 // (a slot's tile covers it: measured at 236px, the sneaker box then grew to 335 and a 100% 100% tile sat letterboxed in beige)
 // or a box labelled only by its index: six sneaker cards each showed a dark gradient box reading 1 … 6 above the shoe's name and
 // price (breadth run 137, judge 4). A numeral is no picture, and its gradient is no photo (a url() background still is)
 const NUM=/^\\s*(?:#|no\\.?\\s*|n°\\s*)?\\d{1,2}\\s*$/i;
 // or a box holding one to three emoji as the item's picture: sneaker cards showed 👟 three times and 😎 for "Orbit 'Noir'"
 // (breadth run 144, judge 5), perfume cards 🌴 🌸 🕌 (runs 142–143). At most half its box's side: the 👟 drew 113px in 319
 const EMO=/^\\s*(?:[\\p{Extended_Pictographic}\\p{Emoji_Presentation}][\\uFE0F\\u200D\\p{Emoji_Modifier}]*){1,3}\\s*$/u;
 const emo=el=>(!el.children.length||el.children.length===1&&!el.firstElementChild.children.length&&/^(?:SPAN|I|B|EM|STRONG|P|DIV)$/.test(el.firstElementChild.tagName))&&EMO.test(el.textContent)&&!/url\\(/.test(getComputedStyle(el).backgroundImage)&&(r=>{const t=document.createRange();t.selectNodeContents(el);const q=t.getBoundingClientRect();return q.width*q.height<=r.width*r.height*.25&&(el.dataset.sgEmo='1')})(el.getBoundingClientRect());
 const slot=el=>el.tagName!=='IMG'&&((!el.children.length||icon(el))&&(t=>!t.trim()?getComputedStyle(el).backgroundImage==='none':!el.children.length&&NUM.test(t)&&!/url\\(/.test(getComputedStyle(el).backgroundImage))(el.textContent)||emo(el));
 // a stock video poster is stock too (portfolio run 63 s0: three case studies as Pexels clips) — only in a named section
 document.querySelectorAll('img,video,div,figure').forEach((im,i)=>{const sl=!im.dataset.sgTile&&slot(im),vid=im.tagName==='VIDEO';if(im.dataset.sgTile||!sl&&(vid?!/images\\.(?:pexels|unsplash)\\.com/.test(im.poster):im.tagName!=='IMG'||!/images\\.(?:pexels|unsplash)\\.com/.test(im.currentSrc||im.src)))return;
  if(!sl&&!vid&&!im.complete){im.addEventListener('load',tiles,{once:true});return}
  // hero-sized = wide AND large: two tall product cards a row (sneakers, run 18) are large but narrow; a full-width room row is wide but short
  // a priced item's small thumbnail is still its picture: six bakery cards each set a 70px Pexels crop of a counter beside the
  // croissant's name and price (breadth run 143, judge 5). Under 120×90 a stock img (not a slot or a video) is tiled only in a
  // priced card, and with the item's initials — a full name does not fit 70px
  const w=im.clientWidth,h=im.clientHeight,big=w>innerWidth*.6&&w*h>area*.25,small=w<120||h<90;if(small&&(sl||vid||w<40||h<40))return;
  // textContent: innerText drops visibility:hidden text, and an unrevealed (autoAlpha) card read as price-less (perfume, run 13)
  // two sizable photos means the walk left the item for its group: a price-less mood card took its neighbour's name (café gallery, run 16)
  // a named project or a named person is an item too (user decision 2026-10-26): case studies kept stock as "the work"
  // (portfolio, breadth runs 55–61). Without a price the section's own id/class names it — a whole word, so network or
  // framework never match — and the card is the first ancestor with a heading that has a sibling card (a single group photo under
  // "Meet the crew" is mood); a person shows their initials
  let se=null;const sec=(()=>{for(let e=im;e&&e!==document.body;e=e.parentElement){se=e;const t=(e.id||'')+' '+(typeof e.className==='string'?e.className:'');if(NAMED_WORK.test(t))return /recipe/i.test(t)?'r':'w';if(NAMED_PEOPLE.test(t))return 'p';if(e.tagName==='SECTION'){const gs=(own=>own.length?own:(p=>p&&!p.querySelector('img,video')?[...p.querySelectorAll(LBL)]:[])(e.previousElementSibling))([...e.querySelectorAll(LBL)]).slice(0,2).map(x=>x.textContent.replace(/\\s+/g,' ').trim().replace(/^[\\d\\s\\p{P}\\p{S}]+/u,''));return gs.some(g=>(HEAD_WORK.test(g)||HEAD_ITEM.test(g)))?(gs.some(g=>/recipe/i.test(g)&&HEAD_ITEM.test(g))?'r':'w'):gs.some(g=>HEAD_PEOPLE.test(g))?'p':RECIPE_IN(e)?'r':''}}return ''})();if((vid||big)&&!sec)return; // a full-width case-study screen is the work itself, not a hero
  // a recipe stands alone too: a featured recipe is one dish beside one photo with no sibling cards, and its stock pan of raw
  // beef read as the "Gochujang salmon" (food blog, breadth run 120); a block titled by the section's own label stays mood
  // a lone recipe is named by a real heading: a box holding only a .featured-recipe-name took its "Why it works:" lead-in as
  // the dish (food blog, breadth run 133), while the Kimchi Jjigae heading sat one level up
  // a named card may be a full-width screen (stacked case studies) in a full-width frame: in a named section the media count and
  // the sibling cards keep the walk at the item, so the size stop applies only outside one. A card has one heading: a block of three
  // priced cards over a stock reel named the reel after the first card (portfolio run 61); and it lies inside the section of what
  // named it (a .case-media wrapper names the work around it) — without the size stop a whole #work section, beside headed sections, was taken for a card (charity run 59)
  // a full-width priced row is still an item when it repeats: six stacked product rows (one heading, a price, a sibling of
  // the same tag and class priced too) kept counter-loaf stock as the croissant and the cinnamon roll (bakery, breadth run 138)
  // a case study may be its own section (one h2 over one video, sibling sections alike): the section is then the card when its
  // own class names one item (case-study, project — an about block in #shop is no product), unless its one heading is the
  // section's label or an h1 hero; a video's poster stand-in img is the video, not a second picture
  // (portfolio, breadth run 140: Orbit and Lumen kept stock tablet clips)
  let c=im.parentElement,card=null;for(let k=0;k<5&&c&&c!==document.body;k++,c=c.parentElement){const r=c.getBoundingClientRect(),H='h2,h3,h4,h5,[class*=name],[class*=title]';if([...c.querySelectorAll('img,video')].filter(x=>x.clientWidth>=120&&!x.hasAttribute('data-ship-fast-video-poster')).length>1)break;const named=sec&&(b=>b.contains(c)&&(c!==b||/(?:^|[\\s_-])(?:case|case-study|project|product)(?:[\\s_-]|$)/i.test((c.id||'')+' '+(typeof c.className==='string'?c.className:''))&&!c.querySelector('h1')&&c.querySelectorAll('h2,h3,h4,h5').length===1&&!(t=>HEAD_WORK.test(t)||HEAD_ITEM.test(t))(c.querySelector('h2,h3,h4,h5').textContent.replace(/\\s+/g,' ').trim())))(se.closest('section')||se)&&c.querySelector(H)&&c.querySelectorAll('h2,h3,h4,h5').length<2&&(sec==='r'&&c.querySelector('h2,h3,h4,h5')&&!(h=>h&&HEAD_ITEM.test(h.textContent))(c.querySelector('h1,h2,h3,h4,h5,h6'))||[...c.parentElement.children].some(x=>x!==c&&x.querySelector('img,video')&&x.querySelector(H)));const wide=r.width>innerWidth*.6&&r.width*r.height>area*.45,twin=wide&&!/^(?:SECTION|HEADER|FOOTER|MAIN)$/.test(c.tagName)&&c.querySelectorAll('h2,h3,h4,h5').length===1&&[...c.parentElement.children].some(x=>x!==c&&x.tagName===c.tagName&&x.className===c.className&&PRICE.test(x.textContent||''));if(!sec&&wide&&!twin)break;if(named||(!wide||twin)&&(PRICE.test(c.textContent||'')||PRICED(c))){card=c;break}}
  // an item is named by its own heading or caption; a priced card titled only by the photo's alt is people/mood, not a product.
  // A caption carries the price too (苺のミルクレープ ¥950, café gallery, run 16): the name is what precedes it
  if(small&&(!card||sec==='p'||!(PRICE.test(card.textContent||'')||PRICED(card))))return;const hd=card&&(card.querySelector('h1,h2,h3,h4,h5,h6,strong,[class*=name],[class*=title]')||card.querySelector('figcaption'));if(!hd||!hd.textContent.trim())return;
  // a picture slot sits above its item's name; an empty box below the heading is a list waiting for rows (cart drawer, run 30)
  if(sl&&!(im.compareDocumentPosition(hd)&4))return;
  // a person is named: a heading with a lowercase word (bar van/de/bin…) is a feature, and its photo is mood — a feature
  // block under "Coaches get superpowers" took the people heading and showed initials of "Tested in real gyms" (fitness, run 96)
  if(sec==='p'&&hd.textContent.search(PRICE)<0&&/(?:^|\\s)(?!(?:van|von|de|da|del|der|di|du|la|le|bin|al|y|e)\\s)\\p{Ll}/u.test(hd.textContent.trim()))return;
  const lb=hd.textContent.replace(/\\s+/g,' ').trim().replace(/^[“"‘'«]+(.*?)[”"’'»]+$/,'$1'),at=lb.search(PRICE),full=(at>0?lb.slice(0,at).replace(/[\\s·—–:-]+$/,''):lb).slice(0,40),
   name=(small||sec==='p'&&at<0)?full.split(' ').filter(x=>/^\\p{L}/u.test(x)&&!/^(dr|prof|mr|mrs|ms|mx|sri|shri|smt|adv|डॉ|प्रो|श्री|श्रीमती)\\.?$/i.test(x)).slice(0,2).map(x=>x[0].toUpperCase()).join('')||full:full,wide=/[\\u3000-\\u9fff\\uac00-\\ud7af\\uff00-\\uffef]/.test(name)?1:.58;
  // a label, not a glyph placeholder: framed name, item number, rule; long names split at the space nearest the middle
  let lines=[name];if(name.length>16&&name.includes(' ')){const sp=[...name].map((ch,k)=>ch===' '?k:-1).filter(k=>k>0).sort((a,b)=>Math.abs(a-name.length/2)-Math.abs(b-name.length/2))[0];lines=[name.slice(0,sp),name.slice(sp+1)]}
  const fs=small?Math.min(h*.42,w*.72/(name.length*wide)):Math.max(12,Math.min(h*.17,w*.72/(Math.max(...lines.map(l=>l.length))*wide))),lh=fs*1.15,top=h/2-(lines.length-1)*lh/2,rule=top+(lines.length-1)*lh+fs*.95;small||n++;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="'+ink+'" stop-opacity=".12"/><stop offset="1" stop-color="'+ink+'" stop-opacity="0"/></linearGradient></defs>'+
   '<rect width="100%" height="100%" fill="'+fill+'"/><rect width="100%" height="100%" fill="url(#g)"/><rect x="'+w*.06+'" y="'+h*.08+'" width="'+w*.88+'" height="'+h*.84+'" fill="none" stroke="'+ink+'" stroke-opacity=".4" rx="2"/>'+
   (small?'':'<text x="50%" y="'+(top-fs*1.05)+'" text-anchor="middle" font-family="Georgia,serif" font-size="'+Math.max(9,fs*.38)+'" letter-spacing="'+fs*.12+'" fill="'+ink+'" opacity=".7">N° '+String(n).padStart(2,'0')+'</text>')+
   lines.map((l,k)=>'<text x="50%" y="'+(top+k*lh)+'" text-anchor="middle" dominant-baseline="middle" font-family="Georgia,serif" font-size="'+fs+'" fill="'+ink+'">'+esc(l)+'</text>').join('')+
   (small?'':'<line x1="'+w*.44+'" x2="'+w*.56+'" y1="'+rule+'" y2="'+rule+'" stroke="'+ink+'" stroke-opacity=".5"/>')+'</svg>';
  im.dataset.sgTile='1';if(vid){im.querySelectorAll('source').forEach(s=>s.remove());im.removeAttribute('src');im.removeAttribute('autoplay');im.poster='data:image/svg+xml,'+encodeURIComponent(svg);im.load();return}if(sl){im.children.length?(im.firstElementChild.style.display='none'):(im.textContent='');Object.assign(im.style,{backgroundImage:'url("data:image/svg+xml,'+encodeURIComponent(svg)+'")',backgroundSize:'cover',backgroundPosition:'center'});return}[...im.parentElement.children].forEach(x=>{if(x!==im&&getComputedStyle(x).position==='absolute'&&x.textContent.replace(/\\s+/g,' ').trim()===full)x.style.display='none'});im.removeAttribute('srcset');im.parentElement.tagName==='PICTURE'&&im.parentElement.querySelectorAll('source').forEach(s=>s.remove());im.src='data:image/svg+xml,'+encodeURIComponent(svg);if(name)im.alt=name});uncredit()};
// a transparent fixed header stays transparent over scrolled content: nav ink lands on photos and copy (law firm, run 13).
// Past half a screen it gets a backing that contrasts with its own ink; near the top the authored see-through look returns
// color-mix() computes to color(srgb r g b / a) with 0-1 channels
const bar=()=>{const rgb=c=>{c=c||'';const p=c.startsWith('color('),v=c.replace(/^color\\(\\S+/,'').match(/[\\d.]+/g);if(!v||v.length<3)return null;const n=v.map(Number);return p?[n[0]*255,n[1]*255,n[2]*255,...n.slice(3)]:n},lum=v=>(.299*v[0]+.587*v[1]+.114*v[2])/255;
 // a gradient backs the bar only by its weakest stop: a fade to transparent (law firm, run 14) left links over the cards
 const weak=bi=>{if(bi==='none')return 0;if(bi.includes('url('))return 1;let g=1;for(const m of bi.matchAll(/rgba?\\(([^)]*)\\)/g)){const p=m[1].split(/[\\s,\\/]+/).filter(Boolean);g=Math.min(g,p.length>3?Number(p[3]):1)}return g};
 document.querySelectorAll('header,nav,[class*=header],[class*=navbar]').forEach(h=>{if(h.dataset.sgBar)Object.assign(h.style,{backgroundColor:'',backgroundImage:'',backdropFilter:'',webkitBackdropFilter:''});
  const cs=getComputedStyle(h),r=h.getBoundingClientRect(),v=rgb(cs.backgroundColor);
  // difference ink only reads over flat black or white; over a photo it lands mid-grey (law firm, run 13). Real ink lets the sweep judge it
  // and any blend on an opaque bar only lets the scrolled copy show through it: a multiply nav over a hero headline
  // read as the two colliding (food blog, breadth run 34)
  if(/fixed|sticky/.test(cs.position)&&(/difference|exclusion/.test(cs.mixBlendMode)||cs.mixBlendMode!=='normal'&&v&&(v[3]===undefined||v[3]>=.95)))h.style.mixBlendMode='normal';
  if(!/fixed|sticky/.test(cs.position)||r.top>2||r.width<innerWidth*.8||r.height>innerHeight*.3||scrollY<innerHeight*.5||weak(cs.backgroundImage)>=.6||(v&&(v[3]===undefined||v[3]>=.95||(v[3]>=.6&&parseFloat((cs.backdropFilter.match(/blur\\(([\\d.]+)/)||[])[1])>=6)))){delete h.dataset.sgBar;return}
  const ink=rgb(getComputedStyle(h.querySelector('a,button')||h).color)||[0,0,0],pg=rgb(getComputedStyle(document.body).backgroundColor),pgOk=pg&&pg[3]!==0;
  const bg=lum(ink)>.55?(pgOk&&lum(pg)<.35?pg:[16,16,16]):(pgOk&&lum(pg)>.65?pg:[250,248,244]);
  h.dataset.sgBar='1';Object.assign(h.style,{backgroundColor:'rgba('+bg.slice(0,3).join(',')+',.92)',backgroundImage:'none',backdropFilter:'blur(10px)',webkitBackdropFilter:'blur(10px)'})})};
addEventListener('scroll',()=>requestAnimationFrame(bar),{passive:true});
addEventListener('load',()=>{tiles();let tt;new MutationObserver(ms=>{if(ms.some(m=>[...m.addedNodes].some(n=>n.nodeType===1&&(n.tagName==='IMG'||n.querySelector('img')))))clearTimeout(tt),tt=setTimeout(tiles,60)}).observe(document.body,{childList:true,subtree:true})});
addEventListener('load',()=>{bar();backstop();setTimeout(backstop,1800);let t;addEventListener('scroll',()=>{clearTimeout(t);t=setTimeout(backstop,200)},{passive:true})});
window.SG=SG;window.$=window.$||$;window.$$=window.$$||$$;})();
</script>`

// inject runtime into a generated html doc (idempotent, dedupes CDN tags
// Mercury emits anyway). `motion` is the decided budget — stamped onto
// <html> so the runtime can enforce it (see BUD in RUNTIME).
export const assemble = (h: string, motion?: string): string => {
  for (const src of [
    'gsap@[0-9.]+/dist/gsap.min.js',
    'ScrollTrigger.min.js',
    'SplitText.min.js',
    'DrawSVGPlugin.min.js',
    'MorphSVGPlugin.min.js',
    'CustomEase.min.js',
    'Flip.min.js',
    'MotionPathPlugin.min.js',
    'lenis@',
  ])
    h = h.replace(
      new RegExp(
        `<script[^>]*src="[^"]*${src.replace(/[.@]/g, '.')}[^"]*"[^>]*>\\s*</script>`,
        'gi',
      ),
      '',
    )
  h = h.replace(/<script type="importmap">[\s\S]*?<\/script>/g, '') // ours is canonical
  // Model hallucination guard: `import Lenis from 'none'` (bare specifier
  // 'none') throws "Failed to resolve module specifier" and kills every module
  // script in the page — silently stranding the preview iframe. The following
  // `new Lenis(...)` rewrite already maps usage to SG.lenis.
  h = h.replace(/\b(?:import|export)\s[^;]*?from\s*['"]none['"];?/g, '')
  h = h.replace(/\bimport\s*['"]none['"];?/g, '')
  h = h.replace(/\bimport\s*\(\s*['"]none['"]\s*\)/g, 'Promise.resolve({})')
  // Script bodies only: run on the whole document, the bare-`Lenis` rewrite
  // put "(window.Lenis||function(){})" into visible copy that named the
  // library (breadth run 2026-10-25, creative-agency page).
  h = h.replace(
    /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (_m, open: string, body: string, close: string) =>
      open +
      body
        .replace(/\bnew\s+Lenis\s*\((?:[^)(]|\([^)(]*\))*\)/g, 'SG.lenis') // emitted boots → shared instance
        // Any remaining bare `Lenis` (extends/typeof/call sites the `new`
        // rewrite missed) resolves via the runtime's window.Lenis — never
        // throws ReferenceError. `import Lenis` keeps working via the importmap.
        .replace(
          /(?<![\w$.{])(?<!import\s)Lenis\b/g,
          '(window.Lenis||function(){})',
        )
        .replace(/\blenis\.on\(['"]scroll['"][^)]*\)/g, '') + // already wired
      close,
  )
  if (motion && !/data-sg-motion/.test(h))
    h = h.replace(
      /<html([^>]*)>/i,
      (_m, a) => `<html${a} data-sg-motion="${motion}">`,
    )
  h = authoredBlocklist(h)
  const head = RUNTIME_CDNS + utilityShim(h) + RUNTIME_CSS + RUNTIME
  if (/<head[^>]*>/i.test(h)) h = h.replace(/<head[^>]*>/i, (m) => m + head)
  else h = head + h
  return h
}

// A page that loads Tailwind itself and styles a class Tailwind also generates loses to the CDN's sheet, which lands
// last: `.table-row{display:grid}` became display:table-row and a product table stacked its headers (dashboard,
// breadth run 32). The CDN rebuilds when its config changes, so the page's own classes are blocklisted after its
// scripts; classes built in text/tailwindcss blocks stay, they are Tailwind's to emit.
const authoredBlocklist = (h: string): string => {
  if (!/cdn\.tailwindcss\.com/i.test(h)) return h
  const styles = (tw: boolean) =>
    [...h.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/gi)]
      .filter((m) => /text\/tailwindcss/i.test(m[1]) === tw)
      .map((m) => m[2])
      .join('\n')
  const css = styles(false)
  const tw = styles(true)
  const body = h.slice(Math.max(0, h.search(/<body[\s>]/i)))
  const tokens = new Set(
    [...body.matchAll(/\bclass="([^"]*)"/g)].flatMap((m) =>
      m[1].split(/\s+/).filter(Boolean),
    ),
  )
  const list = [...tokens].filter(
    (t) =>
      !tw.includes('.' + t) &&
      new RegExp(`\\.${t.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`).test(css),
  )
  if (!list.length) return h
  const script = `<script>window.tailwind&&(tailwind.config.blocklist=[...(tailwind.config.blocklist||[]),...${JSON.stringify(list)}])</script>`
  const end = h.toLowerCase().lastIndexOf('</body>')
  return end < 0 ? h + script : h.slice(0, end) + script + h.slice(end)
}

const UTILITY =
  /^(?:[a-z]+:)*-?(?:absolute|relative|fixed|sticky|inset|top|right|bottom|left|translate|[wh]|min-[wh]|max-[wh]|size|flex|grid|gap|[pm][xytrbl]?|space|text|font|bg|border|rounded|shadow|opacity|z|items|justify|self|place|col|row|leading|tracking|overflow|object|aspect|blur|backdrop|from|via|to|ring|inline|hidden|block)(?:-|$)/

// A hand-styled page (no Tailwind CDN) that still writes Tailwind utilities on a few
// decorative layers renders them unstyled: an `absolute left-[60%] w-[36vmin]` subject
// became a full-width block and left a 7-chapter story on empty screens (3D product,
// run 19). Load the CDN with preflight and container off, and blocklist every class the
// page styles itself, so it only adds the missing utilities and never overrides authored CSS.
const utilityShim = (h: string): string => {
  if (/cdn\.tailwindcss\.com/i.test(h)) return ''
  const css = [...h.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((m) => m[1])
    .join('\n')
  const body = h.slice(Math.max(0, h.search(/<body[\s>]/i)))
  const tokens = new Set(
    [...body.matchAll(/\bclass="([^"]*)"/g)].flatMap((m) =>
      m[1].split(/\s+/).filter(Boolean),
    ),
  )
  const authored = (t: string) =>
    new RegExp(`\\.${t.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`).test(css)
  const dead = [...tokens].filter((t) => UTILITY.test(t) && !authored(t))
  if (dead.length < 3) return ''
  const blocklist = [...tokens].filter(authored)
  return `<script src="https://cdn.tailwindcss.com"></script>
<script>tailwind.config={corePlugins:{preflight:false,container:false},blocklist:${JSON.stringify(blocklist)}}</script>
`
}
