/**
 * Leave out anything a blocked person did (their notifications): blocking hides them for
 * you. Items without an actor (a log ended, a budget alert) always stay.
 */
export const withoutBlockedActors = <T extends object>(
  items: readonly T[],
  isBlocked: (userDocId: string | null | undefined) => boolean,
): T[] =>
  items.filter((item) => {
    const actorId = (item as { actorId?: unknown }).actorId;
    return !(typeof actorId === "string" && isBlocked(actorId));
  });
