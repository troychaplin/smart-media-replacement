/**
 * Open the native file picker without a visible form control.
 *
 * Must be called synchronously from a user gesture (a click handler):
 * browsers only open a file dialog with transient user activation, so no
 * await may run before this.
 *
 * @return {Promise<File|null>} The chosen file, or null if the dialog was cancelled.
 */
export default function pickFile() {
	return new Promise(resolve => {
		const input = document.createElement('input');
		input.type = 'file';
		input.hidden = true;

		const finish = file => {
			input.remove();
			resolve(file);
		};

		input.addEventListener('change', () => finish(input.files?.[0] || null));
		input.addEventListener('cancel', () => finish(null));

		document.body.appendChild(input);
		input.click();
	});
}
