import mongoose from 'mongoose';
import {
  GEO_UNIT_TYPES,
  isWithinIndiaBounds,
  type AuthorityPublicSummary,
  type CreateGeoUnitInput,
  type GeoUnitSummary,
  type GeoUnitType,
  type IssueCategory,
  type ListGeoUnitsQuery,
  type LocationResolutionResult,
  type RoutingStatus,
} from '@civicconnect/shared';
import { badRequest, conflict } from '../../lib/errors.js';
import { AuthorityModel, type AuthorityDocument } from '../authorities/authority.model.js';
import { DepartmentModel } from '../authorities/department.model.js';
import { GeoUnitModel, type GeoUnitDocument } from './geoUnit.model.js';

function toGeoUnitSummary(doc: GeoUnitDocument): GeoUnitSummary {
  return {
    id: doc._id.toString(),
    type: doc.type,
    code: doc.code,
    name: doc.name,
    parentId: doc.parentId ? doc.parentId.toString() : null,
  };
}

function toAuthoritySummary(doc: AuthorityDocument): AuthorityPublicSummary {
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

function pickSpecificityRank(authority: AuthorityDocument, matchedGeoIdsInOrder: string[]): number {
  const unitIdSet = new Set(authority.geoUnitIds.map((id) => id.toString()));
  for (let idx = 0; idx < matchedGeoIdsInOrder.length; idx++) {
    const gid = matchedGeoIdsInOrder[idx];
    if (gid && unitIdSet.has(gid)) {
      return idx;
    }
  }
  return matchedGeoIdsInOrder.length + 1;
}

export async function listGeoUnits(query: ListGeoUnitsQuery): Promise<GeoUnitSummary[]> {
  const filter: Record<string, unknown> = {};
  if (query.type) {
    filter.type = query.type;
  }
  if (query.parentId) {
    if (!mongoose.Types.ObjectId.isValid(query.parentId)) {
      return [];
    }
    filter.parentId = new mongoose.Types.ObjectId(query.parentId);
  }
  if (query.q && query.q.trim().length > 0) {
    const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.name = { $regex: escaped, $options: 'i' };
  }

  const docs = await GeoUnitModel.find(filter).sort({ name: 1 }).limit(100).exec();
  return docs.map(toGeoUnitSummary);
}

export async function createGeoUnit(input: CreateGeoUnitInput): Promise<GeoUnitSummary> {
  const parentType = GEO_UNIT_TYPES[GEO_UNIT_TYPES.indexOf(input.type) - 1];
  if (!parentType && input.parentId) throw badRequest('A state cannot have a parent');
  if (
    parentType &&
    (!input.parentId ||
      !mongoose.isObjectIdOrHexString(input.parentId) ||
      !(await GeoUnitModel.exists({ _id: input.parentId, type: parentType })))
  ) {
    throw badRequest(`Select an existing ${parentType} for this ${input.type}`);
  }
  const existing = await GeoUnitModel.findOne({ type: input.type, code: input.code }).exec();
  if (existing) {
    throw conflict(`GeoUnit ${input.type}:${input.code} already exists`, 'GEO_UNIT_EXISTS');
  }

  const firstRingPoint =
    input.boundary.type === 'Polygon'
      ? input.boundary.coordinates[0]?.[0]
      : input.boundary.coordinates[0]?.[0]?.[0];

  const centerCoords = input.center?.coordinates ?? firstRingPoint ?? [77.5946, 12.9716];

  const doc = await GeoUnitModel.create({
    type: input.type,
    code: input.code,
    name: input.name,
    parentId: input.parentId ? new mongoose.Types.ObjectId(input.parentId) : null,
    boundary: input.boundary,
    center: { type: 'Point', coordinates: centerCoords },
    source: input.source,
    sourceLicence: input.sourceLicence,
    version: input.version,
  });

  return toGeoUnitSummary(doc);
}

export async function resolveLocationAndAuthority(input: {
  lng: number;
  lat: number;
  category?: IssueCategory | undefined;
}): Promise<LocationResolutionResult> {
  const { lng, lat, category } = input;
  const inIndiaBounds = isWithinIndiaBounds(lng, lat);

  const pointGeometry = {
    type: 'Point' as const,
    coordinates: [lng, lat] as [number, number],
  };

  const intersectingUnits = await GeoUnitModel.find({
    boundary: {
      $geoIntersects: {
        $geometry: pointGeometry,
      },
    },
  }).exec();

  const byType = new Map<GeoUnitType, GeoUnitDocument>();
  for (const unit of intersectingUnits) {
    if (!byType.has(unit.type)) {
      byType.set(unit.type, unit);
    }
  }

  // Ensure parent hierarchy consistency (WARD -> CITY -> DISTRICT -> STATE)
  const wardDoc = byType.get('WARD') ?? null;
  let cityDoc = byType.get('CITY') ?? null;
  let districtDoc = byType.get('DISTRICT') ?? null;
  let stateDoc = byType.get('STATE') ?? null;

  if (!cityDoc && wardDoc?.parentId) {
    cityDoc = await GeoUnitModel.findById(wardDoc.parentId).exec();
  }
  if (!districtDoc && cityDoc?.parentId) {
    districtDoc = await GeoUnitModel.findById(cityDoc.parentId).exec();
  }
  if (!stateDoc && districtDoc?.parentId) {
    stateDoc = await GeoUnitModel.findById(districtDoc.parentId).exec();
  }

  // Ordered from most specific to broadest for authority routing priority
  const orderedGeoDocs = [wardDoc, cityDoc, districtDoc, stateDoc].filter(
    (doc): doc is GeoUnitDocument => doc !== null,
  );
  const matchedObjectIds = orderedGeoDocs.map((d) => d._id);
  const matchedIdStrings = orderedGeoDocs.map((d) => d._id.toString());

  const geoOrPolygonFilter: Record<string, unknown>[] = [
    { coverage: { $geoIntersects: { $geometry: pointGeometry } } },
  ];
  if (matchedObjectIds.length > 0) {
    geoOrPolygonFilter.push({ geoUnitIds: { $in: matchedObjectIds } });
  }

  const authorityQuery: Record<string, unknown> = {
    isActive: true,
    $or: geoOrPolygonFilter,
  };
  if (category) {
    authorityQuery.categories = category;
  }

  const candidateDocs = await AuthorityModel.find(authorityQuery).exec();

  // Sort by: ACTIVE first, then polygon coverage or most specific geoUnitId
  candidateDocs.sort((a, b) => {
    const aActive = a.onboardingStatus === 'ACTIVE' ? 0 : 1;
    const bActive = b.onboardingStatus === 'ACTIVE' ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;

    const aHasPolygon = a.coverage ? 0 : 1;
    const bHasPolygon = b.coverage ? 0 : 1;
    if (aHasPolygon !== bHasPolygon) return aHasPolygon - bHasPolygon;

    return pickSpecificityRank(a, matchedIdStrings) - pickSpecificityRank(b, matchedIdStrings);
  });

  const activeAuthority = candidateDocs.find((doc) => doc.onboardingStatus === 'ACTIVE') ?? null;
  const listedAuthority = candidateDocs[0] ?? null;

  let status: RoutingStatus;
  let message: string;
  let selectedAuthority: AuthorityPublicSummary | null = null;
  let department: { id: string; name: string } | null = null;

  if (activeAuthority) {
    status = 'AUTHORITY_ACTIVE';
    selectedAuthority = toAuthoritySummary(activeAuthority);
    message = `Routed to active onboarded authority: ${activeAuthority.name}.`;

    const deptFilter: Record<string, unknown> = {
      authorityId: activeAuthority._id,
      isActive: true,
    };
    if (category) {
      deptFilter.categories = category;
    }
    const matchedDept = await DepartmentModel.findOne(deptFilter).sort({ name: 1 }).exec();
    if (matchedDept) {
      department = { id: matchedDept._id.toString(), name: matchedDept.name };
    }
  } else if (listedAuthority) {
    status = 'AUTHORITY_NOT_ACTIVE';
    selectedAuthority = toAuthoritySummary(listedAuthority);
    message = `${listedAuthority.name} is listed in our directory (${listedAuthority.onboardingStatus}), not onboarded yet. Reports stay public as an evidence-backed record.`;
  } else {
    status = 'NO_AUTHORITY_ONBOARDED';
    message = inIndiaBounds
      ? 'No authority onboarded yet for this location. Reports remain public on CivicConnect as an evidence-backed advocacy record.'
      : 'Coordinates fall outside India bounding coverage. No local authority onboarded.';
  }

  return {
    ok: true,
    coordinates: [lng, lat],
    inIndiaBounds,
    jurisdiction: {
      state: stateDoc ? toGeoUnitSummary(stateDoc) : null,
      district: districtDoc ? toGeoUnitSummary(districtDoc) : null,
      city: cityDoc ? toGeoUnitSummary(cityDoc) : null,
      ward: wardDoc ? toGeoUnitSummary(wardDoc) : null,
    },
    routing: {
      status,
      message,
      authority: selectedAuthority,
      department,
      candidateAuthorities: candidateDocs.map(toAuthoritySummary),
    },
  };
}
