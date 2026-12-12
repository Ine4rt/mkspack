const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 583, height: 827 } });
  await p.goto('file://' + __dirname + '/livret_b.html'); await p.evaluate(() => document.fonts.ready); await p.waitForFunction(() => window.__olDone === true);
  const issues = await p.evaluate(() => [...document.querySelectorAll('.page')].flatMap((pg, i) => {
    const top = pg.getBoundingClientRect().top;
    return [...pg.querySelectorAll('.body,.toc,.contacts,.foot')].map(e => ({ i: i + 1, bottom: Math.round(e.getBoundingClientRect().bottom - top), cls: e.className }));
  }));
  console.log(issues.map(x => `p${x.i} ${x.cls} -> ${x.bottom}`).join('\n'));
  await p.pdf({ path: __dirname + '/livret_b.pdf', width: '148mm', height: '210mm', scale: 419.28 / 72 * 96 / 583, printBackground: true, preferCSSPageSize: false });
  await b.close();
})();
