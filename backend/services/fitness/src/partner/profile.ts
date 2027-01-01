// FP1-FP4, FP17: own profile, registration, verification, gym and settings.
import { Request, Router } from 'express';
import { z } from 'zod';
import {
  asyncHandler, audit, AppError, badRequest, conflict, db, forbidden, logger, notFound, parseInput, sendCreated, sendOk,
} from '@nutrivedha/shared';
import { partner, partnerOf } from './context.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const note = (max = 2000) => z.string().trim().max(max);
const list = z.array(text(100)).max(30);
const url = z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2000)]);
const ROLE = z.enum(['GYM_OWNER', 'FITNESS_TRAINER']);

const flags = (defaults: Record<string, boolean>) => z.object(
  Object.fromEntries(Object.keys(defaults).map((k) => [k, z.boolean()]))).partial().strict();
const NOTIFY = { newAssignments: true, sessions: true, membershipRenewals: true, progressUpdates: true, announcements: true };
const PRIVACY = { publicProfile: false, showProgress: false, allowDirectContact: false };

const document = z.object({
  name: text(150), type: text(60),
  fileName: z.string().trim().max(255).regex(/^[\w .()-]+\.(pdf|png|jpe?g)$/i, 'Use a PDF, PNG or JPG file'),
  sizeBytes: z.number().int().min(1).max(5 * 1024 * 1024).optional(),
});
const gymSchema = z.object({
  name: text(200), ownerName: text(150), email: z.email(), phone: note(20), addressLine: note(255), city: note(100),
  state: note(100), pincode: note(12), description: note(), logo: url, photos: z.array(url).max(20), facilities: list,
  equipment: list, trainingPrograms: list, openingHours: note(200), foundedYear: z.number().int().min(1900).max(2100),
}).partial();
const profileSchema = z.object({
  fullName: text(150), mobile: note(20), avatar: note(2000), photoUrl: url, designation: note(150), bio: note(),
  languages: list, experienceYears: z.number().int().min(0).max(70), specializations: list, certifications: note(),
  trainingModes: list, trainingFees: note(200), availability: note(500), trainingPreferences: list,
  privacy: flags(PRIVACY), notificationPreferences: flags(NOTIFY),
});
const registration = z.object({
  role: ROLE, fullName: text(150), email: z.string().trim().toLowerCase().pipe(z.email()),
  mobile: z.string().trim().regex(/^\+?\d{10,15}$/), password: z.string().min(8).max(72)
    .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), 'Use upper case, lower case and a number'),
  gym: gymSchema.optional(), documents: z.array(document).max(10).default([]),
}).refine((b) => b.role !== 'GYM_OWNER' || b.gym?.name, { message: 'Gym details are required.', path: ['gym', 'name'] });

const docStatus = (verified: boolean) => (verified ? 'Approved' : 'Submitted');
const documents = async (profileId: string) => (await db.many<any>(
  `SELECT * FROM fitness_partner_documents WHERE provider_id = $1 ORDER BY uploaded_at`, [profileId]))
  .map((d) => ({ id: d.id, name: d.label, type: d.doc_type, uploadedAt: d.uploaded_at, status: docStatus(d.verified) }));

async function me(profileId: string) {
  const r = await db.one<any>(
    `SELECT p.*, t.id AS trainer_id FROM fitness_partner_profiles p
       LEFT JOIN fitness_trainers t ON t.user_id = p.user_id WHERE p.id = $1`, [profileId]);
  const d = r.details;
  return {
    designation: '', bio: '', languages: [], avatar: '', ...d,
    id: r.id, role: r.role, fullName: r.full_name, email: r.email, mobile: r.mobile, experienceYears: r.experience_years,
    linkedTrainerId: r.trainer_id ?? undefined, privacy: { ...PRIVACY, ...d.privacy },
    notificationPreferences: { ...NOTIFY, ...d.notificationPreferences },
    verificationStatus: r.status === 'INACTIVE' ? 'SUSPENDED' : r.status, verificationRemarks: r.remarks,
    documents: await documents(r.id),
  };
}

async function gym(userId: string, profileId: string) {
  const r = await db.one<any>(
    `SELECT g.*, p.status, p.remarks, p.full_name, p.email, p.mobile FROM gyms g
       JOIN fitness_partner_profiles p ON p.user_id = g.owner_user_id WHERE g.owner_user_id = $1`, [userId]);
  if (!r) throw notFound('Gym not found.');
  return {
    ownerName: r.full_name, email: r.email, phone: r.mobile, addressLine: '', city: '', state: '', pincode: '', description: '',
    photos: [], facilities: [], equipment: [], trainingPrograms: [], openingHours: '', foundedYear: 2000, ...r.details,
    id: r.id, name: r.name, verificationStatus: r.status, verificationRemarks: r.remarks, documents: await documents(profileId),
  };
}

/** The Auth service owns credentials; this service never stores a password. */
async function createAccount(body: { fullName: string; email: string; mobile: string; password: string }): Promise<string> {
  const base = (process.env.AUTH_SERVICE_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
  const response = await fetch(`${base}/internal/auth/accounts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-service-token': process.env.INTERNAL_SERVICE_TOKEN ?? '' },
    body: JSON.stringify({ fullName: body.fullName, email: body.email, phone: body.mobile, password: body.password, role: 'FITNESS_PARTNER' }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (response?.status === 409) throw conflict('An account with this email or phone already exists.');
  if (!response?.ok) {
    logger.error('auth account creation failed', { status: response?.status });
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Registration is temporarily unavailable.');
  }
  return ((await response.json()) as { data: { id: string } }).data.id;
}

const record = (req: Request, actorId: string, action: string, targetId: string) => audit({
  actorId, actorRole: 'FITNESS_PARTNER', action, targetType: 'fitness_partner', targetId, description: action, ip: req.ip,
});

export function profileRouter(): Router {
  const router = Router();

  router.post('/register', asyncHandler(async (req, res) => {
    const body = parseInput(registration, req.body);
    const userId = await createAccount(body);
    const profileId = await db.transaction(async (client) => {
      const made = await client.query(
        `INSERT INTO fitness_partner_profiles (user_id, role, full_name, business_name, email, mobile, city, state)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [userId, body.role, body.fullName, body.gym?.name ?? null, body.email, body.mobile, body.gym?.city ?? '', body.gym?.state ?? '']);
      const id = made.rows[0].id as string;
      if (body.role === 'GYM_OWNER') {
        const { name, ...details } = body.gym!;
        await client.query(`INSERT INTO gyms (owner_user_id, name, details) VALUES ($1,$2,$3)`, [userId, name, JSON.stringify(details)]);
      }
      for (const d of body.documents) {
        await client.query(`INSERT INTO fitness_partner_documents (provider_id, label, doc_type, file_name) VALUES ($1,$2,$3,$4)`,
          [id, d.name, d.type, d.fileName]);
      }
      return id;
    });
    await record(req, userId, 'FITNESS_PARTNER_REGISTER', profileId);
    sendCreated(res, await me(profileId));
  }));

  router.get('/me', ...partner, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    if (req.query.role && req.query.role !== p.role) throw forbidden('This account has a different partner role.');
    sendOk(res, await me(p.profileId));
  }));

  async function update(profileId: string, input: Partial<z.infer<typeof profileSchema>>) {
    const { fullName, mobile, experienceYears, ...details } = input;
    await db.query(
      `UPDATE fitness_partner_profiles SET full_name = COALESCE($2, full_name), mobile = COALESCE($3, mobile),
         experience_years = COALESCE($4, experience_years), specialty = COALESCE($5, specialty), details = details || $6::jsonb
       WHERE id = $1`,
      [profileId, fullName ?? null, mobile ?? null, experienceYears ?? null, details.specializations?.[0] ?? null, JSON.stringify(details)]);
  }

  // Unknown keys (role, linkedTrainerId, verificationStatus) are dropped by the schema.
  router.put('/me', ...partner, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    await update(p.profileId, parseInput(profileSchema.partial(), req.body));
    sendOk(res, await me(p.profileId));
  }));

  router.get('/settings', ...partner, asyncHandler(async (req, res) => {
    const current = await me(partnerOf(req).profileId);
    sendOk(res, { notificationPreferences: current.notificationPreferences, privacy: current.privacy,
      trainingPreferences: (current as any).trainingPreferences ?? [] });
  }));
  router.put('/settings', ...partner, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    const input = parseInput(profileSchema.pick({ notificationPreferences: true, privacy: true, trainingPreferences: true }).partial().strict(), req.body);
    // Merge each group so that unspecified switches keep their value.
    const current = await me(p.profileId);
    await update(p.profileId, {
      ...input,
      ...(input.privacy && { privacy: { ...current.privacy, ...input.privacy } }),
      ...(input.notificationPreferences && { notificationPreferences: { ...current.notificationPreferences, ...input.notificationPreferences } }),
    });
    const next = await me(p.profileId);
    sendOk(res, { notificationPreferences: next.notificationPreferences, privacy: next.privacy,
      trainingPreferences: (next as any).trainingPreferences ?? [] });
  }));

  const verification = async (profileId: string) => {
    const current = await me(profileId);
    const steps = [true, current.documents.length > 0, !['PENDING', 'NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS'].includes(current.verificationStatus),
      current.verificationStatus === 'APPROVED'];
    return {
      status: current.verificationStatus, remarks: current.verificationRemarks, documents: current.documents,
      progress: Math.round((steps.filter(Boolean).length / steps.length) * 100),
    };
  };
  router.get('/verification', ...partner, asyncHandler(async (req, res) => sendOk(res, await verification(partnerOf(req).profileId))));

  // Only file details are stored: the project has no file storage service yet.
  router.post('/verification/documents', ...partner, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    const d = parseInput(document, req.body);
    if (['SUSPENDED', 'INACTIVE'].includes(p.status)) throw conflict('Documents cannot be added to a suspended account.');
    await db.query(`INSERT INTO fitness_partner_documents (provider_id, label, doc_type, file_name) VALUES ($1,$2,$3,$4)`,
      [p.profileId, d.name, d.type, d.fileName]);
    await db.query(`UPDATE fitness_partner_profiles SET status = 'PENDING' WHERE id = $1 AND status IN ('NOT_SUBMITTED','ADDITIONAL_DOCUMENTS')`,
      [p.profileId]);
    sendCreated(res, await verification(p.profileId));
  }));

  router.post('/verification/send-for-review', ...partner, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    const has = await db.one(`SELECT 1 FROM fitness_partner_documents WHERE provider_id = $1 LIMIT 1`, [p.profileId]);
    if (!has) throw badRequest('Upload at least one document first.');
    const moved = await db.one(
      `UPDATE fitness_partner_profiles SET status = 'UNDER_REVIEW'
        WHERE id = $1 AND status IN ('PENDING','ADDITIONAL_DOCUMENTS') RETURNING id`, [p.profileId]);
    if (!moved) throw conflict(`An application that is ${p.status} cannot be sent for review.`);
    await record(req, p.userId, 'FITNESS_PARTNER_SEND_FOR_REVIEW', p.profileId);
    sendOk(res, await verification(p.profileId));
  }));

  router.get('/gym', ...partner, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    if (p.role !== 'GYM_OWNER') throw forbidden('Only gym owners have a gym profile.');
    sendOk(res, await gym(p.userId, p.profileId));
  }));
  router.put('/gym', ...partner, asyncHandler(async (req, res) => {
    const p = partnerOf(req);
    if (p.role !== 'GYM_OWNER') throw forbidden('Only gym owners have a gym profile.');
    const { name, ...details } = parseInput(gymSchema, req.body);
    const done = await db.one(`UPDATE gyms SET name = COALESCE($2, name), details = details || $3::jsonb WHERE owner_user_id = $1 RETURNING id`,
      [p.userId, name ?? null, JSON.stringify(details)]);
    if (!done) throw notFound('Gym not found.');
    await record(req, p.userId, 'GYM_UPDATE', p.profileId);
    sendOk(res, await gym(p.userId, p.profileId));
  }));

  return router;
}
