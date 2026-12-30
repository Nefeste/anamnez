// Материалы магазина и сайта (store/, docs/12-publishing.md §2–§3, §8): длины текстов,
// ни чужих игр, ни брендов лекарств, ни обещаний медицинского приложения; оговорка на
// месте; иконка и снимки нужных размеров, иконка магазина без прозрачности.
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { db } from '../../src/content';
import { BUILD, PRIVACY_URL, SUPPORT_EMAIL, VERSION } from '../../src/info';
import { filmCount } from '../../src/state/film';
import { interviewCount } from '../../src/state/interview';
import { courseLength } from '../../src/state/lab';
import { findBrand } from '../content/brands';
import { CAPTIONS } from '../store/captions';

const STORE = join(import.meta.dir, '../../store');
const ASSETS = join(import.meta.dir, '../../assets');
const read = (f: string) => readFileSync(join(STORE, f), 'utf8');

/** Текст в рамке ``` сразу после заголовка «## …» — то, что вставляется в поле консоли. */
function field(md: string, heading: string): string {
  const at = md.indexOf(`## ${heading}\n`);
  expect(at).toBeGreaterThanOrEqual(0);
  const open = md.indexOf('```\n', at);
  const close = md.indexOf('\n```', open + 4);
  return md.slice(open + 4, close);
}

/** Размер и тип цвета PNG — из заголовка IHDR (тип 2 — RGB, 6 — RGBA). */
function png(file: string): { w: number; h: number; alpha: boolean } {
  const b = readFileSync(file);
  expect(b.subarray(1, 4).toString('latin1')).toBe('PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 6 || b[25] === 4 };
}

const TEXTS = ['listing.ru.md', 'forms.md', 'site/page.ru.md', 'site/page.en.md', 'site/press.ru.md'];

// чужие игры, сериалы и прошлые прототипы (12-publishing.md §2); бренды лекарств — findBrand (ADR 0012)
const FORBIDDEN = [
  /project hospital/i, /two point/i, /theme hospital/i, /prognosis/i, /\bAda\b/, /clinicsim/i,
  /доктор хаус/i, /интерны/i, /склифосовск/i, /земский доктор/i,
];
// обещания медицинского приложения (12-publishing.md §3)
const CLAIMS = [/научит ставить диагноз/i, /тренаж[её]р для врач/i, /провер\S* свои симптом/i, /справочник болезней/i, /поставит диагноз/i];
const DISCLAIMER = 'Игра. Не является медицинским изделием и не заменяет консультацию врача.';

describe('store: тексты', () => {
  const listing = read('listing.ru.md');
  const release = listing.match(/^Версия (\d+\.\d+\.\d+) · Android \`versionCode\` (\d+)/m);

  test('длины полей карточки: название ≤ 30, краткое ≤ 80, полное ≤ 4000, «Что нового» ≤ 500', () => {
    const title = field(listing, 'Название');
    expect(title).toBe(JSON.parse(read('../app.json')).expo.name);
    expect(title.length).toBeLessThanOrEqual(30);
    const short = field(listing, 'Краткое описание');
    expect(short.length).toBeGreaterThan(20);
    expect(short.length).toBeLessThanOrEqual(80);
    expect(field(listing, 'Полное описание').length).toBeLessThanOrEqual(4000);
    expect(field(listing, 'Что нового').length).toBeLessThanOrEqual(500);
  });

  test('одно «Что нового» для игрока в карточке и в заметках GitHub Releases', () => {
    expect(listing.match(/^## Что нового$/gm)).toHaveLength(1);
    const news = field(listing, 'Что нового');
    expect(news.trim()).toBe(news);
    expect(news.length).toBeGreaterThan(0);
    expect(news.replaceAll('\n', '\r\n').length).toBeLessThanOrEqual(500);
    // Между публикациями у тестовых версий свои заметки, а карточка ещё от предыдущего выпуска.
    expect(release).not.toBeNull();
    if (release![1] === VERSION) expect(Number(release![2])).toBe(BUILD);
    const readme = read('../README.md');
    const start = readme.indexOf(`### ${release![1]} — `);
    expect(start).toBeGreaterThanOrEqual(0);
    // Как в android.yml, следующий заголовок завершает заметки выпуска.
    const section = readme.slice(start).split(/\n##/, 1)[0];
    expect(section).toContain(news);
  });

  test('инструкция и анкета указывают тот же выпуск, код и пакет, что и карточка', () => {
    const [, version, code] = listing.match(/^Версия (\d+\.\d+\.\d+) · Android `versionCode` (\d+)/m)!;
    const pkg = JSON.parse(read('../app.json')).expo.android.package;
    for (const file of ['README.md', 'forms.md']) {
      const doc = read(file);
      expect(doc.match(/\b\d+\.\d+\.\d+\b/)?.[0]).toBe(version);
      expect(doc.match(/`versionCode` (\d+)/)?.[1]).toBe(code);
      // Неверное поле «Пакет» не должно маскироваться правильным именем в разделе оплаты.
      expect(doc.match(/Пакет(?:\*\*)? `([^`]+)`/)?.[1]).toBe(pkg);
    }
    for (const file of ['listing.ru.md', 'README.md', 'forms.md']) {
      const ids = [...read(file).matchAll(/`(games\.[\w.]+)`/g)].map(m => m[1]);
      expect([...new Set(ids)]).toEqual([pkg]);
    }
  });

  test('количество бесед, снимков и задач в выпуске соответствует «Летучке»', () => {
    // Между релизами страница и карточка могут описывать более раннюю версию.
    if (release?.[1] !== VERSION) return;
    const ru = parse(read('site/page.ru.md').split('---\n')[1]).card.points.join(' ');
    const en = parse(read('site/page.en.md').split('---\n')[1]).card.points.join(' ');
    const texts = [field(listing, 'Что нового'), ru, en];
    // Не требуем чисел в каждом анонсе. Проверяем те, которые решили показать.
    const labels = [
      [/(\d+)\s+(?:бесед|conversations)/g, interviewCount],
      [/(\d+)\s+(?:снимков|X-rays)/g, filmCount],
      [/(\d+)\s+(?:задач с пробами|lab puzzles)/g, courseLength],
    ] as const;
    for (const [re, n] of labels) {
      for (const s of texts) for (const match of s.matchAll(re)) expect(Number(match[1])).toBe(n);
    }
  });

  // FAQ карточки (просьба владельца 01.11.2026): десять вопросов, вопрос ≤ 120, ответ ≤ 500; те же — на сайте
  test('вопросы и ответы: десять, вопрос ≤ 120, ответ ≤ 500; те же вопросы — в разделе «Вопросы» сайта', () => {
    const start = listing.indexOf('## Вопросы и ответы');
    const section = listing.slice(start, listing.indexOf('\n## ', start + 1));
    const faq = [...section.matchAll(/^### (.+)\n\n```\n([\s\S]*?)\n```/gm)].map(m => ({ q: m[1], a: m[2] }));
    expect(faq.length).toBe(10);
    for (const { q, a } of faq) expect({ q, long: q.length > 120 || a.length > 500 || a.length < 20 }).toEqual({ q, long: false });
    const site = read('site/page.ru.md');
    const questions = site.slice(site.indexOf('## Вопросы\n'), site.indexOf('## Что дальше\n'));
    const norm = (s: string) => s.trim().replace(/\s+/g, ' ');
    const asked = questions.split(/^### /m).slice(1).map(part => {
      const [q, ...lines] = part.split('\n');
      return { q, a: norm(lines.join(' ')) };
    });
    expect(new Set(faq.map(x => x.q)).size).toBe(faq.length);
    expect(asked).toEqual(faq.map(({ q, a }) => ({ q, a: norm(a) })));
  });

  test('оговорка — в полном описании и на странице сайта', () => {
    expect(field(listing, 'Полное описание').trimEnd().endsWith(DISCLAIMER)).toBe(true);
    expect(read('site/page.ru.md')).toContain(DISCLAIMER);
    expect(read('site/press.ru.md')).toContain(DISCLAIMER);
  });

  test('ни чужих игр и брендов, ни обещаний медицинского приложения', () => {
    for (const f of TEXTS) {
      const text = read(f);
      for (const re of [...FORBIDDEN, ...CLAIMS]) expect({ file: f, found: re.test(text) ? re.source : null }).toEqual({ file: f, found: null });
      expect({ file: f, brand: findBrand(text) }).toEqual({ file: f, brand: null });
    }
  });

  test('почта поддержки — везде та же, что в игре; в карточке и политике нет заглушек «⟨…⟩»', () => {
    for (const f of TEXTS) expect({ file: f, has: read(f).includes(SUPPORT_EMAIL) }).toEqual({ file: f, has: true });
    expect(listing).toContain(PRIVACY_URL);
    // карточка уходит в магазин как есть (политика — раздел «Анамнез» на сайте студии); на страницах
    // сайта ждёт ссылка на карточку RuStore — её вписывают, когда карточка появится
    for (const f of ['listing.ru.md']) {
      expect({ file: f, placeholder: read(f).match(/⟨[^⟩]*⟩/)?.[0] ?? null }).toEqual({ file: f, placeholder: null });
    }
  });

  // считают то, с чем приходят (presenting): хроническое без обострения — фон, не болезнь приёма
  test('числа болезней и травм — те же, что в базе (12-publishing.md §7а)', () => {
    const come = Object.values(db.conditions).filter(c => c.presenting);
    const ill = come.filter(c => c.kind === 'disease' || c.kind === 'syndrome');
    const diseases = ill.length;
    // всё в базе — болезни, травмы, отравления и фоновые хронические: «128 болезней, травм и отравлений»
    const all = Object.keys(db.conditions).length;
    const injuries = come.filter(c => c.kind === 'injury').length;
    // в поликлинике — терапия без тех, с кем приходят только со скорой (часть 43а: расслоение аорты)
    const therapy = ill.filter(c => c.department === 'dept.therapy' && c.arrival !== 'ambulance').length;
    const surgery = ill.filter(c => c.department === 'dept.surgery').length;
    const ru = { ill: /(\d+)\s+болезн/g, injury: /(\d+)\s+травм/g, surgery: /(\d+)\s+хирургическ/g };
    const en = { ill: /(\d+)\s+conditions?\b/g, injury: /(\d+)\s+injur/g, surgery: /(\d+)\s+more surgical/g };
    // «больше N …» — нижняя граница (с 20.10.2026): карточку вставляют в консоль RuStore руками, база растёт с каждым
    // релизом, а «больше 110» остаётся правдой. Граница — не больше того, что в базе; сначала узкие обороты.
    const atLeast: [RegExp, number][] = [
      [/(?:больше|более)\s+(\d+)\s+болезней,\s+травм и отравлений/gi, all],
      [/(?:больше|более)\s+(\d+)\s+болезней и травм/gi, diseases + injuries],
      [/(?:больше|более)\s+(\d+)\s+болезн/gi, diseases],
      [/(?:больше|более)\s+(\d+)\s+травм/gi, injuries],
      [/(?:over|more than)\s+(\d+)\s+illnesses,\s+injuries and poisonings/gi, all],
      [/(?:over|more than)\s+(\d+)\s+(?:illnesses|conditions) and injuries/gi, diseases + injuries],
    ];
    const nums = (text: string, re: RegExp) => [...text.matchAll(re)].map(m => Number(m[1]));
    const files = [['listing.ru.md', ru], ['site/page.ru.md', ru], ['site/press.ru.md', ru], ['site/page.en.md', en]] as const;
    for (const [file, re] of files) {
      let text = read(file);
      const bounds: string[] = [];
      let bounded = false;
      for (const [pattern, max] of atLeast) {
        for (const m of text.matchAll(pattern)) {
          bounded = true;
          const n = Number(m[1]);
          if (n < 10 || n > max) bounds.push(`${m[0]} — в базе ${max}`);
        }
        text = text.replace(pattern, '');
      }
      const ills = nums(text, re.ill), hurt = nums(text, re.injury);
      // всего — хоть раз точно или границей; другое число болезней — только терапия (поликлиника без приёмного)
      expect({
        file,
        total: bounded || (ills.includes(diseases) && hurt.includes(injuries)),
        bounds,
        ill: ills.filter(n => n !== diseases && n !== therapy && n !== all),
        injury: hurt.filter(n => n !== injuries),
        surgery: nums(text, re.surgery).filter(n => n !== surgery),
      }).toEqual({ file, total: true, bounds: [], ill: [], injury: [], surgery: [] });
    }
  });

  test('подписи снимков в карточке — те же, что на картинках', () => {
    const gallery = listing.split('## Снимки экрана\n')[1].split('\n## ')[0];
    const lines = gallery.split('\n').filter(line => /^\d+\. /.test(line));
    expect(lines).toEqual(CAPTIONS.map(({ file, caption }, i) =>
      `${i + 1}. \`${file}\` — «${caption.replace('\n', ' ')}»`));
    for (const lang of ['ru', 'en']) {
      const page = parse(read(`site/page.${lang}.md`).split('---\n')[1]);
      expect(page.shots.map((s: { file: string }) => s.file)).toEqual(CAPTIONS.map(s => 'screenshots/phone/' + s.file));
    }
  });
});

describe('store: картинки', () => {
  test('иконка магазина — 512 × 512 без прозрачности', () => {
    expect(png(join(STORE, 'icon/icon-512.png'))).toEqual({ w: 512, h: 512, alpha: false });
  });

  test('снимки экрана — все по списку, 1080 × 1920, от 4 до 8', () => {
    const files = readdirSync(join(STORE, 'screenshots/phone')).filter(f => f.endsWith('.png')).sort();
    expect(files).toEqual(CAPTIONS.map(c => c.file));
    expect(files.length).toBeGreaterThanOrEqual(4);
    expect(files.length).toBeLessThanOrEqual(8);
    for (const f of files) {
      const path = join(STORE, 'screenshots/phone', f);
      expect(png(path)).toMatchObject({ w: 1080, h: 1920 });
      expect(readFileSync(path).byteLength).toBeLessThanOrEqual(3_000_000);
    }
  });

  test('графика: 1024 × 500 и обложка 1920 × 1080', () => {
    expect(png(join(STORE, 'graphics/feature-1024x500.png'))).toMatchObject({ w: 1024, h: 500 });
    expect(png(join(STORE, 'graphics/cover-1920x1080.png'))).toMatchObject({ w: 1920, h: 1080 });
    expect(png(join(STORE, 'graphics/cover-site-1920x640.png'))).toMatchObject({ w: 1920, h: 640 });
  });

  test('иконки приложения: 1024 без прозрачности; слои адаптивной — знак прозрачный', () => {
    expect(png(join(ASSETS, 'icon.png'))).toEqual({ w: 1024, h: 1024, alpha: false });
    expect(png(join(ASSETS, 'adaptive-icon.png'))).toEqual({ w: 1024, h: 1024, alpha: true });
    expect(png(join(ASSETS, 'adaptive-icon-monochrome.png'))).toEqual({ w: 1024, h: 1024, alpha: true });
    expect(png(join(ASSETS, 'adaptive-icon-background.png'))).toEqual({ w: 1024, h: 1024, alpha: false });
    const app = JSON.parse(readFileSync(join(import.meta.dir, '../../app.json'), 'utf8')).expo;
    expect(app.icon).toBe('./assets/icon.png');
    expect(app.android.adaptiveIcon.foregroundImage).toBe('./assets/adaptive-icon.png');
    expect(app.android.adaptiveIcon.monochromeImage).toBe('./assets/adaptive-icon-monochrome.png');
  });
});
