import fs from 'node:fs/promises';
import path from 'node:path';

// Minimal local file storage. The database stores only the returned path; swap for S3 in V1.
export function createStorage(baseDir) {
  const uploadsDir = path.resolve(baseDir);

  async function save(buffer, fileName) {
    await fs.mkdir(uploadsDir, { recursive: true });
    const safeName = `${Date.now()}-${fileName.replace(/[^\w.-]/g, '_')}`;
    const filePath = path.join(uploadsDir, safeName);
    await fs.writeFile(filePath, buffer);
    return filePath;
  }

  const read = (filePath) => fs.readFile(filePath);

  return { save, read };
}
