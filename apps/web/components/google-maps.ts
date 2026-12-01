'use client';

let loader: Promise<void> | null = null;

/** Loads the Google Maps JavaScript API once per page. */
export function loadGoogleMaps(key: string): Promise<void> {
  const w = window as any;
  if (!loader) {
    loader = new Promise<void>((resolve, reject) => {
      if (w.google?.maps?.importLibrary) return resolve();
      const s = document.createElement('script');
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&v=weekly&callback=__snowMapsReady`;
      s.async = true;
      w.__snowMapsReady = () => resolve();
      s.onerror = () => reject(new Error('Google Maps did not load'));
      document.head.appendChild(s);
    });
    loader.catch(() => { loader = null; });
  }
  return loader;
}

/** One Google Maps library ("places", "maps", "marker"…). */
export async function googleLibrary(key: string, name: string): Promise<any> {
  await loadGoogleMaps(key);
  return (window as any).google.maps.importLibrary(name);
}
