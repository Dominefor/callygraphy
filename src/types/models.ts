export type Tradition = 'china' | 'japan' | 'korea';
export type ThemeMode = 'light' | 'dark' | 'system';
export type SealShape = 'square' | 'circle' | 'oval';
export type SealStyle = 'zhuwen' | 'baiwen';
export type MainTab = 'journal' | 'studio' | 'reference' | 'settings';
export type StudioSubTab = 'collage' | 'animation' | 'compare';
export type AspectFormat = '1:1' | '4:5' | '9:16' | '16:9';
export type AnimationTransitionStyle =
  | 'cut'
  | 'inkFade'
  | 'scroll'
  | 'verticalRoll'
  | 'pageFlip'
  | 'cardFlip'
  | 'brushWipe';

export type SealPasteColor = '#A82424' | '#FF4D4D' | '#852B25';
export type SealBorderStyle = 'thin' | 'double' | 'bold';
export type SealLayout = 'vertical' | 'horizontal';

export interface SealProfile {
  text: string;
  shape: SealShape;
  style: SealStyle;
  enabledByDefault: boolean;
  color?: SealPasteColor;
  borderStyle?: SealBorderStyle;
  layout?: SealLayout;
  textured?: boolean;
}

export interface Point2D {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export interface CropRect {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
}

export interface PhotoEditState {
  rotate: 0 | 90 | 180 | 270;
  tiltDeg?: number; // -15 .. +15 fine leveling angle
  crop?: CropRect;
  perspective?: [Point2D, Point2D, Point2D, Point2D]; // TL, TR, BR, BL
  cleanInk: boolean;
  autoPaper?: boolean; // gentle background neutralization keeping ink & red seal hue
  contrast: number; // 0.6 .. 1.8 (default 1.0)
  brightness: number; // 0.6 .. 1.5 (default 1.0)
}

export interface PhotoItem {
  id: string;
  mediaId: string;
  addedAt: number;
  caption?: string;
  editState?: Partial<PhotoEditState>;
}

export type PhotoQualityPreset = 'economy' | 'sharp' | 'max';

export interface MediaRecord {
  id: string;
  /** Primary ArrayBuffer storage (WebKit Bug #188438 safe — never store Blob/File in IDB) */
  thumbBuffer?: ArrayBuffer;
  fullBuffer?: ArrayBuffer;
  originalFullBuffer?: ArrayBuffer;
  /** Legacy Blob fields kept optional strictly for backwards-compatible reading & migration */
  thumbBlob?: Blob;
  fullBlob?: Blob;
  originalFullBlob?: Blob;
  meta: {
    width: number;
    height: number;
    originalExifDate?: string; // YYYY-MM-DD
    dateUncertain?: boolean;
    editState: PhotoEditState;
    mimeType: string;
    rev?: number;
    geometryBaked?: boolean;
    sourceSignature?: string;
  };
}

export interface EntryMaterials {
  paper?: string;
  brush?: string;
  ink?: string;
}

export interface JournalEntry {
  id: string;
  date: string; // YYYY-MM-DD
  dateUncertain?: boolean;
  createdAt: number;
  updatedAt: number;
  tradition: Tradition | null;
  masterIds: string[];
  styleId: string;
  monument: string;
  note: string;
  materials: EntryMaterials;
  favorite: boolean;
  needsReview: boolean;
  coverPhotoId: string;
  photos: PhotoItem[];
  referencePhotoId?: string; // mediaId of optional reference sheet
  isDemo?: boolean;
}

export interface ImportLogSample {
  name: string;
  type: string;
  size: number;
}

export interface ImportLogError {
  fileName: string;
  message: string;
}

export interface ImportLogEntry {
  id: string;
  createdAt: number;
  kind: 'single' | 'bulk' | 'extra' | 'reference';
  totalSelected: number;
  savedEntries: number;
  savedPhotos: number;
  failedCount: number;
  cancelled?: boolean;
  samples: ImportLogSample[];
  errors: ImportLogError[];
}

export interface MasterPrinciple {
  kind: 'quote' | 'principle' | 'tradition';
  text: string;
  originalText?: string;
  source: string;
  note?: string;
}

export interface MasterCompareItem {
  otherMasterId: string;
  axis: string;
  thisMaster: string;
  otherMaster: string;
}

export interface MasterWorkInfo {
  id: string;
  title: string;
  nativeTitle: string;
  year: string;
  styleId: string;
  description: string;
  history?: string;
  authenticity?: string;
  watchFor?: string[];
  excerpt?: {
    text: string;
    translation: string;
  };
  strokeChars?: string[];
  museum: string;
  assetId: string;
}

export interface MasterProfile {
  id: string;
  name: string;
  nativeName: string;
  lang: 'zh-Hant' | 'ja' | 'ko';
  tradition: Tradition;
  era: string;
  yearsNote?: string;
  summary: string;
  biography?: string[];
  milestones?: Array<{ label: string; text: string }>;
  features: string[];
  differences?: Array<{ label: string; detail: string }>;
  commonMistakes?: string[];
  whatItDevelops?: string[];
  comparisons?: MasterCompareItem[];
  principles?: MasterPrinciple[];
  keyWorks: string[];
  works?: MasterWorkInfo[];
  recommendedStyles: string[];
  isCustom?: boolean;
  referencePhotoId?: string;
  /** When false, hidden from quick-pick chips in AddEntrySheet (still shown in Reference & filters). Defaults to true. */
  showInQuickPick?: boolean;
  /** True when user picked "Не указана" tradition for a custom master. */
  traditionUnspecified?: boolean;
}

export interface StyleProfile {
  id: string;
  name: string;
  nativeName: string;
  lang: 'zh-Hant' | 'ja' | 'ko';
  tradition: Tradition;
  era: string;
  difficulty?: 'Базовый' | 'Средний' | 'Свободный';
  summary: string;
  strokeCharacter: string;
  origin?: string;
  recognizeIn3s?: string[];
  toolsNote?: string;
  commonMistakes?: string[];
  starterWorks?: string[];
  svgPathKey: string;
  sampleChar: string;
}

export interface TempFrameRecord {
  id: string;
  order: number;
  createdAt: number;
  /** Strictly ArrayBuffer storage (WebKit Bug #188438 safe — never Blob/File) */
  fullBuffer: ArrayBuffer;
  thumbBuffer: ArrayBuffer;
  mimeType: string;
  width: number;
  height: number;
  rotate: 0 | 90 | 180 | 270;
  toneMode: 'original' | 'autoPaper' | 'cleanInk';
}

export interface LessonNote {
  id: string;
  /** LOCAL YYYY-MM-DD (via getLocalDateKey, never toISOString!) */
  date: string;
  createdAt: number;
  updatedAt: number;
  text: string;
  tags: string[];
  /** Optional manual links to entries on other dates */
  linkedEntryIds?: string[];
}

export interface AppSettings {
  theme: ThemeMode;
  defaultTraditions: Tradition[];
  seal: SealProfile;
  onboardingDone: boolean;
  lastBackupAt?: number;
  entriesCountAtLastBackup?: number;
  backupReminderDismissedAt?: number;
  photoQuality?: PhotoQualityPreset;
  customMonuments: string[];
  customMaterials: {
    paper: string[];
    brush: string[];
    ink: string[];
  };
  sampleEntriesLoaded?: boolean;
  readerFontSize?: 14 | 16 | 18;
  bookmarks?: {
    masters: string[];
    works: string[];
    styles: string[];
  };
  kindNotesMode?: 'all' | 'afterUploadOnly' | 'off';
  kindNotesFavorites?: string[];
  kindNotesBags?: Record<string, string[]>;
  showSealsInJournal?: boolean;
}

export interface StudioCompareTarget {
  entryId: string;
  photoId?: string;
}

export interface StudioPrefill {
  tab: StudioSubTab;
  tradition?: Tradition | 'all';
  masterIds?: string[];
  styleId?: string;
  entryIds?: string[];
  comparePair?: [string, string]; // [entryIdA, entryIdB]
  compareTargets?: [StudioCompareTarget, StudioCompareTarget];
  compareSource?: 'twoEntries' | 'workVsRef';
}

export interface AddEntryPrefill {
  tradition: Tradition | null;
  masterId?: string;
  styleId?: string;
  monument?: string;
  referenceAssetPath?: string;
  referenceWorkTitle?: string;
}

export interface PeekTarget {
  type: 'master' | 'style';
  id: string;
}
