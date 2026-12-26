const stage = document.querySelector('.stage');
const openButton = document.querySelector('.open-button');
const pullButton = document.querySelector('.pull-button');
const hint = document.querySelector('.hint');
const hintText = document.querySelector('.hint-text');
const spread = document.querySelector('.spread');
const cards = [...document.querySelectorAll('.card')];
const videoScreen = document.querySelector('.video-screen');
const video = videoScreen.querySelector('video');
const playButton = document.querySelector('.play-button');
const errorPanel = document.querySelector('.video-error');
const loadingPanel = document.querySelector('.video-loading');
const directVideo = document.querySelector('.video-direct');
const confirmViewed = document.querySelector('.confirm-viewed');
const oracle = document.querySelector('.oracle');
const status = document.querySelector('.sr-only[role="status"]');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const testSources = [
  { src: 'videos/test.mp4', type: 'video/mp4; codecs="avc1.42C01F, mp4a.40.2"' },
  { src: 'videos/test.webm', type: 'video/webm; codecs="vp8, opus"' }
];
const videoSources = {
  liza: [
    { src: 'videos/liza.mp4', type: testSources[0].type },
    { src: 'videos/liza.webm', type: testSources[1].type }
  ],
  polya: [
    { src: 'videos/polya.mp4', type: 'video/mp4; codecs="avc1.64001F, mp4a.40.2"' },
    { src: 'videos/polya.webm', type: testSources[1].type }
  ],
  nina: [
    { src: 'videos/nina.mp4', type: testSources[0].type },
    { src: 'videos/nina.webm', type: testSources[1].type }
  ],
  yulia: [
    { src: 'videos/yulia.mp4', type: testSources[0].type },
    { src: 'videos/yulia.webm', type: testSources[1].type }
  ]
};
const predictions = Object.fromEntries(cards.map(card => [card.dataset.card, {
  name: card.querySelector('.card-name').textContent,
  nickname: card.querySelector('.card-nickname').textContent,
  sources: videoSources[card.dataset.card]
}]));

// Each new visit and each completed round starts with a fresh deck.
const watched = new Set();
try { localStorage.removeItem('anya-birthday-watched-v2'); } catch {}

let activeCard = null;
let playbackToken = 0;
let mediaAttempt = 0;
let availableSources = [];
let sourceIndex = -1;
let loadingTimer = 0;
let dragStart = null;
let moved = false;
let dealTimer = 0;
let returnTimer = 0;

function state() { return stage.dataset.state; }
function setState(value) { stage.dataset.state = value; }
function duration(ms) { return reducedMotion.matches ? 0 : ms; }

function updateCards() {
  cards.forEach(card => {
    const seen = watched.has(card.dataset.card);
    const prediction = predictions[card.dataset.card];
    card.classList.toggle('watched', seen);
    card.setAttribute('aria-label', `${prediction.name} — ${prediction.nickname}${seen ? ', просмотрено, можно повторить' : ''}`);
  });
}

function openDeck() {
  if (state() !== 'closed') return;
  openButton.hidden = true;
  setState('opening');
  setTimeout(() => {
    if (state() !== 'opening') return;
    setState('opened');
    pullButton.hidden = false;
    hintText.textContent = 'Потяни карту вверх';
    status.textContent = 'Колода открыта. Потяни карту вверх или нажми на неё.';
    pullButton.focus({ preventScroll: true });
  }, duration(760));
}

function deal() {
  if (state() !== 'opened') return;
  // Measure the mouth of the open box before the deck starts moving.
  const box = stage.querySelector('.pack').getBoundingClientRect();
  const table = stage.getBoundingClientRect();
  const origin = box.top - table.top + box.height * .07;
  for (const card of cards) {
    const style = getComputedStyle(card);
    const x = parseFloat(style.getPropertyValue('--x'));
    const y = parseFloat(style.getPropertyValue('--y'));
    card.style.setProperty('--flight-x', (50 - x) * table.width / 100 + 'px');
    card.style.setProperty('--flight-y', origin - y * table.height / 100 + 'px');
  }
  pullButton.hidden = true;
  dragStart = null;
  moved = false;
  stage.classList.remove('dragging');
  stage.style.setProperty('--pull', '-40px');
  setState('dealing');
  dealTimer = setTimeout(showSpread, reducedMotion.matches ? 1020 : 1480);
}

function showSpread() {
  clearTimeout(dealTimer);
  stage.style.removeProperty('--pull');
  oracle.hidden = true;
  spread.hidden = false;
  setState('spread');
  hintText.textContent = 'Чьё поздравление‑предсказание хочешь узнать?';
  hint.disabled = true;
  spread.inert = false;
  updateCards();
  status.textContent = 'Выбери одну из четырёх карт.';
}

function resetPlayer() {
  video.muted = true;
  playbackToken++;
  mediaAttempt++;
  clearTimeout(returnTimer);
  stopLoading();
  activeCard?.classList.remove('selected');
  activeCard = null;
  availableSources = [];
  sourceIndex = -1;
  if (video.webkitDisplayingFullscreen && video.webkitExitFullscreen) video.webkitExitFullscreen();
  if (document.fullscreenElement && videoScreen.contains(document.fullscreenElement)) {
    Promise.resolve(document.exitFullscreen?.()).catch(() => {});
  }
  video.pause();
  video.removeAttribute('src');
  video.load();
  videoScreen.classList.remove('visible');
  videoScreen.hidden = true;
  playButton.hidden = true;
  errorPanel.hidden = true;
  confirmViewed.hidden = true;
}

function stopLoading() {
  clearTimeout(loadingTimer);
  loadingTimer = 0;
  loadingPanel.hidden = true;
}

function startLoading() {
  if (!activeCard || state() !== 'video' || !errorPanel.hidden || !playButton.hidden) return;
  loadingPanel.hidden = false;
  if (loadingTimer) return;
  const attempt = mediaAttempt;
  loadingTimer = setTimeout(() => {
    loadingTimer = 0;
    if (activeCard && state() === 'video' && attempt === mediaAttempt) nextSource();
  }, 15000);
}

function showVideoError() {
  stopLoading();
  video.pause();
  playButton.hidden = true;
  errorPanel.hidden = false;
}

function nextSource() {
  if (!activeCard || state() !== 'video') return;
  stopLoading();
  if (sourceIndex + 1 >= availableSources.length) {
    showVideoError();
    return;
  }
  mediaAttempt++;
  sourceIndex++;
  errorPanel.hidden = true;
  playButton.hidden = true;
  video.src = availableSources[sourceIndex].src;
  video.load();
  tryPlay();
}

function beginPlayback(prediction) {
  const supported = prediction.sources.filter(source => video.canPlayType(source.type));
  availableSources = supported.length ? supported : prediction.sources;
  sourceIndex = -1;
  directVideo.href = prediction.sources[0].src;
  confirmViewed.hidden = true;
  nextSource();
}

function tryPlay() {
  if (!activeCard || state() !== 'video' || !videoScreen.classList.contains('visible')) return;
  if (document.hidden) {
    stopLoading();
    playButton.hidden = false;
    return;
  }
  const attempt = mediaAttempt;
  errorPanel.hidden = true;
  playButton.hidden = true;
  video.muted = false;
  if (video.readyState < 3) startLoading();
  Promise.resolve(video.play()).catch(error => {
    if (attempt !== mediaAttempt || !activeCard || state() !== 'video') return;
    if (error.name === 'NotSupportedError') {
      nextSource();
    } else if (errorPanel.hidden && video.paused) {
      stopLoading();
      playButton.hidden = false;
    }
  });
}

function selectCard(card) {
  if (state() !== 'spread' || spread.inert) return;
  const prediction = predictions[card.dataset.card];
  activeCard = card;
  card.classList.add('selected');
  setState('video');
  spread.inert = true;
  videoScreen.querySelector('.video-name').textContent = prediction.name;
  videoScreen.querySelector('.video-nickname').textContent = prediction.nickname;
  playbackToken++;
  const token = playbackToken;
  setTimeout(() => {
    if (token !== playbackToken) return;
    videoScreen.hidden = false;
    // Start the fade before attaching any media to the player.
    void videoScreen.offsetWidth;
    videoScreen.classList.add('visible');
    videoScreen.querySelector('.back').focus({ preventScroll: true });
    setTimeout(() => {
      if (token === playbackToken && activeCard === card && state() === 'video') {
        beginPlayback(prediction);
      }
    }, duration(300));
  }, duration(650));
}

function returnToSpread() {
  if (state() !== 'video') return;
  const previous = activeCard;
  resetPlayer();
  if (watched.size === Object.keys(predictions).length) {
    showOracle();
  } else {
    showSpread();
    // The returning card temporarily covers neighbouring hit targets.
    spread.inert = true;
    const token = playbackToken;
    setTimeout(() => {
      if (state() !== 'spread' || token !== playbackToken) return;
      spread.inert = false;
      previous?.focus({ preventScroll: true });
    }, duration(850));
  }
}

function showOracle() {
  spread.hidden = true;
  setState('oracle');
  watched.clear();
  updateCards();
  spread.inert = true;
  oracle.hidden = false;
  oracle.scrollTop = 0;
  status.textContent = 'Все предсказания просмотрены. Послание оракула.';
  oracle.querySelector('h1').focus({ preventScroll: true });
}

function restart() {
  watched.clear();
  updateCards();
  oracle.hidden = true;
  spread.hidden = false;
  spread.inert = true;
  hint.disabled = false;
  hintText.textContent = 'Открой поздравительную колоду';
  openButton.hidden = false;
  pullButton.hidden = true;
  setState('closed');
  openButton.focus({ preventScroll: true });
}

openButton.addEventListener('click', openDeck);
hint.addEventListener('click', () => {
  if (state() === 'closed') openDeck();
  else if (state() === 'opened') deal();
});

pullButton.addEventListener('pointerdown', event => {
  if (state() !== 'opened') return;
  dragStart = event.clientY;
  moved = false;
  stage.classList.add('dragging');
  pullButton.setPointerCapture(event.pointerId);
});
pullButton.addEventListener('pointermove', event => {
  if (dragStart === null || state() !== 'opened') return;
  const distance = Math.max(0, dragStart - event.clientY);
  moved ||= distance > 6;
  stage.style.setProperty('--pull', '-' + Math.min(90, distance) + 'px');
  if (distance >= 32) deal();
});
pullButton.addEventListener('pointerup', () => {
  dragStart = null;
  stage.classList.remove('dragging');
  if (state() === 'opened') stage.style.removeProperty('--pull');
});
pullButton.addEventListener('pointercancel', () => {
  dragStart = null;
  moved = false;
  stage.classList.remove('dragging');
  if (state() === 'opened') stage.style.removeProperty('--pull');
});
pullButton.addEventListener('click', () => {
  if (!moved) deal();
  moved = false;
});

spread.addEventListener('animationend', event => {
  if (state() === 'dealing' && ['toss-card', 'deal-flat'].includes(event.animationName) && event.target.dataset.card === 'yulia') {
    showSpread();
  }
});

video.muted = true;
document.addEventListener('visibilitychange', () => {
  if (document.hidden && activeCard) {
    video.pause();
    stopLoading();
  }
});
window.addEventListener('pagehide', () => {
  if (activeCard) returnToSpread();
});
window.addEventListener('pageshow', event => {
  if (event.persisted && state() === 'spread') {
    watched.clear();
    updateCards();
  }
});
cards.forEach(card => card.addEventListener('click', () => selectCard(card)));
videoScreen.querySelector('.back').addEventListener('click', () => returnToSpread());
playButton.addEventListener('click', tryPlay);
videoScreen.querySelector('.retry').addEventListener('click', () => {
  if (!activeCard) return;
  beginPlayback(predictions[activeCard.dataset.card]);
});
directVideo.addEventListener('click', () => { confirmViewed.hidden = false; });
confirmViewed.addEventListener('click', finishVideo);
video.addEventListener('canplay', stopLoading);
video.addEventListener('playing', () => {
  stopLoading();
  playButton.hidden = true;
  errorPanel.hidden = true;
});
video.addEventListener('waiting', () => { if (!video.paused) startLoading(); });
video.addEventListener('stalled', () => { if (!video.paused) startLoading(); });
video.addEventListener('pause', () => { if (video.readyState >= 2) stopLoading(); });
video.addEventListener('error', () => {
  if (!activeCard || state() !== 'video' || !video.error || video.error.code === 1) return;
  nextSource();
});
function finishVideo() {
  if (!activeCard || state() !== 'video') return;
  stopLoading();
  watched.add(activeCard.dataset.card);
  clearTimeout(returnTimer);
  returnTimer = setTimeout(() => returnToSpread(), duration(450));
}
video.addEventListener('ended', finishVideo);
oracle.querySelector('.oracle-back').addEventListener('click', showSpread);
oracle.querySelector('.restart').addEventListener('click', restart);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && state() === 'video') returnToSpread();
});
updateCards();
