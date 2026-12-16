/** The last time a lead changed stage: from where, why, who and when. */
import React from 'react';
import { format } from 'date-fns';
import type { LeadActivity } from '../../types';

export const lastMoveOf = (list?: LeadActivity[]) => list?.find((a) => a.type === 'status_change');

export function LastMove({ move }: { move: LeadActivity }) {
  return (
    <>
      <p className="font-semibold">{move.title}</p>
      {move.description && <p className="mt-0.5 break-words">{move.description}</p>}
      <p className="mt-0.5 text-slate-500 dark:text-slate-400">
        {move.performedBy?.name ? `${move.performedBy.name}, ` : ''}
        {format(new Date(move.createdAt), 'dd MMM yyyy, hh:mm a')}
      </p>
    </>
  );
}
