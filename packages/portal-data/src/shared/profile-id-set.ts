/**
 * The profile ids a lock helper returns (playa-0i3qp.11.2.55): `lockShelterProfiles` and every
 * helper built on it, and `lockProfilesForDelete`. Both the shelters and members domains use it,
 * so it lives in neither. Postgres prints uuids lowercase, but request schemas accept any case, so
 * a caller asking `locked.has(clientId)` with an uppercase id would miss its own lock. Every id is
 * stored lowercase and `has`/`add`/`delete` lowercase their argument; the `Set` constructor seeds
 * through `add`, so constructed sets are normalized too.
 */
export class ProfileIdSet extends Set<string> {
  override add(id: string): this {
    return super.add(id.toLowerCase());
  }

  override has(id: string): boolean {
    return super.has(id.toLowerCase());
  }

  override delete(id: string): boolean {
    return super.delete(id.toLowerCase());
  }
}
