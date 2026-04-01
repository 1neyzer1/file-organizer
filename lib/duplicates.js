import { EventEmitter } from 'events';
import fs from 'fs/promises';
import { createReadStream } from 'fs';
import crypto from 'crypto';
import path from 'path';

function calculateHash(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = createReadStream(filePath);

    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export class DuplicateFinder extends EventEmitter {
  async find(directory) {
    this.emit('hash-start', { directory });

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

    // Collect all files first
    const files = [];
    for (const entry of entries) {
      const fullPath = path.join(directory, entry);
      try {
        const stats = await fs.stat(fullPath);
        if (stats.isFile()) {
          files.push({ path: fullPath, relativePath: entry, size: stats.size });
        }
      } catch (error) {
        if (error.code === 'EACCES') {
          console.error(`❌ Error: Permission denied: ${fullPath}`);
        } else if (error.code !== 'ENOENT') {
          console.error(`❌ Unexpected error reading ${fullPath}: ${error.message}`);
        }
        continue;
      }
    }

    const totalFiles = files.length;
    const hashMap = new Map();
    let processed = 0;

    // Calculate hashes
    for (const file of files) {
      try {
        const hash = await calculateHash(file.path);
        const group = hashMap.get(hash) || [];
        group.push(file);
        hashMap.set(hash, group);
      } catch (error) {
        if (error.code === 'EACCES') {
          console.error(`❌ Error: Permission denied: ${file.path}`);
        } else if (error.code !== 'ENOENT') {
          console.error(`❌ Error hashing ${file.path}: ${error.message}`);
        }
      }

      processed++;
      this.emit('file-processed', { current: processed, total: totalFiles });
    }

    // Filter duplicate groups
    const duplicates = [];
    let totalWasted = 0;

    for (const [hash, group] of hashMap) {
      if (group.length > 1) {
        const wasted = group[0].size * (group.length - 1);
        totalWasted += wasted;
        duplicates.push({ hash, files: group, fileSize: group[0].size, wasted });
      }
    }

    // Sort by wasted space descending
    duplicates.sort((a, b) => b.wasted - a.wasted);

    const result = { duplicates, totalWasted };
    this.emit('duplicates-found', result);
    return result;
  }
}
