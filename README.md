# File Organizer

CLI-інструмент на Node.js для аналізу, організації та очищення директорій з файлами.

## Встановлення

```bash
git clone <repository-url>
cd file-organizer
```

Зовнішні залежності не потрібні — застосунок використовує лише вбудовані модулі Node.js (`fs`, `path`, `crypto`, `events`, `stream`).

Вимоги: Node.js 18+ (для підтримки `fs.readdir` з `recursive: true`).

## Використання

### Команда `scan` — аналіз директорії

Рекурсивно сканує директорію та виводить детальну статистику: кількість файлів, розміри, типи, вік, топ найбільших файлів.

```bash
node file-organizer.js scan /path/to/directory
# або
npm run scan -- /path/to/directory
```

**Приклад виведення:**

```
📂 Scanning: /Users/student/Downloads
Processing... ████████████████████ 247/247 files

📊 Scan Results:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Total files: 247
Total size: 1.2 GB

By File Type:
  .pdf    89 files   456 MB
  .zip    23 files   234 MB
  .png    67 files   187 MB
  .docx   45 files   123 MB
  .js     12 files    15 MB
  (other) 11 files    50 MB

File Age:
  Last 7 days:    45 files
  Last 30 days:   89 files
  Older than 90:  56 files

Largest files:
  1. video_lecture.mp4    450 MB
  2. archive_backup.zip   156 MB
  3. presentation.pptx     89 MB

Oldest file: old_report.pdf (modified 365 days ago)
```

### Команда `duplicates` — пошук дублікатів

Знаходить файли з ідентичним вмістом через обчислення SHA-256 хешів. Використовує streams для ефективної роботи з великими файлами.

```bash
node file-organizer.js duplicates /path/to/directory
# або
npm run duplicates -- /path/to/directory
```

**Приклад виведення:**

```
🔍 Searching for duplicates in: /Users/student/Downloads
Calculating hashes... ████████████████████ 247/247 files

Found 3 duplicate groups (8.7 MB wasted):

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Group 1 (3 copies, 3.2 MB each):
  SHA-256: a3f2e1b8c4d5...

  📄 Downloads/lecture.pdf
  📄 Downloads/lecture(1).pdf
  📄 Downloads/backup/lecture_copy.pdf

  Wasted space: 6.4 MB
```

### Команда `organize` — сортування файлів по категоріях

Копіює файли з вихідної директорії в цільову, сортуючи по категоріях. Оригінальні файли не видаляються.

**Категорії:**
- **Documents** — `.pdf`, `.docx`, `.doc`, `.txt`, `.md`, `.xlsx`, `.pptx`
- **Images** — `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`, `.bmp`
- **Archives** — `.zip`, `.rar`, `.tar`, `.gz`, `.7z`
- **Code** — `.js`, `.py`, `.java`, `.cpp`, `.html`, `.css`, `.json`
- **Videos** — `.mp4`, `.avi`, `.mkv`, `.mov`, `.webm`
- **Other** — всі інші розширення

```bash
node file-organizer.js organize /path/to/source --output /path/to/target
# або
npm run organize -- /path/to/source --output /path/to/target
```

**Аргументи:**
- Перший аргумент — вихідна директорія для сканування
- `--output <dir>` — цільова директорія, куди будуть скопійовані файли

При конфлікті імен файли автоматично перейменовуються: `file.pdf` → `file(1).pdf` → `file(2).pdf`.

Файли менше 10 MB копіюються через `fs.copyFile()`, великі файли — через streams (`pipeline`).

### Команда `cleanup` — видалення старих файлів

Знаходить файли старіші за вказану кількість днів. За замовчуванням працює в режимі "dry run" — тільки показує список без видалення.

```bash
# Dry run — тільки показати файли
node file-organizer.js cleanup /path/to/directory --older-than 90

# Фактичне видалення
node file-organizer.js cleanup /path/to/directory --older-than 90 --confirm
```

**Аргументи:**
- Перший аргумент — директорія для сканування
- `--older-than <days>` — мінімальний вік файлів у днях
- `--confirm` — фактично видалити знайдені файли (без цього прапорця — тільки показ)

## Структура проєкту

```
file-organizer/
├── package.json           # Конфігурація проєкту, ES Modules
├── .gitignore             # Виключення node_modules
├── README.md              # Документація
├── file-organizer.js      # Точка входу: парсинг аргументів, прогрес-бар, виведення
└── lib/
    ├── scanner.js         # Клас Scanner (extends EventEmitter) — сканування
    ├── duplicates.js      # Клас DuplicateFinder (extends EventEmitter) — пошук дублікатів
    ├── organizer.js       # Клас Organizer (extends EventEmitter) — сортування
    └── cleanup.js         # Клас Cleanup (extends EventEmitter) — очищення
```

### Архітектура

Кожна команда реалізована як окремий клас, що наслідується від `EventEmitter`. Це забезпечує розділення бізнес-логіки та представлення:

- **Класи в `lib/`** — відповідають за логіку роботи з файлами та випромінюють події
- **`file-organizer.js`** — підписується на події та відображає прогрес і результати

### Обробка помилок

Всі файлові операції обгорнуті в `try...catch` з конкретними повідомленнями:
- `ENOENT` — файл або директорія не знайдена
- `EACCES` — немає дозволу на доступ
- Інші помилки — виводиться `error.message`

## Технології

- Node.js (вбудовані модулі: `fs`, `path`, `crypto`, `events`, `stream`)
- ES Modules (`import`/`export`)
- Streams для ефективної роботи з великими файлами
- EventEmitter для архітектури на подіях
