import { FormEvent, useState } from "react";

import Button from "@/components/Button";
import Field from "@/components/Field";
import Modal from "@/components/Modal";
import { MAX_PERSON_NAME } from "@/utils/split";

/**
 * "Add someone" from the entry form (paid by → someone new…): a person without an
 * account, by name, without a trip to Manage. `onAdd` saves them, and rejects with a
 * message to show (a taken name, a full list). Held while it saves, as every sheet that
 * writes is.
 */
export const AddPersonSheet = ({
  isOpen,
  onClose,
  onAdd,
}: {
  isOpen: boolean;
  onClose: () => void;
  onAdd: (name: string) => Promise<void>;
}) => {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Each opening starts empty.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setName("");
      setError(null);
    }
  }

  const add = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onAdd(name.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add them. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} disabled={saving} className="AddPersonSheet">
      <Modal.Header title="add someone" />
      <Modal.Body>
        <form className="AddPersonSheet__form" onSubmit={(e) => void add(e)}>
          <Field
            label="name"
            placeholder="e.g. Mum"
            value={name}
            maxLength={MAX_PERSON_NAME}
            autoFocus
            autoComplete="off"
            disabled={saving}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </form>
        {error && <p className="error-message">{error}</p>}
        <p className="AddPersonSheet__note">
          Someone without an account: family, a flatmate, a friend you lend to. Only you and this
          log&apos;s members see them, and Manage lists them with what they owe.
        </p>
      </Modal.Body>
      <Modal.Actions>
        <Modal.CancelButton text="cancel" />
        <Button
          text="Add"
          size="sm"
          loading={saving}
          disabled={!name.trim()}
          onClick={() => void add()}
        />
      </Modal.Actions>
    </Modal>
  );
};

export default AddPersonSheet;
