// «Случай дня» (spec 2026-09-campaign, часть 14): один пациент в сутки, любой из последних 30
// дней — когда угодно, без серии.
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export const daily = {
  title: 'Случай дня',
  backDays: 'К дням',
  backPatient: 'К карте',
  backHome: 'В меню',
  continueReplay: (first: string) => `Продолжить повтор · ${first}`,
  menuReplay: (grade: string) => `продолжить повтор · первая оценка ${grade}`,
  menuHint: 'один пациент в день, одинаковый у всех',
  menuToday: (grade: string) => `сегодня сыгран: ${grade}`,
  // с 0.6.16 (часть 92) — загадка по мере трудности случая
  intro: 'Один пациент на день для всех с той же базой. Обследования помогают сравнить версии, но даже верный диагноз может остаться под вопросом. Доступны последние 30 дней.',
  scoring: 'В списке остаётся первая оценка. Можно переиграть. Разбор доступен до выхода из итога.',
  recorded: 'Оценка дня хранится отдельно от смен. Посмотрите разбор до выхода.',
  history: 'Оценки «Случая дня»',
  historyHint: 'Первые попытки за последние 30 дней. Нажмите на дату, чтобы сыграть заново.',
  base: (n: number) => `База ${n}.`,
  // касание дня, чей случай ещё подбирается (часть 92): приём откроется сам
  picking: 'Подбираю случай…',
  today: 'Сегодня',
  yesterday: 'Вчера',
  date: (d: number, month: number) => `${d}\u00a0${MONTHS[month]}`,
  verdict: { correct: 'верно', partly: 'почти', wrong: 'неверно' } as Record<string, string>,
  played: (grade: string, verdict: string) => `Сыгран: ${grade} · ${verdict}`,
  playedBase: (grade: string, verdict: string, base: number) => `Сыгран: ${grade} · ${verdict} · база ${base}`,
  notPlayed: 'можно сыграть',
  // начатый и не законченный приём (0.6.3): вошли снова — с того же места
  started: 'начат — продолжить с того же места',
  firstTry: (grade: string, verdict: string) => `Засчитана первая попытка: ${grade}, ${verdict}.`,
  toList: 'К списку дней',
  attemptTitle: 'Ваш путь',
  compare: 'Две попытки',
  previous: 'Прошлая',
  now: 'Сейчас',
  attempt: (name: string, grade: string, verdict: string) => `${name} · ${grade} · ${verdict}`,
  resources: (minutes: number, price: string) => `${minutes}\u00a0мин · ${price}`,
  evidence: (mark: string, percent: number) => `Обоснованность ${mark} · ${percent}\u00a0%`,
  replay: 'Пройти этот день иначе',
  replayHint: 'Первый зачёт сохранится. Пока игра открыта, можно сравнить две последние попытки.',
  betterDiagnosis: 'Какой вопрос помог бы отличить верный диагноз от вашего?',
  stronger: 'Попробуйте обосновать диагноз лучше. Следите, после какого шага уверенность падает.',
  leaner: 'Получится ли сохранить обоснованность, потратив меньше времени или денег?',
  // в главном меню (вопрос 47, 0.6.5): листок календаря — число и месяц; сегодняшний начат — «начат»
  monthOf: (month: number) => MONTHS[month],
  menuStarted: 'сегодня начат — продолжить с того же места',
  menuLabel: (date: string, hint: string) => `Случай дня, ${date}: ${hint}`,
};
