import { Router, Request, Response } from 'express';
import { getStopsByTripId, getPhotosByStopId } from '../db/queries.js';

const router = Router();

/** GET /api/stops?tripId=xxx — 获取 Trip 下的所有 Stops */
router.get('/', async (req: Request, res: Response) => {
  try {
    const tripId = req.query.tripId as string;
    if (!tripId) {
      res.status(400).json({ error: 'tripId is required' });
      return;
    }
    const stops = await getStopsByTripId(tripId);
    res.json(stops);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/stops/:id/photos — 获取 Stop 下的所有照片 */
router.get('/:id/photos', async (req: Request, res: Response) => {
  try {
    const photos = await getPhotosByStopId(req.params.id);
    res.json(photos);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
