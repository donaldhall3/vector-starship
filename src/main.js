// Main Entrypoint & UI Wiring for Vector Starship
import { RetroAudio } from './audio.js';
import { VectorStarshipGame } from './game.js';
import { InputManager } from './input.js';
import { VectorRenderer } from './renderer.js';

const canvas = document.getElementById('game-canvas');
const renderer = new VectorRenderer(canvas);
const input = new InputManager(canvas);
const audio = new RetroAudio();

// DOM references
const screenTitle = document.getElementById('screen-title');
const screenPause = document.getElementById('screen-pause');
const screenEnd = document.getElementById('screen-end');
const gamepadBanner = document.getElementById('gamepad-banner');

const btnLaunch = document.getElementById('btn-launch');
const btnInvert = document.getElementById('btn-invert');
const btnCrt = document.getElementById('btn-crt');
const btnMute = document.getElementById('btn-mute');
const btnFullscreen = document.getElementById('btn-fullscreen');
const btnQuit = document.getElementById('btn-quit');

const btnResume = document.getElementById('btn-resume');
const btnPauseCam = document.getElementById('btn-pause-cam');
const btnPauseInvert = document.getElementById('btn-pause-invert');
const btnPauseCrt = document.getElementById('btn-pause-crt');
const btnPauseMute = document.getElementById('btn-pause-mute');
const btnPauseFs = document.getElementById('btn-pause-fs');
const btnRestart = document.getElementById('btn-restart');
const btnPauseQuit = document.getElementById('btn-pause-quit');

const endEyebrow = document.getElementById('end-eyebrow');
const endTitle = document.getElementById('end-title');
const endSubtitle = document.getElementById('end-subtitle');
const statScore = document.getElementById('stat-score');
const statKills = document.getElementById('stat-kills');
const statLevel = document.getElementById('stat-level');
const statHigh = document.getElementById('stat-high');
const btnNextLevel = document.getElementById('btn-next-level');
const btnRetry = document.getElementById('btn-retry');
const btnMenu = document.getElementById('btn-menu');

let crtEnabled = true;

// The pause screen shows the same controls list as the title screen
document.getElementById('pause-controls').append(screenTitle.querySelector('.controls-grid').cloneNode(true));

const game = new VectorStarshipGame(input, audio, {
  onStateChange: (state) => syncScreens(state),
  onSettingsChange: () => syncButtons(),
});

// Expose for debugging or future opening-sequence module integration
window.VECTOR_STARSHIP = game;

function syncButtons() {
  const invText = `PITCH: ${input.invertPitch ? 'INVERTED' : 'NORMAL'}`;
  const crtText = `CRT FX: ${crtEnabled ? 'ON' : 'OFF'}`;
  const muteText = `AUDIO: ${audio.muted ? 'MUTED' : 'ON'}`;
  const camText = `CAMERA: ${game.cameraMode === 'first' ? '1ST-COCKPIT' : '3RD-CHASE'}`;

  btnInvert.textContent = invText;
  btnPauseInvert.textContent = invText;
  btnCrt.textContent = crtText;
  btnPauseCrt.textContent = crtText;
  btnMute.textContent = muteText;
  btnPauseMute.textContent = muteText;
  btnPauseCam.textContent = camText;
}

function syncScreens(state) {
  screenTitle.classList.toggle('visible', state === 'TITLE');
  screenPause.classList.toggle('visible', state === 'PAUSED');
  screenEnd.classList.toggle('visible', state === 'VICTORY' || state === 'GAME_OVER');
  document.body.classList.toggle('playing', state === 'PLAYING');
  // Otherwise Enter would re-press a button on the now-hidden overlay
  if (document.activeElement) document.activeElement.blur();

  if (state === 'VICTORY' || state === 'GAME_OVER') {
    const won = state === 'VICTORY';
    endEyebrow.textContent = won
      ? `LEVEL ${String(game.level).padStart(2, '0')} CLEARED`
      : 'MAYDAY // HULL BREACH';
    endTitle.textContent = won ? 'KILLER STATION DESTROYED' : 'SHIP DESTROYED';
    endTitle.classList.toggle('victory', won);
    endTitle.classList.toggle('defeat', !won);
    endSubtitle.textContent = won
      ? `LEVEL ${game.level + 1} BRINGS A LARGER FLEET AND A TOUGHER STATION.`
      : 'THE ALIENS TOOK TOO MUCH OUT OF YOUR HULL. RESTART THE LEVEL WITH A FRESH SHIP.';

    statScore.textContent = String(game.score).padStart(6, '0');
    statKills.textContent = String(game.kills);
    statLevel.textContent = String(game.level).padStart(2, '0');
    statHigh.textContent = String(game.highScore).padStart(6, '0');

    btnNextLevel.classList.toggle('hidden', !won);
    btnRetry.textContent = won ? 'NEW GAME' : `RESTART LEVEL ${String(game.level).padStart(2, '0')}`;
  }
  syncButtons();
}

function updateGamepadBanner() {
  if (input.gamepadConnected) {
    gamepadBanner.classList.add('connected');
    gamepadBanner.textContent = `XBOX CONTROLLER LINKED: ${input.gamepadName.slice(0, 48).toUpperCase()} — PRESS A OR START TO LAUNCH`;
  } else {
    gamepadBanner.classList.remove('connected');
    gamepadBanner.textContent = 'NO XBOX CONTROLLER DETECTED — CONNECT VIA USB/BLUETOOTH & PRESS ANY BUTTON TO LINK';
  }
}

// Button Event Handlers
btnLaunch.addEventListener('click', () => {
  audio.init();
  audio.playUiBlip(1040);
  game.startNewGame(1, false);
});

const toggleInvert = () => {
  audio.init();
  input.invertPitch = !input.invertPitch;
  audio.playUiBlip(input.invertPitch ? 640 : 840);
  syncButtons();
};

const toggleCrt = () => {
  audio.init();
  crtEnabled = !crtEnabled;
  document.body.classList.toggle('crt-off', !crtEnabled);
  audio.playUiBlip(740);
  syncButtons();
};

const toggleMute = () => {
  audio.init();
  audio.toggleMute();
  if (!audio.muted) audio.playUiBlip(880);
  syncButtons();
};

btnInvert.addEventListener('click', toggleInvert);
btnPauseInvert.addEventListener('click', toggleInvert);
btnCrt.addEventListener('click', toggleCrt);
btnPauseCrt.addEventListener('click', toggleCrt);
btnMute.addEventListener('click', toggleMute);
btnPauseMute.addEventListener('click', toggleMute);

btnResume.addEventListener('click', () => game.togglePause());
btnPauseCam.addEventListener('click', () => {
  game.toggleCamera();
  syncButtons();
});
btnRestart.addEventListener('click', () => {
  audio.playUiBlip(920);
  game.restartLevel();
});

btnNextLevel.addEventListener('click', () => {
  audio.playUiBlip(1120);
  game.startNewGame(game.level + 1, true);
});
btnRetry.addEventListener('click', () => {
  audio.playUiBlip(960);
  if (game.state === 'GAME_OVER') game.restartLevel();
  else game.startNewGame(1, false);
});
btnMenu.addEventListener('click', () => {
  audio.playUiBlip(540);
  game.returnToTitle();
});

if (window.desktopApp && window.desktopApp.isElectron) {
  btnFullscreen.classList.remove('hidden');
  btnQuit.classList.remove('hidden');
  btnPauseFs.classList.remove('hidden');
  btnPauseQuit.classList.remove('hidden');

  const toggleFs = () => window.desktopApp.toggleFullscreen();
  const quitApp = () => window.desktopApp.quit();

  btnFullscreen.addEventListener('click', toggleFs);
  btnPauseFs.addEventListener('click', toggleFs);
  btnQuit.addEventListener('click', quitApp);
  btnPauseQuit.addEventListener('click', quitApp);
}

window.addEventListener('resize', () => renderer.resize());

syncButtons();
syncScreens('TITLE');

// Main 60+ FPS Loop
let lastTime = performance.now();
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  game.update(dt);
  renderer.render(game);
  updateGamepadBanner();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
