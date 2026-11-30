import React, { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import './SynthLoader.css';

export interface SynthLoaderProps {
  /**
   * Size variant: 'sm' | 'md' | 'lg' | 'xl'
   */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /**
   * Kept for existing callers; every variant now renders the same calm spinner.
   */
  variant?: 'spinner' | 'pulse' | 'dots' | 'logo';
  /**
   * Show text below loader
   */
  text?: string;
  /**
   * Full page overlay (covers entire screen)
   */
  fullPage?: boolean;
  /**
   * Inline loader (doesn't cover content)
   */
  inline?: boolean;
  /**
   * Custom className
   */
  className?: string;
  /**
   * Background color variant
   */
  background?: 'transparent' | 'blur' | 'solid';
  /**
   * Wait this long before showing anything, so fast loads never flash a spinner. Default 300ms.
   */
  delayMs?: number;
}

const sizeClasses = {
  sm: 'w-4 h-4 border-2',
  md: 'w-8 h-8 border-[3px]',
  lg: 'w-12 h-12 border-4',
  xl: 'w-16 h-16 border-4',
};

const textSizeClasses = {
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-base',
  xl: 'text-lg',
};

export const SynthLoader: React.FC<SynthLoaderProps> = ({
  size = 'md',
  text,
  fullPage = false,
  inline = false,
  className,
  background = 'blur',
  delayMs = 300,
}) => {
  const [visible, setVisible] = useState(delayMs <= 0);
  useEffect(() => {
    if (delayMs <= 0) return;
    const t = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(t);
  }, [delayMs]);

  const content = (
    <div
      role="status"
      aria-live="polite"
      className={cn('flex flex-col items-center justify-center gap-3', !visible && 'invisible', className)}
    >
      {/* One ring at constant speed: it shows work is happening and nothing more. */}
      <div
        className={cn('rounded-full animate-spin border-synth-pink/20 border-t-synth-pink', sizeClasses[size])}
        style={{ animationDuration: '0.9s' }}
      />
      {text ? (
        <p className={cn('text-muted-foreground font-medium', textSizeClasses[size])}>{text}</p>
      ) : (
        <span className="sr-only">Loading</span>
      )}
    </div>
  );

  if (fullPage) {
    return (
      <div
        className={cn(
          'fixed inset-0 z-50 flex items-center justify-center',
          background === 'blur' && 'bg-background/80 backdrop-blur-sm',
          background === 'solid' && 'bg-background',
          background === 'transparent' && 'bg-transparent'
        )}
      >
        <div className="text-center space-y-6">
          {content}
        </div>
      </div>
    );
  }

  if (inline) {
    return (
      <div className={cn('flex items-center justify-center py-8', className)}>
        {content}
      </div>
    );
  }

  return content;
};

/** Five-bar level meter; reused by the full-screen loader. */
export const SynthMeter: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('synth-meter', className)} aria-hidden="true">
    <span />
    <span />
    <span />
    <span />
    <span />
  </div>
);

/** Waits 300ms before showing anything, so fast loads never flash a loader. */
function useShowAfterDelay(ms = 300) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return visible;
}

/**
 * App entry (opening the app, signing in): the Synth mark found by a stage light,
 * a level meter while the app loads. Only here; pages use SynthLoadingScreen.
 */
export const SynthStageLoader: React.FC<{ text?: string }> = ({ text = 'Loading Synth' }) => {
  const visible = useShowAfterDelay();
  return (
    <div className="synth-stage" role="status" aria-live="polite">
      <span className="sr-only">{text}</span>
      {visible ? (
        <>
          <div className="synth-stage__light" aria-hidden="true" />
          <div className="synth-stage__content">
            <img className="synth-stage__mark" src="/Logos/Main logo black background.png" alt="" />
            <SynthMeter />
          </div>
        </>
      ) : null}
    </div>
  );
};

/** Page-level loading (profile, messages, notifications): the level meter alone, centered. */
export const SynthLoadingScreen: React.FC<{
  text?: string;
  showLogo?: boolean;
}> = ({ text = 'Loading' }) => {
  const visible = useShowAfterDelay();
  return (
    <div className="synth-stage synth-stage--page" role="status" aria-live="polite">
      <span className="sr-only">{text}</span>
      {visible ? <SynthMeter /> : null}
    </div>
  );
};

/**
 * Inline loading component for sections
 */
export const SynthLoadingInline: React.FC<{
  text?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'spinner' | 'pulse' | 'dots';
}> = ({ text, size = 'md' }) => {
  return <SynthLoader size={size} text={text} inline />;
};

/**
 * Overlay loading component
 */
export const SynthLoadingOverlay: React.FC<{
  text?: string;
  background?: 'transparent' | 'blur' | 'solid';
}> = ({ text, background = 'blur' }) => {
  return <SynthLoader size="lg" text={text} fullPage background={background} />;
};
