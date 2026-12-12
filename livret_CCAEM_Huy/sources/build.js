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

const outline = (html, style, cls, stroke, w, fill) => {
  const clean = html.replace(/-webkit-text-stroke-color:[^;"]+;?/g, '');
  const under = box(`${style};color:transparent;-webkit-text-stroke:${2*w}px ${stroke}`, html, cls + ' ol-under');
  if (typeof fill === 'string') return under + box(`${style};color:${fill}`, clean, cls);
  return under + box(`${style};color:${fill.a};clip-path:inset(0 0 calc(100% - ${fill.at}px) 0)`, clean, cls)
               + box(`${style};color:${fill.b};clip-path:inset(${fill.at}px 0 0 0)`, clean, cls);
};
const vgrad = (a, b, at) => ({ a, b, at });
const outlineNum = (n, style, color, w, fill) => outline(`${n}<span class="dot" style="border-color:${color};border-width:${w}px"></span>`, style, 'onum', color, w, fill);
const H = (text, style, cls = 'h2') => box(style, text, cls);
const headIcon = (x, y, title, extra = '') => icoStripes(x, y, 62, C.turq) + H(title, `left:${x + 82}px;top:${y - 6}px;right:40px;${extra}`);

const logoCCAEM = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname, '../src/docx/word/media/image1.jpeg')).toString('base64');
const logosPartners = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'logos.png')).toString('base64');

// ---------- Pages ----------
const pages = [];
const page = (bg, html) => pages.push(`<section class="page" style="background:${bg}">${html}</section>`);

// 1. Couverture
const coverPattern = (seed) => svg(pattern({ x: 378, y: 0, cols: 3, rows: 13, s: 68.4, seed, colors: ALL, bgColors: [C.cream, C.white, C.mint], stripeColors: [C.white, C.coral, C.turq], stripes: 0.07 }));
page(C.white, `
  <div class="abs" style="left:0;top:0;width:583px;height:550px;background:${C.mint}"></div>
  ${coverPattern(11)}
  ${box(`left:46px;top:46px;width:310px;display:flex;gap:12px;align-items:center`, `<img src="${logoCCAEM}" style="width:58px;mix-blend-mode:multiply"><div class="kicker" style="color:${C.deep}">Commission de Coordination de l'Aide aux Enfants Victimes de Maltraitance (CCAEM)<br><b>Arrondissement de Liège – Division de Huy</b></div>`)}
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
  ${box(`left:52px;top:200px;width:300px;color:#fff`, `CCAEM`, 'kick-big')}
  ${H(`Arrondissement de Liège<br>Division de Huy`, `left:52px;top:500px;width:420px;color:#fff`, 'h-soft')}
  ${icoStripes(470, 500, 62, C.white)}
  ${box(`left:52px;top:598px;width:470px`, `<p>Commission de Coordination de l'Aide aux Enfants Victimes de Maltraitance de l'arrondissement judiciaire de Liège, division de Huy.</p>`, 'body')}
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
  <div class="abs" style="left:99px;top:118px;width:3px;height:709px;background:${C.coral}"></div>
  ${box(`left:36px;top:158px;width:520px`, toc([
    ['p.1', '1. Un avis ne coûte rien…', 0],
    ['p.2', '2. Qu’est-ce qu’une situation de maltraitance ?', 0],
    ['p.3', 'La maltraitance physique', 1], ['p.4', 'La maltraitance psychologique', 1], ['p.5', 'La maltraitance sexuelle', 1],
    ['p.6', 'La négligence', 1], ['p.7', 'Les situations à haut risque', 1], ['p.8', 'Pour conclure', 1],
    ['p.9', '3. Que puis-je faire face à une situation de maltraitance ?', 0],
    ['p.9', 'J’identifie mes limites', 1],
    ['p.10', 'Je suis attentif à la notion de secret professionnel et au devoir de discrétion', 1],
    ['', 'Le secret professionnel', 2], ['', 'Le devoir de discrétion ou devoir de réserve', 2], ['', 'Le secret professionnel partagé', 2],
    ['', 'Exception : à quelles conditions puis-je rompre le secret professionnel ?', 2],
    ['p.13', 'Je fais appel à d’autres intervenants', 1],
    ['', 'Équipe SOS Enfants', 2], ['', 'Le Service de l’Aide à la Jeunesse (SAJ)', 2],
  ]), 'toc')}
`);
const halfClusterL = svg(pattern({ x: -34, y: 546, cols: 2, rows: 3, s: 68.4, seed: 21, colors: [C.white, C.white, C.coral], bgColors: [C.sunBg], stripes: 0, empty: 0 }) + stripesSVG(0, 760, 60, C.white));
const halfClusterR = svg(pattern({ x: 378, y: 690, cols: 3, rows: 2, s: 68.4, seed: 8, colors: [C.white, C.white, C.coral], bgColors: [C.sunBg], stripes: 0, empty: 0 }) + stripesSVG(520, 622, 60, C.white));
page(C.sunBg, `
  <div class="abs" style="left:99px;top:0;width:3px;height:420px;background:${C.coral}"></div>
  <div class="abs" style="left:94px;top:415px;width:13px;height:13px;border-radius:50%;background:${C.coral}"></div>
  ${box(`left:36px;top:104px;width:520px`, toc([
    ['p.17', '4. Coordonnées des services repris dans cette brochure', 0],
    ['p.17', 'L’équipe SOS Enfants de Huy', 1],
    ['p.17', 'Le Conseiller de l’Aide à la Jeunesse et le Service de l’Aide à la Jeunesse (SAJ) de Huy', 1],
    ['p.17', 'Le Parquet du Procureur du Roi', 1],
  ]), 'toc')}
  ${halfClusterL}${halfClusterR}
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

// p.8 Pour conclure (texte de l'ancien livret : absent du document Word)
page(C.white, `
  ${dotsBg(0, 0, 583, 150, '#B6DACB', 'd2')}
  <div class="abs" style="left:58px;top:80px;width:467px;height:665px;background:${C.coral}"></div>
  ${icoStripes(58, 145, 62, C.sun)}
  ${H(`POUR<br>CONCLURE`, `left:128px;top:140px;color:#fff`, 'h1 big')}
  ${box(`left:116px;top:262px;width:356px;color:#fff`, `<p>Pour conclure, les signes pris isolément ne sont pas nécessairement des signes de maltraitance. En effet, si dans la pratique nous retrouvons une série de signes récurrents tant physiques que psychologiques, certains jeunes, pourtant victimes de mauvais traitements ou d'abus sexuels graves ne vont présenter aucun de ces symptômes. De même, un autre jeune pourra présenter l'un ou l'autre de ces symptômes sans que la cause en soit le mauvais traitement.</p><p>Les symptômes et les signes d'alerte sont, en effet pour la plupart, non-spécifiques de maltraitance. <b>Cette non-spécificité implique d'interpréter ces constats les uns en fonction des autres, et surtout de tenir compte d'une accumulation de ceux-ci.</b></p><p>Plus ces éléments sont nombreux, plus le diagnostic est probable et les violences potentiellement graves et chroniques.</p>`, 'body sm')}
  ${pnum(8)}
`);

// p.9 Section 3
page(C.white, `
  <div class="abs" style="left:0;top:0;width:583px;height:348px;background:${C.mint}"></div>
  ${H(`QUE PUIS-JE FAIRE<br>FACE À UNE SITUATION<br>DE MALTRAITANCE ?`, `left:0;top:56px;width:583px;text-align:center;color:#fff`, 'h1')}
  ${outlineNum('3', `left:8px;top:218px`, C.coral, 2, vgrad(C.mint, '#fff', 130))}
  ${box(`left:145px;top:218px;width:395px`, `<p>En vertu de l'obligation légale d'assistance à personne en danger (Art. 422 bis du Code pénal), toute personne qui a connaissance d'une situation de danger doit y mettre fin.</p>`, 'body')}
  ${headIcon(58, 446, `J’identifie mes limites`)}
  ${box(`left:58px;top:518px;width:480px`, `<p>Puis-je ou non assurer seul la protection du jeune ? L'aide que je lui apporte doit viser à mettre fin à la maltraitance et à prendre en compte ses répercussions potentielles. L'intérêt du jeune doit être au centre de ma réflexion.</p><p>Si je constate que je ne parviens pas à assurer seul la protection du jeune, je fais d'abord appel aux intervenants de la structure à laquelle j'appartiens, mon équipe, mes collègues.</p><p><b>Si ensemble, nous ne sommes pas à même</b> de garantir la protection du jeune, il y a lieu de faire appel à des services plus spécialisés.</p>`, 'body sm')}
  ${pnum(9)}
`);

// p.10 Secret professionnel
page(C.white, `
  ${headIcon(58, 88, `Je suis attentif à la notion de secret professionnel et au devoir de discrétion`)}
  ${lineDot(304)}
  ${H(`LE SECRET PROFESSIONNEL (ART. 458 DU CODE PÉNAL)`, `left:126px;top:294px`, 'h3')}
  ${box(`left:58px;top:330px;width:480px`, `<p>Si je suis tenu au secret professionnel<sup>1</sup>, la loi dispose que toute personne dépositaire par état ou par profession, des secrets qu'on lui confie, ne peut les révéler sauf témoignage en justice ou devant une commission parlementaire. Il en va ainsi du médecin, de l'infirmière, du psychologue, de l'assistant social et de tous les membres du personnel administratif, juridique ou de direction qui assistent, contribuent ou participent à l'exercice des missions psycho-médico-sociales.</p>`, 'body')}
  ${dotsBg(0, 520, 583, 307, C.sun, 'd3')}
  <div class="abs" style="left:58px;top:560px;width:480px;height:215px;background:#fff"></div>
  ${box(`left:82px;top:576px;width:432px`, `<sup>1</sup> Le secret vise non seulement ce qui est confié à l'intervenant dans le cadre de sa mission mais s'étend également aux faits constatés ou surpris chez la personne concernée par l'intervention psycho-médico-sociale. Plus qu'un devoir, la loi impose très clairement une obligation de se taire pour protéger notamment le lien de confiance que la personne doit pouvoir tisser avec l'intervenant (pour les exceptions, voir infra). Par ailleurs, il faut souligner que l'autorisation de la personne concernée ne lève pas, dans le chef du détenteur du secret, l'interdiction de parler. Cette obligation de garder le secret ne vaut toutefois pas à l'égard de l'autorité mandante, dans les limites de la mission confiée.`, 'foot')}
  <div class="abs" style="right:14px;bottom:16px;width:52px;height:38px;background:#fff"></div>
  ${pnum(10)}
`);

// p.11 Discrétion + partagé
page(C.white, `
  ${lineDot(84)}
  ${H(`LE DEVOIR DE DISCRÉTION OU DEVOIR DE RÉSERVE`, `left:126px;top:74px`, 'h3')}
  ${box(`left:58px;top:110px;width:480px`, `<p>Si je ne suis pas tenu au secret professionnel (enseignant, directeur, personnel d'un établissement scolaire, aide familiale, professionnel de la petite enfance), je suis tenu au devoir de discrétion et ne peux pas révéler les faits qui auraient un caractère secret et dont j'aurais connaissance en raison de mes fonctions. Toute personne tenue au devoir de discrétion ne peut révéler les faits dont elle aurait eu connaissance en raison de ses fonctions et qui auraient un caractère secret.</p>`, 'body sm')}
  ${lineDot(338)}
  ${H(`LE SECRET PROFESSIONNEL PARTAGÉ`, `left:126px;top:328px`, 'h3')}
  ${box(`left:58px;top:364px;width:480px`, `<p>Dans certaines circonstances, je peux «&nbsp;partager le secret&nbsp;» avec d'autres intervenants du monde psycho-médico-social liés, eux aussi, au secret. Ce concept du «&nbsp;secret professionnel partagé&nbsp;» s'applique non seulement au travail en équipe – notamment les équipes pluridisciplinaires – mais également dans le cadre du travail en réseaux.</p><p><b>Selon quelles balises puis-je «&nbsp;partager le secret&nbsp;» ?</b></p><p style="margin-bottom:4px">Dans le cas où le partage du secret s'avère nécessaire, il ne peut se faire que dans le respect de certaines conditions :</p>${ul([
    'obtenir l\'accord de la personne concernée ;',
    'ne partager les informations qu\'avec d\'autres personnes tenues au secret professionnel ;',
    'ne partager les informations qu\'avec d\'autres professionnels poursuivant la même mission ;',
    'partager uniquement les informations strictement nécessaires ou utiles.'])}`, 'body sm')}
  ${pnum(11)}
`);

// p.12 Exception
page(C.white, `
  ${svg(pattern({ x: -6, y: -20, cols: 2, rows: 13, s: 66, seed: 19, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.sun] }))}
  <div class="abs" style="left:62px;top:80px;width:465px;height:665px;background:${C.coral}"></div>
  ${outline(`EXCEPTION`, `left:82px;top:122px`, 'exc', '#fff', 1.5, C.coral)}
  ${H(`À quelles conditions puis-je rompre le secret professionnel ?`, `left:82px;top:192px;width:420px;color:#fff`, 'h2')}
  ${box(`left:116px;top:316px;width:358px;color:#fff`, `<p>Si je suis soumis au secret professionnel, je ne peux signaler une situation de maltraitance et rompre ainsi le secret que si je réponds par l'affirmative aux questions suivantes :</p>${ul([
    'ai-je examiné l\'enfant moi-même ou recueilli moi-même ses confidences ?',
    'ai-je constaté une situation de danger grave et imminent qui a des répercussions sur l\'intégrité physique ou mentale du jeune ?',
    'ai-je fait le constat que je ne suis personnellement pas en mesure de protéger le jeune ?'])}<p style="margin-top:14px">Si je suis dans ce cas de figure, le fait de signaler la situation ne me dispense pas de porter assistance à la personne en danger dans la mesure de mes moyens éventuellement avec l'aide d'un tiers.</p>`, 'body sm white-li')}
  ${pnum(12)}
`);

// p.13 Je fais appel
page(C.white, `
  ${dotsBg(0, 0, 583, 827, '#B6DACB', 'd4')}
  <div class="abs" style="left:0;top:310px;width:583px;height:282px;background:#fff"></div>
  ${headIcon(58, 360, `Je fais appel à d’autres intervenants`)}
  ${box(`left:116px;top:466px;width:424px`, `<p>À tout moment, je peux appeler l'équipe SOS Enfants ou le SAJ pour demander conseil concernant une situation de maltraitance et les démarches à suivre, et cela sans donner l'identité des personnes concernées.</p>`, 'body')}
  <div class="abs" style="right:14px;bottom:16px;width:52px;height:38px;background:#fff"></div>
  ${pnum(13)}
`);

// p.14 SOS Enfants Huy
page(C.white, `
  ${lineDot(100)}
  ${H(`L’ÉQUIPE SOS ENFANTS DE HUY`, `left:126px;top:89px`, 'h3 lg')}
  ${box(`left:58px;top:128px;width:480px`, `<p>L'équipe pluridisciplinaire a pour mission de prévenir et traiter les situations où des jeunes sont victimes de négligences ou de maltraitances qu'elles soient physiques, psychologiques, sexuelles ou institutionnelles.</p><div class="alert">Les 3 axes d’intervention sont :</div>${ul([
    'La <b>mission de conseil</b> s\'adresse à tout type de personne (professionnelle ou non) qui se retrouve confrontée à une potentielle situation de maltraitance et qui s\'interroge sur le comment faire. Cette demande de conseil peut se faire de façon anonyme.',
    'La <b>mission thérapeutique</b> débute par une évaluation de la situation et la mise en place de l\'accompagnement du jeune et de son entourage, en vue du traitement de la situation et de la reconstruction d\'un cadre de vie et relationnel sécurisant, favorisant son développement.',
    'La <b>mission de diagnostic pluridisciplinaire</b> s\'opère uniquement à la demande du SAJ ou du SPJ, pour répondre à des questions du vécu potentiellement maltraitant du jeune, des compétences parentales et des issues proposées.'])}<p style="margin-top:12px">L'équipe SOS Enfants appuie ses interventions sur les capacités mobilisatrices de la famille. L'état du jeune est toujours l'indicateur prépondérant. Elle offre ses services gratuitement et de façon ambulatoire sur tout le territoire de l'arrondissement judiciaire de Liège – division Huy.</p><p>Si je suis confronté à une situation de maltraitance, je peux contacter l'équipe SOS Enfants pour bénéficier de la mission de conseil. L'équipe m'accompagnera vers la solution la plus appropriée de prise en charge de la situation de maltraitance.</p>`, 'body sm')}
  ${pnum(14)}
`);

// p.15 SAJ
page(C.white, `
  ${svg(pattern({ x: -18, y: -10, cols: 2, rows: 2, s: 70, seed: 33, colors: [C.deep, C.sun, C.cream], bgColors: [C.white], stripes: 0 }) + pattern({ x: 300, y: -10, cols: 4, rows: 2, s: 70, seed: 44, colors: ALL, bgColors: [C.cream, C.white], stripeColors: [C.sun] }))}
  ${lineDot(200)}
  ${H(`LE SERVICE DE L’AIDE À LA JEUNESSE (SAJ)`, `left:126px;top:189px`, 'h3 lg')}
  ${box(`left:58px;top:230px;width:480px`, `<p>Le SAJ est un service public qui est sollicité à la demande et avec l'accord des jeunes et de leur famille dans le cadre de «&nbsp;l'aide volontaire&nbsp;» (ou «&nbsp;consentie&nbsp;»). Il intervient auprès des jeunes (0-18 ans) en difficulté ou en danger ainsi qu'auprès des personnes qui éprouvent des difficultés dans leurs obligations parentales.</p><p>L'aide apportée par le SAJ est une aide spécialisée, c'est-à-dire complémentaire et supplétive à l'aide sociale générale (CPAS, CPMS, CPSE, ONE, AMO…).</p><p>Un des objectifs de l'aide proposée par le SAJ est de trouver avec la collaboration du jeune et de sa famille une solution aux problématiques et ce afin d'éviter le recours à l'aide contrainte (le tribunal de la jeunesse et le SPJ).</p><p>Le SAJ peut être interpellé par toute personne, service, professionnel qui éprouve une inquiétude pour un jeune. Selon le principe de transparence, le SAJ informe les intéressés du contenu de l'information tout comme l'intervenant social (délégué) annonce préalablement ses visites à domicile.</p><p>Le SAJ n'intervient pas sur base d'informations anonymes mais sur base d'éléments concrets et écrits qui peuvent être consultés (comme toutes les pièces du dossier) par les intéressés à l'exception des pièces qualifiées confidentielles communiquées au SAJ par les autorités judiciaires.</p>`, 'body sm')}
  ${pnum(15)}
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
  ${pnum(16)}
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
    <div class="cs">• L’ÉQUIPE SOS ENFANTS DE HUY</div>
    ${crow('pin', 'Rue des Vergiers, 15 | 4500 Huy')}${crow('tel', '085/25.02.28')}${crow('web', 'www.sosenfantshuy.be')}
    <div class="cs">• LE CONSEILLER DE L’AIDE À LA JEUNESSE ET LE SERVICE DE L’AIDE À LA JEUNESSE (SAJ) DE HUY</div>
    ${crow('pin', 'Avenue Albert 1<sup>er</sup>, 12 | 4500 Huy')}${crow('tel', '085/27.86.40')}
    <div class="cs">• LE PARQUET DU PROCUREUR DU ROI</div>
    <div class="cn">Parquet de Liège – Division de Huy</div>
    ${crow('pin', 'Quai d’Arona, 4 | 4500 Huy')}${crow('mail', '<u>famille.liege@just.fgov.be</u>')}
  `, 'contacts')}
  ${svg(pattern({ x: -34, y: 690, cols: 2, rows: 2, s: 68.4, seed: 21, colors: [C.white, C.white, C.coral], bgColors: [C.mint], stripes: 0, empty: 0 }))}
  ${pnum(17, C.ink)}
`);

// Page pleine (comme l'original)
page(C.coral, '');

// 4e de couverture
page(C.white, `
  <div class="abs" style="left:0;top:0;width:583px;height:414px;background:${C.mint}"></div>
  ${coverPattern(29)}
  ${box(`left:46px;top:452px;width:320px;color:${C.ink}`, `Manuel adapté par la Commission de Coordination de l’Aide aux Enfants Victimes de Maltraitance (CCAEM) – Arrondissement de Liège, Division de Huy`, 'back-t')}
  ${box(`left:46px;top:578px;width:300px;color:${C.ink}`, `<i>Éditeurs responsables :</i>`, 'body sm')}
  ${box(`left:44px;top:610px;width:300px`, `<img src="${logosPartners}" style="width:300px;mix-blend-mode:multiply">`)}
  ${box(`left:46px;top:744px;width:300px;display:flex;align-items:center;gap:12px;color:${C.ink}`, `<img src="${logoCCAEM}" style="width:44px;mix-blend-mode:multiply"><span class="kicker">© Tous droits réservés – 2026</span>`)}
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

fs.writeFileSync(path.join(__dirname, 'livret.html'), `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Un avis ne coûte rien – CCAEM Huy</title><style>${css}</style></head><body>${pages.join('\n')}</body></html>`);
console.log('pages:', pages.length);
