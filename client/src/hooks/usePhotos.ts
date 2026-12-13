import { useState, useEffect, useCallback } from 'react';
import type { Photo } from '../types';
import { fetchGeotaggedPhotos } from '../api/client';

export function useGeotaggedPhotos() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await fetchGeotaggedPhotos();
      setPhotos(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return { photos, loading, error, reload: load };
}
