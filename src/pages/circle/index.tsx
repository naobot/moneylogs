import { useParams } from "react-router-dom";
import { CircleRoute } from "@/features/circles/CircleRoute";

/** /c/:circleId: a goal circle. */
export const CirclePage = () => {
  const { circleId = "" } = useParams();
  return <CircleRoute circleId={circleId} />;
};
