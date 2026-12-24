import express from 'express';
import { listSeasons } from '../controllers/season.controller.js';

const router = express.Router();

router.get('/fifaaddict/seasons', listSeasons);

export default router;
