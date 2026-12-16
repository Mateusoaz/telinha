const RETRY_AFTER_FAILURE_MS = 1500;
const HAVE_METADATA = 1;
const HAVE_CURRENT_DATA = 2;

function watchedFeedsOfKind(feed) {
  return feed === 'camera' ? appState.watchedCamerasByParticipantId : appState.watchedStreamsByBroadcasterId;
}

function listAllWatchedFeeds() {
  return [...appState.watchedStreamsByBroadcasterId.values(), ...appState.watchedCamerasByParticipantId.values()];
}

function tileKeyFor(feed, broadcasterId) {
  return `${feed}:${broadcasterId}`;
}

function describeFeedOf(participant, feed) {
  return feed === 'camera' ? participant.camera : participant.sharing;
}

function startWatching(broadcasterId, feed = 'screen') {
  const broadcaster = appState.participantsById.get(broadcasterId);
  if (!broadcaster || !describeFeedOf(broadcaster, feed) || !appState.roomConnection) return;
  const watchedFeeds = watchedFeedsOfKind(feed);
  if (watchedFeeds.has(broadcasterId)) return;

  const tile = createStreamTile(broadcasterId, feed);
  const viewer = new StreamViewer({
    feed,
    roomConnection: appState.roomConnection,
    broadcasterId,
    onStream: (stream) => {
      if (tile.video.srcObject !== stream) tile.video.srcObject = stream;
      tile.video.play().catch(() => {});
    },
    onConnectionStateChange: (state) => handleViewerConnectionState(broadcasterId, feed, state),
    onStats: (stats) => showStreamTileStats(broadcasterId, feed, stats),
  });
  watchedFeeds.set(broadcasterId, { feed, viewer, tile });
  renderRoomScreen();
}

function stopWatching(broadcasterId, { notifyBroadcaster = true, feed = 'screen' } = {}) {
  const watchedFeeds = watchedFeedsOfKind(feed);
  const watchedStream = watchedFeeds.get(broadcasterId);
  if (!watchedStream) return;
  watchedFeeds.delete(broadcasterId);
  watchedStream.viewer.close({ notifyBroadcaster });
  if (document.pictureInPictureElement === watchedStream.tile.video) document.exitPictureInPicture().catch(() => {});
  watchedStream.tile.video.srcObject = null;
  watchedStream.tile.element.remove();
  if (appState.focusedTileKey === tileKeyFor(feed, broadcasterId)) appState.focusedTileKey = null;
  renderRoomScreen();
}

function handleViewerConnectionState(broadcasterId, feed, state) {
  const watchedStream = watchedFeedsOfKind(feed).get(broadcasterId);
  if (!watchedStream) return;
  const message = watchedStream.tile.message;

  if (state === 'connected' && watchedStream.tile.video.readyState < HAVE_CURRENT_DATA) message.textContent = 'Carregando vídeo…';
  if (state === 'disconnected') message.textContent = 'Conexão instável…';
  if (state === 'failed') {
    message.textContent = 'A conexão falhou. Tentando de novo…';
    setTimeout(() => {
      if (watchedFeedsOfKind(feed).get(broadcasterId) === watchedStream) watchedStream.viewer.requestStream();
    }, RETRY_AFTER_FAILURE_MS);
  }
  if (state === 'ended') {
    const broadcaster = appState.participantsById.get(broadcasterId);
    stopWatching(broadcasterId, { notifyBroadcaster: false, feed });
    if (broadcaster && feed === 'screen') showToast(`${broadcaster.name} parou de compartilhar.`);
  }
}

function createStreamTile(broadcasterId, feed) {
  const broadcaster = appState.participantsById.get(broadcasterId);
  const isCamera = feed === 'camera';
  const video = createElement('video', { autoplay: true, playsinline: true, muted: isCamera });
  const stats = createElement('div', { class: 'tile-stats' }, '…');
  if (!savedPreferences.read('showStats', true)) stats.classList.add('hidden');
  const message = createElement('div', { class: 'tile-message' }, 'Conectando…');
  const sourceLabel = createElement('span', { class: 'tile-source-label' }, isCamera ? '' : broadcaster.sharing.sourceLabel);
  const badge = isCamera ? createElement('span', { class: 'camera-badge' }, '📷') : createElement('span', { class: 'live-badge' }, 'AO VIVO');
  const tileKey = tileKeyFor(feed, broadcasterId);

  const element = createElement('div', { class: `tile loading${isCamera ? ' camera-tile' : ''}` },
    video,
    createElement('div', { class: 'tile-header' }, badge, createElement('b', {}, broadcaster.name), sourceLabel),
    stats,
    message,
    createElement('div', { class: 'tile-controls' },
      ...(isCamera ? [] : createVolumeControls(video, broadcaster.name)),
      createElement('div', { class: 'spacer' }),
      createElement('button', { class: 'icon-button', title: 'Mostrar/esconder estatísticas', onclick: () => toggleStatsVisibility(stats) }, '📊'),
      createElement('button', { class: 'icon-button', title: 'Destacar', onclick: () => toggleFocus(tileKey) }, '⤢'),
      createElement('button', { class: 'icon-button', title: 'Janela flutuante (fica por cima de todas as janelas)', onclick: () => togglePictureInPicture(video) }, '⧉'),
      createElement('button', { class: 'icon-button', title: 'Tela cheia (ou clique duas vezes)', onclick: () => toggleFullscreen(element) }, '⛶'),
      createElement('button', { class: 'icon-button', title: isCamera ? 'Esconder a câmera' : 'Parar de assistir', onclick: () => closeTile(broadcasterId, feed) }, '✕')));

  video.addEventListener('dblclick', () => toggleFullscreen(element));
  video.addEventListener('playing', () => {
    element.classList.remove('loading');
    message.textContent = '';
  });
  video.addEventListener('enterpictureinpicture', () => {
    element.classList.add('in-picture-in-picture');
    message.textContent = 'Passando na janela flutuante';
  });
  video.addEventListener('leavepictureinpicture', () => {
    element.classList.remove('in-picture-in-picture');
    message.textContent = '';
    video.play().catch(() => {});
  });
  findElement('#stage-grid').append(element);
  return { key: tileKey, element, video, stats, message, sourceLabel };
}

function closeTile(broadcasterId, feed) {
  if (feed === 'camera') hideCameraOf(broadcasterId);
  else stopWatching(broadcasterId);
}

function createVolumeControls(video, broadcasterName) {
  const volumePreferenceKey = `volume.${broadcasterName}`;
  const muteButton = createElement('button', { class: 'icon-button', title: 'Mudo' }, '🔊');
  const volumeSlider = createElement('input', { type: 'range', min: 0, max: 1, step: 0.01, title: 'Volume' });
  volumeSlider.value = savedPreferences.read(volumePreferenceKey, 1);
  video.volume = Number(volumeSlider.value);

  const showMuteState = () => { muteButton.textContent = video.muted || video.volume === 0 ? '🔇' : '🔊'; };
  muteButton.addEventListener('click', () => {
    video.muted = !video.muted;
    showMuteState();
  });
  volumeSlider.addEventListener('input', () => {
    video.volume = Number(volumeSlider.value);
    video.muted = false;
    savedPreferences.write(volumePreferenceKey, video.volume);
    showMuteState();
  });
  return [muteButton, volumeSlider];
}

function toggleStatsVisibility(stats) {
  stats.classList.toggle('hidden');
  savedPreferences.write('showStats', !stats.classList.contains('hidden'));
}

function toggleFocus(tileKey) {
  appState.focusedTileKey = appState.focusedTileKey === tileKey ? null : tileKey;
  renderRoomScreen();
}

function togglePictureInPicture(video) {
  if (document.pictureInPictureElement === video) {
    document.exitPictureInPicture().catch(() => {});
    return;
  }
  if (video.readyState < HAVE_METADATA) {
    showToast('Espere o vídeo carregar pra abrir a janela flutuante.');
    return;
  }
  video.requestPictureInPicture().catch((error) => showToast(`Não deu pra abrir a janela flutuante: ${error.message}`, 'error'));
}

function toggleFullscreen(element) {
  if (document.fullscreenElement) document.exitFullscreen();
  else element.requestFullscreen().catch(() => {});
}

function updateStreamTileLabel(broadcasterId) {
  const watchedStream = appState.watchedStreamsByBroadcasterId.get(broadcasterId);
  const broadcaster = appState.participantsById.get(broadcasterId);
  if (watchedStream && broadcaster && broadcaster.sharing) watchedStream.tile.sourceLabel.textContent = broadcaster.sharing.sourceLabel;
}

function showStreamTileStats(broadcasterId, feed, stats) {
  const watchedStream = watchedFeedsOfKind(feed).get(broadcasterId);
  if (!watchedStream || !stats) return;
  const video = stats.video;
  const lines = [];
  if (video && video.width) lines.push(`${video.width}×${video.height} · ${Math.round(video.framesPerSecond || 0)} fps`);
  lines.push(`${formatMegabits(stats.kilobitsPerSecond)} Mbps${video && video.codecName ? ` · ${video.codecName}` : ''}`);
  if (typeof stats.roundTripSeconds === 'number') lines.push(`ping ${Math.round(stats.roundTripSeconds * 1000)} ms`);
  if (video && video.decoderName) lines.push(`decoder: ${video.decoderName}${video.usesHardwareDecoder ? ' (placa)' : ' (processador)'}`);
  watchedStream.tile.stats.replaceChildren(...lines.flatMap((line, index) => (index ? [createElement('br'), line] : [line])));
}
