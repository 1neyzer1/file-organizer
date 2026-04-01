import { EventEmitter } from 'events';
import fs from 'fs/promises';
import path from 'path';

export class Cleanup extends EventEmitter {
  async cleanup(directory, olderThanDays, confirm = false) {
    this.emit('cleanup-start', { directory, olderThanDays, confirm });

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

    const now = Date.now();
    const filesToDelete = [];

    for (const entry of entries) {
      const fullPath = path.join(directory, entry);

      let stats;
      try {
        stats = await fs.stat(fullPath);
      } catch (error) {
        if (error.code === 'EACCES') {
          console.error(`❌ Error: Permission denied: ${fullPath}`);
        } else if (error.code !== 'ENOENT') {
          console.error(`❌ Unexpected error reading ${fullPath}: ${error.message}`);
        }
        continue;
      }

      if (!stats.isFile()) continue;

      const fileAge = now - stats.mtime.getTime();
      const daysOld = fileAge / (1000 * 60 * 60 * 24);

      if (daysOld > olderThanDays) {
        const fileData = {
          path: fullPath,
          name: path.basename(fullPath),
          size: stats.size,
          mtime: stats.mtime,
          daysOld: Math.floor(daysOld),
        };
        filesToDelete.push(fileData);
        this.emit('file-found', fileData);
      }
    }

    const totalSize = filesToDelete.reduce((sum, f) => sum + f.size, 0);
    this.emit('files-collected', { files: filesToDelete, totalSize, confirmed: confirm });

    if (confirm && filesToDelete.length > 0) {
      let deleted = 0;
      for (const file of filesToDelete) {
        try {
          await fs.unlink(file.path);
          deleted++;
          this.emit('file-deleted', { current: deleted, total: filesToDelete.length, file });
        } catch (error) {
          if (error.code === 'EACCES') {
            console.error(`❌ Error: Permission denied deleting ${file.name}`);
          } else if (error.code === 'ENOENT') {
            console.error(`❌ Error: File not found: ${file.name}`);
          } else {
            console.error(`❌ Error deleting ${file.name}: ${error.message}`);
          }
        }
      }
    }

    const result = { files: filesToDelete, totalSize, confirmed: confirm };
    this.emit('cleanup-complete', result);
    return result;
  }
}
