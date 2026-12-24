import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Загружает миниатюры музейных портретов и работ мастеров (общественное достояние)
 * с Wikimedia Commons API (iiurlwidth=640) батчами по 20 файлов в public/reference/
 * для 100% офлайн-работы.
 *
 * Поддерживает пробелы, кириллицу, иероглифы и хангыль (encodeURIComponent / URLSearchParams),
 * пропускает PDF и выполняет fallback-поиск по API, если точное имя файла не найдено.
 *
 * Запуск: npm run fetch:refs
 */

const OUT_ROOT = path.resolve(process.cwd(), 'public', 'reference');
const USER_AGENT = 'YumeCalligraphyDiary/1.2 (local offline educational PWA; contact: local)';
const BATCH_SIZE = 20;

const ASSETS = [
  // Мастера
  { dir: 'masters', file: 'wang-xizhi.jpg', commons: 'Wang Xizhi by Qian Xuan.jpg' },
  { dir: 'masters', file: 'zhao-mengfu.png', commons: 'Copy of a Portrait of Zhao Mengfu.png' },
  { dir: 'masters', file: 'mi-fu.jpg', commons: '米芾.jpg' },
  { dir: 'masters', file: 'yan-zhenqing.png', commons: '唐名臣像-13-顔魯公.png' },
  { dir: 'masters', file: 'kukai.jpg', commons: 'Kukai2.jpg' },
  { dir: 'masters', file: 'ono-no-michikaze.jpg', commons: 'Portrait of Ono no Michikaze.jpg' },
  { dir: 'masters', file: 'ryokan.jpg', commons: 'RYOKAN PORTRAITE.JPG' },
  { dir: 'masters', file: 'kim-jeong-hui.jpg', commons: 'Kim Jeong-hui.jpg' },

  // Шедевры / памятники (строго без .pdf)
  { dir: 'works', file: 'lantingxu.jpg', commons: 'LantingXu.jpg' },
  { dir: 'works', file: 'shengjiaoxu.png', commons: 'Xinjing shengjiaoxu wangxizhi.png' },
  {
    dir: 'works',
    file: 'zhao-red-cliff.jpg',
    commons: 'Zhao Mengfu, Former Ode on the Red Cliff and Portrait of Su Dongpo, National Palace Museum.jpg',
  },
  {
    dir: 'works',
    file: 'ouyang-jiuchenggong.jpg',
    commons: 'Sweet Spring Jiucheng Palace total rubbing.jpg',
    alt: ['KaishuOuyangxun.jpg'],
    searchQuery: 'Jiucheng Palace Ouyang Xun rubbing',
  },
  { dir: 'works', file: 'ouyang-bushang.jpg', commons: 'Ouyang Xun Bu Shang Tie.jpg' },
  {
    dir: 'works',
    file: 'ouyang-xinjing.jpg',
    commons: 'Prajnyaapaaramitaa Hridaya by Ouyang Xun.jpg',
    searchQuery: 'Ouyang Xun Heart Sutra',
  },
  { dir: 'works', file: 'mi-shusu.jpg', commons: '蜀素帖.jpg' },
  { dir: 'works', file: 'mi-sanwu.jpg', commons: 'Mi Fu-San Wu Card.jpg' },
  { dir: 'works', file: 'yan-jizhi.jpg', commons: 'Jizhiwengao xqf.jpg' },
  { dir: 'works', file: 'yan-jizhi-detail.jpg', commons: 'Jizhiwengao1.jpg' },
  { dir: 'works', file: 'kukai-fushin.jpg', commons: 'Huushincho 1.jpg' },
  { dir: 'works', file: 'ono-byobu.jpg', commons: 'Byobu Dodai Ono Michikaze.JPG' },
  { dir: 'works', file: 'ono-gyokusen.jpg', commons: 'Gyokusen jo ONO MICHIKAZE.JPG' },
  { dir: 'works', file: 'ryokan-shingetsurin.jpg', commons: 'Ryokan SHINGETSURIN.JPG' },
  { dir: 'works', file: 'kim-sehando.jpg', commons: 'SehandoLarge.jpg' },
  { dir: 'works', file: 'kim-chusache.jpg', commons: 'Chusa-Chusache-01.jpg' },
  { dir: 'works', file: 'han-cheonjamun.jpg', commons: 'Han Ho-Cheonjamun.jpg' },
  { dir: 'works', file: 'han-chulsapyo.jpg', commons: 'Han Ho-Chulsapyo.jpg' },
  {
    dir: 'works',
    file: 'han-duboshi.jpg',
    commons: '석봉 한호가 쓴 두보시 01.jpg',
    searchQuery: '석봉 한호 두보시',
  },
];

function buildApiUrl(params) {
  const qs = Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `https://commons.wikimedia.org/w/api.php?${qs}`;
}

async function queryCommonsBatch(filenames) {
  const url = buildApiUrl({
    action: 'query',
    titles: filenames.map((f) => `File:${f}`).join('|'),
    redirects: 1,
    prop: 'imageinfo',
    iiprop: 'url|mime|size',
    iiurlwidth: 640,
    format: 'json',
  });

  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();

  const normMap = new Map();
  for (const n of data?.query?.normalized || []) normMap.set(n.from, n.to);
  const redirMap = new Map();
  for (const r of data?.query?.redirects || []) redirMap.set(r.from, r.to);

  const byTitle = new Map();
  for (const p of Object.values(data?.query?.pages || {})) {
    if (!p?.title || p.missing) continue;
    const info = p.imageinfo?.[0];
    if (!info || info.mime === 'application/pdf') continue;
    byTitle.set(p.title, info.thumburl || info.url || null);
  }

  const out = new Map();
  for (const name of filenames) {
    let cur = `File:${name}`;
    cur = normMap.get(cur) || cur;
    cur = redirMap.get(cur) || cur;
    out.set(name, byTitle.get(cur) || byTitle.get(`File:${name}`) || null);
  }
  return out;
}

async function searchCommonsFallback(query) {
  const url = buildApiUrl({
    action: 'query',
    list: 'search',
    srnamespace: 6,
    srlimit: 5,
    srsearch: `${query} filetype:bitmap`,
    format: 'json',
  });
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const hits = (data?.query?.search || [])
    .map((h) => String(h.title || '').replace(/^File:/i, ''))
    .filter((name) => name && !name.toLowerCase().endsWith('.pdf'));
  if (hits.length === 0) return null;
  const urls = await queryCommonsBatch(hits);
  for (const name of hits) {
    if (urls.get(name)) return { name, url: urls.get(name) };
  }
  return null;
}

async function downloadFile(url, targetPath) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const arrayBuf = await res.arrayBuffer();
  await fs.writeFile(targetPath, Buffer.from(arrayBuf));
  return arrayBuf.byteLength;
}

async function main() {
  await fs.mkdir(path.join(OUT_ROOT, 'masters'), { recursive: true });
  await fs.mkdir(path.join(OUT_ROOT, 'works'), { recursive: true });

  const todo = [];
  let skipped = 0;

  for (const item of ASSETS) {
    const targetPath = path.join(OUT_ROOT, item.dir, item.file);
    const existing = await fs.stat(targetPath).catch(() => null);
    if (existing && existing.size > 1024) {
      console.log(`• Пропущено (уже скачано): ${item.dir}/${item.file}`);
      skipped++;
      continue;
    }
    todo.push(item);
  }

  // Собираем все имена файлов и запрашиваем URL батчами (до 20 за один запрос)
  const allTitles = [];
  for (const item of todo) {
    allTitles.push(item.commons);
    for (const alt of item.alt || []) allTitles.push(alt);
  }
  const uniqueTitles = Array.from(new Set(allTitles));
  const resolved = new Map();

  for (let i = 0; i < uniqueTitles.length; i += BATCH_SIZE) {
    const chunk = uniqueTitles.slice(i, i + BATCH_SIZE);
    try {
      const batchMap = await queryCommonsBatch(chunk);
      for (const [k, v] of batchMap.entries()) resolved.set(k, v);
      await new Promise((r) => setTimeout(r, 350));
    } catch (err) {
      console.warn(`! Ошибка батч-запроса Commons: ${err?.message || err}`);
    }
  }

  let downloaded = 0;
  let failed = 0;

  for (const item of todo) {
    const targetPath = path.join(OUT_ROOT, item.dir, item.file);
    try {
      let thumbUrl = resolved.get(item.commons) || null;
      if (!thumbUrl && item.alt) {
        for (const alt of item.alt) {
          if (resolved.get(alt)) {
            thumbUrl = resolved.get(alt);
            break;
          }
        }
      }
      if (!thumbUrl) {
        const q = item.searchQuery || item.commons.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ');
        const found = await searchCommonsFallback(q).catch(() => null);
        if (found?.url) {
          console.log(`↪ Fallback-поиск для ${item.file}: ${found.name}`);
          thumbUrl = found.url;
        }
      }
      if (!thumbUrl) {
        console.warn(`! Не найдено на Wikimedia Commons: ${item.commons}`);
        failed++;
        continue;
      }

      const bytes = await downloadFile(thumbUrl, targetPath);
      console.log(`✓ Скачано: ${item.dir}/${item.file} (${Math.round(bytes / 1024)} КБ)`);
      downloaded++;
      await new Promise((r) => setTimeout(r, 250));
    } catch (err) {
      console.warn(`! Пропущено (${item.dir}/${item.file}): ${err?.message || err}`);
      failed++;
    }
  }

  console.log(`\nГотово: скачано ${downloaded}, уже было ${skipped}, не удалось ${failed}.`);
  console.log('Если часть изображений отсутствует, приложение честно покажет титульный знак с кнопками «Повторить» и «Загрузить фото».');
}

main().catch((err) => {
  console.warn('Не удалось выполнить загрузку эталонов:', err?.message || err);
  process.exitCode = 0;
});
