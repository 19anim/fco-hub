import express from 'express';
import { getSyncStatus, startSync } from '../controllers/adminSync.controller.js';
import { adminAuth, requirePermission } from '../middleware/adminAuth.js';

const router = express.Router();

router.get('/', adminAuth, requirePermission('dataOps.view'), getSyncStatus);
router.post('/:job/run', adminAuth, requirePermission('dataOps.run'), startSync);

export default router;
