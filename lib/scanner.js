import { EventEmitter } from 'events';
import fs from 'fs/promises';
import path from 'path';

export class Scanner extends EventEmitter {
  async scan(directory) {
    this.emit('scan-start', { directory });

    let entries;
    try {
      entries = await fs.readdir(directory, { recursive: true });
    } catch (error) {
      if (error.code === 'ENOENT') {
        console.error(`❌ Error: Directory not found: ${directory}`);
      } else if (error.code === 'EACCES') {
        console.error(`❌ Error: Permission denied: ${directory}`);
      } else {
        console.error(`❌ Unexpected error: ${error.message}`);
      }
      process.exit(1);
    }

    const files = [];
    const typeStats = new Map();
    let totalSize = 0;
    let last7 = 0;
    let last30 = 0;
    let older90 = 0;
    let oldest = null;
    const largest = [];

    const now = Date.now();

    for (const entry of entries) {
      const fullPath = path.join(directory, entry);

      let stats;
      try {
        stats = await fs.stat(fullPath);
      } catch (error) {
        if (error.code === 'ENOENT') {
          continue;
        } else if (error.code === 'EACCES') {
          console.error(`❌ Error: Permission denied: ${fullPath}`);
          continue;
        } else {
          console.error(`❌ Unexpected error reading ${fullPath}: ${error.message}`);
          continue;
        }
      }

      if (!stats.isFile()) continue;

      const fileData = {
        path: fullPath,
        name: path.basename(fullPath),
        size: stats.size,
        mtime: stats.mtime,
        ext: path.extname(fullPath).toLowerCase() || '(no ext)',
      };

      files.push(fileData);
      totalSize += fileData.size;

      // Group by extension
      const existing = typeStats.get(fileData.ext) || { count: 0, totalSize: 0 };
      existing.count++;
      existing.totalSize += fileData.size;
      typeStats.set(fileData.ext, existing);

      // Age buckets
      const daysOld = (now - stats.mtime.getTime()) / (1000 * 60 * 60 * 24);
      if (daysOld <= 7) last7++;
      if (daysOld <= 30) last30++;
      if (daysOld > 90) older90++;

      // Oldest file
      if (!oldest || stats.mtime < oldest.mtime) {
        oldest = fileData;
      }

      // Track largest
      largest.push(fileData);
      largest.sort((a, b) => b.size - a.size);
      if (largest.length > 3) largest.length = 3;

      this.emit('file-found', fileData);
    }

    // Sort type stats by total size descending
    const sortedTypes = [...typeStats.entries()].sort((a, b) => b[1].totalSize - a[1].totalSize);

    const statistics = {
      totalFiles: files.length,
      totalSize,
      typeStats: sortedTypes,
      age: { last7, last30, older90 },
      largest,
      oldest,
    };

    this.emit('scan-complete', statistics);
    return statistics;
  }
}
