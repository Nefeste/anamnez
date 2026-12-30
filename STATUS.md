# Состояние «Анамнеза»

**Версия:** 1.1.19, Android `versionCode` 160, база 88. [Изменения для игроков](README.md#версии).
**В RuStore на 26.12.2026** · [1.1.11](https://www.rustore.ru/catalog/app/games.gornitsa.anamnez).
[Карточка и «Что нового» для 1.1.17](store/listing.ru.md) · [Галерея](store/screenshots/phone/) · [Проверки обновления](docs/reports/1.1.17-rustore.md).

**Этап 7** · [Новые условия «Летучки»](docs/specs/2026-12-briefing-course.md).
[Пять проверок](docs/reports/critic/dec30/README.md) · [12.1, все оценки 8–9](docs/reports/critic/2026-12-29-1.1.19-s12-r1.md) · [№256](https://github.com/Nefeste/anamnez/pull/256).
На телефоне проверить обновление с 1.1.18 при выбранных пробах, жесты на снимке и порядок четырёх проб.
[Пять «Летучек» 1.1.18](docs/reports/critic/2026-12-29-1.1.18-s10-r2.md) · [проверка 1.1.17](docs/reports/critic/dec25.md).
Тег и публикация остаются у владельца.

**Перед выпуском в RuStore**

- Владелец подтвердил базу 88 для 1.1.17. [№252](https://github.com/Nefeste/anamnez/issues/252) · отдельно разобрать 711_3 до решения о публикации.
- [На телефоне](store/README.md#на-телефоне) · обновление с 1.1.11 и [проверка задержек смены](https://github.com/Nefeste/anamnez/issues/248).
  Изменение базы перезапускает незавершённый «Случай дня». Первые оценки хранятся в профиле.
- Сверить название по ФИПС, [данные консоли](store/forms.md) и подпись APK.
  После проверки владелец выбирает ручную загрузку или [workflow RuStore](.github/workflows/rustore.yml).

**Прежние решения и открытые вопросы**

- [Игроки после выхода](https://github.com/Nefeste/anamnez/issues/100) · [сверка консультантом](https://github.com/Nefeste/anamnez/issues/101) для 1.0 снята,
  записи `review: draft` по [ADR 0020](docs/adr/0020-release-with-draft-base.md).
- [№117](https://github.com/Nefeste/anamnez/issues/117) · выбор числа зёрен для симуляторов. Защита `main` — №127.
- Сначала доступ сайта к материалам, затем закрытие репозитория по [ADR 0021](docs/adr/0021-private-after-release.md).
- [Далее, части 111–118](docs/07-roadmap.md#ближайшие-обновления) · [решения 79–83](docs/journal/2026-12.md).
- История тегов и сборок до [1.0.0](https://github.com/Nefeste/anamnez/releases/tag/v1.0.0) — в [журнале](docs/journal/2026-10.md).
  У v0.6.4, v0.6.6 и v0.6.15 нет APK из-за остановки сценария.
