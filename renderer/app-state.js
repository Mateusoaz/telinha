const appState = {
  launchOptions: { profileName: null, autotestMode: null },
  myName: savedPreferences.read('name', ''),
  shareSettings: normalizeShareSettings(savedPreferences.read('shareSettings', {})),
  networkInfo: null,
  discoveredRooms: [],
  roomConnection: null,
  roomDetails: null,
  myParticipantId: null,
  participantsById: new Map(),
  hostedRoom: null,
  myBroadcast: null,
  myCamera: null,
  watchedStreamsByBroadcasterId: new Map(),
  watchedCamerasByParticipantId: new Map(),
  dismissedCameraBroadcastIds: new Set(),
  focusedTileKey: null,
};

function showScreen(screenName) {
  findElement('#lobby-screen').classList.toggle('hidden', screenName !== 'lobby');
  findElement('#room-screen').classList.toggle('hidden', screenName !== 'room');
}
