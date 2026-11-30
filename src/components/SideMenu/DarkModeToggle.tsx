import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { setDarkMode, useIsDark } from '@/lib/theme';

/**
 * Side menu row: the whole row toggles; the switch thumb slides and the icon turns from
 * sun to moon. The icon uses a keyframe (not a transition) because the theme swap
 * suspends transitions for a frame so the page changes all at once.
 */
export function DarkModeToggle() {
  const isDark = useIsDark();
  const Icon = isDark ? Moon : Sun;
  // Only animate after a toggle, not when the menu opens with the icon already at rest.
  const [toggled, setToggled] = useState(false);
  return (
    <label className="side-menu__theme-row">
      <span className="side-menu__theme-icon" aria-hidden="true">
        <Icon key={isDark ? 'moon' : 'sun'} size={24} strokeWidth={1.75} className={toggled ? 'side-menu__theme-glyph' : undefined} />
      </span>
      <span className="side-menu__theme-label">Dark mode</span>
      <Switch
        checked={isDark}
        onCheckedChange={(on) => {
          setToggled(true);
          setDarkMode(on);
        }}
        aria-label="Dark mode"
        className="data-[state=checked]:bg-[var(--brand-pink-500)] data-[state=unchecked]:bg-[var(--neutral-200)] [&>span]:bg-[#FFFDFA]"
        style={{ borderRadius: 999 }}
      />
    </label>
  );
}
