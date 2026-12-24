import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Копирует JSON-файлы порядка черт всех ключевых наборов (базовые,
 * Ланьтинсюй, Красная скала, Чхонджамун, природа/сёдо, печати и памятники)
 * из установленного пакета hanzi-writer-data (Arphic Public License)
 * в public/strokes/ + создаёт manifest.json для живого счётчика в UI.
 *
 * Запуск: npm run fetch:strokes
 */

const OUT_DIR = path.resolve(process.cwd(), 'public', 'strokes');
const SRC_DIR = path.resolve(process.cwd(), 'node_modules', 'hanzi-writer-data');

const CHARS = Array.from(
  new Set([
    // Базовые (30)
    '永', '一', '二', '三', '十', '人', '大', '天', '木', '水',
    '火', '土', '日', '月', '山', '川', '口', '目', '手', '心',
    '力', '女', '子', '文', '中', '上', '下', '小', '正', '工',
    // Ланьтинсюй (Ван Сичжи)
    '和', '九', '年', '歲', '在', '癸', '丑', '暮', '春', '初',
    '會', '蘭', '亭', '修', '禊', '事', '群', '賢', '畢', '至',
    '少', '長', '咸', '集', '序',
    // Ода Красной скале (Чжао Мэнфу)
    '赤', '壁', '賦', '清', '風', '徐', '來', '波', '不', '興',
    '明', '東', '舉', '酒', '屬', '客',
    // Чхонджамун (Хан Хо / Корея)
    '地', '玄', '黃', '宇', '宙', '洪', '荒', '盈', '昃', '辰',
    '宿', '列', '張', '寒', '暑', '往',
    // Природа и поэзия (сёдо)
    '花', '鳥', '夢', '空', '海', '雲', '雨', '雪', '松', '竹',
    '梅', '菊', '泉', '石', '秋', '冬', '夏',
    // Качества и печати
    '道', '德', '禮', '義', '信', '敬', '寂', '靜', '雅', '善',
    '美', '福', '壽', '樂', '學', '墨', '筆', '紙', '硯', '書',
    '法', '龍', '禪',
    // Дополнительные знаки из памятников мастеров
    '成', '宮', '卜', '商', '蜀', '素', '吳', '祭', '姪', '稿',
    '屏', '代', '輪', '圖', '史', '出', '師', '表', '之', '江',
    '緣', '知', '足', '期', '印', '字', '千', '王', '趙', '歐',
    '米', '顏', '良', '寬', '金', '韓',
  ])
);

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const bundledChars = [];
  let missing = 0;

  for (const ch of CHARS) {
    const src = path.join(SRC_DIR, `${ch}.json`);
    const dst = path.join(OUT_DIR, `${ch}.json`);
    try {
      await fs.copyFile(src, dst);
      bundledChars.push(ch);
    } catch {
      console.warn(`! Нет данных в hanzi-writer-data для: ${ch}`);
      missing++;
    }
  }

  await fs.writeFile(
    path.join(OUT_DIR, 'manifest.json'),
    JSON.stringify({ count: bundledChars.length, chars: bundledChars }, null, 2),
    'utf8'
  );

  console.log(
    `Готово: скопировано ${bundledChars.length} файлов черт в public/strokes/ (пропущено: ${missing}).`
  );
}

main().catch((err) => {
  console.warn('Ошибка подготовки данных порядка черт:', err?.message || err);
  process.exitCode = 0;
});
