// Порядок галереи RuStore и сайта. Переносы строк задают композицию заголовка.
// lightFrame — светлый фон вокруг экрана в тёмной теме игры.
export const CAPTIONS = [
  { file: '01-exam.png', topic: 'Приём', caption: 'С чего начнёте\nосмотр?', lightFrame: false },
  { file: '02-question.png', topic: 'Летучка', caption: 'О чём спросить\nпациента?', lightFrame: false },
  { file: '03-xray.png', topic: 'Летучка', caption: 'Найдите перелом\nна снимке', lightFrame: true },
  { file: '04-lab.png', topic: 'Летучка', caption: 'Три пробы.\nУспеете за 17 минут?', lightFrame: false },
  { file: '05-ecg.png', topic: 'Диагностика', caption: 'Рассмотрите\nленту ЭКГ', lightFrame: true },
  { file: '06-repeat.png', topic: 'Случай дня', caption: 'Сравните две\nпопытки', lightFrame: false },
  { file: '07-emergency.png', topic: 'Смена', caption: 'Кого принять\nпервым?', lightFrame: false },
  { file: '08-build.png', topic: 'Своя больница', caption: 'Откройте ещё\nодин кабинет', lightFrame: false },
] as const;

export type Frame = typeof CAPTIONS[number];
