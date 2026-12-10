import { Place } from '../types/place';

const FALLBACK_APP_ORIGIN = 'https://quillaspot-prototype.onrender.com';

export interface RouteGeometryResult {
  points: Array<[number, number]>;
  distanceKm: number;
  durationMin: number | null;
  isRoadRoute: boolean;
}

export const buildShareablePlanUrl = (
  plan: Place[],
  options: { openMap?: boolean } = {}
): string => {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : FALLBACK_APP_ORIGIN;

  const url = new URL(origin);
  if (plan.length > 0) {
    url.searchParams.set('plan', plan.map((place) => place.id).join(','));
  }
  if (options.openMap) {
    url.searchParams.set('map', '1');
  }
  return url.toString();
};

export const buildGoogleMapsMultiStopUrl = (plan: Place[]): string => {
  if (plan.length === 0) return 'https://maps.google.com';
  if (plan.length === 1) return plan[0].mapsUrl;

  const origin = `${plan[0].coordinates.lat},${plan[0].coordinates.lng}`;
  const destination = `${plan[plan.length - 1].coordinates.lat},${plan[plan.length - 1].coordinates.lng}`;
  const waypoints = plan
    .slice(1, -1)
    .map((p) => `${p.coordinates.lat},${p.coordinates.lng}`)
    .join('|');

  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('origin', origin);
  url.searchParams.set('destination', destination);
  if (waypoints) {
    url.searchParams.set('waypoints', waypoints);
  }
  url.searchParams.set('travelmode', 'driving');
  return url.toString();
};

const toRadians = (deg: number): number => (deg * Math.PI) / 180;

export const computeDirectDistanceKm = (plan: Place[]): number => {
  if (plan.length < 2) return 0;
  const EARTH_RADIUS_KM = 6371;
  let total = 0;

  for (let i = 0; i < plan.length - 1; i++) {
    const a = plan[i].coordinates;
    const b = plan[i + 1].coordinates;
    const dLat = toRadians(b.lat - a.lat);
    const dLng = toRadians(b.lng - a.lng);
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const h =
      sinLat * sinLat +
      Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * sinLng * sinLng;
    total += 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  return Math.round(total * 10) / 10;
};

interface OsrmRouteResponse {
  code?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: {
      coordinates?: Array<[number, number]>;
    };
  }>;
}

export const fetchRoadRouteGeometry = async (
  plan: Place[],
  signal?: AbortSignal
): Promise<RouteGeometryResult> => {
  const directPoints: Array<[number, number]> = plan.map((p) => [
    p.coordinates.lat,
    p.coordinates.lng,
  ]);
  const directDistance = computeDirectDistanceKm(plan);

  if (plan.length < 2) {
    return {
      points: directPoints,
      distanceKm: 0,
      durationMin: null,
      isRoadRoute: false,
    };
  }

  try {
    const coordString = plan
      .map((p) => `${p.coordinates.lng},${p.coordinates.lat}`)
      .join(';');
    const endpoint = `https://router.project-osrm.org/route/v1/driving/${coordString}?overview=full&geometries=geojson`;

    const res = await fetch(endpoint, { signal });
    if (!res.ok) {
      throw new Error(`OSRM HTTP ${res.status}`);
    }

    const data = (await res.json()) as OsrmRouteResponse;
    const primaryRoute = data.routes?.[0];
    const geoCoords = primaryRoute?.geometry?.coordinates;

    if (
      data.code !== 'Ok' ||
      !Array.isArray(geoCoords) ||
      geoCoords.length < 2
    ) {
      throw new Error('Invalid OSRM geometry');
    }

    const latLngPoints: Array<[number, number]> = geoCoords.map(([lng, lat]) => [
      lat,
      lng,
    ]);
    const distanceKm =
      typeof primaryRoute?.distance === 'number'
        ? Math.max(0.1, Math.round((primaryRoute.distance / 1000) * 10) / 10)
        : directDistance;
    const durationMin =
      typeof primaryRoute?.duration === 'number'
        ? Math.max(1, Math.round(primaryRoute.duration / 60))
        : null;

    return {
      points: latLngPoints,
      distanceKm,
      durationMin,
      isRoadRoute: true,
    };
  } catch {
    return {
      points: directPoints,
      distanceKm: directDistance,
      durationMin: null,
      isRoadRoute: false,
    };
  }
};
