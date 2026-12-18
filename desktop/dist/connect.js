// Says what the window is waiting for. The app itself checks the server and loads its page.
const title = document.getElementById('title');
const detail = document.getElementById('detail');

if (window.__IW_SERVER__ && window.__IW_STARTS__) {
  title.textContent = 'Starting the server…';
  detail.textContent = `It runs in the background at ${window.__IW_SERVER__} and keeps your sessions going after you close this window.`;
} else if (window.__IW_SERVER__) {
  detail.textContent = `Waiting for the server at ${window.__IW_SERVER__}. Is it running? (pnpm workbench start runs it in the background; scripts/install-service.sh starts it at login.)`;
} else {
  title.textContent = 'Check the settings';
  detail.textContent = window.__IW_PROBLEM__ || 'No server address.';
}
