import { Sun, Moon, Monitor } from "lucide-react";
import { useTheme, type ThemeMode } from "../providers/theme";

const cycle: ThemeMode[] = ["light", "dark", "system"];

const icons: Record<ThemeMode, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

const labels: Record<ThemeMode, string> = {
  light: "Light mode",
  dark: "Dark mode",
  system: "System theme",
};

export function ThemeToggle() {
  const { mode, setMode } = useTheme();
  const Icon = icons[mode];

  const next = () => {
    const idx = cycle.indexOf(mode);
    setMode(cycle[(idx + 1) % cycle.length]);
  };

  return (
    <button
      type="button"
      onClick={next}
      aria-label={labels[mode]}
      title={labels[mode]}
      className="flex size-9 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-hover-overlay)]"
    >
      <Icon width={18} height={18} />
    </button>
  );
}
