// Génère livret.html : 24 pages A5 dessinées sur un canevas 583 x 827 px
const fs = require('fs');
const path = require('path');

// ---------- Palette (légèrement revisitée) ----------
const C = {
  mint:  '#D8ECE3',   // fond vert sauge clair
  deep:  '#2E3F6E',   // indigo
  turq:  '#3A9C88',   // vert sauge soutenu
  coral: '#E26F57',   // terracotta
  sun:   '#EFB443',   // moutarde
  sunBg: '#F5D9A6',   // fond du sommaire
  cream: '#F6ECDF',
  white: '#FFFFFF',
  ink:   '#2B2F3A',
};

// ---------- Motifs géométriques ----------
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function qdisc(x, y, s, corner, color) {
  const cx = corner.includes('l') ? x : x + s, cy = corner.includes('t') ? y : y + s;
  const p1 = [cx === x ? x + s : x, cy], p2 = [cx, cy === y ? y + s : y];
  const a1 = Math.atan2(p1[1] - cy, p1[0] - cx), a2 = Math.atan2(p2[1] - cy, p2[0] - cx);
  let d = a2 - a1; while (d <= -Math.PI) d += 2 * Math.PI; while (d > Math.PI) d -= 2 * Math.PI;
  return `<path d="M${cx} ${cy}L${p1[0]} ${p1[1]}A${s} ${s} 0 0 ${d > 0 ? 1 : 0} ${p2[0]} ${p2[1]}Z" fill="${color}"/>`;
}
// texture : grille de pois (remplace les rayures)
function stripesSVG(x, y, s, color) {
  let out = `<g fill="${color}">`; const n = 4, pad = s * 0.17, step = (s - 2 * pad) / (n - 1);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out += `<circle cx="${x + pad + i * step}" cy="${y + pad + j * step}" r="${s * 0.055}"/>`;
  return out + '</g>';
}
// icône : trois vagues (remplace les hachures)
function wavesSVG(x, y, s, color) {
  let out = `<g fill="none" stroke="${color}" stroke-width="${s * 0.085}" stroke-linecap="round" stroke-linejoin="round">`;
  const w = s * 0.8, x0 = x + s * 0.1, amp = s * 0.09, seg = w / 4;
  for (let k = 0; k < 3; k++) {
    const yy = y + s * 0.25 + k * s * 0.25; let d = `M${x0} ${yy}`;
    for (let i = 0; i < 4; i++) d += `Q${x0 + seg * i + seg / 2} ${yy + (i % 2 ? amp : -amp) * 1.6} ${x0 + seg * (i + 1)} ${yy}`;
    out += `<path d="${d}"/>`;
  }
  return out + '</g>';
}
// formes géométriques variées
function shape(type, x, y, s, rot, color) {
  const cx = x + s / 2, cy = y + s / 2, tr = `transform="rotate(${rot} ${cx} ${cy})"`;
  switch (type) {
    case 'leaf': return `<path ${tr} d="M${x} ${y + s}A${s} ${s} 0 0 1 ${x + s} ${y}A${s} ${s} 0 0 1 ${x} ${y + s}Z" fill="${color}"/>`;
    case 'circle': return `<circle cx="${cx}" cy="${cy}" r="${s * 0.42}" fill="${color}"/>`;
    case 'half': return `<path ${tr} d="M${x} ${y + s}A${s / 2} ${s / 2} 0 0 1 ${x + s} ${y + s}Z" fill="${color}"/>`;
    case 'arch': return `<path ${tr} d="M${x} ${y + s}V${y + s / 2}A${s / 2} ${s / 2} 0 0 1 ${x + s} ${y + s / 2}V${y + s}Z" fill="${color}"/>`;
    case 'ring': return `<circle cx="${cx}" cy="${cy}" r="${s * 0.33}" fill="none" stroke="${color}" stroke-width="${s * 0.15}"/>`;
    case 'tri': return `<path ${tr} d="M${x} ${y}H${x + s}V${y + s}Z" fill="${color}"/>`;
  }
}
// grille de tuiles ; cells: tableau [col,row] à remplir (sinon toutes)
function pattern({ x, y, cols, rows, s, seed, colors, bgColors, skip = [], stripes = 0.1, stripeColors, empty = 0.08 }) {
  const r = rng(seed);
  const pick = a => a[Math.floor(r() * a.length)];
  const types = ['leaf', 'leaf', 'circle', 'half', 'arch', 'arch', 'ring', 'tri'], rots = [0, 90, 180, 270];
  let out = '';
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (skip.some(([a, b]) => a === i && b === j)) continue;
    const tx = x + i * s, ty = y + j * s;
    const roll = r();
    if (roll < empty) continue;
    const bg = r() < 0.55 ? pick(bgColors) : null;
    if (bg) out += `<rect x="${tx}" y="${ty}" width="${s + 0.6}" height="${s + 0.6}" fill="${bg}"/>`;
    if (roll < empty + stripes) { out += stripesSVG(tx, ty, s, pick(stripeColors || colors)); continue; }
    let c = pick(colors); let g = 0; while (c === bg && g++ < 10) c = pick(colors);
    out += shape(pick(types), tx, ty, s, pick(rots), c);
  }
  return out;
}
const svg = (inner, style = '') => `<svg class="abs" style="left:0;top:0;${style}" width="583" height="827" viewBox="0 0 583 827">${inner}</svg>`;
const icoStripes = (x, y, s, color) => svg(wavesSVG(x, y, s, color));

const dotsBg = (x, y, w, h, color, id) => svg(`<defs><pattern id="${id}" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="3.4" fill="${color}"/></pattern></defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${id})"/>`);
const ALL = [C.deep, C.turq, C.coral, C.sun, C.cream];

// ---------- Helpers HTML ----------
const box = (style, html, cls = '') => `<div class="abs ${cls}" style="${style}">${html}</div>`;
const pnum = (n, color = C.deep) => box(`right:30px;bottom:28px;color:${color}`, n, 'pnum');
const ul = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
const lineDot = (y, x2 = 108) => `<div class="abs" style="left:0;top:${y}px;width:${x2}px;height:2.5px;background:${C.coral}"></div><div class="abs" style="left:${x2 - 6}px;top:${y - 4.75}px;width:12px;height:12px;border-radius:50%;background:${C.coral}"></div>`;

const OLF = { 'cover-o': [500, 116, '1px', '1'], som: [500, 117, '-2px', '1'], coord: [500, 77, '-2px', '1'], exc: [600, 44, '2px', 'normal'], onum: [300, 200, '0', '1'] };
let olId = 0;
// contour vectoriel (SVG) : angles arrondis, pas de pointes ni de tracés internes
const outline = (html, style, cls, stroke, w, fill, dot = false) => {
  const [fw, fs, ls, lh] = OLF[cls]; const id = 'olg' + (olId++);
  const text = html.replace(/<span style="-webkit-text-stroke-color:([^;"]+);?">(.*?)<\/span>/g, '<tspan stroke="$1">$2</tspan>');
  let defs = '', paint = fill;
  if (typeof fill !== 'string') { defs = `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="1000"><stop offset="${fill.at / 1000}" stop-color="${fill.a}"/><stop offset="${fill.at / 1000}" stop-color="${fill.b}"/></linearGradient></defs>`; paint = `url(#${id})`; }
  return `<svg class="abs ol" data-fs="${fs}" data-fw="${fw}" data-lh="${lh}" style="${style};overflow:visible" width="10" height="10">${defs}<text x="0" y="0" font-family="Outfit" font-weight="${fw}" font-size="${fs}" style="letter-spacing:${ls}" fill="${paint}" stroke="${stroke}" stroke-width="${2 * w}" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke">${text}</text>${dot ? `<circle class="dot" r="${21 - w / 2}" fill="none" stroke="${stroke}" stroke-width="${w}"/>` : ''}</svg>`;
};
const vgrad = (a, b, at) => ({ a, b, at });
const outlineNum = (n, style, color, w, fill) => outline(`${n}`, style, 'onum', color, w, fill, true);
const OL_SCRIPT = `<script>document.fonts.ready.then(()=>{document.querySelectorAll('svg.ol').forEach(s=>{const t=s.querySelector('text');const p=document.createElement('div');p.style.cssText='position:absolute;left:-9999px;top:0;font-family:Outfit;font-weight:'+s.dataset.fw+';font-size:'+s.dataset.fs+'px;line-height:'+s.dataset.lh;p.innerHTML='X<span style="display:inline-block;width:1px;height:0"></span>';document.body.appendChild(p);const b=p.lastChild.getBoundingClientRect().bottom-p.getBoundingClientRect().top;p.remove();t.setAttribute('y',b);const L=t.getComputedTextLength();const c=s.querySelector('circle.dot');if(c){c.setAttribute('cx',L+2+21);c.setAttribute('cy',b-21);}s.setAttribute('width',L+60);s.setAttribute('height',b+20);});window.__olDone=true;});</script>`;
const H = (text, style, cls = 'h2') => box(style, text, cls);
const headIcon = (x, y, title, extra = '') => icoStripes(x, y, 62, C.turq) + H(title, `left:${x + 82}px;top:${y - 6}px;right:40px;${extra}`);

const logoCCAEM = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname, '../src/docx/word/media/image1.jpeg')).toString('base64');

// ---------- Pages ----------
const pages = [];
const page = (bg, html) => pages.push(`<section class="page" style="background:${bg}">${html}</section>`);

// 1. Couverture
const coverPattern = (seed) => svg(pattern({ x: 378, y: 0, cols: 3, rows: 13, s: 68.4, seed, colors: ALL, bgColors: [C.cream, C.white, C.mint], stripeColors: [C.white, C.coral, C.turq], stripes: 0.07 }));
page(C.white, `
  <div class="abs" style="left:0;top:0;width:583px;height:550px;background:${C.mint}"></div>
  ${coverPattern(11)}
  ${box(`left:46px;top:46px;width:310px;display:flex;gap:12px;align-items:center`, `<img src="${logoCCAEM}" style="width:58px;mix-blend-mode:multiply"><div class="kicker" style="color:${C.deep}">Commission de Coordination de l'Aide aux Enfants Victimes de Maltraitance (CCAEVM)<br><b>Arrondissement de Liège, Division de Huy</b></div>`)}
  ${box(`left:46px;top:192px;width:320px;color:#fff`, `UN AVIS<br>NE COÛTE`, 'cover-t')}
  ${outline(`RIEN`, `left:42px;top:326px`, 'cover-o', '#fff', 2.5, C.mint)}
  ${icoStripes(46, 598, 58, C.coral)}
  ${box(`left:46px;top:676px;width:290px;color:${C.ink}`, `Manuel pour la prise en charge de situations de maltraitance`, 'cover-sub')}
  ${icoStripes(380, 690, 58, C.turq)}
`);

// 2. Page de garde (commission)
const whiteCluster = svg(pattern({ x: 378, y: 207, cols: 3, rows: 4, s: 68.4, seed: 5, colors: [C.white, C.white, C.white, C.sun], bgColors: [C.coral], stripes: 0, empty: 0.02 }));
page(C.coral, `
  <div class="abs" style="left:0;top:415px;width:583px;height:353px;background:${C.mint}"></div>
  ${whiteCluster}
  ${box(`left:52px;top:64px;width:120px;height:114px`, `<img src="${logoCCAEM}" style="width:100%;filter:invert(1);mix-blend-mode:screen">`)}
  ${box(`left:52px;top:200px;width:300px;color:#fff`, `CCAEVM`, 'kick-big')}
  ${H(`Arrondissement de Liège,<br>Division de Huy`, `left:52px;top:500px;width:420px;color:#fff`, 'h-soft')}
  ${icoStripes(470, 500, 62, C.white)}
  ${box(`left:52px;top:598px;width:470px`, `<p>Commission de Coordination de l'Aide aux Enfants Victimes de Maltraitance (CCAEVM)</p>`, 'body')}
`);

// 3. Introduction
page(C.white, `
  ${dotsBg(0, 0, 583, 827, '#B6DACB', 'd1')}
  <div class="abs" style="left:73px;top:300px;width:510px;height:330px;background:#fff"></div>
  ${lineDot(340, 92)}
  ${H(`INTRODUCTION`, `left:115px;top:318px;color:${C.turq}`, 'h1')}
  ${box(`left:115px;top:378px;width:428px`, `<p>Toute personne en contact avec des enfants ou des adolescents est susceptible d'être un jour confrontée à une situation de maltraitance. Ce manuel a pour objectif de la soutenir dans sa réflexion et ses démarches.</p><p>Nous remercions nos collègues des trois Commissions de Coordination de l'Aide aux Enfants Victimes de Maltraitance de la Province du Luxembourg à l'origine de ce support que nous avons adapté à notre territoire.</p>`, 'body')}
`);

// 4-5. Sommaire
const toc = (rows) => rows.map(([p, t, lvl, sub]) => {
  if (lvl === 0) return `<div class="toc0"><span class="tp">${p}</span><span>${t}</span></div>`;
  if (lvl === 1) return `<div class="toc1"><span class="tp">${p || ''}</span><span><i class="b">•</i>${t}</span></div>`;
  return `<div class="toc2"><span><i class="c">○</i>${t}</span></div>`;
}).join('');
page(C.sunBg, `
  ${outline(`S<span style="-webkit-text-stroke-color:${C.coral}">O</span>MMAIRE`, `left:0;top:-4px;white-space:nowrap`, 'som', '#fff', 2.5, C.sunBg)}
  <div class="abs" style="left:99px;top:118px;width:3px;height:604px;background:${C.coral}"></div>
  <div class="abs" style="left:94px;top:716px;width:13px;height:13px;border-radius:50%;background:${C.coral}"></div>
  ${box(`left:36px;top:146px;width:520px`, toc([
    ['p.1', '1. Un avis ne coûte rien…', 0],
    ['p.2', '2. Qu’est-ce qu’une situation de maltraitance ?', 0],
    ['p.3', 'La maltraitance physique', 1], ['p.4', 'La maltraitance psychologique', 1], ['p.5', 'La maltraitance sexuelle', 1],
    ['p.6', 'La négligence', 1], ['p.7', 'Les situations à haut risque', 1],
    ['p.8', '3. Que puis-je faire face à une situation de maltraitance ?', 0],
    ['p.9', 'J’identifie mes limites', 1],
    ['p.10', 'Je suis attentif à la notion de secret professionnel et au devoir de discrétion', 1],
    ['', 'La violation du secret professionnel', 2],
    ['', 'Le devoir de discrétion', 2],
    ['', 'Le secret professionnel partagé', 2],
    ['', 'Exception : à quelles conditions puis-je rompre le secret professionnel ?', 2],
    ['', 'L’état de nécessité', 2],
    ['p.15', 'Je fais appel à d’autres intervenants', 1],
    ['', 'Équipe SOS Enfants', 2], ['', 'Le Service de l’Aide à la Jeunesse (SAJ)', 2],
    ['p.19', '4. Coordonnées des services repris dans cette brochure', 0],
    ['p.19', 'L’équipe SOS Enfants de Huy', 1],
    ['p.19', 'Le Conseiller de l’Aide à la Jeunesse et le Service de l’Aide à la Jeunesse (SAJ) de Huy', 1],
    ['p.19', 'Le Parquet du Procureur du Roi', 1],
  ]), 'toc compact')}
`);

// p.1 Un avis ne coûte rien
page(C.white, `
  ${svg(pattern({ x: 192, y: 0, cols: 6, rows: 5, s: 68.4, seed: 3, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.coral], skip: [[0, 2], [0, 3], [0, 4], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]] }))}
  <div class="abs" style="left:58px;top:282px;width:467px;height:545px;background:${C.mint}"></div>
  ${outlineNum('1', `left:64px;top:150px`, C.coral, 2, vgrad('#fff', C.mint, 132))}
  ${H(`UN AVIS<br>NE COÛTE RIEN`, `left:58px;top:368px;width:467px;text-align:center;color:#fff`, 'h1')}
  ${box(`left:104px;top:490px;width:376px`, `<p>À tout moment, en tant qu'intervenant confronté à une situation de maltraitance, je peux demander un avis auprès d'une équipe SOS Enfants, d'un Service de l'Aide à la Jeunesse (SAJ), sans entrer dans une logique de signalement, pour autant que cette demande soit faite dans le respect de l'anonymat du jeune et de sa famille.</p><p>Je peux ainsi être conseillé par un professionnel.</p>`, 'body')}
  ${pnum(1)}
`);

// p.2 Qu'est-ce
page(C.white, `
  ${svg(pattern({ x: 425, y: 80, cols: 3, rows: 3, s: 70, seed: 41, colors: ALL, bgColors: [C.cream], stripeColors: [C.coral] }))}
  <div class="abs" style="left:58px;top:183px;width:467px;height:644px;background:${C.mint}"></div>
  ${outlineNum('2', `left:62px;top:46px`, C.coral, 2, vgrad('#fff', C.mint, 137))}
  ${H(`QU’EST-CE<br>QU’UNE SITUATION<br>DE MALTRAITANCE ?`, `left:58px;top:288px;width:467px;text-align:center;color:#fff`, 'h1')}
  ${box(`left:96px;top:450px;width:394px`, `<p>Toute maltraitance n'est pas visible. Elle peut prendre la forme de violences physiques, de sévices corporels, mais aussi d'abus sexuels, de violences psychologiques ou de négligences graves qui compromettent le développement physique, psychologique ou affectif du jeune. Une attitude ou un comportement maltraitant peut être intentionnel ou non. Contrairement aux idées reçues, la maltraitance est présente dans tous les milieux socio-économiques, elle peut toucher un nourrisson, un jeune enfant, un adolescent (fille ou garçon), un seul membre d'une fratrie ou encore son ensemble.</p>`, 'body')}
  ${pnum(2)}
`);

// p.3 Physique
const alert = `<div class="alert">Les signes d’alerte sont notamment :</div>`;
page(C.white, `
  ${svg(pattern({ x: 0, y: -10, cols: 8, rows: 3, s: 73, seed: 77, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.coral, C.sun] }))}
  ${headIcon(58, 272, `La maltraitance<br>physique`)}
  ${box(`left:58px;top:396px;width:467px`, `<p>Il s'agit de tout traumatisme physique non accidentel infligé à un jeune comme les coups, les gifles, les morsures, les brûlures, ou encore le syndrome du bébé secoué…</p>${alert}${ul([
    'le constat de lésions et/ou de fractures et la localisation de celles-ci sur le corps,',
    'l\'absence d\'explication plausible de la part du jeune et/ou de ses parents,',
    'des versions contradictoires ou une explication sans lien avec les traces observées,',
    'le caractère répétitif de lésions d\'âges différents,',
    'le délai trop long entre le traumatisme et la recherche d\'une aide médicale,',
    'la surmédicalisation et/ou la surmédication.'])}`, 'body')}
  ${pnum(3)}
`);

// p.4 Psychologique
page(C.white, `
  ${svg(pattern({ x: -40, y: 690, cols: 3, rows: 2, s: 70, seed: 12, colors: [C.sun, C.cream, C.deep], bgColors: [C.white], stripeColors: [C.coral], skip: [[2, 0]] }))}
  ${headIcon(58, 86, `La maltraitance<br>psychologique`)}
  ${box(`left:58px;top:208px;width:467px`, `<p>Ces types de mauvais traitements se traduisent par des interactions négatives répétées à l'encontre d'un jeune, le dénigrement systématique, le rejet, les menaces, le chantage affectif, l'humiliation, les insultes, les menaces d'abandon, les critiques constantes, l'absence d'attention bienveillante, le déni des besoins fondamentaux ou de l'existence même du jeune, son instrumentalisation dans les situations conflictuelles entre parents, sa victimisation dans les situations de violence conjugale.</p><p>À l'inverse, ces mauvais traitements peuvent également se traduire par trop d'investissement, de pressions, par des attitudes contrôlantes voire intrusives.</p>${alert}${ul([
    'le jeune est le bouc émissaire, il est jugé responsable de tous les problèmes de la famille,',
    'il est séquestré, enfermé, privé de vie sociale,',
    'on lui assigne des tâches et des responsabilités non compatibles avec son âge et sa qualité de jeune,',
    'il fait l\'objet d\'attentes disproportionnées et de pressions psychologiques : chantage, séduction, exigences démesurées des résultats scolaires,',
    'les punitions sont inadéquates ou démesurées,',
    'le jeune est surprotégé, n\'a aucune autonomie,',
    'le jeune adopte un discours calqué sur celui d\'un adulte.'])}`, 'body sm')}
  ${pnum(4)}
`);

// p.5 Sexuelle
page(C.white, `
  ${headIcon(58, 86, `La maltraitance<br>sexuelle`)}
  ${box(`left:58px;top:200px;width:480px`, `<p style="margin-bottom:4px">La maltraitance sexuelle est définie comme la participation ou la présence d'un jeune à des activités sexuelles ou sexualisées :</p>${ul([
    'qu\'il n\'est pas en mesure de comprendre ou de consentir,',
    'qui sont inappropriées à son âge et à son développement,',
    'qu\'il subit sous la contrainte : par la violence, la menace, le chantage ou/et la séduction,',
    'ou qui transgressent les interdits fondamentaux en ce qui concerne les rôles familiaux.'])}${alert}${ul([
    '<b>Traumatiques</b> : présence d\'œdèmes, hématomes, griffures, dilacérations au niveau des régions génitales, perte de la virginité ;',
    '<b>Généraux</b> : douleurs abdominales vagues, vomissements, troubles du comportement alimentaire, prise ou perte de poids, troubles du sommeil, maux de tête, infections génito-urinaires à répétition, encoprésie secondaire, aménorrhée, énurésie ;',
    '<b>Psychologiques</b> : angoisses, sentiment de honte, perte de l\'estime de soi, peur inexpliquée de grossesse, difficulté dans la gestion des émotions ;',
    '<b>Comportementaux</b> : comportement érotisé, jeux sexuels sans rapport avec le niveau de développement de l\'enfant, masturbation compulsive, stratégies d\'évitement et/ou hypervigilance, propos relatant la vision de scènes pornographiques ;',
    '<b>Sociaux</b> : refus de contact avec certains adultes sans raison apparente, agressivité.'])}`, 'body sm')}
  ${pnum(5)}
`);

// p.6 Négligence
page(C.white, `
  ${svg(pattern({ x: -18, y: 0, cols: 2, rows: 3, s: 70, seed: 31, colors: [C.deep, C.sun, C.cream], bgColors: [C.white], stripes: 0 }) + pattern({ x: 300, y: 0, cols: 4, rows: 2, s: 70, seed: 9, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.sun] }))}
  ${headIcon(58, 246, `La négligence`)}
  ${box(`left:58px;top:328px;width:467px`, `<p>La négligence renvoie à une situation de carences qui risque de compromettre le développement physique et/ou psychologique du jeune.</p>${alert}${ul([
    'l\'habillement : ses vêtements sont toujours trop grands ou trop petits ou encore inadaptés aux conditions climatiques,',
    'le logement : insalubrité, nombre insuffisant de lits, défaut de protection (escaliers, source de chaleur…),',
    'le défaut de surveillance, les accidents domestiques à répétition,',
    'le manque de stimulation/d\'attention : omniprésence du numérique,',
    'l\'absence de soins médicaux appropriés : absence de consultation en cas de maladie, pas de suivi d\'une rééducation prescrite,',
    'l\'absence d\'attention aux besoins physiques et psychologiques de base du jeune : le manque d\'hygiène corporelle, carences alimentaires, non-respect du rythme de sommeil, le manque de considération de l\'obligation scolaire.'])}`, 'body sm')}
  ${pnum(6)}
`);

// p.7 Haut risque
page(C.white, `
  ${svg(pattern({ x: 378, y: 192, cols: 3, rows: 10, s: 68.4, seed: 57, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.sun, C.turq, C.coral] }))}
  ${headIcon(58, 80, `Les situations<br>à haut risque`)}
  ${box(`left:58px;top:196px;width:290px`, `<p>Le terme communément utilisé de «&nbsp;jeune à risque&nbsp;» insiste sur le fait que le danger potentiel auquel le jeune est exposé par son environnement paraît suffisamment avéré pour justifier une aide.</p><p>Il s'agit de situations où la maltraitance n'est pas avérée mais où le contexte de vie du jeune est très inquiétant : conflit extrêmement important entre parents, au sein de la fratrie, pathologie mentale de l'un des parents, alcoolisme, toxicomanie, prostitution, violence conjugale, (cyber)harcèlement…</p><p>Ces situations peuvent impacter le développement du jeune qui peut manifester différents symptômes tels que : la suradaptation, la parentification, le silence, les conduites à risque ainsi que tout autre comportement d'autodestruction.</p>`, 'body')}
  ${box(`right:24px;bottom:20px;width:36px;height:30px;background:${C.deep}`, '')}
  ${pnum(7, '#fff')}
`);

// p.8 Section 3
page(C.white, `
  <div class="abs" style="left:0;top:0;width:583px;height:580px;background:${C.mint}"></div>
  ${H(`QUE PUIS-JE FAIRE<br>FACE À UNE SITUATION<br>DE MALTRAITANCE ?`, `left:0;top:56px;width:583px;text-align:center;color:#fff`, 'h1')}
  ${outlineNum('3', `left:8px;top:218px`, C.coral, 2, C.mint)}
  ${box(`left:182px;top:226px;width:358px`, `<p>En vertu de l'obligation légale d'assistance à personne en danger (art.&nbsp;299 du Code pénal), toute personne confrontée à une situation de péril grave est tenue d'apporter une aide ou de faire appel à une aide appropriée, sans se mettre elle-même ou mettre autrui gravement en danger.</p><p>Par ailleurs, conformément à l'article&nbsp;3 du décret du 12&nbsp;mai 2004 relatif à l'aide aux enfants victimes de maltraitance, tout intervenant est tenu, dans les limites de sa mission et de sa capacité à agir, d'apporter aide et protection à l'enfant victime ou suspecté d'être victime de maltraitance.</p>`, 'body')}
  ${svg(pattern({ x: -10, y: 580, cols: 9, rows: 4, s: 68, seed: 51, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.coral] }))}
  <div class="abs" style="right:14px;bottom:16px;width:52px;height:38px;background:#fff"></div>
  ${pnum(8)}
`);

// p.9 Limites
page(C.white, `
  ${headIcon(58, 120, `J’identifie mes limites`)}
  ${box(`left:58px;top:200px;width:480px`, `<p>Puis-je ou non assurer seul la protection du jeune ? L'aide que je lui apporte doit viser à mettre fin à la maltraitance et à prendre en compte ses répercussions potentielles. L'intérêt du jeune doit être au centre de ma réflexion.</p><p>Si je constate que je ne parviens pas à assurer seul la protection du jeune, je fais d'abord appel aux intervenants de la structure à laquelle j'appartiens, mon équipe, mes collègues.</p><p><b>Si ensemble, nous ne sommes pas à même</b> de garantir la protection du jeune, il y a lieu de faire appel à des services plus spécialisés.</p>`, 'body')}
  ${dotsBg(0, 560, 583, 267, C.sun, 'dlim')}
  <div class="abs" style="right:14px;bottom:16px;width:52px;height:38px;background:#fff"></div>
  ${pnum(9)}
`);

// p.10 Secret professionnel
page(C.white, `
  ${headIcon(58, 72, `Je suis attentif à la notion de secret professionnel et au devoir de discrétion`)}
  ${lineDot(256)}
  ${H(`LA VIOLATION DU SECRET PROFESSIONNEL<br>(ART. 352 DU NOUVEAU CODE PÉNAL)`, `left:126px;top:246px;line-height:1.35`, 'h3')}
  ${box(`left:58px;top:296px;width:480px`, `<p>Si je suis tenu au secret professionnel<sup>1</sup>, je ne peux révéler les informations confidentielles dont j'ai connaissance en raison de mon état ou de ma profession, sauf lorsque je suis appelé à témoigner en justice ou devant une commission d'enquête parlementaire, ou lorsque la loi m'oblige ou m'autorise à révéler ces informations.</p><p>Sont notamment concernés les médecins, les infirmiers, les psychologues, les assistants sociaux ainsi que les professionnels qui, en raison de la nature de leurs fonctions, participent à l'exercice de missions psycho-médico-sociales impliquant la confidentialité.</p><p>Cette infraction est punie d'une peine de niveau&nbsp;2.</p>`, 'body sm')}
  ${dotsBg(0, 540, 583, 287, C.sun, 'd3')}
  <div class="abs" style="left:58px;top:572px;width:480px;height:205px;background:#fff"></div>
  ${box(`left:82px;top:584px;width:432px`, `<sup>1</sup> Le secret professionnel couvre non seulement les informations confiées à l'intervenant dans le cadre de sa mission, mais également celles qu'il a pu observer, constater ou apprendre à cette occasion. Il constitue une obligation légale visant notamment à préserver la relation de confiance entre la personne accompagnée et le professionnel. L'accord de la personne concernée ne suffit pas, à lui seul, à autoriser toute révélation d'informations confidentielles. Dans le cadre d'une intervention sous mandat, la transmission d'informations à l'autorité mandante s'effectue dans les limites du cadre légal et de la mission confiée.`, 'foot')}
  <div class="abs" style="right:14px;bottom:16px;width:52px;height:38px;background:#fff"></div>
  ${pnum(10)}
`);

// p.11 Devoir de discrétion
page(C.white, `
  ${svg(pattern({ x: -6, y: -14, cols: 9, rows: 3, s: 68, seed: 61, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.turq] }))}
  ${lineDot(290)}
  ${H(`LE DEVOIR DE DISCRÉTION`, `left:126px;top:279px`, 'h3 lg')}
  ${box(`left:58px;top:330px;width:480px`, `<p>Si je ne suis pas soumis au secret professionnel, je peux néanmoins être tenu à un devoir de discrétion en raison de mes fonctions.</p><p>Ce devoir implique de ne pas divulguer inutilement ou de manière préjudiciable les informations confidentielles dont j'ai connaissance dans le cadre de mon activité professionnelle.</p><p>Il ne fait toutefois pas obstacle à la mobilisation d'une aide appropriée lorsqu'un enfant est en danger ou susceptible d'être victime de maltraitance, dans le respect du cadre légal applicable et des informations nécessaires à sa protection.</p>`, 'body')}
  ${pnum(11)}
`);

// p.12 Secret partagé
page(C.white, `
  ${lineDot(76)}
  ${H(`LE SECRET PROFESSIONNEL PARTAGÉ<sup style="font-size:.65em">2</sup>`, `left:126px;top:65px`, 'h3 lg')}
  ${box(`left:58px;top:118px;width:480px`, `<p>Dans certaines circonstances, je peux partager des informations couvertes par le secret professionnel avec d'autres intervenants eux-mêmes soumis au secret professionnel. Cette pratique s'inscrit tant dans le travail en équipe pluridisciplinaire que dans le travail en réseau.</p><p>Le partage d'informations doit répondre à certaines conditions cumulatives&nbsp;:</p>${ul([`Informer préalablement la personne concernée des informations qui seront partagées et des professionnels avec lesquels elles le seront<sup>3</sup>&nbsp;;`,`Obtenir son accord éclairé&nbsp;;`,`Partager les informations uniquement avec des professionnels eux-mêmes soumis au secret professionnel&nbsp;;`,`S'assurer que ces professionnels interviennent dans le cadre d'une même mission&nbsp;;`,`Agir dans l'intérêt de la personne concernée&nbsp;;`,`Limiter les informations partagées à celles qui sont strictement nécessaires à l'accomplissement de la mission commune.`])}`, 'body')}
  ${dotsBg(0, 572, 583, 255, '#B6DACB', 'dpart')}
  <div class="abs" style="left:58px;top:600px;width:480px;height:180px;background:#fff"></div>
  ${box(`left:82px;top:614px;width:432px`, `<p><sup>2</sup> Le travail en équipe ou en réseau ne constitue pas, à lui seul, une autorisation de partager des informations confidentielles.</p><p style="margin-top:6px"><sup>3</sup> Il convient également de tenir compte du cadre spécifique de coopération prévu à l'article&nbsp;3, §&nbsp;2, du décret du 12&nbsp;mai 2004. Celui-ci prévoit notamment que le relais dans la prise en charge soit porté à la connaissance de l'enfant et de sa famille, sauf lorsque cela porte atteinte à l'intérêt de l'enfant.</p>`, 'foot')}
  <div class="abs" style="right:14px;bottom:16px;width:52px;height:38px;background:#fff"></div>
  ${pnum(12)}
`);

// p.13 Exception
page(C.white, `
  ${svg(pattern({ x: -6, y: -20, cols: 2, rows: 13, s: 66, seed: 19, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.sun] }))}
  <div class="abs" style="left:62px;top:56px;width:465px;height:740px;background:${C.coral}"></div>
  ${outline(`EXCEPTION`, `left:82px;top:82px`, 'exc', '#fff', 1.5, C.coral)}
  ${H(`À quelles conditions puis-je rompre le secret professionnel&nbsp;?`, `left:82px;top:142px;width:420px;color:#fff;font-size:31px`, 'h2')}
  ${box(`left:88px;top:256px;width:414px;color:#fff`, `<p>Si je suis soumis au secret professionnel, la loi m'autorise, dans certaines circonstances, à informer le procureur du Roi d'une situation de maltraitance concernant un mineur ou une personne en situation de vulnérabilité.</p><p>Pour déterminer si je me trouve dans les conditions légales de cette dérogation au secret professionnel, je me pose les questions suivantes&nbsp;:</p>${ul([`Ai-je connaissance, dans le cadre de l'exercice de mes fonctions, de faits constitutifs d'une des infractions visées à l'article&nbsp;353, §&nbsp;1<sup>er</sup>, du Code pénal, commise à l'encontre d'un mineur ou d'une personne en situation de vulnérabilité&nbsp;?`,`Existe-t-il un danger grave et imminent pour l'intégrité physique ou mentale de la victime <b>OU</b> existe-t-il des indices d'un danger sérieux et réel que d'autres mineurs ou personnes en situation de vulnérabilité soient victimes de telles infractions&nbsp;?`,`Suis-je dans l'impossibilité d'assurer leur protection, seul ou avec l'aide de tiers&nbsp;?`])}<p style="margin-top:10px">Lorsque les conditions légales sont réunies, je peux informer le procureur du Roi en lui communiquant les informations nécessaires à la protection des personnes concernées.</p><p><b>Il s'agit d'un droit de parole et non d'une obligation systématique de dénonciation.</b></p><p>Le fait d'informer le procureur du Roi ne me dispense toutefois pas de mon obligation d'assistance à personne en danger, conformément à l'article&nbsp;299 du Code pénal.</p>`, 'body xs white-li')}
  ${pnum(13)}
`);

// p.14 État de nécessité
page(C.white, `
  ${svg(pattern({ x: 320, y: -12, cols: 4, rows: 3, s: 68, seed: 71, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.coral] }))}
  <div class="abs" style="left:0;top:230px;width:525px;height:540px;background:${C.mint}"></div>
  ${lineDot(296)}
  ${H(`L’ÉTAT DE NÉCESSITÉ<br>(ART. 13 DU CODE PÉNAL)`, `left:126px;top:286px;line-height:1.35`, 'h3 lg')}
  ${box(`left:58px;top:350px;width:430px`, `<p>Dans certaines situations exceptionnelles, je peux être confronté à un conflit entre mon obligation de respecter le secret professionnel et la nécessité de protéger un enfant.</p><p>L'état de nécessité peut justifier la levée du secret professionnel lorsque&nbsp;:</p>${ul([`Un droit ou un intérêt est exposé à un péril grave et imminent&nbsp;;`,`Il n'existe pas d'autre moyen de préserver cet intérêt&nbsp;;`,`L'intérêt que je cherche à protéger est supérieur à celui auquel je porte atteinte en révélant le secret.`])}<p style="margin-top:12px">La révélation doit alors être limitée à ce qui est indispensable à la protection de l'enfant.</p>`, 'body')}
  ${pnum(14)}
`);

// p.13 Je fais appel
page(C.white, `
  ${dotsBg(0, 0, 583, 827, '#B6DACB', 'd4')}
  <div class="abs" style="left:0;top:310px;width:583px;height:282px;background:#fff"></div>
  ${headIcon(58, 360, `Je fais appel à d’autres intervenants`)}
  ${box(`left:116px;top:466px;width:424px`, `<p>À tout moment, je peux appeler l'équipe SOS Enfants ou le SAJ pour demander conseil concernant une situation de maltraitance et les démarches à suivre, et cela sans donner l'identité des personnes concernées.</p>`, 'body')}
  <div class="abs" style="right:14px;bottom:16px;width:52px;height:38px;background:#fff"></div>
  ${pnum(15)}
`);

// p.14 SOS Enfants Huy
page(C.white, `
  ${lineDot(100)}
  ${H(`L’ÉQUIPE SOS ENFANTS DE HUY`, `left:126px;top:89px`, 'h3 lg')}
  ${box(`left:58px;top:128px;width:480px`, `<p>L'équipe pluridisciplinaire a pour mission de prévenir et traiter les situations où des jeunes sont victimes de négligences ou de maltraitances qu'elles soient physiques, psychologiques, sexuelles ou institutionnelles.</p><div class="alert">Les 3 axes d’intervention sont :</div>${ul([
    'La <b>mission de conseil</b> s\'adresse à tout type de personne (professionnelle ou non) qui se retrouve confrontée à une potentielle situation de maltraitance et qui s\'interroge sur le comment faire. Cette demande de conseil peut se faire de façon anonyme.',
    'La <b>mission thérapeutique</b> débute par une évaluation de la situation et la mise en place de l\'accompagnement du jeune et de son entourage, en vue du traitement de la situation et de la reconstruction d\'un cadre de vie et relationnel sécurisant, favorisant son développement.',
    'La <b>mission de diagnostic pluridisciplinaire</b> s\'opère uniquement à la demande du SAJ ou du SPJ, pour répondre à des questions du vécu potentiellement maltraitant du jeune, des compétences parentales et des issues proposées.'])}<p style="margin-top:12px">L'équipe SOS Enfants appuie ses interventions sur les capacités mobilisatrices de la famille. L'état du jeune est toujours l'indicateur prépondérant. Elle offre ses services gratuitement et de façon ambulatoire sur tout le territoire de l'arrondissement judiciaire de Liège – division Huy.</p><p>Si je suis confronté à une situation de maltraitance, je peux contacter l'équipe SOS Enfants pour bénéficier de la mission de conseil. L'équipe m'accompagnera vers la solution la plus appropriée de prise en charge de la situation de maltraitance.</p>`, 'body sm')}
  ${pnum(16)}
`);

// p.15 SAJ
page(C.white, `
  ${svg(pattern({ x: -18, y: -10, cols: 2, rows: 2, s: 70, seed: 33, colors: [C.deep, C.sun, C.cream], bgColors: [C.white], stripes: 0 }) + pattern({ x: 300, y: -10, cols: 4, rows: 2, s: 70, seed: 44, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.sun] }))}
  ${lineDot(200)}
  ${H(`LE SERVICE DE L’AIDE À LA JEUNESSE (SAJ)`, `left:126px;top:189px`, 'h3 lg')}
  ${box(`left:58px;top:230px;width:480px`, `<p>Le SAJ est un service public qui est sollicité à la demande et avec l'accord des jeunes et de leur famille dans le cadre de «&nbsp;l'aide volontaire&nbsp;» (ou «&nbsp;consentie&nbsp;»). Il intervient auprès des jeunes (0-18 ans) en difficulté ou en danger ainsi qu'auprès des personnes qui éprouvent des difficultés dans leurs obligations parentales.</p><p>L'aide apportée par le SAJ est une aide spécialisée, c'est-à-dire complémentaire et supplétive à l'aide sociale générale (CPAS, CPMS, CPSE, ONE, AMO…).</p><p>Un des objectifs de l'aide proposée par le SAJ est de trouver avec la collaboration du jeune et de sa famille une solution aux problématiques et ce afin d'éviter le recours à l'aide contrainte (le tribunal de la jeunesse et le SPJ).</p><p>Le SAJ peut être interpellé par toute personne, service, professionnel qui éprouve une inquiétude pour un jeune. Selon le principe de transparence, le SAJ informe les intéressés du contenu de l'information tout comme l'intervenant social (délégué) annonce préalablement ses visites à domicile.</p><p>Le SAJ n'intervient pas sur base d'informations anonymes mais sur base d'éléments concrets et écrits qui peuvent être consultés (comme toutes les pièces du dossier) par les intéressés à l'exception des pièces qualifiées confidentielles communiquées au SAJ par les autorités judiciaires.</p>`, 'body sm')}
  ${pnum(17)}
`);

// p.16 SAJ suite
page(C.white, `
  ${H(`Suite à l’évaluation de la demande et après investigation sociale, le SAJ peut, avec l’accord des intéressés :`, `left:70px;top:70px;width:443px;text-align:center;color:${C.turq}`, 'h4')}
  ${box(`left:58px;top:140px;width:480px`, `${ul([
    'orienter les familles vers les services de l\'aide sociale générale (CPAS, CPMS, CPSE, AMO, ONE…),',
    'accompagner les jeunes et leurs familles dans leurs démarches,',
    'orienter vers l\'équipe SOS Enfants ou mandater d\'autres services d\'accompagnement,',
    'interpeller et coordonner les actions des services et intervenants,',
    'confier un jeune avec son accord et celui de ses parents à la famille élargie, à une famille d\'accueil ou à une institution.'])}<p style="margin-top:18px">Toute mesure d'aide prise à l'égard d'un jeune est actée par écrit, il s'agit d'un programme d'aide élaboré par le conseiller du SAJ. Celui-ci reprend l'accord négocié avec le jeune (s'il est âgé de plus de 12 ans) et les personnes qui détiennent l'autorité parentale.</p><p>Si la famille et le SAJ ne parviennent pas à un accord et que le danger persiste, le SAJ renvoie le dossier au Procureur du Roi qui estimera l'opportunité de saisir le tribunal de la jeunesse. Les mesures décidées par le tribunal de la jeunesse seront appliquées par le Service de Protection de la Jeunesse (SPJ).</p>`, 'body spaced')}
  ${svg(pattern({ x: 378, y: 690, cols: 3, rows: 2, s: 68.4, seed: 66, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.coral], skip: [[2, 1]] }))}
  ${pnum(18)}
`);

// p.17 Coordonnées
const I = {
  pin: `<svg viewBox="0 0 24 24"><path fill="${C.deep}" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2z"/></svg>`,
  tel: `<svg viewBox="0 0 24 24"><path fill="${C.deep}" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/></svg>`,
  mail: `<svg viewBox="0 0 24 24"><path fill="${C.deep}" d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 2.3V17h16V7.3l-8 5.4-8-5.4zM5.3 7 12 11.5 18.7 7H5.3z"/></svg>`,
  web: `<svg viewBox="0 0 24 24"><path fill="none" stroke="${C.deep}" stroke-width="1.7" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-9 9h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"/></svg>`,
};
const crow = (ic, t) => `<div class="crow"><span class="ci">${I[ic]}</span><span>${t}</span></div>`;
page(C.mint, `
  ${outline(`CO<span style="-webkit-text-stroke-color:${C.coral}">O</span>RDONNÉES`, `left:0;top:46px;white-space:nowrap`, 'coord', '#fff', 2, C.mint)}
  <div class="abs" style="left:134px;top:136px;width:3px;height:691px;background:${C.coral}"></div>
  ${outlineNum('4', `left:-4px;top:136px`, '#fff', 2, C.mint)}
  ${H(`DES SERVICES REPRIS DANS<br>CETTE BROCHURE`, `left:162px;top:158px;color:#fff`, 'h2 caps')}
  ${box(`left:160px;top:238px;width:390px`, `
    <div class="cs">• ÉQUIPE SOS ENFANTS DE HUY</div>
    ${crow('pin', 'Rue des Vergiers, 15 | 4500 Huy')}${crow('tel', '085/25.02.28')}${crow('mail', '<u>sosenfants.huy@lecraf.be</u>')}${crow('web', 'www.sosenfantshuy.be')}
    <div class="cs">• SERVICE D’AIDE À LA JEUNESSE DE HUY</div>
    ${crow('pin', 'Avenue Albert 1<sup>er</sup>, 12 | 4500 Huy')}${crow('tel', '085/27.86.40')}
    <div class="cs">• PARQUET DE LIÈGE – DIVISION DE HUY</div>
    ${crow('pin', 'Quai d’Arona, 4 | 4500 Huy')}${crow('mail', '<u>famille.liege@just.fgov.be</u>')}
  `, 'contacts')}
  ${svg(pattern({ x: -34, y: 690, cols: 2, rows: 2, s: 68.4, seed: 21, colors: [C.white, C.white, C.coral], bgColors: [C.mint], stripes: 0, empty: 0 }))}
  ${pnum(19, C.ink)}
`);


// 4e de couverture
page(C.white, `
  <div class="abs" style="left:0;top:0;width:583px;height:414px;background:${C.mint}"></div>
  ${coverPattern(29)}
  ${box(`left:46px;top:470px;width:110px`, `<img src="${logoCCAEM}" style="width:100px;mix-blend-mode:multiply">`)}
  ${box(`left:46px;top:590px;width:310px;color:${C.ink}`, `Commission de Coordination de l’Aide aux Enfants Victimes de Maltraitance (CCAEVM)`, 'back-t')}
  ${box(`left:46px;top:672px;width:310px;color:${C.deep}`, `<b>Arrondissement de Liège, Division de Huy</b>`, 'back-t')}
`);

// ---------- CSS ----------
const F = p => `file://${path.join(__dirname, 'node_modules/@fontsource', p)}`;
const ff = (fam, w, st, file) => `@font-face{font-family:'${fam}';font-weight:${w};font-style:${st};src:url('${F(file)}') format('woff2')}`;
const css = `
${ff('Lora', 400, 'normal', 'lora/files/lora-latin-400-normal.woff2')}
${ff('Lora', 400, 'italic', 'lora/files/lora-latin-400-italic.woff2')}
${ff('Lora', 700, 'normal', 'lora/files/lora-latin-700-normal.woff2')}
${ff('Lora', 700, 'italic', 'lora/files/lora-latin-700-italic.woff2')}
${ff('Spartan', 700, 'normal', 'league-spartan/files/league-spartan-latin-700-normal.woff2')}
${ff('Spartan', 800, 'normal', 'league-spartan/files/league-spartan-latin-800-normal.woff2')}
${[300, 400, 500, 600].map(w => ff('Outfit', w, 'normal', `outfit/files/outfit-latin-${w}-normal.woff2`)).join('\n')}
@page{margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#888}
body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{position:relative;width:583px;height:827px;overflow:hidden;page-break-after:always;break-after:page;margin:0 auto}
@media screen{.page{margin:20px auto;box-shadow:0 2px 12px #0004}}
.abs{position:absolute}
.body{font-family:Lora,serif;font-size:14.6px;line-height:1.42;color:${C.ink};text-align:justify;hyphens:auto}
.body.xs{font-size:12.9px;line-height:1.42}
.body.xs p{margin-bottom:8px}
.body.sm{font-size:13.6px;line-height:1.4}
.body p{margin-bottom:12px}
.body ul{list-style:none;margin:0 0 4px}
.body li{position:relative;padding-left:20px;margin-bottom:2px}
.body li::before{content:'';position:absolute;left:5px;top:.62em;width:6px;height:6px;border-radius:50%;background:${C.turq}}
.white-li li::before{background:#fff}
.body.spaced li{margin-bottom:10px}
.body sup{font-size:.65em}
.alert{font-family:Outfit;font-weight:500;font-size:14.5px;color:${C.turq};text-transform:uppercase;letter-spacing:.2px;margin:16px 0 8px;text-align:left}
.h1{font-family:Spartan;font-weight:800;font-size:37px;line-height:1.08;letter-spacing:.3px}
.h1.big{font-size:44px}
.h2{font-family:Spartan;font-weight:800;font-size:37px;line-height:1.02;color:${C.coral}}
.h2.caps{font-size:21px;line-height:1.1}
.h3{font-family:Outfit;font-weight:500;font-size:14.6px;color:${C.ink};letter-spacing:.2px}
.h3.lg{font-size:16px}
.h4{font-family:Outfit;font-weight:500;font-size:17px;line-height:1.3}
.h-soft{font-family:Outfit;font-weight:400;font-size:30px;line-height:1.15}
.kicker{font-family:Outfit;font-size:11px;line-height:1.35;font-weight:400}
.kicker b{font-weight:600}
.kick-big{font-family:Outfit;font-weight:500;font-size:64px;letter-spacing:4px}
.cover-t{font-family:Spartan;font-weight:800;font-size:58px;line-height:1.08}
.cover-o{font-family:Outfit;font-weight:500;font-size:116px;line-height:1;letter-spacing:1px}
.cover-sub{font-family:Spartan;font-weight:700;font-size:19px;line-height:1.18}
.back-t{font-family:Outfit;font-weight:400;font-size:16.5px;line-height:1.35}
.onum{font-family:Outfit;font-weight:300;font-size:200px;line-height:1;color:transparent}
.onum .dot{display:inline-block;width:42px;height:42px;border-radius:50%;border-style:solid;margin-left:2px}
.som{font-family:Outfit;font-weight:500;font-size:117px;line-height:1;letter-spacing:-2px}
.coord{font-family:Outfit;font-weight:500;font-size:77px;line-height:1;letter-spacing:-2px}
.exc{font-family:Outfit;font-weight:600;font-size:44px;letter-spacing:2px}
.toc{font-family:Outfit;color:${C.ink}}
.toc.compact .toc0{margin:12px 0 7px;font-size:17px}
.toc.compact .toc1{margin:3px 0;font-size:15px}
.toc.compact .toc2{font-size:13.8px}
.toc0{display:flex;font-family:Spartan;font-weight:700;font-size:18.5px;line-height:1.22;margin:16px 0 10px}
.toc0 .tp{font-family:Outfit;font-weight:600;font-size:14px;width:108px;flex:none;padding-top:2px}
.toc1{display:flex;font-size:16px;line-height:1.3;margin:5px 0}
.toc1 .tp{font-size:14px;width:108px;flex:none;padding-top:1px}
.toc1 .b{font-style:normal;margin-right:8px}
.toc2{padding-left:136px;font-family:Lora;font-style:italic;font-size:14.6px;line-height:1.35;margin:2px 0;text-indent:-18px;padding-right:20px}
.toc2 span{display:block;padding-left:18px}
.toc2 .c{font-style:normal;font-family:Outfit;font-size:10px;margin-right:8px;position:relative;top:-2px}
.foot{font-family:Lora;font-style:italic;font-size:11px;line-height:1.45;color:#444;text-align:justify}
.pnum{font-family:Outfit;font-size:14px}
.contacts .cs{font-family:Outfit;font-weight:500;font-size:15.5px;color:${C.ink};margin:22px 0 10px;line-height:1.3;padding-left:12px;text-indent:-12px}
.contacts .cs:first-child{margin-top:0}
.contacts .cn{font-family:Lora;font-style:italic;font-weight:700;font-size:14px;color:${C.ink};margin:0 0 6px 18px}
.crow{display:flex;align-items:center;gap:12px;font-family:Lora;font-size:14.5px;color:${C.deep};margin:0 0 7px 18px}
.ci{width:20px;height:20px;flex:none;display:inline-flex}
.ci svg{width:20px;height:20px}
`;

fs.writeFileSync(path.join(__dirname, 'livret.html'), `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Un avis ne coûte rien – CCAEVM Huy</title><style>${css}</style></head><body>${pages.join('\n')}${OL_SCRIPT}</body></html>`);
console.log('pages:', pages.length);
