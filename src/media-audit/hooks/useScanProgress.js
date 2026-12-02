import { useState, useEffect, useRef, useCallback } from '@wordpress/element';
import apiFetch from '@wordpress/api-fetch';

/** REST resource for the index: GET status, POST start a scan, DELETE clear. */
export const INDEX_ROUTE = '/smart-media-replacement/v1/audit-index';

const IDLE = { status: 'idle', progress: 0, total: 0 };

export default function useScanProgress({ onComplete } = {}) {
	const [state, setState] = useState(() => window.smrAuditData?.initialProgress || IDLE);

	const prevStatusRef = useRef(state.status);
	const intervalRef = useRef(null);
	const onCompleteRef = useRef(onComplete);
	onCompleteRef.current = onComplete;

	const poll = useCallback(() => {
		apiFetch({ path: INDEX_ROUTE })
			.then(data => {
				setState(data);
				if (prevStatusRef.current === 'scanning' && data.status !== 'scanning') {
					clearInterval(intervalRef.current);
					intervalRef.current = null;
					onCompleteRef.current?.();
				}
				prevStatusRef.current = data.status;
			})
			.catch(() => {});
	}, []);

	useEffect(() => {
		if (state.status === 'scanning' && !intervalRef.current) {
			intervalRef.current = setInterval(poll, 2000);
		}
		return () => {
			if (intervalRef.current && state.status !== 'scanning') {
				clearInterval(intervalRef.current);
				intervalRef.current = null;
			}
		};
	}, [state.status, poll]);

	const startScan = useCallback(() => {
		apiFetch({ path: INDEX_ROUTE, method: 'POST' })
			.then(data => {
				prevStatusRef.current = 'scanning';
				setState(data?.status === 'scanning' ? data : { ...IDLE, status: 'scanning' });
			})
			.catch(() => {});
	}, []);

	const resetToIdle = useCallback(() => {
		setState(IDLE);
		prevStatusRef.current = 'idle';
	}, []);

	return { ...state, startScan, resetToIdle };
}
