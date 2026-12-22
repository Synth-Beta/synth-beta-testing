import React, { useState, useRef, useEffect, useImperativeHandle, forwardRef } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { SinglePhotoUpload } from '@/components/ui/photo-upload';
import { supabase } from '@/integrations/supabase/client';
import { logger } from '@/utils/logger';
import { validateOnboardingProfile, GENDER_OPTIONS, ONBOARDING_UNDER_AGE_ERROR, AGE_GATE_LOCK_KEY, AGE_GATE_LOCKED_ERROR } from '@synth/shared';
import { useBrowseLocation } from '@/contexts/BrowseLocationContext';

export interface ProfileSetupFormData {
  name: string;
  username: string;
  location_city: string;
  birthday: string;
  gender: string;
  bio: string;
  avatar_url: string;
}

interface ProfileSetupStepProps {
  initialData?: {
    name?: string;
    username?: string;
    location_city?: string;
    birthday?: string;
    gender?: string;
    bio?: string;
    avatar_url?: string;
  };
  onChange?: (data: ProfileSetupFormData) => void;
  /** When provided, step shows Continue/Skip and calls onNext on submit. When omitted, step is headless (no buttons). */
  onNext?: (data: {
    username?: string;
    location_city?: string;
    birthday?: string;
    gender?: string;
    bio?: string;
    avatar_url?: string;
  }) => void;
  onSkip?: () => void;
  /** Rendered right after the required profile fields (OnboardingFlow puts "How did you hear" here). */
  requiredExtra?: React.ReactNode;
}

export type ProfileSetupStepRef = {
  validateAndGetData: () => Promise<{ valid: boolean; data?: ProfileSetupFormData; errors?: Record<string, string> }>;
};

export const ProfileSetupStep = forwardRef<ProfileSetupStepRef, ProfileSetupStepProps>(function ProfileSetupStep(
  { initialData, onChange, onNext, onSkip, requiredExtra },
  ref
) {
  const [formData, setFormData] = useState({
    name: initialData?.name || '',
    username: initialData?.username || '',
    location_city: initialData?.location_city || '',
    birthday: initialData?.birthday || '',
    gender: initialData?.gender || '',
    bio: initialData?.bio || '',
    avatar_url: initialData?.avatar_url || '',
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isCheckingUsername, setIsCheckingUsername] = useState(false);
  const { user } = useAuth();
// Auto-suggest username from name when component mounts, name changes, or username is cleared
  // Use a ref to track if we've already suggested to prevent infinite loops
  const hasSuggestedRef = React.useRef(false);
  const isGeneratingRef = React.useRef(false);

  // Optional extras start folded unless they already hold something.
  const [moreOpen] = useState(() => !!(initialData?.avatar_url || initialData?.gender || initialData?.bio));

  // Prefill city from the location the browser already shared (or IP). Only while the field
  // is empty and untouched; generic labels mean "no city name yet".
  const { label: browseLabel, isManual: browseIsManual } = useBrowseLocation();
  const cityTouchedRef = useRef(false);
  useEffect(() => {
    if (cityTouchedRef.current || browseIsManual) return;
    if (!browseLabel || ['Your Location', 'Current location', 'Not found', 'Custom location', 'Home city', 'Approximate location'].includes(browseLabel)) return;
    setFormData(prev => (prev.location_city ? prev : { ...prev, location_city: browseLabel }));
  }, [browseLabel, browseIsManual]);
  
  // Persist draft form state up to parent (OnboardingFlow) so it survives
  // step unmounts (e.g., when showing loading UI for skip/complete).
  useEffect(() => {
    onChange?.(formData);
  }, [formData, onChange]);

  useEffect(() => {
    const generateSuggestedUsername = async () => {
      const isEmpty = !formData.username;
      const hasName = !!user?.user_metadata?.name;
      
      // Reset suggestion flag when username is cleared (user manually cleared it)
      // Only reset if we're not currently generating and username is empty
      if (isEmpty && hasSuggestedRef.current && !isGeneratingRef.current) {
        hasSuggestedRef.current = false;
      }
      
      // Only suggest if username is empty, user has a name, we haven't suggested yet, and we're not currently generating
      if (isEmpty && hasName && !hasSuggestedRef.current && !isGeneratingRef.current) {
        isGeneratingRef.current = true; // Mark as generating to prevent reset
        try {
          const { generateAvailableUsername } = await import('@/services/usernameService');
          const suggested = await generateAvailableUsername(user.user_metadata.name, user.id);
          if (suggested) {
            hasSuggestedRef.current = true; // Mark as suggested
            setFormData(prev => (prev.username ? prev : { ...prev, username: suggested }));
          }
        } catch (error) {
          logger.error('Error generating suggested username:', error);
        } finally {
          isGeneratingRef.current = false; // Clear generating flag
        }
      }
    };
    
    generateSuggestedUsername();
    // Only depend on user name - don't include formData.username to avoid circular dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.user_metadata?.name]);

  const checkUsernameAvailability = async (username: string): Promise<{ available: boolean; error?: string }> => {
    if (!username.trim()) {
      return { available: false, error: 'Username is required' };
    }
    
    try {
      // Use the shared username service for consistency
      const { checkUsernameAvailability: checkAvailability } = await import('@/services/usernameService');
      // Exclude this user's own row. The signup trigger writes a username into public.users
      // before onboarding ever runs, and OnboardingFlow prefills it into this field - so
      // without the exclusion every new user is told the username they were just given is
      // "already taken", and validateAndGetData blocks the only submit button there is.
      const result = await checkAvailability(username, user?.id);
      return result;
    } catch (error) {
      logger.error('Error checking username availability:', error);
      // Fallback to direct query if service fails
      // Use same sanitization as primary path to ensure consistency
      try {
        const { sanitizeUsername } = await import('@/utils/usernameUtils');
        const sanitized = sanitizeUsername(username);
        
        if (!sanitized) {
          return { available: false, error: 'Invalid username after sanitization' };
        }
        
      let fallbackQuery = supabase
        .from('users')
        .select('username')
          .eq('username', sanitized); // Use sanitized username to match primary path behavior
      // Same self-exclusion as the primary path above.
      if (user?.id) {
        fallbackQuery = fallbackQuery.neq('user_id', user.id);
      }
      const { data, error } = await fallbackQuery.limit(1);

      if (error && error.code !== 'PGRST116') {
        logger.warn('Error checking username:', error);
          return { available: true }; // Allow if column doesn't exist
      }

        const available = !data || data.length === 0;
        return available 
          ? { available: true }
          : { available: false, error: 'This username is already taken' };
      } catch (fallbackError) {
        logger.error('Fallback username check failed:', fallbackError);
        return { available: true }; // Allow on error to not block onboarding
      }
    }
  };

  const handleUsernameBlur = async () => {
    const username = formData.username.trim();
    if (!username) {
      setErrors(prev => ({ ...prev, username: 'Username is required' }));
      return;
    }

    // Use shared validation utilities
    // Note: formData.username is already sanitized by the onChange handler,
    // but we call sanitizeUsername again to ensure consistency (it's idempotent)
    try {
      const { validateUsernameFormat, sanitizeUsername } = await import('@/utils/usernameUtils');
      // Re-sanitize to ensure consistency (sanitizeUsername is idempotent)
      const sanitized = sanitizeUsername(username);
      if (sanitized !== username) setFormData(prev => ({ ...prev, username: sanitized }));
      const formatCheck = validateUsernameFormat(sanitized);

      if (!formatCheck.valid) {
        setErrors(prev => ({ ...prev, username: formatCheck.error || 'Invalid username format' }));
      return;
    }

    // Check availability
    setIsCheckingUsername(true);
      const availability = await checkUsernameAvailability(sanitized);
    setIsCheckingUsername(false);

      if (!availability.available) {
        setErrors(prev => ({ ...prev, username: availability.error || 'This username is already taken' }));
    } else {
      setErrors(prev => ({ ...prev, username: '' }));
      }
    } catch (error) {
      logger.error('Error validating username:', error);
      setIsCheckingUsername(false);
      setErrors(prev => ({ ...prev, username: 'Error validating username' }));
    }
  };

  const validateAndGetData = async () => {
    const newErrors: Record<string, string> = {};

    // Validate username (required)
    let finalUsername = formData.username.trim();
    if (!finalUsername) {
      newErrors.username = 'Username is required';
    } else {
      // Use shared validation utilities
      try {
        const { validateUsernameFormat, sanitizeUsername } = await import('@/utils/usernameUtils');
        const sanitized = sanitizeUsername(finalUsername);
        const formatCheck = validateUsernameFormat(sanitized);
        
        if (!formatCheck.valid) {
          newErrors.username = formatCheck.error || 'Invalid username format';
      } else {
        // Check availability one more time
        setIsCheckingUsername(true);
          const availability = await checkUsernameAvailability(sanitized);
        setIsCheckingUsername(false);
          if (!availability.available) {
            newErrors.username = availability.error || 'This username is already taken';
          } else {
            // Store sanitized username to use when passing to onNext
            finalUsername = sanitized;
          }
        }
      } catch (error) {
        logger.error('Error validating username:', error);
        newErrors.username = 'Error validating username';
      }
    }

    // Name, birthday and bio follow the rules shared with iOS (@synth/shared
    // onboardingRules). City, gender, bio and photo are optional on both platforms.
    // Username keeps its own format + availability check above; "how did you hear" is
    // checked by OnboardingFlow.
    const shared = validateOnboardingProfile({
      name: formData.name,
      username: 'placeholder',
      birthday: formData.birthday,
      acquisitionSource: 'checked-elsewhere',
      bio: formData.bio,
    }).errors;
    for (const field of ['name', 'birthday', 'bio'] as const) {
      if (shared[field]) newErrors[field] = shared[field] as string;
    }
    // Neutral age screen: once blocked as under 13, this browser stays blocked.
    if (shared.birthday === ONBOARDING_UNDER_AGE_ERROR) localStorage.setItem(AGE_GATE_LOCK_KEY, '1');
    if (localStorage.getItem(AGE_GATE_LOCK_KEY)) newErrors.birthday = AGE_GATE_LOCKED_ERROR;

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return { valid: false, errors: newErrors };
    }

    setErrors({});
    return {
      valid: true,
      data: {
        ...formData,
        username: finalUsername, // Use the sanitized username
      },
    };
  };

  useImperativeHandle(
    ref,
    () => ({
      validateAndGetData,
    }),
    // user?.id too: useAuth starts null per instance, and a handle built before it loaded
    // checked the username without the self-exclusion, so a prefilled (resumed) username
    // read "already taken" on the user's own row and blocked Complete setup.
    [formData, user?.id]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onNext) return;

    const result = await validateAndGetData();
    if (!result.valid || !result.data) {
      return;
    }

    onNext(result.data);
  };

  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-[24px] font-bold leading-[1.3]">Welcome to Synth!</h2>
        <p className="text-muted-foreground">
          Let's set up your profile to personalize your experience
        </p>
        <p className="text-sm text-muted-foreground">
          Takes about 30 seconds. You can change everything later.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Name (Required) */}
        <div className="space-y-2">
          <Label htmlFor="name">
            Name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="name"
            placeholder="Your name"
            value={formData.name}
            onChange={(e) => {
              setFormData({ ...formData, name: e.target.value });
              if (errors.name) setErrors(prev => ({ ...prev, name: '' }));
            }}
            autoComplete="name"
            className={`bg-white ${errors.name ? 'border-destructive' : ''}`}
          />
          {errors.name && (
            <p className="text-[16px] font-medium leading-[1.5] text-destructive">{errors.name}</p>
          )}
        </div>

        {/* Username (Required) */}
        <div className="space-y-2">
          <Label htmlFor="username">
            Username <span className="text-destructive">*</span>
          </Label>
          <div className="relative">
            <div className="relative">
              <div className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground">
                @
              </div>
              <Input
                id="username"
                placeholder="username"
                value={formData.username}
                onChange={(e) => {
                  // Sanitize input inline to match sanitizeUsername utility exactly
                  let value = e.target.value.toLowerCase().trim();
                  // Allow alphanumeric, underscore, period only
                  value = value.replace(/[^a-z0-9_.]/g, '');
                  // Remove leading periods/underscores; trailing ones are trimmed on blur/submit so "john_doe" can be typed
                  value = value.replace(/^[_.]+/, '');
                  // Replace multiple consecutive periods or underscores with single (matches sanitizeUsername)
                  value = value.replace(/[_.]{2,}/g, (match) => match[0]);
                  setFormData({ ...formData, username: value });
                  // Clear error when user starts typing
                  if (errors.username) {
                    setErrors(prev => ({ ...prev, username: '' }));
                  }
                }}
                onBlur={handleUsernameBlur}
                maxLength={30}
                autoComplete="username"
                className={`bg-white pl-8 ${errors.username ? 'border-destructive' : ''}`}
              />
            </div>
            {isCheckingUsername && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
              </div>
            )}
          </div>
          {errors.username && (
            <p className="text-[16px] font-medium leading-[1.5] text-destructive">{errors.username}</p>
          )}
          {formData.username && (
            <p className="text-[16px] font-medium leading-[1.5] text-muted-foreground">
              Preview: <span className="font-medium">@{formData.username}</span>
            </p>
          )}
          <p className="text-[16px] font-medium leading-[1.5] text-muted-foreground">
            Your unique username (3-30 characters, lowercase letters, numbers, underscores, and periods only)
          </p>
        </div>

        {/* Birthday (Required): three boxes, same as iOS */}
        <div className="space-y-2">
          <Label htmlFor="birthday">
            Birthday <span className="text-destructive">*</span>
          </Label>
          <BirthdayBoxes
            value={formData.birthday}
            hasError={!!errors.birthday}
            onChange={(birthday) => {
              setFormData(prev => ({ ...prev, birthday }));
              if (errors.birthday) setErrors(prev => ({ ...prev, birthday: '' }));
            }}
          />
          {errors.birthday && (
            <p className="text-[16px] font-medium leading-[1.5] text-destructive">{errors.birthday}</p>
          )}
          <p className="text-[16px] font-medium leading-[1.5] text-muted-foreground">
            Your age will be displayed to other users, but not your exact birthday
          </p>
        </div>

        {requiredExtra}

        {/* Location/City (Optional: the feed and alerts fall back to the browse location) */}
        <div className="space-y-2">
          <Label htmlFor="location_city">
            City <span className="text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id="location_city"
            placeholder="e.g., Los Angeles, CA"
            value={formData.location_city}
            onChange={(e) => {
              cityTouchedRef.current = true;
              setFormData({ ...formData, location_city: e.target.value });
            }}
            maxLength={80}
            autoComplete="address-level2"
            className={`bg-white ${errors.location_city ? 'border-destructive' : ''}`}
          />
          {errors.location_city && (
            <p className="text-[16px] font-medium leading-[1.5] text-destructive">{errors.location_city}</p>
          )}
          <p className="text-[16px] font-medium leading-[1.5] text-muted-foreground">
            We'll show you events happening near you
          </p>
        </div>

        {/* Optional extras, folded so the form looks as short as it is */}
        <details open={moreOpen} className="group rounded-md border border-border/60 px-4 py-3">
          <summary className="cursor-pointer select-none text-[16px] font-semibold">
            Add more (optional): photo, gender, bio
          </summary>
          <div className="space-y-4 pt-4">
        {/* Profile Photo (Optional) */}
        <div className="space-y-2">
          <Label>Profile Photo (Optional)</Label>
          <SinglePhotoUpload
            value={formData.avatar_url ? formData.avatar_url : null}
            onChange={(url) => setFormData((prev) => ({ ...prev, avatar_url: url ?? '' }))}
            userId={user?.id ?? ''}
            bucket="profile-avatars"
            maxSizeMB={8}
            label=""
            helperText="Upload and crop a photo (optional, max 8MB)"
            disabled={!user}
            aspectRatio="circle"
          />
          <p className="text-[16px] font-medium leading-[1.5] text-muted-foreground">
            You can add a photo now or skip and add it later
          </p>
        </div>

        {/* Gender (Optional) */}
        <div className="space-y-2">
          <Label>Gender (Optional)</Label>
          <Select
            value={formData.gender}
            onValueChange={(value) =>
              setFormData({ ...formData, gender: value })
            }
          >
            <SelectTrigger className="bg-white">
              <SelectValue placeholder="Select your gender" />
            </SelectTrigger>
            <SelectContent className="bg-white">
              {GENDER_OPTIONS.map((g) => (
                <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Bio (Optional) */}
        <div className="space-y-2">
          <Label htmlFor="bio">Bio (Optional)</Label>
          <Textarea
            id="bio"
            placeholder="Tell us a bit about yourself..."
            value={formData.bio}
            onChange={(e) => {
              setFormData({ ...formData, bio: e.target.value });
              if (errors.bio) setErrors(prev => ({ ...prev, bio: '' }));
            }}
            maxLength={120}
            className={`bg-white ${errors.bio ? 'border-destructive' : ''}`}
          />
          <p className="text-[16px] font-medium leading-[1.5] text-muted-foreground text-right">
            {formData.bio.length}/120 characters
          </p>
          {errors.bio && (
            <p className="text-[16px] font-medium leading-[1.5] text-destructive">{errors.bio}</p>
          )}
        </div>

          </div>
        </details>

        {(onNext != null || onSkip != null) && (
          <div className="flex gap-3 pt-4">
            {onSkip != null && (
              <Button type="button" variant="ghost" onClick={onSkip} className="flex-1">
                Skip
              </Button>
            )}
            {onNext != null && (
              <Button type="submit" className="flex-1">
                Continue
              </Button>
            )}
          </div>
        )}
      </form>
    </div>
  );
});

/** MM / DD / YYYY boxes with auto-advance; emits YYYY-MM-DD when complete, the raw parts while partial. */
function BirthdayBoxes({ value, onChange, hasError }: { value: string; onChange: (v: string) => void; hasError: boolean }) {
  const initial = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const [m, setM] = useState(initial?.[2] ?? '');
  const [d, setD] = useState(initial?.[3] ?? '');
  const [y, setY] = useState(initial?.[1] ?? '');
  const dRef = useRef<HTMLInputElement>(null);
  const yRef = useRef<HTMLInputElement>(null);
  const mRef = useRef<HTMLInputElement>(null);

  const emit = (nm: string, nd: string, ny: string) => {
    if (!nm && !nd && !ny) return onChange('');
    // Partial input stays invalid on purpose so validation says "Enter a real date".
    onChange(nm && nd && ny.length === 4 ? `${ny}-${nm.padStart(2, '0')}-${nd.padStart(2, '0')}` : `${ny}-${nm}-${nd}`);
  };
  const digits = (t: string, max: number) => t.replace(/\D/g, '').slice(0, max);
  const back = (e: React.KeyboardEvent<HTMLInputElement>, cur: string, prev: React.RefObject<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !cur) prev.current?.focus();
  };
  const cls = `bg-white text-center ${hasError ? 'border-destructive' : ''}`;

  return (
    <div className="flex gap-2">
      <Input
        id="birthday" ref={mRef} className={`${cls} flex-1`} placeholder="MM" inputMode="numeric"
        autoComplete="bday-month" aria-label="Birthday month" value={m} maxLength={2}
        onChange={(e) => { const v = digits(e.target.value, 2); setM(v); emit(v, d, y); if (v.length === 2) dRef.current?.focus(); }}
      />
      <Input
        id="birthday_day" ref={dRef} className={`${cls} flex-1`} placeholder="DD" inputMode="numeric"
        autoComplete="bday-day" aria-label="Birthday day" value={d} maxLength={2}
        onKeyDown={(e) => back(e, d, mRef)}
        onChange={(e) => { const v = digits(e.target.value, 2); setD(v); emit(m, v, y); if (v.length === 2) yRef.current?.focus(); }}
      />
      <Input
        id="birthday_year" ref={yRef} className={`${cls} flex-[2]`} placeholder="YYYY" inputMode="numeric"
        autoComplete="bday-year" aria-label="Birthday year" value={y} maxLength={4}
        onKeyDown={(e) => back(e, y, dRef)}
        onChange={(e) => { const v = digits(e.target.value, 4); setY(v); emit(m, d, v); }}
      />
    </div>
  );
}
