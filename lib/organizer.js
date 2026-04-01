import { EventEmitter } from 'events';
import fs from 'fs/promises';
import { createReadStream, createWriteStream } from 'fs';
import { pipeline } from 'stream/promises';
import path from 'path';

const CATEGORIES = {
  Documents: ['.pdf', '.docx', '.doc', '.txt', '.md', '.xlsx', '.pptx'],
  Images: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp'],
  Archives: ['.zip', '.rar', '.tar', '.gz', '.7z'],
  Code: ['.js', '.py', '.java', '.cpp', '.html', '.css', '.json'],
  Videos: ['.mp4', '.avi', '.mkv', '.mov', '.webm'],
};

const SIZE_THRESHOLD = 10 * 1024 * 1024; // 10 MB

function getCategory(ext) {
  for (const [category, extensions] of Object.entries(CATEGORIES)) {
    if (extensions.includes(ext.toLowerCase())) {
      return category;
    }
  }
  return 'Other';
}

async function getUniquePath(targetPath) {
  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  const base = path.basename(targetPath, ext);

  let candidate = targetPath;
  let counter = 1;

  while (true) {
    try {
      await fs.stat(candidate);
      // File exists, try next number
      candidate = path.join(dir, `${base}(${counter})${ext}`);
      counter++;
    } catch (error) {
      if (error.code === 'ENOENT') {
        // File doesn't exist — this name is free
        return candidate;
      }
      throw error;
    }
  }
}

export class Organizer extends EventEmitter {
  async organize(sourceDir, targetDir) {
    this.emit('organize-start', { sourceDir, targetDir });

    // Read all files from source
    let entries;
    try {
      entries = await fs.readdir(sourceDir, { recursive: true });
    } catch (error) {
      if (error.code === 'ENOENT') {
        console.error(`❌ Error: Directory not found: ${sourceDir}`);
      } else if (error.code === 'EACCES') {
        console.error(`❌ Error: Permission denied: ${sourceDir}`);
      } else {
        console.error(`❌ Unexpected error: ${error.message}`);
      }
      process.exit(1);
    }

    // Collect files
    const files = [];
    for (const entry of entries) {
      const fullPath = path.join(sourceDir, entry);
      try {
        const stats = await fs.stat(fullPath);
        if (stats.isFile()) {
          files.push({ path: fullPath, name: path.basename(fullPath), size: stats.size });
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

    // Create category directories
    const allCategories = [...Object.keys(CATEGORIES), 'Other'];
    const createdDirs = [];
    for (const category of allCategories) {
      const catDir = path.join(targetDir, category);
      try {
        await fs.mkdir(catDir, { recursive: true });
        createdDirs.push(category);
      } catch (error) {
        console.error(`❌ Error creating directory ${catDir}: ${error.message}`);
        process.exit(1);
      }
    }
    this.emit('dirs-created', { categories: createdDirs });

    // Copy files
    const summary = {};
    for (const cat of allCategories) {
      summary[cat] = { count: 0, totalSize: 0 };
    }

    let copied = 0;
    const totalFiles = files.length;

    for (const file of files) {
      const ext = path.extname(file.name).toLowerCase();
      const category = getCategory(ext);
      const targetPath = path.join(targetDir, category, file.name);

      this.emit('copy-start', { file: file.name, category });

      try {
        const uniquePath = await getUniquePath(targetPath);

        if (file.size >= SIZE_THRESHOLD) {
          await pipeline(
            createReadStream(file.path),
            createWriteStream(uniquePath)
          );
        } else {
          await fs.copyFile(file.path, uniquePath);
        }

        summary[category].count++;
        summary[category].totalSize += file.size;
        copied++;

        this.emit('copy-complete', { current: copied, total: totalFiles, file: file.name, category });
      } catch (error) {
        if (error.code === 'EACCES') {
          console.error(`❌ Error: Permission denied copying ${file.name}`);
        } else {
          console.error(`❌ Error copying ${file.name}: ${error.message}`);
        }
        this.emit('copy-error', { file: file.name, error });
      }
    }

    let totalCopiedSize = 0;
    for (const cat of allCategories) {
      totalCopiedSize += summary[cat].totalSize;
    }

    const result = { summary, totalFiles: copied, totalSize: totalCopiedSize, targetDir };
    this.emit('organize-complete', result);
    return result;
  }
}
