import './instrument'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import ErrorBoundary from './components/ErrorBoundary'
import { installWebIssueReporter, markStaleBuildReload, reportClientIssue } from './services/clientIssueReporter'
import './index.css'
import { guessAcquisitionSource } from '@synth/shared'

installWebIssueReporter()

// Remember where the first visit came from (utm_source or an outside referrer) so onboarding
// can pre-pick "How did you hear about Synth?". First visit wins; never overwritten.
try {
  if (!localStorage.getItem('synth:landingSource')) {
    const utm = new URLSearchParams(window.location.search).get('utm_source');
    let ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* bad referrer */ }
    if (ref === window.location.hostname) ref = '';
    // Only a source that maps to an answer; an OAuth return or unknown site must not lock the slot.
    if (guessAcquisitionSource({ hasInvite: false, utmSource: utm, referrerHost: ref })) {
      localStorage.setItem('synth:landingSource', JSON.stringify({ utm, ref }));
    }
  }
} catch { /* storage blocked */ }

// Every deploy rewrites the hashed asset filenames, so a tab still running the previous
// build 404s the moment it lazy-loads a chunk it hasn't fetched yet ("Failed to fetch
// dynamically imported module"). Vite fires vite:preloadError for exactly this; reload
// once to pick up the new index.html. The timestamp guard stops a reload loop when the
// chunk is genuinely gone - the ErrorBoundary below shows the retry card instead.
const RELOAD_KEY = 'synth:chunk-reload';
window.addEventListener('vite:preloadError', (event) => {
  let last = 0;
  try { last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0; } catch { /* storage blocked */ }
  if (Date.now() - last < 10_000) {
    reportClientIssue({
      severity: 'failed_index',
      message: 'Failed to load the app index after a reload',
      context: 'vite:preloadError',
    });
    return;
  }
  event.preventDefault();
  markStaleBuildReload();
  try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* storage blocked */ }
  console.warn('[chunk] stale build detected, reloading');
  window.location.reload();
});

// Force deployment refresh - Chrome fixes applied
console.log('🚀 Main.tsx is executing...');

const rootElement = document.getElementById("root");
console.log('🔍 Root element:', rootElement);

if (!rootElement) {
  console.error('❌ Root element not found!');
} else {
  console.log('✅ Root element found, creating React root...');
  try {
    const root = createRoot(rootElement);
    console.log('✅ React root created, rendering App...');
    root.render(<ErrorBoundary><App /></ErrorBoundary>);
    console.log('✅ App rendered successfully!');
  } catch (error) {
    console.error('❌ Error rendering React app:', error);
    // Fallback: show something in the root element
    rootElement.innerHTML = '<h1>Error loading app</h1><p>Check console for details</p>';
  }
}
