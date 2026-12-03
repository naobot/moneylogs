import { createContext, useContext } from "react";

/** Who you've blocked, by user doc id (users/{you}/blocks, functions/src/moderation.ts). */
export type Blocks = {
  ids: ReadonlySet<string>;
  has: (userDocId: string | null | undefined) => boolean;
  isLoading: boolean;
};

const none: ReadonlySet<string> = new Set();
const EMPTY: Blocks = { ids: none, has: () => false, isLoading: false };

export const BlocksContext = createContext<Blocks>(EMPTY);

export const useBlocks = (): Blocks => useContext(BlocksContext);
