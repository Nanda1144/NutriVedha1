import multer from 'multer';
import { config } from '../config/env.js';

const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_SIZE = Math.min(config.uploadMaxFileSizeBytes, MAX_UPLOAD_BYTES);

export const reportUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SIZE, files: 1, fields: 20, fieldSize: 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype.toLowerCase())) {
      cb(new Error('Unsupported file type. Allowed: PDF, JPEG, PNG.'));
      return;
    }
    cb(null, true);
  },
});
