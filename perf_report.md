# Фактический отчёт Workspace Docs по задаче 3

## Окружение

- PostgreSQL 18.6 (Postgres.app), локально без Docker. Платформа `aarch64-apple-darwin23.6.0`, 64-bit.
- Компилятор сервера — Apple clang 15.0.0 (`clang-1500.3.9.4`).
- Рабочая ветка `feature/query-performance`, текущий commit `21c987b`.

## Performance dataset

Количество строк по результату контрольного `SELECT` в локальной базе.

| Workspace ID                   | Проекты | Документы | Архивные документы |
| ------------------------------ | ------: | --------: | -----------------: |
| `task3-perf-workspace`         |      10 |    10 010 |                  1 |
| `task3-perf-foreign-workspace` |       1 |         2 |                  0 |

Основной workspace используется для сравнения планов до и после GIN-индекса. Во втором workspace находятся контрольные совпадения для проверки изоляции поиска.

## SQL эксперимента

Запрос выполнялся на `task3-perf-workspace` с фразой `deployment guide`, обоими порогами `0.3`, `LIMIT 20` и `OFFSET 0`.

```sql
BEGIN READ ONLY;

SELECT
    set_config('pg_trgm.similarity_threshold', '0.3', true),
    set_config('pg_trgm.word_similarity_threshold', '0.3', true);

EXPLAIN (ANALYZE, BUFFERS)
SELECT
    document."id",
    document."projectId",
    document."title",
    document."status",
    document."updatedAt",
    author."name" AS "authorName",
    GREATEST(
        similarity(document."title", 'deployment guide'),
        word_similarity('deployment guide', document."title")
    )::real AS "score"
FROM "Document" AS document
JOIN "Project" AS project
    ON project."id" = document."projectId"
JOIN "User" AS author
    ON author."id" = document."authorId"
WHERE project."workspaceId" = 'task3-perf-workspace'
    AND (
        document."title" % 'deployment guide'
        OR 'deployment guide' <% document."title"
    )
ORDER BY
    "score" DESC,
    document."updatedAt" DESC,
    document."id" ASC
LIMIT 20
OFFSET 0;

ROLLBACK;
```

## Замер до GIN-индекса

Дата записи плана — 2026-12-17. Перед замером `to_regclass('"Document_title_trgm_idx"')` вернул `NULL`.

| Показатель                                        |   Значение |
| ------------------------------------------------- | ---------: |
| Planning Time                                     |   2.760 мс |
| Execution Time, запуск 1                          | 199.988 мс |
| Execution Time, запуск 2                          | 203.214 мс |
| Execution Time, запуск 3                          | 203.333 мс |
| Shared buffer hits при выполнении                 |        419 |
| Shared buffer hits в узле чтения `Document`       |        406 |
| Строки, проверенные при сканировании `Document`   |     13 612 |
| Совпадения по заголовку до соединения с `Project` |         12 |
| Строки в выдаче                                   |         10 |

`Seq Scan` по `Document` выполнился один раз, отбросил 13 600 строк и занял почти всё время запроса. Планировщик ожидал 12 совпадений по заголовку и получил 12. Для итоговой выдачи он оценил одну строку, фактически получилось 10. План показывает попадания в shared buffers.

Сохранён один полный план и два дополнительных значения `Execution Time`. Ранее SQL-клиент показал `318 msec`, для сравнения использованы серверные метрики из `EXPLAIN`.

```text
Limit  (cost=617.77..617.78 rows=1 width=115) (actual time=199.943..199.947 rows=10.00 loops=1)
  Buffers: shared hit=419
  ->  Sort  (cost=617.77..617.78 rows=1 width=115) (actual time=199.941..199.944 rows=10.00 loops=1)
        Sort Key: (GREATEST(similarity(document.title, 'deployment guide'::text), word_similarity('deployment guide'::text, document.title))) DESC, document."updatedAt" DESC, document.id
        Sort Method: quicksort  Memory: 26kB
        Buffers: shared hit=419
        ->  Nested Loop  (cost=0.00..617.76 rows=1 width=115) (actual time=10.317..199.914 rows=10.00 loops=1)
              Join Filter: (document."authorId" = author.id)
              Rows Removed by Join Filter: 40
              Buffers: shared hit=419
              ->  Nested Loop  (cost=0.00..616.64 rows=1 width=116) (actual time=10.300..199.779 rows=10.00 loops=1)
                    Join Filter: (document."projectId" = project.id)
                    Rows Removed by Join Filter: 36
                    Buffers: shared hit=409
                    ->  Seq Scan on "Document" document  (cost=0.00..610.18 rows=12 width=116) (actual time=10.259..199.712 rows=12.00 loops=1)
                          Filter: ((title % 'deployment guide'::text) OR ('deployment guide'::text <% title))
                          Rows Removed by Filter: 13600
                          Buffers: shared hit=406
                    ->  Materialize  (cost=0.00..4.69 rows=10 width=18) (actual time=0.003..0.004 rows=3.83 loops=12)
                          Storage: Memory  Maximum Storage: 17kB
                          Buffers: shared hit=3
                          ->  Seq Scan on "Project" project  (cost=0.00..4.64 rows=10 width=18) (actual time=0.024..0.027 rows=10.00 loops=1)
                                Filter: ("workspaceId" = 'task3-perf-workspace'::text)
                                Rows Removed by Filter: 121
                                Buffers: shared hit=3
              ->  Seq Scan on "User" author  (cost=0.00..1.05 rows=5 width=37) (actual time=0.001..0.002 rows=5.00 loops=10)
                    Buffers: shared hit=10
Planning:
  Buffers: shared hit=14
Planning Time: 2.760 ms
Execution Time: 199.988 ms
```

## Замер после GIN-индекса

На том же запросе PostgreSQL выбрал два `Bitmap Index Scan` по `Document_title_trgm_idx`. Для второй ветки план использует коммутатор `title %> 'deployment guide'`, эквивалентный `'deployment guide' <% title`. `BitmapOr` объединил кандидатов двух веток. `Bitmap Heap Scan` выполнился один раз, посетил 8 heap-страниц с точными позициями строк и вернул 12 совпадений до соединения с проектами. В итоговой выдаче осталось 10 строк.

| Показатель                                       |  До GIN | После GIN |
| ------------------------------------------------ | ------: | --------: |
| Planning Time в сохранённом плане, мс            |   2.760 |     5.421 |
| Execution Time, запуск 1, мс                     | 199.988 |     2.304 |
| Execution Time, запуск 2, мс                     | 203.214 |     0.973 |
| Execution Time, запуск 3, мс                     | 203.333 |     0.953 |
| Медиана Execution Time, мс                       | 203.214 |     0.973 |
| Shared buffer hits при выполнении                |     419 |       105 |
| Shared buffer hits в поддереве чтения `Document` |     406 |        92 |
| Строки в выдаче                                  |      10 |        10 |

По трём локальным замерам в каждой серии медиана времени выполнения снизилась примерно в 209 раз. В паре сохранённых планов число попаданий в shared buffers уменьшилось примерно в 4 раза. Все показанные обращения были `shared hit`, поэтому замеры отражают работу с прогретыми страницами.

### Размер и определение индекса

| База                                 | Создание индекса                                           | `pg_size_pretty(pg_relation_size(...))` |
| ------------------------------------ | ---------------------------------------------------------- | --------------------------------------: |
| Локальная база с performance dataset | Вручную для эксперимента                                   |                                 2136 kB |
| Пустая локальная тестовая база       | Миграция `20261217090000_add_document_title_trigram_index` |                                   16 kB |

`pg_get_indexdef` вернул в обеих базах одинаковое определение. Миграция на тестовой базе применилась успешно.

```sql
CREATE INDEX "Document_title_trgm_idx" ON public."Document" USING gin (title gin_trgm_ops)
```

```text
Limit  (cost=353.44..353.45 rows=1 width=115) (actual time=1.424..1.428 rows=10.00 loops=1)
  Buffers: shared hit=105
  ->  Sort  (cost=353.44..353.45 rows=1 width=115) (actual time=1.423..1.425 rows=10.00 loops=1)
        Sort Key: (GREATEST(similarity(document.title, 'deployment guide'::text), word_similarity('deployment guide'::text, document.title))) DESC, document."updatedAt" DESC, document.id
        Sort Method: quicksort  Memory: 26kB
        Buffers: shared hit=105
        ->  Nested Loop  (cost=303.86..353.43 rows=1 width=115) (actual time=1.159..1.410 rows=10.00 loops=1)
              Join Filter: (document."authorId" = author.id)
              Rows Removed by Join Filter: 40
              Buffers: shared hit=105
              ->  Nested Loop  (cost=303.86..352.31 rows=1 width=116) (actual time=1.141..1.282 rows=10.00 loops=1)
                    Join Filter: (document."projectId" = project.id)
                    Rows Removed by Join Filter: 36
                    Buffers: shared hit=95
                    ->  Bitmap Heap Scan on "Document" document  (cost=303.86..345.85 rows=12 width=116) (actual time=1.115..1.239 rows=12.00 loops=1)
                          Recheck Cond: ((title % 'deployment guide'::text) OR ('deployment guide'::text <% title))
                          Filter: ((title % 'deployment guide'::text) OR ('deployment guide'::text <% title))
                          Heap Blocks: exact=8
                          Buffers: shared hit=92
                          ->  BitmapOr  (cost=303.86..303.86 rows=12 width=0) (actual time=1.091..1.091 rows=0.00 loops=1)
                                Buffers: shared hit=84
                                ->  Bitmap Index Scan on "Document_title_trgm_idx"  (cost=0.00..151.92 rows=5 width=0) (actual time=0.894..0.894 rows=12.00 loops=1)
                                      Index Cond: (title % 'deployment guide'::text)
                                      Index Searches: 1
                                      Buffers: shared hit=42
                                ->  Bitmap Index Scan on "Document_title_trgm_idx"  (cost=0.00..151.93 rows=7 width=0) (actual time=0.195..0.195 rows=12.00 loops=1)
                                      Index Cond: (title %> 'deployment guide'::text)
                                      Index Searches: 1
                                      Buffers: shared hit=42
                    ->  Materialize  (cost=0.00..4.69 rows=10 width=18) (actual time=0.002..0.003 rows=3.83 loops=12)
                          Storage: Memory  Maximum Storage: 17kB
                          Buffers: shared hit=3
                          ->  Seq Scan on "Project" project  (cost=0.00..4.64 rows=10 width=18) (actual time=0.018..0.021 rows=10.00 loops=1)
                                Filter: ("workspaceId" = 'task3-perf-workspace'::text)
                                Rows Removed by Filter: 121
                                Buffers: shared hit=3
              ->  Seq Scan on "User" author  (cost=0.00..1.05 rows=5 width=37) (actual time=0.001..0.001 rows=5.00 loops=10)
                    Buffers: shared hit=10
Planning:
  Buffers: shared hit=53 dirtied=5
Planning Time: 5.421 ms
Execution Time: 2.304 ms
```

## E2E-проверка поиска

На отдельной локальной тестовой базе выполнен `npm run test:e2e -- --runInBand test/search.e2e-spec.ts`. Jest сообщил, что прошли 28 из 28 тестов в одном suite. Общее время прогона составило 4.234 с.

## Повторная проверка после пересоздания базы

Проверка проводилась на базе `nest_app` с PostgreSQL 18.6 (Postgres.app) и commit `b6dac11`. Перед загрузкой в таблице `Document` было 0 строк. В истории Prisma зафиксированы пять применённых миграций. Определение индекса совпало с миграцией `20261217090000_add_document_title_trigram_index`.

Performance dataset загружен двумя одинаковыми транзакциями с пакетными `INSERT`, фиксированными ID и `ON CONFLICT DO NOTHING`. Основные строки сгенерированы через `generate_series(1, 10000)`. Они распределены по десяти проектам с помощью остатка от деления. В каждом проекте от 1 000 до 1 003 документов с учётом специальных fixtures.

| Workspace                      | Проекты | Документы после первой загрузки | Документы после повторной загрузки | Архивные |
| ------------------------------ | ------: | ------------------------------: | ---------------------------------: | -------: |
| `task3-perf-workspace`         |      10 |                          10 010 |                             10 010 |        1 |
| `task3-perf-foreign-workspace` |       1 |                               2 |                                  2 |        0 |

После загрузки выполнен `ANALYZE` для `Workspace`, `Project`, `Document` и `User`. В первом замере PostgreSQL выбрал `Seq Scan` по `Document` при существующем GIN. Время выполнения составило 157.913 мс. После `VACUUM (ANALYZE) "Document"` и одного прогревочного запуска PostgreSQL выбрал `Bitmap Heap Scan` по `Document` и два `Bitmap Index Scan` по `Document_title_trgm_idx`. `enable_seqscan` оставался включён. Поисковая фраза, workspace, пороги, пагинация и данные совпадали во всех запусках этой серии.

| Показатель после обслуживания таблицы                   |                 Значение |
| ------------------------------------------------------- | -----------------------: |
| Execution Time, три запуска                             |   0.446, 0.381, 0.416 мс |
| Медиана Execution Time                                  |                 0.416 мс |
| Planning Time первого сохранённого плана                |                 1.805 мс |
| Shared buffer hits при выполнении                       |                       81 |
| Shared buffer hits в поддереве `Document`               |                       79 |
| Точные heap-страницы `Document`                         |                        1 |
| Совпадения до ограничения по проектам / строки в выдаче |                  12 / 10 |
| Размер GIN-индекса в пересозданной базе                 | 5312 kB (5 439 488 байт) |

Фрагмент плана первого запуска после прогрева:

```text
Bitmap Heap Scan on "Document" document  (cost=303.86..343.69 rows=12 width=118) (actual time=0.178..0.274 rows=12.00 loops=1)
  Recheck Cond: ((title % 'deployment guide'::text) OR ('deployment guide'::text <% title))
  Heap Blocks: exact=1
  Buffers: shared hit=79
  ->  BitmapOr  (cost=303.86..303.86 rows=12 width=0) (actual time=0.163..0.164 rows=0.00 loops=1)
        Buffers: shared hit=78
        ->  Bitmap Index Scan on "Document_title_trgm_idx"  (cost=0.00..151.92 rows=5 width=0) (actual time=0.097..0.097 rows=12.00 loops=1)
              Index Cond: (title % 'deployment guide'::text)
        ->  Bitmap Index Scan on "Document_title_trgm_idx"  (cost=0.00..151.93 rows=7 width=0) (actual time=0.066..0.066 rows=12.00 loops=1)
              Index Cond: (title %> 'deployment guide'::text)
```

Эта серия подтверждает использование индекса после применения миграций и пакетной загрузки. Исходное сравнение до и после создания индекса сохранено выше. Новая серия измеряет состояние уже существующего индекса до и после обслуживания таблицы.

## Аудит N+1

Аудит выполнен на commit `b3f7578` в локальной тестовой базе `workspace_docs_task3_test` на PostgreSQL 18.6. Диагностический экземпляр Nest принимал реальные HTTP-запросы на локальном временном порту. Счётчик использовал события Prisma `query` этого экземпляра. Fixtures и JWT подготовлены до измерения. Каждый размер проверен три раза с одинаковыми результатами. Всего выполнено 42 HTTP-вызова, каждый вернул `200`.

| Endpoint                                        | Строки или вложенные документы | SQL-запросы на малом и большом наборе | Команды транзакции на вызов |
| ----------------------------------------------- | -----------------------------: | ------------------------------------: | --------------------------: |
| `GET /workspaces`                               |                         1 → 12 |                                 1 → 1 |                           0 |
| `GET /projects`                                 |                         1 → 30 |                                 2 → 2 |                           0 |
| `GET /workspaces/:workspaceId/projects`         |                         1 → 19 |                                 4 → 4 |                           0 |
| `GET /projects/:projectId`                      |                         1 → 30 |                                 5 → 5 |                           0 |
| `GET /projects/:projectId/documents`            |                         1 → 30 |                                 4 → 4 |                           0 |
| `GET /documents/:documentId`                    |                          1 → 1 |                                 6 → 6 |                           0 |
| `GET /workspaces/:workspaceId/documents/search` |                         1 → 30 |                                 4 → 4 |                           2 |

Поиск запускался с `q = 'Quasar orchid guide'`, `limit = 50` и `offset = 0`. Четыре SQL-запроса поиска включают чтение workspace, проверку membership, `SELECT set_config(...)` и поисковый `SELECT`. `BEGIN` и `COMMIT` учтены отдельной колонкой. В тестовой базе при аудите был `pg_trgm`, а проверка GIN-индекса вернула `false`. Замеры сравнивают количество SQL-команд. Влияние индекса на выполнение одного `SELECT` измерено отдельно выше.

Для `GET /projects/:projectId` учтены вложенные документы. Для `GET /documents/:documentId` ответ всегда содержит один документ. В двух запусках выбранные документы принадлежали проектам с одним и тридцатью документами. По шесть запросов в этом сценарии пришлись на проверку доступа и загрузку карточки со связями.

В списках проектов и документов Prisma выполнила по одному пакетному SQL-запросу за связанными пользователями даже при росте выборок и числе разных авторов. В измеренных сценариях роста числа SQL-запросов не обнаружено. Предварительный ручной замер `GET /projects/:projectId/documents` в Insomnia также показал четыре запроса на вызов. Отдельный `SELECT 1` вне целых блоков ручного лога не включён в счётчик.

По завершении удалены только созданные для аудита fixtures. Удаление 13 workspace каскадно удалило связанные проекты, документы и membership. Затем удалены 32 тестовых пользователя. Контроль по их ID показал ноль оставшихся записей.

## Финальные проверки backend

Диагностическое логирование SQL удалено из `PrismaService`. Полный E2E-прогон выполнен отдельно от performance dataset, в локальной базе `workspace_docs_task3_test`.

| Проверка                                          | Результат                                           |
| ------------------------------------------------- | --------------------------------------------------- |
| `prisma migrate deploy` и `prisma migrate status` | Найдены все пять миграций, ожидающих применения нет |
| `npm run test:e2e -- --runInBand`                 | 55 из 55 тестов, 4 из 4 suite, 8.935 с              |
| `npm run format:check`                            | Пройдена                                            |
| `npm run lint`                                    | Пройдена                                            |
| `npm run build`                                   | Пройдена                                            |

## Финальные проверки frontend

На странице проекта проверен поиск по всему workspace. В Chrome с локальным backend проверены точное совпадение, опечатка, короткий фрагмент заголовка из соседнего проекта, пустая выдача, сброс к исходному списку, счётчик, создание и открытие документа. Один символ не отправлял запрос. При быстром вводе устаревший запрос отменялся. Для проверки состояния ошибки и защиты от запоздалого ответа браузер имитировал ошибку API и задержанный ответ. Ручная проверка на демо-данных также прошла.

| Проверка                                                          | Результат                                                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Frontend `npm run format:check`                                   | Пройдена                                                                           |
| Frontend `npm run lint`                                           | Пройдена с одним существующим предупреждением о зависимости `navigate` в `App.tsx` |
| Frontend `npm run build`                                          | Пройдена                                                                           |
| Backend `npm run test:e2e -- --runInBand test/search.e2e-spec.ts` | 28 из 28 тестов прошли                                                             |
