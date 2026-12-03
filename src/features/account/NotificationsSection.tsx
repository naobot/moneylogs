import { useAuthState } from "react-firebase-hooks/auth";

import { auth } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import { useToastContext } from "@/hooks/useToastContext";
import { updateUserFields, UserFieldsPatch } from "@/hooks/useUserQuery";
import { pushAvailable } from "@/features/push/devicePush";
import SectionLabel from "@/components/SectionLabel";
import Switch from "@/components/Switch";
import { InlineSelect } from "@/components/Select";
import { reportError } from "@/utils/reportError";
import {
  Channel,
  CHANNEL_LABELS,
  channelOf,
  channelPatch,
  channelsFor,
  NOTIFICATION_SETTING_GROUPS,
  settingLabel,
} from "./notificationSettings";

import "./NotificationsSection.scss";

/**
 * What reaches the person outside the app (2026-11 audit, S6). The in-app inbox always
 * gets every notification; each type's inline select chooses push plus the daily email
 * digest, push only, or neither. The digest itself is a switch, and push needs turning on
 * per phone (PushSection, native only). Changes save as they're made.
 */
export const NotificationsSection = () => {
  const [firebaseUser] = useAuthState(auth);
  const { user } = useCurrentUser();
  const { showToast } = useToastContext();

  const email = firebaseUser?.email ?? user?.email;
  const unverified = !!firebaseUser && !firebaseUser.emailVerified;
  const paused = !!user?.emailPaused;

  const save = async (patch: UserFieldsPatch, action: string) => {
    if (!user?.id) return;
    try {
      await updateUserFields(user.id, patch);
    } catch (err) {
      reportError(err, { feature: "notifications", action });
      showToast("Couldn't save that setting. Please try again.");
    }
  };

  return (
    <>
      <section className="NotificationsSection__group">
        <SectionLabel as="h3">email</SectionLabel>
        <Switch
          label="daily digest"
          checked={!paused}
          onChange={(on) => void save({ emailPaused: !on }, "toggle_email_digest")}
          hint={
            unverified
              ? "Verify your email address to receive the digest."
              : paused
                ? "Email is paused. Push notifications still follow your choices below."
                : `At most one email a day, at 7pm your time, to ${email ?? "your email"}. It gathers the types set to "push + email" below.`
          }
        />
      </section>

      <p className="NotificationsSection__hint">
        {pushAvailable()
          ? "Everything shows up under the bell in the app. Choose what also pops up on this phone as a push notification."
          : "Everything shows up under the bell in the app. Choose what also reaches you as a push notification on your phone, in the moneylogs app."}
      </p>

      {NOTIFICATION_SETTING_GROUPS.map((group) => (
        <section key={group.title} className="NotificationsSection__group">
          <SectionLabel as="h3">{group.title}</SectionLabel>
          <div className="NotificationsSection__rows">
            {group.keys.map((key) => (
              <div key={key} className="NotificationsSection__row">
                <span className="NotificationsSection__label" aria-hidden="true">
                  {settingLabel(key)}
                </span>
                <InlineSelect
                  id={`notif-pref-${key}`}
                  aria-label={settingLabel(key)}
                  value={channelOf(user, key)}
                  onChange={(channel) =>
                    void save(channelPatch(key, channel as Channel), "set_notification_channel")
                  }
                  options={channelsFor(key).map((channel) => ({
                    value: channel,
                    label:
                      key === "budget_category" && channel === "push"
                        ? "on"
                        : CHANNEL_LABELS[channel],
                  }))}
                />
              </div>
            ))}
          </div>
          {group.keys.includes("budget_category") && (
            <p className="NotificationsSection__hint">
              Per-category alerts follow the budget settings above.
            </p>
          )}
        </section>
      ))}
    </>
  );
};

export default NotificationsSection;
