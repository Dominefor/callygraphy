import type { MasterProfile, MasterWorkInfo, StyleProfile } from '../types/models';
import type { AtlasMetaphor } from '../data/strokeAtlas';

export interface GlossaryEntry {
  key: string;
  term: string;
  native: string;
  def: string;
  aliases: string[];
}

export interface LineageLink {
  id: string;
  note?: string;
}

export interface MasterLineage {
  precursors: LineageLink[];
  followers: LineageLink[];
}

/**
 * Artistic lineage graph linking all 10 built-in masters
 * (teachers, precursors, inspirations, and followers).
 */
export const MASTER_LINEAGE: Record<string, MasterLineage> = {
  'wang-xizhi': {
    precursors: [],
    followers: [
      { id: 'ouyang-xun', note: 'структурная строгость на базе раннего кайшу' },
      { id: 'yan-zhenqing', note: 'переосмысление «двух Ванов» в монументальной мощи' },
      { id: 'kukai', note: 'передача традиции Восточной Цзинь в Японию' },
      { id: 'ono-no-michikaze', note: 'превращение цзиньской мягкости в ваё' },
      { id: 'mi-fu', note: 'изучение писем и свитков школы Цзинь' },
      { id: 'zhao-mengfu', note: 'возрождение классического идеала «чистой кисти»' },
      { id: 'han-ho', note: 'гармония строк в корейском кайшу и синшу' },
    ],
  },
  'ouyang-xun': {
    precursors: [
      { id: 'wang-xizhi', note: 'классическая база синшу и раннего кайшу' },
    ],
    followers: [
      { id: 'kukai', note: 'ясность и энергичность танского устава' },
      { id: 'han-ho', note: 'геометрическая чистота знака и пропорций' },
      { id: 'zhao-mengfu', note: 'выправка структуры уставных работ' },
    ],
  },
  'yan-zhenqing': {
    precursors: [
      { id: 'wang-xizhi', note: 'классическая культура кисти' },
    ],
    followers: [
      { id: 'kukai', note: 'плотность и духовный вес «письма на стенах»' },
      { id: 'mi-fu', note: 'восхищение свободой поздних рукописей' },
      { id: 'kim-jeong-hui', note: 'возврат к монументальной силе стел' },
    ],
  },
  'mi-fu': {
    precursors: [
      { id: 'wang-xizhi', note: 'эталон древних свитков и легкости' },
      { id: 'yan-zhenqing', note: 'мощь ритма и внутренней экспрессии' },
    ],
    followers: [
      { id: 'zhao-mengfu', note: 'живое дыхание и смена скоростей в синшу' },
      { id: 'kim-jeong-hui', note: 'дух «учёного литератора» и свобода контраста' },
    ],
  },
  'zhao-mengfu': {
    precursors: [
      { id: 'wang-xizhi', note: 'прямое наследование цзиньского идеала' },
      { id: 'ouyang-xun', note: 'выверенное равновесие кайшу' },
      { id: 'mi-fu', note: 'артистическая подвижность руки' },
    ],
    followers: [
      { id: 'han-ho', note: 'эталон благородной ясности в эпоху Чосон' },
    ],
  },
  kukai: {
    precursors: [
      { id: 'wang-xizhi', note: 'школа Цзинь, привезённая из Чанъаня' },
      { id: 'yan-zhenqing', note: 'широта и напор танской традиции' },
      { id: 'ouyang-xun', note: 'чёткость раннетанского устава' },
    ],
    followers: [
      { id: 'ono-no-michikaze', note: 'от «трёх кистей» к японскому стилю ваё' },
      { id: 'ryokan', note: 'свобода духа и непрерывное дыхание цаошу' },
    ],
  },
  'ono-no-michikaze': {
    precursors: [
      { id: 'wang-xizhi', note: 'поэтичность строк и мягкая пластика' },
      { id: 'kukai', note: 'фундамент хэйанской школы' },
    ],
    followers: [
      { id: 'ryokan', note: 'простота, теплота и поэтическая певучесть линии' },
    ],
  },
  ryokan: {
    precursors: [
      { id: 'kukai', note: 'дзен-буддийская свобода кисти' },
      { id: 'ono-no-michikaze', note: 'музыкальность и открытость японской каны' },
    ],
    followers: [],
  },
  'han-ho': {
    precursors: [
      { id: 'wang-xizhi', note: 'чистота и естественность классических пропорций' },
      { id: 'ouyang-xun', note: 'чёткость граней и строгость архитектуры знака' },
      { id: 'zhao-mengfu', note: 'ровная, светлая пластика Чосон' },
    ],
    followers: [
      { id: 'kim-jeong-hui', note: 'корейский культурный фундамент до эпохи Чхуса' },
    ],
  },
  'kim-jeong-hui': {
    precursors: [
      { id: 'yan-zhenqing', note: 'архаическая сила и тяжесть нажима' },
      { id: 'mi-fu', note: 'радикальная смелость и асимметрия композиции' },
      { id: 'han-ho', note: 'традиция корейской учёной каллиграфии' },
    ],
    followers: [],
  },
};

export interface RawGlossaryItem {
  term: string;
  def: string;
}

/**
 * Curated clickable term patterns (stem prefixes allow matching Russian inflections
 * like "чжунфэна", "цанфэном", "улоухэня" while highlighting the exact matched word).
 */
const CLICKABLE_STEMS: Array<{
  key: string;
  termLabel: string;
  native: string;
  pattern: string;
  fallbackDef: string;
}> = [
  {
    key: 'чжунфэн',
    termLabel: 'Чжунфэн',
    native: '中鋒',
    pattern: 'чжунфэн[а-яё]*',
    fallbackDef: 'Центральный кончик кисти: остриё движется ровно по середине штриха, давая объёмную, наполненную линию.',
  },
  {
    key: 'цэфэн',
    termLabel: 'Цэфэн',
    native: '側鋒',
    pattern: 'цэфэн[а-яё]*',
    fallbackDef: 'Боковая грань кисти: создаёт острую фактуру края, выразительный наклон и живой контраст.',
  },
  {
    key: 'цанфэн',
    termLabel: 'Цанфэн',
    native: '藏鋒',
    pattern: 'цанфэн[а-яё]*',
    fallbackDef: 'Скрытый кончик: остриё прячется внутри тела штриха в начале и конце для монументального, спокойного звучания.',
  },
  {
    key: 'луфэн',
    termLabel: 'Луфэн',
    native: '露鋒',
    pattern: 'луфэн[а-яё]*',
    fallbackDef: 'Открытый кончик: кисть входит в бумагу или выходит из неё с заметным острым следом.',
  },
  {
    key: 'фанчжэ',
    termLabel: 'Фанчжэ',
    native: '方折',
    pattern: 'фанчжэ',
    fallbackDef: 'Гранёный, острый поворот, характерный для Оуян Сюня и северных стел эпохи Вэй.',
  },
  {
    key: 'юаньчжуань',
    termLabel: 'Юаньчжуань',
    native: '圓轉',
    pattern: 'юаньчжуан[а-яё]*',
    fallbackDef: 'Округлый, плавный поворот без остановки угла — основа чжуаньшу, каны и мягкой пластики Чжао Мэнфу.',
  },
  {
    key: 'вайто',
    termLabel: 'Вайто',
    native: '外拓',
    pattern: 'вайто',
    fallbackDef: '«Внешняя выпуклость»: энергия дуг и боковых штрихов распирает знак наружу (традиция Янь Чжэньцина).',
  },
  {
    key: 'нэйе',
    termLabel: 'Нэйе',
    native: '內擫',
    pattern: 'нэйе',
    fallbackDef: '«Внутреннее сжатие»: дуги штрихов мягко подтянуты к центру знака (традиция Оуян Сюня).',
  },
  {
    key: 'фэйбай',
    termLabel: 'Фэйбай',
    native: '飛白',
    pattern: 'фэйба[йяею][а-яё]*',
    fallbackDef: '«Летящий белый» — выразительный след полусухой кисти, когда внутри чёрного мазка проступает текстура бумаги.',
  },
  {
    key: 'цяньсы',
    termLabel: 'Цяньсы',
    native: '牽絲',
    pattern: 'цяньсы',
    fallbackDef: '«Тянущаяся нить»: тончайшая паутинка туши, связывающая конец одной черты с началом следующей.',
  },
  {
    key: 'цзяочжуань',
    termLabel: 'Цзяочжуань',
    native: '絞轉',
    pattern: 'цзяочжуан[а-яё]*',
    fallbackDef: '«Скручивающее вращение»: перекручивание и распрямление ворса на поворотах, придающее линии упругость каната.',
  },
  {
    key: 'улоухэнь',
    termLabel: 'Улоухэнь',
    native: '屋漏痕',
    pattern: 'улоухэн[а-яё]*',
    fallbackDef: '«След дождевой капли на старой стене» — образ медленного, живого, чуть дрожащего хода кисти.',
  },
  {
    key: 'шуацзы',
    termLabel: 'Шуацзы',
    native: '刷字',
    pattern: 'шуацзы',
    fallbackDef: '«Писать резко, как щёткой» — описание Ми Фу быстрого, решительного касания и разворота кисти.',
  },
  {
    key: 'сюаньчжэнь',
    termLabel: 'Сюаньчжэнь',
    native: '懸針',
    pattern: 'сюаньчжэн[а-яё]*',
    fallbackDef: '«Висящая игла» — вертикальная черта, плавно сходящая на тонкое остриё к нижнему краю.',
  },
  {
    key: 'чуйлу',
    termLabel: 'Чуйлу',
    native: '垂露',
    pattern: 'чуйлу',
    fallbackDef: '«Свисающая роса» — вертикальная черта с мягко собранным округлым завершением внизу.',
  },
];

export function resolveGlossaryEntry(
  key: string,
  glossaryTerms: RawGlossaryItem[]
): GlossaryEntry | null {
  const stem = CLICKABLE_STEMS.find((s) => s.key === key);
  if (!stem) return null;
  const match = glossaryTerms.find((g) =>
    g.term.toLowerCase().startsWith(stem.key.toLowerCase())
  );
  return {
    key: stem.key,
    term: stem.termLabel,
    native: stem.native,
    def: match?.def ?? stem.fallbackDef,
    aliases: [stem.key],
  };
}

export interface TextToken {
  type: 'text' | 'term';
  value: string;
  termKey?: string;
}

const COMBINED_TERM_REGEX = new RegExp(
  `(?<![А-Яа-яЁёA-Za-z])(${CLICKABLE_STEMS.map((s) => `(?<g_${s.key}>${s.pattern})`).join('|')})(?![А-Яа-яЁёA-Za-z])`,
  'gi'
);

// Wait: JS RegExp named capture groups cannot contain Cyrillic in older Safari?
// Use a safe positional regex instead for 100% iOS Safari compatibility!
const SAFE_PATTERNS = CLICKABLE_STEMS.map((s) => ({
  key: s.key,
  regex: new RegExp(`^(${s.pattern})$`, 'i'),
}));

const SAFE_GLOBAL_REGEX = new RegExp(
  `(^|[^А-Яа-яЁёA-Za-z])(${CLICKABLE_STEMS.map((s) => s.pattern).join('|')})(?=$|[^А-Яа-яЁёA-Za-z])`,
  'gi'
);

// Keep COMBINED_TERM_REGEX unused warning out by omitting it cleanly.
void COMBINED_TERM_REGEX;

export function tokenizeTextWithTerms(text: string): TextToken[] {
  if (!text) return [];
  const tokens: TextToken[] = [];
  let lastIndex = 0;

  SAFE_GLOBAL_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SAFE_GLOBAL_REGEX.exec(text)) !== null) {
    const prefix = match[1] ?? '';
    const word = match[2] ?? '';
    const wordStart = match.index + prefix.length;

    if (wordStart > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, wordStart) });
    }

    const found = SAFE_PATTERNS.find((p) => p.regex.test(word));
    if (found) {
      tokens.push({ type: 'term', value: word, termKey: found.key });
    } else {
      tokens.push({ type: 'text', value: word });
    }
    lastIndex = wordStart + word.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}

export function extractHanChars(query: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const ch of Array.from(query || '')) {
    const cp = ch.codePointAt(0) ?? 0;
    const isHan =
      (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf);
    if (isHan && !seen.has(ch)) {
      seen.add(ch);
      out.push(ch);
    }
  }
  return out;
}

export interface UnifiedSearchResults {
  masters: MasterProfile[];
  styles: StyleProfile[];
  works: Array<{ master: MasterProfile; work: MasterWorkInfo }>;
  glossary: RawGlossaryItem[];
  metaphors: AtlasMetaphor[];
  chars: Array<{ char: string; source: string; masterId?: string }>;
  total: number;
}

export function searchReferenceAll(
  query: string,
  data: {
    masters: MasterProfile[];
    styles: StyleProfile[];
    glossary: RawGlossaryItem[];
    metaphors: AtlasMetaphor[];
  }
): UnifiedSearchResults {
  const q = query.trim().toLowerCase();
  if (!q) {
    return {
      masters: [],
      styles: [],
      works: [],
      glossary: [],
      metaphors: [],
      chars: [],
      total: 0,
    };
  }

  const masters = data.masters.filter((m) => {
    const haystack = [
      m.name,
      m.nativeName,
      m.era,
      m.summary,
      ...(m.features ?? []),
      ...(m.biography ?? []),
      ...(m.keyWorks ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  const styles = data.styles.filter((s) => {
    const haystack = [
      s.name,
      s.nativeName,
      s.era,
      s.summary,
      s.strokeCharacter,
      s.origin ?? '',
      s.sampleChar,
      ...(s.recognizeIn3s ?? []),
      ...(s.starterWorks ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  const works: Array<{ master: MasterProfile; work: MasterWorkInfo }> = [];
  for (const master of data.masters) {
    for (const work of master.works ?? []) {
      const haystack = [
        work.title,
        work.nativeTitle,
        work.year,
        work.description,
        work.history ?? '',
        work.museum,
        work.excerpt?.text ?? '',
        work.excerpt?.translation ?? '',
        ...(work.watchFor ?? []),
        ...(work.strokeChars ?? []),
      ]
        .join(' ')
        .toLowerCase();
      if (haystack.includes(q)) {
        works.push({ master, work });
      }
    }
  }

  const glossary = data.glossary.filter((g) =>
    `${g.term} ${g.def}`.toLowerCase().includes(q)
  );

  const metaphors = data.metaphors.filter((met) =>
    `${met.original} ${met.reading} ${met.translation} ${met.desc} ${met.masterLink}`
      .toLowerCase()
      .includes(q)
  );

  const hanChars = extractHanChars(query);
  const chars: Array<{ char: string; source: string; masterId?: string }> = [];
  const addedCharKeys = new Set<string>();

  for (const ch of hanChars) {
    // Check master works strokeChars and excerpts first
    let foundAny = false;
    for (const m of data.masters) {
      for (const w of m.works ?? []) {
        if (
          w.strokeChars?.includes(ch) ||
          w.nativeTitle.includes(ch) ||
          w.excerpt?.text.includes(ch)
        ) {
          const key = `${ch}:${m.id}`;
          if (!addedCharKeys.has(key)) {
            addedCharKeys.add(key);
            chars.push({
              char: ch,
              source: `${w.title} (${m.name})`,
              masterId: m.id,
            });
            foundAny = true;
          }
        }
      }
    }
    for (const s of data.styles) {
      if (s.sampleChar.includes(ch) || s.nativeName.includes(ch)) {
        const key = `${ch}:style:${s.id}`;
        if (!addedCharKeys.has(key)) {
          addedCharKeys.add(key);
          chars.push({ char: ch, source: `Почерк ${s.name}` });
          foundAny = true;
        }
      }
    }
    for (const met of data.metaphors) {
      if (met.original.includes(ch)) {
        const key = `${ch}:met:${met.original}`;
        if (!addedCharKeys.has(key)) {
          addedCharKeys.add(key);
          chars.push({ char: ch, source: `Образ ${met.translation}` });
          foundAny = true;
        }
      }
    }
    if (!foundAny) {
      chars.push({ char: ch, source: 'Потренировать порядок черт' });
    }
  }

  return {
    masters,
    styles,
    works,
    glossary,
    metaphors,
    chars,
    total:
      masters.length +
      styles.length +
      works.length +
      glossary.length +
      metaphors.length +
      chars.length,
  };
}
