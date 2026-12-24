#!/usr/bin/env node
/**
 * Builds gzipped offline stroke-order packs from hanzi-writer-data and
 * @k1low/hanzi-writer-data-jp into public/stroke-packs/ plus manifest.json.
 *
 * Usage (CI):
 *   npm install --no-save hanzi-writer-data@2.0.1 @k1low/hanzi-writer-data-jp
 *   node scripts/build-stroke-packs.mjs
 *
 * If those optional packages are not installed locally, the script prints a
 * warning and exits cleanly with status 0 so local builds stay lightweight.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'stroke-packs');
const require = createRequire(import.meta.url);

function resolvePackageDir(pkgName) {
  try {
    const pkgJson = require.resolve(`${pkgName}/package.json`, { paths: [ROOT] });
    return path.dirname(pkgJson);
  } catch {
    const fallback = path.join(ROOT, 'node_modules', ...pkgName.split('/'));
    if (fs.existsSync(fallback)) return fallback;
    return null;
  }
}

function findDataDir(pkgDir) {
  if (!pkgDir) return null;
  const candidates = [path.join(pkgDir, 'data'), pkgDir];
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir);
    const hasCharJson = files.some((f) => f.endsWith('.json') && Array.from(f.slice(0, -5)).length === 1);
    if (hasCharJson) return dir;
  }
  return null;
}

function isSingleCharJson(filename) {
  if (!filename.endsWith('.json')) return false;
  const stem = filename.slice(0, -5);
  return Array.from(stem).length === 1;
}

function readAllChars(dataDir) {
  const map = new Map();
  if (!dataDir) return map;
  const files = fs.readdirSync(dataDir);
  for (const file of files) {
    if (!isSingleCharJson(file)) continue;
    const ch = file.slice(0, -5);
    try {
      const raw = fs.readFileSync(path.join(dataDir, file), 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.strokes) && parsed.strokes.length > 0) {
        map.set(ch, parsed);
      }
    } catch {
      // Skip malformed entries
    }
  }
  return map;
}

function extractCjkFromSourceFiles() {
  const chars = new Set();
  const dataDir = path.join(ROOT, 'src', 'data');
  if (!fs.existsSync(dataDir)) return chars;

  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') || entry.name.endsWith('.json')) {
        const text = fs.readFileSync(full, 'utf8');
        for (const ch of Array.from(text)) {
          const cp = ch.codePointAt(0) ?? 0;
          if (
            (cp >= 0x4e00 && cp <= 0x9fff) ||
            (cp >= 0x3400 && cp <= 0x4dbf) ||
            (cp >= 0x3040 && cp <= 0x30ff) ||
            (cp >= 0xf900 && cp <= 0xfaff)
          ) {
            chars.add(ch);
          }
        }
      }
    }
  };

  walk(dataDir);
  return chars;
}

// High-value classic calligraphy texts (Lantingxu opening, Red Cliff, Cheonjamun, Heart Sutra, Tao Te Ching, seals)
const CLASSIC_TEXT_SEED = `
永和九年歲在癸丑暮春之初會于會稽山陰之蘭亭修禊事也群賢畢至少長咸集此地有崇山峻嶺茂林修竹又有清流激湍映帶左右引以為流觴曲水列坐其次雖無絲竹管弦之盛一觴一詠亦足以暢敘幽情是日也天朗氣清惠風和暢仰觀宇宙之大俯察品類之盛所以遊目騁懷足以極視聽之娛信可樂也
赤壁賦清風徐來水波不興舉酒屬客誦明月之詩歌窈窕之章少焉月出於東山之上徘徊於斗牛之間白露橫江水光接天縱一葦之所如凌萬頃之茫然浩浩乎如馮虛御風而不知其所止飄飄乎如遺世獨立羽化而登仙
天地玄黃宇宙洪荒日月盈昃辰宿列張寒來暑往秋收冬藏閏餘成歲律呂調陽雲騰致雨露結為霜金生麗水玉出崑岡劍號巨闕珠稱夜光果珍李柰菜重芥薑海鹹河淡鱗潛羽翔
觀自在菩薩行深般若波羅蜜多時照見五蘊皆空度一切苦厄舍利子色不異空空不異色色即是空空即是色受想行識亦復如是
道可道非常道名可名非常名無名天地之始有名萬物之母故常無欲以觀其妙常有欲以觀其徼
梅蘭竹菊松柏鶴鹿龍鳳雲霧雨雪霜露風花雪月山水江河湖海泉石林竹煙波琴棋書畫詩酒茶禪靜和敬清寂雅善美福壽康寧德義仁禮智信忠孝廉節筆墨紙硯印篆隸楷行草
`.replace(/\s+/g, '');

function writePack({ id, title, description, lang, source, license, entries }) {
  const obj = Object.fromEntries(entries);
  const jsonBuf = Buffer.from(JSON.stringify(obj), 'utf8');
  const gzBuf = zlib.gzipSync(jsonBuf, { level: 9 });
  const file = `${id}.json.gz`;
  fs.writeFileSync(path.join(OUT_DIR, file), gzBuf);

  return {
    id,
    title,
    description,
    lang,
    count: entries.length,
    downloadBytes: gzBuf.length,
    uncompressedBytes: jsonBuf.length,
    file,
    source,
    license,
  };
}

function main() {
  const cnPkgDir = resolvePackageDir('hanzi-writer-data');
  const jpPkgDir = resolvePackageDir('@k1low/hanzi-writer-data-jp');

  const cnDataDir = findDataDir(cnPkgDir);
  const jpDataDir = findDataDir(jpPkgDir);

  if (!cnDataDir && !jpDataDir) {
    console.warn(
      '[build-stroke-packs] Optional packages hanzi-writer-data and @k1low/hanzi-writer-data-jp are not installed. Skipping pack build.'
    );
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const cnMap = readAllChars(cnDataDir);
  const jpMap = readAllChars(jpDataDir);
  console.log(`[build-stroke-packs] Loaded CN: ${cnMap.size} chars, JP: ${jpMap.size} chars.`);

  const projectChars = extractCjkFromSourceFiles();
  const classicSeedSet = new Set(Array.from(CLASSIC_TEXT_SEED));
  const packs = [];

  if (cnMap.size > 0) {
    // 1. Classic Calligraphy pack (~450–650 core chars from monuments & project catalog)
    const classicEntries = [];
    const classicSeen = new Set();
    for (const ch of [...projectChars, ...classicSeedSet]) {
      if (classicSeen.has(ch)) continue;
      if (cnMap.has(ch)) {
        classicEntries.push([ch, cnMap.get(ch)]);
        classicSeen.add(ch);
      }
    }
    if (classicEntries.length > 0) {
      packs.push(
        writePack({
          id: 'classic-calligraphy',
          title: 'Классика каллиграфии',
          description:
            'Знаки из Ланьтинсюй, Красной скалы, Чхонджамуна, сутр, поэзии и всех карточек справочника.',
          lang: 'cn',
          source: 'hanzi-writer-data@2.0.1',
          license: 'Arphic Public License',
          entries: classicEntries,
        })
      );
    }

    // 2. Common 2500 pack (classic set first, then additional common chars up to 2500)
    const commonEntries = [...classicEntries];
    const commonSeen = new Set(classicSeen);
    for (const [ch, data] of cnMap.entries()) {
      if (commonEntries.length >= 2500) break;
      if (commonSeen.has(ch)) continue;
      commonEntries.push([ch, data]);
      commonSeen.add(ch);
    }
    if (commonEntries.length > 0) {
      packs.push(
        writePack({
          id: 'common-2500',
          title: 'Частые знаки (2 500)',
          description:
            'Оптимальный набор для ежедневной практики уставного письма кайшу без доступа к интернету.',
          lang: 'cn',
          source: 'hanzi-writer-data@2.0.1',
          license: 'Arphic Public License',
          entries: commonEntries,
        })
      );
    }

    // 3. Full CN pack (~9574 chars)
    const fullEntries = Array.from(cnMap.entries());
    packs.push(
      writePack({
        id: 'cn-full',
        title: 'Полная китайская база',
        description:
          'Вся база hanzi-writer-data (более 9 500 иероглифов, включая редкие знаки стел и свитков).',
        lang: 'cn',
        source: 'hanzi-writer-data@2.0.1',
        license: 'Arphic Public License',
        entries: fullEntries,
      })
    );
  }

  if (jpMap.size > 0) {
    // 4. Japanese extra pack (shinjitai kanji + hiragana + katakana)
    const jpEntries = Array.from(jpMap.entries());
    packs.push(
      writePack({
        id: 'jp-extra',
        title: 'Японский набор (синдзитай и кана)',
        description:
          'Японский порядок черт кандзи, хирагана и катакана. После установки появится переключатель Китай / Япония.',
        lang: 'jp',
        source: '@k1low/hanzi-writer-data-jp (animCJK)',
        license: 'Arphic / LGPL (animCJK)',
        entries: jpEntries,
      })
    );
  }

  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    packs,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(
    `[build-stroke-packs] Wrote ${packs.length} pack(s) to ${path.relative(ROOT, OUT_DIR)}:\n` +
      packs
        .map(
          (p) =>
            `  - ${p.id}: ${p.count} chars, ${(p.downloadBytes / 1024 / 1024).toFixed(2)} MB gz / ${(p.uncompressedBytes / 1024 / 1024).toFixed(2)} MB raw`
        )
        .join('\n')
  );
}

main();
