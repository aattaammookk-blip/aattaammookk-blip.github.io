const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.ATLAS_PLAYWRIGHT || 'playwright');

const root = path.resolve(__dirname, '..');
const entry = pathToFileURL(path.join(root, 'index.html')).href;
const errors = [];
function observe(page) {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url());
  });
  page.on('request', (request) => {
    if (!/^(?:file:|http:\/\/127\.0\.0\.1:|data:|blob:)/.test(request.url())) errors.push(request.url());
  });
  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(request.url());
  });
}

async function open(page, base, hash) {
  await page.goto(base + '#/' + hash);
  await page.locator('#view-' + hash.split(/[/?]/)[0] + '.on').waitFor();
}

async function has(page, selector, value) {
  assert.ok((await page.locator(selector).innerText()).includes(value), selector + ' 应含 ' + value);
}

async function verifyReader(page, selector, id) {
  await page.locator(selector + '[data-full="' + id + '"]').click();
  await page.locator('#readerBody mark').first().waitFor();
  await has(page, '#readerBody .reader-note', id);
  const text = await page.locator('#readerBody mark').allTextContents();
  await page.keyboard.press('Escape');
  assert(await page.locator('#reader').isHidden());
  return text.join('');
}

async function verify(page, base, label) {
  await open(page, base, 'overview');
  assert.deepEqual(await page.locator('#ovStats .v').allTextContents(), ['364', '721', '213']);
  await has(page, '#foot', '排除材料 213 项');
  assert.equal(await page.locator('#ovBookLegend .bk').count(), 25);
  await page.locator('#ovTypes [data-type="灾荒求生"]').click();
  assert.equal(await page.locator('#evList .ev-item').count(), 134);

  await open(page, base, 'events/EVT-100001');
  await has(page, '#detWho', 'EVT-100001');
  assert.equal(await page.locator('#detBody .rec').count(), 4);
  assert.match(await verifyReader(page, '#detBody ', 'PAS-000001'), /易子而食/);
  await page.evaluate(() => { location.hash = '#/events/EVT-100013'; });
  await page.waitForFunction(() => document.querySelector('#detWho').textContent.includes('EVT-100013'));
  const first = await verifyReader(page, '#detBody ', 'PAS-000026');
  const second = await verifyReader(page, '#detBody ', 'PAS-000022');
  assert.notEqual(first, second);
  await page.goBack();
  await has(page, '#detWho', 'EVT-100001');
  await open(page, base, 'events?q=%E5%BE%8C%E6%BC%A2%E6%9B%B8');
  assert.ok(await page.locator('#evList .ev-item').count() > 0);

  await open(page, base, 'timeline?yTo=700');
  assert.ok(await page.locator('#tlPlot .tl-node').count() > 0);
  assert.equal(await page.locator('#tlPlot [data-id="EVT-100099"]').count(), 0);
  assert.ok(await page.locator('#tlList tbody tr').count() < 364);
  await page.locator('#f2Chips [data-k="year"]').click();
  assert.equal(await page.locator('#tlList tbody tr').count(), 364);
  assert.equal(await page.locator('#tlPlot [data-id="EVT-100099"]').count(), 0);
  assert.equal(await page.locator('#tlUnknown [data-id="EVT-100099"]').count(), 1);
  assert.equal(await page.locator('#tlPlot .tl-edge[data-id="EVT-100097"]').count(), 1);
  assert.equal(await page.locator('#tlPlot .tl-edge[data-id="EVT-100002"]').count(), 0);
  await open(page, base, 'timeline?yFrom=-594&yTo=-594');
  assert.equal(await page.locator('#tlPlot [data-id="EVT-100001"]').count(), 1);
  await open(page, base, 'timeline?yFrom=1913');
  assert.ok(await page.locator('#tlList tbody tr').count() < 364);
  assert.equal(await page.locator('#tlPlot [data-id="EVT-100001"]').count(), 0);

  await open(page, base, 'map');
  await has(page, '#mapCounts', '251 件 · 350 条主图点位 · 113 件');
  assert.equal(await page.locator('#mapWorld image').getAttribute('href'), 'assets/terrain.jpg');
  await page.locator('[data-layer="terrain"]').click();
  assert.equal(await page.locator('#mapWorld image').count(), 0);
  await page.locator('[data-layer="terrain"]').click();
  await page.locator('[data-mode="density"]').click();
  const cells = await page.locator('.density-cell').count();
  assert.ok(cells > 0);
  await page.locator('#mapControls [data-f="mapUsage"]').selectOption('区域示意');
  await has(page, '#mapCounts', '113 条主图点位');
  assert.ok(await page.locator('.density-cell').count() < cells);
  await page.locator('[data-mode="point"]').click();
  await page.locator('#mapControls [data-f="mapUsage"]').selectOption('');
  await page.locator('#fmQ').fill('EVT-100001');
  await page.locator('#fmQ').press('Enter');
  await has(page, '#mapCounts', '1 件 · 1 条主图点位');
  const mark = page.locator('#mapPoints .mpt').first();
  await mark.focus();
  await page.keyboard.press('Enter');
  await page.locator('#mapDetail [data-id="EVT-100001"]').click();
  assert.match(await verifyReader(page, '#peekBody ', 'PAS-000001'), /易子而食/);
  await page.keyboard.press('Escape');
  await has(page, '#mapCounts', '1 件 · 1 条主图点位');
  await page.locator('#fmQ').fill('EVT-100013');
  await page.locator('#fmQ').press('Enter');
  await has(page, '#mapCounts', '1 件 · 2 条主图点位');
  await page.locator('#fmQ').fill('EVT-100006');
  await page.locator('#fmQ').press('Enter');
  await has(page, '#mapCounts', '1 件无主图点位');
  await page.locator('#mapDetail details summary').click();
  await page.locator('#mapDetail [data-ev="EVT-100006"]').click();
  await has(page, '#peekSub', 'EVT-100006');
  await page.keyboard.press('Escape');

  await open(page, base, 'places');
  assert.equal(await page.locator('#placeBody .idx-card').count(), 320);
  await page.locator('#placeQ').fill('商丘');
  await page.locator('#placeQ').press('Enter');
  await page.locator('#placeBody [data-place="PLC-000001"]').click();
  await has(page, '#peekSub', '河南商丘');
  await page.locator('#peekGo').click();
  assert.equal(await page.locator('#filters [data-f="place"]').inputValue(), 'PLC-000001');

  await open(page, base, 'persons');
  assert.equal(await page.locator('#personBody .idx-card').count(), 508);
  await page.locator('#personQ').fill('楚莊王');
  await page.locator('#personQ').press('Enter');
  await page.locator('#personBody [data-person="PSN-000001"]').click();
  await page.locator('#personBody [data-ev="EVT-100001"]').click();
  await page.keyboard.press('Escape');

  await open(page, base, 'groups?dim=');
  await has(page, '#groupCount', '1230 组 / 1230 组');
  assert.equal(await page.locator('#groupDim option').count(), 14);
  await page.locator('#groupNext').click();
  await has(page, '.group-pagination', '第 2 /');
  await page.locator('#groupQuery').fill('GRP-000540');
  await page.locator('#groupQuery').press('Enter');
  await page.locator('[data-group="GRP-000540"]').click();
  await has(page, '#groupBody', '1 件成员事件');
  await page.locator('[data-members="events"]').click();
  assert.deepEqual(await page.locator('#evList [data-id]').evaluateAll((rows) => rows.map((row) => row.dataset.id)), ['EVT-100001']);
  await page.reload();
  assert.equal(await page.locator('#evList .ev-item').count(), 1);
  await page.locator('#nav').getByRole('button', { name: '历史地图' }).click();
  await has(page, '#mapCounts', '1 件 · 1 条主图点位');
  await page.locator('#fmChips [data-k="group"]').click();
  await has(page, '#mapCounts', '350 条主图点位');
  await open(page, base, 'groups?mode=corrected&dim=');
  await has(page, '#groupCount', '32 组 / 32 组');
  await page.locator('[data-group]').first().click();
  await page.locator('[data-members="timeline"]').click();
  assert.ok(await page.locator('#tlList tbody tr').count() > 0);
  assert.ok(await page.locator('#tlList tbody tr').count() < 364);

  await open(page, base, 'excluded');
  assert.equal(await page.locator('#exList .mat-card').count(), 213);
  await page.locator('#exQ').fill('MAT-000001');
  await page.locator('#exQ').press('Enter');
  assert.equal(await page.locator('#exList .mat-card').count(), 1);
  await has(page, '#exList', '修辞与典故');
  await verifyReader(page, '#exList ', 'PAS-000506');

  await open(page, base, 'about');
  const workbook = await page.locator('#aboutBody a').first().getAttribute('href');
  const digest = createHash('sha256').update(fs.readFileSync(path.join(root, workbook))).digest('hex');
  assert.equal(digest, await page.evaluate(() => window.DB.meta.sha256));
  console.log(label + '：旧库入口、双侧纪年语义、地图图层、多点与待定位、聚类联动及同篇多段定位通过。');
}

async function main() {
  const server = http.createServer((request, response) => {
    const relative = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname).slice(1) || 'index.html';
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg' }[path.extname(file)];
    response.setHeader('Content-Type', type || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.ATLAS_CHROMIUM });
  try {
    const offline = await browser.newContext({ viewport: { width: 1440, height: 960 }, offline: true });
    const local = await offline.newPage();
    observe(local);
    await verify(local, entry, '断网文件入口');
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    observe(page);
    await verify(page, 'http://127.0.0.1:' + server.address().port + '/', '静态 HTTP 入口');

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, offline: true });
    observe(mobile);
    for (const view of ['overview', 'events/EVT-100001', 'timeline', 'map', 'places', 'persons', 'groups', 'excluded', 'about']) {
      await open(mobile, entry, view);
      assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= 390), '390 px 横向溢出 ' + view);
    }
    await open(mobile, entry, 'events/EVT-100001');
    await mobile.locator('#btnBackList').waitFor();
    await verifyReader(mobile, '#detBody ', 'PAS-000001');
    await open(mobile, entry, 'map?q=EVT-100006');
    await mobile.locator('#mapDetail details summary').tap();
    await mobile.locator('#mapDetail [data-ev="EVT-100006"]').tap();
    await has(mobile, '#peekSub', 'EVT-100006');
    console.log('390 px：九个入口无页面横向溢出，事件深链接及原文定位通过。');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
