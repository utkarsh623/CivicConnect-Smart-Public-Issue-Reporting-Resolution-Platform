# Chandigarh local pilot

From the repository root with development dependencies installed, run `npm run pilot:chandigarh`. Vitest starts an isolated MongoMemoryServer and exercises the Express app through Supertest. It may download a local MongoDB binary on first use. The database is temporary. There is no production import, live account, external mail delivery, or public demo server.

## Boundary review

The [Chandigarh Administration notification, page 1](https://chandigarh.gov.in/cadmin/uploads/1791371914.pdf#page=1) lists sectors 1 through 10 for Ward 2. This establishes the sector list for this experiment. It does not supply a verified current digital polygon or confirm service responsibilities.

The local [fixture](../apps/api/src/modules/issues/chandigarh.fixture.json) is adapted from [DataMeet Municipal Spatial Data, Chandigarh](https://github.com/datameet/Municipal_Spatial_Data/tree/7d3273837f02ece06c512b3c44a13fd2e28b5aff/Chandigarh) under [CC BY-SA 2.5 India](https://creativecommons.org/licenses/by-sa/2.5/in/). The derived data remains under the same licence. The 2018 sector file places sectors 1–10 in the older Ward 1. Ignore its ward IDs.

To reproduce the approximation with Shapely 2.1.2, use longitude and latitude in that order.

1. Use the single Chandigarh_Boundary polygon as a proxy for both UT and district. Clip the union of Chandigarh_Sectors to that polygon for a city proxy.
2. Union the ten polygons selected by Sector_nam 1 through 10 for the pilot ward. Use set_precision with a 0.0000001 degree grid and orient_polygons with counterclockwise exteriors. Retain one representative_point per original sector rounded to six decimals.
3. The source region and ten sector polygons passed geometry validity checks. The union was contained by the region and the rounded city covered the rounded pilot ward. Sector 17 is a negative control. These checks cannot verify legal boundaries, gaps along roads or municipal participation.

## Expected behavior

The test starts an invited independent authority, checks that official routing is unavailable, then activates it only in memory. The authority covers the pilot ward alone. Roads, lighting, water, sanitation, drainage and parks have local targets of 72, 48, 24, 24, 48 and 96 hours respectively. The tests check routing, deadlines, access isolation, review, assignment, internal notes, proof upload, reopening, confirmation, closure, rejection, duplicates and bulk assignment.

Before any production use, obtain current authoritative boundaries with reuse terms, verify service responsibilities and contact details, and review the exact records and role changes with the owner. Never import this approximation into production.
