/**
 * Which stage a lead may move to. The board in the browser has the same rules (apps/web/src/utils/leadStages.ts);
 * tests/unit/lead-stages.spec.ts checks that both say the same.
 */
const STEP: Record<string, number> = { new: 0, contacted: 1, qualified: 2, quoted: 3, won: 4 };
const NAME: Record<string, string> = { new: 'New', contacted: 'Contacted', qualified: 'Qualified', quoted: 'Quoted', won: 'Won', lost: 'Lost' };

/** free = go; reason = say why first; lost = needs a reason for losing; no = not allowed, with the text to show */
export type Move = { kind: 'free' | 'reason' | 'lost' } | { kind: 'no'; text: string };

export function leadMove(from: string, to: string, who: { admin: boolean; hasOrder?: boolean }): Move {
  if (to === 'new') return { kind: 'no', text: 'This lead was contacted already, so it is not new any more.' };
  if (from === 'won') {
    if (who.hasOrder) return { kind: 'no', text: 'An order was made for this lead, so it stays Won.' };
    if (!who.admin) return { kind: 'no', text: 'Only an administrator can take a lead out of Won.' };
  }
  if (to === 'lost') return { kind: 'lost' };
  if (from === 'lost' || (STEP[to] ?? 0) < (STEP[from] ?? 0)) return { kind: 'reason' };
  return { kind: 'free' };
}

export const stageName = (status: string) => NAME[status] || status;
/** A move can be taken back for a moment. The button shows 10 seconds; the server gives a slow connection some more. */
export const UNDO_SECONDS = 25;

/** The line in the timeline: where the lead came from and where it went */
export const moveTitle = (from: string, to: string) => `Moved from ${stageName(from)} to ${stageName(to)}`;
