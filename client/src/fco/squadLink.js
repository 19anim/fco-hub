import { FORMATIONS, getActiveSquadSlots, getFormationSlots, normalizeSquadPlayerLevel } from './squadHelpers.js';
import { getDefaultTendency, getInstructionGroup, getInstructionOption } from './tacticInstructions.js';

// A whole squad inside the address: /squad-maker?s=<version><base64url of a bit stream>.
// The stream of version 1:
//   formation (6), slots were moved (1), and then for each of the 11 slots moved (1) [position (5), x (8), y (8)]
//   for each slot: has a card (1) [grade (4), card id, tendency changed (1) [attack (2), defense (2)],
//                                  instructions changed (1) [level of each instruction of the position (2)]]
//   checksum (8)
// Version 1 also depends on the order of the two lists below, on the slot order of each formation and on the
// instructions of each position. Append to the lists; any other change needs a new version.
export const SQUAD_PATH = '/squad-maker';
const PARAM = 's';
const VERSION = '1';

const FORMATION_IDS = [
  '3-4-3', '3-4-3-alt', '3-4-1-2', '3-2-3-2', '3-2-2-1-2', '3-1-2-1-3', '3-1-4-2', '4-5-1', '4-4-2', '4-4-2-alt',
  '4-4-1-1', '4-3-3', '4-3-3-alt', '4-3-2-1', '4-3-1-2', '4-2-4', '4-2-3-1', '4-2-2-2', '4-2-2-2-alt', '4-2-2-1-1',
  '4-2-1-3', '4-2-1-3-alt', '4-1-4-1', '4-1-3-2', '4-1-2-3', '4-1-2-3-alt', '4-1-2-1-2', '4-1-2-1-2-alt', '5-4-1',
  '5-3-2', '5-2-3', '5-2-1-2', '5-1-2-1-1',
];
const POSITIONS = [
  'GK', 'SW', 'CB', 'LCB', 'RCB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'LDM', 'RDM', 'CM', 'LCM', 'RCM', 'LM', 'RM',
  'CAM', 'LAM', 'RAM', 'LW', 'RW', 'CF', 'LF', 'RF', 'ST', 'LS', 'RS',
];

function checksum(bytes) {
  return bytes.reduce((crc, byte) => {
    let next = crc ^ byte;
    for (let bit = 0; bit < 8; bit += 1) next = ((next << 1) ^ (next & 0x80 ? 0x07 : 0)) & 0xff;
    return next;
  }, 0xff);
}

function createWriter() {
  let bits = '';
  return {
    put(value, width) { if (width) bits += Number(value).toString(2).padStart(width, '0'); },
    putHex(hex) { for (const digit of hex) this.put(parseInt(digit, 16), 4); },
    toCode() {
      const bytes = (bits.match(/.{1,8}/g) || []).map((byte) => parseInt(byte.padEnd(8, '0'), 2));
      return btoa(String.fromCharCode(...bytes, checksum(bytes)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
  };
}

// Throws on anything that toCode() cannot have written.
function createReader(code) {
  if (!/^[\w-]+$/.test(code)) throw new Error('Unexpected character');
  const bytes = [...atob(code.replace(/-/g, '+').replace(/_/g, '/'))].map((char) => char.charCodeAt(0));
  if (checksum(bytes.slice(0, -1)) !== bytes.at(-1)) throw new Error('Wrong checksum');
  const bits = bytes.slice(0, -1).map((byte) => byte.toString(2).padStart(8, '0')).join('');
  let at = 0;
  return {
    take(width) {
      if (at + width > bits.length) throw new Error('Too short');
      at += width;
      return width ? parseInt(bits.slice(at - width, at), 2) : 0;
    },
    takeHex(length) { return Array.from({ length }, () => this.take(4).toString(16)).join(''); },
    end() { if (bits.length - at >= 8) throw new Error('Too long'); },
  };
}

// Digits 9 to 18 of a card id are the same for all cards of one import, so a link holds them once.
// `seen` lists those already in the link; the index after its end announces a new one.
const batchIndexWidth = (seen) => (seen.length ? seen.length.toString(2).length : 0);

function putCardId(writer, id, seen) {
  const batch = id.slice(8, 18);
  const known = seen.indexOf(batch);
  writer.put(known < 0 ? seen.length : known, batchIndexWidth(seen));
  if (known < 0) {
    writer.putHex(batch);
    seen.push(batch);
  }
  writer.putHex(id.slice(0, 8) + id.slice(18));
}

function takeCardId(reader, seen) {
  const index = reader.take(batchIndexWidth(seen));
  if (index > seen.length) throw new Error('Unknown batch');
  if (index === seen.length) seen.push(reader.takeHex(10));
  const start = reader.takeHex(8);
  return start + seen[index] + reader.takeHex(6);
}

const instructionCodes = (pos) => (getInstructionGroup(pos)?.categories || []).map((category) => category.category_code);
// 'AR' is level 0, 'AR 3' is level 3.
const instructionLevel = (optionCode) => Number(String(optionCode).split(' ')[1] || 0);

function putCard(writer, player, pos, seen) {
  writer.put(normalizeSquadPlayerLevel(player.upgradeLevel), 4);
  putCardId(writer, player.id.toLowerCase(), seen);

  const { attack, defense } = { ...getDefaultTendency(), ...player.tendency };
  const hasTendency = attack !== 2 || defense !== 2;
  writer.put(hasTendency, 1);
  if (hasTendency) [attack, defense].forEach((level) => writer.put(level, 2));

  const levels = instructionCodes(pos)
    .map((code) => instructionLevel(getInstructionOption(pos, code, player.instructions?.[code])?.option_code));
  const hasInstructions = levels.some(Boolean);
  writer.put(hasInstructions, 1);
  if (hasInstructions) levels.forEach((level) => writer.put(level, 2));
}

function takeCard(reader, pos, seen) {
  const upgradeLevel = reader.take(4);
  if (upgradeLevel !== normalizeSquadPlayerLevel(upgradeLevel)) throw new Error('Unknown grade');
  const id = takeCardId(reader, seen);
  const tendency = reader.take(1) ? { attack: reader.take(2), defense: reader.take(2) } : getDefaultTendency();
  const hasInstructions = reader.take(1);
  const instructions = Object.fromEntries(instructionCodes(pos).map((code) => {
    const level = hasInstructions ? reader.take(2) : 0;
    return [code, getInstructionOption(pos, code, level ? `${code} ${level}` : code).option_code];
  }));
  return { id, upgradeLevel, instructions, tendency };
}

const isCard = (player) => /^[0-9a-f]{24}$/i.test(player?.id || '');

// The search part of the link of a squad, empty when the squad has no cards.
export function squadSearch(squad) {
  const slots = getActiveSquadSlots(squad);
  const cards = slots.map((slot) => squad.bySlotId?.[slot.id]);
  if (!cards.some(isCard)) return '';

  const writer = createWriter();
  const base = getFormationSlots(squad.formationId);
  writer.put(FORMATION_IDS.indexOf(squad.formationId), 6);
  const moved = slots.map((slot, index) => ['pos', 'x', 'y'].some((key) => slot[key] !== base[index][key]));
  writer.put(moved.some(Boolean), 1);
  if (moved.some(Boolean)) {
    slots.forEach(({ pos, x, y }, index) => {
      writer.put(moved[index], 1);
      if (!moved[index]) return;
      writer.put(POSITIONS.indexOf(pos), 5);
      [x, y].forEach((percent) => writer.put(Math.round((percent / 100) * 255), 8));
    });
  }

  const seen = [];
  cards.forEach((player, index) => {
    writer.put(isCard(player), 1);
    if (isCard(player)) putCard(writer, player, slots[index].pos, seen);
  });
  return `?${PARAM}=${VERSION}${writer.toCode()}`;
}

function decodeSquad(code) {
  const reader = createReader(code);
  const formationId = FORMATION_IDS[reader.take(6)];
  if (!FORMATIONS[formationId]) throw new Error('Unknown formation');

  const base = getFormationSlots(formationId);
  const customSlots = reader.take(1)
    ? base.map((slot) => {
      if (!reader.take(1)) return { ...slot };
      const pos = POSITIONS[reader.take(5)];
      if (!pos) throw new Error('Unknown position');
      return { id: slot.id, pos, x: (reader.take(8) / 255) * 100, y: (reader.take(8) / 255) * 100 };
    })
    : null;

  const seen = [];
  const cards = {};
  (customSlots || base).forEach((slot) => {
    if (reader.take(1)) cards[slot.id] = takeCard(reader, slot.pos, seen);
  });
  reader.end();
  return { formationId, customSlots, cards };
}

// The squad named by the address, { error: 'damaged' | 'version' } when it cannot be read, or null without one.
export function readSquadLink({ pathname, search } = window.location) {
  const code = pathname === SQUAD_PATH ? new URLSearchParams(search).get(PARAM) : null;
  if (code == null) return null;
  if (/^[2-9]/.test(code)) return { error: 'version' };
  if (!code.startsWith(VERSION)) return { error: 'damaged' };
  try {
    return decodeSquad(code.slice(VERSION.length));
  } catch {
    return { error: 'damaged' };
  }
}

// Puts the cards from the server into the slots. `missing` holds the positions whose card no longer exists.
export function fillLinkedSquad({ formationId, customSlots, cards }, players) {
  const byId = new Map(players.map((player) => [player.id, player]));
  const bySlotId = {};
  const missing = [];
  getActiveSquadSlots({ formationId, customSlots }).forEach(({ id: slotId, pos }) => {
    const card = cards[slotId];
    if (!card) return;
    if (byId.has(card.id)) bySlotId[slotId] = { ...byId.get(card.id), ...card };
    else missing.push(pos);
  });
  return { squad: { formationId, customSlots, bySlotId }, missing };
}
