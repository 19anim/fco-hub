import express from 'express';
import { getEvents, scanEvents, getEventById } from '../controllers/event.controller.js';
import { adminAuth, requirePermission } from '../middleware/adminAuth.js';

const router = express.Router();

// GET /api/events - Get all events (with optional filters)
router.get('/', getEvents);

// POST /api/events/scan - Trigger event scan (admin only; the cron job does not use this route)
router.post('/scan', adminAuth, requirePermission('dataOps.run'), scanEvents);

// GET /api/events/:id - Get single event by ID
router.get('/:id', getEventById);

export default router;