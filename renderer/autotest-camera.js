const CAMERA_HOST_TEST_SECONDS = 34;
const CAMERA_AUTOMATIC_WATCH_TIMEOUT_MS = 15000;
const CAMERA_RECEIVE_WAIT_MS = 6000;
const CAMERA_HIDDEN_CHECK_WAIT_MS = 3000;

function logTestResult(name, passed, details = '') {
  logTestStep('resultado:', JSON.stringify({ name, passed: Boolean(passed), details }));
}

function describeReceivedVideo(watchedFeed) {
  if (!watchedFeed) return null;
  const video = watchedFeed.tile.video;
  return { state: watchedFeed.viewer.connectionState, width: video.videoWidth, height: video.videoHeight, stats: watchedFeed.viewer.latestStats };
}

async function runCameraHostAutotest() {
  await createTestRoom();
  await turnCameraOn();
  logTestResult('câmera liga', appState.myCamera, appState.myCamera && appState.myCamera.sourceLabel);

  const firstMonitor = (await desktopApp.listCaptureSources()).find((source) => source.kind === 'screen');
  await startBroadcast(firstMonitor, { ...DEFAULT_SHARE_SETTINGS, shareAudio: false });
  logTestResult('tela e câmera juntas', appState.myBroadcast && appState.myCamera);

  for (let second = 0; second < CAMERA_HOST_TEST_SECONDS; second += 1) {
    await waitMilliseconds(1000);
    const camera = appState.myCamera;
    const broadcast = appState.myBroadcast;
    logTestStep('envio:', JSON.stringify({
      cameraViewers: camera ? camera.connectionsByViewerId.size : null,
      cameraCodec: camera && camera.latestStats.video ? camera.latestStats.video.codecName : null,
      screenViewers: broadcast ? broadcast.connectionsByViewerId.size : null,
    }));
  }
  stopBroadcast({ silently: true });
  await waitMilliseconds(800);
  await desktopApp.saveTestScreenshot('camera-host.png');
}

async function runCameraViewerAutotest() {
  await joinTestRoom('Amigo');
  const broadcaster = await waitFor(() => [...appState.participantsById.values()].find((participant) => participant.camera && participant.sharing), 20000);
  if (!broadcaster) {
    logTestResult('host apareceu com câmera e tela', false);
    return;
  }

  const cameraWasWatchedAutomatically = await waitFor(() => appState.watchedCamerasByParticipantId.get(broadcaster.id), CAMERA_AUTOMATIC_WATCH_TIMEOUT_MS);
  logTestResult('câmera abre sozinha', cameraWasWatchedAutomatically);

  startWatching(broadcaster.id);
  appState.watchedStreamsByBroadcasterId.get(broadcaster.id).tile.video.muted = true;
  await waitMilliseconds(CAMERA_RECEIVE_WAIT_MS);

  const cameraVideo = describeReceivedVideo(appState.watchedCamerasByParticipantId.get(broadcaster.id));
  const screenVideo = describeReceivedVideo(appState.watchedStreamsByBroadcasterId.get(broadcaster.id));
  logTestStep('camera:', JSON.stringify(cameraVideo));
  logTestStep('tela:', JSON.stringify(screenVideo));
  logTestResult('câmera chega com imagem', cameraVideo && cameraVideo.state === 'connected' && cameraVideo.width > 0, cameraVideo && `${cameraVideo.width}x${cameraVideo.height}`);
  logTestResult('tela chega com imagem', screenVideo && screenVideo.state === 'connected' && screenVideo.width > 0, screenVideo && `${screenVideo.width}x${screenVideo.height}`);
  logTestResult('câmera e tela não se misturam', cameraVideo && screenVideo && cameraVideo.width !== screenVideo.width);
  logTestResult('dois quadros no palco', findAllElements('#stage-grid .tile').length === 2, String(findAllElements('#stage-grid .tile').length));

  hideCameraOf(broadcaster.id);
  await waitMilliseconds(CAMERA_HIDDEN_CHECK_WAIT_MS);
  logTestResult('esconder a câmera fica escondida', !appState.watchedCamerasByParticipantId.has(broadcaster.id));

  showCameraOf(broadcaster.id);
  await waitMilliseconds(CAMERA_RECEIVE_WAIT_MS);
  const cameraVideoAgain = describeReceivedVideo(appState.watchedCamerasByParticipantId.get(broadcaster.id));
  logTestResult('mostrar a câmera de novo', cameraVideoAgain && cameraVideoAgain.state === 'connected' && cameraVideoAgain.width > 0);

  stopWatching(broadcaster.id);
  await waitMilliseconds(800);
  await desktopApp.saveTestScreenshot('camera-viewer.png');
}
