// Полоска с темой и две строки всегда находятся за пределами интерфейса.
// Для светлых игровых экранов фон тёмный. Имена совпадают с обеими страницами сайта.
export const CAPTIONS = [
  { file: '01-exam.png', topic: 'Приём', caption: 'Болит живот.\nС чего начнёте?', lightFrame: false },
  { file: '02-question.png', topic: 'Летучка · беседа', caption: 'Какая версия\nвыйдет вперёд?', lightFrame: false },
  { file: '03-xray.png', topic: 'Летучка · снимок', caption: 'Оставить метку\nили перенести?', lightFrame: true },
  { file: '04-lab.png', topic: 'Летучка · очередь', caption: 'Четыре пробы\nи два срока', lightFrame: false },
  { file: '05-ecg.png', topic: 'Диагностика', caption: 'Что покажет\nлента ЭКГ?', lightFrame: true },
  { file: '06-repeat.png', topic: 'Случай дня', caption: 'Две попытки.\nЧто изменилось?', lightFrame: false },
  { file: '07-emergency.png', topic: 'Смена', caption: 'Скорая у дверей.\nКого принять?', lightFrame: false },
  { file: '08-build.png', topic: 'Своя больница', caption: 'Где открыть\nновый кабинет?', lightFrame: false },
] as const;

export type Frame = typeof CAPTIONS[number];
