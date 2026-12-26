import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import {
  asyncHandler,
  badRequest,
  getAuth,
  parseOrThrow,
  parsePagination,
  parsePaginationMeta,
  requireAuth,
  requireInternal,
  requirePermission,
  requireRole,
  sendCreated,
  sendNoContent,
  sendOk,
  sendRaw,
} from '@nutrivedha/shared';
import * as doctorService from '../services/doctor.service.js';
import * as appointmentService from '../services/appointment.service.js';
import * as patientService from '../services/patient.service.js';
import * as adminService from '../services/admin.service.js';
import { mapAvailability, parseConsultationMode, toNumber } from '../helpers.js';
import { config } from '../config/env.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.doctorDocMaxBytes, files: 1 },
});

function uploadDoctorDocument(req: Request, res: Response, next: NextFunction) {
  upload.single('file')(req, res, (error?: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      next(badRequest(`Document exceeds allowed size of ${config.doctorDocMaxMb}MB.`));
      return;
    }
    next(error);
  });
}

const authOnly = requireAuth;
const userRole = requireRole('USER');
const doctorRole = requireRole('DOCTOR');
const adminRole = requireRole('ADMIN', 'SUPER_ADMIN');

export function createPublicTelemedicineRouter(): Router {
  const router = Router();

  router.get(
    '/doctors',
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>);
      const result = await appointmentService.listDoctors({
        query: typeof req.query.query === 'string' ? req.query.query : typeof req.query.search === 'string' ? req.query.search : undefined,
        specialization: typeof req.query.specialization === 'string' ? req.query.specialization : undefined,
        sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
        page,
        limit,
        offset,
      });
      sendOk(res, result.items, 200, parsePaginationMeta(result.total, page, limit));
    }),
  );

  router.get(
    '/doctors/:id',
    asyncHandler(async (req, res) => {
      sendOk(res, await appointmentService.getDoctorPublic(req.params.id));
    }),
  );

  router.get(
    '/appointments/my',
    authOnly,
    userRole,
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>, {
        page: 1,
        limit: 50,
        maxLimit: 100,
      });
      const result = await appointmentService.listMyAppointments(auth.userId, {
        status: req.query.status,
        tab: req.query.tab,
        filter: req.query.filter,
        sort: req.query.sort ?? req.query.sortBy ?? req.query.order,
        from: req.query.from,
        to: req.query.to,
        page,
        limit,
        offset,
      });
      sendOk(res, result.items, 200, parsePaginationMeta(result.total, page, limit));
    }),
  );

  router.post(
    '/appointments',
    authOnly,
    userRole,
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(
        z.object({
          doctorId: z.string().min(1),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          timeSlot: z.string().min(1).max(60),
          consultationMode: z.string().max(50).optional(),
          mode: z.string().max(50).optional(),
          notes: z.string().max(2000).optional(),
        }),
        req.body,
      );
      const created = await appointmentService.bookAppointment(auth.userId, body);
      sendCreated(res, created);
    }),
  );

  router.post(
    '/appointments/:id/cancel',
    authOnly,
    userRole,
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(
        z.object({
          reason: z.string().max(1000).optional(),
          cancellationReason: z.string().max(1000).optional(),
        }),
        req.body ?? {},
      );
      const reason = body.reason ?? body.cancellationReason;
      const updated = await appointmentService.cancelMyAppointment(auth.userId, req.params.id, reason);
      sendOk(res, updated);
    }),
  );

  return router;
}

const numericInput = z.preprocess((value) => {
  if (typeof value === 'string') return value.trim() === '' ? value : Number(value);
  return value;
}, z.number().finite());
const experienceYearsSchema = numericInput.refine(
  (value) => Number.isInteger(value) && value >= 0,
  'experienceYears must be an integer greater than or equal to 0.',
);
const consultationFeeSchema = numericInput.refine(
  (value) => value >= 0,
  'consultationFee must be greater than or equal to 0.',
);
const emailSchema = z.string().trim().email().max(255);
const mobileSchema = z
  .string()
  .trim()
  .min(7)
  .max(30)
  .regex(/^[+0-9()\-\s]+$/, 'mobile must contain a valid phone number.')
  .refine((value) => {
    const digits = value.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 15;
  }, 'mobile must contain 7 to 15 digits.');
const avatarUrlSchema = z
  .string()
  .trim()
  .max(2_000_000)
  .refine(
    (value) =>
      value === '' ||
      /^https?:\/\//i.test(value) ||
      /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(value),
    'avatarUrl must be an http(s) URL, an image data URL, or empty.',
  );
const consultationModeSchema = z.string().trim().min(1).max(50).transform((value, ctx) => {
  try {
    return parseConsultationMode(value);
  } catch {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'consultationModes may only contain VIDEO, IN_PERSON, CHAT, or supported aliases.',
    });
    return z.NEVER;
  }
});
const consultationModesSchema = z
  .array(consultationModeSchema)
  .min(1)
  .max(3)
  .transform((modes) => Array.from(new Set(modes)));
const languagesSchema = z.union([
  z.string().trim().max(2000),
  z.array(z.string().trim().min(1).max(100)).max(50),
]);

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(200),
  email: emailSchema.optional(),
  mobile: mobileSchema.optional(),
  avatarUrl: avatarUrlSchema.optional(),
  specialization: z.string().trim().min(2).max(150),
  qualifications: z.string().trim().max(255).optional(),
  registrationNumber: z.string().trim().min(3).max(100),
  experienceYears: experienceYearsSchema.optional(),
  hospital: z.string().trim().max(255).optional(),
  clinicAddress: z.string().trim().max(1000).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  languages: languagesSchema.optional(),
  bio: z.string().trim().max(4000).optional(),
  consultationFee: consultationFeeSchema.optional(),
  consultationModes: consultationModesSchema.optional(),
  workingHours: z.string().trim().max(120).optional(),
  council: z.string().trim().max(200).optional(),
  yearOfRegistration: z.string().trim().max(20).optional(),
  documents: z
    .array(z.union([z.string().trim().min(1).max(200), z.record(z.string(), z.unknown())]))
    .max(50)
    .optional(),
});

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(200).optional(),
  email: emailSchema.optional(),
  mobile: mobileSchema.optional(),
  avatarUrl: avatarUrlSchema.nullable().optional(),
  specialization: z.string().trim().min(2).max(150).optional(),
  qualifications: z.string().trim().max(255).optional(),
  registrationNumber: z.string().trim().min(3).max(100).optional(),
  experienceYears: experienceYearsSchema.optional(),
  hospital: z.string().trim().max(255).optional(),
  clinicAddress: z.string().trim().max(1000).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  languages: languagesSchema.optional(),
  bio: z.string().trim().max(4000).optional(),
  consultationFee: consultationFeeSchema.optional(),
  consultationModes: consultationModesSchema.optional(),
  workingHours: z.string().trim().max(120).optional(),
  council: z.string().trim().max(200).optional(),
  yearOfRegistration: z.string().trim().max(20).optional(),
});

const optionalTime = z.string().max(20);
const availabilityBodySchema = z.object({
  day: z.string().max(20).optional(),
  dayOfWeek: z.string().max(20).optional(),
  day_of_week: z.string().max(20).optional(),
  start: optionalTime.optional(),
  startTime: optionalTime.optional(),
  start_time: optionalTime.optional(),
  end: optionalTime.optional(),
  endTime: optionalTime.optional(),
  end_time: optionalTime.optional(),
  breakStart: optionalTime.nullable().optional(),
  break_start: optionalTime.nullable().optional(),
  breakEnd: optionalTime.nullable().optional(),
  break_end: optionalTime.nullable().optional(),
  mode: z.string().max(30).optional(),
  slotMinutes: z.coerce.number().int().min(5).max(240).optional(),
  slot_minutes: z.coerce.number().int().min(5).max(240).optional(),
  active: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

const rescheduleProposalSchema = z.object({
  date: z.string().max(20).optional(),
  proposedDate: z.string().max(20).optional(),
  time: z.string().max(20).optional(),
  proposedTime: z.string().max(20).optional(),
  timeSlot: z.string().max(20).optional(),
  note: z.string().max(1000).optional(),
  rescheduleNote: z.string().max(1000).optional(),
});

const medicationSchema = z.object({
  name: z.string().max(200),
  dosage: z.string().max(120),
  frequency: z.string().max(120).optional(),
  duration: z.string().max(120).optional(),
  instructions: z.string().max(1000).optional(),
});

const consultationSchema = z.object({
  appointmentId: z.string().max(64).optional(),
  appointmentRef: z.string().max(100).optional(),
  summary: z.string().min(1).max(20000),
  notes: z.string().max(20000).optional(),
  followUp: z.string().max(2000).optional(),
  prescriptionRef: z.string().max(100).optional(),
  mode: z.string().max(30).optional(),
  date: z.string().max(20).optional(),
});

const prescriptionCreateSchema = z.object({
  patientId: z.string().min(1).max(64),
  diagnosis: z.string().min(1).max(4000),
  medicines: z.array(medicationSchema).min(1).max(50),
  status: z.string().max(30).optional(),
  date: z.string().max(20).optional(),
  consultationId: z.string().max(64).optional(),
  consultationRef: z.string().max(100).optional(),
  advice: z.string().max(4000).optional(),
  followUp: z.string().max(500).optional(),
  notes: z.string().max(4000).optional(),
});

const prescriptionUpdateSchema = prescriptionCreateSchema.partial();

const doctorSettingsSchema = z.object({
  emailNotifications: z.boolean().optional(),
  smsNotifications: z.boolean().optional(),
  pushNotifications: z.boolean().optional(),
  appointmentReminders: z.boolean().optional(),
  autoAcceptAppointments: z.boolean().optional(),
  defaultMode: consultationModeSchema.optional(),
  slotDurationMinutes: z.coerce.number().int().min(10).max(120).optional(),
  bufferMinutes: z.coerce.number().int().min(0).max(60).optional(),
  shareProfilePublicly: z.boolean().optional(),
  allowPatientReports: z.boolean().optional(),
  showFee: z.boolean().optional(),
});

function normalizeProfilePatch(patch: Record<string, any>) {
  const result = { ...patch };
  if (typeof result.languages === 'string') {
    result.languages = result.languages
      .split(',')
      .map((item: string) => item.trim())
      .filter(Boolean);
  } else if (Array.isArray(result.languages)) {
    result.languages = result.languages.map((item: string) => item.trim()).filter(Boolean);
  }
  return result;
}

export function createDoctorRouter(): Router {
  const router = Router();
  router.use(authOnly, doctorRole);

  router.get(
    '/profile',
    asyncHandler(async (req, res) => sendOk(res, await doctorService.getProfile(getAuth(req).userId))),
  );

  router.put(
    '/profile',
    asyncHandler(async (req, res) => {
      const body = normalizeProfilePatch(parseOrThrow(updateProfileSchema, req.body ?? {}));
      sendOk(res, await doctorService.updateProfile(getAuth(req).userId, body));
    }),
  );

  router.post(
    '/register',
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(registerSchema, req.body);
      sendCreated(res, await doctorService.registerDoctor(auth.userId, auth.email, body));
    }),
  );

  router.get(
    '/verification',
    asyncHandler(async (req, res) => sendOk(res, await doctorService.getVerification(getAuth(req).userId))),
  );

  router.post(
    '/verification/resubmit',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(z.object({ note: z.string().max(2000).optional() }), req.body ?? {});
      const note = body.note ?? '';
      sendOk(res, await doctorService.resubmitVerification(getAuth(req).userId, note));
    }),
  );

  router.post(
    '/verification/documents',
    uploadDoctorDocument,
    asyncHandler(async (req, res) => {
      const body = req.body ?? {};
      const doc = {
        label: body.label ?? body.name ?? req.file?.originalname ?? 'Document',
        fileName: req.file?.originalname ?? body.fileName ?? body.file_name ?? body.name ?? 'document',
        fileUrl: body.fileUrl ?? body.file_url ?? null,
        fileType: req.file?.mimetype ?? body.fileType ?? body.file_type ?? null,
        fileSize: req.file?.size ?? (body.fileSize ? Number(body.fileSize) : null),
        file: req.file,
      };
      sendCreated(res, await doctorService.addDocument(getAuth(req).userId, doc));
    }),
  );

  router.get(
    '/availability',
    asyncHandler(async (req, res) => {
      const items = await doctorService.listAvailability(getAuth(req).userId);
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/availability',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(availabilityBodySchema, req.body);
      sendCreated(res, await doctorService.createAvailability(getAuth(req).userId, body));
    }),
  );

  router.put(
    '/availability/:id',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(availabilityBodySchema, req.body);
      sendOk(res, await doctorService.updateAvailability(getAuth(req).userId, req.params.id, body));
    }),
  );

  router.delete(
    '/availability/:id',
    asyncHandler(async (req, res) => {
      await doctorService.deleteAvailability(getAuth(req).userId, req.params.id);
      sendNoContent(res);
    }),
  );

  router.patch(
    '/availability/:id/toggle',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(
        z.object({ active: z.boolean().optional(), isActive: z.boolean().optional() }),
        req.body ?? {},
      );
      const active = body.active ?? body.isActive;
      sendOk(res, await doctorService.toggleAvailability(getAuth(req).userId, req.params.id, active));
    }),
  );

  router.get(
    '/leaves',
    asyncHandler(async (req, res) => {
      const items = await doctorService.listLeaves(getAuth(req).userId);
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/leaves',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(
        z.object({
          leaveDate: z.string().max(20).optional(),
          date: z.string().max(20).optional(),
          reason: z.string().max(500).nullable().optional(),
        }),
        req.body ?? {},
      );
      const leaveDate = body.leaveDate ?? body.date ?? '';
      sendCreated(res, await doctorService.addLeave(getAuth(req).userId, leaveDate, body.reason ?? ''));
    }),
  );

  router.delete(
    '/leaves/:id',
    asyncHandler(async (req, res) => {
      await doctorService.deleteLeave(getAuth(req).userId, req.params.id);
      sendNoContent(res);
    }),
  );

  router.get(
    '/appointment-requests',
    asyncHandler(async (req, res) => {
      const tab = typeof req.query.tab === 'string' ? req.query.tab : 'ALL';
      const items = await appointmentService.listDoctorAppointmentRequests(getAuth(req).userId, tab);
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.get(
    '/appointments',
    asyncHandler(async (req, res) => {
      const items = await appointmentService.listDoctorAppointments(getAuth(req).userId, {
        tab: typeof req.query.tab === 'string' ? req.query.tab : undefined,
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.patch(
    '/appointments/:id/accept',
    asyncHandler(async (req, res) => sendOk(res, await appointmentService.acceptDoctorAppointment(getAuth(req).userId, req.params.id))),
  );

  router.patch(
    '/appointments/:id/reject',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(z.object({ reason: z.string().max(1000) }), req.body);
      sendOk(res, await appointmentService.rejectDoctorAppointment(getAuth(req).userId, req.params.id, body.reason));
    }),
  );

  router.patch(
    '/appointments/:id/reschedule',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(rescheduleProposalSchema, req.body);
      sendOk(
        res,
        await appointmentService.proposeDoctorReschedule(getAuth(req).userId, req.params.id, {
          date: body.date ?? body.proposedDate,
          time: body.time ?? body.proposedTime,
          timeSlot: body.timeSlot,
          note: body.note ?? body.rescheduleNote,
        }),
      );
    }),
  );

  router.patch(
    '/appointments/:id/accept-reschedule',
    asyncHandler(async (req, res) => sendOk(res, await appointmentService.acceptDoctorReschedule(getAuth(req).userId, req.params.id))),
  );

  router.patch(
    '/appointments/:id/cancel',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(
        z.object({ reason: z.string().max(1000).optional(), cancellationReason: z.string().max(1000).optional() }),
        req.body ?? {},
      );
      const reason = body.reason ?? body.cancellationReason ?? '';
      sendOk(res, await appointmentService.cancelDoctorAppointment(getAuth(req).userId, req.params.id, reason));
    }),
  );

  router.patch(
    '/appointments/:id/complete',
    asyncHandler(async (req, res) => sendOk(res, await appointmentService.completeDoctorAppointment(getAuth(req).userId, req.params.id))),
  );

  router.patch(
    '/appointments/:id/notes',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(z.object({ notes: z.string().max(5000) }), req.body);
      sendOk(res, await appointmentService.updateDoctorAppointmentNotes(getAuth(req).userId, req.params.id, body.notes));
    }),
  );

  router.get(
    '/patients',
    asyncHandler(async (req, res) => {
      const items = await patientService.listPatients(getAuth(req).userId, {
        accessFilter: typeof req.query.accessFilter === 'string' ? req.query.accessFilter : typeof req.query.access === 'string' ? req.query.access : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.get(
    '/patients/:id',
    asyncHandler(async (req, res) => sendOk(res, await patientService.getPatient(getAuth(req).userId, req.params.id))),
  );

  router.get(
    '/patients/:id/notes',
    asyncHandler(async (req, res) => {
      const items = await patientService.listPatientNotes(getAuth(req).userId, req.params.id);
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/patients/:id/notes',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(
        z.object({
          text: z.string().max(10000).optional(),
          noteText: z.string().max(10000).optional(),
          note: z.string().max(10000).optional(),
        }),
        req.body ?? {},
      );
      const text = body.text ?? body.noteText ?? body.note ?? '';
      sendCreated(res, await patientService.addPatientNote(getAuth(req).userId, req.params.id, text));
    }),
  );

  router.get(
    '/patient-reports',
    asyncHandler(async (req, res) => {
      const items = await patientService.listPatientReports(getAuth(req).userId, {
        patientId: typeof req.query.patientId === 'string' ? req.query.patientId : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
      });
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.get(
    '/patient-reports/:id/download',
    asyncHandler(async (req, res) => {
      const file = await patientService.downloadPatientReport(getAuth(req).userId, req.params.id);
      const safeName = file.fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'report';
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.setHeader('Content-Length', String(file.buffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(file.buffer);
    }),
  );

  router.get(
    '/consultations',
    asyncHandler(async (req, res) => {
      const items = await patientService.listConsultations(
        getAuth(req).userId,
        typeof req.query.patientId === 'string' ? req.query.patientId : undefined,
      );
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/consultations',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(consultationSchema, req.body);
      sendCreated(res, await patientService.createConsultation(getAuth(req).userId, body));
    }),
  );

  router.get(
    '/prescriptions',
    asyncHandler(async (req, res) => {
      const items = await patientService.listPrescriptions(
        getAuth(req).userId,
        typeof req.query.patientId === 'string' ? req.query.patientId : undefined,
      );
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/prescriptions',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(prescriptionCreateSchema, req.body);
      sendCreated(res, await patientService.createPrescription(getAuth(req).userId, body));
    }),
  );

  router.put(
    '/prescriptions/:id',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(prescriptionUpdateSchema, req.body ?? {});
      sendOk(res, await patientService.updatePrescription(getAuth(req).userId, req.params.id, body));
    }),
  );

  router.delete(
    '/prescriptions/:id',
    asyncHandler(async (req, res) => {
      await patientService.deletePrescription(getAuth(req).userId, req.params.id);
      sendNoContent(res);
    }),
  );

  router.patch(
    '/prescriptions/:id/complete',
    asyncHandler(async (req, res) => sendOk(res, await patientService.completePrescription(getAuth(req).userId, req.params.id))),
  );

  router.get(
    '/notifications',
    asyncHandler(async (req, res) => {
      const items = await doctorService.listNotifications(
        getAuth(req).userId,
        req.query as Record<string, unknown>,
        String(req.headers.authorization ?? ''),
      );
      sendOk(res, items, 200, {
        total: items.length,
        unreadCount: items.filter((item) => !item.isRead).length,
      });
    }),
  );

  router.patch(
    '/notifications/read-all',
    asyncHandler(async (req, res) => {
      await doctorService.markAllNotificationsRead(
        getAuth(req).userId,
        String(req.headers.authorization ?? ''),
      );
      sendNoContent(res);
    }),
  );

  router.patch(
    '/notifications/:id/read',
    asyncHandler(async (req, res) => {
      await doctorService.markNotificationRead(
        getAuth(req).userId,
        req.params.id,
        String(req.headers.authorization ?? ''),
      );
      sendNoContent(res);
    }),
  );

  router.get(
    '/settings',
    asyncHandler(async (req, res) => sendOk(res, await doctorService.getSettings(getAuth(req).userId))),
  );

  router.put(
    '/settings',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(doctorSettingsSchema, req.body ?? {});
      sendOk(res, await doctorService.updateSettings(getAuth(req).userId, body));
    }),
  );

  router.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      sendOk(
        res,
        await doctorService.getDashboard(
          getAuth(req).userId,
          String(req.headers.authorization ?? ''),
        ),
      );
    }),
  );

  router.get(
    '/audit-logs',
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>);
      const result = await doctorService.listAuditLogs(getAuth(req).userId, {
        page,
        limit,
        offset,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
      });
      sendOk(res, result.items, 200, parsePaginationMeta(result.total, page, limit));
    }),
  );

  return router;
}

export function createAdminTelemedicineRouter(): Router {
  const router = Router();
  router.use(authOnly, adminRole);

  const doctorGovernanceReadPermission = requirePermission(
    'doctors:read',
    'providers:read',
    'doctors:verify',
    'providers:verify',
    'doctors:write',
    'providers:write',
  );
  const doctorGovernanceWritePermission = requirePermission(
    'doctors:verify',
    'providers:verify',
    'doctors:write',
    'providers:write',
  );
  const appointmentAdminReadPermission = requirePermission(
    'appointments:read',
    'appointments:write',
    'appointments:manage',
    'appointments:view',
    'appointments:update',
    'appointments:edit',
    'appointments:reschedule',
    'appointments:cancel',
    'doctors:read',
    'providers:read',
  );
  const appointmentAdminWritePermission = requirePermission(
    'appointments:write',
    'appointments:manage',
    'appointments:update',
    'appointments:edit',
    'appointments:reschedule',
    'appointments:cancel',
  );

  router.get(
    '/doctors',
    doctorGovernanceReadPermission,
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>);
      const result = await adminService.adminListDoctors({
        search: typeof req.query.search === 'string' ? req.query.search : typeof req.query.query === 'string' ? req.query.query : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        page,
        limit,
        offset,
      });
      sendRaw(res, {
        data: result.items,
        total: result.total,
        page,
        pageSize: limit,
        totalPages: Math.ceil(result.total / limit),
      });
    }),
  );

  router.get(
    '/doctors/:id',
    doctorGovernanceReadPermission,
    asyncHandler(async (req, res) => sendRaw(res, await adminService.adminGetDoctor(req.params.id))),
  );

  const adminDoctorStatusUpdateSchema = z.object({
    status: z
      .string()
      .trim()
      .min(1)
      .max(30)
      .transform((value) => value.toUpperCase())
      .pipe(z.enum(['APPROVED', 'REJECTED', 'SUSPENDED'])),
    reason: z.string().trim().max(2000).optional(),
  });

  router.patch(
    '/doctors/:id/status',
    doctorGovernanceWritePermission,
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(adminDoctorStatusUpdateSchema, req.body);
      sendRaw(res, await adminService.adminUpdateDoctorStatus(getAuth(req).userId, req.params.id, body));
    }),
  );

  const adminDoctorDocumentVerifySchema = z.object({
    verified: z.boolean().optional(),
    remarks: z.string().trim().max(2000).optional(),
    remark: z.string().trim().max(2000).optional(),
    note: z.string().trim().max(2000).optional(),
  });

  router.patch(
    '/doctors/:id/documents/:documentId/verify',
    doctorGovernanceWritePermission,
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(adminDoctorDocumentVerifySchema, req.body ?? {});
      const remarks = body.remarks ?? body.remark ?? body.note;
      sendRaw(
        res,
        await adminService.adminVerifyDoctorDocument(getAuth(req).userId, req.params.id, req.params.documentId, {
          verified: body.verified,
          remarks,
        }),
      );
    }),
  );

  const adminDoctorNotesSchema = z
    .object({
      notes: z.string().max(10000).optional(),
      note: z.string().max(10000).optional(),
    })
    .refine((value) => typeof value.notes === 'string' || typeof value.note === 'string', {
      message: 'notes is required.',
    });

  router.patch(
    '/doctors/:id/notes',
    doctorGovernanceWritePermission,
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(adminDoctorNotesSchema, req.body ?? {});
      const notes = body.notes ?? body.note ?? '';
      sendRaw(res, await adminService.adminUpdateDoctorNotes(getAuth(req).userId, req.params.id, notes));
    }),
  );

  router.get(
    '/appointments',
    appointmentAdminReadPermission,
    asyncHandler(async (req, res) => {
      const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>);
      const result = await appointmentService.adminListAppointments({
        search: typeof req.query.search === 'string' ? req.query.search : typeof req.query.query === 'string' ? req.query.query : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        mode: typeof req.query.mode === 'string' ? req.query.mode : undefined,
        page,
        limit,
        offset,
      });
      sendRaw(res, {
        data: result.items,
        total: result.total,
        page,
        pageSize: limit,
        totalPages: Math.ceil(result.total / limit),
      });
    }),
  );

  router.get(
    '/appointments/:id',
    appointmentAdminReadPermission,
    asyncHandler(async (req, res) => sendRaw(res, await appointmentService.adminGetAppointment(req.params.id))),
  );

  router.patch(
    '/appointments/:id/status',
    appointmentAdminWritePermission,
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(
        z.object({
          status: z.string().trim().min(1).max(40),
          reason: z.string().trim().max(1000).optional(),
        }),
        req.body ?? {},
      );
      sendRaw(res, await appointmentService.adminUpdateAppointmentStatus(getAuth(req).userId, req.params.id, body));
    }),
  );

  router.patch(
    '/appointments/:id/reschedule',
    appointmentAdminWritePermission,
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(
        z.object({
          date: z.string().max(20).optional(),
          time: z.string().max(20).optional(),
          timeSlot: z.string().max(20).optional(),
          scheduledAt: z.string().max(64).optional(),
          reason: z.string().trim().max(1000).optional(),
        }),
        req.body ?? {},
      );
      sendRaw(res, await appointmentService.adminRescheduleAppointment(getAuth(req).userId, req.params.id, body));
    }),
  );

  return router;
}

export function createInternalTelemedicineRouter(): Router {
  const router = Router();

  const upcoming = asyncHandler(async (req, res) => {
    const userId = String(req.query.userId ?? '');
    const items = await appointmentService.listUpcomingForUserInternal(userId);
    sendOk(res, items, 200, { total: items.length });
  });

  router.get('/telemedicine/appointments/upcoming', requireInternal, upcoming);
  router.get('/appointments/upcoming', requireInternal, upcoming);

  return router;
}

export { mapAvailability, toNumber };
