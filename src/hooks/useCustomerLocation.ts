import { useCallback, useEffect, useState } from 'react';

export interface CustomerLocation { latitude: number; longitude: number; accuracy: number }
export type LocationState = 'loading' | 'ready' | 'unavailable';

export interface Place {
  label: string;
  street: string;
  pincode: string;
  latitude?: number;
  longitude?: number;
}

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const NOMINATIM_HEADERS = { Accept: 'application/json', 'Accept-Language': 'en' };

type NominatimAddress = Record<string, string | undefined>;

interface NominatimResult {
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: NominatimAddress;
}

function uniqueParts(parts: Array<string | undefined>) {
  return [...new Set(parts.filter(Boolean))] as string[];
}

function streetFromAddress(a: NominatimAddress) {
  const parts = [a.road, a.neighbourhood, a.suburb, a.city || a.town || a.village, a.state];
  return uniqueParts(parts).join(', ');
}

function labelFromAddress(a: NominatimAddress, fallback?: string, name?: string) {
  const city = a.city || a.town || a.village;
  const locality = a.suburb || a.neighbourhood || a.city_district;
  const region = a.state && a.postcode ? `${a.state} ${a.postcode}` : a.state || a.postcode;
  const placeName = name && name !== a.road && name !== a.house_number ? name : undefined;
  const line = uniqueParts([
    placeName,
    a.house_number,
    a.road,
    locality,
    city,
    region,
    a.country,
  ]);
  return line.join(' - ') || fallback || '';
}

function placeFromResult(row: NominatimResult, fallbackLabel?: string): Place | null {
  const a = row.address || {};
  const label = labelFromAddress(a, row.display_name || fallbackLabel, row.name);
  if (!label) return null;
  const latitude = row.lat != null ? Number(row.lat) : undefined;
  const longitude = row.lon != null ? Number(row.lon) : undefined;
  return {
    label,
    street: streetFromAddress(a) || label,
    pincode: /^\d{6}$/.test(a.postcode || '') ? a.postcode! : '',
    latitude: Number.isFinite(latitude) ? latitude : undefined,
    longitude: Number.isFinite(longitude) ? longitude : undefined,
  };
}

function readPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Your browser cannot share location.'));
    navigator.geolocation.getCurrentPosition(
      resolve,
      () => reject(new Error('Location is off or blocked. Allow it in your browser, or type the address.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}

/** Asks the browser for the customer's position as soon as the page opens. */
export function useCustomerLocation() {
  const [location, setLocation] = useState<CustomerLocation | null>(null);
  const [state, setState] = useState<LocationState>('loading');

  const request = useCallback(() => {
    if (!navigator.geolocation) return setState('unavailable');
    setState('loading');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocation({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy });
        setState('ready');
      },
      () => setState('unavailable'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }, []);

  useEffect(() => { request(); }, [request]);

  return { location, state, request };
}

export async function reverseGeocode(latitude: number, longitude: number): Promise<Place> {
  // OpenStreetMap's free lookup: fine for a button press, not for bulk use (1 request a second).
  const response = await fetch(
    `${NOMINATIM}/reverse?format=jsonv2&addressdetails=1&lat=${latitude}&lon=${longitude}`,
    { headers: NOMINATIM_HEADERS },
  ).catch(() => null);
  const data = response?.ok ? await response.json() as NominatimResult : null;
  const place = data ? placeFromResult({ ...data, lat: String(latitude), lon: String(longitude) }) : null;
  if (!place) throw new Error("Couldn't look up your address. Please type it.");
  return place;
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const response = await fetch(
    `${NOMINATIM}/search?format=jsonv2&addressdetails=1&countrycodes=in&limit=6&q=${encodeURIComponent(q)}`,
    { signal, headers: NOMINATIM_HEADERS },
  ).catch(() => null);
  if (!response?.ok) return [];
  const rows = await response.json() as NominatimResult[];
  return rows.map((row) => placeFromResult(row)).filter((place): place is Place => !!place);
}

/** The current position turned into a full place, for the header location picker. */
export async function getCurrentPlace(): Promise<Place> {
  const { coords } = await readPosition();
  return reverseGeocode(coords.latitude, coords.longitude);
}

/** The current position turned into an address, for the "Use current location" button. */
export async function getCurrentAddress(): Promise<{ street: string; pincode: string }> {
  const { coords } = await readPosition();
  // OpenStreetMap's free lookup: fine for a button press, not for bulk use (1 request a second).
  const response = await fetch(
    `${NOMINATIM}/reverse?format=jsonv2&lat=${coords.latitude}&lon=${coords.longitude}`,
    { headers: NOMINATIM_HEADERS },
  ).catch(() => null);
  const a = response?.ok ? (await response.json()).address as NominatimAddress | undefined : null;
  if (!a) throw new Error("Couldn't look up your address. Please type it.");
  return {
    street: streetFromAddress(a),
    pincode: /^\d{6}$/.test(a.postcode || '') ? a.postcode! : '',
  };
}
