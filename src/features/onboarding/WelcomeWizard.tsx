import { ReactNode, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";
import { useNavigate, useSearchParams } from "react-router-dom";
import { deleteField } from "firebase/firestore";
import { updateProfile } from "firebase/auth";

import { auth } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import { UserData } from "@/hooks/useGetUserInfo";
import { ensurePersonalLedger } from "@/hooks/useLedgerQuery";
import { updateUserFields } from "@/hooks/useUserQuery";
import { sanitizeRedirect } from "@/features/auth/authRedirect";
import { DisplaySection } from "@/features/account/DisplaySection";
import dayjs from "@/utils/configuredDayjs";
import { nextDisplayLocation, Place, placeLabel } from "@/utils/citySearch";
import { placeFieldsForSave, placeFieldsPatch } from "@/utils/placeCoords";
import { ledgerStartCurrency } from "@/utils/currency";
import { currencyListToSave, otherCurrencies } from "@/utils/currencySearch";
import { reportError, trackStep } from "@/utils/reportError";

import Field from "@/components/Field";
import SectionLabel from "@/components/SectionLabel";
import CurrencyList from "@/components/CurrencyList";
import CurrencySelect from "@/components/CurrencySelect";
import PlacePicker from "@/components/PlacePicker";
import Wizard from "@/components/Wizard/Wizard";

import {
  displayLocationError,
  displayNameError,
  isWelcomeStepValid,
  reachableWelcomeStep,
  welcomeDestination,
  WELCOME_STEP_LABELS,
  WELCOME_STEPS,
  WelcomeState,
} from "./welcomeSteps";

import "@/components/ProfileFields.scss";
import "./WelcomeWizard.scss";
import { track } from "@/utils/analytics";

const guessTimezone = (): string => {
  try {
    return dayjs.tz.guess() ?? "";
  } catch {
    return "";
  }
};

const initialState = (user: UserData): WelcomeState => ({
  displayName: user.displayName ?? "",
  displayLocation: user.displayLocation ?? "",
  timezone: user.timezone || guessTimezone(),
  timezonePlace: user.timezonePlace ?? "",
  defaultCurrency: ledgerStartCurrency(user),
  // A new account has no list yet: start empty rather than on the common ones, so its
  // pickers offer only what it names here. A list saved on an earlier visit comes back.
  otherCurrencies: user.currencies
    ? otherCurrencies(user, user.defaultCurrency ?? ledgerStartCurrency(user))
    : [],
});

/**
 * First-run setup for a new account, one question per step: name, where you're based
 * (which sets the timezone), display, default currency. Each step is saved as you go, so a refresh resumes where you
 * were. Finishing makes your personal log in your currency and takes you Home (or on to
 * the invite you signed up from).
 */
export const WelcomeWizard = () => {
  const { user } = useCurrentUser();
  // The form seeds itself from the profile, so wait until it's here.
  if (!user)
    return (
      <div className="Wizard" aria-busy="true">
        <LoadingDots />
      </div>
    );
  return <WelcomeWizardForm key={user.id} user={user} />;
};

const WelcomeWizardForm = ({ user }: { user: UserData }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const next = sanitizeRedirect(searchParams.get("next") ?? undefined);
  const destination = welcomeDestination(next);

  const [state, setState] = useState<WelcomeState>(() => initialState(user));
  const update = (patch: Partial<WelcomeState>) => setState((prev) => ({ ...prev, ...patch }));
  const [saving, setSaving] = useState(false);
  // The display location last filled in from a pick, so it follows later picks until the
  // user writes their own.
  const [suggestedLocation, setSuggestedLocation] = useState<string>();

  // The place picked on this visit, so its coordinates get saved with it.
  const [pickedPlace, setPickedPlace] = useState<Place | null>(null);
  const pickPlace = (place: Place) => {
    setPickedPlace(place);
    const displayLocation = nextDisplayLocation(state.displayLocation, suggestedLocation, place);
    if (displayLocation !== state.displayLocation) setSuggestedLocation(displayLocation);
    update({
      timezone: place.timezone,
      timezonePlace: place.kind === "city" ? placeLabel(place) : "",
      displayLocation,
    });
  };
  const [failed, setFailed] = useState(false);

  // The step lives in the URL so a refresh resumes and the back button walks back.
  const stepIndex = reachableWelcomeStep(Number(searchParams.get("step") ?? 0), state);
  const step = WELCOME_STEPS[stepIndex];
  const isLast = stepIndex === WELCOME_STEPS.length - 1;

  const goTo = (index: number) => {
    const params: Record<string, string> = {};
    if (index > 0) params.step = String(index);
    if (next) params.next = next;
    setSearchParams(params);
  };

  /** Persist what this step asked for. Display prefs are per device and already saved. */
  const saveStep = async () => {
    switch (step) {
      case "name": {
        const displayName = state.displayName.trim();
        await updateUserFields(user.id, { displayName });
        if (auth.currentUser) await updateProfile(auth.currentUser, { displayName });
        return;
      }
      case "location":
        await updateUserFields(user.id, {
          timezone: state.timezone,
          timezonePlace: state.timezonePlace || deleteField(),
          displayLocation: state.displayLocation.trim(),
          ...placeFieldsPatch(
            state.timezonePlace,
            pickedPlace ? await placeFieldsForSave(pickedPlace) : undefined,
          ),
        });
        return;
      case "display":
        return;
      case "currency": {
        // The personal log first (the ensure hook stands down while onboarding is
        // pending), so it starts in the currency just picked.
        await ensurePersonalLedger({
          member: { uid: user.userId, userDocId: user.id },
          defaultCurrency: state.defaultCurrency,
        });
        await updateUserFields(user.id, {
          defaultCurrency: state.defaultCurrency,
          currencies: currencyListToSave(state.defaultCurrency, state.otherCurrencies),
          onboardingPending: deleteField(),
        });
        return;
      }
    }
  };

  const handleNext = async () => {
    if (!isWelcomeStepValid(step, state) || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await saveStep();
      trackStep("onboarding", "finished welcome step", { step, index: stepIndex });
      if (isLast) {
        trackStep("onboarding", "finished welcome wizard", { toInvite: !!next });
        track("tutorial_complete", { tutorial: "welcome" });
        void navigate(destination, { replace: true });
        return;
      }
      goTo(stepIndex + 1);
    } catch (err) {
      // A failure here leaves a brand-new account stuck at signup, so it's an error.
      reportError(err, {
        feature: "onboarding",
        action: "save_welcome_step",
        tags: { step },
        extra: { stepIndex, hasNext: !!next },
      });
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  let body: ReactNode = null;
  switch (step) {
    case "name":
      body = (
        <>
          <h3 className="Wizard__question">welcome! what should we call you?</h3>
          <Field
            label="display name"
            autoComplete="nickname"
            value={state.displayName}
            onChange={(e) => update({ displayName: e.target.value })}
            error={state.displayName ? displayNameError(state.displayName) : undefined}
          />
          <p className="Wizard__hint">
            This is how you appear to everyone in your logs. You can change it later.
          </p>
        </>
      );
      break;

    case "location":
      body = (
        <>
          <h3 className="Wizard__question">where are you based?</h3>
          <section className="WelcomeWizard__section">
            <PlacePicker
              listbox
              label="I'm based in"
              timezone={state.timezone}
              place={state.timezonePlace}
              onChange={pickPlace}
            />
            <p className="Wizard__hint">
              {state.timezonePlace ? "" : "We guessed your timezone from this device. "}Posts and
              entries are dated in it, and travelling posts can still use their own.
            </p>
          </section>
          <section className="WelcomeWizard__section" aria-labelledby="welcome-location-label">
            <SectionLabel as="h3" id="welcome-location-label" aside="optional">
              show my location as
            </SectionLabel>
            <Field
              label={<span className="sr-only">show my location as</span>}
              value={state.displayLocation}
              onChange={(e) => update({ displayLocation: e.target.value })}
              error={displayLocationError(state.displayLocation)}
              hint={
                <>
                  Shown next to your name, e.g.{" "}
                  <strong className="keep-case">
                    {state.displayName.trim() || "you"} ({state.displayLocation.trim() || "Tokyo"})
                  </strong>
                  . Write your own, or leave it blank to show nothing.
                </>
              }
            />
          </section>
        </>
      );
      break;

    case "display":
      body = (
        <>
          <h3 className="Wizard__question">how should things look?</h3>
          <DisplaySection />
        </>
      );
      break;

    case "currency":
      body = (
        <>
          <h3 className="Wizard__question">what currency do you usually spend in?</h3>
          <CurrencySelect
            id="welcome-default-currency"
            label="default currency"
            value={state.defaultCurrency}
            onChange={(defaultCurrency) => update({ defaultCurrency })}
            remember={false}
            // Not the common fallback list (it reads as "all there is"): this one, the
            // others added below, and search for any.
            listMine={false}
            extra={state.otherCurrencies}
          />
          <p className="Wizard__hint">
            Your personal log starts in it, and so do new posts until you pick another currency on
            this device.
          </p>
          <CurrencyList
            label="other currencies"
            aside="optional"
            value={state.otherCurrencies}
            exclude={[state.defaultCurrency]}
            onChange={(otherCurrencies) => update({ otherCurrencies })}
            hint="Currency pickers offer these. Any other can still be found by searching, and is remembered once you use it."
          />
        </>
      );
      break;
  }

  return (
    <Wizard
      className="WelcomeWizard ProfileFields"
      title="welcome"
      labels={WELCOME_STEPS.map((s) => WELCOME_STEP_LABELS[s])}
      stepIndex={stepIndex}
      onBack={() => goTo(stepIndex - 1)}
      onNext={() => void handleNext()}
      nextText={isLast ? (destination === "/dashboard" ? "Take me home" : "Finish") : "Next"}
      nextDisabled={!isWelcomeStepValid(step, state)}
      busy={saving}
    >
      {body}
      {failed && <div className="error-message">Couldn&apos;t save that. Please try again.</div>}
    </Wizard>
  );
};

export default WelcomeWizard;
