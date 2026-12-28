/** Works out a venue's real time zone from its state and position. Events do not store one. */
const EASTERN = 'America/New_York';
const CENTRAL = 'America/Chicago';
const MOUNTAIN = 'America/Denver';
const PACIFIC = 'America/Los_Angeles';

// Full name and US code -> zone where most of the state's venues are.
const STATES: Record<string, string> = {};
const add = (zone: string, names: string) => {
  for (const name of names.split(',')) STATES[name] = zone;
};
add(EASTERN, 'connecticut,ct,delaware,de,district of columbia,dc,florida,fl,georgia,ga,indiana,in,kentucky,ky,maine,me,maryland,md,massachusetts,ma,michigan,mi,new hampshire,nh,new jersey,nj,new york,ny,north carolina,nc,ohio,oh,pennsylvania,pa,rhode island,ri,south carolina,sc,vermont,vt,virginia,va,west virginia,wv');
add(CENTRAL, 'alabama,al,arkansas,ar,illinois,il,iowa,ia,kansas,ks,louisiana,la,minnesota,mn,mississippi,ms,missouri,mo,nebraska,ne,north dakota,nd,oklahoma,ok,south dakota,sd,tennessee,tn,texas,tx,wisconsin,wi');
add(MOUNTAIN, 'colorado,co,idaho,id,montana,mt,new mexico,nm,utah,ut,wyoming,wy');
add(PACIFIC, 'california,ca,nevada,nv,oregon,or,washington,wa');
add('America/Phoenix', 'arizona,az');
add('America/Anchorage', 'alaska,ak');
add('Pacific/Honolulu', 'hawaii,hi');
add('America/Toronto', 'ontario,quebec');
add('America/Vancouver', 'british columbia');
add('America/Edmonton', 'alberta');
add('America/Winnipeg', 'manitoba');
add('America/Regina', 'saskatchewan');
add('America/Halifax', 'nova scotia,new brunswick,prince edward island');
add('America/St_Johns', 'newfoundland and labrador');
add('Australia/Sydney', 'new south wales,australian capital territory');
add('Australia/Melbourne', 'victoria');
add('Australia/Brisbane', 'queensland');
add('Australia/Adelaide', 'south australia');
add('Australia/Perth', 'western australia');
add('Australia/Hobart', 'tasmania');
add('Australia/Darwin', 'northern territory');

/** Null when unknown (most venues outside the US, Canada and Australia have no state). */
export function venueTimeZone(venue: {
  state?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
}): string | null {
  const state = (venue.state ?? '').trim().toLowerCase();
  const zone = STATES[state];
  if (!zone) return null;
  const lat = Number(venue.latitude || NaN);
  const lng = Number(venue.longitude || NaN);
  // States with two zones: the towns on the other side of the line.
  const is = (name: string, code: string) => state === name || state === code;
  if (is('tennessee', 'tn') && lng > -85.4) return EASTERN; // Knoxville, Chattanooga
  if (is('kentucky', 'ky') && lng < -86.2) return CENTRAL; // Bowling Green, Owensboro
  if (is('florida', 'fl') && lng < -85) return CENTRAL; // Pensacola, Panama City
  if (is('indiana', 'in') && lng < -86.9 && (lat > 40.9 || lat < 38.6)) return CENTRAL; // Gary, Evansville
  if (is('texas', 'tx') && lng < -104.9) return MOUNTAIN; // El Paso
  if (is('south dakota', 'sd') && lng < -101) return MOUNTAIN; // Rapid City
  if (is('nebraska', 'ne') && lng < -101.3) return MOUNTAIN; // Scottsbluff
  if (is('idaho', 'id') && lat > 45.5) return PACIFIC; // Coeur d'Alene
  return zone;
}
