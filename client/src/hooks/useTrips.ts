import { useState, useEffect, useCallback } from 'react';
import type { TripWithStops } from '../types';
import { fetchMapData, type MapData, fetchTripWithStops } from '../api/client';

export function useTripMap() {
  const [data, setData] = useState<MapData>({ trips: [], stops: [], photos: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchMapData(controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [version]);

  return { data, loading, error, reload };
}

export function useTripDetail(id: string | null) {
  const [trip, setTrip] = useState<TripWithStops | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) { setTrip(null); return; }
    try {
      setLoading(true);
      setError(null);
      const data = await fetchTripWithStops(id);
      setTrip(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  return { trip, loading, error, reload: load };
}
