// The reading presets, with the same values the extension uses (src/model/reading.ts).
const PRESETS = {
  dyslexia: 'Dyslexia',
  adhd: 'ADHD',
  'low-vision': 'Low vision',
  'visual-stress': 'Visual stress',
  standard: 'Standard',
};
const page = document.getElementById('page');
const picks = document.getElementById('picks');
// "Bold word beginnings", part of the ADHD preset: the first letters of each word in bold.
const texts = [...page.querySelectorAll('p')].map((p) => [p, p.innerHTML, p.textContent]);
const anchored = (text) =>
  text.split(/(\s+)/).map((word) => {
    if (!/\w/.test(word)) return word;
    const cut = Math.ceil(word.length * 0.4);
    return Object.assign(document.createElement('span'), { innerHTML: `<b>${word.slice(0, cut)}</b>${word.slice(cut)}` });
  });
const choose = (name) => {
  page.dataset.preset = name;
  for (const [p, html, text] of texts) {
    if (name === 'adhd') p.replaceChildren(...anchored(text));
    else p.innerHTML = html;
  }
  for (const b of picks.children) b.setAttribute('aria-pressed', b.value === name);
};
for (const [value, label] of Object.entries(PRESETS)) {
  const b = Object.assign(document.createElement('button'), { type: 'button', value, textContent: label });
  b.addEventListener('click', () => choose(value));
  picks.append(b);
}
choose('dyslexia');
