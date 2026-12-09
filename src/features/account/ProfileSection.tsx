import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { useCurrentUser } from "@/contexts";
import { useToastContext } from "@/hooks/useToastContext";
import { useMutation } from "@/hooks/useFirebase";
import { useUserQuery } from "@/hooks/useUserQuery";
import { syncPersonalLedgerCurrency } from "@/hooks/useLedgerQuery";
import { track } from "@/utils/analytics";

import Avatar from "@/components/Avatar";
import Button from "@/components/Button";
import ControlledInput from "@/components/ControlledInput";
import CopyTextArea from "@/features/layout/components/CopyTextArea";
import CurrencyList from "@/components/CurrencyList";
import CurrencySelect from "@/components/CurrencySelect";
import PlacePicker from "@/components/PlacePicker";
import Switch from "@/components/Switch";
import { Currency } from "@/types/user";
import { nextDisplayLocation, Place, placeLabel } from "@/utils/citySearch";
import { boundPlace, PlaceFields, placeFieldsForSave } from "@/utils/placeCoords";
import { ledgerStartCurrency } from "@/utils/currency";
import { currencyListToSave, otherCurrencies, userCurrencies } from "@/utils/currencySearch";
import { reportError } from "@/utils/reportError";
import { shareUrl } from "@/utils/shareUrl";

import AvatarEditorModal from "./avatar/AvatarEditorModal";
import "./ProfileSection.scss";

/** Avatar, display name, location and timezone. */
export const ProfileSection = () => {
  const { showToast } = useToastContext();
  const { user } = useCurrentUser();
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newDisplayLocation, setNewDisplayLocation] = useState("");
  const [newTimezone, setNewTimezone] = useState<string>();
  const [newTimezonePlace, setNewTimezonePlace] = useState<string>();
  // The place picked since the last save, so its coordinates get saved with it.
  const [pickedPlace, setPickedPlace] = useState<Place | null>(null);
  const [newBuddyLocal, setNewBuddyLocal] = useState(true);
  // The display location we last filled in from a pick, so later picks keep it in step
  // until the user writes their own.
  const [suggestedLocation, setSuggestedLocation] = useState<string>();
  const [editingAvatar, setEditingAvatar] = useState(false);
  const [newDefaultCurrency, setNewDefaultCurrency] = useState<Currency>(() =>
    ledgerStartCurrency(user),
  );
  const [newOtherCurrencies, setNewOtherCurrencies] = useState<Currency[]>(() =>
    otherCurrencies(user, ledgerStartCurrency(user)),
  );

  const isSubmittable = useMemo(() => {
    return !!user?.userId && !!newTimezone;
  }, [user?.userId, newTimezone]);

  const { updateUserProfile } = useUserQuery();

  const { mutate: updateUserInfo, isLoading: createPending } = useMutation(
    async (userData: {
      userId: string;
      displayName: string;
      displayLocation?: string;
      timezone: string;
      timezonePlace?: string;
      defaultCurrency: Currency;
      currencies?: Currency[];
      placeFields?: PlaceFields | null;
      /** Only when the switch changed: an untouched (or hidden) switch never writes. */
      buddyLocal?: boolean;
    }) => {
      await updateUserProfile.mutate(userData);
      // New entries in the personal log start in its own default, so keep it in step.
      // The profile itself is saved, so a failure here is reported but not shown.
      await syncPersonalLedgerCurrency({
        personalLedgerId: user?.personalLedgerId,
        defaultCurrency: userData.defaultCurrency,
      }).catch((err: unknown) =>
        reportError(err, {
          feature: "personal_ledger",
          action: "sync_personal_ledger_currency",
          level: "warning",
        }),
      );

      track("update_profile");
      if (userData.buddyLocal !== undefined) track("buddy_local", { on: userData.buddyLocal });
    },
  );

  useEffect(() => {
    if (user?.displayName) {
      setNewDisplayName(user?.displayName);
    }
    if (user?.displayLocation) {
      setNewDisplayLocation(user?.displayLocation);
    }
    if (user?.timezone) {
      setNewTimezone(user?.timezone);
    }
    setNewTimezonePlace(user?.timezonePlace);
    // The form now shows the saved place, so an unsaved pick is gone too (or its
    // coordinates would be saved with the restored city).
    setPickedPlace(null);
    setNewBuddyLocal(user?.buddyLocal !== false);
    if (user?.defaultCurrency) {
      setNewDefaultCurrency(user.defaultCurrency);
    }
    setNewOtherCurrencies(otherCurrencies(user, ledgerStartCurrency(user)));
  }, [user]);

  // A new default doesn't drop the saved one from your currencies: it joins the others
  // (removable there).
  const changeDefaultCurrency = (next: Currency) => {
    const saved = ledgerStartCurrency(user);
    if (next !== saved)
      setNewOtherCurrencies((prev) => (prev.includes(saved) ? prev : [saved, ...prev]));
    setNewDefaultCurrency(next);
  };

  // The list to save, and whether it differs from what pickers offer now (so an account
  // that never set one keeps the common ones until it changes something here).
  const currencyList = currencyListToSave(newDefaultCurrency, newOtherCurrencies);
  const currenciesChanged =
    currencyList.join() !== userCurrencies({ ...user, defaultCurrency: newDefaultCurrency }).join();

  const pickedLabel = (place: Place) => (place.kind === "city" ? placeLabel(place) : undefined);

  const handlePickPlace = (place: Place) => {
    setPickedPlace(place);
    setNewTimezone(place.timezone);
    setNewTimezonePlace(pickedLabel(place));
    const next = nextDisplayLocation(newDisplayLocation, suggestedLocation, place);
    if (next !== newDisplayLocation) {
      setNewDisplayLocation(next);
      setSuggestedLocation(next);
    }
  };

  const handleUpdateUserInfo = async () => {
    if (!user?.userId || !newTimezone) return;

    try {
      await updateUserInfo({
        userId: user?.id,
        displayName: newDisplayName,
        displayLocation: newDisplayLocation ?? undefined,
        timezone: newTimezone,
        timezonePlace: newTimezonePlace,
        defaultCurrency: newDefaultCurrency,
        currencies: currenciesChanged ? currencyList : undefined,
        // Only coordinates for the place being saved: a pick the form no longer shows
        // leaves them alone.
        placeFields:
          pickedPlace && pickedLabel(pickedPlace) === newTimezonePlace
            ? await placeFieldsForSave(pickedPlace)
            : undefined,
        // Written only when changed, so a save made before the profile loaded (switch on
        // by default) can't undo an earlier opt-out.
        buddyLocal: newBuddyLocal !== (user?.buddyLocal !== false) ? newBuddyLocal : undefined,
      });
      setPickedPlace(null);

      showToast("Profile updated", "success");
    } catch (err) {
      reportError(err, { feature: "profile", action: "update_profile" });
      showToast("Failed to update profile. Please try again.");
    }
  };

  return (
    <>
      <div className="UserSettings__identity">
        <div className="UserSettings__avatar">
          <Avatar avatar={user?.avatar} name={user?.displayName} size={60} />
          <Button
            text={user?.avatar ? "Edit avatar" : "Draw avatar"}
            size="sm"
            variant="secondary"
            onClick={() => setEditingAvatar(true)}
          />
        </div>
        {user?.id && (
          <div className="UserSettings__profileLink">
            <p>
              Your profile link. Send it to people you'd like to add as friends, or{" "}
              <Link to={`/u/${user.id}`}>see your profile</Link>.
            </p>
            <CopyTextArea value={shareUrl(`/u/${user.id}`)} shareContent="profile" />
          </div>
        )}
      </div>
      {editingAvatar && <AvatarEditorModal isOpen onClose={() => setEditingAvatar(false)} />}

      <div className="UserSettings__form">
        <ControlledInput
          onChange={(e) => setNewDisplayName((e.target as HTMLInputElement).value)}
          label="Display name"
          value={newDisplayName}
        />

        <PlacePicker
          label="I'm based in"
          timezone={newTimezone}
          place={newTimezonePlace}
          onChange={handlePickPlace}
        />

        <ControlledInput
          onChange={(e) => setNewDisplayLocation((e.target as HTMLInputElement).value)}
          label="Show my location as"
          value={newDisplayLocation}
        />
        <p className="ProfileFields__hint">
          Picking a place fills this in. Write your own, or clear it to show nothing.
        </p>

        {(boundPlace(user) || pickedPlace?.kind === "city") && (
          <Switch
            label="buddy talks about the weather here"
            checked={newBuddyLocal}
            onChange={setNewBuddyLocal}
            hint="Your budget buddy mentions the weather, public holidays and season where you're based. Only a rough location (about 10 km) is used to look up the forecast, and nobody else sees it."
          />
        )}

        {newDisplayName.length > 0 && (
          <p>
            Your name will display as{" "}
            <strong>
              {newDisplayName} {newDisplayLocation.length > 0 && <>({newDisplayLocation})</>}
            </strong>
          </p>
        )}

        <div className="ProfileCurrencies">
          <CurrencySelect
            id="profile-default-currency"
            label="default currency"
            value={newDefaultCurrency}
            onChange={changeDefaultCurrency}
            remember={false}
          />
          <CurrencyList
            label="my other currencies"
            value={newOtherCurrencies}
            exclude={[newDefaultCurrency]}
            onChange={setNewOtherCurrencies}
            hint="Currency pickers offer these after your default. Any other can still be found by searching, and is added here once you use it."
          />
        </div>
      </div>

      <div className="ButtonRow">
        <Button
          text="Set my user profile"
          variant="primary"
          disabled={!isSubmittable}
          loading={createPending}
          onClick={handleUpdateUserInfo}
        />
      </div>
    </>
  );
};

export default ProfileSection;
