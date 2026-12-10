/**
 * Synthetic content for the corpus. Everything here was written for AnyPDF's benchmark and is
 * invented: no real people, organisations, addresses, account numbers or health information.
 * Names are obviously fake ("Sample Person A"), e-mail domains are reserved (example.org,
 * RFC 2606) and phone numbers use the fictional 555-01xx range.
 */
import type { Rng } from './util.ts';

const SUBJECTS = [
  'The archive team',
  'The sample committee',
  'Our test department',
  'The quarterly review',
  'The paper inventory',
  'A synthetic survey',
  'The fictional warehouse',
  'The demonstration project',
  'The imaginary library',
  'The benchmark office',
];
const VERBS = [
  'recorded',
  'reviewed',
  'estimated',
  'measured',
  'reported',
  'compared',
  'summarised',
  'classified',
  'scheduled',
  'confirmed',
];
const OBJECTS = [
  'the number of printed pages',
  'the average delivery time',
  'the share of scanned documents',
  'the volume of stored folders',
  'the cost of recycled paper',
  'the size of the reading room',
  'the count of bound volumes',
  'the length of the review cycle',
  'the weight of the shipping boxes',
  'the rate of misfiled reports',
];
const TAILS = [
  'for the third quarter',
  'across all regional sites',
  'compared with the previous year',
  'before the end of the month',
  'in every test building',
  'during the pilot phase',
  'after the shelves were moved',
  'with no change in staffing',
  'using the revised checklist',
  'within the planned budget',
];
const CONNECT = [
  'However,',
  'In addition,',
  'As a result,',
  'Meanwhile,',
  'Overall,',
  'In practice,',
];

/** One invented English sentence. */
export function sentence(rng: Rng): string {
  const lead = rng.next() < 0.25 ? rng.pick(CONNECT) + ' ' : '';
  let subj = rng.pick(SUBJECTS);
  if (lead) subj = subj.charAt(0).toLowerCase() + subj.slice(1);
  const num = rng.next() < 0.4 ? ` of ${String(rng.int(2, 980))} units` : '';
  return `${lead}${subj} ${rng.pick(VERBS)} ${rng.pick(OBJECTS)}${num} ${rng.pick(TAILS)}.`;
}

export function paragraph(rng: Rng, sentences = rng.int(3, 6)): string {
  return Array.from({ length: sentences }, () => sentence(rng)).join(' ');
}

export function paragraphs(rng: Rng, count: number): string[] {
  return Array.from({ length: count }, () => paragraph(rng));
}

export function heading(rng: Rng): string {
  return rng.pick([
    'Summary of findings',
    'Scope and method',
    'Results by site',
    'Open questions',
    'Background',
    'Recommendations',
    'Appendix notes',
    'Timeline',
  ]);
}

/**
 * Short invented passages per language (written for this corpus; neutral topic: paper archives
 * and office routines). Keys are BCP 47 tags. Arabic and Hebrew contain no digits or Latin, so a
 * single right-to-left run is correct; mixed direction is covered by the bidi file.
 */
export const PASSAGES: Record<string, string[]> = {
  en: [
    'The archive keeps every report in a grey box on the second shelf.',
    'Each morning the team checks the scanner and cleans the glass.',
    'Old folders are sorted by year and then by the colour of the label.',
    'A short note explains how to request a copy of any document.',
    'The reading room opens at nine and closes after the last visitor leaves.',
    'New pages are numbered before they are added to the binder.',
  ],
  es: [
    'El archivo guarda cada informe en una caja gris del segundo estante.',
    'Cada mañana el equipo revisa el escáner y limpia el cristal.',
    'Las carpetas antiguas se ordenan por año y después por el color de la etiqueta.',
    'Una nota breve explica cómo pedir una copia de cualquier documento.',
    'La sala de lectura abre a las nueve y cierra cuando sale el último visitante.',
    'Las páginas nuevas se numeran antes de añadirlas a la carpeta.',
  ],
  fr: [
    "L'archive conserve chaque rapport dans une boîte grise sur la deuxième étagère.",
    "Chaque matin, l'équipe vérifie le scanner et nettoie la vitre.",
    "Les anciens dossiers sont classés par année, puis par la couleur de l'étiquette.",
    "Une courte note explique comment demander la copie d'un document.",
    'La salle de lecture ouvre à neuf heures et ferme après le départ du dernier visiteur.',
    'Les nouvelles pages sont numérotées avant d’être ajoutées au classeur.',
  ],
  de: [
    'Das Archiv bewahrt jeden Bericht in einer grauen Kiste im zweiten Regal auf.',
    'Jeden Morgen prüft das Team den Scanner und reinigt die Glasplatte.',
    'Alte Ordner werden nach Jahr und danach nach der Farbe des Etiketts sortiert.',
    'Eine kurze Notiz erklärt, wie man eine Kopie eines Dokuments anfordert.',
    'Der Lesesaal öffnet um neun Uhr und schließt, wenn der letzte Besucher gegangen ist.',
    'Neue Seiten werden nummeriert, bevor sie in den Ordner kommen. Größe, Maße, Übersicht.',
  ],
  'pt-BR': [
    'O arquivo guarda cada relatório em uma caixa cinza na segunda prateleira.',
    'Toda manhã a equipe verifica o scanner e limpa o vidro.',
    'As pastas antigas são organizadas por ano e depois pela cor da etiqueta.',
    'Uma nota curta explica como pedir a cópia de qualquer documento.',
    'A sala de leitura abre às nove e fecha depois que o último visitante sai.',
    'As páginas novas são numeradas antes de entrarem na pasta.',
  ],
  ar: [
    'يحفظ الأرشيف كل تقرير في صندوق رمادي على الرف الثاني.',
    'في كل صباح يفحص الفريق الماسح الضوئي وينظف الزجاج.',
    'ترتب الملفات القديمة حسب السنة ثم حسب لون الملصق.',
    'توضح ملاحظة قصيرة كيفية طلب نسخة من أي مستند.',
    'تفتح قاعة القراءة في الصباح وتغلق بعد مغادرة آخر زائر.',
    'ترقم الصفحات الجديدة قبل إضافتها إلى الملف.',
  ],
  hi: [
    'संग्रह हर रिपोर्ट को दूसरी शेल्फ़ पर रखे एक धूसर डिब्बे में रखता है।',
    'हर सुबह टीम स्कैनर की जाँच करती है और काँच साफ़ करती है।',
    'पुरानी फ़ाइलें पहले वर्ष के अनुसार और फिर लेबल के रंग के अनुसार रखी जाती हैं।',
    'एक छोटी टिप्पणी बताती है कि किसी भी दस्तावेज़ की प्रति कैसे माँगी जाए।',
    'पठन कक्ष सुबह नौ बजे खुलता है और अंतिम आगंतुक के जाने के बाद बंद होता है।',
    'नए पृष्ठों को फ़ाइल में जोड़ने से पहले क्रमांकित किया जाता है।',
  ],
  'zh-Hans': [
    '档案室把每一份报告放在第二层架子上的灰色盒子里。',
    '每天早上，团队都会检查扫描仪并擦干净玻璃。',
    '旧文件夹先按年份排列，再按标签的颜色排列。',
    '一张简短的说明介绍了如何申请任何文件的副本。',
    '阅览室九点开门，最后一位访客离开后关门。',
    '新的页面在加入文件夹之前都会先编号。',
  ],
  ja: [
    '書庫では、すべての報告書を二段目の棚にある灰色の箱に保管しています。',
    '毎朝、チームはスキャナーを点検し、ガラス面を掃除します。',
    '古いフォルダーは年ごとに分け、さらにラベルの色で並べます。',
    '短いメモに、文書のコピーを申し込む方法が書かれています。',
    '閲覧室は九時に開き、最後の来訪者が帰った後に閉まります。',
    '新しいページは、バインダーに綴じる前に番号を付けます。',
  ],
  he: [
    'הארכיון שומר כל דוח בקופסה אפורה על המדף השני.',
    'בכל בוקר הצוות בודק את הסורק ומנקה את הזכוכית.',
    'תיקים ישנים ממוינים לפי שנה ואחר כך לפי צבע התווית.',
    'הערה קצרה מסבירה איך לבקש עותק של כל מסמך.',
    'חדר הקריאה נפתח בבוקר ונסגר אחרי שהמבקר האחרון יוצא.',
    'עמודים חדשים ממוספרים לפני שהם נוספים לקלסר.',
  ],
  ko: [
    '보관실은 모든 보고서를 두 번째 선반의 회색 상자에 보관합니다.',
    '매일 아침 팀은 스캐너를 점검하고 유리를 닦습니다.',
    '오래된 폴더는 연도별로 정리한 다음 라벨 색깔별로 정리합니다.',
    '짧은 안내문에 문서 사본을 요청하는 방법이 적혀 있습니다.',
    '열람실은 아홉 시에 열고 마지막 방문객이 떠나면 닫습니다.',
    '새 페이지는 바인더에 넣기 전에 번호를 매깁니다.',
  ],
  ru: [
    'Архив хранит каждый отчёт в серой коробке на второй полке.',
    'Каждое утро команда проверяет сканер и протирает стекло.',
    'Старые папки сортируют по году, а затем по цвету ярлыка.',
    'Короткая записка объясняет, как запросить копию любого документа.',
    'Читальный зал открывается в девять и закрывается после ухода последнего посетителя.',
    'Новые страницы нумеруют перед тем, как добавить их в папку.',
  ],
};

export const LANG_INFO: Record<
  string,
  {
    font: 'sans' | 'arabic' | 'hebrew' | 'devanagari' | 'sc' | 'jp' | 'kr';
    rtl: boolean;
    cjk: boolean;
    script: string;
    name: string;
  }
> = {
  en: { font: 'sans', rtl: false, cjk: false, script: 'Latn', name: 'English' },
  es: { font: 'sans', rtl: false, cjk: false, script: 'Latn', name: 'Spanish' },
  fr: { font: 'sans', rtl: false, cjk: false, script: 'Latn', name: 'French' },
  de: { font: 'sans', rtl: false, cjk: false, script: 'Latn', name: 'German' },
  'pt-BR': { font: 'sans', rtl: false, cjk: false, script: 'Latn', name: 'Portuguese (Brazil)' },
  ar: { font: 'arabic', rtl: true, cjk: false, script: 'Arab', name: 'Arabic' },
  hi: { font: 'devanagari', rtl: false, cjk: false, script: 'Deva', name: 'Hindi' },
  'zh-Hans': { font: 'sc', rtl: false, cjk: true, script: 'Hans', name: 'Chinese (Simplified)' },
  ja: { font: 'jp', rtl: false, cjk: true, script: 'Jpan', name: 'Japanese' },
  he: { font: 'hebrew', rtl: true, cjk: false, script: 'Hebr', name: 'Hebrew' },
  ko: { font: 'kr', rtl: false, cjk: false, script: 'Kore', name: 'Korean' },
  ru: { font: 'sans', rtl: false, cjk: false, script: 'Cyrl', name: 'Russian' },
};

/** The 9 v1.0 launch locales (memory.md, D-05) and the v1.1 additions covered here. */
export const V1_LOCALES = ['en', 'es', 'fr', 'de', 'pt-BR', 'ar', 'hi', 'zh-Hans', 'ja'];
export const V11_LOCALES = ['he', 'ko', 'ru'];

/** Paragraphs for a language, shuffled deterministically and grouped. */
export function langParagraphs(lang: string, rng: Rng, count: number, perPara = 3): string[] {
  const src = PASSAGES[lang];
  if (!src) throw new Error(`no passages for ${lang}`);
  const sep = LANG_INFO[lang]?.cjk ? '' : ' ';
  return Array.from({ length: count }, () =>
    Array.from({ length: perPara }, () => rng.pick(src)).join(sep),
  );
}

/** Fake but well-formed table data for the table and office sets. */
export function tableData(rng: Rng, rows: number, cols: number): string[][] {
  const head = ['Item', 'Site', 'Quarter', 'Pages', 'Boxes', 'Share', 'Status', 'Code'].slice(
    0,
    cols,
  );
  const items = ['Folders', 'Binders', 'Labels', 'Envelopes', 'Toner', 'Paper', 'Clips', 'Boxes'];
  const sites = ['North', 'South', 'East', 'West', 'Central'];
  const status = ['Open', 'Closed', 'Pending', 'Done'];
  const out = [head];
  for (let r = 0; r < rows; r++) {
    const row: string[] = [];
    for (let c = 0; c < cols; c++) {
      const h = head[c];
      row.push(
        h === 'Item'
          ? rng.pick(items)
          : h === 'Site'
            ? rng.pick(sites)
            : h === 'Quarter'
              ? `Q${String(rng.int(1, 4))}`
              : h === 'Pages'
                ? String(rng.int(10, 9999))
                : h === 'Boxes'
                  ? String(rng.int(1, 120))
                  : h === 'Share'
                    ? `${(rng.next() * 100).toFixed(1)}%`
                    : h === 'Status'
                      ? rng.pick(status)
                      : `X-${String(rng.int(100, 999))}`,
      );
    }
    out.push(row);
  }
  return out;
}

/** Obviously fake contact details for forms (RFC 2606 domain, fictional 555-01xx numbers). */
export const FAKE_PERSON = {
  name: 'Sample Person A',
  email: 'sample.person@example.org',
  phone: '555-0100',
  address: '1 Example Street, Testville',
  org: 'Example Paper Co. (fictional)',
};
