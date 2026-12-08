import { Alert, Platform, type AlertButton } from "react-native";
import { canShowPopup, getTelegram } from "./telegram";

/**
 * Alert.alert that also works on web, where react-native-web's Alert does
 * nothing: Telegram's native popup inside the Mini App, the browser's
 * alert/confirm elsewhere.
 */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]) {
  if (Platform.OS !== "web") {
    Alert.alert(title, message, buttons);
    return;
  }

  const app = getTelegram();
  if (app && canShowPopup()) {
    // Telegram popups allow at most 3 buttons and need a non-empty message.
    const list = (buttons?.length ? buttons : [{ text: "OK" }]).slice(0, 3);
    app.showPopup(
      {
        title: title.slice(0, 64),
        message: (message || title).slice(0, 256),
        buttons: list.map((button, index) => ({
          id: String(index),
          type: button.style === "destructive" ? "destructive" : button.style === "cancel" ? "cancel" : "default",
          text: button.text ?? "OK",
        })),
      },
      (id) => {
        const index = Number(id);
        if (id !== "" && list[index]) list[index].onPress?.();
      },
    );
    return;
  }

  const text = message ? `${title}\n\n${message}` : title;
  const actions = buttons?.filter((button) => button.style !== "cancel") ?? [];
  if (actions.length === 0) {
    window.alert(text);
    buttons?.[0]?.onPress?.();
  } else if (actions.length === 1) {
    if (window.confirm(text)) actions[0].onPress?.();
  } else {
    // Browsers have no multi-button dialog: confirm each action in turn.
    for (const action of actions) {
      if (window.confirm(`${title}\n\n${action.text}?`)) {
        action.onPress?.();
        return;
      }
    }
  }
}
