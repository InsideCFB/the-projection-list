/** Subscription services a person can mark on their profile. Ids are TMDB watch providers. */
export type StreamingService = {
  id: number;
  name: string;
  logoPath: string;
  /** Other TMDB ids for the same service, such as an ad tier or a channel add-on. */
  matchIds: number[];
};

export const STREAMING_SERVICES: StreamingService[] = [
  { id: 8, name: 'Netflix', logoPath: '/rK1KljqmbvO9HQa1PBFLILWah72.png', matchIds: [8, 1796] },
  { id: 9, name: 'Prime Video', logoPath: '/gMZdpavHmxFNnLpMHwVxfqeux2g.png', matchIds: [9, 2100] },
  { id: 337, name: 'Disney+', logoPath: '/5eZ872CghnHFLB1j8grszbrx0dx.png', matchIds: [337] },
  { id: 15, name: 'Hulu', logoPath: '/44uAnmSqvA4yBOdbPWN8YgQHjWm.png', matchIds: [15] },
  { id: 1899, name: 'Max', logoPath: '/skypuy7SXuugIQeYg0IglmzoKaS.png', matchIds: [1899, 1825] },
  { id: 350, name: 'Apple TV+', logoPath: '/v9SnyvYt0U3KGgBH3Sbh3z4yODe.png', matchIds: [350, 2243] },
  { id: 386, name: 'Peacock', logoPath: '/a1UIdq5BrkcAxnxcUhFsNbXnxeu.png', matchIds: [386, 387, 2553] },
  {
    id: 2303,
    name: 'Paramount+',
    logoPath: '/4N4BMd0Mm0kHAmF7RZgL5lW3cwc.png',
    matchIds: [2303, 2616, 582, 633],
  },
  { id: 283, name: 'Crunchyroll', logoPath: '/uFL3c4Cq8M6WoLymlC5Y8bmGytV.png', matchIds: [283, 1968] },
  { id: 34, name: 'MGM+', logoPath: '/q63Uzpu7JAs566vA2G23Lk7LcID.png', matchIds: [34, 583, 636] },
  { id: 43, name: 'Starz', logoPath: '/h25xjouKmiSmFiiqw0aDXbxGZo7.png', matchIds: [43, 1794, 1855, 634] },
  { id: 526, name: 'AMC+', logoPath: '/wsCUflcmL4dCkzBUaGP8cj1cTkh.png', matchIds: [526, 528, 635, 1854] },
  { id: 258, name: 'Criterion Channel', logoPath: '/32XVilXkVbrwV96O3N5i0rtuyd6.png', matchIds: [258] },
  { id: 99, name: 'Shudder', logoPath: '/58O6yqUFM6qoOiBNAddJs7xNKc.png', matchIds: [99, 204, 2049] },
  { id: 151, name: 'BritBox', logoPath: '/eZeWGG6DDIi4Kmu1z9RfTeZtqZX.png', matchIds: [151, 197, 1852] },
  { id: 11, name: 'MUBI', logoPath: '/k7iSlvgWzZuO4zU5PcBjhABMuia.png', matchIds: [11, 201] },
  { id: 520, name: 'Discovery+', logoPath: '/tHseJEgZaUdVlLtBpOGmKPfzbQ8.png', matchIds: [520, 584] },
  { id: 1768, name: 'ESPN+', logoPath: '/vred6xlUjlo9TL2NlmutsZnGHUT.png', matchIds: [1768] },
  { id: 73, name: 'Tubi', logoPath: '/9dEuvA8wg5TSeFBZlPxSVxFdimJ.png', matchIds: [73] },
];

const byId = new Map(STREAMING_SERVICES.map((service) => [service.id, service]));

export function streamingServiceById(id: number): StreamingService | undefined {
  return byId.get(id);
}

/** TMDB provider ids that count as a service this user selected. */
export function streamingMatchIds(selectedIds: Iterable<number>): Set<number> {
  const ids = new Set<number>();
  for (const id of selectedIds) {
    const service = byId.get(id);
    if (!service) continue;
    for (const matchId of service.matchIds) ids.add(matchId);
  }
  return ids;
}
