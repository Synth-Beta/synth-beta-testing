import React from 'react';

interface TimeSelectionStepProps {
  reviewDuration: '1min' | '3min' | '5min' | null;
  onSelectDuration: (duration: '1min' | '3min' | '5min') => void;
}

const OPTIONS = [
  { value: '1min' as const, minutes: '1', title: 'Quick', description: 'A star rating and a few words' },
  { value: '3min' as const, minutes: '3', title: 'Standard', description: 'Rate the artist and venue, add photos' },
  { value: '5min' as const, minutes: '5', title: 'Detailed', description: 'Rate five parts of the night, add photos and ticket price' },
];

export function TimeSelectionStep({ reviewDuration, onSelectDuration }: TimeSelectionStepProps) {
  return (
    <div className="space-y-4">
      <h2 style={{ fontSize: 24, lineHeight: 1.3, fontWeight: 600, color: 'var(--neutral-900)' }}>
        How much time do you have?
      </h2>
      <div className="grid gap-3">
        {OPTIONS.map((option) => {
          const isSelected = reviewDuration === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onSelectDuration(option.value)}
              aria-pressed={isSelected}
              aria-label={`${option.title}, ${option.minutes} minute${option.minutes === '1' ? '' : 's'}. ${option.description}`}
              className="flex items-center gap-4 rounded-2xl p-4 text-left transition-colors duration-150"
              style={{
                border: `1px solid ${isSelected ? 'var(--brand-pink-500)' : 'var(--neutral-200)'}`,
                background: isSelected ? 'var(--brand-pink-050)' : 'var(--neutral-0)',
              }}
            >
              <span style={{ width: 44, flex: '0 0 44px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <span style={{ fontSize: 28, lineHeight: '32px', fontWeight: 600, color: 'var(--brand-pink-500)', fontVariantNumeric: 'tabular-nums' }}>
                  {option.minutes}
                </span>
                <span style={{ fontSize: 14, color: 'var(--neutral-600)' }}>min</span>
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 18, fontWeight: 600, color: 'var(--neutral-900)' }}>{option.title}</span>
                <span style={{ display: 'block', marginTop: 2, fontSize: 15, color: 'var(--neutral-600)' }}>{option.description}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
