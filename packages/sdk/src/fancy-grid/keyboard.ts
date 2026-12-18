/**
 * Keyboard defaults for Brainstorm lists drawn by the grid. Its own Enter
 * edits the active cell; a list whose rows are host-drawn objects opens the
 * row's record instead, the way a click does.
 */

import type { KeyboardConfig } from "@react-fancy-grid/core/types";
import { matchesChord } from "../shortcut/chord";

export const OPEN_RECORD_CHORD = "Enter";

/** `keyboard.onKeyDown`: Enter opens the record under the cursor. */
export function openRecordOnEnter<TRecord>(): NonNullable<KeyboardConfig<TRecord>["onKeyDown"]> {
	return (event, ctx) => {
		// Enter on a control inside a row (its ⋯ button, a link) is that control's.
		if (event.target !== event.currentTarget) return false;
		if (!matchesChord(event.nativeEvent, OPEN_RECORD_CHORD)) return false;
		const cell = ctx.activeCell;
		if (!cell) return false;
		event.preventDefault();
		ctx.openRecord(cell.recordId);
		return true;
	};
}
