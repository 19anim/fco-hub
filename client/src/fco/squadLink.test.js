import { describe, expect, it } from 'vitest';
import { SQUAD_PATH, fillLinkedSquad, readSquadLink, squadSearch } from './squadLink.js';
import { FORMATION_OPTIONS, getActiveSquadSlots, getFormationSlots } from './squadHelpers.js';
import { POSITIONS_META } from './constants.js';
import { getDefaultInstructions, getInstructionGroup } from './tacticInstructions.js';

const cardId = (index, batch = '1669aa9bad') => `6b2d117f${batch}${(0xe12900 + index).toString(16)}`;

function card(index, slot, changes = {}) {
  return {
    id: cardId(index),
    name: `Card ${index}`,
    upgradeLevel: 1,
    instructions: getDefaultInstructions(slot.pos),
    tendency: { attack: 2, defense: 2 },
    ...changes,
  };
}

function fullSquad(formationId = '4-2-3-1', changes = {}) {
  const slots = getFormationSlots(formationId);
  return {
    formationId,
    customSlots: null,
    bySlotId: Object.fromEntries(slots.map((slot, index) => [slot.id, card(index, slot, changes)])),
  };
}

// The same squad with its first slot moved to another position.
function squadWithFirstSlotAt(pos) {
  const squad = fullSquad();
  squad.customSlots = getFormationSlots('4-2-3-1').map((slot, index) => (index === 0 ? { ...slot, pos } : slot));
  return squad;
}

const read = (search) => readSquadLink({ pathname: SQUAD_PATH, search });
const code = (squad) => squadSearch(squad).slice('?s='.length);

describe('squad links', () => {
  it('reads back the card and the grade of every slot', () => {
    const squad = fullSquad();
    squad.bySlotId.gk.upgradeLevel = 0;
    squad.bySlotId.st.upgradeLevel = 13;

    const { formationId, customSlots, cards } = read(squadSearch(squad));

    expect(formationId).toBe('4-2-3-1');
    expect(customSlots).toBeNull();
    expect(Object.keys(cards).sort()).toEqual(Object.keys(squad.bySlotId).sort());
    Object.entries(squad.bySlotId).forEach(([slotId, { id, upgradeLevel }]) => {
      expect(cards[slotId]).toMatchObject({ id, upgradeLevel });
    });
  });

  it('reads back instructions and tendency', () => {
    const squad = fullSquad();
    squad.bySlotId.st.instructions = { AR: 'AR 3', DP: 'DP', IN: 'IN 2', SR: 'SR 1' };
    squad.bySlotId.st.tendency = { attack: 3, defense: 1 };

    const { cards } = read(squadSearch(squad));

    expect(cards.st.instructions).toEqual({ AR: 'AR 3', DP: 'DP', IN: 'IN 2', SR: 'SR 1' });
    expect(cards.st.tendency).toEqual({ attack: 3, defense: 1 });
    expect(cards.gk.instructions).toEqual({});
    expect(cards.gk.tendency).toEqual({ attack: 2, defense: 2 });
  });

  it('can write every instruction of every position', () => {
    Object.keys(POSITIONS_META).forEach((pos) => {
      (getInstructionGroup(pos)?.categories || []).forEach((category) => category.options.forEach((option) => {
        const squad = squadWithFirstSlotAt(pos);
        const slotId = squad.customSlots[0].id;
        squad.bySlotId[slotId].instructions = { [category.category_code]: option.option_code };
        expect(read(squadSearch(squad)).cards[slotId].instructions[category.category_code]).toBe(option.option_code);
      }));
    });
  });

  it('gives a slot only the instructions that its position has', () => {
    const squad = squadWithFirstSlotAt('LB');
    const slotId = squad.customSlots[0].id;
    squad.bySlotId[slotId].instructions = { AR: 'AR 3', DP: 'DP 2', SR: 'SR 2' };

    expect(read(squadSearch(squad)).cards[slotId].instructions).toEqual({ AR: 'AR', IN: 'IN', SR: 'SR 2' });
  });

  it('keeps empty slots empty', () => {
    const slots = getFormationSlots('3-4-3');
    const squad = { formationId: '3-4-3', customSlots: null, bySlotId: { rb: card(4, slots[9]) } };
    expect(Object.keys(read(squadSearch(squad)).cards)).toEqual(['rb']);
  });

  it('reads back cards from different import batches', () => {
    const squad = fullSquad();
    const batches = ['1669aa9bad', '5e6c2103bf', '9739ad8373'];
    const ids = Object.keys(squad.bySlotId).map((slotId, index) => {
      squad.bySlotId[slotId].id = cardId(index, batches[index % 3]);
      return squad.bySlotId[slotId].id;
    });
    expect(Object.values(read(squadSearch(squad)).cards).map((item) => item.id)).toEqual(ids);
  });

  it('reads back slots that were moved on the pitch', () => {
    const squad = fullSquad('4-3-3');
    squad.customSlots = getFormationSlots('4-3-3').map((slot, index) => (
      index === 1 ? { ...slot, pos: 'CAM', x: 47.3, y: 33.9 } : { ...slot }
    ));

    const { customSlots } = read(squadSearch(squad));

    expect(customSlots.map(({ id, pos }) => [id, pos])).toEqual(squad.customSlots.map(({ id, pos }) => [id, pos]));
    customSlots.forEach((slot, index) => {
      expect(Math.abs(slot.x - squad.customSlots[index].x)).toBeLessThan(0.2);
      expect(Math.abs(slot.y - squad.customSlots[index].y)).toBeLessThan(0.2);
    });
    expect(customSlots[0]).toEqual(getFormationSlots('4-3-3')[0]);
  });

  it('can name every formation and every position', () => {
    FORMATION_OPTIONS.forEach(({ id }) => {
      expect(read(squadSearch(fullSquad(id))).formationId).toBe(id);
    });
    Object.keys(POSITIONS_META).forEach((pos) => {
      expect(getActiveSquadSlots(read(squadSearch(squadWithFirstSlotAt(pos))))[0].pos).toBe(pos);
    });
  });

  it('stays short enough to paste in a chat', () => {
    expect(squadSearch(fullSquad()).length).toBeLessThan(150);
  });

  it('writes nothing for a squad without cards', () => {
    expect(squadSearch({ formationId: '4-3-3', bySlotId: {}, customSlots: null })).toBe('');
  });

  // Links live on in chats. When this fails, the change breaks them: raise the version and keep reading version 1.
  it('still reads a link that was made with version 1', () => {
    const { formationId, customSlots, cards } = read('?s=1LsXlWAERZpqputay0Rf-EpADBrLRF_4SkB9SImstEX_hKQIiay0Rf-EpAyJrLRF_4SkEImstEX_hKQUiay0Rf-EpBiJrLRF_4SkHImstEX_hKQgiay0Rf-EpCSprLRF_4SkKAC8');
    expect(formationId).toBe('4-3-3');
    expect(customSlots[1]).toMatchObject({ pos: 'CAM' });
    expect(cards.gk).toEqual({ id: cardId(10), upgradeLevel: 5, instructions: {}, tendency: { attack: 2, defense: 2 } });
    expect(Object.keys(cards)).toHaveLength(11);
    expect(cards.st).toEqual({
      id: cardId(1),
      upgradeLevel: 8,
      instructions: { DS: 'DS 1', IN: 'IN', PF: 'PF 2', SC: 'SC' },
      tendency: { attack: 3, defense: 2 },
    });
  });

  it('is silent on addresses without a squad', () => {
    expect(read('')).toBeNull();
    expect(readSquadLink({ pathname: '/players', search: squadSearch(fullSquad()) })).toBeNull();
  });

  it('reports a damaged address', () => {
    const good = code(fullSquad());
    const swap = (index) => `${good.slice(0, index)}${good[index] === 'x' ? 'y' : 'x'}${good.slice(index + 1)}`;
    const damaged = [
      '', '1', '1%%%', '1Đội', `1${'A'.repeat(130)}`,
      good.slice(0, -1), good.slice(0, 60), `${good}A`, `${good}AAAA`,
      swap(5), swap(40), swap(90), good.toLowerCase(),
    ];
    damaged.forEach((value) => {
      expect(read(`?s=${encodeURIComponent(value)}`), value).toEqual({ error: 'damaged' });
    });
    expect(read('?s=%E0%A4%A')).toEqual({ error: 'damaged' });
  });

  it('tells a newer format from a damaged address', () => {
    expect(read(`?s=2${code(fullSquad()).slice(1)}`)).toEqual({ error: 'version' });
  });
});

describe('fillLinkedSquad', () => {
  it('joins the linked slots with the cards of the server', () => {
    const linked = read(squadSearch(fullSquad('4-3-3', { upgradeLevel: 8 })));
    const players = Object.values(linked.cards).map(({ id }) => ({ id, name: `Server ${id}`, salary: 20 }));

    const { squad, missing } = fillLinkedSquad(linked, players);

    expect(missing).toEqual([]);
    expect(squad.formationId).toBe('4-3-3');
    expect(squad.bySlotId.gk).toEqual({
      id: linked.cards.gk.id,
      name: `Server ${linked.cards.gk.id}`,
      salary: 20,
      upgradeLevel: 8,
      instructions: {},
      tendency: { attack: 2, defense: 2 },
    });
  });

  it('names the positions whose card the server does not have', () => {
    const linked = read(squadSearch(fullSquad('4-3-3')));
    const players = Object.values(linked.cards).filter(({ id }) => id !== linked.cards.gk.id).map(({ id }) => ({ id }));

    const { squad, missing } = fillLinkedSquad(linked, players);

    expect(missing).toEqual(['GK']);
    expect(squad.bySlotId).not.toHaveProperty('gk');
    expect(Object.keys(squad.bySlotId)).toHaveLength(10);
  });
});
