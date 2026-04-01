import path from 'path';
import { Scanner } from './lib/scanner.js';
import { DuplicateFinder } from './lib/duplicates.js';
import { Organizer } from './lib/organizer.js';
import { Cleanup } from './lib/cleanup.js';

// ── Helpers ─────────────────────────────────────────────

function formatSize(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  } else if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  } else if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  } else {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
}

function drawProgressBar(current, total, width = 20) {
  const percentage = total === 0 ? 1 : current / total;
  const filled = Math.round(percentage * width);
  const bar = '█'.repeat(filled) + '░'.repeat(width - filled);
  return `${bar} ${current}/${total}`;
}

function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ── Argument parsing ────────────────────────────────────

const args = process.argv.slice(2);
const command = args[0];
const directory = args[1] ? path.resolve(args[1]) : null;

function getFlag(name) {
  const idx = args.indexOf(name);
  if (idx === -1) return null;
  return args[idx + 1] || true;
}

function hasFlag(name) {
  return args.includes(name);
}

if (!command || !directory) {
  console.log(`Usage: node file-organizer.js <command> <directory> [options]

Commands:
  scan <directory>                          Scan directory and show statistics
  duplicates <directory>                    Find duplicate files
  organize <directory> --output <target>    Organize files by category
  cleanup <directory> --older-than <days>   Find/delete old files

Options:
  --output <dir>       Target directory for organize command
  --older-than <days>  Age threshold for cleanup command
  --confirm            Actually delete files (cleanup command)`);
  process.exit(0);
}

// ── Commands ────────────────────────────────────────────

const SEPARATOR = '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━';

async function runScan() {
  const scanner = new Scanner();

  scanner.on('scan-start', ({ directory }) => {
    console.log(`📂 Scanning: ${directory}`);
  });

  let fileCount = 0;
  let totalExpected = 0;

  scanner.on('file-found', () => {
    fileCount++;
    if (totalExpected > 0) {
      process.stdout.write('\r' + `Processing... ${drawProgressBar(fileCount, totalExpected)} files`);
    }
  });

  scanner.on('scan-complete', (stats) => {
    // We now know the total, redraw final progress
    process.stdout.write('\r' + `Processing... ${drawProgressBar(stats.totalFiles, stats.totalFiles)} files\n`);

    console.log(`\n📊 Scan Results:`);
    console.log(SEPARATOR);
    console.log(`Total files: ${stats.totalFiles}`);
    console.log(`Total size: ${formatSize(stats.totalSize)}`);

    console.log(`\nBy File Type:`);
    const topTypes = stats.typeStats.slice(0, 5);
    let otherCount = 0;
    let otherSize = 0;
    if (stats.typeStats.length > 5) {
      for (let i = 5; i < stats.typeStats.length; i++) {
        otherCount += stats.typeStats[i][1].count;
        otherSize += stats.typeStats[i][1].totalSize;
      }
    }
    for (const [ext, data] of topTypes) {
      const extStr = ext.padEnd(8);
      const countStr = `${data.count} files`.padStart(8);
      console.log(`  ${extStr}${countStr}   ${formatSize(data.totalSize)}`);
    }
    if (otherCount > 0) {
      const countStr = `${otherCount} files`.padStart(8);
      console.log(`  (other) ${countStr}   ${formatSize(otherSize)}`);
    }

    console.log(`\nFile Age:`);
    console.log(`  Last 7 days:   ${stats.age.last7.toString().padStart(4)} files`);
    console.log(`  Last 30 days:  ${stats.age.last30.toString().padStart(4)} files`);
    console.log(`  Older than 90: ${stats.age.older90.toString().padStart(4)} files`);

    if (stats.largest.length > 0) {
      console.log(`\nLargest files:`);
      stats.largest.forEach((file, i) => {
        console.log(`  ${i + 1}. ${file.name}    ${formatSize(file.size)}`);
      });
    }

    if (stats.oldest) {
      const daysAgo = Math.floor((Date.now() - stats.oldest.mtime.getTime()) / (1000 * 60 * 60 * 24));
      console.log(`\nOldest file: ${stats.oldest.name} (modified ${daysAgo} days ago)`);
    }
  });

  // Pre-scan to get total count for progress bar
  const result = await scanner.scan(directory);
  totalExpected = result.totalFiles;
}

async function runDuplicates() {
  const finder = new DuplicateFinder();

  console.log(`🔍 Searching for duplicates in: ${directory}`);

  finder.on('file-processed', ({ current, total }) => {
    process.stdout.write('\r' + `Calculating hashes... ${drawProgressBar(current, total)} files`);
  });

  finder.on('duplicates-found', ({ duplicates, totalWasted }) => {
    process.stdout.write('\n\n');

    if (duplicates.length === 0) {
      console.log('No duplicates found! ✨');
      return;
    }

    console.log(`Found ${duplicates.length} duplicate groups (${formatSize(totalWasted)} wasted):\n`);

    duplicates.forEach((group, i) => {
      console.log(SEPARATOR);
      console.log(`Group ${i + 1} (${group.files.length} copies, ${formatSize(group.fileSize)} each):`);
      console.log(`  SHA-256: ${group.hash.slice(0, 12)}...`);
      console.log();

      for (const file of group.files) {
        console.log(`  📄 ${file.relativePath}`);
      }
      console.log();
      console.log(`  Wasted space: ${formatSize(group.wasted)}\n`);
    });

    console.log(SEPARATOR);
    console.log(`💾 Total wasted space: ${formatSize(totalWasted)}`);
  });

  await finder.find(directory);
}

async function runOrganize() {
  const outputDir = getFlag('--output');
  if (!outputDir) {
    console.error('❌ Error: --output <directory> is required for organize command');
    process.exit(1);
  }

  const targetDir = path.resolve(outputDir);
  const organizer = new Organizer();

  console.log(`📦 Organizing: ${directory}`);
  console.log(`Target: ${targetDir}\n`);

  organizer.on('dirs-created', ({ categories }) => {
    console.log('Creating folders...');
    for (const cat of categories) {
      console.log(`  ✓ ${cat}/`);
    }
    console.log();
  });

  organizer.on('copy-complete', ({ current, total }) => {
    process.stdout.write('\r' + `Copying files... ${drawProgressBar(current, total)}`);
  });

  organizer.on('organize-complete', ({ summary, totalFiles, totalSize, targetDir }) => {
    process.stdout.write('\n\n');
    console.log('✅ Organization complete!\n');
    console.log('Summary:');

    const categories = ['Documents', 'Images', 'Archives', 'Code', 'Videos', 'Other'];
    for (const cat of categories) {
      const data = summary[cat];
      if (data) {
        const catStr = `${cat}:`.padEnd(12);
        const countStr = `${data.count} files`.padStart(8);
        console.log(`  ${catStr}${countStr} → ${path.basename(targetDir)}/${cat}/`);
      }
    }

    console.log(`\nTotal copied: ${totalFiles} files (${formatSize(totalSize)})`);
  });

  await organizer.organize(directory, targetDir);
}

async function runCleanup() {
  const olderThanStr = getFlag('--older-than');
  if (olderThanStr === null || olderThanStr === true) {
    console.error('❌ Error: --older-than <days> is required for cleanup command');
    process.exit(1);
  }

  const olderThanDays = parseInt(olderThanStr, 10);
  if (isNaN(olderThanDays)) {
    console.error('❌ Error: --older-than must be a number');
    process.exit(1);
  }

  const confirm = hasFlag('--confirm');
  const cleaner = new Cleanup();

  console.log(`🧹 Cleanup: ${directory}`);
  console.log(`Looking for files older than ${olderThanDays} days...\n`);

  const foundFiles = [];

  cleaner.on('file-found', (file) => {
    foundFiles.push(file);
  });

  cleaner.on('files-collected', ({ files, totalSize, confirmed }) => {
    if (files.length === 0) {
      console.log('No files found matching the criteria. ✨');
      return;
    }

    console.log(`Found ${files.length} files to delete:\n`);
    console.log(SEPARATOR);

    const displayFiles = files.slice(0, 5);
    for (const file of displayFiles) {
      console.log(file.name);
      console.log(`  Size: ${formatSize(file.size)}`);
      console.log(`  Modified: ${file.daysOld} days ago (${formatDate(file.mtime)})\n`);
    }

    if (files.length > 5) {
      console.log(`... (${files.length - 5} more files)`);
    }

    console.log(SEPARATOR);
    console.log(`\nTotal: ${files.length} files (${formatSize(totalSize)})`);

    if (!confirmed) {
      console.log(`\n⚠️  DRY RUN MODE: No files were deleted.`);
      console.log(`To actually delete these files, run with --confirm flag.`);
    } else {
      console.log(`\n⚠️  DELETING ${files.length} files (${formatSize(totalSize)}). This action cannot be undone!\n`);
    }
  });

  cleaner.on('file-deleted', ({ current, total }) => {
    process.stdout.write('\r' + `Deleting... ${drawProgressBar(current, total)}`);
  });

  cleaner.on('cleanup-complete', ({ files, totalSize, confirmed }) => {
    if (confirmed && files.length > 0) {
      process.stdout.write('\n\n');
      console.log(`✅ Cleanup complete!`);
      console.log(`Deleted: ${files.length} files (${formatSize(totalSize)} freed)`);
    }
  });

  await cleaner.cleanup(directory, olderThanDays, confirm);
}

// ── Main ────────────────────────────────────────────────

switch (command) {
  case 'scan':
    await runScan();
    break;
  case 'duplicates':
    await runDuplicates();
    break;
  case 'organize':
    await runOrganize();
    break;
  case 'cleanup':
    await runCleanup();
    break;
  default:
    console.error(`❌ Unknown command: ${command}`);
    console.error('Available commands: scan, duplicates, organize, cleanup');
    process.exit(1);
}
