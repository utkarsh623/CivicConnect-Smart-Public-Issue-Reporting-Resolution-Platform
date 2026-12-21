import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ISSUE_CATEGORIES, type IssueCategory, type IssueStatus } from '@civicconnect/shared';
import { notFound } from '../../lib/errors.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { IssueModel, type IssueDocument } from '../issues/issue.model.js';

const CATEGORY_METADATA: Record<IssueCategory, { name: string; description: string }> = {
  ROADS_POTHOLES: {
    name: 'Roads & Potholes',
    description: 'Damaged road surfaces, potholes, broken footpaths, and cave-ins.',
  },
  STREETLIGHTS: {
    name: 'Streetlights',
    description: 'Non-functional streetlights, exposed wiring, or dark public stretches.',
  },
  WATER_SUPPLY: {
    name: 'Water Supply',
    description: 'Broken drinking-water pipes, leaks, contamination, or supply outages.',
  },
  DRAINAGE_SEWAGE: {
    name: 'Drainage & Sewage',
    description: 'Overflowing drains, blocked culverts, sewage leaks, or open manholes.',
  },
  WASTE_SANITATION: {
    name: 'Waste & Sanitation',
    description: 'Uncollected garbage, illegal dumping, or overflowing public bins.',
  },
  PUBLIC_SAFETY_HAZARD: {
    name: 'Public Safety Hazard',
    description:
      'Non-emergency infrastructure hazards affecting public safety (call 112 for emergencies).',
  },
  TRAFFIC_SIGNAGE: {
    name: 'Traffic & Signage',
    description: 'Damaged road signs, missing speed-breaker markings, or faulty signals.',
  },
  PARKS_PUBLIC_SPACES: {
    name: 'Parks & Public Spaces',
    description: 'Maintenance issues in public parks, benches, toilets, or community grounds.',
  },
  OTHER: {
    name: 'Other Civic Issue',
    description: 'Other local civic infrastructure problems.',
  },
};

const CLOSED_STATUSES: ReadonlySet<IssueStatus> = new Set(['CLOSED', 'REJECTED', 'DUPLICATE']);

const open311QuerySchema = z.object({
  service_code: z.enum(ISSUE_CATEGORIES).optional(),
  status: z.enum(['open', 'closed']).optional(),
  start_date: z.string().datetime().optional(),
  end_date: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const open311IdParamSchema = z.object({
  id: z.string().trim().min(3).max(64),
});

function toOpen311Request(doc: IssueDocument, authorityNames: Map<string, string>) {
  const isClosed = CLOSED_STATUSES.has(doc.status);
  const authName = doc.authorityId
    ? (authorityNames.get(doc.authorityId.toString()) ?? null)
    : null;
  const addressParts = [
    doc.address?.locality,
    doc.address?.city,
    doc.address?.district,
    doc.address?.state,
    doc.address?.pincode,
  ].filter(Boolean);

  // Open311 GeoReport v2 uses separate explicit `lat` and `long` keys (MongoDB stores [lng, lat])
  return {
    service_request_id: doc.publicId,
    status: isClosed ? 'closed' : 'open',
    status_notes: doc.status,
    service_name: CATEGORY_METADATA[doc.category].name,
    service_code: doc.category,
    description: doc.description,
    agency_responsible: authName ?? 'No authority onboarded yet (public record)',
    requested_datetime: doc.createdAt.toISOString(),
    updated_datetime: doc.updatedAt.toISOString(),
    address: addressParts.join(', ') || null,
    long: doc.location?.coordinates[0] ?? 0,
    lat: doc.location?.coordinates[1] ?? 0,
    media_url: doc.images[0]?.url ?? null,
  };
}

/**
 * Read-only Open311 GeoReport v2 interoperability router (zero PII exposed).
 * Spec: https://wiki.open311.org/GeoReport_v2/
 */
export function createOpen311Router(): Router {
  const router = Router();

  router.get('/services.json', (_req: Request, res: Response) => {
    const services = ISSUE_CATEGORIES.map((code) => ({
      service_code: code,
      service_name: CATEGORY_METADATA[code].name,
      description: CATEGORY_METADATA[code].description,
      metadata: false,
      type: 'realtime',
      keywords: code.toLowerCase().replace(/_/g, ', '),
      group: 'civic',
    }));
    res.status(200).json(services);
  });

  router.get(
    '/requests.json',
    validateRequest({ query: open311QuerySchema }),
    async (_req: Request, res: Response) => {
      const query = (res.locals.validated as { query: z.infer<typeof open311QuerySchema> }).query;
      const filter: Record<string, unknown> = { visibility: 'PUBLIC' };
      if (query.service_code) {
        filter.category = query.service_code;
      }
      if (query.status === 'closed') {
        filter.status = { $in: [...CLOSED_STATUSES] };
      } else if (query.status === 'open') {
        filter.status = { $nin: [...CLOSED_STATUSES] };
      }
      if (query.start_date || query.end_date) {
        const range: Record<string, Date> = {};
        if (query.start_date) range.$gte = new Date(query.start_date);
        if (query.end_date) range.$lte = new Date(query.end_date);
        filter.createdAt = range;
      }

      const docs = await IssueModel.find(filter)
        .sort({ createdAt: -1 })
        .limit(query.limit)
        .select(
          'publicId category status description location address images authorityId createdAt updatedAt',
        )
        .exec();

      const authIds = [
        ...new Set(
          docs.map((d) => d.authorityId?.toString()).filter((v): v is string => Boolean(v)),
        ),
      ];
      const authDocs =
        authIds.length > 0
          ? await AuthorityModel.find({ _id: { $in: authIds } })
              .select('name')
              .lean()
              .exec()
          : [];
      const authNames = new Map(authDocs.map((a) => [a._id.toString(), a.name]));

      res.status(200).json(docs.map((doc) => toOpen311Request(doc, authNames)));
    },
  );

  router.get(
    '/requests/:id.json',
    validateRequest({ params: open311IdParamSchema }),
    async (_req: Request, res: Response) => {
      const { id } = (res.locals.validated as { params: { id: string } }).params;
      const doc = await IssueModel.findOne({
        publicId: id.toUpperCase(),
        visibility: 'PUBLIC',
      })
        .select(
          'publicId category status description location address images authorityId createdAt updatedAt',
        )
        .exec();
      if (!doc) {
        throw notFound('Open311 service request not found');
      }

      const authNames = new Map<string, string>();
      if (doc.authorityId) {
        const auth = await AuthorityModel.findById(doc.authorityId).select('name').lean().exec();
        if (auth) authNames.set(auth._id.toString(), auth.name);
      }

      res.status(200).json([toOpen311Request(doc, authNames)]);
    },
  );

  return router;
}
