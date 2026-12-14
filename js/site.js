/* Page motion: smooth scroll, reveals and scroll-linked type. The hero canvas lives in hero-liquid.js. */
(() => {
'use strict';
const root = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const variant = root.dataset.hero;

// Illustrative City Twin grid (labelled as not real data on the page).
(() => {
  const el = document.getElementById('riskmap'); if (!el) return; let h = '';
  for (let r = 0; r < 8; r++) for (let c = 0; c < 14; c++){
    const ch = Math.abs((c - 1.4) * .52 - r + Math.sin(c * .65) * .7);
    h += '<i class="' + (ch < .75 ? 's' : ch < 1.8 ? 'm' : '') + '"></i>';
  }
  el.innerHTML = h;
})();

// About: wrap words in spans without touching inline markup. The text stays real text.
const revealEl = document.querySelector('[data-reveal]'); const words = [];
if (revealEl){
  const tw = document.createTreeWalker(revealEl, NodeFilter.SHOW_TEXT), nodes = [];
  while (tw.nextNode()) nodes.push(tw.currentNode);
  nodes.forEach(n => {
    const f = document.createDocumentFragment();
    n.textContent.split(/(\s+)/).forEach(part => {
      if (!part) return;
      if (/^\s+$/.test(part)){ f.append(part); return; }
      const s = document.createElement('span'); s.className = 'w'; s.textContent = part; f.append(s); words.push(s);
    });
    n.replaceWith(f);
  });
}

// The nav stays clear over the hero and turns frosted once content scrolls under it.
const nav = document.querySelector('.nav'), heroEl = document.querySelector('.hero');
const setNav = () => nav && nav.classList.toggle('solid', scrollY > (heroEl ? heroEl.offsetHeight - 80 : 40));
addEventListener('scroll', setNav, { passive: true }); setNav();

// No GSAP or reduced motion: everything stays in its final state.
if (!window.gsap || reduce){ root.classList.remove('motion'); return; }
gsap.registerPlugin(ScrollTrigger);

const lenis = new Lenis({ lerp: .09 });
lenis.on('scroll', () => { ScrollTrigger.update(); setNav(); });
gsap.ticker.add(t => lenis.raf(t * 1000));
gsap.ticker.lagSmoothing(0);
document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
  const id = a.getAttribute('href'); const t = id.length > 1 && document.querySelector(id); if (!t) return;
  e.preventDefault(); lenis.scrollTo(t, { offset: id === '#top' ? 0 : -76 });
  t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true });
}));

// The one hero entrance. The glass version draws its name in the canvas, so only the liquid
// version animates the DOM name.
const lines = variant === 'liquid' ? gsap.utils.toArray('.hero h1 .ln') : [];
if (lines.length) gsap.set(lines, { opacity: 0, yPercent: 40 });
gsap.set('.hero-row > *', { opacity: 0, y: 18 });
root.classList.remove('motion');
const tl = gsap.timeline({ defaults: { ease: 'power3.out' }, delay: .2 });
// the name's resting width comes from the CSS (narrower on phones)
const baseW = parseFloat(getComputedStyle(document.querySelector('.hero h1')).getPropertyValue('--w')) || 125;
if (lines.length) tl.to(lines, { opacity: 1, yPercent: 0, duration: 1.1, stagger: .12 }, 0)
                  .fromTo('.hero h1', { '--w': baseW + 25 }, { '--w': baseW, duration: 1.4, ease: 'power2.out', clearProps: '--w' }, 0);
tl.to('.hero-row > *', { opacity: 1, y: 0, duration: .8, stagger: .1 }, .5);

// Liquid version: the name narrows as you scroll away from it.
if (variant === 'liquid'){
  gsap.fromTo('.hero h1', { '--w': baseW }, { '--w': Math.round(baseW / 2), ease: 'none', immediateRender: false,
    scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
}
gsap.fromTo('.contact .h2', { '--w': 60 }, { '--w': 120, ease: 'none',
  scrollTrigger: { trigger: '.contact', start: 'top 85%', end: 'top 25%', scrub: true } });

// Blurt: as you scroll past the example, the filler words get struck out and the clean line arrives.
const said = document.querySelector('.said');
if (said){
  const fillers = [...said.querySelectorAll('.f')], clean = said.querySelector('.clean');
  const set = p => {
    fillers.forEach((f, i) => f.style.setProperty('--k', gsap.utils.clamp(0, 1, (p - i * .1) / .25)));
    clean.style.setProperty('--c', gsap.utils.clamp(0, 1, (p - .6) / .3));
  };
  set(0);
  ScrollTrigger.create({ trigger: said, start: 'top 80%', end: 'bottom 45%', scrub: true, onUpdate: s => set(s.progress) });
}

// About: words come into focus as you read.
if (words.length){
  words.forEach(w => w.style.setProperty('--p', 0));
  ScrollTrigger.create({ trigger: revealEl, start: 'top 80%', end: 'bottom 45%', scrub: true,
    onUpdate: s => { const n = words.length; words.forEach((w, i) => w.style.setProperty('--p', Math.min(1, Math.max(0, s.progress * n * 1.15 - i)))); } });
}

// Work: each card sinks back a little as the next one slides over it.
gsap.matchMedia().add('(min-width: 961px)', () => {
  const cards = gsap.utils.toArray('.scard');
  cards.forEach((c, i) => {
    const next = cards[i + 1]; if (!next) return;
    gsap.to(c, { scale: .93, filter: 'brightness(.96)', ease: 'none',
      scrollTrigger: { trigger: next, start: 'top bottom', end: 'top ' + (100 + (i + 1) * 16) + 'px', scrub: true } });
  });
});

addEventListener('load', () => ScrollTrigger.refresh());
if (document.fonts) document.fonts.ready.then(() => ScrollTrigger.refresh());
document.addEventListener('visibilitychange', () => { if (document.hidden) gsap.ticker.sleep(); else gsap.ticker.wake(); });
})();
