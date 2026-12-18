import { Response, Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import {
  asyncHandler,
  getAuth,
  parseOrThrow,
  parsePagination,
  parsePaginationMeta,
  requireAuth,
  requireInternal,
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
import { mapAvailability, toNumber } from '../helpers.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(process.env.DOCTOR_DOC_MAX_MB ?? 10) * 1024 * 1024, files: 1 },
});

const authOnly = requireAuth;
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
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const items = await appointmentService.listMyAppointments(auth.userId);
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.post(
    '/appointments',
    authOnly,
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const body = parseOrThrow(
        z.object({
          doctorId: z.string().min(1),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          timeSlot: z.string().min(1),
          consultationMode: z.string().optional(),
          mode: z.string().optional(),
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
    asyncHandler(async (req, res) => {
      const auth = getAuth(req);
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : typeof req.body?.cancellationReason === 'string' ? req.body.cancellationReason : undefined;
      await appointmentService.cancelMyAppointment(auth.userId, req.params.id, reason);
      sendNoContent(res);
    }),
  );

  return router;
}

const registerSchema = z.object({
  fullName: z.string().min(2).max(200),
  email: z.string().email().optional(),
  mobile: z.string().min(5).max(30).optional(),
  specialization: z.string().min(2).max(150),
  qualifications: z.string().max(255).optional(),
  registrationNumber: z.string().min(3).max(100),
  experienceYears: z.coerce.number().min(0).max(80).optional(),
  hospital: z.string().max(255).optional(),
  clinicAddress: z.string().max(1000).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  languages: z.union([z.array(z.string()), z.string()]).optional(),
  bio: z.string().max(4000).optional(),
  consultationFee: z.coerce.number().min(0).optional(),
  consultationModes: z.array(z.string()).optional(),
  workingHours: z.string().max(120).optional(),
  council: z.string().max(200).optional(),
  yearOfRegistration: z.string().max(20).optional(),
  documents: z.array(z.union([z.string(), z.record(z.unknown())])).optional(),
});

const updateProfileSchema = z
  .object({
    fullName: z.string().min(2).max(200).optional(),
    email: z.string().email().optional(),
    mobile: z.string().min(5).max(30).optional(),
    avatarUrl: z.string().max(2000).nullable().optional(),
    specialization: z.string().min(2).max(150).optional(),
    qualifications: z.string().max(255).optional(),
    registrationNumber: z.string().min(3).max(100).optional(),
    experienceYears: z.coerce.number().min(0).optional(),
    hospital: z.string().max(255).optional(),
    clinicAddress: z.string().max(1000).optional(),
    city: z.string().max(100).optional(),
    state: z.string().max(100).optional(),
    languages: z.union([z.array(z.string()), z.string()]).optional(),
    bio: z.string().max(4000).optional(),
    consultationFee: z.coerce.number().min(0).optional(),
    consultationModes: z.array(z.string()).optional(),
    workingHours: z.string().max(120).optional(),
    council: z.string().max(200).optional(),
    yearOfRegistration: z.string().max(20).optional(),
  })
  .passthrough();

function normalizeProfilePatch(patch: Record<string, any>) {
  const result = { ...patch };
  if (typeof result.languages === 'string') {
    result.languages = result.languages
      .split(',')
      .map((item: string) => item.trim())
      .filter(Boolean);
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
      const note = typeof req.body?.note === 'string' ? req.body.note : typeof req.body === 'string' ? req.body : '';
      sendOk(res, await doctorService.resubmitVerification(getAuth(req).userId, note));
    }),
  );

  router.post(
    '/verification/documents',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      if (req.file && req.file.size > Number(process.env.DOCTOR_DOC_MAX_MB ?? 10) * 1024 * 1024) {
        throw new Error('Document exceeds allowed size.');
      }
      const body = req.body ?? {};
      const doc = {
        label: body.label ?? body.name ?? req.file?.originalname ?? 'Document',
        fileName: req.file?.originalname ?? body.fileName ?? body.file_name ?? body.name ?? 'document',
        fileUrl: body.fileUrl ?? body.file_url ?? null,
        fileType: req.file?.mimetype ?? body.fileType ?? body.file_type ?? null,
        fileSize: req.file?.size ?? (body.fileSize ? Number(body.fileSize) : null),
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
    asyncHandler(async (req, res) => sendCreated(res, await doctorService.createAvailability(getAuth(req).userId, req.body ?? {}))),
  );

  router.put(
    '/availability/:id',
    asyncHandler(async (req, res) => sendOk(res, await doctorService.updateAvailability(getAuth(req).userId, req.params.id, req.body ?? {}))),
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
      const active = typeof req.body?.active === 'boolean' ? req.body.active : undefined;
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
        z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().max(500).optional() }),
        req.body,
      );
      sendCreated(res, await doctorService.addLeave(getAuth(req).userId, body.date, body.reason ?? ''));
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
      const reason = String(req.body?.reason ?? '');
      sendOk(res, await appointmentService.rejectDoctorAppointment(getAuth(req).userId, req.params.id, reason));
    }),
  );

  router.patch(
    '/appointments/:id/reschedule',
    asyncHandler(async (req, res) => {
      sendOk(
        res,
        await appointmentService.proposeDoctorReschedule(getAuth(req).userId, req.params.id, {
          date: req.body?.date ?? req.body?.proposedDate,
          time: req.body?.time ?? req.body?.proposedTime,
          timeSlot: req.body?.timeSlot,
          note: req.body?.note ?? req.body?.rescheduleNote,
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
      const reason = String(req.body?.reason ?? req.body?.cancellationReason ?? '');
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
      const notes = String(req.body?.notes ?? '');
      sendOk(res, await appointmentService.updateDoctorAppointmentNotes(getAuth(req).userId, req.params.id, notes));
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
      const text = String(req.body?.text ?? req.body?.noteText ?? req.body?.note ?? '');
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
      sendCreated(res, await patientService.createConsultation(getAuth(req).userId, req.body ?? {}));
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
    asyncHandler(async (req, res) => sendCreated(res, await patientService.createPrescription(getAuth(req).userId, req.body ?? {}))),
  );

  router.put(
    '/prescriptions/:id',
    asyncHandler(async (req, res) => sendOk(res, await patientService.updatePrescription(getAuth(req).userId, req.params.id, req.body ?? {}))),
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
      const items = await doctorService.listNotifications(getAuth(req).userId);
      sendOk(res, items, 200, { total: items.length });
    }),
  );

  router.patch(
    '/notifications/read-all',
    asyncHandler(async (req, res) => {
      await doctorService.markAllNotificationsRead(getAuth(req).userId);
      sendNoContent(res);
    }),
  );

  router.patch(
    '/notifications/:id/read',
    asyncHandler(async (req, res) => {
      await doctorService.markNotificationRead(getAuth(req).userId, req.params.id);
      sendNoContent(res);
    }),
  );

  router.get(
    '/settings',
    asyncHandler(async (req, res) => sendOk(res, await doctorService.getSettings(getAuth(req).userId))),
  );

  router.put(
    '/settings',
    asyncHandler(async (req, res) => sendOk(res, await doctorService.updateSettings(getAuth(req).userId, req.body ?? {}))),
  );

  router.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      const userId = getAuth(req).userId;
      const [requests, appointments, patients, notifications, reports] = await Promise.all([
        appointmentService.listDoctorAppointmentRequests(userId, 'ALL').catch(() => []),
        appointmentService.listDoctorAppointments(userId, { tab: 'TODAY' }).catch(() => []),
        patientService.listPatients(userId, {}).catch(() => []),
        doctorService.listNotifications(userId).catch(() => []),
        patientService.listPatientReports(userId, {}).catch(() => []),
      ]);
      sendOk(res, {
        pendingRequests: requests.length,
        todayAppointments: appointments.length,
        totalPatients: patients.length,
        unreadNotifications: notifications.filter((item) => !item.isRead).length,
        sharedReports: reports.filter((report) => report.accessStatus === 'GRANTED').length,
      });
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

  router.get(
    '/doctors',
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
    asyncHandler(async (req, res) => sendRaw(res, await adminService.adminGetDoctor(req.params.id))),
  );

  router.patch(
    '/doctors/:id/status',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(z.object({ status: z.string().min(1), reason: z.string().optional() }), req.body);
      sendRaw(res, await adminService.adminUpdateDoctorStatus(getAuth(req).userId, req.params.id, body));
    }),
  );

  router.patch(
    '/doctors/:id/documents/:documentId/verify',
    asyncHandler(async (req, res) =>
      sendRaw(res, await adminService.adminVerifyDoctorDocument(getAuth(req).userId, req.params.id, req.params.documentId)),
    ),
  );

  router.patch(
    '/doctors/:id/notes',
    asyncHandler(async (req, res) => {
      const notes = String(req.body?.notes ?? req.body?.note ?? '');
      sendRaw(res, await adminService.adminUpdateDoctorNotes(getAuth(req).userId, req.params.id, notes));
    }),
  );

  router.get(
    '/appointments',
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
    asyncHandler(async (req, res) => sendRaw(res, await appointmentService.adminGetAppointment(req.params.id))),
  );

  router.patch(
    '/appointments/:id/status',
    asyncHandler(async (req, res) => {
      const body = parseOrThrow(z.object({ status: z.string().min(1), reason: z.string().optional() }), req.body);
      sendRaw(res, await appointmentService.adminUpdateAppointmentStatus(getAuth(req).userId, req.params.id, body));
    }),
  );

  router.patch(
    '/appointments/:id/reschedule',
    asyncHandler(async (req, res) =>
      sendRaw(res, await appointmentService.adminRescheduleAppointment(getAuth(req).userId, req.params.id, req.body ?? {})),
    ),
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
