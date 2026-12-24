# Звук и музыка «Анамнеза»

1.1.16 · 24 декабря 2026 · [Условия использования записей](../../docs/adr/0019-sounds-cc-by.md) · [Источники новой работы](../../docs/adr/0023-sound.md)

## Готовые файлы

Записи с пометкой Sound подготовлены для проекта по собственным описаниям в [OpenAI Sound](https://help.openai.com/en/articles/20001764-generating-sound-in-chatgpt-and-codex). Это инструментальная музыка и предметные звуки без образцов исполнения, заимствованных мелодий или сценариев речи. Пользователь получает права на результат в пределах применимых [условий использования](https://openai.com/policies/terms-of-use/). Сведение и монтаж для «Горницы» описаны в [скрипте](../../tools/audio/prepare.py). Названия в скобках указывают исходные дорожки из [реестра SHA-256](../../tools/audio/sources.json).

[Описание метки SynthID](https://help.openai.com/en/articles/8912793-provenance-signals-in-content-processed-by-openai-tools) относится к поддерживаемым исходным записям. У коротких фрагментов и сжатых файлов метка может не определяться. Старым записям и синтезу игры эта метка не приписывается.

| Файл | Содержание и обработка | Источник и основание |
|---|---|---|
| `music-menu.mp3` | «Свет в окнах» (menu), 121,550 с. Мягкое фортепиано, гитара и виолончель | Sound, условия сервиса |
| `music-shift.mp3` | «Тихий кабинет» (shift), 140 с. Разреженные фразы, поднята середина для динамика телефона | Sound, условия сервиса |
| `music-briefing.mp3` | «До обхода» (briefing), 84,825 с. Ритм щипковых струн и щёток | Sound, условия сервиса |
| `page.wav` | Бумажная карта скользит по столу (paper) | Sound, условия сервиса |
| `tap.wav` | Короткий щелчок ручки (paper) | Sound, условия сервиса |
| `stamp.wav` | Оттиск штампа на пачке бланков (paper) | Sound, условия сервиса |
| `ready.wav` | Двойной сигнал готового результата и бумага (ready, paper) | Sound, условия сервиса |
| `cuff.wav` | Пять разных сжатий резиновой груши и спуск воздуха (cuff) | Sound, условия сервиса |
| `tubes.wav` | Два касания стекла и штатива (tubes) | Sound, условия сервиса |
| `xray.wav` | Реле и мотор аппарата, усилено вращение между щелчками (xray) | Sound, условия сервиса |
| `arrived.wav` | Защёлка двери и шаг в коридоре (door) | Sound, условия сервиса |
| `ambient.wav` | Коридор (hall) в смеси с приглушённой дорожкой 1.1.15 из `tools/audio/clinic.ts`. В ней гул вентиляции из `tools/audio/gen.ts`; далёкие голоса — запись Ed Visoso «Av. Pradera 1101, Azteca, 37520 León de los Aldama, Gto., Mexico - Gente formada esperando su turno…» <https://archive.org/details/aporee_66705_77139>, отрезок 452–494 с — глуше, тише, стуки приглушены (с 0.6.6); звуки набора Kenney «RPG Audio» — `footstep00`–`footstep09`, `doorClose_1`–`doorClose_4`, `bookFlip1`–`bookFlip3`, `creak3` | Sound, условия сервиса, собственность проекта, CC BY 3.0 и CC0 |
| `urgent.wav` | синтезирован `tools/audio/gen.ts` | собственность проекта |
| `alarm.wav` | синтезирован `tools/audio/gen.ts` | собственность проекта |
| `monitor.wav` | синтезирован `tools/audio/gen.ts` (три тона пульсоксиметра) | собственность проекта |
| `phone.wav` | собран `tools/audio/clinic.ts` из записи Cloud16 Films «Automatic Electric (AE) Telephone Ringing» <https://archive.org/details/yellow-ae-80>, файл `Yellow_AE80.mp3`: звонок укорочен до секунды, три звонка через 5 с, глуше (с 0.6.6) | CC BY 4.0 |

## Наборы CC0

| Набор | Автор | Где | Лицензия |
|---|---|---|---|
| RPG Audio | Kenney (kenney.nl) | <https://kenney.nl/assets/rpg-audio> | CC0 1.0 — <https://creativecommons.org/publicdomain/zero/1.0/> |

## Записи под CC BY

| Запись | Автор | Где | Лицензия |
|--------|-------|-----|----------|
| «Av. Pradera 1101, Azteca, 37520 León de los Aldama, Gto., Mexico - Gente formada esperando su turno en el área para sacar cita con un doctor especialista que necesite ver en el hospital del ISSSTE.» — очередь записи к врачу в больнице, 660 с, 10.02.2025 | Ed Visoso | <https://archive.org/details/aporee_66705_77139> (radio aporee), файл MP3, MD5 `b6901699265aa5ce807e474443e1491d` | CC BY 3.0 — <https://creativecommons.org/licenses/by/3.0/>, на странице записи, сверено 17.10.2026 |
| «Automatic Electric (AE) Telephone Ringing» — звонок телефона Automatic Electric 80, 12 с | Cloud16 Films | <https://archive.org/details/yellow-ae-80>, файл `Yellow_AE80.mp3`, MD5 `f19040816a041e478a64f71f6f7e8140` | CC BY 4.0 — <https://creativecommons.org/licenses/by/4.0/>, на странице записи, сверено 17.10.2026 |

Обе — с названием, автором, ссылкой и тем, что изменено, — на экране «Лицензии» вместе с текстом лицензии; авторы — и в
«Об игре».

## Подготовка файлов

Для установки игры всё лежит в `assets/audio`. Приложение ничего не загружает. Старая музыка «Vaporware» и «Contemplation» осталась в истории 1.1.15. Эти записи не использовались как образцы.

Для повторения монтажа нужны исходные WAV 48 кГц, стерео. У разработчика каждый файл лежит в отдельной папке с тем же именем, например `menu/menu.wav`. Монтаж не зависит от новых запросов к сервису. Результаты сверять по [контрольным суммам](../../tools/audio/outputs.json). В чистой папке с FFmpeg 9.0.2 и Python 3.13 выполнить из корня проекта

```sh
python3 -m venv /tmp/anamnez-audio
/tmp/anamnez-audio/bin/python -m pip install numpy==2.5.5 scipy==1.18.1 soundfile==0.14.0 pyloudnorm==0.2.0
git show e49ed029b2c2f9d6bb97506e4c4872a3ca4958ae:assets/audio/ambient.wav > /tmp/anamnez-audio/old.wav
/tmp/anamnez-audio/bin/python tools/audio/prepare.py "$SOURCE" /tmp/anamnez-audio/old.wav /tmp/anamnez-audio/render
```

`SOURCE` указывает на каталог исходных дорожек. Скрипт проверяет совпадение оригиналов, записывает обработанные файлы в `render/audio` и несжатые музыкальные петли в `render/masters`. Для музыки используется MP3 128 кбит/с, два канала. Предметные звуки сохраняются как моно PCM16 22 050 Гц.

Для сохранённых сигналов служит `bun tools/audio/gen.ts`. Прежнюю основу коридора и телефон можно восстановить из записей выше. Для этого во временной папке поставить `@wasm-audio-decoders/ogg-vorbis@0.1.20` и `mpg123-decoder@1.0.3`, перевести образцы Kenney в WAV через `tools/audio/ogg2wav.mjs`, обе записи с archive.org через `tools/audio/mp32wav.mjs` с именами `visoso__issste-leon` и `cloud16__yellow-ae80`. Запустить `bun tools/audio/clinic.ts <папка WAV> <папка для старых записей>`. В сборке 1.1.16 используется сведённый фон из `prepare.py`.
