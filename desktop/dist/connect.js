// Waits for the workbench server, then loads its page. `no-cors` because the server sends no
// CORS headers: the answer is unreadable, but a network error still rejects, which is all we need.
const title = document.getElementById('title');
const detail = document.getElementById('detail');
const server = window.__IW_SERVER__;

if (!server) {
  title.textContent = 'Check the settings';
  detail.textContent = window.__IW_PROBLEM__ || 'No server address.';
} else {
  detail.textContent = `Waiting for the server at ${server}. Is it running? (scripts/install-service.sh starts it at login.)`;
  const attempt = () =>
    fetch(new URL('/api/health', server), { mode: 'no-cors', cache: 'no-store' }).then(
      () => window.location.replace(server),
      () => setTimeout(attempt, 2000),
    );
  attempt();
}
