// The Cam (yam, 2026-12-16: "i want a cam open while it does so users can see themselves"; then "maybe the cam can be
// the background?"): the player's camera behind the whole stage, mirrored, so they see themselves as they sing and a
// screen recording has them in it. Shown on the page only, never sent anywhere.

/** The camera, as wide and sharp as it goes: the 9:16 stage shows its middle. */
export const openCam = deviceId => navigator.mediaDevices.getUserMedia({
  video: { deviceId: deviceId ? { exact: deviceId } : undefined, facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
  audio: false,
});

export const camDevices = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
