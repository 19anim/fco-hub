import express from 'express';
import { reportReset } from '../controllers/priceReset.controller.js';

const router = express.Router();

router.post('/reports', reportReset);

export default router;
