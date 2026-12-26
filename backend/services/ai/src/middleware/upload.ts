import multer from 'multer';
import { config } from '../config/env.js';

const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
const maxSize = Math.min(config.imageMaxBytes, 5 * 1024 * 1024);

export const aiImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxSize, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!allowed.has(file.mimetype)) {
      cb(new Error('Unsupported image type. Allowed: JPEG, PNG, WebP.'));
      return;
    }
    cb(null, true);
  },
});
