import express from 'express';
import { getSeason, listSeasons, saveAnchor, saveSeason } from '../controllers/priceReset.controller.js';
import { adminAuth, requirePermission } from '../middleware/adminAuth.js';

const router = express.Router();

router.get('/', adminAuth, requirePermission('priceResets.view'), listSeasons);
router.get('/:season', adminAuth, requirePermission('priceResets.view'), getSeason);
router.patch('/:season', adminAuth, requirePermission('priceResets.edit'), saveSeason);
router.put('/:season/anchors/:uic', adminAuth, requirePermission('priceResets.edit'), saveAnchor);

export default router;
