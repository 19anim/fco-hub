import express from 'express';
import { getPlayerSitemap } from '../controllers/sitemap.controller.js';

const router = express.Router();

router.get('/players.xml', getPlayerSitemap);

export default router;
