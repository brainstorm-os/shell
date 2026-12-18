/**
 * `<InlineRenameInput>` — the React rename field: Enter or blur commit the
 * trimmed name, Escape cancels, and a blank or unchanged name is a cancel.
 * The same contract as the DOM `beginInlineEdit` the detail route still uses.
 */

import { useState } from "react";

export type InlineRenameInputProps = {
	initial: string;
	ariaLabel: string;
	className: string;
	placeholder?: string;
	onCommit(name: string): void;
	onCancel(): void;
};

export function InlineRenameInput(props: InlineRenameInputProps) {
	const [value, setValue] = useState(props.initial);
	const [settled, setSettled] = useState(false);
	const finish = (commit: boolean) => {
		if (settled) return;
		setSettled(true);
		const name = value.trim();
		if (commit && name.length > 0 && name !== props.initial) props.onCommit(name);
		else props.onCancel();
	};
	return (
		<input
			className={`bs-input ${props.className}`}
			aria-label={props.ariaLabel}
			placeholder={props.placeholder}
			autoComplete="off"
			spellCheck={false}
			// biome-ignore lint/a11y/noAutofocus: the field appears only because the user asked to rename.
			autoFocus
			value={value}
			onChange={(event) => setValue(event.target.value)}
			onBlur={() => finish(true)}
			onKeyDown={(event) => {
				// keyboard-exempt: Enter / Escape inside this editable <input>; the
				// shortcut registry suppresses single keys in editable fields.
				if (event.key === "Enter") {
					event.preventDefault();
					event.stopPropagation();
					finish(true);
				} else if (event.key === "Escape") {
					event.preventDefault();
					event.stopPropagation();
					finish(false);
				}
			}}
		/>
	);
}
