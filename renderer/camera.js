const CAMERA_SHARE_SETTINGS = { resolution: '720', framesPerSecond: 30, bitrateMegabits: 2, priority: 'motion', shareAudio: false, codec: 'vp8', uploadLimitMegabits: 0 };
const CAMERA_IDEAL_SIZE = { width: 1280, height: 720 };
const CAMERA_ERROR_MESSAGES = {
  NotFoundError: 'Nenhuma câmera encontrada.',
  NotAllowedError: 'O Windows bloqueou a câmera. Libere em Configurações > Privacidade e segurança > Câmera.',
  NotReadableError: 'A câmera está ocupada por outro programa (Discord, OBS…). Desligue ela lá e tente de novo.',
};

function buildCameraConstraints(deviceId) {
  const constraints = {
    width: { ideal: CAMERA_IDEAL_SIZE.width },
    height: { ideal: CAMERA_IDEAL_SIZE.height },
    frameRate: { ideal: MAX_FRAMES_PER_SECOND, max: MAX_FRAMES_PER_SECOND },
  };
  if (deviceId) constraints.deviceId = { exact: deviceId };
  return constraints;
}

function createCameraCapturer(deviceId) {
  return async () => {
    const cameraStream = await navigator.mediaDevices.getUserMedia({ video: buildCameraConstraints(deviceId), audio: false });
    return cameraStream.getVideoTracks()[0];
  };
}

async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  return devices.filter((device) => device.kind === 'videoinput');
}

async function findSavedCameraId() {
  const savedCameraId = savedPreferences.read('cameraDeviceId', null);
  const cameras = await listCameras();
  return cameras.some((camera) => camera.deviceId === savedCameraId) ? savedCameraId : null;
}

function describeCameraError(error) {
  return CAMERA_ERROR_MESSAGES[error && error.name] || `Não deu pra ligar a câmera: ${error && error.message}`;
}

async function turnCameraOn() {
  if (appState.myCamera || !appState.roomConnection) return;
  const deviceId = await findSavedCameraId();
  let videoTrack;
  try {
    videoTrack = await createCameraCapturer(deviceId)();
  } catch (error) {
    showToast(describeCameraError(error), 'error');
    return;
  }
  if (!appState.roomConnection || appState.myCamera) {
    videoTrack.stop();
    return;
  }

  const camera = new MediaBroadcast({
    feed: 'camera',
    roomConnection: appState.roomConnection,
    stream: new MediaStream([videoTrack]),
    settings: CAMERA_SHARE_SETTINGS,
    sourceLabel: videoTrack.label,
    sourceKind: 'camera',
    captureVideoTrack: createCameraCapturer(deviceId),
    onSourceEnded: () => {
      if (appState.myCamera !== camera) return;
      showToast('A câmera desligou (foi desconectada?).', 'warn');
      turnCameraOff();
    },
    onChange: (changedCamera) => {
      if (appState.myCamera !== changedCamera) return;
      showCurrentCameraInPreview(changedCamera);
      publishMyCamera();
      renderRoomScreen();
    },
  });
  appState.myCamera = camera;
  publishMyCamera();
  renderCameraPanel();
  renderRoomScreen();
  console.log(`[câmera] ligada: ${videoTrack.label} ${JSON.stringify(videoTrack.getSettings())}`);
}

function turnCameraOff() {
  const camera = appState.myCamera;
  if (!camera) return;
  appState.myCamera = null;
  camera.stop();
  publishMyCamera();
  renderCameraPanel();
  renderRoomScreen();
}

async function switchCamera(deviceId) {
  savedPreferences.write('cameraDeviceId', deviceId);
  const camera = appState.myCamera;
  if (!camera) return;
  const chosenCamera = (await listCameras()).find((device) => device.deviceId === deviceId);
  try {
    await camera.switchSource({ sourceLabel: chosenCamera ? chosenCamera.label : '', sourceKind: 'camera', captureVideoTrack: createCameraCapturer(deviceId), settings: {} });
  } catch (error) {
    showToast(describeCameraError(error), 'error');
  }
  renderCameraPanel();
}

function publishMyCamera() {
  if (appState.roomConnection) appState.roomConnection.updateCamera(appState.myCamera ? appState.myCamera.describeForRoom() : null);
}

function showCurrentCameraInPreview(camera) {
  const preview = findElement('.camera-preview');
  if (preview && preview.srcObject !== camera.stream) preview.srcObject = camera.stream;
}

function renderCameraPanel() {
  const panel = findElement('#camera-panel');
  const camera = appState.myCamera;
  if (!camera) {
    panel.replaceChildren(createElement('button', { class: 'button wide', onclick: turnCameraOn }, '📷  Ligar câmera'));
    return;
  }
  const cameraSelect = createElement('select', { class: 'camera-select hidden', title: 'Escolher a câmera', onchange: (event) => switchCamera(event.target.value) });
  fillCameraSelect(cameraSelect, camera);
  panel.replaceChildren(createElement('div', { class: 'camera-card' },
    createElement('video', { class: 'camera-preview', autoplay: true, muted: true, srcObject: camera.stream }),
    createElement('div', { class: 'camera-actions' },
      cameraSelect,
      createElement('button', { class: 'button danger small', onclick: turnCameraOff }, 'Desligar câmera'))));
}

async function fillCameraSelect(cameraSelect, camera) {
  const cameras = await listCameras();
  const currentDeviceId = camera.videoTrack ? camera.videoTrack.getSettings().deviceId : null;
  cameraSelect.replaceChildren(...cameras.map((device, index) => createElement('option', { value: device.deviceId, selected: device.deviceId === currentDeviceId }, device.label || `Câmera ${index + 1}`)));
  cameraSelect.classList.toggle('hidden', cameras.length < 2);
}

function isCameraDismissed(participant) {
  return Boolean(participant.camera) && appState.dismissedCameraBroadcastIds.has(participant.camera.broadcastId);
}

function watchCamerasAutomatically() {
  for (const participant of appState.participantsById.values()) {
    if (participant.camera && !isCameraDismissed(participant)) startWatching(participant.id, 'camera');
  }
}

function followCameraChange(participant, previousCamera) {
  const currentCamera = participant.camera;
  const cameraWasRestarted = previousCamera && currentCamera && previousCamera.broadcastId !== currentCamera.broadcastId;
  if (appState.watchedCamerasByParticipantId.has(participant.id) && (!currentCamera || cameraWasRestarted)) {
    stopWatching(participant.id, { notifyBroadcaster: false, feed: 'camera' });
  }
  if (currentCamera && !isCameraDismissed(participant)) startWatching(participant.id, 'camera');
}

function hideCameraOf(participantId) {
  const participant = appState.participantsById.get(participantId);
  if (participant && participant.camera) appState.dismissedCameraBroadcastIds.add(participant.camera.broadcastId);
  stopWatching(participantId, { feed: 'camera' });
}

function showCameraOf(participantId) {
  const participant = appState.participantsById.get(participantId);
  if (participant && participant.camera) appState.dismissedCameraBroadcastIds.delete(participant.camera.broadcastId);
  startWatching(participantId, 'camera');
}

function toggleCameraOf(participantId) {
  if (appState.watchedCamerasByParticipantId.has(participantId)) hideCameraOf(participantId);
  else showCameraOf(participantId);
}

function stopAllCameras() {
  turnCameraOff();
  for (const participantId of [...appState.watchedCamerasByParticipantId.keys()]) stopWatching(participantId, { notifyBroadcaster: false, feed: 'camera' });
  appState.dismissedCameraBroadcastIds.clear();
}
