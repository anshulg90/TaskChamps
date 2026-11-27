import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const REMINDER_KEY = 'tc_daily_reminder_v1';

export interface ReminderConfig {
  enabled: boolean;
  hour: number;
  minute: number;
}

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch {
  // Ignore handler errors in unsupported environments
}

export async function getSavedReminderConfig(): Promise<ReminderConfig> {
  try {
    const raw = await AsyncStorage.getItem(REMINDER_KEY);
    if (!raw) return { enabled: false, hour: 19, minute: 0 };
    return JSON.parse(raw) as ReminderConfig;
  } catch {
    return { enabled: false, hour: 19, minute: 0 };
  }
}

export async function requestReminderPermissions(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('task-reminders', {
        name: 'Task Reminders & Alerts',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    const current = await Notifications.getPermissionsAsync();
    if (current.status === 'granted') return true;
    const asked = await Notifications.requestPermissionsAsync();
    return asked.status === 'granted';
  } catch {
    return false;
  }
}

export async function scheduleDailyTaskReminder(
  hour: number,
  minute: number,
  childName: string
): Promise<{ ok: boolean; reason?: string }> {
  const granted = await requestReminderPermissions();
  if (!granted) {
    return {
      ok: false,
      reason: 'Please allow notifications in phone Settings to enable reminders.',
    };
  }

  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `⏰ Hey ${childName}, check your tasks!`,
        body: 'Finish today’s missions & Brain Quiz to earn your rewards! 🏆',
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute,
        channelId: Platform.OS === 'android' ? 'task-reminders' : undefined,
      },
    });

    await AsyncStorage.setItem(
      REMINDER_KEY,
      JSON.stringify({ enabled: true, hour, minute })
    );
    return { ok: true };
  } catch (e: any) {
    return { ok: false, reason: e?.message || 'Could not schedule reminder.' };
  }
}

export async function cancelDailyTaskReminder(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch {
    // Ignore
  }
  await AsyncStorage.setItem(
    REMINDER_KEY,
    JSON.stringify({ enabled: false, hour: 19, minute: 0 })
  );
}

export async function sendInstantLocalAlert(title: string, body: string): Promise<void> {
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') return;
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: true },
      trigger: null,
    });
  } catch {
    // Ignore in unsupported environments
  }
}
