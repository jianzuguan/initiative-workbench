// Says what the window is waiting for. The app itself checks the server and loads its page.
const title = document.getElementById('title');
const detail = document.getElementById('detail');

if (window.__IW_SERVER__) {
  detail.textContent = `Waiting for the server at ${window.__IW_SERVER__}. Is it running? (scripts/install-service.sh starts it at login.)`;
} else {
  title.textContent = 'Check the settings';
  detail.textContent = window.__IW_PROBLEM__ || 'No server address.';
}
