import { capitalize } from "../utils/helpers";

export default function ColorImage({ color, position = "Top", size = 30 }) {
  const src = `/assets/icons/${capitalize(color)}${position}.webp`;
  return (
    <img src={src} alt={`${color} ${position}`} width={size} height={size} />
  );
}
