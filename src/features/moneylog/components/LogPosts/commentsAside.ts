import { createContext, useContext } from "react";

/**
 * Where a social log's comments go on medium and wide screens: the right-hand column
 * (Group's aside). Null on phones, where they open as a bottom sheet instead.
 */
export const CommentsAsideContext = createContext<HTMLElement | null>(null);

export const useCommentsAside = () => useContext(CommentsAsideContext);
