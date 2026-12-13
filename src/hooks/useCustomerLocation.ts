import { useCallback, useEffect, useState } from 'react';

export interface CustomerLocation { latitude: number; longitude: number; accuracy: number }
export type LocationState = 'loading' | 'ready' | 'unavailable';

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

/** The current position turned into an address, for the "Use current location" button. */
export async function getCurrentAddress(): Promise<{ street: string; pincode: string }> {
  const { coords } = await new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Your browser cannot share location.'));
    navigator.geolocation.getCurrentPosition(
      resolve,
      () => reject(new Error('Location is off or blocked. Allow it in your browser, or type the address.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
  // OpenStreetMap's free lookup: fine for a button press, not for bulk use (1 request a second).
  const response = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${coords.latitude}&lon=${coords.longitude}`,
  ).catch(() => null);
  const a = response?.ok ? (await response.json()).address : null;
  if (!a) throw new Error("Couldn't look up your address. Please type it.");
  const parts = [a.road, a.neighbourhood, a.suburb, a.city || a.town || a.village, a.state];
  return {
    street: [...new Set(parts.filter(Boolean))].join(', '),
    pincode: /^\d{6}$/.test(a.postcode || '') ? a.postcode : '',
  };
}
