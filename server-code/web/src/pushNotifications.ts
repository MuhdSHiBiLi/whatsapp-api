import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { registerPushToken } from "./api";

let listenersBound = false;
let latestAuthToken: string | null = null;
let latestPushToken: string | null = null;
let latestOnAttendancePush: (() => void) | null = null;

export function getCurrentPushToken() {
  return latestPushToken;
}

export function clearPushSession() {
  latestAuthToken = null;
  latestOnAttendancePush = null;
}

export async function initNativePushNotifications(
  authToken: string,
  onAttendancePush?: () => void
) {
  if (!Capacitor.isNativePlatform()) return;

  latestAuthToken = authToken;
  latestOnAttendancePush = onAttendancePush || null;

  try {
    await PushNotifications.createChannel({
      id: "attendance_alerts",
      name: "Attendance Alerts",
      description: "Notifications for attendance mark and unmark",
      importance: 5,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // ignore on platforms that do not support channels
  }

  if (!listenersBound) {
    listenersBound = true;

    PushNotifications.addListener("registration", (token) => {
      if (token?.value) {
        latestPushToken = token.value;
      }
      if (latestAuthToken && token?.value) {
        registerPushToken(
          latestAuthToken,
          token.value,
          Capacitor.getPlatform()
        ).catch(() => {});
      }
    });

    PushNotifications.addListener("pushNotificationReceived", () => {
      latestOnAttendancePush?.();
    });

    PushNotifications.addListener("pushNotificationActionPerformed", () => {
      latestOnAttendancePush?.();
    });
  }

  try {
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === "prompt") {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive === "granted") {
      await PushNotifications.register();
    }
  } catch {
    // ignore if Firebase google-services.json is not yet configured
  }
}
