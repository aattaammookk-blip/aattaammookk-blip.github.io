const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const workspace = path.dirname(root);
const source = path.join(workspace, '新库-html', 'data');
const corpus = fs.realpathSync(path.join(workspace, '新库-html-材料', '素材库_原始_二十四史全库'));
const oldAssets = path.join(workspace, '人相食数据库1103版', '发布', 'assets');
const assets = path.join(root, 'assets');
const downloads = path.join(root, 'download');
const context = vm.createContext({ window: {} });
const sha = (value) => createHash('sha256').update(value).digest('hex');
const unique = (values) => [...new Set(values)];
const entries = (values, field) => Object.groupBy(values, (value) => value[field]);
const utf8 = (file) => fs.readFileSync(file, 'utf8');
const write = (relative, contents) => fs.writeFileSync(path.join(assets, relative), contents, 'utf8');
const run = (file) => vm.runInContext(utf8(file), context, { filename: file });

run(path.join(source, 'current.js'));
const atlas = context.ATLAS_CORE;
const counts = atlas.meta.counts;
const snapshot = path.join(source, atlas.meta.snapshot);
const workbook = path.join(snapshot, atlas.meta.workbook);
assert.equal(sha(fs.readFileSync(workbook)), atlas.meta.sha256);
for (const name of fs.readdirSync(snapshot).filter((name) => /^(catalog|text-\d+|event-\d+)\.js$/.test(name))) {
  run(path.join(snapshot, name));
}
const { catalog } = context.ATLAS_PACKS;
const loadPacks = (prefix) => Object.assign({}, ...Object.entries(context.ATLAS_PACKS)
  .filter(([name]) => name.startsWith(prefix)).map(([, data]) => data));
const details = loadPacks('event-');
const snippets = loadPacks('text-');
run(path.join(oldAssets, 'data.js'));
const bands = context.window.DB.bands;
const books = Object.fromEntries(atlas.books.map((book) => [book.name, book.order.toLowerCase()]));

const eventIds = new Set(atlas.events.map((event) => event.id));
assert.equal(eventIds.size, counts.events);
assert.equal(Object.keys(details).length, counts.events);
assert.equal(Object.keys(atlas.passages).length, counts.passages);
assert.equal(Object.keys(atlas.materials).length, counts.materials);
assert.equal(Object.keys(snippets).length, counts.contexts);
assert.equal(atlas.points.length, counts.points);
assert.equal(Object.keys(entries(atlas.points, 'event')).length, counts.mapped);
assert.equal(new Set(catalog.groups.map((group) => group.id)).size, counts.groups);
for (const group of [...catalog.groups, ...catalog.correctedGroups]) {
  assert.equal(new Set(group.members).size, group.members.length, group.id || group.name);
  assert(group.members.every((id) => eventIds.has(id)), group.id || group.name);
}
assert.equal(catalog.groups.reduce((total, group) => total + group.members.length, 0), 4513);
assert.equal(new Set(catalog.groups.map((group) => group.dimension)).size, 13);

// Each chapter is stored once. New snapshot positions count Unicode code points.
// The browser reader needs UTF-16 code-unit positions for String.slice.
const chapters = new Map();
const chapterPacks = {};
const chapterIndex = {};
const passages = {};
const simplify = (value) => [...value].map((character) => atlas.simplify[character] || character).join('');
for (const [id, passage] of Object.entries(atlas.passages)) {
  const record = {
    id, book: passage.book, pian: passage.chapter, pian_class: passage.genre,
    quote: passage.text || '', position: passage.position, method: passage.method,
    status: passage.positionStatus,
  };
  const snippet = snippets[id];
  if (snippet) {
    const { chapterId, start, end } = snippet;
    if (!chapters.has(chapterId)) {
      const file = fs.realpathSync(path.resolve(corpus, snippet.path));
      const relative = path.relative(corpus, file);
      assert(!relative.startsWith('..') && !path.isAbsolute(relative), snippet.path);
      const bytes = fs.readFileSync(file);
      assert.equal(sha(bytes), snippet.hash, id);
      const original = bytes.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      chapters.set(chapterId, { original, characters: [...original], hash: snippet.hash });
      const book = books[passage.book];
      assert(book, passage.book);
      chapterIndex[chapterId] = book;
      (chapterPacks[book] ||= {})[chapterId] = original;
    }
    const chapter = chapters.get(chapterId);
    assert.equal(chapter.hash, snippet.hash, id);
    assert.equal(chapter.characters.slice(start, end).join(''), snippet.match, id);
    record.chapter = chapterId;
    record.sent_start = chapter.characters.slice(0, start).join('').length;
    record.sent_end = record.sent_start + snippet.match.length;
    record.full = snippet.before + snippet.match + snippet.after;
    record.hs = snippet.before.length;
    record.he = record.hs + snippet.match.length;
  }
  const text = record.full || record.quote;
  const simplified = simplify(text);
  if (simplified !== text) {
    record.full_sim = simplified;
    if (record.full) {
      record.hs_sim = simplify(text.slice(0, record.hs)).length;
      record.he_sim = simplify(text.slice(0, record.he)).length;
    }
  }
  passages[id] = record;
}

const recordLink = (ref) => {
  assert(passages[ref.id], ref.id);
  return { id: ref.id, book: ref.book, pian: ref.chapter, role: ref.role, sourceRelation: ref.sourceRelation };
};
const events = atlas.events.map((event) => {
  const detail = details[event.id];
  const source = event.refs.find((record) => record.role === '直接记载') || event.refs[0];
  return {
    id: event.id, dynasty: event.period, originalPeriod: event.originalPeriod,
    polity: event.polity, year: event.start ?? event.approx ?? event.end ?? null,
    start: event.start, end: event.end, approx: event.approx, prec: event.precision,
    year_text: event.date, originalTime: detail.originalTime, time: detail.time,
    place: event.where, places: event.places, placeNames: event.placeNames, people: event.people,
    who: event.who, personNames: event.personNames, type: event.category,
    logic: event.logic, intake: event.intake, intakeBasis: event.intakeBasis,
    overview: event.summary, note: detail.evidenceNote, decision: detail.decision,
    placeDetails: detail.places, personDetails: detail.people, relations: event.relations,
    origins: detail.originIds, n_records: event.refs.length, n_direct: event.directCount,
    main_src: source ? source.book + ' · ' + source.chapter : '',
    records: event.refs.map(recordLink),
  };
});
const excluded = Object.values(atlas.materials).map((material) => ({
  id: material.id, excl_type: material.category, explain: material.basis, reason: material.reason,
  summary: material.summary, origins: material.originIds, records: material.refs.map(recordLink),
}));
const places = Object.values(atlas.places).map((place) => ({
  ...place, level: place.precision, region: place.province || '其他',
  events: events.filter((event) => event.places.includes(place.id)).map((event) => event.id),
}));
const people = Object.values(atlas.people).map((person) => ({
  ...person, events: events.filter((event) => event.people.includes(person.id)).map((event) => event.id),
}));
const pointRows = atlas.points.map((point) => {
  assert(eventIds.has(point.event) && atlas.places[point.place], point.event);
  assert(Number.isFinite(point.lon) && Number.isFinite(point.lat), point.place);
  return { ...point, id: point.place, n: point.name, m: point.modern, p: point.precision, x: point.lon, y: point.lat };
});

const typeOrder = unique([...atlas.events].sort((a, b) => a.code.localeCompare(b.code)).map((event) => event.category));
const palette = ['#8c3a34', '#596e91', '#866326', '#67537e', '#4f725d', '#875963'];
const eventRecords = events.flatMap((event) => event.records);
const db = {
  events, excluded, places, people, bands, passages, points: entries(pointRows, 'event'),
  groups: catalog.groups, correctedGroups: catalog.correctedGroups,
  relations: atlas.relations, simplify: atlas.simplify,
  type_colors: Object.fromEntries(typeOrder.map((type, index) => [type, palette[index % palette.length]])),
  meta: {
    ...atlas.meta,
    counts: {
      ...counts, books: unique(eventRecords.map((record) => record.book)).length,
      records_events: eventRecords.length, members: 4513,
    },
    books: atlas.books.map((book) => book.name),
    dynasty_order: atlas.periods, type_order: typeOrder,
    dynasty: Object.fromEntries(atlas.periods.map((period) => [period, events.filter((event) => event.dynasty === period).length])),
    type: Object.fromEntries(typeOrder.map((type) => [type, events.filter((event) => event.type === type).length])),
    book: Object.fromEntries(atlas.books.map(({ name }) => [name, events.filter((event) => event.records.some((record) => record.book === name)).length])),
  },
};
fs.mkdirSync(path.join(assets, 'texts'), { recursive: true });
fs.mkdirSync(downloads, { recursive: true });
for (const [book, bookChapters] of Object.entries(chapterPacks)) {
  write('texts/' + book + '.js', 'Object.assign(window.TEXTS,' + JSON.stringify(bookChapters) + ');\n');
}
write('texts/index.js', 'window.TEXTS={};\nwindow.TEXT_FILES=' + JSON.stringify(chapterIndex) + ';\n');
write('data.js', 'window.DB=' + JSON.stringify(db) + ';\n');
fs.copyFileSync(workbook, path.join(downloads, atlas.meta.workbook));
fs.copyFileSync(path.join(snapshot, '校验报告.json'), path.join(downloads, '数据校验报告.json'));
console.log(`${counts.events} 件事件、${counts.materials} 项排除材料、${counts.groups} 组聚类、${counts.contexts} 个可定位史料摘录、${chapters.size} 篇底本。`);
