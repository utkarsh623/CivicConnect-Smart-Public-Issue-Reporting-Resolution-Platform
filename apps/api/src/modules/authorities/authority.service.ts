import mongoose from 'mongoose';
import {
  can,
  type AuthorityPublicSummary,
  type CreateAuthorityInput,
  type CreateDepartmentInput,
  type ListAuthoritiesQuery,
  type PolicyActor,
  type UpdateAuthorityInput,
} from '@civicconnect/shared';
import { hashSha256 } from '../../lib/crypto.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { recordAuditEvent } from '../audit/auditLog.repository.js';
import { GeoUnitModel } from '../geo/geoUnit.model.js';
import { AuthorityModel, type AuthorityDocument } from './authority.model.js';
import { DepartmentModel, type DepartmentDocument } from './department.model.js';

export function toAuthorityPublicSummary(doc: AuthorityDocument): AuthorityPublicSummary {
  return {
    id: doc._id.toString(),
    name: doc.name,
    type: doc.type,
    stateName: doc.stateName,
    onboardingStatus: doc.onboardingStatus,
    categories: [...doc.categories],
    defaultSlaHours: doc.defaultSlaHours,
  };
}

export function toDepartmentSummary(doc: DepartmentDocument) {
  return {
    id: doc._id.toString(),
    authorityId: doc.authorityId.toString(),
    name: doc.name,
    categories: [...doc.categories],
    isActive: doc.isActive,
  };
}

export async function listPublicAuthorities(query: ListAuthoritiesQuery) {
  const filter: Record<string, unknown> = { isActive: true };
  if (query.stateName && query.stateName.trim().length > 0) {
    filter.stateName = query.stateName.trim();
  }
  if (query.onboardingStatus) {
    filter.onboardingStatus = query.onboardingStatus;
  }

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    AuthorityModel.find(filter)
      .sort({ onboardingStatus: 1, name: 1 })
      .skip(skip)
      .limit(query.limit)
      .exec(),
    AuthorityModel.countDocuments(filter).exec(),
  ]);

  return {
    items: docs.map(toAuthorityPublicSummary),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function listManagedAuthorities(actor: PolicyActor, query: ListAuthoritiesQuery) {
  if (actor.role !== 'SUPER_ADMIN' && (actor.role !== 'STATE_ADMIN' || !actor.state))
    throw forbidden('Missing authority scope');
  const stateName = actor.role === 'STATE_ADMIN' ? actor.state : query.stateName;
  const filter = {
    ...(stateName ? { stateName } : {}),
    ...(query.onboardingStatus ? { onboardingStatus: query.onboardingStatus } : {}),
  };
  const [docs, total] = await Promise.all([
    AuthorityModel.find(filter)
      .sort({ name: 1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .exec(),
    AuthorityModel.countDocuments(filter).exec(),
  ]);
  const areas = await GeoUnitModel.find({ _id: { $in: docs.flatMap((d) => d.geoUnitIds) } })
    .select('name code')
    .exec();
  const labels = new Map(
    areas.map((area) => [area._id.toString(), area.name + ' (' + area.code + ')']),
  );
  return {
    total,
    items: docs.map((d) => ({
      ...toAuthorityPublicSummary(d),
      isActive: d.isActive,
      areas: d.geoUnitIds.map((id) => labels.get(id.toString()) ?? id.toString()),
      contactEmails: d.contactEmails,
    })),
  };
}

async function resolveValidGeoObjectIds(
  ids: string[],
  stateName: string,
): Promise<mongoose.Types.ObjectId[]> {
  for (const id of ids) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw badRequest(`Invalid GeoUnit id: ${id}`);
    }
  }
  const objIds = ids.map((id) => new mongoose.Types.ObjectId(id));
  let pending = objIds;
  for (let level = 0; level < 4 && pending.length; level++) {
    const units = await GeoUnitModel.find({ _id: { $in: pending } })
      .select('type name parentId')
      .exec();
    if (units.length !== pending.length) throw badRequest('Unknown or duplicate area');
    const parents = new Set<string>();
    for (const unit of units) {
      if (unit.type === 'STATE') {
        if (unit.name !== stateName) throw badRequest('Area is outside the selected state');
      } else if (unit.parentId) parents.add(unit.parentId.toString());
      else throw badRequest('Area has no parent state');
    }
    pending = Array.from(parents, (id) => new mongoose.Types.ObjectId(id));
  }
  if (pending.length) throw badRequest('Invalid area hierarchy');
  return objIds;
}

export async function createAuthority(
  actor: PolicyActor,
  input: CreateAuthorityInput,
  ip: string,
): Promise<AuthorityPublicSummary> {
  if (!can(actor, 'authority:manage', { state: input.stateName })) {
    throw forbidden('Cannot manage authorities outside your assigned state');
  }

  const geoObjectIds = await resolveValidGeoObjectIds(input.geoUnitIds, input.stateName);
  const existing = await AuthorityModel.findOne({ name: input.name }).exec();
  if (existing) {
    throw conflict('An authority with this name already exists', 'AUTHORITY_EXISTS');
  }

  const created = await AuthorityModel.create({
    name: input.name,
    type: input.type,
    stateName: input.stateName,
    geoUnitIds: geoObjectIds,
    ...(input.coverage ? { coverage: input.coverage } : {}),
    contactEmails: input.contactEmails,
    categories: input.categories,
    onboardingStatus: input.onboardingStatus,
    defaultSlaHours: input.defaultSlaHours,
    slaRules: input.slaRules,
    isActive: true,
  });

  await recordAuditEvent({
    actorId: actor.id,
    action: 'AUTHORITY_CREATED',
    targetType: 'Authority',
    targetId: created._id.toString(),
    after: {
      name: created.name,
      stateName: created.stateName,
      onboardingStatus: created.onboardingStatus,
    },
    ipHash: hashSha256(ip),
  });

  return toAuthorityPublicSummary(created);
}

export async function updateAuthority(
  actor: PolicyActor,
  authorityId: string,
  input: UpdateAuthorityInput,
  ip: string,
): Promise<AuthorityPublicSummary> {
  if (!mongoose.Types.ObjectId.isValid(authorityId)) {
    throw notFound('Authority not found');
  }
  const existing = await AuthorityModel.findById(authorityId).exec();
  if (!existing) {
    throw notFound('Authority not found');
  }

  if (!can(actor, 'authority:manage', { state: existing.stateName })) {
    throw forbidden('Cannot manage authorities outside your assigned state');
  }

  const before = {
    onboardingStatus: existing.onboardingStatus,
    isActive: existing.isActive,
    defaultSlaHours: existing.defaultSlaHours,
  };

  if (input.name !== undefined) existing.name = input.name;
  if (input.type !== undefined) existing.type = input.type;
  if (input.geoUnitIds !== undefined) {
    existing.geoUnitIds = await resolveValidGeoObjectIds(input.geoUnitIds, existing.stateName);
  }
  if (input.coverage === null) {
    existing.coverage = undefined;
  } else if (input.coverage !== undefined) {
    existing.coverage = input.coverage;
  }
  if (input.contactEmails !== undefined) existing.contactEmails = input.contactEmails;
  if (input.categories !== undefined) existing.categories = input.categories;
  if (input.onboardingStatus !== undefined) existing.onboardingStatus = input.onboardingStatus;
  if (input.defaultSlaHours !== undefined) existing.defaultSlaHours = input.defaultSlaHours;
  if (input.slaRules !== undefined) {
    existing.set('slaRules', input.slaRules);
  }
  if (input.isActive !== undefined) existing.isActive = input.isActive;

  await existing.save();

  await recordAuditEvent({
    actorId: actor.id,
    action: 'AUTHORITY_UPDATED',
    targetType: 'Authority',
    targetId: existing._id.toString(),
    before,
    after: {
      onboardingStatus: existing.onboardingStatus,
      isActive: existing.isActive,
      defaultSlaHours: existing.defaultSlaHours,
    },
    ipHash: hashSha256(ip),
  });

  return toAuthorityPublicSummary(existing);
}

export async function createDepartmentForAuthority(
  actor: PolicyActor,
  authorityId: string,
  input: CreateDepartmentInput,
  ip: string,
) {
  if (!mongoose.Types.ObjectId.isValid(authorityId)) {
    throw notFound('Authority not found');
  }
  const authority = await AuthorityModel.findById(authorityId).exec();
  if (!authority) {
    throw notFound('Authority not found');
  }

  if (!can(actor, 'authority:manage', { state: authority.stateName })) {
    throw forbidden('Cannot manage departments outside your assigned state');
  }

  if (input.categories.some((category) => !authority.categories.includes(category))) {
    throw badRequest('Choose categories handled by this authority');
  }
  const existing = await DepartmentModel.findOne({
    authorityId: authority._id,
    name: input.name,
  }).exec();
  if (existing) {
    throw conflict('Department already exists in this authority', 'DEPARTMENT_EXISTS');
  }

  const dept = await DepartmentModel.create({
    authorityId: authority._id,
    name: input.name,
    categories: input.categories,
    isActive: true,
  });

  await recordAuditEvent({
    actorId: actor.id,
    action: 'DEPARTMENT_CREATED',
    targetType: 'Department',
    targetId: dept._id.toString(),
    after: { authorityId: authority._id.toString(), name: dept.name },
    ipHash: hashSha256(ip),
  });

  return toDepartmentSummary(dept);
}

export async function listDepartmentsForAuthority(authorityId: string) {
  if (!mongoose.Types.ObjectId.isValid(authorityId)) {
    throw notFound('Authority not found');
  }
  const docs = await DepartmentModel.find({ authorityId, isActive: true }).sort({ name: 1 }).exec();
  return docs.map(toDepartmentSummary);
}
