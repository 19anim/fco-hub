import mongoose from 'mongoose';

// The id of a player in the game, by the UIC under which the card source knows the same player.
const playerGameIdSchema = new mongoose.Schema({
  _id: { type: String }, // UIC
  playerId: { type: Number }, // missing when the player was not found
  checkedAt: { type: Date, default: Date.now },
}, { versionKey: false });

const PlayerGameId = mongoose.model('PlayerGameId', playerGameIdSchema);
export default PlayerGameId;
