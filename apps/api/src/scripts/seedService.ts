import type mongoose from 'mongoose';
import { hashPassword } from '../lib/crypto.js';
import { AuthorityModel } from '../modules/authorities/authority.model.js';
import { DepartmentModel } from '../modules/authorities/department.model.js';
import { INDIA_SEED_GEO_UNITS } from '../modules/geo/data/indiaGeoUnits.seed.js';
import { GeoUnitModel } from '../modules/geo/geoUnit.model.js';
import { UserModel } from '../modules/users/user.model.js';

export interface SeedSummary {
  geoUnitsUpserted: number;
  authoritiesUpserted: number;
  departmentsUpserted: number;
  demoUsersUpserted: number;
}

export async function seedIndiaGeoAndDemoAuthorities(
  options: {
    includeDemoUsers?: boolean | undefined;
    nodeEnv?: string | undefined;
  } = {},
): Promise<SeedSummary> {
  const currentEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  if (currentEnv === 'production') {
    throw new Error('Refusing to run non-production seed script in production environment');
  }

  const keyToObjectId = new Map<string, mongoose.Types.ObjectId>();
  let geoUnitsUpserted = 0;

  // Insert in order (STATE -> DISTRICT -> CITY -> WARD) so parentKey resolves cleanly
  for (const unit of INDIA_SEED_GEO_UNITS) {
    const parentId = unit.parentKey ? (keyToObjectId.get(unit.parentKey) ?? null) : null;

    const doc = await GeoUnitModel.findOneAndUpdate(
      { type: unit.type, code: unit.code },
      {
        $set: {
          name: unit.name,
          parentId,
          boundary: unit.boundary,
          center: unit.center,
          source: unit.source,
          sourceLicence: unit.sourceLicence,
          version: unit.version,
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).exec();

    if (doc) {
      keyToObjectId.set(`${unit.type}:${unit.code}`, doc._id);
      geoUnitsUpserted += 1;
    }
  }

  const blrCityId = keyToObjectId.get('CITY:BLR');
  const blrDistrictId = keyToObjectId.get('DISTRICT:525');
  const blrWardId = keyToObjectId.get('WARD:BLR-W111');
  const mumbaiCityId = keyToObjectId.get('CITY:MUM');

  let authoritiesUpserted = 0;
  let departmentsUpserted = 0;

  if (blrCityId && blrDistrictId && blrWardId) {
    const blrAuthority = await AuthorityModel.findOneAndUpdate(
      { name: 'Bengaluru Civic Demo Authority' },
      {
        $set: {
          type: 'MUNICIPAL_CORPORATION',
          stateName: 'Karnataka',
          geoUnitIds: [blrWardId, blrCityId, blrDistrictId],
          contactEmails: ['demo-blr@civicconnect.example.in'],
          categories: [
            'ROADS_POTHOLES',
            'STREETLIGHTS',
            'WATER_SUPPLY',
            'DRAINAGE_SEWAGE',
            'WASTE_SANITATION',
            'PUBLIC_SAFETY_HAZARD',
            'TRAFFIC_SIGNAGE',
            'PARKS_PUBLIC_SPACES',
            'OTHER',
          ],
          onboardingStatus: 'ACTIVE',
          defaultSlaHours: 48,
          slaRules: [
            { category: 'PUBLIC_SAFETY_HAZARD', severity: 'CRITICAL', hours: 12 },
            { category: 'WATER_SUPPLY', severity: 'HIGH', hours: 24 },
          ],
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).exec();

    if (blrAuthority) {
      authoritiesUpserted += 1;

      const departments = [
        {
          name: 'Roads & Streetlights Division',
          categories: ['ROADS_POTHOLES', 'STREETLIGHTS', 'TRAFFIC_SIGNAGE', 'PUBLIC_SAFETY_HAZARD'],
        },
        {
          name: 'Water, Drainage & Sanitation Division',
          categories: [
            'WATER_SUPPLY',
            'DRAINAGE_SEWAGE',
            'WASTE_SANITATION',
            'PARKS_PUBLIC_SPACES',
            'OTHER',
          ],
        },
      ];

      for (const dept of departments) {
        await DepartmentModel.findOneAndUpdate(
          { authorityId: blrAuthority._id, name: dept.name },
          { $set: { categories: dept.categories, isActive: true } },
          { upsert: true, returnDocument: 'after' },
        ).exec();
        departmentsUpserted += 1;
      }

      if (options.includeDemoUsers) {
        const demoPasswordHash = await hashPassword('DemoUser1234!');
        const demoUsers = [
          {
            name: 'Demo Citizen',
            email: 'demo.citizen@civicconnect.example.in',
            role: 'CITIZEN',
            authorityId: null,
            state: 'Karnataka',
          },
          {
            name: 'Demo Authority Staff',
            email: 'demo.staff@civicconnect.example.in',
            role: 'DEPARTMENT_STAFF',
            authorityId: blrAuthority._id.toString(),
            state: 'Karnataka',
          },
          {
            name: 'Demo Authority Manager',
            email: 'demo.manager@civicconnect.example.in',
            role: 'DEPARTMENT_MANAGER',
            authorityId: blrAuthority._id.toString(),
            state: 'Karnataka',
          },
          {
            name: 'Demo Super Admin',
            email: 'demo.admin@civicconnect.example.in',
            role: 'SUPER_ADMIN',
            authorityId: null,
            state: null,
          },
        ] as const;

        for (const u of demoUsers) {
          await UserModel.findOneAndUpdate(
            { email: u.email },
            {
              $setOnInsert: {
                name: u.name,
                email: u.email,
                passwordHash: demoPasswordHash,
                role: u.role,
                authorityId: u.authorityId,
                state: u.state,
                locale: 'en',
                isEmailVerified: true,
                isActive: true,
                consent: {
                  termsVersion: '2026-12',
                  privacyVersion: '2026-12',
                  at: new Date(),
                },
              },
            },
            { upsert: true, returnDocument: 'after' },
          ).exec();
        }
      }
    }
  }

  if (mumbaiCityId) {
    await AuthorityModel.findOneAndUpdate(
      { name: 'Mumbai Municipal Directory Entry' },
      {
        $set: {
          type: 'MUNICIPAL_CORPORATION',
          stateName: 'Maharashtra',
          geoUnitIds: [mumbaiCityId],
          contactEmails: [],
          categories: ['ROADS_POTHOLES', 'STREETLIGHTS', 'WATER_SUPPLY', 'DRAINAGE_SEWAGE'],
          onboardingStatus: 'LISTED',
          defaultSlaHours: 72,
          slaRules: [],
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).exec();
    authoritiesUpserted += 1;
  }

  return {
    geoUnitsUpserted,
    authoritiesUpserted,
    departmentsUpserted,
    demoUsersUpserted: options.includeDemoUsers ? 4 : 0,
  };
}
