import express from 'express';
import { getClubsByLeague, getPlayerDetail, getPlayerMeta, getPlayers } from '../controllers/player.controller.js';

const router = express.Router();

router.get('/',           getPlayers);
router.get('/meta',       getPlayerMeta);
router.get('/clubs',      getClubsByLeague);
router.get('/:id/detail', getPlayerDetail);

export default router;
