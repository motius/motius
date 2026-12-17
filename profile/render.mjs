import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

const config = JSON.parse(await readFile('profile/config.json', 'utf8'));
const dark = config.palette.dark;
const light = config.palette.light;
const outputRoot = 'profile/cards';
const fontPath = 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2';
const sourceFont = await readFile(fontPath);
const data = await loadGitHubData();
const sampleData = data.sample === true;
const avatar = await readAvatar();

await mkdir(`${outputRoot}/dark`, { recursive: true });
await mkdir(`${outputRoot}/light`, { recursive: true });

const cardNames = [
  'header', 'about', 'stack', 'stats', 'languages', 'streak', 'projects-title',
  'project-campuscart', 'project-humanizzer', 'project-pipo', 'project-muzik',
  'link-github', 'link-linkedin', 'link-email', 'footer'
];
for (const themeName of ['light', 'dark']) {
  const theme = config.palette[themeName];
  const svgMap = await buildCards(themeName, theme);
  for (const [name, svg] of Object.entries(svgMap)) {
    await writeFile(`${outputRoot}/${themeName}/${name}.svg`, svg);
  }
  await writeFile(`profile/preview-${themeName}.html`, previewDocument(themeName, svgMap));
}
await writeFile('README.md', buildReadme());
await writeFile('preview.html', previewIndex());
console.log(`Rendered ${cardNames.length} cards in light and dark themes${sampleData ? ' using labeled sample data' : ' using fetched GitHub data'}.`);

async function loadGitHubData() {
  try {
    const parsed = JSON.parse(await readFile('profile/data/github.json', 'utf8'));
    if (parsed && Array.isArray(parsed.contributionDays) && Array.isArray(parsed.languages)) return parsed;
  } catch {}
  const today = new Date();
  const contributionDays = [];
  for (let i = 364; i >= 0; i--) {
    const date = new Date(today.getTime() - i * 86400000);
    const n = Number(createHash('sha1').update(date.toISOString().slice(0, 10)).digest('hex').slice(0, 2));
    contributionDays.push({ date: date.toISOString().slice(0, 10), count: n % 13 === 0 ? 0 : n % 7 });
  }
  return {
    sample: true,
    windowStart: contributionDays[0].date,
    windowEnd: contributionDays.at(-1).date,
    commits: 128,
    pullRequests: 18,
    issues: 24,
    stars: 42,
    repositories: 8,
    contributions: contributionDays.reduce((sum, day) => sum + day.count, 0),
    contributionDays,
    languages: [
      { name: 'TypeScript', color: '#3178C6', percent: 44 },
      { name: 'JavaScript', color: '#F1E05A', percent: 24 },
      { name: 'Python', color: '#3572A5', percent: 12 },
      { name: 'HTML', color: '#E34C26', percent: 10 },
      { name: 'CSS', color: '#563D7C', percent: 6 },
      { name: 'Other', color: '#8B949E', percent: 4 }
    ]
  };
}

async function readAvatar() {
  const meta = await sharp('profile/avatar.jpg').metadata();
  const width = meta.width ?? 960;
  const height = meta.height ?? 1280;
  const size = Math.min(Math.round(width * 0.625), Math.round(height * 0.47));
  const left = Math.max(0, Math.round((width - size) / 2));
  const top = Math.max(0, Math.round(height * 0.125));
  const crop = await sharp('profile/avatar.jpg')
    .extract({ left, top, width: size, height: size })
    .resize(40, 40, { fit: 'fill', kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels = [];
  for (let i = 0; i < 1600; i++) {
    const k = i * crop.info.channels;
    const r = crop.data[k];
    const g = crop.data[k + 1];
    const b = crop.data[k + 2];
    const row = Math.floor(i / 40);
    const col = i % 40;
    // Keep the original small head-shaped pixel portrait in the banner.
    const insidePortrait = ((col - 19.5) / 15) ** 2 + ((row - 19.5) / 20) ** 2 <= 1;
    pixels.push({ r, g, b, y: 0.2126 * r + 0.7152 * g + 0.0722 * b, empty: !insidePortrait });
  }
  const faceValues = pixels.filter((pixel) => !pixel.empty).map((pixel) => pixel.y);
  const min = Math.min(...faceValues);
  const max = Math.max(...faceValues);
  return pixels.map((pixel) => ({
    ...pixel,
    shade: pixel.empty ? 0 : Math.round((pixel.y - min) / Math.max(1, max - min) * 6)
  }));
}

async function buildCards(themeName, theme) {
  const cards = {};
  cards.header = await card('header', 1280, 420, theme, headerBody(themeName, theme), [config.name, config.role, config.location, config.username, 'PROFILE', 'ENGINEERING', 'SOFTWARE', 'KENYA']);
  cards.about = await card('about', 1280, 330, theme, aboutBody(theme), ['ABOUT', 'git log --graph', ...config.about.flatMap((item) => [item.when, item.message]), config.username]);
  cards.stack = await card('stack', 1280, 275, theme, stackBody(theme), ['STACK', 'TOOLS', ...config.stack]);
  cards.stats = await card('stats', 630, 390, theme, statsBody(theme), ['STATS', 'LAST 12 MONTHS', 'COMMITS', 'PULL REQUESTS', 'ISSUES', 'STARS', 'REPOS', ...statValues()]);
  cards.languages = await card('languages', 630, 390, theme, languagesBody(theme), ['LANGUAGES', 'TOP REPOSITORIES', ...data.languages.map((language) => `${language.name} ${Math.round(language.percent)}%`)]);
  cards.streak = await card('streak', 1280, 360, theme, streakBody(theme), ['CONTRIBUTION STREAK', 'LAST 12 MONTHS', 'TOTAL CONTRIBUTIONS', 'CURRENT STREAK', 'LONGEST STREAK', `${data.contributions}`, `${streaks().current.count}`, `${streaks().longest.count}`, ...streaks().dates]);
  cards['projects-title'] = await card('projects-title', 1280, 130, theme, projectsTitleBody(theme), ['SELECTED PROJECTS', 'BUILT WITH CURIOSITY', 'OPEN SOURCE', config.username]);
  for (const project of config.projects) {
    const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    cards[`project-${slug}`] = await card(`project-${slug}`, 630, 245, theme, projectBody(project, theme), [project.name, project.description, project.language, ...project.tags, 'OPEN REPOSITORY']);
  }
  for (const link of linkItems()) {
    const slug = link.key;
    cards[`link-${slug}`] = await card(`link-${slug}`, 280, 112, theme, linkBody(link, theme), [link.title, link.caption]);
  }
  cards.footer = await card('footer', 1280, 150, theme, footerBody(theme), ['git push origin main', 'Everything up-to-date', 'LOCAL PREVIEW']);
  return cards;
}

function card(name, width, height, theme, body, visibleText) {
  return embedFont(visibleText).then((font) => `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(name)} profile card for ${esc(config.name)}">\n<defs><style><![CDATA[@font-face{font-family:JetBrainsMono;font-style:normal;font-weight:400;src:url(data:font/woff2;base64,${font}) format('woff2')} .mono{font-family:JetBrainsMono,monospace} .card{fill:${theme.card};stroke:${theme.border};stroke-width:1.5} .title{font-size:18px;font-weight:700;letter-spacing:2px;fill:${theme.text}} .label{font-size:12px;letter-spacing:1.5px;fill:${theme.muted}} .body{font-size:17px;fill:${theme.text}} .small{font-size:13px;fill:${theme.muted}} .cell{animation:cycle 12s ease-in-out infinite;animation-delay:var(--d,0ms)} @keyframes cycle{0%,2%{opacity:0}16%,80%{opacity:1}92%,98%{opacity:0}100%{opacity:0}} @media(prefers-reduced-motion:reduce){.cell{animation:none!important;opacity:1!important}}]]></style></defs>\n<rect class="card" x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="16"/>\n${body}\n</svg>\n`);
}

async function embedFont(texts) {
  const chars = [...new Set(`${texts.join(' ')} 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:;!?@#%&*()[]{}<>+-_/\\|='"` )].join('');
  const bytes = await subsetFont(sourceFont, chars, { targetFormat: 'woff2' });
  return bytes.toString('base64');
}

function headerBody(themeName, theme) {
  const accent = theme.squares;
  const pieces = [];
  pieces.push(text(38, 30, 'MOGOI / PROFILE', 'label'));
  // The supplied image remains a 40 x 40 seven-shade portrait mosaic in the banner.
  for (let row = 0; row < 40; row++) {
    for (let col = 0; col < 40; col++) {
      const pixel = avatar[row * 40 + col];
      if (pixel.empty) continue;
      const shadeIndex = pixel.shade;
      const shades = themeName === 'dark'
        ? ['#5A0D12', '#741014', '#8D1117', '#B1141B', '#D4141A', '#F04449', '#FF5A5E']
        : ['#8E0A10', '#A70C12', '#BF1017', '#D8141A', '#E84B50', '#F08A80', '#F7C6BF'];
      const x = 38 + col * 8;
      const y = 55 + row * 8;
      pieces.push(`<rect class="cell" style="--d:${row * 40 + col}ms" x="${x}" y="${y}" width="6.8" height="6.8" rx="1.8" fill="${shades[shadeIndex]}"/>`);
    }
  }
  pieces.push(text(38, 400, '40 x 40 / PIXEL PORTRAIT', 'small'));
  const name = config.name.toUpperCase();
  const patterns = pixelFont();
  const columns = name.length * 6 - 1;
  const cell = Math.min(18, 680 / (columns * 1.24 - 0.24));
  const gap = Math.max(2, cell * 0.24);
  const step = cell + gap;
  const totalW = columns * step - gap;
  const left = 520 + Math.max(0, (690 - totalW) / 2);
  const top = 105;
  let order = 0;
  // Random-looking quiet cells beneath the letter shapes form the starting contribution graph.
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < columns; c++) {
      const n = (r * 37 + c * 19 + 13) % 17;
      const x = left + c * step;
      const y = top + r * step;
      const letterOn = name.split('').some((letter, letterIndex) => {
        const local = c - letterIndex * 6;
        return local >= 0 && local < 5 && patterns[letter]?.[r]?.[local] === '1';
      });
      if (!letterOn && n % 4 !== 0) continue;
      const fill = letterOn ? accent[4] : accent[0];
      if (letterOn) {
        pieces.push(`<rect class="cell" style="--d:${order++}ms" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${(cell - 1).toFixed(2)}" height="${(cell - 1).toFixed(2)}" rx="2.5" fill="${fill}"/>`);
      } else {
        pieces.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${(cell - 1).toFixed(2)}" height="${(cell - 1).toFixed(2)}" rx="2.5" fill="${fill}" opacity="0.72"/>`);
      }
    }
  }
  pieces.push(text(520, 272, `${config.role.toUpperCase()}  /  ${config.location.toUpperCase()}`, 'body'));
  pieces.push(text(520, 312, 'Curiosity into code. Ideas into impact.', 'body'));
  pieces.push(text(520, 365, `GITHUB.COM/${config.username.toUpperCase()}    //    WEB  +  AI  +  INNOVATION`, 'small'));
  pieces.push(`<rect x="520" y="382" width="${Math.min(210, config.name.length * 28)}" height="3" rx="1.5" fill="${accent[3]}"/>`);
  return pieces.join('\n');
}

function pixelFont() {
  return {
    A:['01110','10001','10001','11111','10001','10001','10001'], B:['11110','10001','10001','11110','10001','10001','11110'], C:['01111','10000','10000','10000','10000','10000','01111'], D:['11110','10001','10001','10001','10001','10001','11110'], E:['11111','10000','10000','11110','10000','10000','11111'], F:['11111','10000','10000','11110','10000','10000','10000'], G:['01111','10000','10000','10111','10001','10001','01111'], H:['10001','10001','10001','11111','10001','10001','10001'], I:['11111','00100','00100','00100','00100','00100','11111'], J:['00111','00010','00010','00010','10010','10010','01100'], K:['10001','10010','10100','11000','10100','10010','10001'], L:['10000','10000','10000','10000','10000','10000','11111'], M:['10001','11011','10101','10101','10001','10001','10001'], N:['10001','11001','10101','10011','10001','10001','10001'], O:['01110','10001','10001','10001','10001','10001','01110'], P:['11110','10001','10001','11110','10000','10000','10000'], Q:['01110','10001','10001','10001','10101','10010','01101'], R:['11110','10001','10001','11110','10100','10010','10001'], S:['01111','10000','10000','01110','00001','00001','11110'], T:['11111','00100','00100','00100','00100','00100','00100'], U:['10001','10001','10001','10001','10001','10001','01110'], V:['10001','10001','10001','10001','10001','01010','00100'], W:['10001','10001','10001','10101','10101','10101','01010'], X:['10001','10001','01010','00100','01010','10001','10001'], Y:['10001','10001','01010','00100','00100','00100','00100'], Z:['11111','00001','00010','00100','01000','10000','11111']
  };
}

function aboutBody(theme) {
  const parts = [text(34, 38, 'ABOUT', 'title'), text(34, 66, 'git log --graph  //  ideas, learning, and impact', 'small')];
  const x = 54;
  parts.push(`<path d="M${x} 98 V286" stroke="${theme.squares[3]}" stroke-width="3" fill="none"/>`);
  config.about.slice(0, 4).forEach((item, i) => {
    const y = 120 + i * 50;
    const hash = createHash('sha1').update(item.message).digest('hex').slice(0, 7);
    parts.push(`<circle class="cell" style="--d:${i * 210}ms" cx="${x}" cy="${y - 6}" r="6" fill="${theme.squares[3]}"/>`);
    parts.push(text(78, y, hash, 'small'));
    parts.push(text(160, y, item.message, 'body'));
    parts.push(text(1060, y, i === 0 ? '(HEAD -> main)' : item.when, 'small'));
  });
  parts.push(text(34, 310, `${config.username}  /  ${config.role}  /  ${config.location}`, 'small'));
  return parts.join('\n');
}

const stackIconMap = {
  'HTML5':'siHtml5','CSS3':'siCss3','JavaScript':'siJavascript','React':'siReact','TypeScript':'siTypescript','Tailwind CSS':'siTailwindcss','Node.js':'siNodedotjs','Express.js':'siExpress','Python':'siPython','REST APIs':'siPostman','Firebase':'siFirebase','Supabase':'siSupabase','PostgreSQL':'siPostgresql','Google AI Studio':'siGooglegemini','Gemini API':'siGooglegemini','GitHub':'siGithub'
};
function stackBody(theme) {
  const parts = [text(34, 38, 'STACK', 'title'), text(34, 64, '16 TOOLS  /  FULL-STACK + AI', 'small')];
  const cols = 8;
  const startX = 34;
  const startY = 84;
  const tileW = 148;
  const tileH = 80;
  config.stack.slice(0, 16).forEach((label, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const x = startX + col * 151;
    const y = startY + row * 90;
    parts.push(`<rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="10" fill="${theme.card}" stroke="${theme.border}"/>`);
    parts.push(`<rect class="cell" style="--d:${i * 80}ms" x="${x + 10}" y="${y + 13}" width="40" height="40" rx="8" fill="${theme.squares[1]}"/>`);
    const icon = simpleIcons[toolIcon(label)];
    if (icon) {
      parts.push(`<svg x="${x + 20}" y="${y + 23}" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="${icon.path}" fill="${theme.squares[4]}"/></svg>`);
    } else {
      parts.push(text(x + 22, y + 40, label.slice(0, 1).toUpperCase(), 'body', { fill: theme.squares[4], size: 20 }));
    }
    parts.push(text(x + 60, y + 39, label, 'small', { fill: theme.text, size: label.length > 13 ? 11 : 12 }));
    parts.push(text(x + 60, y + 57, `0${String(i + 1).padStart(2, '0')}`, 'small', { size: 10, fill: theme.muted }));
  });
  return parts.join('\n');
}

function toolIcon(label) {
  return ({
    'HTML5':'siHtml5','CSS3':'siCss3','JavaScript':'siJavascript','React':'siReact','TypeScript':'siTypescript','Tailwind CSS':'siTailwindcss','Node.js':'siNodedotjs','Express.js':'siExpress','Python':'siPython','REST APIs':'siPostman','Firebase':'siFirebase','Supabase':'siSupabase','PostgreSQL':'siPostgresql','Google AI Studio':'siGooglegemini','Gemini API':'siGooglegemini','GitHub':'siGithub'
  })[label];
}

function statValues() {
  return [data.commits, data.pullRequests, data.issues, data.stars, data.repositories].map(String);
}
function statsBody(theme) {
  const labels = [
    ['COMMITS', data.commits], ['PULL REQUESTS', data.pullRequests], ['ISSUES', data.issues], ['STARS', data.stars], ['REPOS', data.repositories]
  ];
  const parts = [text(26, 34, 'STATS', 'title'), text(26, 57, 'LAST 12 MONTHS', 'small')];
  if (sampleData) parts.push(text(472, 34, 'SAMPLE DATA', 'small', { fill: theme.squares[3], size: 10 }));
  const max = Math.max(1, ...labels.map(([, value]) => Number(value) || 0));
  const colors = theme.squares;
  labels.forEach(([label, value], i) => {
    const x = 34 + i * 116;
    const chartBottom = 318;
    const height = Math.max(14, Math.log1p(Number(value) || 0) / Math.log1p(max) * 174);
    parts.push(text(x, 92, String(value), 'body', { size: 17, fill: theme.text }));
    const count = Math.max(1, Math.min(14, Math.round(height / 12)));
    for (let b = 0; b < count; b++) {
      const y = chartBottom - (b + 1) * 12;
      parts.push(`<rect class="cell" style="--d:${i * 300 + b * 45}ms" x="${x}" y="${y}" width="72" height="9" rx="2" fill="${colors[Math.min(colors.length - 1, Math.floor(b / 3))]}"/>`);
    }
    parts.push(text(x - 2, 343, label, 'small', { size: label.length > 8 ? 9 : 10 }));
  });
  parts.push(text(26, 373, 'Source: public GitHub contributions and repositories', 'small', { size: 9 }));
  return parts.join('\n');
}

function languageShares() {
  const raw = data.languages.slice(0, 8).map((item) => ({ name: item.name, color: item.color || '#8B949E', pct: Math.max(0, Number(item.percent) || 0) }));
  if (!raw.length) return [{ name: 'No language data', color: '#8B949E', pct: 100 }];
  const sum = raw.reduce((a, item) => a + item.pct, 0) || 1;
  const scaled = raw.map((item) => ({ ...item, exact: item.pct / sum * 100, count: Math.floor(item.pct / sum * 100) }));
  let left = 100 - scaled.reduce((a, item) => a + item.count, 0);
  [...scaled].sort((a, b) => (b.exact - b.count) - (a.exact - a.count)).slice(0, left).forEach((item) => item.count++);
  return scaled;
}
function languagesBody(theme) {
  const parts = [text(26, 34, 'LANGUAGES', 'title'), text(26, 57, 'TOP 100 SQUARES  /  ONE SQUARE = 1%', 'small')];
  if (sampleData) parts.push(text(472, 34, 'SAMPLE DATA', 'small', { fill: theme.squares[3], size: 10 }));
  const shares = languageShares();
  const fills = [];
  for (const lang of shares) for (let i = 0; i < lang.count; i++) fills.push(lang.color);
  while (fills.length < 100) fills.push(theme.border);
  const startX = 30, startY = 82, cell = 15, gap = 3;
  for (let i = 0; i < 100; i++) {
    const x = startX + (i % 10) * (cell + gap);
    const y = startY + Math.floor(i / 10) * (cell + gap);
    parts.push(`<rect class="cell" style="--d:${i * 12}ms" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${fills[i]}"/>`);
  }
  const legendX = 220;
  shares.slice(0, 6).forEach((lang, i) => {
    const row = i % 3;
    const col = Math.floor(i / 3);
    const x = legendX + col * 190;
    const y = 112 + row * 64;
    parts.push(`<rect x="${x}" y="${y - 12}" width="13" height="13" rx="3" fill="${lang.color}"/>`);
    parts.push(text(x + 23, y, `${lang.name}  ${Math.round(lang.pct / (shares.reduce((s, l) => s + l.pct, 0) || 1) * 100)}%`, 'small', { size: 10 }));
  });
  parts.push(text(220, 340, 'Shares are aggregated from public owned repositories.', 'small', { size: 9 }));
  return parts.join('\n');
}

function streaks() {
  const days = [...data.contributionDays].sort((a, b) => a.date.localeCompare(b.date));
  let best = { count: 0, start: '', end: '' };
  let run = { count: 0, start: '', end: '' };
  for (const day of days) {
    if (day.count > 0) {
      if (!run.count) run.start = day.date;
      run.count++;
      run.end = day.date;
      if (run.count > best.count) best = { ...run };
    } else run = { count: 0, start: '', end: '' };
  }
  let last = days.length - 1;
  if (last >= 0 && days[last].count === 0 && (new Date(days[last].date).getTime() - new Date(days[last - 1]?.date ?? days[last].date).getTime()) <= 86400000) last--;
  let current = { count: 0, start: '', end: '' };
  for (let i = last; i >= 0 && days[i].count > 0; i--) {
    current.count++;
    current.start = days[i].date;
    if (!current.end) current.end = days[i].date;
  }
  if (!best.count) best = { count: 0, start: '', end: '' };
  return { current, longest: best, dates: [`BEST: ${best.start || 'N/A'} - ${best.end || 'N/A'}`, `CURRENT: ${current.end || 'N/A'}`] };
}
function streakBody(theme) {
  const details = streaks();
  const parts = [text(34, 36, 'CONTRIBUTION STREAK', 'title'), text(34, 62, '365 DAYS  /  PUBLIC GITHUB ACTIVITY', 'small')];
  if (sampleData) parts.push(text(1088, 36, 'SAMPLE DATA', 'small', { fill: theme.squares[3], size: 10 }));
  const days = [...data.contributionDays].sort((a, b) => a.date.localeCompare(b.date));
  const firstDow = days.length ? new Date(`${days[0].date}T00:00:00Z`).getUTCDay() : 0;
  const columns = Math.ceil((days.length + firstDow) / 7);
  const cell = Math.min(12, 820 / columns - 3.5);
  const gap = Math.max(3, (820 - columns * cell) / columns);
  const startX = 42;
  const startY = 105;
  const labels = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  for (const row of [1, 3, 5]) parts.push(text(35, startY + row * (cell + gap) + cell, labels[row].slice(0, 1), 'small', { size: 9 }));
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    const offset = i + firstDow;
    const col = Math.floor(offset / 7);
    const row = offset % 7;
    const count = day.count;
    const level = count === 0 ? 0 : count <= 2 ? 1 : count <= 5 ? 2 : count <= 9 ? 3 : 4;
    const x = startX + col * (cell + gap);
    const y = startY + row * (cell + gap);
    parts.push(`<rect class="cell" style="--d:${i * 4}ms" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${cell.toFixed(2)}" height="${cell.toFixed(2)}" rx="2.2" fill="${theme.squares[level]}"/>`);
  }
  const sx = 930;
  const stats = [
    ['TOTAL CONTRIBUTIONS', String(data.contributions)],
    ['CURRENT STREAK', `${details.current.count} days`],
    ['LONGEST STREAK', `${details.longest.count} days`]
  ];
  stats.forEach(([label, value], i) => {
    const y = 118 + i * 75;
    parts.push(text(sx, y, label, 'small', { size: 11 }));
    parts.push(text(sx, y + 27, value, 'body', { size: 21 }));
  });
  parts.push(text(sx, 336, `BEST ${details.longest.start || 'N/A'} - ${details.longest.end || 'N/A'}`, 'small', { size: 9 }));
  parts.push(text(35, 333, `Each square is a day  /  ${data.windowStart} — ${data.windowEnd}`, 'small', { size: 10 }));
  return parts.join('\n');
}

function projectsTitleBody(theme) {
  return [text(38, 44, 'SELECTED PROJECTS', 'title', { size: 22 }), text(38, 78, 'Building useful software across web, AI, automation, and mobile.', 'body'), text(38, 108, `${config.projects.length} REPOSITORIES  /  OPEN SOURCE`, 'small'), `<rect x="1120" y="52" width="110" height="3" rx="1.5" fill="${theme.squares[3]}"/>`].join('\n');
}
function projectBody(project, theme) {
  const parts = [text(24, 32, 'PROJECT / REPOSITORY', 'small', { size: 10 }), text(24, 77, project.name, 'title', { size: 24 }), text(24, 112, project.description, 'body', { size: 14 })];
  const langColor = project.language === 'TypeScript' ? '#3178C6' : project.language === 'JavaScript' ? '#F1E05A' : project.language === 'Kotlin' ? '#A97BFF' : theme.squares[3];
  parts.push(`<circle cx="33" cy="160" r="6" fill="${langColor}"/>`);
  parts.push(text(50, 165, project.language, 'small', { size: 11 }));
  let x = 24;
  for (const tag of project.tags.slice(0, 3)) {
    const width = Math.max(70, tag.length * 8 + 22);
    parts.push(`<rect x="${x}" y="187" width="${width}" height="27" rx="13" fill="${theme.squares[0]}" stroke="${theme.border}"/>`);
    parts.push(text(x + 10, 205, tag.toUpperCase(), 'small', { size: 9 }));
    x += width + 10;
  }
  parts.push(text(465, 224, 'OPEN REPOSITORY  ->', 'small', { size: 9, fill: theme.squares[3] }));
  return parts.join('\n');
}

function linkItems() {
  const candidates = [
    { key: 'github', title: 'GitHub', caption: 'SOURCE + PROJECTS', href: config.links.github, icon: 'siGithub' },
    { key: 'linkedin', title: 'LinkedIn', caption: 'CONNECT', href: config.links.linkedin, icon: null },
    { key: 'email', title: 'Email', caption: config.links.email, href: `mailto:${config.links.email}`, icon: null }
  ];
  return candidates.filter((item) => item.href);
}
function linkBody(link, theme) {
  const icon = link.icon ? simpleIcons[link.icon] : null;
  const parts = [`<rect x="17" y="16" width="38" height="38" rx="10" fill="${theme.squares[1]}"/>`];
  if (icon) parts.push(`<svg x="27" y="26" width="18" height="18" viewBox="0 0 24 24"><path d="${icon.path}" fill="${theme.squares[4]}"/></svg>`);
  else parts.push(text(29, 42, link.title[0], 'body', { fill: theme.squares[4], size: 18 }));
  parts.push(text(69, 32, link.title, 'title', { size: 14 }));
  parts.push(text(69, 51, link.caption, 'small', { size: 8 }));
  parts.push(text(69, 80, 'CLICK TO OPEN', 'small', { size: 8 }));
  return parts.join('\n');
}
function footerBody(theme) {
  const parts = [
    text(35, 46, 'motius@github:~$ git push origin main', 'body', { size: 17 }),
    text(35, 85, 'Everything up-to-date', 'small', { size: 12 }),
    text(1060, 46, 'LOCAL PREVIEW  /  READY TO REVIEW', 'small', { size: 9 })
  ];
  const count = 48;
  for (let i = 0; i < count; i++) {
    parts.push(`<rect class="cell" style="--d:${i * 20}ms" x="35" y="105" width="${Math.max(5, 1190 / count - 4)}" height="15" rx="3" fill="${theme.squares[Math.min(theme.squares.length - 1, Math.floor(i / 10))]}"/>`);
  }
  return parts.join('\n');
}

function text(x, y, value, cls = 'body', opts = {}) {
  const size = opts.size ?? null;
  const fill = opts.fill ? ` fill="${opts.fill}"` : '';
  const font = size ? ` font-size="${size}px"` : '';
  const weight = opts.weight ? ` font-weight="${opts.weight}"` : '';
  return `<text class="mono ${cls}" x="${x}" y="${y}"${fill}${font}${weight}>${esc(value)}</text>`;
}
function esc(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}
function statValueString() { return statValues().join(' '); }
function buildReadme() {
  const picture = (file, alt) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/dark/${file}.svg"><source media="(prefers-color-scheme: light)" srcset="profile/cards/light/${file}.svg"><img src="profile/cards/dark/${file}.svg" alt="${esc(alt)}" width="100%"></picture>`;
  const linked = (file, alt, href) => `<a href="${esc(href)}">${picture(file, alt)}</a>`;
  const p = [];
  p.push(`<p align="center"><img src="profile/avatar-ascii.png" alt="Full-length green ASCII-art portrait of ${esc(config.name)}, preserving the original 3:4 framing." width="360"></p>`);
  p.push(picture('header', `${config.name}, ${config.role} in ${config.location}; 40 by 40 pixel portrait and contribution-square name grid.`));
  p.push(picture('about', `About ${config.name}: a git-log-style summary of current interests and goals.`));
  p.push(picture('stack', `Technology stack for ${config.name}, including ${config.stack.slice(0, 8).join(', ')} and more.`));
  p.push('<table><tr><td width="50%">');
  p.push(picture('stats', 'Public GitHub commits, pull requests, issues, stars, and repository statistics.'));
  p.push('</td><td width="50%">');
  p.push(picture('languages', 'Language shares represented by a 100-square grid.'));
  p.push('</td></tr></table>');
  p.push(picture('streak', 'Contribution calendar and current and longest contribution streaks.'));
  p.push(picture('projects-title', 'Selected software projects.'));
  const projectFiles = config.projects.map((project) => `project-${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  for (let i = 0; i < projectFiles.length; i += 2) {
    p.push('<table><tr>');
    for (const j of [i, i + 1]) {
      const project = config.projects[j];
      if (!project) continue;
      const file = projectFiles[j];
      p.push(`<td width="50%">${linked(file, `${project.name}: ${project.description} Main language ${project.language}. Tags: ${project.tags.join(', ')}.`, project.url)}</td>`);
    }
    p.push('</tr></table>');
  }
  p.push('<table><tr>');
  for (const item of linkItems()) p.push(`<td width="${Math.floor(100 / linkItems().length)}%">${linked(`link-${item.key}`, `${item.title}: ${item.caption}`, item.href)}</td>`);
  p.push('</tr></table>');
  p.push(picture('footer', 'Terminal-style git push progress card.'));
  return `${p.join('\n\n')}\n`;
}
function previewDocument(themeName, cards) {
  const names = Object.keys(cards);
  const picture = (name) => `<figure><img src="/profile/cards/${themeName}/${name}.svg" alt="${esc(name)} profile card"><figcaption>${esc(name)}</figcaption></figure>`;
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mogoi Profile Cards — ${themeName}</title>
<style>
  body{margin:0;padding:24px;background:${config.palette[themeName].card};color:${config.palette[themeName].text};font:15px system-ui,sans-serif}
  .wrap{max-width:1280px;margin:auto}
  h1{font:700 22px system-ui;margin:0 0 20px}
  figure{margin:0 0 16px}
  img{display:block;width:100%;height:auto;border-radius:12px}
  .portrait{width:360px;max-width:100%;margin:0 auto 24px}
  figcaption{font:12px ui-monospace,monospace;color:${config.palette[themeName].muted};margin:6px 0 0}
  a{color:${config.palette[themeName].text}}
</style>
<main class="wrap"><h1>Mogoi's GitHub profile — ${themeName} theme</h1>
<figure class="portrait"><img src="/profile/avatar-ascii.png" alt="Full-length green ASCII-art portrait of ${esc(config.name)}"><figcaption>Green ASCII portrait — full 3:4 framing</figcaption></figure>
${names.map(picture).join('')}<p><a href="/preview.html">Back to both themes</a></p></main></html>`;
}
function previewIndex() {
  const figure = (themeName, name) => `<figure><img src="/profile/cards/${themeName}/${name}.svg" alt="${esc(themeName)} theme ${esc(name)} profile card"><figcaption>${esc(name)}</figcaption></figure>`;
  const section = (themeName) => `<section class="theme" id="${themeName}"><h2>${themeName.toUpperCase()} MODE</h2>${cardNames.map((name) => figure(themeName, name)).join('')}</section>`;
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mogoi Profile README Preview</title>
<style>
  *{box-sizing:border-box}html{scroll-behavior:smooth}
  body{margin:0;background:#080b10;color:#f0f6fc;font:15px system-ui,sans-serif}
  .top{position:sticky;top:0;z-index:2;padding:18px 24px;background:#0d1117;border-bottom:1px solid #30363d;display:flex;justify-content:space-between;align-items:center;gap:16px}
  .top h1{font-size:18px;margin:0}.top nav{display:flex;gap:16px}.top a{color:#ff8588}
  .wrap{max-width:1320px;padding:24px;margin:auto}.theme{margin:0 0 40px}
  .theme h2{font:700 15px ui-monospace,monospace;margin:0 0 12px;color:#ff8588}
  figure{margin:0 0 14px}img{display:block;width:100%;height:auto;border:1px solid #30363d;border-radius:12px}
  .portrait{width:360px;max-width:100%;margin:0 auto 28px}.portrait img{width:100%;height:auto}
  figcaption{font:12px ui-monospace,monospace;color:#8b949e;margin:5px 2px 0}
  .note{padding:0 24px 20px;color:#8b949e;text-align:center}
</style>
<header class="top"><h1>Mogoi — GitHub README preview</h1><nav><a href="#light">Light</a><a href="#dark">Dark</a><a href="https://github.com/motius/motius" target="_blank" rel="noreferrer">GitHub</a></nav></header>
<main class="wrap"><figure class="portrait"><img src="/profile/avatar-ascii.png" alt="Full-length green ASCII-art portrait of ${esc(config.name)}"><figcaption>Green ASCII portrait — full 3:4 framing</figcaption></figure>
${section('light')}${section('dark')}</main><p class="note">Local preview only. Changes have not been pushed to GitHub.</p></html>`;
}
