import multer from 'multer';

const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const MAX_SIZE = Number(process.env.UPLOAD_MAX_FILE_SIZE_MB ?? 5) * 1024 * 1024;

export const reportUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SIZE, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      cb(new Error('Unsupported file type. Allowed: PDF, JPEG, PNG.'));
      return;
    }
    cb(null, true);
  },
});
