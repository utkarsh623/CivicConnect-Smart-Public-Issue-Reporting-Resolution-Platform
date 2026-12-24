# Chandigarh local pilot

From the repository root with development dependencies installed, run `npm run pilot:chandigarh`. Vitest starts an isolated MongoMemoryServer and exercises the Express app through Supertest. It may download a local MongoDB binary on first use. The database is temporary. There is no production import, live account, external mail delivery, or public demo server.

## Boundary review

**Decision for 24 December 2026 — keep the pilot local.** The [State Election Commission](https://chandigarh.gov.in/state-election-commission) publishes the 2026 delimitation packet. The [order of 31 December 2025, page 3](https://chandigarh.gov.in/cadmin/uploads/1791371914.pdf#page=3) retains the 35 wards defined on 30 December 2020 until further orders. Check for superseding orders before rollout.

| Layer           | Evidence and outstanding work                                                                                                                                                                                                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UT and district | [Chandigarh statistical abstract](https://chandigarh.gov.in/cadmin/uploads/statabstract2025opt.pdf#page=4) identifies one district. Obtain both layers from the [Survey of India administrative boundary database](https://onlinemaps.surveyofindia.gov.in/Digital_Products.aspx) and verify edition, coordinates and reuse terms. |
| Municipal area  | Obtain the notified municipal limit and amendments from the Corporation. The union of sector polygons is only a test proxy.                                                                                                                                                                                                        |
| Ward 2          | Sector membership is documented. A current official vector and permission for public display and routing remain unverified.                                                                                                                                                                                                        |

The [Chandigarh Administration notification, page 1](https://chandigarh.gov.in/cadmin/uploads/1791371914.pdf#page=1) lists sectors 1 through 10 for Ward 2. This establishes the sector list for this experiment. It does not supply a verified current digital polygon or confirm service responsibilities.

The local [fixture](../apps/api/src/modules/issues/chandigarh.fixture.json) is adapted from [DataMeet Municipal Spatial Data, Chandigarh](https://github.com/datameet/Municipal_Spatial_Data/tree/7d3273837f02ece06c512b3c44a13fd2e28b5aff/Chandigarh) under [CC BY-SA 2.5 India](https://creativecommons.org/licenses/by-sa/2.5/in/). The derived data remains under the same licence. The 2018 sector file places sectors 1–10 in the older Ward 1. Ignore its ward IDs.

To reproduce the approximation with Shapely 2.1.2, use longitude and latitude in that order.

1. Use the single Chandigarh_Boundary polygon as a proxy for both UT and district. Clip the union of Chandigarh_Sectors to that polygon for a city proxy.
2. Union the ten polygons selected by Sector_nam 1 through 10 for the pilot ward. Use set_precision with a 0.0000001 degree grid and orient_polygons with counterclockwise exteriors. Retain one representative_point per original sector rounded to six decimals.
3. The source region and ten sector polygons passed geometry validity checks. The union was contained by the region and the rounded city covered the rounded pilot ward. Sector 17 is a negative control. These checks cannot verify legal boundaries, gaps along roads or municipal participation.

## Expected behavior

The test starts an invited independent authority, checks that official routing is unavailable, then activates it only in memory. The authority covers the pilot ward alone. Roads, lighting, water, sanitation, drainage and parks have local targets of 72, 48, 24, 24, 48 and 96 hours respectively. The tests check routing, deadlines, access isolation, review, assignment, internal notes, proof upload, reopening, confirmation, closure, rejection, duplicates and bulk assignment.

Before any production use, obtain current authoritative boundaries with reuse terms, verify service responsibilities and contact details, and review the exact records and role changes with the owner. Never import this approximation into production.

## Authority onboarding review

The [review draft](chandigarh-onboarding.draft.json) contains no live IDs, contact recipients, staff grants or geometry. The pilot command also exercises the authenticated admin API locally with temporary IDs. It tests duplicate rejection, six department inserts, seven audit events and the public visibility of an invited entry. **Creating an invited authority publishes a directory listing.** Keep this draft offline until publication is approved.

1. Obtain the issuing office, order reference, effective date, original coordinate reference system and reuse terms for each layer. Preserve the originals privately. Convert a working copy to WGS84 longitude and latitude. Check self-intersections, parent containment, neighbouring overlaps, sector interiors, road edges and points immediately outside the boundary. Compare with official maps and record discrepancies before import. The app accepts Polygon or MultiPolygon requests up to 100 KiB including metadata.
2. Confirm each proposed service with the responsible office, including exclusions for specific assets and roads. The [municipal budget](https://mcchandigarh.gov.in/upload/mediafiles/638887164963304549budget%202025-2026.pdf) is background only. The six labels are proposed queues and the targets are internal estimates. Omit unconfirmed categories. If responsibility varies within a ward, keep that category disabled until coverage can be restricted reliably.
3. Present a fresh read-only inventory and proposed diff for approval. With an empty directory, the maximum plan is four geographic records, one independent invited listing and six departments, plus audit logs. Reuse matching records after checking versions. Stop on conflicting names or codes. Do not backfill complaints.
4. Request separate approval for named staff, actual recipients and activation. Check routing before and after activation. If misrouting occurs, propose disabling the directory entry for owner approval. This stops new routing but does not revoke roles or undo existing assignments.

## Unsent request for review

Proposed recipient — Office of the Commissioner, Municipal Corporation Chandigarh, Sector 17, via the [official directory](https://chandigarh.gov.in/whos-who). Confirm the current address before sending. No resident or complaint data is needed.

**Subject — Request for current Ward 2 boundaries and service jurisdiction guidance**

Dear Commissioner’s Office,

CivicConnect is an independent civic reporting pilot. We are assessing coverage for Sectors 1–10. Could you direct us to the current municipal and Ward 2 boundary files, their effective orders, coordinate systems and permitted uses for public maps and complaint routing? Please identify any changes since the December 2025 continuation order.

Could you also confirm which offices handle roads, lighting, water, sanitation, drainage and parks in this area, including any exclusions, and whether a nodal officer can discuss voluntary participation? We will seek confirmation before listing your office as a participant or forwarding complaints.

Thank you for your guidance.
