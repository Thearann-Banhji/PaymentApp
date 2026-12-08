import { useEffect, useRef } from "react";
import { getTelegram } from "../services/telegram";

/** Shows Telegram's header back button while `active`, calling `onBack` when tapped. No-op outside Telegram. */
export function useTelegramBackButton(active: boolean, onBack: () => void) {
  const handler = useRef(onBack);
  useEffect(() => {
    handler.current = onBack;
  });

  useEffect(() => {
    const app = getTelegram();
    if (!app || !active || !app.isVersionAtLeast("6.1")) return;
    const onClick = () => handler.current();
    app.BackButton.onClick(onClick);
    app.BackButton.show();
    return () => {
      app.BackButton.offClick(onClick);
      app.BackButton.hide();
    };
  }, [active]);
}
