import { createRoot } from '@wordpress/element';
import App from './App';

// No nonce middleware here: core registers one for wp-api-fetch on every
// admin screen, and a second copy would only duplicate the header.

const container = document.getElementById('smr-audit-root');
if (container) {
	createRoot(container).render(<App />);
}
