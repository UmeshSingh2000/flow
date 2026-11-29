import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const media = gsap.matchMedia();
media.add('(prefers-reduced-motion: no-preference)', () => {
  gsap.from('.intro > *', { y: 16, opacity: 0, stagger: 0.08, duration: 0.55 });
  gsap.from('.stack > *', { y: -8, opacity: 0, stagger: 0.09, duration: 0.4 });
  for (const section of document.querySelectorAll('.workflow, .features, .toolkit, .start')) {
    gsap.from(section.children, { scrollTrigger: { trigger: section, start: 'top 96%', once: true },
      y: 16, opacity: 0, stagger: 0.08, duration: 0.45 });
  }
});
const descriptions = [
  'Checkout collects the order and asks Payments to authorize it.',
  'Payments authorizes the charge and checks the active session.',
  'Auth validates the session before the payment can proceed.',
];
const cards = [...document.querySelectorAll('[data-node]')];
for (const card of cards) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = card.className;
  button.setAttribute('aria-pressed', String(card.classList.contains('primary')));
  button.append(...card.childNodes);
  card.replaceWith(button);
  button.addEventListener('click', () => {
    for (const item of document.querySelectorAll('.stack button')) {
      item.classList.toggle('primary', item === button);
      item.setAttribute('aria-pressed', String(item === button));
    }
    document.querySelector('#node-detail').textContent = descriptions[Number(card.dataset.node)];
  });
}

const steps = [
  ['Needs review', 'The source has changed.', 'Flow flags the Payments node when its linked file differs from the version you last reviewed.', 'payments.ts     Changed\nsession.ts      Unchanged'],
  ['Potentially affected', 'See who calls Payments.', 'Show impact reveals Checkout as a caller and Auth as a dependency. Those links tell you where to look next.', 'Checkout  →  calls       →  Payments\nPayments  →  depends on  →  Auth'],
  ['Up to date', 'Record what you reviewed.', 'After checking the source and updating the node’s Markdown, mark it reviewed. Flow remembers the saved file versions.', 'payments.ts     Unchanged\nsession.ts      Unchanged'],
];
const buttons = document.querySelectorAll('[data-step]');
buttons.forEach(button => button.addEventListener('click', () => {
  buttons.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  const values = steps[Number(button.dataset.step)];
  ['demo-status', 'demo-title', 'demo-copy', 'demo-code'].forEach((id, i) => {
    document.getElementById(id).textContent = values[i];
  });
  if (!motion.matches) gsap.fromTo('#demo-title, #demo-copy, #demo-code', { y: 6, opacity: 0.45 },
    { y: 0, opacity: 1, duration: 0.24, overwrite: true });
}));

const viewButtons = document.querySelectorAll('.view-controls button');
for (const button of viewButtons) {
  button.addEventListener('click', () => {
    for (const candidate of viewButtons) {
      const active = candidate === button;
      candidate.setAttribute('aria-pressed', String(active));
      const page = document.getElementById(candidate.getAttribute('aria-controls'));
      page.hidden = !active;
      if (active && !motion.matches) {
        gsap.fromTo(page, { y: 5, opacity: 0.7 }, { y: 0, opacity: 1, duration: 0.22, overwrite: true });
      }
    }
  });
}

const liveEditor = document.getElementById('live-editor');
liveEditor.addEventListener('toggle', () => {
  const container = liveEditor.querySelector('.editor-frame');
  if (!liveEditor.open || container.firstChild) return;
  const frame = document.createElement('iframe');
  frame.title = 'Flow project editor';
  frame.src = './app/';
  container.append(frame);
});
