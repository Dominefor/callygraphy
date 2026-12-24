export type CalligraphyPracticeStyle = 'kaishu' | 'xingshu' | 'caoshu' | 'brush';

export interface PracticeStyleMeta {
  id: CalligraphyPracticeStyle;
  label: string;
  native: string;
  fontFamily: string;
  note: string;
  usesHanziWriter: boolean;
  journalStyleId: string;
}

export const PRACTICE_STYLES: PracticeStyleMeta[] = [
  {
    id: 'kaishu',
    label: 'Кайшу',
    native: '楷書',
    fontFamily: "'Noto Serif TC', 'Songti TC', 'Hiragino Mincho ProN', serif",
    note: 'Уставное письмо — строгий пошаговый порядок черт и точный контроль конструкции.',
    usesHanziWriter: true,
    journalStyleId: 'cn-kaishu',
  },
  {
    id: 'xingshu',
    label: 'Синшу',
    native: '行書',
    fontFamily: "'Zhi Mang Xing', 'Noto Serif TC', serif",
    note: 'В скорописи нет единого канона порядка черт — разные мастера связывают штрихи по-разному. Обводите образец с живым нажимом кисти.',
    usesHanziWriter: false,
    journalStyleId: 'cn-xingshu',
  },
  {
    id: 'caoshu',
    label: 'Цаошу',
    native: '草書',
    fontFamily: "'Liu Jian Mao Cao', 'Zhi Mang Xing', serif",
    note: 'В скорописи нет единого канона порядка черт — разные мастера связывают штрихи по-разному. Обводите образец с живым нажимом кисти.',
    usesHanziWriter: false,
    journalStyleId: 'cn-caoshu',
  },
  {
    id: 'brush',
    label: 'Кисть',
    native: '毛筆',
    fontFamily: "'Ma Shan Zheng', 'Noto Serif TC', serif",
    note: 'Экспрессивный уставной силуэт кистью. Ведите медленно для сочного нажима и ускоряйтесь на тонких выходах.',
    usesHanziWriter: false,
    journalStyleId: 'cn-kaishu',
  },
];

/**
 * Словарь соответствия традиционных → упрощённых форм
 * для корректного отображения в шрифтах Google Fonts (Zhi Mang Xing,
 * Liu Jian Mao Cao, Ma Shan Zheng), которые покрывают преимущественно
 * упрощённые иероглифы.
 */
export const TRAD_TO_SIMP_DEMO_MAP: Record<string, string> = {
  蘭: '兰', 書: '书', 風: '风', 東: '东', 龍: '龙', 壽: '寿', 靜: '静',
  體: '体', 學: '学', 夢: '梦', 歲: '岁', 會: '会', 賢: '贤', 畢: '毕',
  長: '长', 賦: '赋', 來: '来', 興: '兴', 舉: '举', 屬: '属', 雲: '云',
  鳥: '鸟', 禮: '礼', 義: '义', 樂: '乐', 紙: '纸', 硯: '砚', 禪: '禅',
  筆: '笔', 圖: '图', 萬: '万', 華: '华', 國: '国', 愛: '爱', 詩: '诗',
  傳: '传', 寫: '写', 葉: '叶', 馬: '马', 魚: '鱼', 飛: '飞', 見: '见',
  說: '说', 語: '语', 讀: '读', 開: '开', 關: '关', 時: '时', 間: '间',
  門: '门', 電: '电', 車: '车', 聽: '听', 記: '记', 雙: '双', 單: '单',
  邊: '边', 實: '实', 總: '总', 無: '无', 為: '为', 與: '与', 這: '这',
  從: '从', 點: '点', 畫: '画', 師: '师', 氣: '气', 靈: '灵', 歸: '归',
  懷: '怀', 遠: '远', 紅: '红', 綠: '绿', 藍: '蓝', 銀: '银', 鐵: '铁',
  鐘: '钟', 鏡: '镜', 燈: '灯', 橋: '桥', 樓: '楼', 館: '馆', 藝: '艺',
  節: '节', 聲: '声', 發: '发', 變: '变', 數: '数', 歷: '历', 親: '亲',
  兒: '儿', 頭: '头', 類: '类', 顏: '颜', 題: '题', 額: '额', 飲: '饮',
  飯: '饭', 鶴: '鹤', 鷗: '鸥', 澤: '泽', 漢: '汉', 淵: '渊', 湧: '涌',
  滿: '满', 濟: '济', 濤: '涛', 陰: '阴', 陽: '阳', 陸: '陆', 陳: '陈',
  隨: '随', 隱: '隐', 難: '难', 顯: '显', 領: '领', 飄: '飘', 養: '养',
  餘: '余', 馳: '驰', 驚: '惊', 鳴: '鸣', 麗: '丽', 齊: '齐', 齒: '齿',
  龜: '龟', 緣: '缘', 寬: '宽', 趙: '赵', 歐: '欧', 韓: '韩', 吳: '吴',
  張: '张', 經: '经', 緯: '纬', 織: '织', 羅: '罗', 絲: '丝', 錦: '锦',
  細: '细', 絕: '绝', 給: '给', 續: '续', 維: '维', 線: '线', 練: '练',
  組: '组', 結: '结', 淨: '净', 準: '准', 涼: '凉', 滄: '沧', 潔: '洁',
  溫: '温', 潤: '润', 濕: '湿', 濃: '浓', 灑: '洒', 灣: '湾', 淺: '浅',
  濁: '浊', 嚴: '严', 應: '应', 慶: '庆', 廣: '广', 廳: '厅', 廟: '庙',
  廠: '厂', 莊: '庄', 衛: '卫', 處: '处', 虛: '虚', 號: '号', 當: '当',
  對: '对', 導: '导', 尋: '寻', 專: '专', 將: '将', 寶: '宝', 審: '审',
  寧: '宁', 孫: '孙', 島: '岛', 嶺: '岭', 嶽: '岳', 峯: '峰', 峽: '峡',
  巒: '峦', 幣: '币', 帶: '带', 態: '态', 憂: '忧', 憶: '忆', 恆: '恒',
  慣: '惯', 慮: '虑', 蓮: '莲', 舊: '旧', 藥: '药', 蘇: '苏', 盧: '卢',
  覺: '觉', 觀: '观', 觸: '触', 認: '认', 議: '议', 講: '讲', 讓: '让',
  證: '证', 識: '识', 試: '试', 論: '论', 詞: '词', 貴: '贵', 賞: '赏',
  質: '质', 達: '达', 過: '过', 還: '还', 進: '进', 連: '连', 遊: '游',
  運: '运', 選: '选', 遷: '迁', 適: '适', 遲: '迟', 鄰: '邻', 鄉: '乡',
  醫: '医', 採: '采', 釋: '释', 錢: '钱', 錯: '错', 錄: '录', 鎮: '镇',
  問: '问', 閒: '闲', 閑: '闲', 聞: '闻', 閩: '闽', 閱: '阅', 隊: '队',
  際: '际', 隻: '只', 雖: '虽', 雜: '杂', 雞: '鸡', 離: '离', 霧: '雾',
  順: '顺', 驅: '驱', 驗: '验', 鮮: '鲜', 鳳: '凤', 黃: '黄',
};

export function resolveDemoGlyph(ch: string): { glyph: string; simplified: boolean } {
  const mapped = TRAD_TO_SIMP_DEMO_MAP[ch];
  if (mapped && mapped !== ch) {
    return { glyph: mapped, simplified: true };
  }
  return { glyph: ch, simplified: false };
}

export interface StrokeCollection {
  id: string;
  label: string;
  subtitle: string;
  chars: string[];
}

export const STROKE_COLLECTIONS: StrokeCollection[] = [
  {
    id: 'basic',
    label: 'Базовые',
    subtitle: 'Для уверенного старта',
    chars: [
      '永', '一', '二', '三', '十', '人', '大', '天', '木', '水',
      '火', '土', '日', '月', '山', '川', '口', '目', '手', '心',
      '力', '女', '子', '文', '中', '上', '下', '小', '正', '工',
    ],
  },
  {
    id: 'lanting',
    label: 'Ланьтинсюй',
    subtitle: 'Ван Сичжи · IV век',
    chars: [
      '永', '和', '九', '年', '歲', '在', '癸', '丑', '暮', '春',
      '初', '會', '蘭', '亭', '修', '禊', '事', '群', '賢', '畢',
      '至', '少', '長', '咸', '集',
    ],
  },
  {
    id: 'redcliff',
    label: 'Красная скала',
    subtitle: 'Чжао Мэнфу · ода Су Ши',
    chars: [
      '赤', '壁', '賦', '清', '風', '徐', '來', '水', '波', '不',
      '興', '明', '月', '東', '山', '舉', '酒', '屬', '客',
    ],
  },
  {
    id: 'cheonjamun',
    label: 'Чхонджамун',
    subtitle: 'Хан Хо · Корея',
    chars: [
      '天', '地', '玄', '黃', '宇', '宙', '洪', '荒', '日', '月',
      '盈', '昃', '辰', '宿', '列', '張', '寒', '來', '暑', '往',
    ],
  },
  {
    id: 'nature',
    label: 'Природа',
    subtitle: 'Поэзия и сёдо',
    chars: [
      '花', '鳥', '風', '月', '夢', '空', '海', '雲', '雨', '雪',
      '松', '竹', '梅', '蘭', '菊', '泉', '石', '秋', '冬', '夏',
    ],
  },
  {
    id: 'virtues',
    label: 'Печати',
    subtitle: 'Качества и символы',
    chars: [
      '道', '德', '禮', '義', '信', '和', '敬', '清', '寂', '靜',
      '雅', '善', '美', '福', '壽', '樂', '學', '墨', '筆', '紙',
      '硯', '書', '法', '龍', '禪',
    ],
  },
];

/**
 * Извлекает уникальные иероглифы CJK из произвольной строки ввода
 * (например, «蘭亭序» → ['蘭', '亭', '序']).
 */
export function extractHanChars(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const ch of Array.from(raw.trim())) {
    if (/\s/.test(ch)) continue;
    const cp = ch.codePointAt(0) ?? 0;
    const isCjk =
      (cp >= 0x4e00 && cp <= 0x9fff) ||
      (cp >= 0x3400 && cp <= 0x4dbf) ||
      (cp >= 0xf900 && cp <= 0xfaff);
    if (isCjk && !seen.has(ch)) {
      seen.add(ch);
      out.push(ch);
    }
  }
  return out;
}
